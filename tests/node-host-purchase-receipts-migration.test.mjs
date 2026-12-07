import {stageHostMigrationFixture} from './helpers/host-migration-fixture.mjs';
import {ensureBomRuntimeColumns,isolateOwnerBomDataMigration} from './helpers/bom-runtime-columns.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import {releaseMigrations,applyAdditiveReleaseMigrations,applyPublisherReleaseMigrations} from '../deployment/node-host/release-migrations.mjs';
const root=new URL('../',import.meta.url),sqlDirectory=new URL('drizzle/',root),id='0102-purchase-receipts';
// Test the publisher's real package names against its registered source files, including renamed 0121.
const publisherDirectory=stageHostMigrationFixture(test);
const options={sqlDirectory:publisherDirectory,environment:'liara-production',productionEnabled:'0',backupVerified:true};
function fixture(through=85){const db=new DatabaseSync(':memory:');for(const file of readdirSync(sqlDirectory).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&Number(f.slice(0,4))<=85).sort())db.exec(readFileSync(new URL(file,sqlDirectory),'utf8'));db.exec("INSERT INTO factory_users(id,username,display_name,role_title,is_active) VALUES('usr-vahedi','local-vahedi','local keeper','مسئول انبار کلین‌روم',1);INSERT INTO warehouses(id,code,name,keeper_user_id,keeper_name,is_active,created_by_user_id) VALUES('WC','WH-CLEAN','local','usr-ghavamzadeh','old keeper',1,'local');INSERT INTO purchase_requests(id,request_no,status,subject,items,requested_by_user_id,requested_by_name) VALUES('OLD','OLD-PR','received','old service','[{\"itemName\":\"old service\",\"quantity\":1,\"unit\":\"unit\"}]','old','old');INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('OLD-I','WC','old','unit',3);INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,movement_date,created_by_user_id,created_by_name) VALUES('OLD-M','in','WC','OLD-I','old','unit',3,'1405/08/01','old','old')");for(const file of readdirSync(sqlDirectory).filter(f=>/^\d{4}_.+\.sql$/.test(f)&&Number(f.slice(0,4))>85&&Number(f.slice(0,4))<=through).sort())db.exec(readFileSync(new URL(file,sqlDirectory),'utf8'));ensureBomRuntimeColumns(db);isolateOwnerBomDataMigration(db);return db}
const installed=db=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='purchase_receipts'").get();
const originals=db=>{const row=db.prepare("SELECT * FROM purchase_requests WHERE id='OLD'").get();delete row.receipt_tracking_version;return {row,stock:db.prepare('SELECT * FROM inventory_items').all(),movements:db.prepare('SELECT * FROM inventory_movements').all().map(({invoice_no:_invoice,...entry})=>entry)}};
const marker=db=>db.prepare('SELECT COUNT(*) n FROM host_schema_updates WHERE id=?').get(id).n;

test('the invoice migration upgrades receipt headers on both hosts and is replay-safe on Node',async t=>{
 const migration=releaseMigrations.find(row=>row.id==='0170-purchase-receipt-invoice-no');
 assert.equal(migration?.mode,'publisher');
 const sql=readFileSync(new URL(migration.file,sqlDirectory),'utf8');
 assert.equal(sql,readFileSync(new URL('../deployment/node-host/release-migrations/'+migration.file,import.meta.url),'utf8'));
 const db=fixture(169);
 t.after(()=>db.close());
 db.exec("INSERT INTO purchase_receipts(id,request_id,receipt_no,operation_key,received_by_user_id,received_by_name,movement_date) VALUES('H','OLD','RCV-TEST','K','U','Test','1405/08/01')");
 const before=db.prepare('SELECT * FROM purchase_receipts').get();
 assert.equal((await applyAdditiveReleaseMigrations(db,{sqlDirectory:publisherDirectory})).applied.includes(migration.id),false);
 const publish={...options,migrations:[migration]};
 assert.deepEqual(await applyPublisherReleaseMigrations(db,publish),{applied:[migration.id]});
 assert.deepEqual({...db.prepare('SELECT * FROM purchase_receipts').get()},{...before,invoice_no:''});
 db.prepare('UPDATE purchase_receipts SET invoice_no=?').run('00022');
 assert.deepEqual(await applyPublisherReleaseMigrations(db,publish),{applied:[]});
 assert.equal(db.prepare('SELECT invoice_no FROM purchase_receipts').get().invoice_no,'00022');

 const drift=fixture(169);
 t.after(()=>drift.close());
 drift.exec('ALTER TABLE purchase_receipts ADD COLUMN invoice_no INTEGER');
 await assert.rejects(()=>applyPublisherReleaseMigrations(drift,publish),/PURCHASE_RECEIPT_INVOICE_SCHEMA_MISMATCH/);
 assert.equal(drift.prepare('SELECT COUNT(*) n FROM host_schema_updates WHERE id=?').get(migration.id).n,0);
});

