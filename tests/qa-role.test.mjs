import test from "node:test";
import assert from "node:assert/strict";
import { isQaOwner, isQcInspector, QA_ROLE_TITLE } from "../app/lib/qa-role.mjs";

test("universal audit role is recognized only for the system owner", () => {
  assert.equal(isQaOwner({ id: "usr-milad-zamani", roleTitle: QA_ROLE_TITLE }), true);
  assert.equal(isQaOwner({ id: "usr-other", roleTitle: QA_ROLE_TITLE }), false);
  assert.equal(isQaOwner({ id: "usr-milad-zamani", roleTitle: "مدیر تولید" }), false);
  assert.equal(isQaOwner(null), false);
});

test("QC inspection access includes QC staff and the owner audit role only", () => {
  assert.equal(isQcInspector({ id: "qc-user", roleTitle: "مسئول QC" }), true);
  assert.equal(isQcInspector({ id: "usr-milad-zamani", roleTitle: QA_ROLE_TITLE }), true);
  assert.equal(isQcInspector({ id: "other-user", roleTitle: QA_ROLE_TITLE }), false);
  assert.equal(isQcInspector({ id: "usr-milad-zamani", roleTitle: "مدیر تولید" }), false);
});
