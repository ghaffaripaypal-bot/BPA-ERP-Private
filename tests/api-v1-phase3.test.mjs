import {applyLegacyModuleColumns} from './helpers/module-runtime-columns.mjs';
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
const privateValue = "PRIVATE-PAYROLL-IBAN-FAMILY-PASSWORD-APIKEY";
const token = `bpa_live_${"b".repeat(48)}`;
const viewFor = { "purchase-requests": "purchase", "purchase-receipts": "purchase", "production-plans": "plan", "production-orders": "work-orders", "workflow-records": "forms", "module-records": "module", "injection-weekly-plans": "injection-plan", "injection-material-requests": "forms", "packaging-batches": "packaging", "sterile-dispatches": "sterile-dispatch", "qc-inspections": "qc-inspections", nonconformities: "nonconformities", "quality-releases": "qc-inspections" };
const sqlCache = new Map();
const compiledCache = new Map();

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
      if (name.endsWith(".json")) return JSON.parse(readFileSync(resolve(dirname(file), name), "utf8"));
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

async function fixture({ scopes = ["reports:read", "settings:read", "purchase:read", "production:read", "warehouse:read", "bom:read"], userId = "usr-milad-zamani", username = "milad", roleTitle = "مدیر تولید", displayName = "Owner", managePurchase = true, deniedView, revoked = "", expires = "2099-01-01T00:00:00.000Z", store = new Store() } = {}) {
  const db = new DatabaseSync(":memory:");
  // These read-model fixtures intentionally include orphan historical rows.
  db.exec("PRAGMA foreign_keys=OFF");
  db.exec(`CREATE TABLE api_access_tokens (id TEXT PRIMARY KEY,user_id TEXT,label TEXT,token_hash TEXT,token_prefix TEXT,revoked_at TEXT DEFAULT '',last_used_at TEXT DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE factory_users (id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT,is_active INTEGER);
    CREATE TABLE user_permission_overrides (user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
    CREATE TABLE role_permissions (id TEXT PRIMARY KEY,role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
    CREATE TABLE warehouse_user_access (warehouse_id TEXT,user_id TEXT,can_view INTEGER);`);
  db.exec(readFileSync(resolve(root, "drizzle/0046_api_v1_scopes.sql"), "utf8"));
  db.exec(readFileSync(resolve(root, "drizzle/0157_bom_plan_cutovers.sql"), "utf8"));
  db.exec(readFileSync(resolve(root, "drizzle/0050_record_operation_details.sql"), "utf8"));
  const ownership = { purchase_requests: "purchase-requests", purchase_request_history: "purchase-requests", warehouses: "purchase-requests", production_plans: "production-plans", production_orders: "production-orders", workflow_records: "workflow-records", module_records: "module-records", injection_weekly_plans: "injection-weekly-plans", injection_material_requests: "injection-material-requests", packaging_batches: "packaging-batches", sterile_dispatches: "sterile-dispatches", qc_inspections: "qc-inspections", quality_nonconformities: "nonconformities", quality_releases: "quality-releases" };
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
  for (const view of new Set([...Object.values(viewFor), "warehouse", "bom", "reports", "admin", "master-definitions", "shift-definitions", "consumption-variance", "lot-traceability"])) insert("role_permissions", { id: `role-${view}`, role_title: roleTitle, view_id: view, can_view: view === deniedView ? 0 : 1, can_record: 0, can_edit: view === "purchase" && managePurchase ? 1 : 0, can_approve: 0 });
  const grantMonthly = userId === "usr-milad-zamani" || userId === "usr-abdoli";
  insert("role_permissions", { id: "role-plan-monthly", role_title: roleTitle, view_id: "plan:monthly", can_view: grantMonthly && deniedView !== "plan" ? 1 : 0, can_record: 0, can_edit: 0, can_approve: 0 });
  insert("warehouses", { id: "w1", code: "WH-FIN", name: "Final", warehouse_type: "finished", keeper_user_id: "keeper", is_active: 1 });
  insert("warehouses", { id: "w2", code: "OTHER", name: "Other", warehouse_type: "raw", keeper_user_id: "other", is_active: 1 });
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

const reports = ["reports/summary", "reports/production", "reports/inventory", "reports/purchases", "reports/consumption-variance?orderId=order1", "reports/lot-traceability?lot=LOT1"];
const settings = ["settings/general", "settings/master-definitions", "settings/shifts", "settings/roles"];

async function phase3Fixture(options = {}) {
  const f = await fixture(options);
  f.db.exec("PRAGMA query_only=OFF");
  const additions = { inventory_items: "warehouses", inventory_movements: "warehouses", inventory_catalog:"catalog", bom_lines: "catalog", el009_order_policy:"catalog",el009_line_policy:"catalog",el009_policy_cutover:"catalog",cleanroom_material_requests: "cleanroom-material-requests", cleanroom_material_request_lines: "cleanroom-material-requests", assembly_consumptions: "workflow-records", packaging_consumptions: "packaging-batches", packaging_carton_stages: "packaging-batches", master_definitions: "master-definitions", work_shifts: "payroll" };
  for (const [table, owner] of Object.entries(additions)) {
    const sql = sourceSql(owner);
    const create = sql.find((statement) => new RegExp(`EXISTS ${table}\\s*\\(`).test(statement));
    assert.ok(create, table); f.db.exec(create);
    for (const alter of sql.filter((statement) => statement.startsWith(`ALTER TABLE ${table} `))) {
      const column = /ADD(?: COLUMN)?\s+(\w+)/i.exec(alter)?.[1];
      if (column && !f.db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column)) f.db.exec(alter);
    }
  }
  f.db.exec(`ALTER TABLE master_definitions ADD COLUMN secret_json TEXT;
    ALTER TABLE work_shifts ADD COLUMN hourly_rate REAL;
    ALTER TABLE work_shifts ADD COLUMN secret_json TEXT;
    ALTER TABLE role_permissions ADD COLUMN secret_json TEXT;
    CREATE TABLE private_credentials (password TEXT, api_key TEXT, iban TEXT, family TEXT, salary REAL);
    INSERT INTO private_credentials VALUES ('${privateValue}','${privateValue}','${privateValue}','${privateValue}',999999);
    UPDATE role_permissions SET secret_json='${privateValue}';`);
  f.insert("master_definitions", { id: "def1", category: "machine", code: "M1", name: "Machine", secret_json: privateValue });
  f.insert("master_definitions", { id: "def2", category: "marital_status", code: "PRIVATE", name: privateValue, secret_json: privateValue });
  f.insert("master_definitions", { id: "def3", category: "api_key", code: "KEY", name: privateValue, secret_json: privateValue });
  f.insert("work_shifts", { id: "shift1", code: "SHIFT1", name: "Shift", start_time: "08:00", end_time: "16:00", break_minutes: 60, hourly_rate: 999999, secret_json: privateValue });
  f.insert("role_permissions", { id: "role-private", role_title: "Secret", view_id: "payroll", can_view: 1, secret_json: privateValue });
  f.insert("role_permissions", { id: "role-key", role_title: "Secret", view_id: "api-keys", can_view: 1, secret_json: privateValue });
  for (const [id, wh, qty, unit, name] of [["stock1", "w1", 5, "عدد", "Part"], ["stock2", "w1", 3, "عدد", "Part"], ["stock3", "w1", 100, "گرم", "Material"], ["stock4", "w2", 999, "عدد", "Hidden"]]) f.insert("inventory_items", { id, warehouse_id: wh, catalog_item_id: name, item_name: name, unit, current_qty: qty, lot_number: "LOT1" });
  f.insert("inventory_movements", { id: "mov1", warehouse_id: "w1", item_id: "stock1", item_name: "Part", unit: "عدد", quantity: 5, lot_number: "LOT1", movement_type: "in", movement_date: "2026-11-02", notes: privateValue });
  f.db.prepare("UPDATE production_plans SET lot_number='LOT1'").run();
  f.db.prepare("UPDATE production_orders SET bom_revision_id='bom1',order_code='ORD1' WHERE id='order1'").run();
  f.db.prepare("UPDATE workflow_records SET work_order_code='ORD1',material_lot='RAW1',module_name='assembly',bom_revision_id='bom1',scrap_count=1 WHERE id='flow1'").run();
  f.insert("workflow_records", { id: "flow2", form_type: "production", work_order_code: "ORD1", product_name: "Product", module_name: "assembly", work_date: "2026-11-02", total_count: 4, accepted_count: 3, repaired_count: 1 });
  f.insert("workflow_records", { id: "flow3", form_type: "injection", product_name: "Product", module_name: "injection", work_date: "2026-11-03", total_count: 100, accepted_count: 98, scrap_count: 2 });
  f.db.prepare("UPDATE packaging_batches SET source_workflow_record_id='flow1',source_lot='MID1',final_lot='LOT1',packed_qty=8,bom_revision_id='bom1' WHERE id='pack1'").run();
  f.db.prepare("UPDATE quality_releases SET lot_number='MID1' WHERE id='release1'").run();
  f.db.prepare("UPDATE qc_inspections SET lot_number='LOT1' WHERE id='qc1'").run();
  f.insert("bom_lines", { id: "line1", bom_revision_id: "bom1", section: "مونتاژ", item_name: "Part", item_code: "PART", quantity: "2", unit: "عدد", notes: privateValue });
  f.insert("bom_lines", { id: "line2", bom_revision_id: "bom1", section: "بسته‌بندی", item_name: "Label", item_code: "LABEL", quantity: "۱/۴", unit: "عدد", notes: privateValue });
  f.insert("bom_lines", { id: "line3", bom_revision_id: "bom1", section: "مونتاژ", item_name: "Unknown", quantity: "?", unit: "عدد", notes: privateValue });
  f.insert("cleanroom_material_requests", { id: "clean1", request_no: "CR1", production_order_id: "order1", cleanroom_warehouse_id: "w1" });
  f.insert("cleanroom_material_request_lines", { id: "cl1", request_id: "clean1", bom_line_id: "line1", item_name: "Part", unit: "عدد", requested_qty: 24, inventory_item_id: "stock1" });
  f.insert("assembly_consumptions", { id: "ac1", workflow_record_id: "flow1", production_order_id: "order1", cleanroom_request_id: "clean1", request_line_id: "cl1", item_name: "Part", unit: "عدد", quantity: 24, created_by_name: privateValue });
  f.insert("packaging_consumptions", { id: "pc1", packaging_batch_id: "pack1", bom_line_id: "line2", inventory_item_id: "stock1", item_name: "Label", unit: "عدد", quantity: 3 });
  f.db.exec("PRAGMA query_only=ON");
  return { ...f, before: f.snapshot() };
}

