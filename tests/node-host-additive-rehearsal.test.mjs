import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as rehearsal from '../scripts/release/rehearse.mjs';
import {migrationDelta} from '../scripts/release/lib/migrations.mjs';
import {runtimeScripts} from '../scripts/release/lib/runtime-chunked.mjs';
import {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations,releaseMigrations} from '../deployment/node-host/release-migrations.mjs';
import {stageHostMigrationFixture} from './helpers/host-migration-fixture.mjs';
const {schemaState,captureReviewedColumns,checkBusinessRecords}=rehearsal;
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

test('0153 rehearses an empty display chart beside live HR tables and rejects schema drift',async t=>{
 const db=new Database(':memory:');t.after(()=>db.close());
 db.exec("CREATE TABLE hr_positions(id TEXT PRIMARY KEY); INSERT INTO hr_positions VALUES('POS-FACTORY-MANAGER')");
 const migration=releaseMigrations.find(m=>m.id==='0153-org-chart-publications');
 const options={environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[migration]};
 await applyPublisherReleaseMigrations(db,options);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM org_chart_publications').get().n,0);
 assert.equal(db.prepare('SELECT id FROM hr_positions').get().id,'POS-FACTORY-MANAGER');
 assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
 db.exec('DELETE FROM host_schema_updates; ALTER TABLE org_chart_publications ADD COLUMN extra TEXT');
 await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/ORG_CHART_PUBLICATIONS_SCHEMA_MISMATCH/);
});

const sourceId='0152-injection-request-catalog-source';
const sourceMigration=releaseMigrations.find(row=>row.id===sourceId);
async function injectionCatalogRehearsal(t,{beforeMigration=()=>{},afterMigration=()=>{},apply}={}){
 const db=new Database(':memory:');
 t.after(()=>db.close());
 db.exec(`PRAGMA foreign_keys=ON;
   CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY);
   CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY);
   CREATE TABLE injection_material_requests(id TEXT PRIMARY KEY, material_item_id TEXT NOT NULL, material_lot TEXT NOT NULL);
   CREATE INDEX injection_requests_by_stock ON injection_material_requests(material_item_id,material_lot);
   INSERT INTO inventory_catalog VALUES('PPA2');
   INSERT INTO injection_material_requests VALUES('R','ITEM','LOT'),('S','OTHER','OTHER-LOT');`);
 beforeMigration(db);
 const before=schemaState(db),reviewed=captureReviewedColumns(db,[sourceId]);
 if(apply)apply(db);
 else await applyPublisherReleaseMigrations(db,{environment:'liara-production',productionEnabled:'0',backupVerified:true,migrations:[sourceMigration]});
 afterMigration(db);
 return ()=>checkBusinessRecords(db,before.fingerprints,schemaState(db).fingerprints,reviewed);
}

test('0152 rehearsal proves all existing request columns survive and the new FK is null',async t=>{
 const check=await injectionCatalogRehearsal(t);
 assert.deepEqual(check(),{changedTables:[],additions:[{table:'injection_material_requests',column:'requested_material_catalog_id',rows:2}]});
});

test('0152 rehearsal rejects a non-null initial catalog, any old row edit and a malformed FK',async t=>{
 const backfill=await injectionCatalogRehearsal(t,{afterMigration:db=>db.exec("UPDATE injection_material_requests SET requested_material_catalog_id='PPA2' WHERE id='R'")});
 assert.throws(backfill,/REHEARSAL_ADDED_COLUMN_VALUE_CHANGED/);
 const oldEdit=await injectionCatalogRehearsal(t,{afterMigration:db=>db.exec("UPDATE injection_material_requests SET material_lot='NEW' WHERE id='S'")});
 assert.throws(oldEdit,/REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES/);
 const foreign=await injectionCatalogRehearsal(t,{apply:db=>db.exec('ALTER TABLE injection_material_requests ADD COLUMN requested_material_catalog_id TEXT REFERENCES inventory_catalog(id) ON DELETE SET NULL')});
 assert.throws(foreign,/REHEARSAL_COLUMN_DECLARATION_CHANGED/);
});

