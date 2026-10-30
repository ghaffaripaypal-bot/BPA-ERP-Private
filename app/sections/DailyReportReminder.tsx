"use client";
import {useEffect,useState} from 'react';
import {DAILY_REPORT_RECIPIENT,reportDutyLabels} from '../lib/daily-work-report.mjs';
import type {Data} from './DailyWorkReports';
import '../daily-work-reports.css';

export function DailyReportReminder({userId,onOpen}:{userId:string;onOpen:()=>void}){
  const [data,setData]=useState<Data|null>(null),[error,setError]=useState(false);
  useEffect(()=>{let alive=true;const load=async()=>{try{const r=await fetch('/api/daily-reports',{cache:'no-store'});const d=await r.json();if(!r.ok||d.userId!==userId)throw Error();if(alive){setData(d);setError(false);}}catch{if(alive)setError(true);}};void load();const timer=setInterval(()=>void load(),60000);return()=>{alive=false;clearInterval(timer);};},[userId]);
  if(userId===DAILY_REPORT_RECIPIENT||(!data&&!error))return null;
  return <div className={`dr-reminder ${data&&['missing','late'].includes(data.dutyStatus)?'is-late':''}`}><div><b>{error?'وضعیت گزارش روزانه دریافت نشد':data?.mine?.status==='submitted'?'گزارش امروز ارسال شده است':'گزارش کار امروز'}</b><small>{error?'برای بررسی وضعیت وارد بخش گزارش شوید.':reportDutyLabels[data!.dutyStatus]}</small></div><button type="button" onClick={onOpen}>بازکردن گزارش روزانه ←</button></div>;
}
