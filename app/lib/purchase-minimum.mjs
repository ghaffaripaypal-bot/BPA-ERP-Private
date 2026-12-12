import {purchaseReceiptState,exactQuantitySum,exactQuantityDifference,compareExactQuantity} from './purchase-receipts.mjs';
import {isMoldedCatalogItem} from './injection-mold-catalog.mjs';
import {OperationError} from './operation-state.mjs';
import {purchasedQuantity} from './purchase-actual-quantities.mjs';
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const fail=message=>{throw new OperationError(message,409)};

// Cancelled is an archive state, not evidence that a receipt was reversed.
// Recheck contradictory claims in the same snapshots that authorize new purchases.
const cancelledConflict=(claims,coverage)=>`p.status='cancelled' AND (
 ${claims?'EXISTS(SELECT 1 FROM purchase_shortage_claims c WHERE c.request_id=p.id AND c.active=1) OR ':''}
 ${coverage?"EXISTS(SELECT 1 FROM purchase_shortage_coverage q WHERE q.request_id=p.id AND q.received_quantity_text<>'0') OR ":''}
 EXISTS(SELECT 1 FROM purchase_receipts h WHERE h.request_id=p.id)
 OR EXISTS(SELECT 1 FROM purchase_receipt_lines r WHERE r.request_id=p.id)
 OR EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(p.items) THEN p.items ELSE '[]' END) j
  WHERE j.type='object' AND json_type(j.value,'$.actualPurchaseVersion') IS NOT NULL))`;
export const cancelledPurchaseConflictSql=cancelledConflict(true,false);
const cancelledConflicts=(claims,coverage)=>`'cancelledConflicts',json((SELECT json_group_array(p.id) FROM purchase_requests p WHERE ${cancelledConflict(claims,coverage)})),
 'cancelledClaims',json(${claims?`(SELECT json_group_array(json_object('requestId',c.request_id,'catalogItemId',c.catalog_item_id))
 FROM purchase_shortage_claims c JOIN purchase_requests p ON p.id=c.request_id WHERE p.status='cancelled')`:"'[]'"})`;

/** Only explicit catalog identity is used. Text-only history stays unresolved. */
export function minimumOpenCoverage(snapshot,group,excludeRequest='',minimumOnly=false,includeCustody=true){
 let covered='0';
 for(const request of snapshot.purchases){
  if(request.id===excludeRequest||request.status==='rejected')continue;
  const cancelled=request.status==='cancelled';
  if(cancelled&&!snapshot.cancelledConflicts?.includes(request.id)
    &&!snapshot.receipts?.some(r=>r.request_id===request.id)&&!snapshot.receiptLines?.some(r=>r.request_id===request.id))continue;
  if(cancelled&&snapshot.cancelledClaims?.some(c=>c.requestId===request.id&&c.catalogItemId===group.catalogItemId))
   return {known:false,reason:'تخصیص یا رسید درخواست لغوشده نیاز به بررسی دارد.'};
  if(request.status==='received'&&!(snapshot.custody||[]).some(c=>snapshot.receiptLines.some(line=>line.id===c.receipt_line_id&&line.request_id===request.id))&&includeCustody)continue;
  let items;try{items=JSON.parse(request.items);if(!Array.isArray(items))throw Error();}catch{return {known:false,reason:'اقلام درخواست قدیمی قابل خواندن نیست؛ بررسی شناسه لازم است.'};}
  for(const item of items){
   if(cancelled&&!item)continue;
   if(minimumOnly&&!item.minimumSource)continue;
   if((item.warehouseId||request.warehouse_id)!==group.warehouseId)continue;
   if(!item.catalogItemId&&item.itemName?.trim()===group.itemName.trim())return {known:false,reason:'درخواست قدیمی هم‌نام فاقد شناسه است؛ تطبیق خودکار انجام نشد.'};
   if(item.catalogItemId!==group.catalogItemId)continue;
   if(cancelled)return {known:false,reason:'درخواست لغوشده با سابقهٔ خرید، تخصیص یا رسید سازگار نیست.'};
   if(item.unit!==group.unit||!valid(Number(item.quantity))||Number(item.quantity)<=0)return {known:false,reason:'واحد یا مقدار پوشش خرید روشن نیست.'};
   let remaining=String(purchasedQuantity(item));
   if(['purchased','partially_received','received'].includes(request.status)){
    try{
     const state=purchaseReceiptState(request,snapshot.receipts.filter(r=>r.request_id===request.id),snapshot.receiptLines.filter(r=>r.request_id===request.id));
     const index=items.indexOf(item),line=state.lines.find(r=>r.lineId===(item.lineId||`legacy:${index}`));
     if(!line)return {known:false,reason:'ماندهٔ رسید خرید قدیمی نامشخص است.'};
     remaining=line.remainingQuantityText;
     if(includeCustody)for(const receipt of snapshot.receiptLines.filter(r=>r.request_id===request.id&&r.request_line_id===line.lineId)){
      const custody=(snapshot.custody||[]).find(c=>c.receipt_line_id===receipt.id);
      if(!custody)continue;
      if(custody.target_warehouse_id!==group.warehouseId)return {known:false,reason:'مقصد تحویل کلین‌روم با مرجع خرید ناسازگار است.'};
      const handoffs=(snapshot.handoffs||[]).filter(h=>h.receipt_line_id===receipt.id);
      const counted=exactQuantitySum((snapshot.counts||[]).filter(c=>handoffs.some(h=>h.transfer_id===c.transfer_id)).map(c=>c.quantity_text));
      if(compareExactQuantity(counted,receipt.quantity_text)>0)return {known:false,reason:'شمارش کلین‌روم از مقدار رسید بیشتر است.'};
      remaining=exactQuantitySum([remaining,exactQuantityDifference(receipt.quantity_text,counted)]);
     }
    }catch{return {known:false,reason:'دفتر رسید خرید با اصل درخواست سازگار نیست.'};}
   }
   covered=exactQuantitySum([covered,remaining]);
  }
 }
 return {known:true,quantity:covered};
}

