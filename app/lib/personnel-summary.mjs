import {leaveBalance,LEAVE_DAY_MINUTES} from "./payroll-leave.mjs";
export const leaveCategoryLabels={annual:'استحقاقی',sick:'استعلاجی',incentive:'تشویقی',absence:'غیبت'};
export function personnelSummary(leaves,advances,opening,from,to){
 const categories=Object.fromEntries(Object.keys(leaveCategoryLabels).map(k=>[k,{days:0,minutes:0}]));
 const annualAfterOpening={days:0,minutes:0};
 for(const row of leaves){
  if(row.status!=='registered')continue;
  const category=row.leaveCategory||'annual';if(!categories[category])throw Error('نوع مرخصی ناشناخته است.');
  let dates=[];try{dates=JSON.parse(row.coveredDates||'[]');}catch{throw Error('تاریخ‌های مرخصی معتبر نیست.');}
  if(!Array.isArray(dates))throw Error('تاریخ‌های مرخصی معتبر نیست.');
  if(!dates.length)dates=[row.leaveDate];
  dates=[...new Set(dates)];
  if(row.leaveType==='hourly')dates=[row.leaveDate];
  for(const date of dates){
   const field=row.leaveType==='hourly'?'minutes':'days',amount=row.leaveType==='hourly'?Number(row.minutes):1;
   if(date>=from&&date<=to)categories[category][field]+=amount;
   if(category==='annual'&&date<=to&&(!opening||date>opening.asOfDate))annualAfterOpening[field]+=amount;
  }
 }
 const applicable=opening&&opening.asOfDate<=to;
 const cumulative=opening&&!applicable?null:leaveBalance(annualAfterOpening.days+(applicable?Number(opening.usedDays):0),annualAfterOpening.minutes+(applicable?Number(opening.usedMinutes):0));
 return {from,to,categories,annualBreakdown:{opening:applicable?{days:Number(opening.usedDays),minutes:Number(opening.usedMinutes)}:{days:0,minutes:0},afterOpening:annualAfterOpening},opening:opening||null,cumulativeAnnual:cumulative?{days:cumulative.days,minutes:cumulative.totalMinutes%LEAVE_DAY_MINUTES}:null,advances:advances.filter(a=>a.requestDate>=from&&a.requestDate<=to).reduce((r,a)=>{r[a.status]=(r[a.status]||0)+Number(a.amount);return r;},{})};
}

export function validSummaryDate(value){
 if(!/^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(value))return false;
 const [year,month,day]=value.split('/').map(Number);
 if(day>(month<=6?31:month<=11?30:29)){
  if(month!==12||day!==30)return false;
  const fmt=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'numeric',day:'numeric',timeZone:'UTC'});
  return Array.from({length:5},(_,i)=>new Date(Date.UTC(year+622,2,18+i))).some(d=>{const p=Object.fromEntries(fmt.formatToParts(d).map(p=>[p.type,p.value]));return +p.year===year&&+p.month===12&&+p.day===30;});
 }
 return true;
}
