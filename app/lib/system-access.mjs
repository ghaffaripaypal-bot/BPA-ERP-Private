import {permissionAllows,monthlyPlanScope} from './access-policy.mjs';
import {systemOwnerScope,factoryManagerScope,factoryManagerRole} from './jk4-access-names.mjs';

export function isSystemOwner(user) {
  return user?.roleTitle!==factoryManagerRole && Boolean(user&&permissionAllows(user, systemOwnerScope, 'view'));
}

export function isProductionManager(user) {
  return isSystemOwner(user) && permissionAllows(user, factoryManagerScope, 'view');
}

export function isFactoryManager(user) {
  return Boolean(user&&permissionAllows(user, factoryManagerScope, 'view')&&!isSystemOwner(user));
}

export function isProductionPlanner(user) {
  return isProductionManager(user) || (!isFactoryManager(user) && permissionAllows(user, monthlyPlanScope, 'view'));
}
