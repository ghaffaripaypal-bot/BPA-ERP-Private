import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {inspectAssemblyReservations} from '../app/lib/assembly-reservation-inspection.mjs';
import {beginOperation} from '../app/lib/operation-guard.mjs';

const owner={id:'usr-milad-zamani',displayName:'مالک آزمون'};
const sourceTables={warehouses:'warehouses',items:'inventory_items',catalog:'inventory_catalog',orders:'production_orders',reservations:'stock_reservations',allocations:'production_stock_allocations',supplyRequests:'cleanroom_material_requests'};
function fixture(){
  const c=setup();
  c.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('A1','assembly','C','قطعه واقعی','عدد',20)");
  const add=(id,wh,item,fulfilled=0)=>{
    c.sql.prepare("INSERT INTO stock_reservations(id,source_type,source_id,source_line_id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,status,created_by_user_id,created_by_name) VALUES(?,'production_order','O1',?,?,'C','قطعه واقعی',2,?,'active','fixture','آزمون')").run(id,id,wh,fulfilled);
    c.sql.prepare("INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES(?,?,'R1','raw','','عدد')").run(id,item);
  };
  add('RA','assembly','A1');add('RB','assembly','A1');
  for(let n=0;n<18;n++)add('RC'+n,'clean','S',n===17?2:0);
  c.snapshot=()=>Object.fromEntries(Object.entries(sourceTables).map(([key,table])=>[key,c.sql.prepare('SELECT * FROM '+table).all()]));
  c.protected=()=>({orders:c.sql.prepare('SELECT * FROM production_orders ORDER BY id').all(),
    clean:c.sql.prepare("SELECT * FROM stock_reservations WHERE warehouse_id='clean' ORDER BY id").all(),
    allocations:c.sql.prepare('SELECT * FROM production_stock_allocations ORDER BY reservation_id').all(),
    items:c.sql.prepare('SELECT * FROM inventory_items ORDER BY id').all(),
    movements:c.sql.prepare('SELECT * FROM inventory_movements ORDER BY id').all()});
  return c;
}
async function prepare(c,overrides={},actor=owner){
  const mod=await import('../app/lib/assembly-selected-reservation-release.mjs');
  assert.equal(typeof mod.prepareSelectedAssemblyReservationRelease,'function','selected-ID release must exist independently of order-wide cancellation');
  const snapshot=c.snapshot(),inspection=await inspectAssemblyReservations(snapshot);
  return mod.prepareSelectedAssemblyReservationRelease(c.db,snapshot,{warehouseId:'assembly',reservationIds:['RA'],targetItemIds:['A1'],expectedFingerprint:inspection.fingerprint,reason:'آزادسازی محدود مونتاژ برای اصلاح موجودی',...overrides},actor);
}

test('selected release preserves all18 cleanroom reservations, allocation records, source order and physical stock exactly',async()=>{
  const c=fixture();try{
    const before=c.protected(),changes=c.sql.prepare('SELECT total_changes() n').get().n;
    const plan=await prepare(c);
    assert.equal(c.sql.prepare('SELECT total_changes() n').get().n,changes);
    assert.equal(plan.executionExposed,false);
    assert.deepEqual(plan.receipt.cancelledReservationIds,['RA']);
    assert.equal(plan.receipt.protectedOtherWarehouseReservationIds.length,18);
    await c.db.batch(plan.statements);
    assert.deepEqual(c.protected(),before);
    assert.equal(c.sql.prepare("SELECT status FROM stock_reservations WHERE id='RA'").get().status,'cancelled');
    assert.equal(c.sql.prepare("SELECT status FROM stock_reservations WHERE id='RB'").get().status,'active');
    const audit=c.sql.prepare("SELECT before_data,after_data FROM audit_events WHERE action='release_selected_assembly_reservations'").get();
    assert.equal(JSON.parse(audit.before_data).selectedReservations[0].id,'RA');
    assert.deepEqual(JSON.parse(audit.after_data).cancelledReservationIds,['RA']);
    assert.equal(JSON.parse(audit.after_data).orderChanged,false);
  }finally{c.sql.close();}
});

