"use client";
import {useEffect,useState} from 'react';
import {readableError} from '../lib/ui-feedback.mjs';
type Total={planId:string;completed:number;scrap:number;todayCompleted:number};
export function usePlanProgress(revision:unknown){
 const [data,setData]=useState<Total[]|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('');
  void fetch('/api/production-progress?summary=plans',{cache:'no-store',signal:controller.signal}).then(async response=>{
   const payload=await response.json();if(!response.ok)throw Error(payload.error||'دریافت جمع آمار تولید انجام نشد.');
   if(!Array.isArray(payload.planTotals))throw Error('جمع آمار تولید کامل دریافت نشد.');
   if(!controller.signal.aborted)setData(payload.planTotals);
  }).catch(cause=>{if(!controller.signal.aborted)setError(readableError(cause));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[revision]);
 return {totals:new Map((data||[]).map(row=>[row.planId,row])),loading,error};
}
