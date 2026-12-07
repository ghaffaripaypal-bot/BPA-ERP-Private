import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {SqliteBinding} from '../deployment/node-host/sqlite.mjs';
import {prepareBackupRestore,BackupValidationError} from '../app/lib/backup-restore-plan.mjs';

const purchase=['purchase_requests','purchase_request_sources','purchase_shortage_claims','purchase_receipts','purchase_receipt_lines'];
const physical=['inventory_items','inventory_movements'];
const all=[...purchase,...physical];
const snapshot=data=>({system:'BPA ERP',format:'bpa-backup-v1',tables:Object.keys(data),data});
function fixture(useHost=false){
 const host=useHost?new SqliteBinding(':memory:'):null,db=host?.database||new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE purchase_requests(id TEXT PRIMARY KEY,request_no TEXT,status TEXT,items TEXT,warehouse_id TEXT,supplier_name TEXT,received_at TEXT);
 CREATE TABLE purchase_request_sources(request_id TEXT PRIMARY KEY REFERENCES purchase_requests(id),source_type TEXT);
 CREATE TABLE purchase_shortage_claims(request_id TEXT REFERENCES purchase_request_sources(request_id),line_id TEXT,order_id TEXT,catalog_item_id TEXT,unit TEXT,bom_revision_id TEXT,expected_shortage REAL,read_revision INTEGER,active INTEGER);
 CREATE TABLE inventory_items(id TEXT PRIMARY KEY,catalog_item_id TEXT,item_name TEXT,warehouse_id TEXT,unit TEXT,supplier TEXT,lot_number TEXT,current_qty REAL);
 CREATE TABLE inventory_movements(id TEXT PRIMARY KEY,item_id TEXT REFERENCES inventory_items(id),item_name TEXT,warehouse_id TEXT,unit TEXT,supplier TEXT,lot_number TEXT,quantity REAL,movement_type TEXT,movement_date TEXT,reference_no TEXT);
 CREATE TABLE unrelated(id TEXT);INSERT INTO unrelated VALUES('before');
 INSERT INTO purchase_requests VALUES('R','PR-1','partially_received','[]','W','S','');
 INSERT INTO inventory_items VALUES('I','C','part','W','u','S','LOT',9);
 INSERT INTO inventory_movements VALUES('M','I','part','W','u','S','LOT',4,'in','2026-10-27','PR-1');`);
 db.exec(readFileSync(new URL('../drizzle/0102_purchase_receipts.sql',import.meta.url),'utf8'));
 db.prepare("UPDATE purchase_requests SET receipt_tracking_version=1,items=?").run(JSON.stringify([{lineId:'L',catalogItemId:'C',itemCode:'CODE',itemName:'part',quantity:10,unit:'u',warehouseId:'W',supplierName:'S'}]));
 db.exec("INSERT INTO purchase_receipts VALUES('H','R','RCPT-1','KEY','U','User','2026-10-27 10:00','2026-10-27');INSERT INTO purchase_receipt_lines VALUES('RL','H','R','L','C','CODE','part','u','W','S','LOT',4,'4','I','M');");
 const d1={prepare(sql){let args=[];return {sql,bind(...a){args=a;return this;},async all(){return {results:db.prepare(sql).all(...args)};},async first(){return db.prepare(sql).get(...args)||null;},async run(){return /^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql)?{results:db.prepare(sql).all(...args)}:{meta:{changes:db.prepare(sql).run(...args).changes}};}};},async batch(ss){db.exec('BEGIN');try{const r=[];for(const s of ss)r.push(await s.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const snap=(names=all)=>snapshot(Object.fromEntries(names.map(n=>[n,db.prepare('SELECT * FROM '+n).all()])));
 return {db,d1:host||d1,snap};
}
const older=snap=>{const target=structuredClone(snap);target.data.purchase_requests[0].status='purchased';target.data.purchase_receipts=[];target.data.purchase_receipt_lines=[];return target;};

test('purchase-only older snapshot cannot erase receipt trace while keeping later physical stock',async()=>{
 const {d1,snap}=fixture();const current=snap(purchase);await assert.rejects(()=>prepareBackupRestore(d1,older(current),current,purchase),BackupValidationError);assert.deepEqual(snap(purchase),current);
});
test('receipt-only and old three-table partial scopes fail closed even with FKs disabled',async()=>{
 const {db,d1,snap}=fixture();db.exec('PRAGMA foreign_keys=OFF');for(const names of [['purchase_receipts'],['purchase_receipt_lines'],purchase.slice(0,3)])await assert.rejects(()=>prepareBackupRestore(d1,snap(names),snap(names),names),BackupValidationError);
});
test('full matching purchase physical snapshot restores all effects atomically',async()=>{
 const {db,d1,snap}=fixture();const current=snap(),target=older(current);target.data.inventory_movements=[];target.data.inventory_items[0].current_qty=5;
 await d1.batch((await prepareBackupRestore(d1,target,current,all)).statements);assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,5);assert.equal(db.prepare('SELECT count(*) n FROM purchase_receipts').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);assert.equal(db.prepare('SELECT status FROM purchase_requests').get().status,'purchased');
});
test('pre-invoice and current backups restore the same receipt and its exact invoice text', async t => {
 const {db,d1,snap}=fixture();
 t.after(()=>db.close());
 const legacy=snap();
 db.exec(readFileSync(new URL('../drizzle/0170_purchase_receipt_invoice_no.sql',import.meta.url),'utf8'));
 const upgraded=snap();
 assert.deepEqual({...upgraded.data.purchase_receipts[0]},{...legacy.data.purchase_receipts[0],invoice_no:''});

 db.prepare("UPDATE purchase_receipts SET invoice_no=? WHERE id='H'").run('00034/ب');
 const withInvoice=snap();
 await d1.batch((await prepareBackupRestore(d1,legacy,withInvoice,all)).statements);
 assert.deepEqual(snap(),upgraded);
 assert.equal(Object.hasOwn(legacy.data.purchase_receipts[0],'invoice_no'),false);

 await d1.batch((await prepareBackupRestore(d1,withInvoice,upgraded,all)).statements);
 assert.deepEqual(snap(),withInvoice);
 const invalid=snap();
 invalid.data.purchase_receipts[0].invoice_no=34;
 await assert.rejects(()=>prepareBackupRestore(d1,invalid,snap(),all),BackupValidationError);
});
test('finished inbound invoices round-trip in logical backups with old stock movements intact',async t=>{
 const {db,d1,snap}=fixture();
 t.after(()=>db.close());
 db.exec("INSERT INTO inventory_movements VALUES('FIN','I','part','W','u','S','LOT',3,'in','2026-10-28','QC-TEST')");
 const legacy=snap();
 db.exec(readFileSync(new URL('../drizzle/0171_inventory_movement_invoice_no.sql',import.meta.url),'utf8'));
 const upgraded=snap();
 assert.deepEqual(upgraded.data.inventory_movements.map(row=>row.invoice_no),['','']);
 db.prepare("UPDATE inventory_movements SET invoice_no=? WHERE id='FIN'").run('00034/ب');
 const withInvoice=snap();
 await d1.batch((await prepareBackupRestore(d1,legacy,withInvoice,all)).statements);
 assert.deepEqual(snap(),upgraded);
 await d1.batch((await prepareBackupRestore(d1,withInvoice,upgraded,all)).statements);
 assert.deepEqual(snap(),withInvoice);
 const corrupted=structuredClone(withInvoice);
 corrupted.data.inventory_movements.find(row=>row.id==='FIN').invoice_no=34;
 await assert.rejects(()=>prepareBackupRestore(d1,corrupted,snap(),all),BackupValidationError);
});
test('backup restores a blank-Lot WH-CONS receipt, preserves a prior Lot and rolls back late failure',async()=>{
 const {db,d1,snap}=fixture();
 db.exec(`CREATE TABLE warehouses(id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE); INSERT INTO warehouses VALUES('W','RENAMED-CONS');
 CREATE TABLE audit_events(id TEXT PRIMARY KEY,area TEXT,action TEXT,entity_type TEXT,entity_id TEXT,after_data TEXT);`);
 const names=[...all,'warehouses'],before=snap(names),target=structuredClone(before);
 target.data.inventory_items.push({...target.data.inventory_items[0],id:'I2',lot_number:'',current_qty:2});
 target.data.inventory_movements.push({...target.data.inventory_movements[0],id:'M2',item_id:'I2',lot_number:'',quantity:2});
 target.data.purchase_receipts.push({...target.data.purchase_receipts[0],id:'H2',receipt_no:'RCPT-2',operation_key:'KEY2'});
 target.data.purchase_receipt_lines.push({...target.data.purchase_receipt_lines[0],id:'RL2',receipt_id:'H2',inventory_item_id:'I2',movement_id:'M2',lot_number:'',quantity:2,quantity_text:'2'});
 await assert.rejects(()=>prepareBackupRestore(d1,target,before,names),BackupValidationError);
 const evidence={warehouseCode:'WH-CONS',lineId:'RL2',requestLineId:'L',receiptId:'H2',requestId:'R',warehouseId:'W',inventoryItemId:'I2',movementId:'M2',quantityText:'2'};
 db.prepare("INSERT INTO audit_events VALUES('PURCHASE-RECEIPT-NO-LOT-RL2','purchase','receipt_lot_exemption','purchase_receipt_line','RL2',?)").run(JSON.stringify(evidence));
 const wrongDestination=structuredClone(target);
 const ordered=JSON.parse(wrongDestination.data.purchase_requests[0].items);ordered[0].warehouseId='OTHER';
 wrongDestination.data.purchase_requests[0].items=JSON.stringify(ordered);wrongDestination.data.purchase_requests[0].warehouse_id='OTHER';
 for(const name of ['purchase_receipt_lines','inventory_items','inventory_movements'])for(const row of wrongDestination.data[name])row.warehouse_id='OTHER';
 await assert.rejects(()=>prepareBackupRestore(d1,wrongDestination,before,names),BackupValidationError);
 const wrongLot=structuredClone(target);wrongLot.data.inventory_items[1].lot_number='GUESSED';
 await assert.rejects(()=>prepareBackupRestore(d1,wrongLot,before,names),BackupValidationError);
 db.exec("CREATE TRIGGER fail_blank_receipt BEFORE INSERT ON purchase_receipt_lines WHEN NEW.id='RL2' BEGIN SELECT RAISE(ABORT,'blank_receipt_late_failure');END");
 const plan=await prepareBackupRestore(d1,target,before,names);
 await assert.rejects(d1.batch(plan.statements),/blank_receipt_late_failure/);
 assert.deepEqual(snap(names),before);
 db.exec('DROP TRIGGER fail_blank_receipt');
 await d1.batch((await prepareBackupRestore(d1,target,before,names)).statements);
 assert.deepEqual(structuredClone(snap(names)),target);
 const subset=names.filter(name=>name!=='warehouses'),same=snap(subset);
 await d1.batch((await prepareBackupRestore(d1,same,same,subset)).statements);
 const fenced=await prepareBackupRestore(d1,same,same,subset);
 db.exec("UPDATE audit_events SET after_data='{}' WHERE entity_id='RL2'");
 await assert.rejects(d1.batch(fenced.statements),/malformed JSON/);
 assert.deepEqual(snap(subset),same);
 await assert.rejects(()=>prepareBackupRestore(d1,target,snap(names),names),BackupValidationError);
});
test('genuine pre102 full snapshot normalizes absent marker and both receipt tables, never inventing history',async()=>{
 const {db,d1,snap}=fixture();const current=snap(),target=older(current);target.data.purchase_requests[0].status='received';delete target.data.purchase_requests[0].receipt_tracking_version;for(const name of purchase.slice(3)){delete target.data[name];target.tables=target.tables.filter(n=>n!==name);}target.data.inventory_movements=[];target.data.inventory_items[0].current_qty=5;
 await d1.batch((await prepareBackupRestore(d1,target,current,all)).statements);assert.equal(db.prepare('SELECT receipt_tracking_version FROM purchase_requests').get().receipt_tracking_version,0);assert.equal(db.prepare('SELECT count(*) n FROM purchase_receipt_lines').get().n,0);assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,5);
});
test('missing ledger never masquerades as historical old or as partially supplied legacy',async()=>{
 const {d1,snap}=fixture();for(const mutate of [t=>{t.data.purchase_receipts=[];t.data.purchase_receipt_lines=[];},t=>{delete t.data.purchase_receipt_lines;t.tables=t.tables.filter(n=>n!=='purchase_receipt_lines');},t=>{delete t.data.purchase_requests[0].receipt_tracking_version;}]){const t=snap();mutate(t);await assert.rejects(()=>prepareBackupRestore(d1,t,snap(),all),BackupValidationError);}
 const current=snap(purchase),legacy=older(current);delete legacy.data.purchase_requests[0].receipt_tracking_version;for(const n of purchase.slice(3)){delete legacy.data[n];legacy.tables=legacy.tables.filter(x=>x!==n);}await assert.rejects(()=>prepareBackupRestore(d1,legacy,current,purchase),BackupValidationError);
});
test('receipt validation rejects orphan, wrong original and physical evidence before mutation',async()=>{
 const {d1,snap}=fixture();const before=snap();for(const mutate of [
 t=>t.data.purchase_receipts[0].request_id='missing',t=>t.data.purchase_receipt_lines[0].receipt_id='missing',t=>t.data.purchase_receipt_lines[0].request_id='missing',t=>t.data.purchase_receipt_lines[0].request_line_id='wrong',t=>t.data.purchase_receipt_lines[0].catalog_item_id='wrong',t=>t.data.purchase_receipt_lines[0].unit='wrong',t=>t.data.purchase_receipt_lines[0].quantity_text='11',t=>t.data.purchase_requests[0].status='received',t=>t.data.purchase_requests[0].status='purchased',
 t=>t.data.purchase_receipt_lines[0].movement_id='missing',t=>t.data.inventory_movements[0].item_id='wrong',t=>t.data.inventory_movements[0].quantity=3,t=>t.data.inventory_movements[0].movement_type='out',t=>t.data.inventory_movements[0].reference_no='wrong',t=>t.data.inventory_movements[0].movement_date='wrong',t=>t.data.inventory_movements[0].lot_number='wrong',t=>t.data.inventory_items[0].catalog_item_id='wrong',t=>t.data.inventory_items[0].supplier='wrong',t=>t.data.inventory_items[0].warehouse_id='wrong',t=>t.data.inventory_items[0].unit='wrong',t=>t.data.purchase_receipt_lines[0].supplier_name='wrong',t=>t.data.purchase_receipt_lines[0].lot_number='',
 ]){const target=snap();mutate(target);await assert.rejects(()=>prepareBackupRestore(d1,target,snap(),all),BackupValidationError);assert.deepEqual(snap(),before);}
});
test('unchanged purchase subset and unrelated partial preserve trace and stock; excluded live receipt physical identity cannot change',async()=>{
 const {db,d1,snap}=fixture();await d1.batch((await prepareBackupRestore(d1,snap(purchase),snap(purchase),purchase)).statements);
 await d1.batch((await prepareBackupRestore(d1,snapshot({unrelated:[{id:'after'}]}),snap(['unrelated']),['unrelated'])).statements);assert.equal(db.prepare('SELECT current_qty FROM inventory_items').get().current_qty,9);
 for(const names of [physical,['inventory_items'],['inventory_movements']]){const target=snap(names);if(target.data.inventory_items)target.data.inventory_items[0].current_qty=3;else target.data.inventory_movements=[];await assert.rejects(()=>prepareBackupRestore(d1,target,snap(names),names),BackupValidationError);}
 const unrelatedStock=snap(['inventory_items']);unrelatedStock.data.inventory_items.push({...unrelatedStock.data.inventory_items[0],id:'UNRELATED',lot_number:'OTHER',current_qty:2});await d1.batch((await prepareBackupRestore(d1,unrelatedStock,snap(['inventory_items']),['inventory_items'])).statements);assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='UNRELATED'").get().current_qty,2);assert.equal(db.prepare("SELECT current_qty FROM inventory_items WHERE id='I'").get().current_qty,9);
});
test('legacy name request may keep canonical existing inventory identity and stock reflects later consumption',async()=>{
 const {d1,snap}=fixture();const target=snap(),items=JSON.parse(target.data.purchase_requests[0].items);delete items[0].catalogItemId;target.data.purchase_requests[0].items=JSON.stringify(items);target.data.purchase_receipt_lines[0].catalog_item_id='';target.data.inventory_items[0].current_qty=1;await d1.batch((await prepareBackupRestore(d1,target,snap(),all)).statements);
});
test('canonical stock keeps its current name while receipt and MOV retain historical original name',async()=>{
 const {d1,snap}=fixture();const target=snap();target.data.inventory_items[0].item_name='renamed master';await d1.batch((await prepareBackupRestore(d1,target,snap(),all)).statements);
});
test('exact decimal cumulative receipts restore full received status without epsilon or rounding',async()=>{
 const {d1,snap}=fixture();const target=snap(),request=target.data.purchase_requests[0],items=JSON.parse(request.items);items[0].quantity=0.3;request.items=JSON.stringify(items);request.status='received';request.received_at='2026-10-27 11:00';
 target.data.purchase_receipt_lines[0].quantity=0.1;target.data.purchase_receipt_lines[0].quantity_text='0.1';target.data.inventory_movements[0].quantity=0.1;
 target.data.purchase_receipts.push({...target.data.purchase_receipts[0],id:'H2',receipt_no:'RCPT-2',operation_key:'KEY2'});target.data.purchase_receipt_lines.push({...target.data.purchase_receipt_lines[0],id:'RL2',receipt_id:'H2',movement_id:'M2',quantity:0.2,quantity_text:'0.2'});target.data.inventory_movements.push({...target.data.inventory_movements[0],id:'M2',quantity:0.2});
 await d1.batch((await prepareBackupRestore(d1,target,snap(),all)).statements);const excess=snap();excess.data.purchase_receipt_lines[1].quantity=0.20000000000000004;excess.data.purchase_receipt_lines[1].quantity_text='0.20000000000000004';excess.data.inventory_movements[1].quantity=0.20000000000000004;await assert.rejects(()=>prepareBackupRestore(d1,excess,snap(),all),BackupValidationError);
});
test('pre-overage restore adds zero evidence and rejects an excess receipt without frozen quantity',async()=>{
 const {db,d1,snap}=fixture(),old=snap();
 db.exec(readFileSync(new URL('../drizzle/0131_purchase_receipt_overage.sql',import.meta.url),'utf8'));
 const migrated=snap();
 await d1.batch((await prepareBackupRestore(d1,old,migrated,all)).statements);
 assert.deepEqual(snap(),migrated);
 const withOverage=snap(),request=withOverage.data.purchase_requests[0];
 request.status='received';request.received_at='2026-10-27 11:00';
 Object.assign(withOverage.data.purchase_receipt_lines[0],{quantity:11,quantity_text:'11',overage_quantity_text:'1'});
 withOverage.data.inventory_movements[0].quantity=11;
 await d1.batch((await prepareBackupRestore(d1,withOverage,snap(),all)).statements);
 assert.deepEqual(snap(),withOverage);
 const stripped=snap();delete stripped.data.purchase_receipt_lines[0].overage_quantity_text;
 await assert.rejects(()=>prepareBackupRestore(d1,stripped,snap(),all),BackupValidationError);
});
test('pre102 plus pre101 and pre100 additive differences compose only with a genuine physical snapshot',async()=>{
 const {db,d1,snap}=fixture();db.exec("CREATE TABLE finance_transactions(id TEXT PRIMARY KEY);CREATE TABLE finance_transaction_cancellations(transaction_id TEXT PRIMARY KEY);INSERT INTO finance_transactions VALUES('F');INSERT INTO finance_transaction_cancellations VALUES('F')");const names=[...all,'finance_transactions','finance_transaction_cancellations'],current=snap(names),target=older(current);delete target.data.purchase_requests[0].receipt_tracking_version;target.data.purchase_requests[0].items='[]';target.data.purchase_requests[0].status='received';
 for(const n of [...purchase.slice(1),'finance_transaction_cancellations']){delete target.data[n];target.tables=target.tables.filter(x=>x!==n);}target.data.inventory_movements=[];target.data.inventory_items[0].current_qty=5;
 await d1.batch((await prepareBackupRestore(d1,target,current,names)).statements);assert.equal(db.prepare('SELECT receipt_tracking_version FROM purchase_requests').get().receipt_tracking_version,0);for(const n of [...purchase.slice(1),'finance_transaction_cancellations'])assert.equal(db.prepare('SELECT count(*) n FROM '+n).get().n,0);
});
test('late receipt insertion failure rolls purchase, movement and stock back together',async()=>{
 const {db,d1,snap}=fixture();const before=snap(),target=snap();target.data.purchase_receipts[0].received_by_name='changed';target.data.inventory_items[0].current_qty=6;db.exec("CREATE TRIGGER fail_restore BEFORE INSERT ON purchase_receipt_lines BEGIN SELECT RAISE(ABORT,'injected_late_restore');END");await assert.rejects(async()=>d1.batch((await prepareBackupRestore(d1,target,before,all)).statements),/injected_late_restore/);assert.deepEqual(snap(),before);
});
test('partially received shortage originals retain active claims',async()=>{
 const {d1,snap}=fixture();const target=snap(),items=JSON.parse(target.data.purchase_requests[0].items);Object.assign(items[0],{sourceType:'production_shortage',workOrderIds:['O'],expectedShortage:10,readRevision:1});target.data.purchase_requests[0].items=JSON.stringify(items);target.data.purchase_request_sources=[{request_id:'R',source_type:'production_shortage'}];target.data.purchase_shortage_claims=[{request_id:'R',line_id:'L',order_id:'O',catalog_item_id:'C',unit:'u',bom_revision_id:'B',expected_shortage:10,read_revision:1,active:1}];await d1.batch((await prepareBackupRestore(d1,target,snap(),all)).statements);const invalid=snap();invalid.data.purchase_shortage_claims[0].active=0;await assert.rejects(()=>prepareBackupRestore(d1,invalid,snap(),all),BackupValidationError);
});
const mod=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
test('maintenance backup includes receipt ledger and late nonfinance reset failure preserves purchase physical group',async()=>{
 const {db,d1,snap}=fixture(true);db.exec(`CREATE TABLE payroll_entries(id TEXT);INSERT INTO payroll_entries VALUES('late');
 CREATE TABLE operation_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL);INSERT INTO operation_revision VALUES(1,7);
 CREATE TABLE production_supply_revision(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL);INSERT INTO production_supply_revision VALUES(1,11);
 CREATE TABLE host_schema_updates(id TEXT PRIMARY KEY);INSERT INTO host_schema_updates VALUES('synthetic-schema');
 CREATE TABLE factory_users(id TEXT PRIMARY KEY);INSERT INTO factory_users VALUES('AUTH-KEEP');
 CREATE TABLE inventory_catalog(id TEXT PRIMARY KEY);INSERT INTO inventory_catalog VALUES('C');
 CREATE TRIGGER revision_stock_delete AFTER DELETE ON inventory_items BEGIN UPDATE operation_revision SET revision=revision+1 WHERE id=1;UPDATE production_supply_revision SET revision=revision+1 WHERE id=1;END;
 CREATE TRIGGER revision_stock_insert AFTER INSERT ON inventory_items BEGIN UPDATE operation_revision SET revision=revision+1 WHERE id=1;UPDATE production_supply_revision SET revision=revision+1 WHERE id=1;END;`);globalThis.__receiptReset={d1};let source=readFileSync(new URL('../app/api/admin/system-maintenance/route.ts',import.meta.url),'utf8').replace('"../../../lib/maintenance-reset-snapshot.mjs"',JSON.stringify(new URL('../app/lib/maintenance-reset-snapshot.mjs',import.meta.url).href))
 .replace('"../../../../db"',JSON.stringify(mod('export const getD1=()=>globalThis.__receiptReset.d1;')))
 .replace('"../../../../db/auth"',JSON.stringify(mod("export const requireSessionUser=async()=>({id:'TEST',displayName:'TEST'});export const hasRolePermission=async()=>true;")))
 .replace('"../../../../db/audit"',JSON.stringify(mod('export const ensureAuditSchema=async()=>{};export const prepareAudit=d1=>d1.prepare("SELECT 1");')))
 .replace('"../../../lib/monthly-plan-policy.mjs"',JSON.stringify(mod('export const canReadMonthlyPlan=()=>true;export const canManageMonthlyPlan=()=>true;')));
 const api=await import(mod(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));const backup=await(await api.GET(new Request('http://test.invalid/?action=backup'))).json();assert.equal(backup.backup.data.purchase_receipts?.length,1);assert.equal(backup.backup.data.purchase_receipt_lines?.length,1);
 const before=snap();const post=()=>api.POST(new Request('http://test.invalid/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:'شروع واقعی BPA',resetToken:backup.resetToken})}));
 let lateReached=0;db.function('synthetic_late_reset',()=>++lateReached);
 db.exec("CREATE TRIGGER fail_late_reset BEFORE DELETE ON payroll_entries BEGIN SELECT synthetic_late_reset();SELECT RAISE(ABORT,'injected_late_reset');END");assert.equal((await post()).status,500);assert.equal(lateReached,1);assert.deepEqual(snap(),before);assert.equal(db.prepare("SELECT count(*) n FROM maintenance_reset_tokens WHERE used_at<>''").get().n,0);assert.equal(db.prepare('SELECT revision FROM operation_revision WHERE id=1').get().revision,7);assert.equal(db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').get().revision,11);
 db.exec('DROP TRIGGER fail_late_reset');assert.equal((await post()).status,200);for(const n of all)assert.equal(db.prepare('SELECT count(*) n FROM '+n).get().n,0);
 assert.equal(db.prepare('SELECT revision FROM operation_revision WHERE id=1').get().revision,8);assert.equal(db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').get().revision,12);
 db.exec("INSERT INTO inventory_items VALUES('NEW','C','part','W','u','S','NEW-LOT',1)");assert.equal(db.prepare('SELECT revision FROM operation_revision WHERE id=1').get().revision,9);assert.equal(db.prepare('SELECT revision FROM production_supply_revision WHERE id=1').get().revision,13);
 assert.equal(db.prepare('SELECT id FROM host_schema_updates').get().id,'synthetic-schema');assert.equal(db.prepare('SELECT id FROM factory_users').get().id,'AUTH-KEEP');assert.equal(db.prepare('SELECT id FROM inventory_catalog').get().id,'C');
});
