import {packagingMaterialKind,packagingUnit,calculatePackagingConsumption,PackagingInputError} from './packaging-consumption.mjs';
import {calculateHandoffLabelQuantity,isDaneshDeferredLine} from './assembly-label-handoff.mjs';
import {isAuthenticityBomLine} from './bom-authenticity-policy.mjs';
import {safeBomAmount} from './bom-amount.mjs';
export const PHYSICAL_PACKAGING_VERSION='physical-packaging-14050806-v1';
// An explicit BOM annotation takes precedence; carton labels stay with cartons.
export function physicalPackagingStage(line){
 const notes=String(line.notes||'');
 if(/packingStage\s*[:=]\s*carton/i.test(notes))return 'carton';
 if(/packingStage\s*[:=]\s*product/i.test(notes))return 'product';
 if(packagingMaterialKind(line)==='carton'||/(?:لیبل|برچسب|label).*?(?:کارتن|carton)|(?:کارتن|carton).*?(?:لیبل|برچسب|label)/i.test(line.itemName||''))return 'carton';
 return 'product';
}
/** @template T @param {T[]} lines @returns {{product:T[],carton:T[]}} */
export const splitPhysicalPackaging=lines=>({product:lines.filter(l=>physicalPackagingStage(l)==='product'),carton:lines.filter(l=>physicalPackagingStage(l)==='carton')});

/** @template {{id:string,itemName:string,itemCode?:string,catalogItemId?:string,catalogCode?:string,catalogName?:string,notes?:string}} T
 * @param {T[]} lines
 */
export function newPhysicalPackagingRequirements(lines){
 const included=[],authenticityExcludedBomLineIds=[];
 for(const line of lines){
  if(isAuthenticityBomLine(line))authenticityExcludedBomLineIds.push(line.id);
  else if(isDaneshDeferredLine(line))included.push(line);
 }
 return {...splitPhysicalPackaging(included),authenticityExcludedBomLineIds};
}

// The immutable recipe must be executable before the first custody deduction.
// Availability belongs to the later warehouse; definitions cannot wait for it.
export function validateDeferredPackagingLines(lines,count,catalogItems,productName=''){
 return lines.map(line=>{
  const candidates=catalogItems.filter(c=>c.isActive!==0&&(line.catalogItemId?c.id===line.catalogItemId:line.itemCode?c.code.toUpperCase()===line.itemCode.toUpperCase():c.name===line.itemName));
  if(candidates.length!==1)throw new PackagingInputError(`نگاشت فعال و یکتای قلم مرحله کارتن «${line.itemName}» مشخص نیست؛ BOM را تکمیل کنید.`);
  const catalog=candidates[0];
  if(catalogItems.filter(c=>c.isActive!==0&&c.code.toUpperCase()===catalog.code.toUpperCase()).length!==1||line.itemCode&&catalog.code.toUpperCase()!==line.itemCode.toUpperCase())throw new PackagingInputError(`هویت قلم مرحله کارتن «${line.itemName}» چندمعنا یا نامنطبق است.`);
  const resolved={...line,catalogItemId:catalog.id,itemCode:catalog.code,productName};
  const parsed=safeBomAmount(resolved,catalogItems);
  if(!parsed.valid||!Number.isFinite(parsed.amount)||parsed.amount<=0)throw new PackagingInputError(`مقدار یا واحد قلم مرحله کارتن «${line.itemName}» معتبر نیست؛ BOM را اصلاح کنید.`);
  if(!['عدد','جعبه','کارتن','بسته','رول','متر','سانتیمتر','کیلوگرم','گرم','لیتر','میلیلیتر'].includes(packagingUnit(catalog.baseUnit)))throw new PackagingInputError(`واحد پایه قلم مرحله کارتن «${line.itemName}» تأیید نشده است.`);
  if(packagingMaterialKind(line)==='carton'){
   if(packagingUnit(line.unit)!==packagingUnit(catalog.baseUnit))throw new PackagingInputError(`واحد کارتن «${line.itemName}» با واحد پایه انبار تطبیق ندارد.`);
   calculatePackagingConsumption([resolved],count);
  }else calculateHandoffLabelQuantity(resolved,count,catalogItems,productName);
  return resolved;
 });
}

export function packagingFreeStockGuard(db,warehouseId,itemName,quantity){return db.prepare(`SELECT CASE WHEN (SELECT COALESCE(SUM(current_qty),0) FROM inventory_items WHERE warehouse_id=? AND item_name=?)-(SELECT COALESCE(SUM(MAX(quantity-fulfilled_qty,0)),0) FROM stock_reservations WHERE warehouse_id=? AND item_name=? AND status='active')>=? THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(warehouseId,itemName,warehouseId,itemName,quantity);}