test("all ten report/settings GETs return safe source-backed data and leave every database table unchanged", async () => {
  const f = await phase3Fixture();
  for (const path of [...reports, ...settings]) {
    const response = await f.request(path);
    assert.equal(response.status, 200, `${path}: ${await response.clone().text()}`);
    const body = await response.json();
    assert.ok(Array.isArray(body.data) && body.data.length > 0, path);
    assert.equal(JSON.stringify(body).includes(privateValue), false, path);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(f.snapshot(), f.before);
  assert.equal(f.store.logs().length, 10);
  assert.equal(f.statements.some((sql) => /FROM\s+(?:private_credentials|personnel|payroll_entries|app_sessions)\b/i.test(sql)), false);
});

test("scope boundaries require report/settings keys and every report's source domains", async () => {
  for (const scopes of [[], ["reports:read"], ["settings:read"], ["production:read", "purchase:read", "warehouse:read", "bom:read"]]) {
    const f = await phase3Fixture({ scopes });
    const paths = scopes.includes("settings:read") ? reports : [...reports, ...settings];
    for (const path of paths) assert.equal((await f.request(path)).status, 403, `${scopes}: ${path}`);
  }
  const f = await phase3Fixture({ scopes: ["reports:read", "production:read"] });
  assert.equal((await f.request("reports/production")).status, 200);
  for (const path of ["reports/summary", "reports/inventory", "reports/purchases", "reports/consumption-variance?orderId=order1", "reports/lot-traceability?lot=LOT1"]) assert.equal((await f.request(path)).status, 403, path);
});

test("role permissions and report role gates cannot be replaced by a broad key", async () => {
  for (const deniedView of ["reports", "forms", "warehouse", "purchase"]) {
    const f = await phase3Fixture({ deniedView });
    assert.equal((await f.request("reports/summary")).status, 403, deniedView);
  }
  for (const [deniedView, path] of [["admin", "settings/general"], ["master-definitions", "settings/master-definitions"], ["shift-definitions", "settings/shifts"], ["admin", "settings/roles"], ["consumption-variance", reports[4]], ["lot-traceability", reports[5]]]) {
    const f = await phase3Fixture({ deniedView }); assert.equal((await f.request(path)).status, 403, path);
  }
  const operator = await phase3Fixture({ userId: "operator", roleTitle: "اپراتور", managePurchase: false });
  for (const path of reports) assert.equal((await operator.request(path)).status, 403, path);
});

test("production aggregations retain stages and compute the full cohort before pagination", async () => {
  const f = await phase3Fixture();
  const body = await (await f.request("reports/production?from=2026-11-02&to=2026-11-02&limit=1")).json();
  assert.equal(body.data.length, 1);
  assert.equal(body.data[0].formType, "production");
  assert.equal(body.data[0].totalCount, 12);
  assert.equal(body.data[0].acceptedCount, 10);
  assert.equal(body.data[0].repairedCount, 1);
  assert.equal(body.data[0].scrapCount, 1);
  const injection = await (await f.request("reports/production?formType=injection")).json();
  assert.equal(injection.data[0].totalCount, 100);
});

test("daily production grouping includes timestamped records in the same stored calendar day", async () => {
  const f = await phase3Fixture(); f.db.exec("PRAGMA query_only=OFF");
  f.insert("workflow_records", { id: "timed-flow", form_type: "production", product_name: "Product", module_name: "assembly", work_date: "2026-11-02T15:00:00.000Z", total_count: 6, accepted_count: 5, scrap_count: 1 });
  f.db.exec("PRAGMA query_only=ON");
  const body = await (await f.request("reports/production?from=2026-11-02&to=2026-11-02&limit=1")).json();
  assert.equal(body.data[0].workDate, "2026-11-02");
  assert.equal(body.data[0].totalCount, 18);
  assert.equal(body.data[0].acceptedCount, 15);
  assert.equal(body.data[0].recordCount, 3);
});

test("report stock ACLs, purchase record scope and mixed units match their source permissions", async () => {
  const f = await phase3Fixture({ userId: "supervisor", roleTitle: "سرپرست تولید", managePurchase: false });
  f.db.exec("PRAGMA query_only=OFF"); f.db.prepare("INSERT INTO warehouse_user_access VALUES ('w1','supervisor',1)").run(); f.db.exec("PRAGMA query_only=ON");
  const stock = await (await f.request("reports/inventory")).json();
  assert.equal(stock.data.length, 2);
  assert.deepEqual(stock.data.map((row) => [row.itemName, row.unit, row.onHandQty]).sort(), [["Material", "گرم", 100], ["Part", "عدد", 8]]);
  assert.deepEqual((await (await f.request("reports/inventory?warehouseId=w2")).json()).data, []);
  const purchase = await (await f.request("reports/purchases")).json();
  assert.equal(purchase.data.reduce((sum, row) => sum + row.requestCount, 0), 1);
  const summary = await (await f.request("reports/summary")).json();
  assert.equal(summary.data[0].stockRows, 3);
  assert.equal(summary.data[0].purchaseRequests, 1);
  assert.equal(summary.data[0].workflowRecords, 2);
});

test("summary reads all authorized rows rather than the first API page", async () => {
  const f = await phase3Fixture(); f.db.exec("PRAGMA query_only=OFF");
  for (let i = 0; i < 101; i++) f.insert("workflow_records", { id: `extra-${i}`, form_type: "production", product_name: "Product", work_date: "2026-11-02" });
  f.db.exec("PRAGMA query_only=ON");
  const body = await (await f.request("reports/summary?limit=1")).json();
  assert.equal(body.data[0].workflowRecords, 104);
  assert.equal(body.data[0].stockRows, 4);
  assert.equal(body.data[0].purchaseRequests, 4);
});

test("settings expose only operational categories, shift timing and permission metadata, never HR or secrets", async () => {
  const f = await phase3Fixture();
  const general = (await (await f.request("settings/general")).json()).data[0];
  assert.deepEqual(Object.keys(general).sort(), ["apiVersion", "appVersion", "direction", "font", "id", "locale", "service", "timeZone"]);
  assert.equal(general.timeZone, "Asia/Tehran");
  assert.equal(general.font, "BPA-Vazir");
  const definitions = (await (await f.request("settings/master-definitions")).json()).data;
  assert.deepEqual(definitions.map((row) => row.id), ["def1"]);
  assert.deepEqual((await (await f.request("settings/master-definitions?category=marital_status")).json()).data, []);
  const shift = (await (await f.request("settings/shifts")).json()).data[0];
  assert.equal(shift.breakMinutes, 60);
  const roles = (await (await f.request("settings/roles")).json()).data;
  assert.equal(roles.some((row) => ["payroll", "finance", "api-keys"].includes(row.viewId)), false);
  for (const path of settings) {
    const text = await (await f.request(path)).text();
    for (const forbidden of [privateValue, "hourlyRate", "secretJson", "password", "pinHash", "tokenHash", "apiKey", "iban", "family", "salary"]) assert.equal(text.includes(forbidden), false, `${path}: ${forbidden}`);
  }
});

test("consumption variance uses the explicit order, its BOM and recorded quantities; unknown values remain null", async () => {
  const f = await phase3Fixture();
  const body = await (await f.request(reports[4])).json();
  const assembly = body.data.find((row) => row.bomLineId === "line1");
  assert.equal(assembly.basisQty, 11); assert.equal(assembly.standardQty, 22); assert.equal(assembly.actualQty, 24); assert.equal(assembly.varianceQty, 2);
  const packing = body.data.find((row) => row.bomLineId === "line2");
  assert.equal(packing.basisQty, 8); assert.equal(packing.standardQty, 2); assert.equal(packing.actualQty, 3); assert.equal(packing.varianceQty, 1);
  const unknown = body.data.find((row) => row.bomLineId === "line3");
  assert.equal(unknown.standardQty, null); assert.equal(unknown.varianceQty, null);
  assert.equal((await f.request("reports/consumption-variance")).status, 400);
  assert.deepEqual((await (await f.request("reports/consumption-variance?orderId=missing")).json()).data, []);
});
test('v1 variance retains old label actuals and excludes only a persisted matching label and BOM',async t=>{
 const f=await phase3Fixture();t.after(()=>f.db.close());
 f.db.exec('PRAGMA query_only=OFF');
 f.insert('bom_lines',{id:'AUTH-L',bom_revision_id:'bom1',section:'بسته‌بندی',item_name:'برچسب اصالت',item_code:'EL006',quantity:'1',unit:'عدد'});
 for(const [id,bomRevisionId,packedQty] of [['PACK-NEW','bom1',13],['PACK-OTHER','other-revision',3]]){
  f.insert('packaging_batches',{id,source_workflow_record_id:'flow1',bom_revision_id:bomRevisionId,packed_qty:packedQty});
  f.insert('packaging_carton_stages',{packaging_batch_id:id,recipe_json:JSON.stringify({authenticityExcludedBomLineIds:['AUTH-L','AUTH-L']}),declared_qty:packedQty});
 }
 f.insert('packaging_consumptions',{id:'AUTH-OLD',bom_line_id:'AUTH-L',item_name:'برچسب اصالت',unit:'عدد',quantity:8,packaging_batch_id:'pack1'});
 f.db.exec('PRAGMA query_only=ON');
 const before=f.snapshot();
 const response=await f.request(reports[4]);
 assert.equal(response.status,200,await response.clone().text());
 const {data}=await response.json();
 const auth=data.find(row=>row.bomLineId==='AUTH-L'),regular=data.find(row=>row.bomLineId==='line2');
 assert.deepEqual([auth.basisQty,auth.standardQty,auth.actualQty,auth.varianceQty],[11,11,8,-3]);
 assert.deepEqual([regular.basisQty,regular.standardQty,regular.actualQty,regular.varianceQty],[24,6,3,-3]);
 assert.equal(f.snapshot(),before);
});
test('EL009 v1 variance applies the evidenced era and refuses mixed activity',()=>{
 const resource=load(resolve(root,'app/api/v1/_phase3-consumption.ts'),{}).consumptionReport;
 const row={id:'O:L',orderId:'O',bomLineId:'L',section:'بسته‌بندی',itemName:'لیبل',itemCode:'EL009',quantity:'1',unit:'عدد',productName:'محصول',bomRevisionId:'R',catalogItemId:'C',catalogCode:'EL009',catalogUnit:'رول',el009Policy:'owner-500-v1',el009LinePolicy:'owner-500-v1',el009Cutover:'2026-11-17 12:00:00',packagingBasis:10,packagingBasisMinCreated:'2026-11-17 12:01:00',packagingBasisMaxCreated:'2026-11-17 12:01:00',packagingBasisMissingCreated:0,packagingCount:1,packagingVisible:1,packagingActual:0.02,packagingMinUnit:'رول',packagingMaxUnit:'رول',packagingMinCreated:'2026-11-17 12:01:00',packagingMaxCreated:'2026-11-17 12:01:00',packagingMissingCreated:0};
 const actual=resource.project(row);assert.equal(actual.standardQty,0.02);assert.equal(actual.varianceQty,0);assert.equal(actual.unit,'رول');
 const mixed=resource.project({...row,el009Policy:'legacy-v1'});assert.equal(mixed.standardQty,null);assert.equal(mixed.varianceQty,null);assert.equal(mixed.status,'unconfigured');
 const identityConflict=resource.project({...row,catalogCode:'OTHER'});assert.equal(identityConflict.standardQty,null);assert.equal(identityConflict.status,'unconfigured');
});
test('v1 variance excludes cancelled production from both production and packing basis',async()=>{
 const f=await phase3Fixture();f.db.exec('PRAGMA query_only=OFF');
 f.insert('workflow_records',{id:'CANCELLED-FLOW',form_type:'production',work_order_code:'ORD1',accepted_count:100,repaired_count:1,result:'cancelled'});
 f.insert('packaging_batches',{id:'CANCELLED-PACK',source_workflow_record_id:'CANCELLED-FLOW',packed_qty:300});f.db.exec('PRAGMA query_only=ON');
 const body=await(await f.request(reports[4])).json(),assembly=body.data.find(r=>r.bomLineId==='line1'),packing=body.data.find(r=>r.bomLineId==='line2');
 assert.equal(assembly.basisQty,11);assert.equal(packing.basisQty,8);
});
test('EL009 v1 real SQL tracks current policy and suppresses mixed old/new standard',async()=>{
 const f=await phase3Fixture();f.db.exec('PRAGMA query_only=OFF');
 f.insert('inventory_catalog',{id:'EL-C',code:'EL009',name:'لیبل',base_unit:'رول'});
 f.insert('bom_lines',{id:'EL-L',bom_revision_id:'bom1',section:'بسته‌بندی',item_name:'لیبل',item_code:'EL009',catalog_item_id:'EL-C',quantity:'1',unit:'عدد'});
 f.insert('el009_order_policy',{order_id:'order1',policy:'owner-500-v1',reason:'test'});f.insert('el009_line_policy',{line_id:'EL-L',policy:'owner-500-v1'});f.insert('el009_policy_cutover',{id:'owner-500-v1',applied_at:'2026-11-17 12:00:00',reason:'test'});
 f.insert('packaging_consumptions',{id:'EL-PC',packaging_batch_id:'pack1',bom_line_id:'EL-L',inventory_item_id:'stock1',item_name:'لیبل',unit:'رول',quantity:0.016,created_at:'2026-11-17 12:01:00'});
 f.db.exec("UPDATE packaging_batches SET created_at='2026-11-17 12:01:00' WHERE id='pack1';PRAGMA query_only=ON");let response=await f.request(reports[4]);assert.equal(response.status,200);let line=(await response.json()).data.find(x=>x.bomLineId==='EL-L');assert.equal(line.standardQty,0.016);assert.equal(line.varianceQty,0);
 f.db.exec("PRAGMA query_only=OFF;UPDATE el009_order_policy SET policy='legacy-v1' WHERE order_id='order1';PRAGMA query_only=ON");response=await f.request(reports[4]);assert.equal(response.status,200);line=(await response.json()).data.find(x=>x.bomLineId==='EL-L');assert.equal(line.standardQty,null);assert.equal(line.varianceQty,null);assert.equal(line.status,'unconfigured');
});
test('EL009 v1 with hidden warehouse consumption never reports a false complete standard',async()=>{
 const f=await phase3Fixture({userId:'supervisor',roleTitle:'سرپرست تولید بسته‌بندی',managePurchase:false});f.db.exec('PRAGMA query_only=OFF');
 f.db.prepare("INSERT INTO warehouse_user_access VALUES ('w1','supervisor',1)").run();
 f.insert('inventory_catalog',{id:'EL-C',code:'EL009',name:'لیبل',base_unit:'رول'});f.insert('bom_lines',{id:'EL-L',bom_revision_id:'bom1',section:'بسته‌بندی',item_name:'لیبل',item_code:'EL009',catalog_item_id:'EL-C',quantity:'1',unit:'عدد'});
 f.insert('el009_order_policy',{order_id:'order1',policy:'owner-500-v1',reason:'test'});f.insert('el009_line_policy',{line_id:'EL-L',policy:'owner-500-v1'});f.insert('el009_policy_cutover',{id:'owner-500-v1',applied_at:'2026-11-17 12:00:00',reason:'test'});
 f.insert('packaging_consumptions',{id:'EL-PC',packaging_batch_id:'pack1',bom_line_id:'EL-L',inventory_item_id:'stock4',item_name:'لیبل',unit:'رول',quantity:0.016,created_at:'2026-11-17 12:01:00'});
 f.db.exec("UPDATE packaging_batches SET created_at='2026-11-17 12:01:00' WHERE id='pack1';PRAGMA query_only=ON");
 const response=await f.request(reports[4]);assert.equal(response.status,200);const line=(await response.json()).data.find(x=>x.bomLineId==='EL-L');assert.equal(line.status,'incomplete_scope');assert.equal(line.standardQty,null);assert.equal(line.actualQty,null);assert.equal(line.varianceQty,null);
});

test("unit conflicts in recorded consumption cannot become a guessed variance", async () => {
  const f = await phase3Fixture(); f.db.exec("PRAGMA query_only=OFF");
  f.db.prepare("UPDATE assembly_consumptions SET unit='گرم' WHERE id='ac1'").run(); f.db.exec("PRAGMA query_only=ON");
  const body = await (await f.request(reports[4])).json();
  const row = body.data.find((item) => item.bomLineId === "line1");
  assert.equal(row.actualQty, null); assert.equal(row.varianceQty, null); assert.equal(row.status, "unit_mismatch");
});

test("partial warehouse access cannot produce a falsely complete consumption variance", async () => {
  const f = await phase3Fixture({ userId: "supervisor", roleTitle: "سرپرست تولید بسته‌بندی", managePurchase: false });
  f.db.exec("PRAGMA query_only=OFF");
  f.db.prepare("INSERT INTO warehouse_user_access VALUES ('w1','supervisor',1)").run();
  f.insert("cleanroom_material_request_lines", { id: "cl-hidden", request_id: "clean1", bom_line_id: "line1", item_name: "Part", unit: "عدد", inventory_item_id: "stock4", requested_qty: 1000 });
  f.insert("assembly_consumptions", { id: "ac-hidden", workflow_record_id: "flow1", production_order_id: "order1", cleanroom_request_id: "clean1", request_line_id: "cl-hidden", item_name: "Part", unit: "عدد", quantity: 1000 });
  f.db.exec("PRAGMA query_only=ON");
  const before = f.snapshot();
  const response = await f.request(reports[4]); assert.equal(response.status, 200);
  const row = (await response.json()).data.find((item) => item.bomLineId === "line1");
  assert.equal(row.actualQty, null); assert.equal(row.varianceQty, null); assert.equal(row.status, "incomplete_scope");
  assert.equal(f.snapshot(), before);
});

test("invalid BOM quantity text is unknown and is never echoed as an arbitrary credential-bearing string", async () => {
  const f = await phase3Fixture(); f.db.exec("PRAGMA query_only=OFF");
  f.db.prepare("UPDATE bom_lines SET quantity=? WHERE id='line3'").run(privateValue); f.db.exec("PRAGMA query_only=ON");
  const response = await f.request(reports[4]); const text = await response.text();
  assert.equal(text.includes(privateValue), false);
  assert.equal(JSON.parse(text).data.find((row) => row.bomLineId === "line3").bomQuantity, null);
});

test("settings detail lookup keeps category and permission allowlists intact", async () => {
  const f = await phase3Fixture();
  for (const [path, id] of [["settings/master-definitions", "def1"], ["settings/shifts", "shift1"], ["settings/roles", "role-plan"]]) {
    const response = await f.request(`${path}/${id}`); assert.equal(response.status, 200);
    assert.equal((await response.json()).data.id, id);
  }
  for (const path of ["settings/master-definitions/def2", "settings/master-definitions/def3", "settings/roles/role-private", "settings/roles/role-key", "settings/general/secret"]) assert.equal((await f.request(path)).status, 404, path);
});

test("Lot tracing follows explicit packaging links and emits only safe events, with no fallback to another Lot", async () => {
  const f = await phase3Fixture();
  const body = await (await f.request(reports[5])).json();
  const ids = body.data.map((row) => row.sourceId);
  for (const id of ["plan1", "flow1", "release1", "pack1", "sterile1", "qc1", "mov1"]) assert.ok(ids.includes(id), id);
  assert.equal(ids.includes("sterile2"), false);
  assert.equal((await f.request("reports/lot-traceability")).status, 400);
  assert.deepEqual((await (await f.request("reports/lot-traceability?lot=missing")).json()).data, []);
  assert.equal(JSON.stringify(body).includes(privateValue), false);
});

test("an unknown packaging input Lot never expands a trace to unrelated blank-Lot records", async () => {
  const f = await phase3Fixture(); f.db.exec("PRAGMA query_only=OFF");
  f.db.prepare("UPDATE packaging_batches SET source_lot='' WHERE id='pack1'").run();
  f.insert("production_plans", { id: "unrelated-plan", plan_code: "UNRELATED", product_name: "Unrelated", lot_number: "", target_count: 1000 });
  f.insert("inventory_movements", { id: "unrelated-movement", warehouse_id: "w1", item_name: "Unrelated", unit: "عدد", quantity: 1000, lot_number: "", movement_date: "2026-11-02" });
  f.db.exec("PRAGMA query_only=ON");
  const body = await (await f.request(reports[5])).json();
  for (const id of ["unrelated-plan", "unrelated-movement", "flow2", "flow3", "release2"]) assert.equal(body.data.some((row) => row.sourceId === id), false, id);
});

test("report/settings paging, bound filters and denied arbitrary projections remain safe", async () => {
  const f = await phase3Fixture();
  const page = await (await f.request("settings/roles?limit=1")).json();
  assert.equal(page.data.length, 1); assert.ok(page.nextCursor);
  assert.notEqual((await (await f.request(`settings/roles?limit=1&cursor=${page.nextCursor}`)).json()).data[0].id, page.data[0].id);
  assert.deepEqual((await (await f.request("settings/master-definitions?category=%27%20OR%201%3D1--")).json()).data, []);
  for (const path of ["settings/general?fields=apiKey", "settings/roles?include=users", "reports/production?limit=101", "reports/purchases?status=a&status=b", "reports/production?from=2026-11-03&to=2026-11-02"]) assert.equal((await f.request(path)).status, 400, path);
  for (const path of ["settings/secrets", "settings/keys", "settings/payroll", "reports/payroll"]) assert.equal((await f.request(path)).status, 404, path);
});

test("reports and settings share the 60/min budget and audit every attempt without query or secret values", async () => {
  const f = await phase3Fixture();
  for (let i = 0; i < 60; i++) assert.equal((await f.request(i % 2 ? "settings/general" : "reports/summary")).status, 200);
  const response = await f.request("settings/shifts"); assert.equal(response.status, 429); assert.ok(Number(response.headers.get("retry-after")) > 0);
  assert.equal(f.store.logs().length, 61);
  for (const value of [token, privateValue, "authorization"]) assert.equal(JSON.stringify(f.store.logs()).includes(value), false);
  assert.equal(f.snapshot(), f.before);
});

test("two independent handlers keep the shared quota under concurrent report/settings calls", async () => {
  const store = new Store(); const a = await phase3Fixture({ store }); const b = await phase3Fixture({ store });
  const responses = await Promise.all(Array.from({ length: 70 }, (_, i) => (i % 2 ? a : b).request(i % 2 ? "reports/summary" : "settings/general")));
  assert.equal(responses.filter((r) => r.status === 200).length, 60); assert.equal(responses.filter((r) => r.status === 429).length, 10); assert.equal(store.logs().length, 70);
});

test("invalid credentials, denied methods and unavailable audit fail closed with no database writes", async () => {
  const f = await phase3Fixture();
  assert.equal((await f.request("settings/general", { auth: "" })).status, 401);
  assert.equal((await f.request("reports/summary", { method: "POST" })).status, 405);
  f.store.fail = true; assert.equal((await f.request("settings/general")).status, 503);
  assert.equal(f.snapshot(), f.before);
});

test("report/settings scopes are provisioned only with matching view permission and never return stored credentials", async () => {
  const f = await phase3Fixture(); f.db.exec("PRAGMA query_only=OFF");
  const d1 = { prepare(sql) { const stmt = f.db.prepare(sql); let args = []; return { bind(...values) { args = values; return this; }, async first() { return stmt.get(...args); }, async all() { return { results: stmt.all(...args) }; }, async run() { return stmt.run(...args); } }; } };
  const auth = load(resolve(root, "db/auth.ts"), { ...f.overrides, "./runtime-schema": { getRuntimeD1: () => d1 } });
  const user = { id: "usr-milad-zamani", roleTitle: "مدیر تولید" };
  for (const scope of ["reports:read", "settings:read"]) {
    const created = await auth.createApiToken(user, "phase3", [scope]); const saved = f.db.prepare("SELECT * FROM api_access_tokens WHERE id=?").get(created.id);
    assert.deepEqual(JSON.parse(saved.scopes), [scope]); assert.equal(JSON.stringify(saved).includes(created.token), false);
  }
  f.db.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id IN ('reports','admin')").run();
  for (const scope of ["reports:read", "settings:read", "settings:write", "payroll:read", "keys:read"]) await assert.rejects(() => auth.createApiToken(user, "denied", [scope]));
});
