import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers/production-supply-db.mjs';
import {readWarehouseSuggestions} from '../app/lib/warehouse-suggestions.mjs';

test('suggested receipts are reconciled per destination and batch over the complete ledger',async t=>{
 const {db,sql}=setup();t.after(()=>sql.close());
 const user={id:'fixture-keeper',roleTitle:'fixture'};
 sql.exec("UPDATE warehouses SET name='renamed',keeper_user_id='fixture-keeper' WHERE id='clean'; INSERT INTO warehouses(id,code,name) VALUES('mill','WH-MILL','mill')");
 const workflow=sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,
  module_name,work_date,material_lot,accepted_count,scrap_count,created_by_user_id,created_by_name)
  VALUES(?,'injection','','','','product','legacy item','1405/09/10','SHARED-INPUT',8,?,'fixture','fixture')`);
 for(const [id,scrap] of [['A',3],['B',0],['legacy',0],['C',0],['D',0]])workflow.run(id,scrap);
 const release=sql.prepare(`INSERT INTO quality_releases(id,release_no,source_record_id,source_type,target_warehouse_id,
  item_name,quantity,lot_number,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?, 'fixture','fixture')`);
 for(const [id,lot] of [['A','OUTPUT-A'],['B','OUTPUT-B'],['C','OUTPUT-A'],['D','']])
  release.run(id,'QC-'+id,id,'injection','clean','part',8,lot);
 release.run('scrap','QC-scrap','A','injection_scrap','mill','part - ضایعات',3,'OUTPUT-A');
 const insert=sql.prepare(`INSERT INTO inventory_movements(id,movement_type,item_id,warehouse_id,item_name,unit,quantity,
  lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?, '1405/09/10',?,?,'fixture','fixture')`);
 const move=(ref,type,qty,{wh='clean',lot='OUTPUT-A',unit='عدد',item='part',stock='row',notes=''}={})=>
  insert.run(crypto.randomUUID(),type,stock,wh,item,unit,qty,lot,ref,notes);
 move('QC-A','in',3);move('QC-A','in',2,{stock:'row2'});
 for(const [ref,type,options] of [['QC-B','out',{lot:'OUTPUT-B'}],['QC-C','return',{}],['QC-B','in',{lot:'OUTPUT-A'}],
  ['QC-C','in',{wh:'mill'}],['QC-C','in',{unit:'kg'}],['QC-C','in',{item:'different'}],['','in',{}]])move(ref,type,8,options);
 for(let i=0;i<260;i++)move('unrelated','in',8);
 const list=()=>readWarehouseSuggestions(db,user,false);
 let rows=await list();
 assert.deepEqual(rows.map(r=>[r.sourceId,r.expected,r.received,r.quantity]),[
  ['legacy',8,0,8],['D',8,0,8],['C',8,0,8],['B',8,0,8],['A',8,5,3]]);
 assert.ok(rows.every(r=>r.target==='renamed'));
 assert.equal(rows.find(r=>r.sourceId==='legacy').releaseNo,null);
 assert.equal(rows.find(r=>r.sourceId==='A').lotNumber,'OUTPUT-A');
 assert.deepEqual(await readWarehouseSuggestions(db,{id:'stranger',roleTitle:'fixture'},false),[]);
 const all=await readWarehouseSuggestions(db,user,true);
 assert.equal(all.find(r=>r.id==='scrap').itemName,'part - ضایعات');
 move('QC-A','in',3);rows=await list();assert.ok(!rows.some(r=>r.id==='A'));
 const reversal='برگشت دریافت بچ برای اصلاح آمار تزریق';
 move('QC-A','adjustment',-6,{notes:reversal});move('QC-A','adjustment',-2,{stock:'row2',notes:reversal});
 assert.equal((await list()).find(r=>r.id==='A').quantity,8);
 move('QC-D','in',8,{lot:''});assert.ok(!(await list()).some(r=>r.id==='D'));
 sql.exec("UPDATE quality_releases SET status='received' WHERE id='B'; INSERT INTO component_processing_receipts(release_id,declared_quantity,received_quantity,scrap_quantity,actor_id,actor_name) VALUES('B',8,5,3,'fixture','fixture')");
 move('QC-B','in',4,{lot:'OUTPUT-B'});assert.equal((await list()).find(r=>r.id==='B').quantity,1);
 move('QC-B','in',1,{lot:'OUTPUT-B'});assert.ok(!(await list()).some(r=>r.id==='B'));
 sql.exec("UPDATE quality_releases SET status='cancelled' WHERE id='C'");
 assert.ok(!(await list()).some(r=>r.sourceId==='C'));
});
