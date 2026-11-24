import {applyLegacyModuleColumns} from './helpers/module-runtime-columns.mjs';
import {materialsKeeperRole} from '../app/lib/jk4-access-names.mjs';
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";
import { apiTokenUseStub } from "./helpers/api-token-last-used.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const privateValue = "PRIVATE-PAYROLL-IBAN-FAMILY";
const token = `bpa_live_${"b".repeat(48)}`;
const purchasePaths = ["purchase-requests", "purchase-requests/pr1/history", "purchase-receipts"];
const productionPaths = ["production-plans", "production-orders", "workflow-records", "module-records", "injection-weekly-plans", "injection-material-requests", "packaging-batches", "sterile-dispatches", "qc-inspections", "nonconformities", "quality-releases"];
const viewFor = { "purchase-requests": "purchase", "purchase-receipts": "purchase", "production-plans": "plan", "production-orders": "work-orders", "workflow-records": "forms", "module-records": "module", "injection-weekly-plans": "injection-plan", "injection-material-requests": "forms", "packaging-batches": "packaging", "sterile-dispatches": "sterile-dispatch", "qc-inspections": "qc-inspections", nonconformities: "nonconformities", "quality-releases": "qc-inspections" };
const sqlCache = new Map();
const compiledCache = new Map();
const seed=(db,update)=>{db.exec('PRAGMA query_only=OFF');try{update();}finally{db.exec('PRAGMA query_only=ON');}};

class Store {
  objects = new Map();
  fail = false;
  async list({ prefix }) {
    if (this.fail) throw new Error("unavailable");
    return { truncated: false, objects: [...this.objects].filter(([key]) => key.startsWith(prefix)).map(([key, item]) => ({ key, etag: item.etag, customMetadata: item.customMetadata })) };
  }
  async put(key, body, options = {}) {
    if (this.fail) throw new Error("unavailable");
    const old = this.objects.get(key);
    if (options.onlyIf?.etagMatches && old?.etag !== options.onlyIf.etagMatches) return null;
    if (options.onlyIf?.etagDoesNotMatch === "*" && old) return null;
    const saved = { body: String(body), etag: crypto.randomUUID(), customMetadata: options.customMetadata };
    this.objects.set(key, saved);
    return { etag: saved.etag };
  }
  logs() { return [...this.objects].filter(([key]) => key.startsWith("api-v1/audit/")).map(([, item]) => JSON.parse(item.body)); }
}

function load(file, overrides, cache = new Map()) {
  if (file.endsWith(".json")) return JSON.parse(readFileSync(file, "utf8"));
  if (cache.has(file)) return cache.get(file).exports;
  const loadedModule = { exports: {} };
  cache.set(file, loadedModule);
  if (!compiledCache.has(file)) compiledCache.set(file, ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: file.replace(/\.mjs$/, ".ts") }).outputText);
  const compiled = compiledCache.get(file);
  vm.runInNewContext(compiled, {
    module: loadedModule, exports: loadedModule.exports,
    require(name) {
      if (Object.hasOwn(overrides, name)) return overrides[name];
      assert.ok(name.startsWith("."), `unexpected import ${name}`);
      return load(resolve(dirname(file), /\.(mjs|json)$/.test(name) ? name : `${name}.ts`), overrides, cache);
    },
    Request, Response, Headers, URL, TextEncoder, Uint8Array, crypto, Date, console,
  }, { filename: file });
  return loadedModule.exports;
}

// Start from real versioned migrations, never v1 DTO declarations.
// Explicit legacy module columns are applied from the owning route below.
function sourceSql() {
  if (sqlCache.has("migrations")) return sqlCache.get("migrations");
  // Read only table/column declarations from the actual migration chain.
  // Some legacy runtime columns still need the owning-route overlay below;
  // no seeds or business statements run.
  const text = readdirSync(resolve(root, "drizzle")).filter((name) => name.endsWith(".sql")).sort().map((name) => readFileSync(resolve(root, "drizzle", name), "utf8")).join("\n");
  const statements = [...text.matchAll(/(?:CREATE TABLE|ALTER TABLE)[\s\S]*?;/gi)].map(([sql]) => sql.replaceAll("`", "").replace(/^CREATE TABLE (?!IF NOT EXISTS)/i, "CREATE TABLE IF NOT EXISTS "));
  sqlCache.set("migrations", statements);
  return statements;
}

