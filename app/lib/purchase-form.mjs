import {purchasedQuantity as actualPurchasedQuantity} from './purchase-actual-quantities.mjs';
import {isPurchaseCountUnit} from './purchase-shortage-presentation.mjs';
import {compareExactQuantity,exactQuantitySum,positiveQuantityDifference} from './purchase-receipts.mjs';
import {purchaseIdentityIssues} from './purchase-identity.mjs';
export function purchaseQuantity(value){
  let raw=String(value??'').trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/٫/g,'.');
  if(/[,،٬\s]/.test(raw)&&!/^\d{1,3}(?:[,،٬ ]\d{3})+(?:\.\d+)?$/.test(raw))return NaN;
  raw=raw.replace(/[,،٬ ]/g,'');
  if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))return NaN;
  const number=Number(raw);return Number.isFinite(number)&&number>0?number:NaN;
}

/** CREATE-only parsing: text uses the form grammar; numeric values retain their precision.
 * @param {unknown} value
 * @returns {number}
 */
export function purchaseCreateQuantity(value){
 if(typeof value==='number')return Number.isFinite(value)&&value>0?value:NaN;
 return typeof value==='string'?purchaseQuantity(value):NaN;
}

/** CREATE-only policy. Call with the canonical unit on the server.
 * @param {{unit:string,quantity:unknown}[]} rows
 * @returns {{path:string,target:string,message:string}[]}
 */
export function purchaseCreateQuantityIssues(rows){
 return rows.flatMap((row,index)=>{
  const quantity=typeof row.quantity==='number'?row.quantity:purchaseQuantity(row.quantity);
  return isPurchaseCountUnit(row.unit)&&Number.isFinite(quantity)&&quantity>0&&!Number.isInteger(quantity)
   ?[{path:`items[${index}].quantity`,target:`purchase-quantity-${index}`,message:`مقدار برای واحد «${row.unit}» باید عدد صحیح باشد.`}]:[];
 });
}

export function purchaseDelayLabel(delay){
 if(delay?.stage==='closed')return 'پیگیری این مرحله پایان یافته است.';
 const fa=n=>Number(n).toLocaleString('fa-IR');
 const age=delay?.statusAge?.known?`در این وضعیت: ${fa(delay.statusAge.calendarDays)} روز تقویمی`:'سن وضعیت: نامشخص';
 if(!delay?.known)return `${age} · زمان پیگیری: نامشخص؛ تاریخ معتبر یا تقویم مرحله در دسترس نیست.`;
 const start=delay.stage==='delivery'?'از انجام خرید':'از تأیید خرید';
 return `${age} · ${start}: ${fa(delay.workingDays)} روز کاری · مهلت پیگیری ${fa(delay.thresholdDays)} روز کاری${delay.overdue?delay.overdueDays>0?` · ${fa(delay.overdueDays)} روز کاری پس از موعد`:' · موعد پیگیری رسیده است':''}`;
}
/** @param {any[]} rows @param {any[]} warehouses */
export function purchaseItemsReview(rows,warehouses,previous=[]){
  const active=new Set(warehouses.filter(row=>row.isActive).map(row=>row.id));
  const issues=purchaseIdentityIssues(rows,previous).map(({index,message})=>({target:`purchase-line-${index}`,message:`ردیف ${(index+1).toLocaleString('fa-IR')}: ${message}`}));
  if(!rows.length)return [{target:'purchase-items',message:'حداقل یک قلم خرید اضافه کنید.'}];
  rows.forEach((row,index)=>{
    const label=`ردیف ${(index+1).toLocaleString('fa-IR')}`;
    const add=message=>issues.push({target:`purchase-line-${index}`,message:`${label}: ${message}`});
    if(!String(row.itemName||'').trim())add('نام کالا را وارد کنید.');
    if(!Number.isFinite(purchaseQuantity(row.quantity)))add('مقدار باید عدد مثبت باشد.');
    if(Number.isFinite(row.purchaseGlobalUncoveredQuantity)&&purchaseQuantity(row.quantity)>row.purchaseGlobalUncoveredQuantity)add('مقدار از سقف خرید سراسری بیشتر است؛ پوشش خریدهای باز را بررسی کنید.');
    if(!String(row.unit||'').trim())add('واحد کالا را انتخاب کنید.');
    if(!active.has(row.warehouseId))add('انبار مقصد فعال را انتخاب کنید.');
  });
  return issues;
}

