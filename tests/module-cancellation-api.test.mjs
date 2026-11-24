import test from 'node:test';
import assert from 'node:assert/strict';
import { assemblyRuntimeFixture } from './fixtures/assembly-module-runtime-api.mjs';
import {buildMonthlyProductionReport} from '../app/lib/monthly-production-report.mjs';
import {productionMonthForDate} from '../app/lib/production-period.mjs';
import { todayInTehran } from '../app/lib/factory-integrity.mjs';

const azizi = 'usr-azizi';
const milad = 'usr-milad-zamani';
const khodayari = 'usr-c25f4657-3';
const anotherManager = 'usr-other-factory-manager';
const reason = 'تعداد این ثبت اشتباه وارد شده بود';

function addActor(fixture, id, role) {
  const { sql } = fixture;
  sql.prepare('INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active) VALUES(?,?,?,?,1)').run(id,id,id,role);
  sql.prepare("INSERT INTO app_sessions(id,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run('test-session-'+id,id);
  sql.prepare('INSERT OR REPLACE INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,1,1,0,0)').run('test-module-'+id,role,'module');
}

async function setup(t) {
  const fixture = assemblyRuntimeFixture();
  t.after(() => fixture.close());
  addActor(fixture, azizi, 'کمک سرپرست تولید آزمون');
  addActor(fixture, khodayari, 'مدیر کارخانه');
  addActor(fixture, anotherManager, 'مدیر کارخانه');
  return fixture;
}

async function createSupport(fixture, actor) {
  const payload = await fixture.payload({workDate:todayInTehran(),activityType:'support',activityName:'سایر',productName:'',moduleName:'',workOrder:'',totalCount:0,healthyCount:0,operatorPersonnelId:'TEST-PERSON'});
  delete payload.definitionRevisionId;
  payload.recordMode = 'operational';
  const result = await fixture.post(payload,{actor});
  assert.equal(result.status,201,await result.clone().text());
  return (await result.json()).record.id;
}

test('Azizi can cancel exactly his own module registration with a mandatory reason and keep its audit',async t => {
  const f=await setup(t);
  const id=await createSupport(f,azizi);
  const other=await createSupport(f,'usr-yazdan');
  const saved=f.sql.prepare('SELECT * FROM module_records WHERE id=?').get(id);
  const body={action:'cancel-own-registration',id,expectedRevision:0,reason};
  let response=await f.post({...body,reason:'   '},{actor:azizi});
  assert.equal(response.status,400);
  response=await f.post({...body,id:other},{actor:azizi});
  assert.equal(response.status,403);
  response=await f.post(body,{actor:'usr-yazdan'});
  assert.equal(response.status,403);
  response=await f.post({...body,expectedRevision:1},{actor:azizi});
  assert.equal(response.status,409);
  const key=crypto.randomUUID();
  response=await f.post(body,{actor:azizi,key});
  assert.equal(response.status,200,await response.clone().text());
  response=await f.post(body,{actor:azizi,key});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Idempotency-Status'),'replayed');
  assert.deepEqual(f.sql.prepare('SELECT * FROM module_records WHERE id=?').get(id),saved);
  const audit=f.sql.prepare("SELECT * FROM audit_events WHERE entity_id=? AND action='cancel_record'").all(id);
  assert.equal(audit.length,1);
  assert.equal(audit[0].created_by_user_id,azizi);
  assert.equal(JSON.parse(audit[0].after_data).reason,reason);
  for(const actor of [azizi,milad,khodayari,anotherManager,'usr-yazdan']){
    const response=await f.recordList(actor);
    assert.equal(response.status,200,await response.clone().text());
    const record=(await response.json()).records.find(row=>row.id===id);
    assert.equal(record.cancellation.status,'cancelled');
    assert.equal(record.cancellation.reason,[azizi,milad,khodayari].includes(actor)?reason:undefined);
    assert.equal(record.canCancel,false);
  }
});


async function createRouted(f,actor=azizi,requestQuantity=0) {
  f.sql.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
    VALUES('TEST-FLOW','module-cancel','1405/08/01','نسخه آزمون','usr-milad-zamani','مدیر');
    INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-RAW-CANCEL','TEST-C','قطعه آزمون','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
    VALUES('TEST-STOCK-CANCEL','TEST-AM','TEST-RAW-CANCEL','قطعه آزمون','عدد','RAW-LOT',12);
    INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status)
    VALUES ('TEST-FLOW','stapler:ربات پوشر','stapler','ربات پوشر','module','','','عدد','linked'),
      ('TEST-FLOW','stapler:قطعه آزمون','stapler','قطعه آزمون','raw','TEST-RAW-CANCEL','TEST-C','عدد','linked');
    INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
    VALUES('TEST-FLOW','stapler:ربات پوشر','stapler:قطعه آزمون',1,5);`);
  if(requestQuantity){
    f.sql.exec(`INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name)
      VALUES('CR','REQ','ORDER','ORDER','استپلر 60P','REV',1,'CLEAN','1405/09/02','test','test');
      INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,unit,requested_qty,delivered_qty)
      VALUES('LINE','CR','BOM','قطعه آزمون','عدد',1000,1000);
      UPDATE inventory_items SET id='CRASM-LINE',current_qty=1000 WHERE id='TEST-STOCK-CANCEL'`);
  }
  const count=requestQuantity||3;
  const payload=await f.payload({workDate:todayInTehran(),totalCount:count,healthyCount:count});
  delete payload.definitionRevisionId;
  payload.recordMode='operational';
  const created=await f.post(payload,{actor});
  assert.equal(created.status,201,await created.clone().text());
  return (await created.json()).record;
}

test('routed cancellation restores only its own matched request and stock, including revised history',async t=>{
  for(const revised of [false,true]){
    const f=await setup(t);
    const record=await createRouted(f,azizi,revised?772:573);
    const output='ASMOUT-'+record.id;
    if(revised){
      // Reproduce the signed stock and request entries of the revision from 772 to 573.
      f.sql.prepare('UPDATE module_records SET total_count=573,healthy_count=573 WHERE id=?').run(record.id);
      for(const [item,kind,delta] of [['CRASM-LINE','production_consume',199],[output,'production_output',-199]]){
        f.sql.prepare('UPDATE inventory_items SET current_qty=current_qty+? WHERE id=?').run(delta,item);
        f.sql.prepare(`INSERT INTO inventory_movements(id,movement_type,item_id,warehouse_id,item_name,unit,lot_number,quantity,reference_no,created_by_user_id,created_by_name,movement_date)
          SELECT ?,?,id,warehouse_id,item_name,unit,lot_number,?,?,?,?,? FROM inventory_items WHERE id=?`).run('REV-'+item,kind,delta,record.id,azizi,azizi,record.work_date,item);
      }
      f.sql.prepare(`INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name)
        SELECT 'REV-LINE',workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,-199,?,? FROM assembly_consumptions WHERE workflow_record_id=?`).run(azizi,azizi,record.id);
    }
    f.sql.prepare(`INSERT INTO assembly_consumptions(id,workflow_record_id,production_order_id,cleanroom_request_id,request_line_id,item_name,unit,quantity,created_by_user_id,created_by_name)
      SELECT 'OTHER-ROW','OTHER-RECORD',production_order_id,cleanroom_request_id,request_line_id,item_name,unit,15,?,? FROM assembly_consumptions WHERE workflow_record_id=? LIMIT 1`).run(azizi,azizi,record.id);
    const body={action:'cancel-own-registration',id:record.id,expectedRevision:0,reason};
    const r=await f.post(body,{actor:azizi});
    assert.equal(r.status,200,await r.clone().text());
    assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='CRASM-LINE'").get().n,1000);
    assert.equal(f.sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(output).n,0);
    assert.equal(f.sql.prepare('SELECT SUM(quantity) n FROM assembly_consumptions WHERE workflow_record_id=?').get(record.id).n,0);
    assert.equal(f.sql.prepare("SELECT SUM(quantity) n FROM assembly_consumptions WHERE workflow_record_id='OTHER-RECORD'").get().n,15);
    const replay=await f.post(body,{actor:azizi});
    assert.equal(replay.status,409);
  }
});

test('request ledger mismatch and changes before commit prevent both compensation and cancellation',async t=>{
  for(const race of [false,true]){
    const f=await setup(t),record=await createRouted(f,azizi,573);
    const mismatch=()=>f.sql.prepare('UPDATE assembly_consumptions SET quantity=quantity+1 WHERE workflow_record_id=?').run(record.id);
    if(race)f.raceNextWrite(mismatch);else mismatch();
    const result=await f.post({action:'cancel-own-registration',id:record.id,expectedRevision:0,reason},{actor:azizi});
    assert.equal(result.status,409,await result.clone().text());
    assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='CRASM-LINE'").get().n,427);
    assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM assembly_consumptions WHERE workflow_record_id=?').get(record.id).n,1);
  }
});

test('cancellation uses exact original warehouse movements and removes the output from active reporting',async t=>{
  const f=await setup(t);
  const record=await createRouted(f);
  const qty=id=>f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?').get(id).current_qty;
  const originalOutput='ASMOUT-'+record.id;
  const monthly=()=>buildMonthlyProductionReport(f.db,productionMonthForDate(record.work_date));
  assert.equal(qty('TEST-STOCK-CANCEL'),9);
  assert.equal(qty(originalOutput),3);
  assert.equal((await monthly()).materials.some(row=>row.itemName==='قطعه آزمون'&&row.quantity===3),true);

  const response=await f.post({action:'cancel-own-registration',id:record.id,expectedRevision:0,reason},{actor:azizi});
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(qty('TEST-STOCK-CANCEL'),12);
  assert.equal(qty(originalOutput),0);
  const movements=f.sql.prepare('SELECT movement_type,quantity FROM inventory_movements WHERE reference_no=? ORDER BY rowid').all(record.id);
  assert.deepEqual(movements.map(row=>[row.movement_type,row.quantity]),[
    ['production_consume',-3],['production_output',3],['adjustment',3],['adjustment',-3],
  ]);
  assert.equal((await monthly()).materials.some(row=>row.itemName==='قطعه آزمون'),false);
  assert.equal((await f.recordList(milad,'?report=1').then(r=>r.json())).records.some(row=>row.id===record.id),false);
});

test('another creator claim or downstream output use blocks cancellation without a transaction',async t=>{
  const f=await setup(t);
  const record=await createRouted(f);
  const body={action:'cancel-own-registration',id:record.id,expectedRevision:0,reason};
  f.sql.prepare("INSERT INTO operation_requests(user_id,scope,request_key,payload_hash,entity_id) VALUES('usr-yazdan','module:create','conflicting-test','test',?)").run(record.id);
  const history=f.snapshot();
  let response=await f.post(body,{actor:azizi});
  assert.equal(response.status,403);
  assert.equal(f.snapshot(),history);
  f.sql.prepare("DELETE FROM operation_requests WHERE request_key='conflicting-test'").run();
  f.sql.prepare(`INSERT INTO warehouse_transfers(id,transfer_no,status,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name)
    VALUES('CANCEL-TRANSFER','CANCEL-TRANSFER','requested','TEST-AM','OTHER',?,'ربات پوشر','عدد',1,'usr-yazdan','آزمون')`).run('ASMOUT-'+record.id);
  const reserved=f.snapshot();
  response=await f.post(body,{actor:azizi});
  assert.equal(response.status,409,await response.clone().text());
  assert.equal(f.snapshot(),reserved);
});


test('closed production period fences cancellation before any inventory or audit changes',async t=>{
  const f=await setup(t);
  const record=await createRouted(f);
  f.sql.prepare(`INSERT INTO monthly_closings(id,close_no,plan_month,status,closed_by_user_id,closed_by_name)
    VALUES('CANCEL-CLOSE','CANCEL-CLOSE',?,'closed','usr-milad-zamani','مدیر')`).run(productionMonthForDate(record.work_date));
  const history=f.snapshot();
  const response=await f.post({action:'cancel-own-registration',id:record.id,expectedRevision:0,reason},{actor:azizi});
  assert.equal(response.status,409,await response.clone().text());
  assert.equal(f.snapshot(),history);
});

test('stale warehouse provenance rolls back the complete cancellation batch',async t=>{
  const f=await setup(t);
  const record=await createRouted(f);
  f.raceNextWrite(()=>f.sql.prepare('UPDATE inventory_items SET lot_number=? WHERE id=?').run('RENAMED-LOT','TEST-STOCK-CANCEL'));
  const response=await f.post({action:'cancel-own-registration',id:record.id,expectedRevision:0,reason},{actor:azizi});
  assert.equal(response.status,409,await response.clone().text());
  assert.equal(f.sql.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE reference_no=? AND movement_type='adjustment'").get(record.id).n,0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE entity_id=? AND action='cancel_record'").get(record.id).n,0);
});

test('historical Azizi registration with immutable direct receipt reverses the exact allocations once',async t=>{
  const f=await setup(t);
  f.pushers(10);
  const payload=await f.payload({workDate:todayInTehran(),totalCount:5,healthyCount:5});
  const created=await f.post(payload,{actor:'usr-yazdan'});
  assert.equal(created.status,201,await created.clone().text());
  const {record}=await created.json();
  // Azizi creates only operational records today. This fixture recreates proof
  // of his authorship for an older path without changing the original receipt.
  f.sql.prepare("UPDATE operation_requests SET user_id=? WHERE scope='module:create' AND entity_id=?").run(azizi,record.id);
  f.sql.prepare("UPDATE audit_events SET created_by_user_id=? WHERE action='create_statistics' AND entity_id=?").run(azizi,record.id);
  assert.equal(f.qty('کارتریج استپلر'),5);
  const result=await f.post({action:'cancel-own-registration',id:record.id,expectedRevision:0,reason},{actor:azizi});
  assert.equal(result.status,200,await result.clone().text());
  assert.equal(f.qty('کارتریج استپلر'),10);
  assert.equal(f.qty('ربات پوشر'),0);
  const receipts=f.sql.prepare("SELECT receipt_json FROM assembly_module_receipts WHERE record_id=? ORDER BY revision_no").all(record.id);
  assert.equal(receipts.length,2);
  assert.equal(JSON.parse(receipts[1].receipt_json).status,'cancelled');
});
