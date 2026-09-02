import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

function functionBody(source, name, nextName) {
  const start = source.indexOf("export async function " + name);
  const end = nextName ? source.indexOf("export async function " + nextName, start + 1) : source.length;
  assert.notEqual(start, -1, name + " must exist");
  return source.slice(start, end < 0 ? source.length : end);
}

test("auth runtime reads contain no schema bootstrap, seed, or corrective write", async () => {
  const auth = await readFile(new URL("../db/auth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(auth, /ensureAuthSchema|ensureApiTokenSchema/);
  assert.doesNotMatch(auth, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE/i);
  assert.doesNotMatch(auth, /INSERT\s+OR\s+IGNORE\s+INTO\s+factory_users/i);
  assert.doesNotMatch(auth, /UPDATE\s+factory_users\s+SET\s+display_name\s*=\s*"?[^\n]+/i);

  for (const [name, nextName] of [["permissionsForRole", "hasRolePermission"], ["getSessionUser", "requireSessionUser"], ["authenticateApiRequest", null]]) {
    const body = functionBody(auth, name, nextName);
    assert.match(body, /getRuntimeD1\(\)/, name);
    assert.doesNotMatch(body, /INSERT|UPDATE|DELETE|CREATE|ALTER|ensure/i, name);
  }
});
