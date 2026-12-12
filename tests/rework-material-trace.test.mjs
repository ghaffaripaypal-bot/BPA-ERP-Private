import test from 'node:test';
import assert from 'node:assert/strict';
import {editReturnFixture} from './fixtures/production-edit-return-api.mjs';
import {todayInTehran} from '../app/lib/factory-integrity.mjs';
import {editInjectionStats} from '../app/lib/injection-stats-revisions.mjs';
import {injectionOutputReceiptPin} from '../app/lib/injection-output-stock.mjs';

test('rework: unrelated production needs no injection tables, and old stock without receipt tracking stays readable',async()=>{
  assert.equal(await injectionOutputReceiptPin({},{rawSourceType:'production'}),null);
  const legacy={prepare:()=>({first:async()=>null})};
  assert.equal(await injectionOutputReceiptPin(legacy,{rawSourceType:'injection'}),null);
});

async function workflow(t, type='production') {
  const f=await editReturnFixture();
  t.after(()=>f.sql.close());
  for(const id of ['WF','KEEP'])f.sql.prepare(`INSERT INTO workflow_records
    (id,form_type,plan_id,plan_code,work_order_code,work_date,product_name,total_count,accepted_count,scrap_count,
      material_kg,start_time,end_time,created_by_user_id,created_by_name)
    VALUES(?,?,'','','',?,'قطعه آزمون',10,10,0,5,'08:00','09:00',?,'آزمون')`)
    .run(id,type,todayInTehran(),type==='production'?f.state.user.id:'usr-arefnia');
  f.sql.prepare(`INSERT INTO quality_releases
    (id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name)
    VALUES('REL','REL',?,'WF','CLEAN','قطعه آزمون','عدد',10,'LOT','qc_rejected','QC','QC')`).run(type);
  f.sql.prepare(`INSERT INTO quality_nonconformities
    (id,ncr_no,inspection_id,source_release_id,product_name,lot_number,source_type,unit,rejected_qty,status,followup_release_id,created_by_user_id,created_by_name)
    VALUES('N','N','I','REL','قطعه آزمون','LOT',?,'عدد',4,'rework_assigned','','QC','QC')`).run(type);
  const post=payload=>f.dispatch('/api/workflow-records','POST',{id:'WF',expectedRevision:0,reason:'اصلاح سند آزمون',...payload});
  const child=()=>f.sql.exec(`INSERT INTO quality_releases
    (id,release_no,source_type,source_record_id,target_warehouse_id,item_name,unit,quantity,lot_number,status,created_by_user_id,created_by_name)
    SELECT 'CHILD','CHILD',source_type,'N','CLEAN',item_name,unit,3,lot_number,'pending_qc','QC','QC' FROM quality_releases WHERE id='REL';
    UPDATE quality_nonconformities SET status='awaiting_reinspection',followup_release_id='CHILD' WHERE id='N';`);
  const verify=()=>{
    assert.equal(f.sql.prepare("SELECT total_count FROM workflow_records WHERE id='WF'").get().total_count,10);
    assert.deepEqual(f.sql.prepare("SELECT quantity,lot_number,status FROM quality_releases ORDER BY id").all().map(row=>Object.values(row)),
      [[3,'LOT','pending_qc'],[10,'LOT','qc_rejected']]);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM production_record_revisions").get().n,0);
    assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM inventory_movements").get().n,0);
  };
  return {...f,post,child,verify};
}

test('rework: a physical child racing cancellation cannot outlive a cancelled production document',async t=>{
  const f=await workflow(t);
  f.race(f.child);
  const res=await f.post({action:'cancel-duplicate',duplicateOfId:'KEEP'});
  assert.equal(res.status,409,await res.clone().text());
  f.verify();
});

test('rework: production Lot correction cannot detach an existing NCR follow-up from the source',async t=>{
  const f=await workflow(t);
  f.child();
  const res=await f.post({action:'update',totalCount:10,lotNumber:'OTHER'});
  assert.equal(res.status,409,await res.clone().text());
  f.verify();
  f.sql.exec("UPDATE quality_nonconformities SET followup_release_id='',rejected_qty=1,status='rework_assigned';UPDATE quality_releases SET status='qc_approved' WHERE id='CHILD'");
  const partial=await f.post({action:'update',totalCount:12});
  assert.equal(partial.status,409,await partial.clone().text());
  f.state.user.permissions.find(p=>p.viewId==='forms').canEdit=0;
  assert.equal((await f.post({action:'update',totalCount:10,notes:'توضیح تکمیلی'})).status,403);
  f.state.user.permissions.find(p=>p.viewId==='forms').canEdit=1;
  const note=await f.post({action:'update',totalCount:10,notes:'توضیح تکمیلی'});
  assert.equal(note.status,200,await note.clone().text());
});

test('rework: changing injection quantity cannot replace the source of a reinspection',async t=>{
  const f=await workflow(t,'injection');
  f.child();
  const actor={id:'usr-arefnia',displayName:'آزمون',roleTitle:'سرپرست تزریق'};
  const edit={id:'WF',expectedRevision:0,reason:'اصلاح تعداد آزمون',totalCount:12,acceptedCount:12,scrapCount:0};
  await assert.rejects(editInjectionStats(f.db,actor,edit,ss=>f.db.batch(ss)),/PRODUCTION_REVISION_CONFLICT|malformed JSON/);
  f.verify();
});
