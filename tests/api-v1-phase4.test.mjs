import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ownerAccountId as ownerId } from "../app/lib/factory-hr-approval.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const future = "2099-01-01T00:00:00.000Z";
const draft = { label: "اتصال انبار", scopes: ["warehouse:read"], expiresAt: future };
const allViews = ["warehouse", "bom", "purchase", "plan", "reports", "admin"];
const compiled = new Map();

function load(relative, overrides, cache = new Map()) {
  const file = resolve(root, relative);
  assert.ok(existsSync(file), `phase 4 module missing: ${relative}`);
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} }; cache.set(file, loaded);
  if (!compiled.has(file)) compiled.set(file, ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: file.replace(/\.mjs$/, ".ts") }).outputText);
  vm.runInNewContext(compiled.get(file), {
    module: loaded, exports: loaded.exports,
    require(name) {
      if (Object.hasOwn(overrides, name)) return overrides[name];
      if (!name.startsWith(".")) {
        assert.ok(["react", "react/jsx-runtime"].includes(name), `unexpected import ${name}`);
        return require(name);
      }
      const target = resolve(dirname(file), name);
      if (target.endsWith(".json")) return JSON.parse(readFileSync(target, "utf8"));
      const resolvedTarget=existsSync(target)?target:[`${target}.ts`,`${target}.tsx`,`${target}.mjs`].find(existsSync);
      return load(resolvedTarget||target, overrides, cache);
    },
    Request, Response, Headers, URL, TextEncoder, Uint8Array, crypto, Date, Intl, Error, fetch, console, setTimeout, clearTimeout,
  }, { filename: file });
  return loaded.exports;
}

function schema() {
  return `CREATE TABLE factory_users (id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role_title TEXT,email TEXT,mobile TEXT,avatar_key TEXT,must_change_pin INTEGER,is_active INTEGER);
    CREATE TABLE app_sessions (id TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,revoked_at TEXT DEFAULT '');
    CREATE TABLE user_permission_overrides (user_id TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
    CREATE TABLE role_permissions (id TEXT PRIMARY KEY,role_title TEXT,view_id TEXT,can_view INTEGER,can_record INTEGER,can_edit INTEGER,can_approve INTEGER);
    CREATE TABLE api_access_tokens (id TEXT PRIMARY KEY,user_id TEXT,label TEXT,token_hash TEXT,token_prefix TEXT,last_used_at TEXT DEFAULT '',revoked_at TEXT DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP,scopes TEXT DEFAULT '[]',expires_at TEXT DEFAULT '');
    CREATE TABLE audit_events (id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE business_sentinel (id TEXT,quantity REAL); INSERT INTO business_sentinel VALUES ('unchanged',42);
    INSERT INTO factory_users VALUES ('${ownerId}','milad','Milad','مدیر تولید','','','',0,1),('other','other','Other','مدیر تولید','','','',0,1);
    INSERT INTO app_sessions (id,user_id,expires_at) VALUES ('owner-session','${ownerId}','2099-01-01'),('other-session','other','2099-01-01');
    ${allViews.map((view) => `INSERT INTO role_permissions VALUES ('${view}','مدیر تولید','${view}',1,1,1,1);`).join("\n")}`;
}

function modules(d1) {
  const overrides = {
    "../../../../db/runtime-schema": { getRuntimeD1: () => d1 },
    "./runtime-schema": { getRuntimeD1: () => d1 },
    "./audit": { ensureAuditSchema: async () => d1, writeAudit: async () => assert.fail("unexpected generic audit") },
  };
  const route = load("app/api/admin/api-keys/route.ts", overrides);
  const common = load("app/lib/api-key-contract.ts", overrides);
  const controller = load("app/lib/api-key-controller.ts", overrides);
  const view = load("app/components/ApiKeyPanel.tsx", overrides);
  const auth = load("db/api-v1-auth.ts", overrides);
  return { route, common, controller, view, auth, overrides };
}

