import { roleAllowsView } from "../app/lib/role-policy.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function functionBody(source, name, nextName) {
  const start = source.indexOf("export async function " + name);
  const end = nextName ? source.indexOf("export async function " + nextName, start + 1) : source.length;
  assert.notEqual(start, -1, name + " must exist");
  return source.slice(start, end < 0 ? source.length : end);
}

async function loadTypeScriptModule(relativePath, mocks) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: relativePath,
  }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    require(specifier) {
      if (Object.hasOwn(mocks, specifier)) return mocks[specifier];
      throw new Error("Unexpected import while loading " + relativePath + ": " + specifier);
    },
    crypto: globalThis.crypto,
    TextEncoder,
    Uint8Array,
    Request,
    Response,
    Headers,
    Date,
    console,
  };
  vm.runInNewContext(compiled, context, { filename: relativePath });
  return module.exports;
}

test("auth runtime reads contain no schema bootstrap, seed, or corrective write", async () => {
  const auth = await readFile(new URL("../db/auth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(auth, /ensureAuthSchema|ensureApiTokenSchema/);
  assert.doesNotMatch(auth, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE/i);
  assert.doesNotMatch(auth, /INSERT\s+OR\s+IGNORE\s+INTO\s+factory_users/i);
  assert.doesNotMatch(auth, /UPDATE\s+factory_users\s+SET\s+display_name\s*=\s*"?[^\n]+/i);

  for (const [name, nextName] of [["permissionsForRole", "hasRolePermission"], ["getSessionUser", "requireSessionUser"]]) {
    const body = functionBody(auth, name, nextName);
    assert.match(body, /getRuntimeD1\(\)/, name);
    assert.doesNotMatch(body, /INSERT|UPDATE|DELETE|CREATE|ALTER|ensure/i, name);
  }
});

test("API-token GET executes authentication with zero D1 writes or schema actions", async () => {
  const statements = [];
  const expectedUser = {
    id: "usr-api-test",
    username: "api.test",
    displayName: "API Test",
    roleTitle: "مسئول برنامه‌ریزی",
    email: "api.test@example.invalid",
  };
  const d1 = {
    prepare(sql) {
      const record = { sql, bindings: [] };
      statements.push(record);
      const prepared = {
        bind(...bindings) {
          record.bindings = bindings;
          return prepared;
        },
        async first() {
          return expectedUser;
        },
        async all() {
          throw new Error("Unexpected all() in API-token authentication");
        },
        async run() {
          return { success: true };
        },
      };
      return prepared;
    },
  };

  const authModule = await loadTypeScriptModule("../db/auth.ts", {
    "./runtime-schema": { getRuntimeD1: () => d1 },
    "../app/lib/role-policy.mjs": { roleAllowsView },
    "./audit": { writeAudit: async () => undefined },
  });
  const apiLib = await loadTypeScriptModule("../app/api/v1/_lib.ts", {
    "../../../db/auth": authModule,
  });
  const healthRoute = await loadTypeScriptModule("../app/api/v1/health/route.ts", {
    "../_lib": apiLib,
  });

  const response = await healthRoute.GET(new Request("https://erp.invalid/api/v1/health", {
    headers: { authorization: "Bearer bpa_live_0123456789abcdef" },
  }));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.status, "ok");

  assert.equal(statements.length, 1);
  assert.match(statements[0].sql, /^SELECT[\s\S]+FROM api_access_tokens[\s\S]+JOIN factory_users/i);
  assert.equal(statements[0].bindings.length, 1);
  assert.equal(typeof statements[0].bindings[0], "string");
  assert.ok(statements[0].bindings[0].length > 0);

  const forbidden = statements.filter(({ sql }) => /\b(?:UPDATE|INSERT|DELETE|CREATE|ALTER|DROP|REPLACE)\b|\bPRAGMA\b/i.test(sql));
  assert.deepEqual(forbidden, []);
});