async function fixture({ scopes = ["purchase:read", "production:read"], userId = "usr-milad-zamani", username = "milad", roleTitle = "مدیر تولید", displayName = "Owner", managePurchase = true, purchaseStages = [], monthlyPlan, deniedView, revoked = "", expires = "2099-01-01T00:00:00.000Z", store = new Store(), warehouseGrants = [] } = {}) {
  const db = new DatabaseSync(":memory:");
  // These read-model fixtures intentionally include orphan historical rows.
  db.exec("PRAGMA foreign_keys=OFF");
  db.exec(`CREATE TABLE api_access_tokens (id TEXT PRIMARY KEY,user_id TEXT,label TEXT,token_hash TEXT,token_prefix TEXT,revoked_at TEXT DEFAULT '',last_used_at TEXT DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE factory_users (id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT,is_active INTEGER);
    CREATE TABLE user_permission_overrides (user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
    CREATE TABLE role_permissions (role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
    CREATE TABLE warehouse_user_access (warehouse_id TEXT,user_id TEXT,can_view INTEGER);`);
  db.exec(readFileSync(resolve(root, "drizzle/0046_api_v1_scopes.sql"), "utf8"));
  db.exec(readFileSync(resolve(root, "drizzle/0050_record_operation_details.sql"), "utf8"));
  const ownership = { purchase_requests: "purchase-requests", purchase_request_history: "purchase-requests", warehouses: "purchase-requests", inventory_items: "warehouses", production_plans: "production-plans", production_orders: "production-orders", workflow_records: "workflow-records", module_records: "module-records", injection_weekly_plans: "injection-weekly-plans", injection_material_requests: "injection-material-requests", packaging_batches: "packaging-batches", sterile_dispatches: "sterile-dispatches", qc_inspections: "qc-inspections", quality_nonconformities: "nonconformities", quality_releases: "quality-releases" };
  for (const [table, owner] of Object.entries(ownership)) {
    const sql = sourceSql(owner);
    const create = sql.find((statement) => new RegExp(`EXISTS ${table}\\s*\\(`).test(statement));
    assert.ok(create, `owner schema for ${table}`);
    db.exec(create);
    for (const alter of sql.filter((statement) => statement.startsWith(`ALTER TABLE ${table} `))) {
      const column = /ADD(?: COLUMN)?\s+(\w+)/i.exec(alter)?.[1];
      if (column && !db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column)) db.exec(alter);
    }
  }
  applyLegacyModuleColumns(db);
  function insert(table, values) {
    const row = {};
    for (const column of db.prepare(`PRAGMA table_info(${table})`).all()) {
      if (Object.hasOwn(values, column.name)) row[column.name] = values[column.name];
      else if (column.notnull && column.dflt_value === null) row[column.name] = /INT|REAL/.test(column.type) ? 0 : "";
    }
    db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(",")}) VALUES (${Object.keys(row).map(() => "?").join(",")})`).run(...Object.values(row));
  }
  insert("factory_users", { id: userId, username, display_name: displayName, role_title: roleTitle, email: privateValue, is_active: 1 });
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
  insert("api_access_tokens", { id: "phase2-key", user_id: userId, token_hash: hash, scopes: JSON.stringify(scopes), revoked_at: revoked, expires_at: expires });
  for (const view of new Set([...Object.values(viewFor), "warehouse", "bom"])) insert("role_permissions", { role_title: roleTitle, view_id: view, can_view: view === deniedView ? 0 : 1, can_record: 0, can_edit: view === "purchase" && managePurchase ? 1 : 0, can_approve: 0 });
  const grantMonthly = monthlyPlan ?? (userId === "usr-milad-zamani" || userId === "usr-abdoli");
  insert("role_permissions", { role_title: roleTitle, view_id: "plan:monthly", can_view: grantMonthly && deniedView !== "plan" ? 1 : 0, can_record: 0, can_edit: 0, can_approve: 0 });
  if (managePurchase) insert("role_permissions", { role_title: roleTitle, view_id: "purchase:decision", can_view: 1, can_record: 0, can_edit: 0, can_approve: 0 });
  for (const stage of purchaseStages) insert("role_permissions", { role_title: roleTitle, view_id: "purchase:"+stage, can_view: 1, can_record: 0, can_edit: 0, can_approve: 0 });
  insert("warehouses", { id: "w1", code: "WH-FIN", name: "Final", warehouse_type: "finished", keeper_user_id: "keeper", is_active: 1 });
  insert("warehouses", { id: "w2", code: "OTHER", name: "Other", warehouse_type: "raw", keeper_user_id: "other", is_active: 1 });
  for (const warehouseId of warehouseGrants) insert("warehouse_user_access", { warehouse_id: warehouseId, user_id: userId, can_view: 1 });
  const items = JSON.stringify([{ itemName: "Part", quantity: 4, unit: "عدد", warehouseId: "w1", supplierName: "Supplier", description: privateValue, salary: privateValue, iban: privateValue, family: { name: privateValue }, attachmentData: privateValue }]);
  for (const [id, status, actor] of [["pr1", "received", userId], ["pr2", "pending", "other"], ["pr3", "approved", "other"], ["pr4", "purchased", "other"]]) {
    insert("purchase_requests", { id, request_no: id, status, requested_by_user_id: actor, subject: privateValue, warehouse_id: "w1", supplier_name: "Supplier", items, notes: privateValue, approval_comment: privateValue, attachment_url: privateValue, received_at: status === "received" ? "2026-11-02T23:59:00.000Z" : "", created_at: "2026-11-02T12:00:00.000Z" });
    insert("purchase_request_history", { id: `h-${id}`, purchase_request_id: id, request_no: id, action: "created", comment: privateValue, before_data: items, after_data: items, created_at: "2026-11-02" });
  }
  insert("production_plans", { id: "plan1", plan_code: "PLAN1", product_name: "Product", target_count: 8, status: "active", start_date: "2026-11-02", created_at: "2026-11-02", notes: privateValue, created_by_name: privateValue });
  for (const [id, responsible, status] of [["order1", displayName, "released"], ["order2", "Other", "released"], ["order3", displayName, "draft"]]) insert("production_orders", { id, order_code: id, plan_id: "plan1", plan_code: "PLAN1", product_name: "Product", work_date: "2026-11-02", responsible_name: responsible, status, notes: privateValue });
  insert("workflow_records", { id: "flow1", form_type: "production", plan_id: "plan1", plan_code: "PLAN1", product_name: "Product", work_date: "2026-11-02", total_count: 8, accepted_count: 7, inspection_details: items, notes: privateValue, operator_name_snapshot: privateValue, created_by_name: privateValue });
  insert("module_records", { id: "module1", work_date: "2026-11-02", module_name: "Module", product_name: "Product", total_count: 8, healthy_count: 7, operator_name: privateValue, scrap_details: items, notes: privateValue });
  insert("injection_weekly_plans", { id: "week1", week_label: "Week", machine_code: "M1", product_name: "Product", target_count: 8, start_date: "2026-11-02", end_date: "2026-11-03", protocol_notes: privateValue, notes: privateValue });
  insert("injection_material_requests", { id: "material1", request_no: "MR1", request_date: "2026-11-02", machine_code: "M1", material_name: "Material", requested_kg: 4, notes: privateValue, requested_by_name: privateValue });
  insert("packaging_batches", { id: "pack1", batch_no: "PACK1", product_name: "Product", packed_qty: 7, packaging_date: "2026-11-02", notes: privateValue, created_by_name: privateValue });
  insert("sterile_dispatches", { id: "sterile1", dispatch_no: "SD1", warehouse_id: "w1", item_name: "Product", quantity: 7, lot_number: "LOT1", dispatch_date: "2026-11-02", destination_name: "Sterilizer", recipient_name: privateValue, driver_name: privateValue, notes: privateValue });
  insert("sterile_dispatches", { id: "sterile2", dispatch_no: "SD2", warehouse_id: "w2", item_name: "Other", quantity: 1, dispatch_date: "2026-11-02" });
  insert("qc_inspections", { id: "qc1", inspection_no: "QC1", product_name: "Product", stage: "in_process", accepted_qty: 7, rejected_qty: 1, inspected_at: "2026-11-02T23:59:59.000Z", notes: privateValue, source_operator: privateValue, inspected_by_name: privateValue });
  insert("quality_nonconformities", { id: "ncr1", ncr_no: "NCR1", product_name: "Product", rejected_qty: 1, reason: privateValue, disposition_notes: privateValue, assigned_to_name: privateValue });
  insert("quality_releases", { id: "release1", release_no: "REL1", source_type: "production", source_record_id: "flow1", target_warehouse_id: "w1", item_name: "Product", quantity: 7, created_by_user_id: userId, qc_comment: privateValue, created_by_name: privateValue });
  insert("quality_releases", { id: "release2", release_no: "REL2", source_type: "production", source_record_id: "flow1", target_warehouse_id: "w2", item_name: "Other", quantity: 1, created_by_user_id: "other" });
  const statements = [];
  const d1 = { prepare(sql) {
    statements.push(sql);
    const usage = apiTokenUseStub(sql);
    if (usage) return usage;
    assert.match(sql, /^\s*SELECT\b/i, "v1 request tried to write or bootstrap DB");
    const statement = db.prepare(sql); let bindings = [];
    return { bind(...values) { bindings = values; return this; }, async first() { return statement.get(...bindings) ?? null; }, async all() { return { results: statement.all(...bindings) }; }, async run() { assert.fail("GET run()"); } };
  }, async batch() { assert.fail("GET batch()"); } };
  const overrides = { "cloudflare:workers": { env: { BPA_FILES: store } }, "../../../db/runtime-schema": { getRuntimeD1: () => d1 }, "../../../../db/runtime-schema": { getRuntimeD1: () => d1 }, "./runtime-schema": { getRuntimeD1: () => d1 }, "./audit": { writeAudit: async () => assert.fail("GET audit DB write") }, "../../../../db": { getD1: () => d1 } };
  const catchall = load(resolve(root, "app/api/v1/[...resource]/route.ts"), overrides);
  const staticPlans = load(resolve(root, "app/api/v1/production-plans/route.ts"), overrides);
  const staticRecords = load(resolve(root, "app/api/v1/workflow-records/route.ts"), overrides);
  const snapshot = () => JSON.stringify(db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({ name, sql }) => ({ name, sql, rows: db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all() })));
  const before = snapshot();
  db.exec("PRAGMA query_only=ON");
  const request = (path, { auth = token, method = "GET" } = {}) => {
    const handler = path.split("?")[0] === "production-plans" ? staticPlans : path.split("?")[0] === "workflow-records" ? staticRecords : catchall;
    return handler[method](new Request(`https://erp.invalid/api/v1/${path}`, { method, headers: auth ? { authorization: `Bearer ${auth}` } : {} }));
  };
  return { db, store, request, statements, snapshot, before, overrides, insert };
}

