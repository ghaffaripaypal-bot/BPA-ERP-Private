import {exactQuantityDifference,exactQuantitySum,compareExactQuantity} from './purchase-receipts.mjs';
export const assemblyModuleImmutableKeys={assembly_module_revisions:'id',assembly_module_receipts:'id',assembly_module_output_links:'item_id',assembly_module_reuse_claims:'id',assembly_module_trace_identities:'id',assembly_module_trace_pairs:'pair_code',assembly_module_trace_uses:'id',assembly_module_brand_marks:'record_id'};
export const assemblyModuleBackupTables=[...Object.keys(assemblyModuleImmutableKeys),'assembly_module_head','assembly_module_trace_bindings','assembly_module_trace_positions'];
const same=(a,b)=>JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort());
const signed=m=>m.quantity<0||['out','count_adjustment_out','production_consume','ledger_baseline_out'].includes(m.movement_type)?-Math.abs(m.quantity):m.quantity;
const dictionary=(rows,key='id')=>new Map(rows.map(r=>[r[key],r]));
const physicalTables=['inventory_items','inventory_movements','module_records'];
const rowObject=r=>r&&typeof r==='object'&&!Array.isArray(r);
const validRows=(data,t,invalid)=>{if(!Array.isArray(data?.[t])||data[t].some(r=>!rowObject(r)))invalid('دفتر ماژول در پشتیبان معتبر نیست.');};
const parse=(value,invalid)=>{try{return JSON.parse(value);}catch{invalid('رسید یا تاریخچه ماژول قابل خواندن نیست.');}};

