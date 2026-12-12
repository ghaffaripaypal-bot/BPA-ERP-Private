import {reportDate} from './management-report-filters.mjs';
import {moduleStandard} from './production-standards.mjs';
import {isValidJalaliDate} from './production-period.mjs';

// The number formatter in the production form displays at most ten decimals.
export function moduleRateError(minPerHour,maxPerHour,effectiveFrom) {
  if(typeof effectiveFrom!=='string'||!isValidJalaliDate(effectiveFrom))
    return 'تاریخ اجرای شمسی معتبر را بین سال‌های ۱۳۰۰ و ۱۴۹۹ انتخاب کنید.';
  if(![minPerHour,maxPerHour].every(n=>Number.isFinite(n)&&n>0&&n<=Number.MAX_SAFE_INTEGER)||maxPerHour<minPerHour)
    return 'حداقل و حداکثر سالم در ساعت باید مثبت باشند و حداکثر از حداقل کمتر نباشد.';
  if(![minPerHour,maxPerHour].every(n=>Number(n.toFixed(10))===n))
    return 'نرخ را با حداکثر ۱۰ رقم اعشار وارد کنید.';
  return '';
}

// History is scoped to one product at the API boundary, oldest to newest.
// This resolver is for a preview or a new snapshot, never for a saved report.
export function effectiveModuleRate(history, productName, option, workDate) {
  const day=reportDate(workDate);
  if(!day || !productName || !option)return undefined;
  const rate=history?.findLast(row=>row.moduleName===option.label && row.effectiveFrom<=day);
  if(rate)return rate;
  const base=moduleStandard(productName,option);
  return base ? {...base,effectiveFrom:''} : undefined;
}
