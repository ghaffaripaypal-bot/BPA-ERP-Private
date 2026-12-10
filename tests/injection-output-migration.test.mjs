import {seedVerifiedHostSchema} from './helpers/host-migration-fixture.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import{readFileSync,readdirSync,mkdtempSync,copyFileSync,mkdirSync,existsSync}from'node:fs';import{join}from'node:path';
import{releaseMigrations,applyPublisherReleaseMigrations,applyAdditiveReleaseMigrations}from'../deployment/node-host/release-migrations.mjs';
import{seed0420AdditiveFixture}from'./helpers/host-migration-fixture.mjs';
const root=new URL('../',import.meta.url),id='0120-injection-output-stock',file='0120_injection_output_stock.sql';
// Assemble the publisher's real registry sources, including renamed packages such as 0121.
function publisherFixtureDirectory(parent){mkdirSync(parent,{recursive:true});const directory=mkdtempSync(parent instanceof URL?new URL('migration-sql-',parent):join(parent,'migration-sql-'));for(const migration of releaseMigrations)copyFileSync(new URL('drizzle/'+(migration.source||migration.file),root),join(directory,migration.file));return directory;}
const sqlDirectory=publisherFixtureDirectory(new URL('../output/injection-prefill-20261104/',import.meta.url));
const maintenance={environment:'liara-production',productionEnabled:'0',backupVerified:true,sqlDirectory};
test('publisher fixture creates a missing parent and packages exact real registry sources',()=>{const parent=join(sqlDirectory,'fresh-parent','nested');assert.equal(existsSync(parent),false);const directory=publisherFixtureDirectory(parent);for(const migration of releaseMigrations)assert.equal(readFileSync(join(directory,migration.file),'utf8'),readFileSync(new URL('drizzle/'+(migration.source||migration.file),root),'utf8'));});
function fixture(){const db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<'0118').sort())db.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 db.exec(`INSERT INTO factory_users(id,username,display_name,role_title) VALUES('usr-vahedi','mig-vahedi','واحدی','انبار کلین‌روم'),('usr-arefnia','mig-arefnia','عارف‌نیا','سرپرست تزریق');
 INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name) VALUES('CLEAN','WH-CLEAN','کلین‌روم','usr-vahedi','واحدی');
 INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty,lot_number) VALUES('OLD','CLEAN','سابقه قدیمی','عدد',17,'OLD-LOT');
 INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES('OLD-Q','OLD-Q','injection','OLD-WF','CLEAN','سابقه قدیمی',17,'OLD-LOT','old','قدیمی');
 CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
 db.exec(readFileSync(new URL('drizzle/0134_injection_weight_standards.sql',root),'utf8'));
 seed0420AdditiveFixture(db);
 seedVerifiedHostSchema(db);
 // Install the reviewed later schema before marking its migrations installed.
 for(const file of ['0173_exit_permits.sql','0174_qc_invoice_no.sql'])
  db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
 db.exec(readFileSync(new URL('deployment/node-host/release-migrations/0169_inventory_catalog_consolidations.sql',root),'utf8'));
 for(const m of releaseMigrations.filter(m=>m.id!==id))db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(m.id);return db;}
const snapshot=db=>({stocks:db.prepare('SELECT * FROM inventory_items').all(),releases:db.prepare('SELECT * FROM quality_releases').all(),movements:db.prepare('SELECT * FROM inventory_movements').all()});
test('120 is publisher-only and packages identical SQL; installs exact Vahedi custody with Arefnia view-only, no historical stock changes',async()=>{const db=fixture();try{
 assert.equal(releaseMigrations.find(m=>m.id===id).mode,'publisher');assert.equal(readFileSync(new URL('drizzle/'+file,root),'utf8'),readFileSync(new URL('deployment/node-host/release-migrations/'+file,root),'utf8'));
 const before=snapshot(db);await applyAdditiveReleaseMigrations(db,maintenance);assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='injection_output_receipts'").get().n,0);
 assert.deepEqual((await applyPublisherReleaseMigrations(db,maintenance)).applied,[id]);assert.deepEqual(snapshot(db),before);
 const wh=db.prepare("SELECT * FROM warehouses WHERE code='WH-INJECTION'").get();assert.equal(wh.keeper_user_id,'usr-vahedi');assert.equal(wh.keeper_name,'واحدی');assert.equal(wh.name,'انبار تزریق');
 const access=db.prepare("SELECT * FROM warehouse_user_access WHERE user_id='usr-arefnia' AND warehouse_id=?").get(wh.id);assert.deepEqual([access.can_view,access.can_record,access.can_edit,access.can_approve],[1,0,0,0]);
 const role=db.prepare("SELECT * FROM user_permission_overrides WHERE user_id='usr-arefnia' AND view_id='warehouse'").get();assert.deepEqual([role.can_view,role.can_record,role.can_edit,role.can_approve],[1,0,0,0]);
 assert.equal(db.prepare('SELECT count(*) n FROM injection_output_receipts').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM injection_output_handoffs').get().n,0);
 const audit=db.prepare("SELECT * FROM audit_events WHERE id LIKE 'migration-0120-%'").all();assert.equal(audit.length,2);assert.deepEqual((await applyPublisherReleaseMigrations(db,maintenance)).applied,[]);assert.deepEqual(db.prepare("SELECT * FROM audit_events WHERE id LIKE 'migration-0120-%'").all(),audit);assert.deepEqual(snapshot(db),before);
}finally{db.close();}});
for(const mutation of ["UPDATE warehouses SET keeper_user_id='other' WHERE code='WH-CLEAN'","UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'","INSERT INTO warehouses(id,code,name,keeper_user_id) VALUES('BAD','WH-INJECTION','unexpected','other')"])
test('120 refuses unknown or inactive custody and rolls new schema/master/marker back: '+mutation,async()=>{const db=fixture();try{db.exec(mutation);const before=snapshot(db);await assert.rejects(applyPublisherReleaseMigrations(db,maintenance),/INJECTION_OUTPUT_CUSTODY|malformed JSON/);assert.equal(db.prepare('SELECT count(*) n FROM host_schema_updates WHERE id=?').get(id).n,0);assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='injection_output_receipts'").get().n,0);assert.deepEqual(snapshot(db),before);}finally{db.close();}});
test('120 refuses an unrelated sidecar shape and keeps original rows plus migration marker unchanged',async()=>{const db=fixture();try{db.exec("CREATE TABLE injection_output_receipts(workflow_record_id TEXT PRIMARY KEY,sentinel TEXT);INSERT INTO injection_output_receipts VALUES('preserve','original')");const before=snapshot(db);await assert.rejects(applyPublisherReleaseMigrations(db,maintenance),/INJECTION_OUTPUT_SCHEMA|malformed JSON/);assert.deepEqual(db.prepare('SELECT * FROM injection_output_receipts').all().map(r=>({...r})),[{workflow_record_id:'preserve',sentinel:'original'}]);assert.equal(db.prepare('SELECT count(*) n FROM host_schema_updates WHERE id=?').get(id).n,0);assert.equal(db.prepare("SELECT count(*) n FROM warehouses WHERE code='WH-INJECTION'").get().n,0);assert.deepEqual(snapshot(db),before);}finally{db.close();}});
