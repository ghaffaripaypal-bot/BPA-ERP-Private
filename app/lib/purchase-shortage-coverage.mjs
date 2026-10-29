import {OperationError} from './operation-state.mjs';
import {minimumCommitmentState} from './purchase-minimum.mjs';
import {purchaseReceiptState,exactQuantitySum,exactQuantityDifference,compareExactQuantity} from './purchase-receipts.mjs';
const fail=(message,status=409)=>{throw new OperationError(message,status)};
export function remainingPurchaseCoverage(quantity,received='0'){
 const value=exactQuantityDifference(quantity,received);if(compareExactQuantity(value,0)<0)fail('پوشش دریافت‌شده از درخواست بیشتر است.');return value;
}
export function allocatePurchaseCoverage(item,slots){
 const ids=item.workOrderIds;
 let rows=item.orderQuantities;
 if(rows===undefined&&ids.length===1)rows=[{orderId:ids[0],quantity:item.quantity}];
 if(!Array.isArray(rows)||rows.length!==ids.length||new Set(rows.map(r=>r?.orderId)).size!==rows.length)fail('مقدار خرید هر دستور را جداگانه مشخص کنید.',400);
 const allocations=rows.map(row=>{
  const slot=slots.find(s=>s.orderId===row?.orderId);
  if(!slot||!ids.includes(row.orderId)||typeof row.quantity!=='number'||!Number.isFinite(row.quantity)||row.quantity<0)fail('تقسیم مقدار بین دستورها معتبر نیست.',400);
  if(compareExactQuantity(row.quantity,slot.remaining)>0)fail('مقدار خرید از ماندهٔ پوشش‌داده‌نشدهٔ دستور بیشتر است؛ تازه‌سازی کنید.');
  return {orderId:row.orderId,quantityText:String(row.quantity)};
 });
 if(compareExactQuantity(exactQuantitySum(allocations.map(a=>a.quantityText)),item.quantity)!==0)fail('جمع مقادیر دستورها باید دقیقاً برابر مقدار قلم خرید باشد.',400);
 return allocations.sort((a,b)=>a.orderId.localeCompare(b.orderId));
}
export async function purchaseCoverageInstalled(db){return Boolean(await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='purchase_shortage_coverage'").first());}
export async function purchaseCoverageRows(db,excludeRequest=''){
 await validatePurchaseCoverageLedger(db);
 const rows=(await db.prepare(`SELECT c.*,q.quantity_text,q.received_quantity_text,q.quantity_text AS stored_quantity_text,q.received_quantity_text AS stored_received_quantity_text FROM purchase_shortage_claims c LEFT JOIN purchase_shortage_coverage q ON q.request_id=c.request_id AND q.line_id=c.line_id AND q.order_id=c.order_id WHERE (c.active=1 OR q.quantity_text IS NOT NULL) AND EXISTS(SELECT 1 FROM purchase_requests p WHERE p.id=c.request_id AND p.status<>'rejected') AND c.request_id<>?`).bind(excludeRequest).all()).results;
 for(const row of rows.filter(r=>r.quantity_text==null)){
  const same=rows.filter(r=>r.request_id===row.request_id&&r.line_id===row.line_id);
  if(same.length!==1)continue;
  const request=await db.prepare('SELECT * FROM purchase_requests WHERE id=?').bind(row.request_id).first();let items;if(request?.receipt_tracking_version!==1)continue;try{items=JSON.parse(request?.items)}catch{continue}
  const item=Array.isArray(items)?items.find(i=>i.lineId===row.line_id):null;
  // One order has a unique attribution. Missing evidence on an explicitly split new request remains blocked.
  if(!item||item.orderQuantities?.length||typeof item.quantity!=='number'||!Number.isFinite(item.quantity)||item.quantity<=0)continue;
  const received=(await db.prepare('SELECT * FROM purchase_receipt_lines WHERE request_id=?').bind(row.request_id).all()).results,headers=(await db.prepare('SELECT * FROM purchase_receipts WHERE request_id=?').bind(row.request_id).all()).results;
  try{purchaseReceiptState(request,headers,received)}catch{continue}
  row.quantity_text=String(item.quantity);row.received_quantity_text=exactQuantitySum(received.filter(r=>r.request_line_id===row.line_id).map(r=>r.quantity_text));row.eligible_received_quantity_text=exactQuantitySum(await Promise.all(received.filter(r=>r.request_line_id===row.line_id).map(r=>eligiblePhysicalReceiptQuantity(db,r))));row.legacySingleOrder=true;
 }
 await attachEligiblePurchaseCredits(db,rows);
 return rows;
}

export function uncoveredPurchaseQuantity(shortage,claims){
 if(claims.some(c=>c.quantity_text==null))return {remaining:'0',legacyBlocked:true};
 const covered=exactQuantitySum(claims.map(c=>remainingPurchaseCoverage(c.quantity_text,c.eligible_received_quantity_text??c.received_quantity_text)));
 const remaining=exactQuantityDifference(shortage,covered);
 return {remaining:compareExactQuantity(remaining,0)>0?remaining:'0',covered,legacyBlocked:false};
}
/** Receipt allocation is explicit for multi-order sources; runs inside the same operation batch. */
export async function purchaseCoverageReceiptStatements(db,requestId,planned,receiptLines=[]){
 if(!await purchaseCoverageInstalled(db))return [];
 const claims=(await db.prepare(`SELECT c.*,q.quantity_text,q.received_quantity_text FROM purchase_shortage_claims c LEFT JOIN purchase_shortage_coverage q USING(request_id,line_id,order_id) WHERE c.request_id=? AND c.active=1`).bind(requestId).all()).results;
 const statements=[];
 for(const received of planned){
  const source=claims.filter(c=>c.line_id===received.item.lineId);if(!source.length)continue;
  // Legacy missing allocation remains inspectable and conservatively blocked; full receipt releases its old claims.
  if(source.some(c=>c.quantity_text==null))continue;
  const supplied=receiptLines?.find(r=>r.lineId===received.item.lineId);
  const allocations=allocatePurchaseCoverage({quantity:received.quantity,workOrderIds:source.map(c=>c.order_id),orderQuantities:supplied?.orderQuantities},source.map(c=>({orderId:c.order_id,remaining:remainingPurchaseCoverage(c.quantity_text,c.received_quantity_text)})));
  for(const row of allocations){const claim=source.find(c=>c.order_id===row.orderId),next=exactQuantitySum([claim.received_quantity_text,row.quantityText]);
   statements.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM purchase_shortage_coverage WHERE request_id=? AND line_id=? AND order_id=? AND quantity_text=? AND received_quantity_text=?) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END").bind(requestId,claim.line_id,row.orderId,claim.quantity_text,claim.received_quantity_text));
   statements.push(db.prepare('UPDATE purchase_shortage_coverage SET received_quantity_text=? WHERE request_id=? AND line_id=? AND order_id=?').bind(next,requestId,claim.line_id,row.orderId));
  }
 }
 return statements;
}

/** Persist allocation evidence beside the actual immutable receipt line in the same batch. */
export async function purchaseCoverageReceiptLineStatements(db,requestId,received,payloadLine,receiptLineId){
 const statements=await purchaseCoverageReceiptStatements(db,requestId,[received],payloadLine?[payloadLine]:[]);
 if(!statements.length)return statements;
 const claims=(await db.prepare(`SELECT c.*,q.quantity_text,q.received_quantity_text FROM purchase_shortage_claims c JOIN purchase_shortage_coverage q USING(request_id,line_id,order_id) WHERE c.request_id=? AND c.line_id=? AND c.active=1`).bind(requestId,received.item.lineId).all()).results;
 const allocations=allocatePurchaseCoverage({quantity:received.quantity,workOrderIds:claims.map(c=>c.order_id),orderQuantities:payloadLine?.orderQuantities},claims.map(c=>({orderId:c.order_id,remaining:remainingPurchaseCoverage(c.quantity_text,c.received_quantity_text)})));
 for(const row of allocations)statements.push(db.prepare('INSERT INTO purchase_shortage_receipt_coverage(receipt_line_id,order_id,quantity_text) VALUES(?,?,?)').bind(receiptLineId,row.orderId,row.quantityText));
 return statements;
}

export async function validatePurchaseCoverageLedger(db){
 const rows=(await db.prepare('SELECT * FROM purchase_shortage_coverage').all()).results;
 const evidence=(await db.prepare('SELECT q.*,r.request_id,r.request_line_id,r.quantity_text AS receipt_quantity_text FROM purchase_shortage_receipt_coverage q JOIN purchase_receipt_lines r ON r.id=q.receipt_line_id').all()).results;
 for(const e of evidence){const sum=exactQuantitySum(evidence.filter(x=>x.receipt_line_id===e.receipt_line_id).map(x=>x.quantity_text));if(compareExactQuantity(sum,e.receipt_quantity_text)!==0)fail('تفکیک دریافت خرید با مقدار رسید یکسان نیست.');}
 for(const row of rows){const total=exactQuantitySum(evidence.filter(e=>e.request_id===row.request_id&&e.request_line_id===row.line_id&&e.order_id===row.order_id).map(e=>e.quantity_text));if(compareExactQuantity(total,row.received_quantity_text)!==0)fail('دفتر تفکیک دریافت خرید با ماندهٔ پوشش یکسان نیست.');}
 for(const e of evidence)if(!rows.some(r=>r.request_id===e.request_id&&r.line_id===e.request_line_id&&r.order_id===e.order_id))fail('تفکیک دریافت خرید فاقد پوشش اصل درخواست است.');
}

export function purchaseCoverageSnapshotGuard(db,catalogId,unit,orderId,excludeRequest,rows){
 const fields=['request_id','line_id','order_id','catalog_item_id','unit','bom_revision_id','expected_shortage','read_revision','active','quantity_text','received_quantity_text'];
 const evidence=JSON.stringify(rows.map(row=>Object.fromEntries(fields.map(field=>[field,field==='quantity_text'?row.stored_quantity_text:field==='received_quantity_text'?row.stored_received_quantity_text:row[field]]))));
 const query=`SELECT c.request_id,c.line_id,c.order_id,c.catalog_item_id,c.unit,c.bom_revision_id,c.expected_shortage,c.read_revision,c.active,q.quantity_text,q.received_quantity_text FROM purchase_shortage_claims c LEFT JOIN purchase_shortage_coverage q USING(request_id,line_id,order_id) WHERE c.catalog_item_id=? AND c.unit=? AND c.order_id=? AND (c.active=1 OR q.quantity_text IS NOT NULL) AND EXISTS(SELECT 1 FROM purchase_requests p WHERE p.id=c.request_id AND p.status<>'rejected') AND c.request_id<>?`;
 return db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM (${query}))=json_array_length(?) AND NOT EXISTS(${query} EXCEPT SELECT ${fields.map(field=>`json_extract(value,'$.${field}')`).join(',')} FROM json_each(?)) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(catalogId,unit,orderId,excludeRequest,evidence,catalogId,unit,orderId,excludeRequest,evidence);
}

