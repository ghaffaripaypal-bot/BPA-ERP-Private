import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import ts from 'typescript';
import {todayInTehran,ledgerSignedSql} from '../app/lib/factory-integrity.mjs';
import {confirmInjectionReportReturn} from '../app/lib/injection-report-return.mjs';
import {warehouseTransferEvidenceSql} from '../app/lib/warehouse-ledger-filters.mjs';
import {recordProcessing} from '../app/lib/component-processing-ledger.mjs';
import {prepareBackupRestore} from '../app/lib/backup-restore-plan.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {createOperationClient} from '../app/lib/operation-request.mjs';
const root=new URL('../',import.meta.url),mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const injector={id:'usr-arefnia',displayName:'عارف‌نیا',roleTitle:'سرپرست تزریق'},keeper={id:'usr-vahedi',displayName:'واحدی',roleTitle:'انبار کلین‌روم'};
let ctx;
let host;try{host={...await import('../deployment/node-host/sqlite.mjs'),...await import('../deployment/node-host/backup.mjs')};}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
async function temporary(t){const prefix=path.resolve(os.tmpdir(),'bpa-injection-output-'),folder=await fs.mkdtemp(prefix);t.after(async()=>{assert.ok(path.resolve(folder).startsWith(prefix));await fs.rm(folder,{recursive:true,force:true});});return folder;}
async function fixture(code='ET053',partId='PART'){
 ctx?.sql.close();let sql=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 let hook;
 const db={prepare(q){let args=[];return{sql:q,bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return{results:sql.prepare(q).all(...args)};},run(){const s=sql.prepare(q);return s.columns().length?{results:s.all(...args)}:{meta:{changes:s.run(...args).changes}};}};},async batch(ss){if(hook){const h=hook;hook=null;h();}sql.exec('BEGIN IMMEDIATE');try{const r=ss.map(s=>s.run());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 ctx={sql,db,user:injector,hook:f=>hook=f,deny:false,replaceSql(next){sql.close();sql=next;ctx.sql=next;}};globalThis.__injectionOutput=ctx;
 sql.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-arefnia','out-arefnia','عارف‌نیا','سرپرست تزریق'),('usr-vahedi','out-vahedi','واحدی','انبار کلین‌روم');
 INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name) VALUES('RAW','WH-RAW','مواد','RAW-KEEPER','مواد'),('CLEAN','WH-CLEAN','کلین‌روم','usr-vahedi','واحدی'),('INJ','WH-INJECTION','تزریق','usr-vahedi','واحدی'),('MILL','WH-MILL','آسیاب','','');
 INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id,created_by_name) VALUES('${partId}','${code}','قطعه آزمون','عدد','test','آزمون');
 INSERT INTO work_shifts(id,code,name,start_time,end_time) VALUES('OUT-S','OUT-S','روز','08:00','17:00');
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('MAT','RAW','مواد','کیلوگرم',100,'RAW-LOT');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,delivered_kg,status,requested_by_user_id,requested_by_name) VALUES('REQ','REQ','${todayInTehran()}','M','MAT','مواد',20,20,'delivered','usr-arefnia','عارف‌نیا');`);
 const workflow=await api('workflow-records'),quality=await api('quality-releases');return {...ctx,workflow,quality};
}
async function api(name){let source=readFileSync(new URL(`app/api/${name}/route.ts`,root),'utf8');
 const auth=mod(`export const requireSessionUser=async()=>globalThis.__injectionOutput.user;export const requireRolePermission=async()=>{if(globalThis.__injectionOutput.deny)throw Error('ROLE_PERMISSION_DENIED')};export const hasRolePermission=async()=>true;export const roleAllowsWorkflow=()=>true;export const isProductionManager=u=>u.id==='manager';`);
 source=source.replaceAll('"../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__injectionOutput.db;'))).replaceAll('"../../../db/runtime-schema"',JSON.stringify(mod('export const getRuntimeD1=()=>globalThis.__injectionOutput.db;export {RUNTIME_SCHEMA_MISSING,runtimeSchemaErrorMessage} from '+JSON.stringify(new URL('tests/helpers/runtime-schema-errors.mjs',root).href)+';'))).replaceAll('"../../../db/auth"',JSON.stringify(auth));
 const access=mod(`export const transferCapabilities=async()=>({recordWarehouseIds:['INJ'],approveWarehouseIds:['CLEAN']});export async function warehouseActionScope(db,user,id){const w=await db.prepare('SELECT keeper_user_id FROM warehouses WHERE id=? AND is_active=1').bind(id).first();return user.id==='usr-vahedi'&&w?.keeper_user_id===user.id}`);
 source=source.replaceAll('"../../../db/warehouse-access"',JSON.stringify(access));
 source=source.replaceAll('"../../../db/audit"',JSON.stringify(mod('export const writeAudit=async()=>{};')));
 source=source.replace(/(['"])(\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,r)=>JSON.stringify(new URL(r,new URL(`app/api/${name}/route.ts`,root)).href));
 return import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
}
async function actualScopes(){let source=readFileSync(new URL('db/warehouse-access.ts',root),'utf8').replace('"./auth"',JSON.stringify(mod('export const hasRolePermission=async()=>true;export const isProductionManager=u=>u.id==="manager";')));
 source=source.replace(/(['"])(\.\.\/app\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('db/warehouse-access.ts',root)).href));return import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
async function backupEngine(){let source=readFileSync(new URL('db/backups.ts',root),'utf8');for(const p of ['../app/lib/full-backup-health.mjs','../deployment/node-host/full-backup-runs.mjs'])source=source.replace(`'${p}'`,JSON.stringify(new URL(p,new URL('db/backups.ts',root)).href));return import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));}
const payload=()=>({formType:'injection',shift:'OUT-S',workDate:todayInTehran(),totalCount:10,acceptedCount:8,scrapCount:2,repairedCount:0,rejectedCount:0,materialKg:2,injectionMaterialRequestId:'REQ',outputItemName:'قطعه آزمون',outputLotNumber:'OUT-LOT',productName:'قطعه آزمون',machineCode:'M',moldCode:'MOLD',startTime:'08:00',endTime:'09:00'});
const post=(handler,p,key=crypto.randomUUID())=>handler.POST(new Request('http://local.test/api',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(p)}));
const stocks=()=>ctx.sql.prepare('SELECT w.code,SUM(i.current_qty) qty FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id GROUP BY w.code').all();
const balance=code=>stocks().find(r=>r.code===code)?.qty||0;
async function create(f,p=payload(),key=crypto.randomUUID()){const r=await post(f.workflow,p,key);assert.equal(r.status,201,await r.clone().text());return(await r.json()).record;}
const good=id=>ctx.sql.prepare("SELECT * FROM quality_releases WHERE source_record_id=? AND source_type='injection'").get(id);
const receive=(f,id)=>{ctx.user=keeper;return post(f.quality,{action:'receive',id,receiptDate:todayInTehran()});};

test('Vahedi can receive counted ET035 without washing while ET051 still requires washing',async()=>{
 for(const code of ['ET035','ET051']){
  const f=await fixture(code);
  const record=await create(f,{...payload(),totalCount:17600,acceptedCount:17600,scrapCount:0,outputLotNumber:''});
  const release=good(record.id);
  assert.equal(release.status,'pending_qc');
  ctx.user=keeper;
  const response=await post(f.quality,{action:'receive',id:release.id,receiptDate:todayInTehran(),countedQuantity:'۱۶۰۳۵',varianceReason:'شمارنده دستگاه با شمارش تحویل اختلاف دارد'});
  if(code==='ET051'){
   assert.equal(response.status,409);
   assert.match((await response.json()).error,/شست‌وشو/);
   assert.equal(balance('WH-INJECTION'),17600);
   assert.equal(balance('WH-CLEAN'),0);
   continue;
  }
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(balance('WH-INJECTION'),0);
  assert.equal(balance('WH-CLEAN'),16035);
  const variance=f.sql.prepare('SELECT expected_quantity,counted_quantity,status,actor_id FROM injection_receipt_variances WHERE release_id=?').get(release.id);
  assert.deepEqual({...variance},{expected_quantity:17600,counted_quantity:16035,status:'open',actor_id:keeper.id});
 }
});

test('successor explicitly anchors production while consuming the same canonical delivered material from the old request',async()=>{
 const f=await fixture('ET053');
 f.sql.exec(`INSERT INTO master_definitions(id,category,code,name) VALUES('MAT-PC','material','PC','PC'),('MOLD-TM21','mold','TM21','پین و شفت');
 INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id,created_by_name) VALUES('RAW-PC','PC','PC','کیلوگرم','test','آزمون');
 UPDATE inventory_items SET catalog_item_id='RAW-PC',item_name='PC' WHERE id='MAT'; UPDATE injection_material_requests SET material_name='PC',mold_code='TM15',part_name='کانولا ۵' WHERE id='REQ';
 INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,status,announced_by_user_id,announced_by_name,machine_code,mold_code,part_name,material_name) VALUES('OLD','week','کانولا ۵',10,'superseded','usr-arefnia','عارف‌نیا','M','TM15','کانولا ۵','PC'),('NEXT','week','پین و شفت',8,'in_progress','usr-arefnia','عارف‌نیا','M','TM21','پین و شفت','PC');
 INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES('REQ','OLD','usr-arefnia','عارف‌نیا');
 INSERT INTO injection_plan_successions(old_program_id,new_program_id,created_by_user_id,created_by_name) VALUES('OLD','NEXT','usr-arefnia','عارف‌نیا');`);
 const p={...payload(),injectionProgramId:'NEXT',machineCode:'M',moldCode:'TM21',outputCatalogId:'PART'};
 const unanchored=await post(f.workflow,{...p,injectionProgramId:''});assert.equal(unanchored.status,409);
 const mismatch=await post(f.workflow,{...p,moldCode:'TM15'});assert.equal(mismatch.status,409);
 f.hook(()=>f.sql.prepare("UPDATE injection_weekly_plans SET material_name='ABS' WHERE id='NEXT'").run());
 const raced=await post(f.workflow,p);assert.equal(raced.status,409,await raced.clone().text());
 assert.equal(f.sql.prepare('SELECT count(*) n FROM workflow_records').get().n,0);
 f.sql.prepare("UPDATE injection_weekly_plans SET material_name='PC' WHERE id='NEXT'").run();
 const originalBatch=f.db.batch;f.db.batch=async statements=>{if(statements.some(s=>s.sql.includes('AND part_name=?'))){f.db.batch=originalBatch;f.sql.prepare("UPDATE injection_weekly_plans SET part_name='changed' WHERE id='NEXT'").run();}return originalBatch(statements);};
 assert.equal((await post(f.workflow,p)).status,409);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM workflow_records').get().n,0);
 f.sql.prepare("UPDATE injection_weekly_plans SET part_name='پین و شفت' WHERE id='NEXT'").run();
 const key=crypto.randomUUID(),first=await post(f.workflow,p,key);assert.equal(first.status,201,await first.clone().text());const record=(await first.json()).record;
 assert.equal(f.sql.prepare('SELECT product_name FROM workflow_records WHERE id=?').get(record.id).product_name,'پین و شفت');
 assert.equal(f.sql.prepare('SELECT program_row_id FROM injection_workflow_program_links WHERE workflow_record_id=?').get(record.id).program_row_id,'NEXT');
 assert.equal(f.sql.prepare('SELECT program_row_id FROM injection_material_program_links WHERE request_id=?').get('REQ').program_row_id,'OLD');
 assert.equal(f.sql.prepare('SELECT catalog_item_id FROM injection_output_receipts WHERE workflow_record_id=?').get(record.id).catalog_item_id,'PART');
 assert.equal(f.sql.prepare('SELECT consumed_kg FROM injection_material_requests WHERE id=?').get('REQ').consumed_kg,2);
 assert.equal((await post(f.workflow,p,key)).headers.get('Idempotency-Status'),'replayed');
 const revised=await post(f.workflow,{action:'update',id:record.id,expectedRevision:0,reason:'اصلاح آزمون',acceptedCount:9,scrapCount:1,materialKg:3});assert.equal(revised.status,200,await revised.clone().text());
 assert.equal(f.sql.prepare('SELECT program_row_id FROM injection_workflow_program_links WHERE workflow_record_id=?').get(record.id).program_row_id,'NEXT');
 assert.equal(f.sql.prepare('SELECT quantity FROM injection_output_receipts WHERE workflow_record_id=?').get(record.id).quantity,9);
 assert.equal(f.sql.prepare('SELECT consumed_kg FROM injection_material_requests WHERE id=?').get('REQ').consumed_kg,3);
 f.sql.prepare("UPDATE injection_weekly_plans SET status='approved' WHERE id='OLD'").run();
 const activeSource=await post(f.workflow,p);assert.equal(activeSource.status,201,await activeSource.clone().text());
 assert.equal(f.sql.prepare('SELECT product_name FROM workflow_records WHERE id=?').get((await activeSource.json()).record.id).product_name,'پین و شفت');
 f.sql.prepare("UPDATE injection_weekly_plans SET material_name='ABS' WHERE id='NEXT'").run();assert.equal((await post(f.workflow,p)).status,409);
 assert.equal(f.sql.prepare('SELECT consumed_kg FROM injection_material_requests WHERE id=?').get('REQ').consumed_kg,5);
});

test('unlinked TM15 on 120-2 resolves the reviewed ET023 identity and preserves replay and revision',async()=>{
 const f=await fixture('ET023');f.sql.exec("UPDATE inventory_catalog SET name='کانولا سایز 5' WHERE id='PART'; UPDATE injection_material_requests SET mold_code='TM15',part_name='کانولا ۵',machine_code='120-2' WHERE id='REQ'; INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('MOLD15','mold','TM15','کانولا ۵',1)");
 const input={...payload(),machineCode:'120-2',moldCode:'TM15',outputItemName:'کانولا ۵'},key=crypto.randomUUID();
 const first=await create(f,input,key),second=await create(f,input,key);assert.equal(first.id,second.id);
 assert.deepEqual({...f.sql.prepare('SELECT i.item_name,i.catalog_item_id FROM injection_output_receipts r JOIN inventory_items i ON i.id=r.inventory_item_id WHERE r.workflow_record_id=?').get(first.id)},{item_name:'کانولا سایز 5',catalog_item_id:'PART'});
 const revised=await post(f.workflow,{action:'update',id:first.id,expectedRevision:0,reason:'اصلاح تعداد آزمون',acceptedCount:9,scrapCount:1});assert.equal(revised.status,200,await revised.clone().text());
 assert.equal(f.sql.prepare('SELECT quantity FROM injection_output_receipts WHERE workflow_record_id=?').get(first.id).quantity,9);
});

test('reviewed one-to-one mold identities resolve legacy names across parts',async()=>{
 for(const [mold,label,code,official] of [['TM18','شیر','ET026','شیر تروکار'],['TM16','کانولا ۱۰','ET024','کانولا سایز ۱۰'],['CM02','کارتریج M','EC004','کارتریج مدیوم']]){
  const f=await fixture(code);f.sql.prepare('UPDATE inventory_catalog SET name=? WHERE id=?').run(official,'PART');f.sql.prepare('UPDATE injection_material_requests SET mold_code=?,part_name=? WHERE id=?').run(mold,label,'REQ');f.sql.prepare("INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('MOLD','mold',?,?,1)").run(mold,label);
  const record=await create(f,{...payload(),moldCode:mold,outputItemName:label});assert.equal(f.sql.prepare('SELECT catalog_item_id FROM injection_output_receipts WHERE workflow_record_id=?').get(record.id).catalog_item_id,'PART');
 }
});

test('multi-output mold uses explicitly selected catalog identity, and refuses mismatches',async()=>{
 for(const scenario of ['valid','wrong-mold','inactive','duplicate-name','duplicate-code','mold-race','catalog-race','link-race']){
  const f=await fixture('ET014');
  f.sql.exec("UPDATE inventory_catalog SET name='آپرکپ ۵' WHERE id='PART'; UPDATE injection_material_requests SET mold_code='TM01',part_name='آپرکپ' WHERE id='REQ'; INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('MOLD01','mold','TM01','آپرکپ',1)");
  if(scenario==='inactive')f.sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='PART'");
  if(scenario==='wrong-mold')f.sql.exec("UPDATE inventory_catalog SET code='ET026' WHERE id='PART'");
  if(scenario==='duplicate-name')f.sql.exec("DROP INDEX inventory_catalog_name_unique; INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id,created_by_name) VALUES('OTHER','ET015','آپرکپ ۵','عدد','test','test')");
  if(scenario==='duplicate-code')f.sql.exec("DROP INDEX idx_inventory_catalog_code; INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id,created_by_name) VALUES('OTHER','ET014','دیگر','عدد','test','test')");
  if(scenario==='mold-race')f.hook(()=>f.sql.exec("UPDATE master_definitions SET is_active=0 WHERE id='MOLD01'"));
  if(scenario==='catalog-race')f.hook(()=>f.sql.exec("UPDATE inventory_catalog SET code='ET026' WHERE id='PART'"));
  if(scenario==='link-race'){
   f.sql.exec("INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,announced_by_user_id,announced_by_name) VALUES('PLAN','week','محصول',1,'x','x')");
   f.hook(()=>f.sql.exec("INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES('REQ','PLAN','x','x')"));
  }
  const response=await post(f.workflow,{...payload(),moldCode:'TM01',outputItemName:'آپرکپ ۵',outputCatalogId:'PART'});
  if(['valid','duplicate-name'].includes(scenario)){
   assert.equal(response.status,201,scenario+': '+await response.clone().text());
   assert.equal(f.sql.prepare('SELECT catalog_item_id FROM injection_output_receipts').get().catalog_item_id,'PART');
  }else{
   assert.equal(response.status,409,scenario+': '+await response.clone().text());
   assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);
  }
 }
});

test('a different explicitly selected mold resolves its reviewed single output from the chosen material',async()=>{
 const f=await fixture('ET026');
 f.sql.exec("UPDATE inventory_catalog SET name='شیر تروکار' WHERE id='PART'; UPDATE injection_material_requests SET mold_code='TM15',part_name='کانولا ۵' WHERE id='REQ'; INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('MOLD18','mold','TM18','شیر',1)");
 const response=await post(f.workflow,{...payload(),moldCode:'TM18',outputItemName:'شیر تروکار',outputCatalogId:'PART'});
 assert.equal(response.status,201,await response.clone().text());
 assert.equal(f.sql.prepare('SELECT catalog_item_id FROM injection_output_receipts').get().catalog_item_id,'PART');
});

test('TM15 fallback refuses inactive, ambiguous or changed mold and does not guess another mold',async()=>{
 for(const scenario of ['inactive','noncount','duplicate','different','mismatch','race','link-race']){const f=await fixture('ET023');f.sql.exec("UPDATE inventory_catalog SET name='کانولا سایز 5' WHERE id='PART'; UPDATE injection_material_requests SET mold_code='TM15',part_name='کانولا ۵',machine_code='120-2' WHERE id='REQ'; INSERT INTO master_definitions(id,category,code,name,is_active) VALUES('MOLD15','mold','TM15','کانولا ۵',1)");
 if(scenario==='inactive')f.sql.exec("UPDATE inventory_catalog SET is_active=0 WHERE id='PART'");
 if(scenario==='noncount')f.sql.exec("UPDATE inventory_catalog SET base_unit='کیلوگرم' WHERE id='PART'");
 if(scenario==='duplicate')f.sql.exec("DROP INDEX idx_inventory_catalog_code; INSERT INTO inventory_catalog(id,code,name,base_unit,is_active,created_by_user_id,created_by_name) VALUES('OTHER','ET023','دیگر','عدد',1,'x','x')");
 if(scenario==='mismatch')f.sql.exec("UPDATE master_definitions SET name='قالب دیگر' WHERE id='MOLD15'");
 if(scenario==='race')f.hook(()=>f.sql.exec("UPDATE master_definitions SET is_active=0 WHERE id='MOLD15'"));
 if(scenario==='link-race'){
  f.sql.exec("INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,announced_by_user_id,announced_by_name) VALUES('PLAN','week','محصول',1,'x','x')");
  f.hook(()=>f.sql.exec("INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES('REQ','PLAN','x','x')"));
 }
 const response=await post(f.workflow,{...payload(),machineCode:'120-2',moldCode:scenario==='different'?'TM16':'TM15',outputItemName:'کانولا ۵'});
 assert.ok([400,409].includes(response.status),scenario+': '+await response.clone().text());assert.ok((await response.json()).error);assert.equal(f.sql.prepare('SELECT count(*) n FROM workflow_records').get().n,0);
 }
});

test('rework: shot mass, defect evidence, scrap, return and residual material reconcile on the same Lot',async()=>{
 const f=await fixture();
 f.sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('RAW-CATALOG','RAW-CODE','مواد آزمون','گرم');
   UPDATE inventory_items SET current_qty=8000,unit='گرم',catalog_item_id='RAW-CATALOG' WHERE id='MAT';
   UPDATE injection_material_requests SET material_lot='RAW-LOT',delivery_original_kg=2,delivered_kg=2 WHERE id='REQ';
   INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name)
     VALUES('DEL','out','RAW','MAT','مواد','گرم',2000,'RAW-LOT','${todayInTehran()}','REQ','تحویل مواد برای برنامه تزریق','RAW-KEEPER','مواد')`);
 const input={...payload(),totalCount:100,acceptedCount:94,scrapCount:6,returnedMaterialKg:0.25,
  injectionConsumption:{version:1,pieceWeightGrams:10,cavities:4,shots:25,runnerScrapKg:0.1,clumpKg:0.05}};
 const key=crypto.randomUUID(),r=await create(f,input,key);
 await create(f,input,key);
 const details=JSON.parse(f.sql.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').get(r.id).details_json).injection;
 assert.deepEqual([details.consumption.partsKg,details.scrapPartWeightKg,details.runnerScrapKg,details.clumpKg,details.consumption.materialKg],[1,0.06,0.1,0.05,1.15]);
 assert.equal(balance('WH-INJECTION'),94);
 assert.equal(balance('WH-RAW'),8000);
 assert.deepEqual(f.sql.prepare('SELECT request_id,quantity_delta_kg,material_lot FROM injection_material_allocations').all().map(row=>Object.values(row)),[['REQ',1.15,'RAW-LOT']]);
 const command={reportId:r.id,materialRequestId:'REQ',returnedKg:0.25};
 const confirm=()=>confirmInjectionReportReturn(f.db,{id:'RAW-KEEPER',displayName:'مواد'},command);
 const first=await confirm();
 assert.ok(first.statements,await first.response?.text());
 await f.db.batch(first.statements);
 assert.equal((await confirm()).response.status,409);
 assert.deepEqual(f.sql.prepare(`SELECT unit,lot_number,reference_no,${ledgerSignedSql()} AS delta FROM inventory_movements WHERE item_id='MAT' ORDER BY rowid`).all().map(row=>Object.values(row)),
   [['گرم','RAW-LOT','REQ',-2000],['گرم','RAW-LOT','REQ',250]]);
 assert.equal(balance('WH-RAW'),8250);
 assert.equal(f.sql.prepare("SELECT ROUND(delivered_kg-consumed_kg,9) kg FROM injection_material_requests WHERE id='REQ'").get().kg,0.6);
});