test('finished inbound invoice migration preserves old movement identity and publishes once',async t=>{
 const migration=releaseMigrations.find(row=>row.id==='0171-inventory-movement-invoice-no');
 assert.equal(migration?.mode,'publisher');
 assert.deepEqual(readFileSync(new URL(migration.file,sqlDirectory)),readFileSync(new URL('../deployment/node-host/release-migrations/'+migration.file,import.meta.url)));
 const db=fixture(170);
 t.after(()=>db.close());
 const before=db.prepare('SELECT * FROM inventory_movements').get();
 assert.ok(before);
 const publish={...options,migrations:[migration]};
 assert.equal((await applyAdditiveReleaseMigrations(db,{sqlDirectory:publisherDirectory})).applied.includes(migration.id),false);
 assert.deepEqual(await applyPublisherReleaseMigrations(db,publish),{applied:[migration.id]});
 assert.deepEqual({...db.prepare('SELECT * FROM inventory_movements').get()},{...before,invoice_no:''});
 db.prepare('UPDATE inventory_movements SET invoice_no=?').run('00085/ب');
 assert.deepEqual(await applyPublisherReleaseMigrations(db,publish),{applied:[]});
 assert.equal(db.prepare('SELECT invoice_no FROM inventory_movements').get().invoice_no,'00085/ب');
});