test("all planned purchase/production endpoints and static routes return nonempty safe DTOs with zero database writes", async () => {
  const f = await fixture();
  for (const path of [...purchasePaths, ...productionPaths]) {
    const response = await f.request(path);
    assert.equal(response.status, 200, `${path}: ${await response.clone().text()}`);
    const body = await response.json();
    assert.ok(Array.isArray(body.data) && body.data.length > 0, path);
    assert.equal(JSON.stringify(body).includes(privateValue), false, path);
  }
  assert.equal(f.snapshot(), f.before);
  assert.equal(f.store.logs().length, 14);
});

test("every purchase and production resource supports safe ID details through the catch-all route", async () => {
  const f = await fixture();
  const details = { "purchase-requests": "pr1", "purchase-receipts": "pr1", "production-plans": "plan1", "production-orders": "order1", "workflow-records": "flow1", "module-records": "module1", "injection-weekly-plans": "week1", "injection-material-requests": "material1", "packaging-batches": "pack1", "sterile-dispatches": "sterile1", "qc-inspections": "qc1", nonconformities: "ncr1", "quality-releases": "release1" };
  for (const [resource, id] of Object.entries(details)) {
    const response = await f.request(`${resource}/${id}`);
    assert.equal(response.status, 200, resource);
    const body = await response.json();
    assert.equal(body.data.id, id);
    assert.equal(JSON.stringify(body).includes(privateValue), false);
    assert.equal((await f.request(`${resource}/missing`)).status, 404, resource);
  }
  assert.equal(f.snapshot(), f.before);
});