test('injection consumes the selected document first, then older same-material documents, and revises atomically',async()=>{
 const f=await fixture();f.sql.exec(`INSERT INTO inventory_catalog(id,code,name,base_unit,created_by_user_id,created_by_name) VALUES('RAW-CATALOG','RAW-CODE','مواد آزمون','کیلوگرم','test','test');
 UPDATE inventory_items SET catalog_item_id='RAW-CATALOG' WHERE id='MAT';
 UPDATE injection_material_requests SET delivered_at='2026-01-01 00:00:00',delivered_kg=3,material_lot='RAW-LOT' WHERE id='REQ';
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number,catalog_item_id) VALUES('MAT2','RAW','مواد','کیلوگرم',100,'RAW-LOT-2','RAW-CATALOG');
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,material_lot,requested_kg,delivered_kg,status,requested_by_user_id,requested_by_name,delivered_at) VALUES('REQ2','REQ2','2026-02-01','M','MAT2','مواد','RAW-LOT-2',10,10,'delivered','usr-arefnia','عارف‌نیا','2026-02-01 00:00:00');`);
 const key=crypto.randomUUID(),input={...payload(),injectionMaterialRequestId:'REQ2',materialKg:5};
 const first=await create(f,input,key);await create(f,input,key);
 assert.deepEqual(f.sql.prepare('SELECT request_id,quantity_delta_kg,material_lot FROM injection_material_allocations ORDER BY request_id').all().map(x=>({...x})),[{request_id:'REQ2',quantity_delta_kg:5,material_lot:'RAW-LOT-2'}]);
 assert.equal(f.sql.prepare('SELECT material_lot FROM workflow_records WHERE id=?').get(first.id).material_lot,'RAW-LOT-2');
 const response=await post(f.workflow,{action:'update',id:first.id,expectedRevision:0,reason:'اصلاح میزان مصرف',materialKg:4});
 assert.equal(response.status,200,await response.clone().text());
 assert.deepEqual(f.sql.prepare('SELECT id,consumed_kg FROM injection_material_requests ORDER BY id').all().map(x=>({...x})),[{id:'REQ',consumed_kg:0},{id:'REQ2',consumed_kg:4}]);
 assert.equal(f.sql.prepare('SELECT SUM(quantity_delta_kg) n FROM injection_material_allocations').get().n,4);
 const second=await create(f,{...payload(),injectionMaterialRequestId:'REQ',materialKg:1});
 assert.equal(second.injectionMaterialRequestId,'REQ');
 assert.deepEqual({...f.sql.prepare('SELECT request_id,quantity_delta_kg FROM injection_material_allocations WHERE workflow_record_id=?').get(second.id)},{request_id:'REQ',quantity_delta_kg:1});
 const edit=(revision,kg)=>post(f.workflow,{action:'update',id:first.id,expectedRevision:revision,reason:'اصلاح میزان مصرف',materialKg:kg});
 assert.equal((await edit(1,2)).status,200);assert.equal(f.sql.prepare('SELECT material_lot FROM workflow_records WHERE id=?').get(first.id).material_lot,'RAW-LOT-2');
 assert.equal((await edit(2,4)).status,200);assert.equal(f.sql.prepare('SELECT material_lot FROM workflow_records WHERE id=?').get(first.id).material_lot,'RAW-LOT-2');
});