test('receipt102 remains publisher-only and verified maintenance gated; originals untouched and replay skips all writes',async()=>{const db=fixture();try{const before=originals(db);assert.equal(releaseMigrations.find(m=>m.id===id)?.mode,'publisher');await applyAdditiveReleaseMigrations(db,{sqlDirectory:publisherDirectory});assert.equal(installed(db),false);assert.equal(marker(db),0);for(const change of [{environment:'liara-copy'},{productionEnabled:'1'},{backupVerified:false}]){await assert.rejects(()=>applyPublisherReleaseMigrations(db,{...options,...change}),/PRODUCTION|MAINTENANCE|BACKUP/);assert.equal(installed(db),false);assert.deepEqual(originals(db),before)}const first=await applyPublisherReleaseMigrations(db,options);assert.ok(first.applied.includes(id));assert.equal(marker(db),1);assert.equal(installed(db),true);assert.deepEqual(originals(db),before);assert.equal(db.prepare('SELECT receipt_tracking_version FROM purchase_requests').get().receipt_tracking_version,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_receipts').get().n,0);const changes=db.prepare('SELECT total_changes() n').get().n;assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[]);assert.equal(db.prepare('SELECT total_changes() n').get().n,changes)}finally{db.close()}});

test('full Drizzle102 database without host marker skips only the valid existing column and validates all ledger guards',async()=>{const db=fixture(102);try{const before=originals(db);assert.equal(marker(db),0,'The receipt migration has no marker; unrelated owner data is outside this fixture');const result=await applyPublisherReleaseMigrations(db,options);assert.ok(result.applied.includes(id));assert.equal(marker(db),1);assert.deepEqual(originals(db),before);assert.equal(db.prepare('SELECT receipt_tracking_version FROM purchase_requests').get().receipt_tracking_version,0);assert.deepEqual((await applyPublisherReleaseMigrations(db,options)).applied,[])}finally{db.close()}});

for(const shape of ['TEXT NOT NULL DEFAULT 0 CHECK(receipt_tracking_version IN(0,1))','INTEGER DEFAULT 0 CHECK(receipt_tracking_version IN(0,1))','INTEGER NOT NULL DEFAULT 1 CHECK(receipt_tracking_version IN(0,1))','INTEGER NOT NULL DEFAULT 0'])test('wrong preexisting marker shape never skipped or marked: '+shape,async()=>{const db=fixture(101);try{db.exec('ALTER TABLE purchase_requests ADD COLUMN receipt_tracking_version '+shape);const before=originals(db),sql=db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_requests'").get();await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/duplicate column|malformed JSON|SCHEMA/);assert.equal(marker(db),0);assert.deepEqual(originals(db),before);assert.deepEqual(db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_requests'").get(),sql);assert.equal(installed(db),false)}finally{db.close()}});

test('wrong preexisting ledger rolls marker column and host marker back while preserving unrelated original stock/MOV',async()=>{const db=fixture(101);try{const sql=readFileSync(new URL('0102_purchase_receipts.sql',sqlDirectory),'utf8'),tables=sql.slice(sql.indexOf('CREATE TABLE'),sql.indexOf('-- Reject')).replace('quantity REAL NOT NULL','quantity TEXT NOT NULL');db.exec(tables);const before=originals(db),schema=db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_receipt_lines'").get();await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/malformed JSON|SCHEMA/);assert.equal(marker(db),0);assert.deepEqual(originals(db),before);assert.deepEqual(db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_receipt_lines'").get(),schema);assert.ok(!db.prepare('PRAGMA table_info(purchase_requests)').all().some(c=>c.name==='receipt_tracking_version'))}finally{db.close()}});

test('actual Drizzle qualified CHECK identifiers remain known-valid marker and quantity shapes',async()=>{const db=fixture(101);try{let ddl=readFileSync(new URL('0102_purchase_receipts.sql',sqlDirectory),'utf8');ddl=ddl.slice(0,ddl.indexOf('-- Reject')).replace('CHECK(receipt_tracking_version IN (0,1))','CHECK("purchase_requests"."receipt_tracking_version" IN (0,1))').replace('CHECK(quantity>0 AND quantity<=9007199254740991)','CHECK("purchase_receipt_lines"."quantity">0 AND "purchase_receipt_lines"."quantity"<=9007199254740991)');db.exec(ddl);const before=originals(db);const result=await applyPublisherReleaseMigrations(db,options);assert.ok(result.applied.includes(id));assert.equal(marker(db),1);assert.deepEqual(originals(db),before)}finally{db.close()}});

for(const defaultValue of [null,"''","'not-a-timestamp'",'0'])test('receipt timestamp missing or wrong DEFAULT fails before publisher102 marker: '+String(defaultValue),async()=>{const db=fixture(101);try{let ddl=readFileSync(new URL('0102_purchase_receipts.sql',sqlDirectory),'utf8');ddl=ddl.slice(0,ddl.indexOf('-- Reject')).replace('received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP','received_at TEXT NOT NULL'+(defaultValue===null?'':' DEFAULT '+defaultValue));db.exec(ddl);const before=originals(db),schema=db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_receipts'").get();await assert.rejects(()=>applyPublisherReleaseMigrations(db,options),/malformed JSON|SCHEMA/);assert.equal(marker(db),0);assert.deepEqual(originals(db),before);assert.deepEqual(db.prepare("SELECT sql FROM sqlite_schema WHERE name='purchase_receipts'").get(),schema);assert.equal(db.prepare('SELECT COUNT(*) n FROM purchase_receipts').get().n,0);assert.equal(db.prepare('SELECT receipt_tracking_version FROM purchase_requests').get().receipt_tracking_version,0)}finally{db.close()}});
