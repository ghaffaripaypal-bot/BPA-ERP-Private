import { hasRolePermission, requireSessionUser } from '../../db/auth';
import { purchaseReadScope } from '../../db/purchase-access';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { purchaseApprovalAudienceAllows } from '../lib/purchase-approval-audience.mjs';

export const purchaseInboxHref = '/?view=purchase&purchase=requests';
export const purchaseInboxLimit = 10;
export type PurchaseInboxEvidence = {
  kind: 'purchase-inbox';
  accountId: string;
  approvalOnly: boolean;
  rowIds: string[];
};

export function parsePurchaseInboxEvidence(value: PurchaseInboxEvidence): PurchaseInboxEvidence | null {
  const ids = value.rowIds;
  if (typeof value.accountId !== 'string' || !value.accountId.trim() || typeof value.approvalOnly !== 'boolean'
    || !Array.isArray(ids) || ids.length > purchaseInboxLimit + 1
    || ids.some(id => typeof id !== 'string' || !/^[a-z\d][a-z\d_.-]{0,119}$/i.test(id))
    || new Set(ids).size !== ids.length) return null;
  return { kind: 'purchase-inbox', accountId: value.accountId, approvalOnly: value.approvalOnly, rowIds: [...ids] };
}

export async function canReadPurchaseInboxEvidence(request: Request, evidence: PurchaseInboxEvidence) {
  const user = await requireSessionUser(request);
  if (user.id !== evidence.accountId || !await hasRolePermission(user, 'purchase', 'view')) return false;
  if (evidence.approvalOnly && !await purchaseApprovalAudienceAllows(user, (scope: string, action: 'view' | 'record' | 'approve') =>
    hasRolePermission(user, scope, action))) return false;
  if (!evidence.rowIds.length) return true;
  const scope = await purchaseReadScope(user);
  const count = await getRuntimeD1().prepare(`SELECT COUNT(*) AS n FROM purchase_requests
    WHERE (${scope.sql}) AND id IN (SELECT value FROM json_each(?))`)
    .bind(...scope.args, JSON.stringify(evidence.rowIds)).first<{ n: number }>();
  return count?.n === evidence.rowIds.length;
}