test('injection records without a physical output lot retain separate batch identities and idempotent handoff',async()=>{
 const f=await fixture(),key=crypto.randomUUID(),input={...payload(),outputLotNumber:''};
 const first=await create(f,input,key),replay=await create(f,input,key);assert.equal(first.id,replay.id);
 const second=await create(f,input);assert.notEqual(first.id,second.id);
 const sources=f.sql.prepare("SELECT id,lot_number FROM inventory_items WHERE warehouse_id='INJ' ORDER BY id").all();
 assert.equal(sources.length,2);assert.ok(sources.every(s=>s.lot_number===''));
 assert.ok(f.sql.prepare("SELECT lot_number FROM quality_releases WHERE source_type='injection_scrap'").all().every(x=>x.lot_number===''));
 for(const id of [first.id,second.id]){const q=good(id);assert.equal(q.lot_number,'');assert.equal((await receive(f,q.id)).status,200);ctx.user=injector;}
 const destinations=f.sql.prepare("SELECT id,lot_number,current_qty FROM inventory_items WHERE warehouse_id='CLEAN' ORDER BY id").all();
 assert.equal(destinations.length,2);assert.ok(destinations.every(x=>x.lot_number===''&&x.current_qty===8));
 const handoffs=f.sql.prepare('SELECT workflow_record_id FROM injection_output_handoffs ORDER BY workflow_record_id').all();assert.equal(handoffs.length,2);
 f.sql.exec("UPDATE warehouses SET keeper_user_id='usr-vahedi' WHERE id='MILL'");
 for(const id of [first.id,second.id]){const scrap=f.sql.prepare("SELECT id FROM quality_releases WHERE source_record_id=? AND source_type='injection_scrap'").get(id);const response=await receive(f,scrap.id);assert.equal(response.status,200,await response.clone().text());}
 const scrapStocks=f.sql.prepare("SELECT id,lot_number,current_qty FROM inventory_items WHERE warehouse_id='MILL'").all();assert.equal(scrapStocks.length,2);assert.ok(scrapStocks.every(s=>s.lot_number===''&&s.current_qty===2));
 const snapshot=await (await backupEngine()).createBackupSnapshot(f.db,'آزمون');const plan=await prepareBackupRestore(f.db,snapshot,snapshot,snapshot.tables);assert.ok(plan.statements.length>0);
});

