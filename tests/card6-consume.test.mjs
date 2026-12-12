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

async function counted(t){
 const f=await setup(t),{sql}=f;
 sql.exec(`INSERT INTO warehouses(id,code,name) VALUES('TEST-CLEAN','WH-CLEAN','کلین‌روم');
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('C','ET014','قطعه واقعی','عدد');
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty) VALUES('S','TEST-CLEAN','C','قطعه واقعی','عدد',1);
 INSERT INTO products(id,code,name,family) VALUES('P','BPD-10','تروکار 10 دوقلو','تروکار');
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('R2','P',2,'active');
 INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity) VALUES('L2','R2','قطعه واقعی','ET014','عدد','2');
  INSERT INTO master_definitions(id,category,code,name) VALUES('TM01','mold','TM01','آپرکپ');
  INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
   ('BOUGHT','ET057','تایوک چاپدار تروکار سایز 10','عدد'),('COUNT','SYN-COUNT','شمارش ماژول','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,item_category) VALUES
   ('RAW-BOUGHT','TEST-CLEAN','BOUGHT','تایوک چاپدار تروکار سایز 10','عدد',1,''),
   ('COUNTED','TEST-AM','COUNT','شمارش ماژول','عدد',2,'assembly_count_baseline');
  INSERT INTO bom_lines(id,bom_revision_id,item_name,item_code,unit,quantity)
   VALUES('BUY-LINE','R2','تایوک چاپدار تروکار سایز 10','ET057','عدد','2');

 INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name) VALUES
 ('O1','DT1','PLAN','PLAN','تروکار 10 دوقلو','R2',2,'1405/08/01',3,'یزدان','usr-abdoli','عبدلی'),
 ('O2','DT2','PLAN','PLAN','تروکار 10 دوقلو','R2',2,'1405/08/01',3,'یزدان','usr-abdoli','عبدلی');
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
   VALUES('TREE','HASH','1405/08/01','آزمون','test','آزمون');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind,catalog_id,catalog_code,unit,stock_status) VALUES
   ('TREE','root','trocar','بسته بندی سایز 10 دوقلو','ready','','','عدد','linked'),
   ('TREE','stage','trocar','ماژول اول سایز 10','module','','','عدد','linked'),
   ('TREE','count-baseline:stage','trocar','ماژول اول سایز 10','module','COUNT','SYN-COUNT','عدد','approved_count_baseline'),
   ('TREE','injection','trocar','قطعه واقعی','raw','C','ET014','عدد','linked'),
   ('TREE','bought','trocar','تایوک چاپدار تروکار سایز 10','raw','BOUGHT','ET057','عدد','linked');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row) VALUES
   ('TREE','root','stage',2,1),('TREE','stage','injection',1,2),('TREE','stage','bought',1,3);
  INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
   VALUES('COUNTED','TREE','count-baseline:stage');`);
 sql.exec("UPDATE inventory_items SET lot_number='LOT-A' WHERE id='COUNTED'");
 const payload=await f.payload({workDate:todayInTehran(),productName:'تروکار 10 دوقلو',moduleName:'بسته بندی سایز 10 دوقلو',workOrder:'DT1',totalCount:1,healthyCount:1,recordMode:'operational'});
 delete payload.definitionRevisionId;
 return {f,sql,payload,qty:(id='COUNTED')=>sql.prepare("SELECT current_qty FROM inventory_items WHERE id=?").get(id).current_qty,
 moves:()=>sql.prepare("SELECT item_id,unit,quantity,lot_number FROM inventory_movements WHERE item_id='COUNTED' ORDER BY rowid").all().map(row=>Object.values(row))};
}
test('counted stock consumed across issued orders only once; cancellation restores exact stock',async t=>{
 const {f,sql,payload,qty,moves}=await counted(t);
 const actor=azizi;
 const one=await f.post(payload,{actor});
 assert.equal(one.status,201,await one.clone().text());
 const id=(await one.json()).record.id;
 assert.equal(qty(),0);assert.equal(qty('ASMOUT-'+id),1);
 assert.deepEqual(moves(),[['COUNTED','عدد',-2,'LOT-A']]);
 const other={...payload,workOrder:'DT2',startTime:'10:00',endTime:'11:00'};
 const two=await f.post(other,{actor});
 console.log('second order',two.status,(await two.clone().text()).slice(0,200));
 assert.ok([400,409].includes(two.status));
 assert.equal(qty(),0);
 const cancel={action:'cancel-own-registration',id,expectedRevision:0,reason};
 const c=await f.post(cancel,{actor});
 assert.equal(c.status,200,await c.clone().text());
 assert.equal(qty(),2);assert.equal(qty('ASMOUT-'+id),0);
 assert.deepEqual(moves(),[['COUNTED','عدد',-2,'LOT-A'],['COUNTED','عدد',2,'LOT-A']]);
 assert.equal((await f.post(cancel,{actor})).status,409);
 const retry=await f.post(other,{actor});
 assert.equal(retry.status,201,await retry.clone().text());
 assert.equal(qty(),0);
 console.log('after cancellation and retry',moves());
});
function reserve(sql,order='O1'){
 sql.exec(`INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,needed_date,created_by_user_id,created_by_name) VALUES('H','TEST-AM','COUNT','شمارش ماژول','production_order','${order}','H',1,'','usr-abdoli','آزمون');
 INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,entity_key,unit) VALUES('H','COUNTED','R2','module','count-baseline:stage','عدد');`);
}
test('holds on counted WIP, both self and competing',async t=>{
 const {f,sql,payload,qty,moves}=await counted(t);
 reserve(sql);
 for(const workOrder of ['DT1','DT2']){
  const r=await f.post({...payload,workOrder},{actor:azizi});
  console.log('reserved',workOrder,r.status,(await r.clone().text()).slice(0,155));
  assert.equal(r.status,400);assert.equal(qty(),2);assert.deepEqual(moves(),[]);
 }
 sql.exec("UPDATE stock_reservations SET status='cancelled' WHERE id='H'");
 const r=await f.post(payload,{actor:azizi});
 assert.equal(r.status,201,await r.clone().text());assert.equal(qty(),0);
});
test('race: new competing reservation between read and debit',async t=>{
 const {f,sql,payload,qty,moves}=await counted(t);
 f.raceNextWrite(()=>reserve(sql,'O2'),q=>q.includes('INSERT INTO module_records'));
 const r=await f.post(payload,{actor:azizi});
 console.log('race hold',r.status,qty(),moves(),sql.prepare("SELECT status,quantity,fulfilled_qty FROM stock_reservations WHERE id='H'").get());
 assert.equal(r.status,409);assert.equal(qty(),2);assert.deepEqual(moves(),[]);assert.equal(sql.prepare('SELECT COUNT(*) n FROM module_records').get().n,0);
});
test('count + operational output of same stage with duplicate Lot',async t=>{
 const {f,sql,payload,qty,moves}=await counted(t);
 sql.exec("UPDATE inventory_items SET warehouse_id='TEST-AM',current_qty=2 WHERE id IN ('S','RAW-BOUGHT')");
 const r=await f.post({...payload,moduleName:'ماژول اول سایز 10',totalCount:2,healthyCount:2},{actor:azizi});
 assert.equal(r.status,201,await r.clone().text());
 const id=(await r.json()).record.id;const item='ASMOUT-'+id;
 assert.equal(qty(item),2);assert.equal(qty(),2);
 sql.prepare("UPDATE inventory_items SET lot_number=? WHERE id='COUNTED'").run('ASM-'+id);
 const r2=await f.post({...payload,totalCount:2,healthyCount:2,startTime:'10:00',endTime:'11:00'},{actor:azizi});
 console.log('duplicate same stage LOT counted+real',r2.status,qty(),qty(item),moves());
 assert.equal(r2.status,400,await r2.clone().text());
 assert.equal(qty(),2);assert.equal(qty(item),2);assert.deepEqual(moves(),[]);
});
test('warehouse, item class, active master, unit and stage link are mandatory',async t=>{
 const {f,sql,payload,qty,moves}=await counted(t);
 const actor=azizi;
 for(const [name,change,revert] of [
  ['warehouse',"UPDATE inventory_items SET warehouse_id='TEST-CLEAN' WHERE id='COUNTED'","UPDATE inventory_items SET warehouse_id='TEST-AM' WHERE id='COUNTED'"],
  ['category',"UPDATE inventory_items SET item_category='' WHERE id='COUNTED'","UPDATE inventory_items SET item_category='assembly_count_baseline' WHERE id='COUNTED'"],
  ['catalog',"UPDATE inventory_catalog SET is_active=0 WHERE id='COUNT'","UPDATE inventory_catalog SET is_active=1 WHERE id='COUNT'"],
  ['unit',"UPDATE inventory_items SET unit='کیلو' WHERE id='COUNTED'","UPDATE inventory_items SET unit='عدد' WHERE id='COUNTED'"]
 ]){
  sql.exec(change);const r=await f.post(payload,{actor});
  console.log('invalid',name,r.status);
  assert.equal(r.status,400,await r.clone().text());assert.equal(qty(),2);assert.deepEqual(moves(),[]);
  sql.exec(revert);
 }
 f.raceNextWrite(()=>sql.exec("UPDATE inventory_items SET lot_number='LOT-B' WHERE id='COUNTED'"),q=>q.includes('INSERT INTO module_records'));
 const r=await f.post(payload,{actor});
 console.log('changed lot between preview and write',r.status);
 assert.equal(r.status,409);assert.equal(qty(),2);assert.deepEqual(moves(),[]);
});

