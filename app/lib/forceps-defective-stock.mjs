import {reservationStock} from './production-supply.mjs';
import {resolveAccess} from './access-policy.mjs';
import {isProductionManager} from './system-access.mjs';

const authSql=`SELECT json_object('user',json((SELECT json_object('role',role_title,'active',is_active) FROM factory_users WHERE id=?)),'role',json((SELECT json_group_array(json_object('view',view_id,'v',can_view,'r',can_record,'e',can_edit,'a',can_approve)) FROM (SELECT * FROM role_permissions WHERE role_title=? ORDER BY view_id))),'override',json((SELECT json_group_array(json_object('view',view_id,'v',can_view,'r',can_record,'e',can_edit,'a',can_approve)) FROM (SELECT * FROM user_permission_overrides WHERE user_id=? ORDER BY view_id)))) AS value`;
const assemblyScopeSql=`(?=1 OR w.keeper_user_id=? OR EXISTS(
 SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_record=1))`;
const permissionRow=row=>({viewId:row.view,canView:row.v,canRecord:row.r,canEdit:row.e,canApprove:row.a});
async function checkedPermission(db,user){
 const value=(await db.prepare(authSql).bind(user.id,user.roleTitle,user.id).first())?.value,auth=value?JSON.parse(value):null;
 const grant=auth?.override?.find(r=>r.view==='warehouse')||auth?.role?.find(r=>r.view==='warehouse');
 const outGrant=auth?.override?.find(r=>r.view==='warehouse:out')||auth?.role?.find(r=>r.view==='warehouse:out')||grant;
 const moduleGrant=auth?.override?.find(r=>r.view==='module')||auth?.role?.find(r=>r.view==='module');
 if(!auth?.user||auth.user.role!==user.roleTitle||Number(auth.user.active)!==1||Number(moduleGrant?.v)!==1||Number(moduleGrant?.r)!==1||Number(grant?.v)!==1||Number(grant?.r)!==1||Number(outGrant?.v)!==1||Number(outGrant?.r)!==1)throw Object.assign(Error('کاربر یا مجوز ثبت ماژول و خروج انبار معتبر نیست.'),{status:403});
 const permissions=resolveAccess(user.roleTitle,auth.role.map(permissionRow),auth.override.map(permissionRow),user.id);
 // The assembly scope matches warehouseActionScope for ordinary warehouses.
 const globalScope=isProductionManager({...user,permissions})||user.roleTitle.includes('سرپرست انبارها');
 const scopeArgs=[Number(globalScope),user.id,user.id];
 return {value,scopeArgs};
}

// A stock item is resolved through its active catalog identity, never by name.
async function readDefectiveSources(db,user,productName){
 const authBefore=await checkedPermission(db,user);
 const before=await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first();
 if(!before)throw Object.assign(Error('مرجع موجودی تولید آماده نیست.'),{status:409});
 const products=(await db.prepare("SELECT id,code FROM products WHERE name=? AND is_active=1 AND code IN ('PA-BF-18','PA-BF-23')").bind(productName).all()).results;
 if(products.length!==1)return {sources:[],authBefore};
 const rows=(await db.prepare(`SELECT i.id,i.warehouse_id AS warehouseId,i.catalog_item_id AS catalogId,i.item_name AS itemName,i.unit,i.lot_number AS lotNumber,i.current_qty AS currentQty,w.keeper_user_id AS keeperId,COALESCE(r.request_no,'') AS sourceReference
 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id JOIN warehouses w ON w.id=i.warehouse_id
 LEFT JOIN cleanroom_material_request_lines l ON l.id=CASE WHEN substr(i.id,1,6)='CRASM-' THEN substr(i.id,7) END
 LEFT JOIN cleanroom_material_requests r ON r.id=l.request_id
 WHERE c.code=? AND c.is_active=1 AND c.base_unit='عدد' AND i.unit='عدد' AND w.code='WH-ASSEMBLY' AND w.is_active=1
 AND ${assemblyScopeSql} ORDER BY i.created_at,i.id`).bind(products[0].code,...authBefore.scopeArgs).all()).results;
 const stocks=await reservationStock(db),available=new Map(stocks.map(s=>[s.id,s.available]));
 const after=await db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').first();
 if(authBefore.value!==(await checkedPermission(db,user)).value)throw Object.assign(Error('مجوز انبار هم‌زمان تغییر کرد.'),{status:409});
 if(!after||Number(before.revision)!==Number(after.revision))throw Object.assign(Error('موجودی هم‌زمان تغییر کرد؛ دوباره بررسی کنید.'),{status:409});
 const sources=rows.map(r=>({...r,availableQty:Number(available.get(r.id)||0),productCode:products[0].code,supplyRevision:Number(before.revision)})).filter(r=>r.availableQty>0);
 return {sources,authBefore};
}

export async function forcepsDefectiveSources(db,user,productName){
 return (await readDefectiveSources(db,user,productName)).sources;
}

export async function forcepsDefectivePlan(db,user,{recordId,productName,sourceId,count,workDate}){
 const {sources,authBefore}=await readDefectiveSources(db,user,productName),source=sources.find(s=>s.id===sourceId);
 if(!source||!Number.isSafeInteger(count)||count<=0||source.availableQty<count)throw Object.assign(Error('موجودی آزاد فورسپس در انبار مونتاژ کافی یا قابل دسترسی نیست.'),{status:409});
 const guard=db.prepare(`SELECT CASE WHEN (SELECT revision FROM production_supply_revision WHERE id=1)=? AND EXISTS(
 SELECT 1 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id JOIN warehouses w ON w.id=i.warehouse_id JOIN products p ON p.name=? AND p.code=c.code AND p.is_active=1
 WHERE i.id=? AND i.warehouse_id=? AND i.catalog_item_id=? AND i.item_name=? AND i.unit='عدد' AND i.lot_number=? AND i.current_qty=? AND c.code=? AND c.is_active=1 AND c.base_unit='عدد' AND w.code='WH-ASSEMBLY' AND w.is_active=1
 AND ${assemblyScopeSql}) THEN 1 ELSE json('FORCEPS_STOCK_CONFLICT') END`).bind(source.supplyRevision,productName,source.id,source.warehouseId,source.catalogId,source.itemName,source.lotNumber,source.currentQty,source.productCode,...authBefore.scopeArgs);
 const movement='MOV-'+crypto.randomUUID(),authGuard=db.prepare(`SELECT CASE WHEN (${authSql})=? THEN 1 ELSE json('FORCEPS_PERMISSION_CONFLICT') END`).bind(user.id,user.roleTitle,user.id,authBefore.value);
 return {source,receipt:{count,itemId:source.id,warehouseId:source.warehouseId,catalogId:source.catalogId,productCode:source.productCode,lot:source.lotNumber,movementId:movement},statements:[authGuard,guard,db.prepare('UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=? WHERE id=?').bind(count,workDate,source.id),db.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'production_consume',?,?,?,?,?,?,?,?,?,?,?)").bind(movement,source.warehouseId,source.id,source.itemName,source.unit,-count,source.lotNumber,workDate,recordId,'ضایعات محصول فورسپس در کنترل کیفیت',user.id,user.displayName),db.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'production','forceps_defective','module',?,'کسر فورسپس معیوب در کنترل کیفیت',?,?,?,?)").bind(crypto.randomUUID(),recordId,JSON.stringify({quantity:source.currentQty}),JSON.stringify({itemId:source.id,warehouseId:source.warehouseId,catalogId:source.catalogId,lot:source.lotNumber,count,movementId:movement,quantity:source.currentQty-count}),user.id,user.displayName)]};
}
