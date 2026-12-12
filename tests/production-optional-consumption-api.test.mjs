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

import {importAssemblyFlow} from '../app/lib/assembly-flow.mjs';
import {supportActivities,supportWorkRequired,disassemblyActivity} from '../app/lib/production-activity.mjs';

import {seedLegacyModule} from './fixtures/assembly-module-legacy-record.mjs';

import {buildFlowReport} from '../app/lib/flow-report.mjs';
import {readFlowSnapshot} from '../app/lib/flow-report-data.mjs';
const root=new URL('../',import.meta.url),source=new URL('output/liara-migration/release-0.22.71-offinstance-1792990285238/restored/erp.sqlite',root);
const realCloneAvailable=!process.env.BPA_STATS_PORTABLE_FIXTURE&&existsSync(source);

const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const compile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'bpa-statistics-')),path=join(dir,'copy.sqlite');if(realCloneAvailable)copyFileSync(source,path);const sql=new DatabaseSync(path);
 t.after(()=>{sql.close();rmSync(dir,{recursive:true,force:true});});
 if(!realCloneAvailable){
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
 sql.exec(readFileSync(new URL('drizzle/0098_optional_production_consumption.sql',root),'utf8'));
 // Older migration-only fixtures predate two runtime-added columns. Historical
 // rows are seeded directly now, so install that explicit historical shape here.
 for(const [name,defaultValue] of [['activity_type','production'],['activity_name','']])if(!sql.prepare('PRAGMA table_info(module_records)').all().some(c=>c.name===name))sql.exec(`ALTER TABLE module_records ADD COLUMN ${name} TEXT NOT NULL DEFAULT '${defaultValue}'`);
 let commitHook;
 const d1={prepare(query){let args=[];return{query,bind(...v){args=v;return this;},async all(){return{results:sql.prepare(query).all(...args)};},async first(){return sql.prepare(query).get(...args)||null;},async run(){const st=sql.prepare(query);return st.columns().length?{results:st.all(...args)}:{meta:{changes:st.run(...args).changes}};}};},async batch(ss){if(commitHook&&ss.some(s=>s.query.includes('INSERT INTO operation_requests'))){const hook=commitHook;commitHook=null;hook();}sql.exec('SAVEPOINT statistics_test');try{const r=[];for(const s of ss)r.push(await s.run());sql.exec('RELEASE statistics_test');return r;}catch(e){sql.exec('ROLLBACK TO statistics_test; RELEASE statistics_test');throw e;}}};
 const user=sql.prepare("SELECT id,display_name AS displayName,role_title AS roleTitle FROM factory_users WHERE id='usr-azizi' AND is_active=1").get();user.permissions=sql.prepare('SELECT view_id AS viewId,can_view AS canView,can_record AS canRecord,can_edit AS canEdit,can_approve AS canApprove FROM role_permissions WHERE role_title=?').all(user.roleTitle);
 const state={d1,user};globalThis.__statisticsApiTest=state;
 const auth=data(`import {permissionAllows} from ${JSON.stringify(new URL('app/lib/access-policy.mjs',root).href)};export const requireSessionUser=async()=>globalThis.__statisticsApiTest.user;export const hasRolePermission=async(u,v,a='view')=>permissionAllows(u,v,a);export const requireRolePermission=async(u,v,a='view')=>{if(!u.permissions.some(p=>p.viewId===v&&p['can'+a[0].toUpperCase()+a.slice(1)]))throw Error('ROLE_PERMISSION_DENIED');};export const isProductionManager=u=>u.id==='usr-milad-zamani';export const roleAllowsWorkflow=(u,f)=>f==='production';`);
 const apis={};for(const kind of ['module','workflow']){const file=new URL('app/api/'+kind+'-records/route.ts',root);let code=readFileSync(file,'utf8').replaceAll('"../../../db"',JSON.stringify(data('export const getD1=()=>globalThis.__statisticsApiTest.d1;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(data('export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';export const getRuntimeD1=()=>globalThis.__statisticsApiTest.d1;'))).replaceAll('"../../../db/auth"',JSON.stringify(auth)).replaceAll('"cloudflare:workers"',JSON.stringify(data('export const env={};'))).replaceAll('"../../data/factory-source-data"',JSON.stringify(data(compile(readFileSync(new URL('app/data/factory-source-data.ts',root),'utf8'))))).replace(/["'](\.\.\/\.\.\/lib\/[^"']+\.mjs)["']/g,(_,p)=>JSON.stringify(new URL(p,file).href));apis[kind]=await import(data(compile(code)));}
 const post=(kind,payload,key=crypto.randomUUID())=>apis[kind].POST(new Request('http://local.invalid/api/'+kind+'-records',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)}));
 const products=sql.prepare('SELECT id,code,name,variant FROM products WHERE is_active=1 ORDER BY code').all();
 const tables=['products','bom_revisions','bom_lines','inventory_catalog','inventory_items','inventory_movements','quality_releases','qc_inspections','production_orders','production_plans','assembly_consumptions','assembly_ready_allocations','workflow_module_outputs','stock_reservations','production_stock_allocations','assembly_record_routes','production_supply_revision','module_inventory_guards'];
 const snapshot=()=>Object.fromEntries(tables.map(table=>[table,createHash('sha256').update(JSON.stringify(sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())).digest('hex')]));
 return{sql,d1,state,post,seedLegacy:(payload,key)=>seedLegacyModule({db:d1,user:state.user,payload,key}),products,snapshot,apis,race:hook=>{commitHook=hook;}};
}
const daily=p=>({recordMode:'statistics_only',formType:'production',productId:p.id,workDate:'1405/08/04',totalCount:2,acceptedCount:2,repairedCount:0,scrapCount:0,rejectedCount:0,outputLotNumber:'LOCAL-ONLY-STAT',counter:'12',productionConditions:'آزمون محلی'});

