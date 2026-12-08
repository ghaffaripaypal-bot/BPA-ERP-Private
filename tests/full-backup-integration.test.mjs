import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {FileBucket} from '../deployment/node-host/files.mjs';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {SeparateDiskBackupStore} from '../deployment/node-host/disk-backups.mjs';
import {productionJobHandlers,manualArchiveJobs} from '../deployment/node-host/jobs.mjs';
import {fullBackupJobs} from '../db/backups.ts';
import {restoreEncryptedBackup} from '../deployment/node-host/cloud-backups.mjs';
import {recordVerifiedBackupArtifact,BACKUP_ARTIFACT_SCHEMA} from '../app/lib/backup-artifact-catalog.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[path.dirname(require.resolve('wrangler/package.json'))]}));
async function fixture(t){
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-full-integration-')),db=new SqliteBinding(path.join(folder,'source.sqlite'));
 t.after(async()=>{db.close();await fs.rm(folder,{recursive:true,force:true});});
 await db.exec(await fs.readFile(new URL('../drizzle/0099_full_backup_runs.sql',import.meta.url),'utf8'));
 await db.exec("CREATE TABLE factory_users(id TEXT PRIMARY KEY,is_active INTEGER); INSERT INTO factory_users VALUES('usr-milad-zamani',1);CREATE TABLE user_notifications(id TEXT PRIMARY KEY,dedupe_key TEXT UNIQUE,user_id TEXT,title TEXT,detail TEXT,target_view TEXT);CREATE TABLE maintenance_backup_history(id TEXT,action TEXT,file_name TEXT,schema_version INTEGER,table_count INTEGER,record_count INTEGER,detail TEXT,created_by_user_id TEXT,created_by_name TEXT,created_at TEXT);CREATE TABLE example(id INTEGER);INSERT INTO example VALUES(7)");
 const bucket=new FileBucket(path.join(folder,'objects'));await bucket.init();await bucket.put('synthetic.txt','test');
 return {folder,db,bucket};
}
for(const fault of ['PREPARE','SNAPSHOT','ARCHIVE','PRIMARY_UPLOAD','PRIMARY_DOWNLOAD','PRIMARY_VERIFY','RECEIPT'])
 test('actual handler '+fault+' records primary failure or an independent optional Drive warning',async t=>{
  const {folder,db,bucket}=await fixture(t),disk=new SeparateDiskBackupStore(path.join(folder,'primary')),drive=new SeparateDiskBackupStore(path.join(folder,'drive'));
  const failingStore=(store,prefix)=>({upload:async(...args)=>{if(fault===prefix+'_UPLOAD')throw Error('synthetic private location');return store.upload(...args);},download:async(...args)=>{if(fault===prefix+'_DOWNLOAD')throw Error('synthetic download');const receipt=await store.download(...args);return fault===prefix+'_VERIFY'?{...receipt,sha256:'0'.repeat(64)}:receipt;},retain:(...args)=>store.retain(...args)});
  if(fault==='PREPARE')await fs.writeFile(path.join(folder,'backup-work'),'blocked');
  if(fault==='RECEIPT')await fs.mkdir(path.join(folder,'backup-status.private.json'));
  const jobs={fullBackupJobs,runDailyBackup:async()=>({})};
  const handlers=productionJobHandlers({db,bucket:fault==='SNAPSHOT'?{list:async()=>{throw Error('synthetic snapshot');}}:bucket,barrier:new OperationBarrier(),data:folder,store:failingStore(disk,'PRIMARY'),replica:failingStore(drive,'DRIVE'),encryptionKey:fault==='ARCHIVE'?'invalid':randomBytes(32).toString('base64'),applicationJobs:jobs,logger:{info(){},error(){}}});
  await assert.rejects(handlers['daily-backup']());await assert.rejects(handlers['daily-backup']());
  const rows=(await db.prepare('SELECT status,error_code FROM full_backup_runs').all()).results;
  assert.equal(rows.length,2);assert.ok(rows.every(row=>row.status==='failed'&&row.error_code==='FULL_BACKUP_'+fault+'_FAILED'));
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,1);
 });
