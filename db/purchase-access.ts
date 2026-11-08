import { AuthUser, hasRolePermission, isPurchaser, isPurchaseWarehouseReceiver } from './auth';

// Use the same row scope for the list and its private attachments.
export async function purchaseReadScope(user: AuthUser, alias = '') {
  const prefix = alias ? `${alias}.` : '';
  if (!await hasRolePermission(user, 'purchase', 'view')) return {sql:'0',args:[] as string[]};
  if (await hasRolePermission(user,'purchase','edit') || await hasRolePermission(user,'purchase','approve') || user.permissions?.some(row=>row.viewId==='purchase:decision'&&row.canView)) return {sql:'1',args:[] as string[]};
  if (isPurchaser(user)) return {sql:`(${prefix}requested_by_user_id = ? OR ${prefix}status IN ('approved','purchasing','awaiting_confirmation','purchased','partially_received','received'))`,args:[user.id]};
  if (isPurchaseWarehouseReceiver(user)) return {sql:`(${prefix}requested_by_user_id = ? OR ${prefix}status IN ('purchased','partially_received','received'))`,args:[user.id]};
  return {sql:`${prefix}requested_by_user_id = ?`,args:[user.id]};
}
