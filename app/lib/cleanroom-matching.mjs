import {warehouseQuantity} from './warehouse-form.mjs';
const normalize = value => String(value || "").replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[۰-۹]/g, x=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(x))).replace(/\s+/g," ").trim();
export function cleanroomMatches(line, item) {
  if (normalize(line.unit) !== normalize(item.unit)) return false;
  const code=normalize(line.itemCode);
  return normalize(line.itemName) === normalize(item.itemName) || (code.length>1 && code!=="بدون کد" && code.toUpperCase() === normalize(item.catalogCode).toUpperCase());
}
/** @param {any} request @param {any[]} stock @param {any} draft */
export function deliveryReview(request, stock, draft) {
  const issues=[], totals=new Map();
  let any=false;
  for(const line of request.lines) {
    const row=draft[line.id];
    if(!row || String(row.quantity).trim()==='')continue;
    any=true;
    const qty=warehouseQuantity(row.quantity);
    const item=stock.find(item=>item.id===(row.inventoryItemId || stock.find(item=>cleanroomMatches(line,item))?.id));
    const target=`delivery-${line.id}`;
    if(!Number.isFinite(qty)){issues.push({target,message:`${line.itemName}: مقدار مثبت و معتبر وارد کنید.`});continue;}
    if(!item||!cleanroomMatches(line,item)){issues.push({target,message:`${line.itemName}: قلم با نام یا کد و واحد یکسان انتخاب کنید.`});continue;}
    const total=(totals.get(item.id)||0)+qty;totals.set(item.id,total);
    if(!Number.isFinite(Number(item.currentQty))||total>Number(item.currentQty))issues.push({target,message:`${line.itemName}: جمع تحویل از ماندهٔ همین قلم / Lot بیشتر است.`});
    if(Number(line.requestedQty)>0 && qty>Number(line.requestedQty)-Number(line.deliveredQty))issues.push({target,message:`${line.itemName}: مقدار از ماندهٔ درخواست بیشتر است.`});
    if(Number(line.requestedQty)===0 && Number(line.deliveredQty)>0)issues.push({target,message:`${line.itemName}: تحویل این ردیف قبلاً ثبت شده است.`});
  }
  if(!any)issues.push({target:'delivery-start',message:'برای حداقل یک قلم، مقدار واقعی تحویل را وارد کنید؛ ردیف‌های خالی در این تحویل ثبت نمی‌شوند.'});
  return issues;
}
export function validDelivery(request, stock, draft) {
  return deliveryReview(request,stock,draft).length===0;
}