test('unlotted new batch can gain scrap through revision while preserving source identity and existing lots',async()=>{
 const f=await fixture(),initial={...payload(),outputLotNumber:'',acceptedCount:10,scrapCount:0};
 const r=await create(f,initial),key=crypto.randomUUID(),input={action:'update',id:r.id,expectedRevision:0,reason:'اصلاح شمارش',acceptedCount:8,scrapCount:2};
 let response=await post(f.workflow,input,key);assert.equal(response.status,200,await response.clone().text());
 const scrap=f.sql.prepare("SELECT lot_number,quantity FROM quality_releases WHERE source_record_id=? AND source_type='injection_scrap'").get(r.id);
 assert.deepEqual({...scrap},{lot_number:'',quantity:2});assert.equal(balance('WH-INJECTION'),8);
 response=await post(f.workflow,input,key);assert.equal(response.status,200);assert.equal(balance('WH-INJECTION'),8);
 const old=await create(f,{...payload(),outputLotNumber:'OWNER-LOT'});assert.equal(good(old.id).lot_number,'OWNER-LOT');
});

test('concurrent receipt of one unlotted batch cannot credit twice',async()=>{
 const f=await fixture(),r=await create(f,{...payload(),outputLotNumber:''}),q=good(r.id);
 const responses=await Promise.all([receive(f,q.id),receive(f,q.id)]);
 assert.ok(responses.some(x=>x.status===200));assert.ok(responses.every(x=>[200,409].includes(x.status)));
 assert.equal(balance('WH-CLEAN'),8);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM injection_output_handoffs').get().n,1);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE reference_no=? AND warehouse_id='CLEAN'").get(q.release_no).n,1);
});

test('new daily report credits canonical injection stock once, leaves cleanroom pending and raw consumption unchanged',async()=>{
 const f=await fixture(),key=crypto.randomUUID(),record=await create(f,payload(),key);
 assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),0);assert.equal(balance('WH-RAW'),100);
 assert.equal(good(record.id).target_warehouse_id,'CLEAN');assert.equal(good(record.id).status,'pending_qc');
 const receipt=f.sql.prepare('SELECT * FROM injection_output_receipts WHERE workflow_record_id=?').get(record.id);
 assert.equal(receipt.catalog_item_id,'PART');assert.equal(receipt.quantity,8);assert.equal(f.sql.prepare('SELECT consumed_kg FROM injection_material_requests').get().consumed_kg,2);
 const report=await f.workflow.GET(new Request('http://local.test/api/workflow-records'));
 assert.equal(report.status,200,await report.clone().text());
 const reportRecord=(await report.json()).records.find(row=>row.id===record.id);
 assert.deepEqual(JSON.parse(reportRecord.injectionOutputPart),{id:'PART',code:'ET053'});
 const before=f.sql.prepare('SELECT * FROM inventory_movements').all();await create(f,payload(),key);assert.deepEqual(f.sql.prepare('SELECT * FROM inventory_movements').all(),before);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM injection_output_receipts').get().n,1);
});

test('Vahedi full receipt transfers exact source to cleanroom atomically once even with rejected QC',async()=>{
 const f=await fixture(),r=await create(f),q=good(r.id);f.sql.prepare("UPDATE quality_releases SET status='qc_rejected',qc_status='qc_rejected' WHERE id=?").run(q.id);
 const denied=await post(f.quality,{action:'receive',id:q.id});assert.equal(denied.status,403);
 let response=await receive(f,q.id);assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-INJECTION'),0);assert.equal(balance('WH-CLEAN'),8);
 assert.equal(f.sql.prepare('SELECT catalog_item_id FROM inventory_items WHERE warehouse_id=\'CLEAN\'').get().catalog_item_id,'PART');
 const ledger=f.sql.prepare('SELECT * FROM inventory_movements').all();response=await receive(f,q.id);assert.equal(response.status,200);assert.deepEqual(f.sql.prepare('SELECT * FROM inventory_movements').all(),ledger);
 const transfer=f.sql.prepare('SELECT * FROM warehouse_transfers').get();assert.equal(transfer.status,'received');assert.equal(transfer.quantity,8);assert.equal(transfer.received_by_user_id,keeper.id);
 assert.equal(f.sql.prepare(`SELECT COUNT(*) n FROM inventory_movements m WHERE ${warehouseTransferEvidenceSql}`).get().n,2,'Both source and destination are represented by the existing transfer ledger classifier');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM injection_output_handoffs').get().n,1);
});

test('missing, inactive or non-count canonical catalog rejects new report without stock, report, release or consumption',async()=>{
 for(const mode of ['missing','inactive','unit']){const f=await fixture();if(mode==='missing')f.sql.exec('DELETE FROM inventory_catalog');else if(mode==='inactive')f.sql.exec('UPDATE inventory_catalog SET is_active=0');else f.sql.exec("UPDATE inventory_catalog SET base_unit='گرم'");
 const response=await post(f.workflow,payload());assert.equal(response.status,409,await response.clone().text());assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,0);assert.equal(balance('WH-INJECTION'),0);assert.equal(f.sql.prepare('SELECT consumed_kg FROM injection_material_requests').get().consumed_kg,0);}
});

test('source stock shortage, identity race and receipt race preserve physical guards and no false cleanroom credit',async()=>{
 for(const mode of ['shortage','race','identity']){const f=await fixture(),r=await create(f),q=good(r.id),item=f.sql.prepare('SELECT inventory_item_id FROM injection_output_receipts').get().inventory_item_id;
 if(mode==='shortage')f.sql.prepare('UPDATE inventory_items SET current_qty=3 WHERE id=?').run(item);
 if(mode==='identity')f.sql.prepare("UPDATE inventory_items SET catalog_item_id='',lot_number='OTHER' WHERE id=?").run(item);
 // Hook only the receipt's business batch, after ensureSchema's harmless bootstrap batch.
 if(mode==='race'){const original=f.db.batch;f.db.batch=async ss=>{if(ss.some(s=>/UPDATE inventory_items SET current_qty/.test(s.sql))){f.db.batch=original;f.sql.prepare('UPDATE inventory_items SET current_qty=3 WHERE id=?').run(item);}return original(ss);};}
 const response=await receive(f,q.id);assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-CLEAN'),0);assert.notEqual(good(r.id).status,'received');assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM injection_output_handoffs').get().n,0);}
});

test('processing pending cannot bypass washing or printing; good and scrap debit source once, including all-scrap',async()=>{
 for(const allScrap of [false,true]){const f=await fixture('ET014'),r=await create(f),q=good(r.id);
 let response=await receive(f,q.id);assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),0);
 if(!allScrap){await recordProcessing(f.db,{id:'PRINT-PARTIAL',releaseId:q.id,stage:'print',good:3,scrap:0,expectedVersion:0,reason:'چاپ بخشی در آزمون',workDate:todayInTehran(),context:{}},{id:'usr-yazdan',displayName:'یزدان'});
 response=await receive(f,q.id);assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),0);}
 await recordProcessing(f.db,{id:'PRINT',releaseId:q.id,stage:'print',good:allScrap?0:3,scrap:allScrap?8:2,expectedVersion:allScrap?0:1,reason:'چاپ واقعی در آزمون',workDate:todayInTehran(),context:{}},{id:'usr-yazdan',displayName:'یزدان'});
 response=await receive(f,q.id);assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-INJECTION'),0);assert.equal(balance('WH-CLEAN'),allScrap?0:6);assert.equal(balance('WH-MILL'),0);
 assert.equal(f.sql.prepare(`SELECT SUM(${ledgerSignedSql()}) n FROM inventory_movements WHERE warehouse_id='INJ' AND reference_no=?`).get(q.release_no).n,-8);
 const receipts=f.sql.prepare('SELECT * FROM component_processing_receipts').get();assert.equal(receipts.received_quantity,allScrap?0:6);assert.equal(receipts.scrap_quantity,allScrap?8:2);if(allScrap){assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE warehouse_id='CLEAN'").get().n,0);assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE warehouse_id='CLEAN'").get().n,0);}
 const snapshot=f.sql.prepare('SELECT * FROM inventory_movements').all();await receive(f,q.id);assert.deepEqual(f.sql.prepare('SELECT * FROM inventory_movements').all(),snapshot);}
});

test('own 24h correction adjusts injection stock by delta once, while a completed transfer blocks structural edits',async()=>{
 const f=await fixture(),r=await create(f),key=crypto.randomUUID(),p={action:'update',id:r.id,expectedRevision:0,reason:'اصلاح شمارش واقعی',acceptedCount:9,scrapCount:1};
 let response=await post(f.workflow,p,key);assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-INJECTION'),9);response=await post(f.workflow,p,key);assert.equal(response.status,200);assert.equal(balance('WH-INJECTION'),9);
 const q=good(r.id);response=await receive(f,q.id);assert.equal(response.status,200,await response.clone().text());ctx.user=injector;
 response=await post(f.workflow,{...p,expectedRevision:1,acceptedCount:8,scrapCount:2});assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-CLEAN'),9);assert.equal(balance('WH-INJECTION'),0);
 response=await post(f.workflow,{action:'update',id:r.id,expectedRevision:1,reason:'شرح بدون تغییر تعداد',notes:'شرح جدید'});assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-CLEAN'),9);
});

