"use client";
import {useEffect,useState} from 'react';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {planDeadline} from '../lib/production-plan-deadline.mjs';
import {todayInTehran} from '../lib/factory-integrity.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {formatStockQuantity} from '../lib/stock-quantity.mjs';
type ShortageLine={catalogItemId:string;itemName:string;unit:string;shortage:number};
export type PlanShortage={planId:string;complete:boolean;issues?:Array<{reason:string}>;lines:ShortageLine[]};
type Snapshot={revision:unknown;attempt:number;plans:Map<string,PlanShortage>;today:string;error:string};
export function useProductionPlanShortages(revision:unknown){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{const controller=new AbortController();void(async()=>{try{
  const response=await deadlineFetch(fetch,20000,'دریافت کسری قطعات در مهلت مقرر کامل نشد؛ دوباره تلاش کنید.')('/api/production-plan-shortages',{cache:'no-store',signal:controller.signal}),data=await response.json();
  if(!response.ok)throw Error(data.error||'دریافت کسری قطعات انجام نشد.');
  if(!Array.isArray(data.plans)||typeof data.today!=='string'||data.plans.some((p:PlanShortage)=>typeof p.planId!=='string'||typeof p.complete!=='boolean'||!Array.isArray(p.lines))||new Set(data.plans.map((p:PlanShortage)=>p.planId)).size!==data.plans.length)throw Error('پاسخ کسری قطعات کامل نیست.');
  if(!controller.signal.aborted)setSnapshot({revision,attempt,plans:new Map(data.plans.map((p:PlanShortage)=>[p.planId,p])),today:data.today,error:''});
 }catch(error){if(!controller.signal.aborted)setSnapshot({revision,attempt,plans:new Map(),today:todayInTehran(),error:error instanceof Error?error.message:'دریافت کسری قطعات انجام نشد.'});}})();return()=>controller.abort();},[revision,attempt]);
 const current=snapshot&&snapshot.revision===revision&&snapshot.attempt===attempt?snapshot:null;
 return {plans:current?.plans||new Map<string,PlanShortage>(),today:current?.today||todayInTehran(),loading:!current,error:current?.error||'',retry:()=>setAttempt(v=>v+1)};
}
export function ProductionPlanShortage({dueDate,today,summary,loading=false,error=''}:{dueDate:string;today:string;summary?:PlanShortage;loading?:boolean;error?:string}){
 const deadline=planDeadline(dueDate,today);
 const known=!loading&&!error&&summary?.complete===true&&Array.isArray(summary.lines)&&summary.lines.every(line=>Number.isFinite(line.shortage)&&line.shortage>=0&&typeof line.itemName==='string'&&typeof line.unit==='string'&&!!line.unit);
 const shortages=known?summary!.lines.filter(line=>line.shortage>0):[];
 return <div data-plan-material-shortage>
  <small className="table-subline">مهلت پایان: <bdi dir="ltr">{deadline.date?displayDigits(deadline.date):'نامشخص'}</bdi>{deadline.overdue&&' · موعد گذشته'}</small>
  {loading?<span className="muted">دریافت کسری قطعات…</span>:!known?<><span className="status pending">کسری قطعات: نامشخص</span><small className="table-subline">{error||summary?.issues?.[0]?.reason||'منبع کامل و معتبر کسری قطعات دریافت نشده است.'}</small></>:shortages.length?<><span className="status pending">کسری قطعات</span><ul className="bom-preview">{shortages.map((line,index)=><li key={line.catalogItemId+'|'+line.unit+'|'+index}>{line.itemName}: {formatStockQuantity(line.shortage)} {line.unit}</li>)}</ul></>:<span className="status active">کسری قطعات ندارد</span>}
 </div>;
}
