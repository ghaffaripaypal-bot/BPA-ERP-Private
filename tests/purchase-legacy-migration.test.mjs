import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const migration=await import('../scripts/lib/purchase-legacy-migration.mjs').catch(()=>({}));
function fixture(file=':memory:'){const db=new DatabaseSync(file);db.exec(`
 CREATE TABLE purchase_requests(id TEXT PRIMARY KEY,request_no TEXT,status TEXT,items TEXT,receipt_tracking_version INTEGER,received_at TEXT,created_at TEXT,notes TEXT);
 CREATE TABLE purchase_request_history(id TEXT PRIMARY KEY,purchase_request_id TEXT,request_no TEXT,action TEXT,comment TEXT,before_data TEXT,after_data TEXT,created_by_user_id TEXT,created_by_name TEXT,created_at TEXT);
 CREATE TABLE purchase_receipts(id TEXT);CREATE TABLE purchase_receipt_lines(id TEXT);CREATE TABLE inventory_movements(id TEXT);
 CREATE TABLE inventory_catalog(id TEXT,code TEXT,base_unit TEXT);CREATE TABLE purchase_shortage_claims(request_id TEXT);CREATE TABLE purchase_shortage_coverage(request_id TEXT);CREATE TABLE purchase_request_sources(request_id TEXT,source_type TEXT);
 CREATE TABLE operation_revision(id INTEGER PRIMARY KEY,revision INTEGER);INSERT INTO operation_revision VALUES(1,0);
 CREATE TABLE production_supply_revision(id INTEGER PRIMARY KEY,revision INTEGER);INSERT INTO production_supply_revision VALUES(1,9);
 CREATE TABLE factory_users(id TEXT,display_name TEXT,is_active INTEGER);INSERT INTO factory_users VALUES('usr-milad-zamani','مالک آزمون',1);
 CREATE TABLE protected_data(id TEXT,value REAL);INSERT INTO protected_data VALUES('fixture',0.12345678901234567);
 CREATE TRIGGER revision_purchase_requests_update AFTER UPDATE ON purchase_requests BEGIN UPDATE operation_revision SET revision=revision+1 WHERE id=1;END;
 `);db.prepare('INSERT INTO purchase_requests VALUES(?,?,?,?,?,?,?,?)').run('P','PR-TEST','purchased',JSON.stringify([{itemName:'قطعه آزمون',unit:'عدد',quantity:.001,unknown:{keep:true}},{itemName:'وزنی',unit:'گرم',quantity:.1234567}]),0,'','2026-10-01 00:00:00','keep exact');return db;}
