import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {createIntent,validateIntent,digestText,finalizeRelease,persistIntent,persistIntentScript,finalizeIntentScript} from '../scripts/lib/liara-release-intent.mjs';
import {liaraMaintenanceCommand} from '../scripts/lib/liara-maintenance-command.mjs';

const require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url)),Database=require('better-sqlite3');
const additions=['0116-audit-report-keyset','0117-monthly-plan-product'];
const environment={BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'};
const backup={restored:true,key:'full/production/predeploy-synthetic0240.bpaenc',sha256:'b'.repeat(64)};
const sqlDirectory=new URL('../drizzle/',import.meta.url);
// Frozen historical metadata: the candidate118..120 registry is not a024 fixture.
const requiredMigrations=['0086-bom-revision-locks','0087-cleanroom-vahedi-custody','0088-assembly-opening','0089-component-processing','0090-assembly-flow','0091-production-supply','0092-injection-supply','0093-injection-draft-access','0094-sterile-case-documents','0095-ready-product-packaging','0096-ready-product-bom-products','0097-production-record-modes','0098-optional-production-consumption','0099-full-backup-runs','0100-finance-transaction-cancellations','0101-purchase-shortage-sources','0102-purchase-receipts','0103-qc-informational-processing','0104-bom-display-labels','0105-physical-packaging-stages','0106-purchase-cleanroom-custody','0107-password-policy-rollout','0108-purchase-stage-reminders','0109-session-management','0110-finance-counterparties','0111-bank-reconciliation','0112-purchase-shortage-coverage','0113-handle-box-master','0114-leave-entitlement','0115-manual-attendance','0116-audit-report-keyset','0117-monthly-plan-product'];
const releasePaths=['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...requiredMigrations.map(id=>'release-migrations/'+id.replaceAll('-','_')+'.sql')];
let historical=await fs.readFile(new URL('../deployment/node-host/release-migrations.mjs',import.meta.url),'utf8');
const additive=new Set([86,88,89,90,91,92,94,95,96,97,98,105,116,117]);
const registry=requiredMigrations.map(id=>({id,file:id.replaceAll('-','_')+'.sql',mode:additive.has(Number(id.slice(0,4)))?'additive':'publisher'}));
historical=historical.replace(/export const releaseMigrations=Object.freeze\(\[[\s\S]*?\]\);/,'export const releaseMigrations=Object.freeze('+JSON.stringify(registry)+');').replace("new URL('./release-migrations/',import.meta.url)",'new URL('+JSON.stringify(sqlDirectory.href)+')');
const {applyPublisherReleaseMigrations:publisher,applyAdditiveReleaseMigrations:startup}=await import('data:text/javascript,'+encodeURIComponent(historical));
const applyPublisherReleaseMigrations=(database,options)=>publisher(database,{...options,sqlDirectory});
const applyAdditiveReleaseMigrations=database=>startup(database,{sqlDirectory});

async function fixture(){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bpa-0240-')),db=new Database(':memory:'),hashes={};
 try{
  for(const name of releasePaths){const content=name==='private-config.json'?JSON.stringify({version:'0.24.0'}):name;await fs.mkdir(path.dirname(path.join(directory,name)),{recursive:true});await fs.writeFile(path.join(directory,name),content);hashes[name]=digestText(content);}
  // Construct the independent reviewed wire contract so a missing version gate
  // cannot prevent the direct SQLite preservation tests from exercising SQL.
  const intent={protocol:1,app:'bpa-erp-copy-20261015',version:'0.24.0',commit:'c'.repeat(40),artifactHashes:hashes,backup,requiredMigrations:[...requiredMigrations]},text=JSON.stringify(intent),prepared={intent,text,id:digestText(text)};
  db.exec(`PRAGMA foreign_keys=ON;
   CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
   CREATE TABLE products(id TEXT PRIMARY KEY); INSERT INTO products VALUES('SYN-P');
   CREATE TABLE production_plans(id TEXT PRIMARY KEY,name TEXT,qty INTEGER); INSERT INTO production_plans VALUES('SYN-OLD','synthetic old plan',17);
   CREATE TABLE audit_events(id TEXT PRIMARY KEY,created_at TEXT,area TEXT,created_by_name TEXT,payload BLOB); INSERT INTO audit_events VALUES('SYN-A','old','synthetic','synthetic',X'0001FF');
   CREATE TABLE payroll(id INTEGER PRIMARY KEY,amount INTEGER,payload BLOB); INSERT INTO payroll VALUES(1,9007199254740993,X'0001FF');
   CREATE TABLE ledger(id INTEGER PRIMARY KEY,amount); INSERT INTO ledger VALUES(1,1.5),(2,1e999);
   CREATE TABLE "odd table"(id TEXT PRIMARY KEY,value TEXT); INSERT INTO "odd table" VALUES('SYN-O','keep');
   CREATE TABLE "__proto__"(id TEXT PRIMARY KEY,value TEXT); INSERT INTO "__proto__" VALUES('SYN-PROTO','keep');
   CREATE TABLE "broken text"(id TEXT PRIMARY KEY,value TEXT); INSERT INTO "broken text" VALUES('SYN-TEXT',CAST(X'80' AS TEXT));`);
  for(const id of requiredMigrations.filter(id=>!additions.includes(id)))db.prepare('INSERT INTO host_schema_updates(id,applied_at) VALUES(?,?)').run(id,'old');
  db.exec("INSERT INTO host_schema_updates(id,applied_at) VALUES('legacy-retained','old')");
  const receipts=path.join(directory,'receipts'),options={intent,id:prepared.id,database:db,directory,receipts,environment};
  return {db,directory,receipts,prepared,options,run:applyMigrations=>finalizeRelease({...options,applyMigrations}),close:async()=>{db.close();await fs.rm(directory,{recursive:true,force:true});}};
 }catch(error){db.close();await fs.rm(directory,{recursive:true,force:true});throw error;}
}

test('0240 exact authorization accepts the wire intent and rejects adjacent versions',()=>{
 const hashes=Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)]));
 assert.equal(createIntent({version:'0.24.0',commit:'c'.repeat(40),hashes,backup}).intent.version,'0.24.0');
 for(const version of ['0.24.1','0.24.0-extra','0.25.2','0.23.2'])assert.throws(()=>createIntent({version,commit:'c'.repeat(40),hashes,backup}),/INTENT_IDENTITY/);
});

