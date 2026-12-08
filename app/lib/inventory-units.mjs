/**
 * یک مرجع مشترک برای واحدهایی که فرم‌های انبار، BOM و درخواست کالا نشان می‌دهند.
 * مرجع اصلی «تعاریف پایه» با دستهٔ unit است (`app/api/master-definitions/route.ts` این نام‌ها را seed می‌کند).
 * فهرست ثابت فقط زمانی جایگزین می‌شود که هیچ واحد فعالی در تعاریف پایه نباشد؛ همین فهرست
 * مقادیر seed همان مرجع است تا فرم و اعتبارسنجی سرور یک مجموعه را ببینند.
 */
export const fallbackInventoryUnits = ['عدد', 'گرم', 'کیلوگرم', 'رول', 'بسته'];

/**
 * گزینه‌های واحد را بدون تکرار و با حفظ ترتیب مرجع برمی‌گرداند.
 * @param {(string|null|undefined)[]|null|undefined} names
 * @returns {string[]}
 */
export function inventoryUnitOptions(names) {
  const clean = (names || []).map((name) => String(name ?? '').trim()).filter(Boolean);
  return [...new Set(clean.length ? clean : fallbackInventoryUnits)];
}

/**
 * آیا این مقدار در فهرست واحدهای مجاز است؟ مقایسه روی متن تمیزشده انجام می‌شود.
 * @param {unknown} unit
 * @param {string[]} options
 */
export function isInventoryUnit(unit, options) {
  return options.includes(String(unit ?? '').trim());
}
