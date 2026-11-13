"use client";
import {useEffect,useState} from 'react';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {planDeadline} from '../lib/production-plan-deadline.mjs';
import {todayInTehran} from '../lib/factory-integrity.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {formatStockQuantity} from '../lib/stock-quantity.mjs';
type ShortageLine={catalogItemId:string;itemName:string;unit:string;shortage:number;stock?:number;required?:number};
export type PlanShortage={planId:string;complete:boolean;issues?:Array<{reason:string}>;lines:ShortageLine[]};
type Snapshot={revision:unknown;attempt:number;plans:Map<string,PlanShortage>;today:string;error:string};
export function useProductionPlanShortages(revision:unknown,enabled=true){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[attempt,setAttempt]=useState(0),[progress,setProgress]=useState('');
 useEffect(()=>{if(!enabled){setProgress('');return;}const controller=new AbortController();void(async()=>{
  const load=deadlineFetch(fetch,20000,'دریافت کسری قطعات در مهلت مقرر کامل نشد؛ دوباره تلاش کنید.');
  let lastError='';
  for(let n=0;n<2;n++){
   if(controller.signal.aborted)return;
   setProgress(n===0?'در حال محاسبهٔ کسری همهٔ برنامه‌های فعال…':'تلاش دوباره برای دریافت کسری قطعات…');
   try{
    const response=await load('/api/production-plan-shortages',{cache:'no-store',signal:controller.signal}),data=await response.json();
    if(!response.ok)throw Error(data.error||'دریافت کسری قطعات انجام نشد.');
    if(!Array.isArray(data.plans)||typeof data.today!=='string'||data.plans.some((p:PlanShortage)=>typeof p.planId!=='string'||typeof p.complete!=='boolean'||!Array.isArray(p.lines))||new Set(data.plans.map((p:PlanShortage)=>p.planId)).size!==data.plans.length)throw Error('پاسخ کسری قطعات کامل نیست.');
    if(!controller.signal.aborted){setSnapshot({revision,attempt,plans:new Map(data.plans.map((p:PlanShortage)=>[p.planId,p])),today:data.today,error:''});setProgress('');}
    return;
   }catch(error){lastError=error instanceof Error?error.message:'دریافت کسری قطعات انجام نشد.';}
  }
  if(!controller.signal.aborted){setSnapshot({revision,attempt,plans:new Map(),today:todayInTehran(),error:lastError});setProgress('');}
 })();return()=>controller.abort();},[revision,attempt,enabled]);
 const current=snapshot&&snapshot.revision===revision&&snapshot.attempt===attempt?snapshot:null;
 return {plans:current?.plans||new Map<string,PlanShortage>(),today:current?.today||todayInTehran(),loading:enabled&&!current,loadingMessage:enabled&&!current?(progress||'در حال محاسبهٔ کسری همهٔ برنامه‌های فعال…'):'',error:current?.error||'',retry:()=>setAttempt(v=>v+1)};
}
function onHandLine(line:ShortageLine){
 return typeof line.itemName==='string'&&!!line.itemName&&typeof line.unit==='string'&&!!line.unit&&Number.isFinite(line.stock)&&line.stock!>=0;
}
export function OrderPlanShortage({dueDate,today,summary,loading,error,onRefresh,bomChanged=false,loadingMessage}:{dueDate:string;today:string;summary?:PlanShortage;loading:boolean;error:string;onRefresh:()=>void;bomChanged?:boolean;loadingMessage?:string}){
 const lines=Array.isArray(summary?.lines)?summary.lines.filter(onHandLine):[];
 const shortageKnown=!loading&&!error&&summary?.complete===true;
 return <section className="panel" aria-label="کسری قطعات برنامه ماهانه" aria-live="polite">
  <div className="panel-head"><h3>کسری قطعات برنامه ماهانه</h3><button type="button" className="secondary" onClick={onRefresh} disabled={loading}>تازه‌سازی کسری قطعات</button></div>
  <p className="form-hint">پیش از خردکردن، موجودی فعلی قطعات همین برنامه نشان داده می‌شود. این نمایش موجودی را کم یا رزرو نمی‌کند و مختص تعداد این ابلاغ نیست.</p>
  {bomChanged&&<p className="notice">BOM انتخاب‌شده برای ابلاغ با BOM برنامه متفاوت است؛ این موجودی و کسری برای BOM برنامه است و کسری BOM انتخابی را نشان نمی‌دهد.</p>}
  <ProductionPlanShortage dueDate={dueDate} today={today} summary={summary} loading={loading} error={error} loadingMessage={loadingMessage}/>
  {!!lines.length&&<ul className="bom-preview" aria-label="موجودی قطعات برنامه ماهانه">{lines.map((line,index)=><li key={line.catalogItemId+'|'+line.unit+'|'+index}>{line.itemName}: موجودی {formatStockQuantity(line.stock!)} {line.unit}{Number.isFinite(line.required)&&line.required!>=0?<> · نیاز {formatStockQuantity(line.required!)} {line.unit}</>:null}{shortageKnown&&Number.isFinite(line.shortage)&&line.shortage>=0?line.shortage>0?<> · کسری {formatStockQuantity(line.shortage)} {line.unit}</>:<> · کسری ندارد</>:<> · کسری نامشخص</>}</li>)}</ul>}
 </section>;
}
export function ProductionPlanShortage({dueDate,today,summary,loading=false,error='',loadingMessage}:{dueDate:string;today:string;summary?:PlanShortage;loading?:boolean;error?:string;loadingMessage?:string}){
 const deadline=planDeadline(dueDate,today);
 const known=!loading&&!error&&summary?.complete===true&&Array.isArray(summary.lines)&&summary.lines.every(line=>Number.isFinite(line.shortage)&&line.shortage>=0&&typeof line.itemName==='string'&&typeof line.unit==='string'&&!!line.unit);
 const shortages=known?summary!.lines.filter(line=>line.shortage>0):[];
 return <div data-plan-material-shortage>
  <small className="table-subline">مهلت پایان: <bdi dir="ltr">{deadline.date?displayDigits(deadline.date):'نامشخص'}</bdi>{deadline.overdue&&' · موعد گذشته'}</small>
  {loading?<span className="muted" role="status">{loadingMessage||'در حال محاسبهٔ کسری همهٔ برنامه‌های فعال…'}</span>:!known?<><span className="status pending">کسری قطعات: نامشخص</span><small className="table-subline">{error||summary?.issues?.[0]?.reason||'منبع کامل و معتبر کسری قطعات دریافت نشده است.'}</small></>:shortages.length?<><span className="status pending">کسری قطعات</span><ul className="bom-preview">{shortages.map((line,index)=><li key={line.catalogItemId+'|'+line.unit+'|'+index}>{line.itemName}: {formatStockQuantity(line.shortage)} {line.unit}</li>)}</ul></>:<span className="status active">کسری قطعات ندارد</span>}
 </div>;
}
