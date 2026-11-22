import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblyRuntimeFixture} from './fixtures/assembly-module-runtime-api.mjs';
import {buildMonthlyProductionReport} from '../app/lib/monthly-production-report.mjs';
import {assemblyConversionStatements,importAssemblyFlow} from '../app/lib/assembly-flow.mjs';

const final='مونتاژ هولدر فلزی محصول نهایی',fire='مونتاژ هولدر فلزی فایر',recovered='هولدر کارتریج استپلر',product='استپلر 60P';

async function fixture(t){
 const f=assemblyRuntimeFixture();t.after(()=>f.sql.close());const {sql}=f;
 sql.prepare("UPDATE products SET code='STP-60P' WHERE id='TEST-STP'").run();
 const raw=[['سوزن','TEST-R'],['فنر کارتریج','ES004'],['اسلایدر','ES013'],[recovered,'ES009']];
 for(const [name,code] of raw)sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run(code,code,name);
 const rows=[...raw.map(([name])=>({name,quantity:20})),{name:'ربات سوزن',quantity:20}].map(r=>({...r,family:'stapler',itemKey:'stapler:'+r.name}));
 const recipes=[['ربات سوزن','سوزن',1],[final,'ربات سوزن',1],[final,'فنر کارتریج',2],[final,'اسلایدر',1],[fire,'ربات سوزن',1],[fire,recovered,1],[fire,'اسلایدر',1]].map(([parent,component,quantity],i)=>({family:'stapler',parent,component,quantity,sourceRow:i+1}));
 await importAssemblyFlow(f.db,{cutoff:'1405/07/29',reason:'مسیر آزمون مستقل',rows,recipes,codeMap:Object.fromEntries(raw.map(([name,code])=>['stapler:'+name,code]))},{id:'usr-milad-zamani',displayName:'آزمون'});
 const base=await f.payload({recordMode:'operational',moduleName:final,totalCount:2,healthyCount:2});delete base.definitionRevisionId;
 return {...f,base};
}