test('wrong owner/warehouse/IDs, duplicate selection, stale review and missing target binding are refused before writes',async()=>{
  const c=fixture();try{
    const before=c.protected();
    for(const [request,actor,code] of [
      [{},{id:'other',displayName:'آزمون'},'OWNER_REQUIRED'],
      [{warehouseId:'clean'},owner,'WAREHOUSE_SCOPE_CHANGED'],
      [{reservationIds:['RC0']},owner,'RESERVATION_OUTSIDE_ASSEMBLY_SELECTION'],
      [{reservationIds:['RA','RA']},owner,'EXPLICIT_RESERVATION_ITEM_IDS_AND_REASON_REQUIRED'],
      [{reservationIds:['missing']},owner,'RESERVATION_OUTSIDE_ASSEMBLY_SELECTION'],
      [{expectedFingerprint:'0'.repeat(64)},owner,'RESERVATION_REVIEW_CHANGED'],
      [{targetItemIds:['S']},owner,'TARGET_ITEM_OUTSIDE_ASSEMBLY'],
    ])await assert.rejects(()=>prepare(c,request,actor),new RegExp(code));
    assert.deepEqual(c.protected(),before);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
  }finally{c.sql.close();}
});

test('selected/cleanroom/order/allocation/stock/catalog/request races abort before any selected release',async()=>{
  const races=[
    "UPDATE stock_reservations SET fulfilled_qty=1 WHERE id='RA'",
    "UPDATE stock_reservations SET quantity=3 WHERE id='RC0'",
    "UPDATE production_orders SET status='cancelled' WHERE id='O1'",
    "UPDATE production_stock_allocations SET unit='رول' WHERE reservation_id='RC0'",
    "UPDATE inventory_items SET current_qty=19 WHERE id='A1'",
    "UPDATE inventory_catalog SET base_unit='رول' WHERE id='C'",
    "INSERT INTO stock_reservations(id,source_type,source_id,source_line_id,warehouse_id,catalog_item_id,item_name,quantity,status,created_by_user_id,created_by_name) VALUES('NEW','production_order','O1','NEW','clean','C','قطعه واقعی',1,'active','fixture','آزمون')",
    "INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,status,needed_date,requested_by_user_id,requested_by_name) VALUES('CR','CR-T','O1','DT1','تروکار 10 دوقلو','R1',1,'clean','requested','1405/08/01','fixture','آزمون')",
  ];
  for(const race of races){const c=fixture();try{
    const plan=await prepare(c);c.sql.exec(race);const before=c.protected();
    await assert.rejects(()=>c.db.batch(plan.statements),/JSON|RESERVATION|CONFLICT/);
    assert.deepEqual(c.protected(),before);
    assert.equal(c.sql.prepare("SELECT status FROM stock_reservations WHERE id='RA'").get().status,'active');
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
  }finally{c.sql.close();}}
});

test('late audit failure rolls back every selected reservation and protected records',async()=>{
  const c=fixture();try{
    const plan=await prepare(c,{reservationIds:['RA','RB']}),before=c.protected();
    c.sql.exec("CREATE TRIGGER deny_selected_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'AUDIT_REJECTED');END");
    await assert.rejects(()=>c.db.batch(plan.statements),/AUDIT_REJECTED/);
    assert.deepEqual(c.protected(),before);
    assert.deepEqual(c.sql.prepare("SELECT status FROM stock_reservations WHERE warehouse_id='assembly' ORDER BY id").all().map(r=>r.status),['active','active']);
  }finally{c.sql.close();}
});

test('operation guard commits one receipt and audit and replays without touching protected holds',async()=>{
  const c=fixture();try{
    const before=c.protected(),fingerprint=(await inspectAssemblyReservations(c.snapshot())).fingerprint;
    const payload={warehouseId:'assembly',reservationIds:['RA','RB'],targetItemIds:['A1'],expectedFingerprint:fingerprint,reason:'آزادسازی محدود مونتاژ برای اصلاح موجودی'};
    const request=new Request('http://fixture',{method:'POST',headers:{'Idempotency-Key':'selected-release-fixture-000001'}});let performed=0;
    const run=async()=>{const op=await beginOperation(c.db,request,owner.id,'assembly:selected-reservation-release',payload);return op.run(async()=>{performed++;const plan=await prepare(c,payload);await op.commit(plan.statements,{id:plan.receipt.id});return Response.json(plan.receipt);},result=>Response.json({id:result.id,replayed:true}));};
    const first=await run(),id=(await first.json()).id,second=await run();
    assert.equal((await second.json()).id,id);assert.equal(second.headers.get('Idempotency-Status'),'replayed');assert.equal(performed,1);
    assert.deepEqual(c.protected(),before);
    assert.equal(c.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='release_selected_assembly_reservations'").get().n,1);
    payload.reason='تغییر علت با همان کلید';await assert.rejects(()=>run(),/مطابقت ندارد/);
  }finally{c.sql.close();}
});
