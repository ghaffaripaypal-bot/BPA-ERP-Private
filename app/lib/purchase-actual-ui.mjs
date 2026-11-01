import {purchaseReceiptQuantity} from './purchase-form.mjs';
import {exactQuantitySum,exactQuantityDifference,compareExactQuantity} from './purchase-receipts.mjs';
const counted=new Set(['عدد','کارتن','بسته','ست']);
export function purchaseActualDraft(value){
 let items;try{items=typeof value==='string'?JSON.parse(value):value;}catch{throw Error('اقلام درخواست قابل خواندن نیستند.');}
 if(!Array.isArray(items)||!items.length)throw Error('اقلام درخواست قابل خواندن نیستند.');
 const seen=new Set();return items.map((item,index)=>{
  if(!item||typeof item!=='object'||!item.itemName||!item.unit||!Number.isFinite(Number(item.quantity))||Number(item.quantity)<=0)throw Error('مرجع مقدار درخواست معتبر نیست.');
  const lineId=String(item.lineId||`legacy:${index}`);if(seen.has(lineId))throw Error('شناسهٔ قلم تکراری است.');seen.add(lineId);
  const slots=Array.isArray(item.orderQuantities)&&item.orderQuantities.length?item.orderQuantities:(Array.isArray(item.receiptAllocationSlots)?item.receiptAllocationSlots.map(slot=>({orderId:slot.orderId,quantity:slot.remainingQuantity,orderCode:slot.orderCode})):[]);
  return {lineId,itemName:String(item.itemName),unit:String(item.unit),requestedQuantity:Number(item.quantity),quantity:String(item.quantity),allocations:slots.map(slot=>({orderId:String(slot.orderId),limit:Number(slot.quantity),quantity:String(slot.quantity),label:item.orderReferences?.find(row=>row.id===slot.orderId)?.orderCode||slot.orderCode||String(slot.orderId)}))};
 });
}
const read=(value,unit)=>{const n=purchaseReceiptQuantity(value);if(!Number.isFinite(n)||n<0)throw Error('مقدار معتبر و نامنفی وارد کنید.');if(counted.has(unit)&&!Number.isInteger(n))throw Error(`مقدار برای واحد «${unit}» باید عدد صحیح باشد.`);return n;};
export function purchaseActualPayload(rows){
 const ids=new Set();const payload=rows.map(row=>{
  if(!row.lineId||ids.has(row.lineId))throw Error('شناسهٔ قلم معتبر نیست.');ids.add(row.lineId);
  const quantity=read(row.quantity,row.unit),result={lineId:row.lineId,quantity};
  if(row.allocations.length>1){
   const seen=new Set();const allocations=row.allocations.map(slot=>{if(!slot.orderId||seen.has(slot.orderId))throw Error('تفکیک دستور معتبر نیست.');seen.add(slot.orderId);const n=read(slot.quantity,row.unit);if(!Number.isFinite(slot.limit)||slot.limit<0||compareExactQuantity(n,slot.limit)>0)throw Error('مقدار تفکیک از سقف تأییدشدهٔ دستور بیشتر است.');return {orderId:slot.orderId,quantity:n};});
   const total=exactQuantitySum(allocations.map(a=>a.quantity));if(compareExactQuantity(total,quantity)>0)throw Error('جمع تفکیک دستورها از مقدار واقعی خرید بیشتر است.');
   result.orderQuantities=allocations;result.unallocatedQuantity=Number(exactQuantityDifference(quantity,total));
  }
  return result;
 });
 if(!payload.length||!payload.some(row=>row.quantity>0))throw Error('حداقل یک قلم باید مقدار واقعی مثبت داشته باشد.');return payload;
}
export function purchaseActualSummary(item){
 const requested=Number(item.quantity);if(item.actualPurchaseVersion!==1)return {requested,purchased:null,shortage:null,extra:null};const purchased=Number(item.purchasedQuantity);if(!Number.isFinite(requested)||!Number.isFinite(purchased)||purchased<0)throw Error('سابقهٔ مقدار واقعی معتبر نیست.');return {requested,purchased,shortage:compareExactQuantity(requested,purchased)>0?Number(exactQuantityDifference(requested,purchased)):0,extra:compareExactQuantity(purchased,requested)>0?Number(exactQuantityDifference(purchased,requested)):0};
}
