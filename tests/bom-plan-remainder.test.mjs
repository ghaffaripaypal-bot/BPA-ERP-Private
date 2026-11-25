import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {prepareBomPlanRemainder} from '../db/bom-plan-remainder.mjs';
import {supplyForOrder,reserveOrderStatements,takeReservedStockStatements} from '../app/lib/production-supply.mjs';

const publication={sourceRevisionId:'R1',targetRevisionId:'R2',productId:'P',actorId:'owner',actorName:'مالک آزمون',reason:'اصلاح تعداد'};
function plan(sql,id,revision,product,target=160,status='active'){
  sql.prepare(`INSERT INTO production_plans(id,plan_code,plan_month,product_name,product_id,bom_revision_id,bom_revision_no,
    target_count,start_date,due_date,created_by_user_id,created_by_name,status)
    VALUES(?,?,'آبان 1405','تروکار 10 دوقلو',?,?,1,?,'1405/08/01','1405/08/30','user','user',?)`)
    .run(id,id,product,revision,target,status);
}
function production(sql,id,code,revision,qty){
  sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,bom_revision_id,
    work_date,total_count,accepted_count,created_by_user_id,created_by_name) VALUES(?,'production','PLAN','PLAN',?,'تروکار 10 دوقلو',?,'1405/08/02',?,?,'user','user')`)
    .run(id,code,revision,qty,qty);
}
function snapshot(sql,table){return sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all();}
test('publishing applies new quantities only to unissued and unproduced units, retains reservations and historical production',async t=>{
  const {sql,db}=setup();t.after(()=>sql.close());
  plan(sql,'PLAN','R1',null);plan(sql,'OTHER','',null);plan(sql,'CLOSED','R1','P',150,'closed');
  sql.exec("UPDATE bom_revisions SET status='available' WHERE id='R1'");
  production(sql,'W1','DT1','R1',20);production(sql,'W2','DT2','R1',50);
  const before=await supplyForOrder(db,'O1');
  assert.equal(before.remainingTarget,60);
  const records=snapshot(sql,'workflow_records');
  await db.batch((await reserveOrderStatements(db,'O1',{id:'owner',displayName:'مالک آزمون'})).statements);
  const actor={id:'owner',displayName:'مالک آزمون'};
  await db.batch([...await takeReservedStockStatements(db,{itemId:'S',orderId:'O1',quantity:10,recordId:'used-before',user:actor}),
    db.prepare("UPDATE inventory_items SET current_qty=current_qty-10 WHERE id='S'")]);
  const stock=snapshot(sql,'inventory_items'),usage=snapshot(sql,'production_reservation_usage');
  const reservations=snapshot(sql,'stock_reservations'),movements=snapshot(sql,'inventory_movements');
  await db.batch(await prepareBomPlanRemainder(db,publication));
  const after=await supplyForOrder(db,'O1');
  assert.equal(after.id,before.id);assert.equal(after.bomRevisionId,'R2');assert.equal(after.remainingTarget,60);
  assert.equal(after.lines[0].required,120);
  assert.equal(sql.prepare("SELECT bom_revision_id r FROM production_orders WHERE id='O2'").get().r,'R1');
  assert.deepEqual(snapshot(sql,'inventory_items'),stock);assert.deepEqual(snapshot(sql,'workflow_records'),records);
  assert.deepEqual(snapshot(sql,'stock_reservations'),reservations);assert.deepEqual(snapshot(sql,'inventory_movements'),movements);
  assert.deepEqual(sql.prepare("SELECT id,bom_revision_id FROM production_plans ORDER BY id").all().map(r=>[r.id,r.bom_revision_id]),[['CLOSED','R1'],['OTHER',''],['PLAN','R2']]);
  assert.deepEqual(sql.prepare('SELECT scope,remaining_count FROM bom_plan_cutovers ORDER BY scope').all().map(r=>[r.scope,r.remaining_count]),[['order',60],['plan',30]]);
  assert.deepEqual(snapshot(sql,'production_reservation_usage'),usage);
  assert.equal(usage[0].record_id,'used-before');
  production(sql,'W3','DT1','R2',12);
  const segments=sql.prepare("SELECT revision_id,processed,accepted FROM bom_order_segment_quantities WHERE order_id='O1' ORDER BY revision_id").all();
  assert.deepEqual(segments.map(r=>[r.revision_id,r.processed,r.accepted]),[['R1',20,20],['R2',12,12]]);
  assert.equal((await supplyForOrder(db,'O1')).lines[0].required,96);
});
test('unique product-linked unbound plan adopts only the active source; ambiguous identities and closed months stay untouched',async t=>{
  const {sql,db}=setup();t.after(()=>sql.close());
  sql.exec("UPDATE bom_revisions SET status='available' WHERE id='R2';UPDATE bom_revisions SET status='active' WHERE id='R1'");
  plan(sql,'PLAN','','P');plan(sql,'NAME-ONLY','',null);plan(sql,'CLOSED-MONTH','R1','P');
  sql.exec("UPDATE production_plans SET plan_month='مهر 1405' WHERE id='CLOSED-MONTH';INSERT INTO monthly_closings(id,close_no,plan_month,status,closed_by_user_id,closed_by_name) VALUES('CM','CM','مهر ۱۴۰۵','closed','owner','owner')");
  const statements=await prepareBomPlanRemainder(db,publication);
  // A production record arriving after preparation must participate in the transactional cutoff.
  production(sql,'W','DT1','R1',80);
  await db.batch(statements);
  assert.deepEqual(sql.prepare("SELECT id,bom_revision_id FROM production_plans ORDER BY id").all().map(r=>[r.id,r.bom_revision_id]),[['CLOSED-MONTH','R1'],['NAME-ONLY',''],['PLAN','R2']]);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM bom_plan_cutovers WHERE entity_id='O1'").get().n,0);
});
test('failed publication rolls back all allocations; a later amendment preserves the earlier segment',async t=>{
  const {sql,db}=setup();t.after(()=>sql.close());plan(sql,'PLAN','R1','P');
  sql.exec("UPDATE bom_revisions SET status='available' WHERE id='R1'");
  production(sql,'OLD','DT1','R1',10);
  const one=await prepareBomPlanRemainder(db,publication);
  await assert.rejects(db.batch([...one,db.prepare("SELECT json('reject transaction')")]));
  assert.equal(snapshot(sql,'bom_plan_cutovers').length,0);
  assert.equal(sql.prepare("SELECT bom_revision_id r FROM production_orders WHERE id='O1'").get().r,'R1');
  await db.batch(one);
  production(sql,'NEXT','DT1','R2',20);
  sql.exec("INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R3','P',3,'draft');INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('L3','R3','قطعه واقعی','ET-REAL','عدد','3')");
  await db.batch(await prepareBomPlanRemainder(db,{...publication,sourceRevisionId:'R2',targetRevisionId:'R3'}));
  assert.deepEqual(sql.prepare("SELECT revision_id,processed FROM bom_order_segment_quantities WHERE order_id='O1' ORDER BY revision_id").all().map(r=>[r.revision_id,r.processed]),[['R1',10],['R2',20],['R3',0]]);
  assert.equal((await supplyForOrder(db,'O1')).lines[0].required,150);
});
test('legacy plan with exact BOM id accepts a missing displayed revision number but never a contradictory one',async t=>{
  const {sql,db}=setup();t.after(()=>sql.close());
  plan(sql,'LEGACY','R1',null);plan(sql,'CONFLICT','R1',null);
  sql.exec("UPDATE production_plans SET bom_revision_no=CASE id WHEN 'LEGACY' THEN 0 ELSE 7 END WHERE id IN ('LEGACY','CONFLICT');UPDATE bom_revisions SET status='available' WHERE id='R1'");
  await db.batch(await prepareBomPlanRemainder(db,publication));
  assert.deepEqual(sql.prepare("SELECT id,bom_revision_id FROM production_plans ORDER BY id").all().map(r=>[r.id,r.bom_revision_id]),[['CONFLICT','R1'],['LEGACY','R2']]);
});

test('archived source moves only explicitly bound open work and preserves prior output',async t=>{
  const {sql,db}=setup();t.after(()=>sql.close());
  sql.exec("UPDATE bom_revisions SET status='archived' WHERE id='R1'");
  plan(sql,'PLAN','R1','P');plan(sql,'UNBOUND','','P');plan(sql,'CLOSED','R1','P',150,'closed');
  production(sql,'OLD','DT1','R1',20);production(sql,'DONE','DT2','R1',50);
  const before=snapshot(sql,'workflow_records');
  await db.batch(await prepareBomPlanRemainder(db,publication));
  assert.deepEqual(snapshot(sql,'workflow_records'),before);
  assert.deepEqual(sql.prepare('SELECT id,bom_revision_id FROM production_plans ORDER BY id').all().map(r=>[r.id,r.bom_revision_id]),[['CLOSED','R1'],['PLAN','R2'],['UNBOUND','']]);
  assert.deepEqual(sql.prepare('SELECT scope,remaining_count FROM bom_plan_cutovers ORDER BY scope').all().map(r=>[r.scope,r.remaining_count]),[['order',60],['plan',30]]);
});
