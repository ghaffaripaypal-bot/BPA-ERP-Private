import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {buildMonthlyProductionReport} from '../app/lib/monthly-production-report.mjs';

const root=new URL('../',import.meta.url);
let sql;
const adapter={
 prepare(q){let a=[];return{bind(...v){a=v;return this;},async first(){return sql.prepare(q).get(...a)||null;},async all(){return{results:sql.prepare(q).all(...a)};},async run(){return sql.prepare(q).run(...a);}};},
 async batch(ss){sql.exec('BEGIN');try{for(const s of ss)await s.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}}
};

function setup(){
 sql=new DatabaseSync(':memory:');
 for(const f of readdirSync(new URL('drizzle/',root)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('drizzle/'+f,root),'utf8'));
 sql.exec(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,accepted_count,created_by_user_id,created_by_name)
  VALUES('WF','production','','','','محصول آزمون','1405/07/02',10,'usr-test','آزمون');
  INSERT INTO packaging_batches(id,batch_no,source_release_id,source_workflow_record_id,source_inventory_item_id,product_name,bom_revision_id,bom_revision_no,source_lot,final_lot,packed_qty,packaging_date,status,created_by_user_id,created_by_name)
  VALUES('B','B','Q','WF','I','محصول آزمون','BOM',1,'L','L',10,'1405/07/02','received','usr-test','آزمون');
  INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name)
  VALUES('Q','Q','packaging','B','F','محصول آزمون','عدد',10,'L','received','usr-test','آزمون');
  INSERT INTO packaging_carton_stages(packaging_batch_id,flow_version,recipe_json,declared_qty) VALUES('B','v','{}',10);`);
}

test('batches awaiting carton completion block monthly close',async()=>{
 setup();
 let report=await buildMonthlyProductionReport(adapter,'مهر 1405');
 assert.equal(report.readyToClose,false);
 assert.equal(report.blockers.pendingReceipt>=1,true);
 sql.exec("UPDATE packaging_carton_stages SET completed_at='2026-10-01' WHERE packaging_batch_id='B'");
 report=await buildMonthlyProductionReport(adapter,'مهر 1405');
 assert.equal(report.blockers.pendingReceipt,0);
 assert.equal(report.readyToClose,true);
});