/** Aggregate factory cap follows the physical stock pool, independently of per-order receipt attribution. */
export async function purchaseGlobalCoverageState(db,catalogId,unit,excludeRequest=''){
 const fields=['request_id','line_id','order_id','catalog_item_id','unit','bom_revision_id','expected_shortage','read_revision','active','quantity_text','received_quantity_text','request_items','request_status','tracking_version'];
 const query=`SELECT c.request_id,c.line_id,c.order_id,c.catalog_item_id,c.unit,c.bom_revision_id,c.expected_shortage,c.read_revision,c.active,q.quantity_text,q.received_quantity_text,p.items AS request_items,p.status AS request_status,p.receipt_tracking_version AS tracking_version FROM purchase_shortage_claims c JOIN purchase_requests p ON p.id=c.request_id LEFT JOIN purchase_shortage_coverage q USING(request_id,line_id,order_id) WHERE c.catalog_item_id=? AND c.unit=? AND c.request_id<>?`;
 const args=[catalogId,unit,excludeRequest],raw=(await db.prepare(query).bind(...args).all()).results,evidence=JSON.stringify(raw);
 const guard=db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM (${query}))=json_array_length(?) AND NOT EXISTS(${query} EXCEPT SELECT ${fields.map(f=>`json_extract(value,'$.${f}')`).join(',')} FROM json_each(?)) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args,evidence,...args,evidence);
 const minimum=await minimumCommitmentState(db,catalogId,unit,excludeRequest);
 let covered='0',transit='0',pending=minimum.pending;
 for(const receipt of minimum.receiptLines)transit=exactQuantitySum([transit,remainingPurchaseCoverage(receipt.quantity_text,await eligiblePhysicalReceiptQuantity(db,receipt))]);
 for(const requestId of [...new Set(raw.map(r=>r.request_id))]){
  const request=await db.prepare('SELECT * FROM purchase_requests WHERE id=?').bind(requestId).first();if(!request||request.status==='rejected')continue;
  let items;try{items=JSON.parse(request.items)}catch{fail('پوشش خرید قابل تأیید نیست؛ مبنای درخواست را بررسی کنید.')}
  if(!Array.isArray(items))fail('پوشش خرید قابل تأیید نیست؛ مبنای درخواست را بررسی کنید.');
  // Terminal unlinked history establishes no new pending commitment. Active unlinked history remains unknown.
  if(request.receipt_tracking_version!==1){if(request.status==='received')continue;fail('پوشش درخواست قدیمی قابل تأیید نیست؛ ابتدا مبنای آن را تعیین تکلیف کنید.');}
  const headers=(await db.prepare('SELECT * FROM purchase_receipts WHERE request_id=?').bind(requestId).all()).results,receipts=(await db.prepare('SELECT * FROM purchase_receipt_lines WHERE request_id=?').bind(requestId).all()).results;
  purchaseReceiptState(request,headers,receipts);
  for(const item of items.filter(i=>i.catalogItemId===catalogId&&i.unit===unit)){
   const lines=receipts.filter(r=>r.request_line_id===item.lineId),received=exactQuantitySum(lines.map(r=>r.quantity_text));
   const outstanding=remainingPurchaseCoverage(item.quantity,received);pending=exactQuantitySum([pending,outstanding]);
   for(const receipt of lines){
    const eligible=await eligiblePhysicalReceiptQuantity(db,receipt);
    transit=exactQuantitySum([transit,remainingPurchaseCoverage(receipt.quantity_text,eligible)]);
   }
  }
 }
 covered=exactQuantitySum([pending,transit]);
 const snapshotChanged=async()=>{const fresh=(await db.prepare(query).bind(...args).all()).results,canonical=rows=>rows.map(row=>JSON.stringify(row)).sort();return JSON.stringify(canonical(fresh))!==JSON.stringify(canonical(raw));};
 return {covered,pending,transit,guard,minimumGuard:minimum.guard,snapshotChanged:async()=>await snapshotChanged()||await minimum.snapshotChanged()};
}

