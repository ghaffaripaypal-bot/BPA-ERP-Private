import {ensureBomRuntimeColumns} from './helpers/bom-runtime-columns.mjs';
import {assertModuleReportPersonnelPrivacy} from './helpers/module-report-permissions.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,copyFileSync,mkdtempSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {qcLookups,resolveEntityInspection} from '../app/lib/qc-workspace-data.mjs';
import {assemblyReadySources,allocateAssemblyReady} from '../app/lib/assembly-flow.mjs';
import {reservationStock} from '../app/lib/production-supply.mjs';
import {staplerOutputSources} from '../app/lib/stapler-output.mjs';
import {buildFlowReport} from '../app/lib/flow-report.mjs';
import {readFlowSnapshot} from '../app/lib/flow-report-data.mjs';
const root=new URL('../',import.meta.url),source=new URL('output/liara-migration/release-0.22.70-offinstance-1792970450644/restored/erp.sqlite',root);
const realCloneAvailable=!process.env.BPA_STATS_PORTABLE_FIXTURE&&existsSync(source)&&existsSync(new URL('output/azizi-statistics-02271/module-audit/matrix.json',root));
const privateClone={skip:realCloneAvailable?false:'Private restored DB/matrix is local-only; portable API cases still run.'};
// Statistics-only module registration was superseded by strict assembly-module execution (usr-azizi is operational-only since 2026-11-08;
// direct-consumption definitions need definitionRevisionId, an assembly warehouse and the operational record mode). These cases create
// statistics-only module records and must be rewritten against that flow by the product owner; they cannot run unchanged.
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const compile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
async function fixture(t,{portable=false}={}){
 const useHistorical=realCloneAvailable&&!portable;
 const dir=mkdtempSync(join(tmpdir(),'bpa-statistics-')),path=join(dir,'copy.sqlite');if(useHistorical)copyFileSync(source,path);const sql=new DatabaseSync(path);
 t.after(()=>{sql.close();rmSync(dir,{recursive:true,force:true});});
 if(!useHistorical){
  for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<'0097').sort())sql.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
  // CI fixture uses the repository's existing Stapler identity, no business backup.
  ensureBomRuntimeColumns(sql);sql.exec("INSERT INTO products(id,code,name,family,variant) VALUES('PR','STP-60P','استپلر 60P','استپلر','60P'); INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-azizi','test-azizi','آزمون محلی','کمک‌سرپرست تولید'); INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit) VALUES('STAT-FORMS','کمک‌سرپرست تولید','forms',1,1,1),('STAT-MODULE','کمک‌سرپرست تولید','module',1,1,1)");
  sql.exec("INSERT INTO products(id,code,name) VALUES('READY-H','HPB-L','هندل کارتریج استپلر سایز لارج'),('READY-F18','PA-BF-18','فورسپس سایز 18'),('READY-F23','PA-BF-23','فورسپس سایز 23')");
 }
 sql.exec("INSERT INTO personnel(id,personnel_no,full_name) VALUES('PERSON-STAT-CI','LOCAL-STAT-CI','آزمون محلی');INSERT OR IGNORE INTO work_shifts(id,code,name,start_time,end_time) VALUES('SHIFT-STAT-CI','1','روز','07:00','17:00')");
 sql.exec("CREATE TABLE IF NOT EXISTS module_inventory_guards(id TEXT PRIMARY KEY,ok INTEGER NOT NULL CHECK(ok=1));INSERT INTO module_inventory_guards VALUES('LOCAL-SENTINEL',1)");
 sql.exec(readFileSync(new URL('drizzle/0157_bom_plan_cutovers.sql',root),'utf8'));
 sql.exec(readFileSync(new URL('drizzle/0175_module_rate_history.sql',root),'utf8'));
 const migration=new URL('drizzle/0097_production_record_modes.sql',root);if(existsSync(migration))sql.exec(readFileSync(migration,'utf8'));
 let commitHook;
 const d1={prepare(query){let args=[];return{query,bind(...v){args=v;return this;},async all(){return{results:sql.prepare(query).all(...args)};},async first(){return sql.prepare(query).get(...args)||null;},async run(){const st=sql.prepare(query);return st.columns().length?{results:st.all(...args)}:{meta:{changes:st.run(...args).changes}};}};},async batch(ss){if(commitHook&&ss.some(s=>s.query.includes('INSERT INTO operation_requests'))){const hook=commitHook;commitHook=null;hook();}sql.exec('SAVEPOINT statistics_test');try{const r=[];for(const s of ss)r.push(await s.run());sql.exec('RELEASE statistics_test');return r;}catch(e){sql.exec('ROLLBACK TO statistics_test; RELEASE statistics_test');throw e;}}};
 const user=sql.prepare("SELECT id,display_name AS displayName,role_title AS roleTitle FROM factory_users WHERE id='usr-azizi' AND is_active=1").get();user.permissions=sql.prepare('SELECT view_id AS viewId,can_view AS canView,can_record AS canRecord,can_edit AS canEdit,can_approve AS canApprove FROM role_permissions WHERE role_title=?').all(user.roleTitle);
 const state={d1,user};globalThis.__statisticsApiTest=state;
 const auth=data(`import {permissionAllows} from ${JSON.stringify(new URL('app/lib/access-policy.mjs',root).href)};export const requireSessionUser=async()=>{const user=globalThis.__statisticsApiTest.user;if(!user)throw Error('AUTH_REQUIRED');return user;};export const hasRolePermission=async(u,v,a='view')=>permissionAllows(u,v,a);export const requireRolePermission=async(u,v,a='view')=>{if(!u.permissions.some(p=>p.viewId===v&&p['can'+a[0].toUpperCase()+a.slice(1)]))throw Error('ROLE_PERMISSION_DENIED');};export const isProductionManager=u=>u.id==='usr-milad-zamani';export const roleAllowsWorkflow=(u,f)=>f==='production';`);
 const apis={};for(const kind of ['module','workflow']){const file=new URL('app/api/'+kind+'-records/route.ts',root);let code=readFileSync(file,'utf8').replaceAll('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__statisticsApiTest.d1;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(data('export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';export const getRuntimeD1=()=>globalThis.__statisticsApiTest.d1;'))).replaceAll('"../../../db/auth"',JSON.stringify(auth)).replaceAll('"cloudflare:workers"',JSON.stringify(data('export const env={};'))).replaceAll('"../../data/factory-source-data"',JSON.stringify(data(compile(readFileSync(new URL('app/data/factory-source-data.ts',root),'utf8'))))).replace(/["'](\.\.\/\.\.\/lib\/[^"']+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,file).href));apis[kind]=await import(data(compile(code)));}
 const post=(kind,payload,key=crypto.randomUUID())=>apis[kind].POST(new Request('http://local.invalid/api/'+kind+'-records',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)}));
 const products=sql.prepare('SELECT id,code,name,variant FROM products WHERE is_active=1 ORDER BY code').all();
 const tables=['products','bom_revisions','bom_lines','inventory_catalog','inventory_items','inventory_movements','quality_releases','qc_inspections','production_orders','production_plans','assembly_consumptions','assembly_ready_allocations','workflow_module_outputs','stock_reservations','production_stock_allocations','assembly_record_routes','production_supply_revision','module_inventory_guards'];
 const snapshot=()=>Object.fromEntries(tables.map(table=>[table,createHash('sha256').update(JSON.stringify(sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())).digest('hex')]));
 return{sql,d1,state,post,products,snapshot,apis,race:hook=>{commitHook=hook;}};
}
const daily=p=>({recordMode:'statistics_only',formType:'production',productId:p.id,workDate:'1405/08/04',totalCount:2,acceptedCount:2,repairedCount:0,scrapCount:0,rejectedCount:0,outputLotNumber:'LOCAL-ONLY-STAT',counter:'12',productionConditions:'آزمون محلی'});
test('ready daily statistics save and replay without assembly or packaging consumption; forged source fails closed',async t=>{
 const f=await fixture(t);f.sql.exec(readFileSync(new URL('drizzle/0098_optional_production_consumption.sql',root),'utf8'));const before=f.snapshot();
 for(const code of ['HPB-L','PA-BF-18','PA-BF-23']){
  const p=f.products.find(p=>p.code===code);assert.ok(p);
  const payload={...daily(p),inventoryPolicy:'if_available'},key=crypto.randomUUID();
  const r=await f.post('workflow',payload,key);assert.equal(r.status,201,await r.clone().text());const b=await r.json();
  assert.equal(b.record.productName,p.name);assert.equal(b.record.recordMode,'statistics_only');assert.deepEqual(b.record.consumption.allocations,[]);
  assert.equal(b.record.consumption.status,'not_required');assert.equal(b.record.consumption.sourceKind,'ready_product_statistics');assert.equal(b.record.consumption.sourceId,'');
  const replay=await f.post('workflow',payload,key);assert.equal(replay.status,201);assert.equal((await replay.json()).record.id,b.record.id);
  for(const inventoryPolicy of [undefined,'if_available']){
   const forged=await f.post('workflow',{...daily(p),inventoryPolicy,actualConsumptionSource:'FORGED-PACKAGING-SOURCE'});assert.equal(forged.status,400,await forged.clone().text());assert.match((await forged.json()).error,/مونتاژ|آماده|مصرف/);
  }
 }
 assert.deepEqual(f.snapshot(),before);
});
test('all 14 real daily products save once without physical prerequisites or side effects',privateClone,async t=>{const f=await fixture(t),before=f.snapshot();assert.equal(f.products.length,14);for(const p of f.products){const payload=daily(p),key=crypto.randomUUID(),r=await f.post('workflow',payload,key);assert.equal(r.status,201,await r.clone().text());const body=await r.json();assert.equal(body.record.recordMode,'statistics_only');assert.equal(body.record.productName,p.name);assert.equal(body.record.result,'statistics_recorded');const replay=await f.post('workflow',payload,key);assert.equal(replay.status,201);assert.equal((await replay.json()).record.id,body.record.id);}assert.deepEqual(f.snapshot(),before);});
test('reference module matrix accepts current choices, rejects retired alternate packing, and never becomes physical sources',privateClone,async t=>{const f=await fixture(t),matrix=JSON.parse(readFileSync(new URL('output/azizi-statistics-02271/module-audit/matrix.json',root),'utf8')),before=f.snapshot();for(const row of matrix.matrix)for(const m of row.modules){const r=await f.post('module',{...m.payload,recordMode:'statistics_only',...(m.label==='چاپ قطعات'?{printedPart:{code:/استپلر/.test(row.product.name)?'ES017':'ET050'}}:{})});if(row.product.name==='استپلر 60P'&&m.label==='بسته بندی 03001'){assert.equal(r.status,400,await r.clone().text());continue;}assert.equal(r.status,201,row.product.name+' / '+m.label+' '+await r.clone().text());const b=await r.json();assert.equal(b.record.record_mode??b.record.recordMode,'statistics_only');assert.equal(f.sql.prepare('SELECT count(*) n FROM stapler_output_sources WHERE id=?').get(b.record.id).n,0);}for(const row of matrix.support){const r=await f.post('module',{...row.payload,recordMode:'statistics_only'});assert.equal(r.status,201,await r.clone().text());}assert.deepEqual(f.snapshot(),before);});
test('statistics mode rejects wrong actor, unknown mode, product, invalid counts and future date',async t=>{const f=await fixture(t),p=daily(f.products[0]);for(const patch of [{recordMode:'unknown'},{productId:'missing'},{totalCount:1.2},{totalCount:-1},{workDate:'1499/01/01'}]){const r=await f.post('workflow',{...p,...patch});assert.equal(r.status,400,await r.clone().text());}f.state.user={...f.state.user,id:'usr-milad-zamani'};assert.equal((await f.post('workflow',p)).status,403);f.state.user={...f.state.user,id:'usr-azizi',permissions:[]};assert.equal((await f.post('workflow',p)).status,403);});
test('statistics revisions and duplicate cancellation preserve stored mode and all physical tables',async t=>{const f=await fixture(t),payload=daily(f.products[0]);const a=await(await f.post('workflow',payload)).json(),b=await(await f.post('workflow',payload)).json();assert.ok(a.record,JSON.stringify(a));const id=a.record.id,before=f.snapshot();let r=await f.post('workflow',{action:'update',id,expectedRevision:0,reason:'اصلاح آمار آزمایشی',totalCount:3,recordMode:'operational'});assert.equal(r.status,400,await r.clone().text());r=await f.post('workflow',{action:'update',id,expectedRevision:0,reason:'اصلاح آمار آزمایشی',totalCount:3});assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare('SELECT record_mode FROM workflow_records WHERE id=?').get(id).record_mode,'statistics_only');assert.deepEqual(f.snapshot(),before);const c=await(await f.post('workflow',payload)).json();r=await f.post('workflow',{action:'cancel-duplicate',id:b.record.id,duplicateOfId:c.record.id,expectedRevision:0,reason:'آمار آزمایشی تکراری است'});assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare('SELECT result FROM workflow_records WHERE id=?').get(b.record.id).result,'cancelled');assert.deepEqual(f.snapshot(),before);assert.throws(()=>f.sql.prepare("UPDATE workflow_records SET record_mode='operational' WHERE id=?").run(id),/RECORD_MODE_IMMUTABLE/);});
test('QC entity resolution and candidate definitions exclude trusted statistics sources',async t=>{const f=await fixture(t),p=f.products[0];f.sql.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes,record_mode) VALUES('STAT-QC','1405/08/04','LOCAL','STAT-MODULE',?,'',2,2,'08:00','09:00',60,'statistics_only')").run(p.name);const lookups=await qcLookups(f.d1);assert.equal(lookups.modules.some(m=>m.moduleName==='STAT-MODULE'),false);await assert.rejects(resolveEntityInspection(f.d1,{stage:'in_process',productId:p.id,moduleName:'STAT-MODULE',sourceModuleRecordId:'STAT-QC'},[]),/ماژول|رکورد/);});
test('flow reports treat independent daily and module statistics as intentional evidence with no broken lineage',()=>{const d={declarations:[{id:'S',record_mode:'statistics_only',product_name:'محصول',work_date:'1405/08/04',total_count:2,accepted_count:2,repaired_count:0,result:'statistics_recorded'}],modules:[{id:'M',record_mode:'statistics_only',product_name:'محصول',work_date:'1405/08/04',module_name:'عملیات',healthy_count:2,scrap_details:'[]'}]};const r=buildFlowReport(d);assert.equal(r.issues.length,0);assert.equal(r.totals.declaration.value,2);for(const id of ['S','M'])assert.match(r.evidence.find(e=>e.sourceId===id).status,/آمار مستقل/);assert.equal(r.evidence.some(e=>['receipt','fg'].includes(e.stage)),false);});
test('statistics-only Stapler output cannot enter assembly availability, reservations, or allocation',async t=>{
 const f=await fixture(t,{portable:true});
 const productName='استپلر 60P', workDate='1405/08/04', workOrder='LOCAL-ORDER';
 f.sql.exec(`
  INSERT INTO warehouses(id,code,name,warehouse_type,is_active) VALUES('LOCAL-ASM','WH-ASSEMBLY','مونتاژ آزمون','assembly',1);
  INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
    VALUES('LOCAL-FLOW','local-test-hash','1405/08/01','آزمون جداسازی','usr-azizi','آزمون محلی');
  INSERT INTO assembly_flow_entities(version_id,entity_key,family,name,kind) VALUES
    ('LOCAL-FLOW','stapler:بسته بندی','stapler','بسته بندی','ready'),
    ('LOCAL-FLOW','stapler:ورودی آزمون','stapler','ورودی آزمون','raw');
  INSERT INTO assembly_flow_inputs(version_id,parent_key,component_key,quantity,source_row)
    VALUES('LOCAL-FLOW','stapler:بسته بندی','stapler:ورودی آزمون',1,1);
 `);
 for(const [id,mode] of [['OP-READY','operational'],['STAT-READY','statistics_only']]){
  f.sql.prepare(`INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,
    total_count,healthy_count,start_time,end_time,actual_minutes,record_mode)
    VALUES(?,?,?,'بسته بندی',?,?,2,2,'08:00','09:00',60,?)`).run(id,workDate,'آزمون محلی',productName,workOrder,mode);
  f.sql.prepare(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty)
    VALUES(?,'LOCAL-ASM','خروجی آزمون','عدد',2)`).run('ASMOUT-'+id);
  f.sql.prepare(`INSERT INTO assembly_record_routes(record_id,version_id,entity_key)
    VALUES(?,'LOCAL-FLOW','stapler:بسته بندی')`).run(id);
  f.sql.prepare(`INSERT INTO assembly_flow_stock_entities(item_id,version_id,entity_key)
    VALUES(?,'LOCAL-FLOW','stapler:بسته بندی')`).run('ASMOUT-'+id);
 }
 const before=f.snapshot();
 const ready=await assemblyReadySources(f.d1,productName,workOrder);
 assert.equal(ready.active,true);
 assert.deepEqual(ready.sources.map(source=>source.id),['OP-READY']);
 for(const stockScope of ['operational','all-active']){
  const stock=await reservationStock(f.d1,{stockScope});
  assert.ok(stock.some(item=>item.id==='ASMOUT-OP-READY'&&item.available===2));
  assert.ok(!stock.some(item=>item.id==='ASMOUT-STAT-READY'));
 }
 assert.deepEqual((await staplerOutputSources(f.d1,productName,workOrder)).map(source=>source.id),['OP-READY']);
 const allocation={quantity:1,productName,workOrder,workflowId:'LOCAL-DECLARATION',workDate,userId:'usr-azizi',userName:'آزمون محلی'};
 await assert.rejects(allocateAssemblyReady(f.d1,{...allocation,moduleId:'STAT-READY'}),/خروجی کامل ماژول/);
 assert.deepEqual(f.snapshot(),before);
 await f.d1.batch(await allocateAssemblyReady(f.d1,{...allocation,moduleId:'OP-READY'}));
 const quantity=f.sql.prepare('SELECT current_qty FROM inventory_items WHERE id=?');
 assert.equal(quantity.get('ASMOUT-OP-READY').current_qty,1);
 assert.equal(quantity.get('ASMOUT-STAT-READY').current_qty,2);
 assert.deepEqual(f.sql.prepare('SELECT module_id,item_id,quantity FROM assembly_ready_allocations').all()
  .map(row=>({...row})),[{module_id:'OP-READY',item_id:'ASMOUT-OP-READY',quantity:1}]);
});

if(realCloneAvailable)test('forged ready-stock links cannot make stored statistics allocatable or reservable',async t=>{const f=await fixture(t),p=f.products.find(p=>p.code==='STP-60P'),e=f.sql.prepare("SELECT * FROM assembly_flow_entities WHERE kind='ready' LIMIT 1").get(),warehouse=f.sql.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY'").get();assert.ok(p);assert.ok(e);f.sql.prepare("INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes,record_mode) VALUES('STAT-READY','1405/08/04','LOCAL','بسته بندی',?,'',2,2,'08:00','09:00',60,'statistics_only')").run(p.name);f.sql.prepare("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('ASMOUT-STAT-READY',?,'LOCAL','عدد',2)").run(warehouse.id);f.sql.prepare("INSERT INTO assembly_record_routes(record_id,version_id,entity_key) VALUES('STAT-READY',?,?)").run(e.version_id,e.entity_key);assert.equal((await assemblyReadySources(f.d1,p.name)).sources.some(s=>s.id==='STAT-READY'),false);assert.equal((await reservationStock(f.d1)).some(s=>s.id==='ASMOUT-STAT-READY'),false);assert.equal((await staplerOutputSources(f.d1,p.name)).some(s=>s.id==='STAT-READY'),false);await assert.rejects(allocateAssemblyReady(f.d1,{quantity:1,productName:p.name,workOrder:'LOCAL-ORDER',moduleId:'STAT-READY',workflowId:'LOCAL',workDate:'1405/08/04'}),/خروجی/);});
test('actual flow snapshot retains persisted statistics discriminator',async t=>{const f=await fixture(t),p=f.products[0],r=await(await f.post('workflow',daily(p))).json(),snapshot=await readFlowSnapshot(f.d1,{product:p.name,from:'1405/08/04',to:'1405/08/04'});assert.equal(snapshot.declarations.find(w=>w.id===r.record.id).record_mode,'statistics_only');const report=buildFlowReport(snapshot);assert.equal(report.issues.some(i=>i.sourceId===r.record.id),false);});
const modulePayload=()=>({recordMode:'statistics_only',activityType:'production',productName:'استپلر 60P',moduleName:'ربات سوزن',needleType:'final',operatorPersonnelId:'PERSON-STAT-CI',operatorName:'آزمون محلی',workDate:'1405/08/04',shift:'1',totalCount:2,healthyCount:2,repairedCount:0,repairPendingCount:0,washingCount:0,returnedCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00',wasteRows:[],previousModuleReturnDetails:[],helpers:[],workOrder:''});
test('Forceps QC defective products are included in total and deducted once from selected assembly stock',async t=>{
 const f=await fixture(t);f.state.user={...f.state.user,id:'usr-yazdan',permissions:[...f.state.user.permissions,{viewId:'warehouse',canView:1,canRecord:1},{viewId:'warehouse:out',canView:1,canRecord:1}]};
 f.sql.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-yazdan','local-yazdan','آزمون محلی','کمک‌سرپرست تولید');INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES('LOCAL-WH','کمک‌سرپرست تولید','warehouse',1,1);INSERT INTO warehouses(id,code,name,is_active,keeper_user_id) VALUES('LOCAL-ASM','WH-ASSEMBLY','انبار مونتاژ',1,'usr-yazdan');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LOCAL-CAT','PA-BF-18','فورسپس سایز 18','عدد');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('LOCAL-STOCK','LOCAL-ASM','LOCAL-CAT','فورسپس سایز 18','عدد',12,'LOCAL-LOT')");
 const payload={...modulePayload(),productName:'فورسپس سایز 18',moduleName:'کنترل کیفیت',needleType:'',totalCount:10,healthyCount:8,defectiveCount:2,defectiveSourceId:'LOCAL-STOCK'};
 for(let attempt=0;attempt<2;attempt++){const noKey=await f.apis.module.POST(new Request('http://local.invalid/api/module-records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}));assert.ok(!noKey.ok);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK'").get().q,12);}
 const key=crypto.randomUUID(),response=await f.post('module',payload,key);assert.equal(response.status,201,await response.clone().text());
 const saved=await response.json();
 const receipt=JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(saved.record.id).details_json).forcepsDefect;
 assert.equal(receipt.count,2);assert.equal(receipt.itemId,'LOCAL-STOCK');assert.equal(receipt.lot,'LOCAL-LOT');
 assert.equal(f.sql.prepare("SELECT quantity FROM inventory_movements WHERE id=?").get(receipt.movementId).quantity,-2);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_id=? AND action='forceps_defective'").get(saved.record.id).n,1);
 assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK'").get().q,10);
 const replay=await f.post('module',payload,key);assert.ok(replay.ok);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK'").get().q,10);
 const conflict=await f.post('module',{...payload,totalCount:11,healthyCount:9},key);assert.ok(!conflict.ok);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK'").get().q,10);
 const edit=await f.post('module',{...payload,action:'update',id:saved.record.id,expectedRevision:0,reason:'آزمون محافظ ویرایش'});assert.equal(edit.status,409,await edit.clone().text());
 assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK'").get().q,10);
 const wrongActivity=await f.post('module',{...payload,moduleName:'چسباندن لیبل'});assert.equal(wrongActivity.status,400);
 const wrongProduct=await f.post('module',{...payload,productName:'فورسپس سایز 23'});assert.ok(!wrongProduct.ok);
 f.sql.exec("UPDATE role_permissions SET can_record=0 WHERE id='LOCAL-WH'");
 const replayAfterRevocation=await f.post('module',payload,key);assert.ok(replayAfterRevocation.ok);const replayData=await replayAfterRevocation.json();assert.equal(replayData.record.consumption.sourceId,undefined);assert.deepEqual(replayData.record.consumption.allocations,[]);
 f.sql.exec("UPDATE role_permissions SET can_record=0 WHERE id='STAT-MODULE'");
 const denied=await f.post('module',payload);assert.equal(denied.status,403);
 const forbiddenSources=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?forcepsDefectiveSources='+encodeURIComponent('فورسپس سایز 18')));assert.equal(forbiddenSources.status,403);
 f.sql.exec("UPDATE role_permissions SET can_record=1 WHERE id='STAT-MODULE'");
 f.sql.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('usr-yazdan','module',1,0,0,0,'LOCAL')");
 const overrideDenied=await f.post('module',payload);assert.equal(overrideDenied.status,403);f.sql.exec("DELETE FROM user_permission_overrides WHERE user_id='usr-yazdan' AND view_id='module'");
 const missing=await f.post('module',{...payload,totalCount:30,healthyCount:10,defectiveCount:20});assert.ok(!missing.ok);
 assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK'").get().q,10);
 f.race(()=>f.sql.prepare("UPDATE inventory_items SET current_qty=1 WHERE id='LOCAL-STOCK'").run());
 const raced=await f.post('module',payload);assert.ok(!raced.ok);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK'").get().q,1);
 f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LOCAL-CAT23','PA-BF-23','فورسپس سایز 23','عدد');INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('LOCAL-STOCK23','LOCAL-ASM','LOCAL-CAT23','فورسپس سایز 23','عدد',4,'')");
 const sourcesResponse=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?forcepsDefectiveSources='+encodeURIComponent('فورسپس سایز 23')));assert.equal(sourcesResponse.status,200);const sources=(await sourcesResponse.json()).sources;assert.deepEqual(sources.map(s=>s.id),['LOCAL-STOCK23']);
 const size23=await f.post('module',{...payload,productName:'فورسپس سایز 23',defectiveSourceId:'LOCAL-STOCK23'});assert.equal(size23.status,201,await size23.clone().text());assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK23'").get().q,2);
 const operationalPayload={...payload,recordMode:'operational',productName:'فورسپس سایز 23',defectiveSourceId:'LOCAL-STOCK23',totalCount:10,healthyCount:9,defectiveCount:1};
 const operational=await f.post('module',operationalPayload);assert.equal(operational.status,201,await operational.clone().text());assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK23'").get().q,1);
 const visible=await f.apis.module.GET(new Request('http://local.invalid/api/module-records'));assert.equal(visible.status,200);const visibleJson=await visible.json();const visibleDefect=visibleJson.records.find(r=>r.id===saved.record.id);assert.deepEqual(JSON.parse(visibleDefect.operationDetails).forcepsDefect,{count:2});assert.deepEqual(visibleDefect.consumption.allocations,[]);
 const prepare=f.d1.prepare;let revokeModule=true;f.d1.prepare=query=>{if(revokeModule&&query.includes("SELECT json_object('user'")){revokeModule=false;f.sql.exec("UPDATE role_permissions SET can_record=0 WHERE id='STAT-MODULE'");}return prepare(query);};
 const moduleRevoked=await f.post('module',operationalPayload);assert.ok(!moduleRevoked.ok);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK23'").get().q,1);f.d1.prepare=prepare;f.sql.exec("UPDATE role_permissions SET can_record=1 WHERE id='STAT-MODULE'");
 f.race(()=>f.sql.prepare("UPDATE role_permissions SET can_record=0 WHERE id='STAT-MODULE'").run());
 const revoked=await f.post('module',operationalPayload);assert.ok(!revoked.ok);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK23'").get().q,1);f.sql.exec("UPDATE role_permissions SET can_record=1 WHERE id='STAT-MODULE'");
 f.race(()=>f.sql.prepare("UPDATE warehouses SET is_active=0 WHERE id='LOCAL-ASM'").run());
 const scopeRevoked=await f.post('module',operationalPayload);assert.ok(!scopeRevoked.ok);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id='LOCAL-STOCK23'").get().q,1);
});
test('Forceps 23 QC authorizes module recorders only and deducts once from the selected exact stock row',async t=>{
 const f=await fixture(t);
 const owner='usr-milad-zamani',role='ممیز جامع سامانه';
 const azizi={...f.state.user,permissions:[...f.state.user.permissions,{viewId:'warehouse',canView:1,canRecord:0},{viewId:'warehouse:out',canView:0,canRecord:0}]};
 const grants=[
  {viewId:'admin',canView:1,canRecord:0},
  {viewId:'admin:system-owner',canView:1,canRecord:0},
  {viewId:'factory-manager',canView:1,canRecord:0},
  {viewId:'module',canView:1,canRecord:1},
  {viewId:'warehouse',canView:1,canRecord:1},
  {viewId:'warehouse:out',canView:1,canRecord:1},
 ];
 f.sql.prepare('INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(owner,'local-qc-owner','آزمون مالک',role);
 for(const g of grants)f.sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record) VALUES(?,?,?,?,?) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=excluded.can_view,can_record=excluded.can_record').run('LOCAL-OWNER-'+g.viewId,role,g.viewId,g.canView,g.canRecord);
 f.state.user={id:owner,roleTitle:role,displayName:'آزمون مالک',permissions:grants,accessResolved:true};
 const actor=f.state.user;
 f.sql.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('LOCAL-ASM','WH-ASSEMBLY','انبار مونتاژ','OTHER'),('LOCAL-CLEAN','WH-CLEAN','کلین‌روم','OTHER');
 INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record) VALUES('LOCAL-AZIZI-ASM','LOCAL-ASM','usr-azizi',1,0);
 INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('LOCAL-F23','PA-BF-23','فورسپس سایز 23','عدد'),('LOCAL-F18','PA-BF-18','فورسپس سایز 18','عدد');
 INSERT INTO cleanroom_material_requests(id,request_no,production_order_id,order_code,product_name,bom_revision_id,bom_revision_no,cleanroom_warehouse_id,needed_date,requested_by_user_id,requested_by_name)
  VALUES('LOCAL-REQ','LOCAL-RECEIPT-231','','','فورسپس سایز 23','',0,'LOCAL-CLEAN','1405/08/04','OTHER','آزمون');
 INSERT INTO cleanroom_material_request_lines(id,request_id,bom_line_id,item_name,item_code,unit,requested_qty,delivered_qty)
  VALUES('LOCAL-LINE','LOCAL-REQ','','فورسپس سایز 23','PA-BF-23','عدد',4,4);
 INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES
 ('CRASM-LOCAL-LINE','LOCAL-ASM','LOCAL-F23','فورسپس سایز 23','عدد',4,''),
 ('LOCAL-ANOTHER23','LOCAL-ASM','LOCAL-F23','فورسپس سایز 23','عدد',4,''),
 ('LOCAL-WRONG-WAREHOUSE','LOCAL-CLEAN','LOCAL-F23','فورسپس سایز 23','عدد',50,''),
 ('LOCAL-WRONG-CODE','LOCAL-ASM','LOCAL-F18','فورسپس سایز 23','عدد',50,''),
 ('LOCAL-WRONG-UNIT','LOCAL-ASM','LOCAL-F23','فورسپس سایز 23','رول',50,'');`);
 const payload={...modulePayload(),recordMode:'operational',productName:'فورسپس سایز 23',moduleName:'کنترل کیفیت',needleType:'',totalCount:10,healthyCount:9,defectiveCount:1,defectiveSourceId:'CRASM-LOCAL-LINE'};
 const get=()=>f.apis.module.GET(new Request('http://local.invalid/api/module-records?'+new URLSearchParams({forcepsDefectiveSources:payload.productName})));
 const qty=id=>f.sql.prepare('SELECT current_qty q FROM inventory_items WHERE id=?').get(id).q;
 const movementCount=()=>f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE movement_type='production_consume'").get().n;
 const initialMovements=movementCount();
 const found=await get();
 assert.equal(found.status,200,await found.clone().text());
 assert.deepEqual((await found.json()).sources.map(({id,sourceReference,availableQty,lotNumber})=>({id,sourceReference,availableQty,lotNumber})).sort((a,b)=>a.id.localeCompare(b.id)),[
  {id:'CRASM-LOCAL-LINE',sourceReference:'LOCAL-RECEIPT-231',availableQty:4,lotNumber:''},
  {id:'LOCAL-ANOTHER23',sourceReference:'',availableQty:4,lotNumber:''},
 ]);
 f.state.user=azizi;
 const qcSources=await get();
 assert.equal(qcSources.status,200,await qcSources.clone().text());
 const {sources:aziziSources}=await qcSources.json();
 assert.deepEqual(aziziSources.map(x=>x.id).sort(),['CRASM-LOCAL-LINE','LOCAL-ANOTHER23']);
 assert.deepEqual(Object.keys(aziziSources[0]).sort(),['availableQty','id','itemName','lotNumber','sourceReference','unit']);
 assert.equal(azizi.permissions.find(x=>x.viewId==='warehouse:out').canRecord,0);
 f.state.user=null;
 assert.equal((await get()).status,401);
 assert.equal((await f.post('module',payload)).status,401);
 f.state.user={...azizi,permissions:azizi.permissions.map(p=>p.viewId==='module'?{...p,canRecord:0}:p)};
 assert.equal((await get()).status,403);
 assert.equal((await f.post('module',payload)).status,403);
 f.state.user=actor;
 f.race(()=>f.sql.prepare("UPDATE role_permissions SET can_record=0 WHERE role_title=? AND view_id='module'").run(role));
 assert.ok(!(await f.post('module',payload)).ok);
 assert.equal(qty(payload.defectiveSourceId),4);
 assert.equal(movementCount(),initialMovements);
 assert.equal((await get()).status,403);
 f.sql.prepare("UPDATE role_permissions SET can_record=1 WHERE role_title=? AND view_id='module'").run(role);
 f.race(()=>f.sql.prepare('UPDATE inventory_items SET current_qty=0 WHERE id=?').run(payload.defectiveSourceId));
 assert.ok(!(await f.post('module',payload)).ok);
 assert.equal(qty(payload.defectiveSourceId),0);
 assert.equal(movementCount(),initialMovements);
 f.sql.prepare('UPDATE inventory_items SET current_qty=4 WHERE id=?').run(payload.defectiveSourceId);
 f.state.user=azizi;
 const wrongSource=await f.post('module',{...payload,defectiveSourceId:'LOCAL-WRONG-WAREHOUSE'});
 assert.ok(!wrongSource.ok);
 assert.equal(qty('LOCAL-WRONG-WAREHOUSE'),50);
 assert.equal(movementCount(),initialMovements);
 const idempotencyKey=crypto.randomUUID();
 const saved=await f.post('module',payload,idempotencyKey);
 assert.equal(saved.status,201,await saved.clone().text());
 const {record}=await saved.json();
 assert.equal(qty(payload.defectiveSourceId),3);
 assert.equal(qty('LOCAL-ANOTHER23'),4);
 assert.equal(movementCount(),initialMovements+1);
 const receipt=JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(record.id).details_json).forcepsDefect;
 assert.equal(receipt.itemId,payload.defectiveSourceId);
 assert.equal(receipt.lot,'');
 assert.equal(receipt.count,1);
 const replay=await f.post('module',payload,idempotencyKey);
 assert.equal(replay.status,200);
 assert.equal((await replay.json()).record.id,record.id);
 assert.equal(qty(payload.defectiveSourceId),3);
 assert.equal(movementCount(),initialMovements+1);
 assert.equal(f.sql.prepare("SELECT can_record FROM warehouse_user_access WHERE id='LOCAL-AZIZI-ASM'").get().can_record,0);
});
test('Forceps label and QC are separate statistics-only activities with no inventory movements',async t=>{
 const f=await fixture(t);
 f.sql.exec(readFileSync(new URL('drizzle/0098_optional_production_consumption.sql',root),'utf8'));
 f.state.user={...f.state.user,id:'usr-yazdan'};
 const options=async(productName,mode='statistics_only')=>{
  const response=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?'+new URLSearchParams({optionsFor:productName,recordMode:mode})));
  assert.equal(response.status,200,await response.clone().text());return (await response.json()).routes;
 };
 const before=f.snapshot(),handle=f.products.find(p=>p.code==='HPB-L');
 assert.deepEqual((await options(handle.name)).map(route=>route.label),['بسته‌بندی','کنترل کیفیت بسته‌بندی','چک محصول','چسباندن لیبل']);
 f.state.user={...f.state.user,id:'usr-milad-zamani'};
 assert.deepEqual((await options(handle.name)).map(route=>route.label),['بسته‌بندی']);
 assert.equal((await f.post('module',{...modulePayload(),productName:handle.name,moduleName:'کنترل کیفیت بسته‌بندی',needleType:'',inventoryPolicy:'if_available'})).status,403);
 f.state.user={...f.state.user,id:'usr-yazdan'};
 for(const code of ['PA-BF-18','PA-BF-23'])for(const label of ['چسباندن لیبل','کنترل کیفیت']){
  const product=f.products.find(p=>p.code===code);
  assert.ok((await options(product.name)).some(route=>route.label===label&&route.parts.length===0));
  assert.ok((await options(product.name,'operational')).some(route=>route.label===label&&route.operationalInformationOnly));
  const payload={...modulePayload(),productName:product.name,moduleName:label,needleType:'',inventoryPolicy:'if_available'};
  const preview=await f.post('module',{...payload,action:'preview-inventory'});assert.equal(preview.status,200,await preview.clone().text());
  assert.deepEqual((await preview.json()).preview.inputs,[]);
  const operational=await f.post('module',{...payload,recordMode:'operational',inventoryPolicy:undefined});assert.equal(operational.status,201,await operational.clone().text());
  const key=crypto.randomUUID(),created=await f.post('module',payload,key);assert.equal(created.status,201,await created.clone().text());
  const record=(await created.json()).record;
  if(code==='PA-BF-23'&&label==='کنترل کیفیت')await assertModuleReportPersonnelPrivacy(f,record.id);
  assert.equal(record.actual_minutes,60);assert.equal(record.operator_user_id,'PERSON-STAT-CI');
  assert.equal(record.consumption.status,'not_required');assert.deepEqual(record.consumption.allocations,[]);
  const replay=await f.post('module',payload,key);assert.equal(replay.status,200);
  assert.equal((await replay.json()).record.id,record.id);
  const revised=await f.post('module',{...payload,action:'update',id:record.id,expectedRevision:0,reason:'اصلاح آمار لیبل',totalCount:3,healthyCount:3});
  assert.equal(revised.status,200,await revised.clone().text());
  const forged=await f.post('module',{...payload,actualConsumptionSource:'FORGED'});assert.equal(forged.status,400,await forged.clone().text());
  f.state.user={...f.state.user,id:'usr-milad-zamani'};
  assert.deepEqual((await options(product.name)).map(route=>route.label),['بسته‌بندی']);
  assert.equal((await f.post('module',payload)).status,403);
  f.state.user={...f.state.user,id:'usr-azizi'};
  assert.equal((await f.post('module',payload)).status,403);
  f.state.user={...f.state.user,id:'usr-yazdan'};
 }
 assert.deepEqual(f.snapshot(),before);
});
test('Handle product check and packaging scrap are separate observations without stock movements',async t=>{
 const f=await fixture(t);
 f.sql.exec(readFileSync(new URL('drizzle/0098_optional_production_consumption.sql',root),'utf8'));
 const handle=f.products.find(product=>product.code==='HPB-L');
 const before=f.snapshot();
 const entry={...modulePayload(),productName:handle.name,needleType:''};
 const wasteRows=[{part:'تایوک',count:2,reason:'پارگی',detail:''},{part:'بلیستر',count:1,reason:'شکستگی',detail:''}];
 for(const [actor,mode] of [['usr-azizi','operational'],['usr-yazdan','statistics_only']]){
  f.state.user={...f.state.user,id:actor};
  const options=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?'+new URLSearchParams({optionsFor:handle.name,recordMode:mode})));
  const routes=(await options.json()).routes;
  assert.ok(routes.some(route=>route.label==='چک محصول'));
  assert.ok(routes.some(route=>route.label==='کنترل کیفیت بسته‌بندی'));
  assert.deepEqual(routes.find(route=>route.label==='بسته‌بندی').wasteParts,wasteRows.map(row=>row.part));
  const payload={...entry,recordMode:mode,inventoryPolicy:mode==='statistics_only'?'if_available':undefined};
  const checked=await f.post('module',{...payload,moduleName:'چک محصول'});
  assert.equal(checked.status,201,await checked.clone().text());
  const checkWithPackagingWaste=await f.post('module',{...payload,moduleName:'چک محصول',wasteRows});
  assert.equal(checkWithPackagingWaste.status,400,await checkWithPackagingWaste.clone().text());
  const created=await f.post('module',{...payload,moduleName:'بسته‌بندی',wasteRows});
  assert.equal(created.status,201,await created.clone().text());
  const {record}=await created.json();
  assert.equal(record.scrap_count,3);
  const update=await f.post('module',{...payload,action:'update',id:record.id,expectedRevision:0,reason:'اصلاح شمارش ضایعات',moduleName:'بسته‌بندی',wasteRows:[{...wasteRows[0],count:1}]});
  assert.equal(update.status,200,await update.clone().text());
  assert.equal(f.sql.prepare('SELECT scrap_count FROM module_records WHERE id=?').get(record.id).scrap_count,1);
 }
 assert.deepEqual(f.snapshot(),before);
});

