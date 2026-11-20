import test from "node:test";
import assert from "node:assert/strict";
import { isQaOwner, isQcInspector, QA_ROLE_TITLE } from "../app/lib/qa-role.mjs";
import { resolveAccess } from "../app/lib/access-policy.mjs";
import { qcRoleTitle } from "../app/lib/jk4-access-names.mjs";

// JK4: system ownership is the protected «admin:system-owner» scope held by the
// comprehensive audit role, not a hard-coded user id.
const full = { canView: 1, canRecord: 1, canEdit: 1, canApprove: 1 };
const ownerGrant = [{ viewId: "admin", ...full }, { viewId: "admin:system-owner", canView: 1, canRecord: 0, canEdit: 0, canApprove: 0 }];
const user = (id, roleTitle, base = []) => ({ id, roleTitle, permissions: resolveAccess(roleTitle, base, []) });

test("universal audit role is recognized only through the protected system-owner scope", () => {
  assert.equal(isQaOwner(user("usr-milad-zamani", QA_ROLE_TITLE, ownerGrant)), true);
  assert.equal(isQaOwner(user("usr-other", QA_ROLE_TITLE, [])), false);
  assert.equal(isQaOwner(user("usr-milad-zamani", "مدیر تولید", [{ viewId: "admin", ...full }])), false);
  assert.equal(isQaOwner(null), false);
});

test("QC inspection access includes QC staff and the owner audit role only", () => {
  assert.equal(isQcInspector({ id: "qc-user", roleTitle: qcRoleTitle }), true);
  assert.equal(isQcInspector(user("usr-milad-zamani", QA_ROLE_TITLE, ownerGrant)), true);
  assert.equal(isQcInspector(user("other-user", QA_ROLE_TITLE, [])), false);
  assert.equal(isQcInspector(user("usr-milad-zamani", "مدیر تولید", [{ viewId: "admin", ...full }])), false);
});