function fixture() {
  const db = new DatabaseSync(":memory:"); db.exec(schema());
  const statements = []; const requests = [];
  let failAudit = false;
  const d1 = {
    prepare(sql) {
      const entry = { sql, args: [] }; statements.push(entry);
      const prepared = { sql, args: [], bind(...args) { this.args = args; entry.args = args; return this; },
        async first() { return db.prepare(sql).get(...this.args) ?? null; },
        async all() { return { results: db.prepare(sql).all(...this.args), success: true }; },
        async run() { if (failAudit && /INSERT INTO audit_events/i.test(sql)) throw new Error("audit unavailable"); const result = db.prepare(sql).run(...this.args); return { success: true, meta: { changes: Number(result.changes) } }; },
      }; return prepared;
    },
    async batch(items) {
      db.exec("BEGIN");
      try { const output = []; for (const item of items) output.push(await item.run()); db.exec("COMMIT"); return output; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  const { route, ...parts } = modules(d1);
  const snapshot = () => JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({ name }) => [name, db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()]));
  const call = (method = "GET", body, { session = "owner-session", origin = "https://erp.invalid", contentType = "application/json", site = "same-origin" } = {}) => {
    const headers = new Headers({ cookie: session ? `bpa_session=${session}` : "", origin, "sec-fetch-site": site });
    if (body !== undefined) headers.set("content-type", contentType);
    const request = new Request("https://erp.invalid/api/admin/api-keys", { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return route[method](request);
  };
  const fetcher = async (url, options = {}) => { requests.push({ url, ...options }); return call(options.method ?? "GET", options.body ? JSON.parse(options.body) : undefined); };
  return { db, d1, route, ...parts, call, fetcher, requests, statements, snapshot, failAudit: () => { failAudit = true; } };
}

test("management GET is owner-session-only, read-only and returns safe uncached metadata", async () => {
  const f = fixture();
  f.db.prepare("INSERT INTO api_access_tokens (id,user_id,label,token_hash,token_prefix,scopes,expires_at) VALUES (?,?,?,?,?,?,?)").run("API-existing", ownerId, "Existing", "SECRET-HASH", "bpa_live_abc", '["warehouse:read"]', future);
  const before = f.snapshot(); f.db.exec("PRAGMA query_only=ON");
  const response = await f.call(); assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const text = await response.text(); assert.equal(text.includes("SECRET-HASH"), false); assert.equal(text.includes("token_hash"), false);
  const keys = JSON.parse(text).keys; assert.equal(keys.length, 1); assert.equal(keys[0].status, "active");
  assert.deepEqual(Object.keys(keys[0]).sort(), ["createdAt", "expiresAt", "id", "label", "prefix", "revokedAt", "scopes", "status"]);
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    assert.equal((await f.call(method, method === "GET" ? undefined : draft, { session: "" })).status, 401);
    assert.equal((await f.call(method, method === "GET" ? undefined : draft, { session: "other-session" })).status, 403);
  }
  assert.equal(f.snapshot(), before);
});

test("create exposes the raw key once, stores only its hash and audits no secret", async () => {
  const f = fixture(); const response = await f.call("POST", draft); assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.json(); assert.match(body.token, /^bpa_live_[a-f0-9]{48}$/);
  assert.equal(body.apiKey.token, undefined);
  const saved = f.db.prepare("SELECT * FROM api_access_tokens WHERE id=?").get(body.apiKey.id);
  assert.equal(saved.token_hash, Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.token))).toString("hex"));
  assert.equal(saved.expires_at, future); assert.deepEqual(JSON.parse(saved.scopes), ["warehouse:read"]);
  assert.equal(f.snapshot().includes(body.token), false);
  assert.equal((await (await f.call()).text()).includes(body.token), false);
  assert.equal(f.db.prepare("SELECT count(*) AS count FROM audit_events").get().count, 1);
  const principal = await f.auth.scopedApiPrincipal(new Request("https://erp.invalid/api/v1/warehouses", { headers: { authorization: `Bearer ${body.token}` } }));
  assert.deepEqual([...principal.scopes], ["warehouse:read"]);
  assert.equal(f.db.prepare("SELECT quantity FROM business_sentinel").get().quantity, 42);
});

