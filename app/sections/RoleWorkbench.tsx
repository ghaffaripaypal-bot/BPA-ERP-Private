"use client";
import {formatNotificationDateTime,sortNotificationsNewestFirst} from '../lib/notification-time.mjs';
import {readWorkbenchCache,writeWorkbenchCache} from '../lib/workbench-return-cache.mjs';
import {requestJson} from '../lib/bounded-json-request.mjs';
import {readableError} from "../lib/ui-feedback.mjs";
import {Suspense,lazy,useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
const HomeTasks=lazy(()=>import('./HomeTasks'));
import {workbenchShortcuts,workbenchStatusLabels,workbenchDisplayDate,workbenchFocus,workbenchOrderedTasks,workbenchSelectedGroup} from '../lib/workbench-navigation.mjs';
import '../workbench.css';

export type WorkbenchTask={id:string;groupId:string;label:string;detail:string;status:string;createdAt:string;dueDate:string;targetView:string;section:string;targetRecordType:string};
type Group={id:string;title:string;view:string;section:string;recordType:string;total:number;tasks:WorkbenchTask[]};
type Metric={id:string;label:string;value:number|null;unit:string;detail:string;scope?:string;period?:{start:string|null;end:string;zone:string};calculation?:string;drilldown?:{metric?:string;period?:string;filter?:string}};
type TimedTask={task:WorkbenchTask;timing:string;ageHours:number|null;deadlineAt:string|null;date:string;overdueHours:number|null;slaHours:number|null};
const homeTone=(item:TimedTask)=>(item.overdueHours??0)>0||item.timing==='مهلت گذشته'?'hot':item.timing==='مهلت امروز'||item.timing==='مهلت اقدام'?'warm':'cool';
function HomeMark({tone}:{tone:string}){const common={width:16,height:16,viewBox:'0 0 16 16',fill:'none','aria-hidden':true as const};if(tone==='hot')return <svg {...common}><circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.6"/><path d="M8 4.8V8.2L10.2 9.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>;if(tone==='warm')return <svg {...common}><path d="M8 2.6 13 12.4H3L8 2.6Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/><path d="M8 6.5v2.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>;return <svg {...common}><rect x="3" y="2.8" width="10" height="11" rx="1.6" stroke="currentColor" strokeWidth="1.5"/><path d="M5.5 6.2h5M5.5 8.6h5M5.5 11h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>;}
type MetricDetail={metric:string;rows:{id:string;date:string;label:string;value:number}[];total:number;nextOffset:number|null};
type Data={userId:string;range:{mode:string;today:string;start:string;end:string};groups:Group[];totalTasks:number;metrics:Metric[];generatedAt:string;filter?:string;page:{group:string;offset:number;nextOffset:number|null}|null};
type Notice={id:string;title:string;detail:string;targetView:string;isRead:number|boolean;createdAt:string;targetRecordId?:string};
type Props={user:{id:string;displayName:string;roleTitle:string};allowedViews:Set<string>;notices:Notice[];onNavigate:(view:string,section?:string)=>void;onTask:(task:WorkbenchTask)=>void;onNotice:(notice:Notice)=>void|Promise<void>;onReadAll?:()=>void|Promise<void>;onViewAll?:()=>void;directory?:ReactNode;managerial?:boolean;onOpenTask?:(taskId:string)=>void;onOpenAssistant?:()=>void};
const number=(value:number)=>value.toLocaleString('fa-IR',{maximumFractionDigits:1});
const displayDate=workbenchDisplayDate;

export function RoleWorkbench({user,allowedViews,notices,onNavigate,onTask,onNotice,onReadAll,onViewAll,directory,managerial=false,onOpenTask,onOpenAssistant}:Props) {
  const scope=JSON.stringify([user,[...allowedViews].sort()]);
  const [dataOwner,setDataOwner]=useState(scope);
  const [metricsOwner,setMetricsOwner]=useState(scope);
  const [noticeError,setNoticeError]=useState('');
  const [noticePending,setNoticePending]=useState(false);
  const noticeAction=async(notice?:Notice)=>{if(noticePending)return;setNoticePending(true);setNoticeError('');try{if(notice)await onNotice(notice);else await onReadAll?.();}catch(reason){setNoticeError(reason instanceof Error?reason.message:'ثبت اعلان انجام نشد.');}finally{setNoticePending(false);}};
  const [taskFilter,setTaskFilter]=useState('all');
  const [queueOpen,setQueueOpen]=useState(false);
  const [selectedMetric,setSelectedMetric]=useState<Metric|null>(null);
  const [metricDetail,setMetricDetail]=useState<MetricDetail|null>(null);
  const [detailError,setDetailError]=useState('');
  const [detailLoading,setDetailLoading]=useState(false);
  const detailController=useRef<AbortController|null>(null);
  const detailGeneration=useRef(0);
  const [period,setPeriod]=useState('today');
  const [data,setData]=useState<Data|null>(()=>readWorkbenchCache(scope,'today:tasks:all'));
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [metricsData,setMetricsData]=useState<Data|null>(()=>readWorkbenchCache(scope,'today:metrics'));
  const [metricsLoading,setMetricsLoading]=useState(true);
  const [metricsError,setMetricsError]=useState('');
  const metricsGeneration=useRef(0);
  const metricsController=useRef<AbortController|null>(null);
  const [selectedGroup,setSelectedGroup]=useState('');
  const [moreLoading,setMoreLoading]=useState('');
  const generation=useRef(0);
  const controller=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    const token=++generation.current;
    controller.current?.abort();const next=new AbortController();controller.current=next;
    setLoading(true);setError('');setMoreLoading('');
    try {
      const result=await requestJson<Data>(`/api/workbench?period=${period}&part=tasks&filter=${taskFilter}`,{cache:'no-store',signal:next.signal});
      if(result.userId!==user.id)throw new Error('نشست تغییر کرده است؛ دوباره وارد شوید.');
      if(token===generation.current){setDataOwner(scope);writeWorkbenchCache(scope,`${period}:tasks:${taskFilter}`,result);setData(result);setSelectedGroup(current=>workbenchSelectedGroup(result.groups,current));}
    }catch(reason){if(token===generation.current&&!next.signal.aborted)setError(reason instanceof Error?reason.message:'دریافت کارپوشه انجام نشد.');}
    finally {if(token===generation.current)setLoading(false);}
  },[period,user.id,taskFilter,scope]);
  const refreshMetrics=useCallback(async()=>{
    const token=++metricsGeneration.current;metricsController.current?.abort();
    const next=new AbortController();metricsController.current=next;setMetricsLoading(true);setMetricsError('');
    try{
      const result=await requestJson<Data>(`/api/workbench?period=${period}&part=metrics`,{cache:'no-store',signal:next.signal});
      if(result.userId!==user.id)throw new Error('نشست تغییر کرده است؛ دوباره وارد شوید.');
      if(token===metricsGeneration.current){setMetricsOwner(scope);writeWorkbenchCache(scope,`${period}:metrics`,result);setMetricsData(result);}
    }catch(reason){if(token===metricsGeneration.current&&!next.signal.aborted)setMetricsError(reason instanceof Error?reason.message:'دریافت خلاصه انجام نشد.');}
    finally{if(token===metricsGeneration.current)setMetricsLoading(false);}
  },[period,user.id,scope]);
  useEffect(()=>{
    void refresh();void refreshMetrics();
    const visibleRefresh=()=>{if(document.visibilityState==='visible'){void refresh();void refreshMetrics();}};
    const interval=window.setInterval(visibleRefresh,60000);
    window.addEventListener('focus',visibleRefresh);
    const metricsToken=metricsGeneration,taskToken=generation;
    return()=>{++metricsToken.current;metricsController.current?.abort();++taskToken.current;controller.current?.abort();window.clearInterval(interval);window.removeEventListener('focus',visibleRefresh);};
  },[refresh,refreshMetrics]);
  const current=dataOwner===scope&&data?.userId===user.id&&data.range.mode===period&&(data.filter||'all')===taskFilter?data:null;
  const summary=metricsOwner===scope&&metricsData?.userId===user.id&&metricsData.range.mode===period?metricsData:null;
  const loadMore=async(group:Group)=>{
    if(moreLoading||loading||!current)return;
    const token=generation.current;setMoreLoading(group.id);setError('');
    try {
      const result=await requestJson<Data>(`/api/workbench?${new URLSearchParams({period,filter:taskFilter,part:'tasks',group:group.id,offset:String(group.tasks.length)})}`,{cache:'no-store',signal:controller.current?.signal});
      if(token!==generation.current||result.userId!==user.id)return;
      const fresh=result.groups.find(item=>item.id===group.id);
      setData(previous=>!previous?previous:{...previous,totalTasks:result.totalTasks,groups:previous.groups.map(item=>{
        const updated=result.groups.find(next=>next.id===item.id);
        return item.id===group.id?{...item,total:fresh?.total??item.total,tasks:[...new Map([...item.tasks,...(fresh?.tasks||[])].map(task=>[task.id,task])).values()]}:{...item,total:updated?.total??item.total};
      })});
    }catch(reason){if(token===generation.current)setError(reason instanceof Error?reason.message:'دریافت ادامهٔ کارها انجام نشد.');}
    finally{if(token===generation.current)setMoreLoading('');}
  };
  const openMetric=async(metric:Metric,offset=0)=>{
    if(metric.drilldown?.filter){setTaskFilter(metric.drilldown.filter);setSelectedGroup('');document.getElementById('workbench-tasks-title')?.scrollIntoView({block:'start'});return;}
    const token=++detailGeneration.current;detailController.current?.abort();const abort=new AbortController();detailController.current=abort;
    setSelectedMetric(metric);if(!offset)setMetricDetail(null);setDetailLoading(true);setDetailError('');
    try{
      const result=await requestJson<Data&{detail:MetricDetail}>(`/api/workbench?${new URLSearchParams({period,metric:metric.id,offset:String(offset)})}`,{cache:'no-store',signal:abort.signal});
      if(result.userId!==user.id)throw new Error('نشست تغییر کرده است.');
      if(token===detailGeneration.current)setMetricDetail(previous=>offset&&previous?{...result.detail,rows:[...previous.rows,...result.detail.rows]}:result.detail);
    }catch(reason){if(token===detailGeneration.current&&!abort.signal.aborted)setDetailError(reason instanceof Error?reason.message:'دریافت جزئیات انجام نشد.');}
    finally{if(token===detailGeneration.current)setDetailLoading(false);}
  };
  useEffect(()=>{setSelectedMetric(null);setMetricDetail(null);return()=>{++detailGeneration.current;detailController.current?.abort();};},[period,user.id,scope]);
  const shortcuts=workbenchShortcuts(user,allowedViews);
  const activeGroup=workbenchSelectedGroup(current?.groups||[],selectedGroup);
  const visibleGroups=current?.groups.filter(group=>group.total>0&&(!activeGroup||activeGroup===group.id))||[];
  const visibleNotices=sortNotificationsNewestFirst(notices.filter(notice=>allowedViews.has(notice.targetView))).slice(0,4);
  const pending=current?.totalTasks??null;
  const primary=shortcuts[0];
  const focus=current?workbenchFocus(current.groups,allowedViews,current.range.today,Date.parse(current.generatedAt)):null;
  const ordered=current?workbenchOrderedTasks(visibleGroups,allowedViews,current.range.today,Date.parse(current.generatedAt)):[];
  const queuePreview=5;
  const shownQueue=queueOpen?ordered:ordered.slice(0,queuePreview);
  const unreadCount=notices.filter(notice=>!notice.isRead&&allowedViews.has(notice.targetView)).length;
  const allowedNoticeCount=notices.filter(notice=>allowedViews.has(notice.targetView)).length;
  const unreadLabel=unreadCount>0?`${number(unreadCount)} خوانده‌نشده`:allowedNoticeCount>0?'همه خوانده شده':'اعلانی نیست';
  const unknownMetrics=summary?.metrics.filter(metric=>metric.value===null)||[];
  const timingText=(item:TimedTask)=>[
    item.ageHours===null?'سن کار: نامشخص':`سن کار: ${number(item.ageHours)} ساعت`,
    item.deadlineAt?`${item.timing}: ${displayDate(item.date)}${item.overdueHours?` · تأخیر ${number(item.overdueHours)} ساعت`:''}`:'مهلت تعیین نشده',
    item.slaHours===null?'SLA تعیین نشده':`SLA: ${number(item.slaHours)} ساعت`,
  ].join(' · ');
  const activitySummary=(<section className="panel role-home-summary" aria-labelledby="workbench-summary-title"><div className="role-home-panel-head"><div><h2 id="workbench-summary-title">خلاصهٔ فعالیت</h2><p>{summary?`${displayDate(summary.range.start)} تا ${displayDate(summary.range.end)}`:'بازهٔ انتخابی'} · {focus&&focus.actions.length>0?'کارت‌های بالا و صف کامل، مستقل از این بازه‌اند.':'کارهای باز مستقل از این بازه‌اند.'}</p></div><div className="role-home-period" role="group" aria-label="بازهٔ خلاصه"><button type="button" aria-pressed={period==='today'} onClick={()=>setPeriod('today')}>امروز</button><button type="button" aria-pressed={period==='week'} onClick={()=>setPeriod('week')}>این هفته تا امروز</button><button type="button" aria-pressed={period==='month'} onClick={()=>setPeriod('month')}>این ماه تا امروز</button></div></div>{unknownMetrics.length>0&&<p className="role-home-unknown" role="status">برخی عددها نامشخص‌اند · {number(unknownMetrics.length)} شاخص. داخل کارت «نامشخص» مانده و صفر حساب نشده است.</p>}{metricsError&&<div role="alert" className="role-home-error"><b>{readableError(metricsError)}</b><button type="button" disabled={metricsLoading} onClick={()=>void refreshMetrics()}>تلاش دوبارهٔ خلاصه</button></div>}{!summary&&metricsLoading?<div className="role-home-skeleton" role="status" aria-label="در حال دریافت خلاصه">{[1,2,3].map(id=><div key={id}/>)}</div>:summary?.metrics.length?<div className="role-home-metrics">{summary.metrics.map(metric=><article key={metric.id} className={metric.value===null?'is-unknown':undefined}><span>{metric.label}</span><strong>{metric.value===null?'نامشخص':number(metric.value)} <small>{metric.unit}</small></strong><p>{metric.detail}</p><small>{metric.scope} · {metric.period?.start?`${displayDate(metric.period.start)} تا ${displayDate(metric.period.end)}`:'همهٔ کارهای باز تا اکنون'}</small>{metric.drilldown&&<button type="button" className="text-button" onClick={()=>void openMetric(metric)}>مشاهدهٔ جزئیات همین عدد ←</button>}</article>)}</div>:<p className="role-home-empty">{metricsLoading?'در حال دریافت خلاصه…':'خلاصهٔ عددی برای دسترسی فعلی تعریف نشده است؛ اطلاعات تفصیلی از میانبرها باز می‌شود.'}</p>}{summary&&<small className="role-home-updated">آخرین دریافت: {new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'}).format(new Date(summary.generatedAt))}</small>}</section>);
  return <div className="role-home" dir="rtl">
    <section className="role-home-intro"><div><p className="eyebrow">کارپوشهٔ {user.displayName}</p>{managerial?<h2>کارهای من</h2>:<h1>کارهای من</h1>}<p className="muted">کارهای باز، ابلاغ‌ها و مسیرهای کاری شما در یک نگاه</p></div><div className="role-home-controls"><button type="button" className="secondary" onClick={()=>void refresh()} disabled={loading} aria-label="به‌روزرسانی کارپوشه">{loading?'در حال دریافت…':'به‌روزرسانی'}</button>{primary&&<button type="button" className="primary" onClick={()=>onNavigate(primary.view,primary.section)}>{primary.label}<span aria-hidden="true">←</span></button>}</div></section>
    {error&&<div className="role-home-error" role="alert"><b>{readableError(error)}</b><span>{current?'اعداد و کارها از آخرین دریافت موفق‌اند؛ ممکن است تغییر کرده باشند.':'اطلاعات دریافت نشده است؛ نبود داده به معنی صفر کار نیست.'}</span><button type="button" className="secondary" onClick={()=>void refresh()} disabled={loading}>تلاش دوباره</button></div>}
    {!managerial&&focus&&focus.actions.length>0&&<section className="panel role-home-focus" aria-labelledby="workbench-focus-title">
      <div className="role-home-panel-head"><div><h2 id="workbench-focus-title">اول اقدام کنید</h2><p>همین کارت‌ها برای اقدام الان‌اند. صف کامل پایین‌تر است و با این کارت‌ها یکی نیست. ترتیب: مهلت گذشته، مهلت نزدیک، سپس قدیمی‌ترین ثبت</p></div><a href="#workbench-tasks-title">صف کامل کارها ↓</a></div>
      <div className="role-home-focus-list">{focus.actions.map((item:TimedTask)=>{const task=item.task as WorkbenchTask;const tone=homeTone(item);return <button type="button" className={`tone-${tone}`} key={`${task.groupId}:${task.id}`} onClick={()=>onTask(task)}><i className="role-home-focus-ico" aria-hidden="true"><HomeMark tone={tone}/></i><b>{task.label}</b><span>{task.detail}</span><small>{timingText(item)}</small></button>;})}</div>
    </section>}
    {managerial?<details className="role-home-activity-disclosure"><summary>خلاصهٔ فعالیت حساب من</summary>{activitySummary}</details>:activitySummary}
    <div className="role-home-grid">
      <section className="panel role-home-tasks" aria-labelledby="workbench-tasks-title" aria-busy={loading}>
        <div className="role-home-panel-head"><div><p className="eyebrow">{focus&&focus.actions.length>0?'صف کامل، جدا از کارت‌های بالا':'منتظر اقدام شما'}</p><h2 id="workbench-tasks-title">کارهای باز <span className="role-home-count">{pending===null?'در حال دریافت…':number(pending)}</span></h2></div><small>{focus&&focus.actions.length>0?'این فهرست همهٔ کارهای باز است، نه فقط کارت‌های بالا. ':''}خواندن اعلان، کار را نمی‌بندد.</small></div>
        {allowedViews.has('tasks')&&onOpenTask&&<Suspense fallback={null}><HomeTasks onOpenTask={onOpenTask} onOpenTasks={()=>onNavigate('tasks')} onOpenAssistant={()=>onOpenAssistant?.()}/></Suspense>}
        {taskFilter!=='all'&&<p>فیلتر مهلت: {taskFilter==='overdue'?'مهلت گذشته':'مهلت امروز'} <button type="button" onClick={()=>setTaskFilter('all')}>نمایش همهٔ کارها</button></p>}
        {current&&current.groups.some(group=>group.total>0)&&<div className="role-home-filters" role="group" aria-label="فیلتر کارهای باز"><button type="button" aria-pressed={!activeGroup} onClick={()=>setSelectedGroup('')}>همه <span>{number(current.totalTasks)}</span></button>{current.groups.filter(group=>group.total>0).map(group=><button type="button" key={group.id} aria-pressed={activeGroup===group.id} onClick={()=>setSelectedGroup(group.id)}>{group.title}<span>{number(group.total)}</span></button>)}</div>}
        {!current&&loading&&<div className="role-home-skeleton" role="status" aria-label="در حال دریافت کارهای مجاز شما">{[1,2,3].map(id=><div key={id}/>)}</div>}
        {current&&!visibleGroups.length&&<div className="role-home-empty"><b>کار منتظر اقدام ثبت نشده است.</b><span>میانبرها برای ثبت جدید و مشاهدهٔ سوابق در دسترس‌اند.</span></div>}
        {shownQueue.length>0&&<ul className="role-home-ordered">{shownQueue.map((item:TimedTask)=>{const task=item.task as WorkbenchTask;return <li key={`${task.groupId}:${task.id}`} className={`tone-${homeTone(item)}`}><button type="button" onClick={()=>onTask(task)} aria-label={`بازکردن ${task.label}`}><i className="role-home-dot" aria-hidden="true"/><div className="role-home-task-copy"><b>{task.label}</b><span>{task.detail}</span><small>{timingText(item)}</small></div><div className="role-home-task-meta"><span className="role-home-status">{workbenchStatusLabels[task.status as keyof typeof workbenchStatusLabels]||task.status}</span><span aria-hidden="true">←</span></div></button></li>;})}</ul>}
        {ordered.length>queuePreview&&<button type="button" className="role-home-more" aria-expanded={queueOpen} onClick={()=>setQueueOpen(open=>!open)}>{queueOpen?'جمع کردن صف':`نمایش بقیه · ${number(ordered.length-queuePreview)}`}</button>}
        {visibleGroups.filter(group=>group.tasks.length<group.total).map(group=><button type="button" key={group.id} className="role-home-more" disabled={Boolean(moreLoading)||loading} onClick={()=>void loadMore(group)}>{moreLoading===group.id?'در حال دریافت…':`بیشتر از ${group.title} · ${number(group.tasks.length)} از ${number(group.total)}`}</button>)}
      </section>
      <div className="role-home-side"><section className="panel role-home-shortcuts" aria-labelledby="workbench-shortcuts-title"><div className="role-home-panel-head"><h2 id="workbench-shortcuts-title">دسترسی سریع</h2></div><div>{shortcuts.map(shortcut=><button type="button" key={`${shortcut.view}:${shortcut.section}`} onClick={()=>onNavigate(shortcut.view,shortcut.section)}><span>{shortcut.label}</span><span aria-hidden="true">←</span></button>)}</div></section>
        <section className="panel role-home-notices" aria-labelledby="workbench-notices-title"><div className="role-home-panel-head"><h2 id="workbench-notices-title">ابلاغ‌ها و پیام‌ها</h2><small className={unreadCount>0?'':'is-clear'}>{unreadLabel}</small></div>{visibleNotices.length?<ul>{visibleNotices.map(notice=><li key={notice.id}><button type="button" className={notice.isRead?'':'unread'} disabled={noticePending} onClick={()=>void noticeAction(notice)}><b>{notice.title}</b><span>{notice.detail}</span><small>{formatNotificationDateTime(notice.createdAt)} · {notice.isRead?'خوانده‌شده':'خوانده‌نشده'}</small></button></li>)}</ul>:<p className="role-home-empty">اعلانی برای نمایش وجود ندارد.</p>}{noticeError&&<p role="alert">{noticeError}</p>}<div className="form-actions">{onViewAll&&<button type="button" onClick={onViewAll}>همهٔ اعلان‌ها</button>}{onReadAll&&<button type="button" disabled={noticePending||!notices.some(notice=>!notice.isRead)} onClick={()=>void noticeAction()}>خواندن همه</button>}</div></section></div>
    </div>

    {selectedMetric&&<section className="panel" aria-label="جزئیات شاخص"><div className="role-home-panel-head"><h2>{selectedMetric.label}</h2><button type="button" onClick={()=>{++detailGeneration.current;detailController.current?.abort();setSelectedMetric(null);}}>بستن جزئیات</button></div><p>{selectedMetric.scope} · {selectedMetric.calculation||selectedMetric.detail}</p><p>{displayDate(summary?.range.start)} تا {displayDate(summary?.range.end)}</p>{detailError&&<p role="alert">{detailError}<button type="button" onClick={()=>void openMetric(selectedMetric)}>تلاش دوبارهٔ جزئیات</button></p>}{metricDetail&&<><p>{number(metricDetail.total)} ردیف در همین بازه و محدوده</p><table><thead><tr><th>تاریخ</th><th>شرح</th><th>مقدار ({selectedMetric.unit})</th></tr></thead><tbody>{metricDetail.rows.map(row=><tr key={row.id}><td>{displayDate(row.date)}</td><td>{row.label}</td><td>{number(row.value)}</td></tr>)}</tbody></table>{metricDetail.nextOffset!==null&&<button type="button" disabled={detailLoading} onClick={()=>void openMetric(selectedMetric,metricDetail.nextOffset!)}>ردیف‌های بیشتر</button>}</>}{detailLoading&&<p role="status">در حال دریافت جزئیات…</p>}</section>}
    {directory&&<details className="role-home-directory"><summary>فهرست کامل مسیرهای ممیزی</summary>{directory}</details>}
  </div>;
}
