import {factoryManagerRole} from './jk4-access-names.mjs';
import {purchaseStageAllowsAsync} from './purchase-stage-access.mjs';

export const purchaseApprovalOwnerId = 'usr-milad-zamani';
export const purchaseApprovalManagerRole = factoryManagerRole;
export const purchaseApprovalPendingStatuses = Object.freeze(['pending', 'under_review']);

export async function purchaseApprovalAudienceAllows(user, can) {
  if (!user || (user.id !== purchaseApprovalOwnerId && user.roleTitle !== purchaseApprovalManagerRole)) return false;
  return purchaseStageAllowsAsync(user, 'decision', can);
}
