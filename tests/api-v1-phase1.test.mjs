import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { apiTokenUseStub } from "./helpers/api-token-last-used.mjs";

const nativeRequire = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const routeFile = resolve(root, "app/api/v1/[...resource]/route.ts");
const ratePolicyFile = resolve(root, "app/api/v1/_phase1-policy.ts");
const secret = "PRIVATE-SALARY-IBAN-FAMILY";
const token = `bpa_live_${"a".repeat(48)}`;

// Real SQL is executed read-only; only the external object-store boundary is doubled.
class ObjectStore {
  objects = new Map();
  fail = false;
  reads = 0;
  maxReads = Infinity;
  async get(key) {
    if (++this.reads > this.maxReads) throw new Error("subrequest budget exhausted");
    if (this.fail) throw new Error("storage unavailable");
    const entry = this.objects.get(key);
    return entry ? { etag: entry.etag, json: async () => JSON.parse(entry.body) } : null;
  }
  async list({ prefix }) {
    if (++this.reads > this.maxReads) throw new Error("subrequest budget exhausted");
    if (this.fail) throw new Error("storage unavailable");
    return { truncated: false, objects: [...this.objects].filter(([key]) => key.startsWith(prefix)).map(([key, entry]) => ({ key, etag: entry.etag, customMetadata: entry.customMetadata })) };
  }
  async put(key, body, options = {}) {
    if (this.fail) throw new Error("storage unavailable");
    const current = this.objects.get(key);
    const condition = options.onlyIf;
    if (condition?.etagMatches && current?.etag !== condition.etagMatches) return null;
    if (condition?.etagDoesNotMatch === "*" && current) return null;
    const entry = { body: String(body), etag: crypto.randomUUID(), customMetadata: options.customMetadata };
    this.objects.set(key, entry);
    return { etag: entry.etag };
  }
  logs() {
    return [...this.objects].filter(([key]) => key.startsWith("api-v1/audit/")).map(([, value]) => JSON.parse(value.body));
  }
}

function loadModule(file, overrides, cache = new Map(), leaseClock = Date) {
  assert.ok(existsSync(file), `phase 1 implementation missing: ${file}`);
  if (cache.has(file)) return cache.get(file).exports;
  const loadedModule = { exports: {} };
  cache.set(file, loadedModule);
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: file + ".ts",
  }).outputText;
  vm.runInNewContext(code, {
    module: loadedModule, exports: loadedModule.exports,
    require(name) {
      if (Object.hasOwn(overrides, name)) return overrides[name];
      if (name.startsWith("node:")) return nativeRequire(name);
      assert.ok(name.startsWith("."), "unexpected dependency: " + name);
      const target = resolve(dirname(file), name);
      const resolvedFile = [target, target + ".ts", target + ".mjs", target + ".js"].find(existsSync);
      assert.ok(resolvedFile, "missing dependency: " + name);
      return loadModule(resolvedFile, overrides, cache, leaseClock);
    },
    Request, Response, Headers, URL, TextEncoder, Uint8Array, crypto, Date: file === ratePolicyFile ? leaseClock : Date, console,
    setTimeout, clearTimeout,
  }, { filename: file });
  return loadedModule.exports;
}

