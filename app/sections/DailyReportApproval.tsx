/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
'use client';
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState} from "../components/FormDraft";
import {useEffect,useRef,useState,type RefObject} from 'react';
import {markFormSaved} from '../lib/form-context.mjs';
import type {ReportReview} from './DailyReportScore';
export function DailyReportApproval({report,manager,onSaved,formRef,onBusy}:{report:ReportReview;manager:boolean;onSaved?:(report:any)=>void;formRef?:RefObject<HTMLFormElement|null>;onBusy?:(busy:boolean)=>void}){
 const [reply,setReply]=useDraftState(`daily-report-approval:${report.id}`, "reply", ''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const own=useRef<HTMLFormElement>(null),ref=formRef||own,attempt=useRef<{reply:string;id:string}|null>(null),dirty=!!reply.trim();
 useEffect(()=>{setError('');attempt.current=null;},[report.id,report.reviewApproved]);
 useEffect(()=>{ref.current?.dispatchEvent(new Event(dirty?'bpa:form-unsaved':'bpa:form-saved',{bubbles:true}));},[dirty,ref]);
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 useEffect(()=>{const leave=(e:BeforeUnloadEvent)=>{if(dirty||busy){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave);},[dirty,busy]);
 if(report.status!=='submitted')return null;
 if(report.reviewApproved)return <section className="dr-score"><b>گزارش بررسی شده است</b><p className="dr-hint">پاسخ‌ها را در گفتگوی همین گزارش ادامه دهید.</p></section>;
 if(!manager)return <section className="dr-score"><p className="dr-hint">گزارش در انتظار بررسی مدیر است.</p></section>;
 return <DraftForm draftId={`daily-report-approval:${report.id}`} ref={ref} data-bpa-unsaved={dirty?'true':'false'} className="dr-score" onSubmit={async e=>{
  e.preventDefault();if(busy)return;setBusy(true);setError('');if(attempt.current?.reply!==reply)attempt.current={reply,id:crypto.randomUUID()};
  try{const r=await fetch('/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'approve',id:report.id,reply,requestId:attempt.current.id})}),d=await r.json();if(!r.ok)throw Error(d.error||'بررسی ثبت نشد.');markFormCommitted(ref.current);markFormSaved(ref.current);setReply('');onSaved?.(d.report);attempt.current=null;}
  catch(e){setError(e instanceof Error?e.message:'ثبت بررسی انجام نشد.');}finally{setBusy(false);}
 }}><h3>بررسی گزارش</h3><p className="dr-hint">پس از بررسی، گفتگوی دوطرفه فعال می‌شود. نیازی به امتیازدهی نیست.</p>
  <label className="dr-review-reply">پاسخ مدیر به گزارش (اختیاری)<textarea name="reviewReply" maxLength={5000} value={reply} disabled={busy} onChange={e=>setReply(e.target.value)} placeholder="توضیح، بازخورد یا درخواست پیگیری…"/></label>
  {error&&<p role="alert" className="dr-notice is-late">{error}</p>}<button type="submit" className="dr-primary" disabled={busy}>{busy?'در حال ثبت…':'تأیید بررسی و ارسال پاسخ'}</button>
 </DraftForm>;
}
