import {OperationError} from './operation-state.mjs';
import {purchasedQuantity} from './purchase-actual-quantities.mjs';
const invalid=(message,status=409)=>{throw new OperationError(message,status)};
const corrupt=()=>invalid('دفتر رسید خرید با اصل درخواست یکسان نیست؛ پیش از ادامه بررسی کنید.');
export const PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE='WH-CONS';
export const purchaseReceiptLotExemptionAuditId=lineId=>`PURCHASE-RECEIPT-NO-LOT-${lineId}`;
export function purchaseReceiptLotExemptionEvidence({lineId,requestLineId,receiptId,requestId,warehouseId,inventoryItemId,movementId,quantityText}){
 return {warehouseCode:PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE,lineId,requestLineId,receiptId,requestId,warehouseId,inventoryItemId,movementId,quantityText};
}

// Finite JS input numbers are represented by their own decimal spelling. No
// business precision, epsilon or decimal-place rule is introduced here.
function decimal(value){
 const text=typeof value==='number'?String(value):value;
 if(typeof text!=='string'||!/^[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(text)||!Number.isFinite(Number(text)))corrupt();
 const [coefficient,exponent='0']=text.toLowerCase().split('e'),negative=coefficient.startsWith('-'),unsigned=coefficient.replace(/^[-+]/,''),[whole,fraction='']=unsigned.split('.');
 let integer=BigInt(whole+fraction)*(negative?-1n:1n),scale=fraction.length-Number(exponent);
 if(scale<0){integer*=10n**BigInt(-scale);scale=0}
 return {integer,scale};
}
function aligned(a,b){const scale=Math.max(a.scale,b.scale);return [a.integer*10n**BigInt(scale-a.scale),b.integer*10n**BigInt(scale-b.scale),scale]}
function spelling({integer,scale}){const sign=integer<0n?'-':'',digits=(integer<0n?-integer:integer).toString().padStart(scale+1,'0');const text=scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits;return sign+(scale?text.replace(/0+$/,'').replace(/\.$/,''):text)}
export function exactQuantitySum(values){let total={integer:0n,scale:0};for(const value of values){const [a,b,scale]=aligned(total,decimal(value));total={integer:a+b,scale}}return spelling(total)}
export function exactQuantityDifference(a,b){const [left,right,scale]=aligned(decimal(a),decimal(b));return spelling({integer:left-right,scale})}
export function compareExactQuantity(a,b){const [left,right]=aligned(decimal(a),decimal(b));return left<right?-1:left>right?1:0}
export function positiveQuantityDifference(a,b){return compareExactQuantity(a,b)>0?exactQuantityDifference(a,b):'0'}
export function fundedReceiptQuantity(row){return exactQuantityDifference(row.quantity_text,row.overage_quantity_text??'0')}
export function purchaseReceiptOriginalLines(value){
 let items;try{items=typeof value==='string'?JSON.parse(value):value}catch{corrupt()}
 if(!Array.isArray(items)||!items.length)corrupt();const ids=new Set();
 return items.map((item,index)=>{
  if(!item||typeof item!=='object'||typeof item.quantity!=='number'||!Number.isFinite(item.quantity)||item.quantity<=0||!item.itemName||!item.unit)corrupt();
  const lineId=String(item.lineId||`legacy:${index}`);if(ids.has(lineId))corrupt();ids.add(lineId);return {...item,lineId};
 });
}
const headerDto=row=>({id:row.id,requestId:row.request_id,receiptNo:row.receipt_no,operationKey:row.operation_key,receivedByUserId:row.received_by_user_id,receivedByName:row.received_by_name,receivedAt:row.received_at,movementDate:row.movement_date,invoiceNo:row.invoice_no??'',lines:[]});
const lineDto=row=>({id:row.id,requestLineId:row.request_line_id,catalogItemId:row.catalog_item_id,itemCode:row.item_code,itemName:row.item_name,unit:row.unit,warehouseId:row.warehouse_id,supplierName:row.supplier_name,lotNumber:row.lot_number,quantity:row.quantity,quantityText:row.quantity_text,overageQuantityText:row.overage_quantity_text??'0',inventoryItemId:row.inventory_item_id,movementId:row.movement_id});

export function purchaseReceiptState(request,headers,rows){
 const version=Number(request.receiptTrackingVersion??request.receipt_tracking_version??0),id=request.id;
 if(![0,1].includes(version))corrupt();
 if(version===0&&(headers.length||rows.length||request.status==='partially_received'))corrupt();
 let originals;
 try{originals=purchaseReceiptOriginalLines(request.items)}catch(error){
  // Old incomplete originals remain inspectable. Their receipt quantities are
  // unknown; receiving still revalidates the original and fails closed.
  if(version===0)return {tracking:'legacy_unlinked',lines:[],receipts:[]};
  throw error;
 }
 if(originals.some(item=>Object.hasOwn(item,'actualPurchaseVersion'))&&(!originals.every(item=>item.actualPurchaseVersion===1)||!originals.some(item=>purchasedQuantity(item)>0)||!['purchased','partially_received','received'].includes(request.status)))corrupt();
 const receipts=headers.map(headerDto),byId=new Map(receipts.map(r=>[r.id,r]));if(byId.size!==receipts.length)corrupt();
 const lineIds=new Set(),movements=new Set(),receiptOriginal=new Set(),totals=new Map(originals.map(l=>[l.lineId,[]]));
 for(const header of headers)if(header.request_id!==id||header.invoice_no!==undefined&&typeof header.invoice_no!=='string')corrupt();
 for(const row of rows){
  const receipt=byId.get(row.receipt_id),item=originals.find(l=>l.lineId===row.request_line_id),key=JSON.stringify([row.receipt_id,row.request_line_id]);
  if(!receipt||!item||row.request_id!==id||lineIds.has(row.id)||movements.has(row.movement_id)||receiptOriginal.has(key)||typeof row.quantity!=='number'||!Number.isFinite(row.quantity)||row.quantity<=0||typeof row.quantity_text!=='string'||compareExactQuantity(row.quantity_text,row.quantity)!==0||row.unit!==item.unit||row.catalog_item_id!==(item.catalogItemId||'')||row.item_code!==(item.itemCode||'')||row.item_name!==item.itemName||row.warehouse_id!==(item.warehouseId||request.warehouseId||request.warehouse_id||'')||!row.inventory_item_id||!row.movement_id)corrupt();
  const overage=row.overage_quantity_text??'0';
  if(typeof overage!=='string'||compareExactQuantity(overage,0)<0||compareExactQuantity(overage,row.quantity_text)>=0)corrupt();
  lineIds.add(row.id);movements.add(row.movement_id);receiptOriginal.add(key);totals.get(item.lineId).push(row);receipt.lines.push(lineDto(row));
 }
 if(receipts.some(receipt=>!receipt.lines.length))corrupt();
 const lines=originals.map(item=>{
  const actual=purchasedQuantity(item),rows=totals.get(item.lineId);
  const received=exactQuantitySum(rows.map(row=>row.quantity_text));
  const overage=positiveQuantityDifference(received,actual);
  if(compareExactQuantity(exactQuantitySum(rows.map(row=>row.overage_quantity_text??'0')),overage)!==0||rows.filter(row=>compareExactQuantity(row.overage_quantity_text??'0',0)>0).length>1)corrupt();
  const remaining=positiveQuantityDifference(actual,received);
  return {lineId:item.lineId,orderedQuantity:item.quantity,purchasedQuantity:actual,receivedQuantity:Number(received),remainingQuantity:Number(remaining),orderedQuantityText:String(item.quantity),purchasedQuantityText:String(actual),receivedQuantityText:received,remainingQuantityText:remaining,overageQuantityText:overage};
 });
 const full=lines.every(l=>compareExactQuantity(l.remainingQuantityText,0)===0);
 if(version===1&&((request.status==='received'&&(!receipts.length||!full))||(request.status==='partially_received'&&(!receipts.length||full))||(receipts.length&&!['partially_received','received'].includes(request.status))))corrupt();
 return {tracking:version===1?'tracked':'legacy_unlinked',lines,receipts};
}

export async function purchaseReceiptReadback(d1,requests){
 const ids=requests.map(r=>r.id);if(!ids.length)return requests;
 const placeholders=ids.map(()=>'?').join(','),headers=await d1.prepare(`SELECT * FROM purchase_receipts WHERE request_id IN (${placeholders}) ORDER BY received_at,rowid`).bind(...ids).all(),rows=await d1.prepare(`SELECT * FROM purchase_receipt_lines WHERE request_id IN (${placeholders}) ORDER BY rowid`).bind(...ids).all();
 for(const request of requests)request.receiptState=purchaseReceiptState(request,headers.results.filter(r=>r.request_id===request.id),rows.results.filter(r=>r.request_id===request.id));
 return requests;
}

function discrepancyLine(item,line,received,detail,priorReceipts){
 // A grouped notice from before per-line tracking still proves an unchanged
 // pending line if its episode occurred after the line's last receipt.
 const lastChange=priorReceipts?.findLastIndex(receipt=>receipt.lines.some(row=>row.requestLineId===item.lineId));
 const legacyEpisodes=lastChange===undefined?[]:priorReceipts.slice(Math.max(0,lastChange)).map(receipt=>receipt.id);
 if(lastChange===-1)legacyEpisodes.unshift('before-first-receipt');
 return {lineId:item.lineId,state:JSON.stringify([line.orderedQuantityText,line.purchasedQuantityText,received]),detail,legacyEpisodes};
}

export function pendingPurchaseReceiptDiscrepancies(request,state){
 const originals=purchaseReceiptOriginalLines(request.items);
 return state.lines.filter(line=>line.remainingQuantityText!=='0').map(line=>{
  const item=originals.find(candidate=>candidate.lineId===line.lineId);
  return discrepancyLine(item,line,line.receivedQuantityText,`${item.itemName}: تحویل‌نشده ${line.remainingQuantityText} ${item.unit}`,state.receipts);
 });
}

export function purchaseReceiptInput(request,payload,state,{optionalLotWarehouseId=''}={}){
 if(payload.invoiceNo!==undefined&&typeof payload.invoiceNo!=='string')invalid('شماره فاکتور/قبض باید متن باشد.',400);
 const invoiceNo=payload.invoiceNo?.trim()??'';
 const originals=purchaseReceiptOriginalLines(request.items);let rows=payload.receiptLines;
 if(rows===undefined){const lots=payload.lots&&typeof payload.lots==='object'?payload.lots:{};rows=originals.map((item,index)=>({lineId:item.lineId,quantity:state.lines[index].remainingQuantity,lotNumber:String(lots[index]??'').trim()}))}
 else if(Object.hasOwn(payload,'lots'))invalid('ردیف‌های رسید و لات قدیمی را هم‌زمان ارسال نکنید.',400);
 if(!Array.isArray(rows)||!rows.length)invalid('حداقل یک ردیف رسید با مقدار معتبر لازم است.',400);
 const seen=new Set(),planned=[];
 for(const row of rows){
  const item=originals.find(l=>l.lineId===row?.lineId),line=state.lines.find(l=>l.lineId===row?.lineId);
  if(!item||seen.has(row.lineId)||typeof row.quantity!=='number'||!Number.isFinite(row.quantity)||row.quantity<0||row.quantity>0&&compareExactQuantity(line.remainingQuantityText,0)===0)invalid('شناسهٔ ردیف یا مقدار دریافت معتبر نیست؛ برای قلم بسته، دریافت جدید ثبت نمی‌شود.',400);
  seen.add(row.lineId);if(row.quantity>0){
   if(row.unit!==undefined&&row.unit!==item.unit)invalid('واحد رسید با واحد ردیف خرید یکسان نیست. مقدار را با واحد خرید وارد کنید.');
   // Older clients omit the balance. A new draft echoes the exact server text
   // so another receipt cannot silently turn a normal delivery into an overage.
   if(row.expectedRemainingQuantityText!==undefined&&row.expectedRemainingQuantityText!==line.remainingQuantityText)
    invalid('ماندهٔ خرید تغییر کرده است. جزئیات درخواست را تازه کنید و مقدار دریافت را دوباره بررسی کنید.');
   const lotRequired=!optionalLotWarehouseId||(item.warehouseId||request.warehouseId)!==optionalLotWarehouseId;
   const lot=typeof row.lotNumber==='string'?row.lotNumber.trim():'';
   if(lotRequired&&!lot)invalid(`Lot دریافتی «${item.itemName}» الزامی است.`,400);
   if(row.lotNumber!==undefined&&typeof row.lotNumber!=='string')invalid(`Lot دریافتی «${item.itemName}» معتبر نیست.`,400);
   const overageQuantityText=positiveQuantityDifference(row.quantity,line.remainingQuantityText);
   planned.push({item,quantity:row.quantity,quantityText:String(row.quantity),overageQuantityText,lot});
  }
 }
 if(!planned.length)invalid('جمع مقدار دریافت باید مثبت باشد.',400);
 let completed=true;
 const discrepancyDetails=[];
 for(const line of state.lines){
  const row=planned.find(candidate=>candidate.item.lineId===line.lineId);
  const receivedNow=row?.quantityText??'0';
  const receivedTotal=exactQuantitySum([line.receivedQuantityText,receivedNow]);
  const remaining=positiveQuantityDifference(line.remainingQuantityText,receivedNow);
  if(remaining!=='0')completed=false;

  // Count the original-order variance when an item reaches the end of its
  // planned delivery. A zero-bought item reaches that point on the first receipt.
  const settlesNow=remaining==='0'&&(line.remainingQuantityText!=='0'||!state.receipts.length);
  const orderedShortage=settlesNow?positiveQuantityDifference(line.orderedQuantityText,receivedTotal):'0';
  const orderedOverage=settlesNow?positiveQuantityDifference(receivedTotal,line.orderedQuantityText):'0';
  const overage=row?.overageQuantityText??'0';
  const item=originals.find(candidate=>candidate.lineId===line.lineId);
  const details=[
   remaining!=='0'?`تحویل‌نشده ${remaining} ${item.unit}`:'',
   orderedShortage!=='0'?`کمبود نسبت به درخواست ${orderedShortage} ${item.unit}`:'',
   orderedOverage!=='0'?`مازاد نسبت به درخواست ${orderedOverage} ${item.unit}`:'',
   overage!=='0'&&overage!==orderedOverage?`مازاد نسبت به خرید ${overage} ${item.unit}`:'',
  ].filter(Boolean);
  if(details.length){
   const detail=`${item.itemName}: ${details.join('، ')} (درخواست ${line.orderedQuantityText} · خرید ${line.purchasedQuantityText} · تحویل ${receivedTotal})`;
   discrepancyDetails.push(discrepancyLine(item,line,receivedTotal,detail,remaining!=='0'&&receivedNow==='0'?state.receipts:undefined));
  }
 }
 return {planned,completed,discrepancyDetails,invoiceNo};
}

/** Same immutable ledger snapshot must still exist under the transaction lock. */
export function purchaseReceiptSnapshotGuard(d1,requestId,receipts){
 const headers=receipts.map(r=>({id:r.id,request_id:requestId,receipt_no:r.receiptNo,operation_key:r.operationKey,received_by_user_id:r.receivedByUserId,received_by_name:r.receivedByName,received_at:r.receivedAt,movement_date:r.movementDate,invoice_no:r.invoiceNo}));
 const lines=receipts.flatMap(r=>r.lines.map(l=>({id:l.id,receipt_id:r.id,request_id:requestId,request_line_id:l.requestLineId,catalog_item_id:l.catalogItemId,item_code:l.itemCode,item_name:l.itemName,unit:l.unit,warehouse_id:l.warehouseId,supplier_name:l.supplierName,lot_number:l.lotNumber,quantity:l.quantity,quantity_text:l.quantityText,overage_quantity_text:l.overageQuantityText,inventory_item_id:l.inventoryItemId,movement_id:l.movementId})));
 const args=[],checks=[];
 for(const [table,rows,fields] of [
  ['purchase_receipts',headers,['id','request_id','receipt_no','operation_key','received_by_user_id','received_by_name','received_at','movement_date','invoice_no']],
  ['purchase_receipt_lines',lines,['id','receipt_id','request_id','request_line_id','catalog_item_id','item_code','item_name','unit','warehouse_id','supplier_name','lot_number','quantity','quantity_text','overage_quantity_text','inventory_item_id','movement_id']],
 ]){
  const evidence=JSON.stringify(rows);
  checks.push(`(SELECT COUNT(*) FROM ${table} WHERE request_id=?)=json_array_length(?) AND NOT EXISTS(SELECT ${fields.join(',')} FROM ${table} WHERE request_id=? EXCEPT SELECT ${fields.map(field=>`json_extract(value,'$.${field}')`).join(',')} FROM json_each(?))`);
  args.push(requestId,evidence,requestId,evidence);
 }
 return d1.prepare(`SELECT CASE WHEN ${checks.join(' AND ')} THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(...args);
}