test('assembly packaging stages expose one equivalent label-attachment observation',async t=>{
 const f=await fixture(t);
 f.sql.exec("INSERT OR IGNORE INTO products(id,code,name) VALUES('LOCAL-TEST-TROCAR','BPD-10','تروکار 10 دوقلو')");
 f.state.user={...f.state.user,id:'usr-azizi'};
 const before=f.snapshot();
 const productName='تروکار 10 دوقلو';
 const options=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?'+new URLSearchParams({optionsFor:productName})));
 const routes=(await options.json()).routes.filter(route=>route.title==='چسباندن لیبل');
 assert.deepEqual(routes.map(route=>[route.label,route.group,route.observationOnly]),[['نصب لیبل محصول','packaging',true]]);
 const result=await f.post('module',{...modulePayload(),productName,moduleName:routes[0].label,recordMode:'operational',needleType:''});
 assert.equal(result.status,201,await result.clone().text());
 const {record}=await result.json();
 assert.equal(record.module_name,'نصب لیبل محصول');
 assert.deepEqual(f.snapshot(),before);
});

test('Azizi can only create operational modules, preserves daily statistics and edits prior statistics without movement',async t=>{
 const f=await fixture(t),payload=modulePayload();
 f.sql.exec("INSERT OR IGNORE INTO products(id,code,name) VALUES('LOCAL-PRODUCT-TROCAR','LOCAL-TROCAR-10','تروکار 10')");
 const before=f.snapshot();
 for(const action of [undefined,'create','preview-inventory']){
  const denied=await f.post('module',{...payload,action});assert.equal(denied.status,403,await denied.clone().text());
 }
 const options=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?optionsFor='+encodeURIComponent(payload.productName)+'&recordMode=statistics_only'));
 assert.equal(options.status,200);
 assert.ok((await options.json()).routes.some(route=>route.label==='تمیزکاری'));
 for(const invalid of [{productName:'فورسپس سایز 18',moduleName:'بسته بندی',needleType:''},{activityType:' production ',productName:'فورسپس سایز 18',moduleName:'بسته بندی',needleType:''},{productName:'تروکار 5',moduleName:'پرس ولو یک‌تکه',needleType:''}]){
  const denied=await f.post('module',{...payload,recordMode:'operational',...invalid});assert.equal(denied.status,422,await denied.clone().text());
 }
 assert.equal(f.sql.prepare('SELECT count(*) n FROM module_records').get().n,0);
 const dailySaved=await f.post('workflow',daily(f.products[0]));assert.equal(dailySaved.status,201,await dailySaved.clone().text());
 const historical={...payload,moduleName:'تمیزکاری',needleType:''};
 f.state.user={...f.state.user,id:'usr-yazdan'};
 const old=await f.post('module',historical);assert.equal(old.status,201,await old.clone().text());const id=(await old.json()).record.id;
 f.state.user={...f.state.user,id:'usr-azizi'};
 const edited=await f.post('module',{...historical,action:'update',id,expectedRevision:0,reason:'اصلاح سابقه آماری',notes:'یادداشت اصلاح شد'});
 assert.equal(edited.status,200,await edited.clone().text());assert.equal(f.sql.prepare('SELECT record_mode FROM module_records WHERE id=?').get(id).record_mode,'statistics_only');
 assert.deepEqual(f.snapshot(),before);
});
test('current rule: Azizi cannot create statistics-only modules and a direct-consumption definition on an operational request is refused without writes',async t=>{
 const f=await fixture(t),payload=modulePayload(),before=f.snapshot();
 // usr-azizi is operational-only: every statistics-only create/preview is denied.
 for(const action of [undefined,'create','preview-inventory']){const denied=await f.post('module',{...payload,action});assert.equal(denied.status,403,await denied.clone().text());}
 // A direct-consumption (definitionRevisionId) payload must use the matching record mode; the operational route rejects the mismatch.
 const mismatch=await f.post('module',{...payload,recordMode:'operational',definitionRevisionId:'assembly-owner-14050814-v1'});
 assert.equal(mismatch.status,422,await mismatch.clone().text());assert.equal((await mismatch.json()).code,'MODULE_RECORD_MODE_REQUIRED');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM module_records').get().n,0);assert.deepEqual(f.snapshot(),before);
});
test('operational lock QC references a healthy fire of the same stapler with no material movement',async t=>{
 const f=await fixture(t),base={...modulePayload(),recordMode:'operational',needleType:''};
 const options=async()=>{const r=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?'+new URLSearchParams({optionsFor:base.productName})));assert.equal(r.status,200,await r.clone().text());return r.json();};
 assert.ok((await options()).routes.some(r=>r.label==='QC قفل'&&r.operationalInformationOnly));
 const lock={...base,moduleName:'QC قفل'},fire={...base,moduleName:'QC فایر'};
 assert.equal((await f.post('module',lock)).status,422);
 const source=await f.post('module',fire);assert.equal(source.status,201,await source.clone().text());const id=(await source.json()).record.id;
 const before=f.snapshot();assert.deepEqual((await options()).fireQcSources.map(s=>s.id),[id]);
 const unrelated=await f.post('module',{...base,moduleName:'رکورد مرحله ۱'});assert.equal(unrelated.status,201,await unrelated.clone().text());const wrong=(await unrelated.json()).record.id;
 for(const invalid of [{fireQcRecordId:'NO-SOURCE'},{fireQcRecordId:wrong},{fireQcRecordId:id,totalCount:3,healthyCount:3},{fireQcRecordId:id,workDate:'1405/07/29'}]){
  const r=await f.post('module',{...lock,...invalid});assert.equal(r.status,422,await r.clone().text());
 }
 const key=crypto.randomUUID(),payload={...lock,fireQcRecordId:id};const saved=await f.post('module',payload,key);assert.equal(saved.status,201,await saved.clone().text());
 const lockId=(await saved.json()).record.id,detail=JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(lockId).details_json);
 assert.equal(detail.fireQcReference.recordId,id);assert.equal(detail.fireQcReference.healthyCount,2);
 const strictId='STRICT-FIRE-TEST';
 f.sql.exec(readFileSync(new URL('drizzle/0123_assembly_module_definitions.sql',root),'utf8'));
 f.sql.prepare(`INSERT INTO module_records(id,work_date,operator_name,module_name,product_name,work_order,total_count,healthy_count,start_time,end_time,actual_minutes,record_mode)
  VALUES(?,?,'آزمون','QC فایر',?,'',2,2,'08:00','09:00',60,'statistics_only')`).run(strictId,base.workDate,base.productName);
 const receipt=(revision,status)=>f.sql.prepare('INSERT INTO assembly_module_receipts(id,record_id,revision_no,definition_revision_id,definition_json,receipt_json) VALUES(?,?,?,?,?,?)')
  .run('FIRE-TEST-'+revision,strictId,revision,'v-test',JSON.stringify({name:'ماژول فایر',kind:'qc',family:'stapler'}),JSON.stringify({productName:base.productName,healthyCount:2,status}));
 receipt(1,undefined);assert.ok((await options()).fireQcSources.some(row=>row.id===strictId));
 f.race(()=>receipt(2,'cancelled'));const stale=await f.post('module',{...lock,fireQcRecordId:strictId},crypto.randomUUID());
 assert.equal(stale.status,409,await stale.clone().text());assert.ok(!(await options()).fireQcSources.some(row=>row.id===strictId));
 const excessive=await f.post('module',{...lock,action:'update',id:lockId,expectedRevision:0,totalCount:3,healthyCount:3,reason:'اصلاح تعداد آزمون'});assert.equal(excessive.status,422,await excessive.clone().text());
 const reduced=await f.post('module',{...fire,action:'update',id,expectedRevision:0,totalCount:1,healthyCount:1,reason:'اصلاح نتیجه قبلی'});assert.equal(reduced.status,409,await reduced.clone().text());
 const replay=await f.post('module',payload,key);assert.equal((await replay.json()).replayed,true);
 assert.deepEqual(f.snapshot(),before);
});