test("scope/expiry edits take effect immediately, revocation is irreversible and ID ownership is enforced", async () => {
  const f = fixture(); const created = await (await f.call("POST", draft)).json(); const id = created.apiKey.id;
  const response = await f.call("PATCH", { id, label: "BOM", scopes: ["bom:read"], expiresAt: future }); assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).apiKey.scopes, ["bom:read"]);
  const authRequest = () => new Request("https://erp.invalid/api/v1/products", { headers: { authorization: `Bearer ${created.token}` } });
  assert.deepEqual([...(await f.auth.scopedApiPrincipal(authRequest())).scopes], ["bom:read"]);
  assert.equal((await f.call("DELETE", { id })).status, 200);
  assert.equal(await f.auth.scopedApiPrincipal(authRequest()), null);
  assert.equal((await f.call("PATCH", { id, ...draft })).status, 409);
  assert.equal((await f.call("DELETE", { id })).status, 200);
  f.db.prepare("INSERT INTO api_access_tokens (id,user_id,label,token_hash,token_prefix) VALUES ('API-other','other','other','hash-other','prefix')").run();
  assert.equal((await f.call("PATCH", { id: "API-other", ...draft })).status, 404);
  assert.equal((await f.call("DELETE", { id: "API-other" })).status, 404);
  assert.equal(f.db.prepare("SELECT revoked_at FROM api_access_tokens WHERE id='API-other'").get().revoked_at, "");
  assert.equal(f.snapshot().includes(created.token), false);
});

test("creation and edits reject malformed payloads, missing scopes and invalid expiry without writes", async () => {
  const f = fixture(); const before = f.snapshot();
  for (const payload of [{ ...draft, label: "" }, { ...draft, label: "x".repeat(121) }, { ...draft, scopes: [] }, { ...draft, scopes: "warehouse:read" }, { ...draft, scopes: ["payroll:read"] }, { ...draft, scopes: ["warehouse:write"] }, { ...draft, expiresAt: "" }, { ...draft, expiresAt: "2000-01-01T00:00:00.000Z" }, { ...draft, expiresAt: 2099 }, { ...draft, expiresAt: "2099-02-30T00:00:00.000Z" }]) {
    assert.equal((await f.call("POST", payload)).status, 400, JSON.stringify(payload));
    assert.equal(f.snapshot(), before);
  }
  f.db.prepare("UPDATE role_permissions SET can_view=0 WHERE view_id='warehouse'").run();
  assert.equal((await f.call("POST", draft)).status, 403);
  assert.equal(f.db.prepare("SELECT count(*) AS count FROM api_access_tokens").get().count, 0);
});

test("cross-site mutations and non-JSON requests are rejected before any database change", async () => {
  const f = fixture(); const before = f.snapshot();
  for (const method of ["POST", "PATCH", "DELETE"]) {
    assert.equal((await f.call(method, draft, { origin: "https://attacker.invalid" })).status, 403);
    assert.equal((await f.call(method, draft, { site: "cross-site" })).status, 403);
    assert.equal((await f.call(method, draft, { contentType: "text/plain" })).status, 415);
  }
  assert.equal(f.snapshot(), before);
});

test("the older profile entry point uses the same audited owner-only lifecycle and no-store responses", async () => {
  const f = fixture();
  const legacy = load("app/api/profile/route.ts", { ...f.overrides, "cloudflare:workers": { env: {} }, "../../../db": { getD1: () => f.d1 } });
  const request = (payload, origin = "https://erp.invalid") => new Request("https://erp.invalid/api/profile", { method: "POST", headers: { cookie: "bpa_session=owner-session", origin, "content-type": "application/json" }, body: JSON.stringify(payload) });
  const before = f.snapshot();
  assert.equal((await legacy.POST(request({ action: "typo", ...draft }))).status, 400); assert.equal(f.snapshot(), before);
  assert.equal((await legacy.POST(request({ action: "create-token", ...draft }, "https://attacker.invalid"))).status, 403); assert.equal(f.snapshot(), before);
  const response = await legacy.POST(request({ action: "create-token", ...draft })); assert.equal(response.status, 201); assert.equal(response.headers.get("cache-control"), "private, no-store");
  const created = (await response.json()).apiToken; assert.match(created.token, /^bpa_live_[a-f0-9]{48}$/);
  assert.equal(f.db.prepare("SELECT count(*) AS count FROM audit_events").get().count, 1);
  const getResponse = await legacy.GET(new Request("https://erp.invalid/api/profile", { headers: { cookie: "bpa_session=owner-session" } }));
  assert.equal(getResponse.headers.get("cache-control"), "private, no-store"); assert.equal((await getResponse.text()).includes(created.token), false);
  assert.equal((await legacy.POST(request({ action: "revoke-token", id: created.id }))).status, 200);
  assert.equal(f.db.prepare("SELECT count(*) AS count FROM audit_events").get().count, 2);
});

