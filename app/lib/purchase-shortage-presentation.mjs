import {formatStockQuantity} from './stock-quantity.mjs';

const countUnits=new Set(['عدد','کارتن','بسته','ست']);
const measuredUnits=new Set(['گرم','کیلوگرم','لیتر','میلیلیتر','میلی‌لیتر']);
const measuredNumber=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:3});
/** Only explicit count units round the purchase suggestion; no unit conversion. */
export function purchaseShortageOrderQuantity(quantity,unit){
 return quantity>0&&countUnits.has(unit)?Math.ceil(quantity):quantity;
}
/** Display policy only. Keep positive values below the display precision visible. */
export function purchaseShortageDisplay(quantity,unit){
 if(countUnits.has(unit))return formatStockQuantity(purchaseShortageOrderQuantity(quantity,unit));
 if(!measuredUnits.has(unit))return formatStockQuantity(quantity);
 if(quantity>0&&quantity<.0005)return 'کمتر از ۰٫۰۰۱';
 return measuredNumber.format(quantity);
}
