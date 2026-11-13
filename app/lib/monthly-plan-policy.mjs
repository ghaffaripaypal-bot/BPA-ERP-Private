import {monthlyPlanScope,permissionAllows} from './access-policy.mjs';

export {monthlyPlanScope};

export function canReadMonthlyPlan(user) {
  return permissionAllows(user, monthlyPlanScope, 'view');
}

export function canManageMonthlyPlan(user) {
  return permissionAllows(user, monthlyPlanScope, 'record');
}

export function monthlyPlanPermission(user, action = 'view') {
  return action === 'view' ? canReadMonthlyPlan(user) : canManageMonthlyPlan(user);
}