test('AUD04 new injection output rejects zero or malformed good count without any business write',async()=>{
 const f=await fixture();const snapshot=()=>JSON.stringify(['workflow_records','record_operation_details','inventory_items','inventory_movements','quality_releases','injection_output_receipts','injection_material_requests','audit_events','operation_requests'].map(table=>f.sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));const before=snapshot();
 for(const acceptedCount of [0,-1,'0','',null,false,[],{},'NaN','Infinity']){
  const response=await post(f.workflow,{...payload(),acceptedCount,scrapCount:10});
  assert.ok([400,409].includes(response.status),JSON.stringify(acceptedCount)+': '+await response.clone().text());assert.equal(response.headers.get('Idempotency-Status'),'rejected');assert.match((await response.json()).error,/تعداد|شمارش/);assert.equal(snapshot(),before);
 }
});

test('AUD04 rejected injection quantity clears recovery and a corrected positive request commits once',async()=>{
 const f=await fixture(),client=createOperationClient(),saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)},endpoint='/api/workflow-records';
 const send=input=>client(endpoint,{method:'POST',body:JSON.stringify(input)},injector.id,(_url,init)=>f.workflow.POST(new Request('http://local.test'+endpoint,init)),storage);
 let response=await send({...payload(),acceptedCount:0,scrapCount:10});assert.equal(response.status,400,await response.clone().text());assert.equal(response.headers.get('Idempotency-Status'),'rejected');assert.equal(await client.getPending(endpoint,injector.id,storage),null);
 response=await send(payload());assert.equal(response.status,201,await response.clone().text());assert.equal(response.headers.get('Idempotency-Status'),'committed');assert.equal(await client.getPending(endpoint,injector.id,storage),null);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM injection_output_receipts').get().n,1);
});

test('AUD04 legacy zero injection receipt can gain positive stock in its existing 24h correction',async()=>{
 let f=await fixture();const r=await create(f);
 const report=f.sql.prepare('SELECT * FROM workflow_records WHERE id=?').get(r.id),details=f.sql.prepare('SELECT * FROM record_operation_details WHERE record_id=?').get(r.id),item=f.sql.prepare('SELECT * FROM inventory_items WHERE id=?').get('INJOUT-'+r.id),receipt=f.sql.prepare('SELECT * FROM injection_output_receipts WHERE workflow_record_id=?').get(r.id);
 // Seed an isolated historical receipt directly; never alter protected receipt identity or real data.
 f=await fixture();const seed=(table,row)=>f.sql.prepare(`INSERT INTO ${table}(${Object.keys(row).join(',')}) VALUES(${Object.keys(row).map(()=>'?').join(',')})`).run(...Object.values(row));
 seed('workflow_records',{...report,accepted_count:0,scrap_count:10});seed('record_operation_details',details);seed('inventory_items',{...item,current_qty:0});seed('injection_output_receipts',{...receipt,quantity:0,created_movement_id:null});
 const response=await post(f.workflow,{action:'update',id:r.id,expectedRevision:0,reason:'اصلاح سالم اولیه',acceptedCount:2,scrapCount:8});assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-INJECTION'),2);assert.equal(good(r.id).quantity,2);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM injection_output_receipts').get().n,1);
});

test('legacy release without new receipt keeps its existing physical path and historical stock untouched',async()=>{
 const f=await fixture();f.sql.exec("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('OLD','OLD-REL','injection','OLD-WF','CLEAN','قطعه آزمون',5,'OLD-LOT','old','قدیمی')");
 const response=await receive(f,'OLD');assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-INJECTION'),0);assert.equal(balance('WH-CLEAN'),5);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM injection_output_receipts').get().n,0);
});

test('create ledger failure and canonical identity race roll back report, raw use, batches and stock together',async()=>{
 for(const mode of ['ledger','catalog-race']){const f=await fixture();
 if(mode==='ledger')f.sql.exec("CREATE TRIGGER output_fail BEFORE INSERT ON inventory_movements WHEN NEW.item_id LIKE 'INJOUT-%' BEGIN SELECT RAISE(ABORT,'TEST_OUTPUT_LEDGER_FAILURE'); END");
 else{const original=f.db.batch;f.db.batch=async ss=>{if(ss.some(s=>/INSERT INTO injection_output_receipts/.test(s.sql))){f.db.batch=original;f.sql.exec('UPDATE inventory_catalog SET is_active=0');}return original(ss);};}
 const response=await post(f.workflow,payload());assert.ok([409,500].includes(response.status),await response.clone().text());assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM workflow_records').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM quality_releases').get().n,0);assert.equal(balance('WH-INJECTION'),0);assert.equal(f.sql.prepare('SELECT consumed_kg FROM injection_material_requests').get().consumed_kg,0);}
});

test('new output remains own-record and 24h bounded and cannot be cancelled through the production-only duplicate endpoint',async()=>{
 const f=await fixture(),r=await create(f),before=f.sql.prepare('SELECT * FROM inventory_movements').all();
 ctx.user=keeper;let response=await post(f.workflow,{action:'update',id:r.id,expectedRevision:0,reason:'اصلاح حساب غیرمالک',acceptedCount:9,scrapCount:1});assert.equal(response.status,403);
 ctx.user=injector;f.sql.prepare("UPDATE workflow_records SET created_at=datetime('now','-25 hours') WHERE id=?").run(r.id);
 response=await post(f.workflow,{action:'update',id:r.id,expectedRevision:0,reason:'اصلاح پس از مهلت',acceptedCount:9,scrapCount:1});assert.equal(response.status,403);
 response=await post(f.workflow,{action:'cancel-duplicate',id:r.id,duplicateOfId:'OTHER',expectedRevision:0,reason:'ابطال خارج از مسیر'});assert.equal(response.status,400);
 assert.equal(balance('WH-INJECTION'),8);assert.deepEqual(f.sql.prepare('SELECT * FROM inventory_movements').all(),before);
});

test('real injection resource scope is Vahedi-only, leaves Arefnia read-only, and closes when cleanroom custody becomes inactive',async()=>{
 const f=await fixture(),scopes=await actualScopes();
 f.sql.exec("INSERT INTO warehouse_user_access(id,warehouse_id,user_id,can_view,can_record,can_edit,can_approve) VALUES('BROAD','INJ','usr-arefnia',1,1,1,1)");
 for(const user of [injector,{id:'manager',roleTitle:'سرپرست انبارها'},{id:'former',roleTitle:'سرپرست انبارها'}])for(const action of ['record','edit','approve'])assert.equal(await scopes.warehouseActionScope(f.db,user,'INJ',action),false);
 for(const action of ['record','approve'])assert.equal(await scopes.warehouseActionScope(f.db,keeper,'INJ',action),true);
 f.sql.exec("UPDATE warehouses SET is_active=0 WHERE code='WH-CLEAN'");assert.equal(await scopes.warehouseActionScope(f.db,keeper,'INJ','approve'),false);
});

test('destination identity race rolls source and receipt back; NCR followup cannot bypass the original source debit',async()=>{
 for(const mode of ['destination-race','ncr-child']){const f=await fixture(),r=await create(f),q=good(r.id);
 if(mode==='destination-race'){
  const original=f.db.batch;f.db.batch=async ss=>{if(ss.some(s=>/INSERT INTO injection_output_handoffs/.test(s.sql))){f.db.batch=original;f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('OTHER-CLEAN','CLEAN','PART','قطعه آزمون','عدد',1,'OUT-LOT')");}return original(ss);};
  const response=await receive(f,q.id);assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),1);assert.notEqual(good(r.id).status,'received');
 }else{
  f.sql.prepare("INSERT INTO quality_nonconformities(id,ncr_no,inspection_id,source_release_id,product_name,lot_number,source_type,unit,rejected_qty,status,created_by_user_id,created_by_name) VALUES('N','N','I',?,'قطعه آزمون','OUT-LOT','injection','عدد',1,'quarantined','qc','کیفیت')").run(q.id);
  f.sql.exec("INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('CHILD','CHILD','ncr_rework','N','CLEAN','قطعه آزمون',8,'OUT-LOT','qc','کیفیت');UPDATE quality_nonconformities SET followup_release_id='CHILD' WHERE id='N'");
  let response=await receive(f,'CHILD');assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),0);
  response=await receive(f,q.id);assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-INJECTION'),0);assert.equal(balance('WH-CLEAN'),8);
 }
 }
});