test('0152 rehearsal preserves an already installed populated source column',async t=>{
 const prior=db=>db.exec("ALTER TABLE injection_material_requests ADD COLUMN requested_material_catalog_id TEXT REFERENCES inventory_catalog(id) ON DELETE RESTRICT; UPDATE injection_material_requests SET requested_material_catalog_id='PPA2' WHERE id='R';");
 const installed=await injectionCatalogRehearsal(t,{beforeMigration:prior});
 assert.deepEqual(installed(),{changedTables:[],additions:[]});
 const mutation=await injectionCatalogRehearsal(t,{beforeMigration:prior,afterMigration:db=>db.exec("UPDATE injection_material_requests SET requested_material_catalog_id=NULL WHERE id='R'")});
 assert.throws(mutation,/REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES/);
});

const installedRecipeId='0167-assembly-flow-recipe-revisions';
const startupIds=['0166-raw-parts-transfer-catalog','0168-hr-request-amendments'];

test('0166 and 0168 append to the already deployed registry and preserve its order',()=>{
 const historicalRegistry=releaseMigrations.filter(row=>row.id.slice(0,4)<='0168');
 const installed=historicalRegistry.filter(row=>!startupIds.includes(row.id));
 assert.equal(installed.at(-1).id,installedRecipeId);
 const delta=migrationDelta(installed,historicalRegistry);
 assert.deepEqual(delta.ids,startupIds);
 assert.deepEqual(delta.additive.map(row=>row.id),startupIds);
});

test('late-numbered migration rehearsal checks applied order and canonical installed markers',()=>{
 const before=[installedRecipeId];
 const after=[startupIds[0],installedRecipeId,startupIds[1]];
 assert.equal(rehearsal.rehearsedMigrationMarkersMatch(before,startupIds,after,startupIds),true);
 assert.equal(rehearsal.rehearsedMigrationMarkersMatch(before,[...startupIds].reverse(),after,startupIds),false);
 assert.equal(rehearsal.rehearsedMigrationMarkersMatch(before,startupIds,[...after,'1699-extra'],startupIds),false);
 assert.equal(rehearsal.rehearsedMigrationMarkersMatch(before,startupIds,after.slice(1),startupIds),false);
});

test('0166 keeps old transfer rows and indexes exact, then replays both startup migrations without writes',async t=>{
 const db=new Database(':memory:');
 t.after(()=>db.close());
 const drizzle=new URL('../drizzle/',import.meta.url);
 const candidateNumbers=startupIds.map(id=>id.slice(0,4));
 for(const name of readdirSync(drizzle).filter(name=>/^\d{4}_.+\.sql$/.test(name)&&!candidateNumbers.includes(name.slice(0,4))).sort())
  db.exec(readFileSync(new URL(name,drizzle),'utf8'));
 db.exec(`PRAGMA foreign_keys=ON;
   CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
   INSERT INTO inventory_catalog(id,code,name) VALUES('CAT','SYNTHETIC-CAT','Synthetic part');
   INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,requested_by_user_id,requested_by_name)
     VALUES('X','SYNTHETIC-X','FROM','TO','PART','Synthetic part','piece',2,'USER','Synthetic user'),
           ('Y','SYNTHETIC-Y','FROM','TO','PART','Synthetic part','piece',5,'USER','Synthetic user');`);
 for(const row of releaseMigrations.filter(row=>!startupIds.includes(row.id)))
  db.prepare('INSERT INTO host_schema_updates(id) VALUES(?)').run(row.id);
 const before=schemaState(db),reviewed=captureReviewedColumns(db,startupIds);
 const options={sqlDirectory:stageHostMigrationFixture(t)};
 const first=await applyAdditiveReleaseMigrations(db,options);
 const after=schemaState(db);
 assert.deepEqual(first.applied,startupIds);
 assert.equal(rehearsal.rehearsedMigrationMarkersMatch(before.migrations,first.applied,after.migrations,startupIds),true);
 const check=()=>checkBusinessRecords(db,before.fingerprints,schemaState(db).fingerprints,reviewed);
 assert.deepEqual(check(),{changedTables:[],additions:[{table:'warehouse_transfers',column:'raw_parts_catalog_id',rows:2}]});
 assert.equal(after.fingerprints.hr_request_amendments.rows,0);
 assert.deepEqual((await applyAdditiveReleaseMigrations(db,options)).applied,[]);
 assert.deepEqual(schemaState(db),after);
 db.exec("UPDATE warehouse_transfers SET raw_parts_catalog_id='CAT' WHERE id='X'");
 assert.throws(check,/REHEARSAL_ADDED_COLUMN_VALUE_CHANGED/);
 db.exec("UPDATE warehouse_transfers SET raw_parts_catalog_id=NULL,quantity=9 WHERE id='X'");
 assert.throws(check,/REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES/);
});