for (const [scopes, paths] of [[["purchase:read"], productionPaths], [["production:read"], purchasePaths], [["warehouse:read", "bom:read"], [...purchasePaths, ...productionPaths]], [[], [...purchasePaths, ...productionPaths]]]) {
  test(`section boundaries deny ${JSON.stringify(scopes)} and log every denial`, async () => {
    const f = await fixture({ scopes });
    for (const path of paths) assert.equal((await f.request(path)).status, 403, path);
    assert.equal(f.store.logs().length, paths.length);
  });
}

test("each endpoint requires its owning section view permission", async () => {
  for (const [path, deniedView] of Object.entries(viewFor)) {
    const f = await fixture({ deniedView });
    assert.equal((await f.request(path)).status, 403, path);
  }
});

test("requester visibility is preserved on purchase lists, details, history and receipts", async () => {
  const f = await fixture({ userId: "u1", username: "requester", roleTitle: "اپراتور", managePurchase: false });
  assert.deepEqual((await (await f.request("purchase-requests")).json()).data.map((row) => row.id), ["pr1"]);
  assert.equal((await f.request("purchase-requests/pr2")).status, 404);
  assert.equal((await f.request("purchase-requests/pr2/history")).status, 404);
  assert.equal((await f.request("purchase-requests/missing/history")).status, 404);
  assert.deepEqual((await (await f.request("purchase-receipts")).json()).data.map((row) => row.id), ["pr1"]);
  assert.equal((await f.request("purchase-receipts/pr4")).status, 404);
});