async function fixture({ scopes = ["warehouse:read", "bom:read"], roleView = 1, revoked = "", expires = "2099-01-01T00:00:00.000Z", store = new ObjectStore(), leaseClock = Date } = {}) {
  assert.ok(existsSync(routeFile), "phase 1 catch-all route must exist");
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE api_access_tokens (id TEXT PRIMARY KEY, user_id TEXT, label TEXT, token_hash TEXT, token_prefix TEXT, revoked_at TEXT DEFAULT '', last_used_at TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE factory_users (id TEXT PRIMARY KEY, username TEXT, display_name TEXT, role_title TEXT, email TEXT, is_active INTEGER);
    CREATE TABLE role_permissions (role_title TEXT, view_id TEXT, can_view INTEGER, can_record INTEGER, can_edit INTEGER, can_approve INTEGER);
    CREATE TABLE user_permission_overrides (user_id TEXT, view_id TEXT, can_view INTEGER, can_record INTEGER, can_edit INTEGER, can_approve INTEGER);
    CREATE TABLE warehouse_user_access (warehouse_id TEXT, user_id TEXT, can_view INTEGER);
    CREATE TABLE warehouses (id TEXT PRIMARY KEY, code TEXT, name TEXT, warehouse_type TEXT, keeper_user_id TEXT, is_active INTEGER);
    CREATE TABLE inventory_catalog (id TEXT PRIMARY KEY, code TEXT, name TEXT, category TEXT, base_unit TEXT, barcode TEXT, is_active INTEGER, description TEXT);
    CREATE TABLE inventory_items (id TEXT PRIMARY KEY, warehouse_id TEXT, catalog_item_id TEXT, item_name TEXT, barcode TEXT, item_category TEXT, unit TEXT, lot_number TEXT, current_qty REAL, min_qty REAL, reorder_qty REAL, last_movement_at TEXT, salary TEXT, iban TEXT, family TEXT);
    CREATE TABLE inventory_movements (id TEXT PRIMARY KEY, movement_type TEXT, warehouse_id TEXT, item_id TEXT, item_name TEXT, unit TEXT, quantity REAL, lot_number TEXT, movement_date TEXT, reference_no TEXT, created_at TEXT, notes TEXT);
    CREATE TABLE warehouse_transfers (id TEXT PRIMARY KEY, transfer_no TEXT, status TEXT, source_warehouse_id TEXT, target_warehouse_id TEXT, item_id TEXT, item_name TEXT, unit TEXT, quantity REAL, lot_number TEXT, requested_at TEXT, dispatched_at TEXT, received_at TEXT, qc_status TEXT);
    CREATE TABLE inventory_counts (id TEXT PRIMARY KEY, count_no TEXT, warehouse_id TEXT, warehouse_name TEXT, count_date TEXT, status TEXT, submitted_at TEXT, approved_at TEXT, updated_at TEXT);
    CREATE TABLE cleanroom_material_requests (id TEXT PRIMARY KEY, request_no TEXT, production_order_id TEXT, order_code TEXT, product_name TEXT, bom_revision_id TEXT, bom_revision_no INTEGER, cleanroom_warehouse_id TEXT, status TEXT, needed_date TEXT, completed_at TEXT, created_at TEXT);
    CREATE TABLE products (id TEXT PRIMARY KEY, code TEXT, name TEXT, family TEXT, variant TEXT, bom_status TEXT, is_active INTEGER, created_at TEXT);
    CREATE TABLE bom_revisions (id TEXT PRIMARY KEY, product_id TEXT, revision_no INTEGER, status TEXT, bom_name TEXT, created_at TEXT, notes TEXT);
    CREATE TABLE bom_lines (id TEXT PRIMARY KEY, bom_revision_id TEXT, section TEXT, item_name TEXT, item_code TEXT, catalog_item_id TEXT, quantity TEXT, unit TEXT, notes TEXT);
    INSERT INTO factory_users VALUES ('u1','operator','Operator','warehouse operator','private@example.invalid',1);
    INSERT INTO warehouses VALUES ('w1','W1','Allowed','raw','other',1),('w2','W2','Hidden','raw','other',1);
    INSERT INTO warehouse_user_access VALUES ('w1','u1',1);
    INSERT INTO inventory_catalog VALUES ('c1','C1','Item','raw','عدد','',1,'${secret}');
    INSERT INTO inventory_items VALUES ('i1','w1','c1','Item','','raw','عدد','L1',12,2,5,'2026-11-01','${secret}','${secret}','${secret}'),('i2','w2','c1','Hidden','','raw','عدد','L2',99,0,0,'','','','');
    INSERT INTO inventory_movements VALUES ('m1','in','w1','i1','Item','عدد',12,'L1','2026-11-01','REF','2026-11-01','${secret}');
    INSERT INTO warehouse_transfers VALUES ('t1','T1','requested','w1','w2','i1','Item','عدد',1,'L1','2026-11-01','','','not_required');
    INSERT INTO inventory_counts VALUES ('ic1','IC1','w1','Allowed','2026-11-01','draft','','','2026-11-01');
    INSERT INTO cleanroom_material_requests VALUES ('cr1','CR1','o1','O1','Product','b1',1,'w1','requested','2026-11-01','','2026-11-01');
    INSERT INTO products VALUES ('p1','P1','Product','product family','v1','ready',1,'2026-11-01');
    INSERT INTO bom_revisions VALUES ('b1','p1',1,'active','BOM1','2026-11-01','${secret}');
    INSERT INTO bom_lines VALUES ('l1','b1','packing','Item','C1','c1','۱/۴','عدد','${secret}');
  `);
  const migration = resolve(root, "drizzle/0046_api_v1_scopes.sql");
  assert.ok(existsSync(migration), "additive scope migration must exist");
  db.exec(readFileSync(migration, "utf8"));
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
  db.prepare("INSERT INTO api_access_tokens (id,user_id,label,token_hash,token_prefix,revoked_at,scopes,expires_at) VALUES (?,?,?,?,?,?,?,?)")
    .run("key1", "u1", "test", hash, "bpa_live_aaa", revoked, JSON.stringify(scopes), expires);
  for (const view of ["warehouse", "bom", "transfer", "inventory-counts", "cleanroom-requests", "material-needs"]) {
    db.prepare("INSERT INTO role_permissions VALUES (?,?,?,0,0,0)").run("warehouse operator", view, roleView);
  }
  const statements = [];
  const d1 = {
    prepare(sql) {
      statements.push(sql);
      const usage = apiTokenUseStub(sql);
      if (usage) return usage;
      assert.match(sql, /^\s*SELECT\b/i, "GET attempted a database write or schema action");
      const stmt = db.prepare(sql);
      let bindings = [];
      return {
        bind(...values) { bindings = values; return this; },
        async all() { return { results: stmt.all(...bindings) }; },
        async first() { return stmt.get(...bindings) ?? null; },
        async run() { assert.fail("GET called run()"); },
      };
    },
    async batch() { assert.fail("GET called batch()"); },
  };
  const overrides = {
    "cloudflare:workers": { env: { BPA_FILES: store } },
    "../../../../db/runtime-schema": { getRuntimeD1: () => d1 },
    "../../../db/runtime-schema": { getRuntimeD1: () => d1 },
    "./runtime-schema": { getRuntimeD1: () => d1 },
    "./audit": { writeAudit: async () => assert.fail("GET wrote business audit") },
  };
  const route = loadModule(routeFile, overrides, new Map(), leaseClock);
  const snapshot = () => [...db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()]
    .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]);
  const before = JSON.stringify(snapshot());
  db.exec("PRAGMA query_only=ON");
  async function request(path, { auth = token, method = "GET", handler = route } = {}) {
    const headers = auth ? { authorization: `Bearer ${auth}` } : {};
    const req = new Request(`https://erp.invalid/api/v1/${path}`, { method, headers });
    return handler[method](req);
  }
  return { db, route, request, store, statements, overrides, snapshot, before };
}

