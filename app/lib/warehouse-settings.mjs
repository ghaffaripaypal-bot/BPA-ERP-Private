import { permissionAllows } from './access-policy.mjs';
import { warehouseCatalogIdentityEditScope, warehouseHistoricalOperationsScope, warehouseExistingNetworkReadIds, warehouseExistingNetworkReadScope, warehouseManageSettingsScope, warehousePackingAccessAdminScope, warehousePackingLegacyMovementId, warehousePackingLegacyMovementScope, warehousePackingPrimaryId } from './jk4-access-names.mjs';

const packingAccessCodes = new Map([
  [warehousePackingLegacyMovementId, 'PACKING'],
  [warehousePackingPrimaryId, 'WH-PACK'],
]);
const historicalOperationCodes = new Map([
  [warehousePackingLegacyMovementId, 'PACKING'],
  ['WHS-WH-ASSEMBLY', 'WH-ASSEMBLY'],
  ['WHS-WH-INJECTION', 'WH-INJECTION'],
]);

export function historicalWarehouseActionAllowed(user, warehouse, action) {
  const expectedCode=historicalOperationCodes.get(warehouse.id);
  return Boolean(warehouse.isActive&&expectedCode&&warehouse.code===expectedCode&&
    permissionAllows(user,warehouseHistoricalOperationsScope,action));
}

export async function historicalAssemblyActionAllowed(db, user, id, action) {
  if(id!=='WHS-WH-ASSEMBLY')return false;
  const warehouse=await db.prepare("SELECT id,code,is_active AS isActive FROM warehouses WHERE id=?").bind(id).first();
  return Boolean(warehouse&&historicalWarehouseActionAllowed(user,warehouse,action));
}

export function historicalWarehouseActionFence(db, user, id, action, conflict) {
  const column={record:'can_record',edit:'can_edit',approve:'can_approve'}[action];
  if(!column)throw Error('WAREHOUSE_HISTORICAL_ACTION_INVALID');
  return db.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM warehouses w JOIN factory_users u ON u.id=? AND u.is_active=1
    JOIN role_permissions p ON p.role_title=u.role_title
    WHERE w.id=? AND w.code=? AND w.is_active=1 AND p.view_id=? AND p.can_view=1 AND p.${column}=1
    AND NOT EXISTS (
      SELECT 1 FROM user_permission_overrides o
      WHERE o.user_id=u.id AND o.view_id=p.view_id AND (o.can_view=0 OR o.${column}=0)
    )
  ) THEN 1 ELSE json(?) END`).bind(user.id,id,historicalOperationCodes.get(id)??'',warehouseHistoricalOperationsScope,conflict);
}

export function existingWarehouseReadIds(user) {
  return permissionAllows(user, warehouseExistingNetworkReadScope) ? warehouseExistingNetworkReadIds : [];
}

export function warehouseStockViewScope(user, allWarehouses = false) {
  const historicalIds = existingWarehouseReadIds(user);
  const historicalScope = historicalIds.length ? `OR w.id IN (${historicalIds.map(() => '?').join(', ')})` : '';
  return {
    sql: `(? = 1 OR w.keeper_user_id = ? OR EXISTS (
      SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id = w.id AND a.user_id = ? AND a.can_view = 1
    ) ${historicalScope})`,
    args: [Number(allWarehouses), user.id, user.id, ...historicalIds],
  };
}

/** A transfer is visible from either endpoint. The alias is supplied by the SQL caller. */
export function warehouseTransferReadScope(userId, historicalIds, allTransfers, alias = 't') {
  const historical = historicalIds.length ? ` OR w.id IN (${historicalIds.map(() => '?').join(',')})` : '';
  const allowed = `SELECT w.id FROM warehouses w LEFT JOIN warehouse_user_access a
    ON a.warehouse_id = w.id AND a.user_id = ? WHERE w.keeper_user_id = ? OR a.can_view = 1${historical}`;
  const endpointArgs = [userId, userId, ...historicalIds];
  return {
    sql: `(? = 1 OR ${alias}.source_warehouse_id IN (${allowed}) OR ${alias}.target_warehouse_id IN (${allowed}))`,
    args: [Number(allTransfers), ...endpointArgs, ...endpointArgs],
  };
}

export function existingPackingMovementAllowed(user, warehouse, action) {
  return (action==='in'||action==='out'||action==='return') && warehouse.id===warehousePackingLegacyMovementId &&
    warehouse.code==='PACKING' && permissionAllows(user, warehousePackingLegacyMovementScope, 'record');
}

export function existingPackingMovementFence(db, user, id) {
  return db.prepare(`SELECT CASE WHEN EXISTS(
    SELECT 1 FROM warehouses w JOIN factory_users u ON u.id=? AND u.is_active=1
    JOIN role_permissions p ON p.role_title=u.role_title AND p.view_id=?
    WHERE w.id=? AND w.code='PACKING' AND w.is_active=1 AND p.can_view=1 AND p.can_record=1
  ) THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END`).bind(user.id,warehousePackingLegacyMovementScope,id);
}

export function packingAccessAdministrationAllowed(user, warehouse) {
  const expectedCode = packingAccessCodes.get(warehouse.id);
  return Boolean(expectedCode && expectedCode===warehouse.code) &&
    Boolean(warehouse.isActive) && permissionAllows(user,warehousePackingAccessAdminScope,'edit');
}

export function catalogIdentityEditAllowed(user) {
  return permissionAllows(user,warehouseCatalogIdentityEditScope,'edit');
}

export function catalogIdentityEditFence(db, user) {
  return db.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM factory_users u JOIN role_permissions p ON p.role_title=u.role_title
    WHERE u.id=? AND u.is_active=1 AND p.view_id=? AND p.can_view=1 AND p.can_edit=1
    AND NOT EXISTS (
      SELECT 1 FROM user_permission_overrides o
      WHERE o.user_id=u.id AND o.view_id=p.view_id AND (o.can_view=0 OR o.can_edit=0)
    )
  ) THEN 1 ELSE json('CATALOG_IDENTITY_CONFLICT') END`).bind(user.id,warehouseCatalogIdentityEditScope);
}

