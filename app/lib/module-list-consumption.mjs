import {moduleSchemaReady} from './assembly-module-store.mjs';
import {canCorrectDirectModuleIdentity} from './assembly-module-eligibility.mjs';

const inList = 'IN (SELECT value FROM json_each(?))';

function defectFromDetails(raw){
 try{const defect=JSON.parse(String(raw||'{}')).forcepsDefect;return defect||null;}catch{return null;}
}

/** Batch consumption for a module-records page. Avoids per-row N+1 reads. */
export async function readModuleListConsumptions(db, records){
 const ids=records.map(record=>String(record.id));
 const map=new Map(ids.map(id=>[id,null]));
 if(!ids.length)return map;
 const defectById=new Map();
 for(const record of records){
  const defect=defectFromDetails(record.operationDetails);
  if(defect)defectById.set(String(record.id),defect);
 }
 if(defectById.size){
  const keys=[...defectById.keys()];
  const movementRows=(await db.prepare(`SELECT id,reference_no AS recordId,item_id AS itemId,warehouse_id AS warehouseId,quantity,lot_number AS lot
   FROM inventory_movements WHERE reference_no ${inList}`).bind(JSON.stringify(keys)).all()).results;
  for(const [id,defect] of defectById){
   const movement=movementRows.find(row=>row.id===defect.movementId&&row.recordId===id&&row.itemId===defect.itemId&&row.warehouseId===defect.warehouseId&&Number(row.quantity)===-Number(defect.count)&&String(row.lot||'')===String(defect.lot||''));
   map.set(id,{status:movement?'applied':'skipped',sourceKind:'forceps_defective',message:movement?'فورسپس معیوب از انبار مونتاژ کسر شد':'رسید ضایعات نیاز به بررسی دارد',allocations:[],history:[]});
  }
 }
 const pending=ids.filter(id=>!map.get(id));
 if(!pending.length)return map;
 if(await moduleSchemaReady(db)){
  const rows=(await db.prepare(`SELECT * FROM assembly_module_receipts r WHERE r.record_id ${inList}
   AND r.revision_no=(SELECT MAX(revision_no) FROM assembly_module_receipts r2 WHERE r2.record_id=r.record_id)`).bind(JSON.stringify(pending)).all()).results;
  for(const row of rows){
   const definition=JSON.parse(row.definition_json),receipt=JSON.parse(row.receipt_json);
   map.set(row.record_id,{receiptId:row.id,revision:row.revision_no,status:receipt.status==='cancelled'?'reversed':definition.kind==='qc'?'not_required':'applied',sourceKind:'assembly_direct',sourceId:row.record_id,authorityVersion:row.definition_revision_id,canCorrectIdentity:canCorrectDirectModuleIdentity(definition,receipt),message:definition.kind==='qc'?'آزمون بدون گردش موجودی':'مصرف مستقیم و خروجی نیمه‌ساخته ثبت شد',allocations:receipt.allocations||[],outputs:receipt.outputs||[],history:[],at:row.created_at});
  }
 }
 const leftover=ids.filter(id=>!map.get(id));
 if(!leftover.length)return map;
 if(!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_consumption_receipts'").first())return map;
 const receipts=(await db.prepare(`SELECT * FROM production_consumption_receipts WHERE record_id ${inList} ORDER BY record_id, revision`).bind(JSON.stringify(leftover)).all()).results;
 if(!receipts.length)return map;
 const receiptIds=receipts.map(row=>row.id);
 const lines=(await db.prepare(`SELECT receipt_id AS receiptId,item_id AS itemId,unit,quantity,lot_number AS lot FROM production_consumption_lines WHERE receipt_id ${inList} ORDER BY id`).bind(JSON.stringify(receiptIds)).all()).results;
 const linesByReceipt=new Map();
 for(const line of lines){
  const bucket=linesByReceipt.get(line.receiptId)||[];
  bucket.push({itemId:line.itemId,unit:line.unit,quantity:line.quantity,lot:line.lot});
  linesByReceipt.set(line.receiptId,bucket);
 }
 const byRecord=new Map();
 for(const row of receipts){
  const bucket=byRecord.get(row.record_id)||[];
  bucket.push(row);
  byRecord.set(row.record_id,bucket);
 }
 for(const [id,rows] of byRecord){
  const history=rows.map(row=>({revision:row.revision,status:row.status,reason:row.reason,message:row.message,sourceKind:row.source_kind,sourceId:row.source_id,authorityVersion:row.authority_version,actorId:row.actor_id,actorName:row.actor_name,at:row.created_at,allocations:linesByReceipt.get(row.id)||[]}));
  const row=rows[rows.length-1];
  map.set(id,{history,status:row.status,reason:row.reason,message:row.message,sourceKind:row.source_kind,sourceId:row.source_id,authorityVersion:row.authority_version,sourceRevision:row.authority_version,schemaVersion:1,revision:row.revision,actorId:row.actor_id,actorName:row.actor_name,at:row.created_at,allocations:linesByReceipt.get(row.id)||[],receiptId:row.id});
 }
 return map;
}
