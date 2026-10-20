"use client";
import {formatNotificationDateTime,sortNotificationsNewestFirst} from '../lib/notification-time.mjs';
import {readableError} from "../lib/ui-feedback.mjs";
import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {workbenchShortcuts,workbenchStatusLabels,workbenchDisplayDate,workbenchFocus} from '../lib/workbench-navigation.mjs';
import '../workbench.css';

export type WorkbenchTask={id:string;groupId:string;label:string;detail:string;status:string;createdAt:string;dueDate:string;targetView:string;section:string;targetRecordType:string};
type Group={id:string;title:string;view:string;section:string;recordType:string;total:number;tasks:WorkbenchTask[]};
type Metric={id:string;label:string;value:number|null;unit:string;detail:string;view?:string;section?:string};
type Data={userId:string;range:{mode:string;today:string;start:string;end:string};groups:Group[];totalTasks:number;metrics:Metric[];generatedAt:string;page:{group:string;offset:number;nextOffset:number|null}|null};
type Notice={id:string;title:string;detail:string;targetView:string;isRead:number|boolean;createdAt:string;targetRecordId?:string};
type Props={user:{id:string;displayName:string;roleTitle:string};allowedViews:Set<string>;notices:Notice[];onNavigate:(view:string,section?:string)=>void;onTask:(task:WorkbenchTask)=>void;onNotice:(notice:Notice)=>void;directory?:ReactNode};
const number=(value:number)=>value.toLocaleString('fa-IR',{maximumFractionDigits:1});
const displayDate=workbenchDisplayDate;

