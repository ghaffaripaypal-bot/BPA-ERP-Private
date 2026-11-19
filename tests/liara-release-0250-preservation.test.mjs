import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import * as crypto from 'node:crypto';
import {createIntent,validateIntent,digestText,finalizeRelease,finalizeIntentScript,persistIntent,build0250FinalizerModule} from '../scripts/lib/liara-release-intent.mjs';
import {liaraMaintenanceCommand} from '../scripts/lib/liara-maintenance-command.mjs';

const require=createRequire(new URL('../deployment/node-host/package.json',import.meta.url)),Database=require('better-sqlite3');
const environment={BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'0'};
const backup={restored:true,key:'full/production/predeploy-synthetic0250.bpaenc',sha256:'b'.repeat(64)};
// Independent accepted 0.25.0 wire boundary: later registry entries are not historical SQL.
const requiredMigrations=['0086-bom-revision-locks','0087-cleanroom-vahedi-custody','0088-assembly-opening','0089-component-processing','0090-assembly-flow','0091-production-supply','0092-injection-supply','0093-injection-draft-access','0094-sterile-case-documents','0095-ready-product-packaging','0096-ready-product-bom-products','0097-production-record-modes','0098-optional-production-consumption','0099-full-backup-runs','0100-finance-transaction-cancellations','0101-purchase-shortage-sources','0102-purchase-receipts','0103-qc-informational-processing','0104-bom-display-labels','0105-physical-packaging-stages','0106-purchase-cleanroom-custody','0107-password-policy-rollout','0108-purchase-stage-reminders','0109-session-management','0110-finance-counterparties','0111-bank-reconciliation','0112-purchase-shortage-coverage','0113-handle-box-master','0114-leave-entitlement','0115-manual-attendance','0116-audit-report-keyset','0117-monthly-plan-product','0118-bom-revision-source-columns','0119-bom-pdf-replacement','0120-injection-output-stock'];
const releasePaths=['server.mjs','jobs.mjs','drive-backups.mjs','routes.mjs','application-jobs.mjs','private-config.json','public/index.html','release-migrations.mjs',...requiredMigrations.map(id=>'release-migrations/'+id.replaceAll('-','_')+'.sql'),'release-0250-finalizer.mjs'];
const additive=new Set([86,88,89,90,91,92,94,95,96,97,98,105,116,117,118]);
const registry=requiredMigrations.map(id=>({id,file:id.replaceAll('-','_')+'.sql',mode:additive.has(Number(id.slice(0,4)))?'additive':'publisher'}));
let historical=await fs.readFile(new URL('../deployment/node-host/release-migrations.mjs',import.meta.url),'utf8');
historical=historical.replace(/export const releaseMigrations=Object.freeze\(\[[\s\S]*?\]\);/,'export const releaseMigrations=Object.freeze('+JSON.stringify(registry)+');').replace("new URL('./release-migrations/',import.meta.url)","new URL('file:///unused-test-directory/')");
const historicalRunner=await import('data:text/javascript,'+encodeURIComponent(historical));
// A runner refactor must fail the fixture, never silently execute today's registry.
assert.deepEqual(historicalRunner.releaseMigrations,registry);
const {applyPublisherReleaseMigrations}=historicalRunner;