test('rework: an injection reinspection cannot credit cleanroom while stock remains in injection',async()=>{
 const f=await fixture(),r=await create(f),q=good(r.id);
 f.sql.prepare(`INSERT INTO quality_nonconformities
   (id,ncr_no,inspection_id,source_release_id,product_name,lot_number,source_type,unit,rejected_qty,status,followup_release_id,created_by_user_id,created_by_name)
   VALUES('N','N','I',?,'قطعه آزمون','OUT-LOT','injection','عدد',4,'rework_assigned','','qc','کیفیت')`).run(q.id);
 f.sql.exec(`INSERT INTO quality_releases
   (id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,unit,lot_number,status,qc_status,created_by_user_id,created_by_name)
   VALUES('CHILD','CHILD','injection','N','CLEAN','قطعه آزمون',3,'عدد','OUT-LOT','qc_approved','qc_approved','qc','کیفیت');
   INSERT INTO qc_inspections(id,inspection_no,template_id,template_name,stage,source_release_id,product_name,lot_number,received_qty,accepted_qty,result,finalized_release,inspected_by_user_id,inspected_by_name)
   VALUES('I2','I2','T','T','final','CHILD','قطعه آزمون','OUT-LOT',3,3,'pass',1,'qc','کیفیت')`);
 for(const pointer of ['CHILD','']){
  f.sql.prepare("UPDATE quality_nonconformities SET followup_release_id=? WHERE id='N'").run(pointer);
  const res=await receive(f,'CHILD');
  assert.equal(res.status,409,await res.clone().text());
  assert.match((await res.json()).error,/موجودی انبار تزریق/);
  assert.equal(balance('WH-INJECTION'),8);
  assert.equal(balance('WH-CLEAN'),0);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE reference_no='CHILD'").get().n,0);
 }
 // A measured extra draw belongs to a separate material revision. QC alone
 // is not evidence that any extra raw stock was used.
 ctx.user=injector;
 const key=crypto.randomUUID(),edit={action:'update',id:r.id,expectedRevision:0,materialKg:2.1,reason:'مصرف اضافه اندازه‌گیری‌شده برای اصلاح آزمون N'};
 for(let i=0;i<2;i++){
  const res=await post(f.workflow,edit,key);
  assert.equal(res.status,200,await res.clone().text());
 }
 assert.deepEqual(f.sql.prepare('SELECT revision_no,quantity_delta_kg FROM injection_material_allocations WHERE workflow_record_id=? ORDER BY revision_no').all(r.id).map(row=>Object.values(row)),[[0,2],[1,0.1]]);
 assert.equal(f.sql.prepare("SELECT consumed_kg FROM injection_material_requests WHERE id='REQ'").get().consumed_kg,2.1);
 assert.equal(balance('WH-INJECTION'),8);
 assert.equal(balance('WH-CLEAN'),0);
 assert.equal(balance('WH-RAW'),100);
});

test('partial JSON restore cannot rewind the received QRL while omitting its injection receipt and handoff evidence',async()=>{
 const f=await fixture(),r=await create(f),q=good(r.id);assert.equal((await receive(f,q.id)).status,200);
 const engine=await backupEngine(),saved=await engine.createBackupSnapshot(f.db,'آزمون');assert.ok(saved.tables.includes('injection_output_receipts'));assert.ok(saved.tables.includes('injection_output_handoffs'));
 const current={...saved,tables:['quality_releases'],data:{quality_releases:saved.data.quality_releases}},target=structuredClone(current);target.data.quality_releases.find(x=>x.id===q.id).status='pending_qc';
 await assert.rejects(()=>prepareBackupRestore(f.db,target,current,current.tables),/تزریق|رسید/);
 assert.equal(good(r.id).status,'received');assert.equal(balance('WH-CLEAN'),8);assert.equal(balance('WH-INJECTION'),0);
});

test('generic transfers cannot partially move protected injection stock past required processing or bypass its batch handoff',async()=>{
 for(const action of ['create','dispatch','receive']){const f=await fixture('ET014'),r=await create(f),item=f.sql.prepare('SELECT inventory_item_id FROM injection_output_receipts').get().inventory_item_id;ctx.user=keeper;const transfer=await api('warehouse-transfers');
 if(action!=='create')f.sql.prepare("INSERT INTO warehouse_transfers(id,transfer_no,status,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,lot_number,requested_by_user_id,requested_by_name) VALUES('FORGED','FORGED',?,'INJ','CLEAN',?,'قطعه آزمون','عدد',4,'OUT-LOT','usr-vahedi','واحدی')").run(action==='dispatch'?'requested':'dispatched',item);
 const p=action==='create'?{action,sourceWarehouseId:'INJ',targetWarehouseId:'CLEAN',itemId:item,quantity:4,movementDate:todayInTehran()}:{action,id:'FORGED',movementDate:todayInTehran()};
 const response=await post(transfer,p);assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),0);assert.equal(good(r.id).status,'pending_qc');assert.equal(f.sql.prepare('SELECT count(*) n FROM injection_output_handoffs').get().n,0);}
});

test('generic manual stock movements and stock-count variances cannot overwrite a protected production receipt',async()=>{
 for(const route of ['warehouses','inventory-counts']){const f=await fixture('ET014'),r=await create(f),item=f.sql.prepare('SELECT inventory_item_id FROM injection_output_receipts').get().inventory_item_id;ctx.user=route==='warehouses'?keeper:{id:'manager',displayName:'مدیر',roleTitle:'مدیر تولید'};
 let p;if(route==='warehouses')p={action:'record-movement',warehouseId:'INJ',itemId:item,movementType:'out',quantity:4,movementDate:todayInTehran()};
 else{f.sql.prepare("INSERT INTO inventory_counts(id,count_no,warehouse_id,warehouse_name,count_date,status,created_by_user_id,created_by_name) VALUES('COUNT','COUNT','INJ','تزریق',?,'submitted','usr-vahedi','واحدی')").run(todayInTehran());f.sql.prepare("INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,lot_number,unit,system_qty,actual_qty,variance_qty) VALUES('LINE','COUNT',?,'قطعه آزمون','OUT-LOT','عدد',8,4,-4)").run(item);p={action:'approve',countId:'COUNT',comment:'مغایرت واقعی ولی نیازمند سند مرتبط'};}
 const response=await post(await api(route),p);assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),0);assert.equal(good(r.id).status,'pending_qc');}
});

test('generic transfer CAS rejects a newly linked receipt after preflight while unrelated legacy stock still transfers normally',async()=>{
 for(const race of [false,true]){const f=await fixture('ET014');f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('LEGACY','INJ','PART','قطعه آزمون','عدد',8,'LEGACY-LOT')");ctx.user=keeper;const route=await api('warehouse-transfers');
 if(race){f.sql.prepare("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,total_count,accepted_count,created_by_user_id,created_by_name) VALUES('RACE-WF','injection','','','',?,'قطعه آزمون',8,8,'usr-arefnia','عارف‌نیا')").run(todayInTehran());const original=f.db.batch;f.db.batch=async ss=>{if(ss.some(s=>/INSERT INTO warehouse_transfers/.test(s.sql))){f.db.batch=original;f.sql.exec("INSERT INTO injection_output_receipts(workflow_record_id,warehouse_id,catalog_item_id,inventory_item_id,quantity,created_by_user_id,created_by_name) VALUES('RACE-WF','INJ','PART','LEGACY',8,'usr-arefnia','عارف‌نیا')");}return original(ss);};}
 let response=await post(route,{action:'create',sourceWarehouseId:'INJ',targetWarehouseId:'CLEAN',itemId:'LEGACY',quantity:4,movementDate:todayInTehran()});assert.equal(response.status,race?409:200,await response.clone().text());
 if(race){assert.equal(balance('WH-INJECTION'),8);assert.equal(balance('WH-CLEAN'),0);assert.equal(f.sql.prepare('SELECT count(*) n FROM warehouse_transfers').get().n,0);}
 else{const id=(await response.json()).documentId;response=await post(route,{action:'dispatch',id,movementDate:todayInTehran()});assert.equal(response.status,200,await response.clone().text());response=await post(route,{action:'receive',id,movementDate:todayInTehran()});assert.equal(response.status,200,await response.clone().text());assert.equal(balance('WH-INJECTION'),4);assert.equal(balance('WH-CLEAN'),4);}
 }
});

test('generic incoming transfer cannot merge another stock row into the protected injection receipt',async()=>{
 const f=await fixture(),r=await create(f);f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('OTHER-STOCK','CLEAN','PART','قطعه آزمون','عدد',2,'OUT-LOT')");ctx.user=keeper;const route=await api('warehouse-transfers');
 let response=await post(route,{action:'create',sourceWarehouseId:'CLEAN',targetWarehouseId:'INJ',itemId:'OTHER-STOCK',quantity:1,movementDate:todayInTehran()});assert.equal(response.status,200,await response.clone().text());const id=(await response.json()).documentId;
 response=await post(route,{action:'dispatch',id,movementDate:todayInTehran()});assert.equal(response.status,200,await response.clone().text());response=await post(route,{action:'receive',id,movementDate:todayInTehran()});assert.equal(response.status,409,await response.clone().text());assert.equal(balance('WH-INJECTION'),8);assert.equal(good(r.id).status,'pending_qc');
});

test('full JSON rejects source stock and ledger inflated together beyond its production receipt',async()=>{
 const f=await fixture();await create(f);const engine=await backupEngine(),current=await engine.createBackupSnapshot(f.db,'آزمون'),target=structuredClone(current),receipt=target.data.injection_output_receipts[0];
 target.data.inventory_items.find(i=>i.id===receipt.inventory_item_id).current_qty=9;target.data.inventory_movements.find(m=>m.id===receipt.created_movement_id).quantity=9;
 await assert.rejects(()=>prepareBackupRestore(f.db,target,current,current.tables),/تزریق|رسید/);
});

test('JSON destination validation preserves an authoritative legacy opening difference and refuses to infer it on a fresh restore',async()=>{
 let f=await fixture();f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,unit,current_qty,lot_number) VALUES('LEGACY-DEST','CLEAN','PART','قطعه آزمون','عدد',5,'OUT-LOT')");const r=await create(f);assert.equal((await receive(f,good(r.id).id)).status,200);assert.equal(balance('WH-CLEAN'),13);
 const engine=await backupEngine(),saved=await engine.createBackupSnapshot(f.db,'آزمون');await prepareBackupRestore(f.db,saved,saved,saved.tables);
 const corrupt=structuredClone(saved);corrupt.data.inventory_items.find(i=>i.id==='LEGACY-DEST').current_qty=14;await assert.rejects(()=>prepareBackupRestore(f.db,corrupt,saved,saved.tables),/مانده|مقصد|قدیمی/);
 f=await fixture();const empty=await engine.createBackupSnapshot(f.db,'آزمون');await assert.rejects(()=>prepareBackupRestore(f.db,saved,empty,empty.tables),/مانده|مقصد|قدیمی/);assert.equal(balance('WH-CLEAN'),0);
});