export function projectMinimumPurchases(snapshot,warehouseIds=null,excludeRequest=''){
 const rows=[];
 const warehouseById=new Map(snapshot.warehouses.map(w=>[w.id,w]));
 const relocated=(snapshot.receiptLines||[]).filter(r=>{const original=warehouseById.get(r.warehouse_id);return (!original||!original.is_active||original.code==='WH-FP')&&(snapshot.transfers||[]).some(t=>t.item_id===r.inventory_item_id&&t.status==='received'&&warehouseById.get(t.target_warehouse_id)?.code!=='WH-FP')});
 for(const master of snapshot.catalog){
  if(!master.is_active||!master.code?.trim()||!master.base_unit?.trim())continue;
  for(const warehouse of snapshot.warehouses.filter(w=>w.is_active&&(!warehouseIds||warehouseIds.includes(w.id)))){
   const stock=snapshot.items.filter(i=>i.warehouse_id===warehouse.id&&i.catalog_item_id===master.id);
   if(!stock.length)continue;
   const minimum=Math.max(...stock.map(i=>i.min_qty));if(!(minimum>0))continue;
   const row={catalogItemId:master.id,itemCode:master.code,itemName:master.name,unit:master.base_unit,warehouseId:warehouse.id,warehouseName:warehouse.name||warehouse.id,minimumQuantity:minimum,known:true,eligible:true,reason:'',quantity:0,availableQuantity:0,openPurchaseQuantity:0};
   const unknown=reason=>{row.known=false;row.eligible=false;row.reason=reason;rows.push(row)};
   if(relocated.some(r=>r.catalog_item_id===master.id&&(!r.unit||r.unit===master.base_unit))){unknown('ردیابی انتقال رسید خرید نامشخص است؛ پیش از پیشنهاد خرید بررسی شود.');continue;}
   if(stock.some(i=>i.unit!==master.base_unit||!valid(i.current_qty)||!valid(i.min_qty))){unknown('واحد یا مقدار موجودی/حداقل با مرجع سازگار نیست.');continue;}
   if(snapshot.items.some(i=>i.warehouse_id===warehouse.id&&!i.catalog_item_id&&i.item_name===master.name)){unknown('موجودی قدیمی هم‌نام فاقد شناسه است؛ بررسی مرجع لازم است.');continue;}
   const holds=snapshot.reservations.filter(r=>r.warehouse_id===warehouse.id&&r.status==='active'&&(r.catalog_item_id===master.id||!r.catalog_item_id&&r.item_name===master.name));
   if(holds.some(r=>!r.catalog_item_id||!valid(r.quantity)||!valid(r.fulfilled_qty)||snapshot.allocations.some(a=>a.reservation_id===r.id&&(a.unit!==master.base_unit||!stock.some(i=>i.id===a.item_id))))){unknown('شناسه یا واحد رزرو روشن نیست؛ کسری حدس زده نشد.');continue;}
   const onHand=exactQuantitySum(stock.map(i=>i.current_qty)),reserved=exactQuantitySum(holds.map(r=>Math.max(0,r.quantity-r.fulfilled_qty)));
   const free=compareExactQuantity(onHand,reserved)>0?exactQuantityDifference(onHand,reserved):'0';
   row.availableQuantity=Number(free);
   const coverage=minimumOpenCoverage(snapshot,row,excludeRequest);
   if(!coverage.known){unknown(coverage.reason);continue;}
   row.openPurchaseQuantity=Number(coverage.quantity);
   const shortage=exactQuantityDifference(minimum,exactQuantitySum([free,coverage.quantity]));
   row.quantity=compareExactQuantity(shortage,0)>0?Number(shortage):0;
   if(!Number.isFinite(row.quantity)||!Number.isFinite(row.availableQuantity)||!Number.isFinite(row.openPurchaseQuantity)){unknown('جمع مقدار از محدودهٔ معتبر خارج است.');continue;}
   if(isMoldedCatalogItem(master)){row.eligible=false;row.reason='این قطعه مسیر قالب مرجع دارد؛ از پیشنهاد تزریق استفاده کنید.';}
   if(!row.quantity){row.eligible=false;row.reason='کسری پس از کسر پوشش خرید باز ندارد.';}
   rows.push(row);
  }
 }
 return rows;
}

