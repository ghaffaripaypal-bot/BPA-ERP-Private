import {exactQuantitySum,compareExactQuantity} from './purchase-receipts.mjs';
import {reportInstantIso} from './report-time.mjs';

const forbidden=new Set(['qc_rejected','rejected','quarantine','quarantined','hold']);
// Receipt provenance needs its own conservative contribution. A production
// refund can restore physical stock without proving a receipt or its QC origin.
const debitTypes=new Set(['out','count_adjustment_out','production_consume','ledger_baseline_out']);
const signedQuantity=row=>row.quantity<0||debitTypes.has(row.movement_type)?-Math.abs(row.quantity):row.quantity;
const validQuantity=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=Number.MAX_SAFE_INTEGER;
const group=(rows,key)=>{const result=new Map();for(const row of rows){const value=row[key];if(!result.has(value))result.set(value,[]);result.get(value).push(row);}return result;};
const sameItem=(row,item,warehouse='warehouse_id')=>row[warehouse]===item.warehouse_id&&row.item_name===item.item_name&&row.unit===item.unit&&row.lot_number===item.lot_number;
const sum=(rows,signed=false)=>{try{return rows.every(row=>validQuantity(row.quantity))?exactQuantitySum(rows.map(row=>signed?signedQuantity(row):row.quantity)):null;}catch{return null;}};
const positiveBound=(quantity,limit)=>quantity!==null&&validQuantity(limit)&&limit>0&&compareExactQuantity(quantity,0)>0&&compareExactQuantity(quantity,limit)<=0;
const uniqueSources=rows=>[...new Map(rows.map(row=>[`${row.kind}:${row.id}:${row.status}`,row])).values()].sort((a,b)=>`${a.kind}:${a.id}:${a.status}`.localeCompare(`${b.kind}:${b.id}:${b.status}`));
const blockedSource=source=>source.kind==='ncr'?source.status==='quarantined':source.kind!=='inspection'&&forbidden.has(source.status);
function closure(root,edges){const found=new Set(),pending=[root];while(pending.length){const id=pending.pop();if(found.has(id))continue;found.add(id);for(const parent of edges.get(id)||[])pending.push(parent);}return found;}
function hasCycle(root,edges){const active=new Set(),done=new Set();function visit(id){if(active.has(id))return true;if(done.has(id))return false;active.add(id);for(const parent of edges.get(id)||[])if(visit(parent))return true;active.delete(id);done.add(id);return false;}return visit(root);}

