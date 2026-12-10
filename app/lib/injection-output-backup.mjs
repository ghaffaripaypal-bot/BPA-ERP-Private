import {isInjectionVarianceReviewer} from './injection-output-stock.mjs';
import {exactQuantityDifference,exactQuantitySum,compareExactQuantity} from './purchase-receipts.mjs';
import {requiredProcessing} from './component-processing.mjs';
export const injectionOutputBackupTables=['injection_output_receipts','injection_output_handoffs'];
const varianceTable='injection_receipt_variances';
export const injectionOutputRestoreKeys={[varianceTable]:'release_id',injection_output_receipts:'workflow_record_id',injection_output_handoffs:'workflow_record_id',component_processing_batches:'release_id',component_processing_events:'id',injection_material_allocations:'id',injection_plan_successions:'old_program_id',injection_workflow_program_links:'workflow_record_id'};
export const injectionOutputBackupGroup=[...injectionOutputBackupTables,'workflow_records','quality_releases','warehouses','inventory_catalog','inventory_items','inventory_movements','warehouse_transfers','component_processing_receipts','component_processing_batches','component_processing_events'];
const records=(rows=[])=>rows.map(r=>JSON.stringify(Object.keys(r).sort().map(k=>[k,r[k]]))).sort();
const same=(a,b)=>JSON.stringify(records(a))===JSON.stringify(records(b));
const count=n=>Number.isSafeInteger(n)&&n>=0;
const signed=m=>m.quantity<0||['out','count_adjustment_out','production_consume','ledger_baseline_out'].includes(m.movement_type)?-Math.abs(m.quantity):m.quantity;
const dictionary=(rows,key='id')=>new Map((rows||[]).map(r=>[r[key],r]));
export function injectionOutputRestoreStaging(target,current){
 const existing=new Set((current?.data?.component_processing_events||[]).map(e=>e.id));
 const releases=new Set((target?.data?.component_processing_events||[]).filter(e=>!existing.has(e.id)).map(e=>e.release_id));
 const open=new Set(['pending_qc','qc_approved','qc_rejected','rejected','quarantine','quarantined','hold']);
 return new Map((target?.data?.quality_releases||[]).filter(q=>releases.has(q.id)&&!open.has(q.status)).map(q=>[q.id,q.status]));
}

