import test from 'node:test';
import assert from 'node:assert/strict';

async function inspect(snapshot,scope={}) {
  const feature=await import('../app/lib/assembly-reservation-inspection.mjs');
  return feature.inspectAssemblyReservations(snapshot,scope);
}
function fixture() {
  return {
    warehouses:[{id:'A',code:'WH-ASSEMBLY',name:'مونتاژ آزمون',is_active:1},{id:'R',code:'WH-RAW',name:'انبار دیگر آزمون',is_active:1}],
    items:[{id:'A1',warehouse_id:'A',catalog_item_id:'C',item_name:'قطعه آزمون',unit:'عدد',current_qty:20},{id:'R1',warehouse_id:'R',catalog_item_id:'C',item_name:'قطعه آزمون',unit:'عدد',current_qty:10}],
    catalog:[{id:'C',code:'PART-TEST',name:'قطعه آزمون',base_unit:'عدد',is_active:1}],
    orders:[{id:'O',order_code:'ORDER-TEST',plan_id:'P',product_name:'محصول آزمون',bom_revision_id:'B',bom_revision_no:1,work_date:'1405/01/01',target_count:20,status:'released'}],
    reservations:[{id:'RA',source_type:'production_order',source_id:'O',warehouse_id:'A',catalog_item_id:'C',item_name:'قطعه آزمون',quantity:8,fulfilled_qty:2,status:'active'}],
    allocations:[{reservation_id:'RA',item_id:'A1',unit:'عدد',kind:'raw',entity_key:'',bom_revision_id:'B'}],
    supplyRequests:[],
  };
}

test('read-only inspection exposes exact reservation, item and source-order identities without mutating input',async()=>{
  const source=fixture(),before=structuredClone(source),result=await inspect(source);
  assert.equal(result.warehouse.id,'A');
  assert.equal(result.sourceSnapshotComplete,true);
  assert.equal(result.assemblyReservations[0].id,'RA');
  assert.equal(result.assemblyReservations[0].sourceId,'O');
  assert.equal(result.assemblyReservations[0].remainingQty,6);
  assert.equal(result.assemblyReservations[0].allocations[0].itemId,'A1');
  assert.equal(result.orders[0].releaseEligible,true);
  assert.equal(result.orders[0].orderCode,'ORDER-TEST');
  assert.match(result.fingerprint,/^[a-f0-9]{64}$/);
  assert.deepEqual(source,before);
});

test('an active zero-remaining reservation in another warehouse stops the whole order too',async()=>{
  const source=fixture();
  source.reservations.push({id:'RR',source_type:'production_order',source_id:'O',warehouse_id:'R',catalog_item_id:'C',item_name:'قطعه آزمون',quantity:3,fulfilled_qty:3,status:'active'});
  source.allocations.push({reservation_id:'RR',item_id:'R1',unit:'عدد',kind:'raw',entity_key:'',bom_revision_id:'B'});
  const result=await inspect(source),order=result.orders[0];
  assert.equal(order.releaseEligible,false);
  assert.deepEqual(order.otherWarehouseReservations.map(r=>r.id),['RR']);
  assert.ok(order.blockers.includes('OTHER_WAREHOUSE_RESERVATIONS'));
  assert.equal(order.reservations.length,2);
});

test('open cleanroom requests, missing orders and already cancelled orders remain explicit blockers',async()=>{
  const source=fixture();source.supplyRequests.push({id:'CR',request_no:'CR-TEST',production_order_id:'O',status:'partially_delivered'});
  let result=await inspect(source);assert.equal(result.orders[0].releaseEligible,false);assert.equal(result.orders[0].openCleanroomRequests[0].id,'CR');
  source.supplyRequests=[];source.orders[0].status='cancelled';result=await inspect(source);assert.ok(result.orders[0].blockers.includes('ORDER_NOT_RELEASED'));
  source.orders=[];result=await inspect(source);assert.ok(result.orders[0].blockers.includes('SOURCE_ORDER_NOT_FOUND'));
});

test('missing/legacy bindings and non-order holds are unknown or another document operation, never zero',async()=>{
  const source=fixture();source.allocations=[];
  let result=await inspect(source);assert.equal(result.orders[0].releaseEligible,false);assert.ok(result.assemblyReservations[0].blockers.includes('LEGACY_RESERVATION_WITHOUT_ITEM_BINDING'));
  source.reservations[0].source_type='cleanroom_request';result=await inspect(source);assert.equal(result.orders.length,0);assert.equal(result.nonOrderReservations[0].sourceType,'cleanroom_request');assert.equal(result.nonOrderReservations[0].remainingQty,6);
});

test('malformed quantities, mismatched warehouse/unit and orphan allocations cannot become releasable',async()=>{
  const source=fixture();source.reservations[0].quantity=null;
  let result=await inspect(source);assert.equal(result.assemblyReservations[0].remainingQty,null);assert.equal(result.orders[0].releaseEligible,false);
  source.reservations[0].quantity=8;source.allocations[0].unit='کیلوگرم';result=await inspect(source);assert.ok(result.assemblyReservations[0].blockers.includes('ALLOCATION_UNIT_MISMATCH'));
  source.allocations[0].unit='عدد';source.allocations[0].item_id='R1';result=await inspect(source);assert.ok(result.assemblyReservations[0].blockers.includes('ALLOCATION_WAREHOUSE_MISMATCH'));
  source.allocations[0].item_id='A1';source.reservations=[];result=await inspect(source);assert.equal(result.orphanAssemblyAllocations[0].itemId,'A1');assert.ok(result.blockers.includes('ORPHAN_ASSEMBLY_ALLOCATION'));
});

test('partial or filtered snapshots and duplicate identities fail rather than claiming complete absence',async()=>{
  const source=fixture();delete source.supplyRequests;
  await assert.rejects(()=>inspect(source),/SNAPSHOT_INCOMPLETE/);
  await assert.rejects(()=>inspect(fixture(),{product:'محصول آزمون'}),/UNFILTERED_SNAPSHOT_REQUIRED/);
  await assert.rejects(()=>inspect(fixture(),{from:'1405/01/01'}),/UNFILTERED_SNAPSHOT_REQUIRED/);
  const duplicate=fixture();duplicate.reservations.push({...duplicate.reservations[0]});await assert.rejects(()=>inspect(duplicate),/DUPLICATE_RESERVATION_ID/);
});

test('fingerprint is stable for response ordering but changes for an order, hold or binding race',async()=>{
  const source=fixture(),first=await inspect(source);source.items.reverse();source.warehouses.reverse();assert.equal((await inspect(source)).fingerprint,first.fingerprint);
  source.reservations[0].fulfilled_qty=3;assert.notEqual((await inspect(source)).fingerprint,first.fingerprint);
  source.reservations[0].fulfilled_qty=2;source.orders[0].target_count=21;assert.notEqual((await inspect(source)).fingerprint,first.fingerprint);
  source.orders[0].target_count=20;source.allocations[0].kind='module';assert.notEqual((await inspect(source)).fingerprint,first.fingerprint);
});

test('review fingerprint preserves database null separately from an empty string for CAS',async()=>{
  const source=fixture();source.orders[0].plan_id=null;const before=await inspect(source);
  source.orders[0].plan_id='';assert.notEqual((await inspect(source)).fingerprint,before.fingerprint);
});