test('a retention error reports a warning without downgrading the encrypted backup',async t=>{
 const {folder,db,bucket}=await fixture(t),store=new SeparateDiskBackupStore(path.join(folder,'primary'));
 const errors=[];
 store.retain=async()=>{throw Error('synthetic retention');};
 const handlers=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:folder,store,
  encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs,runDailyBackup:async()=>({})},
  logger:{info(){},error:code=>errors.push(code)}});
 await handlers['daily-backup']();
 assert.equal((await db.prepare('SELECT status FROM full_backup_runs').first()).status,'succeeded');
 assert.equal((await fullBackupJobs.listSuccessfulDailyBackupReceipts(db)).length,1);
 assert.deepEqual(errors,['HOST_FULL_BACKUP_RETENTION_FAILED']);
});
test('JSON export failure leaves the encrypted archive verified and keeps its own history line',async t=>{
 const {folder,db,bucket}=await fixture(t),secret='C:\\private\\synthetic-json-export',detail='خروجی JSON روزانه ناموفق بود؛ نتیجهٔ آرشیو کامل جدا ثبت می‌شود.';
 await productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:folder,store:new SeparateDiskBackupStore(path.join(folder,'primary')),encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs,runDailyBackup:async()=>{throw Error(secret);}},logger:{info(){},error(){}}})['daily-backup']();
 const row=await db.prepare('SELECT status,error_code FROM full_backup_runs').first();
 assert.equal(row.status,'succeeded');assert.equal(row.error_code,'');
 assert.equal((await db.prepare("SELECT status FROM full_backup_destinations WHERE destination='primary'").first()).status,'verified');
 const history=(await db.prepare('SELECT action,detail FROM maintenance_backup_history').all()).results;
 assert.equal(history.length,1);assert.equal(history[0].action,'auto_export_failed');assert.equal(history[0].detail,detail);
 assert.equal(history[0].detail.includes(secret),false);assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,0);
 const status=JSON.parse(await fs.readFile(path.join(folder,'backup-status.private.json'),'utf8'));
 assert.equal(status.primaryVerified,true);assert.equal(JSON.stringify(status).includes(secret),false);
});
test('JSON export failure does not relabel a later archive failure',async t=>{
 const {folder,db,bucket}=await fixture(t),secret='C:\\private\\synthetic-json-export',detail='خروجی JSON روزانه ناموفق بود؛ نتیجهٔ آرشیو کامل جدا ثبت می‌شود.';
 await assert.rejects(productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:folder,store:new SeparateDiskBackupStore(path.join(folder,'primary')),encryptionKey:'invalid',applicationJobs:{fullBackupJobs,runDailyBackup:async()=>{throw Error(secret);}},logger:{info(){},error(){}}})['daily-backup'](),error=>!String(error.message).includes(secret));
 const row=await db.prepare('SELECT status,error_code FROM full_backup_runs').first();
 assert.equal(row.status,'failed');assert.equal(row.error_code,'FULL_BACKUP_ARCHIVE_FAILED');
 const history=(await db.prepare('SELECT action,detail FROM maintenance_backup_history').all()).results;
 assert.equal(history.length,1);assert.equal(history[0].detail,detail);assert.equal(history[0].detail.includes(secret),false);
});
test('prepared applicationJobs bundle imports standalone with canonical helpers and no Node/Drive storage dependencies',async t=>{
 const {folder,db}=await fixture(t),outfile=path.join(folder,'application-jobs.mjs');
 const built=await esbuild.build({stdin:{contents:"export {fullBackupJobs,readBackupHealth,monitorBackup} from './db/backups.ts'",resolveDir:root},outfile,bundle:true,format:'esm',platform:'node',metafile:true,logLevel:'silent'});
 assert.ok(!Object.keys(built.metafile.inputs).some(name=>/cloud-backups|drive-backups|sqlite\.mjs|node_modules/.test(name)));
 const bundle=await import(pathToFileURL(outfile));assert.equal(typeof bundle.fullBackupJobs.startFullBackupRun,'function');
 const revision=db.database.prepare('SELECT total_changes() n').get().n;
 assert.equal((await bundle.readBackupHealth(db)).status,'unknown');assert.equal(db.database.prepare('SELECT total_changes() n').get().n,revision);
 await bundle.fullBackupJobs.startFullBackupRun(db,{id:'restart-running',replicaRequired:true,at:'2026-10-20T00:00:00Z'});
 assert.equal((await bundle.readBackupHealth(db,new Date('2026-10-22T00:00:00Z'))).status,'overdue');
 await bundle.fullBackupJobs.failFullBackupRun(db,'restart-running','ARCHIVE');await bundle.monitorBackup(db);await bundle.monitorBackup(db);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,1);
});
test('actual handler retry after reopened persisted failure succeeds and its encrypted copy restores real synthetic rows',async t=>{
 const {folder,db,bucket}=await fixture(t),store=new SeparateDiskBackupStore(path.join(folder,'primary')),replica=new SeparateDiskBackupStore(path.join(folder,'drive')),encryptionKey=randomBytes(32).toString('base64');
 const options={db,bucket,barrier:new OperationBarrier(),data:folder,store,replica,encryptionKey,logger:{info(){},error(){}}};
 const sample=path.join(folder,'prior-archive.bin');
 await fs.writeFile(sample,'synthetic fixture');
 const priorKeys=['01','02','03'].map(day=>'full/production/daily-2025-01-'+day+'T21-00-00.000Z.bpaenc');
 const manualKey='full/production/manual-2025-01-01T21-00-00.000Z.bpaenc';
 for(const key of [...priorKeys,manualKey])await store.upload(sample,key);
 await assert.rejects(productionJobHandlers({...options,encryptionKey:'invalid',applicationJobs:{fullBackupJobs,runDailyBackup:async()=>({})}})['daily-backup']());
 assert.notEqual(await store.size(priorKeys[0]),null);
 // New handler instance models restarted in-process state; evidence lives in SQLite.
 await productionJobHandlers({...options,applicationJobs:{fullBackupJobs,runDailyBackup:async()=>({})}})['daily-backup']();
 for(const key of [...priorKeys,manualKey])assert.notEqual(await store.size(key),null);
 const statuses=(await db.prepare('SELECT status FROM full_backup_runs ORDER BY rowid').all()).results;
 assert.deepEqual(statuses.map(row=>row.status),['failed','succeeded']);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM user_notifications').first()).n,1);
 const status=JSON.parse(await fs.readFile(path.join(folder,'backup-status.private.json'),'utf8'));
 assert.equal(status.primaryVerified,true);assert.equal(status.googleDriveVerified,false);assert.equal(status.googleDriveMode,'manual-only');
 await store.download(status.key,path.join(folder,'restore.bpaenc'));
 assert.equal((await restoreEncryptedBackup(path.join(folder,'restore.bpaenc'),path.join(folder,'restored'),encryptionKey,status.sha256)).ok,true);
 const copied=new SqliteBinding(path.join(folder,'restored','erp.sqlite'),{readonly:true});
 assert.equal((await copied.prepare('SELECT id FROM example').first()).id,7);copied.close();
});
test('daily retention counts only two successfully recorded and available archives',async t=>{
 const {folder,db,bucket}=await fixture(t),store=new SeparateDiskBackupStore(path.join(folder,'primary'));
 const handlers=productionJobHandlers({db,bucket,barrier:new OperationBarrier(),data:folder,store,
  encryptionKey:randomBytes(32).toString('base64'),applicationJobs:{fullBackupJobs,runDailyBackup:async()=>({})},logger:{info(){},error:code=>{throw Error('UNEXPECTED_JOB_ERROR:'+code);}}});
 async function daily(at){
  const clock=t.mock.timers;
  clock.enable({apis:['Date'],now:new Date(at)});
  try{await handlers['daily-backup']();}finally{clock.reset();}
  return 'full/production/daily-'+at.replaceAll(':','-')+'.bpaenc';
 }
 const first=await daily('2026-10-10T21:00:00.000Z');
 const second=await daily('2026-10-12T21:00:00.000Z');
 const unverified='full/production/daily-2026-10-14T21-00-00.000Z.bpaenc';
 const manual='full/production/manual-synthetic.bpaenc';
 await store.upload(store.target(second),unverified);
 await store.upload(store.target(second),manual);
 const third=await daily('2026-10-16T21:00:00.000Z');
 assert.equal(await store.size(first),null);
 assert.notEqual(await store.size(second),null,'a file without a successful run does not displace a verified archive');
 assert.notEqual(await store.size(third),null);
 assert.notEqual(await store.size(manual),null);
 assert.notEqual(await store.size(unverified),null,'unindexed files are outside automatic removal');

 // An invalid receipt for a newer archive must not evict the available older one.
 await fs.writeFile(store.target(third)+'.json','{}');
 const fourth=await daily('2026-10-18T21:00:00.000Z');
 assert.notEqual(await store.size(second),null);
 assert.notEqual(await store.size(fourth),null);
 assert.notEqual(await store.size(third),null,'unexpected evidence is left intact');
});
test('backup GET denies unauthorized and lists only metadata without reading archive or JSON contents',async t=>{
 const {folder,db}=await fixture(t);let permitted=true,listed=0;
 globalThis.__fullBackupRouteTest={db,can:()=>permitted,files:{list:async()=>{listed++;return {objects:[{key:'backups/daily/synthetic.json',uploaded:new Date(),customMetadata:{}}],truncated:false};},get:async()=>{throw Error('GET_MUST_NOT_OPEN_CONTENT');}}};
 t.after(()=>{delete globalThis.__fullBackupRouteTest;});
 const outfile=path.join(folder,'route.mjs');
 await esbuild.build({entryPoints:[path.join(root,'app/api/admin/backups/route.ts')],outfile,bundle:true,format:'esm',platform:'node',logLevel:'silent',plugins:[{name:'isolated-bindings',setup(build){
  build.onResolve({filter:/^(cloudflare:workers|\.\.\/\.\.\/\.\.\/\.\.\/db(?:\/auth|\/audit)?)$/},args=>({path:args.path,namespace:'test-stub'}));
  build.onLoad({filter:/.*/,namespace:'test-stub'},args=>({contents:args.path==='cloudflare:workers'?"export const env={get BPA_FILES(){return globalThis.__fullBackupRouteTest.files}}":args.path.endsWith('/auth')?"export const requireSessionUser=async()=>({id:'synthetic'});export const hasRolePermission=async()=>globalThis.__fullBackupRouteTest.can()":args.path.endsWith('/audit')?"export const writeAudit=async()=>{}":"export const getD1=()=>globalThis.__fullBackupRouteTest.db"}));
 }}]});
 const route=await import(pathToFileURL(outfile));let response=await route.GET(new Request('http://copy/api/admin/backups'));
 assert.equal(response.status,200);const data=await response.json();assert.equal(data.health.status,'unknown');assert.equal(data.historyArtifactKind,'legacy-local-json');assert.equal(data.healthArtifactKind,'full-encrypted-backup');
 const readCount=listed;permitted=false;response=await route.GET(new Request('http://copy/api/admin/backups'));assert.equal(response.status,403);assert.equal(listed,readCount);
 permitted=true;globalThis.__fullBackupRouteTest.files.list=async()=>{throw Error('synthetic store unavailable');};
 response=await route.GET(new Request('http://copy/api/admin/backups'));assert.equal(response.status,200);
 const unavailable=await response.json();assert.equal(unavailable.health.status,'unknown');assert.equal(unavailable.historyError,'');assert.equal(listed,0);
});
test('release preparation exact applicationJobs entry bundles and imports all tracking APIs without new flat runtime files',async t=>{
 const {folder}=await fixture(t);
 const {buildLiaraApplicationBundles}=await import('../scripts/lib/liara-application-bundles.mjs');
 await fs.writeFile(path.join(folder,'environment.mjs'),'export const env={};');
 await buildLiaraApplicationBundles({root,stage:folder});
 const {applicationJobs}=await import(pathToFileURL(path.join(folder,'application-jobs.mjs')));
 for(const method of ['startFullBackupRun','recordFullBackupArchive','verifyFullBackupDestination','finishFullBackupRun','failFullBackupRun','notifyFullBackupFailure','listSuccessfulDailyBackupReceipts'])assert.equal(typeof applicationJobs.fullBackupJobs[method],'function');
 assert.equal(applicationJobs.fullBackupJobs.DAILY_FULL_BACKUP_LIMIT,2);
 assert.equal(typeof applicationJobs.runLeaveRequestSms,'function');
});

