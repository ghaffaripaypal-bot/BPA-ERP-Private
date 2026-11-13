import {permissionAllows,monthlyPlanScope} from './access-policy.mjs';
import {systemOwnerScope,factoryManagerScope} from './jk4-access-names.mjs';

export function isSystemOwner(user) {
  return permissionAllows(user, systemOwnerScope, 'view');
}

export function isProductionManager(user) {
  return permissionAllows(user, factoryManagerScope, 'view');
}

export function isProductionPlanner(user) {
  return isProductionManager(user) || permissionAllows(user, monthlyPlanScope, 'view');
}
