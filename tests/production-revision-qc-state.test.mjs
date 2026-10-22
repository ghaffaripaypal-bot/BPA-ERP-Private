import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {editProductionOutput} from '../app/lib/production-revisions.mjs';
import {editInjectionStats} from '../app/lib/injection-stats-revisions.mjs';
import {effectiveQcStatusSql,pendingQcSql} from '../app/lib/qc-receipt-policy.mjs';
import {todayInTehran} from '../app/lib/factory-integrity.mjs';
const user={id:'usr-arefnia',displayName:'عارف‌نیا',roleTitle:'سرپرست تزریق'};
function fixture(type){const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));let hook;
 const d1={prepare(query){let args=[];return{bind(...a){args=a;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return{results:sql.prepare(query).all(...args)};},run(){const st=sql.prepare(query);return st.columns().length?{results:st.all(...args)}:{meta:{changes:st.run(...args).changes}};}};},async batch(statements){hook?.();hook=null;sql.exec('BEGIN');try{const r=statements.map(s=>s.run());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 sql.exec("INSERT INTO warehouses(id,code,name) VALUES('DEST','WH-CLEAN','کلین‌روم'),('MILL','WH-MILL','آسیاب')");
 sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,total_count,accepted_count,scrap_count,material_kg,start_time,end_time,created_by_user_id,created_by_name) VALUES('WF',?,'','','',?,'قطعه آزمون',10,10,0,5,'08:00','09:00',?,'آزمون')`).run(type,todayInTehran(),user.id);
 sql.prepare(`INSERT INTO quality_releases(id,release_no,source_type,source_record_id,target_warehouse_id,item_name,quantity,lot_number,status,qc_status,qc_by_user_id,qc_by_name,qc_at,qc_comment,created_by_user_id,created_by_name) VALUES('REL','REL',?,'WF','DEST','قطعه آزمون',10,'LOT','qc_approved','qc_approved','QC-ORIGINAL','بازرس اصلی','2026-10-21 08:00:00','نتیجه قبلی',?,'آزمون')`).run(type,user.id);
 return{sql,d1,hook:fn=>{hook=fn;},edit:patch=>(type==='injection'?editInjectionStats:editProductionOutput)(d1,user,{id:'WF',expectedRevision:0,reason:'اصلاح تعداد و بررسی دوباره',totalCount:12,acceptedCount:12,scrapCount:0,...patch},statements=>d1.batch(statements))};}
for(const type of ['injection','production']){
 test(type+' quantity revision clears prior QC outcome and the corrected batch re-enters the real QC queue',async()=>{const f=fixture(type);try{await f.edit({});const row=f.sql.prepare(`SELECT *,${effectiveQcStatusSql('q')} AS effective FROM quality_releases q`).get();assert.equal(row.status,'pending_qc');assert.equal(row.effective,'pending_qc');assert.equal(row.qc_status,'pending_qc');assert.equal(row.qc_comment,'');assert.equal(f.sql.prepare(`SELECT count(*) n FROM quality_releases q WHERE ${pendingQcSql('q')}`).get().n,1);const revision=f.sql.prepare('SELECT before_data FROM production_record_revisions').get();assert.match(revision.before_data,/QC-ORIGINAL/);assert.equal(f.sql.prepare('SELECT count(*) n FROM inventory_movements').get().n,0);}finally{f.sql.close();}});
 test(type+' concurrent quality decision cannot be erased by a quantity revision',async()=>{for(const column of ['qc_status','qc_at']){const f=fixture(type);try{f.hook(()=>f.sql.exec(column==='qc_status'?"UPDATE quality_releases SET qc_status='qc_rejected'":"UPDATE quality_releases SET qc_at='2026-10-22 10:00:00'"));await assert.rejects(f.edit({}),/PRODUCTION_REVISION_CONFLICT|malformed JSON/);assert.equal(f.sql.prepare('SELECT total_count FROM workflow_records').get().total_count,10);assert.equal(f.sql.prepare('SELECT count(*) n FROM production_record_revisions').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM audit_events').get().n,0);assert.equal(f.sql.prepare('SELECT quantity FROM quality_releases').get().quantity,10);}finally{f.sql.close();}}});
}
test('zeroed injection release is voided without retaining an old approved QC result',async()=>{const f=fixture('injection');try{await f.edit({totalCount:12,acceptedCount:0,scrapCount:12});const row=f.sql.prepare("SELECT status,qc_status FROM quality_releases WHERE id='REL'").get();assert.equal(row.status,'voided');assert.equal(row.qc_status,'');assert.equal(f.sql.prepare(`SELECT count(*) n FROM quality_releases q WHERE q.id='REL' AND ${pendingQcSql('q')}`).get().n,0);}finally{f.sql.close();}});

test('editing a declaration adjusts completed-module allocation and stock together without raw replay',async()=>{
 const f=fixture('production');try{
 f.sql.exec("INSERT INTO inventory_items(id,warehouse_id,item_name,unit,current_qty) VALUES('READY','DEST','محصول کامل','عدد',5);INSERT INTO assembly_ready_allocations(workflow_id,module_id,item_id,quantity) VALUES('WF','PACK','READY',10)");
 await f.edit({});assert.equal(f.sql.prepare("SELECT current_qty FROM inventory_items WHERE id='READY'").get().current_qty,3);assert.equal(f.sql.prepare("SELECT quantity FROM assembly_ready_allocations WHERE workflow_id='WF'").get().quantity,12);
 }finally{f.sql.close();}
});