test('invoice release protects both existing ledgers and accepts only the new empty column',async t=>{
 const db=new Database(':memory:');
 t.after(()=>db.close());
 db.exec(`CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY);
  CREATE TABLE purchase_receipts(id TEXT PRIMARY KEY, receipt_no TEXT NOT NULL);
  CREATE TABLE inventory_movements(id TEXT PRIMARY KEY, reference_no TEXT NOT NULL, quantity REAL);
  INSERT INTO purchase_receipts VALUES('P','RCV-001');
  INSERT INTO inventory_movements VALUES('M','QC-001',3.5);`);
 const invoiceMigrations=['0170-purchase-receipt-invoice-no','0171-inventory-movement-invoice-no'];
 const migrations=releaseMigrations.filter(({id})=>invoiceMigrations.includes(id));
 assert.deepEqual(migrations.map(({id,mode})=>[id,mode]),[
  ['0170-purchase-receipt-invoice-no','additive'],
  ['0171-inventory-movement-invoice-no','additive'],
 ]);
 const markers=migrations.map(({id})=>id);
 const previous=schemaState(db).fingerprints;
 const reviewed=captureReviewedColumns(db,markers);
 const releaseFingerprints=async()=>{
  const process={env:{BPA_ENVIRONMENT:'liara-production',BPA_PRODUCTION_ENABLED:'1'}};
  const realRequire=createRequire(import.meta.url);
  const require=id=>{
   if(id==='node:fs/promises')return {readFile:async()=>JSON.stringify({version:'test'})};
   if(id==='better-sqlite3')return class{
    transaction(fn){return db.transaction(fn)}
    prepare(sql){return db.prepare(sql)}
    pragma(...args){return db.pragma(...args)}
    close(){}
   };
   return realRequire(id);
  };
  return (await runInNewContext('('+runtimeScripts.databaseFn.toString()+')({version:"test"})',{require,process})).fingerprints;
 };
 const before=await releaseFingerprints();
 for(const {file} of migrations)db.exec(readFileSync(new URL('../deployment/node-host/release-migrations/'+file,import.meta.url),'utf8'));
 assert.deepEqual(checkBusinessRecords(db,previous,schemaState(db).fingerprints,reviewed).additions,[
  {table:'purchase_receipts',column:'invoice_no',rows:1},
  {table:'inventory_movements',column:'invoice_no',rows:1},
 ]);
 assert.equal(JSON.stringify(await releaseFingerprints()),JSON.stringify(before));
 db.exec("UPDATE purchase_receipts SET invoice_no='00007/ب'");
 const populated=await releaseFingerprints();
 assert.notEqual(populated.purchase_receipts.sha256,before.purchase_receipts.sha256);
 assert.equal(populated.inventory_movements.sha256,before.inventory_movements.sha256);
 assert.throws(()=>checkBusinessRecords(db,previous,schemaState(db).fingerprints,reviewed),/REHEARSAL_ADDED_COLUMN_VALUE_CHANGED/);
 db.exec("UPDATE purchase_receipts SET invoice_no='';UPDATE inventory_movements SET quantity=4");
 assert.notEqual((await releaseFingerprints()).inventory_movements.sha256,before.inventory_movements.sha256);
 assert.throws(()=>checkBusinessRecords(db,previous,schemaState(db).fingerprints,reviewed),/REHEARSAL_UNEXPECTED_BUSINESS_RECORD_CHANGES/);
});