test('manual Drive endpoint requires owner and record permission; errors are explicit and leave daily evidence unchanged',async t=>{
 const {folder,db}=await fixture(t),calls=[];
 const item={id:'MANUAL-COPY-SOURCE',runId:'',kind:'daily',key:'full/production/daily-2026-11-06T00-00-00.000Z.bpaenc',bytes:100,sha256:'a'.repeat(64),createdAt:'2026-11-06T00:00:00.000Z',tableCount:1,recordCount:1,objectCount:0};
 await recordVerifiedBackupArtifact(db,item);
 // JK4: backup copy needs the system-owner role with the explicit monthly-plan grant, not a user id.
 const owner={id:'usr-milad-zamani',displayName:'synthetic',roleTitle:'ممیز جامع سامانه',permissions:['plan','plan:monthly'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1,canDelete:1,canExport:1,canPrint:1}))};
 const state={db,user:{...owner},record:true,drive:{copy:async value=>{calls.push(value);return {verified:true,bytes:value.bytes,sha256:value.sha256};}}};
 globalThis.__manualDriveRoute=state;t.after(()=>{delete globalThis.__manualDriveRoute;});
 const outfile=path.join(folder,'manual-drive-route.mjs');
 await esbuild.build({entryPoints:[path.join(root,'app/api/admin/backups/route.ts')],outfile,bundle:true,format:'esm',platform:'node',logLevel:'silent',plugins:[{name:'manual-drive-bindings',setup(build){
  build.onResolve({filter:/^(cloudflare:workers|\.\.\/\.\.\/\.\.\/\.\.\/db(?:\/auth|\/audit)?)$/},args=>({path:args.path,namespace:'test-stub'}));
  build.onLoad({filter:/.*/,namespace:'test-stub'},args=>({contents:args.path==='cloudflare:workers'?"export const env={get BPA_BACKUP_DRIVE(){return globalThis.__manualDriveRoute.drive}}":args.path.endsWith('/auth')?"export const requireSessionUser=async()=>globalThis.__manualDriveRoute.user;export const hasRolePermission=async(_u,_v,op)=>op!=='record'||globalThis.__manualDriveRoute.record":args.path.endsWith('/audit')?"export const writeAudit=async()=>{if(globalThis.__manualDriveRoute.failAudit)throw Error('private audit failure')}":"export const getD1=()=>globalThis.__manualDriveRoute.db"}));
 }}]});
 const route=await import(pathToFileURL(outfile));
 const post=(id=item.id)=>route.POST(new Request('https://copy/api/admin/backups',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'copy-drive',id})}));
 state.user={id:'someone-else',displayName:'synthetic',roleTitle:'مدیر تولید',permissions:[]};assert.equal((await post()).status,403);state.user={...owner};state.record=false;assert.equal((await post()).status,403);state.record=true;
 assert.equal(calls.length,0);assert.equal((await post('../unindexed')).status,404);
 const before=db.database.prepare('SELECT total_changes() n').get().n;
 const response=await post();assert.equal(response.status,200);assert.equal((await response.json()).verified,true);assert.deepEqual(calls[0],{key:item.key,bytes:item.bytes,sha256:item.sha256});
 state.failAudit=true;const auditFailure=await post();assert.equal(auditFailure.status,200);const auditResult=await auditFailure.json();assert.equal(auditResult.verified,true);assert.match(auditResult.warning,/ثبت.*رویداد/);state.failAudit=false;
 state.drive={copy:async()=>{throw Error('DRIVE_BACKUP_AUTH_FAILED');}};
 const auth=await post();assert.equal(auth.status,503);assert.match((await auth.json()).error,/اتصال.*Google Drive.*منقضی|Google Drive.*لغو/);
 state.drive={copy:async()=>{throw Error('private-secret-token');}};
 const failed=await post();assert.equal(failed.status,503);assert.doesNotMatch(await failed.text(),/private-secret/);
 state.drive=undefined;const unavailable=await post();assert.equal(unavailable.status,503);assert.match((await unavailable.json()).error,/تنظیم/);
 assert.equal(db.database.prepare('SELECT total_changes() n').get().n,before,'manual copy never changes daily receipts, history, or stock');
 const listing=await route.GET(new Request('https://copy/api/admin/backups'));assert.equal((await listing.json()).manualDriveConfigured,false);
});