const modulePayload=()=>({recordMode:'statistics_only',inventoryPolicy:'if_available',activityType:'production',productName:'استپلر 60P',moduleName:'ربات سوزن',needleType:'final',operatorPersonnelId:'PERSON-STAT-CI',operatorName:'آزمون محلی',workDate:'1405/08/04',shift:'1',totalCount:2,healthyCount:2,repairedCount:0,repairPendingCount:0,washingCount:0,returnedCount:0,downtimeMinutes:0,startTime:'08:00',endTime:'09:00',wasteRows:[],previousModuleReturnDetails:[],helpers:[],workOrder:''});
test('stapler dismantling is a support activity without inventory effects or mandatory size',async t=>{
 const f=await fixture(t);
 f.state.user={...f.state.user,id:'usr-yazdan'};
 const before=f.snapshot(),activityName='دمونتاژ استپلر';
 const payload={recordMode:'statistics_only',inventoryPolicy:'if_available',activityType:'support',activityName,operatorPersonnelId:'PERSON-STAT-CI',operatorName:'آزمون محلی',workDate:'1405/08/04',shift:'1',startTime:'08:00',endTime:'09:00'};
 const key=crypto.randomUUID(),response=await f.post('module',payload,key);
 assert.equal(response.status,201,await response.clone().text());
 const {record}=await response.json();
 await assertModuleReportPersonnelPrivacy(f,record.id);
 assert.equal(record.consumption.status,'not_required');
 assert.deepEqual(f.snapshot(),before);
 const saved=f.sql.prepare('SELECT activity_type,activity_name,product_name,total_count FROM module_records WHERE id=?').get(record.id);
 assert.deepEqual({...saved},{activity_type:'support',activity_name:activityName,product_name:'',total_count:0});
 const replay=await f.post('module',payload,key);
 assert.equal(replay.status,200,await replay.clone().text());
 assert.equal((await replay.json()).record.id,record.id);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM module_records WHERE activity_name=?').get(activityName).n,1);
 assert.deepEqual(f.snapshot(),before);
 assert.ok(supportActivities.includes(activityName));
 assert.equal(supportWorkRequired(activityName),false);
 assert.equal(disassemblyActivity(activityName),false);
});
test('workflow API opt-in and explicit historical module fixture preserve optional receipts; pure workflow remains null',async t=>{const f=await fixture(t);const product=f.products.find(p=>p.code==='STP-60P');assert.ok(product);let r=await f.post('workflow',{...daily(product),inventoryPolicy:'if_available'});assert.equal(r.status,201,await r.clone().text());assert.equal((await r.json()).record.consumption?.reason,'source_not_selected');r=await f.seedLegacy(modulePayload());assert.equal(r.status,201,await r.clone().text());assert.ok(['applied','skipped'].includes((await r.json()).record.consumption?.status));r=await f.post('workflow',daily(product));assert.equal((await r.json()).record.consumption,null);});
test('API rejects policy on operational payload and unknown policy',async t=>{const f=await fixture(t);for(const patch of [{inventoryPolicy:'always'},{recordMode:'operational',inventoryPolicy:'if_available'}]){const r=await f.post('workflow',{...daily(f.products[0]),...patch});assert.equal(r.status,400,await r.clone().text());}});