/** Physical batch identity, independent of the recorded QC outcome. */
export function validateInjectionOutputSnapshot(data,invalid,baselineData={}){
 const bad=()=>invalid('رسید تولید تزریق، انتقال شمارشی و موجودی و گردش همان پشتیبان یکسان نیستند.');
 const receipts=data.injection_output_receipts||[],handoffs=data.injection_output_handoffs||[],stock=dictionary(data.inventory_items),movements=dictionary(data.inventory_movements),workflows=dictionary(data.workflow_records),warehouses=dictionary(data.warehouses),catalog=dictionary(data.inventory_catalog),transfers=dictionary(data.warehouse_transfers);
 const variances=new Map();
 for(const row of data[varianceTable]||[]){
  if(variances.has(row.release_id)||!handoffs.some(h=>h.release_id===row.release_id)||!count(row.expected_quantity)||!count(row.counted_quantity)||row.expected_quantity===row.counted_quantity||!['open','closed'].includes(row.status)||(row.status==='closed'?!isInjectionVarianceReviewer(row.closed_by)||!String(row.resolution||'').trim()||!row.closed_by_name||!row.closed_at:[row.closed_by,row.closed_by_name,row.resolution,row.closed_at].some(v=>v!=null))||!String(row.reason||'').trim()||row.actor_id!=='usr-vahedi'||!row.actor_name||!row.created_at)bad();
  variances.set(row.release_id,row);
 }
 const receiptIds=new Set(),itemIds=new Set(),handoffIds=new Set(),releaseIds=new Set(),movementIds=new Set(),transferIds=new Set();
 const injectionWarehouses=(data.warehouses||[]).filter(w=>w.code==='WH-INJECTION'),cleanWarehouses=(data.warehouses||[]).filter(w=>w.code==='WH-CLEAN');
 if(receipts.length||injectionWarehouses.length){
  const keeper=(data.factory_users||[]).find(u=>u.id==='usr-vahedi');
  if(injectionWarehouses.length!==1||cleanWarehouses.length!==1||injectionWarehouses[0].keeper_user_id!=='usr-vahedi'||cleanWarehouses[0].keeper_user_id!=='usr-vahedi'||Number(injectionWarehouses[0].is_active)!==1||Number(cleanWarehouses[0].is_active)!==1||Number(keeper?.is_active)!==1)invalid('مسئولیت فعال هر دو انبار تزریق و کلین‌روم در بازیابی باید با حساب معتبر واحدی یکسان باشد.');
 }
 const movement=(id,r,q,quantity,type,actor)=>{
  const m=movements.get(id);if(!m||movementIds.has(id)||m.item_id!==r.inventory_item_id||m.warehouse_id!==r.warehouse_id||m.unit!=='عدد'||m.lot_number!==stock.get(r.inventory_item_id)?.lot_number||m.quantity!==quantity||m.movement_type!==type||m.reference_no!==(q?.release_no||r.workflow_record_id)||m.created_by_user_id!==actor)bad();movementIds.add(id);return m;
 };
 for(const r of receipts){
  const wf=workflows.get(r.workflow_record_id),item=stock.get(r.inventory_item_id),wh=warehouses.get(r.warehouse_id);
  if(receiptIds.has(r.workflow_record_id)||itemIds.has(r.inventory_item_id)||!wf||wf.form_type!=='injection'||wf.accepted_count!==r.quantity||wf.created_by_user_id!==r.created_by_user_id||!count(r.quantity)||!item||!wh||wh.code!=='WH-INJECTION'||item.warehouse_id!==r.warehouse_id||item.catalog_item_id!==r.catalog_item_id||!catalog.has(r.catalog_item_id)||item.unit!=='عدد'||!count(item.current_qty))bad();
  receiptIds.add(r.workflow_record_id);itemIds.add(r.inventory_item_id);
  if(r.created_movement_id){const m=movements.get(r.created_movement_id);if(!m||!count(m.quantity)||m.quantity<=0)bad();movement(r.created_movement_id,r,null,m.quantity,'in',r.created_by_user_id);}
  const ledger=(data.inventory_movements||[]).filter(m=>m.item_id===r.inventory_item_id);
  if(ledger.some(m=>m.warehouse_id!==r.warehouse_id||m.unit!=='عدد'||m.lot_number!==item.lot_number||!Number.isSafeInteger(m.quantity))||compareExactQuantity(exactQuantitySum(ledger.map(signed)),item.current_qty)!==0)bad();
  const good=(data.quality_releases||[]).filter(q=>q.source_type==='injection'&&q.source_record_id===r.workflow_record_id);
  if(good.length>1||r.quantity>0&&good.length!==1)bad();
  const q=good[0],h=handoffs.find(h=>h.workflow_record_id===r.workflow_record_id);
  if(q&&(q.item_name!==item.item_name||q.unit!=='عدد'||q.lot_number!==item.lot_number||q.quantity!==r.quantity||warehouses.get(q.target_warehouse_id)?.code!=='WH-CLEAN'))bad();
  if(!h){if(q?.status==='received'||item.current_qty!==r.quantity)bad();continue;}
  if(item.current_qty!==0)bad();
  if(!q||q.id!==h.release_id||q.status!=='received'||handoffIds.has(h.workflow_record_id)||releaseIds.has(h.release_id)||!count(h.received_quantity)||!count(h.scrap_quantity)||h.received_quantity+h.scrap_quantity!==r.quantity||r.quantity<=0||h.actor_id!=='usr-vahedi')bad();
  handoffIds.add(h.workflow_record_id);releaseIds.add(h.release_id);
  const processing=(data.component_processing_receipts||[]).find(c=>c.release_id===q.id);
  if(processing&&(processing.declared_quantity!==r.quantity||processing.received_quantity!==h.received_quantity||processing.scrap_quantity!==h.scrap_quantity)||h.scrap_quantity>0&&!processing)bad();
  const batch=(data.component_processing_batches||[]).find(b=>b.release_id===q.id);
  let context={},stages=[];try{context=batch?JSON.parse(batch.context_json):{};stages=requiredProcessing(catalog.get(r.catalog_item_id).code,context,r.catalog_item_id);if(batch&&JSON.stringify(JSON.parse(batch.stages_json))!==JSON.stringify(stages))bad();}catch{bad();}
  if(stages.length&&!batch||batch&&(batch.source_quantity!==r.quantity||batch.item_name!==q.item_name||batch.unit!==q.unit||batch.lot_number!==q.lot_number))bad();
  let capacity=r.quantity;
  for(const stage of stages){const events=(data.component_processing_events||[]).filter(e=>e.release_id===q.id&&e.stage===stage).sort((a,b)=>a.expected_version-b.expected_version);let good=0,scrap=0;
   for(let i=0;i<events.length;i++){const e=events[i];if(e.expected_version!==i||e.stage_capacity!==capacity||!count(e.good)||!count(e.scrap)||e.good+e.scrap<=0)bad();good+=e.good;scrap+=e.scrap;}
   if(good+scrap!==capacity)bad();capacity=good;
  }
  if((data.component_processing_events||[]).some(e=>e.release_id===q.id&&!stages.includes(e.stage)))bad();
  if(capacity!==h.received_quantity)bad();
  if(h.received_quantity>0){
   const t=transfers.get(h.transfer_id);if(!t||transferIds.has(h.transfer_id)||t.status!=='received'||t.item_id!==r.inventory_item_id||t.source_warehouse_id!==r.warehouse_id||t.target_warehouse_id!==q.target_warehouse_id||t.quantity!==h.received_quantity||t.unit!=='عدد'||t.item_name!==q.item_name||t.lot_number!==q.lot_number||t.transfer_no!==q.release_no||t.received_by_user_id!==h.actor_id||t.dispatched_by_user_id!==h.actor_id||!t.received_at||!t.dispatched_at)bad();transferIds.add(h.transfer_id);
   movement(h.source_movement_id,r,q,h.received_quantity,'out',h.actor_id);
  }else if(h.transfer_id!==null||h.source_movement_id!==null)bad();
  if(h.scrap_quantity>0)movement(h.scrap_movement_id,r,q,-h.scrap_quantity,'processing_scrap',h.actor_id);else if(h.scrap_movement_id!==null)bad();
  const variance=variances.get(q.id);
  if(variance && (variance.expected_quantity!==capacity || variance.actor_id!==h.actor_id || variance.actor_name!==h.actor_name))bad();
  const counted=variance?.counted_quantity??h.received_quantity;
  const entries=(data.inventory_movements||[]).filter(m=>m.reference_no===q.release_no&&m.warehouse_id===q.target_warehouse_id&&m.movement_type==='in');
  if(entries.length!==(counted>0?1:0))bad();
  if(entries.length){const m=entries[0],destination=stock.get(m.item_id);if(!destination||m.quantity!==counted||m.unit!==q.unit||m.lot_number!==q.lot_number||m.created_by_user_id!==h.actor_id||destination.warehouse_id!==q.target_warehouse_id||destination.catalog_item_id!==r.catalog_item_id||destination.unit!==q.unit||destination.lot_number!==q.lot_number)bad();
   // Preserve an existing row's known legacy opening difference. A new row
   // absent from current authority must have complete ledger evidence, not an
   // inferred opening balance from a possibly edited target snapshot.
   const previous=(baselineData.inventory_items||[]).find(i=>i.id===destination.id);
   const opening=previous?exactQuantityDifference(previous.current_qty,exactQuantitySum((baselineData.inventory_movements||[]).filter(x=>x.item_id===destination.id).map(signed))):'0';
   const targetOpening=exactQuantityDifference(destination.current_qty,exactQuantitySum((data.inventory_movements||[]).filter(x=>x.item_id===destination.id).map(signed)));
   if(compareExactQuantity(opening,targetOpening)!==0)invalid('ماندهٔ مقصد انتقال تزریق با تغییر گردش‌های همان نسخه سازگار نیست؛ مبنای موجودی قدیمی قابل حدس زدن نیست.');
  }
 }
 if(handoffs.some(h=>!receiptIds.has(h.workflow_record_id))||new Set(handoffs.map(h=>h.workflow_record_id)).size!==handoffs.length)bad();
 if((data.inventory_items||[]).some(i=>(i.item_category==='injection_output'||String(i.id).startsWith('INJOUT-'))&&!itemIds.has(i.id)))bad();
}