function counted(f){
 const {sql}=f,itemId='TEST-COUNTED',countId='TEST-CNT',qty=5;
 sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('TEST-REC','TEST-REC','هولدر برگشتی آزمون','عدد');
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,catalog_item_id,current_qty,lot_number) VALUES('TEST-COUNTED','TEST-AM','هولدر برگشتی آزمون','عدد','TEST-REC',5,'LOT-C');
 INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,created_by_user_id,created_by_name) VALUES('TEST-CNT','TEST-CNT-NO','TEST-AM','مونتاژ','1405/08/01','approved','qa','آزمون');
 INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,unit,actual_qty) VALUES('TEST-CLINE','TEST-CNT','TEST-COUNTED','هولدر برگشتی آزمون','عدد',5);
 INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,created_by_user_id,created_by_name)
 VALUES('TEST-CREDIT','count_adjustment_in','TEST-AM','TEST-COUNTED','هولدر برگشتی آزمون','عدد',5,'LOT-C','1405/08/01','TEST-CNT-NO','qa','آزمون')`);
 const receipt={countNo:'TEST-CNT-NO',warehouseId:'TEST-AM',rows:[{sourceRow:19,family:'stapler',kind:'raw',provenanceKind:'counted_recovered_holder',quantity:qty,itemId,catalogId:'TEST-REC',catalogCode:'TEST-REC',catalogName:'هولدر برگشتی آزمون',unit:'عدد'}]};
 sql.prepare("INSERT INTO inventory_count_history(id,count_id,action,detail,created_by_user_id,created_by_name) VALUES('H',?,'assembly_current_baseline',?,'qa','آزمون')").run(countId,JSON.stringify(receipt));
 return itemId;
}
async function expectStatus(response,status){assert.equal(response.status,status,await response.clone().text());return response.json();}

test('counted holder and actual demontage are separate selectable sources, with atomic correction and replay',async t=>{
 const f=await fixture(t),itemId=counted(f),base={...f.base,operationalHolderItemId:itemId};
 const options=async()=>expectStatus(await f.options(product,'operational'),200);
 assert.ok((await options()).routes.find(r=>r.label===final).requiresOperationalHolder);
 assert.equal((await options()).reusableSources.find(s=>s.itemId===itemId).available,5);
 f.sql.exec(`INSERT OR REPLACE INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-azizi','local-supervisor','آزمون','کمک‌سرپرست تولید',1);
 INSERT INTO app_sessions(id,user_id,expires_at) VALUES('test-session-usr-azizi','usr-azizi',datetime('now','+1 day'));
 INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES('TEST-holder','کمک‌سرپرست تولید','module',1,1)
 ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1,can_record=1`);
 const key=crypto.randomUUID(),actor='usr-azizi',created=await expectStatus(await f.post(base,{key,actor}),201);
 const id=created.record.id;
 const qty=()=>f.sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(itemId).n;
 assert.equal((await expectStatus(await f.post(base,{key,actor}),200)).record.id,id);assert.equal(qty(),3);
 const marker=()=>JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id).details_json).operationalHolder;
 assert.equal(marker().sourceCountId,'TEST-CNT');
 const edit=(n,rev)=>f.post({...base,action:'update',id,reason:'اصلاح تعداد آزمایشی',expectedRevision:rev,totalCount:n,healthyCount:n});
 await expectStatus(await edit(4,0),200);assert.equal(qty(),1);assert.equal(marker().quantity,4);
 await expectStatus(await edit(1,1),200);assert.equal(qty(),4);assert.equal(marker().quantity,1);
 for(const query of ["SELECT after_data FROM production_record_revisions WHERE source_id=? ORDER BY revision DESC LIMIT 1","SELECT after_data FROM audit_events WHERE entity_id=? AND action='edit_record' ORDER BY rowid DESC LIMIT 1"]){
  const audit=JSON.parse(f.sql.prepare(query).get(id).after_data);
  assert.deepEqual(JSON.parse(audit.operationDetails).operationalHolder,marker());
 }
 assert.equal((await options()).reusableSources.find(s=>s.itemId===itemId).available,4);
 const before=f.snapshot();await expectStatus(await f.post({...base,totalCount:5,healthyCount:5}),422);assert.equal(f.snapshot(),before);
 f.sql.prepare('UPDATE inventory_items SET current_qty=current_qty+20 WHERE id=?').run(itemId);
 f.sql.prepare("INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,quantity,unit,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES('GENERIC-CREDIT','adjustment','TEST-AM',?,'هولدر برگشتی آزمون',20,'عدد','LOT-C','1405/08/14',?,'اصلاح عمومی','qa','آزمون')").run(itemId,id);
 assert.equal((await options()).reusableSources.find(s=>s.itemId===itemId).available,4);
 const fireRecord=await expectStatus(await f.post({...f.base,moduleName:fire}),201);
 const demontage=await f.payload({moduleName:'دمونتاژ کارتریج',totalCount:2,healthyCount:2});
 const disassembled=await expectStatus(await f.post(demontage),201);
 const [source]=(await options()).reusableSources.filter(s=>s.receiptId&&s.moduleName==='دمونتاژ کارتریج');
 assert.ok(source&&source.available===2);assert.notEqual(source.itemId,itemId);
 const made=await expectStatus(await f.post({...base,operationalHolderItemId:source.itemId}),201);
 const picked=JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(made.record.id).details_json).operationalHolder;
 assert.equal(picked.sourceReceiptId,source.receiptId);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE reference_no=? AND movement_type='production_output'").get(made.record.id).n,1);
 const report=await buildMonthlyProductionReport(f.db,'آبان 1405');
 assert.ok(!report.materials.some(m=>m.itemName==='هولدر برگشتی آزمون'));
 assert.equal(report.materials.find(m=>m.itemName===recovered).quantity,2);
 assert.ok(fireRecord.record.id&&disassembled.record.id);
 await expectStatus(await f.post({...base,moduleName:fire}),422);
});

function beforeModuleCommit(f,callback){
 const prepare=f.db.prepare.bind(f.db),batch=f.db.batch.bind(f.db),inserts=new WeakSet();
 f.db.prepare=q=>{const stmt=prepare(q);if(/INSERT INTO module_records\s*\(/i.test(q))inserts.add(stmt);return stmt;};
 f.db.batch=async statements=>{
  if(statements.some(s=>inserts.has(s))){f.db.batch=batch;f.db.prepare=prepare;await callback();}
  return batch(statements);
 };
}
function reserve(f,quantity,allocate){
 f.sql.prepare("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES('RES','TEST-AM','TEST-REC','هولدر برگشتی آزمون','production_order','ORDER','LINE',?,'test','آزمون')").run(quantity);
 if(allocate)f.sql.exec("INSERT INTO production_stock_allocations(reservation_id,item_id,bom_revision_id,kind,unit) VALUES('RES','TEST-COUNTED','BOM','raw','عدد')");
}
test('competing partial withdrawals cannot overdraw one recovered source; loser rolls back its form and output',async t=>{
 const f=await fixture(t),itemId=counted(f),base={...f.base,operationalHolderItemId:itemId,totalCount:4,healthyCount:4},key=crypto.randomUUID();
 let winner;
 beforeModuleCommit(f,async()=>{winner=await expectStatus(await f.post(base,{key}),201);});
 await expectStatus(await f.post(base),409);
 assert.equal((await expectStatus(await f.post(base,{key}),200)).record.id,winner.record.id);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM module_records").get().n,1);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE id GLOB 'HLDI-*'").get().n,1);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_items WHERE id GLOB 'ASMOUT-*'").get().n,1);
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id=?").get(itemId).n,1);
});
for(const allocated of [true,false])test('existing and newly committed reservations protect custody '+(allocated?'with lot allocation':'with legacy FIFO'),async t=>{
 const f=await fixture(t),itemId=counted(f),base={...f.base,operationalHolderItemId:itemId};
 beforeModuleCommit(f,()=>reserve(f,4,allocated));
 await expectStatus(await f.post(base),409);
 const snapshot=f.snapshot(),opts=await expectStatus(await f.options(product,'operational'),200);
 assert.equal(opts.reusableSources.find(s=>s.itemId===itemId).available,1);
 const preview=await expectStatus(await f.post({...base,action:'preview-inventory'}),200);
 assert.equal(preview.ready,false);assert.equal(preview.preview.inputs.find(i=>i.reusable).availableQty,1);
 await expectStatus(await f.post(base),422);assert.equal(f.snapshot(),snapshot);
 await expectStatus(await f.post({...base,totalCount:1,healthyCount:1}),201);
});
test('historical physical assembly without custody retains its original raw movements on corrections',async t=>{
 const f=await fixture(t),itemId=counted(f),id='OLD-ASSEMBLY';
 f.sql.prepare("INSERT INTO module_records(id,work_date,operator_name,shift,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes) VALUES(?,'1405/08/14','اپراتور آزمون','1',?,?,'',2,2,'08:00','09:00',60)").run(id,final,product);
 f.sql.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'module','{}')").run(id);
 const original=await assemblyConversionStatements(f.db,{...f.base,recordId:id,userId:'usr-yazdan',userName:'آزمون',restored:new Map()});
 await f.db.batch(original);
 for(const [rev,n] of [[0,2],[1,3]]){
  await expectStatus(await f.post({...f.base,action:'update',id,reason:'اصلاح مستند قدیمی',expectedRevision:rev,totalCount:n,healthyCount:n,notes:'اصلاح '+rev}),200);
 }
 assert.equal(f.sql.prepare('SELECT current_qty n FROM inventory_items WHERE id=?').get(itemId).n,5);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE reference_no=? AND (id GLOB 'HLDI-*' OR id GLOB 'HLDR-*')").get(id).n,0);
 assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id=?").get('ASMOUT-'+id).n,3);
});
test('late output failure rolls back custody, raw issues, audit and the idempotency claim; retry succeeds',async t=>{
 const f=await fixture(t),itemId=counted(f),base={...f.base,operationalHolderItemId:itemId},key=crypto.randomUUID();
 const before=f.snapshot();
 const fresh=f.sql.prepare("SELECT id FROM inventory_items WHERE catalog_item_id='ES009' AND current_qty>0").get();
 await expectStatus(await f.post({...base,operationalHolderItemId:fresh.id}),422);
 assert.equal(f.snapshot(),before);
 f.sql.exec("CREATE TRIGGER test_late_output BEFORE INSERT ON inventory_movements WHEN NEW.movement_type='production_output' BEGIN SELECT RAISE(ABORT,'test output unavailable'); END");
 await expectStatus(await f.post(base,{key}),500);
 assert.equal(f.snapshot(),before);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM record_operation_details WHERE json_extract(details_json,'$.operationalHolder') IS NOT NULL").get().n,0);
 f.sql.exec('DROP TRIGGER test_late_output');
 const saved=await expectStatus(await f.post(base,{key}),201);
 assert.equal((await expectStatus(await f.post(base,{key}),200)).record.id,saved.record.id);
});
test('operational final holder requires real custody and fire consumes fresh holder separately',async t=>{
 const f=await fixture(t),before=f.snapshot();
 const response=await f.post(f.base);assert.equal(response.status,422,await response.clone().text());
 assert.equal(f.snapshot(),before);
 const fireResult=await f.post({...f.base,moduleName:fire});assert.equal(fireResult.status,201,await fireResult.clone().text());
 const {record}=await fireResult.json();
 const raw=f.sql.prepare("SELECT i.catalog_item_id,m.quantity FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id WHERE m.reference_no=? AND i.catalog_item_id<>'' AND m.quantity<0 ORDER BY i.catalog_item_id").all(record.id);
 assert.deepEqual(raw.map(r=>[r.catalog_item_id,r.quantity]),[['ES009',-2],['ES013',-2]]);
});
