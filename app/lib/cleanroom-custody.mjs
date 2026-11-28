import {materialsKeeperRole} from './jk4-access-names.mjs';
import {isQaOwner} from './qa-role.mjs';
import {isFactoryManager} from './system-access.mjs';

/** The owner-confirmed custody applies only to the exact active cleanroom master.
 * Reading custody never creates masters, grants access, or rewrites event history.
 * @param {D1Database} d1
 * @returns {Promise<{id:string,keeperUserId:string,keeperName:string}|null>}
 */
export async function activeCleanroomCustody(d1) {
  return d1.prepare(`SELECT w.id, w.keeper_user_id as keeperUserId,
    u.display_name as keeperName FROM warehouses w
    JOIN factory_users u ON u.id=w.keeper_user_id AND u.is_active=1
    WHERE w.code='WH-CLEAN' AND w.is_active=1 AND w.keeper_user_id='usr-vahedi'
    LIMIT 1`).first();
}

/** Resource scope only; callers must also enforce the operation's role permission.
 * @param {D1Database} d1
 * @param {{id:string}} user
 * @param {string} [warehouseId]
 */
export async function canManageCleanroomCustody(d1, user, warehouseId) {
  const custody = await activeCleanroomCustody(d1);
  return Boolean(custody && user.id === custody.keeperUserId && (!warehouseId || custody.id === warehouseId));
}

export function isCleanroomProductionSupervisor(user) {
  return /سرپرست تولید|کمک.?سرپرست تولید/.test(user.roleTitle) || isQaOwner(user);
}

/** Callers enforce the cleanroom-requests section permission before this resource check. */
export async function mayReadCleanroomRequests(user, custody, productionManager, mayViewWarehouse) {
  if (productionManager || isFactoryManager(user) || isCleanroomProductionSupervisor(user) ||
      user.roleTitle.includes("انبار کلین‌روم") || user.roleTitle.includes("سرپرست انبارها") ||
      custody?.keeperUserId === user.id) return true;
  return Boolean(custody && user.roleTitle === materialsKeeperRole && await mayViewWarehouse(custody.id));
}
