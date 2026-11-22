import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { apiTokenLastUsedSql } from "./helpers/api-token-last-used.mjs";

const nativeRequire = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OLD = "2020-01-01T00:00:00.000Z";
const OTHER_OLD = "2019-01-01T00:00:00.000Z";
const REVOKED_OLD = "2018-01-01T00:00:00.000Z";
const EXPIRED_OLD = "2017-01-01T00:00:00.000Z";
const INACTIVE_OLD = "2016-01-01T00:00:00.000Z";
const WAREHOUSE_OLD = "2015-01-01T00:00:00.000Z";
const FUTURE = "2099-01-01T00:00:00.000Z";
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const token = (char) => `bpa_live_${char.repeat(48)}`;
const usedToken = token("a");
const otherToken = token("b");
const revokedToken = token("c");
const expiredToken = token("d");
const inactiveToken = token("e");
const warehouseToken = token("f");

class ObjectStore {
  objects = new Map();
  async get(key) {
    const entry = this.objects.get(key);
    return entry ? { etag: entry.etag, json: async () => JSON.parse(entry.body) } : null;
  }
  async list({ prefix }) {
    return { truncated: false, objects: [...this.objects].filter(([key]) => key.startsWith(prefix)).map(([key, entry]) => ({ key, etag: entry.etag, customMetadata: entry.customMetadata })) };
  }
  async put(key, body, options = {}) {
    const current = this.objects.get(key);
    const condition = options.onlyIf;
    if (condition?.etagMatches && current?.etag !== condition.etagMatches) return null;
    if (condition?.etagDoesNotMatch === "*" && current) return null;
    const entry = { body: String(body), etag: crypto.randomUUID(), customMetadata: options.customMetadata };
    this.objects.set(key, entry);
    return { etag: entry.etag };
  }
}

function loadModule(file, overrides, cache) {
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
      return loadModule(resolvedFile, overrides, cache);
    },
    Request, Response, Headers, URL, TextEncoder, Uint8Array, crypto, Date, console: { info() {}, error() {}, log() {} },
  }, { filename: file });
  return loadedModule.exports;
}

async function hashToken(value) {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).toString("hex");
}

