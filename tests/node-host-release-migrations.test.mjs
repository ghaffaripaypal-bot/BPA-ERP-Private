import {stageHostMigrationFixture} from './helpers/host-migration-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const root=new URL('../',import.meta.url),modulePath=new URL('deployment/node-host/release-migrations.mjs',root);
const runner=async()=>{assert.ok(existsSync(modulePath),'Host needs an executable release migration runner');return import(modulePath)};
function fixture({pendingJk4=false}={}){const db=new DatabaseSync(':memory:');for(const file of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&f<'0086').sort())db.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));db.exec(`INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-vahedi','fixture-vahedi','Fixture Keeper','fixture',1);INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name,is_active,created_by_user_id) VALUES('WC','WH-CLEAN','fixture','usr-ghavamzadeh','Old Keeper',1,'test');INSERT INTO products(id,code,name) VALUES('P','TEST','Fixture');INSERT INTO bom_revisions(id,product_id,revision_no) VALUES('R','P',1);INSERT INTO bom_lines(id,bom_revision_id,item_name,quantity,unit) VALUES('L','R','Fixture Part','1','unit');INSERT INTO production_plans(id,plan_code,plan_month,product_name,bom_revision_id,target_count,start_date,due_date,created_by_user_id,created_by_name) VALUES('PLAN','PLAN','1405/07','Fixture','R',3,'1405/07/01','1405/07/30','test','test')`);for(const d of [...new Map(JSON.parse(readFileSync(new URL('docs/data/bom-pdf-20261031/definitions.json',root),'utf8')).definitions.map(d=>[d.productCode,d])).values()])db.prepare('INSERT INTO products(id,code,name) VALUES(?,?,?)').run('BASIS-'+d.productCode,d.productCode,d.productName);return pendingJk4?db:keepHistoricalFixture(db);}
const sqlDirectory=stageHostMigrationFixture(test),maintenance={environment:'liara-production',productionEnabled:'0',backupVerified:true};

const jk4Markers=['0128-jk4-role-permissions','0129-jk4-owner-factory-and-stages'];
function keepHistoricalFixture(db) {
 db.exec('CREATE TABLE IF NOT EXISTS host_schema_updates(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
 for(const id of jk4Markers)db.prepare('INSERT OR IGNORE INTO host_schema_updates(id) VALUES(?)').run(id);
 return db;
}
test('JK4 publisher stages both markers atomically and preserves physical warehouse assignments',async()=>{
 const {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner();
 const db=fixture({pendingJk4:true});
 try{
  const role='مسئول انبار کلین‌روم';
  db.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,?,?,?,?)').run('JK4-WAREHOUSE',role,'warehouse',1,1,0,1);
  db.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,?,?,?,?)').run('JK4-INJECTION',role,'injection-plan',0,0,0,0);
  const materialsRole='سرپرست انبارها';
  db.prepare('INSERT INTO factory_users(id,username,display_name,role_title) VALUES(?,?,?,?)').run('usr-ghavamzadeh','ghavamzadeh','قوام‌زاده',materialsRole);
  db.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES(?,?,?,?,?,?,?)').run('JK4-MATERIALS',materialsRole,'warehouse',1,1,1,1);
  const options={sqlDirectory,...maintenance};
  await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  db.exec("INSERT INTO host_schema_updates(id) VALUES('0130-production-shared-pool')");
  const countMarkers=()=>db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id IN (?,?)").get(...jk4Markers).n;
  assert.equal(countMarkers(),0);
  await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/malformed JSON/);
  assert.equal(countMarkers(),0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM role_permissions WHERE id LIKE 'RPERM-jk4-%'").get().n,0);
  const warehouses=db.prepare('SELECT * FROM warehouses ORDER BY id').all();
  const links=db.prepare('SELECT * FROM warehouse_user_access ORDER BY id').all();
  db.prepare("UPDATE factory_users SET role_title=? WHERE id='usr-vahedi'").run(role);
  assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[...jk4Markers,'0131-purchase-receipt-overage','0132-injection-return-stock-origins','0133-el009-policy','0134-injection-weight-standards','0170-purchase-receipt-invoice-no','0171-inventory-movement-invoice-no']);
  assert.equal(countMarkers(),2);
  assert.equal(db.prepare("SELECT role_title FROM factory_users WHERE id='usr-vahedi'").get().role_title,'انباردار کلین‌روم');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM factory_users WHERE role_title='مدیر کارخانه'").get().n,0);
  const readScope=db.prepare("SELECT role_title,can_view,can_record,can_edit,can_approve FROM role_permissions WHERE view_id=?");
  assert.deepEqual(readScope.all('warehouse:manage-settings').map(row=>Object.values(row)),[['انباردار کل',1,1,1,0]]);
  assert.deepEqual(readScope.all('warehouse:existing-network-read').map(row=>Object.values(row)),[['انباردار کل',1,0,0,0]]);
  assert.deepEqual(readScope.all('warehouse:packing-legacy-movement').map(row=>Object.values(row)),[['انباردار کل',1,1,0,0]]);
  assert.deepEqual(readScope.all('warehouse:packing-access-admin').map(row=>Object.values(row)),[['انباردار کل',1,0,1,0]]);
  assert.deepEqual(db.prepare('SELECT * FROM warehouses ORDER BY id').all(),warehouses);
  assert.deepEqual(db.prepare('SELECT * FROM warehouse_user_access ORDER BY id').all(),links);
  assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);
 }finally{db.close();}
});