export const purchaseSteps=[
  {status:'pending',label:'درخواست',actor:'تأیید مدیر'},
  {status:'approved',label:'تأیید',actor:'شروع خرید سقاییان'},
  {status:'purchasing',label:'در حال خرید',actor:'اتمام خرید سقاییان'},
  {status:'purchased',label:'خرید انجام شد',actor:'دریافت قوام‌زاده'},
  {status:'received',label:'ورود به انبار',actor:'تکمیل‌شده'},
];
export function purchaseProgress(status){
  if(status==='cancelled')return {index:-1,next:'درخواست لغو شده است؛ اقدام خرید بعدی ندارد و سوابق ثبت‌شده حفظ می‌شوند.'};
  if(status==='partially_received')return {index:3,next:'دریافت بخشی ثبت شده؛ دریافت مانده با قوام‌زاده است.'};
  if(status==='awaiting_confirmation')return {index:2,next:'منتظر تأیید در پیگیری سقاییان؛ سقاییان می‌تواند خرید را ادامه دهد یا مقدار واقعی را ثبت کند.'};
  if(status==='under_review')return {index:0,next:'در حال بررسی مدیر؛ مدیر می‌تواند درخواست را ویرایش، تأیید یا رد کند.'};
  const index=purchaseSteps.findIndex(step=>step.status===status);
  return {index,next:status==='rejected'?'درخواست رد شده است؛ گردش ورودی خرید ایجاد نشده.':index>=0?purchaseSteps[index].actor:'وضعیت درخواست مشخص نیست؛ سوابق را بررسی کنید.'};
}

