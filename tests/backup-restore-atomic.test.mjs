import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { prepareBackupRestore, BackupValidationError } from '../app/lib/backup-restore-plan.mjs';

const root = new URL('../', import.meta.url);
const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const compile = source => ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
let engineSource=readFileSync(new URL('db/backups.ts',root),'utf8');
for(const dependency of ['../app/lib/full-backup-health.mjs','../deployment/node-host/full-backup-runs.mjs'])
  engineSource=engineSource.replace(`'${dependency}'`,JSON.stringify(new URL(dependency,new URL('db/backups.ts',root)).href));
const engineUrl = moduleUrl(compile(engineSource));
const engine = await import(engineUrl);
let database, beforeBatch, batches, r2Deletes;
function adapter() {
  return { prepare(sql) { let args=[]; return { sql, bind(...values){args=values;return this;},
    async all(){return {results:database.prepare(sql).all(...args)};}, async first(){return database.prepare(sql).get(...args)??null;},
    async run(){return /^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)?{results:database.prepare(sql).all(...args),meta:{changes:0}}:{results:[],meta:{changes:database.prepare(sql).run(...args).changes}};}
  }; }, async batch(statements) {
    batches++; if(beforeBatch&&statements.some(s=>s.sql.includes('BACKUP_RESTORE_CONFLICT'))){const hook=beforeBatch;beforeBatch=null;await hook();}
    database.exec('BEGIN'); try {const results=[];for(const statement of statements)results.push(await statement.run());database.exec('COMMIT');return results;}catch(error){database.exec('ROLLBACK');throw error;}
  }};
}
function setup(full=false) {
  database?.close(); database=new DatabaseSync(':memory:');database.exec('PRAGMA foreign_keys=ON'); beforeBatch=null;batches=0;r2Deletes=0;
  if(full)for(const file of readdirSync(new URL('drizzle/',root)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort())database.exec(readFileSync(new URL(`drizzle/${file}`,root),'utf8'));
  else database.exec(`CREATE TABLE parent(id TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE child(id TEXT PRIMARY KEY,parent_id TEXT NOT NULL REFERENCES parent(id) ON DELETE RESTRICT,value TEXT NOT NULL);
    CREATE TABLE factory_users(id TEXT PRIMARY KEY, secret TEXT NOT NULL); INSERT INTO factory_users VALUES('KEEP','test-only-secret');
    INSERT INTO parent VALUES('P','current'); INSERT INTO child VALUES('C','P','current-child');`);
  return adapter();
}
test('backup snapshot reads every operational table within one transaction and excludes accounts',async()=>{
  const d1=setup();const snapshot=await engine.createBackupSnapshot(d1,'test');
  assert.equal(batches,1);assert.deepEqual(snapshot.tables,['child','parent']);assert.equal(snapshot.schemaVersion,57);assert.ok(!JSON.stringify(snapshot).includes('test-only-secret'));
});
test('restore protects unknown-Lot receipts and book settlement while replacing ordinary stock rows',async()=>{
 const d1=setup(true);
 database.exec(`INSERT INTO inventory_items(id,warehouse_id,item_name,current_qty) VALUES('RETURN','RAW','ماده',12),('ORDINARY','RAW','ماده',9);
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name,delivered_kg) VALUES('BOOK','REF','1405/08/25','M','ORDINARY','ماده',25,'U','نام',13);
 INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name,delivered_kg,delivery_original_kg,consumed_kg,status)
 VALUES('REISSUED','RE-REF','1405/08/25','M','RETURN','ماده',2,'U','نام',2,2,2,'consumed');
 INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name)
 VALUES('RECEIPT','injection','confirm_report_return','workflow','REPORT','برگشت','{"physicalLotStatus":"unknown","settlements":[{"requestId":"BOOK"}]}','G','انباردار');
 INSERT INTO injection_return_stock_origins(item_id,return_audit_id) VALUES('RETURN','RECEIPT');`);
 const current=await engine.createBackupSnapshot(d1,'test');
 const missing=structuredClone(current);missing.data.injection_return_stock_origins=[];
 await assert.rejects(prepareBackupRestore(d1,missing,current,current.tables),/تسویهٔ دفتری/);
 const rewound=structuredClone(current);rewound.data.injection_material_requests[0].delivered_kg=25;
 await assert.rejects(prepareBackupRestore(d1,rewound,current,current.tables),/تسویهٔ دفتری/);
 const fakeAvailable=structuredClone(current), reissue=fakeAvailable.data.injection_material_requests.find(row=>row.id==='REISSUED');
 reissue.delivered_kg=3;reissue.status='in_use';
 await assert.rejects(prepareBackupRestore(d1,fakeAvailable,current,current.tables),/تسویهٔ دفتری/);
 const valid=structuredClone(current);valid.data.inventory_items.find(row=>row.id==='ORDINARY').current_qty=11;
 await d1.batch((await prepareBackupRestore(d1,valid,current,current.tables)).statements);
 assert.deepEqual(database.prepare('SELECT current_qty FROM inventory_items ORDER BY id').all().map(row=>row.current_qty),[11,12]);
 assert.equal(database.prepare('SELECT return_audit_id FROM injection_return_stock_origins').get().return_audit_id,'RECEIPT');
});
test('legacy injection request snapshots retain unknown softener and cannot erase newer values',async()=>{
 const d1=setup(true);database.exec("INSERT INTO injection_material_requests(id,request_no,request_date,machine_code,material_item_id,material_name,requested_kg,requested_by_user_id,requested_by_name) VALUES('REQ-OLD','R1','1405/08/19','M','MAT','مواد',1,'U','نام')");
 let current=await engine.createBackupSnapshot(d1,'test'),target=structuredClone(current);delete target.data.injection_material_requests[0].softener_weight_grams;
 const plan=await prepareBackupRestore(d1,target,current,current.tables);await d1.batch(plan.statements);
 assert.equal(database.prepare('SELECT softener_weight_grams AS n FROM injection_material_requests').get().n,null);
 database.prepare('UPDATE injection_material_requests SET softener_weight_grams=25 WHERE id=?').run('REQ-OLD');current=await engine.createBackupSnapshot(d1,'test');
 await assert.rejects(prepareBackupRestore(d1,target,current,current.tables),/نرم‌کننده/);assert.equal(database.prepare('SELECT softener_weight_grams AS n FROM injection_material_requests').get().n,25);
 const emptyTarget=structuredClone(target);emptyTarget.data.injection_material_requests=[];
 await assert.rejects(prepareBackupRestore(d1,emptyTarget,current,current.tables),/نرم‌کننده/);assert.equal(database.prepare('SELECT softener_weight_grams AS n FROM injection_material_requests').get().n,25);
});
test('valid parent and child restore is one transaction and preserves protected users',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);
  target.data.parent[0].value='old';target.data.child[0].value='old-child';
  const plan=await prepareBackupRestore(d1,target,current,current.tables);await d1.batch(plan.statements);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'old');assert.equal(database.prepare('SELECT value FROM child').get().value,'old-child');
  assert.equal(database.prepare('SELECT secret FROM factory_users').get().secret,'test-only-secret');
});
test('late duplicate-key failure rolls back earlier deletes and inserts',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);
  target.data.parent[0].value='old';target.data.child.push({...target.data.child[0],value:'duplicate'});
  const plan=await prepareBackupRestore(d1,target,current,current.tables);
  await assert.rejects(d1.batch(plan.statements),/UNIQUE/);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'current');assert.equal(database.prepare('SELECT value FROM child').get().value,'current-child');
});
test('incomplete tables, unknown columns and invalid rows are rejected before mutation',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');
  for(const modify of [snapshot=>delete snapshot.data.child,snapshot=>snapshot.data.parent.push(null),snapshot=>snapshot.data.parent[0].extra='x',snapshot=>snapshot.data.parent[0].value=null]){
    const target=structuredClone(current);modify(target);await assert.rejects(prepareBackupRestore(d1,target,current,current.tables),BackupValidationError);
  }
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'current');
});
test('restore refuses concurrent value changes even when row counts remain identical',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);target.data.parent[0].value='old';
  const plan=await prepareBackupRestore(d1,target,current,current.tables);beforeBatch=()=>database.exec("UPDATE child SET value='new-operation'");
  await assert.rejects(d1.batch(plan.statements),/malformed JSON/);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'current');assert.equal(database.prepare('SELECT value FROM child').get().value,'new-operation');
});
test('unchanged locked definitions are retained; changing a locked definition fails atomically',async()=>{
  const d1=setup();database.exec("CREATE TABLE controlled(id TEXT PRIMARY KEY,value TEXT NOT NULL);INSERT INTO controlled VALUES('D','locked');CREATE TRIGGER keep_definition BEFORE DELETE ON controlled BEGIN SELECT RAISE(ABORT,'QC_DEFINITION_LOCKED');END;");
  const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);target.data.parent[0].value='old';
  await d1.batch((await prepareBackupRestore(d1,target,current,current.tables)).statements);
  const next=await engine.createBackupSnapshot(d1,'test');const changed=structuredClone(next);changed.data.controlled[0].value='other';changed.data.parent[0].value='new-parent';
  await assert.rejects(d1.batch((await prepareBackupRestore(d1,changed,next,next.tables)).statements),/QC_DEFINITION_LOCKED/);
  assert.equal(database.prepare('SELECT value FROM parent').get().value,'old');
});
test('many rows use bounded JSON chunks without one statement per row',async()=>{
  const d1=setup();const current=await engine.createBackupSnapshot(d1,'test');const target=structuredClone(current);
  target.data.child=Array.from({length:1500},(_,i)=>({id:`C${i}`,parent_id:'P',value:'x'.repeat(180)}));
  const plan=await prepareBackupRestore(d1,target,current,current.tables);assert.ok(plan.statements.length<20);await d1.batch(plan.statements);
  assert.equal(database.prepare('SELECT COUNT(*) n FROM child').get().n,1500);
});