const cancellationMigration='0100-finance-transaction-cancellations';
test('personnel supervision migration is additive, identical in both runtimes and replay-safe',async()=>{
 const {releaseMigrations,applyPublisherReleaseMigrations}=await runner();
 const migration=releaseMigrations.find(row=>row.id==='0162-personnel-supervision-overrides');
 assert.equal(migration?.mode,'additive');
 assert.deepEqual(readFileSync(new URL('deployment/node-host/release-migrations/'+migration.file,root)),
   readFileSync(new URL('drizzle/'+migration.file,root)));
 const db=fixture();
 try{
  const before=db.prepare('SELECT * FROM personnel ORDER BY id').all();
  const options={...maintenance,migrations:[migration]};
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[migration.id]});
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[]});
  assert.deepEqual(db.prepare('SELECT * FROM personnel ORDER BY id').all(),before);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM personnel_supervision_overrides').get().n,0);
  db.exec('DROP TABLE personnel_supervision_overrides; CREATE TABLE personnel_supervision_overrides(personnel_id TEXT PRIMARY KEY)');
  await assert.rejects(applyPublisherReleaseMigrations(db,options),{message:'PERSONNEL_SUPERVISION_SCHEMA_MISMATCH'});
 }finally{db.close();}
});
test('assistant preferences migrate an existing database once and detect drift on replay',async()=>{
 const {releaseMigrations,applyPublisherReleaseMigrations}=await runner();
 const migration=releaseMigrations.find(row=>row.id==='0165-erp-assistant-preferences');
 assert.equal(migration?.mode,'additive');
 assert.deepEqual(readFileSync(new URL('deployment/node-host/release-migrations/'+migration.file,root)),
   readFileSync(new URL('drizzle/'+migration.file,root)));
 const db=fixture();
 try{
  const options={...maintenance,migrations:[migration]};
  const accounts=db.prepare('SELECT id FROM factory_users ORDER BY id').all();
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[migration.id]});
  db.prepare('INSERT INTO erp_assistant_preferences VALUES(?,?,?,?)').run(accounts[0].id,'deepseek','deepseek-flash','high');
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[]});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM erp_assistant_preferences').get().n,1);
  assert.deepEqual(db.prepare('SELECT id FROM factory_users ORDER BY id').all(),accounts);
  db.exec('ALTER TABLE erp_assistant_preferences ADD COLUMN unexpected TEXT');
  await assert.rejects(applyPublisherReleaseMigrations(db,options),{message:'ERP_ASSISTANT_PREFERENCES_SCHEMA_MISMATCH'});
 }finally{db.close();}
});
test('raw part transfer catalog identity can follow installed recipe revisions and preserves legacy documents on replay',async()=>{
 const {releaseMigrations,applyPublisherReleaseMigrations}=await runner();
 const migration=releaseMigrations.find(row=>row.id==='0166-raw-parts-transfer-catalog');
 const recipes=releaseMigrations.find(row=>row.id==='0167-assembly-flow-recipe-revisions');
 assert.equal(migration?.mode,'additive');
 assert.deepEqual(readFileSync(new URL('deployment/node-host/release-migrations/'+migration.file,root)),
   readFileSync(new URL('drizzle/'+migration.file,root)));
 const db=fixture();
 try {
  db.exec(readFileSync(new URL('drizzle/0090_assembly_flow.sql',root),'utf8'));
  assert.deepEqual(await applyPublisherReleaseMigrations(db,{...maintenance,migrations:[recipes]}),{applied:[recipes.id]});
  db.exec(`INSERT INTO assembly_flow_versions(id,manifest_hash,cutoff,reason,actor_id,actor_name)
    VALUES('fixture-flow','test','1405/08/01','آزمون','test','آزمون');
    INSERT INTO assembly_flow_recipe_revisions(id,flow_version_id,revision_no,previous_id,recipes_json,reason,actor_id,actor_name)
    VALUES('recipe','fixture-flow',1,'','{}','آزمون','test','آزمون')`);
  const recipeBefore=db.prepare('SELECT * FROM assembly_flow_recipe_revisions').all();
  db.exec(`INSERT INTO warehouse_transfers(id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,quantity,
   requested_by_user_id,requested_by_name) VALUES('old','HVL-OLD','RAW','CLEAN','OLD-STOCK','قطعه','عدد',6,'usr-vahedi','آزمایشی')`);
  const options={...maintenance,migrations:[migration,recipes]};
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[migration.id]});
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[]});
  assert.deepEqual(db.prepare('SELECT * FROM assembly_flow_recipe_revisions').all(),recipeBefore);
  const old=db.prepare("SELECT transfer_no,quantity,raw_parts_catalog_id FROM warehouse_transfers WHERE id='old'").get();
  assert.deepEqual(Object.values(old),['HVL-OLD',6,null]);
  db.exec('ALTER TABLE warehouse_transfers DROP COLUMN raw_parts_catalog_id');
  await assert.rejects(applyPublisherReleaseMigrations(db,options),{message:'RAW_PARTS_TRANSFER_CATALOG_SCHEMA_MISMATCH'});
 } finally {db.close();}
});
test('HR amendments migrate after assembly revisions, allow just one open change and verify restart shape',async()=>{
 const {releaseMigrations,applyPublisherReleaseMigrations}=await runner();
 const migrations=releaseMigrations.filter(row=>['0167-assembly-flow-recipe-revisions','0168-hr-request-amendments'].includes(row.id));
 assert.deepEqual(migrations.map(row=>row.id),['0167-assembly-flow-recipe-revisions','0168-hr-request-amendments']);
 const migration=migrations[1];
 assert.equal(migration.mode,'additive');
 assert.deepEqual(readFileSync(new URL('deployment/node-host/release-migrations/'+migration.file,root)),
   readFileSync(new URL('drizzle/'+migration.file,root)));
 const db=fixture();
 try{
  const options={...maintenance,migrations,sqlDirectory};
  const before=db.prepare('SELECT * FROM factory_users ORDER BY id').all();
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:migrations.map(row=>row.id)});
  const write=db.prepare(`INSERT INTO hr_request_amendments(id,kind,entity_id,personnel_id,base_revision,fields_json,reason,status,submitted_by_user_id)
    VALUES(?,'leave','TEST-LEAVE','TEST','revision','{}','اصلاح','pending_manager','TEST')`);
  write.run('AMEND-1');
  assert.throws(()=>write.run('AMEND-2'),/UNIQUE constraint/);
  db.exec("UPDATE hr_request_amendments SET status='rejected' WHERE id='AMEND-1'");
  write.run('AMEND-2');
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[]});
  assert.equal(db.prepare('SELECT count(*) n FROM hr_request_amendments').get().n,2);
  assert.deepEqual(db.prepare('SELECT * FROM factory_users ORDER BY id').all(),before);
  db.exec('DROP INDEX idx_hr_request_amendments_pending');
  await assert.rejects(applyPublisherReleaseMigrations(db,options),{message:'HR_REQUEST_AMENDMENTS_SCHEMA_MISMATCH'});
 }finally{db.close();}
});
test('The reviewed catalog consolidation migration installs only inert guards, is replay-safe and detects schema drift',async()=>{
 const {releaseMigrations,applyPublisherReleaseMigrations}=await runner();
 const migration=releaseMigrations.find(row=>row.id==='0169-inventory-catalog-consolidations');
 assert.equal(migration?.mode,'additive');
 assert.deepEqual(readFileSync(new URL('deployment/node-host/release-migrations/'+migration.file,root)),
   readFileSync(new URL('drizzle/'+migration.file,root)));
 const db=fixture();
 try{
  db.exec(`INSERT INTO inventory_catalog(id,code,name) VALUES('CAT-E439A4E4-B','EP045','آزمون قدیم');
    INSERT INTO inventory_items(id,warehouse_id,catalog_item_id,item_name,current_qty) VALUES('TEST-LOT','WC','CAT-E439A4E4-B','آزمون قدیم',7)`);
  const facts=['inventory_catalog','inventory_items','audit_events'];
  const read=()=>facts.map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  const before=read();
  const options={...maintenance,migrations:[migration]};
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[migration.id]});
  assert.deepEqual(await applyPublisherReleaseMigrations(db,options),{applied:[]});
  assert.deepEqual(read(),before);
  assert.equal(db.prepare('SELECT * FROM inventory_catalog_consolidation_active').get(),undefined);
  db.exec('DROP TRIGGER inventory_consolidation_stock_update');
  await assert.rejects(applyPublisherReleaseMigrations(db,options),{message:'INVENTORY_CATALOG_CONSOLIDATION_SCHEMA_MISMATCH'});
 }finally{db.close();}
});
test('weight migration rejects orphan references before or after its marker without touching rows',async()=>{
 const {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner();
 for(const marked of [false,true]){const db=fixture();try{
  const options={sqlDirectory,...maintenance};await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  if(marked)await applyPublisherReleaseMigrations(db,options);else db.exec(readFileSync(new URL('drizzle/0134_injection_weight_standards.sql',root),'utf8'));
  db.exec("PRAGMA foreign_keys=OFF; INSERT INTO injection_weight_batches(id,manifest_hash,source_sha256,source_name,actor_id,actor_name) VALUES('B','h','h','fixture','u','test'); INSERT INTO injection_weight_standards(id,part_id,material_id,mold_code,grams_per_piece,effective_date,revision,batch_id,reason) VALUES('W','MISSING-P','MISSING-M','T',2,'1405/01/01',1,'B','test'); PRAGMA foreign_keys=ON;");
  assert.equal(db.prepare('PRAGMA foreign_key_check(injection_weight_standards)').all().length,2);
  await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/INJECTION_WEIGHT_SCHEMA_MISMATCH/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM injection_weight_standards WHERE id='W'").get().n,1);
  assert.equal(!!db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0134-injection-weight-standards'").get(),marked);
 }finally{db.close();}}
});
test('weight migration rejects a preexisting incompatible schema before recording its marker',async()=>{
 const {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner(),db=fixture();
 try{
  await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  db.exec('CREATE TABLE injection_weight_batches(id TEXT PRIMARY KEY,manifest_hash TEXT,source_sha256 TEXT,source_name TEXT,actor_id TEXT,actor_name TEXT,created_at TEXT)');
  await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/INJECTION_WEIGHT_SCHEMA_MISMATCH/);
  assert.equal(db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0134-injection-weight-standards'").get(),undefined);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='injection_weight_standards'").get(),undefined);
 }finally{db.close();}
});
test('weight standards migration is publisher-gated, additive, packaged and replay-safe',async()=>{
 const {releaseMigrations,applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner(),db=fixture();
 try{
  const id='0134-injection-weight-standards';
  assert.equal(releaseMigrations.find(m=>m.id===id)?.mode,'publisher');
  assert.equal(readFileSync(new URL('deployment/node-host/release-migrations/0134_injection_weight_standards.sql',root),'utf8'),readFileSync(new URL('drizzle/0134_injection_weight_standards.sql',root),'utf8'));
  await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  const before=db.prepare("SELECT * FROM bom_lines WHERE id='L'").get();
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='injection_weight_standards'").get(),undefined);
  await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance,backupVerified:false}),/BACKUP/);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='injection_weight_standards'").get(),undefined);
  assert.ok((await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance})).applied.includes(id));
  assert.deepEqual(db.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),before);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM injection_weight_standards').get().n,0);
  assert.deepEqual((await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance})).applied,[]);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  db.exec("DROP TRIGGER injection_weight_standards_no_update; CREATE TRIGGER injection_weight_standards_no_update BEFORE UPDATE ON injection_weight_standards BEGIN SELECT 1; END");
  await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/INJECTION_WEIGHT_SCHEMA_MISMATCH/);
 }finally{db.close();}
});
function seedFinance(db){
 db.exec("INSERT INTO finance_accounts(id,account_type,name,opening_balance,created_by_user_id,created_by_name) VALUES('FIN-OLD','bank','Original finance account',100,'ORIGINAL','Original actor');INSERT INTO finance_transactions(id,account_id,transaction_date,transaction_type,debit,credit,category,entry_source,is_official_invoice,invoice_received,created_by_user_id,created_by_name) VALUES('FIN-RECEIPT','FIN-OLD','1405/07/01','receipt',30,0,'Original category','account',1,0,'ORIGINAL','Original actor'),('FIN-TEHRAN','','1405/07/02','payment',0,20,'','tehran',1,0,'ORIGINAL','Original actor')");
 return ()=>({accounts:db.prepare('SELECT * FROM finance_accounts ORDER BY id').all(),transactions:db.prepare('SELECT * FROM finance_transactions ORDER BY id').all().map(row=>{if(Object.hasOwn(row,'counterparty_id')){assert.equal(row.counterparty_id,null,'Migration must not infer a counterparty for historical rows');const {counterparty_id,...original}=row;return original;}return {...row};})});
}
test('cancellation sidecar100 is publisher-only, maintenance/backup gated, immutable for original finance rows and idempotent',async()=>{
 const {releaseMigrations,applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner(),db=fixture();
 try{
  const snapshot=seedFinance(db),before=snapshot(),installed=()=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='finance_transaction_cancellations'").get();
  assert.equal(releaseMigrations.find(m=>m.id===cancellationMigration)?.mode,'publisher');
  assert.equal(readFileSync(new URL('deployment/node-host/release-migrations/0100_finance_transaction_cancellations.sql',root),'utf8'),readFileSync(new URL('drizzle/0100_finance_transaction_cancellations.sql',root),'utf8'),'Packaged host SQL must match the reviewed Drizzle migration');
  await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  const markerCount=()=>db.prepare('SELECT COUNT(*) n FROM host_schema_updates WHERE id=?').get(cancellationMigration).n;
  assert.equal(installed(),false);assert.equal(markerCount(),0);assert.deepEqual(snapshot(),before);
  assert.ok(db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0098-optional-production-consumption'").get());
  for(const options of [{...maintenance,productionEnabled:'1'},{...maintenance,backupVerified:false},{...maintenance,environment:'liara-copy'}]){
   await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...options}),/MAINTENANCE|BACKUP|PRODUCTION/);
   assert.equal(installed(),false);assert.equal(markerCount(),0);assert.deepEqual(snapshot(),before);
  }
  const first=await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});
  assert.ok(first.applied.includes(cancellationMigration));assert.equal(installed(),true);assert.equal(markerCount(),1);assert.deepEqual(snapshot(),before);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM finance_transaction_cancellations').get().n,0,'No migration backfill or inferred cancellation');
  db.exec("INSERT INTO finance_transaction_cancellations(transaction_id,reason,cancelled_by_user_id,cancelled_by_name,audit_event_id) VALUES('FIN-RECEIPT','Synthetic copied fixture','TEST','Test actor','TEST-AUDIT')");
  const saved=db.prepare('SELECT * FROM finance_transaction_cancellations').all();
  assert.deepEqual((await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance})).applied,[]);await applyAdditiveReleaseMigrations(db,{sqlDirectory});
  assert.equal(markerCount(),1);assert.deepEqual(snapshot(),before);assert.deepEqual(db.prepare('SELECT * FROM finance_transaction_cancellations').all(),saved);
 }finally{db.close();}
});
test('wrong cancellation sidecar100 schema rolls back with no marker and preserves old finance plus earlier migrations',async()=>{
 const {applyPublisherReleaseMigrations,releaseMigrations}=await runner(),db=fixture();
 try{
  const snapshot=seedFinance(db),before=snapshot();db.exec("CREATE TABLE finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY,sentinel TEXT);INSERT INTO finance_transaction_cancellations VALUES('WRONG','preserve')");
  const schemaBefore=db.prepare("SELECT sql FROM sqlite_schema WHERE name='finance_transaction_cancellations'").get(),wrongRows=db.prepare('SELECT * FROM finance_transaction_cancellations').all();
  await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/malformed JSON/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM host_schema_updates WHERE id=?').get(cancellationMigration).n,0);
  assert.deepEqual(snapshot(),before);assert.deepEqual(db.prepare("SELECT sql FROM sqlite_schema WHERE name='finance_transaction_cancellations'").get(),schemaBefore);assert.deepEqual(db.prepare('SELECT * FROM finance_transaction_cancellations').all(),wrongRows);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0099-full-backup-runs'").get().n,1,'Earlier independently committed migration remains valid');
  db.exec('DROP TABLE finance_transaction_cancellations');const recovered=await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});assert.deepEqual(recovered.applied,releaseMigrations.map(m=>m.id).filter(id=>id>=cancellationMigration && !jk4Markers.includes(id)));assert.deepEqual(snapshot(),before);
 }finally{db.close();}
});