export function purchaseReceiptDraft(request){
  const invalid=()=>{throw Error('اقلام یا ماندهٔ این درخواست قابل خواندن نیستند؛ پیش از تحویل، مرجع درخواست را بررسی کنید.');};
  let items;try{items=JSON.parse(request.items);}catch{invalid();}
  if(!Array.isArray(items)||!items.length)invalid();
  const seen=new Set(),state=request.receiptState;
  if(['partially_received','received'].includes(request.status)&&!state)invalid();
  return items.map((item,index)=>{
    const orderedQuantity=typeof item?.quantity==='number'&&Number.isFinite(item.quantity)&&item.quantity>0?item.quantity:purchaseQuantity(item?.quantity);
    if(!item||!item.itemName||!item.unit||!Number.isFinite(orderedQuantity))invalid();
    const lineId=String(item.lineId||`legacy:${index}`);if(seen.has(lineId))invalid();seen.add(lineId);
    const line=state?.lines?.find(row=>row.lineId===lineId);
    if(state&&(!line||!Number.isFinite(line.remainingQuantity)||line.remainingQuantity<0||compareExactQuantity(line.orderedQuantity,orderedQuantity)!==0))invalid();
    let purchasedQuantity;try{purchasedQuantity=line?.purchasedQuantity??actualPurchasedQuantity(item);}catch{invalid();}
    if(!Number.isFinite(purchasedQuantity)||purchasedQuantity<0)invalid();
    const remainingQuantity=line?.remainingQuantity??purchasedQuantity;
    return {...item,lineId,orderedQuantity,purchasedQuantity,receiptUnallocatedQuantity:String(item.receiptUnallocatedRemainingQuantity??0),receiptOrderQuantities:item.receiptAllocationSlots?.map(slot=>({orderId:slot.orderId,quantity:String(slot.remainingQuantity)})),receivedQuantity:line?.receivedQuantity??0,remainingQuantity,orderedQuantityText:line?.orderedQuantityText??String(orderedQuantity),receivedQuantityText:line?.receivedQuantityText??String(line?.receivedQuantity??0),remainingQuantityText:line?.remainingQuantityText??String(remainingQuantity),quantity:line?.remainingQuantityText??String(remainingQuantity),lotNumber:''};
  });
}
export function purchaseReceiptQuantity(value){
  const text=String(value??'').trim();
  if(/^[۰٠0]+(?:[.٫][۰٠0]+)?$/.test(text))return 0;
  if(/^(?:\d+(?:\.\d*)?|\.\d+)[eE][-+]?\d+$/.test(text)){const number=Number(text);return Number.isFinite(number)&&number>=0?number:NaN;}
  return purchaseQuantity(value);
}
export function purchaseReceiptAllocations(row){
 if(row.receiptAllocationSlots?.length===1&&!(row.receiptUnallocatedRemainingQuantity>0))return [{orderId:row.receiptAllocationSlots[0].orderId,quantity:Number(plannedReceiptQuantity(row))}];
 return row.receiptOrderQuantities?.map(a=>({orderId:a.orderId,quantity:purchaseReceiptQuantity(a.quantity)}));
}
export function purchaseReceiptOverage(row){
 const quantity=purchaseReceiptQuantity(row.quantity);
 return Number.isFinite(quantity)?positiveQuantityDifference(quantity,row.remainingQuantityText??row.remainingQuantity):'0';
}
function plannedReceiptQuantity(row){
 const quantity=purchaseReceiptQuantity(row.quantity),remaining=row.remainingQuantityText??row.remainingQuantity;
 return Number.isFinite(quantity)&&compareExactQuantity(quantity,remaining)>0?remaining:quantity;
}
export function purchaseReceiptReview(rows){
  const issues=[],seen=new Set();let positive=false;
  rows.forEach((row,index)=>{
    const quantity=purchaseReceiptQuantity(row.quantity),target=`purchase-receipt-${index}`;
    const add=message=>issues.push({target,message:`${row.itemName}: ${message}`});
    if(!row.lineId||seen.has(row.lineId))add('شناسهٔ ردیف معتبر نیست.');seen.add(row.lineId);
    const valid=Number.isFinite(quantity)&&quantity>=0&&Number.isFinite(row.remainingQuantity);
    if(!valid||quantity>0&&compareExactQuantity(row.remainingQuantityText??row.remainingQuantity,0)===0)add('مقدار باید عدد متناهی و نامنفی باشد؛ برای قلم بسته دریافت جدید ثبت نمی‌شود.');
    if(valid&&quantity>0&&Array.isArray(row.receiptAllocationSlots)&&row.receiptAllocationSlots.length){
      const allocations=purchaseReceiptAllocations(row)||[];const values=allocations.map(a=>a.quantity);
      const extra=purchaseReceiptQuantity(row.receiptUnallocatedQuantity??0);
      if(values.length!==row.receiptAllocationSlots.length||values.some(n=>!Number.isFinite(n)||n<0)||!Number.isFinite(extra)||extra<0)add('تفکیک مقدار دستورها یا مقدار بدون تخصیص معتبر نیست.');
      else{
        if(compareExactQuantity(extra,row.receiptUnallocatedRemainingQuantity??0)>0)add('مقدار بدون تخصیص از ماندهٔ مجاز بیشتر است.');
        if(row.receiptAllocationSlots.some(slot=>{const a=allocations.find(x=>x.orderId===slot.orderId);return !a||compareExactQuantity(purchaseReceiptQuantity(a.quantity),slot.remainingQuantity)>0;}))add('تفکیک دستور از ماندهٔ مجاز بیشتر است.');
        if(compareExactQuantity(exactQuantitySum([...values,extra]),plannedReceiptQuantity(row))!==0)add('جمع تفکیک دستورها و مقدار بدون تخصیص باید برابر بخش برنامه‌ریزی‌شدهٔ این دریافت باشد.');
      }
    }
    if(quantity>0){positive=true;if(row.lotRequired!==false&&!String(row.lotNumber||'').trim())add('Lot / پارت برای مقدار دریافتی الزامی است.');}
  });
  if(!positive)issues.push({target:'purchase-receipt-0',message:'حداقل یک قلم باید مقدار دریافتی مثبت داشته باشد.'});
  return issues;
}