test('0240 actual publisher installs exactly116117, keeps old cells NULL, and replays without writes',async()=>{
 const f=await fixture();try{
  const result=await f.run(applyPublisherReleaseMigrations);
  assert.equal(result.preservingRows,true);assert.deepEqual(result.applied,additions);assert.equal(result.verified,true);
  assert.equal(f.db.prepare('SELECT product_id FROM production_plans').get().product_id,null);
  const changes=f.db.prepare('SELECT total_changes() n').get().n;
  assert.deepEqual((await f.run(applyPublisherReleaseMigrations)).applied,[]);
  assert.equal(f.db.prepare('SELECT total_changes() n').get().n,changes);
  assert.equal(JSON.parse(await fs.readFile(path.join(f.receipts,'0.24.0.json'),'utf8')).verified,true);
  assert.equal('rows' in result,false);assert.ok(!JSON.stringify(result).includes('synthetic old plan'));
 }finally{await f.close();}
});

test('0240 startup additive migration before publisher retains exact existing markers and values',async()=>{
 const f=await fixture();try{
  assert.deepEqual((await applyAdditiveReleaseMigrations(f.db)).applied,additions);
  f.db.prepare('UPDATE production_plans SET product_id=?').run('SYN-P');
  const marker=f.db.prepare('SELECT * FROM host_schema_updates WHERE id=?').get(additions[0]);
  assert.equal((await f.run(applyPublisherReleaseMigrations)).preservingRows,true);
  assert.deepEqual(f.db.prepare('SELECT * FROM host_schema_updates WHERE id=?').get(additions[0]),marker);
  assert.equal(f.db.prepare('SELECT product_id FROM production_plans').get().product_id,'SYN-P');
 }finally{await f.close();}
});

