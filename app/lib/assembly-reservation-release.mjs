import {inspectAssemblyReservations,ReservationInspectionError} from './assembly-reservation-inspection.mjs';
import {releaseOrderStatements} from './production-supply.mjs';
import {isAssemblyMaintenanceOwner} from './assembly-maintenance-policy.mjs';

const fail=code=>new ReservationInspectionError(code);
const explicitIds=value=>Array.isArray(value)&&value.length>0&&value.every(id=>typeof id==='string'&&id.length>0)&&new Set(value).size===value.length;
const conflict="json('PRODUCTION_RESERVATION_CONFLICT')";
// Table/column identifiers below come only from the server inspection projection.
function exactRow(db,table,row){
  const columns=Object.keys(row);
  return db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM ${table} WHERE ${columns.map(c=>c+' IS ?').join(' AND ')}) THEN 1 ELSE ${conflict} END`).bind(...columns.map(c=>row[c]));
}

/** PREPARE ONLY. snapshot is a complete trusted server read, never client JSON.
 * The caller must verify action/warehouse permission, the reviewed complete
 * correction plan and independent same-day backup before any execution.
 * Commit through beginOperation so its receipt and this entire batch are atomic.
 * No HTTP write entry point is exposed by this module.
 */
export async function prepareAssemblyReservationRelease(db,snapshot,request,user){
  if(!isAssemblyMaintenanceOwner(user)||!user.displayName)throw new ReservationInspectionError('OWNER_REQUIRED',403);
  if(!explicitIds(request?.orderIds)||!explicitIds(request?.targetItemIds)||typeof request.reason!=='string'||request.reason.trim().length<5)throw fail('EXPLICIT_ORDER_ITEM_IDS_AND_REASON_REQUIRED');
  const inspection=await inspectAssemblyReservations(snapshot);
  if(request.warehouseId!==inspection.warehouse.id)throw fail('WAREHOUSE_SCOPE_CHANGED');
  if(!/^[a-f0-9]{64}$/.test(request.expectedFingerprint||'')||request.expectedFingerprint!==inspection.fingerprint)throw fail('RESERVATION_REVIEW_CHANGED');
  if(!inspection.allBindingsValid||inspection.blockers.length)throw fail('UNRESOLVED_RESERVATION_BINDING');
  const itemById=new Map(snapshot.items.map(row=>[row.id,row]));
  if(request.targetItemIds.some(id=>itemById.get(id)?.warehouse_id!==inspection.warehouse.id))throw fail('TARGET_ITEM_OUTSIDE_ASSEMBLY');
  const chosen=request.orderIds.map(id=>inspection.orders.find(row=>row.id===id));
  if(chosen.some(row=>!row))throw fail('ORDER_NOT_IN_REVIEW');
  for(const order of chosen){
    if(!order.releaseEligible)throw fail(order.blockers.join(':'));
    if(!order.reservations.some(r=>r.allocations.some(a=>request.targetItemIds.includes(a.itemId))))throw fail('ORDER_DOES_NOT_RESERVE_REQUESTED_ITEM');
  }
  const f=inspection.fingerprintFacts,warehouseId=inspection.warehouse.id,sourceIds=JSON.stringify(f.orders.map(row=>row.id));
  const statements=[
    exactRow(db,'warehouses',f.warehouse),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=?)=? THEN 1 ELSE ${conflict} END`).bind(warehouseId,snapshot.items.filter(row=>row.warehouse_id===warehouseId).length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM stock_reservations r WHERE r.status='active' AND (r.warehouse_id=? OR EXISTS(SELECT 1 FROM production_stock_allocations a JOIN inventory_items i ON i.id=a.item_id WHERE a.reservation_id=r.id AND i.warehouse_id=?)))=? THEN 1 ELSE ${conflict} END`).bind(warehouseId,warehouseId,inspection.assemblyReservations.length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM stock_reservations WHERE source_type='production_order' AND source_id IN(SELECT value FROM json_each(?)) AND status='active')=? THEN 1 ELSE ${conflict} END`).bind(sourceIds,f.reservations.length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM production_stock_allocations WHERE reservation_id IN(SELECT id FROM stock_reservations WHERE source_type='production_order' AND source_id IN(SELECT value FROM json_each(?)) AND status='active'))=? THEN 1 ELSE ${conflict} END`).bind(sourceIds,f.allocations.length),
    db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM cleanroom_material_requests WHERE production_order_id IN(SELECT value FROM json_each(?)))=? THEN 1 ELSE ${conflict} END`).bind(sourceIds,f.supplyRequests.length),
  ];
  for(const [table,rows] of [['inventory_items',f.items],['stock_reservations',f.reservations],['production_stock_allocations',f.allocations],['production_orders',f.orders],['cleanroom_material_requests',f.supplyRequests]]){
    statements.push(...rows.map(row=>exactRow(db,table,row)));
  }
  const receipt={id:'WRL-'+crypto.randomUUID(),warehouseId,reviewFingerprint:inspection.fingerprint,
    orderIds:[...request.orderIds].sort(),targetItemIds:[...request.targetItemIds].sort(),cancelledReservationIds:[],reason:request.reason.trim(),stockChanged:false,otherWarehousesChanged:false};
  for(const order of [...chosen].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)){
    statements.push(
      db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stock_reservations WHERE source_type='production_order' AND source_id=? AND status='active' AND warehouse_id<>?) AND NOT EXISTS(SELECT 1 FROM cleanroom_material_requests WHERE production_order_id=? AND status IN('requested','partially_delivered')) THEN 1 ELSE ${conflict} END`).bind(order.id,warehouseId,order.id),
      db.prepare("UPDATE production_orders SET status='cancelled' WHERE id=? AND status='released'").bind(order.id),
      db.prepare(`SELECT CASE WHEN changes()=1 THEN 1 ELSE ${conflict} END`),
      ...await releaseOrderStatements(db,order.id,user,receipt.reason,false),
      db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stock_reservations WHERE source_type='production_order' AND source_id=? AND status='active') THEN 1 ELSE ${conflict} END`).bind(order.id),
    );
    const cancelledReservationIds=order.reservations.map(row=>row.id).sort();receipt.cancelledReservationIds.push(...cancelledReservationIds);
    statements.push(db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      VALUES(?,'production','release_order','order_supply',?,?,?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),order.id,receipt.reason,
      JSON.stringify({order:order.sourceOrder,reservations:order.reservations}),
      JSON.stringify({receiptId:receipt.id,warehouseId,orderStatus:'cancelled',cancelledReservationIds,targetItemIds:receipt.targetItemIds,reviewFingerprint:receipt.reviewFingerprint}),user.id,user.displayName));
  }
  return {statements,receipt,executionExposed:false,requiresBeforeExecution:['CURRENT_ROLE_AND_WAREHOUSE_PERMISSION','REVIEWED_COMPLETE_CORRECTION_PLAN','SAME_DAY_BACKUP_AND_INDEPENDENT_RESTORE_PROOF']};
}
