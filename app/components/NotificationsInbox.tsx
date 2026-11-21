"use client";
import {useCallback,useEffect,useRef,useState,type ComponentType} from 'react';
import {formatNotificationDateTime} from '../lib/notification-time.mjs';
import type {NotificationNotice} from './NotificationCenter';
import {parseReportDate} from '../lib/daily-work-report.mjs';
import './notifications-inbox.css';

const modules:Record<string,string>={purchase:'خرید','cleanroom-requests':'کلین‌روم',plan:'برنامهٔ ماهانه','work-orders':'دستور تولید','daily-reports':'گزارش روزانه',transfer:'حوالهٔ انبار','injection-plan':'برنامهٔ تزریق','injection-materials':'مواد تزریق',nonconformities:'عدم انطباق',chat:'گفتگو',tasks:'وظایف',dashboard:'سامانه'};
type Props={notices:NotificationNotice[];onRead:(notice:NotificationNotice)=>void|Promise<void>;onReadAll:()=>void|Promise<void>;DatePicker?:ComponentType<{label:string;value:string;onChange:(value:string)=>void;allowTextInput?:boolean}>};
export function NotificationsInbox({notices,onRead,onReadAll,DatePicker}:Props){
  const [rows,setRows]=useState<NotificationNotice[]>([]),[cursor,setCursor]=useState<string|null>(null);
  const [unread,setUnread]=useState(''),[type,setType]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
  const [fromText,setFromText]=useState(''),[toText,setToText]=useState('');
  const [loading,setLoading]=useState(false),[acting,setActing]=useState(false),[error,setError]=useState('');
  const generation=useRef(0),controller=useRef<AbortController|null>(null),actionPending=useRef(false);
  const load=useCallback(async(next:string|null=null)=>{
    const version=++generation.current;
    controller.current?.abort();const abort=new AbortController();controller.current=abort;
    setLoading(true);setError('');
    if(!next){setRows([]);setCursor(null);}
    try{
      const params=new URLSearchParams({limit:'30',unread,type,from,to});if(next)params.set('cursor',next);
      const response=await fetch('/api/notifications?'+params,{cache:'no-store',signal:abort.signal});
      const body=await response.json();if(!response.ok)throw Error(body.error||'دریافت اعلان‌ها انجام نشد.');
      if(!Array.isArray(body.notifications))throw Error('پاسخ اعلان‌ها معتبر نیست.');
      if(version!==generation.current)return;
      setRows(previous=>next?[...previous,...body.notifications.filter((row:NotificationNotice)=>!previous.some(saved=>saved.id===row.id))]:body.notifications);
      setCursor(body.nextCursor||null);
    }catch(reason){if(!abort.signal.aborted&&version===generation.current)setError(reason instanceof Error?reason.message:'دریافت اعلان‌ها انجام نشد.');}
    finally{if(version===generation.current)setLoading(false);}
  },[unread,type,from,to]);
  useEffect(()=>{const version=generation;void load();const request=controller.current;return()=>{version.current++;request?.abort();};},[load]);
  const act=async(notice?:NotificationNotice)=>{
    if(actionPending.current)return;actionPending.current=true;setActing(true);setError('');
    try{
      if(notice){await onRead(notice);setRows(previous=>previous.map(row=>row.id===notice.id?{...row,isRead:1}:row));}
      else{await onReadAll();await load();}
    }catch(reason){setError(reason instanceof Error?reason.message:'ثبت وضعیت اعلان انجام نشد. دوباره تلاش کنید.');}
    finally{actionPending.current=false;setActing(false);}
  };
  // Parent owns the durable shared state. Overlay successful server responses so
  // dashboard, bell and loaded pages agree without moving the pagination cursor.
  const shared=new Map(notices.map(row=>[row.id,row]));
  const visible=rows.map(row=>({...row,isRead:shared.get(row.id)?.isRead||row.isRead})).filter(row=>unread!=='1'||!row.isRead);
  const types=[...new Set([...Object.keys(modules),...notices.map(row=>row.targetView||'')].filter(Boolean))];
  const applyDates=()=>{
    const start=fromText.trim()?parseReportDate(fromText):'',end=toText.trim()?parseReportDate(toText):'';
    if((fromText.trim()&&!start)||(toText.trim()&&!end)||(start&&end&&start>end)){setError('بازهٔ تاریخ شمسی معتبر وارد کنید.');return;}
    setError('');setFrom(start);setTo(end);
  };
  return <section className="notifications-inbox" dir="rtl" aria-label="همهٔ اعلان‌های من">
    <div className="notifications-inbox-head"><h2>همهٔ اعلان‌های من</h2><button type="button" disabled={acting||loading} onClick={()=>void act()}>علامت‌گذاری همه به‌عنوان خوانده‌شده</button><button type="button" disabled={loading||acting} onClick={()=>void load()}>تازه‌سازی</button></div>
    <div className="notifications-inbox-filters">
      <label>وضعیت<select aria-label="وضعیت اعلان" value={unread} onChange={event=>setUnread(event.target.value)}><option value="">همه</option><option value="1">خوانده‌نشده</option></select></label>
      <label>نوع<select aria-label="نوع اعلان" value={type} onChange={event=>setType(event.target.value)}><option value="">همه</option>{types.map(value=><option key={value} value={value}>{modules[value]||value}</option>)}</select></label>
      {DatePicker?<><DatePicker allowTextInput label="اعلان‌ها از تاریخ" value={fromText} onChange={setFromText}/><DatePicker allowTextInput label="اعلان‌ها تا تاریخ" value={toText} onChange={setToText}/></>:<><label>اعلان‌ها از تاریخ<input placeholder="۱۴۰۵/۰۸/۰۱" value={fromText} onChange={event=>setFromText(event.target.value)}/></label><label>اعلان‌ها تا تاریخ<input placeholder="۱۴۰۵/۰۸/۳۰" value={toText} onChange={event=>setToText(event.target.value)}/></label></>}
      <button type="button" disabled={loading||acting} onClick={applyDates}>اعمال بازهٔ تاریخ</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <div className="notifications-inbox-list" aria-busy={loading||acting}>{visible.map(notice=><button type="button" disabled={acting||loading} key={notice.id} className={`notification-item ${notice.isRead?'read':'unread'}`} onClick={()=>void act(notice)}><b>{notice.title}</b><small>{notice.detail}</small><i>{notice.isRead?'خوانده‌شده':'جدید'} · {formatNotificationDateTime(notice.createdAt)}</i></button>)}</div>
    {loading&&<p role="status">در حال دریافت اعلان‌ها…</p>}
    {!loading&&!error&&!visible.length&&<p>اعلانی با این فیلترها وجود ندارد.</p>}
    {cursor&&<button type="button" disabled={loading||acting} onClick={()=>void load(cursor)}>نمایش ۳۰ اعلان بعدی</button>}
  </section>;
}