test('JSON restore retains immutable current receipts and appends missing batch evidence atomically without a replay credit',async t=>{
 const f=await fixture('ET014'),first=await create(f),firstQ=good(first.id);
 await recordProcessing(f.db,{id:'FIRST-PRINT',releaseId:firstQ.id,stage:'print',good:6,scrap:2,expectedVersion:0,reason:'چاپ واقعی قبل پشتیبان',workDate:todayInTehran(),context:{}},{id:'usr-yazdan',displayName:'یزدان'});assert.equal((await receive(f,firstQ.id)).status,200);
 const folder=await temporary(t),copy=path.join(folder,'before.sqlite');f.sql.exec(`VACUUM INTO '${copy.replaceAll("'","''")}'`);
 const engine=await backupEngine(),current=await engine.createBackupSnapshot(f.db,'آزمون');ctx.user=injector;const second=await create(f,{...payload(),outputLotNumber:'SECOND-LOT'}),secondQ=good(second.id);
 await recordProcessing(f.db,{id:'SECOND-PRINT',releaseId:secondQ.id,stage:'print',good:8,scrap:0,expectedVersion:0,reason:'چاپ واقعی بچ جدید',workDate:todayInTehran(),context:{}},{id:'usr-yazdan',displayName:'یزدان'});assert.equal((await receive(f,secondQ.id)).status,200);
 const target=await engine.createBackupSnapshot(f.db,'آزمون');f.replaceSql(new DatabaseSync(copy));try{
 const plan=await prepareBackupRestore(f.db,target,current,current.tables);await f.db.batch(plan.statements);
 assert.equal(ctx.sql.prepare('SELECT count(*) n FROM injection_output_receipts').get().n,2);assert.equal(ctx.sql.prepare('SELECT count(*) n FROM injection_output_handoffs').get().n,2);assert.deepEqual(ctx.sql.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.equal(balance('WH-INJECTION'),0);assert.equal(balance('WH-CLEAN'),14);const before=ctx.sql.prepare('SELECT * FROM inventory_movements').all();assert.equal((await receive(f,firstQ.id)).status,200);assert.equal((await receive(f,secondQ.id)).status,200);assert.deepEqual(ctx.sql.prepare('SELECT * FROM inventory_movements').all(),before);
 const same=await engine.createBackupSnapshot(f.db,'آزمون');await f.db.batch((await prepareBackupRestore(f.db,same,same,same.tables)).statements);
 for(const mutate of [s=>s.data.injection_output_handoffs.splice(0,1),s=>s.data.injection_output_receipts[0].quantity++,s=>s.data.quality_releases.find(q=>q.id===firstQ.id).status='pending_qc',s=>s.data.warehouses.find(w=>w.code==='WH-INJECTION').keeper_user_id='usr-arefnia',s=>s.data.inventory_items.find(i=>i.warehouse_id==='CLEAN').current_qty++,s=>s.data.component_processing_events[0].good--]){const corrupt=structuredClone(same);mutate(corrupt);await assert.rejects(()=>prepareBackupRestore(f.db,corrupt,same,same.tables),/تزریق|رسید|واحدی|مقصد|عملیات/);}
 }finally{f.replaceSql(new DatabaseSync(':memory:'));}
});

test('independent full SQLite snapshot preserves new tables, manifest hashes and replay-once after both pending and completed handoffs',{skip:!host&&'Install deployment/node-host dependencies'},async t=>{
 const folder=await temporary(t);
 for(const completed of [false,true]){const f=await fixture(),r=await create(f),q=good(r.id);if(completed)assert.equal((await receive(f,q.id)).status,200);
  const sourceFile=path.join(folder,`source-${completed}.sqlite`);f.sql.exec(`VACUUM INTO '${sourceFile.replaceAll("'","''")}'`);
  const db=new host.SqliteBinding(sourceFile),bucket=new FileBucket(path.join(folder,`files-${completed}`)),snapshot=path.join(folder,`snapshot-${completed}`);await bucket.init();try{await host.createFullBackup({db,bucket,directory:snapshot,barrier:new OperationBarrier()});}finally{db.close();}
  assert.equal((await host.verifyFullBackup(snapshot)).ok,true);const manifest=JSON.parse(await fs.readFile(path.join(snapshot,'manifest.private.json'),'utf8'));
  assert.equal(manifest.tables.find(t=>t.table==='injection_output_receipts').rows,1);assert.equal(manifest.tables.find(t=>t.table==='injection_output_handoffs').rows,completed?1:0);assert.ok(manifest.tables.find(t=>t.table==='injection_output_receipts').sha256);
  const restored=new host.SqliteBinding(path.join(snapshot,'erp.sqlite'));ctx.db=restored;try{let response=await receive(f,q.id);assert.equal(response.status,200,await response.clone().text());const entries=restored.database.prepare('SELECT * FROM inventory_movements').all();response=await receive(f,q.id);assert.equal(response.status,200,await response.clone().text());assert.deepEqual(restored.database.prepare('SELECT * FROM inventory_movements').all(),entries);assert.equal(restored.database.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='CLEAN'").get().n,8);assert.equal(restored.database.prepare("SELECT SUM(current_qty) n FROM inventory_items WHERE warehouse_id='INJ'").get().n,0);assert.equal(restored.database.prepare('SELECT count(*) n FROM injection_output_handoffs').get().n,1);}finally{restored.close();ctx.db=f.db;}
 }
});

test('counted injection receipt validates count and discrepancy explanation before posting stock',async()=>{
 const f=await fixture(),record=await create(f),release=good(record.id);
 ctx.user=keeper;
 for(const [countedQuantity,varianceReason] of [[-1,'اختلاف شمارش'],[1.5,'اختلاف شمارش'],['',''],[null,''],[7,'  ']]){
  const response=await post(f.quality,{action:'receive',id:release.id,countedQuantity,varianceReason,receiptDate:todayInTehran()});
  assert.equal(response.status,400,await response.clone().text());
  assert.equal(balance('WH-CLEAN'),0);
  assert.equal(balance('WH-INJECTION'),8);
 }
});

test('Vahedi posts actual injection count, preserves production and source debit, and records every discrepancy exactly once',async()=>{
 const f=await fixture();const snapshotEngine=await backupEngine();
 const totals={clean:0};
 for(const actual of [7,9,0,8]){
  ctx.user=injector;
  const record=await create(f,{...payload(),outputLotNumber:'COUNT-'+actual}),release=good(record.id);
  ctx.user=keeper;
  const update={action:'receive',id:release.id,receiptDate:todayInTehran(),countedQuantity:actual,varianceReason:'شمارش هنگام تحویل بچ'};
  const response=await post(f.quality,update);assert.equal(response.status,200,await response.clone().text());
  assert.equal((await response.json()).release.quantity,actual);
  totals.clean+=actual;
  assert.equal(balance('WH-CLEAN'),totals.clean);
  assert.equal(balance('WH-INJECTION'),0);
  assert.equal(f.sql.prepare('SELECT accepted_count FROM workflow_records WHERE id=?').get(record.id).accepted_count,8);
  assert.equal(f.sql.prepare("SELECT quantity FROM inventory_movements WHERE reference_no=? AND movement_type='out' AND warehouse_id='INJ'").get(release.release_no).quantity,8);
  assert.equal(f.sql.prepare("SELECT COALESCE(SUM(quantity),0) n FROM inventory_movements WHERE reference_no=? AND movement_type='in' AND warehouse_id='CLEAN'").get(release.release_no).n,actual);
  assert.equal((await post(f.quality,update)).status,200);
  assert.equal((await post(f.quality,{...update,countedQuantity:actual+1})).status,409);
  const proof=f.sql.prepare('SELECT * FROM injection_receipt_variances WHERE release_id=?').get(release.id);
  if(actual===8)assert.equal(proof,undefined);
  else assert.deepEqual([proof.expected_quantity,proof.counted_quantity,proof.reason,proof.status,proof.actor_id],[8,actual,update.varianceReason,'open',keeper.id]);
 }
 const list=await f.quality.GET(new Request('https://erp.test/api/quality-releases?scope=injection-receipt-variances'));
 assert.equal(list.status,200,await list.clone().text());assert.equal((await list.json()).releases.length,3);
 const snapshot=await snapshotEngine.createBackupSnapshot(f.db,'test');
 await prepareBackupRestore(f.db,snapshot,snapshot,snapshot.tables);
 const forged=structuredClone(snapshot);forged.data.injection_receipt_variances[0].counted_quantity++;
 await assert.rejects(prepareBackupRestore(f.db,forged,snapshot,snapshot.tables));
});

test('only active designated variance reviewers can close once with a reason without changing custody',async()=>{
 const f=await fixture(),r=await create(f),release=good(r.id);
 ctx.user=keeper;
 await post(f.quality,{action:'receive',id:release.id,countedQuantity:9,varianceReason:'شمارش واقعی مازاد',receiptDate:todayInTehran()});
 const close=(reason='علت نهایی شمارش مجدد')=>post(f.quality,{action:'close-injection-receipt-variance',id:release.id,reason});
 assert.equal((await close()).status,403);
 const counts=()=>[balance('WH-INJECTION'),balance('WH-CLEAN'),f.sql.prepare('select count(*) n from inventory_movements').get().n];
 const before=counts();
 for(const id of ['usr-c25f4657-3','usr-milad-zamani']){
  f.sql.prepare('INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run(id,id,'تصمیم‌گیر','نقش تست');
 }
 ctx.user={id:'usr-c25f4657-3',displayName:'مدیر کارخانه',roleTitle:'نقش تست'};
 assert.equal((await close(' ')).status,400);
 f.sql.prepare('UPDATE factory_users SET is_active=0 WHERE id=?').run(ctx.user.id);
 assert.notEqual((await close()).status,200);
 f.sql.prepare('UPDATE factory_users SET is_active=1 WHERE id=?').run(ctx.user.id);
 f.sql.exec("CREATE TRIGGER abort_close_audit BEFORE INSERT ON audit_events WHEN NEW.action='close_injection_receipt_variance' BEGIN SELECT RAISE(ABORT,'failure'); END;");
 assert.notEqual((await close()).status,200);
 assert.equal(f.sql.prepare('SELECT status FROM injection_receipt_variances WHERE release_id=?').get(release.id).status,'open');
 f.sql.exec('DROP TRIGGER abort_close_audit');
 const results=await Promise.all([close(),close()]);
 assert.deepEqual(results.map(r=>r.status),[200,200]);
 assert.equal((await close('توضیح دیگری')).status,409);
 ctx.user={id:'usr-milad-zamani',displayName:'مالک',roleTitle:'نقش تست'};
 assert.equal((await close()).status,409);
 const closed=await f.quality.GET(new Request('https://erp.test/api/quality-releases?scope=injection-receipt-variances&status=closed'));
 const {canCloseVariance,releases}=await closed.json();assert.equal(canCloseVariance,true);assert.equal(releases.length,1);
 assert.deepEqual([releases[0].varianceStatus,releases[0].resolution,releases[0].countedQuantity],['closed','علت نهایی شمارش مجدد',9]);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='close_injection_receipt_variance' AND entity_id=?").get(release.id).n,1);
 assert.deepEqual(counts(),before);
 const snapshot=await (await backupEngine()).createBackupSnapshot(f.db,'test');await prepareBackupRestore(f.db,snapshot,snapshot,snapshot.tables);
 ctx.user=injector;const second=await create(f,{...payload(),outputLotNumber:'B'}),q=good(second.id);
 ctx.user=keeper;await post(f.quality,{action:'receive',id:q.id,countedQuantity:6,varianceReason:'کسری در شمارش',receiptDate:todayInTehran()});
 ctx.user={id:'usr-milad-zamani',displayName:'مالک',roleTitle:'نقش تست'};
 assert.equal((await post(f.quality,{action:'close-injection-receipt-variance',id:q.id,reason:'بررسی مالک'})).status,200);
});


test('each clip mold pins the existing clip ID and Lot through code cutover and never records finished HPA stock',async()=>{
 for(const [mold,size,oldCode,code,id] of [
  ['CM01','M','HPA-M','EC001','CAT-6F8CE2D3-F'],
  ['CM04','L','HPA-L','EC002','CAT-1C49E196-B'],
  ['CM07','XL','HPA-XL','EC003','CAT-34145F52-F'],
 ]){
  const f=await fixture(oldCode,id),declared=`کلیپس ${size}`,clipName=`کلیپس سایز ${size}`,finishedName=`هموکلیپس ${size}`;
  f.sql.prepare('UPDATE inventory_catalog SET name=? WHERE id=?').run(clipName,id);
  f.sql.prepare("UPDATE injection_material_requests SET part_name=?,mold_code=? WHERE id='REQ'").run(declared,mold);
  f.sql.prepare("INSERT INTO master_definitions(id,category,code,name,is_active) VALUES(?,'mold',?,?,1)").run(mold,mold,declared);
  const input={...payload(),moldCode:mold,outputItemName:clipName,outputCatalogId:id};
  const materialsApi=await api('injection-material-requests');
  const entry=async()=>{
   const response=await materialsApi.GET(new Request('http://local.test/api/injection-material-requests',{headers:{'X-BPA-Injection-Workbook':'entry'}}));
   assert.equal(response.status,200,await response.clone().text());
   return response.json();
  };
  const assertChoice=async expectedCode=>{
   const options=(await entry()).outputCatalogByMold[mold];
   assert.deepEqual(options.map(row=>[row.id,row.code,row.workbookReference?.cavities]),[[id,expectedCode,4]]);
  };
  await assertChoice(oldCode);
  const old=await create(f,{...input,outputLotNumber:`LOT-BEFORE-${size}`});
  const oldRelease=good(old.id);
  ctx.user={id:'usr-azizi',displayName:'آزمون'};
  await recordProcessing(f.db,{id:`CONTEXT-${size}`,releaseId:oldRelease.id,stage:'context',good:0,scrap:0,expectedVersion:0,reason:'تأیید شرایط آزمایشی',workDate:todayInTehran()},ctx.user);
  const prior={...f.sql.prepare('SELECT * FROM component_processing_batches WHERE release_id=?').get(oldRelease.id)};
  assert.equal(prior.catalog_code,oldCode);
  ctx.user=injector;
  f.sql.prepare('UPDATE inventory_catalog SET code=? WHERE id=?').run(code,id);
  f.sql.prepare("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('FINISHED',?,?,'عدد')").run(oldCode,finishedName);
  await assertChoice(code);
  const before=f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n;
  for(const attempt of [
   {outputCatalogId:'FINISHED',outputItemName:finishedName},
   {outputCatalogId:'',outputItemName:finishedName},
   {outputCatalogId:'',outputItemName:finishedName,moldCode:'نامشخص'},
  ]){
   const rejected=await post(f.workflow,{...input,...attempt});
   assert.equal(rejected.status,409,await rejected.clone().text());
  }
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM inventory_movements').get().n,before);
  const key=crypto.randomUUID(),created=await create(f,{...input,outputCatalogId:'',outputItemName:declared},key);
  assert.equal((await create(f,{...input,outputCatalogId:'',outputItemName:declared},key)).id,created.id);
  const received=await receive(f,good(created.id).id);
  assert.equal(received.status,200,await received.clone().text());
  const moves=f.sql.prepare('SELECT movement_type,quantity,unit,lot_number FROM inventory_movements WHERE lot_number=? ORDER BY rowid').all(input.outputLotNumber);
  assert.deepEqual(moves.map(row=>[row.movement_type,row.quantity,row.unit,row.lot_number]),[['in',8,'عدد','OUT-LOT'],['out',8,'عدد','OUT-LOT'],['in',8,'عدد','OUT-LOT']]);
  assert.equal(f.sql.prepare("SELECT catalog_item_id FROM inventory_items WHERE warehouse_id='CLEAN' AND lot_number='OUT-LOT'").get().catalog_item_id,id);
  f.sql.exec('DROP INDEX inventory_catalog_name_unique');
  f.sql.prepare("UPDATE inventory_catalog SET name=? WHERE id='FINISHED'").run(clipName);
  const oldReceipt=await receive(f,oldRelease.id);
  assert.equal(oldReceipt.status,200,await oldReceipt.clone().text());
  assert.deepEqual({...f.sql.prepare('SELECT * FROM component_processing_batches WHERE release_id=?').get(oldRelease.id)},prior);
  ctx.user=injector;
  f.sql.exec(`INSERT INTO production_orders(id,order_code,plan_id,plan_code,product_name,bom_revision_id,bom_revision_no,work_date,target_count,responsible_name,created_by_user_id,created_by_name)
   VALUES('SYN-ORDER','SYN-ORDER','SYN-PLAN','SYN-PLAN','محصول آزمون','SYN-BOM',1,'${todayInTehran()}',1,'آزمون','test','آزمون')`);
  f.sql.prepare("INSERT INTO injection_weekly_plans(id,week_label,product_name,target_count,status,announced_by_user_id,announced_by_name,machine_code,mold_code,part_name,material_name) VALUES('WRONG','week',?,1,'approved','test','آزمون','M',?,?,'مواد')").run(finishedName,mold,clipName);
  f.sql.exec(`INSERT INTO injection_supply_links(program_row_id,order_id,bom_revision_id,catalog_item_id,source_shortage,source_lines,source_snapshot,created_by_user_id,created_by_name)
   VALUES('WRONG','SYN-ORDER','SYN-BOM','FINISHED',1,'[]','{}','test','آزمون');
   INSERT INTO injection_material_program_links(request_id,program_row_id,created_by_user_id,created_by_name) VALUES('REQ','WRONG','test','آزمون');`);
  const afterLink=await entry();
  assert.equal(afterLink.programOptions.some(row=>row.id==='WRONG'),false);
  assert.equal(afterLink.requests.find(row=>row.id==='REQ').expectedOutputName,'');
  const linked=await post(f.workflow,{...input,outputCatalogId:'',outputItemName:clipName});
  assert.equal(linked.status,409,await linked.clone().text());
  if(size==='L'){
   f.sql.exec("INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES('CAT-a9a859e2-4','ITM-4E2B5743','محصول کامل لارج','عدد')");
   const legacyFinished=await post(f.workflow,{...input,moldCode:'نامشخص',outputCatalogId:'',outputItemName:'محصول کامل لارج'});
   assert.equal(legacyFinished.status,409,await legacyFinished.clone().text());
  }
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_items WHERE catalog_item_id IN ('FINISHED','CAT-a9a859e2-4')").get().n,0);
 }
});
