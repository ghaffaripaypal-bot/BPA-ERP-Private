import { activeModuleRecordSql } from './module-cancellation-state.mjs';
import {productionDateKey} from './factory-integrity.mjs';

export const dependentLockQcSql="SELECT 1 FROM record_operation_details WHERE record_type='module' AND json_extract(details_json,'$.fireQcReference.recordId')=?";
const fail=()=>{throw Object.assign(Error('یک ثبت QC فایر سالم از همین محصول با تاریخ و تعداد کافی انتخاب کنید.'),{status:422});};
async function fireSourcesQuery(db){
 const receipts=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assembly_module_receipts'").first();
 const latest=receipts?`LEFT JOIN assembly_module_receipts r ON r.id=(SELECT r2.id FROM assembly_module_receipts r2 WHERE r2.record_id=m.id ORDER BY revision_no DESC LIMIT 1)`:'';
 const validStrict=receipts?`OR (m.record_mode='statistics_only' AND json_extract(r.definition_json,'$.name')='ماژول فایر'
  AND json_extract(r.receipt_json,'$.productName')=m.product_name AND json_extract(r.receipt_json,'$.healthyCount')=m.healthy_count
  AND json_extract(r.definition_json,'$.family')='stapler' AND json_extract(r.definition_json,'$.kind')='qc'
  AND coalesce(json_extract(r.receipt_json,'$.status'),'active')<>'cancelled')`:'';
 return `SELECT m.id,m.work_date AS workDate,m.healthy_count AS healthyCount,${receipts?"coalesce(r.id,'')":"''"} AS receiptId,
  (SELECT count(*) FROM production_record_revisions v WHERE v.source_type='module' AND v.source_id=m.id) AS revision
  FROM module_records m ${latest} WHERE m.product_name=? AND m.module_name='QC فایر'
  AND ${activeModuleRecordSql('m.id')} AND m.healthy_count>0 AND (m.record_mode='operational' ${validStrict})`;
}
export async function fireQcSources(db,productName){
 const query=await fireSourcesQuery(db);
 return (await db.prepare(query+' ORDER BY m.work_date DESC,m.id').bind(productName).all()).results;
}
export async function planLockQc(db,{recordId,totalCount,workDate,productName}){
 if(typeof recordId!=='string'||!recordId||!Number.isSafeInteger(totalCount)||totalCount<1)fail();
 const query=await fireSourcesQuery(db),source=await db.prepare(query+' AND m.id=?').bind(productName,recordId).first();
 if(!source||source.healthyCount<totalCount||!productionDateKey(source.workDate)||productionDateKey(source.workDate)>productionDateKey(workDate))fail();
 const reference={recordId,workDate:source.workDate,healthyCount:source.healthyCount,revision:source.revision,receiptId:source.receiptId};
 const guard=db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM (${query} AND m.id=?) WHERE revision=? AND workDate=? AND healthyCount=? AND receiptId=?)
  THEN 1 ELSE json('ASSEMBLY_EXECUTION_CONFLICT') END`).bind(productName,recordId,source.revision,source.workDate,source.healthyCount,source.receiptId);
 return {reference,guard};
}