test('Azizi operational form offers valve press and approved print as no-stock observations',async t=>{
 const f=await fixture(t);
 for(const size of [5,10,12])f.sql.prepare('INSERT OR IGNORE INTO products(id,code,name) VALUES(?,?,?)').run('LOCAL-TROCAR-'+size,'LOCAL-TROCAR-'+size,'تروکار '+size+' سینگل');
 for(const code of ['ET014','ET050','ET015','ET028','ET043','ET045','ES024','ES017'])f.sql.prepare("INSERT OR IGNORE INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,'عدد')").run('LOCAL-'+code,code,'قطعه '+code);
 const options=async productName=>{
  const r=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?'+new URLSearchParams({optionsFor:productName})));
  assert.equal(r.status,200,await r.clone().text());return (await r.json()).routes;
 };
 const before=f.snapshot(),presses=['پرس ولو یک‌تکه','پرس ولو چهارتکه'];
 const observe=async(productName,moduleName,printedPart)=>{
  const payload={...modulePayload(),recordMode:'operational',productName,moduleName,needleType:'',printedPart};
  const preview=await f.post('module',{...payload,action:'preview-inventory'});assert.equal(preview.status,200,await preview.clone().text());assert.deepEqual((await preview.json()).preview.inputs,[]);
  const key=crypto.randomUUID(),r=await f.post('module',payload,key);assert.equal(r.status,201,await r.clone().text());
  const record=(await r.json()).record;
  assert.equal(record.record_mode,'operational');assert.equal(record.actual_minutes,60);
  assert.equal((await f.post('module',payload,key)).status,200);
  const edit=await f.post('module',{...payload,action:'update',id:record.id,expectedRevision:0,reason:'اصلاح آمار مشاهده',totalCount:3,healthyCount:3});
  assert.equal(edit.status,200,await edit.clone().text());
  const relink=await f.post('module',{...payload,action:'update',id:record.id,expectedRevision:1,reason:'تغییر هویت فعالیت آزمایشی',moduleName:'تمیزکاری'});
  assert.ok([400,409].includes(relink.status),await relink.clone().text());
  assert.equal((await f.post('module',{...payload,workOrder:'FORGED'})).status,400);
  if(printedPart){
   const wrongCode=productName==='تروکار 5'?'ET050':'ET014';
   const wrong=await f.post('module',{...payload,action:'update',id:record.id,expectedRevision:1,reason:'تلاش ثبت قطعه سایز دیگر',totalCount:4,healthyCount:4,printedPart:{code:wrongCode}});
   assert.equal(wrong.status,400,await wrong.clone().text());
   assert.equal(JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(record.id).details_json).printedPart.code,printedPart.code);
  }
 };
 for(const size of [10,12])for(const stage of presses){
  const productName='تروکار '+size;
  assert.ok((await options(productName)).some(route=>route.label===stage&&route.operationalInformationOnly));
  await observe(productName,stage);
 }
 assert.ok(!(await options('تروکار 5')).some(route=>presses.includes(route.label)));
 for(const [productName,codes] of [['تروکار 5',['ET014','ET028']],['تروکار 10',['ET050','ET043']],['تروکار 12',['ET015','ET045']],['استپلر 60P',['ES024','ES017']]]){
  const print=(await options(productName)).find(route=>route.label==='چاپ قطعات');
  assert.deepEqual(print.printingParts.map(part=>part.code).sort(),codes.sort());
  await observe(productName,'چاپ قطعات',{code:codes[0]});
  for(const printedPart of [undefined,{code:'FORGED'},{code:codes.includes('ET014')?'ET050':'ET014'}]){
   const r=await f.post('module',{...modulePayload(),recordMode:'operational',productName,moduleName:'چاپ قطعات',needleType:'',printedPart});
   assert.equal(r.status,400,await r.clone().text());
  }
 }
 const parityProducts=['تروکار 10','تروکار 12','فورسپس سایز 18'];
 const azizi=f.state.user,expected=await Promise.all(parityProducts.map(options));
 for(const id of ['usr-yazdan','usr-milad-zamani']){
  f.state.user={...azizi,id};
  assert.deepEqual(await Promise.all(parityProducts.map(options)),expected);
  await observe('تروکار 10','چاپ قطعات',{code:'ET043'});
  await observe('فورسپس سایز 18','کنترل کیفیت');
 }
 f.state.user={...azizi,id:'usr-viewer',permissions:azizi.permissions.map(row=>({...row,canRecord:0,canEdit:0}))};
 assert.ok((await options('تروکار 10')).some(route=>route.label==='چاپ قطعات'));
 const viewer=await f.post('module',{...modulePayload(),recordMode:'operational',productName:'تروکار 10',moduleName:'چاپ قطعات',printedPart:{code:'ET043'}});
 assert.equal(viewer.status,403);
 assert.equal((await f.post('module',{action:'update',id:'OUT-OF-SCOPE'})).status,403);
 assert.deepEqual(f.snapshot(),before);
});
test('Azizi operational route records material, output and work time while informational and support stay non-material',async t=>{
 const f=await fixture(t),payload={...modulePayload(),recordMode:'operational'};
 f.sql.exec("INSERT OR IGNORE INTO warehouses(id,code,name) VALUES('LOCAL-AM','WH-ASSEMBLY','مونتاژ آزمون'),('LOCAL-FP','WH-FP','محصول آزمون')");
 const assembly=f.sql.prepare("SELECT id FROM warehouses WHERE code='WH-ASSEMBLY'").get().id;
 for(const [index,name] of ['ربات پوشر','منگنه استپلر سایز 3','منگنه استپلر سایز 3.5','منگنه استپلر سایز 4'].entries()){
  const code=index===0?'WIP-STP-PUSHER':'LOCAL-RAW-'+index;
  f.sql.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,\'عدد\')').run('LOCAL-CAT-'+index,code,name);
  f.sql.prepare('INSERT INTO inventory_items(id,warehouse_id,item_name,catalog_item_id,unit,current_qty) VALUES(?,?,?,?,\'عدد\',100)').run('LOCAL-STOCK-'+index,assembly,name,'LOCAL-CAT-'+index);
 }
 const record=await f.post('module',payload);assert.equal(record.status,201,await record.clone().text());const {id,record_mode,actual_minutes}= (await record.json()).record;
 assert.equal(record_mode,'operational');assert.equal(actual_minutes,60);
 const movement=f.sql.prepare('SELECT movement_type kind,quantity FROM inventory_movements WHERE reference_no=?').all(id);
 assert.deepEqual(movement.filter(m=>m.kind==='production_consume').map(m=>m.quantity).sort((a,b)=>a-b),[-60,-60,-60,-2]);
 assert.deepEqual(movement.filter(m=>m.kind==='production_output').map(m=>m.quantity),[2]);
 const after=f.snapshot();
 for(const variant of [{moduleName:'تمیزکاری',needleType:''},{activityType:'support',activityName:'سایر',productName:'',moduleName:'',totalCount:0,healthyCount:0,needleType:''}]){
  const response=await f.post('module',{...payload,...variant});assert.equal(response.status,201,await response.clone().text());assert.equal((await response.json()).record.actual_minutes,60);
 }
 assert.deepEqual(f.snapshot(),after);
});
test('cancellation fences a concurrent date edit of the kept statistics record',async t=>{const f=await fixture(t),payload=daily(f.products[0]),a=await(await f.post('workflow',payload)).json(),b=await(await f.post('workflow',payload)).json();f.race(()=>f.sql.prepare("UPDATE workflow_records SET work_date='1405/08/03' WHERE id=?").run(b.record.id));const r=await f.post('workflow',{action:'cancel-duplicate',id:a.record.id,duplicateOfId:b.record.id,expectedRevision:0,reason:'ابطال تکراری آزمایشی'});assert.equal(r.status,409,await r.clone().text());assert.equal(f.sql.prepare('SELECT result FROM workflow_records WHERE id=?').get(a.record.id).result,'statistics_recorded');});