export function RoleWorkbench({user,allowedViews,notices,onNavigate,onTask,onNotice,directory}:Props) {
  const [period,setPeriod]=useState('today');
  const [data,setData]=useState<Data|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [selectedGroup,setSelectedGroup]=useState('');
  const [moreLoading,setMoreLoading]=useState('');
  const generation=useRef(0);
  const controller=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    const token=++generation.current;
    controller.current?.abort();const next=new AbortController();controller.current=next;
    setLoading(true);setError('');setMoreLoading('');
    try {
      const response=await fetch(`/api/workbench?period=${period}`,{cache:'no-store',signal:next.signal});
      const result=await response.json() as Data&{error?:string};
      if(!response.ok)throw new Error(result.error||'دریافت کارپوشه انجام نشد.');
      if(result.userId!==user.id)throw new Error('نشست تغییر کرده است؛ دوباره وارد شوید.');
      if(token===generation.current){setData(result);setSelectedGroup(current=>result.groups.some(group=>group.id===current)?current:'');}
    }catch(reason){if(token===generation.current&&!next.signal.aborted)setError(reason instanceof Error?reason.message:'دریافت کارپوشه انجام نشد.');}
    finally {if(token===generation.current)setLoading(false);}
  },[period,user.id]);
  useEffect(()=>{
    void refresh();
    const visibleRefresh=()=>{if(document.visibilityState==='visible')void refresh();};
    const interval=window.setInterval(visibleRefresh,60000);
    window.addEventListener('focus',visibleRefresh);
    return()=>{++generation.current;controller.current?.abort();window.clearInterval(interval);window.removeEventListener('focus',visibleRefresh);};
  },[refresh]);
  const current=data?.userId===user.id&&data.range.mode===period?data:null;
  const loadMore=async(group:Group)=>{
    if(moreLoading||loading||!current)return;
    const token=generation.current;setMoreLoading(group.id);setError('');
    try {
      const response=await fetch(`/api/workbench?${new URLSearchParams({period,group:group.id,offset:String(group.tasks.length)})}`,{cache:'no-store'});
      const result=await response.json() as Data&{error?:string};
      if(!response.ok)throw new Error(result.error||'دریافت ادامهٔ کارها انجام نشد.');
      if(token!==generation.current||result.userId!==user.id)return;
      const fresh=result.groups.find(item=>item.id===group.id);
      setData(previous=>!previous?previous:{...previous,totalTasks:result.totalTasks,groups:previous.groups.map(item=>{
        const updated=result.groups.find(next=>next.id===item.id);
        return item.id===group.id?{...item,total:fresh?.total??item.total,tasks:[...new Map([...item.tasks,...(fresh?.tasks||[])].map(task=>[task.id,task])).values()]}:{...item,total:updated?.total??item.total};
      })});
    }catch(reason){if(token===generation.current)setError(reason instanceof Error?reason.message:'دریافت ادامهٔ کارها انجام نشد.');}
    finally{if(token===generation.current)setMoreLoading('');}
  };
  const shortcuts=workbenchShortcuts(user,allowedViews);
  const visibleGroups=current?.groups.filter(group=>group.total>0&&(!selectedGroup||selectedGroup===group.id))||[];
  const visibleNotices=sortNotificationsNewestFirst(notices.filter(notice=>allowedViews.has(notice.targetView))).slice(0,4);
  const pending=current?.totalTasks??null;
  const primary=shortcuts[0];
  const focus=current?workbenchFocus(current.groups,allowedViews,current.range.today):null;
  return <div className="role-home" dir="rtl">
    <section className="role-home-intro"><div><p className="eyebrow">کارپوشهٔ {user.displayName}</p><h1>کارهای من</h1><p className="muted">کارهای باز، ابلاغ‌ها و مسیرهای کاری شما در یک نگاه</p></div><div className="role-home-controls"><button type="button" className="secondary" onClick={()=>void refresh()} disabled={loading} aria-label="به‌روزرسانی کارپوشه">{loading?'در حال دریافت…':'به‌روزرسانی'}</button>{primary&&<button type="button" className="primary" onClick={()=>onNavigate(primary.view,primary.section)}>{primary.label}<span aria-hidden="true">←</span></button>}</div></section>
    {error&&<div className="role-home-error" role="alert"><b>{readableError(error)}</b><span>{current?'اعداد و کارها از آخرین دریافت موفق‌اند؛ ممکن است تغییر کرده باشند.':'اطلاعات دریافت نشده است؛ نبود داده به معنی صفر کار نیست.'}</span><button type="button" className="secondary" onClick={()=>void refresh()} disabled={loading}>تلاش دوباره</button></div>}
    {focus&&focus.actions.length>0&&<section className="panel role-home-focus" aria-labelledby="workbench-focus-title">
      <div className="role-home-panel-head"><div><h2 id="workbench-focus-title">اول اقدام کنید</h2><p>{number(focus.total)} کار باز؛ چند اقدام اول برای دسترسی سریع</p></div><a href="#workbench-tasks-title">مشاهده همه کارها ↓</a></div>
      <div className="role-home-focus-list">{focus.actions.map(({task,timing}: {task:WorkbenchTask;timing:string})=><button type="button" key={`${task.groupId}:${task.id}`} onClick={()=>onTask(task)}><b>{task.label}</b><span>{task.detail}</span><small>{timing?`${timing}: ${displayDate(task.dueDate)}`:workbenchStatusLabels[task.status as keyof typeof workbenchStatusLabels]||task.status}</small></button>)}</div>
    </section>}
    <div className="role-home-grid">
      <section className="panel role-home-tasks" aria-labelledby="workbench-tasks-title" aria-busy={loading}>
        <div className="role-home-panel-head"><div><p className="eyebrow">منتظر اقدام شما</p><h2 id="workbench-tasks-title">کارهای باز <span className="role-home-count">{pending===null?'در حال دریافت…':number(pending)}</span></h2></div><small>خواندن اعلان، کار را نمی‌بندد.</small></div>
        {current&&current.groups.some(group=>group.total>0)&&<div className="role-home-filters" role="group" aria-label="فیلتر کارهای باز"><button type="button" aria-pressed={!selectedGroup} onClick={()=>setSelectedGroup('')}>همه <span>{number(current.totalTasks)}</span></button>{current.groups.filter(group=>group.total>0).map(group=><button type="button" key={group.id} aria-pressed={selectedGroup===group.id} onClick={()=>setSelectedGroup(group.id)}>{group.title}<span>{number(group.total)}</span></button>)}</div>}
        {!current&&loading&&<p className="role-home-empty" role="status">در حال دریافت کارهای مجاز شما…</p>}
        {current&&!visibleGroups.length&&<div className="role-home-empty"><b>کار منتظر اقدام ثبت نشده است.</b><span>میانبرها برای ثبت جدید و مشاهدهٔ سوابق در دسترس‌اند.</span></div>}
        {visibleGroups.map(group=><div className="role-home-task-group" key={group.id}><div className="role-home-group-title"><h3>{group.title}</h3><small>{number(group.total)} کار باز</small></div><ul>{group.tasks.map(task=><li key={task.id}><button type="button" onClick={()=>onTask(task)} aria-label={`بازکردن ${task.label}`}><div className="role-home-task-copy"><b>{task.label}</b><span>{task.detail}</span><small>{task.dueDate?`تاریخ مرتبط: ${displayDate(task.dueDate)}`:`ثبت: ${displayDate(task.createdAt)}`}</small></div><div className="role-home-task-meta"><span className="role-home-status">{workbenchStatusLabels[task.status as keyof typeof workbenchStatusLabels]||task.status}</span><span aria-hidden="true">←</span></div></button></li>)}</ul>{group.tasks.length<group.total&&<button type="button" className="role-home-more" disabled={Boolean(moreLoading)||loading} onClick={()=>void loadMore(group)}>{moreLoading===group.id?'در حال دریافت…':`نمایش بیشتر · ${number(group.tasks.length)} از ${number(group.total)}`}</button>}</div>)}
      </section>
      <div className="role-home-side"><section className="panel role-home-shortcuts" aria-labelledby="workbench-shortcuts-title"><div className="role-home-panel-head"><h2 id="workbench-shortcuts-title">دسترسی سریع</h2></div><div>{shortcuts.map(shortcut=><button type="button" key={`${shortcut.view}:${shortcut.section}`} onClick={()=>onNavigate(shortcut.view,shortcut.section)}><span>{shortcut.label}</span><span aria-hidden="true">←</span></button>)}</div></section>
        <section className="panel role-home-notices" aria-labelledby="workbench-notices-title"><div className="role-home-panel-head"><h2 id="workbench-notices-title">ابلاغ‌ها و پیام‌ها</h2><small>{number(notices.filter(notice=>!notice.isRead&&allowedViews.has(notice.targetView)).length)} خوانده‌نشده</small></div>{visibleNotices.length?<ul>{visibleNotices.map(notice=><li key={notice.id}><button type="button" className={notice.isRead?'':'unread'} onClick={()=>onNotice(notice)}><b>{notice.title}</b><span>{notice.detail}</span><small>{formatNotificationDateTime(notice.createdAt)} · {notice.isRead?'خوانده‌شده':'خوانده‌نشده'}</small></button></li>)}</ul>:<p className="role-home-empty">اعلانی برای نمایش وجود ندارد.</p>}</section></div>
    </div>
    <section className="panel role-home-summary" aria-labelledby="workbench-summary-title"><div className="role-home-panel-head"><div><h2 id="workbench-summary-title">خلاصهٔ فعالیت</h2><p>{current?`${displayDate(current.range.start)} تا ${displayDate(current.range.end)}`:'بازهٔ انتخابی'} · کارهای بازِ بالا مستقل از این بازه‌اند.</p></div><div className="role-home-period" role="group" aria-label="بازهٔ خلاصه"><button type="button" aria-pressed={period==='today'} onClick={()=>setPeriod('today')}>امروز</button><button type="button" aria-pressed={period==='month'} onClick={()=>setPeriod('month')}>این ماه تا امروز</button></div></div>{current?.metrics.length?<div className="role-home-metrics">{current.metrics.map(metric=><article key={metric.id}><span>{metric.label}</span><strong>{metric.value===null?'نامشخص':number(metric.value)} <small>{metric.unit}</small></strong><p>{metric.detail}</p>{metric.view&&allowedViews.has(metric.view)&&<button type="button" className="text-button" onClick={()=>onNavigate(metric.view!,metric.section)}>مشاهدهٔ سوابق ←</button>}</article>)}</div>:<p className="role-home-empty">{loading?'در حال دریافت خلاصه…':'خلاصهٔ عددی برای دسترسی فعلی تعریف نشده است؛ اطلاعات تفصیلی از میانبرها باز می‌شود.'}</p>}{current&&<small className="role-home-updated">آخرین دریافت: {new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'}).format(new Date(current.generatedAt))}</small>}</section>
    {directory&&<details className="role-home-directory"><summary>فهرست کامل مسیرهای ممیزی</summary>{directory}</details>}
  </div>;
}