test("audit failure rolls back key creation, edits and revocation atomically", async () => {
  const f = fixture(); const created = await (await f.call("POST", draft)).json(); const id = created.apiKey.id;
  const before = f.snapshot(); f.failAudit();
  for (const [method, payload] of [["POST", draft], ["PATCH", { id, ...draft, label: "Changed" }], ["DELETE", { id }]]) {
    assert.equal((await f.call(method, payload)).status, 503);
    assert.equal(f.snapshot(), before, method);
  }
});

test("metadata distinguishes expired, revoked and old unscoped keys without revealing their hashes", async () => {
  const f = fixture();
  for (const [id, scopes, expires, revoked] of [["API-expired", '["warehouse:read"]', "2000-01-01T00:00:00.000Z", ""], ["API-revoked", '["bom:read"]', future, "2026-11-02"], ["API-legacy", '[]', "", ""], ["API-old-expired", '[]', "2000-01-01T00:00:00.000Z", ""], ["API-bad-expiry", '[]', "broken", ""]]) f.db.prepare("INSERT INTO api_access_tokens (id,user_id,label,token_hash,token_prefix,scopes,expires_at,revoked_at) VALUES (?,?,?,?,?,?,?,?)").run(id, ownerId, id, `hash-${id}`, "prefix", scopes, expires, revoked);
  const keys = (await (await f.call()).json()).keys;
  assert.deepEqual(Object.fromEntries(keys.map((key) => [key.id, key.status])), { "API-revoked": "revoked", "API-legacy": "legacy", "API-expired": "expired", "API-old-expired": "expired", "API-bad-expiry": "invalid" });
});

test("controller and real management route create, hide, edit and revoke without persisting a full key in metadata", async () => {
  const f = fixture(); const copied = [];
  const controller = f.controller.createApiKeyController({ canManage: true, fetcher: f.fetcher, confirmRevoke: async () => true, copyText: async (text) => { copied.push(text); } });
  await controller.refresh();
  controller.setDraft({ label: draft.label, scopes: draft.scopes, expiresLocal: f.common.toTehranInput(future) });
  await controller.save();
  let state = controller.getSnapshot(); const key = state.secret; assert.match(key, /^bpa_live_[a-f0-9]{48}$/);
  assert.equal(JSON.stringify(state.keys).includes(key), false);
  await controller.copy(); assert.deepEqual(copied, [key]);
  let html = renderToStaticMarkup(React.createElement(f.view.ApiKeyPanelView, { state: controller.getSnapshot(), controller }));
  assert.ok(html.includes(key)); assert.ok(html.includes("فقط همین یک‌بار"));
  controller.acknowledge(); state = controller.getSnapshot(); assert.equal(state.secret, "");
  html = renderToStaticMarkup(React.createElement(f.view.ApiKeyPanelView, { state, controller })); assert.equal(html.includes(key), false);
  await controller.refresh(); assert.equal(controller.getSnapshot().secret, "");
  const id = controller.getSnapshot().keys[0].id;
  controller.startEdit(id); controller.setDraft({ scopes: ["bom:read"] }); await controller.save();
  assert.deepEqual([...controller.getSnapshot().keys[0].scopes], ["bom:read"]);
  await controller.revoke(id); assert.equal(controller.getSnapshot().keys[0].status, "revoked");
  assert.equal(JSON.stringify(f.requests).includes(key), false);
});

