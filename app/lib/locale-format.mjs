import {formatReportInstant,reportInstantIso} from './report-time.mjs';
export const latinDigits=value=>String(value??'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
export function canonicalNumericText(value){
 if(typeof value!=='string'&&typeof value!=='number')return null;
 let s=latinDigits(value).trim().replace(/٫/g,'.').replace(/^−/,'-');
 if(!s)return '';
 if(/^[+-]?\d{1,3}(?:[,٬]\d{3})+(?:\.\d*)?$/.test(s))s=s.replace(/[,٬]/g,'');
 else if(s.includes('٬'))return null;
 else if(/^[+-]?\d+,\d+$/.test(s))s=s.replace(',','.');
 return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)&&Number.isFinite(Number(s))?s:null;
}
export function inputNumber(value){const s=canonicalNumericText(value);return s===null?NaN:Number(s);}
const numbers=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:10});
export const formatLocalNumber=value=>typeof value==='number'&&Number.isFinite(value)?numbers.format(value):'نامشخص';
const days=new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'});
export function formatBusinessDate(value){
 let s=latinDigits(value).trim();if(!s)return '—';
 const jalali=/^(1[34]\d{2})[/-](\d{1,2})[/-](\d{1,2})$/.exec(s);
 if(jalali)s=`${jalali[1]}/${jalali[2].padStart(2,'0')}/${jalali[3].padStart(2,'0')}`;
 else if(/^\d{4}-\d{2}-\d{2}$/.test(s)){
  const date=new Date(s+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==s)return 'تاریخ نامشخص';
  const p=Object.fromEntries(days.formatToParts(date).map(x=>[x.type,x.value]));s=`${p.year}/${p.month}/${p.day}`;
 }else return 'تاریخ نامشخص';
 return s.replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}
// These fields originate in SQLite CURRENT_TIMESTAMP or explicit ISO instants.
// Naive ISO strings remain unknown; no historical data is rewritten.
export const formatEventTime=value=>formatReportInstant(reportInstantIso(value));
export function formatBusinessTime(value){
 const s=latinDigits(value);if(!s)return '—';
 return /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(s)?s.replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]):'ساعت نامشخص';
}