for (const [userId, username, ids, purchaseStages] of [["usr-saghian", "saghian", ["pr1", "pr3", "pr4"], ["buy"]], ["usr-ghavamzadeh", "ghavamzadeh", ["pr1", "pr4"], ["receive"]], ["alias", "saghian", ["pr1"], []]]) {
  test(`purchase operational account ${userId}/${username} only sees existing allowed statuses`, async () => {
    const f = await fixture({ userId, username, roleTitle: "خرید", managePurchase: false, purchaseStages });
    assert.deepEqual((await (await f.request("purchase-requests")).json()).data.map((row) => row.id), ids);
    assert.equal((await f.request("purchase-requests/pr2/history")).status, 404);
  });
}

test("bearer purchase stage grants retain lifecycle scope and require an authorized token and section", async()=>{
  const f=await fixture({userId:'delegated',username:'delegated',roleTitle:'خرید',managePurchase:false});
  const put=f.db.prepare('INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,0,0,0)');
  seed(f.db,()=>put.run('delegated','purchase:buy',1));
  const ids=async()=>((await (await f.request('purchase-requests')).json()).data.map(row=>row.id));
  assert.deepEqual(await ids(),['pr1','pr3','pr4']);
  assert.equal((await f.request('purchase-requests/pr2/history')).status,404);
  seed(f.db,()=>f.db.prepare("UPDATE user_permission_overrides SET can_view=0 WHERE view_id='purchase:buy'").run());
  assert.deepEqual(await ids(),['pr1']);
  seed(f.db,()=>put.run('delegated','purchase:decision',1));
  assert.equal((await f.request('purchase-requests/pr2/history')).status,200);
  seed(f.db,()=>put.run('delegated','purchase',0));
  assert.equal((await f.request('purchase-requests')).status,403);
  const noTokenScope=await fixture({userId:'delegated',username:'delegated',roleTitle:'خرید',managePurchase:false,scopes:['production:read']});
  seed(noTokenScope.db,()=>noTokenScope.db.prepare('INSERT INTO user_permission_overrides VALUES(?,?,?,0,0,0)').run('delegated','purchase:decision',1));
  assert.equal((await noTokenScope.request('purchase-requests')).status,403);
});

