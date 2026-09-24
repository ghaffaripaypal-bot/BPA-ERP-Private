import test from "node:test";
import assert from "node:assert/strict";
import { purchaseRecordIdFromNotificationKey } from "../app/lib/notification-target.mjs";

test("purchase notification keys retain the exact hyphenated request id for their recipient", () => {
  for (const action of ["approve", "buy", "receive", "rejected"]) {
    assert.equal(purchaseRecordIdFromNotificationKey(`purchase-${action}-PR-2026-abc-user-1`, "user-1"), "PR-2026-abc");
  }
  assert.equal(purchaseRecordIdFromNotificationKey("purchase-approve-PR-2026-abc-user-1", "user-2"), "");
  assert.equal(purchaseRecordIdFromNotificationKey("transfer-requested-PR-2026-abc-user-1", "user-1"), "");
});