const columns={
 warehouses:['id','code','name','is_active','keeper_user_id'],
 inventory_catalog:['id','code','name','base_unit','is_active'],
 inventory_items:['id','warehouse_id','catalog_item_id','item_name','unit','current_qty','min_qty'],
 stock_reservations:['id','warehouse_id','catalog_item_id','item_name','quantity','fulfilled_qty','status'],
 production_stock_allocations:['reservation_id','item_id','unit'],
 purchase_requests:['id','status','warehouse_id','items','receipt_tracking_version'],
 purchase_receipts:['id','request_id','receipt_no','operation_key','received_by_user_id','received_by_name','received_at','movement_date'],
 purchase_receipt_lines:['id','receipt_id','request_id','request_line_id','catalog_item_id','item_code','item_name','unit','warehouse_id','supplier_name','lot_number','quantity','quantity_text','overage_quantity_text','inventory_item_id','movement_id'],
 warehouse_user_access:['warehouse_id','user_id','can_view'],
 purchase_cleanroom_custody:['receipt_line_id','source_warehouse_id','target_warehouse_id'],
 purchase_cleanroom_handoffs:['transfer_id','receipt_line_id'],
 purchase_cleanroom_counts:['id','transfer_id','quantity_text'],
 warehouse_transfers:['id','item_id','target_warehouse_id','status'],
};
const names=['warehouses','catalog','items','reservations','allocations','purchases','receipts','receiptLines','access','custody','handoffs','counts','transfers'];
const minimumQuery=(claims,coverage)=>`SELECT json_object(${cancelledConflicts(claims,coverage)},${Object.entries(columns).map(([table,fields],index)=>`'${names[index]}',json((SELECT json_group_array(json_object(${fields.map(f=>`'${f}',${f}`).join(',')})) FROM (SELECT * FROM ${table} ORDER BY rowid)))`).join(',')}) AS snapshot`;

export const minimumSnapshotSql=minimumQuery(true,true);
export async function readMinimumPurchases(db,warehouseIds=null,excludeRequest=''){
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('purchase_shortage_claims','purchase_shortage_coverage')").all();
 const installed=new Set(tables.results.map(t=>t.name));
 const snapshotSql=minimumQuery(installed.has('purchase_shortage_claims'),installed.has('purchase_shortage_coverage'));
 const {snapshot}=await db.prepare(snapshotSql).first();
 const basis=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(snapshot))),byte=>byte.toString(16).padStart(2,'0')).join('');
 return {snapshot,snapshotSql,basis,rows:projectMinimumPurchases(JSON.parse(snapshot),warehouseIds,excludeRequest).map(row=>({...row,minimumSource:{warehouseId:row.warehouseId,basis}}))};
}