async function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE api_access_tokens (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', token_hash TEXT NOT NULL,
      token_prefix TEXT NOT NULL DEFAULT '', scopes TEXT NOT NULL DEFAULT '[]', expires_at TEXT NOT NULL DEFAULT '',
      last_used_at TEXT NOT NULL DEFAULT '', revoked_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE factory_users (id TEXT PRIMARY KEY, username TEXT, display_name TEXT, role_title TEXT, email TEXT, is_active INTEGER);
    CREATE TABLE role_permissions (role_title TEXT, view_id TEXT, can_view INTEGER, can_record INTEGER, can_edit INTEGER, can_approve INTEGER);
    CREATE TABLE user_permission_overrides (user_id TEXT, view_id TEXT, can_view INTEGER, can_record INTEGER, can_edit INTEGER, can_approve INTEGER);
    CREATE TABLE production_plans (
      id TEXT PRIMARY KEY, plan_code TEXT, plan_batch_code TEXT, plan_month TEXT, product_name TEXT,
      bom_revision_id TEXT, bom_revision_no INTEGER, target_count INTEGER, start_date TEXT, due_date TEXT,
      lot_number TEXT, priority TEXT, status TEXT, created_at TEXT
    );
    CREATE TABLE products (id TEXT PRIMARY KEY, code TEXT, name TEXT, variant TEXT, bom_status TEXT, is_active INTEGER, created_at TEXT);
    CREATE TABLE workflow_records (
      id TEXT, form_type TEXT, plan_id TEXT, plan_code TEXT, work_order_code TEXT, product_name TEXT,
      bom_revision_id TEXT, bom_revision_no TEXT, work_date TEXT, shift TEXT, module_name TEXT, machine_code TEXT,
      mold_code TEXT, material_name TEXT, color_name TEXT, material_lot TEXT, qc_stage TEXT, planned_count TEXT,
      total_count TEXT, accepted_count TEXT, repaired_count TEXT, scrap_count TEXT, rejected_count TEXT, result TEXT, created_at TEXT
    );
    INSERT INTO factory_users VALUES ('usr-milad-zamani','milad','Owner','مدیر تولید','',1),('other','other','Other','مدیر تولید','',0);
    INSERT INTO production_plans VALUES ('plan1','PLAN1','','','Product','',0,8,'2026-11-02','','','','active','2026-11-02');
    INSERT INTO products VALUES ('p1','P1','Product','v1','ready',1,'2026-11-01');
    INSERT INTO workflow_records (id, form_type, plan_id, plan_code, product_name, work_date, total_count, accepted_count, created_at)
      VALUES ('flow1','production','plan1','PLAN1','Product','2026-11-02','8','7','2026-11-02');
  `);
  for (const view of ["plan", "plan:monthly", "bom", "forms"]) {
    db.prepare("INSERT INTO role_permissions VALUES (?,?,1,0,0,0)").run("مدیر تولید", view);
  }
  const rows = [
    ["key-used", "usr-milad-zamani", usedToken, ["production:read", "bom:read"], FUTURE, OLD, ""],
    ["key-other", "usr-milad-zamani", otherToken, ["production:read"], FUTURE, OTHER_OLD, ""],
    ["key-revoked", "usr-milad-zamani", revokedToken, ["production:read"], FUTURE, REVOKED_OLD, "2024-01-01T00:00:00.000Z"],
    ["key-expired", "usr-milad-zamani", expiredToken, ["production:read"], "2000-01-01T00:00:00.000Z", EXPIRED_OLD, ""],
    ["key-inactive", "other", inactiveToken, ["production:read"], FUTURE, INACTIVE_OLD, ""],
    ["key-warehouse", "usr-milad-zamani", warehouseToken, ["warehouse:read"], FUTURE, WAREHOUSE_OLD, ""],
  ];
  for (const [id, userId, value, scopes, expiresAt, lastUsedAt, revokedAt] of rows) {
    db.prepare(`INSERT INTO api_access_tokens
      (id, user_id, label, token_hash, token_prefix, scopes, expires_at, last_used_at, revoked_at, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, userId, id, await hashToken(value), value.slice(0, 17), JSON.stringify(scopes), expiresAt, lastUsedAt, revokedAt, id);
  }
  const statements = [];
  let beforeStamp = null;
  const d1 = {
    prepare(sql) {
      const statement = db.prepare(sql);
      let bindings = [];
      const wrapped = {
        bind(...values) { bindings = values; return wrapped; },
        async all() { statements.push({ sql, args: [...bindings] }); return { results: statement.all(...bindings) }; },
        async first() { statements.push({ sql, args: [...bindings] }); return statement.get(...bindings) ?? null; },
        async run() {
          const args = [...bindings];
          statements.push({ sql, args });
          if (sql === apiTokenLastUsedSql && beforeStamp) await beforeStamp(args);
          const result = db.prepare(sql).run(...args);
          return { success: true, meta: { changes: Number(result.changes) } };
        },
      };
      return wrapped;
    },
  };
  const store = new ObjectStore();
  const overrides = {
    "cloudflare:workers": { env: { BPA_FILES: store } },
    "../../../../db/runtime-schema": { getRuntimeD1: () => d1 },
    "../../../db/runtime-schema": { getRuntimeD1: () => d1 },
    "./runtime-schema": { getRuntimeD1: () => d1 },
    "./audit": { writeAudit: async () => assert.fail("data read wrote business audit") },
  };
  const cache = new Map();
  const plans = loadModule(resolve(root, "app/api/v1/production-plans/route.ts"), overrides, cache);
  const records = loadModule(resolve(root, "app/api/v1/workflow-records/route.ts"), overrides, cache);
  const catchall = loadModule(resolve(root, "app/api/v1/[...resource]/route.ts"), overrides, cache);
  const health = loadModule(resolve(root, "app/api/v1/health/route.ts"), overrides, cache);
  const auth = loadModule(resolve(root, "db/auth.ts"), overrides, cache);
  const apiAuth = loadModule(resolve(root, "db/api-v1-auth.ts"), overrides, cache);
  const times = () => Object.fromEntries(db.prepare("SELECT id, last_used_at AS lastUsedAt FROM api_access_tokens ORDER BY id").all().map((row) => [row.id, row.lastUsedAt]));
  function request(path, { auth: bearer = usedToken, method = "GET", route = plans } = {}) {
    const headers = bearer == null ? {} : { authorization: `Bearer ${bearer}` };
    return route[method](new Request(`https://erp.invalid/api/v1/${path}`, { method, headers }));
  }
  return { db, store, statements, plans, records, catchall, health, auth, apiAuth, times, request, setBeforeStamp(hook) { beforeStamp = hook; } };
}

