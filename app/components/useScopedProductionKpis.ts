"use client";
import {useEffect,useState} from 'react';
import {scopeFromLocation,scopeQuery,scopeMatches,validScopedKpiResponse} from '../lib/report-plan-scope-client.mjs';

export type ProductLineage={explicit_product_id?:string|null;explicit_master_product_id?:string|null;parent_bom_revision_id:string;parent_product_id:string|null;parent_bom_product_id:string|null;child_orders:Array<{order_id:string;bom_revision_id:string;product_id:string|null;bom_product_id:string|null}>;consistent:boolean};
export type ScopedPlan={id:string;plan_code:string;product_id:string|null;product_name:string;product_resolution?:string;product_lineage?:ProductLineage;period:string;overdue:boolean;target:number|null;produced:number|null;produced_in_period:number|null;scrap:number|null;today_produced:number|null;declaration_ids:string[]};
export type ScopedKpiReport={scope:NonNullable<ReturnType<typeof scopeFromLocation>>;as_of_date:string;complete:boolean;cohort_complete:boolean;totals_basis:string;plan_count:number;target:number|null;produced:number|null;produced_in_period:number|null;overdue:{plan_count:number};plans:ScopedPlan[];product_options:Array<{id:string;name:string}>;issues:Array<{plan_id:string;record_id?:string;reason:string;product_id?:string|null;product_resolution?:string;product_lineage?:ProductLineage}>;definitions:Record<string,string>};

export function useScopedProductionKpis(enabled:boolean,revision?:unknown){
 const read=()=>{try{const search=typeof location==='undefined'?'':location.search;return {scope:scopeFromLocation(search),defaultPeriod:!new URLSearchParams(search).has('period'),error:''};}catch(e){return {scope:null,defaultPeriod:false,error:e instanceof Error?e.message:'دامنه معتبر نیست.'};}};
 const [selection,setSelection]=useState(read),[data,setData]=useState<ScopedKpiReport|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0);
 const [loadedKey,setLoadedKey]=useState<string|null>(null);
 // An absent month is a server default. Never pin it to the device's clock.
 const requestParams=new URLSearchParams(selection.scope?scopeQuery(selection.scope):'');
 if(selection.defaultPeriod)requestParams.delete('period');
 const key=requestParams.toString();
 const current=enabled&&!selection.error&&loadedKey===key&&data&&
  (selection.defaultPeriod?data.scope.include_overdue===selection.scope?.include_overdue&&data.scope.product_id===selection.scope?.product_id:scopeMatches(selection.scope,data.scope))?data:null;
 const effectiveScope=selection.defaultPeriod?current?.scope||null:selection.scope;
 useEffect(()=>{
  if(!enabled||selection.error||!effectiveScope)return;
  const url=new URL(location.href),params=new URLSearchParams(scopeQuery(effectiveScope));
  for(const k of ['period','include_overdue','product_id'])url.searchParams.set(k,params.get(k)||'');
  for(const k of ['from','to','product'])url.searchParams.delete(k);
  history.replaceState(history.state,'',url);
 },[enabled,selection.error,effectiveScope]);
 useEffect(()=>{const restore=()=>setSelection(read());window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[]);
 useEffect(()=>{
  if(!enabled||!selection.scope||selection.error){setLoading(false);return;}
  const controller=new AbortController();setLoading(true);setData(null);setError('');
  void fetch('/api/production-kpis?'+key,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}).then(async response=>{
   const next=await response.json();if(!response.ok)throw Error(next.error||'دریافت گزارش انجام نشد.');
   const expectedScope=selection.defaultPeriod?scopeFromLocation(scopeQuery({...selection.scope,period:next?.scope?.period})):selection.scope;
   if(!validScopedKpiResponse(next,expectedScope))throw Error('پاسخ گزارش کامل یا هم‌دامنه نیست.');
   if(!controller.signal.aborted){setData(next);setLoadedKey(key);}
  }).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'دریافت انجام نشد.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[enabled,key,selection.scope,selection.error,selection.defaultPeriod,attempt,revision]);
 const select=(patch:Record<string,unknown>)=>{
  const params=new URLSearchParams(effectiveScope?scopeQuery(effectiveScope):key);for(const [k,v]of Object.entries(patch))params.set(k,String(v));
  try{const scope=scopeFromLocation(params.toString()),defaultPeriod=!params.has('period'),url=new URL(location.href);for(const k of ['period','include_overdue','product_id']){if(k==='period'&&defaultPeriod)url.searchParams.delete(k);else url.searchParams.set(k,new URLSearchParams(scopeQuery(scope)).get(k)||'');}for(const k of ['from','to','product'])url.searchParams.delete(k);history.pushState(history.state,'',url);setSelection({scope,defaultPeriod,error:''});}catch(e){setSelection(previous=>({...previous,error:e instanceof Error?e.message:'دامنه معتبر نیست.'}));}
 };
 return {scope:effectiveScope,data:current,loading:enabled&&(loading||(!error&&!selection.error&&!current)),error:selection.error||error,select,retry:()=>setAttempt(n=>n+1)};
}