const warehousePaths = ["warehouses", "inventory-catalog", "inventory-items", "inventory-movements", "warehouse-transfers", "inventory-counts", "cleanroom-material-requests"];
const bomPaths = ["products", "bom-revisions", "bom-revisions/b1/lines", "material-needs?bomRevisionId=b1&targetCount=8"];

function configurePermissions(f, sql) {
  f.db.exec("PRAGMA query_only=OFF");
  try { f.db.exec(sql); } finally { f.db.exec("PRAGMA query_only=ON"); }
}

test("owner permissions: a personal denial immediately closes an existing key's list and detail", async () => {
  const f = await fixture();
  configurePermissions(f, "UPDATE factory_users SET id='usr-milad-zamani'; UPDATE api_access_tokens SET user_id='usr-milad-zamani'");
  assert.equal((await f.request("inventory-items")).status, 200);
  configurePermissions(f, "INSERT INTO user_permission_overrides VALUES ('usr-milad-zamani','warehouse',0,0,0,0)");
  for (const path of ["inventory-items", "inventory-items/i1"]) {
    assert.equal((await f.request(path)).status, 403, path);
  }
});

test("owner permissions: personal allow uses the authoritative resolver and keeps warehouse rows scoped", async () => {
  const f = await fixture({ roleView: 0 });
  configurePermissions(f, "INSERT INTO user_permission_overrides VALUES ('u1','warehouse',1,0,0,0)");
  const response = await f.request("inventory-items");
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data.map(row => row.id), ["i1"]);
  assert.equal((await f.request("inventory-items/i2")).status, 404);
  assert.equal((await f.request("products")).status, 403);
});

