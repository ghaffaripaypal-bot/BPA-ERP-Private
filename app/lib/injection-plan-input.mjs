import {latinDigits} from './production-period.mjs';
import {productionDateKey} from './factory-integrity.mjs';
import {parseReportDate,validReportDate} from './daily-work-report.mjs';
import {parseIntegerInput} from './integer-input.mjs';

export function injectionPlanDate(value){
 const raw=latinDigits(value??'').trim().replaceAll('/','-');
 if(Number(raw.slice(0,4))>=1700&&!validReportDate(raw))return '';
 const key=productionDateKey(value);
 return key&&parseReportDate(key)?key:'';
}
export function injectionHours(value){
 const text=latinDigits(value??'').trim().replace('٫','.');
 if(!text)return 0;
 if(!/^\d+(?:\.\d+)?$/.test(text)||!Number.isFinite(Number(text)))throw Error('ساعت باید عدد معتبر و غیرمنفی باشد.');
 if(Number(text)>10000)throw Error('ساعت واردشده از محدودهٔ معتبر بیشتر است.');
 return Math.round(Number(text)*6000)/100;
}
export function normalizeInjectionInput(payload){
 const target=parseIntegerInput(payload.targetCount,1),replacement=parseIntegerInput(payload.replacementTargetCount||0);
 const startDate=injectionPlanDate(payload.startDate),endDate=injectionPlanDate(payload.endDate);
 if(!target.valid||!target.value||!replacement.valid)throw Error('تعداد هدف باید عدد صحیح معتبر باشد.');
 if(!startDate||!endDate||endDate<startDate)throw Error('بازهٔ تاریخ معتبر نیست؛ پایان باید برابر یا پس از شروع باشد.');
 const text=k=>String(payload[k]??'').trim();
 if(!text('weekLabel')||!text('machineCode')||!text('moldCode')||!text('partName')||!text('productName'))throw Error('هفته، دستگاه، قالب و قطعه الزامی است.');
 if(text('replacementMoldCode')){
  if(text('replacementMoldCode')===text('moldCode'))throw Error('قالب جایگزین باید با قالب اصلی متفاوت باشد.');
  if(!replacement.value||!text('replacementMaterialName'))throw Error('تعداد هدف و مادهٔ قالب جایگزین را مشخص کنید.');
 }
 return {...payload,startDate,endDate,targetCount:target.value,replacementTargetCount:replacement.value,
  estimatedMinutes:injectionHours(payload.estimatedHours),availableMinutes:injectionHours(payload.availableHours)};
}
export function injectionCapacity(lines,existing=[],availableMinutes=0){
 const all=[...lines,...existing],unknown=all.filter(l=>!(Number(l.estimatedMinutes)>0)).length;
 const plannedMinutes=all.reduce((n,l)=>n+Math.max(0,Number(l.estimatedMinutes)||0),0);
 return {plannedMinutes,availableMinutes:Number(availableMinutes)||0,unknown,
  exceeded:availableMinutes>0&&plannedMinutes>availableMinutes,
  complete:availableMinutes>0&&unknown===0};
}
