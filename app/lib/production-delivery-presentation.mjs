import {readLabelHandoff} from './assembly-label-handoff.mjs';

// Display the same custody distinction as the server without changing QC gates.
/** @param {{stapler?:boolean,requiresSource?:boolean,source?:{labelHandoff?:unknown}|null,warehouseName?:string}} options */
export function productionDeliveryPresentation({stapler=false,requiresSource=false,source=null,warehouseName=''}) {
 if(requiresSource&&!source)return {route:'پس از انتخاب منبع تولید مشخص می‌شود',note:'منبع دارای مانده را انتخاب کنید تا مسیر تحویل همان ثبت مشخص شود.'};
 if(readLabelHandoff(source?.labelHandoff))return {route:`QC → ${warehouseName||'انبار بسته‌بندی'} → انبار محصول نهایی`,note:'محصول بدون لیبل برای دریافت، لیبل‌گذاری و تکمیل بسته‌بندی به دانش تحویل می‌شود؛ کنترل‌های QC این مسیر حفظ می‌شوند.'};
 if(stapler)return {route:`QC نهایی → ${warehouseName||'انبار محصول نهایی'}`,note:'این منبع قدیمی در مونتاژ بسته‌بندی شده است و با همان مسیر قبلی به انبار محصول نهایی تحویل می‌شود.'};
 return {route:`QC → ${warehouseName||'انبار بسته‌بندی'} → انبار محصول نهایی`,note:'اعلام تولید و دریافت واقعی مستقل‌اند؛ محصول با Lot همین فرم برای دریافت و بسته‌بندی تحویل می‌شود.'};
}