test("owner permissions: reports require every source's effective grant and the token source scope", async () => {
  const f = await fixture({ scopes: ["warehouse:read", "reports:read"] });
  configurePermissions(f, `UPDATE factory_users SET role_title='مدیر تولید';
    UPDATE role_permissions SET role_title='مدیر تولید';
    INSERT INTO role_permissions VALUES ('مدیر تولید','reports',1,0,0,0);
    INSERT INTO user_permission_overrides VALUES ('u1','warehouse',0,0,0,0)`);
  assert.equal((await f.request("reports/inventory")).status, 403);
  configurePermissions(f, "UPDATE user_permission_overrides SET can_view=1");
  assert.equal((await f.request("reports/inventory")).status, 200);
  configurePermissions(f, "INSERT INTO user_permission_overrides VALUES ('u1','reports',0,0,0,0)");
  assert.equal((await f.request("reports/inventory")).status, 403);
  configurePermissions(f, `UPDATE user_permission_overrides SET can_view=1;
    UPDATE api_access_tokens SET scopes='["reports:read"]'`);
  assert.equal((await f.request("reports/inventory")).status, 403);
});

test("owner permissions: unavailable personal grants fail closed before business rows are read", async () => {
  const f = await fixture();
  configurePermissions(f, "DROP TABLE user_permission_overrides");
  assert.equal((await f.request("inventory-items")).status, 503);
  assert.equal(f.statements.some(sql => /FROM inventory_items r/i.test(sql)), false);
});

test("owner permissions: universal purchase entry does not widen bearer reads or imply module access", async () => {
  const f = await fixture({ scopes: ["purchase:read", "production:read"] });
  configurePermissions(f, `UPDATE factory_users SET id='usr-azizi';
    UPDATE api_access_tokens SET user_id='usr-azizi';
    INSERT INTO role_permissions VALUES ('warehouse operator','purchase',0,0,0,0),('warehouse operator','module',0,0,0,0)`);
  const auth = loadModule(resolve(root, "db/auth.ts"), f.overrides);
  const user = { id: "usr-azizi", displayName: "Synthetic", roleTitle: "warehouse operator" };
  const session = await auth.permissionsForUser(user);
  const bearer = await auth.permissionsForUser(user, undefined, true, false);
  // Only the purchase-request entry point is a session default; module/forms access for these accounts
  // moved from account ids to role_permissions (JK4, migration 0129), so it no longer widens anything.
  assert.equal(session.find(row => row.viewId === "purchase").canView, 1, "purchase");
  assert.equal(bearer.find(row => row.viewId === "purchase").canView, 0, "purchase");
  for (const permissions of [session, bearer]) assert.equal(permissions.find(row => row.viewId === "module").canView, 0, "module");
  for (const path of ["purchase-requests", "module-records"]) assert.equal((await f.request(path)).status, 403, path);
});

test("owner permissions: a missing or inactive token account cannot read with an old key", async () => {
  for (const sql of ["DELETE FROM factory_users", "UPDATE factory_users SET is_active=0"]) {
    const f = await fixture();
    configurePermissions(f, sql);
    assert.equal((await f.request("inventory-items")).status, 401);
    assert.equal(f.statements.some(statement => /FROM inventory_items r/i.test(statement)), false);
  }
});

test("owner permissions: an audit-role holder gets only the role's explicit grants, never the protected system-owner scope", async () => {
  const f = await fixture();
  configurePermissions(f, `UPDATE factory_users SET role_title='ممیز جامع سامانه';
    UPDATE role_permissions SET role_title='ممیز جامع سامانه';
    INSERT INTO user_permission_overrides VALUES ('u1','warehouse',1,1,1,1)`);
  // JK4: access follows role_permissions. The fixture role only has the rows it was given, so the
  // read is allowed, but the protected owner scope is not implied by the role title.
  assert.equal((await f.request("inventory-items")).status, 200);
  const auth = loadModule(resolve(root, "db/auth.ts"), f.overrides);
  const rows = await auth.permissionsForUser({ id: "u1", displayName: "Synthetic", roleTitle: "ممیز جامع سامانه" });
  assert.equal(rows.some(row => row.viewId === "admin:system-owner" && row.canView), false);
});

