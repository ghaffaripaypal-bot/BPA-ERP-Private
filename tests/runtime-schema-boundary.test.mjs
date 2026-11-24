import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";
import { RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage } from "./helpers/runtime-schema-errors.mjs";

const root = new URL("../", import.meta.url), nativeRequire = createRequire(import.meta.url);
const forbiddenSql = /\b(?:CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE|INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE\s+|DELETE\s+FROM|REPLACE\s+INTO)/i;
const resolveLocal = (specifier, from) => {
  const filename = fileURLToPath(new URL(specifier, from));
  return [filename, filename + ".ts", filename + ".mjs", path.join(filename, "index.ts")].find(candidate => existsSync(candidate) && statSync(candidate).isFile());
};

// Follow only bound read entries and their actual local/imported dependencies.
// Uncalled legacy POST initializers are deliberately outside this read boundary.
function readClosure(relativePath, entries) {
  const modules = new Map(), visited = new Set(), chunks = [];
  const inspect = filename => {
    if (modules.has(filename)) return modules.get(filename);
    const source = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true);
    const definitions = new Map(), imports = new Map();
    const addImport = (local, imported, specifier) => {
      if (!specifier.startsWith(".")) return;
      const target = resolveLocal(specifier, pathToFileURL(filename));
      assert.ok(target, "Unresolved read dependency: " + specifier);
      imports.set(local, { target, imported });
    };
    for (const statement of source.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name) definitions.set(statement.name.text, statement);
      if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) definitions.set(declaration.name.text, declaration);
      if (ts.isImportDeclaration(statement) && statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings)) {
        for (const binding of statement.importClause.namedBindings.elements) addImport(binding.name.text, binding.propertyName?.text || binding.name.text, statement.moduleSpecifier.text);
      }
    }
    const result = { source, definitions, imports, addImport }; modules.set(filename, result); return result;
  };
  const visit = (filename, name) => {
    const key = filename + ":" + name; if (visited.has(key)) return; visited.add(key);
    const compiledModule = inspect(filename), declaration = compiledModule.definitions.get(name);
    if (!declaration) {
      const imported = compiledModule.imports.get(name); if (imported) visit(imported.target, imported.imported);
      return;
    }
    chunks.push({ filename, name, text: declaration.getText(compiledModule.source) });
    const bindDynamicImport = node => {
      if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
        const value = node.initializer && (ts.isAwaitExpression(node.initializer) ? node.initializer.expression : node.initializer);
        if (value && ts.isCallExpression(value) && value.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(value.arguments[0])) for (const binding of node.name.elements) if (ts.isIdentifier(binding.name)) compiledModule.addImport(binding.name.text, binding.propertyName?.getText() || binding.name.text, value.arguments[0].text);
      }
      ts.forEachChild(node, bindDynamicImport);
    };
    bindDynamicImport(declaration);
    const references = node => {
      if (ts.isIdentifier(node) && node.text !== name) visit(filename, node.text);
      ts.forEachChild(node, references);
    };
    ts.forEachChild(declaration, references);
  };
  const filename = fileURLToPath(new URL(relativePath, import.meta.url));
  for (const entry of entries) { assert.ok(inspect(filename).definitions.has(entry), relativePath + ":" + entry); visit(filename, entry); }
  return chunks;
}