test("production executors see only their released orders; quality releases and sterile dispatches keep existing record boundaries", async () => {
  const f = await fixture({ userId: "u1", username: "executor", displayName: "Executor", roleTitle: "سرپرست تولید", managePurchase: false });
  assert.deepEqual((await (await f.request("production-orders")).json()).data.map((row) => row.id), ["order1"]);
  assert.equal((await f.request("production-orders/order2")).status, 404);
  assert.equal((await f.request("production-orders/order3")).status, 404);
  assert.deepEqual((await (await f.request("quality-releases")).json()).data.map((row) => row.id), ["release1"]);
  assert.deepEqual((await (await f.request("sterile-dispatches")).json()).data, []);
  const blocked = await fixture({ userId: "usr-yazdan", username: "yazdan" });
  assert.equal((await blocked.request("sterile-dispatches")).status, 403);
});

test("renamed materials keeper reads a quality release only within its documented warehouse scope", async () => {
  const f = await fixture({userId:"materials",roleTitle:materialsKeeperRole,managePurchase:false,warehouseGrants:["w2"]});
  assert.equal((await f.request("quality-releases/release2")).status,200);
  seed(f.db,()=>f.db.exec("UPDATE warehouse_user_access SET can_view=0 WHERE warehouse_id='w2'"));
  assert.equal((await f.request("quality-releases/release2")).status,404);
  assert.equal((await f.request("quality-releases/release1")).status,200);
  const denied = await fixture({userId:"materials",roleTitle:materialsKeeperRole,managePurchase:false,warehouseGrants:["w2"],deniedView:"qc-inspections"});
  assert.equal((await denied.request("quality-releases/release2")).status,403);
});