const additions=['0118-bom-revision-source-columns','0119-bom-pdf-replacement','0120-injection-output-stock'];
async function fixture(t,{DatabaseType=Database,wal=false}={}){
 const prefix=path.join(os.tmpdir(),'bpa-0250-'),directory=await fs.mkdtemp(prefix),db=new DatabaseType(wal?path.join(directory,'wal.sqlite'):':memory:');
 if(wal)db.exec('PRAGMA journal_mode=WAL');
 t.after(async()=>{db.close();assert.ok(path.resolve(directory).startsWith(path.resolve(prefix)));await fs.rm(directory,{recursive:true,force:true});});
 const packet=JSON.parse(await fs.readFile(new URL('../docs/data/bom-pdf-20261031/definitions.json',import.meta.url),'utf8'));
 for(const file of (await fs.readdir(new URL('../drizzle/',import.meta.url))).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&Number(f.slice(0,4))<=117).sort())db.exec(await fs.readFile(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 db.exec(`CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 INSERT INTO factory_users(id,username,display_name,role_title,created_at) VALUES('usr-vahedi','syn-vahedi','واحدی آزمون','انبار','2000-01-01 00:00:00'),('usr-arefnia','syn-arefnia','عارف آزمون','تزریق','2000-01-01 00:00:00');
 INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name) VALUES('CLEAN','WH-CLEAN','کلین‌روم آزمون','usr-vahedi','واحدی آزمون');
 INSERT INTO products(id,code,name,bom_status) VALUES('OLD-P','BPD-10','تروکار 10 دوقلو','ready'),('NO-PDF','PA-BF-18','فورسپس قدیمی','ready');
 INSERT INTO bom_revisions(id,product_id,revision_no,status) VALUES('OLD','OLD-P',7,'active');
 INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit) VALUES('HISTORY','OLD','اصل تاریخی','99','عدد');
 CREATE TABLE "private legacy"(id INTEGER PRIMARY KEY,amount INTEGER,payload BLOB,note TEXT);
 INSERT INTO "private legacy" VALUES(1,9007199254740993,X'0001FF',CAST(X'80' AS TEXT));`);
 for(const d of [...new Map(packet.definitions.map(d=>[d.productCode,d])).values()])if(!db.prepare('SELECT 1 FROM products WHERE code=?').get(d.productCode))db.prepare('INSERT INTO products(id,code,name) VALUES(?,?,?)').run('SYN-'+d.productCode,d.productCode,d.productName);
 for(const [code,r]of new Map(packet.definitions.flatMap(d=>d.rows).filter(r=>r.catalogCode).map(r=>[r.catalogCode,r])))db.prepare('INSERT INTO inventory_catalog(id,code,name,base_unit) VALUES(?,?,?,?)').run('SYN-'+code,code,r.catalogName,r.catalogBaseUnit);
 for(const id of requiredMigrations.filter(id=>!additions.includes(id)))db.prepare('INSERT INTO host_schema_updates(id,applied_at) VALUES(?,?)').run(id,'2000-01-01 00:00:00');
 const hashes={};
 for(const name of releasePaths){const body=name==='private-config.json'?JSON.stringify({version:'0.25.0'}):name==='release-0250-finalizer.mjs'?build0250FinalizerModule():name.startsWith('release-migrations/')?await fs.readFile(new URL('../drizzle/'+path.basename(name),import.meta.url)):Buffer.from(name);await fs.mkdir(path.dirname(path.join(directory,name)),{recursive:true});await fs.writeFile(path.join(directory,name),body);hashes[name]=digestText(body);}
 // Exercise preservation even before the public version gate is implemented.
 const intent={protocol:1,app:'bpa-erp-copy-20261015',version:'0.25.0',commit:'c'.repeat(40),artifactHashes:hashes,backup,requiredMigrations:[...requiredMigrations]},text=JSON.stringify(intent),id=digestText(text),receipts=path.join(directory,'receipts');
 const options={intent,id,database:db,directory,receipts,environment};
 return {db,directory,hashes,intent,id,text,receipts,run:(applyMigrations=(database,options)=>applyPublisherReleaseMigrations(database,{...options,sqlDirectory:path.join(directory,'release-migrations')}))=>finalizeRelease({...options,applyMigrations})};
}

test('0250 exact reviewed intent rejects unknown versions and cross-version contract reuse',()=>{
 const hashes=Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)]));
 assert.equal(createIntent({version:'0.25.0',commit:'c'.repeat(40),hashes,backup}).intent.version,'0.25.0');
 for(const version of ['0.25','0.25.0-extra','0.26.0'])assert.throws(()=>createIntent({version,commit:'c'.repeat(40),hashes,backup}),/INTENT_IDENTITY/);
 // 0.25.1 is now reviewed under its own independent API contract; it cannot reuse 0.25.0 metadata.
 const transplanted={...createIntent({version:'0.25.0',commit:'c'.repeat(40),hashes,backup}).intent,version:'0.25.1'};
 const text=JSON.stringify(transplanted);assert.throws(()=>validateIntent(text,digestText(text)),/INTENT_PATHS/);
});
for(const [version,count,max]of [['0.24.0',40,117],['0.23.1',38,115]])test(version+' keeps an independent historical intent boundary despite candidate120',()=>{
 const hashes=Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)])),prepared=createIntent({version,commit:'c'.repeat(40),hashes,backup});
 assert.equal(Object.keys(prepared.intent.artifactHashes).length,count);
 assert.equal(Math.max(...prepared.intent.requiredMigrations.map(id=>Number(id.slice(0,4)))),max);
});
test('0250 fixture keeps exact historical paths and refuses a later candidate migration',()=>{
 const hashes=Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)]));
 const prepared=createIntent({version:'0.25.0',commit:'c'.repeat(40),hashes,backup});
 assert.equal(Object.keys(prepared.intent.artifactHashes).length,44);
 assert.equal(prepared.intent.requiredMigrations.at(-1),'0120-injection-output-stock');
 const polluted=structuredClone(prepared.intent);polluted.artifactHashes['release-migrations/0121_api_v1_scopes.sql']='a'.repeat(64);
 const text=JSON.stringify(polluted);assert.throws(()=>validateIntent(text,digestText(text)),/INTENT_PATHS/);
});

