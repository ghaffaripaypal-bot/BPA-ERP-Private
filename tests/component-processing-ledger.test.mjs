import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';
import {readProcessingBatch,recordProcessing,processingReceipt} from '../app/lib/component-processing-ledger.mjs';
const actor={id:'usr-yazdan',displayName:'یزدان'};let sql;
const db={prepare(q){let a=[];return{bind(...v){a=v;return this},async first(){return sql.prepare(q).get(...a)||null},async all(){return{results:sql.prepare(q).all(...a)}},async run(){return sql.prepare(q).run(...a)}}},async batch(ss){sql.exec('BEGIN IMMEDIATE');try{for(const s of ss)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
function setup(code='ET014',name='آپرکپ سایز 5'){
 sql?.close();sql=new DatabaseSync(':memory:');sql.exec(`CREATE TABLE quality_releases(id TEXT PRIMARY KEY,item_name TEXT,unit TEXT,quantity REAL,lot_number TEXT,status TEXT,source_type TEXT,created_at TEXT,target_warehouse_id TEXT);CREATE TABLE inventory_catalog(id TEXT,code TEXT,name TEXT,base_unit TEXT,is_active INTEGER);CREATE TABLE warehouses(id TEXT,code TEXT);INSERT INTO warehouses VALUES('WC','WH-CLEAN');INSERT INTO quality_releases VALUES('Q','${name}','عدد',10,'LOT-1','pending_qc','injection','2099-01-01','WC');INSERT INTO inventory_catalog VALUES('CAT','${code}','${name}','عدد',1);`);
 sql.exec(readFileSync(new URL('../drizzle/0089_component_processing.sql',import.meta.url),'utf8'));
}
const event=(id,stage,good=10,scrap=0,version=0)=>({id,releaseId:'Q',stage,good,scrap,expectedVersion:version,reason:'اجرای عملیات طبق دستورالعمل',workDate:'1405/07/30',context:{}});
test('printing completion gates receipt, is replay-safe, and source quantity/lot remain untouched',async()=>{
 setup();assert.equal((await readProcessingBatch(db,'Q')).code,'ET014');await assert.rejects(processingReceipt(db,'Q'),/تکمیل/);
 await recordProcessing(db,event('P','print'),actor);assert.equal((await processingReceipt(db,'Q')).quantity,10);
 assert.equal((await recordProcessing(db,event('P','print'),actor)).replayed,true);
 await assert.rejects(recordProcessing(db,event('P','print',9,1),actor),/تغییر|تکرار/);
 assert.equal(sql.prepare('SELECT quantity FROM quality_releases').get().quantity,10);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM component_processing_events').get().n,1);
});
test('wash precedes laser, counts cannot exceed batch, and scrap reduces receipt quantity only once',async()=>{
 setup('ES021','لوله استپلر');await assert.rejects(recordProcessing(db,event('L','laser'),actor),/مرحله/);
 await recordProcessing(db,event('W','wash',9,1),actor);
 await assert.rejects(recordProcessing(db,event('L','laser',10),actor),/تعداد/);
 await recordProcessing(db,event('L','laser',8,1),actor);assert.equal((await processingReceipt(db,'Q')).quantity,8);
 assert.equal((await processingReceipt(db,'Q')).scrap,2);assert.equal(sql.prepare('SELECT quantity FROM quality_releases').get().quantity,10);
});
test('historical and exempt batches need no processing; forbidden actors and stale events write nothing',async()=>{
 setup('ET053','پین پلی کربنات');assert.equal((await processingReceipt(db,'Q')).quantity,10);
 await assert.rejects(recordProcessing(db,event('P','print'),actor),/مرحله/);
 setup();await assert.rejects(recordProcessing(db,event('P','print'),{id:'usr-arefnia'}),/دسترسی/);
 await recordProcessing(db,event('P','print',5),actor);await assert.rejects(recordProcessing(db,event('P2','print',5),actor),/تغییر|هم‌زمان/);
 sql.exec("UPDATE quality_releases SET created_at='2000-01-01' WHERE id='Q'");assert.equal((await processingReceipt(db,'Q')).grandfathered,true);
});