async function seedAvailable(f,{indicatorPacking=false}={}){
 if(!realCloneAvailable){
  f.sql.exec("INSERT INTO warehouses(id,code,name) VALUES('A','WH-ASSEMBLY','مونتاژ');INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('P','PART','قطعه نمونه','عدد')");
  const recipes=[{family:'stapler',parent:'ربات سوزن',component:'قطعه نمونه',quantity:2,sourceRow:2},{family:'stapler',parent:'بسته بندی',component:'ربات سوزن',quantity:1,sourceRow:3}];
  const codeMap={'stapler:قطعه نمونه':'PART'};
  if(indicatorPacking){
   f.sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES
    ('PACK-OLD','EO864','اندیکاتور غیرچسب دار طرح جدید','بسته'),('PACK-NEW','EO863','اندیکاتور چسب دار طرح جدید','عدد');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty)
    VALUES('PACK-NEW-AM','A','PACK-NEW','اندیکاتور چسب دار طرح جدید','عدد',20)`);
   recipes.push({family:'stapler',parent:'بسته بندی',component:'اندیکاتور',quantity:1,sourceRow:46});
   codeMap['stapler:اندیکاتور']='EO864';
  }
  await importAssemblyFlow(f.d1,{cutoff:'1405/07/29',reason:'مسیر نمونه صرفاً برای CI',rows:[{family:'stapler',name:'قطعه نمونه',quantity:100}],recipes,codeMap},{id:'usr-milad-zamani',displayName:'LOCAL'});
 }
 else f.sql.exec("UPDATE inventory_items SET current_qty=MAX(current_qty,100) WHERE warehouse_id IN(SELECT id FROM warehouses WHERE code='WH-ASSEMBLY') AND catalog_item_id IN(SELECT e.catalog_id FROM assembly_flow_inputs i JOIN assembly_flow_entities e ON e.version_id=i.version_id AND e.entity_key=i.component_key WHERE i.parent_key='stapler:ربات سوزن')");
}
test('current API replays and edits historical applied module exactly once, including lost response',async t=>{const f=await fixture(t);await seedAvailable(f);const payload=modulePayload(),key=crypto.randomUUID(),r=await f.seedLegacy(payload,key);assert.equal(r.status,201,await r.clone().text());const b=await r.json();assert.equal(b.record.consumption.status,'applied');const initial=f.sql.prepare('SELECT SUM(quantity) q FROM inventory_movements WHERE reference_no=?').get(b.record.id).q;const replay=await f.post('module',payload,key);assert.equal((await replay.json()).record.id,b.record.id);assert.equal(f.sql.prepare('SELECT SUM(quantity) q FROM inventory_movements WHERE reference_no=?').get(b.record.id).q,initial);let edit=await f.post('module',{...payload,action:'update',id:b.record.id,expectedRevision:0,reason:'اصلاح تعداد آزمایشی',totalCount:3,healthyCount:3});assert.equal(edit.status,200,await edit.clone().text());let receipt=f.sql.prepare('SELECT * FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1').get(b.record.id);assert.equal(receipt.status,'applied');assert.equal(receipt.revision,3);const original=f.d1.batch.bind(f.d1);let once=true;f.d1.batch=async ss=>{const result=await original(ss);if(once&&ss.some(s=>s.query.includes('INSERT INTO operation_requests'))){once=false;throw Error('LOST APPLIED REPLY');}return result;};const lost=await f.post('module',{...payload,action:'update',id:b.record.id,expectedRevision:1,reason:'اصلاح با پاسخ گم‌شده',totalCount:4,healthyCount:4});assert.equal(lost.headers.get('Idempotency-Status'),'replayed');assert.equal(lost.status,200,await lost.clone().text());assert.equal((await lost.json()).id,b.record.id);assert.equal(f.sql.prepare('SELECT status FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1').get(b.record.id).status,'applied');f.d1.batch=original;f.race(()=>{throw Error('UNKNOWN BEFORE COMMIT');});const count=f.sql.prepare('SELECT COUNT(*) n FROM production_consumption_receipts').get().n,bad=await f.post('module',{...payload,action:'update',id:b.record.id,expectedRevision:2,reason:'اصلاح با خطای پیش از ثبت',totalCount:5,healthyCount:5});assert.equal(bad.status,500);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_consumption_receipts').get().n,count);});
test('legacy optional helper persists truthful skipped receipt on concurrent shortage',async t=>{const f=await fixture(t);await seedAvailable(f);f.race(()=>f.sql.exec("UPDATE inventory_items SET current_qty=0 WHERE warehouse_id IN(SELECT id FROM warehouses WHERE code='WH-ASSEMBLY')"));const r=await f.seedLegacy(modulePayload());assert.equal(r.status,201,await r.clone().text());const b=await r.json();assert.equal(b.record.consumption.status,'skipped');assert.equal(b.record.consumption.reason,'concurrent_state_changed');assert.match(b.record.consumption.message,/هم‌زمان/);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements WHERE reference_no=?').get(b.record.id).n,0);});
test('Azizi can only replay matching historical statistics requests and performs no writes',async t=>{
 const f=await fixture(t),key=crypto.randomUUID(),requestKey=crypto.randomUUID(),payload={...modulePayload(),requestKey};
 const saved=(await (await f.seedLegacy(payload,key)).json()).record;
 f.sql.exec('CREATE TABLE IF NOT EXISTS module_request_keys (request_key TEXT PRIMARY KEY,payload_hash TEXT,user_id TEXT,record_id TEXT)');
 f.sql.prepare('INSERT INTO module_request_keys VALUES(?,?,?,?)').run(requestKey,createHash('sha256').update(JSON.stringify(payload)).digest('hex'),f.state.user.id,saved.id);
 f.d1.batch=async()=>{throw Error('Historical replay must be read-only');};
 for(const header of [key,'']){
  const replay=await f.post('module',payload,header);
  assert.equal(replay.status,200,await replay.clone().text());
  assert.equal((await replay.json()).record.id,saved.id);
  const mismatch=await f.post('module',{...payload,notes:'different'},header);
  assert.equal(mismatch.status,409,await mismatch.clone().text());
 }
 for(const [p,header] of [[modulePayload(),crypto.randomUUID()],[{...payload,action:'preview-inventory'},key],[{...payload,requestKey:crypto.randomUUID()},'']]){
  const denied=await f.post('module',p,header);
  assert.equal(denied.status,403,await denied.clone().text());
 }
});
test('current API never retroconsumes a historical skipped receipt after stock becomes available',async t=>{
 const f=await fixture(t);await seedAvailable(f);f.sql.exec("UPDATE inventory_items SET current_qty=0 WHERE warehouse_id IN(SELECT id FROM warehouses WHERE code='WH-ASSEMBLY')");
 const payload=modulePayload(),key=crypto.randomUUID(),created=await f.seedLegacy(payload,key);assert.equal(created.status,201,await created.clone().text());const saved=(await created.json()).record;assert.equal(saved.consumption.status,'skipped');
 f.sql.exec("UPDATE inventory_items SET current_qty=100 WHERE warehouse_id IN(SELECT id FROM warehouses WHERE code='WH-ASSEMBLY')");const before=f.snapshot();
 const replay=await f.post('module',payload,key);assert.equal(replay.status,200,await replay.clone().text());assert.equal((await replay.json()).record.consumption.status,'skipped');
 const edit=await f.post('module',{...payload,action:'update',id:saved.id,expectedRevision:0,reason:'اصلاح آمار قدیمی بدون مصرف',totalCount:3,healthyCount:3});assert.equal(edit.status,200,await edit.clone().text());
 assert.equal(f.sql.prepare('SELECT total_count FROM module_records WHERE id=?').get(saved.id).total_count,3);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_consumption_receipts WHERE record_id=?').get(saved.id).n,1);
 assert.equal(f.sql.prepare('SELECT status FROM production_consumption_receipts WHERE record_id=?').get(saved.id).status,'skipped');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements WHERE reference_no=?').get(saved.id).n,0);assert.deepEqual(f.snapshot(),before);
});
test('cancelled operation preserves cancellation headers for client recovery',async t=>{const f=await fixture(t),payload={...daily(f.products[0]),inventoryPolicy:'if_available'},key=crypto.randomUUID();const {payloadHash}=await import('../app/lib/operation-payload.mjs');f.sql.prepare("INSERT INTO operation_cancellations(user_id,scope,request_key,payload_hash) VALUES('usr-azizi','workflow:create',?,?)").run(key,await payloadHash(payload));const r=await f.post('workflow',payload,key);assert.equal(r.status,409);assert.equal(r.headers.get('Idempotency-Key'),key);assert.equal(r.headers.get('Idempotency-Status'),'cancelled');});

test('flow snapshot retains original input deduction date after statistical work date edit',async t=>{const f=await fixture(t);await seedAvailable(f);const payload=modulePayload(),saved=await(await f.seedLegacy(payload)).json();assert.equal(saved.record.consumption.status,'applied');const edit=await f.post('module',{...payload,action:'update',id:saved.record.id,expectedRevision:0,reason:'اصلاح تاریخ آمار آزمایشی',workDate:'1405/08/03'});assert.equal(edit.status,200,await edit.clone().text());for(const date of ['1405/08/03','1405/08/04']){const snapshot=await readFlowSnapshot(f.d1,{product:payload.productName,from:date,to:date}),report=buildFlowReport(snapshot,{product:payload.productName,from:date,to:date});assert.equal(snapshot.modules.some(m=>m.id===saved.record.id),true,date);assert.ok(report.evidence.some(e=>e.stage==='inputConsumption'&&e.date===date),date);}});

test('portable API daily applied edit and duplicate cancel compensate once without raw BOM double use',{skip:realCloneAvailable?'Portable canonical fixture exercises operational ready generation; private source UI covers actual ready route.':false},async t=>{const f=await fixture(t);await seedAvailable(f,{indicatorPacking:true});const base=modulePayload();delete base.inventoryPolicy;base.recordMode='operational';for(const moduleName of ['ربات سوزن','بسته بندی']){const r=await f.post('module',{...base,moduleName,needleType:moduleName==='ربات سوزن'?'final':undefined});assert.equal(r.status,201,await r.clone().text());}const indicatorStock=()=>f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='PACK-NEW-AM'").get().current_qty;assert.equal(indicatorStock(),20-base.totalCount);const product=f.products.find(p=>p.code==='STP-60P'),sources=await(await f.apis.workflow.GET(new Request('http://local.invalid/api/workflow-records?statisticsConsumptionProductId='+product.id))).json();assert.equal(sources.consumptionSources.length,1);const source=sources.consumptionSources[0].id,payload={...daily(product),inventoryPolicy:'if_available',actualConsumptionSource:source};const raw=f.sql.prepare("SELECT SUM(current_qty) q FROM inventory_items WHERE catalog_item_id='P'").get().q;let r=await f.post('workflow',payload),a=await r.json();assert.equal(r.status,201,JSON.stringify(a));assert.equal(a.record.consumption.status,'applied');r=await f.post('workflow',{action:'update',id:a.record.id,expectedRevision:0,reason:'اصلاح تعداد آمار روزانه',totalCount:1});assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare("SELECT status FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1").get(a.record.id).status,'applied');const keep=await(await f.post('workflow',{...payload,totalCount:1,acceptedCount:1})).json();assert.ok(keep.record,JSON.stringify(keep));const key=crypto.randomUUID(),cancel={action:'cancel-duplicate',id:a.record.id,duplicateOfId:keep.record.id,expectedRevision:1,reason:'آمار روزانه تکراری آزمایشی'};r=await f.post('workflow',cancel,key);assert.equal(r.status,200,await r.clone().text());assert.equal(f.sql.prepare("SELECT status FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1").get(a.record.id).status,'reversed');const quantity=f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id=?").get('ASMOUT-'+source).q;r=await f.post('workflow',cancel,key);assert.equal(r.status,200);assert.equal(f.sql.prepare("SELECT current_qty q FROM inventory_items WHERE id=?").get('ASMOUT-'+source).q,quantity);assert.equal(f.sql.prepare("SELECT SUM(current_qty) q FROM inventory_items WHERE catalog_item_id='P'").get().q,raw);assert.equal(indicatorStock(),20-base.totalCount);});
test('conditional receipts obey actor/permission and closed month guards without ledger fallback',async t=>{const f=await fixture(t);await seedAvailable(f);const payload=modulePayload(),saved=await(await f.seedLegacy(payload)).json();assert.equal(saved.record.consumption.status,'applied');const user=f.state.user;f.state.user={...user,id:'usr-milad-zamani'};assert.equal((await f.post('module',payload)).status,403);f.state.user={...user,permissions:[]};assert.equal((await f.post('module',payload)).status,403);f.state.user=user;f.sql.exec("INSERT INTO monthly_closings(id,close_no,plan_month,status,snapshot_json,closed_by_user_id,closed_by_name) VALUES('LOCAL-CLOSE','LOCAL-CLOSE','آبان 1405','closed','{}','LOCAL','LOCAL')");const before=f.snapshot(),receiptCount=f.sql.prepare('SELECT COUNT(*) n FROM production_consumption_receipts').get().n;for(const p of [{...payload,action:'update',id:saved.record.id,expectedRevision:0,reason:'اصلاح تاریخ در ماه بسته',workDate:'1405/08/03'},{...payload,action:'update',id:saved.record.id,expectedRevision:0,reason:'اصلاح مصرف ماه بسته',totalCount:3,healthyCount:3}]){const r=await f.post('module',p);assert.equal(r.status,409,await r.clone().text());}assert.deepEqual(f.snapshot(),before);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM production_consumption_receipts').get().n,receiptCount);});

test('separate valve press and packaging statistics do not consume stock',async t=>{
 const f=await fixture(t);
 // New independent module statistics remain available to Yazdan. Azizi is
 // covered separately by the operational-only and historical receipt tests.
 f.sql.prepare('INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run('usr-yazdan','test-yazdan','آزمون محلی',f.state.user.roleTitle);
 f.state.user={...f.state.user,id:'usr-yazdan'};
 const product=f.products.find(p=>p.code==='STP-60P').name;
 f.sql.prepare("INSERT OR IGNORE INTO products(id,code,name) VALUES('LOCAL-TROCAR-10','LOCAL-TROCAR-10','تروکار 10 سینگل')").run();
 const options=async(name,mode='statistics_only')=>{
  const r=await f.apis.module.GET(new Request('http://local.invalid/api/module-records?optionsFor='+encodeURIComponent(name)+'&recordMode='+mode));
  assert.equal(r.status,200,await r.clone().text());return (await r.json()).routes.map(x=>x.label);
 };
 const labels=await options('تروکار 10');
 assert.ok(labels.includes('پرس ولو یک‌تکه'));
 assert.ok(labels.includes('پرس ولو چهارتکه'));
 assert.ok(labels.includes('پیش تولید ولو یک تکه'));
 assert.ok(!labels.includes('بسته‌بندی'));
 assert.ok((await options('تروکار 12')).includes('پرس ولو چهارتکه'));
 const optic=await options('تروکار اپتیکال سینگل ولو یک تکه');
 assert.ok(optic.includes('پرس ولو یک‌تکه'));
 assert.ok(!optic.includes('پرس ولو چهارتکه'));
 assert.ok(!(await options('تروکار 5')).some(x=>x.startsWith('پرس ولو')));
 assert.ok((await options('تروکار 10','operational')).includes('پرس ولو یک‌تکه'));
 assert.ok((await options(product)).includes('بسته‌بندی'));
 const before=f.snapshot();
 for(const [productName,moduleName] of [['تروکار 10','پرس ولو یک‌تکه'],['تروکار 10','پرس ولو چهارتکه'],[product,'بسته‌بندی']]){
  const payload={...modulePayload(),productName,moduleName,needleType:undefined,totalCount:3,healthyCount:3};
  const r=await f.post('module',payload);
  assert.equal(r.status,201,await r.clone().text());
  const {record}=await r.json();
  assert.equal(record.consumption.status,'not_required');
  const edit=await f.post('module',{...payload,action:'update',id:record.id,expectedRevision:0,reason:'آزمون اصلاح آمار',totalCount:4,healthyCount:4});
  assert.equal(edit.status,200,await edit.clone().text());
  assert.equal(f.sql.prepare('SELECT status FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1').get(record.id).status,'not_required');
 }
 const support=await f.post('module',{recordMode:'statistics_only',activityType:'support',activityName:'سایر',operatorPersonnelId:'PERSON-STAT-CI',operatorName:'آزمون محلی',workDate:'1405/08/04',shift:'1',startTime:'08:00',endTime:'09:00'});
 assert.equal(support.status,201,await support.clone().text());
 assert.deepEqual(f.snapshot(),before);
});