/** Internal indexed graph. Text Lot coincidence never creates an edge. */
export function buildOutboundLotState(snapshot){
 const items=new Map(snapshot.items.map(row=>[row.id,row]));
 const allByItem=group(snapshot.movements,'item_id');
 const incoming=group(snapshot.movements.filter(row=>row.movement_type==='in'),'item_id');
 const outgoing=group(snapshot.movements.filter(row=>row.movement_type==='out'),'item_id');
 const movements=new Map(snapshot.movements.map(row=>[row.id,row]));
 const releaseByNo=new Map(snapshot.releases.map(row=>[row.release_no,row]));
 const transferByNo=new Map(snapshot.transfers.map(row=>[row.transfer_no,row]));
 const transferById=new Map(snapshot.transfers.map(row=>[row.id,row]));
 const countsByTransfer=group(snapshot.counts,'transfer_id');
 const countsByItem=group(snapshot.counts,'inventory_item_id');
 const handoffs=new Map(snapshot.handoffs.map(row=>[row.transfer_id,row]));
 const injectionReceipts=new Map((snapshot.injectionReceipts||[]).map(row=>[row.workflow_record_id,row]));
 const injectionHandoffs=new Map((snapshot.injectionHandoffs||[]).map(row=>[row.release_id,row]));
 const workflows=new Map((snapshot.workflows||[]).map(row=>[row.id,row]));
 const inspectionsByItem=group(snapshot.inspections,'inventory_item_id');
 const inspectionsByRelease=group(snapshot.inspections,'source_release_id');
 const ncrsByRelease=group(snapshot.ncrs,'source_release_id');
 const ncrsByInspection=group(snapshot.ncrs,'inspection_id');
 const injectionAlias=(q,t,item,received)=>{
  const h=injectionHandoffs.get(q.id),r=h&&injectionReceipts.get(h.workflow_record_id),w=r&&workflows.get(r.workflow_record_id),source=items.get(t.item_id);
  if(!h||!r||!w||!source||q.source_type!=='injection'||q.source_record_id!==w.id||h.transfer_id!==t.id||r.inventory_item_id!==t.item_id
   ||r.warehouse_id!==t.source_warehouse_id||r.catalog_item_id!==source.catalog_item_id||source.unit!=='عدد'||w.form_type!=='injection'||w.record_mode==='statistics_only'||w.result==='cancelled'
   ||w.accepted_count!==r.quantity||q.quantity!==r.quantity||!Number.isSafeInteger(h.received_quantity)||!Number.isSafeInteger(h.scrap_quantity)||h.received_quantity<=0||h.scrap_quantity<0
   ||h.received_quantity+h.scrap_quantity!==r.quantity||h.received_quantity!==t.quantity||!positiveBound(received,h.received_quantity))return false;
  const dispatch=movements.get(h.source_movement_id),origin=movements.get(r.created_movement_id);
  if(!dispatch||dispatch.item_id!==source.id||dispatch.movement_type!=='out'||dispatch.quantity!==t.quantity||dispatch.reference_no!==t.transfer_no||!sameItem(dispatch,source)
   ||!sameItem(t,source,'source_warehouse_id')||!sameItem(q,item,'target_warehouse_id')||!origin||origin.item_id!==source.id||origin.movement_type!=='in'||origin.quantity<=0||origin.reference_no!==w.id||!sameItem(origin,source))return false;
  if(h.scrap_quantity>0){const scrap=movements.get(h.scrap_movement_id);if(!scrap||scrap.item_id!==source.id||scrap.movement_type!=='processing_scrap'||scrap.quantity!==-h.scrap_quantity||scrap.reference_no!==q.release_no||!sameItem(scrap,source))return false;}
  const produced=sum((allByItem.get(source.id)||[]).filter(m=>m.reference_no===w.id&&sameItem(m,source)),true);
  return produced!==null&&compareExactQuantity(produced,r.quantity)===0;
 };
 const direct=new Map(),edges=new Map(),candidates=new Map();
 for(const item of items.values()){
  const sources=[],issues=[],parents=new Set(),possibleParents=new Set();
  const receipts=(incoming.get(item.id)||[]).filter(row=>sameItem(row,item));
  const refs=new Set(receipts.filter(row=>validQuantity(row.quantity)&&row.quantity>0&&typeof row.reference_no==='string'&&row.reference_no.trim()).map(row=>row.reference_no));
  const contribution=ref=>sum((allByItem.get(item.id)||[]).filter(row=>row.reference_no===ref&&sameItem(row,item)),true);
  const candidatesForItem=new Map();
  for(const ref of refs){const t=transferByNo.get(ref);if(t&&sameItem(t,item,'target_warehouse_id'))candidatesForItem.set(t.id,t);}
  for(const count of countsByItem.get(item.id)||[]){const t=transferById.get(count.transfer_id);if(t&&sameItem(t,item,'target_warehouse_id'))candidatesForItem.set(t.id,t);}
  const addInspection=inspection=>sources.push({kind:'inspection',id:inspection.id,status:inspection.result});
  for(const inspection of inspectionsByItem.get(item.id)||[]){
   addInspection(inspection);
   for(const ncr of ncrsByInspection.get(inspection.id)||[])if(!ncr.source_release_id&&ncr.status==='quarantined')sources.push({kind:'ncr',id:ncr.id,status:ncr.status});
  }
  for(const ref of refs){
   const q=releaseByNo.get(ref);if(!q||!sameItem(q,item,'target_warehouse_id'))continue;
   const received=contribution(ref);
   if(q.status!=='received'||!positiveBound(received,q.quantity))continue;
   const t=transferByNo.get(ref);
   if(t&&sameItem(t,item,'target_warehouse_id')&&!injectionAlias(q,t,item,received)){issues.push('ambiguous_document_reference');continue;}
   sources.push({kind:'release',id:q.id,status:q.qc_status||'unknown'});
   for(const inspection of inspectionsByRelease.get(q.id)||[])addInspection(inspection);
   for(const ncr of ncrsByRelease.get(q.id)||[])if(ncr.status==='quarantined')sources.push({kind:'ncr',id:ncr.id,status:ncr.status});
  }
  for(const t of candidatesForItem.values()){
   if(typeof t.item_id==='string'&&t.item_id)possibleParents.add(t.item_id);
   const received=contribution(t.transfer_no);
   const handoff=handoffs.get(t.id),counts=countsByTransfer.get(t.id)||[];
   let receivedProof=t.status==='received'&&positiveBound(received,t.quantity);
   if(handoff||counts.length){
    const own=counts.filter(row=>row.inventory_item_id===item.id);
    const validCount=count=>{const m=movements.get(count.movement_id);try{return validQuantity(count.quantity)&&count.quantity>0&&compareExactQuantity(count.quantity_text,count.quantity)===0&&m&&m.movement_type==='in'&&m.item_id===count.inventory_item_id&&sameItem(m,item)&&m.reference_no===t.transfer_no&&m.quantity===count.quantity;}catch{return false;}};
    receivedProof=Boolean(handoff)&&['dispatched','received'].includes(t.status)&&own.length>0&&own.every(validCount)
      &&new Set(counts.map(row=>row.movement_id)).size===counts.length&&positiveBound(sum(counts),t.quantity)
      &&positiveBound(received,Number(sum(own)));
   }
   const q=releaseByNo.get(t.transfer_no);
   if(q&&sameItem(q,item,'target_warehouse_id')&&!handoff&&!injectionAlias(q,t,item,received)){issues.push('ambiguous_document_reference');receivedProof=false;}
   if(!receivedProof){issues.push('unproven_transfer_receipt');continue;}
   sources.push({kind:'transfer',id:t.id,status:t.qc_status||'unknown'});
   const source=items.get(t.item_id);
   const dispatches=(outgoing.get(t.item_id)||[]).filter(m=>source&&sameItem(m,source)&&sameItem(t,source,'source_warehouse_id')&&m.reference_no===t.transfer_no&&validQuantity(m.quantity)&&Math.abs(m.quantity)===t.quantity);
   const sourceReversed=(allByItem.get(t.item_id)||[]).some(m=>m.reference_no===t.transfer_no&&['in','adjustment','return'].includes(m.movement_type)&&validQuantity(m.quantity)&&m.quantity>0);
   const exactDispatch=handoff?dispatches.find(m=>m.id===handoff.dispatch_movement_id):dispatches.length===1?dispatches[0]:null;
   if(!source||!exactDispatch||sourceReversed){issues.push('unproven_transfer_dispatch');continue;}
   parents.add(source.id);
  }
  direct.set(item.id,{sources:uniqueSources(sources),issues});edges.set(item.id,parents);candidates.set(item.id,possibleParents);
 }
 const metadata=new Map(),related=new Map();
 for(const item of items.values()){
  const reachable=closure(item.id,edges),sources=uniqueSources([...reachable].flatMap(id=>direct.get(id)?.sources||[]));
  const issues=[...new Set([...reachable].flatMap(id=>direct.get(id)?.issues||[]))];if(hasCycle(item.id,edges))issues.push('cycle');
  const blocked=sources.some(blockedSource),known=sources.some(s=>s.kind!=='inspection'&&s.status!=='unknown');
  metadata.set(item.id,{blocked,qcStatus:blocked?'blocked':!known||issues.length?'unknown':'informational',sources,issues,
   inspectionResults:[...new Set(sources.filter(s=>s.kind==='inspection').map(s=>s.status))],
   reason:blocked?'این Lot به قرنطینه یا مردودی صریح متصل است؛ خروج مجاز نیست.':issues.length?'بخشی از منشأ قطعی QC قابل تطبیق نیست.':'',
   fifoAt:reportInstantIso(item.created_at),expiryDate:null});
  related.set(item.id,closure(item.id,candidates));
 }
 return {snapshot,metadata,related};
}

