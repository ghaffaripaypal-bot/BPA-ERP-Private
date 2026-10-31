import { canManageCleanroomCustody } from "../app/lib/cleanroom-custody.mjs";
import { AuthUser, hasRolePermission, isProductionManager } from "./auth";

// The role grants the operation; this scope grants the warehouse. Neither alone
// authorizes a stock mutation. Job titles only supply the existing global scope.
export async function warehouseActionScope(d1: D1Database, user: AuthUser, warehouseId: string, action: "view" | "record" | "edit" | "approve") {
  const warehouse = await d1.prepare("SELECT id, code, keeper_user_id as keeperUserId FROM warehouses WHERE id = ? AND is_active = 1").bind(warehouseId).first<{ id: string; code: string; keeperUserId: string }>();
  if (!warehouse) return false;
  if (warehouse.code === "WH-CLEAN" && action !== "view") return canManageCleanroomCustody(d1,user,warehouseId);
  if (warehouse.code === "WH-INJECTION" && action !== "view") return warehouse.keeperUserId===user.id && canManageCleanroomCustody(d1,user);
  if (isProductionManager(user) || user.roleTitle.includes("سرپرست انبارها") || warehouse.keeperUserId === user.id) return true;
  const access = await d1.prepare("SELECT can_view as canView, can_record as canRecord, can_edit as canEdit, can_approve as canApprove FROM warehouse_user_access WHERE warehouse_id = ? AND user_id = ? LIMIT 1").bind(warehouseId, user.id).first<{ canView: number; canRecord: number; canEdit: number; canApprove: number }>();
  return Boolean(access?.canView && (action === "view" || access[action === "record" ? "canRecord" : action === "edit" ? "canEdit" : "canApprove"]));
}

export async function transferCapabilities(d1: D1Database, user: AuthUser) {
  const warehouses = await d1.prepare("SELECT id FROM warehouses WHERE is_active = 1").all<{ id: string }>();
  const recordWarehouseIds: string[] = [], approveWarehouseIds: string[] = [];
  const record = await hasRolePermission(user, "transfer", "record"), approve = await hasRolePermission(user, "transfer", "approve");
  for (const { id } of warehouses.results) {
    if (record && await warehouseActionScope(d1, user, id, "record")) recordWarehouseIds.push(id);
    if (approve && await warehouseActionScope(d1, user, id, "approve")) approveWarehouseIds.push(id);
  }
  return { recordWarehouseIds, approveWarehouseIds, canQc: approve && await hasRolePermission(user, "qc-inspections", "approve") };
}
