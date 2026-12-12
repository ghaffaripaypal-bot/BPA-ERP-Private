import {OperationError} from './operation-state.mjs';
import {compareExactQuantity,exactQuantitySum,fundedReceiptQuantity} from './purchase-receipts.mjs';
import {purchasedQuantity,purchasedOrderQuantity} from './purchase-actual-quantities.mjs';
const fail=()=>{throw new OperationError('پوشش مقداری خرید و دفتر رسید همان پشتیبان سازگار نیست.',409)};
const key=row=>JSON.stringify([row.request_id,row.line_id,row.order_id]);
export const purchaseCoverageLineKey=(requestId,lineId)=>JSON.stringify([requestId,lineId]);
/** A versioned actual operation may prove one pre-existing order without fabricating its missing historical sidecar. */
export function legacyActualCoverageScopes(data){
 const scopes=new Map(),rows=data.purchase_shortage_coverage||[],claims=data.purchase_shortage_claims||[],receipts=data.purchase_receipt_lines||[],evidence=data.purchase_shortage_receipt_coverage||[];
 for(const request of data.purchase_requests||[]){let items;try{items=JSON.parse(request.items)}catch{continue}if(!Array.isArray(items))continue;
  for(const item of items){if(item?.actualPurchaseVersion!==1||item.orderQuantities?.length||item.workOrderIds?.length!==1||rows.some(r=>r.request_id===request.id&&r.line_id===item.lineId))continue;
   purchasedQuantity(item);const matches=claims.filter(c=>c.request_id===request.id&&c.line_id===item.lineId),orderId=item.workOrderIds[0];
   if(matches.length!==1||matches[0].order_id!==orderId||!item.catalogItemId||matches[0].catalog_item_id!==item.catalogItemId||matches[0].unit!==item.unit)fail();
   const received=receipts.filter(r=>r.request_id===request.id&&r.request_line_id===item.lineId),entries=evidence.filter(e=>received.some(r=>r.id===e.receipt_line_id));
   for(const receipt of received){if(receipt.catalog_item_id!==item.catalogItemId||receipt.unit!==item.unit||compareExactQuantity(exactQuantitySum(entries.filter(e=>e.receipt_line_id===receipt.id).map(e=>e.quantity_text)),fundedReceiptQuantity(receipt))!==0)fail();}
   for(const entry of entries)if(typeof entry.quantity_text!=='string'||compareExactQuantity(entry.quantity_text,0)<0||![orderId,''].includes(entry.order_id)||entry.order_id===''&&!(item.purchasedUnallocatedQuantity>0))fail();
   const receivedQuantityText=exactQuantitySum(entries.filter(e=>e.order_id===orderId).map(e=>e.quantity_text)),unallocatedQuantityText=exactQuantitySum(entries.filter(e=>e.order_id==='').map(e=>e.quantity_text));
   if(compareExactQuantity(receivedQuantityText,purchasedOrderQuantity(item,orderId,item.quantity))>0||compareExactQuantity(unallocatedQuantityText,item.purchasedUnallocatedQuantity)>0)fail();
   scopes.set(purchaseCoverageLineKey(request.id,item.lineId),{item,claim:matches[0],receivedQuantityText,unallocatedQuantityText});
  }
 }
 return scopes;
}
/** Validate only evidence; never allocate legacy quantities or mutate physical inventory. */
export function validatePurchaseCoverageBackup(data){
 const rows=data.purchase_shortage_coverage||[],claims=data.purchase_shortage_claims||[],requests=data.purchase_requests||[],receipts=data.purchase_receipt_lines||[],evidence=data.purchase_shortage_receipt_coverage||[],seen=new Set();
 const legacyActual=legacyActualCoverageScopes(data);
 const evidenceKeys=new Set();
 for(const entry of evidence){const k=JSON.stringify([entry.receipt_line_id,entry.order_id]),receipt=receipts.find(r=>r.id===entry.receipt_line_id);if(evidenceKeys.has(k)||!receipt||typeof entry.quantity_text!=='string'||compareExactQuantity(entry.quantity_text,0)<0)fail();
  if(!rows.some(r=>r.request_id===receipt.request_id&&r.line_id===receipt.request_line_id&&r.order_id===entry.order_id)){
   const legacy=legacyActual.get(purchaseCoverageLineKey(receipt.request_id,receipt.request_line_id));
   if(legacy&&[legacy.claim.order_id,''].includes(entry.order_id)){evidenceKeys.add(k);continue;}
   const request=requests.find(r=>r.id===receipt.request_id);let item;try{item=JSON.parse(request.items).find(i=>i.lineId===receipt.request_line_id)}catch{ /* best-effort: failure is intentionally ignored */ }
   if(entry.order_id!==''||!item||item.actualPurchaseVersion!==1||!(item.purchasedUnallocatedQuantity>0)||!item.catalogItemId||item.catalogItemId!==receipt.catalog_item_id||item.unit!==receipt.unit||!rows.some(r=>r.request_id===receipt.request_id&&r.line_id===receipt.request_line_id))fail();
   purchasedQuantity(item);
   const total=exactQuantitySum(evidence.filter(e=>e.order_id===''&&receipts.some(r=>r.id===e.receipt_line_id&&r.request_id===receipt.request_id&&r.request_line_id===receipt.request_line_id)).map(e=>e.quantity_text));if(compareExactQuantity(total,item.purchasedUnallocatedQuantity)>0)fail();
  }
  evidenceKeys.add(k);
 }
 for(const receipt of receipts){if(rows.some(r=>r.request_id===receipt.request_id&&r.line_id===receipt.request_line_id)&&compareExactQuantity(exactQuantitySum(evidence.filter(e=>e.receipt_line_id===receipt.id).map(e=>e.quantity_text)),fundedReceiptQuantity(receipt))!==0)fail();}
 for(const row of rows){
  if(seen.has(key(row))||!claims.some(c=>key(c)===key(row)))fail();seen.add(key(row));
  for(const value of [row.quantity_text,row.received_quantity_text])if(typeof value!=='string'||!Number.isFinite(Number(value))||compareExactQuantity(value,0)<0)fail();
  if(compareExactQuantity(row.received_quantity_text,row.quantity_text)>0)fail();
  const entries=evidence.filter(e=>e.order_id===row.order_id&&receipts.some(r=>r.id===e.receipt_line_id&&r.request_id===row.request_id&&r.request_line_id===row.line_id));
  if(compareExactQuantity(exactQuantitySum(entries.map(e=>e.quantity_text)),row.received_quantity_text)!==0)fail();
 }
 for(const request of requests){let items;try{items=JSON.parse(request.items)}catch{if(rows.some(r=>r.request_id===request.id))fail();continue}
  if(!Array.isArray(items)){if(rows.some(r=>r.request_id===request.id))fail();continue}
  for(const item of items){const covered=rows.filter(r=>r.request_id===request.id&&r.line_id===item.lineId);
   // No sidecar and no explicit allocations identifies historical evidence, not zero coverage.
   if(!covered.length){if(item.orderQuantities?.length)fail();continue}
   if(!Array.isArray(item.orderQuantities)||item.orderQuantities.length!==covered.length||new Set(item.orderQuantities.map(r=>r.orderId)).size!==covered.length)fail();
   for(const row of covered){const allocation=item.orderQuantities.find(a=>a.orderId===row.order_id);if(!allocation||typeof allocation.quantity!=='number'||!Number.isFinite(allocation.quantity)||compareExactQuantity(row.quantity_text,allocation.quantity)!==0)fail();}
   if(compareExactQuantity(exactQuantitySum(covered.map(r=>r.quantity_text)),item.quantity)!==0)fail();
   const received=receipts.filter(r=>r.request_id===request.id&&r.request_line_id===item.lineId);
   purchasedQuantity(item);
   for(const row of covered)if(compareExactQuantity(row.received_quantity_text,purchasedOrderQuantity(item,row.order_id,row.quantity_text))>0)fail();
   const extras=evidence.filter(e=>e.order_id===''&&received.some(r=>r.id===e.receipt_line_id));
   if(compareExactQuantity(exactQuantitySum([...covered.map(r=>r.received_quantity_text),...extras.map(e=>e.quantity_text)]),exactQuantitySum(received.map(fundedReceiptQuantity)))!==0)fail();
  }
 }
 for(const row of rows){const request=requests.find(r=>r.id===row.request_id);if(!request)fail();let items;try{items=JSON.parse(request.items)}catch{fail()}if(!Array.isArray(items)||!items.some(i=>i.lineId===row.line_id))fail();}
}