export function sortOutboundLots(items){return [...items].sort((a,b)=>{const left=a.outboundLot?.fifoAt||reportInstantIso(a.createdAt),right=b.outboundLot?.fifoAt||reportInstantIso(b.createdAt);return left&&right?left.localeCompare(right):left?-1:right?1:0;});}
export function outboundLotSummary(metadata){
 if(!metadata)return 'QC: نامشخص · انقضا: ثبت نشده';
 const ids=metadata.sources.filter(blockedSource).map(source=>source.id).join('، ');
 const label=metadata.blocked?`قرنطینه/مردود؛ غیرقابل خروج (${ids})`:metadata.inspectionResults.includes('fail')?'بازرسی ناموفق (اطلاعاتی)':metadata.qcStatus==='unknown'?'نامشخص':metadata.sources.some(source=>['pending','pending_qc'].includes(source.status))?'در انتظار (اطلاعاتی)':'اطلاعاتی';
 return `QC: ${label} · انقضا: ثبت نشده`;
}

// One indexed graph read, never a query per stock row. The trace-only historical
// text-reference matching is intentionally absent from every authority query.
const tables={items:['inventory_items',['id','warehouse_id','catalog_item_id','item_name','unit','lot_number','created_at']],
 movements:['inventory_movements',['id','movement_type','warehouse_id','item_id','item_name','unit','quantity','lot_number','reference_no']],
 releases:['quality_releases',['id','release_no','source_type','source_record_id','target_warehouse_id','item_name','unit','quantity','lot_number','status','qc_status']],
 transfers:['warehouse_transfers',['id','transfer_no','source_warehouse_id','target_warehouse_id','item_id','item_name','unit','quantity','lot_number','status','qc_status']],
 inspections:['qc_inspections',['id','inventory_item_id','source_release_id','result']],
 ncrs:['quality_nonconformities',['id','inspection_id','source_release_id','status','disposition']],
 counts:['purchase_cleanroom_counts',['id','transfer_id','inventory_item_id','movement_id','quantity','quantity_text']],
 handoffs:['purchase_cleanroom_handoffs',['transfer_id','dispatch_movement_id']],
 injectionReceipts:['injection_output_receipts',['workflow_record_id','warehouse_id','catalog_item_id','inventory_item_id','quantity','created_movement_id']],
 injectionHandoffs:['injection_output_handoffs',['workflow_record_id','release_id','transfer_id','source_movement_id','scrap_movement_id','received_quantity','scrap_quantity']],
 workflows:['workflow_records',['id','form_type','record_mode','accepted_count','result']]};