test("controller protects cancellation, validation failures, double submission and unmount from secret replay", async () => {
  const f = fixture(); let release;
  const gate = new Promise((resolveGate) => { release = resolveGate; }); let creates = 0;
  const fetcher = async (url, options) => { if (options?.method === "POST") { creates++; await gate; } return f.fetcher(url, options); };
  const controller = f.controller.createApiKeyController({ canManage: true, fetcher, confirmRevoke: async () => false });
  await controller.refresh(); controller.setDraft({ ...draft, scopes: [], expiresLocal: f.common.toTehranInput(future) });
  await controller.save(); assert.equal(creates, 0); assert.ok(controller.getSnapshot().error);
  controller.setDraft({ scopes: ["warehouse:read"] });
  const pending = controller.save(); await controller.save(); assert.equal(creates, 1);
  controller.forget(); release(); await pending; assert.equal(controller.getSnapshot().secret, "");
  await controller.refresh(); const id = controller.getSnapshot().keys[0].id;
  await controller.revoke(id); assert.equal(controller.getSnapshot().keys[0].status, "active");
  const denied = f.controller.createApiKeyController({ canManage: false, fetcher: async () => assert.fail("non-owner fetch") });
  await denied.refresh(); assert.equal(renderToStaticMarkup(React.createElement(f.view.ApiKeyPanelView, { state: denied.getSnapshot(), controller: denied })), "");
});

test("Tehran expiry conversion is explicit and rejects invalid local dates", () => {
  const f = fixture();
  assert.equal(f.common.toTehranInput("2026-11-02T08:30:00.000Z"), "2026-11-02T12:00");
  assert.equal(f.common.fromTehranInput("2026-11-02T12:00"), "2026-11-02T08:30:00.000Z");
  assert.throws(() => f.common.fromTehranInput("2099-02-30T12:00"));
});

test("a pending list refresh cannot be superseded by a key mutation", async () => {
  const f = fixture(); let release;
  const gate = new Promise((resolveGate) => { release = resolveGate; });
  const controller = f.controller.createApiKeyController({ canManage: true, fetcher: async (url, options) => { if (options.method === "GET") await gate; return f.fetcher(url, options); } });
  const pending = controller.refresh();
  await controller.save(); assert.equal(f.requests.length, 0);
  release(); await pending; assert.equal(controller.getSnapshot().loading, false);
  await controller.save(); assert.equal(controller.getSnapshot().busy, false); assert.ok(controller.getSnapshot().secret);
});

test("malformed success responses never become a displayed key or trusted metadata", async () => {
  const f = fixture(); const created = await (await f.call("POST", draft)).json();
  for (const result of [null, { apiKey: created.apiKey, token: "invalid" }, { apiKey: { ...created.apiKey, scopes: ["payroll:read"] }, token: created.token }]) {
    const controller = f.controller.createApiKeyController({ canManage: true, fetcher: async () => Response.json(result) });
    await controller.save(); const state = controller.getSnapshot();
    assert.equal(state.secret, ""); assert.equal(state.keys.length, 0); assert.ok(state.error); assert.equal(state.busy, false);
  }
});

test("stale concurrent edits or revocations cannot record an incorrect audit preimage", async () => {
  for (const secondMethod of ["PATCH", "DELETE"]) {
    const f = fixture(); const created = await (await f.call("POST", draft)).json(); const id = created.apiKey.id;
    const batch = f.d1.batch.bind(f.d1); const pending = [];
    f.d1.batch = (items) => new Promise((resolveBatch, reject) => pending.push({ items, resolveBatch, reject }));
    const first = f.call("PATCH", { ...draft, id, label: "First", scopes: ["bom:read"] });
    for (let i = 0; i < 100 && pending.length < 1; i++) await new Promise(setImmediate);
    assert.equal(pending.length, 1);
    const second = f.call(secondMethod, { ...draft, id, label: "Second" });
    for (let i = 0; i < 100 && pending.length < 2; i++) await new Promise(setImmediate);
    assert.equal(pending.length, 2);
    pending[0].resolveBatch(await batch(pending[0].items)); assert.equal((await first).status, 200);
    pending[1].resolveBatch(await batch(pending[1].items)); assert.equal((await second).status, 409);
    const saved = f.db.prepare("SELECT label,scopes,revoked_at FROM api_access_tokens WHERE id=?").get(id);
    assert.equal(saved.label, "First"); assert.equal(saved.revoked_at, ""); assert.deepEqual(JSON.parse(saved.scopes), ["bom:read"]);
    const audits = f.db.prepare("SELECT before_data,after_data FROM audit_events WHERE action='update_api_key'").all();
    assert.equal(audits.length, 1); assert.equal(JSON.parse(audits[0].before_data).label, draft.label); assert.equal(JSON.parse(audits[0].after_data).label, "First");
    assert.equal(f.db.prepare("SELECT count(*) AS count FROM audit_events").get().count, 2);
  }
});