/** A partial pooled count proves only this lower bound; it never assigns an unseen order split. */
async function attachEligiblePurchaseCredits(db,claims){
 const receipts=(await db.prepare(`SELECT q.*,r.request_id,r.request_line_id,r.quantity_text AS receipt_quantity_text,r.warehouse_id,c.receipt_line_id AS staged,w.code,w.is_active FROM purchase_shortage_receipt_coverage q JOIN purchase_receipt_lines r ON r.id=q.receipt_line_id LEFT JOIN purchase_cleanroom_custody c ON c.receipt_line_id=r.id LEFT JOIN warehouses w ON w.id=r.warehouse_id`).all()).results;
 const counted=new Map();
 for(const receipt of receipts.filter(r=>r.staged))if(!counted.has(receipt.receipt_line_id)){const rows=(await db.prepare('SELECT c.quantity_text FROM purchase_cleanroom_counts c JOIN purchase_cleanroom_handoffs h ON h.transfer_id=c.transfer_id WHERE h.receipt_line_id=?').bind(receipt.receipt_line_id).all()).results;counted.set(receipt.receipt_line_id,exactQuantitySum(rows.map(r=>r.quantity_text)));}
 for(const claim of claims){if(claim.quantity_text==null||claim.legacySingleOrder)continue;const credits=[];
  for(const receipt of receipts.filter(r=>r.request_id===claim.request_id&&r.request_line_id===claim.line_id&&r.order_id===claim.order_id)){
   let credit='0';
   if(receipt.staged&&receipt.is_active===1&&['WH-CLEAN','WH-ASSEMBLY'].includes(receipt.code))credit=guaranteedPurchaseCountCredit(receipt.receipt_quantity_text,receipt.quantity_text,counted.get(receipt.receipt_line_id));
   else if(receipt.is_active===1&&['WH-CLEAN','WH-ASSEMBLY'].includes(receipt.code))credit=receipt.quantity_text;
   credits.push(credit);
  }
  claim.eligible_received_quantity_text=exactQuantitySum(credits);
 }
}