const relatedCtes=`WITH selected_ids(id) AS (SELECT value FROM json_each(?)),
 receipt_refs(value) AS (SELECT DISTINCT reference_no FROM inventory_movements WHERE item_id IN (SELECT id FROM selected_ids) AND movement_type='in' AND quantity>0 AND trim(reference_no)<>''),
 transfer_ids(id) AS (SELECT id FROM warehouse_transfers WHERE transfer_no IN (SELECT value FROM receipt_refs)
   OR id IN (SELECT transfer_id FROM purchase_cleanroom_counts WHERE inventory_item_id IN (SELECT id FROM selected_ids))),
 release_ids(id) AS (SELECT id FROM quality_releases WHERE release_no IN (SELECT value FROM receipt_refs)),
 injection_workflow_ids(id) AS (SELECT workflow_record_id FROM injection_output_handoffs WHERE release_id IN (SELECT id FROM release_ids) OR transfer_id IN (SELECT id FROM transfer_ids)
   UNION SELECT workflow_record_id FROM injection_output_receipts WHERE inventory_item_id IN (SELECT id FROM selected_ids)
   UNION SELECT source_record_id FROM quality_releases WHERE id IN (SELECT id FROM release_ids) AND source_type='injection'),
 inspection_ids(id) AS (SELECT id FROM qc_inspections WHERE inventory_item_id IN (SELECT id FROM selected_ids) OR source_release_id IN (SELECT id FROM release_ids)) `;