for(const fault of ['none','capacity','verify'])test('manual archive returns before exclusive snapshot, deduplicates and verifies: '+fault,async t=>{
 const {folder,db,bucket}=await fixture(t);
 const barrier=new OperationBarrier(),store=new SeparateDiskBackupStore(path.join(folder,'volume'));
 await db.exec(BACKUP_ARTIFACT_SCHEMA);
 await db.exec("CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,summary TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT)");
 if(fault==='capacity')store.assertUploadCapacity=async()=>{throw Object.assign(Error('no space'),{code:'ENOSPC'});};
 const original=store.download.bind(store);
 if(fault==='verify')store.download=async(...args)=>({...await original(...args),sha256:'invalid'});
 let uploads=0;
 const upload=store.upload.bind(store);store.upload=(...args)=>{uploads++;return upload(...args);};
 const key=randomBytes(32).toString('base64');
 const scratch=path.join(folder,'manual-backup-work'),unrelated=randomUUID();
 await fs.mkdir(path.join(scratch,unrelated),{recursive:true});
 const jobs=manualArchiveJobs({db,bucket,barrier,data:folder,store,encryptionKey:key,tracking:{recordVerifiedBackupArtifact}});
 const id=randomUUID(),user={id:'owner',displayName:'مالک'};
 await barrier.run(async()=>{
  const first=await jobs.start(id,user);assert.equal(first.state,'running');
  assert.deepEqual(await jobs.start(id,user),first);
  assert.deepEqual(await jobs.start(randomUUID(),user),first);
 });
 let result;
 const deadline=Date.now()+30000;
 do{
  result=await jobs.status();
  if(result?.state!=='running')break;
  await new Promise(resolve=>setTimeout(resolve,25));
 }while(Date.now()<deadline);
 assert.equal(result.state,fault==='none'?'verified':'failed');
 assert.equal(uploads,fault==='capacity'?0:1);
 assert.equal(db.database.prepare('SELECT COUNT(*) n FROM full_backup_artifacts').get().n,fault==='none'?1:0);
 assert.deepEqual(await jobs.start(id,user),result);
 assert.equal(db.database.prepare('SELECT COUNT(*) n FROM audit_events WHERE created_by_user_id=?').get(user.id).n,1);
 if(fault==='none'){
  const target=await fs.mkdtemp(path.join(folder,'restore-'));
  const row=db.database.prepare("SELECT * FROM full_backup_artifacts WHERE kind='manual'").get();
  assert.equal(row.id,result.artifactId);
  await restoreEncryptedBackup(store.target(row.object_key),path.join(target,'verified'),key,row.sha256);
 }else assert.equal(result.code,fault==='capacity'?'NO_SPACE':'VERIFY_FAILED');
 assert.deepEqual(await fs.readdir(scratch),[unrelated]);
});
