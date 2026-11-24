"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import type {ManagedSession} from '../../db/session-management.mjs';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {formatReportInstant} from '../lib/report-time.mjs';

function sessionTime(value:string|null){
 if(!value)return 'نامشخص';
 const instant=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)?value.replace(' ','T')+'Z':value;
 return formatReportInstant(instant);
}
type Confirmation={id:string;current:boolean;label:string}|'others'|null;
export function ActiveSessions({targetUserId,onLoggedOut}:{targetUserId?:string;onLoggedOut?:()=>void}){
 const [sessions,setSessions]=useState<ManagedSession[]|null>(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[confirmation,setConfirmation]=useState<Confirmation>(null);
 const serial=useRef(0),running=useRef(false);
 const endpoint='/api/profile/sessions'+(targetUserId?'?targetUserId='+encodeURIComponent(targetUserId):'');
 const load=useCallback(async()=>{
  const token=++serial.current;setLoading(true);setError('');
  try{const response=await deadlineFetch()(endpoint,{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'دریافت نشست‌ها انجام نشد.');if(!Array.isArray(data.sessions))throw Error('پاسخ فهرست نشست‌ها معتبر نیست.');if(token===serial.current)setSessions(data.sessions);}
  catch(e){if(token===serial.current)setError(e instanceof Error?e.message:'دریافت نشست‌ها انجام نشد.');}
  finally{if(token===serial.current)setLoading(false);}
 },[endpoint]);
 useEffect(()=>{setSessions(null);setConfirmation(null);setMessage('');void load();return()=>{serial.current++;};},[load]);
 const revoke=async()=>{
  if(!confirmation||running.current)return;
  running.current=true;setBusy(true);setError('');setMessage('');
  const token=serial.current;
  try{
   const payload=confirmation==='others'?{action:'revoke-others',confirmed:true,targetUserId}:{action:'revoke',id:confirmation.id,confirmed:true,targetUserId};
   const response=await deadlineFetch()('/api/profile/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),data=await response.json();
   if(!response.ok)throw Error(data.error||'خروج نشست انجام نشد.');
   if(data.loggedOut){if(onLoggedOut)onLoggedOut();else window.location.assign('/');return;}
   if(token===serial.current){setConfirmation(null);setMessage(Number(data.revoked)?'نشست انتخاب‌شده بسته شد.':'نشست دیگری برای خروج وجود ندارد.');await load();}
  }catch(e){if(token===serial.current){setError(e instanceof Error?e.message:'خروج نشست انجام نشد.');setConfirmation(null);}}
  finally{running.current=false;setBusy(false);}
 };
 const others=sessions?.filter(s=>!s.current).length||0;
 return <section className="panel" dir="rtl" data-active-sessions style={{minWidth:0,overflowWrap:'anywhere'}}>
  <div className="panel-head" style={{flexWrap:'wrap'}}><div><h2>{targetUserId?'نشست‌های فعال کاربر انتخاب‌شده':'نشست‌های فعال ورود من'}</h2><p className="muted">نشست ورود با دستگاه دریافت اعلان متفاوت است. تاریخ‌ها به وقت تهران نمایش داده می‌شوند.</p></div><button type="button" className="secondary" disabled={loading||busy} onClick={()=>void load()}>{loading?'در حال دریافت…':'تازه‌سازی نشست‌ها'}</button></div>
  <p className="form-hint">دستگاه و مرورگر از اطلاعات اعلام‌شده هنگام ورود شناخته می‌شوند. برای نشست فعلیِ قدیمی، اطلاعات همین درخواست نمایش داده می‌شود؛ دستگاه سایر نشست‌های قدیمی و نشانی شبکهٔ تأییدنشده «نامشخص» می‌مانند. نشست مرورگر با مراجعه یا فعالیت معتبر تا ۴۰۰ روز تمدید می‌شود. از همین‌جا می‌توانید نشست دستگاه‌های دیگر را ببندید.</p>
  {sessions===null&&!error&&<p role="status">در حال دریافت نشست‌ها…</p>}
  {sessions?.length===0&&<p>نشست فعالی برای نمایش وجود ندارد.</p>}
  <div style={{display:'grid',gap:12}}>{sessions?.map(session=><article key={session.id} data-managed-session style={{border:'1px solid var(--border-color, #cbd5e1)',borderRadius:12,padding:14,minWidth:0}}>
   <div className="panel-head" style={{flexWrap:'wrap',gap:8}}><strong>{session.device} · {session.browser}</strong>{session.current&&<span className="status done">نشست فعلی</span>}</div>
   <dl style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,210px),1fr))',gap:12,margin:'14px 0'}}>
    {[['ورود',sessionTime(session.createdAt)],['آخرین فعالیت',sessionTime(session.lastActiveAt)],['اعتبار تا',sessionTime(session.expiresAt)],['نشانی شبکه',session.ip]].map(([label,value])=><div key={label}><dt className="muted">{label}</dt><dd style={{margin:0}}>{value}</dd></div>)}
   </dl><button type="button" className="secondary" data-session-revoke disabled={busy||loading} onClick={()=>setConfirmation({id:session.id,current:session.current,label:session.device+' · '+session.browser})}>{session.current?'خروج از نشست فعلی':'خروج این نشست'}</button>
  </article>)}</div>
  {!!others&&<div className="form-actions" style={{marginTop:16}}><button type="button" className="secondary" data-revoke-others disabled={busy||loading} onClick={()=>setConfirmation('others')}>{targetUserId?'خروج همهٔ نشست‌های غیرجاری این کاربر':'خروج همهٔ نشست‌ها جز نشست فعلی'}</button></div>}
  {confirmation&&<div data-session-confirmation role="group" aria-label="تأیید خروج نشست" className="notice" style={{marginTop:16,display:'block'}}><p>{confirmation==='others'?'همهٔ نشست‌های نمایش‌داده‌شده به‌جز نشست فعلی بسته شوند؟':confirmation.current?'از نشست فعلی خارج می‌شوید و همین مرورگر به ورود بازمی‌گردد. ادامه می‌دهید؟':`نشست «${confirmation.label}» بسته شود؟`} درخواست بعدی هر نشست بسته‌شده به ورود نیاز دارد و اعلان‌های آن نشست غیرفعال می‌شوند.</p><div className="form-actions" style={{display:'flex',flexWrap:'wrap',gap:8}}><button type="button" className="primary" data-session-confirm disabled={busy} onClick={()=>void revoke()} style={{whiteSpace:'nowrap'}}>{busy?'در حال خروج…':'تأیید و خروج نشست'}</button><button type="button" className="secondary" data-session-cancel disabled={busy} onClick={()=>setConfirmation(null)} style={{whiteSpace:'nowrap'}}>انصراف</button></div></div>}
  {message&&<p role="status" className="profile-success">{message}</p>}{error&&<p role="alert" className="form-error">{error}</p>}
 </section>;
}
