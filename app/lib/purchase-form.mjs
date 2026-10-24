export function purchaseQuantity(value){
  let raw=String(value??'').trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/٫/g,'.');
  if(/[,،٬\s]/.test(raw)&&!/^\d{1,3}(?:[,،٬ ]\d{3})+(?:\.\d+)?$/.test(raw))return NaN;
  raw=raw.replace(/[,،٬ ]/g,'');
  if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))return NaN;
  const number=Number(raw);return Number.isFinite(number)&&number>0?number:NaN;
}

/** @param {any[]} rows @param {any[]} warehouses */
export function purchaseItemsReview(rows,warehouses){
  const active=new Set(warehouses.filter(row=>row.isActive).map(row=>row.id));
  const issues=[];
  if(!rows.length)return [{target:'purchase-items',message:'حداقل یک قلم خرید اضافه کنید.'}];
  rows.forEach((row,index)=>{
    const label=`ردیف ${(index+1).toLocaleString('fa-IR')}`;
    const add=message=>issues.push({target:`purchase-line-${index}`,message:`${label}: ${message}`});
    if(!String(row.itemName||'').trim())add('نام کالا را وارد کنید.');
    if(!Number.isFinite(purchaseQuantity(row.quantity)))add('مقدار باید عدد مثبت باشد.');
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
  if(status==='under_review')return {index:0,next:'در حال بررسی مدیر؛ مدیر می‌تواند درخواست را ویرایش، تأیید یا رد کند.'};
  const index=purchaseSteps.findIndex(step=>step.status===status);
  return {index,next:status==='rejected'?'درخواست رد شده است؛ گردش ورودی خرید ایجاد نشده.':index>=0?purchaseSteps[index].actor:'وضعیت درخواست مشخص نیست؛ سوابق را بررسی کنید.'};
}
