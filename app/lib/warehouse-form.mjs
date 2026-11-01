import {purchaseQuantity} from './purchase-form.mjs';
import {requiredOutboundStock} from './outbound-stock-quantity.mjs';
export const warehouseQuantity = purchaseQuantity;

/** @param {any} input */
export function warehouseFormReview(input) {
  const issues=[];
  if(!input.warehouses.some(w=>w.id===input.sourceId))issues.push({target:'source',message:'انبار مبدا را از انبارهای مجاز انتخاب کنید.'});
  if(input.transfer && (!input.targets.some(w=>w.id===input.targetId)||input.sourceId===input.targetId))issues.push({target:'target',message:'انبار مقصد فعال و متفاوت از مبدا را انتخاب کنید.'});
  const item=input.items.find(row=>row.id===input.itemId);
  if(!item || (input.stock && item.warehouseId!==input.sourceId))issues.push({target:'item',message:input.stock?'کالا را از فهرست همین انبار و Lot موردنظر انتخاب کنید.':'کالا را از فهرست مرکزی انبار انتخاب کنید.'});
  const quantity=warehouseQuantity(input.quantity);
  const required=Number.isFinite(quantity)&&input.stock?requiredOutboundStock(input.quantity,quantity):quantity;
  if(!Number.isFinite(quantity))issues.push({target:'quantity',message:'مقدار مثبت وارد کنید؛ عدد فارسی و اعشاری قابل ثبت است.'});
  else if(input.stock && item && (!Number.isFinite(Number(item.currentQty))||required>Number(item.currentQty)))issues.push({target:'quantity',message:'مقدار از ماندهٔ همین کالا / Lot بیشتر است.'});
  else if(input.outbound && item?.outboundAvailability?.status==='known' && Number.isFinite(item.outboundAvailability.maxOutboundQty) && required>item.outboundAvailability.maxOutboundQty)issues.push({target:'quantity',message:'مقدار از ماندهٔ آزاد پس از رزرو همین کالا در انبار بیشتر است.'});
  return issues;
}

/** Clear only the confirmed request; keep other handover drafts. */
export function clearDeliveredDraft(draft,lines) {
  const ids=new Set(lines.map(line=>line.id));
  return Object.fromEntries(Object.entries(draft).filter(([id])=>!ids.has(id)));
}
