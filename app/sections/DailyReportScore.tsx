'use client';
import {useEffect,useRef,useState,type RefObject} from 'react';
import {markFormSaved} from '../lib/form-context.mjs';
export type ReportReview={id:string;status:string;reviewScore?:number|null;reviewApproved?:number|boolean;reviewRevision?:number;reviewedAt?:string|null;reviewedByName?:string|null};
export function DailyReportScore({report,manager,onSaved,formRef,onBusy}:{report:ReportReview;manager:boolean;onSaved?:(report:any)=>void;formRef?:RefObject<HTMLFormElement|null>;onBusy?:(busy:boolean)=>void}){
 const [value,setValue]=useState(report.reviewScore??0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const ownRef=useRef<HTMLFormElement>(null),ref=formRef||ownRef,attempt=useRef<{score:number;revision:number;id:string;reply:string}|null>(null);
 const [touched,setTouched]=useState(false);const [reply,setReply]=useState('');const dirty=touched&&(report.reviewScore!==value)||!!reply.trim();
 useEffect(()=>{setValue(report.reviewScore??0);setTouched(false);setReply('');setError('');},[report.id,report.reviewRevision]);
 useEffect(()=>{ref.current?.dispatchEvent(new Event(dirty?'bpa:form-unsaved':'bpa:form-saved',{bubbles:true}));},[dirty,ref]);
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 useEffect(()=>{const leave=(e:BeforeUnloadEvent)=>{if(dirty||busy){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave);},[dirty,busy]);
 if(report.status!=='submitted')return null;
 const score=report.reviewScore,bar=<><div className="dr-score-heading"><b>ارزیابی گزارش توسط مدیر</b><strong>{score===null||score===undefined?'هنوز ارزیابی نشده':`${score.toLocaleString('fa-IR')}٪`}</strong></div><progress aria-label="امتیاز ثبت‌شدهٔ گزارش" max={100} value={score??0}/><p className="dr-hint">{score===null||score===undefined?'پس از بررسی، امتیاز گزارش اینجا نمایش داده می‌شود.':`مدیر · ${report.reviewedAt?new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'short',timeStyle:'short'}).format(new Date(report.reviewedAt)):''}`}</p></>;
 const rated=score!==null&&score!==undefined;
 if(!manager||rated&&report.reviewApproved)return <section className="dr-score">{bar}{rated&&<p className="dr-hint">امتیاز نهایی است و قابل ویرایش نیست.</p>}</section>;
 return <form ref={ref} data-bpa-unsaved={dirty?'true':'false'} className="dr-score" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');setMessage('');const revision=report.reviewRevision||0;if(attempt.current?.score!==value||attempt.current?.revision!==revision||attempt.current?.reply!==reply)attempt.current={score:value,revision,id:crypto.randomUUID(),reply};try{const r=await fetch('/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'review',id:report.id,score:value,approve:true,reply,expectedReviewRevision:revision,requestId:attempt.current.id})}),d=await r.json();if(!r.ok)throw Error(d.error||'امتیاز ذخیره نشد.');markFormSaved(ref.current);setTouched(false);setReply('');onSaved?.(d.report);setMessage('گزارش تأیید شد؛ امتیاز و پاسخ برای گزارش‌دهنده قابل مشاهده‌اند.');attempt.current=null;}catch(e){setError(e instanceof Error?e.message:'نتیجهٔ ثبت مشخص نیست؛ دوباره بررسی کنید.');}finally{setBusy(false);}}}>
 {bar}{!rated&&<label className="dr-score-input">امتیاز گزارش از صفر تا صد <output>{value.toLocaleString('fa-IR')}٪</output><input aria-label="امتیاز گزارش از صفر تا صد" type="range" min={0} max={100} step={1} value={value} disabled={busy} onChange={e=>{setValue(Number(e.target.value));setTouched(true);setMessage('');}}/><span className="dr-score-scale"><span>۰</span><span>۱۰۰</span></span></label>}
 <p className="dr-hint">امتیاز فقط یک بار ثبت می‌شود و پس از ثبت قابل ویرایش نیست. فقط کیفیت گزارش را ارزیابی می‌کند؛ این امتیاز مبلغ حقوق یا جریمه را تغییر نمی‌دهد.</p>
 <label className="dr-review-reply">پاسخ مدیر به گزارش (اختیاری)<textarea name="reviewReply" maxLength={5000} value={reply} disabled={busy} onChange={e=>setReply(e.target.value)} placeholder="توضیح، بازخورد یا درخواست پیگیری…"/></label>
 {error&&<p role="alert" className="dr-notice is-late">{error}</p>}{message&&<p role="status" className="dr-notice">{message}</p>}<button type="submit" className="dr-primary" disabled={busy}>{busy?'در حال ثبت…':'تأیید و ارسال پاسخ'}</button>
 </form>;
}
