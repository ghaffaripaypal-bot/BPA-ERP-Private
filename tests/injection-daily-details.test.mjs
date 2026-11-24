import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import ts from 'typescript';
import {todayInTehran} from '../app/lib/factory-integrity.mjs';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const user={id:'usr-arefnia',displayName:'عارف‌نیا',roleTitle:'سرپرست تزریق'};
let db;
const adapter={prepare(sql){let args=[];return{bind(...a){args=a;return this;},async all(){return{results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},run(){const stmt=db.prepare(sql);return stmt.columns().length?{results:stmt.all(...args)}:{meta:{changes:stmt.run(...args).changes}};}};},async batch(statements){db.exec('BEGIN');try{const r=statements.map(s=>s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
globalThis.__dailyInjection={adapter,user};
async function setup(){db?.close();db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name) VALUES('RAW','WH-RAW','خام','',''),('CLEAN','WH-CLEAN','کلین‌روم','usr-vahedi','واحدی'),('MILL','WH-MILL','آسیاب','',''),('INJ','WH-INJECTION','تزریق','usr-vahedi','واحدی');
 INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','q4s-vahedi','واحدی','انبار کلین‌روم');
 INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id,created_by_name) VALUES('OUT-CAT','ET053','قطعه آزمون','عدد','test','آزمون');
 INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-arefnia','q4s-arefnia','عارف‌نیا','سرپرست تزریق');
 INSERT INTO work_shifts(id,code,name,start_time,end_time,is_active) VALUES('Q4S-SHIFT','Q4S','روز','08:00','17:00',1);
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('MAT','RAW','مواد واقعی','کیلوگرم',100,'MAT-LOT');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,delivered_kg,status,requested_by_user_id,requested_by_name,delivered_color_grams,delivered_color_item_id,delivered_color_name,delivered_color_lot) VALUES('REQ','REAL-REQ','${todayInTehran()}','M','MAT','مواد واقعی',20,20,'delivered','usr-arefnia','عارف‌نیا',250,'REAL-COLOR','رنگ تحویل واقعی','REAL-COLOR-LOT');`);
 let s=readFileSync(new URL('app/api/workflow-records/route.ts',root),'utf8');const auth=mod('export const requireSessionUser=async()=>globalThis.__dailyInjection.user;export const requireRolePermission=async()=>{};export const roleAllowsWorkflow=()=>true;export const isProductionManager=()=>false;');
 s=s.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__dailyInjection.adapter;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(mod('export const getRuntimeD1=()=>globalThis.__dailyInjection.adapter;export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';'))).replaceAll('"../../../db/auth"',JSON.stringify(auth));s=s.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL('app/api/workflow-records/route.ts',root)).href));return import(mod(ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
const stops=[{minutes:'۱۵',reason:'technical_machine',notes:'تنظیم دستگاه'},{minutes:5,reason:'quality_stop',notes:'بازرسی'},{minutes:0,reason:'other',notes:'هماهنگی'}];
const payload=()=>({formType:'injection',workDate:todayInTehran(),shift:'Q4S',productName:'قطعه آزمون',machineCode:'M',moldCode:'MOLD',injectionMaterialRequestId:'REQ',outputItemName:'قطعه آزمون',outputLotNumber:'OUT-LOT',materialKg:2,totalCount:10,acceptedCount:10,scrapCount:0,repairedCount:0,rejectedCount:0,startTime:'08:00',endTime:'09:00',colorName:'آبی توصیفی',masterbatchName:'مستربچ توصیفی',machineStops:stops,operationDetails:JSON.stringify({materialRequestId:'FORGED',outputLotNumber:'WRONG',injection:{runnerScrapKg:'0.125',clumpKg:'0.02',returnedMaterialKg:'0.1',scrapPartWeightKg:'0',polystyreneKg:'0.05'}})});
const post=(api,p,key=crypto.randomUUID())=>api.POST(new Request('http://local/api/workflow-records',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));
const detail=id=>JSON.parse(db.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(id)?.details_json||'{}');
// These regressions isolate delivered raw material; new output stock has its own suite.
const counts=()=>({stock:db.prepare("SELECT current_qty FROM inventory_items WHERE id='MAT'").get().current_qty,consumed:db.prepare("SELECT consumed_kg FROM injection_material_requests WHERE id='REQ'").get().consumed_kg,movements:db.prepare("SELECT count(*) n FROM inventory_movements WHERE item_id='MAT'").get().n});
test('daily injection description and multiple stops save, reload and replay with weights and authoritative stock intact',async()=>{const api=await setup(),key=crypto.randomUUID();let response=await post(api,payload(),key);assert.equal(response.status,201,await response.clone().text());const r=(await response.json()).record;const d=JSON.parse(r.operationDetails||'{}');assert.equal(d.injection.colorName,'آبی توصیفی');assert.equal(d.injection.masterbatchName,'مستربچ توصیفی');assert.equal(d.injection.totalDowntimeMinutes,20);assert.equal(d.injection.machineStops[0].minutes,15);assert.equal(d.injection.runnerScrapKg,'0.125');assert.equal(d.materialRequestId,'REQ');assert.equal(d.outputLotNumber,'OUT-LOT');assert.equal(r.colorName,'آبی توصیفی');const before=counts();response=await post(api,payload(),key);assert.equal(response.status,201);assert.deepEqual(counts(),before);const read=await api.GET(new Request('http://local/api/workflow-records'));const saved=(await read.json()).records.find(x=>x.id===r.id);assert.equal(JSON.parse(saved.operationDetails).injection.masterbatchName,'مستربچ توصیفی');assert.deepEqual({...db.prepare('SELECT delivered_color_item_id,delivered_color_grams FROM injection_material_requests').get()},{delivered_color_item_id:'REAL-COLOR',delivered_color_grams:250});assert.deepEqual(before,{stock:100,consumed:2,movements:0});});
test('invalid stoppages reject creation atomically, while overnight and absent clock bounds remain usable',async()=>{for(const machineStops of [[{minutes:-1,reason:'technical_machine'}],[{minutes:1.5,reason:'quality_stop'}],[{minutes:1,reason:'FORGED'}],[{minutes:1,reason:'other',notes:''}],[{minutes:61,reason:'quality_stop'}],{},null]){const api=await setup();const response=await post(api,{...payload(),machineStops});assert.equal(response.status,400,JSON.stringify(machineStops));assert.equal(db.prepare('SELECT count(*) n FROM workflow_records').get().n,0);assert.deepEqual(counts(),{stock:100,consumed:0,movements:0});}for(const times of [{startTime:'23:30',endTime:'00:30'},{startTime:'',endTime:''}]){const api=await setup();assert.equal((await post(api,{...payload(),...times,machineStops:[{minutes:60,reason:'quality_stop',notes:''}]})).status,201);}});
test('self edit persists descriptive changes in immutable history, keeps omitted stops/weights, and never changes stock identity',async()=>{const api=await setup();const saved=await(await post(api,payload())).json();const id=saved.record.id,baseline=counts();const base={action:'update',id,expectedRevision:0,reason:'اصلاح توصیف و توقف'};let response=await post(api,{...base,colorName:'رنگ اصلاحی',masterbatchName:'مستربچ اصلاحی',machineStops:[{minutes:10,reason:'other',notes:'هماهنگی جدید'}]});assert.equal(response.status,200,await response.clone().text());assert.equal(detail(id).injection.colorName,'رنگ اصلاحی');assert.equal(db.prepare('SELECT color_name FROM workflow_records WHERE id=?').get(id).color_name,'رنگ اصلاحی');let history=db.prepare('SELECT before_data,after_data FROM production_record_revisions').get();assert.equal(JSON.parse(JSON.parse(history.before_data).operationDetails).injection.totalDowntimeMinutes,20);assert.equal(JSON.parse(JSON.parse(history.after_data).operationDetails).injection.totalDowntimeMinutes,10);response=await post(api,{...base,expectedRevision:1,notes:'بدون تغییر جزئیات'});assert.equal(response.status,200);assert.equal(detail(id).injection.masterbatchName,'مستربچ اصلاحی');assert.equal(detail(id).injection.machineStops[0].notes,'هماهنگی جدید');assert.equal(detail(id).injection.polystyreneKg,'0.05');assert.equal(detail(id).outputLotNumber,'OUT-LOT');assert.deepEqual(counts(),baseline);response=await post(api,{...base,expectedRevision:2,startTime:'08:00',endTime:'08:05'});assert.equal(response.status,400);assert.equal(detail(id).injection.totalDowntimeMinutes,10);assert.equal(db.prepare('SELECT count(*) n FROM production_record_revisions').get().n,2);});
test('detail edits merge weights, permit explicit clearing, reject identity forgery and roll back on audit failure',async()=>{const api=await setup(),saved=await(await post(api,payload())).json(),id=saved.record.id,before=counts();const base={action:'update',id,expectedRevision:0,reason:'اصلاح شرح بدون تغییر موجودی'};const next={...base,colorName:'',masterbatchName:'',machineStops:[],operationDetails:JSON.stringify({materialRequestId:'FORGED',outputLotNumber:'WRONG',injection:{runnerScrapKg:'0.25'}})};db.exec("CREATE TRIGGER fail_daily_details_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'LOCAL_AUDIT_FAILURE'); END");assert.equal((await post(api,next)).status,500);assert.equal(detail(id).injection.runnerScrapKg,'0.125');assert.equal(detail(id).injection.colorName,'آبی توصیفی');assert.equal(db.prepare('SELECT count(*) n FROM production_record_revisions').get().n,0);db.exec('DROP TRIGGER fail_daily_details_audit');assert.equal((await post(api,next)).status,200);const d=detail(id);assert.equal(d.injection.runnerScrapKg,'0.25');assert.equal(d.injection.polystyreneKg,'0.05');assert.equal(d.injection.colorName,'');assert.equal(d.injection.masterbatchName,'');assert.deepEqual(d.injection.machineStops,[]);assert.equal(d.injection.totalDowntimeMinutes,0);assert.equal(d.materialRequestId,'REQ');assert.equal(d.outputLotNumber,'OUT-LOT');assert.deepEqual(counts(),before);});

test('new injection rejects a half-populated work clock and stores chosen overnight times canonically',async()=>{
 const api=await setup();
 const incomplete=await post(api,{...payload(),startTime:'07:15',endTime:''});
 assert.equal(incomplete.status,400,await incomplete.clone().text());
 assert.equal(db.prepare("SELECT COUNT(*) n FROM workflow_records").get().n,0);
 const valid=await post(api,{...payload(),startTime:'۲۳:۱۵',endTime:'۰۶:۴۵'});
 assert.equal(valid.status,201,await valid.clone().text());
 const stored=db.prepare("SELECT start_time,end_time FROM workflow_records").get();
 assert.deepEqual({...stored},{start_time:'23:15',end_time:'06:45'});
});

test('personal workflow snapshot is gated, date bounded, and returns only production and injection columns',async()=>{
 const api=await setup();
 const request=(from='1405/09/01',to='1405/09/05')=>api.GET(new Request('http://local/api/workflow-records?dashboard=1&'+new URLSearchParams({from,to,pageSize:'200'})));
 assert.equal((await request()).status,403);
 const original=user.id;
 user.id='usr-milad-zamani';
 try{
  const insert=db.prepare('INSERT INTO workflow_records(id,form_type,work_date,product_name,machine_code,total_count,accepted_count,result,notes,plan_id,plan_code,work_order_code,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,\'\',\'\',\'\',\'test\',\'test\')');
  for(const [id,kind,date,state] of [
   ['in-month','production','۱۴۰۵/۰۹/۰۱','pending_qc'],
   ['in-gregorian','injection','2026-11-24','ok'],
   ['outside-month','production','1405/08/29','ok'],
   ['cancelled','production','1405/09/03','cancelled'],
   ['qc','qc','1405/09/04','ok'],
  ])insert.run(id,kind,date,'sample','M',2,2,state,'private note');
  const addMachine=db.prepare("INSERT INTO master_definitions(id,category,code,name,sort_order,is_active) VALUES(?,'machine',?,?,?,?)");
  addMachine.run('visible-one','SIM-2','دستگاه فعال دوم',20,1);
  addMachine.run('visible-two','SIM-1','دستگاه فعال اول',10,1);
  addMachine.run('inactive','SIM-0','دستگاه بایگانی',0,0);
  db.exec("PRAGMA query_only=ON");
  const response=await request();
  assert.equal(response.status,200,await response.clone().text());
  const body=await response.json();
  assert.deepEqual(body.injectionMachines.map(row=>row.code).filter(code=>code.startsWith('SIM-')),['SIM-1','SIM-2']);
  assert.deepEqual(body.records.map(row=>row.id).sort(),['in-gregorian','in-month']);
  assert.ok(body.records.every(row=>!Object.hasOwn(row,'notes')));
  assert.equal(body.nextCursor,null);
  assert.equal((await request('1405/09/05','1405/09/01')).status,400);
 }finally{user.id=original;}
});