async function apiFixture() {
  const d1=setup(true);const objects=new Map();let corruptRead=false;
  const files={async put(key,text,options){objects.set(key,{text,metadata:options.customMetadata,uploaded:new Date()});},async get(key){const object=objects.get(key);return object?{text:async()=>corruptRead?'corrupt':object.text}:null;},async list({prefix}){return {objects:[...objects].filter(([key])=>key.startsWith(prefix)).map(([key,item])=>({key,customMetadata:item.metadata,uploaded:item.uploaded})),truncated:false};},async delete(keys){r2Deletes++;for(const key of keys)objects.delete(key);}};
  globalThis.__backupRouteTest={d1,files};
  let source=readFileSync(new URL('app/api/admin/backups/route.ts',root),'utf8')
    .replaceAll('"cloudflare:workers"',JSON.stringify(moduleUrl('export const env = { get BPA_FILES(){return globalThis.__backupRouteTest.files;} };')))
    .replaceAll('"../../../../db"',JSON.stringify(moduleUrl('export const getD1=()=>globalThis.__backupRouteTest.d1;')))
    .replaceAll('"../../../../db/auth"',JSON.stringify(moduleUrl('export const requireSessionUser=async()=>({id:"usr-milad-zamani",displayName:"test",roleTitle:"ممیز جامع سامانه",permissions:["plan","plan:monthly"].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1,canDelete:1,canExport:1,canPrint:1}))});export const hasRolePermission=async()=>true;')))
    .replaceAll('"../../../../db/audit"',JSON.stringify(moduleUrl('export const writeAudit=async()=>{};')))
    .replaceAll('"../../../../db/backups"',JSON.stringify(engineUrl))
    .replaceAll('"../../../lib/monthly-plan-policy.mjs"',JSON.stringify(new URL('app/lib/monthly-plan-policy.mjs',root).href))
    .replaceAll('"../../../lib/report-time.mjs"',JSON.stringify(new URL('app/lib/report-time.mjs',root).href))
    .replaceAll('"../../../lib/daily-work-report.mjs"',JSON.stringify(new URL('app/lib/daily-work-report.mjs',root).href))
    .replaceAll('"../../../lib/backup-restore-plan.mjs"',JSON.stringify(new URL('app/lib/backup-restore-plan.mjs',root).href));
  source=source.replace("'../../../lib/backup-artifact-catalog.mjs'",JSON.stringify(new URL('app/lib/backup-artifact-catalog.mjs',root).href));
  // A data URL has no relative import base; keep all actual helper modules.
  source=source.replace(/(['"])(\.\.\/\.\.\/\.\.\/lib\/[^'"\n]+\.mjs)\1/g,(_,q,p)=>JSON.stringify(new URL(p,new URL('app/api/admin/backups/route.ts',root)).href));
  return {api:await import(moduleUrl(compile(source))),d1,objects,corrupt(){corruptRead=true;}};
}
const post=(api,payload)=>api.POST(new Request('http://localhost/api/admin/backups',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}));
test('backup GET listing performs no schema, token, export or retention mutation',async()=>{
  const {api}=await apiFixture();const result=await api.GET(new Request('http://localhost/api/admin/backups'));
  assert.equal(result.status,200);assert.equal(batches,0);assert.equal(r2Deletes,0);
  assert.equal((await api.GET(new Request('http://localhost/api/admin/backups?action=export'))).status,405);
  assert.equal(database.prepare('SELECT COUNT(*) n FROM maintenance_reset_tokens').get().n,0);
});
test('restore API verifies its safety copy and consumes authorization in the same transaction',async()=>{
  const {api}=await apiFixture();const exported=await post(api,{action:'export'});assert.equal(exported.status,200);const data=await exported.json();
  const response=await post(api,{action:'restore',confirmation:'بازیابی BPA',backup:data.backup,resetToken:data.resetToken});
  const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.restored,true);assert.ok(result.safetyKey);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM maintenance_reset_tokens WHERE used_at<>''").get().n,1);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='backup_restore'").get().n,1);
});
test('stored backup is prepared through POST while GET remains read-only',async()=>{
  const {api,objects}=await apiFixture();assert.equal((await post(api,{action:'export'})).status,200);
  const key=[...objects.keys()][0];const response=await post(api,{action:'stored',key});const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.backup.system,'BPA ERP');assert.ok(result.resetToken);
  assert.equal((await api.GET(new Request(`http://localhost/api/admin/backups?action=stored&key=${encodeURIComponent(key)}`))).status,405);
});
test('restore API leaves data and authorization untouched if the safety copy cannot be verified',async()=>{
  const {api,corrupt}=await apiFixture();const data=await (await post(api,{action:'export'})).json();corrupt();
  const response=await post(api,{action:'restore',confirmation:'بازیابی BPA',backup:data.backup,resetToken:data.resetToken});
  assert.equal(response.status,503);assert.equal(database.prepare("SELECT COUNT(*) n FROM maintenance_reset_tokens WHERE used_at<>''").get().n,0);
  assert.equal(database.prepare("SELECT COUNT(*) n FROM maintenance_backup_history WHERE action='restore'").get().n,0);
});


