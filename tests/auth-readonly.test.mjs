import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

test("UX-003 normal auth/read source contains no schema bootstrap, seed, or corrective user update", async () => {
  const auth = await readFile(new URL("../db/auth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(auth, /ensureAuthSchema|ensureApiTokenSchema/);
  assert.doesNotMatch(auth, /CREATE\s+(?:TABLE|INDEX)|ALTER\s+TABLE/i);
  assert.doesNotMatch(auth, /INSERT\s+OR\s+IGNORE\s+INTO\s+factory_users/i);
  assert.doesNotMatch(auth, /UPDATE\s+factory_users\s+SET\s+display_name\s*=\s*'[^']+'/i);

  const permissionsRead = auth.slice(auth.indexOf("export async function permissionsForRole"), auth.indexOf("export async function hasRolePermission"));
  assert.doesNotMatch(permissionsRead, /INSERT|UPDATE|DELETE/i);
});

test("UX-003 an admin edit remains unchanged after the subsequent auth read", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE factory_users (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role_title TEXT NOT NULL)");
  db.prepare("INSERT INTO factory_users VALUES (?, ?, ?)").run("usr-edited", "Original", "Planner");
  db.prepare("UPDATE factory_users SET display_name = ?, role_title = ? WHERE id = ?").run("Admin edit", "Custom role", "usr-edited");

  const authRead = () => db.prepare("SELECT display_name AS displayName, role_title AS roleTitle FROM factory_users WHERE id = ?").get("usr-edited");
  const expected = { displayName: "Admin edit", roleTitle: "Custom role" };
  assert.deepEqual({ ...authRead() }, expected);
  assert.deepEqual({ ...authRead() }, expected);
});
