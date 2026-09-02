import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const pageUrl = new URL("../app/page.tsx", import.meta.url);
const routeUrl = new URL("../app/api/purchase-requests/route.ts", import.meta.url);
const migrationUrl = new URL("../drizzle/0044_controlled_runtime_schema.sql", import.meta.url);

test("UX-002 refreshes committed purchase state before attempting the client relay", async () => {
  const page = await readFile(pageUrl, "utf8");
  const purchaseStart = page.indexOf("function PurchaseView");
  const submit = page.slice(page.indexOf("const submit = async", purchaseStart), page.indexOf("const changeStatus", purchaseStart));
  assert.match(submit, /createInFlightRef\.current/);
  assert.match(submit, /idempotencyKey/);
  assert.ok(submit.indexOf("await onChanged()") < submit.indexOf("deliverPurchaseNotification"));
  assert.match(page, /setNotificationWarning/);
  assert.doesNotMatch(submit, /await deliverSignedSmsRelay\(data\.relayRequest\);\s*setShowForm/);
  assert.match(page, /retryPurchaseNotification/);
});

test("UX-002 uses requester plus idempotency key to return the same request without duplicate history", async () => {
  const [route, migration] = await Promise.all([
    readFile(routeUrl, "utf8"),
    readFile(migrationUrl, "utf8"),
  ]);
  assert.match(route, /idempotencyKey/);
  assert.match(route, /requested_by_user_id = \? AND idempotency_key = \?/);
  assert.match(route, /idempotent: true/);
  assert.match(migration, /idempotency_key`?\s+(?:TEXT|text)\s+NOT NULL DEFAULT ''/i);
  assert.match(migration, /UNIQUE INDEX[\s\S]*requested_by_user_id[\s\S]*idempotency_key/i);

  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE purchase_requests (
      id TEXT PRIMARY KEY,
      requested_by_user_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL DEFAULT ''
    );
    CREATE UNIQUE INDEX idx_purchase_request_requester_idempotency
      ON purchase_requests(requested_by_user_id, idempotency_key)
      WHERE idempotency_key <> '';
    CREATE TABLE purchase_request_history (purchase_request_id TEXT NOT NULL, action TEXT NOT NULL);
  `);
  const create = (id) => {
    const existing = db.prepare("SELECT id FROM purchase_requests WHERE requested_by_user_id = ? AND idempotency_key = ?").get("usr-requester", "idem-001");
    if (existing) return existing.id;
    db.prepare("INSERT INTO purchase_requests (id, requested_by_user_id, idempotency_key) VALUES (?, ?, ?)").run(id, "usr-requester", "idem-001");
    db.prepare("INSERT INTO purchase_request_history (purchase_request_id, action) VALUES (?, 'create')").run(id);
    return id;
  };
  assert.equal(create("PR-ONE"), "PR-ONE");
  assert.equal(create("PR-TWO"), "PR-ONE");
  assert.equal(db.prepare("SELECT COUNT(*) AS total FROM purchase_requests").get().total, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS total FROM purchase_request_history").get().total, 1);
});