export function scopedWarehousePeerAccess(user, warehouse, peerId) {
  if(!warehouse||peerId===user.id||peerId===warehouse.keeperUserId)return {allowed:false,packingAdmin:false};
  const packingAdmin=packingAccessAdministrationAllowed(user,warehouse);
  const isKeeper=warehouse.keeperUserId===user.id && warehouseSettingsAllowed(user,'edit');
  return {allowed:packingAdmin||isKeeper,packingAdmin};
}

export function warehouseAccessAdministrationFence(db, user, id, peerId, packingAdmin) {
  const authorization = packingAdmin ? `w.code=? AND w.is_active=1 AND EXISTS (
    SELECT 1 FROM factory_users u JOIN role_permissions p ON p.role_title=u.role_title
    WHERE u.id=? AND u.is_active=1 AND p.view_id=? AND p.can_view=1 AND p.can_edit=1
  )` : 'w.keeper_user_id=?';
  const scope = packingAdmin ? [packingAccessCodes.get(id)??'',user.id,warehousePackingAccessAdminScope] : [user.id];
  return db.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM warehouses w WHERE w.id=? AND w.keeper_user_id<>? AND ?<>? AND ${authorization}
  ) THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END`).bind(id,peerId,peerId,user.id,...scope);
}

export function warehouseSettingsAllowed(user, action = 'view') {
  return permissionAllows(user, warehouseManageSettingsScope, action);
}

const covers = (warehouse, action = 'edit') => `(${warehouse}.keeper_user_id = ? OR EXISTS (
  SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id = ${warehouse}.id
  AND a.user_id = ? AND a.can_view = 1 AND a.can_${action} = 1))`;

export async function managedWarehouseIds(db, user) {
  if (!warehouseSettingsAllowed(user, 'edit')) return [];
  const rows = await db.prepare(`SELECT w.id FROM warehouses w WHERE ${covers('w')}`).bind(user.id, user.id).all();
  return rows.results.map(row => row.id);
}

export async function warehouseSettingTarget(db, user, id, action = 'edit') {
  if (!warehouseSettingsAllowed(user, action)) return null;
  return db.prepare(`SELECT w.id,w.code,w.name,w.keeper_user_id AS keeperUserId,w.warehouse_type AS warehouseType,w.is_active AS isActive
    FROM warehouses w WHERE w.id = ? AND ${covers('w', action)}`).bind(id, user.id, user.id).first();
}

export function warehouseSettingFence(db, user, id, { action = 'edit', keeperOnly = false, requireEmpty = false } = {}) {
  const scope = keeperOnly ? 'w.keeper_user_id = ?' : covers('w', action);
  const empty = requireEmpty ? 'AND NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.warehouse_id=w.id AND i.current_qty<>0)' : '';
  return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses w WHERE w.id=? AND ${scope} ${empty})
    THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END`).bind(id, user.id, ...(keeperOnly ? [] : [user.id]));
}

const catalogScope = `(c.created_by_user_id = ? OR EXISTS (
  SELECT 1 FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id
  WHERE i.catalog_item_id = c.id AND ${covers('w')}
)) AND NOT EXISTS (
  SELECT 1 FROM inventory_items i WHERE i.catalog_item_id = c.id AND NOT EXISTS (
    SELECT 1 FROM warehouses w WHERE w.id = i.warehouse_id AND ${covers('w')}
  )
) AND NOT EXISTS (
  SELECT 1 FROM warehouse_catalog_assignments a WHERE a.catalog_item_id = c.id AND NOT EXISTS (
    SELECT 1 FROM warehouses w WHERE w.id = a.warehouse_id AND ${covers('w')}
  )
)`;

export async function scopedCatalogIds(db, user) {
  if (!warehouseSettingsAllowed(user, 'edit')) return [];
  const rows = await db.prepare(`SELECT c.id FROM inventory_catalog c WHERE ${catalogScope}`).bind(user.id,user.id,user.id,user.id,user.id,user.id,user.id).all();
  return rows.results.map(row => row.id);
}

export function scopedCatalogFence(db, user, id) {
  return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog c WHERE c.id=? AND ${catalogScope})
    THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END`).bind(id,user.id,user.id,user.id,user.id,user.id,user.id,user.id);
}
