import {inspectAssemblyReservations,ReservationInspectionError} from './assembly-reservation-inspection.mjs';
import {isAssemblyMaintenanceOwner} from './assembly-maintenance-policy.mjs';

const fail=code=>new ReservationInspectionError(code);
const explicitIds=value=>Array.isArray(value)&&value.length>0&&value.every(id=>typeof id==='string'&&id.length>0)&&new Set(value).size===value.length;
const conflict="json('PRODUCTION_RESERVATION_CONFLICT')";
function exactRow(db,table,row){
  const columns=Object.keys(row);
  return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM ${table} WHERE ${columns.map(c=>c+' IS ?').join(' AND ')}) THEN 1 ELSE ${conflict} END`).bind(...columns.map(c=>row[c]));
}

/** PREPARE ONLY: trusted complete server snapshot, never client-supplied facts.
 * The future caller must check current action/warehouse permission, the complete
 * approved correction plan and same-day independent backup/restore evidence.
 * These statements and the operation receipt must commit in ONE atomic batch.
 * No HTTP route imports this helper. No order cancellation is performed.
 */
export async function prepareSelectedAssemblyReservationRelease(db,snapshot,request,user){
  if(!isAssemblyMaintenanceOwner(user)||!user.displayName)throw new ReservationInspectionError('OWNER_REQUIRED',403);
  if(!explicitIds(request?.reservationIds)||!explicitIds(request?.targetItemIds)||typeof request.reason!=='string'||request.reason.trim().length<5)throw fail('EXPLICIT_RESERVATION_ITEM_IDS_AND_REASON_REQUIRED');
  const inspection=await inspectAssemblyReservations(snapshot);
  const warehouseId=inspection.warehouse.id;
  if(request.warehouseId!==warehouseId)throw fail('WAREHOUSE_SCOPE_CHANGED');
  if(!/^[a-f0-9]{64}$/.test(request.expectedFingerprint||'')||request.expectedFingerprint!==inspection.fingerprint)throw fail('RESERVATION_REVIEW_CHANGED');
  if(!inspection.allBindingsValid||inspection.blockers.length||inspection.nonOrderReservations.length)throw fail('UNRESOLVED_RESERVATION_BINDING');
  const itemById=new Map(snapshot.items.map(row=>[row.id,row]));
  if(request.targetItemIds.some(id=>itemById.get(id)?.warehouse_id!==warehouseId))throw fail('TARGET_ITEM_OUTSIDE_ASSEMBLY');
  const selected=request.reservationIds.map(id=>inspection.assemblyReservations.find(row=>row.id===id));
  if(selected.some(row=>!row||row.warehouseId!==warehouseId||row.allocations.length!==1||!request.targetItemIds.includes(row.allocations[0].itemId)))throw fail('RESERVATION_OUTSIDE_ASSEMBLY_SELECTION');
  if(request.targetItemIds.some(id=>!selected.some(row=>row.allocations[0].itemId===id)))throw fail('TARGET_ITEM_WITHOUT_SELECTED_RESERVATION');
  const selectedOrderIds=[...new Set(selected.map(row=>row.sourceId))].sort();
  const orders=selectedOrderIds.map(id=>inspection.orders.find(row=>row.id===id));
  // Other-warehouse holds are intentionally retained; all other inspection
  // blockers (including open cleanroom requests) still fail closed.
  for(const order of orders){
    if(!order)throw fail('SOURCE_ORDER_NOT_FOUND');
    const blockers=order.blockers.filter(code=>code!=='OTHER_WAREHOUSE_RESERVATIONS');
    if(blockers.length)throw fail(blockers.join(':'));
  }
  const f=inspection.fingerprintFacts,sourceIds=JSON.stringify(f.orders.map(row=>row.id));
  const statements=[
    exactRow(db,'warehouses',f.warehouse),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=?)=? THEN 1 ELSE ${conflict} END`).bind(warehouseId,snapshot.items.filter(row=>row.warehouse_id===warehouseId).length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM stock_reservations r WHERE r.status='active' AND (r.warehouse_id=? OR EXISTS(SELECT 1 FROM production_stock_allocations a JOIN inventory_items i ON i.id=a.item_id WHERE a.reservation_id=r.id AND i.warehouse_id=?)))=? THEN 1 ELSE ${conflict} END`).bind(warehouseId,warehouseId,inspection.assemblyReservations.length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM stock_reservations WHERE source_type='production_order' AND source_id IN(SELECT value FROM json_each(?)) AND status='active')=? THEN 1 ELSE ${conflict} END`).bind(sourceIds,f.reservations.length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM production_stock_allocations WHERE reservation_id IN(SELECT id FROM stock_reservations WHERE source_type='production_order' AND source_id IN(SELECT value FROM json_each(?)) AND status='active'))=? THEN 1 ELSE ${conflict} END`).bind(sourceIds,f.allocations.length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM cleanroom_material_requests WHERE production_order_id IN(SELECT value FROM json_each(?)))=? THEN 1 ELSE ${conflict} END`).bind(sourceIds,f.supplyRequests.length),
  ];
  for(const [table,rows] of [['inventory_items',f.items],['stock_reservations',f.reservations],['production_stock_allocations',f.allocations],['production_orders',f.orders],['cleanroom_material_requests',f.supplyRequests]])statements.push(...rows.map(row=>exactRow(db,table,row)));
  // Identity/unit races cannot be hidden by an unchanged quantity fingerprint.
  const relevantCatalogIds=new Set(f.items.map(row=>row.catalog_item_id));
  for(const row of snapshot.catalog.filter(row=>relevantCatalogIds.has(row.id))){
    const facts=Object.fromEntries(['id','code','name','base_unit','is_active'].map(key=>[key,row[key]??null]));
    statements.push(exactRow(db,'inventory_catalog',facts));
  }
  const receipt={id:'WRL-'+crypto.randomUUID(),warehouseId,reviewFingerprint:inspection.fingerprint,
    orderIds:selectedOrderIds,targetItemIds:[...request.targetItemIds].sort(),cancelledReservationIds:[...request.reservationIds].sort(),
    protectedOtherWarehouseReservationIds:inspection.orders.flatMap(order=>order.otherWarehouseReservations.map(row=>row.id)).sort(),
    reason:request.reason.trim(),orderChanged:false,stockChanged:false,otherWarehousesChanged:false};
  for(const id of receipt.cancelledReservationIds){
    statements.push(db.prepare("UPDATE stock_reservations SET status='cancelled' WHERE id=? AND warehouse_id=? AND status='active'").bind(id,warehouseId),
      db.prepare(`SELECT CASE WHEN changes()=1 THEN 1 ELSE ${conflict} END`));
  }
  statements.push(db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    VALUES(?,'production','release_selected_assembly_reservations','warehouse_reservations',?,?,?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),warehouseId,receipt.reason,
    JSON.stringify({selectedReservations:selected,protectedOtherWarehouseReservations:inspection.orders.flatMap(order=>order.otherWarehouseReservations),sourceOrders:orders.map(order=>order.sourceOrder)}),
    JSON.stringify(receipt),user.id,user.displayName));
  return {statements,receipt,executionExposed:false,requiresBeforeExecution:['CURRENT_ROLE_AND_WAREHOUSE_PERMISSION','REVIEWED_COMPLETE_CORRECTION_PLAN','SAME_DAY_BACKUP_AND_INDEPENDENT_RESTORE_PROOF']};
}
