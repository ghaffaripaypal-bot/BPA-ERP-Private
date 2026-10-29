import {OperationError} from './operation-state.mjs';
import {compareExactQuantity,exactQuantitySum} from './purchase-receipts.mjs';
const fail=()=>{throw new OperationError('پوشش مقداری خرید و دفتر رسید همان پشتیبان سازگار نیست.',409)};
const key=row=>JSON.stringify([row.request_id,row.line_id,row.order_id]);
/** Validate only evidence; never allocate legacy quantities or mutate physical inventory. */
export function validatePurchaseCoverageBackup(data){
 const rows=data.purchase_shortage_coverage||[],claims=data.purchase_shortage_claims||[],requests=data.purchase_requests||[],receipts=data.purchase_receipt_lines||[],evidence=data.purchase_shortage_receipt_coverage||[],seen=new Set();
 const evidenceKeys=new Set();
 for(const entry of evidence){const k=JSON.stringify([entry.receipt_line_id,entry.order_id]),receipt=receipts.find(r=>r.id===entry.receipt_line_id);if(evidenceKeys.has(k)||!receipt||typeof entry.quantity_text!=='string'||compareExactQuantity(entry.quantity_text,0)<0||!rows.some(r=>r.request_id===receipt.request_id&&r.line_id===receipt.request_line_id&&r.order_id===entry.order_id))fail();evidenceKeys.add(k);}
 for(const receipt of receipts){if(rows.some(r=>r.request_id===receipt.request_id&&r.line_id===receipt.request_line_id)&&compareExactQuantity(exactQuantitySum(evidence.filter(e=>e.receipt_line_id===receipt.id).map(e=>e.quantity_text)),receipt.quantity_text)!==0)fail();}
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
   if(compareExactQuantity(exactQuantitySum(covered.map(r=>r.received_quantity_text)),exactQuantitySum(received.map(r=>r.quantity_text)))!==0)fail();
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