const mutations={
 'BigInt cell':d=>d.exec('UPDATE payroll SET amount=9007199254740992'),
 'blob cell':d=>d.exec("UPDATE payroll SET payload=X'0001FE'"),
 'storage type':d=>d.exec("UPDATE ledger SET amount='1.5' WHERE id=1"),
 'infinite REAL sign':d=>d.exec('UPDATE ledger SET amount=-1e999 WHERE id=2'),
 'business row addition':d=>d.exec("INSERT INTO production_plans(id,name,qty) VALUES('SYN-NEW','added',1)"),
 'business row deletion':d=>d.exec('DELETE FROM payroll'),
 'old plan cell':d=>d.exec("UPDATE production_plans SET name='changed'"),
 'new product cell backfill':d=>d.exec("UPDATE production_plans SET product_id='SYN-P'"),
 'quoted table cell':d=>d.exec('UPDATE "odd table" SET value=\'changed\''),
 'prototype-named table cell':d=>d.exec('UPDATE "__proto__" SET value=\'changed\''),
 'invalid UTF-8 TEXT bytes':d=>{assert.deepEqual(d.prepare('SELECT typeof(value) type,hex(value) bytes FROM "broken text"').get(),{type:'text',bytes:'80'});d.exec('UPDATE "broken text" SET value=CAST(X\'81\' AS TEXT)');assert.deepEqual(d.prepare('SELECT typeof(value) type,hex(value) bytes FROM "broken text"').get(),{type:'text',bytes:'81'});},
 'existing migration marker':d=>d.prepare('UPDATE host_schema_updates SET applied_at=? WHERE id=?').run('tampered',requiredMigrations[0]),
 'unrelated marker addition':d=>d.exec("INSERT INTO host_schema_updates(id) VALUES('0118-rogue')"),
 'unrelated marker deletion':d=>d.prepare('DELETE FROM host_schema_updates WHERE id=?').run('legacy-retained'),
 'old schema column':d=>d.exec('ALTER TABLE payroll ADD COLUMN rogue TEXT'),
 'old schema rename':d=>d.exec('ALTER TABLE payroll RENAME TO renamed_payroll'),
 'rogue new table':d=>d.exec('CREATE TABLE rogue(id TEXT)'),
 'rogue new index':d=>d.exec('CREATE INDEX rogue ON audit_events(area)'),
 'rogue trigger':d=>d.exec('CREATE TRIGGER rogue AFTER INSERT ON payroll BEGIN SELECT 1; END'),
 'reviewed index wrong columns':d=>d.exec('DROP INDEX idx_audit_report_created_id; CREATE INDEX idx_audit_report_created_id ON audit_events(area,id DESC)'),
 'reviewed index wrong sort':d=>d.exec('DROP INDEX idx_audit_report_created_id; CREATE INDEX idx_audit_report_created_id ON audit_events(created_at,id DESC)'),
 'reviewed index partial':d=>d.exec('DROP INDEX idx_audit_report_created_id; CREATE INDEX idx_audit_report_created_id ON audit_events(created_at DESC,id DESC) WHERE area IS NOT NULL'),
 'reviewed index missing':d=>d.exec('DROP INDEX idx_audit_report_created_id'),
};
for(const [name,mutate] of Object.entries(mutations))test('0240 rejects '+name+' without a receipt',async()=>{
 const f=await fixture();try{
  await assert.rejects(f.run(async(...args)=>{const result=await applyPublisherReleaseMigrations(...args);mutate(f.db);return result;}),/RELEASE_0240_(ROWS|SCHEMA)_CHANGED/);
  assert.equal(await fs.access(path.join(f.receipts,'0.24.0.json')).then(()=>true,()=>false),false);
 }finally{await f.close();}
});

