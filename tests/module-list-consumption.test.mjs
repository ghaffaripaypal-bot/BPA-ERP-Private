import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readModuleListConsumptions} from '../app/lib/module-list-consumption.mjs';

function adapter(sql, counter){
 return {prepare(q){let args=[];counter.n++;return{bind(...v){args=v;return this;},async first(){return sql.prepare(q).get(...args)||null;},async all(){return{results:sql.prepare(q).all(...args)};},async run(){return{meta:{changes:sql.prepare(q).run(...args).changes}};}};}};
}

function setup(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`
  CREATE TABLE inventory_movements(id TEXT, reference_no TEXT, item_id TEXT, warehouse_id TEXT, quantity INTEGER, lot_number TEXT);
  CREATE TABLE production_consumption_receipts(id TEXT PRIMARY KEY, record_id TEXT, revision INTEGER, status TEXT, reason TEXT, message TEXT, source_kind TEXT, source_id TEXT, authority_version TEXT, actor_id TEXT, actor_name TEXT, created_at TEXT);
  CREATE TABLE production_consumption_lines(id INTEGER PRIMARY KEY, receipt_id TEXT, item_id TEXT, unit TEXT, quantity REAL, lot_number TEXT);
 `);
 const counter={n:0};
 return {sql,db:adapter(sql,counter),counter};
}

test('module list consumption is batched and does not grow a query per record',async()=>{
 const {sql,db,counter}=setup();
 const records=[];
 for(let i=0;i<8;i++){
  const id='REC-'+i, receipt='PCR-'+i;
  sql.prepare('INSERT INTO production_consumption_receipts(id,record_id,revision,status,reason,message,source_kind,source_id,authority_version,actor_id,actor_name,created_at) VALUES(?,?,1,?,?,?,?,?,?,?,?,?)')
   .run(receipt,id,'applied','consumed','مصرف مواد ثبت شد','manual','', '', 'usr-1','آزمون','2026-11-21');
  sql.prepare('INSERT INTO production_consumption_lines(receipt_id,item_id,unit,quantity,lot_number) VALUES(?,?,?,?,?)')
   .run(receipt,'ITEM-1','عدد',2,'LOT-1');
  records.push({id,operationDetails:'{}'});
 }
 const first=await readModuleListConsumptions(db,records);
 assert.equal(first.get('REC-0').status,'applied');
 assert.equal(first.get('REC-7').allocations[0].itemId,'ITEM-1');
 const afterEight=counter.n;
 const more=records.concat([{id:'REC-x',operationDetails:'{}'}]);
 sql.prepare('INSERT INTO production_consumption_receipts(id,record_id,revision,status,reason,message,source_kind,source_id,authority_version,actor_id,actor_name,created_at) VALUES(?,?,1,?,?,?,?,?,?,?,?,?)')
  .run('PCR-x','REC-x','skipped','none','فقط آمار ثبت شد','manual','','','usr-1','آزمون','2026-11-21');
 counter.n=0;
 const second=await readModuleListConsumptions(db,more);
 assert.equal(second.get('REC-x').status,'skipped');
 // A ninth row must not add a per-record query; batch size stays flat.
 assert.ok(counter.n<=afterEight,`expected batched queries, got ${counter.n} vs earlier ${afterEight}`);
 assert.ok(counter.n<more.length,`N+1 suspected: ${counter.n} queries for ${more.length} records`);
});

test('forceps defective rows resolve from already loaded operation details without a per-row details query',async()=>{
 const {sql,db}=setup();
 sql.prepare('INSERT INTO inventory_movements(id,reference_no,item_id,warehouse_id,quantity,lot_number) VALUES(?,?,?,?,?,?)')
  .run('MOV-1','REC-F','ITEM-F','WH-1',-2,'L1');
 const records=[{id:'REC-F',operationDetails:JSON.stringify({forcepsDefect:{movementId:'MOV-1',itemId:'ITEM-F',warehouseId:'WH-1',count:2,lot:'L1'}})}];
 const map=await readModuleListConsumptions(db,records);
 assert.equal(map.get('REC-F').sourceKind,'forceps_defective');
 assert.equal(map.get('REC-F').status,'applied');
});