const options={migrationId:'pur08-ac06-test',cutoff:'2026-11-03T00:00:00Z',roundingApprovals:[{requestId:'P',index:0,from:.001,to:1}]};
test('AC06 dry run is read-only and apply changes only the approved quantity, audit and expected technical revision',()=>{
 assert.equal(typeof migration.createPurchaseMigrationDryRun,'function');const db=fixture();try{
 const total=db.prepare('SELECT total_changes() n').get().n,plan=migration.createPurchaseMigrationDryRun(db,options);assert.equal(db.prepare('SELECT total_changes() n').get().n,total);assert.equal(plan.plan.changes.length,1);
 const result=migration.applyPurchaseMigration(db,plan,{actorId:'usr-milad-zamani'});assert.equal(result.changedRequests,1);assert.equal(result.otherDataUnchanged,true);
 const row=db.prepare("SELECT * FROM purchase_requests WHERE id='P'").get(),items=JSON.parse(row.items);assert.equal(items[0].quantity,1);assert.deepEqual(items[0].unknown,{keep:true});assert.equal(items[1].quantity,.1234567);assert.equal(row.notes,'keep exact');assert.equal(row.status,'purchased');
 assert.equal(db.prepare('SELECT revision FROM operation_revision').get().revision,1);assert.equal(db.prepare('SELECT revision FROM production_supply_revision').get().revision,9);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,1);
 const again=migration.applyPurchaseMigration(db,plan,{actorId:'usr-milad-zamani'});assert.equal(again.replayed,true);assert.equal(again.changedRequests,0);assert.equal(db.prepare('SELECT revision FROM operation_revision').get().revision,1);
 }finally{db.close();}
});
test('AC06 any change after the dry run or tampering with its plan stops before migration writes',()=>{
 assert.equal(typeof migration.createPurchaseMigrationDryRun,'function');const db=fixture();try{
 const plan=migration.createPurchaseMigrationDryRun(db,options),bad=structuredClone(plan);bad.plan.changes[0].after.status='received';assert.throws(()=>migration.applyPurchaseMigration(db,bad,{actorId:'usr-milad-zamani'}),/digest|PLAN/i);
 db.exec("UPDATE protected_data SET value=1");assert.throws(()=>migration.applyPurchaseMigration(db,plan,{actorId:'usr-milad-zamani'}),/snapshot|STALE/i);assert.equal(JSON.parse(db.prepare('SELECT items FROM purchase_requests').get().items)[0].quantity,.001);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,0);
 }finally{db.close();}
});
for(const sql of ["UPDATE protected_data SET value=2","UPDATE purchase_requests SET notes='unexpected' WHERE id=NEW.id"])
 test('AC06 an unexpected trigger write rolls back the entire migration: '+sql,()=>{
 assert.equal(typeof migration.createPurchaseMigrationDryRun,'function');const db=fixture();try{
 db.exec(`CREATE TRIGGER unexpected_write AFTER UPDATE ON purchase_requests BEGIN ${sql};END`);const plan=migration.createPurchaseMigrationDryRun(db,options);assert.throws(()=>migration.applyPurchaseMigration(db,plan,{actorId:'usr-milad-zamani'}),/preserv|UNEXPECTED/i);
 assert.equal(JSON.parse(db.prepare('SELECT items FROM purchase_requests').get().items)[0].quantity,.001);assert.equal(db.prepare('SELECT notes FROM purchase_requests').get().notes,'keep exact');assert.equal(db.prepare('SELECT revision FROM operation_revision').get().revision,0);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,0);assert.equal(db.prepare('SELECT value FROM protected_data').get().value,0.12345678901234566);
 }finally{db.close();}
});
test('AC06 no eligible changes means no UPDATE, no audit and no marker data',()=>{
 assert.equal(typeof migration.createPurchaseMigrationDryRun,'function');const db=fixture();try{const plan=migration.createPurchaseMigrationDryRun(db,{...options,roundingApprovals:[]}),n=db.prepare('SELECT total_changes() n').get().n;assert.equal(plan.plan.changes.length,0);const result=migration.applyPurchaseMigration(db,plan,{actorId:'usr-milad-zamani'});assert.equal(result.changedRequests,0);assert.equal(db.prepare('SELECT total_changes() n').get().n,n);}finally{db.close();}
});
test('AC06 approved quantity with separate execution approval pending cannot be applied',()=>{
 const db=fixture();try{const plan=migration.createPurchaseMigrationDryRun(db,{...options,liveApplyAuthorization:'requires_separate_owner_confirmation'}),n=db.prepare('SELECT total_changes() n').get().n;
 assert.throws(()=>migration.applyPurchaseMigration(db,plan,{actorId:'usr-milad-zamani'}),/AC06_APPLY_REQUIRES_OWNER_CONFIRMATION/);assert.equal(db.prepare('SELECT total_changes() n').get().n,n);assert.equal(JSON.parse(db.prepare('SELECT items FROM purchase_requests').get().items)[0].quantity,.001);
 }finally{db.close();}
});
test('AC06 one migration ID cannot execute a different plan on disjoint requests later',()=>{
 const db=fixture();try{
 const first=migration.createPurchaseMigrationDryRun(db,options);migration.applyPurchaseMigration(db,first,{actorId:'usr-milad-zamani'});
 db.prepare('INSERT INTO purchase_requests VALUES(?,?,?,?,?,?,?,?)').run('P2','PR-TEST-2','purchased',JSON.stringify([{itemName:'دیگر',unit:'عدد',quantity:.1}]),0,'','2026-10-01 00:00:00','unchanged');
 const second=migration.createPurchaseMigrationDryRun(db,{...options,roundingApprovals:[{requestId:'P2',index:0,from:.1,to:1}]});
 assert.throws(()=>migration.applyPurchaseMigration(db,second,{actorId:'usr-milad-zamani'}),/MARKER|ALREADY_APPLIED/);assert.equal(JSON.parse(db.prepare("SELECT items FROM purchase_requests WHERE id='P2'").get().items)[0].quantity,.1);assert.equal(db.prepare('SELECT count(*) n FROM purchase_request_history').get().n,1);
 const empty=migration.createPurchaseMigrationDryRun(db,{...options,roundingApprovals:[]});assert.throws(()=>migration.applyPurchaseMigration(db,empty,{actorId:'usr-milad-zamani'}),/MARKER|ALREADY_APPLIED/);
 }finally{db.close();}
});
test('AC06 explicit CLI dry-run leaves database bytes intact and apply/replay uses only that plan',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bpa-purchase-migration-')),source=join(dir,'source.sqlite'),input=join(dir,'options.json'),plan=join(dir,'plan.json'),result=join(dir,'result.json');
 try{fixture(source).close();writeFileSync(input,JSON.stringify(options));const before=readFileSync(source),cli=fileURLToPath(new URL('../scripts/migrate-legacy-purchases.mjs',import.meta.url));
 const run=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',windowsHide:true});
 const dry=run(['--dry-run','--database',source,'--options',input,'--output',plan]);assert.equal(dry.status,0,dry.stderr);assert.deepEqual(readFileSync(source),before);
 const apply=run(['--apply','--database',source,'--plan',plan,'--actor','usr-milad-zamani','--output',result]);assert.equal(apply.status,0,apply.stderr);assert.equal(JSON.parse(readFileSync(result)).changedRequests,1);
 const after=readFileSync(source),replay=run(['--apply','--database',source,'--plan',plan,'--actor','usr-milad-zamani','--output',join(dir,'replay.json')]);assert.equal(replay.status,0,replay.stderr);assert.equal(JSON.parse(replay.stdout).replayed,true);assert.deepEqual(readFileSync(source),after);
 const bad=run(['--dry-run','--database',source,'--options',input,'--output',source]);assert.notEqual(bad.status,0);assert.deepEqual(readFileSync(source),after);
 }finally{const resolved=join(tmpdir(),'bpa-purchase-migration-');assert.ok(dir.startsWith(resolved));rmSync(dir,{recursive:true,force:true});}
});