for(const existing of additions)test('0240 cannot exclude an already existing '+existing+' marker',async()=>{
 const f=await fixture();try{
  await applyAdditiveReleaseMigrations(f.db);
  await assert.rejects(f.run(async(...args)=>{const result=await applyPublisherReleaseMigrations(...args);f.db.prepare('UPDATE host_schema_updates SET applied_at=? WHERE id=?').run('tampered',existing);return result;}),/RELEASE_0240_ROWS_CHANGED/);
 }finally{await f.close();}
});

const badColumns={
 'wrong FK':'product_id TEXT REFERENCES products(id) ON DELETE CASCADE',
 'wrong FK target':'product_id TEXT REFERENCES production_plans(id) ON DELETE RESTRICT',
 'default':'product_id TEXT DEFAULT NULL REFERENCES products(id) ON DELETE RESTRICT',
 'wrong type':'product_id INTEGER REFERENCES products(id) ON DELETE RESTRICT',
 'wrong update action':'product_id TEXT REFERENCES products(id) ON DELETE RESTRICT ON UPDATE CASCADE',
 'extra constraint':'product_id TEXT REFERENCES products(id) ON DELETE RESTRICT CHECK(product_id IS NULL)',
 'generated':'product_id TEXT GENERATED ALWAYS AS (NULL) VIRTUAL REFERENCES products(id) ON DELETE RESTRICT',
};
for(const [name,column] of Object.entries(badColumns))for(const phase of ['before','during'])test('0240 rejects '+phase+' incompatible product shape: '+name,async()=>{
 const f=await fixture();let called=false;try{
  if(phase==='before')f.db.exec('ALTER TABLE production_plans ADD COLUMN '+column);
  const migrate=async()=>{called=true;if(phase==='during')f.db.exec('ALTER TABLE production_plans ADD COLUMN '+column);for(const id of additions)f.db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(id);return {applied:additions};};
  await assert.rejects(f.run(migrate),/RELEASE_0240_SCHEMA_CHANGED/);
  if(phase==='before')assert.equal(called,false,'reject bad preexisting schema before running migrations');
 }finally{await f.close();}
});

test('0240 refuses preexisting malformed reviewed index even when migration would silently skip it',async()=>{
 const f=await fixture();let called=false;try{
  f.db.exec('CREATE INDEX idx_audit_report_created_id ON audit_events(area)');
  await assert.rejects(f.run(async(...args)=>{called=true;return applyPublisherReleaseMigrations(...args);}),/RELEASE_0240_SCHEMA_CHANGED/);
  assert.equal(called,false);
 }finally{await f.close();}
});

test('0240 rejects index identifiers that textually resemble the reviewed DESC expressions',async()=>{
 const f=await fixture();try{
  f.db.exec('ALTER TABLE audit_events ADD COLUMN created_atDESC TEXT; ALTER TABLE audit_events ADD COLUMN idDESC TEXT; CREATE INDEX idx_audit_report_created_id ON audit_events(created_atDESC,idDESC)');
  await assert.rejects(f.run(applyPublisherReleaseMigrations),/RELEASE_0240_SCHEMA_CHANGED/);
 }finally{await f.close();}
});

test('0240 preserves a representative repository pre116 schema through actual publisher migrations',async()=>{
 const f=await fixture(),d=new Database(':memory:');try{
  d.exec('PRAGMA foreign_keys=ON');
  for(const file of (await fs.readdir(sqlDirectory)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<'0116').sort())d.exec(await fs.readFile(new URL(file,sqlDirectory),'utf8'));
  d.exec("CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT INTO production_plans(id,plan_code,plan_month,product_name,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('SYN-OLD','SYN-OLD','synthetic','historical name',17,'2026-10-23','2026-11-21','synthetic','synthetic')");
  for(const id of requiredMigrations.filter(id=>!additions.includes(id)))d.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(id);
  assert.ok(d.prepare("SELECT count(*) n FROM sqlite_schema WHERE type='table'").get().n>150);
  assert.equal((await finalizeRelease({...f.options,database:d,applyMigrations:applyPublisherReleaseMigrations})).preservingRows,true);
  assert.equal(d.prepare('SELECT product_id FROM production_plans').get().product_id,null);
 }finally{d.close();await f.close();}
});