export const purchaseCoverageTables=['purchase_shortage_coverage','purchase_shortage_receipt_coverage'];
export const purchaseCoverageGroup=['purchase_requests','purchase_request_sources','purchase_shortage_claims','purchase_receipts','purchase_receipt_lines','purchase_shortage_coverage','purchase_shortage_receipt_coverage'];
export async function preparePurchaseCoverageBackup(db,target,allowed,invalid){
 const selected=purchaseCoverageGroup.some(name=>allowed.includes(name));if(!selected)return target;
 const installed=await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='purchase_shortage_coverage'").all();
 if(!installed.results.length)return target;
 if(!purchaseCoverageGroup.every(name=>allowed.includes(name)))invalid('بازیابی پوشش خرید باید اصل درخواست، منشأ، ادعاها و دفتر رسید همان نسخه را شامل شود.');
 if(target?.data&&!Object.hasOwn(target.data,'purchase_shortage_coverage')&&Array.isArray(target.data.purchase_requests)){
  let explicit=false;for(const request of target.data.purchase_requests){try{explicit ||= JSON.parse(request.items).some(item=>item.orderQuantities?.length)}catch{explicit=true}}
  if(explicit)invalid('دفتر پوشش مقداری خرید از پشتیبان حذف شده است.');
  target={...target,tables:[...target.tables,...purchaseCoverageTables.filter(n=>!Object.hasOwn(target.data,n))],data:{...target.data,purchase_shortage_coverage:[],purchase_shortage_receipt_coverage:[]}};
 }
 if(target?.data&&!Object.hasOwn(target.data,'purchase_shortage_receipt_coverage'))invalid('دفتر تفکیک دریافت خرید از پشتیبان حذف شده است.');
 try{validatePurchaseCoverageBackup(target.data)}catch(error){invalid(error instanceof Error?error.message:'پوشش خرید معتبر نیست.')}
 return target;
}
