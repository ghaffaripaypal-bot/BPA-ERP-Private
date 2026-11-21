import { AuthUser, hasRolePermission, isPurchaser, isPurchaseWarehouseReceiver } from './auth';

// Use the same row scope for the list and its private attachments.
export async function purchaseReadScope(user: AuthUser, alias = '') {
  const prefix = alias ? `${alias}.` : '';
  if (!await hasRolePermission(user, 'purchase', 'view')) return {sql:'0',args:[] as string[]};
  const own = `${prefix}requested_by_user_id = ?`;
  // Requesters always keep their own rows, including pending / under_review after the
  // request is sent to the manager. Broader stage visibility is added, never substituted.
  if (await hasRolePermission(user,'purchase','edit') || await hasRolePermission(user,'purchase','approve') || user.permissions?.some(row=>row.viewId==='purchase:decision'&&row.canView)) return {sql:'1',args:[] as string[]};
  if (isPurchaser(user)) return {sql:`(${own} OR ${prefix}status IN ('approved','purchasing','awaiting_confirmation','purchased','partially_received','received'))`,args:[user.id]};
  if (isPurchaseWarehouseReceiver(user)) return {sql:`(${own} OR ${prefix}status IN ('purchased','partially_received','received'))`,args:[user.id]};
  return {sql:own,args:[user.id]};
}
