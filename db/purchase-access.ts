import { AuthUser, hasRolePermission, isPurchaser, isPurchaseWarehouseReceiver } from './auth';

// Use the same row scope for the list and its private attachments.
export async function purchaseReadScope(user: AuthUser, alias = '') {
  const prefix = alias ? `${alias}.` : '';
  if (!await hasRolePermission(user, 'purchase', 'view')) return {sql:'0',args:[] as string[]};
  if (await hasRolePermission(user,'purchase','edit') || await hasRolePermission(user,'purchase','approve')) return {sql:'1',args:[] as string[]};
  if (isPurchaser(user)) return {sql:`${prefix}status IN ('approved','purchasing','purchased','received')`,args:[] as string[]};
  if (isPurchaseWarehouseReceiver(user)) return {sql:`${prefix}status IN ('purchased','received')`,args:[] as string[]};
  return {sql:`${prefix}requested_by_user_id = ?`,args:[user.id]};
}
