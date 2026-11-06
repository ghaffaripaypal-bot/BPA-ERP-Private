import {payloadHash} from './operation-payload.mjs';

export class ReservationInspectionError extends Error {
  constructor(code,status=409){super(code);this.name='ReservationInspectionError';this.status=status;}
}
const text=value=>typeof value==='string'&&value.trim().length>0;
const amount=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const sortId=rows=>[...rows].sort((a,b)=>String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0);
const fields=(row,keys)=>Object.fromEntries(keys.map(key=>[key,row[key]===undefined?null:row[key]]));
const orderFields=['id','order_code','plan_id','product_name','bom_revision_id','bom_revision_no','work_date','target_count','status'];
const reservationFields=['id','source_type','source_id','warehouse_id','catalog_item_id','item_name','quantity','fulfilled_qty','status'];
const allocationFields=['reservation_id','item_id','unit','kind','entity_key','bom_revision_id'];

/** Uses only the complete, unfiltered source snapshot already read by flow-report.
 * This is evidence, not authorization to release a reservation or change stock.
 */
export async function inspectAssemblyReservations(snapshot,scope={}) {
  if(['from','to','product'].some(key=>scope[key]!==undefined&&scope[key]!==''))throw new ReservationInspectionError('UNFILTERED_SNAPSHOT_REQUIRED',400);
  const required=['warehouses','items','catalog','orders','reservations','allocations','supplyRequests'];
  if(!snapshot||required.some(key=>!Array.isArray(snapshot[key])))throw new ReservationInspectionError('RESERVATION_SNAPSHOT_INCOMPLETE');
  const unique=(rows,key,code)=>{
    const values=rows.map(row=>row[key]);
    if(values.some(value=>!text(value))||new Set(values).size!==values.length)throw new ReservationInspectionError(code);
    return new Map(rows.map(row=>[row[key],row]));
  };
  const items=unique(snapshot.items,'id','DUPLICATE_OR_MISSING_ITEM_ID');
  const reservations=unique(snapshot.reservations,'id','DUPLICATE_RESERVATION_ID');
  const orders=unique(snapshot.orders,'id','DUPLICATE_OR_MISSING_ORDER_ID');
  unique(snapshot.allocations,'reservation_id','DUPLICATE_ALLOCATION_RESERVATION_ID');
  const warehouses=unique(snapshot.warehouses,'id','DUPLICATE_OR_MISSING_WAREHOUSE_ID');
  const catalog=unique(snapshot.catalog,'id','DUPLICATE_OR_MISSING_CATALOG_ID');
  const matches=snapshot.warehouses.filter(row=>row.code==='WH-ASSEMBLY'&&Number(row.is_active)===1);
  if(matches.length!==1)throw new ReservationInspectionError('ASSEMBLY_WAREHOUSE_NOT_UNIQUE_OR_ACTIVE');
  const warehouse=matches[0],assemblyItemIds=new Set(snapshot.items.filter(row=>row.warehouse_id===warehouse.id).map(row=>row.id));
  const bindings=new Map(snapshot.allocations.map(row=>[row.reservation_id,row]));
  const orphanAssemblyAllocations=snapshot.allocations.filter(row=>assemblyItemIds.has(row.item_id)&&!reservations.has(row.reservation_id))
    .map(row=>({reservationId:row.reservation_id,itemId:row.item_id,unit:row.unit}));
  const project=row=>{
    const blockers=[],a=bindings.get(row.id),item=a?items.get(a.item_id):null;
    const validQty=amount(row.quantity)&&amount(row.fulfilled_qty)&&row.fulfilled_qty<=row.quantity;
    if(!validQty)blockers.push('INVALID_RESERVATION_QUANTITY');
    if(!text(row.source_type)||!text(row.source_id))blockers.push('UNKNOWN_RESERVATION_SOURCE');
    if(!warehouses.has(row.warehouse_id))blockers.push('RESERVATION_WAREHOUSE_NOT_FOUND');
    if(!a)blockers.push('LEGACY_RESERVATION_WITHOUT_ITEM_BINDING');
    else if(!item)blockers.push('ALLOCATION_ITEM_NOT_FOUND');
    else {
      if(item.warehouse_id!==row.warehouse_id)blockers.push('ALLOCATION_WAREHOUSE_MISMATCH');
      if(!text(item.unit)||a.unit!==item.unit)blockers.push('ALLOCATION_UNIT_MISMATCH');
      const c=catalog.get(item.catalog_item_id);
      if(!c||c.base_unit!==item.unit||row.catalog_item_id!==item.catalog_item_id)blockers.push('ALLOCATION_CATALOG_IDENTITY_MISMATCH');
    }
    return {id:row.id,sourceType:row.source_type,sourceId:row.source_id,warehouseId:row.warehouse_id,
      warehouseCode:warehouses.get(row.warehouse_id)?.code||'',catalogId:row.catalog_item_id,itemName:row.item_name,
      quantity:row.quantity,fulfilledQty:row.fulfilled_qty,remainingQty:validQty?row.quantity-row.fulfilled_qty:null,
      status:row.status,allocations:a?[{reservationId:a.reservation_id,itemId:a.item_id,unit:a.unit,kind:a.kind,entityKey:a.entity_key,bomRevisionId:a.bom_revision_id}]:[],blockers};
  };
  const active=snapshot.reservations.filter(row=>row.status==='active');
  const assemblyRaw=active.filter(row=>row.warehouse_id===warehouse.id||assemblyItemIds.has(bindings.get(row.id)?.item_id));
  const assemblyReservations=sortId(assemblyRaw).map(project);
  const sourceOrderIds=[...new Set(assemblyRaw.filter(row=>row.source_type==='production_order'&&text(row.source_id)).map(row=>row.source_id))].sort();
  const relevantReservations=active.filter(row=>sourceOrderIds.includes(row.source_id)&&row.source_type==='production_order');
  const sourceOrders=sourceOrderIds.map(id=>{
    const source=orders.get(id),holds=sortId(relevantReservations.filter(row=>row.source_id===id)).map(project);
    const otherWarehouseReservations=holds.filter(row=>row.warehouseId!==warehouse.id);
    const requests=snapshot.supplyRequests.filter(row=>row.production_order_id===id&&['requested','partially_delivered'].includes(row.status));
    const blockers=[];
    if(!source)blockers.push('SOURCE_ORDER_NOT_FOUND');else if(source.status!=='released')blockers.push('ORDER_NOT_RELEASED');
    if(otherWarehouseReservations.length)blockers.push('OTHER_WAREHOUSE_RESERVATIONS');
    if(requests.length)blockers.push('OPEN_CLEANROOM_REQUEST');
    if(holds.some(row=>row.blockers.length))blockers.push('UNRESOLVED_RESERVATION_BINDING');
    return {id,orderCode:source?.order_code||'',status:source?.status||null,sourceOrder:source?fields(source,orderFields):null,
      reservations:holds,otherWarehouseReservations,openCleanroomRequests:sortId(requests).map(row=>fields(row,['id','request_no','production_order_id','status'])),
      blockers,releaseEligible:blockers.length===0,releasePerformed:false};
  });
  const relevantIds=new Set(relevantReservations.map(row=>row.id));
  const relevantAllocations=snapshot.allocations.filter(row=>relevantIds.has(row.reservation_id));
  const relatedItemIds=new Set([...assemblyItemIds,...relevantAllocations.map(row=>row.item_id)]);
  const facts={warehouse:fields(warehouse,['id','code','name','is_active']),
    items:sortId(snapshot.items.filter(row=>relatedItemIds.has(row.id))).map(row=>fields(row,['id','warehouse_id','catalog_item_id','item_name','unit','current_qty'])),
    reservations:sortId(relevantReservations).map(row=>fields(row,reservationFields)),
    allocations:[...relevantAllocations].sort((a,b)=>a.reservation_id<b.reservation_id?-1:a.reservation_id>b.reservation_id?1:0).map(row=>fields(row,allocationFields)),
    orders:sortId(snapshot.orders.filter(row=>sourceOrderIds.includes(row.id))).map(row=>fields(row,orderFields)),
    supplyRequests:sortId(snapshot.supplyRequests.filter(row=>sourceOrderIds.includes(row.production_order_id))).map(row=>fields(row,['id','request_no','production_order_id','status']))};
  return {warehouse:{id:warehouse.id,code:warehouse.code,name:warehouse.name},sourceSnapshotComplete:true,
    fingerprint:await payloadHash(facts),fingerprintFacts:facts,assemblyReservations,orders:sourceOrders,
    nonOrderReservations:assemblyReservations.filter(row=>row.sourceType!=='production_order'),orphanAssemblyAllocations,
    blockers:orphanAssemblyAllocations.length?['ORPHAN_ASSEMBLY_ALLOCATION']:[],
    allBindingsValid:assemblyReservations.every(row=>row.blockers.length===0)&&orphanAssemblyAllocations.length===0,
    otherWarehouseEffectsIncluded:true,releasePerformed:false,stockChanged:false};
}