test('full backup evidence schema is skipped at ordinary startup and installed only by verified maintenance publisher',async()=>{
 const {applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner(),db=fixture();
 const installed=()=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='full_backup_runs'").get();
 const marked=()=>!!db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0099-full-backup-runs'").get();
 await applyAdditiveReleaseMigrations(db,{sqlDirectory});assert.equal(installed(),false);assert.equal(marked(),false);
 assert.ok(db.prepare("SELECT 1 FROM host_schema_updates WHERE id='0098-optional-production-consumption'").get(),'Older additive startup behavior remains intact');
 for(const options of [{...maintenance,productionEnabled:'1'},{...maintenance,backupVerified:false},{...maintenance,environment:'liara-copy'}]){
  await assert.rejects(applyPublisherReleaseMigrations(db,{sqlDirectory,...options}),/MAINTENANCE|BACKUP|PRODUCTION/);
  assert.equal(installed(),false);assert.equal(marked(),false);
 }
 const before=db.prepare("SELECT * FROM bom_lines WHERE id='L'").get();
 await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});assert.equal(installed(),true);assert.equal(marked(),true);
 await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});await applyAdditiveReleaseMigrations(db,{sqlDirectory});
 assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0099-full-backup-runs'").get().n,1);
 assert.deepEqual(db.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),before);db.close();
});
test('host applies additive BOM migration twice with old rows unchanged and a durable used lock',async()=>{const {applyAdditiveReleaseMigrations}=await runner();const db=fixture();const before=db.prepare("SELECT * FROM bom_lines WHERE id='L'").get();await applyAdditiveReleaseMigrations(db,{sqlDirectory});await applyAdditiveReleaseMigrations(db,{sqlDirectory});assert.deepEqual(db.prepare("SELECT * FROM bom_lines WHERE id='L'").get(),Object.assign(before,{catalog_item_id:''}));db.exec("DELETE FROM production_plans WHERE id='PLAN'");assert.throws(()=>db.exec("DELETE FROM bom_lines WHERE id='L'"),/BOM_REVISION_USED/);assert.equal(db.prepare("SELECT keeper_user_id FROM warehouses WHERE id='WC'").get().keeper_user_id,'usr-ghavamzadeh');db.close()});
test('custody requires maintenance and verified backup, audits exactly once and survives repeated bootstrap',async()=>{const {applyPublisherReleaseMigrations,applyAdditiveReleaseMigrations}=await runner();const db=fixture();for(const options of [{...maintenance,productionEnabled:'1'},{...maintenance,backupVerified:false},{...maintenance,environment:'liara-copy'}])await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...options}),/MAINTENANCE|BACKUP|PRODUCTION/);await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});const audit=db.prepare("SELECT * FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get();assert.equal(JSON.parse(audit.before_data).keeperUserId,'usr-ghavamzadeh');assert.equal(JSON.parse(audit.after_data).keeperUserId,'usr-vahedi');await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});await applyAdditiveReleaseMigrations(db,{sqlDirectory});assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get().n,1);assert.equal(db.prepare("SELECT keeper_name FROM warehouses WHERE id='WC'").get().keeper_name,'Fixture Keeper');db.close()});
test('audit failure rolls custody and migration marker back',async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec("CREATE TRIGGER fail_custody_audit BEFORE INSERT ON audit_events WHEN NEW.id='migration-0087-cleanroom-custody' BEGIN SELECT RAISE(ABORT,'TEST_AUDIT_FAILED'); END");await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/TEST_AUDIT_FAILED/);assert.equal(db.prepare("SELECT keeper_user_id FROM warehouses WHERE id='WC'").get().keeper_user_id,'usr-ghavamzadeh');assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0087-cleanroom-vahedi-custody'").get().n,0);db.close()});
for(const change of ["UPDATE warehouses SET keeper_user_id='unexpected' WHERE id='WC'","UPDATE factory_users SET is_active=0 WHERE id='usr-vahedi'"])
 test('custody postcondition rejects unexpected keeper or inactive target before marker: '+change,async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec(change);await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/CUSTODY_POSTCONDITION/);assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0087-cleanroom-vahedi-custody'").get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0087-cleanroom-custody'").get().n,0);db.close()});
test('custody grants only the target personal transfer receipt, preserves role and audits actual before/after once',async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec("INSERT INTO role_permissions(id,role_title,view_id,can_view,can_record,can_edit,can_approve) VALUES('V-TRANSFER','fixture','transfer',1,1,1,0)");const role=db.prepare("SELECT * FROM role_permissions WHERE id='V-TRANSFER'").get();await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});const override=db.prepare("SELECT * FROM user_permission_overrides WHERE user_id='usr-vahedi' AND view_id='transfer'").get();assert.equal(override.can_view,1);assert.equal(override.can_record,1);assert.equal(override.can_edit,1);assert.equal(override.can_approve,1);assert.deepEqual(db.prepare("SELECT * FROM role_permissions WHERE id='V-TRANSFER'").get(),role);const audit=db.prepare("SELECT * FROM audit_events WHERE id='migration-0087-cleanroom-transfer-approve'").get();assert.deepEqual(JSON.parse(audit.before_data),{});assert.equal(JSON.parse(audit.after_data).canApprove,1);await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_events WHERE id='migration-0087-cleanroom-transfer-approve'").get().n,1);assert.equal(db.prepare("SELECT revision FROM access_subject_versions WHERE subject_type='user' AND subject_id='usr-vahedi'").get().revision,1);db.close()});
test('existing target override retains record/edit choices while enabling view and receipt approval',async()=>{const {applyPublisherReleaseMigrations}=await runner();const db=fixture();db.exec("INSERT INTO user_permission_overrides(user_id,view_id,can_view,can_record,can_edit,can_approve,updated_by_user_id) VALUES('usr-vahedi','transfer',0,0,1,0,'test')");await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});const row=db.prepare("SELECT * FROM user_permission_overrides WHERE user_id='usr-vahedi' AND view_id='transfer'").get();assert.deepEqual([row.can_view,row.can_record,row.can_edit,row.can_approve],[1,0,1,1]);const audit=db.prepare("SELECT before_data,after_data FROM audit_events WHERE id='migration-0087-cleanroom-transfer-approve'").get();assert.equal(JSON.parse(audit.before_data).canView,0);assert.equal(JSON.parse(audit.after_data).canRecord,0);db.close()});
test('real host bootstrap loads bundled migration SQL twice without changing custody or old BOM rows',async()=>{
 const host=fileURLToPath(new URL('deployment/node-host/',root)),stage=await fs.mkdtemp(path.join(host,'.release-bootstrap-'));
 let child;
 try{
  for(const file of await fs.readdir(host))if(file.endsWith('.mjs'))await fs.copyFile(path.join(host,file),path.join(stage,file));
  for(const file of ['event-wire-time.mjs','report-time.mjs'])await fs.copyFile(new URL('app/lib/'+file,root),path.join(stage,file));
  await fs.mkdir(path.join(stage,'release-migrations'));
  for(const {file} of (await runner()).releaseMigrations)await fs.copyFile(new URL(file,sqlDirectory),path.join(stage,'release-migrations',file));
  const runtime=path.join(stage,'data/runtime');await fs.mkdir(runtime,{recursive:true});
  const db=fixture();db.exec(`VACUUM INTO '${path.join(runtime,'erp.sqlite').replaceAll("'","''")}'`);db.close();
  await fs.writeFile(path.join(runtime,'initialized'),'liara-copy\n');
  await fs.writeFile(path.join(stage,'private-config.json'),JSON.stringify({origin:'http://127.0.0.1',version:'fixture',gateHash:'0'.repeat(64),gateSecret:'x'.repeat(32)}));
  await fs.writeFile(path.join(stage,'routes.mjs'),'export const routes={};');
  for(let attempt=0;attempt<2;attempt++){
   child=spawn(process.execPath,[path.join(stage,'server.mjs')],{cwd:stage,env:{...process.env,BPA_ENVIRONMENT:'liara-copy',BPA_DATA_DIR:path.join(stage,'data'),PORT:'0'},windowsHide:true,stdio:['ignore','pipe','pipe']});
   let output='';
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Host bootstrap timeout: '+output)),15000);child.stdout.on('data',bytes=>{output+=bytes;if(output.includes('HOST_READY')){clearTimeout(timer);resolve()}});child.stderr.on('data',bytes=>{output+=bytes});child.once('error',e=>{clearTimeout(timer);reject(e)});child.once('exit',code=>{clearTimeout(timer);reject(Error('Host bootstrap exited '+code+': '+output))})});
   const exited=once(child,'exit');child.kill();await exited;child=null;
  }
  const actual=new DatabaseSync(path.join(runtime,'erp.sqlite'));
  assert.ok(actual.prepare("SELECT 1 FROM host_schema_updates WHERE id='0086-bom-revision-locks'").get());
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id IN ('0136-warehouse-stock-locations','0137-two-stage-leave')").get().n,2);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND name IN ('warehouse_stock_locations','personnel_leave_supervisors','personnel_leave_approvals')").get().n,3);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND name='full_backup_runs'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0099-full-backup-runs'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND name='finance_transaction_cancellations'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0100-finance-transaction-cancellations'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND name='purchase_request_sources'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0101-purchase-shortage-sources'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND name IN ('purchase_receipts','purchase_receipt_lines')").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0102-purchase-receipts'").get().n,0);
  assert.equal(actual.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0087-cleanroom-vahedi-custody'").get().n,0);
  assert.equal(actual.prepare("SELECT keeper_user_id FROM warehouses WHERE id='WC'").get().keeper_user_id,'usr-ghavamzadeh');
  assert.equal(actual.prepare("SELECT quantity FROM bom_lines WHERE id='L'").get().quantity,'1');
  actual.exec("DELETE FROM production_plans WHERE id='PLAN'");assert.throws(()=>actual.exec("DELETE FROM bom_lines WHERE id='L'"),/BOM_REVISION_USED/);actual.close();
 }finally{if(child&&child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit;}await fs.rm(stage,{recursive:true,force:true})}
});

