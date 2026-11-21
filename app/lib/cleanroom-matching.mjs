import {warehouseQuantity} from './warehouse-form.mjs';
const normalize = value => String(value || "").replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[۰-۹]/g, x=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(x))).replace(/\s+/g," ").trim();
function realCode(value) {
  const code=normalize(value);
  return code.length>1 && code!=="بدون کد" ? code : "";
}
export function cleanroomMatches(line, item) {
  if (normalize(line.unit) !== normalize(item.unit)) return false;
  const nameMatch = normalize(line.itemName) === normalize(item.itemName);
  const lineCode=realCode(line.itemCode), itemCode=realCode(item.catalogCode);
  if (lineCode && itemCode) return nameMatch && lineCode.toUpperCase() === itemCode.toUpperCase();
  return nameMatch;
}
/** @param {any} request @param {any[]} stock @param {any} draft */
export function deliveryReview(request, stock, draft) {
  const issues=[], totals=new Map();
  let any=false;
  for(const line of request.lines) {
    const row=draft[line.id];
    if(!row)continue;
    const target=`delivery-${line.id}`;
    if(row.removed){
      any=true;
      if(Number(line.deliveredQty)>0 || line.omitted)issues.push({target,message:`${line.itemName}: ردیف ثبت‌شده قابل حذف نیست.`});
      continue;
    }
    if(String(row.quantity ?? '').trim()==='')continue;
    if(line.omitted || Number(line.deliveredQty)>0){issues.push({target,message:`${line.itemName}: تحویل یا کنارگذاشتن این ردیف قبلاً ثبت شده است.`});continue;}
    any=true;
    const qty=warehouseQuantity(row.quantity);
    const item=stock.find(item=>item.id===(row.inventoryItemId || stock.find(item=>cleanroomMatches(line,item))?.id));
    if(!Number.isFinite(qty)){issues.push({target,message:`${line.itemName}: مقدار مثبت و معتبر وارد کنید.`});continue;}
    if(!item||!cleanroomMatches(line,item)){issues.push({target,message:`${line.itemName}: قلم با نام یا کد و واحد یکسان انتخاب کنید.`});continue;}
    const total=(totals.get(item.id)||0)+qty;totals.set(item.id,total);
    if(!Number.isFinite(Number(item.currentQty))||total>Number(item.currentQty))issues.push({target,message:`${line.itemName}: جمع تحویل از ماندهٔ همین قلم / Lot بیشتر است.`});
  }
  if(!any)issues.push({target:'delivery-start',message:'برای حداقل یک قلم، مقدار واقعی تحویل را وارد کنید یا ردیف را از تحویل کنار بگذارید؛ ردیف‌های خالی باز می‌مانند.'});
  return issues;
}
export function validDelivery(request, stock, draft) {
  return deliveryReview(request,stock,draft).length===0;
}