// Minimum purchases have no invented work-order allocation. Their remaining
// commitment still participates in the factory-wide cap on production buys.
const minimumRequestIds=`SELECT p.id FROM purchase_requests p WHERE json_valid(p.items) AND EXISTS(SELECT 1 FROM json_each(p.items) i WHERE i.type='object' AND json_type(i.value,'$.minimumSource')='object')`;
const commitmentTables=['purchase_requests','purchase_receipts','purchase_receipt_lines'];
export const minimumCommitmentSnapshotSql=`SELECT json_object(${cancelledConflicts(false,false)},${commitmentTables.map((table,index)=>`'${['purchases','receipts','receiptLines'][index]}',json((SELECT json_group_array(json_object(${columns[table].map(f=>`'${f}',${f}`).join(',')})) FROM (SELECT * FROM ${table} WHERE ${index?'request_id':'id'} IN (${minimumRequestIds}) ORDER BY rowid)))`).join(',')}) AS snapshot`;
export async function minimumCommitmentState(db,catalogId,unit,excludeRequest=''){
 const {snapshot}=await db.prepare(minimumCommitmentSnapshotSql).first(),data=JSON.parse(snapshot);
 let pending='0';const warehouses=new Set(),receiptLines=[];
 for(const request of data.purchases){
  if(request.id===excludeRequest||request.status==='rejected')continue;
  for(const item of JSON.parse(request.items))if(item?.minimumSource&&item.catalogItemId===catalogId&&item.unit===unit){
   warehouses.add(item.warehouseId);
   receiptLines.push(...data.receiptLines.filter(row=>row.request_id===request.id&&row.request_line_id===item.lineId));
  }
 }
 for(const warehouseId of warehouses){
  const amount=minimumOpenCoverage(data,{catalogItemId:catalogId,itemName:'',unit,warehouseId},excludeRequest,true,false);
  if(!amount.known)fail(amount.reason);pending=exactQuantitySum([pending,amount.quantity]);
 }
 const guard=db.prepare(`SELECT CASE WHEN (${minimumCommitmentSnapshotSql.replace(/^SELECT /,'').replace(/ AS snapshot$/,'')})=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(snapshot);
 return {pending,receiptLines,guard,snapshotChanged:async()=>(await db.prepare(minimumCommitmentSnapshotSql).first()).snapshot!==snapshot};
}

/** Guard inside the existing document transaction; no inventory or historical updates. */
/** @param {any} db @param {{items:any[],previous?:any[],warehouseIds:string[]|null,requestId:string,canReadSupply:boolean}} options */
export async function minimumPurchaseStatements(db,{items,previous=[],warehouseIds,requestId,canReadSupply}){
 const selected=items.filter(item=>item.minimumSource),old=previous.filter(item=>item.minimumSource);
 for(const prior of old){const retained=items.find(item=>item.lineId===prior.lineId);if(retained&&(!retained.minimumSource||retained.catalogItemId!==prior.catalogItemId||retained.warehouseId!==prior.warehouseId))fail('منشأ حداقل موجودی قابل حذف یا تغییر هویت نیست.');}
 if(!selected.length)return [];
 if(!canReadSupply)throw new OperationError('مجوز مشاهدهٔ کسری مواد لازم است.',403);
 const state=await readMinimumPurchases(db,warehouseIds,requestId);
 for(const item of selected){
  const row=state.rows.find(row=>row.catalogItemId===item.catalogItemId&&row.unit===item.unit&&row.warehouseId===item.warehouseId);
  if(!row?.eligible||item.minimumSource?.warehouseId!==item.warehouseId||item.minimumSource?.basis!==state.basis||compareExactQuantity(item.quantity,row.quantity)>0)fail('کسری حداقل موجودی یا پوشش خرید باز تغییر کرده است؛ مبنا را تازه‌سازی و دوباره بررسی کنید.');
 }
 return [db.prepare(`SELECT CASE WHEN (${state.snapshotSql.replace(/^SELECT /,'').replace(/ AS snapshot$/,'')})=? THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(state.snapshot)];
}