test("all planned warehouse and BOM GETs run real SQL and leave the entire database unchanged", async () => {
  const f = await fixture();
  for (const path of [...warehousePaths, ...bomPaths]) {
    const response = await f.request(path);
    assert.equal(response.status, 200, `${path}: ${await response.clone().text()}`);
    const body = await response.json();
    assert.ok(Array.isArray(body.data), path);
    assert.equal(JSON.stringify(body).includes(secret), false, path);
  }
  assert.equal(JSON.stringify(f.snapshot()), f.before);
  assert.equal(f.store.logs().length, 11);
});

for (const [scopes, paths] of [[["warehouse:read"], bomPaths], [["bom:read"], warehousePaths], [[], [...warehousePaths, ...bomPaths]]]) {
  test(`keys ${JSON.stringify(scopes)} cannot cross section boundaries or inherit broad legacy access`, async () => {
    const f = await fixture({ scopes });
    for (const path of paths) assert.equal((await f.request(path)).status, 403, path);
    assert.equal(f.store.logs().length, paths.length);
  });
}

test("warehouse lists, ID lookup and filters cannot reveal a warehouse outside the user grant", async () => {
  const f = await fixture();
  const items = await (await f.request("inventory-items")).json();
  assert.deepEqual(items.data.map((row) => row.id), ["i1"]);
  assert.equal((await f.request("inventory-items/i2")).status, 404);
  assert.deepEqual((await (await f.request("inventory-items?warehouseId=w2")).json()).data, []);
  const transfer = await (await f.request("warehouse-transfers")).json();
  assert.deepEqual(transfer.data, [], "cross-warehouse transfer needs access to both ends");
});

test("a valid scope cannot bypass a removed role permission", async () => {
  const f = await fixture({ roleView: 0 });
  for (const path of [...warehousePaths, ...bomPaths]) assert.equal((await f.request(path)).status, 403, path);
});

for (const options of [{ revoked: "2026-11-01" }, { expires: "2000-01-01T00:00:00.000Z" }]) {
  test(`revoked or expired token is rejected and logged: ${JSON.stringify(options)}`, async () => {
    const f = await fixture(options);
    assert.equal((await f.request("inventory-items")).status, 401);
    assert.equal(f.store.logs()[0].status, 401);
  });
}

test("missing and unknown keys get 401 with a redacted audit event", async () => {
  const f = await fixture();
  for (const auth of ["", "bpa_live_unknown"]) assert.equal((await f.request("warehouses?iban=private-query", { auth })).status, 401);
  const logs = JSON.stringify(f.store.logs());
  assert.equal(f.store.logs().length, 2);
  for (const forbidden of [token, "private-query", "authorization", "private@example.invalid"]) assert.equal(logs.includes(forbidden), false);
});

test("the 61st request across both scopes is limited and all 61 attempts are logged", async () => {
  const f = await fixture();
  for (let i = 0; i < 60; i++) assert.equal((await f.request(i % 2 ? "products" : "warehouses")).status, 200);
  const response = await f.request("products");
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("retry-after")) > 0);
  assert.equal(f.store.logs().length, 61);
  assert.equal(f.store.logs().filter((event) => event.status === 429).length, 1);
});

test("independent handler instances share a concurrent 60-request budget", async () => {
  const store = new ObjectStore();
  const a = await fixture({ store });
  const b = await fixture({ store });
  const responses = await Promise.all(Array.from({ length: 70 }, (_, index) => (index % 2 ? a : b).request("products")));
  assert.equal(responses.filter((response) => response.status === 200).length, 60);
  assert.equal(responses.filter((response) => response.status === 429).length, 10);
  assert.equal(store.logs().length, 70);
});

test("unavailable audit/rate storage fails closed without reading business records", async () => {
  const f = await fixture();
  f.store.fail = true;
  assert.equal((await f.request("inventory-items")).status, 503);
  assert.equal(f.statements.some((sql) => /FROM inventory_items/i.test(sql)), false);
});

test("detail and pagination use stable IDs; malformed queries and SQL injection cannot broaden results", async () => {
  const f = await fixture();
  assert.equal((await f.request("inventory-items/i1")).status, 200);
  const page = await (await f.request("inventory-items?limit=1")).json();
  assert.equal(page.data.length, 1);
  assert.deepEqual((await (await f.request("inventory-items?cursor=i1")).json()).data, []);
  for (const path of ["products?limit=-1", "products?limit=101", "products?limit=NaN", "inventory-items?unknown=value"]) {
    assert.equal((await f.request(path)).status, 400, path);
  }
  assert.deepEqual((await (await f.request("inventory-items?warehouseId=%27%20OR%201%3D1--")).json()).data, []);
  assert.equal((await f.request("payroll")).status, 404);
  assert.equal((await f.request("settings/roles")).status, 403);
});