function routeFixture(relativePath, options = {}) {
  const statements = [], forbidden = [], cache = new Map();
  const database = {
    prepare(sql) {
      statements.push(sql);
      if (forbiddenSql.test(sql)) { forbidden.push(sql); throw Error("READ_PATH_WRITE_DENIED"); }
      if (options.schemaError) throw options.schemaError;
      const statement = { bind() { return statement; }, async all() { return { results: [] }; }, async first() { return null; }, async run() { throw Error("READ_PATH_RUN_DENIED"); } };
      return statement;
    },
    async batch() { throw Error("READ_PATH_BATCH_DENIED"); },
  };
  const user = { id: options.userId || "schema-read-fixture", roleTitle: "مدیر تولید", displayName: "آزمون محلی" };
  const auth = {
    requireSessionUser: async () => { if (options.authError) throw options.authError; return user; },
    getSessionUser: async () => { if (options.authError) throw options.authError; return user; },
    requireRolePermission: async () => { if (options.permissionError) throw options.permissionError; }, hasRolePermission: async () => true,
    isProductionManager: () => true, isProductionPlanner: () => true, canViewProductionData: () => true, roleAllowsWorkflow: () => true,
    startSession: async () => { if (options.loginError) throw options.loginError; return options.loginResult ?? null; },
  };
  const load = filename => {
    if (cache.has(filename)) return cache.get(filename).exports;
    const compiledModule = { exports: {} }; cache.set(filename, compiledModule);
    const code = ts.transpileModule(readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const require = specifier => {
      if (specifier === "cloudflare:workers") return { env: {} };
      if (!specifier.startsWith(".")) return nativeRequire(specifier);
      const target = resolveLocal(specifier, pathToFileURL(filename));
      assert.ok(target, "Unresolved runtime dependency: " + specifier);
      const normalized = target.replaceAll("\\", "/");
      if (normalized.endsWith("/db/index.ts")) return { getD1: () => database };
      if (normalized.endsWith("/db/runtime-schema.ts")) return { getRuntimeD1: () => database, RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage };
      if (normalized.endsWith("/db/auth.ts")) return auth;
      if (normalized.endsWith("/db/mfa.ts") && options.factorChallenge) return { ...load(target), beginMfa: async () => options.factorChallenge };
      if (normalized.endsWith("/db/login-sms.ts")) return { sendLoginCodeSms() { throw Error("UNEXPECTED_SMS"); } };
      if (normalized.endsWith(".mjs")) return nativeRequire(target);
      return load(target);
    };
    new Function("require", "module", "exports", code)(require, compiledModule, compiledModule.exports); return compiledModule.exports;
  };
  return { api: load(fileURLToPath(new URL(relativePath, import.meta.url))), statements, forbidden };
}

const loginRequest = () => new Request("https://local.invalid/api/auth/login", { method: "POST", headers: { origin: "https://local.invalid", "Content-Type": "application/json" }, body: JSON.stringify({ identity: "local-user", pin: "123456" }) });


const routes = [
  "../app/api/qc-inspections/route.ts",
  "../app/api/notifications/route.ts",
  "../app/api/production-plans/route.ts",
  "../app/api/production-orders/route.ts",
  "../app/api/workflow-records/route.ts",
  "../app/api/warehouses/route.ts",
  "../app/api/catalog/route.ts",
];

test("authenticated GET handlers are runtime-D1 reads without schema or data writes", async () => {
  for (const relativePath of routes) {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    const getStart = source.indexOf("export async function GET");
    const postStart = source.indexOf("export async function POST", getStart);
    assert.notEqual(getStart, -1, relativePath);
    const getSource = source.slice(getStart, postStart < 0 ? source.length : postStart);
    assert.match(getSource, /getRuntimeD1\(\)/, relativePath);
    assert.doesNotMatch(getSource, /ensureSchema|bootstrap|syncActionableNotifications/i, relativePath);
    assert.doesNotMatch(getSource, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE|INSERT\s+|UPDATE\s+|DELETE\s+|REPLACE\s+/i, relativePath);
  }
});

// Preserve master-only regression cases during release integration.
{
const { default: assert } = await import("node:assert/strict");
const { readFile } = await import("node:fs/promises");
const { default: test } = await import("node:test");
const scopedPaths = [
  "../app/api/admin/users/route.ts",
  "../app/api/purchase-requests/route.ts",
  "../app/api/warehouses/route.ts",
  "../app/api/catalog/route.ts",
  "../app/api/production-plans/route.ts",
  "../app/api/production-orders/route.ts",
  "../app/api/module-records/route.ts",
  "../app/api/workflow-records/route.ts",
  "../app/api/injection-material-requests/route.ts",
  "../app/api/nonconformities/route.ts",
  "../db/auth.ts",
];
test("UX-015 scoped runtime reads reach no DDL or bootstrap seed", async () => {
  for (const relativePath of ["../app/api/module-records/route.ts", "../app/api/nonconformities/route.ts", "../app/api/workflow-records/route.ts"]) {
    for (const query of ["", "?report=1", ...(relativePath.includes("module-records") ? ["?optionsFor=" + encodeURIComponent("استپلر 60P")] : []), ...(relativePath.includes("workflow-records") ? ["?action=output-warehouses", "?action=module-output-sources&productName=" + encodeURIComponent("استپلر 60P"), "?statisticsConsumptionProductId=local-product"] : [])]) {
      const fixture = routeFixture(relativePath, query.includes("statisticsConsumptionProductId") ? { userId: "usr-azizi" } : {}), response = await fixture.api.GET(new Request("https://local.invalid/api" + query));
      assert.equal(response.status, 200, relativePath + query + ": " + await response.clone().text());
      assert.ok(fixture.statements.length > 0, relativePath + query + " must exercise real SQL reads");
      assert.deepEqual(fixture.forbidden, []);
      assert.ok(fixture.statements.every(sql => /^\s*(?:SELECT|PRAGMA)\b/i.test(sql)));
    }
    const denied = routeFixture(relativePath, { authError: Error("AUTH_REQUIRED") });
    assert.equal((await denied.api.GET(new Request("https://local.invalid/api"))).status, 401);
    assert.deepEqual(denied.statements, [], "authorization precedes every database read");
    if (!relativePath.includes("nonconformities")) {
      const forbidden = routeFixture(relativePath, { permissionError: Error("ROLE_PERMISSION_DENIED") });
      assert.equal((await forbidden.api.GET(new Request("https://local.invalid/api"))).status, 403);
      assert.deepEqual(forbidden.statements, [], "role denial precedes database reads");
    }
    const missing = routeFixture(relativePath, { schemaError: Error("no such table: PRIVATE_TABLE") });
    const failed = await missing.api.GET(new Request("https://local.invalid/api"));
    assert.equal(failed.status, 503); assert.match((await failed.json()).error, /^RUNTIME_SCHEMA_MISSING:/);
  }
  const authRead = routeFixture("../db/auth.ts");
  assert.equal(await authRead.api.getSessionUser(new Request("https://local.invalid/api/auth/me", { headers: { cookie: "bpa_session=local-session" } })), null);
  assert.ok(authRead.statements.length > 0); assert.ok(authRead.statements.every(sql => /^\s*SELECT\b/i.test(sql))); assert.deepEqual(authRead.forbidden, []);
  for (const relativePath of [...scopedPaths, "../app/api/profile/mfa/route.ts"]) {
    const entries = relativePath.endsWith("/auth.ts") ? ["getSessionUser", "requireSessionUser", "hasRolePermission"] : ["GET"];
    const closure = readClosure(relativePath, entries);
    const requiredDependency = relativePath.includes("catalog/route") ? "readCatalogAlerts" : relativePath.includes("warehouses/route") ? "readWarehouseAlerts" : relativePath.includes("workflow-records/route") ? "statisticsConsumptionSources" : relativePath.includes("profile/mfa/route") ? "publicMfaSettings" : null;
    if (requiredDependency) assert.ok(closure.some(bound => bound.name === requiredDependency), relativePath + " must cover conditional read dependency " + requiredDependency);
    for (const bound of closure) {
      assert.doesNotMatch(bound.text, forbiddenSql, `${relativePath} -> ${bound.filename}:${bound.name}`);
      assert.doesNotMatch(bound.text, /bootstrapCatalogIfEmpty|syncActionableNotifications/i, `${relativePath}:${bound.name}`);
    }
  }
});

test("UX-015 uses explicit versioned migration baselines and emits a clear missing-schema error", async () => {
  const [runtime, freshMigration, driftMigration, driftConfig, doc, catalogRoute] = await Promise.all([
    readFile(new URL("../db/runtime-schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0044_controlled_runtime_schema.sql", import.meta.url), "utf8"),
    readFile(new URL("../drizzle-production-drift/0044_controlled_runtime_schema.sql", import.meta.url), "utf8"),
    readFile(new URL("../wrangler.migrations.production-drift.jsonc", import.meta.url), "utf8"),
    readFile(new URL("../docs/operations/runtime-schema-remediation.md", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catalog/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(runtime, /RUNTIME_SCHEMA_MISSING/);
  assert.match(runtime, /no such (?:table|column)/i);
  assert.match(freshMigration, /idempotency_key/i);
  assert.match(freshMigration, /fresh-chain/);
  assert.match(driftMigration, /production-runtime-drift/);
  assert.doesNotMatch(driftMigration, /ADD `mobile`|ADD `last_seen_at`|ADD `bom_name`|ADD `catalog_item_id`/);
  assert.match(driftConfig, /"migrations_dir"\s*:\s*"drizzle-production-drift"/);
  assert.match(doc, /Preflight/i);
  assert.match(doc, /Fresh/);
  assert.match(doc, /Production-drift/);
  assert.match(doc, /Rollback/i);
  assert.match(doc, /deferred/i);
  assert.match(doc, /Production\/D1/i);
  for (const error of [Error("no such table: PRIVATE_TABLE"), Error("AUTH_SESSION_CREATE_FAILED", { cause: Error("no such column: PRIVATE_COLUMN") })]) {
    const fixture = routeFixture("../app/api/auth/login/route.ts", { loginError: error });
    const response = await fixture.api.POST(loginRequest()), result = await response.json();
    assert.equal(response.status, 503); assert.match(result.error, /^RUNTIME_SCHEMA_MISSING:/);
    assert.doesNotMatch(result.error, /PRIVATE_TABLE|PRIVATE_COLUMN|no such/i);
    assert.equal(response.headers.get("Set-Cookie"), null, "failed schema cannot establish a session");
  }
  const cycle = Error("AUTH_ACCOUNT_UPDATE_FAILED"); cycle.cause = cycle;
  assert.equal(runtimeSchemaErrorMessage(cycle, "fallback"), "AUTH_ACCOUNT_UPDATE_FAILED");
  const nested = Error("AUTH_ACCOUNT_UPDATE_FAILED", { cause: Error("no such table: PRIVATE_TABLE") });
  assert.match(runtimeSchemaErrorMessage(nested, "fallback"), /^RUNTIME_SCHEMA_MISSING:/);
  assert.equal(runtimeSchemaErrorMessage(Error("ordinary failure"), "fallback"), "ordinary failure");
  assert.equal(runtimeSchemaErrorMessage(null, "fallback"), "fallback");
  let causeReads = 0;
  const freshCause = () => Object.defineProperty(Error("wrapped ordinary failure"), "cause", { get() { if (++causeReads > 32) throw Error("Unbounded cause traversal"); return freshCause(); } });
  assert.equal(runtimeSchemaErrorMessage(freshCause(), "fallback"), "wrapped ordinary failure");
  assert.ok(causeReads > 0 && causeReads <= 16, "cause traversal remains bounded even without a repeated identity");
  for (const [loginResult, status] of [[null, 401], [{ locked: true }, 429]]) {
    const response = await routeFixture("../app/api/auth/login/route.ts", { loginResult }).api.POST(loginRequest());
    assert.equal(response.status, status); assert.equal(response.headers.get("Set-Cookie"), null);
  }
  const mfaService = nativeRequire(fileURLToPath(new URL("app/lib/mfa-service.mjs", root)));
  const factorError = new mfaService.MfaError("factor unavailable", 429);
  const factorResponse = await routeFixture("../app/api/auth/login/route.ts", { loginError: factorError }).api.POST(loginRequest());
  assert.equal(factorResponse.status, 429); assert.equal((await factorResponse.json()).error, "factor unavailable");
  const signed = await routeFixture("../app/api/auth/login/route.ts", { loginResult: { id: "local-session", user: { id: "local-user" } } }).api.POST(loginRequest());
  assert.equal(signed.status, 200); assert.match(signed.headers.get("Set-Cookie"), /bpa_session=local-session; Path=\/; HttpOnly; SameSite=Strict; Secure; Max-Age=34560000/);
  const challenged = await routeFixture("../app/api/auth/login/route.ts", { loginResult: { secondFactorRequired: true, userId: "local-user", credentialHash: "local-hash" }, factorChallenge: { token: "local-challenge", method: "totp", message: "local factor" } }).api.POST(loginRequest());
  assert.equal(challenged.status, 200); assert.equal((await challenged.json()).secondFactorRequired, true); assert.match(challenged.headers.get("Set-Cookie"), /^bpa_mfa=local-challenge;/); assert.doesNotMatch(challenged.headers.get("Set-Cookie"), /bpa_session/);
  const foreign = loginRequest(); foreign.headers.set("origin", "https://foreign.invalid");
  assert.equal((await routeFixture("../app/api/auth/login/route.ts").api.POST(foreign)).status, 403);
  const me = routeFixture("../app/api/auth/me/route.ts", { authError: nested });
  assert.equal((await me.api.GET(new Request("https://local.invalid/api/auth/me"))).status, 503);
  assert.match(catalogRoute, /action === "initialize-catalog-v1"[\s\S]{0,180}requireRolePermission\(user, "admin", "edit"\)/);
});
}