const selected='(SELECT id FROM selected_ids)',releaseIds='(SELECT id FROM release_ids)',transferIds='(SELECT id FROM transfer_ids)',inspectionIds='(SELECT id FROM inspection_ids)';
const relatedWhere={items:`id IN ${selected}`,
 movements:`item_id IN ${selected} AND (movement_type='in' OR reference_no IN (SELECT value FROM receipt_refs) OR reference_no IN (SELECT id FROM injection_workflow_ids) OR reference_no IN (SELECT transfer_no FROM warehouse_transfers WHERE id IN ${transferIds}))`,
 releases:`id IN ${releaseIds}`,transfers:`id IN ${transferIds}`,inspections:`id IN ${inspectionIds}`,
 ncrs:`source_release_id IN ${releaseIds} OR inspection_id IN ${inspectionIds}`,
 counts:`inventory_item_id IN ${selected} OR transfer_id IN ${transferIds}`,handoffs:`transfer_id IN ${transferIds}`,
 injectionReceipts:'workflow_record_id IN (SELECT id FROM injection_workflow_ids)',injectionHandoffs:'workflow_record_id IN (SELECT id FROM injection_workflow_ids)',workflows:'id IN (SELECT id FROM injection_workflow_ids)'};
function snapshotSql(related=false){
 const fields=Object.entries(tables).map(([key,[table,columns]])=>{
  const object=columns.map(column=>`'${column}',${column}`).join(',');
  const order=key==='handoffs'?'transfer_id':key.startsWith('injection')?'workflow_record_id':'id';
  return `'${key}',json((SELECT json_group_array(json_object(${object})) FROM (SELECT ${columns.join(',')} FROM ${table}${related?' WHERE '+relatedWhere[key]:''} ORDER BY ${order})))`;
 });
 return `${related?relatedCtes:''}SELECT json_object(${fields.join(',')}) AS snapshot`;
}
export class OutboundLotError extends Error{constructor(message,code='OUTBOUND_LOT_STATE_CHANGED'){super(message);this.code=code;}}
/** @param {D1Database} db */
export async function readOutboundLotState(db){
 const row=await db.prepare(snapshotSql()).first();
 return buildOutboundLotState(JSON.parse(row.snapshot));
}
/** Re-read only the candidate ancestor closure and derive status from that same
 * snapshot. Any newly discovered parent requires refresh. Preserve the raw SQL
 * JSON for the atomic fence: JSON round-tripping would turn REAL 1.0 into 1.
 * @param {D1Database} db @param {string} itemId */
export async function prepareOutboundLotGuard(db,itemId,{includeBlocked=false}={}){
 const initial=await readOutboundLotState(db),ids=initial.related.get(itemId);
 if(!ids)throw new OutboundLotError('اطلاعات Lot تغییر کرده است؛ موجودی را تازه کنید.');
 const selectedIds=[...ids].sort(),sql=snapshotSql(true),row=await db.prepare(sql).bind(JSON.stringify(selectedIds)).first();
 const current=buildOutboundLotState(JSON.parse(row.snapshot)),needed=current.related.get(itemId),metadata=current.metadata.get(itemId);
 if(!needed||[...needed].some(id=>!ids.has(id)))throw new OutboundLotError('منشأ Lot هم‌زمان تغییر کرده است؛ موجودی را تازه کنید.');
 if(metadata.blocked&&!includeBlocked)throw new OutboundLotError(metadata.reason,'OUTBOUND_LOT_BLOCKED');
 const guard=db.prepare(`SELECT CASE WHEN (${sql})=? THEN 1 ELSE json('OUTBOUND_LOT_STATE_CHANGED') END`).bind(JSON.stringify(selectedIds),row.snapshot);
 return {metadata,guard};
}
