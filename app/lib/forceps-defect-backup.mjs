const group=['record_operation_details','module_records','inventory_items','inventory_movements'];
const same=(a,b)=>JSON.stringify(Object.keys(a).sort().map(k=>[k,a[k]]))===JSON.stringify(Object.keys(b).sort().map(k=>[k,b[k]]));
const signed=m=>{const n=Number(m.quantity);return n<0||['out','count_adjustment_out','production_consume','ledger_baseline_out'].includes(m.movement_type)?-Math.abs(n):n;};
function receipts(data,invalid){
 const result=[];
 for(const detail of data.record_operation_details){
  let parsed;try{parsed=JSON.parse(detail.details_json);}catch{continue;}
  if(!parsed?.forcepsDefect)continue;
  const r=parsed.forcepsDefect,record=data.module_records.find(m=>m.id===detail.record_id),item=data.inventory_items.find(i=>i.id===r.itemId),movement=data.inventory_movements.find(m=>m.id===r.movementId);
  if(detail.record_type!=='module'||!Number.isSafeInteger(r.count)||r.count<=0||!['PA-BF-18','PA-BF-23'].includes(r.productCode)||!record||record.module_name!=='کنترل کیفیت'||Number(record.healthy_count)+Number(record.repair_pending_count||0)+r.count!==Number(record.total_count)||!item||item.warehouse_id!==r.warehouseId||item.catalog_item_id!==r.catalogId||item.unit!=='عدد'||(item.lot_number||'')!==(r.lot||'')||!movement||movement.reference_no!==record.id||movement.item_id!==item.id||movement.warehouse_id!==r.warehouseId||movement.unit!=='عدد'||movement.movement_type!=='production_consume'||Number(movement.quantity)!==-r.count||(movement.lot_number||'')!==(r.lot||''))invalid('رسید فورسپس معیوب با سند، موجودی یا گردش همان پشتیبان تطابق ندارد.');
  if(result.some(x=>x.receipt.movementId===r.movementId))invalid('گردش ضایعات فورسپس در چند رسید تکرار شده است.');
  result.push({detail,record,item,movement,receipt:r});
 }
 return result;
}
/** A receipt, its module record and stock ledger are one restore boundary. */
export async function prepareForcepsDefectBackup(db,target,current,allowed,invalid){
 if(!group.some(t=>allowed.includes(t)))return target;
 const installed=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='record_operation_details'").first();
 if(!installed)return target;
 const selected=group.filter(t=>allowed.includes(t));
 if(selected.length!==group.length){
  const live=(await db.prepare("SELECT details_json FROM record_operation_details WHERE record_type='module'").all()).results;
  const has=rows=>rows.some(row=>{try{return Boolean(JSON.parse(row.details_json||'{}').forcepsDefect);}catch{return false;}});
  if(has(live)||has(target?.data?.record_operation_details||[]))invalid('بازیابی سند فورسپس معیوب باید رسید، ثبت ماژول، موجودی و گردش همان نسخه را با هم شامل شود.');
  return target;
 }
 if(!target?.data||!current?.data)return target;
 for(const t of group)if(!Array.isArray(target.data[t])||!Array.isArray(current.data[t]))invalid('جدول‌های لازم برای بازیابی رسید فورسپس کامل نیستند.');
 const old=receipts(current.data,invalid),next=receipts(target.data,invalid);
 for(const prior of old){
  const found=next.find(x=>x.detail.record_id===prior.detail.record_id);
  if(!found||!same(found.detail,prior.detail)||!same(found.record,prior.record)||!same(found.movement,prior.movement))invalid('رسید فورسپس و سند و گردش آن قابل حذف یا بازنویسی نیستند.');
 }
 for(const id of new Set(old.map(x=>x.item.id))){
  const previous=current.data.inventory_items.find(i=>i.id===id),item=target.data.inventory_items.find(i=>i.id===id);
  if(!item||['warehouse_id','catalog_item_id','item_name','unit','lot_number'].some(k=>item[k]!==previous[k]))invalid('هویت موجودی متصل به رسید فورسپس قابل تغییر نیست.');
  const before=current.data.inventory_movements.filter(m=>m.item_id===id),after=target.data.inventory_movements.filter(m=>m.item_id===id);
  for(const m of before)if(!after.some(x=>x.id===m.id&&same(x,m)))invalid('گردش مرتبط با رسید فورسپس قابل حذف یا بازنویسی نیست.');
  const added=after.filter(m=>!before.some(x=>x.id===m.id));
  const delta=added.reduce((n,m)=>n+signed(m),0);
  if(!Number.isFinite(delta)||Math.abs(Number(item.current_qty)-Number(previous.current_qty)-delta)>1e-7)invalid('مانده موجودی فورسپس با گردش‌های تازه در پشتیبان سازگار نیست.');
 }
 return target;
}
