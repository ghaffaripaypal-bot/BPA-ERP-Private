import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

function exportedFunction(source, name) {
  const start = source.indexOf(`export async function ${name}`);
  assert.notEqual(start, -1, `${name} export is missing`);
  const next = source.indexOf("\nexport async function ", start + 1);
  return source.slice(start, next === -1 ? source.length : next);
}

test("30 second refresh is active-view only and coalesces focus and visibility triggers", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const start = page.indexOf("const refreshVisibleData");
  const end = page.indexOf("\n  }, [", start);
  const polling = page.slice(start, end);

  assert.match(polling, /document\.visibilityState !== "visible"/);
  assert.match(polling, /pollRefreshInFlight\.current/);
  assert.match(polling, /switch \(view\)/);
  assert.match(polling, /case "injection-plan":/);
  assert.match(polling, /case "warehouse":\s*await refreshWarehouses\(\);\s*break;/);
  assert.doesNotMatch(polling, /refreshNotifications/);
  assert.match(page, /window\.setInterval\(refreshVisibleData, 30000\)/);
  assert.match(page, /window\.addEventListener\("focus", refreshVisibleData\)/);
  assert.match(page, /document\.addEventListener\("visibilitychange", refreshVisibleData\)/);
});

test("notifications GET only reads the signed-in user's existing notifications", async () => {
  const route = await readFile(new URL("../app/api/notifications/route.ts", import.meta.url), "utf8");
  const get = exportedFunction(route, "GET");

  assert.match(get, /const d1 = getD1\(\)/);
  assert.match(get, /FROM user_notifications WHERE user_id = \?/);
  assert.match(get, /\.bind\(user\.id\)\.all\(\)/);
  assert.doesNotMatch(get, /ensureSchema|syncActionableNotifications|INSERT|UPDATE|CREATE TABLE|CREATE INDEX/);
});

test("automatic full D1 backup is temporarily guarded without deleting backup code", async () => {
  const [backups, config] = await Promise.all([
    readFile(new URL("../db/backups.ts", import.meta.url), "utf8"),
    readFile(new URL("../wrangler.production.jsonc", import.meta.url), "utf8"),
  ]);

  assert.match(config, /"crons": \["0 21 \* \* \*"\]/);
  assert.match(backups, /AUTOMATIC_D1_BACKUP_ENABLED = false/);
  assert.match(backups, /if \(!AUTOMATIC_D1_BACKUP_ENABLED\)[\s\S]*?return \{ skipped: true/);
  assert.ok(backups.indexOf("if (!AUTOMATIC_D1_BACKUP_ENABLED)") < backups.indexOf("createBackupSnapshot(bindings.DB"));
  assert.match(backups, /SELECT \* FROM \$\{quotedIdentifier\(table\)\}/);
  assert.match(backups, /export async function createBackupSnapshot/);
});

test("chat message polling runs only for the active visible chat view and never overlaps", async () => {
  const [page, chat] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/sections/chat-view.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(page, /<LazyChatView[\s\S]*?active=\{activeView === "chat"\}/);
  assert.match(chat, /active: boolean/);
  assert.match(chat, /if \(!active \|\| !selectedId\)/);
  assert.match(chat, /document\.visibilityState !== "visible"/);
  assert.match(chat, /pollInFlight/);
  assert.match(chat, /document\.addEventListener\("visibilitychange"/);
  assert.match(chat, /window\.clearInterval/);
});
