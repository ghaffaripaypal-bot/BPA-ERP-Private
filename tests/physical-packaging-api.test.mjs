import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import {resolveAccess,permissionAllows} from '../app/lib/access-policy.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import {recordPhysicalPackaging,cartonStageInsert} from '../app/lib/physical-packaging.mjs';
import {PHYSICAL_PACKAGING_VERSION} from '../app/lib/physical-packaging-policy.mjs';
import {ensureReadyPackingSchema} from '../app/lib/ready-product-packaging.mjs';
import ts from 'typescript';import vm from 'node:vm';
import * as physical from '../app/lib/physical-packaging.mjs';
import * as operationPolicy from '../app/lib/operation-guard.mjs';
const root=new URL('../',import.meta.url),user={id:'usr-ghavamzadeh',displayName:'قوام‌زاده'};
function fixture(t){const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));ensureBomRuntimeColumns(sql);let beforeBatch,batchMatch='';
 const db={prepare(q){let a=[];return{sql:q,bind(...v){a=v;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return{meta:{changes:sql.prepare(q).run(...a).changes}};},args:()=>a};},async batch(st){if(beforeBatch&&(!batchMatch||st.some(s=>s.sql.includes(batchMatch)))){const h=beforeBatch;beforeBatch=null;h();}sql.exec('BEGIN');try{const r=st.map(s=>{const stmt=sql.prepare(s.sql);return stmt.columns().length?{results:stmt.all(...s.args()),meta:{changes:0}}:{meta:{changes:stmt.run(...s.args()).changes}};});sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 sql.exec("INSERT INTO warehouses(id,code,name,is_active) VALUES('P','WH-PACK','بسته‌بندی',1),('F','WH-FP','نهایی',1),('CR','WH-CLEAN','کلین‌روم',1)");
 const mats=[['PA-BF-18','فورسپس سایز 18','عدد'],['EL009','لیبل هشت در ده','رول'],['EL012','لیبل چهار تکه','رول'],['EO863','اندیکاتور چسب‌دار','عدد'],['EP002','رول بسته‌بندی','رول'],['EP049','جعبه فورسپس','عدد'],['EP042','کارتن فورسپس','عدد'],['EHL001','هندل بالک','عدد'],['HPB-L','هندل نهایی','عدد']];
 for(const [code,name,unit] of mats){sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit,is_active) VALUES(?,?,?,?,1)').run('C-'+code,code,name,unit);sql.prepare('INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty) VALUES(?,?,?,?,?,?,?)').run('I-'+code,'P','C-'+code,name,unit,'LOT-'+code,code==='PA-BF-18'?200:1000);}
 sql.exec("INSERT INTO products(id,code,name) VALUES('READY-18','PA-BF-18','فورسپس سایز 18');INSERT INTO bom_revisions(id,product_id,revision_no) VALUES('BOM-TEST-18','READY-18',1)");
 for(const [code,q] of [['PA-BF-18','1'],['EP002','0.30/200'],['EP049','1/10'],['EP042','1/100'],['EL009','1.1'],['EL012','1'],['EO863','1']]){const c=sql.prepare('SELECT * FROM inventory_catalog WHERE code=?').get(code);sql.prepare('INSERT INTO bom_lines(id,bom_revision_id,section,item_name,item_code,catalog_item_id,quantity,unit) VALUES(?,?,?,?,?,?,?,?)').run('L-'+code,'BOM-TEST-18','بسته‌بندی',c.name,c.code,c.id,q,c.base_unit);}
 sql.exec("INSERT INTO bom_lines(id,bom_revision_id,section,item_name,quantity,unit) VALUES('AUTH','BOM-TEST-18','بسته‌بندی','برچسب اصالت','1','عدد')");
 return{sql,db,race:(h,match='')=>{beforeBatch=h;batchMatch=match;},snapshot:()=>JSON.stringify(['inventory_items','inventory_movements','packaging_batches','ready_packaging_evidence','packaging_consumptions','quality_releases','audit_events','operation_requests'].map(tab=>sql.prepare('SELECT * FROM '+tab+' ORDER BY rowid').all()))};
}

const req=key=>new Request('http://local/api/physical-packaging',{method:'POST',headers:{'Idempotency-Key':key||crypto.randomUUID()}});
async function setup(t){const f=fixture(t);await ensureReadyPackingSchema(f.db);f.sql.exec(`UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id='P';UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='F';INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('RAW','WH-RAW','مواد اولیه','usr-ghavamzadeh');UPDATE inventory_items SET warehouse_id='RAW' WHERE id='I-EP042';INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,created_by_user_id,created_by_name) VALUES('B','B','SRC','','I-PA-BF-18','فورسپس سایز 18','BOM-TEST-18',1,'SOURCE','FINAL',101,'1405/08/01','usr-danesh','دانش');INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,qc_status,created_by_user_id,created_by_name) VALUES('Q','Q','packaging','B','F','فورسپس سایز 18','عدد',101,'FINAL','pending_carton','qc_rejected','usr-danesh','دانش');`);const line={id:'L-EP042',itemName:'کارتن فورسپس',catalogItemId:'C-EP042',itemCode:'EP042',quantity:'1/100',unit:'عدد'};await cartonStageInsert(f.db,'B',101,{lines:[line],output:{id:'C-PA-BF-18',code:'PA-BF-18'}}).run();return f;}
const receive=(qty=101)=>({action:'receive-carton',flowVersion:PHYSICAL_PACKAGING_VERSION,batchId:'B',receivedQty:qty,discrepancyReason:qty===101?'':'شمارش با دانش تطبیق داده شد'});
const complete=()=>({action:'complete-carton',flowVersion:PHYSICAL_PACKAGING_VERSION,batchId:'B',completionDate:'1405/08/01',materials:{'L-EP042':'I-EP042'}});
const options={canUseWarehouse:async id=>['RAW','F'].includes(id)};
test('older carton recipe loads EL009 cutover policy before future consumption',async t=>{
 const f=await setup(t);f.sql.exec("UPDATE inventory_items SET warehouse_id='RAW' WHERE id='I-EL009'");
 const row=f.sql.prepare("SELECT recipe_json FROM packaging_carton_stages WHERE packaging_batch_id='B'").get(),recipe=JSON.parse(row.recipe_json);
 recipe.lines.push({id:'L-EL009',itemName:'لیبل کارتن',catalogItemId:'C-EL009',itemCode:'EL009',quantity:'1',unit:'عدد'});
 f.sql.prepare("UPDATE packaging_carton_stages SET recipe_json=? WHERE packaging_batch_id='B'").run(JSON.stringify(recipe));
 assert.equal((await recordPhysicalPackaging(f.db,user,receive(),req(),options)).status,201);
 const result=await recordPhysicalPackaging(f.db,user,{...complete(),materials:{...complete().materials,'L-EL009':'I-EL009'}},req(),options);
 assert.equal(result.status,201,await result.clone().text());assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='I-EL009'").get().current_qty,999.798);
 const evidence=f.sql.prepare("SELECT after_data FROM audit_events WHERE action='complete_carton' AND entity_id='B'").get();assert.match(evidence.after_data,/۵۰۰/);assert.match(evidence.after_data,/0\.002/);
});
test('continuation of an already saved carton stage uses its historical authenticity line and Lot',async t=>{
 const f=await setup(t);
 f.sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-AO-EL002','EL002','لیبل اصالت کالا','عدد');
  INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty)
  VALUES('AUTH-CARTON','RAW','CAT-AO-EL002','لیبل اصالت کالا','عدد','OLD-AUTH-LOT',101);`);
 // The previous first-stage save could freeze an explicitly carton-assigned label.
 const historical=JSON.parse(f.sql.prepare("SELECT recipe_json FROM packaging_carton_stages WHERE packaging_batch_id='B'").get().recipe_json);
 historical.lines.push({id:'OLD-AUTH',itemName:'لیبل اصالت کالا',catalogItemId:'CAT-AO-EL002',itemCode:'EL002',quantity:'1',unit:'عدد'});
 const frozen=JSON.stringify(historical);
 f.sql.prepare("UPDATE packaging_carton_stages SET recipe_json=? WHERE packaging_batch_id='B'").run(frozen);
 assert.equal((await recordPhysicalPackaging(f.db,user,receive(),req(),options)).status,201);
 const incomplete=await recordPhysicalPackaging(f.db,user,complete(),req(),options);
 assert.equal(incomplete.status,400);
 const done=await recordPhysicalPackaging(f.db,user,{...complete(),materials:{...complete().materials,'OLD-AUTH':'AUTH-CARTON'}},req(),options);
 assert.equal(done.status,201,await done.clone().text());
 assert.deepEqual({...f.sql.prepare("SELECT movement_type,quantity,lot_number FROM inventory_movements WHERE item_id='AUTH-CARTON'").get()},{movement_type:'out',quantity:101,lot_number:'OLD-AUTH-LOT'});
 assert.equal(f.sql.prepare("SELECT recipe_json FROM packaging_carton_stages WHERE packaging_batch_id='B'").get().recipe_json,frozen);
});
test('carton completion rolls back when label policy disappears after preflight',async t=>{
 const f=await setup(t);f.sql.exec("UPDATE inventory_items SET warehouse_id='RAW' WHERE id='I-EL009'");
 const recipe=JSON.parse(f.sql.prepare("SELECT recipe_json FROM packaging_carton_stages WHERE packaging_batch_id='B'").get().recipe_json);
 recipe.lines.push({id:'L-EL009',itemName:'لیبل کارتن',catalogItemId:'C-EL009',itemCode:'EL009',quantity:'1',unit:'عدد'});f.sql.prepare("UPDATE packaging_carton_stages SET recipe_json=? WHERE packaging_batch_id='B'").run(JSON.stringify(recipe));
 assert.equal((await recordPhysicalPackaging(f.db,user,receive(),req(),options)).status,201);const before=f.snapshot();f.race(()=>f.sql.exec("DELETE FROM el009_line_policy WHERE line_id='L-EL009'"));
 const result=await recordPhysicalPackaging(f.db,user,{...complete(),materials:{...complete().materials,'L-EL009':'I-EL009'}},req(),options);assert.equal(result.status,409);assert.equal(f.snapshot(),before);
});

function physicalApi(f){
 const mod={exports:{}},dependencies={'../../../db':{getD1:()=>f.db},'../../../db/auth':{requireSessionUser:async()=>user,requireRolePermission:async()=>{},hasRolePermission:async()=>true},'../../../db/warehouse-access':{warehouseActionScope:async(_db,_user,id)=>options.canUseWarehouse(id)},'../../lib/physical-packaging.mjs':physical,'../../lib/operation-guard.mjs':operationPolicy};
 const source=ts.transpileModule(readFileSync(new URL('app/api/physical-packaging/route.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(source,{module:mod,exports:mod.exports,require:id=>{if(!(id in dependencies))throw Error('Unexpected import '+id);return dependencies[id];},Request,Response,Error,URL,console});
 return (payload,key=crypto.randomUUID())=>mod.exports.POST(new Request('http://local/api/physical-packaging',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)}));
}

test('carton counting and exact replay require current final warehouse custody',async t=>{
 const f=await setup(t),post=physicalApi(f),key=crypto.randomUUID();
 f.sql.exec("UPDATE warehouses SET keeper_user_id='REASSIGNED' WHERE id='F'");
 assert.equal((await post(receive(),key)).status,403);
 assert.equal((await physical.physicalPackagingData(f.db,user,['RAW'])).canRecord,false);
 assert.equal(f.sql.prepare("SELECT received_qty FROM packaging_carton_stages WHERE packaging_batch_id='B'").get().received_qty,null);
 f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='F'");
 assert.equal((await physical.physicalPackagingData(f.db,user,['RAW','F'])).canRecord,true);
 assert.equal((await post(receive(),key)).status,201);
 f.sql.exec("UPDATE quality_releases SET target_warehouse_id='P' WHERE id='Q'");
 assert.equal((await post(receive(),key)).status,403);
 f.sql.exec("UPDATE quality_releases SET target_warehouse_id='F' WHERE id='Q'");
 f.sql.exec("UPDATE warehouses SET keeper_user_id='REASSIGNED' WHERE id='F'");
 assert.equal((await post(receive(),key)).status,403);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='receive_carton'").get().n,1);
});

test('carton invoice is optional and is recorded only on the final inbound movement',async t=>{
 for(const invoiceNo of [' 00056/ب ',undefined]){
  const f=await setup(t),post=physicalApi(f),key=crypto.randomUUID();
  assert.equal((await post(receive())).status,201);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM inventory_movements WHERE warehouse_id='F'").get().n,0);
  f.sql.exec("UPDATE warehouses SET keeper_user_id='REASSIGNED' WHERE id='F'");
  const payload={...complete(),invoiceNo};
  assert.equal((await post(payload,key)).status,403);
  f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-ghavamzadeh' WHERE id='F'");
  assert.equal((await post({...payload,invoiceNo:56})).status,400);
  const response=await post(payload,key);
  assert.equal(response.status,201,await response.clone().text());
  const replay=await post(payload,key);
  assert.equal((await replay.json()).replayed,true);
  const movements=f.sql.prepare("SELECT reference_no, invoice_no, movement_type, quantity, unit, lot_number FROM inventory_movements ORDER BY movement_type").all().map(row=>({...row}));
  assert.equal(movements.length,2);
  assert.deepEqual(movements[0],{reference_no:'B',invoice_no:invoiceNo?.trim()||'',movement_type:'in',quantity:101,unit:'عدد',lot_number:'FINAL'});
  assert.equal(movements[1].invoice_no,'');
 }
});

test('changing the final warehouse keeper or release destination during count leaves no count or audit',async t=>{
 for(const sql of ["UPDATE warehouses SET keeper_user_id='REASSIGNED' WHERE id='F'","UPDATE quality_releases SET target_warehouse_id='P' WHERE id='Q'"]){
  const f=await setup(t),post=physicalApi(f);
  f.race(()=>f.sql.exec(sql),'UPDATE packaging_carton_stages');
  assert.equal((await post(receive())).status,409);
  assert.equal(f.sql.prepare("SELECT received_qty FROM packaging_carton_stages WHERE packaging_batch_id='B'").get().received_qty,null);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='receive_carton'").get().n,0);
 }
});

test('older pending carton stages remain visible while completed history stays bounded',async t=>{
 const f=await setup(t);
 const addBatch=f.sql.prepare(`INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,created_by_user_id,created_by_name,created_at)
  SELECT ?,?,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,created_by_user_id,created_by_name,'2099-01-01' FROM packaging_batches WHERE id='B'`);
 const addStage=f.sql.prepare("INSERT INTO packaging_carton_stages(packaging_batch_id,flow_version,recipe_json,declared_qty,completed_at) VALUES(?,?,'{}',1,'2099-01-01')");
 for(let i=0;i<205;i++){addBatch.run('DONE-'+i,'DONE-'+i);addStage.run('DONE-'+i,PHYSICAL_PACKAGING_VERSION);}
 const {batches}=await physical.physicalPackagingData(f.db,user,['F']);
 assert.deepEqual(batches.filter(row=>!row.completed_at).map(row=>row.packaging_batch_id),['B']);
 assert.equal(batches.filter(row=>row.completed_at).length,200);
});

test('AUD04 carton receipt rejects zero or malformed primary count without business writes',async t=>{
 const f=await setup(t),post=physicalApi(f),snapshot=()=>f.snapshot()+JSON.stringify(f.sql.prepare('SELECT * FROM packaging_carton_stages ORDER BY rowid').all());let before=snapshot();
 for(const qty of [0,-1,'0','',null,false,[],{},'NaN','Infinity']){
  const response=await post(receive(qty));assert.equal(response.status,400,JSON.stringify(qty)+': '+await response.clone().text());assert.equal(response.headers.get('Idempotency-Status'),'rejected');assert.match((await response.json()).error,/تعداد|مقدار/);assert.equal(snapshot(),before);
 }
 assert.equal((await post(receive(2))).status,201);const valid=await post(complete());assert.equal(valid.status,201,await valid.clone().text());assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE warehouse_id='F'").get().current_qty,2);
});

test('AUD04 legacy zero carton receipt cannot complete a new output Lot or movement',async t=>{
 const f=await setup(t),post=physicalApi(f);f.sql.exec("UPDATE packaging_carton_stages SET received_qty=0,received_at=CURRENT_TIMESTAMP WHERE packaging_batch_id='B'");
 const snapshot=()=>f.snapshot()+JSON.stringify(f.sql.prepare('SELECT * FROM packaging_carton_stages ORDER BY rowid').all()),before=snapshot();
 const response=await post({...complete(),materials:{}});assert.equal(response.status,400,await response.clone().text());assert.equal(response.headers.get('Idempotency-Status'),'rejected');assert.equal(snapshot(),before);
});
test('actual counted custody, rejected QC, selected carton BOM, and exactly-once final credit',async t=>{const f=await setup(t),key=crypto.randomUUID();let r=await recordPhysicalPackaging(f.db,user,receive(100),req(key),options);assert.equal(r.status,201);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F'").get().n,0);assert.equal((await recordPhysicalPackaging(f.db,user,receive(100),req(key),options)).headers.get('Idempotency-Status'),'replayed');const ckey=crypto.randomUUID();r=await recordPhysicalPackaging(f.db,user,complete(),req(ckey),options);assert.equal(r.status,201);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='F'").get().n,100);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP042'").get().n,999);assert.equal(f.sql.prepare("SELECT qc_status FROM quality_releases WHERE id='Q'").get().qc_status,'qc_rejected');assert.equal((await recordPhysicalPackaging(f.db,user,complete(),req(ckey),options)).headers.get('Idempotency-Status'),'replayed');assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE warehouse_id='F'").get().n,100);});
test('carton completion cannot precede count, use Danesh stock without permission, or double credit',async t=>{const f=await setup(t);assert.equal((await recordPhysicalPackaging(f.db,user,complete(),req(),options)).status,409);assert.equal((await recordPhysicalPackaging(f.db,user,receive(),req(),options)).status,201);assert.equal((await recordPhysicalPackaging(f.db,user,complete(),req(),{canUseWarehouse:async id=>id==='F'})).status,400);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP042'").get().n,1000);assert.equal((await recordPhysicalPackaging(f.db,user,complete(),req(),options)).status,201);assert.equal((await recordPhysicalPackaging(f.db,user,complete(),req(),options)).status,409);});
test('concurrent carton stock and output identity changes roll back every inventory effect',async t=>{for(const mode of ['stock','identity','audit']){const f=await setup(t);await recordPhysicalPackaging(f.db,user,receive(),req(),options);f.race(()=>f.sql.exec(mode==='stock'?"UPDATE inventory_items SET current_qty=0 WHERE id='I-EP042'":mode==='identity'?"UPDATE inventory_catalog SET code='CHANGED' WHERE id='C-PA-BF-18'":"CREATE TRIGGER fail_carton BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'AUDIT_FAILURE');END"),'INSERT INTO packaging_carton_consumptions');const r=await recordPhysicalPackaging(f.db,user,complete(),req(),options).catch(e=>e);assert.ok(r.status===409||mode==='audit');assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F'").get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM packaging_carton_consumptions').get().n,0);assert.equal(f.sql.prepare("SELECT status FROM quality_releases WHERE id='Q'").get().status,'pending_carton');}});


test('carton reservations and a concurrent custody change preserve stock and final credit',async t=>{
 for(const mode of ['reservation','custody']){const f=await setup(t);await recordPhysicalPackaging(f.db,user,receive(),req(),options);
 if(mode==='reservation')f.sql.exec("INSERT INTO stock_reservations(id,warehouse_id,catalog_item_id,item_name,source_type,source_id,source_line_id,quantity,created_by_user_id,created_by_name) VALUES('R','RAW','C-EP042','کارتن فورسپس','manual','REF','LINE',1000,'test','آزمون')");
 else f.race(()=>f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-danesh' WHERE id='RAW'"),'INSERT INTO packaging_carton_consumptions');
 const response=await recordPhysicalPackaging(f.db,user,complete(),req(),options);assert.equal(response.status,409);assert.equal(f.sql.prepare("SELECT current_qty n FROM inventory_items WHERE id='I-EP042'").get().n,1000);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='F'").get().n,0);
 }
});


test('0105 grants only Ghavam packaging entry and batches, is replay-safe, and preserves role, authenticity and records',async t=>{
 const f=fixture(t);f.sql.exec("INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-ghavamzadeh','ghavam','قوام‌زاده','سرپرست انبارها'),('other','other','دیگری','سرپرست انبارها');INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('RP','سرپرست انبارها','packaging',0,0,0,0)");
 const role=JSON.stringify(f.sql.prepare('SELECT * FROM role_permissions').all()),stock=JSON.stringify(f.sql.prepare('SELECT * FROM inventory_items').all()),migration=readFileSync(new URL('drizzle/0105_physical_packaging_stages.sql',root),'utf8');f.sql.exec(migration);const overrides=f.sql.prepare("SELECT view_id AS viewId,can_view AS canView,can_record AS canRecord,can_edit AS canEdit,can_approve AS canApprove FROM user_permission_overrides WHERE user_id='usr-ghavamzadeh'").all(),resolved=resolveAccess('سرپرست انبارها',[{viewId:'packaging',canView:0,canRecord:0,canEdit:0,canApprove:0}],overrides),actor={id:'usr-ghavamzadeh',roleTitle:'سرپرست انبارها',permissions:resolved};
 assert.equal(permissionAllows(actor,'packaging'),true);assert.equal(permissionAllows(actor,'packaging','record'),true);assert.equal(permissionAllows(actor,'packaging:batches','record'),true);assert.equal(permissionAllows(actor,'packaging:authenticity'),false);assert.equal(permissionAllows(actor,'packaging','approve'),false);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM user_permission_overrides WHERE user_id='other'").get().n,0);
 const before=JSON.stringify(f.sql.prepare('SELECT * FROM user_permission_overrides ORDER BY view_id').all()),audits=f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE id LIKE 'migration-0105-%'").get().n,revision=f.sql.prepare("SELECT revision FROM access_subject_versions WHERE subject_id='usr-ghavamzadeh'").get().revision;f.sql.exec(migration);assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM user_permission_overrides ORDER BY view_id').all()),before);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE id LIKE 'migration-0105-%'").get().n,audits);assert.equal(f.sql.prepare("SELECT revision FROM access_subject_versions WHERE subject_id='usr-ghavamzadeh'").get().revision,revision);assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM role_permissions').all()),role);assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM inventory_items').all()),stock);
});


test('0105 exact physical custody correction is audited once and preserves all inventory and unknown keepers',async t=>{
 for(const keeper of ['usr-ghavamzadeh','unexpected']){const f=fixture(t);f.sql.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-danesh','danesh','دانش','مسئول بسته‌بندی');UPDATE warehouses SET id='WHS-WH-PACK',keeper_user_id='"+keeper+"' WHERE id='P'");const inventory=JSON.stringify(f.sql.prepare('SELECT * FROM inventory_items ORDER BY id').all()),migration=readFileSync(new URL('drizzle/0105_physical_packaging_stages.sql',root),'utf8');f.sql.exec(migration);f.sql.exec(migration);assert.equal(f.sql.prepare("SELECT keeper_user_id id FROM warehouses WHERE id='WHS-WH-PACK'").get().id,keeper==='usr-ghavamzadeh'?'usr-danesh':keeper);assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM inventory_items ORDER BY id').all()),inventory);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0105-danesh-pack-custody'").get().n,keeper==='usr-ghavamzadeh'?1:0);}
});
