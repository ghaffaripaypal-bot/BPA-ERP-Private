import test from "node:test";
import assert from "node:assert/strict";
import { purchaseRecordIdFromNotificationKey, transferRecordIdFromNotificationKey, cleanroomRequestIdFromNotificationKey, qualityReleaseIdFromNotificationKey } from "../app/lib/notification-target.mjs";

test("purchase notification keys retain the exact hyphenated request id for their recipient", () => {
  for (const action of ["approve", "buy", "receive", "rejected"]) {
    assert.equal(purchaseRecordIdFromNotificationKey(`purchase-${action}-PR-2026-abc-user-1`, "user-1"), "PR-2026-abc");
  }
  assert.equal(purchaseRecordIdFromNotificationKey("purchase-approve-PR-2026-abc-user-1", "user-2"), "");
  assert.equal(purchaseRecordIdFromNotificationKey("transfer-requested-PR-2026-abc-user-1", "user-1"), "");
});

test("cleanroom request notifications resolve their request, not an unrelated delivery event", () => {
  assert.equal(cleanroomRequestIdFromNotificationKey("cleanroom-request:CRQ-2026-abc"), "CRQ-2026-abc");
  assert.equal(cleanroomRequestIdFromNotificationKey("cleanroom-delivery:EVENT-1"), "");
});

test("quality-release notifications retain exact recipient-bound release ids", () => {
  for (const action of ["review","receive","rejected"]) assert.equal(qualityReleaseIdFromNotificationKey(`quality-${action}-REL-abc-user-1`,"user-1"),"REL-abc");
  assert.equal(qualityReleaseIdFromNotificationKey("quality-review-REL-abc-user-1","user-2"),"");
});

test("transfer notifications retain the exact recipient-bound, hyphenated transfer id", () => {
  for (const action of ["requested", "dispatched", "rejected", "quality"]) {
    assert.equal(transferRecordIdFromNotificationKey(`transfer-${action}-TR-2026-abc-user-1`, "user-1"), "TR-2026-abc");
  }
  assert.equal(transferRecordIdFromNotificationKey("transfer-requested-TR-2026-abc-user-1", "user-2"), "");
  assert.equal(transferRecordIdFromNotificationKey("quality-review-TR-2026-abc-user-1", "user-1"), "");
});
