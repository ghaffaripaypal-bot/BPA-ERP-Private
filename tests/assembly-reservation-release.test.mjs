import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {inspectAssemblyReservations} from '../app/lib/assembly-reservation-inspection.mjs';
import {beginOperation} from '../app/lib/operation-guard.mjs';

const owner={id:'usr-milad-zamani',displayName:'مالک آزمون'};
function fixture(){
  const c=setup();
  c.sql.exec(`INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('A1','assembly','C','قطعه واقعی','عدد',20);
    INSERT INTO stock_reservations(id,source_type,source_id,source_line_id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,status,created_by_user_id,created_by_name)
    VALUES('RA','production_order','O1','RA','assembly','C','قطعه واقعی',8,2,'active','fixture','آزمون');
    INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES('RA','A1','R1','raw','','عدد');`);
  c.snapshot=()=>Object.fromEntries([['warehouses','warehouses'],['items','inventory_items'],['catalog','inventory_catalog'],['orders','production_orders'],['reservations','stock_reservations'],['allocations','production_stock_allocations'],['supplyRequests','cleanroom_material_requests']].map(([key,table])=>[key,c.sql.prepare('SELECT * FROM '+table).all()]));
  return c;
}
async function prepared(c,overrides={},actor=owner){
  const {prepareAssemblyReservationRelease}=await import('../app/lib/assembly-reservation-release.mjs');
  const snapshot=c.snapshot(),inspection=await inspectAssemblyReservations(snapshot);
  return prepareAssemblyReservationRelease(c.db,snapshot,{warehouseId:'assembly',orderIds:['O1'],targetItemIds:['A1'],expectedFingerprint:inspection.fingerprint,reason:'اصلاح موجودی آزمون با حفظ سابقه',...overrides},actor);
}

