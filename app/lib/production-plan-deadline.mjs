import {productionDateKey} from './factory-integrity.mjs';
import {latinDigits,productionMonthForDate,productionPeriod} from './production-period.mjs';
const monthDays=new Map();
function businessDate(value){
 const raw=latinDigits(value||'').trim().replaceAll('-','/');
 if(!/^\d{4}\/\d{2}\/\d{2}$/.test(raw))return '';
 if(/^\d{4}\/\d{2}\/\d{2}$/.test(raw)&&Number(raw.slice(0,4))>=1700){const d=new Date(raw.replaceAll('/','-')+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10).replaceAll('-','/')!==raw)return '';}
 const key=productionDateKey(raw);if(!key)return '';
 const month=key.slice(0,7);if(!monthDays.has(month)){try{const p=productionPeriod(productionMonthForDate(key));monthDays.set(month,(Date.parse(p.gregorianEnd.replaceAll('/','-'))-Date.parse(p.gregorianStart.replaceAll('/','-')))/86400000);}catch{return '';}}
 return Number(key.slice(8))<=monthDays.get(month)?key:'';
}
export function planDeadline(value,today){const date=businessDate(value),day=businessDate(today);return {date,overdue:date&&day?date<day:null};}