function validateLinkedState(data,current,invalid){
 const bad=()=>invalid('رسید، آمار، موجودی، گردش و مالکیت ردیابی ماژول در پشتیبان سازگار نیستند.');
 const items=dictionary(data.inventory_items),oldItems=dictionary(current.inventory_items),movements=dictionary(data.inventory_movements),records=dictionary(data.module_records),receipts=dictionary(data.assembly_module_receipts);
 const parsed=new Map(),latest=new Map(),linkedItems=new Set(),linkedRecords=new Set();
 const count=n=>Number.isSafeInteger(n)&&n>=0;
 for(const row of receipts.values()){
  const receipt=parse(row.receipt_json,bad),definition=parse(row.definition_json,bad);
  if(!rowObject(receipt)||!rowObject(definition)||!Array.isArray(receipt.allocations)||!Array.isArray(receipt.outputs)||[...receipt.allocations,...receipt.outputs].some(r=>!rowObject(r))||!count(receipt.totalCount)||!count(receipt.healthyCount)||!count(receipt.repairPendingCount)||receipt.totalCount!==receipt.healthyCount+receipt.repairPendingCount||receipt.recordId!==row.record_id||!Number.isSafeInteger(row.revision_no)||row.revision_no<1||!records.has(row.record_id))bad();
  parsed.set(row.id,{...row,receipt,definition});linkedRecords.add(row.record_id);
  if(!latest.has(row.record_id)||row.revision_no>latest.get(row.record_id).revision_no)latest.set(row.record_id,{...row,receipt,definition});
  for(const a of receipt.allocations){
   const item=items.get(a.itemId),m=movements.get(a.movementId);linkedItems.add(a.itemId);
   if(!item||!m||!count(a.quantity)||a.quantity<=0||m.item_id!==a.itemId||m.reference_no!==row.record_id||m.movement_type!=='production_consume'||m.quantity!==-a.quantity||m.warehouse_id!==a.warehouseId||m.item_name!==a.itemName||m.unit!==a.unit||(m.lot_number||'')!==a.lot||item.warehouse_id!==a.warehouseId||item.item_name!==a.itemName||item.unit!==a.unit||(item.catalog_item_id||'')!==a.catalogItemId||(item.lot_number||'')!==a.lot)bad();
  }
  for(const o of receipt.outputs){
   const item=items.get(o.itemId),link=data.assembly_module_output_links.find(l=>l.item_id===o.itemId);linkedItems.add(o.itemId);
   const credits=data.inventory_movements.filter(m=>m.item_id===o.itemId&&m.reference_no===row.record_id&&m.movement_type==='production_output');
   if(!item||!count(o.quantity)||o.quantity<=0||item.warehouse_id!==o.warehouseId||item.item_name!==o.name||item.unit!==o.unit||!link||link.receipt_id!==row.id||link.family!==definition.family||link.module_id!==definition.id||link.output_name!==o.name||link.disposition!==o.disposition||credits.length!==1||credits[0].quantity!==o.quantity||credits[0].warehouse_id!==o.warehouseId||credits[0].unit!==o.unit||credits[0].item_name!==o.name)bad();
  }
 }
 for(const {receipt,definition,record_id} of latest.values()){
  const record=records.get(record_id);
  if(record.product_name!==receipt.productName||record.module_name!==(definition.displayName||definition.name)||record.total_count!==receipt.totalCount||record.healthy_count!==receipt.healthyCount||record.repair_pending_count!==receipt.repairPendingCount)bad();
 }
 for(const link of data.assembly_module_output_links)if(!parsed.get(link.receipt_id)?.receipt.outputs.some(o=>o.itemId===link.item_id))bad();
 const identities=dictionary(data.assembly_module_trace_identities),pairs=dictionary(data.assembly_module_trace_pairs,'pair_code');
 for(const i of identities.values()){linkedItems.add(i.root_item_id);linkedRecords.add(i.created_record_id);if(!items.has(i.root_item_id)||!records.has(i.created_record_id)||!['holder','anvil'].includes(i.role))bad();}
 for(const p of pairs.values()){
  linkedItems.add(p.holder_source_item_id);linkedItems.add(p.anvil_source_item_id);linkedRecords.add(p.record_id);
  if(identities.get(p.holder_identity_id)?.role!=='holder'||identities.get(p.anvil_identity_id)?.role!=='anvil'||!items.has(p.holder_source_item_id)||!items.has(p.anvil_source_item_id)||!records.has(p.record_id))bad();
 }
 for(const u of data.assembly_module_trace_uses){linkedRecords.add(u.record_id);if(!records.has(u.record_id)||!pairs.has(u.pair_code)||u.receipt_id&&!receipts.has(u.receipt_id))bad();}
 for(const b of data.assembly_module_brand_marks){linkedRecords.add(b.record_id);if(records.get(b.record_id)?.total_count!==b.quantity)bad();}
 for(const c of data.assembly_module_reuse_claims){const m=movements.get(c.movement_id);linkedItems.add(c.item_id);if(!m||m.item_id!==c.item_id||m.quantity!==-c.quantity||m.reference_no!==c.record_id||!receipts.has(c.source_receipt_id)||!receipts.has(c.execution_receipt_id)||!records.has(c.record_id))bad();}
 // Preserve every retained ledger row on a linked item and its exact legacy
 // opening difference. Unrelated stock rows remain ordinary restore data.
 for(const m of current.inventory_movements)if(linkedItems.has(m.item_id)&&(!movements.has(m.id)||!same(m,movements.get(m.id))))bad();
 for(const id of linkedItems){
  const item=items.get(id),previous=oldItems.get(id);if(!item||!Number.isFinite(item.current_qty)||item.current_qty<0)bad();
  if(previous&&['warehouse_id','item_name','unit','lot_number','catalog_item_id'].some(k=>item[k]!==previous[k]))bad();
  const ledger=data.inventory_movements.filter(m=>m.item_id===id),oldLedger=current.inventory_movements.filter(m=>m.item_id===id);
  if([...ledger,...oldLedger].some(m=>!Number.isFinite(m.quantity)))bad();
  // A retained item has an authoritative opening difference. A new module
  // output has a proven zero opening, but legacy raw stock restored into an
  // empty database may legitimately predate its first recorded movement.
  const opening=previous?exactQuantityDifference(previous.current_qty,exactQuantitySum(oldLedger.map(signed))):data.assembly_module_output_links.some(o=>o.item_id===id)?'0':null;
  if(opening!==null&&compareExactQuantity(opening,exactQuantityDifference(item.current_qty,exactQuantitySum(ledger.map(signed))))!==0)bad();
 }
 // Mutable bindings must be the result of newly appended pairing history.
 const bindings=new Map(current.assembly_module_trace_bindings.map(b=>[b.identity_id,b.pair_code]));
 const oldPairs=dictionary(current.assembly_module_trace_pairs,'pair_code');
 const pairingGroups=new Map(),known=new Set(oldPairs.keys());
 for(const p of data.assembly_module_trace_pairs.filter(p=>!oldPairs.has(p.pair_code))){
  const replaced=parse(p.replaced_pairs_json,bad);if(!Array.isArray(replaced)||new Set(replaced).size!==replaced.length||replaced.some(id=>!pairs.has(id))||current.assembly_module_trace_pairs.some(old=>old.record_id===p.record_id))bad();
  const group=pairingGroups.get(p.record_id)||{recordId:p.record_id,replaced:[...replaced].sort(),rows:[]};
  if(JSON.stringify(group.replaced)!==JSON.stringify([...replaced].sort()))bad();group.rows.push(p);pairingGroups.set(p.record_id,group);
 }
 let pending=[...pairingGroups.values()];
 while(pending.length){let progressed=false;for(const group of [...pending]){
  const {rows,replaced,recordId}=group;if(replaced.some(id=>!known.has(id)))continue;
  const marks=data.assembly_module_trace_uses.filter(u=>u.record_id===recordId&&u.event==='mark'),ids=rows.flatMap(p=>[p.holder_identity_id,p.anvil_identity_id]);
  if(new Set(ids).size!==ids.length||marks.length!==records.get(recordId)?.total_count||new Set(marks.map(u=>u.pair_code)).size!==marks.length||rows.some(p=>!marks.some(u=>u.pair_code===p.pair_code)))bad();
  const conflict=[...new Set(ids.map(id=>bindings.get(id)).filter(Boolean))];if(conflict.length!==replaced.length||conflict.some(id=>!replaced.includes(id)))bad();
  // One marking may retain some existing pairs while replacing others. Its
  // complete mark history must still describe the same atomic input selection.
  for(const mark of marks.filter(u=>!rows.some(p=>p.pair_code===u.pair_code))){const p=pairs.get(mark.pair_code);if(!known.has(mark.pair_code)||replaced.includes(mark.pair_code)||bindings.get(p.holder_identity_id)!==p.pair_code||bindings.get(p.anvil_identity_id)!==p.pair_code||ids.includes(p.holder_identity_id)||ids.includes(p.anvil_identity_id))bad();}
  for(const [id,pair] of bindings)if(replaced.includes(pair))bindings.delete(id);
  for(const p of rows){bindings.set(p.holder_identity_id,p.pair_code);bindings.set(p.anvil_identity_id,p.pair_code);known.add(p.pair_code);}
  pending=pending.filter(x=>x!==group);progressed=true;
 }if(!progressed)bad();}
 if(data.assembly_module_trace_bindings.length!==bindings.size||data.assembly_module_trace_bindings.some(b=>bindings.get(b.identity_id)!==b.pair_code||![pairs.get(b.pair_code)?.holder_identity_id,pairs.get(b.pair_code)?.anvil_identity_id].includes(b.identity_id)))bad();
 // Replay new custody moves from retained positions, never infer ownership from
 // an arbitrary existing item or from a count of movements alone.
 const positions=new Map(current.assembly_module_trace_positions.map(p=>[p.identity_id,{...p}])),oldIdentityIds=new Set(current.assembly_module_trace_identities.map(i=>i.id)),changed=new Set();
 for(const i of identities.values())if(!oldIdentityIds.has(i.id)){positions.set(i.id,{identity_id:i.id,item_id:i.root_item_id,receipt_id:''});changed.add(i.id);}
 const oldReceipts=new Set(current.assembly_module_receipts.map(r=>r.id));
 pending=[...parsed.values()].filter(r=>!oldReceipts.has(r.id));
 while(pending.length){let progressed=false;for(const r of [...pending]){
  let moves=r.receipt.tracePositionMoves||[],cancelled=r.receipt.status==='cancelled';if(!Array.isArray(moves)||moves.some(m=>!rowObject(m)))bad();
  if(cancelled){const original=parsed.get(r.receipt.cancelledReceiptId);if(!original||original.record_id!==r.record_id)bad();moves=original.receipt.tracePositionMoves||[];}
  if(moves.some(m=>{const p=positions.get(m.identityId);return !p||p.item_id!==(cancelled?m.toItemId:m.fromItemId)||p.receipt_id!==(cancelled?r.receipt.cancelledReceiptId:m.fromReceiptId);}))continue;
  const refreshes=r.receipt.traceSourceRefreshes||[],allocations=cancelled?r.receipt.compensationAllocations||[]:r.receipt.allocations,refreshCounts=new Map();
  if(!Array.isArray(refreshes)||refreshes.some(f=>!rowObject(f)||!count(f.previousMovementCount)||!Array.isArray(f.identityIds)||new Set(f.identityIds).size!==f.identityIds.length||!Array.isArray(f.movementIds)||!f.movementIds.length||new Set(f.movementIds).size!==f.movementIds.length)||new Set(refreshes.map(f=>f.itemId)).size!==refreshes.length||!Array.isArray(allocations)||allocations.some(a=>!rowObject(a)))bad();
  if(cancelled&&refreshes.length){const tuple=a=>JSON.stringify([a.itemId,a.quantity,a.warehouseId,a.itemName,a.unit]),original=parsed.get(r.receipt.cancelledReceiptId).receipt.allocations;if(JSON.stringify(allocations.map(tuple).sort())!==JSON.stringify(original.map(tuple).sort()))bad();}
  // A later partial execution can have the same from-item as an earlier one;
  // its recorded source count makes the replay order unambiguous.
  if(refreshes.some(f=>[...positions.values()].filter(p=>p.item_id===f.itemId).some(p=>p.movement_count!==undefined&&p.movement_count!==f.previousMovementCount)))continue;
  for(const f of refreshes){
   const sourcePositions=[...positions.values()].filter(p=>p.item_id===f.itemId),owned=allocations.filter(a=>a.itemId===f.itemId);
   if(sourcePositions.length!==f.identityIds.length||sourcePositions.some(p=>!f.identityIds.includes(p.identity_id))||owned.length!==f.movementIds.length||owned.some(a=>!f.movementIds.includes(a.movementId)))bad();
   for(const a of owned){const m=movements.get(a.movementId);if(!m||m.item_id!==f.itemId||m.reference_no!==r.record_id||m.warehouse_id!==a.warehouseId||m.item_name!==a.itemName||m.unit!==a.unit||m.quantity!==(cancelled?a.quantity:-a.quantity)||m.movement_type!==(cancelled?'adjust':'production_consume'))bad();}
   refreshCounts.set(f.itemId,f.previousMovementCount+f.movementIds.length);
  }
  for(const m of moves){const evidence=cancelled?parsed.get(r.receipt.cancelledReceiptId).receipt:r.receipt,pair=pairs.get(m.pairId);if(!pair||![pair.holder_identity_id,pair.anvil_identity_id].includes(m.identityId)||!evidence.allocations.some(a=>a.itemId===m.fromItemId)||!evidence.outputs.some(o=>o.itemId===m.toItemId)||!identities.has(m.identityId)||!data.assembly_module_trace_uses.some(u=>u.pair_code===m.pairId&&u.receipt_id===(cancelled?r.receipt.cancelledReceiptId:r.id)&&u.event===(cancelled?'release':'use')))bad();positions.set(m.identityId,{identity_id:m.identityId,item_id:cancelled?m.fromItemId:m.toItemId,receipt_id:cancelled?m.fromReceiptId:r.id,...(refreshes.length?{movement_count:cancelled?refreshCounts.get(m.fromItemId):1}:{})});changed.add(m.identityId);}
  // Only the explicitly fenced identities left on this source inherit its
  // owned debit/refund count. An external movement cannot refresh custody.
  for(const f of refreshes)for(const id of f.identityIds){const p=positions.get(id);if(p?.item_id===f.itemId){p.movement_count=refreshCounts.get(f.itemId);changed.add(id);}}
  pending=pending.filter(x=>x!==r);progressed=true;
 }if(!progressed)bad();}
 if(data.assembly_module_trace_positions.length!==positions.size)bad();
 for(const p of data.assembly_module_trace_positions){const expected=positions.get(p.identity_id);if(!expected||!items.has(p.item_id)||p.item_id!==expected.item_id||p.receipt_id!==expected.receipt_id||!count(p.movement_count))bad();if(expected.movement_count!==undefined){if(p.movement_count!==expected.movement_count)bad();}else if(changed.has(p.identity_id)&&p.movement_count!==data.inventory_movements.filter(m=>m.item_id===p.item_id).length)bad();}
}

