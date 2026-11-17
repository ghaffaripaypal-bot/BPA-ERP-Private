import { normalizeModuleText } from "./module-context.mjs";
import {isReadyProduct,isReadyAuthenticityLine} from './ready-product-identity.mjs';
import {safeBomAmount} from './bom-amount.mjs';

// Report evidence gaps; never guess catalog identities or conversion factors.
export function bomReadiness(lines = [], catalogItems = [], {productCode=''} = {}) {
  const catalog = new Map(catalogItems.map(item => [item.id, item]));
  const sections = new Set(lines.map(line => normalizeModuleText(line.section)).filter(Boolean));
  return lines.flatMap(line => {
    const reasons = [];
    const item = catalog.get(line.catalogItemId);
    if(isReadyProduct({code:productCode})){
      const authenticity=isReadyAuthenticityLine(productCode,line);
      if(!authenticity&&(!line.catalogItemId||!item))reasons.push('اتصال به کالای فعال انبار مشخص نشده است.');
      if(!authenticity&&/اصالت/.test(String(line.itemName||'')))reasons.push('برچسب اصالت این محصول غیرانباری است؛ کد محصول دیگر مجاز نیست.');
      const parsed=safeBomAmount({...line,productCode},authenticity?[]:catalogItems);
      if(!parsed.valid||!Number.isFinite(parsed.amount)||parsed.amount<=0||authenticity&&normalizeModuleText(line.unit)!=='عدد')reasons.push(parsed.reason||'مقدار و واحد معتبر و مثبت را تعیین کنید.');
      return reasons.length?[{id:line.id,section:line.section,itemName:line.itemName,reasons}]:[];
    }
    const isStageInput = sections.has(normalizeModuleText(line.itemName));
    if (!line.catalogItemId && !isStageInput) reasons.push("اتصال به کالای انبار مشخص نشده است.");
    if (line.catalogItemId && !item) reasons.push("کالای متصل در فهرست قابل دسترس انبار موجود نیست.");
    const amount = safeBomAmount({...line,productCode}, catalogItems);
    if (item && normalizeModuleText(line.unit) !== normalizeModuleText(item.baseUnit) && !(amount.valid && (amount.conversion || amount.unitBasis === 'SI'))) reasons.push("واحد BOM با واحد پایه کالای انبار یکسان نیست؛ مقدار و ضریب تبدیل باید بررسی شوند.");
    if (!amount.valid || !Number.isFinite(amount.amount)) reasons.push("مقدار شامل متن، واحد یا فرمول نامشخص است؛ مقدار عددی و تبدیل واحد باید تعیین شوند.");
    return reasons.length ? [{ id: line.id, section: line.section, itemName: line.itemName, reasons }] : [];
  });
}

export function traceEvidenceGaps({ productName, hasProduction, hasMovements, hasConsumption }) {
  const gaps = [];
  if (!productName || productName === "نامشخص") gaps.push("هویت محصول از اسناد مرتبط مشخص نشده است؛ نام قلم انبار به‌تنهایی هویت محصول نهایی را تعیین نمی‌کند.");
  if (!hasProduction) gaps.push("رکورد تولید متصل به این LOT پیدا نشد؛ رویداد انبار به‌تنهایی زنجیره ساخت را کامل نمی‌کند.");
  if (!hasConsumption) gaps.push(hasMovements
    ? "گردش انبار وجود دارد، اما سند مصرف متصل پیدا نشد؛ این وضعیت به معنی مصرف صفر نیست."
    : "سند مصرف متصل در سوابق موجود پیدا نشد؛ مقدار مصرف از BOM امروز بازسازی نشده است.");
  return gaps;
}