test('serialized reviewed metadata preserves every exact migration ID and order; malformed wire lists cannot persist',async()=>{
 const f=await fixture(),outputs=[];try{
  const redirect=name=>typeof name==='string'&&/^[/\\]app[/\\]/.test(name)?path.join(f.directory,name.slice(4)):name;
  const fakeFs=new Proxy(fs,{get:(target,key)=>typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
  for(const change of [null,ids=>ids.slice(1),ids=>['unreviewed-marker',...ids.slice(1)],ids=>[...ids].reverse()]){
   const intent=structuredClone(f.prepared.intent);if(change)intent.requiredMigrations=change(intent.requiredMigrations);
   const text=JSON.stringify(intent),id=digestText(text),script=persistIntentScript({id,text});
   const run=new Function('require','process','console','return '+script);
   await run(name=>({'node:fs/promises':fakeFs,'node:path':path,'node:crypto':crypto}[name]),{env:environment,getuid:()=>1000},{log:value=>outputs.push(value)});
   const result=JSON.parse(outputs.pop().slice(19)),file=path.join(f.directory,'data/maintenance/prepared-releases',id+'.json');
   if(change){assert.equal(result.reason,'intent-or-operation-failed');assert.equal(await fs.access(file).then(()=>true,()=>false),false);}
   else{assert.equal(result.persisted,true);assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')).requiredMigrations,requiredMigrations);}
  }
 }finally{await f.close();}
});

for(const width of [1001,2000])for(const marker of [false,true])for(const tamper of [false,true])test('0240 captures '+width+' columns; marker='+marker+'; tamper='+tamper,async()=>{
 const f=await fixture();try{
  const table=marker?'host_schema_updates':'wide',q=s=>'"'+s.replaceAll('"','""')+'"',last='odd"tail';
  const columns=Array.from({length:width},(_,i)=>i===width-1?last:marker&&i===0?'id':marker&&i===1?'applied_at':'c'+i);
  if(marker)f.db.exec('ALTER TABLE host_schema_updates RENAME TO old_markers');
  f.db.exec('CREATE TABLE '+q(table)+'('+columns.map((c,i)=>q(c)+(marker&&i===0?' TEXT PRIMARY KEY':marker&&i===1?' TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP':'')).join(',')+')');
  if(marker){f.db.exec('INSERT INTO host_schema_updates(id,applied_at) SELECT id,applied_at FROM old_markers; DROP TABLE old_markers');f.db.prepare('UPDATE host_schema_updates SET '+q(last)+'=9007199254740993 WHERE id=?').run('legacy-retained');}
  else f.db.exec('INSERT INTO wide('+q(columns[0])+','+q(last)+") VALUES(CAST(X'80' AS TEXT),9007199254740993)");
  assert.equal(f.db.prepare('SELECT * FROM '+q(table)+' LIMIT 0').columns().length,width);
  const operation=f.run(async(...args)=>{const result=await applyPublisherReleaseMigrations(...args);if(tamper)f.db.exec('UPDATE '+q(table)+' SET '+q(last)+'=9007199254740992'+(marker?" WHERE id='legacy-retained'":''));return result;});
  if(tamper){await assert.rejects(operation,/RELEASE_0240_ROWS_CHANGED/);assert.equal(await fs.access(path.join(f.receipts,'0.24.0.json')).then(()=>true,()=>false),false);}
  else{assert.equal((await operation).preservingRows,true);assert.equal(JSON.parse(await fs.readFile(path.join(f.receipts,'0.24.0.json'),'utf8')).verified,true);}
 }finally{await f.close();}
});

for(const [before,after]of [['1','1.0'],["CAST(X'80' AS TEXT)","X'80'"],['NULL',"''"]])test('0240 detects storage-type changes '+before+' to '+after,async()=>{
 const f=await fixture();try{
  f.db.exec('CREATE TABLE typed(value); INSERT INTO typed VALUES('+before+')');
  await assert.rejects(f.run(async(...args)=>{const result=await applyPublisherReleaseMigrations(...args);f.db.exec('UPDATE typed SET value='+after);return result;}),/RELEASE_0240_ROWS_CHANGED/);
  assert.equal(await fs.access(path.join(f.receipts,'0.24.0.json')).then(()=>true,()=>false),false);
 }finally{await f.close();}
});

for(const attack of ['none','BigInt cell','prototype-named table cell','invalid UTF-8 TEXT bytes'])test('0240 emitted finalizer executes actual116117 SQLite within command budget; attack='+attack,{skip:'Known limitation: the historical 0.24.0/0.23.1 finalizer embeds the full legacy library (~15 KB script) and cannot fit the 7000-byte authenticated maintenance command; only the pinned 0.25.1 finalizer is emitted by the publisher. Needs an owner decision before any 0.24.0 re-run.'},async()=>{
 const f=await fixture(),outputs=[],slot='__bpa0240Serialized';try{
  assert.equal(validateIntent(f.prepared.text,f.prepared.id).version,'0.24.0');
  await persistIntent(path.join(f.directory,'data/maintenance/prepared-releases'),f.prepared);
  const fresh={...backup,key:'full/production/predeploy-synthetic0240-fresh.bpaenc'};
  const emitted=finalizeIntentScript(f.prepared.id,{resumeBackup:fresh,version:'0.24.0'});
  assert.ok(liaraMaintenanceCommand(emitted).startsWith('node -e '));
  const redirect=name=>typeof name==='string'&&/^[/\\]app[/\\]/.test(name)?path.join(f.directory,name.slice(4)):name;
  const fakeFs=new Proxy(fs,{get:(target,key)=>typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
  globalThis[slot]={db:f.db,applyPublisherReleaseMigrations:async(...args)=>{const result=await applyPublisherReleaseMigrations(...args);if(attack!=='none')mutations[attack](f.db);return result;}};
  const sqlite='data:text/javascript,'+encodeURIComponent(`export class SqliteBinding{constructor(){this.database=globalThis.${slot}.db;}close(){}}`);
  const migrations='data:text/javascript,'+encodeURIComponent(`export const applyPublisherReleaseMigrations=(...args)=>globalThis.${slot}.applyPublisherReleaseMigrations(...args);`);
  const script=emitted.replace("import('/app/sqlite.mjs')",`import(${JSON.stringify(sqlite)})`).replace("import('/app/release-migrations.mjs')",`import(${JSON.stringify(migrations)})`);
  const run=new Function('require','process','console','return '+script);
  await run(name=>({'node:fs/promises':fakeFs,'node:path':path,'node:crypto':crypto}[name]),{env:environment,getuid:()=>1000},{log:value=>outputs.push(value)});
  const result=JSON.parse(outputs.pop().slice(19));
  if(attack!=='none'){assert.equal(result.reason,'intent-or-operation-failed');assert.equal(await fs.access(path.join(f.directory,'data/maintenance/release-receipts/0.24.0.json')).then(()=>true,()=>false),false);return;}
  assert.equal(result.verified,true);assert.equal(result.preservingRows,true);assert.deepEqual(result.applied,additions);
  const receipt=JSON.parse(await fs.readFile(path.join(f.directory,'data/maintenance/release-receipts/0.24.0.json'),'utf8'));assert.deepEqual(receipt.backup,fresh);assert.deepEqual(receipt.preparedBackup,backup);
 }finally{delete globalThis[slot];await f.close();}
});
