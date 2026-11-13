import {formatStockQuantity} from './stock-quantity.mjs';

const countUnits=new Set(['عدد','کارتن','بسته','ست']);
const measuredUnits=new Set(['گرم','کیلوگرم','لیتر','میلیلیتر','میلی‌لیتر']);
const measuredNumber=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:3});
/** Shared unit kind for PUR-02, PUR-04 and PUR-06. Countable: عدد, کارتن, بسته, ست. */
export function isPurchaseCountUnit(unit){
 return countUnits.has(unit);
}
/** Owner policy 13 Nov 2026 option A: countable units ceil, weight/measure stay exact. No unit conversion. */
export function purchaseShortageOrderQuantity(quantity,unit){
 return quantity>0&&isPurchaseCountUnit(unit)?Math.ceil(quantity):quantity;
}
/** Display policy only. Keep positive values below the display precision visible. */
export function purchaseShortageDisplay(quantity,unit){
 if(isPurchaseCountUnit(unit))return formatStockQuantity(purchaseShortageOrderQuantity(quantity,unit));
 if(!measuredUnits.has(unit))return formatStockQuantity(quantity);
 if(quantity>0&&quantity<.0005)return 'کمتر از ۰٫۰۰۱';
 return measuredNumber.format(quantity);
}