/** Old backups may acquire empty additive tables, never erase existing history. */
export async function prepareAssemblyModuleBackup(db,target,current,allowed,invalid){
 const selected=assemblyModuleBackupTables.filter(t=>allowed.includes(t));
 if(!selected.length){
  if(!physicalTables.some(t=>allowed.includes(t)))return target;
  const installed=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assembly_module_receipts'").first();if(!installed)return target;
  const live={};for(const t of assemblyModuleBackupTables)live[t]=(await db.prepare(`SELECT * FROM ${t}`).all()).results;
  const itemIds=new Set(live.assembly_module_trace_identities.map(i=>i.root_item_id)),recordIds=new Set([...live.assembly_module_brand_marks.map(b=>b.record_id),...live.assembly_module_trace_identities.map(i=>i.created_record_id),...live.assembly_module_trace_pairs.map(p=>p.record_id),...live.assembly_module_trace_uses.map(u=>u.record_id)]);
  for(const row of live.assembly_module_receipts){const r=parse(row.receipt_json,invalid);recordIds.add(row.record_id);for(const a of [...r.allocations,...r.outputs])itemIds.add(a.itemId);}
  for(const p of live.assembly_module_trace_positions)itemIds.add(p.item_id);
  for(const t of physicalTables.filter(t=>allowed.includes(t))){validRows(target?.data,t,invalid);validRows(current?.data,t,invalid);const select=t==='module_records'?r=>recordIds.has(r.id):t==='inventory_items'?r=>itemIds.has(r.id):r=>itemIds.has(r.item_id)||recordIds.has(r.reference_no);const a=target.data[t].filter(select),b=current.data[t].filter(select);if(a.length!==b.length||b.some(r=>!a.some(x=>same(x,r))))invalid('بازیابی شواهد مرتبط باید دفتر رسید و ردیابی ماژول همان نسخه را نیز شامل شود.');}
  return target;
 }
 if(selected.length!==assemblyModuleBackupTables.length)invalid('بازیابی ماژول باید همه دفترهای تعریف، رسید و ردیابی همان نسخه را داشته باشد.');
 if(!target?.data||!Array.isArray(target.tables))return target;
 for(const t of selected)validRows(current?.data,t,invalid);
 const absent=selected.filter(t=>!Object.hasOwn(target.data,t));
 if(absent.length){if(absent.length!==selected.length||selected.some(t=>current.data[t].length))invalid('پشتیبان قدیمی فاقد دفتر ماژول است؛ رسید و ردیابی موجود حذف نمی‌شود.');target={...target,tables:[...target.tables,...absent],data:{...target.data,...Object.fromEntries(absent.map(t=>[t,[]]))}};}
 for(const t of selected)validRows(target.data,t,invalid);
 for(const [table,key] of Object.entries(assemblyModuleImmutableKeys))for(const row of current.data[table]){const retained=target.data[table].filter(r=>r[key]===row[key]);if(retained.length!==1||!same(retained[0],row))invalid('رسید، هویت خروجی یا تاریخچه تعریف ماژول قابل حذف یا بازنویسی نیست.');}
 const revisions=new Set(target.data.assembly_module_revisions.map(r=>r.id));if(target.data.assembly_module_head.some(r=>!revisions.has(r.revision_id)))invalid('مرجع تعریف ماژول در پشتیبان ناقص است.');
 const touched=['assembly_module_receipts','assembly_module_trace_identities','assembly_module_trace_pairs','assembly_module_trace_uses','assembly_module_brand_marks'].some(t=>target.data[t].length||current.data[t].length);
 if(touched){if(!physicalTables.every(t=>allowed.includes(t)))invalid('بازیابی رسید ماژول باید موجودی، گردش و ثبت ماژول همان نسخه را نیز شامل شود.');for(const t of physicalTables){validRows(target.data,t,invalid);validRows(current.data,t,invalid);}validateLinkedState(target.data,current.data,invalid);}
 return target;
}
