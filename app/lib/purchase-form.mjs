import {compareExactQuantity} from './purchase-receipts.mjs';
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

const purchaseExplicitCountUnits=new Set(['عدد','کارتن','بسته','ست']);
/** CREATE-only policy. Call with the canonical unit on the server.
 * @param {{unit:string,quantity:unknown}[]} rows
 * @returns {{path:string,target:string,message:string}[]}
 */
export function purchaseCreateQuantityIssues(rows){
 return rows.flatMap((row,index)=>{
  const quantity=typeof row.quantity==='number'?row.quantity:purchaseQuantity(row.quantity);
  return purchaseExplicitCountUnits.has(row.unit)&&Number.isFinite(quantity)&&quantity>0&&!Number.isInteger(quantity)
   ?[{path:`items[${index}].quantity`,target:`purchase-quantity-${index}`,message:`مقدار برای واحد «${row.unit}» باید عدد صحیح باشد.`}]:[];
 });
}

export function purchaseDelayLabel(delay){
 if(delay?.stage==='closed')return 'پیگیری این مرحله پایان یافته است.';
 if(!delay?.known)return 'زمان پیگیری: نامشخص؛ تاریخ معتبر یا تقویم مرحله در دسترس نیست.';
 const fa=n=>Number(n).toLocaleString('fa-IR');
 const start=delay.stage==='delivery'?'از انجام خرید':'از تأیید خرید';
 return `${start}: ${fa(delay.workingDays)} روز کاری · مهلت پیگیری ${fa(delay.thresholdDays)} روز کاری${delay.overdue?delay.overdueDays>0?` · ${fa(delay.overdueDays)} روز کاری پس از موعد`:' · موعد پیگیری رسیده است':''}`;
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
  if(status==='partially_received')return {index:3,next:'دریافت بخشی ثبت شده؛ دریافت مانده با قوام‌زاده است.'};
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
    const remainingQuantity=line?.remainingQuantity??orderedQuantity;
    return {...item,lineId,orderedQuantity,receivedQuantity:line?.receivedQuantity??0,remainingQuantity,orderedQuantityText:line?.orderedQuantityText??String(orderedQuantity),receivedQuantityText:line?.receivedQuantityText??String(line?.receivedQuantity??0),remainingQuantityText:line?.remainingQuantityText??String(remainingQuantity),quantity:line?.remainingQuantityText??String(remainingQuantity),lotNumber:''};
  });
}
export function purchaseReceiptQuantity(value){
  const text=String(value??'').trim();
  if(/^[۰٠0]+(?:[.٫][۰٠0]+)?$/.test(text))return 0;
  if(/^(?:\d+(?:\.\d*)?|\.\d+)[eE][-+]?\d+$/.test(text)){const number=Number(text);return Number.isFinite(number)&&number>=0?number:NaN;}
  return purchaseQuantity(value);
}
export function purchaseReceiptReview(rows){
  const issues=[],seen=new Set();let positive=false;
  rows.forEach((row,index)=>{
    const quantity=purchaseReceiptQuantity(row.quantity),target=`purchase-receipt-${index}`;
    const add=message=>issues.push({target,message:`${row.itemName}: ${message}`});
    if(!row.lineId||seen.has(row.lineId))add('شناسهٔ ردیف معتبر نیست.');seen.add(row.lineId);
    if(!Number.isFinite(quantity)||quantity<0||!Number.isFinite(row.remainingQuantity)||compareExactQuantity(quantity,row.remainingQuantityText??row.remainingQuantity)>0)add('مقدار باید عدد متناهی بین صفر و مانده باشد.');
    if(quantity>0){positive=true;if(!String(row.lotNumber||'').trim())add('Lot / پارت برای مقدار دریافتی الزامی است.');}
  });
  if(!positive)issues.push({target:'purchase-receipt-0',message:'حداقل یک قلم باید مقدار دریافتی مثبت داشته باشد.'});
  return issues;
}
