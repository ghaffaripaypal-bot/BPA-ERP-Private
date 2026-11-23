import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {schemaState,captureReviewedColumns,checkBusinessRecords} from '../scripts/release/rehearse.mjs';
import {applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
const Database=createRequire(new URL('../deployment/node-host/package.json',import.meta.url))('better-sqlite3');
const ids=['0145-daily-report-reminder-structure','0146-chat-read-cursor'];
const migrate=db=>applyPublisherReleaseMigrations(db,{environment:'liara-production',productionEnabled:'0',backupVerified:true,sqlDirectory:new URL('../deployment/node-host/release-migrations/',import.meta.url),migrations:releaseMigrations.filter(m=>ids.includes(m.id))});

async function run(t,{beforeMigration=()=>{},afterMigration=()=>{},markers=ids,apply=migrate}={}){
 const db=new Database(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY);
 CREATE TABLE payroll_entries(id TEXT PRIMARY KEY,amount INTEGER, attachment BLOB);
 CREATE TABLE conversation_members(user_id TEXT NOT NULL, room TEXT NOT NULL, UNIQUE(user_id,room));
 CREATE TABLE other_rows(id INTEGER PRIMARY KEY,note TEXT);
 INSERT INTO payroll_entries VALUES('one',9007199254740993,X'00ff'),('two',4,X'');
 INSERT INTO conversation_members VALUES('person','room'),('other','room');
 INSERT INTO other_rows VALUES(1,'keep');`);
 beforeMigration(db);
 const before=schemaState(db),reviewed=captureReviewedColumns(db,markers);
 await apply(db);
 afterMigration(db);
 return ()=>checkBusinessRecords(db,before.fingerprints,schemaState(db).fingerprints,reviewed);
}

test('both reviewed migrations verify old populated projections, rowids and the exact default for every existing row',async t=>{
 const check=await run(t);
 assert.deepEqual(check(),{changedTables:[],additions:[{table:'payroll_entries',column:'daily_report_fine',rows:2},{table:'conversation_members',column:'last_read_message_id',rows:2}]});
});

test('historically populated fine remains part of the old projection',async t=>{
 const beforeMigration=db=>db.exec("ALTER TABLE payroll_entries ADD COLUMN daily_report_fine REAL NOT NULL DEFAULT 0; UPDATE payroll_entries SET daily_report_fine=125 WHERE id='one'");
 const check=await run(t,{beforeMigration});
 assert.deepEqual(check().additions,[{table:'conversation_members',column:'last_read_message_id',rows:2}]);
 const mutated=await run(t,{beforeMigration,afterMigration:db=>db.exec("UPDATE payroll_entries SET daily_report_fine=0")});
 assert.throws(mutated,/REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES/);
});

const mutations=[
 ["UPDATE payroll_entries SET amount=9007199254740992 WHERE id='one'",'UNEXPECTED_BUSINESS_RECORD_CHANGES'],
 ["UPDATE payroll_entries SET attachment=X'ff00' WHERE id='one'",'UNEXPECTED_BUSINESS_RECORD_CHANGES'],
 ["UPDATE conversation_members SET rowid=9 WHERE user_id='other'",'UNEXPECTED_BUSINESS_RECORD_CHANGES'],
 ["DELETE FROM conversation_members WHERE user_id='other'",'UNEXPECTED_BUSINESS_RECORD_CHANGES'],
 ["UPDATE payroll_entries SET daily_report_fine=1 WHERE id='two'",'ADDED_COLUMN_VALUE_CHANGED'],
 ["UPDATE conversation_members SET last_read_message_id='message' WHERE user_id='other'",'ADDED_COLUMN_VALUE_CHANGED'],
 ["ALTER TABLE payroll_entries ADD COLUMN unreviewed TEXT",'OLD_SCHEMA_CHANGED'],
 ["CREATE INDEX changed ON payroll_entries(amount)",'OLD_SCHEMA_CHANGED'],
 ["UPDATE other_rows SET note='changed'",'UNEXPECTED_BUSINESS_RECORD_CHANGES'],
];
for(const [sql,code] of mutations)test('populated rehearsal rejects '+sql,async t=>{
 const check=await run(t,{afterMigration:db=>db.exec(sql)});
 assert.throws(check,new RegExp('REHEARSAL_'+code));
});

test('a differently declared default and an unrelated migration cannot use the exception',async t=>{
 const wrong=await run(t,{apply:db=>db.exec("ALTER TABLE payroll_entries ADD COLUMN daily_report_fine REAL NOT NULL DEFAULT 1; ALTER TABLE conversation_members ADD COLUMN last_read_message_id TEXT NOT NULL DEFAULT ''")});
 assert.throws(wrong,/REHEARSAL_COLUMN_DECLARATION_CHANGED/);
 const unreviewed=await run(t,{markers:[]});assert.throws(unreviewed,/REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES/);
});

test('0147 is an empty additive table; rehearsal preserves all old records and replay writes nothing',async t=>{
 const db=new Database(':memory:');t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON;CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY);CREATE TABLE personnel(id TEXT PRIMARY KEY, full_name TEXT);INSERT INTO personnel VALUES('A','Synthetic');");
 const baseline=schemaState(db);
 const migration=releaseMigrations.find(m=>m.id==='0147-attendance-personnel-aliases');
 assert.equal(migration.mode,'additive');
 const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[migration.id]);
 const after=schemaState(db);
 assert.deepEqual(Object.keys(after.fingerprints).filter(name=>!Object.hasOwn(baseline.fingerprints,name)),['attendance_personnel_aliases']);
 assert.equal(after.fingerprints.attendance_personnel_aliases.rows,0);
 assert.equal(after.foreignKeyViolations,0);assert.equal(after.integrity,'ok');
 assert.deepEqual(checkBusinessRecords(db,baseline.fingerprints,after.fingerprints,[]),{changedTables:[],additions:[]});
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
 assert.deepEqual(schemaState(db),after);
 const malformed=new Database(':memory:');t.after(()=>malformed.close());
 malformed.exec("CREATE TABLE personnel(id TEXT PRIMARY KEY);CREATE TABLE attendance_personnel_aliases(id TEXT,source_key TEXT,printed_name TEXT,personnel_id TEXT,created_by_user_id TEXT,created_at TEXT)");
 await assert.rejects(()=>applyPublisherReleaseMigrations(malformed,options),/ATTENDANCE_ALIAS_SCHEMA_MISMATCH/);
 assert.equal(malformed.prepare('SELECT COUNT(*) n FROM host_schema_updates').get().n,0);
});

test('0148 preserves populated historical payroll, runs twice and detects an incompatible basis table',async t=>{
 const db=new Database(':memory:');t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON;CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY);CREATE TABLE payroll_entries(id TEXT PRIMARY KEY, net_pay REAL);INSERT INTO payroll_entries VALUES('OLD',12345)");
 const before=schemaState(db),migration=releaseMigrations.find(m=>m.id==='0148-payroll-overtime-sources');
 const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[migration.id]);
 const after=schemaState(db);
 assert.equal(after.fingerprints.payroll_overtime_sources.rows,0);
 assert.deepEqual(checkBusinessRecords(db,before.fingerprints,after.fingerprints,[]),{changedTables:[],additions:[]});
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);assert.deepEqual(schemaState(db),after);
 db.exec("DELETE FROM host_schema_updates; ALTER TABLE payroll_overtime_sources ADD COLUMN extra TEXT");
 await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/PAYROLL_OVERTIME_SCHEMA_MISMATCH/);
});

test('0149 installs an empty assignment catalog and preserves existing stock on replay',async t=>{
 const db=new Database(':memory:');t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE warehouses(id TEXT PRIMARY KEY); CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY); CREATE TABLE inventory_items(id TEXT PRIMARY KEY, current_qty REAL); INSERT INTO inventory_items VALUES('existing',2.5)");
 const migration=releaseMigrations.find(m=>m.id==='0149-warehouse-catalog-assignments');
 const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[migration.id]);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM warehouse_catalog_assignments').get().n,0);
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
 assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,2.5);
 db.exec('DELETE FROM host_schema_updates; ALTER TABLE warehouse_catalog_assignments ADD COLUMN extra TEXT');
 await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/WAREHOUSE_CATALOG_ASSIGNMENTS_SCHEMA_MISMATCH/);
});

test('0151 creates an empty softener-receipt table, preserves populated rows, repeats safely and detects drift',async t=>{
 const db=new Database(':memory:');t.after(()=>db.close());
 db.exec("CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY); CREATE TABLE inventory_items(id TEXT PRIMARY KEY); INSERT INTO injection_material_requests VALUES('R');");
 const migration=releaseMigrations.find(m=>m.id==='0151-injection-softener-deliveries'),options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 await applyPublisherReleaseMigrations(db,options);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_softener_deliveries').get().n,0);
 assert.equal(db.prepare('SELECT id FROM injection_material_requests').get().id,'R');
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
 db.exec('DELETE FROM host_schema_updates; ALTER TABLE injection_softener_deliveries ADD COLUMN extra TEXT');
 await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/INJECTION_SOFTENER_DELIVERIES_SCHEMA_MISMATCH/);
});