/** The JSON route retains immutable production evidence. Historical rewind uses
 * the independently verified whole-database backup, never a partial JSON reset. */
export async function prepareInjectionOutputBackup(db,target,current,allowed,invalid){
 const successionsInstalled=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_plan_successions'").first();
 if(successionsInstalled&&(allowed.includes('injection_plan_successions')||allowed.includes('injection_weekly_plans'))){
  const live=(await db.prepare('SELECT * FROM injection_plan_successions').all()).results;
  if(allowed.includes('injection_plan_successions')){
   const rows=target?.data?.injection_plan_successions;
   if(!Array.isArray(rows)||live.some(row=>!same([row],rows.filter(r=>r.old_program_id===row.old_program_id))))invalid('سابقهٔ نسخه‌های برنامهٔ تزریق قابل حذف یا بازنویسی در بازیابی JSON نیست.');
  }
  if(live.length&&allowed.includes('injection_weekly_plans')){
   const ids=new Set(live.flatMap(row=>[row.old_program_id,row.new_program_id]));
   const rows=target?.data?.injection_weekly_plans,old=current?.data?.injection_weekly_plans;
   if(!Array.isArray(rows)||!Array.isArray(old)||!same(rows.filter(r=>ids.has(r.id)),old.filter(r=>ids.has(r.id))))invalid('برنامه‌های دارای سابقهٔ نسخه بدون حفظ همان ردیف‌ها قابل بازیابی JSON نیستند.');
  }
 }
 const workflowLinksInstalled=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_workflow_program_links'").first();
 if(workflowLinksInstalled&&(allowed.includes('injection_workflow_program_links')||allowed.includes('injection_weekly_plans')||allowed.includes('workflow_records'))){
  const live=(await db.prepare('SELECT * FROM injection_workflow_program_links').all()).results;
  if(allowed.includes('injection_workflow_program_links')){
   const rows=target?.data?.injection_workflow_program_links;
   if(!Array.isArray(rows)||live.some(row=>!same([row],rows.filter(r=>r.workflow_record_id===row.workflow_record_id))))invalid('ارتباط آمار تزریق و نسخهٔ برنامه قابل حذف یا بازنویسی در بازیابی JSON نیست.');
  }
  for(const [name,key] of [['injection_weekly_plans','program_row_id'],['workflow_records','workflow_record_id']])if(live.length&&allowed.includes(name)){
   const ids=new Set(live.map(row=>row[key])),rows=target?.data?.[name],old=current?.data?.[name];
   if(!Array.isArray(rows)||!Array.isArray(old)||!same(rows.filter(r=>ids.has(r.id)),old.filter(r=>ids.has(r.id))))invalid('آمار و برنامه‌های دارای پیوند نسخه بدون حفظ همان ردیف‌ها قابل بازیابی JSON نیستند.');
  }
 }
 for(const [name,key] of Object.entries(injectionOutputRestoreKeys).filter(([n])=>n.startsWith('component_processing_')))if(allowed.includes(name)&&Array.isArray(current?.data?.[name])){
  if(!Array.isArray(target?.data?.[name]))invalid('سوابق تغییرناپذیر عملیات قطعات در پشتیبان موجود نیست.');
  for(const row of current.data[name])if(!same([row],target.data[name].filter(r=>r[key]===row[key])))invalid('سابقهٔ عملیات شست‌وشو، چاپ و لیزر قابل حذف یا بازنویسی در بازیابی JSON نیست.');
 }
 if(injectionOutputRestoreStaging(target,current).size&&!allowed.includes('quality_releases'))invalid('بازیابی سابقهٔ عملیات قطعات باید وضعیت همان بچ را هم شامل شود.');
 const installed=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('injection_output_receipts','injection_output_handoffs')").all()).results;
 const selected=injectionOutputBackupTables.filter(t=>allowed.includes(t));
 if(!installed.length&&!selected.length)return target;
 if(installed.length!==2||selected.length===1)invalid('بازیابی دفتر رسید و انتقال تزریق باید یکپارچه باشد.');
 if(!injectionOutputBackupGroup.some(t=>allowed.includes(t))&&!allowed.includes(varianceTable))return target;
 const live={};for(const name of injectionOutputBackupGroup){const table=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(name).first();live[name]=table?(await db.prepare(`SELECT * FROM "${name}"`).all()).results:[];}
 if(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(varianceTable).first()){
  live[varianceTable]=(await db.prepare('SELECT * FROM injection_receipt_variances').all()).results;
  if(allowed.includes(varianceTable)){
   if(!Object.hasOwn(target?.data||{},varianceTable)&&!live[varianceTable].length)target={...target,tables:[...target.tables,varianceTable],data:{...target.data,[varianceTable]:[]}};
   const saved=target?.data?.[varianceTable];
   if(!Array.isArray(saved)||live[varianceTable].some(row=>!same([row],saved.filter(v=>v.release_id===row.release_id)))||(!selected.length&&!same(saved,live[varianceTable])))invalid('مغایرت شمارش تحویل تزریق باید همراه رسید آن حفظ شود.');
  }
 }
 live.factory_users=(await db.prepare('SELECT id,is_active FROM factory_users').all()).results;
 if(selected.length===2){
  if(injectionOutputBackupGroup.some(name=>!allowed.includes(name)))invalid('بازیابی رسید تزریق باید آمار، بچ، عملیات، حواله‌ها، موجودی و گردش همان نسخه را شامل شود.');
  const missing=injectionOutputBackupTables.filter(t=>!Object.hasOwn(target?.data||{},t));
  if(missing.length){
   if(missing.length!==2||!Array.isArray(target?.tables)||live.injection_output_receipts.length||live.injection_output_handoffs.length||(target?.data?.inventory_items||[]).some(i=>i.item_category==='injection_output'||String(i.id).startsWith('INJOUT-')))invalid('دفتر رسید تولید تزریق در پشتیبان موجود نیست؛ حذف یا حدس زدن سابقه مجاز نیست.');
   target={...target,tables:[...target.tables,...injectionOutputBackupTables],data:{...target.data,...Object.fromEntries(injectionOutputBackupTables.map(t=>[t,[]]))}};
  }
  for(const name of injectionOutputBackupTables){
   if(!Array.isArray(target?.data?.[name])||!Array.isArray(current?.data?.[name]))invalid('دفتر رسید و انتقال تزریق در پشتیبان معتبر نیست.');
   for(const row of current.data[name])if(!same([row],target.data[name].filter(r=>r.workflow_record_id===row.workflow_record_id)))invalid('سابقهٔ رسید یا انتقال تزریق قابل حذف یا بازنویسی در بازیابی JSON نیست.');
  }
 }else if(live.injection_output_receipts.length){
  const receipts=live.injection_output_receipts,wfIds=new Set(receipts.map(r=>r.workflow_record_id)),itemIds=new Set(receipts.map(r=>r.inventory_item_id));
  const q=live.quality_releases.filter(q=>wfIds.has(q.source_record_id)),qIds=new Set(q.map(q=>q.id)),references=new Set([...wfIds,...q.map(q=>q.release_no)]),transferIds=new Set(live.injection_output_handoffs.map(h=>h.transfer_id)),warehouseIds=new Set([...receipts.map(r=>r.warehouse_id),...q.map(q=>q.target_warehouse_id)]),catalogIds=new Set(receipts.map(r=>r.catalog_item_id));
  for(const m of live.inventory_movements)if(references.has(m.reference_no))itemIds.add(m.item_id);
  const selectors={workflow_records:r=>wfIds.has(r.id),quality_releases:r=>wfIds.has(r.source_record_id)||qIds.has(r.id),inventory_items:r=>itemIds.has(r.id),inventory_movements:r=>itemIds.has(r.item_id)||references.has(r.reference_no),warehouse_transfers:r=>transferIds.has(r.id),warehouses:r=>warehouseIds.has(r.id),inventory_catalog:r=>catalogIds.has(r.id),component_processing_receipts:r=>qIds.has(r.release_id),component_processing_batches:r=>qIds.has(r.release_id),component_processing_events:r=>qIds.has(r.release_id)};
  for(const [name,select] of Object.entries(selectors))if(allowed.includes(name)&&Array.isArray(target?.data?.[name])&&!same(target.data[name].filter(select),live[name].filter(select)))invalid('بازیابی شواهد متصل به تزریق بدون دفتر رسید و انتقال همان نسخه مجاز نیست.');
 }
 const effective={...live,...Object.fromEntries(allowed.filter(n=>Array.isArray(target?.data?.[n])).map(n=>[n,target.data[n]]))};
 validateInjectionOutputSnapshot(effective,invalid,live);return target;
}
