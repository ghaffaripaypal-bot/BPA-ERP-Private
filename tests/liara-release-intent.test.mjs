import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const helperUrl=new URL('../scripts/lib/liara-release-intent.mjs',import.meta.url);
const load=()=>import(helperUrl.href);
test('release intent helper exists before deployment integration',async()=>{
 assert.equal(await fs.access(helperUrl).then(()=>true,()=>false),true,'missing independent release intent implementation');
});
test('stage hashes reject offline copy divergence and any later reviewed-file mutation',async()=>{
 const {snapshotStage,assertStageFrozen,releasePaths}=await load(),stage=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-intent-'));
 try{
  for(const name of releasePaths){await fs.mkdir(path.dirname(path.join(stage,name)),{recursive:true});await fs.writeFile(path.join(stage,name),name==='private-config.json'?JSON.stringify({version:'0.22.89'}):'reviewed:'+name);}
  for(const name of releasePaths){await fs.mkdir(path.dirname(path.join(stage,'app-code',name)),{recursive:true});await fs.copyFile(path.join(stage,name),path.join(stage,'app-code',name));}
  const snapshot=await snapshotStage(stage);
  await assertStageFrozen(stage,snapshot);
  await fs.writeFile(path.join(stage,'app-code/routes.mjs'),'different');
  await assert.rejects(snapshotStage(stage),/STAGE_COPY_DIVERGED/);
  await fs.writeFile(path.join(stage,'app-code/routes.mjs'),'reviewed:routes.mjs');
  await fs.writeFile(path.join(stage,'routes.mjs'),'later');
  await fs.writeFile(path.join(stage,'app-code/routes.mjs'),'later');
  await assert.rejects(assertStageFrozen(stage,snapshot),/STAGE_CHANGED/);
  const refreshed=await snapshotStage(stage);await fs.writeFile(path.join(stage,'Dockerfile'),'changed upload context');
  await assert.rejects(assertStageFrozen(stage,refreshed),/STAGE_CHANGED/);
 }finally{await fs.rm(stage,{recursive:true,force:true});}
});
test('content addressed intent validates independent backup identity, full path set and exact content',async()=>{
 const {createIntent,validateIntent,releasePaths,digestText}=await load();
 const hashes=Object.fromEntries(releasePaths.map(name=>[name,'a'.repeat(64)]));
 const backup={restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)};
 const prepared=createIntent({version:'0.22.89',commit:'c'.repeat(40),hashes,backup});
 assert.deepEqual(validateIntent(prepared.text,prepared.id),prepared.intent);
 assert.throws(()=>validateIntent(prepared.text+' ',prepared.id),/INTENT_DIGEST/);
 for(const change of [i=>delete i.artifactHashes['routes.mjs'],i=>i.artifactHashes['../secret']='d'.repeat(64),i=>i.backup.restored=false,i=>i.commit='unknown',i=>i.requiredMigrations=[]]){
  const altered=structuredClone(prepared.intent);change(altered);const text=JSON.stringify(altered);
  assert.throws(()=>validateIntent(text,digestText(text)),/INTENT_/);
 }
});
test('private immutable intent persistence is idempotent and refuses conflicts or symlinks',async()=>{
 const {persistIntent,createIntent,releasePaths}=await load(),directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-intent-store-'));
 const prepared=createIntent({version:'0.22.89',commit:'c'.repeat(40),hashes:Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)])),backup:{restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)}});
 try{
  assert.equal((await persistIntent(directory,prepared)).id,prepared.id);
  assert.equal((await persistIntent(directory,prepared)).id,prepared.id);
  await fs.writeFile(path.join(directory,prepared.id+'.json'),'conflict');
  await assert.rejects(persistIntent(directory,prepared),/INTENT_CONFLICT/);
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});
test('runtime verifier returns distinct safe failures and exact full manifest match',async()=>{
 const {verifyRuntime,createIntent,releasePaths}=await load(),directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-runtime-'));
 const crypto=await import('node:crypto'),hashes={};
 try{
  for(const name of releasePaths){const content=name==='private-config.json'?JSON.stringify({version:'0.22.89'}):name;await fs.mkdir(path.dirname(path.join(directory,name)),{recursive:true});await fs.writeFile(path.join(directory,name),content);hashes[name]=crypto.createHash('sha256').update(content).digest('hex');}
  const prepared=createIntent({version:'0.22.89',commit:'c'.repeat(40),hashes,backup:{restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)}});
  const environment={BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'};
  assert.equal((await verifyRuntime(prepared.intent,{directory,environment})).matched,true);
  assert.equal((await verifyRuntime({...prepared.intent,version:'0.22.90'},{directory,environment})).reason,'version-mismatch');
  assert.equal((await verifyRuntime(prepared.intent,{directory,environment:{...environment,BPA_PRODUCTION_ENABLED:'1'}})).reason,'maintenance-environment');
  await fs.writeFile(path.join(directory,'routes.mjs'),'secret raw content');
  const mismatch=await verifyRuntime(prepared.intent,{directory,environment});assert.equal(mismatch.reason,'hash-mismatch');assert.equal(mismatch.file,'routes.mjs');assert.ok(!JSON.stringify(mismatch).includes('secret'));
  await fs.unlink(path.join(directory,'routes.mjs'));
  assert.equal((await verifyRuntime(prepared.intent,{directory,environment})).reason,'missing-file');
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});
test('serialized intent scripts operate on synthetic FS and retain independent proof on failed match',async()=>{
 const {createIntent,releasePaths,persistIntentScript,verifyIntentScript}=await load();
 const vm=await import('node:vm'),crypto=await import('node:crypto'),directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-remote-'));
 const prepared=createIntent({version:'0.22.89',commit:'c'.repeat(40),hashes:Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)])),backup:{restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)}});
 const redirect=name=>typeof name==='string'&&/^[/\\]app[/\\]/.test(name)?path.join(directory,name.slice(4)):name;
 const fakeFs=new Proxy(fs,{get:(target,key)=>typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
 const outputs=[],context={Buffer,require:name=>({'node:fs/promises':fakeFs,'node:path':path,'node:crypto':crypto}[name]),process:{env:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'},getuid:()=>1000},console:{log:value=>outputs.push(value)}};
 try{
  await vm.runInNewContext(persistIntentScript(prepared),context);assert.equal(JSON.parse(outputs.pop().slice(19)).persisted,true);
  await vm.runInNewContext(verifyIntentScript(prepared.id),context);const failed=JSON.parse(outputs.pop().slice(19));assert.equal(failed.reason,'missing-file');assert.equal(failed.intent,prepared.id);
  const saved=JSON.parse(await fs.readFile(path.join(directory,'data/maintenance/prepared-releases',prepared.id+'.json'),'utf8'));
  assert.deepEqual(saved.artifactHashes,prepared.intent.artifactHashes);assert.deepEqual(saved.backup,prepared.intent.backup);
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});
test('finalization checks actual SQLite integrity and migration markers before writing a receipt',async()=>{
 const {finalizeRelease,createIntent,releasePaths}=await load();
 assert.equal(typeof finalizeRelease,'function','finalization gate must be shared and executable against a real synthetic database');
 const {createRequire}=await import('node:module'),require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url)),Database=require('better-sqlite3');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-finalize-')),db=new Database(':memory:'),crypto=await import('node:crypto'),hashes={};
 try{
  for(const name of releasePaths){const content=name==='private-config.json'?JSON.stringify({version:'0.22.89'}):name;await fs.mkdir(path.dirname(path.join(directory,name)),{recursive:true});await fs.writeFile(path.join(directory,name),content);hashes[name]=crypto.createHash('sha256').update(content).digest('hex');}
  const prepared=createIntent({version:'0.22.89',commit:'c'.repeat(40),hashes,backup:{restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)}}),receipts=path.join(directory,'receipts'),environment={BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'};
  db.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY)');
  await assert.rejects(finalizeRelease({intent:prepared.intent,id:prepared.id,database:db,applyMigrations:async()=>({applied:[]}),directory,receipts,environment}),/MIGRATION_MISSING/);
  assert.equal(await fs.access(receipts).then(()=>true,()=>false),false);
  const applyMigrations=async(database,options)=>{assert.deepEqual(options,{environment:'liara-production',productionEnabled:'0',backupVerified:true});for(const id of prepared.intent.requiredMigrations)database.prepare('INSERT OR IGNORE INTO host_schema_updates VALUES(?)').run(id);return {applied:[]};};
  const result=await finalizeRelease({intent:prepared.intent,id:prepared.id,database:db,applyMigrations,directory,receipts,environment});assert.equal(result.verified,true);
  const receipt=JSON.parse(await fs.readFile(path.join(receipts,'0.22.89.json'),'utf8'));assert.equal(receipt.intent,prepared.id);assert.deepEqual(receipt.backup,prepared.intent.backup);
  await assert.rejects(finalizeRelease({intent:prepared.intent,id:prepared.id,database:db,applyMigrations,backup:{...prepared.intent.backup,restored:false},directory,receipts,environment}),/INTENT_BACKUP/);
  await fs.unlink(path.join(receipts,'0.22.89.json'));db.exec('PRAGMA foreign_keys=OFF; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE child(parent_id INTEGER REFERENCES parent(id)); INSERT INTO child VALUES(99);');
  await assert.rejects(finalizeRelease({intent:prepared.intent,id:prepared.id,database:db,applyMigrations:async()=>{throw Error('must not migrate');},directory,receipts,environment}),/SQL_INTEGRITY/);
  assert.equal(await fs.access(path.join(receipts,'0.22.89.json')).then(()=>true,()=>false),false);db.exec('DELETE FROM child');
  await fs.writeFile(path.join(directory,'routes.mjs'),'wrong');assert.equal((await finalizeRelease({intent:prepared.intent,id:prepared.id,database:db,applyMigrations,directory,receipts,environment})).reason,'hash-mismatch');
 }finally{db.close();await fs.rm(directory,{recursive:true,force:true});}
});
test('generated remote finalization executes against synthetic files and actual SQLite with fresh backup lineage',async()=>{
 const {createIntent,releasePaths,persistIntent,finalizeIntentScript}=await load();
 const crypto=await import('node:crypto'),{createRequire}=await import('node:module'),require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url)),Database=require('better-sqlite3'),db=new Database(':memory:');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-generated-finalize-')),hashes={},outputs=[];
 const redirect=name=>typeof name==='string'&&/^[/\\]app[/\\]/.test(name)?path.join(directory,name.slice(4)):name;
 const fakeFs=new Proxy(fs,{get:(target,key)=>typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
 const slot='__bpaGeneratedReleaseFixture';
 try{
  for(const name of releasePaths){const content=name==='private-config.json'?JSON.stringify({version:'0.23.1'}):name;await fs.mkdir(path.dirname(path.join(directory,name)),{recursive:true});await fs.writeFile(path.join(directory,name),content);hashes[name]=crypto.createHash('sha256').update(content).digest('hex');}
  const prepared=createIntent({version:'0.23.1',commit:'c'.repeat(40),hashes,backup:{restored:true,key:'full/production/predeploy-original.bpaenc',sha256:'b'.repeat(64)}}),fresh={restored:true,key:'full/production/predeploy-fresh.bpaenc',sha256:'d'.repeat(64)};
  await persistIntent(path.join(directory,'data/maintenance/prepared-releases'),prepared);
  db.exec('CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY)');for(const id of prepared.intent.requiredMigrations)db.prepare('INSERT INTO host_schema_updates VALUES(?)').run(id);
  globalThis[slot]={db};
  const sqliteModule='data:text/javascript,'+encodeURIComponent(`export class SqliteBinding{constructor(){this.database=globalThis.${slot}.db;}close(){}}`);
  const migrationsModule='data:text/javascript,'+encodeURIComponent(`export async function applyPublisherReleaseMigrations(db,options){if(options.environment!=='liara-production'||options.productionEnabled!=='0'||options.backupVerified!==true)throw Error('guard');return {applied:[]};}`);
  // Redirect only host module resolution; the emitted gates and FS/SQL operations are unchanged.
  const script=finalizeIntentScript(prepared.id,{resumeBackup:fresh}).replace("import('/app/sqlite.mjs')",`import(${JSON.stringify(sqliteModule)})`).replace("import('/app/release-migrations.mjs')",`import(${JSON.stringify(migrationsModule)})`);
  const execute=new Function('require','process','console','return '+script);
  await execute(name=>({'node:fs/promises':fakeFs,'node:path':path,'node:crypto':crypto}[name]),{env:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'},getuid:()=>1000},{log:value=>outputs.push(value)});
  const result=JSON.parse(outputs.pop().slice(19));assert.equal(result.verified,true);assert.equal(result.preservingRows,true);assert.equal(result.backup,fresh.key);
  const receipt=JSON.parse(await fs.readFile(path.join(directory,'data/maintenance/release-receipts/0.23.1.json'),'utf8'));assert.deepEqual(receipt.backup,fresh);assert.deepEqual(receipt.preparedBackup,prepared.intent.backup);
  assert.equal(await fs.readFile(path.join(directory,'data/maintenance/prepared-releases',prepared.id+'.json'),'utf8'),prepared.text);
 }finally{delete globalThis[slot];db.close();await fs.rm(directory,{recursive:true,force:true});}
});


test('owner-authorized0231 intent is accepted without allowing arbitrary future release families',async()=>{
 const {createIntent,validateIntent,releasePaths}=await load(),hashes=Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)])),backup={restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)};
 const prepared=createIntent({version:'0.23.1',commit:'c'.repeat(40),hashes,backup});assert.equal(validateIntent(prepared.text,prepared.id).version,'0.23.1');
 for(const version of ['0.23.0','0.23.2','0.24.1','0.23.1-extra'])assert.throws(()=>createIntent({version,commit:'c'.repeat(40),hashes,backup}),/INTENT_IDENTITY/);
});