test("renamed materials keeper packaging read requires an active granted packaging source", async () => {
  const f = await fixture({userId:"materials",roleTitle:materialsKeeperRole,managePurchase:false,warehouseGrants:["w2"]});
  const endpoint = "packaging-batches/pack1";
  seed(f.db,()=>f.db.exec("UPDATE packaging_batches SET source_release_id='release2' WHERE id='pack1'"));
  assert.equal((await f.request(endpoint)).status,404);
  seed(f.db,()=>f.db.exec("UPDATE warehouses SET code='WH-PACK' WHERE id='w2'"));
  assert.equal((await f.request(endpoint)).status,200);
  seed(f.db,()=>f.db.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit) VALUES('ready','w2','Product','عدد');
    UPDATE packaging_batches SET source_release_id='ready-stock:ready',source_inventory_item_id='ready' WHERE id='pack1'`));
  assert.equal((await f.request(endpoint)).status,200);
  seed(f.db,()=>f.db.exec("UPDATE warehouses SET is_active=0 WHERE id='w2'"));
  assert.equal((await f.request(endpoint)).status,404);
});

test("view permission cannot bypass operational role gates for plans, orders, packaging or QC", async () => {
  const f = await fixture({ userId: "u1", roleTitle: "اپراتور", managePurchase: false });
  for (const path of ["production-plans", "production-orders", "injection-weekly-plans", "packaging-batches", "qc-inspections", "nonconformities"]) assert.equal((await f.request(path)).status, 403, path);
});

test("workflow role restrictions apply before paging and ID lookup, including the static route", async () => {
  for (const [roleTitle, ids] of [["سرپرست تزریق", ["flow2"]], ["سرپرست QC", []], ["اپراتور", ["flow1"]]]) {
    const f = await fixture({ userId: "u1", roleTitle, managePurchase: false });
    f.db.exec("PRAGMA query_only=OFF");
    f.insert("workflow_records", { id: "flow2", form_type: "injection", product_name: "Product", work_date: "2026-11-02" });
    f.insert("workflow_records", { id: "flow3", form_type: "qc", product_name: "Product", work_date: "2026-11-02" });
    f.db.exec("PRAGMA query_only=ON");
    const before = f.snapshot();
    assert.deepEqual((await (await f.request("workflow-records?limit=1")).json()).data.map((row) => row.id), ids);
    assert.equal((await f.request("workflow-records/flow3")).status, 404);
    if (roleTitle.includes("تزریق")) {
      assert.equal((await f.request("workflow-records/flow1")).status, 404);
      assert.deepEqual((await (await f.request("workflow-records?formType=production")).json()).data, []);
    }
    assert.equal(f.snapshot(), before);
  }
});

test("packaging DTOs and status filters use the owning route's effective release status without updating the batch", async () => {
  const f = await fixture();
  f.db.exec("PRAGMA query_only=OFF");
  f.insert("quality_releases", { id: "pack-release", release_no: "PACK-REL", source_type: "packaging", source_record_id: "pack1", target_warehouse_id: "w1", item_name: "Product", quantity: 7, status: "received" });
  f.db.exec("PRAGMA query_only=ON");
  const before = f.snapshot();
  assert.equal((await (await f.request("packaging-batches/pack1")).json()).data.status, "received");
  assert.equal((await (await f.request("packaging-batches?status=received")).json()).data.length, 1);
  assert.deepEqual((await (await f.request("packaging-batches?status=pending_final_qc")).json()).data, []);
  assert.equal(f.db.prepare("SELECT status FROM packaging_batches WHERE id='pack1'").get().status, "pending_final_qc");
  assert.equal(f.snapshot(), before);
});

test("purchase item JSON is projected recursively, and history never includes before/after snapshots or comments", async () => {
  const f = await fixture();
  const body = await (await f.request("purchase-requests/pr1")).json();
  assert.deepEqual(body.data.items, [{ itemName: "Part", quantity: 4, unit: "عدد", warehouseId: "w1", supplierName: "Supplier" }]);
  const history = await (await f.request("purchase-requests/pr1/history")).json();
  assert.deepEqual(Object.keys(history.data[0]).sort(), ["action", "createdAt", "id", "purchaseRequestId", "requestNo"]);
  f.db.exec("PRAGMA query_only=OFF");
  f.db.prepare("UPDATE purchase_requests SET items=? WHERE id='pr1'").run(privateValue);
  f.db.exec("PRAGMA query_only=ON");
  const damaged = await (await f.request("purchase-requests/pr1")).json();
  assert.equal(damaged.data.items, null);
  assert.equal(damaged.data.itemsState, "invalid_source");
});

test("paging, explicit filters, inclusive end date and bound values work on both static and dynamic endpoints", async () => {
  const f = await fixture();
  const page = await (await f.request("purchase-requests?limit=1")).json();
  assert.equal(page.data[0].id, "pr1"); assert.equal(page.nextCursor, "pr1");
  assert.equal((await (await f.request(`purchase-requests?limit=1&cursor=${page.nextCursor}`)).json()).data[0].id, "pr2");
  assert.deepEqual((await (await f.request("workflow-records?formType=injection")).json()).data, []);
  assert.equal((await (await f.request("production-plans?status=active&productName=Product")).json()).data.length, 1);
  assert.equal((await (await f.request("qc-inspections?from=2026-11-02&to=2026-11-02")).json()).data.length, 1);
  assert.deepEqual((await (await f.request("purchase-requests?status=%27%20OR%201%3D1--")).json()).data, []);
  for (const path of ["purchase-requests?limit=101", "production-plans?limit=NaN", "workflow-records?unknown=1", "purchase-requests?status=a&status=b", "purchase-receipts?from=2026-11-03&to=2026-11-02"]) assert.equal((await f.request(path)).status, 400, path);
});

test("purchase and production including static endpoints share exactly 60 requests/minute and persist redacted audit events", async () => {
  const f = await fixture();
  for (let i = 0; i < 60; i++) assert.equal((await f.request(i % 2 ? "production-plans" : "purchase-requests")).status, 200);
  const response = await f.request("workflow-records");
  assert.equal(response.status, 429); assert.ok(Number(response.headers.get("retry-after")) > 0);
  assert.equal(f.store.logs().length, 61);
  assert.equal(f.store.logs().filter((event) => event.status === 429).length, 1);
  assert.equal(JSON.stringify(f.store.logs()).includes(token), false);
  assert.equal(f.snapshot(), f.before);
});

test("independent purchase and production handlers cannot exceed the shared quota under concurrency", async () => {
  const store = new Store(); const a = await fixture({ store }); const b = await fixture({ store });
  const responses = await Promise.all(Array.from({ length: 70 }, (_, index) => (index % 2 ? a : b).request(index % 2 ? "workflow-records" : "purchase-requests")));
  assert.equal(responses.filter((response) => response.status === 200).length, 60);
  assert.equal(responses.filter((response) => response.status === 429).length, 10);
  assert.equal(store.logs().length, 70);
});

test("invalid keys, expiry, revocation, unavailable audit storage and non-GET methods fail closed without DB changes", async () => {
  for (const opts of [{ revoked: "2026-11-02" }, { expires: "2000-01-01" }]) {
    const f = await fixture(opts); assert.equal((await f.request("production-plans")).status, 401); assert.equal(f.store.logs()[0].status, 401); assert.equal(f.snapshot(), f.before);
  }
  const f = await fixture();
  assert.equal((await f.request("purchase-requests", { auth: "" })).status, 401);
  assert.equal((await f.request("production-plans", { method: "POST" })).status, 405);
  assert.equal((await f.request("workflow-records", { method: "DELETE" })).status, 405);
  assert.equal((await f.request("payroll")).status, 404);
  f.store.fail = true;
  assert.equal((await f.request("purchase-requests")).status, 503);
  assert.equal(f.snapshot(), f.before);
});

test("new scopes can be provisioned only with the matching role view, storing hashes and expiry", async () => {
  const f = await fixture(); f.db.exec("PRAGMA query_only=OFF");
  const d1 = { prepare(sql) { const statement = f.db.prepare(sql); let bindings = []; return { bind(...values) { bindings = values; return this; }, async first() { return statement.get(...bindings); }, async all() { return { results: statement.all(...bindings) }; }, async run() { return statement.run(...bindings); } }; } };
  const auth = load(resolve(root, "db/auth.ts"), { ...f.overrides, "./runtime-schema": { getRuntimeD1: () => d1 } });
  const user = { id: "usr-milad-zamani", roleTitle: "مدیر تولید" };
  for (const scope of ["purchase:read", "production:read"]) {
    const key = await auth.createApiToken(user, "phase2", [scope]);
    const row = f.db.prepare("SELECT * FROM api_access_tokens WHERE id=?").get(key.id);
    assert.deepEqual(JSON.parse(row.scopes), [scope]);
    assert.ok(Date.parse(row.expires_at) > Date.now());
    assert.equal(JSON.stringify(row).includes(key.token), false);
  }
  f.db.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id='plan'").run();
  await assert.rejects(() => auth.createApiToken(user, "denied", ["production:read"]));
  for (const scope of ["payroll:read", "production:write", "purchase:write"]) await assert.rejects(() => auth.createApiToken(user, "invalid", [scope]));
});

test("cancelled modules are excluded from list and detail without exposing the private reason", async () => {
  const f=await fixture();
  try{
    f.db.exec("PRAGMA query_only=OFF");
    f.db.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module',?)")
      .run('mod1',JSON.stringify({moduleCancellation:{status:'cancelled',reason:'دلیل خصوصی آزمون'}}));
    f.db.exec("PRAGMA query_only=ON");
    const list=await f.request('module-records');
    assert.equal(list.status,200);
    assert.equal((await list.json()).data.some(row=>row.id==='mod1'),false);
    assert.equal((await f.request('module-records/mod1')).status,404);
  }finally{f.db.close();}
});
