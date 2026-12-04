import {latinDigits,productionMonthForDate,productionPeriod} from './production-period.mjs';

export const OPEN_CLEANROOM_STATES=['requested','partially_delivered'];
export const OPEN_PURCHASE_STATES=['pending','under_review','approved','purchasing','awaiting_confirmation','purchased'];
export function openStateSql(kind,column='status'){
 if(!/^[a-z_][a-z0-9_.]*$/i.test(column))throw Error('Invalid status column');
 const states=kind==='cleanroom'?OPEN_CLEANROOM_STATES:kind==='purchase'?OPEN_PURCHASE_STATES:null;
 if(!states)throw Error('Unknown workflow');
 return `${column} IN (${states.map(state=>`'${state}'`).join(',')})`;
}
// Module consumption and compensation both use production_consume with a signed quantity.
const legacyDebitTypes=['out','count_adjustment_out','ledger_baseline_out'];
export function ledgerSignedQuantity(type,quantity){
 return legacyDebitTypes.includes(type)?-Math.abs(quantity):quantity;
}
export function ledgerSignedSql(prefix=''){
 const q=prefix+'quantity',type=prefix+'movement_type';
 return `CASE WHEN ${type} IN (${legacyDebitTypes.map(name=>"'"+name+"'").join(',')}) THEN -ABS(${q}) ELSE ${q} END`;
}
export function traceableLot(value){return !['','—','-','بدون','نامشخص'].includes(String(value||'').trim());}
export function productionDateKey(value){
 let key=latinDigits(value||'').trim().slice(0,10).replaceAll('-','/');
 if(!/^\d{4}\/\d{2}\/\d{2}$/.test(key))return '';
 if(Number(key.slice(0,4))>=1700){
  const date=new Date(key.replaceAll('/','-')+'T00:00:00Z');
  if(!Number.isFinite(date.getTime()))return '';
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'}).formatToParts(date).map(p=>[p.type,p.value]));
  key=`${parts.year}/${parts.month}/${parts.day}`;
 }
 const [y,m,d]=key.split('/').map(Number);
 return y>=1200&&y<=1600&&m>=1&&m<=12&&d>=1&&d<=(m<=6?31:30)?key:'';
}
export function todayInTehran(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'}).formatToParts(now).map(p=>[p.type,p.value]));
 return `${p.year}/${p.month}/${p.day}`;
}
export function actualDateError(value,start='',now=new Date()){
 const date=productionDateKey(value),first=productionDateKey(start);
 if(!date)return 'تاریخ واقعی معتبر نیست.';
 if(date>todayInTehran(now))return 'تاریخ ثبت واقعی نمی‌تواند در آینده باشد؛ تاریخ برنامه‌ریزی را در دستور کار ثبت کنید.';
 if(first&&date<first)return 'تاریخ تولید نمی‌تواند پیش از تاریخ شروع دستور کار باشد؛ ابتدا تاریخ دستور را با مجوز اصلاح کنید.';
 return '';
}
export function orderCompletionDateError(value,actualDates,now=new Date()){
 const invalid=actualDateError(value,'',now);if(invalid)return invalid;
 const dates=actualDates.map(productionDateKey);
 if(dates.some(date=>!date))return 'یکی از تاریخ‌های واقعی تولید نامعتبر است؛ پیش از بستن دستور بررسی شود.';
 const latest=dates.sort().at(-1);
 return latest&&productionDateKey(value)<latest?'تاریخ پایان واقعی نمی‌تواند قبل از آخرین آمار تولید ثبت‌شده باشد.':'';
}
export function planCalendarIssue(plan){
 const start=productionDateKey(plan.startDate),end=productionDateKey(plan.dueDate);
 if(!start||!end||end<start)return 'بازهٔ تاریخ برنامه نامعتبر است.';
 try{const raw=latinDigits(plan.planMonth||'').trim();const month=/^\d{4}\/\d{2}$/.test(raw)?productionMonthForDate(raw+'/01'):raw;const period=productionPeriod(month);return start<period.start||end>=period.end?'ماه برنامه با بازهٔ اجرا متفاوت است؛ انتقال یا اشتباه تاریخ باید تعیین تکلیف شود.':'';}catch{return 'ماه برنامه نامعتبر است.';}
}
export function backupHealth(rows,now=new Date()){
 const parse=value=>Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/.test(String(value))?String(value):String(value).replace(' ','T')+'Z');
 const expected=new Date(now);expected.setUTCHours(21,0,0,0);if(expected>now)expected.setUTCDate(expected.getUTCDate()-1);
 const successes=rows.filter(r=>r.action==='auto_export'&&Number.isFinite(parse(r.createdAt))).sort((a,b)=>parse(b.createdAt)-parse(a.createdAt));
 const failures=rows.filter(r=>r.action==='auto_export_failed'&&Number.isFinite(parse(r.createdAt))).sort((a,b)=>parse(b.createdAt)-parse(a.createdAt));
 const lastSuccess=successes[0]?.createdAt||'',lastFailure=failures[0]?.createdAt||'';
 const status=lastFailure&&(!lastSuccess||parse(lastFailure)>parse(lastSuccess))?'failed':lastSuccess&&parse(lastSuccess)>=expected.getTime()?'healthy':now.getTime()-expected.getTime()<30*60000?'pending':'overdue';
 return {status,lastSuccess,lastFailure,expectedAt:expected.toISOString(),schedule:'۰۰:۳۰ به وقت تهران',message:{healthy:'پشتیبان روزانهٔ مورد انتظار با موفقیت ثبت شده است.',pending:'زمان اجرای پشتیبان رسیده؛ تا پایان مهلت اجرا منتظر نتیجه هستیم.',failed:'آخرین تلاش پشتیبان خودکار شکست خورده است؛ بررسی مدیر لازم است.',overdue:'پس از زمان برنامه‌ریزی‌شده، پشتیبان روزانهٔ موفق ثبت نشده است؛ بررسی مدیر لازم است.'}[status]};
}