test('0231 finalization preserves every legacy row and schema while allowing only114115 marker additions',async t=>{
 const {createIntent,releasePaths,finalizeRelease}=await load(),crypto=await import('node:crypto'),{createRequire}=await import('node:module'),require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url)),Database=require('better-sqlite3');
 for(const mutation of ['none','payroll','ledger','schema','marker'])await t.test(mutation,async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-preserve0231-')),db=new Database(':memory:'),hashes={};try{
   for(const name of releasePaths){const content=name==='private-config.json'?JSON.stringify({version:'0.23.1'}):name;await fs.mkdir(path.dirname(path.join(directory,name)),{recursive:true});await fs.writeFile(path.join(directory,name),content);hashes[name]=crypto.createHash('sha256').update(content).digest('hex');}
   const prepared=createIntent({version:'0.23.1',commit:'c'.repeat(40),hashes,backup:{restored:true,key:'full/production/predeploy-fixture.bpaenc',sha256:'b'.repeat(64)}}),receipts=path.join(directory,'receipts');
   db.exec("CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT); CREATE TABLE payroll(id INTEGER PRIMARY KEY,amount INTEGER,payload BLOB); CREATE TABLE ledger(id INTEGER PRIMARY KEY,amount REAL); INSERT INTO payroll VALUES(1,9007199254740993,X'0001FF'); INSERT INTO ledger VALUES(1,1.5)");
   const additions=['0114-leave-entitlement','0115-manual-attendance'];for(const id of prepared.intent.requiredMigrations.filter(id=>!additions.includes(id)))db.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'old');
   const applyMigrations=async()=>{db.exec('CREATE TABLE additive115(id TEXT PRIMARY KEY)');for(const id of additions)db.prepare('INSERT INTO host_schema_updates VALUES(?,?)').run(id,'new');if(mutation==='payroll')db.exec('UPDATE payroll SET amount=9007199254740992');if(mutation==='ledger')db.exec('UPDATE ledger SET amount=2.5');if(mutation==='schema')db.exec('ALTER TABLE ledger ADD COLUMN changed TEXT');if(mutation==='marker')db.prepare('UPDATE host_schema_updates SET applied_at=? WHERE id=?').run('tampered',prepared.intent.requiredMigrations[0]);return {applied:additions};};
   const operation=()=>finalizeRelease({intent:prepared.intent,id:prepared.id,database:db,applyMigrations,directory,receipts,environment:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'}});
   if(mutation==='none'){const result=await operation();assert.equal(result.verified,true);assert.equal(result.preservingRows,true);assert.equal('rows'in result,false);}else{await assert.rejects(operation,/RELEASE_0231_(ROWS|SCHEMA)_CHANGED/);assert.equal(await fs.access(path.join(receipts,'0.23.1.json')).then(()=>true,()=>false),false);}
  }finally{db.close();await fs.rm(directory,{recursive:true,force:true});}
 });
});
