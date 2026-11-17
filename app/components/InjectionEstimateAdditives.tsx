import {formatStockQuantity as number} from '../lib/stock-quantity.mjs';
const recorded=(value:number)=>String(value).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
type Observation={date?:string|null;color?:{status?:string;name?:string|null;producedName?:string|null;detailsName?:string|null;requestedName?:string|null;deliveredName?:string|null;code?:string|null;materialRequestedKg?:number|null;percent?:number|null;requestedKg?:number|null;deliveredGrams?:number|null;ratioStatus?:string;requestStatus?:string;deliveryStatus?:string};softener?:{status?:string;grams?:number|null}};
type Estimate={additiveObservations?:Observation[];additiveWarning?:string|null};

// These values are historical observations, not a scaled recipe or a stock write.
export function InjectionEstimateAdditives({estimate}:{estimate:Estimate}){
 const observations=Array.isArray(estimate.additiveObservations)?estimate.additiveObservations:[];
 if(!observations.length)return <>نامشخص</>;
 return <details><summary>مشاهدهٔ رنگ و افزودنی در {number(observations.length)} سابقه{estimate.additiveWarning?' · نیازمند بررسی':''}</summary>{estimate.additiveWarning&&<p>{estimate.additiveWarning}</p>}<ul>{observations.map((entry:Observation,index:number)=>{
  const c=entry.color||{},s=entry.softener||{};
  return <li key={`${entry.date||'record'}-${index}`}>
   <strong>آمار تزریق {entry.date||'تاریخ نامشخص'}</strong> · رنگ: {c.status==='none'?'بدون رنگ':c.status==='recorded'?(c.name||'نامشخص'):'نامشخص یا دارای تناقض'}
   {c.producedName&&<small className="table-subline">رنگ ثبت‌شده در آمار: {c.producedName}</small>}
   {c.detailsName&&c.detailsName!==c.producedName&&<small className="table-subline">شرح آمار: {c.detailsName}</small>}
   {c.requestedName&&<small className="table-subline">رنگ درخواست‌شده: {c.requestedName}</small>}
   {c.deliveredName&&<small className="table-subline">رنگ تحویلی ثبت‌شده: {c.deliveredName}</small>}
   {c.code&&<small className="table-subline">کد ثبت‌شده: {c.code}</small>}
   <small className="table-subline">مادهٔ درخواست‌شده: {c.materialRequestedKg==null?'نامشخص':`${recorded(c.materialRequestedKg)} کیلوگرم`} · درصد رنگ درخواست‌شده: {c.percent==null?'نامشخص':recorded(c.percent)} · رنگ درخواست‌شده: {c.requestedKg==null?'نامشخص':`${recorded(c.requestedKg)} کیلوگرم`} · رنگ تحویلی ثبت‌شده: {c.deliveredGrams==null?'نامشخص':`${recorded(c.deliveredGrams)} گرم`}</small>
   {c.ratioStatus==='contradiction'&&<small className="table-subline">هشدار: درصد و مقدار رنگ درخواست با مقدار ماده سازگار نیستند.</small>}
   {c.ratioStatus==='unknown'&&<small className="table-subline">نسبت رنگ به ماده به علت اطلاعات ناکافی قابل بررسی نیست.</small>}
   <small className="table-subline">وضعیت درخواست رنگ: {c.requestStatus==='recorded'?'ثبت‌شده':c.requestStatus==='none'?'بدون رنگ':'نامشخص'} · وضعیت تحویل رنگ: {c.deliveryStatus==='recorded'?'ثبت‌شده':c.deliveryStatus==='none'?'بدون رنگ':c.deliveryStatus==='contradiction'?'متناقض؛ بررسی لازم است':'نامشخص؛ بررسی لازم است'}</small>
   <small className="table-subline">نرم‌کننده: {s.status==='none'?'ثبت‌شده صفر':s.status==='recorded'&&s.grams!=null?`${recorded(s.grams)} گرم`:'نامشخص'}</small>
  </li>;
 })}</ul></details>;
}