test("panel renders all six scope controls, statuses and API documentation in RTL", async () => {
  const f = fixture(); const controller = f.controller.createApiKeyController({ canManage: true, fetcher: f.fetcher }); await controller.refresh();
  const html = renderToStaticMarkup(React.createElement(f.view.ApiKeyPanelView, { state: controller.getSnapshot(), controller }));
  assert.ok(html.includes('dir="rtl"'));
  for (const scope of ["warehouse:read", "bom:read", "purchase:read", "production:read", "reports:read", "settings:read"]) assert.ok(html.includes(scope), scope);
  for (const text of ["انقضا", "تهران", "مستندات API", "۶۰", "فهرست کلیدها"]) assert.ok(html.includes(text), text);
  assert.ok(html.includes("/api-v1.openapi.json"));
});

test("OpenAPI covers every v1 resource and detail, source scopes and required queries without secret examples", () => {
  fixture();
  const file = resolve(root, "public/api-v1.openapi.json"); assert.ok(existsSync(file));
  const doc = JSON.parse(readFileSync(file, "utf8")); assert.equal(doc.openapi, "3.1.0");
  assert.equal(Object.keys(doc.paths).length, 61);
  for (const path of ["/api/v1/warehouses", "/api/v1/warehouses/{id}", "/api/v1/purchase-requests/{id}/history", "/api/v1/reports/summary", "/api/v1/settings/roles/{id}"]) assert.ok(doc.paths[path]?.get, path);
  assert.deepEqual(doc.paths["/api/v1/reports/summary"].get["x-required-scopes"].sort(), ["reports:read", "production:read", "warehouse:read", "purchase:read"].sort());
  assert.ok(doc.paths["/api/v1/reports/consumption-variance"].get.parameters.some((p) => p.name === "orderId" && p.required));
  for (const [path, methods] of Object.entries(doc.paths)) {
    assert.deepEqual(Object.keys(methods), ["get"], path);
    assert.deepEqual(methods.get.security, [{ ApiKey: [] }]);
  }
  assert.equal(/bpa_live_[a-f0-9]{48}/.test(JSON.stringify(doc)), false);
});

