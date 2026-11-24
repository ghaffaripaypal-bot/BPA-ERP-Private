"use client";
import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {formatNotificationDateTime,sortNotificationsNewestFirst} from '../lib/notification-time.mjs';
export type NotificationNotice={id:string;title:string;detail:string;isRead:number|boolean;createdAt:string;targetView?:string;targetRecordId?:string;targetRecordType?:string};
export function NotificationCenter<T extends NotificationNotice>({open,onToggle,onClose,notices,onRead,onReadAll,onViewAll}:{open:boolean;onToggle:()=>void;onClose:()=>void;notices:T[];onRead:(notice:T)=>void|Promise<void>;onReadAll:()=>void|Promise<void>;onViewAll?:()=>void;formatDate?:(value:string)=>string}) {
  const root=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null);
  const [panelTop,setPanelTop]=useState(70);
  const [panelLeft,setPanelLeft]=useState(10);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const inFlight=useRef(false);
  const act=async(action:()=>void|Promise<void>)=>{
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');
    try{await action();}catch(reason){setError(reason instanceof Error?reason.message:'ثبت وضعیت اعلان انجام نشد. دوباره تلاش کنید.');}
    finally{inFlight.current=false;setBusy(false);}
  };
  const unread=notices.filter(n=>!n.isRead).length;
  useEffect(()=>{
    if(!open)return;
    const header=root.current?.closest('header');
    const position=()=>{
      setPanelTop(Math.max(10,Math.ceil((header??toggle.current)?.getBoundingClientRect().bottom??62)+8));
      const viewport=document.documentElement.clientWidth,width=Math.min(360,viewport-20);
      setPanelLeft(Math.max(10,Math.min((toggle.current?.getBoundingClientRect().right??width+10)-width,viewport-width-10)));
    };
    position();
    const observer=new ResizeObserver(position);
    if(header)observer.observe(header);
    window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
    return()=>{observer.disconnect();window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);};
  },[open]);
  useEffect(()=>{
    if(!open)return;
    const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))onClose();};
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented)return;
      event.preventDefault();
      onClose();
      toggle.current?.focus();
    };
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open,onClose]);
  return <div className="notification-center" ref={root}>
    <button ref={toggle} type="button" className="notification-button" aria-label="اعلان‌ها" aria-expanded={open} aria-controls="notifications-panel" onClick={onToggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4M12 2V1"/></svg>
      {unread>0&&<b>{unread.toLocaleString('fa-IR')}</b>}
    </button>
    {open&&<section id="notifications-panel" className="notification-popover" aria-label="اعلان‌های من" style={{'--notification-top':`${panelTop}px`,'--notification-left':`${panelLeft}px`} as CSSProperties}>
      <div className="notification-head"><div><strong>اعلان‌های من</strong><span>{unread.toLocaleString('fa-IR')} خوانده‌نشده از {notices.length.toLocaleString('fa-IR')}</span></div><button type="button" className="notification-close" aria-label="بستن اعلان‌ها" onClick={()=>{onClose();toggle.current?.focus();}}>×</button></div>
      {error&&<p role="alert" className="notification-empty">{error}</p>}
      {unread>0&&<button type="button" className="notification-read-all" disabled={busy} onClick={()=>void act(onReadAll)}>{busy?'در حال ثبت…':'علامت‌گذاری همه به‌عنوان خوانده‌شده'}</button>}
      <div className="notification-list" aria-busy={busy}>{notices.length?sortNotificationsNewestFirst(notices).map(notice=><button type="button" disabled={busy} className={`notification-item ${notice.isRead?'read':'unread'}`} key={notice.id} onClick={()=>void act(()=>onRead(notice))}><b>{notice.title}</b><small>{notice.detail}</small><i>{notice.isRead?'خوانده‌شده':'جدید'} · {formatNotificationDateTime(notice.createdAt)}</i></button>):<p className="notification-empty">اعلانی برای نمایش وجود ندارد.</p>}</div>
      {onViewAll&&<button type="button" className="notification-read-all" onClick={()=>{onClose();onViewAll();}}>مشاهدهٔ همهٔ اعلان‌ها</button>}
    </section>}
  </div>;
}
