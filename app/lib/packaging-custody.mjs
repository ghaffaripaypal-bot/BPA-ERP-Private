const custody = `w.code IN ('WH-PACK','PACKING') AND w.is_active=1
 AND EXISTS(SELECT 1 FROM factory_users keeper WHERE keeper.id=w.keeper_user_id AND keeper.is_active=1)
 AND COALESCE((SELECT CASE WHEN o.can_view=1 AND o.can_record=1 THEN 1 ELSE 0 END
   FROM user_permission_overrides o WHERE o.user_id=? AND o.view_id='packaging:physical-custody'),
   CASE WHEN w.keeper_user_id=? THEN 1 ELSE 0 END)=1
 AND (w.keeper_user_id=? OR EXISTS(SELECT 1 FROM warehouse_user_access a
   WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_record=1))`;

export async function physicalPackagingCustody(db,userId,warehouseId=null) {
  if (!userId) return null;
  return await db.prepare(`SELECT w.id,w.keeper_user_id AS keeperUserId,w.keeper_name AS keeperName
    FROM warehouses w WHERE ${custody} AND ((? IS NULL AND w.code='WH-PACK') OR w.id=?)`)
    .bind(userId,userId,userId,userId,warehouseId,warehouseId).first() || null;
}

export function physicalPackagingCustodyFence(db,userId,warehouseId,keeperId=null) {
  return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses w WHERE ${custody}
    AND w.id=? AND (? IS NULL OR w.keeper_user_id=?))
    THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`)
    .bind(userId,userId,userId,userId,warehouseId,keeperId,keeperId);
}

export async function cartonWarehouseCustody(db,userId) {
  if(userId!=='usr-ghavamzadeh')return null;
  return await db.prepare("SELECT id FROM warehouses WHERE code='WH-FP' AND is_active=1 AND keeper_user_id=?")
    .bind(userId).first() || null;
}
