import {formatStockQuantity as number} from '../lib/stock-quantity.mjs';

// These values are historical observations, not a scaled recipe or a stock write.
export function InjectionEstimateAdditives({estimate}:{estimate:any}){
 const observations=Array.isArray(estimate.additiveObservations)?estimate.additiveObservations:[];
 if(!observations.length)return <>نامشخص</>;
 return <details><summary>مشاهدهٔ رنگ و افزودنی در {number(observations.length)} سابقه{estimate.additiveWarning?' · نیازمند بررسی':''}</summary>{estimate.additiveWarning&&<p>{estimate.additiveWarning}</p>}<ul>{observations.map((entry:any,index:number)=>{
  const c=entry.color||{},s=entry.softener||{};
  return <li key={`${entry.date||'record'}-${index}`}>
   <strong>آمار تزریق {entry.date||'تاریخ نامشخص'}</strong> · رنگ: {c.status==='none'?'بدون رنگ':c.status==='recorded'?(c.name||'نامشخص'):'نامشخص یا دارای تناقض'}
   {c.producedName&&<small className="table-subline">رنگ ثبت‌شده در آمار: {c.producedName}</small>}
   {c.detailsName&&c.detailsName!==c.producedName&&<small className="table-subline">شرح آمار: {c.detailsName}</small>}
   {c.requestedName&&<small className="table-subline">رنگ درخواست‌شده: {c.requestedName}</small>}
   {c.deliveredName&&<small className="table-subline">رنگ تحویلی ثبت‌شده: {c.deliveredName}</small>}
   {c.code&&<small className="table-subline">کد ثبت‌شده: {c.code}</small>}
   <small className="table-subline">درصد درخواست: {c.percent==null?'نامشخص':number(c.percent)} · مقدار درخواست: {c.requestedKg==null?'نامشخص':`${number(c.requestedKg)} کیلوگرم`} · مقدار تحویلی: {c.deliveredGrams==null?'نامشخص':`${number(c.deliveredGrams)} گرم`}</small>
   <small className="table-subline">نرم‌کننده: {s.status==='none'?'ثبت‌شده صفر':s.status==='recorded'?`${number(s.grams)} گرم`:'نامشخص'}</small>
  </li>;
 })}</ul></details>;
}