test('0250 actual118119120 publisher preserves unrelated typed rows and installs the exact owner transformations',async t=>{
 const f=await fixture(t),before=f.db.prepare('SELECT * FROM "private legacy"').safeIntegers(true).raw(true).all();
 const result=await f.run();assert.equal(result.preservingRows,true);assert.equal(result.verified,true);assert.deepEqual(result.applied,additions);
 assert.deepEqual(f.db.prepare('SELECT * FROM "private legacy"').safeIntegers(true).raw(true).all(),before);
 assert.equal(f.db.prepare("SELECT count(*) n FROM bom_revisions WHERE id LIKE 'BOM-PDF-%'").get().n,26);
 assert.equal(f.db.prepare("SELECT count(*) n FROM bom_lines WHERE bom_revision_id LIKE 'BOM-PDF-%'").get().n,546);
 assert.deepEqual(f.db.prepare("SELECT status,count(*) n FROM bom_revisions WHERE id LIKE 'BOM-PDF-%' GROUP BY status ORDER BY status").all(),[{status:'active',n:15},{status:'available',n:11}]);
 assert.equal(f.db.prepare("SELECT count(*) n FROM bom_lines WHERE bom_revision_id LIKE 'BOM-PDF-%' AND catalog_item_id=''").get().n,98);
 assert.equal(f.db.prepare("SELECT status FROM bom_revisions WHERE id='OLD'").get().status,'archived');
 assert.equal(f.db.prepare("SELECT quantity FROM bom_lines WHERE id='HISTORY'").get().quantity,'99');
 assert.equal(f.db.prepare("SELECT keeper_user_id FROM warehouses WHERE code='WH-INJECTION'").get().keeper_user_id,'usr-vahedi');
 assert.deepEqual(f.db.prepare("SELECT can_view,can_record,can_edit,can_approve FROM user_permission_overrides WHERE user_id='usr-arefnia' AND view_id='warehouse'").get(),{can_view:1,can_record:0,can_edit:0,can_approve:0});
 assert.deepEqual(f.db.prepare("SELECT a.can_view,a.can_record,a.can_edit,a.can_approve FROM warehouse_user_access a JOIN warehouses w ON w.id=a.warehouse_id WHERE a.user_id='usr-arefnia' AND w.code='WH-INJECTION'").get(),{can_view:1,can_record:0,can_edit:0,can_approve:0});
 const receipt=JSON.parse(await fs.readFile(path.join(f.receipts,'0.25.0.json'),'utf8'));assert.equal(receipt.verified,true);
 const snapshot=f.db.serialize();assert.equal((await f.run()).preservingRows,true);assert.ok(f.db.serialize().equals(snapshot),'replay cannot credit or change rows');
});
test('0250 preservation also executes against node sqlite without a serialize or transaction convenience API',async t=>{
 const {DatabaseSync}=await import('node:sqlite'),f=await fixture(t,{DatabaseType:DatabaseSync});
 const result=await f.run();assert.equal(result.preservingRows,true);assert.deepEqual(result.applied,additions);
 assert.equal(f.db.prepare("SELECT count(*) n FROM bom_lines WHERE bom_revision_id LIKE 'BOM-PDF-%'").get().n,546);
 assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length,0);
});
test('0250 production file WAL clone preserves typed rows, indices and statistics inside BEGIN IMMEDIATE',async t=>{
 const f=await fixture(t,{wal:true});f.db.exec('CREATE INDEX private_legacy_amount ON "private legacy"(amount); ANALYZE');
 assert.equal(f.db.prepare('PRAGMA journal_mode').get().journal_mode,'wal');assert.equal(f.db.serialize()[18],2);assert.equal(f.db.serialize()[19],2);assert.ok((await fs.stat(path.join(f.directory,'wal.sqlite-wal'))).size>0);const statistics=f.db.prepare('SELECT * FROM sqlite_stat1 ORDER BY tbl,idx').all(),before=f.db.prepare('SELECT * FROM "private legacy"').safeIntegers(true).raw(true).all();
 const result=await f.run();assert.equal(result.preservingRows,true);assert.deepEqual(result.applied,additions);assert.deepEqual(f.db.prepare('SELECT * FROM "private legacy"').safeIntegers(true).raw(true).all(),before);
 assert.deepEqual(f.db.prepare('SELECT * FROM sqlite_stat1 ORDER BY tbl,idx').all(),statistics);assert.equal(f.db.prepare('PRAGMA journal_mode').get().journal_mode,'wal');
 assert.equal(f.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length,0);
});
for(const [name,sql]of [
 ['private typed row','UPDATE "private legacy" SET amount=9007199254740992'],
 ['user identity',"UPDATE factory_users SET display_name='changed' WHERE id='usr-arefnia'"],
 ['old BOM line',"UPDATE bom_lines SET quantity='98' WHERE id='HISTORY'"],
 ['old marker',"UPDATE host_schema_updates SET applied_at='changed' WHERE id='0117-monthly-plan-product'"],
 ['old timestamp',"UPDATE factory_users SET created_at=CURRENT_TIMESTAMP WHERE id='usr-arefnia'"],
 ['unexpected marker',"INSERT INTO host_schema_updates(id) VALUES('0121-unreviewed')"],
 ['unrelated schema','CREATE TABLE unexpected_payload(id TEXT)'],
])test('0250 rejects and rolls back '+name,async t=>{
 const f=await fixture(t),before=f.db.serialize();
 await assert.rejects(f.run(async(database,options)=>{const result=await applyPublisherReleaseMigrations(database,{...options,sqlDirectory:path.join(f.directory,'release-migrations')});database.exec(sql);return result;}),/RELEASE_0250/);
 assert.ok(f.db.serialize().equals(before),'all migration changes must roll back');
 assert.equal(await fs.access(path.join(f.receipts,'0.25.0.json')).then(()=>true,()=>false),false);
});
test('0250 refuses a preexisting sidecar before applying any business transformation',async t=>{
 const f=await fixture(t);f.db.exec('CREATE TABLE injection_output_receipts(workflow_record_id TEXT PRIMARY KEY,sentinel TEXT)');const before=f.db.serialize();
 await assert.rejects(f.run(),/RELEASE_0250/);assert.ok(f.db.serialize().equals(before));
});
for(const marker of [false,true])test('0250 refuses an incompatible source column even with a forged118 marker='+marker,async t=>{
 const f=await fixture(t);f.db.exec("ALTER TABLE bom_revisions ADD COLUMN bom_name INTEGER NOT NULL DEFAULT 0;ALTER TABLE bom_lines ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT ''");if(marker)f.db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(additions[0]);const before=f.db.serialize();
 await assert.rejects(f.run(),/RELEASE_0250/);assert.ok(f.db.serialize().equals(before));
});
for(const markers of [[additions[1]],[additions[1],additions[2]]])test('0250 cannot manufacture verification from preexisting publisher markers without its prior exact receipt: '+markers.join(','),async t=>{
 const f=await fixture(t);for(const id of markers)f.db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(id);const before=f.db.serialize();
 await assert.rejects(f.run(),/RELEASE_0250/);assert.ok(f.db.serialize().equals(before));
});
test('0250 replay refuses an unrelated receipt and rolls back without changing candidate rows',async t=>{
 const f=await fixture(t);await f.run();const before=f.db.serialize(),file=path.join(f.receipts,'0.25.0.json'),receipt=JSON.parse(await fs.readFile(file,'utf8'));receipt.intent='d'.repeat(64);await fs.writeFile(file,JSON.stringify(receipt));
 await assert.rejects(f.run(),/RELEASE_0250_REPLAY/);assert.ok(f.db.serialize().equals(before));assert.equal(JSON.parse(await fs.readFile(file,'utf8')).intent,'d'.repeat(64),'a mismatched historical receipt must not be overwritten');
});
for(const [name,sql,reason]of [
 ['changed injection keeper',"UPDATE warehouses SET keeper_user_id='usr-arefnia' WHERE code='WH-INJECTION'",'CUSTODY'],
 ['incomplete BOM replacement',"UPDATE bom_pdf_replacement_runs SET status='applying' WHERE id='owner-pdf-20261031'",'PRODUCT_BASIS'],
 ['Aref injection write grant',"UPDATE warehouse_user_access SET can_record=1 WHERE user_id='usr-arefnia' AND warehouse_id=(SELECT id FROM warehouses WHERE code='WH-INJECTION')",'CUSTODY'],
 ['Aref resource write grant',"UPDATE user_permission_overrides SET can_record=1 WHERE user_id='usr-arefnia' AND view_id='warehouse'",'CUSTODY'],
])test('0250 replay revalidates current postconditions despite its exact prior receipt: '+name,async t=>{
 const f=await fixture(t);await f.run();const receipt=path.join(f.receipts,'0.25.0.json'),oldReceipt=await fs.readFile(receipt);f.db.exec(sql);const tampered=f.db.serialize();
 await assert.rejects(f.run(),new RegExp('RELEASE_0250_'+reason));assert.ok(f.db.serialize().equals(tampered),'rejected replay must not mutate current rows');assert.ok((await fs.readFile(receipt)).equals(oldReceipt),'rejected replay must not replace its prior receipt');
});
test('0250 refuses a changed reviewed SQL source even if its intent hash is updated',async t=>{
 const f=await fixture(t),file='release-migrations/0119_bom_pdf_replacement.sql',body=await fs.readFile(path.join(f.directory,file));
 await fs.writeFile(path.join(f.directory,file),Buffer.concat([body,Buffer.from('\n-- changed candidate\n')]));f.intent.artifactHashes[file]=digestText(await fs.readFile(path.join(f.directory,file)));const before=f.db.serialize();
 await assert.rejects(f.run(),/RELEASE_0250_SOURCE/);assert.ok(f.db.serialize().equals(before));
});
test('0250 emitted finalizer remains within the unchanged authenticated transport budget',async t=>{
 const f=await fixture(t);await persistIntent(path.join(f.directory,'prepared'),{id:f.id,text:f.text});
 assert.ok(liaraMaintenanceCommand(finalizeIntentScript(f.id,{version:'0.25.0'})).startsWith('node -e '));
});
test('0250 permits only generated clocks on the exact newly authorized rows across SQL execution seconds',async t=>{
 const f=await fixture(t);assert.equal((await f.run(async(database,options)=>{await new Promise(resolve=>setTimeout(resolve,1100));return applyPublisherReleaseMigrations(database,{...options,sqlDirectory:path.join(f.directory,'release-migrations')});})).preservingRows,true);
});
test('0250 candidate cannot inherit the historical owner backup waiver',()=>{
 const hashes=Object.fromEntries(releasePaths.map(n=>[n,'a'.repeat(64)]));
 for(const backup of [null,{restored:false},{ownerDirectRequest:'bedune backup enteshar ru github o liararo anjam bede',scope:'this-exact-artifact-only'}])assert.throws(()=>createIntent({version:'0.25.0',commit:'c'.repeat(40),hashes,backup}),/INTENT_BACKUP/);
});
for(const attack of ['none','private row','module bytes'])test('0250 actual serialized module executes bound candidate SQL; attack='+attack,async t=>{
 const f=await fixture(t),slot='__bpa0250Serialized',outputs=[],before=f.db.serialize(),fresh={...backup,key:'full/production/predeploy-synthetic0250-fresh.bpaenc'};
 await persistIntent(path.join(f.directory,'data/maintenance/prepared-releases'),{id:f.id,text:f.text});
 const redirect=name=>typeof name==='string'&&/^[/\\]app[/\\]/.test(name)?path.join(f.directory,name.slice(4)):name;
 const fakeFs=new Proxy(fs,{get:(target,key)=>typeof target[key]==='function'?((...args)=>target[key](redirect(args[0]),...args.slice(1))):target[key]});
 let applied=false;globalThis[slot]={db:f.db,apply:async(database,options)=>{applied=true;const result=await applyPublisherReleaseMigrations(database,{...options,sqlDirectory:path.join(f.directory,'release-migrations')});if(attack==='private row')database.exec('UPDATE "private legacy" SET amount=9007199254740992');return result;}};
 t.after(()=>{delete globalThis[slot];});
 if(attack==='module bytes')await fs.appendFile(path.join(f.directory,'release-0250-finalizer.mjs'),'\nglobalThis.'+slot+'.untrusted=true;\n');
 const emitted=finalizeIntentScript(f.id,{version:'0.25.0',resumeBackup:fresh});assert.doesNotThrow(()=>liaraMaintenanceCommand(emitted));
 const sqlite='data:text/javascript,'+encodeURIComponent(`export class SqliteBinding{constructor(){this.database=globalThis.${slot}.db;}close(){}}`),migrations='data:text/javascript,'+encodeURIComponent(`export const applyPublisherReleaseMigrations=(...args)=>globalThis.${slot}.apply(...args);`);
 const script=emitted.replace("import('/app/sqlite.mjs')",`import(${JSON.stringify(sqlite)})`).replace("import('/app/release-migrations.mjs')",`import(${JSON.stringify(migrations)})`).replace("import('/app/release-0250-finalizer.mjs')",`import(${JSON.stringify(pathToFileURL(path.join(f.directory,'release-0250-finalizer.mjs')).href)})`).replace('database:db.database,applyMigrations:applyPublisherReleaseMigrations','database:db.database,directory:'+JSON.stringify(f.directory)+',receipts:'+JSON.stringify(f.receipts)+',environment:'+JSON.stringify(environment)+',applyMigrations:applyPublisherReleaseMigrations');
 const run=()=>new Function('require','process','console','return '+script)(name=>({'node:fs/promises':fakeFs,'node:path':path,'node:crypto':crypto}[name]),{env:environment,getuid:()=>1000},{log:v=>outputs.push(v)});await run();
 const result=JSON.parse(outputs.pop().slice(19));
 if(attack==='none'){assert.equal(result.verified,true);assert.equal(result.preservingRows,true);assert.equal(applied,true);assert.deepEqual(result.applied,additions);const receipt=JSON.parse(await fs.readFile(path.join(f.receipts,'0.25.0.json'),'utf8'));assert.deepEqual(receipt.backup,fresh);assert.deepEqual(receipt.preparedBackup,backup);const stable=f.db.serialize();await run();const replay=JSON.parse(outputs.pop().slice(19));assert.equal(replay.verified,true);assert.equal(replay.preservingRows,true);assert.deepEqual(replay.applied,[]);assert.ok(f.db.serialize().equals(stable),'actual serialized healthy replay must preserve every row');}
 else{assert.equal(result.matched,false);assert.equal(result.reason,attack==='module bytes'?'hash-mismatch':'intent-or-operation-failed');assert.ok(f.db.serialize().equals(before));assert.equal(await fs.access(path.join(f.receipts,'0.25.0.json')).then(()=>true,()=>false),false);if(attack==='module bytes'){assert.equal(applied,false);assert.equal(globalThis[slot].untrusted,undefined);}else assert.equal(applied,true);}
});