test('preparation is read-only; committing the prepared batch cancels only the reviewed order/holds and audits before/after',async()=>{
  const c=fixture();try{
    const before=c.sql.prepare('SELECT total_changes() n').get().n,plan=await prepared(c);
    assert.equal(c.sql.prepare('SELECT total_changes() n').get().n,before);
    await c.db.batch(plan.statements);
    assert.equal(c.sql.prepare("SELECT status FROM production_orders WHERE id='O1'").get().status,'cancelled');
    assert.equal(c.sql.prepare("SELECT status FROM production_orders WHERE id='O2'").get().status,'released');
    assert.equal(c.sql.prepare("SELECT status FROM stock_reservations WHERE id='RA'").get().status,'cancelled');
    assert.equal(c.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='A1'").get().current_qty,20);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,0);
    const audit=c.sql.prepare("SELECT before_data,after_data FROM audit_events WHERE action='release_order'").get();
    assert.equal(JSON.parse(audit.before_data).reservations[0].id,'RA');
    assert.deepEqual(JSON.parse(audit.after_data).cancelledReservationIds,['RA']);
    assert.equal(JSON.parse(audit.after_data).warehouseId,'assembly');
  }finally{c.sql.close();}
});

test('another warehouse, unknown item/order, stale review and non-owner stop before any write',async()=>{
  const c=fixture();try{
    await assert.rejects(()=>prepared(c,{}, {id:'other',displayName:'آزمون'}),/OWNER_REQUIRED/);
    await assert.rejects(()=>prepared(c,{expectedFingerprint:'0'.repeat(64)}),/REVIEW_CHANGED/);
    await assert.rejects(()=>prepared(c,{targetItemIds:['S']}),/TARGET_ITEM_OUTSIDE_ASSEMBLY/);
    await assert.rejects(()=>prepared(c,{orderIds:['O2']}),/ORDER_NOT_IN_REVIEW/);
    c.sql.exec("INSERT INTO stock_reservations(id,source_type,source_id,source_line_id,warehouse_id,catalog_item_id,item_name,quantity,fulfilled_qty,status,created_by_user_id,created_by_name) VALUES('RR','production_order','O1','RR','clean','C','قطعه واقعی',1,1,'active','fixture','آزمون');INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('RR','S','R1','raw','عدد');");
    await assert.rejects(()=>prepared(c),/OTHER_WAREHOUSE_RESERVATIONS/);
    assert.equal(c.sql.prepare("SELECT status FROM production_orders WHERE id='O1'").get().status,'released');
  }finally{c.sql.close();}
});

test('reservation, allocation, inventory and open-request races abort the whole batch',async()=>{
  const races=[
    "UPDATE stock_reservations SET fulfilled_qty=3 WHERE id='RA'",
    "UPDATE production_stock_allocations SET unit='رول' WHERE reservation_id='RA'",
    "UPDATE inventory_items SET current_qty=19 WHERE id='A1'",
    "INSERT INTO stock_reservations(id,source_type,source_id,source_line_id,warehouse_id,catalog_item_id,item_name,quantity,status,created_by_user_id,created_by_name) VALUES('NEW','production_order','O1','NEW','clean','C','قطعه واقعی',1,'active','fixture','آزمون')",
    "INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,status,needed_date,requested_by_user_id,requested_by_name) VALUES('CR','CR-TEST','O1','DT1','تروکار 10 دوقلو','R1',1,'clean','requested','1405/08/01','fixture','آزمون')",
  ];
  for(const race of races){const c=fixture();try{
    const plan=await prepared(c);c.sql.exec(race);await assert.rejects(()=>c.db.batch(plan.statements),/JSON|RESERVATION|CONFLICT/);
    assert.equal(c.sql.prepare("SELECT status FROM production_orders WHERE id='O1'").get().status,'released');
    assert.equal(c.sql.prepare("SELECT status FROM stock_reservations WHERE id='RA'").get().status,'active');
    assert.equal(c.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='release_order'").get().n,0);
  }finally{c.sql.close();}}
});

test('audit failure rolls back cancellation too',async()=>{
  const c=fixture();try{
    const plan=await prepared(c);c.sql.exec("CREATE TRIGGER deny_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'AUDIT_REJECTED');END;");
    await assert.rejects(()=>c.db.batch(plan.statements),/AUDIT_REJECTED/);
    assert.equal(c.sql.prepare("SELECT status FROM production_orders WHERE id='O1'").get().status,'released');
    assert.equal(c.sql.prepare("SELECT status FROM stock_reservations WHERE id='RA'").get().status,'active');
  }finally{c.sql.close();}
});

test('a later selected order failure rolls back earlier order releases and their audit',async()=>{
  const c=fixture();try{
    c.sql.exec(`INSERT INTO stock_reservations(id,source_type,source_id,source_line_id,warehouse_id,catalog_item_id,item_name,quantity,status,created_by_user_id,created_by_name)
      VALUES('RB','production_order','O2','RB','assembly','C','قطعه واقعی',1,'active','fixture','آزمون');
      INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('RB','A1','R1','raw','عدد');`);
    const plan=await prepared(c,{orderIds:['O1','O2']});
    c.sql.exec("CREATE TRIGGER deny_second_audit BEFORE INSERT ON audit_events WHEN NEW.entity_id='O2' BEGIN SELECT RAISE(ABORT,'SECOND_AUDIT_REJECTED');END;");
    await assert.rejects(()=>c.db.batch(plan.statements),/SECOND_AUDIT_REJECTED/);
    assert.deepEqual(c.sql.prepare('SELECT status FROM production_orders ORDER BY id').all().map(r=>r.status),['released','released']);
    assert.deepEqual(c.sql.prepare('SELECT status FROM stock_reservations ORDER BY id').all().map(r=>r.status),['active','active']);
    assert.equal(c.sql.prepare('SELECT COUNT(*) n FROM audit_events').get().n,0);
  }finally{c.sql.close();}
});

test('existing operation guard replays the committed receipt without a second release or audit',async()=>{
  const c=fixture();try{
    const fp=(await inspectAssemblyReservations(c.snapshot())).fingerprint;
    const payload={warehouseId:'assembly',orderIds:['O1'],targetItemIds:['A1'],expectedFingerprint:fp,reason:'اصلاح موجودی آزمون با حفظ سابقه'};
    const request=new Request('http://fixture',{method:'POST',headers:{'Idempotency-Key':'fixture-release-000001'}});let performed=0;
    const run=async()=>{const op=await beginOperation(c.db,request,owner.id,'assembly:reservation-release',payload);return op.run(async()=>{performed++;const plan=await prepared(c,payload);await op.commit(plan.statements,{id:plan.receipt.id});return Response.json(plan.receipt);},result=>Response.json({id:result.id,replayed:true}));};
    const first=await run(),id=(await first.json()).id,second=await run();assert.equal((await second.json()).id,id);assert.equal(second.headers.get('Idempotency-Status'),'replayed');assert.equal(performed,1);
    assert.equal(c.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='release_order'").get().n,1);
    payload.reason='تغییر علت با کلید قبلی';await assert.rejects(()=>run(),/مطابقت ندارد/);
  }finally{c.sql.close();}
});