test('selected-shortage101 is publisher-only, gated, additive to original requests and replay-safe',async()=>{
 const {releaseMigrations,applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations}=await runner(),db=fixture();
 try{
  db.exec("INSERT INTO purchase_requests(id,request_no,subject,items,requested_by_user_id,requested_by_name) VALUES('OLD-PR','OLD-DRK','Original service','[{\"itemName\":\"Original service\",\"quantity\":1,\"unit\":\"خدمت\"}]','ORIGINAL','Original actor')");
  const old=()=>{const row=db.prepare("SELECT * FROM purchase_requests WHERE id='OLD-PR'").get();if(Object.hasOwn(row,'receipt_tracking_version')){assert.equal(row.receipt_tracking_version,0,'102 only adds default0 to old originals');delete row.receipt_tracking_version;}return row;},before=old(),id='0101-purchase-shortage-sources',installed=()=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='purchase_request_sources'").get();
  assert.equal(releaseMigrations.find(m=>m.id===id)?.mode,'publisher');
  assert.equal(readFileSync(new URL('deployment/node-host/release-migrations/0101_purchase_shortage_sources.sql',root),'utf8'),readFileSync(new URL('drizzle/0101_purchase_shortage_sources.sql',root),'utf8'));
  await applyAdditiveReleaseMigrations(db,{sqlDirectory});assert.equal(installed(),false);assert.deepEqual(old(),before);
  for(const options of [{...maintenance,productionEnabled:'1'},{...maintenance,backupVerified:false},{...maintenance,environment:'liara-copy'}]){
   await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...options}),/MAINTENANCE|BACKUP|PRODUCTION/);assert.equal(installed(),false);assert.deepEqual(old(),before);
  }
  const first=await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance});assert.ok(first.applied.includes(id));assert.equal(installed(),true);assert.deepEqual(old(),before);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_request_sources').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_shortage_claims').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM host_schema_updates WHERE id=?').get(id).n,1);
  assert.deepEqual((await applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance})).applied,[]);assert.deepEqual(old(),before);
 }finally{db.close()}
});

test('wrong preexisting source101 schema rolls its migration marker back without altering originals',async()=>{const {applyPublisherReleaseMigrations}=await runner(),db=fixture();try{db.exec("CREATE TABLE purchase_request_sources(request_id TEXT PRIMARY KEY,sentinel TEXT);INSERT INTO purchase_request_sources VALUES('WRONG','preserve')");const schema=db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_request_sources'").get();await assert.rejects(()=>applyPublisherReleaseMigrations(db,{sqlDirectory,...maintenance}),/malformed JSON|PURCHASE_SOURCE_SCHEMA/);assert.deepEqual(db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_request_sources'").get(),schema);assert.equal(db.prepare("SELECT COUNT(*) n FROM host_schema_updates WHERE id='0101-purchase-shortage-sources'").get().n,0);assert.equal(db.prepare("SELECT sentinel FROM purchase_request_sources").get().sentinel,'preserve')}finally{db.close()}});