for(const allocated of [true,false])test('partial production hold during cancellation, allocated='+allocated,async t=>{
 const {f,sql,payload,qty,moves}=await counted(t);
 sql.exec("UPDATE inventory_items SET current_qty=3 WHERE id='COUNTED'");
 reserve(sql,'O2');
 sql.exec("UPDATE stock_reservations SET quantity=2,fulfilled_qty=1 WHERE id='H'");
 if(!allocated)sql.exec("DELETE FROM production_stock_allocations WHERE reservation_id='H'");
 const hold=()=>Object.values(sql.prepare("SELECT quantity,fulfilled_qty,status FROM stock_reservations WHERE id='H'").get());
 const response=await f.post(payload,{actor:azizi});
 assert.equal(response.status,201,await response.clone().text());
 assert.equal(qty(),1);
 const id=(await response.json()).record.id;
 const cancel={action:'cancel-own-registration',id,expectedRevision:0,reason};
 for(const status of [200,409]){
  const r=await f.post(cancel,{actor:azizi});
  assert.equal(r.status,status,await r.text());
  assert.equal(qty(),3);
  assert.deepEqual(hold(),[2,1,'active']);
  assert.deepEqual(moves(),[['COUNTED','عدد',-2,'LOT-A'],['COUNTED','عدد',2,'LOT-A']]);
 }
});
