import { exitPermitStageScopes, permissionAllows } from './access-policy.mjs';
import {
  assemblyCustodyScope,
  cleanroomCustodyScope,
  isGoodsKeeper,
  materialsCustodyScope,
  packagingCustodyScope,
} from './jk4-access-names.mjs';
import { isFactoryManager, isSystemOwner } from './system-access.mjs';

const SECURITY_ROLE_RE = /نگهبان|حراست|انتظامات/;

function explicitStageRow(user, scope) {
  return (user?.permissions || []).find((row) => row.viewId === scope);
}

function explicitStageDenied(user, scope) {
  const row = explicitStageRow(user, scope);
  return Boolean(row && Number(row.canView) === 0);
}

export function canViewExitPermits(user) {
  if (!user) return false;
  return permissionAllows(user, 'exit-permits', 'view');
}

export function canCreateExitPermit(user) {
  if (!user) return false;
  return permissionAllows(user, 'exit-permits', 'record');
}

export function canWarehouseExitPermit(user) {
  if (!user || !canViewExitPermits(user)) return false;
  if (permissionAllows(user, exitPermitStageScopes.warehouse, 'view')) return true;
  if (explicitStageDenied(user, exitPermitStageScopes.warehouse)) return false;
  if (!permissionAllows(user, 'warehouse:out', 'record')) return false;
  return Boolean(
    isGoodsKeeper(user) ||
      permissionAllows(user, materialsCustodyScope, 'view') ||
      permissionAllows(user, cleanroomCustodyScope, 'view') ||
      permissionAllows(user, assemblyCustodyScope, 'view') ||
      permissionAllows(user, packagingCustodyScope, 'view') ||
      String(user.roleTitle || '').includes('سرپرست انبارها')
  );
}

export function canSecurityExitPermit(user) {
  if (!user || !canViewExitPermits(user)) return false;
  if (permissionAllows(user, exitPermitStageScopes.security, 'view')) return true;
  if (explicitStageDenied(user, exitPermitStageScopes.security)) return false;
  return SECURITY_ROLE_RE.test(String(user.roleTitle || ''));
}

export function canManagementExitPermit(user) {
  if (!user || !canViewExitPermits(user)) return false;
  if (permissionAllows(user, exitPermitStageScopes.management, 'view')) return true;
  if (explicitStageDenied(user, exitPermitStageScopes.management)) return false;
  return Boolean(
    permissionAllows(user, 'exit-permits', 'approve') &&
      (isSystemOwner(user) || isFactoryManager(user))
  );
}

export function canPrintExitPermit(user) {
  if (!user || !canViewExitPermits(user)) return false;
  return Boolean(
    permissionAllows(user, 'exit-permits', 'print') ||
      isSystemOwner(user) ||
      canWarehouseExitPermit(user) ||
      canSecurityExitPermit(user) ||
      canManagementExitPermit(user)
  );
}

export function exitPermitCapabilities(user) {
  const canView = canViewExitPermits(user);
  const canCreate = canCreateExitPermit(user);
  const canWarehouse = canWarehouseExitPermit(user);
  const canSecurity = canSecurityExitPermit(user);
  const canManagement = canManagementExitPermit(user);
  const canPrint = canPrintExitPermit(user);
  const canSeeAll = Boolean(
    canWarehouse ||
      canSecurity ||
      canManagement ||
      isSystemOwner(user) ||
      isFactoryManager(user)
  );
  return {
    canView,
    canCreate,
    canWarehouse,
    canSecurity,
    canManagement,
    canPrint,
    canSeeAll,
  };
}