export function guaranteedPurchaseCountCredit(receiptQuantity,orderShare,countedQuantity){
 if(compareExactQuantity(countedQuantity,0)<0||compareExactQuantity(countedQuantity,receiptQuantity)>0)fail('شمارش کلین‌روم با رسید خرید یکسان نیست.');
 const others=remainingPurchaseCoverage(receiptQuantity,orderShare),proven=exactQuantityDifference(countedQuantity,others);return compareExactQuantity(proven,0)>0?proven:'0';
}

async function eligiblePhysicalReceiptQuantity(db,receipt){
 const warehouse=await db.prepare('SELECT code,is_active FROM warehouses WHERE id=?').bind(receipt.warehouse_id).first();
 if(warehouse?.is_active!==1||!['WH-CLEAN','WH-ASSEMBLY'].includes(warehouse.code))return '0';
 const custody=await db.prepare('SELECT * FROM purchase_cleanroom_custody WHERE receipt_line_id=?').bind(receipt.id).first();
 if(!custody)return receipt.quantity_text;
 if(custody.target_warehouse_id!==receipt.warehouse_id)fail('مبنای تحویل خرید قابل تأیید نیست.');
 const counts=(await db.prepare('SELECT c.quantity_text FROM purchase_cleanroom_counts c JOIN purchase_cleanroom_handoffs h ON h.transfer_id=c.transfer_id WHERE h.receipt_line_id=?').bind(receipt.id).all()).results;
 const eligible=exactQuantitySum(counts.map(c=>c.quantity_text));remainingPurchaseCoverage(receipt.quantity_text,eligible);return eligible;
}