test("the profile keeps assistant settings hidden by default and shows them only to the owner when enabled", () => {
  const f = fixture(); const text = readFileSync(resolve(root, "app/components/workspaces/ProfileView.tsx"), "utf8");
  const source = ts.createSourceFile("page.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const node = source.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === "ProfileView"); assert.ok(node);
  const shared = ts.createSourceFile("WorkspaceShared.tsx", readFileSync(resolve(root, "app/components/workspaces/WorkspaceShared.tsx"), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const avatar = shared.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === "UserAvatar"); assert.ok(avatar);
  const code = ts.transpileModule(`${avatar.getText(shared).replace(/^export /, "")}\nexport ${node.getText(source)}`, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }, fileName: "profile.tsx" }).outputText;
  const { PersonalSoundPreference } = load("app/components/PersonalSoundPreference.tsx", {
    ...f.overrides, "./personal-sound-preference.css": {},
  });
  const { NativePushPreferences } = load("app/components/NativePushPreferences.tsx", f.overrides);
  const {default:ErpAssistantSettings} = load("app/components/ErpAssistantSettings.tsx", f.overrides);
  const loaded = { exports: {} };
  vm.runInNewContext(code, { ownerAccountId:ownerId, ErpAssistantSettings, module: loaded, exports: loaded.exports, require: (name) => require(name), ...React, ...load('app/components/FormDraft.tsx',f.overrides), ...load('app/lib/form-draft-events.mjs',f.overrides), NewPasswordConditions: () => null, AppearanceSettings: () => null, PersonalSoundPreference, NativePushPreferences, PushPreferences: () => null, ActiveSessions: () => null, LoginMethods: () => null, SecondFactorSettings: () => null, isQaOwner: () => false, ApiKeyPanel: f.view.ApiKeyPanel, useActionDialog: () => ({ openDialog: async () => true, dialogNode: null }), console });
  const props = { currentUser: { id: ownerId, username: "milad", displayName: "Milad", email: "", mobile: "", avatarKey: "", mustChangePin: 0 }, onChanged() {} };
  const render = overrides => renderToStaticMarkup(React.createElement(loaded.exports.ProfileView, { ...props, ...overrides }));
  const owner = render({});
  assert.ok(owner.includes("فهرست کلیدها")); assert.ok(owner.includes("رمز ورود جدید"));
  assert.ok(owner.includes("صدای اعلان شخصی"));
  assert.equal(owner.includes("تنظیمات دستیار ERP"), false);
  assert.ok(render({ showErpAssistant: true }).includes("تنظیمات دستیار ERP"));
  const other = render({ showErpAssistant: true, currentUser: { ...props.currentUser, id: "other" } });
  assert.equal(other.includes("فهرست کلیدها"), false);
  assert.equal(other.includes("تنظیمات دستیار ERP"), false);
  assert.ok(other.includes("صدای اعلان شخصی"));
  const page = readFileSync(resolve(root, "app/page.tsx"), "utf8");
  assert.equal(page.match(/^const SHOW_ERP_ASSISTANT = (true|false);$/m)?.[1], "true", "the app enables the assistant entry");
  assert.match(page, /showErpAssistant=\{SHOW_ERP_ASSISTANT\}/);
  assert.match(page, /SHOW_ERP_ASSISTANT && <Suspense fallback=\{null\}><ErpAssistantEntry \/><\/Suspense>/);
});

test("the actual local D1 batch commits matching audit events and rolls back a failed audit", async () => {
  const wranglerRequire = createRequire(require.resolve("wrangler/package.json")); const { Miniflare } = wranglerRequire("miniflare");
  const mf = new Miniflare({ modules: true, script: "export default { fetch() { return new Response('key admin test'); } };", compatibilityDate: "2026-05-22", d1Databases: ["KEY_TEST"] });
  try {
    const d1 = await mf.getD1Database("KEY_TEST");
    for (const sql of schema().split(";").map((sql) => sql.trim()).filter(Boolean)) await d1.prepare(sql).run();
    const f = modules(d1);
    const call = (method, body) => f.route[method](new Request("https://erp.invalid/api/admin/api-keys", { method, headers: { cookie: "bpa_session=owner-session", origin: "https://erp.invalid", "content-type": "application/json" }, body: JSON.stringify(body) }));
    const createdResponse = await call("POST", draft); assert.equal(createdResponse.status, 201); const created = await createdResponse.json();
    assert.equal((await d1.prepare("SELECT count(*) AS count FROM audit_events").first()).count, 1);
    assert.equal((await call("PATCH", { ...draft, id: created.apiKey.id, label: "Updated" })).status, 200);
    assert.equal((await d1.prepare("SELECT count(*) AS count FROM audit_events").first()).count, 2);
    await d1.prepare("CREATE TRIGGER reject_key_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'audit failure'); END").run();
    assert.equal((await call("DELETE", { id: created.apiKey.id })).status, 503);
    assert.equal((await d1.prepare("SELECT revoked_at FROM api_access_tokens WHERE id=?").bind(created.apiKey.id).first()).revoked_at, "");
    await d1.prepare("DROP TRIGGER reject_key_audit").run();
    assert.equal((await call("DELETE", { id: created.apiKey.id })).status, 200);
    assert.equal((await d1.prepare("SELECT count(*) AS count FROM audit_events").first()).count, 3);
  } finally { await mf.dispose(); }
});