test('full in-app restore preserves current immutable SMS attempt while replacing ordinary purchase fields',async()=>{
 const d1=setup(true);database.exec("INSERT OR IGNORE INTO factory_users(id,username,display_name,role_title) VALUES('usr-saghian','stage-fixture','fixture','fixture');INSERT INTO purchase_requests(id,request_no,subject,status,requested_by_user_id,requested_by_name) VALUES('P-1','DRK-1','current','approved','fixture','fixture');INSERT INTO purchase_request_history(id,purchase_request_id,request_no,action,before_data,after_data,created_by_user_id,created_by_name) VALUES('H-1','P-1','DRK-1','approve','{\"status\":\"pending\"}','{\"status\":\"approved\"}','usr-milad-zamani','fixture')");
 const target=await engine.createBackupSnapshot(d1,'fixture');target.data.purchase_requests.find(r=>r.id==='P-1').subject='restored';
 const key='purchase-stage:P-1:H-1:buyer:1:usr-saghian',stamp='2026-10-20T06:00:00.000Z';
 database.prepare("INSERT INTO purchase_stage_reminder_claims VALUES(?,'P-1','H-1','buyer','usr-saghian',1,?)").run(key,stamp);
 for(const status of ['attempted','accepted'])database.prepare("INSERT INTO purchase_stage_reminder_events VALUES(?,?,'P-1',?,'',?)").run(key+':'+status,key,status,stamp);
 const before=database.prepare('SELECT * FROM purchase_stage_reminder_events ORDER BY id').all(),current=await engine.createBackupSnapshot(d1,'fixture');
 const plan=await prepareBackupRestore(d1,target,current,current.tables);await d1.batch(plan.statements);
 assert.equal(database.prepare("SELECT subject FROM purchase_requests WHERE id='P-1'").get().subject,'restored');
 assert.deepEqual(database.prepare('SELECT * FROM purchase_stage_reminder_events ORDER BY id').all(),before);
 assert.equal(database.prepare('SELECT COUNT(*) n FROM purchase_stage_reminder_claims').get().n,1);
 assert.throws(()=>database.prepare("INSERT INTO purchase_stage_reminder_claims VALUES(?,'P-1','H-1','buyer','usr-saghian',1,?)").run(key,stamp),/UNIQUE/);
 assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(),[]);
});
