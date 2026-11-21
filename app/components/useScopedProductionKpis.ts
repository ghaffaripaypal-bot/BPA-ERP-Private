"use client";
import {useEffect,useMemo,useState} from 'react';
import {observeAppLocation,pushAppLocation,replaceAppLocation} from '../lib/app-history.mjs';
import type {PlanningScope} from '../lib/planning-workspace.mjs';
import {scopeFromLocation,scopeQuery,scopeMatches,validScopedKpiResponse} from '../lib/report-plan-scope-client.mjs';

export type ProductLineage={explicit_product_id?:string|null;explicit_master_product_id?:string|null;parent_bom_revision_id:string;parent_product_id:string|null;parent_bom_product_id:string|null;child_orders:Array<{order_id:string;bom_revision_id:string;product_id:string|null;bom_product_id:string|null}>;consistent:boolean};
export type ScopedPlan={id:string;plan_code:string;product_id:string|null;product_name:string;product_resolution?:string;product_lineage?:ProductLineage;period:string;overdue:boolean;target:number|null;produced:number|null;produced_in_period:number|null;scrap:number|null;today_produced:number|null;declaration_ids:string[]};
export type ScopedKpiReport={scope:NonNullable<ReturnType<typeof scopeFromLocation>>;as_of_date:string;complete:boolean;cohort_complete:boolean;totals_basis:string;plan_count:number;target:number|null;produced:number|null;produced_in_period:number|null;overdue:{plan_count:number};plans:ScopedPlan[];product_options:Array<{id:string;name:string}>;issues:Array<{plan_id:string;record_id?:string;reason:string;product_id?:string|null;product_resolution?:string;product_lineage?:ProductLineage}>;definitions:Record<string,string>;unlinked_period_production?:{produced:number;record_count:number;module_healthy:number;module_record_count:number;complete:boolean}|null};

function readScope(search:string){
 try{return {scope:scopeFromLocation(search),defaultPeriod:!new URLSearchParams(search).has('period'),error:''};}
 catch(e){return {scope:null,defaultPeriod:false,error:e instanceof Error?e.message:'دامنه معتبر نیست.'};}
}
const readLocationScope=()=>readScope(typeof location==='undefined'?'':location.search);
const scopeKeys=['period','include_overdue','product_id','product_name'];
function applyScopeParams(url:URL,params:URLSearchParams){
 for(const key of scopeKeys){
  const value=params.get(key);
  if(value===null)url.searchParams.delete(key);
  else url.searchParams.set(key,value);
 }
 for(const key of ['from','to','product'])url.searchParams.delete(key);
}

export function useScopedProductionKpis(enabled:boolean,revision?:unknown,planningScope?:PlanningScope){
 const managed=Boolean(planningScope),product=planningScope?.product,month=planningScope?.month;
 const managedSelection=useMemo(()=>{
  const params=new URLSearchParams();
  if(month)params.set('period',month);
  if(product)params.set('product_name',product);
  return readScope(params.toString());
 },[product,month]);
 const [locationSelection,setSelection]=useState(readLocationScope),[data,setData]=useState<ScopedKpiReport|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0);
 const selection=managed?managedSelection:locationSelection;
 const [loadedKey,setLoadedKey]=useState<string|null>(null);
 // An absent month is a server default. Never pin it to the device's clock.
 const requestParams=new URLSearchParams(selection.scope?scopeQuery(selection.scope):'');
 if(selection.defaultPeriod)requestParams.delete('period');
 const key=requestParams.toString();
 const current=enabled&&!selection.error&&loadedKey===key&&data&&
  (selection.defaultPeriod?scopeMatches(selection.scope?{...selection.scope,period:data.scope.period}:null,data.scope):scopeMatches(selection.scope,data.scope))?data:null;
 const effectiveScope=selection.defaultPeriod?current?.scope||null:selection.scope;
 useEffect(()=>{
  if(!enabled||managed||selection.error||!effectiveScope)return;
  const url=new URL(location.href);
  applyScopeParams(url,new URLSearchParams(scopeQuery(effectiveScope)));
  if(url.href!==location.href)replaceAppLocation(history.state,'',url.pathname+url.search+url.hash);
 },[enabled,managed,selection.error,effectiveScope]);
 useEffect(()=>observeAppLocation(()=>setSelection(readLocationScope())),[]);
 useEffect(()=>{
  if(!enabled||!selection.scope||selection.error){setLoading(false);return;}
  const controller=new AbortController();setLoading(true);setError('');
  void fetch('/api/production-kpis?'+key,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}).then(async response=>{
   const next=await response.json();if(!response.ok)throw Error(next.error||'دریافت گزارش انجام نشد.');
   const expectedScope=selection.defaultPeriod?scopeFromLocation(scopeQuery({...selection.scope,period:next?.scope?.period})):selection.scope;
   if(!validScopedKpiResponse(next,expectedScope))throw Error('پاسخ گزارش کامل یا هم‌دامنه نیست.');
   if(!controller.signal.aborted){setData(next);setLoadedKey(key);}
  }).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'دریافت انجام نشد.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[enabled,key,selection.scope,selection.error,selection.defaultPeriod,attempt,revision]);
 const select=(patch:Record<string,unknown>)=>{
  if(managed)return;
  const params=new URLSearchParams(effectiveScope?scopeQuery(effectiveScope):key);
  for(const [k,v]of Object.entries(patch))params.set(k,String(v));
  if(Object.hasOwn(patch,'product_id'))params.delete('product_name');
  const next=readScope(params.toString());
  if(next.error){setSelection(previous=>({...previous,error:next.error}));return;}
  if(!next.scope)return;
  const url=new URL(location.href),selected=new URLSearchParams(scopeQuery(next.scope));
  if(next.defaultPeriod)selected.delete('period');
  applyScopeParams(url,selected);
  if(url.href===location.href||pushAppLocation(history.state,'',url.pathname+url.search+url.hash))setSelection(next);
 };
 return {scope:effectiveScope,data:current,loading:enabled&&(loading||(!error&&!selection.error&&!current)),error:selection.error||error,select,retry:()=>setAttempt(n=>n+1)};
}