test("successful data requests update only the matched token time shown by the token list", async () => {
  const f = await fixture();
  assert.equal(f.apiAuth.apiTokenLastUsedSql, apiTokenLastUsedSql);
  const routes = [
    ["production-plans", f.plans],
    ["workflow-records", f.records],
    ["products", f.catchall],
  ];
  for (const [path, route] of routes) {
    f.db.prepare("UPDATE api_access_tokens SET last_used_at=? WHERE id='key-used'").run(OLD);
    const before = f.times();
    const response = await f.request(path, { route });
    assert.equal(response.status, 200, `${path} ${await response.clone().text()}`);
    const listed = await f.auth.listApiTokens({ id: "usr-milad-zamani" });
    const used = listed.find((row) => row.id === "key-used");
    const other = listed.find((row) => row.id === "key-other");
    assert.match(used.lastUsedAt, ISO_TIME, path);
    assert.notEqual(used.lastUsedAt, "");
    assert.notEqual(used.lastUsedAt, OLD, path);
    assert.equal(other.lastUsedAt, OTHER_OLD, path);
    assert.equal(listed.some((row) => row.id === "key-revoked"), false);
    const after = f.times();
    for (const [id, value] of Object.entries(before)) if (id !== "key-used") assert.equal(after[id], value, `${path} ${id}`);
    const stamps = f.statements.filter((entry) => entry.sql === apiTokenLastUsedSql);
    assert.equal(stamps.at(-1).args[0], used.lastUsedAt, path);
    assert.equal(stamps.at(-1).args[1], "key-used", path);
  }
});

test("rejected requests keep the previous last_used_at", async () => {
  const f = await fixture();
  const before = f.times();
  const cases = [
    ["production-plans", { auth: null }, 401],
    ["production-plans", { auth: "nope" }, 401],
    ["production-plans", { auth: token("z") }, 401],
    ["production-plans", { auth: expiredToken }, 401],
    ["production-plans", { auth: inactiveToken }, 401],
    ["production-plans", { auth: revokedToken }, 401],
    ["production-plans", { auth: warehouseToken }, 403],
    ["production-plans?limit=0", {}, 400],
    ["production-plans/missing", {}, 404],
    ["production-plans", { method: "POST" }, 405],
  ];
  for (const [path, options, status] of cases) {
    const response = await f.request(path, options);
    assert.equal(response.status, status, path);
  }
  const legacy = await f.auth.authenticateApiRequest(new Request("https://erp.invalid/api/v1/production-plans", {
    headers: { authorization: `Bearer ${usedToken}` },
  }));
  assert.equal(legacy, null);
  assert.deepEqual(f.times(), before);
  assert.equal(f.statements.some((entry) => entry.sql === apiTokenLastUsedSql), false);
});

test("a revoked key keeps its previous time, including when revoke wins the race", async () => {
  const f = await fixture();
  const denied = await f.request("production-plans", { auth: revokedToken });
  assert.equal(denied.status, 401);
  await f.apiAuth.recordApiTokenUse("key-revoked");
  assert.equal(f.times()["key-revoked"], REVOKED_OLD);
  f.db.prepare("UPDATE api_access_tokens SET last_used_at=? WHERE id='key-used'").run(OLD);
  f.setBeforeStamp(async (args) => {
    assert.equal(args[1], "key-used");
    f.db.prepare("UPDATE api_access_tokens SET revoked_at=? WHERE id=?").run("2026-01-01T00:00:00.000Z", args[1]);
  });
  const response = await f.request("production-plans");
  assert.equal(response.status, 200);
  assert.equal(f.times()["key-used"], OLD);
  assert.equal(f.db.prepare("SELECT revoked_at FROM api_access_tokens WHERE id='key-used'").get().revoked_at, "2026-01-01T00:00:00.000Z");
  assert.equal(f.times()["key-other"], OTHER_OLD);
});

test("health does not update last_used_at", async () => {
  const f = await fixture();
  const before = f.times();
  const mark = f.statements.length;
  const response = await f.request("health", { route: f.health });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
  const rejected = await f.request("health", { route: f.health, auth: null });
  assert.equal(rejected.status, 401);
  assert.deepEqual(f.times(), before);
  assert.equal(f.statements.slice(mark).some((entry) => /\bUPDATE\b/i.test(entry.sql)), false);
});

test("handler responses that are not success leave the previous time unchanged", async () => {
  const f = await fixture();
  const originalPut = f.store.put.bind(f.store);
  f.store.put = async (key, body, options) => {
    if (String(key).startsWith("api-v1/audit/")) throw new Error("audit down");
    return originalPut(key, body, options);
  };
  const beforeAudit = f.times();
  const unavailable = await f.request("production-plans");
  assert.equal(unavailable.status, 503);
  assert.deepEqual(f.times(), beforeAudit);
  const limitedFixture = await fixture();
  for (let index = 0; index < 60; index += 1) assert.equal((await limitedFixture.request("production-plans")).status, 200);
  limitedFixture.db.prepare("UPDATE api_access_tokens SET last_used_at=? WHERE id='key-used'").run(OLD);
  const limited = await limitedFixture.request("production-plans");
  assert.equal(limited.status, 429);
  assert.equal(limitedFixture.times()["key-used"], OLD);
  assert.equal(limitedFixture.times()["key-other"], OTHER_OLD);
});