test("self-issued cursors may exceed ordinary filter length but other query values stay capped", async () => {
  const f = await fixture();
  assert.equal((await f.request("inventory-items?cursor=" + "i".repeat(201))).status, 200);
  assert.equal((await f.request("inventory-items?cursor=" + "i".repeat(2049))).status, 400);
  assert.equal((await f.request("inventory-items?warehouseId=" + "w".repeat(201))).status, 400);
});

test("material needs uses explicit revision and quantity, preserves fractions, and never invents unknown consumption", async () => {
  const f = await fixture();
  const response = await f.request("material-needs?bomRevisionId=b1&targetCount=8");
  const body = await response.json();
  assert.equal(body.data[0].requiredQty, 2);
  assert.equal(body.data[0].unit, "عدد");
  assert.equal((await f.request("material-needs")).status, 400);
  assert.equal((await f.request("material-needs?bomRevisionId=missing&targetCount=8")).status, 404);
  assert.equal((await f.request("material-needs?bomRevisionId=b1&targetCount=0")).status, 400);
});

test("unsupported methods are denied, audited, and never write or return business content", async () => {
  const f = await fixture();
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD"]) {
    const response = await f.request("inventory-items", { method });
    assert.equal(response.status, 405);
    assert.match(response.headers.get("allow"), /GET/);
  }
  assert.equal(f.store.logs().length, 5);
  assert.equal(JSON.stringify(f.snapshot()), f.before);
});

test("phase 1 keys cannot use the older unscoped production API routes", async () => {
  const f = await fixture({ scopes: ["warehouse:read"] });
  const auth = loadModule(resolve(root, "db/auth.ts"), f.overrides);
  const user = await auth.authenticateApiRequest(new Request("https://erp.invalid/api/v1/production-plans", { headers: { authorization: `Bearer ${token}` } }));
  assert.equal(user, null);
});

test("scoped key provisioning stores only the hash, allowed scopes and an expiry", async () => {
  const f = await fixture();
  f.db.exec("PRAGMA query_only=OFF");
  f.db.exec(readFileSync(resolve(root, "drizzle/0072_detailed_access.sql"), "utf8").match(/CREATE TABLE IF NOT EXISTS user_permission_overrides[\s\S]*?;/)[0]);
  const d1 = { prepare(sql) {
    const statement = f.db.prepare(sql);
    let bindings = [];
    return { bind(...values) { bindings = values; return this; },
      async first() { return statement.get(...bindings); },
      async all() { return { results: statement.all(...bindings) }; },
      async run() { return statement.run(...bindings); } };
  } };
  const auth = loadModule(resolve(root, "db/auth.ts"), { ...f.overrides, "./runtime-schema": { getRuntimeD1: () => d1 } });
  const user = { id: "u1", roleTitle: "warehouse operator" };
  const key = await auth.createApiToken(user, "integration", ["warehouse:read"], "2098-01-01T00:00:00.000Z");
  const row = f.db.prepare("SELECT * FROM api_access_tokens WHERE id=?").get(key.id);
  assert.deepEqual(JSON.parse(row.scopes), ["warehouse:read"]);
  assert.equal(row.expires_at, "2098-01-01T00:00:00.000Z");
  assert.equal(row.token_hash, Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key.token))).toString("hex"));
  assert.equal(JSON.stringify(row).includes(key.token), false);
  for (const scopes of [["payroll:read"], ["warehouse:write"], "warehouse:read", ["bom:read", 1]]) {
    await assert.rejects(() => auth.createApiToken(user, "bad", scopes));
  }
  await assert.rejects(() => auth.createApiToken(user, "expired", ["warehouse:read"], "2000-01-01"));
  f.db.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id='bom'").run();
  await assert.rejects(() => auth.createApiToken(user, "forbidden", ["bom:read"]));
  assert.equal(f.db.prepare("SELECT count(*) AS count FROM api_access_tokens").get().count, 2);
});

