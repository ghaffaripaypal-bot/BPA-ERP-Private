import {latinDigits} from './production-period.mjs';
import {ProductionRevisionError} from './production-revision-error.mjs';
import {injectionConsumption} from './injection-consumption.mjs';
export const injectionStopReasons=['technical_machine','quality_stop','other'];
const fail=message=>{throw new ProductionRevisionError(message,400);};
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
function details(value){if(value===undefined||value===null||value==='')return {};let parsed=value;if(typeof value==='string'){try{parsed=JSON.parse(value);}catch{fail('جزئیات تزریق باید JSON معتبر باشد.');}}if(!object(parsed))fail('ساختار جزئیات تزریق معتبر نیست.');return parsed;}
function text(value,label,max=240){if(value!==undefined&&value!==null&&!['string','number'].includes(typeof value))fail(`${label} معتبر نیست.`);const result=String(value??'').trim();if(result.length>max)fail(`${label} بیشتر از حد مجاز است.`);return result;}
export function injectionOperationDetails(input,stored={},context={}){
 const previous=details(stored),supplied=details(input.operationDetails);
 const previousInjection=object(previous.injection)?previous.injection:{};
 const incoming=object(supplied.injection)?supplied.injection:{};
 const next={...previousInjection};
 // Preserve pre-existing weight evidence without converting or inventing it.
 for(const key of ['scrapPartWeightKg','runnerScrapKg','clumpKg','returnedMaterialKg','polystyreneKg'])if(input[key]!==undefined||incoming[key]!==undefined)next[key]=input[key]??incoming[key];
 let basis=input.injectionConsumption!==undefined?input.injectionConsumption:incoming.consumption!==undefined?incoming.consumption:previousInjection.consumption;
 if(typeof basis==='string'){try{basis=JSON.parse(basis);}catch{fail('مبنای محاسبهٔ مصرف تزریق معتبر نیست.');}}
 if(previousInjection.consumption&&basis==null)fail('مبنای مصرف ثبت‌شده قابل حذف نیست.');
 if(basis!==undefined){
  const result=injectionConsumption(basis,context.counts??input);
  next.consumption=result;next.runnerScrapKg=result.runnerScrapKg;next.clumpKg=result.clumpKg;next.scrapPartWeightKg=result.rejectMassKg;
 }
 const own=(key,fallback)=>input[key]!==undefined?input[key]:incoming[key]!==undefined?incoming[key]:previousInjection[key]!==undefined?previousInjection[key]:fallback;
 next.colorName=text(own('colorName',context.colorName??''),'رنگ توصیفی');
 next.masterbatchName=text(own('masterbatchName',''),'مستربچ توصیفی');
 const rows=own('machineStops',[]);
 if(!Array.isArray(rows)||rows.length>100)fail('فهرست توقف‌های دستگاه معتبر نیست.');
 next.machineStops=rows.map(row=>{
  if(!object(row)||!['number','string'].includes(typeof row.minutes))fail('مدت توقف باید دقیقهٔ صحیح و نامنفی باشد.');
  const raw=latinDigits(String(row.minutes)).trim(),minutes=Number(raw);
  if(!/^\d+$/.test(raw)||!Number.isSafeInteger(minutes)||minutes<0)fail('مدت توقف باید دقیقهٔ صحیح و نامنفی باشد.');
  const reason=String(row.reason??'');if(!injectionStopReasons.includes(reason))fail('علت توقف را از فهرست مشخص‌شده انتخاب کنید.');
  const notes=text(row.notes,'توضیح توقف',1000);if(reason==='other'&&!notes)fail('برای علت «سایر»، توضیح توقف الزامی است.');
  return {minutes,reason,notes};
 });
 next.totalDowntimeMinutes=next.machineStops.reduce((sum,row)=>sum+row.minutes,0);
 if(!Number.isSafeInteger(next.totalDowntimeMinutes))fail('جمع مدت توقف معتبر نیست.');
 const start=latinDigits(String(context.startTime??input.startTime??'')).trim(),end=latinDigits(String(context.endTime??input.endTime??'')).trim();
 if(start&&end){
  if(![start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||start===end)fail('ساعت شروع و پایان برای بررسی توقف باید معتبر و متفاوت باشد.');
  const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const duration=(minutes(end)-minutes(start)+1440)%1440;
  if(next.totalDowntimeMinutes>duration)fail('جمع توقف‌ها از مدت کار ثبت‌شده بیشتر است.');
 }
 return {...previous,injection:next};
}