test("rolling leases expire after 60 seconds without a database or a process reset", async () => {
  const f = await fixture();
  const policy = loadModule(resolve(root, "app/api/v1/_phase1-policy.ts"), f.overrides);
  for (let i = 0; i < 60; i++) assert.equal((await policy.takeApiLease(f.store, "clock-key", 100_000)).allowed, true);
  assert.equal((await policy.takeApiLease(f.store, "clock-key", 159_999)).allowed, false);
  assert.equal((await policy.takeApiLease(f.store, "clock-key", 160_000)).allowed, true);
});

test("a saturated limiter returns 429 within a bounded external-read budget", async () => {
  const f = await fixture();
  for (let i = 0; i < 60; i++) assert.equal((await f.request("products")).status, 200);
  f.store.reads = 0;
  f.store.maxReads = 50;
  assert.equal((await f.request("products")).status, 429);
});

test("end-date filters include movements at the end of that date", async () => {
  const f = await fixture();
  f.db.exec("PRAGMA query_only=OFF");
  f.db.prepare("INSERT INTO inventory_movements (id,warehouse_id,movement_date) VALUES (?,?,?)").run("m2", "w1", "2026-11-01T23:59:59.000Z");
  f.db.prepare("INSERT INTO inventory_movements (id,warehouse_id,movement_date) VALUES (?,?,?)").run("m3", "w1", "2026-11-02T00:00:00.000Z");
  f.db.exec("PRAGMA query_only=ON");
  const body = await (await f.request("inventory-movements?from=2026-11-01&to=2026-11-01")).json();
  assert.deepEqual(body.data.map((row) => row.id), ["m1", "m2"]);
});

test("a collision-specific storage 429 retries another lease instead of denying available capacity", async () => {
  for (const error of [{ status: 429 }, new Error("put: Rate limit exceeded. (10058)")]) {
    const f = await fixture();
    const originalPut = f.store.put.bind(f.store);
    let collide = true;
    f.store.put = async (key, body, options) => {
      if (key.startsWith("api-v1/rate/") && collide) { collide = false; throw error; }
      return originalPut(key, body, options);
    };
    assert.equal((await f.request("products")).status, 200);
  }
});

test("conflicting BOM quantity units remain unknown rather than producing a guessed material demand", async () => {
  const f = await fixture();
  f.db.exec("PRAGMA query_only=OFF");
  f.db.prepare("UPDATE bom_lines SET quantity='۲ کیلوگرم',unit='گرم' WHERE id='l1'").run();
  f.db.exec("PRAGMA query_only=ON");
  const body = await (await f.request("material-needs?bomRevisionId=b1&targetCount=8")).json();
  assert.equal(body.data[0].requiredQty, null);
  assert.equal(body.data[0].reason, "INVALID_BOM_QUANTITY");
});

test("unsupported requests made with a valid key also consume and identify the shared request budget", async () => {
  const f = await fixture();
  for (let i = 0; i < 60; i++) assert.equal((await f.request("products", { method: "POST" })).status, 405);
  assert.equal((await f.request("warehouses")).status, 429);
  assert.equal(f.store.logs()[0].tokenId, "key1");
});

test("real local Workers R2 enforces leases and persists redacted request logs with zero SQLite writes", async () => {
  const require = createRequire(import.meta.url);
  const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
  const { Miniflare } = wranglerRequire("miniflare");
  const mf = new Miniflare({ modules: true, script: "export default { fetch() { return new Response('local test'); } };", compatibilityDate: "2026-05-22", r2Buckets: ["API_TEST"] });
  try {
    const store = await mf.getR2Bucket("API_TEST");
    let leaseNow = Date.now();
    class LeaseClock extends Date {
      static now() { return leaseNow; }
    }
    const f = await fixture({ store, leaseClock: LeaseClock });
    for (let i = 0; i < 60; i++) assert.equal((await f.request("products")).status, 200);
    assert.equal((await f.request("warehouses")).status, 429);
    leaseNow += 59_999;
    assert.equal((await f.request("warehouses")).status, 429);
    leaseNow += 1;
    assert.equal((await f.request("warehouses")).status, 200);
    const audit = await store.list({ prefix: "api-v1/audit/" });
    assert.equal(audit.objects.length, 63);
    const event = await (await store.get(audit.objects[0].key)).json();
    assert.deepEqual(Object.keys(event).sort(), ["at", "durationMs", "method", "requestId", "route", "scope", "status", "tokenId"]);
    assert.equal(JSON.stringify(f.snapshot()), f.before);
  } finally { await mf.dispose(); }
});
