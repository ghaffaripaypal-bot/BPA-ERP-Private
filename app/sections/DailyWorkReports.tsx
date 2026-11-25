"use client";
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../components/FormDraft";
import {useCallback,useEffect,useMemo,useRef,useState,type ComponentType} from 'react';
import {DAILY_REPORT_RECIPIENT,DAILY_REPORT_COPY_RECIPIENT,tehranDay,displayReportDate,parseReportDate,reportDutyLabels,type DailyAttachment} from '../lib/daily-work-report.mjs';
import {canReceiveAllDailyReports} from '../lib/daily-report-recipient.mjs';
import {requestFormContextChange,markFormSaved} from '../lib/form-context.mjs';
import '../daily-work-reports.css';
import {DailyReportScore,reportScoreLabel,type ReportReview} from './DailyReportScore';
import {DailyReportDiscussion} from './DailyReportDiscussion';
import {ReportPerformance} from './ReportPerformance';
import {performanceDateRange,validPerformanceThresholds} from '../lib/report-performance.mjs';
import {reportInstantIso,formatReportInstant} from '../lib/report-time.mjs';
import type {ReportPerformanceData} from '../lib/report-performance.mjs';
import {requestJson} from '../lib/bounded-json-request.mjs';
import {createReportTabLoader} from '../lib/report-tab-loading.mjs';
import {pushAppLocation,observeAppLocation} from '../lib/app-history.mjs';
import {permissionAllows} from '../lib/access-policy.mjs';
import {TaskDailyFeed} from './TaskDailyFeed';

type User={id:string;displayName:string;roleTitle:string;permissions?:Array<{viewId:string;canView:number|boolean}>};
type Report=ReportReview&{id:string;userId:string;reportDate:string;authorName:string;authorRole:string;title:string;body:string;attachments:DailyAttachment[];status:string;submittedAt:string;seenAt:string;revision:number;discussionUnreadCount?:number};
type Roster=User&{isRequired:number;dutyStatus:string;submittedAt:string;breachStatus?:string};
export type Data={effectiveFilters?:{period:string;from:string;to:string};performance?:ReportPerformanceData|null;userId:string;isManager:boolean;canApprove?:boolean;date:string;today:string;mine:Report|null;focused?:Report|null;dutyStatus:string;reports:Report[];nextOffset:number|null;users:Roster[];roster:Roster[];authors?:{id:string;displayName:string}[]};
const num=(n:number)=>n.toLocaleString('fa-IR');
const time=(value:string)=>{const iso=reportInstantIso(value);return iso?formatReportInstant(iso):'';};
const fileHref=(file:DailyAttachment)=>`/api/files?${new URLSearchParams({key:file.data.slice(3)})}`;
function FileList({files,onRemove}:{files:DailyAttachment[];onRemove?:(index:number)=>void}){
  return <div className="dr-files">{files.map((file,index)=><div className="dr-file" key={file.data}><span className="dr-file-type">{file.name.split('.').at(-1)?.toUpperCase().slice(0,5)||'FILE'}</span><a href={fileHref(file)} download={file.name} target="_blank" rel="noopener noreferrer"><b>{file.name}</b><small>دریافت فایل · {num(Math.ceil(file.size/1024))} کیلوبایت</small></a>{onRemove&&<button type="button" className="dr-remove" aria-label={`حذف پیوست ${file.name}`} onClick={()=>onRemove(index)}>×</button>}</div>)}</div>;
}
export {DailyReportReminder} from './DailyReportReminder';
export function DailyWorkReports({user,focus,DatePicker,performanceOnly=false}:{user:User;focus?:{id:string;token:number;digestDate?:string};performanceOnly?:boolean;DatePicker?:ComponentType<{label:string;value:string;onChange:(value:string)=>void;allowTextInput?:boolean}>}){
  const [date,setDate]=useState(()=>performanceOnly&&typeof window!=='undefined'?parseReportDate(new URLSearchParams(window.location.search).get('performanceDate')||'')||tehranDay():tehranDay()),[dateText,setDateText]=useState(()=>displayReportDate(date));
  const reportDraft=useDraftActions(`daily-report:${date}`),calendarDraft=useDraftActions(`daily-report-calendar:${date}`);
  const draftStatus=useRef({report:reportDraft.hasDraft,calendar:calendarDraft.hasDraft});
  useEffect(()=>{draftStatus.current={report:reportDraft.hasDraft,calendar:calendarDraft.hasDraft};},[reportDraft.hasDraft,calendarDraft.hasDraft]);
  const manager=user.id===DAILY_REPORT_RECIPIENT;
  const receiveAll=canReceiveAllDailyReports(user);
  const copyRecipient=user.id===DAILY_REPORT_COPY_RECIPIENT||receiveAll;
  const allowedTabs=useMemo(()=>performanceOnly?['performance']:manager?['inbox','performance','missing','calendar']:['today','history',...(copyRecipient?['inbox']:[]),'performance'],[performanceOnly,manager,copyRecipient]);
  const readTab=useCallback(()=>{const value=typeof window==='undefined'?'':new URLSearchParams(window.location.search).get('dailyReportTab')||'';return allowedTabs.includes(value)?value:allowedTabs[0];},[allowedTabs]);
  const [storedTab,setTab]=useState(readTab),tab=allowedTabs.includes(storedTab)?storedTab:allowedTabs[0];
  const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const tabLoader=useRef(createReportTabLoader()),requestController=useRef<AbortController|null>(null);
  const owner=JSON.stringify({user,performanceOnly});
  const [dataOwner,setDataOwner]=useState('');
  useEffect(()=>{const loader=tabLoader.current;return()=>{loader.clear();requestController.current?.abort();};},[owner]);
  const [title,setTitle]=useDraftState(`daily-report:${date}`, "title", ''),[body,setBody]=useDraftState(`daily-report:${date}`, "body", ''),[files,setFiles]=useDraftState<DailyAttachment[]>(`daily-report:${date}`, "files", []),[revision,setRevision]=useState(0),[savedFingerprint,setSavedFingerprint]=useState(''),[selected,setSelected]=useState<Report|null>(null),[selectedUsers,setSelectedUsers]=useDraftState<string[]>(`daily-report-calendar:${date}`, "selectedUsers", []),[calendarDirty,setCalendarDirty]=useState(false);
  const reviewForm=useRef<HTMLFormElement>(null),discussionForm=useRef<HTMLFormElement>(null),viewer=useRef<HTMLDivElement>(null);
  const [detailOpen,setDetailOpen]=useState(false);
  const consumedFocus=useRef<{id:string;token:number}|null>(null);
  const activeContextForm=()=>discussionForm.current?.dataset.bpaUnsaved==='true'?discussionForm.current:reviewForm.current||form.current;
  const [reviewBusy,setReviewBusy]=useState(false);
  const emptyFilters={period:performanceOnly?'this_month':'all',authorId:'',from:'',to:'',search:''};
  const readUrl=()=>{if(!performanceOnly||typeof window==='undefined')return {...emptyFilters};const query=new URLSearchParams(window.location.search),period=query.get('performancePeriod')||emptyFilters.period;return {period:['all','day','range','this_month','last_month','last3months'].includes(period)?period:emptyFilters.period,authorId:query.get('performanceAuthor')||'',from:parseReportDate(query.get('performanceFrom')||''),to:parseReportDate(query.get('performanceTo')||''),search:(query.get('performanceSearch')||'').slice(0,200)};};
  const draftFilters=(value:typeof emptyFilters)=>({...value,from:value.from?displayReportDate(value.from):'',to:value.to?displayReportDate(value.to):''});
  const readThresholds=():[number,number]=>{if(!performanceOnly||typeof window==='undefined')return [60,80];const q=new URLSearchParams(window.location.search),low=q.has('performanceLow')?Number(q.get('performanceLow')):60,high=q.has('performanceHigh')?Number(q.get('performanceHigh')):80;return validPerformanceThresholds(low,high)?[low,high]:[60,80];};
  const [filters,setFilters]=useState(readUrl),[filterDraft,setFilterDraft]=useState(()=>draftFilters(readUrl())),[thresholds,setThresholds]=useState<[number,number]>(readThresholds);
  const writeUrl=(next:typeof emptyFilters,colors=thresholds,selectedDate=date)=>{if(!performanceOnly)return;const url=new URL(window.location.href);for(const [key,value] of Object.entries({performancePeriod:next.period,performanceAuthor:next.authorId,performanceFrom:next.period==='range'?next.from:'',performanceTo:next.period==='range'?next.to:'',performanceSearch:next.search,performanceLow:String(colors[0]),performanceHigh:String(colors[1])})){if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);}if(next.period==='day')url.searchParams.set('performanceDate',selectedDate);else url.searchParams.delete('performanceDate');if(url.href!==window.location.href)pushAppLocation(window.history.state,'',url.href);};
  useEffect(()=>{const restore=()=>{setTab(readTab());};return observeAppLocation(restore);},[readTab]);
  useEffect(()=>{if(!performanceOnly)return;const restore=()=>{const next=readUrl();setFilters(next);setFilterDraft(draftFilters(next));setThresholds(readThresholds());const queryDate=new URLSearchParams(window.location.search).get('performanceDate');if(queryDate&&parseReportDate(queryDate)){setDate(queryDate);setDateText(displayReportDate(queryDate));}};return observeAppLocation(restore);},[performanceOnly]);

  const listMode=['inbox','history','performance'].includes(tab);
  const form=useRef<HTMLFormElement>(null),generation=useRef(0),attempt=useRef<{fingerprint:string;requestId:string}|null>(null);
  const fingerprint=JSON.stringify({title,body,files}),dirty=savedFingerprint!==''&&fingerprint!==savedFingerprint;
  const readOnly=data?.mine?.status==='submitted',mode=(tab==='inbox'||(tab==='performance'&&manager))?'inbox':'mine';
  const hydrate=(mine:Report|null,force=false)=>{const t=mine?.title||'',b=mine?.body||'',f=mine?.attachments||[];if(force||!draftStatus.current.report||mine?.status==='submitted'){setTitle(t);setBody(b);setFiles(f);}setRevision(mine?.revision||0);setSavedFingerprint(JSON.stringify({title:t,body:b,files:f}));};
  const load=useCallback(async(offset=0,hydrateForm=true)=>{
    const token=++generation.current;requestController.current?.abort();const controller=new AbortController();requestController.current=controller;if(offset)setLoadingMore(true);else{setLoading(true);setLoadingMore(false);setData(null);}setError('');
    try{const url=`/api/daily-reports?${new URLSearchParams({date,mode,offset:String(offset),reportId:focus?.id||'',performance:tab==='performance'?'1':'',...(listMode?{...filters,authorId:mode==='inbox'?filters.authorId:''}:{})})}`;
      const request=()=>requestJson<Data>(url,{cache:'no-store',signal:controller.signal});
      const result=offset?await request():await tabLoader.current.load(owner,url,request);
      if(result.userId!==user.id||result.isManager!==manager)throw Error('نشست تغییر کرده است؛ دوباره وارد شوید.');
      if(token!==generation.current)return;
      setDataOwner(owner);setData(old=>offset?{...result,reports:[...new Map([...(old?.reports||[]),...result.reports].map(r=>[r.id,r] as const)).values()]}:result);
      if(hydrateForm&&!offset)hydrate(result.mine);
      if(!offset){
        if(!draftStatus.current.calendar)setSelectedUsers(result.users.filter(u=>u.isRequired).map(u=>u.id));
        setCalendarDirty(draftStatus.current.calendar);
        setSelected(previous=>focus?.id&&previous?.id===focus.id&&result.focused?.id===focus.id?result.focused:null);
      }
    }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:'دریافت گزارش‌ها انجام نشد.');}finally{if(token===generation.current){setLoading(false);setLoadingMore(false);}}
  },[date,mode,user.id,focus?.id,listMode,filters,tab,owner,manager]);
  useEffect(()=>{if(reportDraft.hydrating||calendarDraft.hydrating)return;void load();return()=>{++generation.current;requestController.current?.abort();};},[load,reportDraft.hydrating,calendarDraft.hydrating]);
  useEffect(()=>{
    if(loading||!data||dataOwner!==owner||data.userId!==user.id||performanceOnly||focus?.id)return;
    const index=allowedTabs.indexOf(tab),adjacent=allowedTabs.filter((_,i)=>Math.abs(i-index)===1);
    for(const next of adjacent){const isList=['inbox','history','performance'].includes(next),nextMode=next==='inbox'||(next==='performance'&&manager)?'inbox':'mine';
      const url=`/api/daily-reports?${new URLSearchParams({date,mode:nextMode,offset:'0',reportId:'',performance:next==='performance'?'1':'',...(isList?{...filters,authorId:nextMode==='inbox'?filters.authorId:''}:{})})}`;
      void tabLoader.current.prefetch(owner,url,async signal=>{const result=await requestJson<Data>(url,{cache:'no-store',signal});if(result.userId!==user.id||result.isManager!==manager)throw Error('SESSION_CHANGED');return result;});
    }
  },[loading,data,dataOwner,user.id,performanceOnly,focus?.id,tab,date,filters,manager,owner,allowedTabs]);
  useEffect(() => {
    if (!manager || performanceOnly || !focus?.digestDate || parseReportDate(focus.digestDate) !== focus.digestDate) return;
    setDate(focus.digestDate);
    setDateText(displayReportDate(focus.digestDate));
    setTab('missing');
  }, [focus?.token, focus?.digestDate, manager, performanceOnly]);
  useEffect(()=>{if(!focus?.id)return;const reportDate=focus.id.slice(-10);if(parseReportDate(reportDate)){setDate(reportDate);setDateText(displayReportDate(reportDate));setTab(manager||(copyRecipient&&!focus.id.startsWith('DWR-'+user.id+'-'))?'inbox':'history');}},[focus?.token,focus?.id,manager,copyRecipient,user.id]);
  useEffect(()=>{
    if(!focus?.id||!data||loading||(consumedFocus.current?.id===focus.id&&consumedFocus.current.token===focus.token))return;
    const report=data.focused?.id===focus.id?data.focused:data.reports.find(r=>r.id===focus.id);
    if(report){consumedFocus.current={id:focus.id,token:focus.token};setSelected(report);setDetailOpen(true);}
  },[focus?.id,focus?.token,data,loading]);
  useEffect(()=>{const onUnload=(e:BeforeUnloadEvent)=>{if(dirty||calendarDirty||uploading||busy){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',onUnload);return()=>window.removeEventListener('beforeunload',onUnload);},[dirty,calendarDirty,uploading,busy]);
  useEffect(()=>{if(form.current)form.current.dispatchEvent(new Event(dirty||calendarDirty?'bpa:form-unsaved':'bpa:form-saved',{bubbles:true}));},[dirty,calendarDirty,tab,loading]);
  const changeContext=(apply:()=>void)=>{if(busy||uploading||reviewBusy)return;void requestFormContextChange(activeContextForm(),()=>{setNotice('');apply();});};
  const changeReportDate=(value:string)=>changeContext(()=>{setDateText(value);const parsed=parseReportDate(value);if(parsed){setDate(parsed);if(tab==='performance'&&filters.period==='day')writeUrl(filters,thresholds,parsed);}});
  const post=async(payload:Record<string,unknown>)=>{tabLoader.current.clear();const r=await fetch('/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const d=await r.json();if(!r.ok)throw Error(d.error||'ثبت انجام نشد.');return d;};
  const save=async(action:'draft'|'submit')=>{
    if(busy||uploading)return;if(action==='submit'&&!body.trim()){setError('شرح گزارش را بنویسید.');return;}
    setBusy(true);setError('');setNotice('');const fp=JSON.stringify({action,date,title,body,files,revision});
    if(attempt.current?.fingerprint!==fp)attempt.current={fingerprint:fp,requestId:crypto.randomUUID()};
    try{const result=await post({action,reportDate:date,title,body,attachments:files,revision,requestId:attempt.current!.requestId});
      hydrate(result.report,true);setData(d=>d?{...d,mine:result.report}:d);attempt.current=null;markFormCommitted(form.current);markFormSaved(form.current);
      setNotice(action==='submit'?'گزارش ثبت و برای مدیر ارسال شد.':'پیش‌نویس ذخیره شد؛ برای تکمیل الزام روزانه باید ارسال نهایی کنی.');
      try{await load(0,false);}catch{/* Receipt remains independent of refreshing. */}
    }catch(e){setError(e instanceof Error?e.message:'نتیجهٔ ارسال نامشخص است؛ سابقه را بررسی کنید.');}finally{setBusy(false);}
  };
  const upload=async(chosen:FileList|null)=>{
    if(!chosen||busy||uploading)return;
    if(files.length+chosen.length>10){setError('حداکثر ۱۰ پیوست انتخاب کنید.');return;}
    setUploading(true);setError('');
    try{for(const file of Array.from(chosen)){
      if(!file.size||file.size>50*1024*1024)throw Error('فایل خالی مجاز نیست؛ حداکثر حجم هر فایل ۵۰ مگابایت است.');
      const r=await fetch('/api/files?kind=daily-report',{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file});const result=await r.json();if(!r.ok)throw Error(result.error||'بارگذاری فایل انجام نشد.');setFiles(old=>[...old,result.attachment]);
    }}catch(e){setError(e instanceof Error?e.message:'پیوست ارسال نشد.');}finally{setUploading(false);}
  };
  useEffect(()=>{if(detailOpen&&selected?.id&&matchMedia('(max-width:760px)').matches)requestAnimationFrame(()=>viewer.current?.scrollIntoView({block:'start'}));},[detailOpen,selected?.id]);
  const unreadChanged=useCallback((id:string,count:number)=>{setData(d=>d?{...d,reports:d.reports.map(r=>r.id===id?{...r,discussionUnreadCount:count}:r)}:d);},[]);
  useEffect(()=>{
    let active=true;const refresh=async()=>{if(document.hidden)return;try{const r=await fetch('/api/daily-reports?unread=1',{cache:'no-store'}),d=await r.json();if(!r.ok||!active||d.userId!==user.id)return;
      const counts=new Map<string,number>(d.unread.map((row:{reportId:string;count:number})=>[row.reportId,row.count]));
      setData(old=>old?{...old,reports:old.reports.map(report=>({...report,discussionUnreadCount:counts.get(report.id)||0}))}:old);
    }catch{/* Preserve the current list and draft until the next refresh. */}};
    const timer=setInterval(()=>void refresh(),15000);document.addEventListener('visibilitychange',refresh);return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[user.id]);
  const see=async(report:Report)=>{if(reviewBusy)return;if(selected?.id===report.id){setDetailOpen(true);return;}if(!await requestFormContextChange(activeContextForm(),()=>{setSelected(report);setDetailOpen(true);}))return;if(manager&&!report.seenAt)try{await post({action:'mark-seen',id:report.id});setData(d=>d?{...d,reports:d.reports.map(r=>r.id===report.id?{...r,seenAt:new Date().toISOString()}:r)}:d);}catch(e){setError(e instanceof Error?e.message:'وضعیت دیده‌شدن ثبت نشد.');}};
  const reports=data?.reports||[];
  const reviewed=(report:Report)=>{setSelected(old=>old?.id===report.id?report:old);setData(d=>d?{...d,focused:d.focused?.id===report.id?report:d.focused,mine:d.mine?.id===report.id?report:d.mine,reports:d.reports.map(r=>r.id===report.id?report:r)}:d);};
  const applyFilters=(clear=false)=>{const next=clear?emptyFilters:{...filterDraft,from:filterDraft.from?parseReportDate(filterDraft.from):'',to:filterDraft.to?parseReportDate(filterDraft.to):''};if(!clear&&next.period==='range'&&((filterDraft.from&&!next.from)||(filterDraft.to&&!next.to)||(!next.from&&!next.to)||(next.from&&next.to&&next.from>next.to))){setError('بازهٔ تاریخ معتبر نیست؛ تاریخ پایان نباید پیش از شروع باشد.');return;}changeContext(()=>{setError('');setFilters(next);writeUrl(next);if(clear)setFilterDraft(draftFilters(emptyFilters));});};
  const effectiveRange=data?.effectiveFilters||(filters.period==='day'?{from:date,to:date}:filters.period==='range'?filters:performanceDateRange(filters.period));
  const roster=(data?.roster||[]).filter(u=>u.isRequired),unsubmitted=roster.filter(u=>['missing','due'].includes(u.dutyStatus));
  const tabItems=manager?[['inbox','گزارش‌های دریافتی'],['performance','گزارش عملکرد'],['missing','پیگیری ثبت روزانه'],['calendar','روزهای کاری']]:[['today','گزارش امروز'],['history','گزارش‌های من'],...(copyRecipient?[['inbox','گزارش‌های دریافتی']]:[]),['performance','آرشیو ارزیابی من']];
  return <section className="daily-reports" dir="rtl">
    <header className="dr-heading"><div><p className="eyebrow">{performanceOnly?'گزارش‌ها / عملکرد پرسنل':'گزارش و پیگیری روزانهٔ همکاران'}</p><h1>{performanceOnly?'آرشیو ارزیابی گزارش‌های پرسنل':'گزارش کار روزانه'}</h1><p>{performanceOnly?'میانگین ماهانه و روند ارزیابی گزارش‌های روزانه؛ مستقل از راندمان تولید و محاسبات حقوق.':'شرح کار و پیوست‌ها را برای مدیر ارسال کن؛ سوابق هر روز جدا نگهداری می‌شود.'}</p></div>{(!listMode||filterDraft.period==='day')&&<div className="dr-date">{DatePicker?<DatePicker label="تاریخ گزارش" value={dateText.replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))} onChange={changeReportDate}/>:<><label htmlFor="daily-report-date">تاریخ شمسی</label><div><input id="daily-report-date" inputMode="numeric" value={dateText} onChange={e=>setDateText(e.target.value)} placeholder={displayReportDate(tehranDay())}/><button type="button" disabled={busy||uploading} onClick={()=>{const d=parseReportDate(dateText);if(!d){setError(`تاریخ را مانند ${displayReportDate(tehranDay())} وارد کن.`);return;}changeReportDate(dateText);}}>نمایش</button></div></>}</div>}</header>
    {!performanceOnly&&<nav className="dr-tabs" aria-label="بخش‌های گزارش روزانه">{tabItems.map(([id,label])=><button key={id} type="button" className={tab===id?'active':''} aria-current={tab===id?'page':undefined} onClick={()=>changeContext(()=>{const url=new URL(window.location.href);url.searchParams.set('dailyReportTab',id);if(pushAppLocation(window.history.state,'',url.href))setTab(id);})}>{label}</button>)}</nav>}
    {error&&<div className="form-error" role="alert">{error} <button type="button" disabled={busy||uploading} onClick={()=>changeContext(()=>void load())}>دریافت دوباره</button></div>}
    {notice&&<div className="dr-notice" role="status">{notice}</div>}
    {loading&&<div role="status" aria-label="در حال دریافت گزارش‌ها" data-report-skeleton className="dr-card"><p>در حال دریافت گزارش‌ها…</p>{[1,2,3].map(row=><div key={row} aria-hidden="true" style={{height:24,marginBlock:12,borderRadius:8,background:'var(--border, #e5e7eb)',opacity:0.55,width:`${100-row*12}%`}}/>)}</div>}
    {!loading&&dataOwner===owner&&data?.userId===user.id&&data.isManager===manager&&<>
      {tab==='today'&&data.dutyStatus!=='on-leave'&&<p className="dr-notice">مهلت ارسال در روز کاری ساعت ۲۰ است؛ عدم ارسال در مهلت مشمول جریمهٔ انضباطی همان ماه است: بار اول ۲۰۰ هزار تومان و هر بار ۱۰۰ هزار تومان بیشتر. پنجشنبه، جمعه و تعطیلات رسمی مستثنا هستند.</p>}
      {tab==='today'&&<div className="dr-grid"><DraftForm draftId={`daily-report:${date}`} ref={form} className="dr-card dr-form" data-bpa-unsaved={dirty?'true':'false'} onSubmit={e=>{e.preventDefault();void save('submit');}}>
        <input type="hidden" name="reportAttachments" value={JSON.stringify(files)}/>
        <div className="dr-card-title"><h2>{readOnly?'گزارش ارسال‌شده':'امروز چه کارهایی انجام دادی؟'}</h2><span className="dr-badge">{readOnly?data.mine?.seenAt?'دیده‌شده':'ارسال‌شده':'پیش‌نویس'}</span></div>
        <div className="dr-meta"><div><small>گزارش‌دهنده</small><b>{user.displayName}</b></div><div><small>نقش</small><b>{user.roleTitle}</b></div><div><small>تاریخ گزارش</small><b>{displayReportDate(date)}</b></div></div>
        <label className="dr-label">عنوان کوتاه <small>اختیاری</small><input name="reportTitle" value={title} maxLength={180} disabled={readOnly||busy} onChange={e=>setTitle(e.target.value)}/></label>
        <label className="dr-label">شرح گزارش <small>الزامی</small><textarea name="reportBody" value={body} maxLength={12000} disabled={readOnly||busy} onChange={e=>setBody(e.target.value)} placeholder="کارهای انجام‌شده، نتیجه و موضوعاتی که نیاز به پیگیری دارند…"/></label>
        {permissionAllows(user,'dashboard:tasks')&&<TaskDailyFeed date={date} onInsert={readOnly?undefined:text=>setBody(current=>current.trim()?`${current.trimEnd()}\n${text}`:text)}/>}
        <p className="dr-hint">{num(body.length)} از ۱۲٬۰۰۰ نویسه · متن آزاد؛ آمار تولید و QC در فرم‌های تخصصی ثبت می‌شوند.</p>
        <div className="dr-label">پیوست گزارش <small>اختیاری · تا ۱۰ فایل</small></div>
        {!readOnly&&<label className="dr-upload"><span><b>{uploading?'در حال بارگذاری…':'عکس یا فایل مرتبط را اضافه کن'}</b><small>حداکثر ۵۰ مگابایت برای هر فایل</small></span><span className="dr-file-button">انتخاب فایل</span><input type="file" multiple disabled={busy||uploading} onChange={e=>{void upload(e.target.files);e.target.value='';}}/></label>}
        <FileList files={files} onRemove={!readOnly&&!busy&&!uploading?i=>setFiles(old=>old.filter((_,index)=>index!==i)):undefined}/>
        {!readOnly&&<footer className="dr-actions"><small>گیرنده: مدیر</small><div><button type="button" disabled={busy||uploading} onClick={()=>void save('draft')}>ذخیرهٔ پیش‌نویس</button><button className="dr-primary" type="submit" disabled={busy||uploading||!body.trim()}>{busy?'در حال ثبت…':'ارسال گزارش به مدیر'}</button></div></footer>}
        {readOnly&&<><p className="dr-notice">{time(data.mine!.submittedAt)&&<>ارسال‌شده در <bdi dir="ltr" data-report-submitted-at>{time(data.mine!.submittedAt)}</bdi>. </>}گزارش نهایی این روز ثبت شده است.</p><DailyReportScore report={data.mine!} manager={false}/></>}
      </DraftForm><aside className="dr-aside"><div className={`dr-card dr-status ${['missing','late'].includes(data.dutyStatus)?'is-late':''}`}><h3>{reportDutyLabels[data.dutyStatus]}</h3><p>{data.dutyStatus==='not-required'?'روزهای حضور در کار توسط مدیر تعیین می‌شوند. امکان ثبت گزارش برای این روز هم وجود دارد.':'گزارش روز کاری باید تا ساعت ۲۰ به وقت تهران ارسال شود. پیش‌نویس، ارسال نهایی محسوب نمی‌شود.'}</p>{['missing','late'].includes(data.dutyStatus)&&<small>عدم ارسال در مهلت مشمول جریمهٔ انضباطی همان ماه است؛ مبلغ در دفتر جرایم حقوق دیده می‌شود.</small>}</div><div className="dr-card"><h3>گیرندهٔ گزارش</h3><b>مدیر</b><p>مدیر گزارش را دریافت می‌کند. پس از ارسال، یک نسخهٔ فقط‌خواندنی برای عبدلی نیز فرستاده می‌شود.</p></div></aside>{data.mine?.status==='submitted'&&<DailyReportDiscussion key={"thread-"+data.mine.id} reportId={data.mine.id} approved={!!data.mine.reviewApproved} userId={user.id} formRef={discussionForm} onBusy={setReviewBusy}/>}</div>}
      {listMode&&<><div className="dr-list-top"><h2>{tab==='performance'?'گزارش عملکرد و روند امتیاز':tab==='inbox'?'گزارش‌های دریافتی':'سوابق گزارش‌های من'}</h2><span className="dr-hint">{filters.period==='all'?'همهٔ تاریخ‌ها؛ محدود به امروز نیست':filters.period==='day'?displayReportDate(date):'بازهٔ تاریخ انتخاب‌شده'}</span></div>
      <DraftForm draftId={'daily-report-filters'} data-no-unsaved-guard="true" className={`dr-card dr-report-filters ${filterDraft.period==='range'?'has-range':''}`} aria-label="فیلتر گزارش‌ها" onSubmit={e=>{e.preventDefault();applyFilters();}}>
       {(manager||(receiveAll&&tab==='inbox'))&&<label>گزارش‌دهنده<select aria-label="گزارش‌دهنده" value={filterDraft.authorId} onChange={e=>setFilterDraft(f=>({...f,authorId:e.target.value}))}><option value="">همهٔ افراد</option>{data.authors?.map(u=><option key={u.id} value={u.id}>{u.displayName}</option>)}</select></label>}
       <label>محدودهٔ تاریخ<select aria-label="محدودهٔ تاریخ" value={filterDraft.period} onChange={e=>setFilterDraft(f=>({...f,period:e.target.value}))}>{tab==='performance'&&<><option value="this_month">این ماه</option><option value="last_month">ماه قبل</option><option value="last3months">۳ ماه اخیر</option></>}<option value="all">همهٔ تاریخ‌ها</option><option value="day">یک روز مشخص</option><option value="range">بازهٔ تاریخ</option></select></label>
       {filterDraft.period==='range'&&<>{DatePicker?<><DatePicker allowTextInput label="گزارش‌ها از تاریخ" value={filterDraft.from} onChange={value=>setFilterDraft(f=>({...f,from:value}))}/><DatePicker allowTextInput label="گزارش‌ها تا تاریخ" value={filterDraft.to} onChange={value=>setFilterDraft(f=>({...f,to:value}))}/></>:<><label>گزارش‌ها از تاریخ<input aria-label="گزارش‌ها از تاریخ" value={filterDraft.from} placeholder="۱۴۰۵/۰۷/۰۱" onChange={e=>setFilterDraft(f=>({...f,from:e.target.value}))}/></label><label>گزارش‌ها تا تاریخ<input aria-label="گزارش‌ها تا تاریخ" value={filterDraft.to} placeholder="۱۴۰۵/۰۷/۳۰" onChange={e=>setFilterDraft(f=>({...f,to:e.target.value}))}/></label></>}</>}
       <label className="dr-filter-search">جست‌وجوی گزارش‌ها<input aria-label="جست‌وجوی گزارش‌ها" value={filterDraft.search} maxLength={200} onChange={e=>setFilterDraft(f=>({...f,search:e.target.value}))} placeholder="نام، عنوان یا متن؛ در همهٔ گزارش‌های این فیلتر"/></label><div className="dr-filter-actions"><button className="dr-primary" type="submit">اعمال فیلتر</button><button type="button" onClick={()=>applyFilters(true)}>پاک‌کردن فیلترها</button></div>
      </DraftForm>{tab==='performance'&&<p className="dr-notice dr-effective-range">{filters.period==='all'?'همهٔ تاریخ‌ها':`بازهٔ مؤثر گزارش به وقت تهران: ${effectiveRange.from?displayReportDate(effectiveRange.from):'بدون کران شروع'} تا ${effectiveRange.to?displayReportDate(effectiveRange.to):'بدون کران پایان'}`} · ماه شمسی · فقط گزارش‌های ارسال‌شده</p>}{tab==='performance'?(data.performance&&<ReportPerformance data={data.performance} thresholds={thresholds} onThresholds={values=>{setThresholds(values);writeUrl(filters,values);}}/>):<div className={`dr-inbox-grid ${detailOpen&&selected?'dr-detail-open':''}`}><div className="dr-card dr-report-list">{reports.map(r=><button type="button" key={r.id} className={selected?.id===r.id?'active':''} onClick={()=>void see(r)}><span className="dr-avatar">{r.authorName.replace(/^خانم |^آقای /,'').slice(0,1)}</span><span><b>{r.authorName}{!!r.discussionUnreadCount&&<span className="dr-unread" aria-label={`${num(r.discussionUnreadCount)} پاسخ خوانده‌نشده`}><i aria-hidden="true"/>{num(r.discussionUnreadCount)} پاسخ خوانده‌نشده</span>}</b><strong>{r.title||'گزارش روزانه'}</strong><small>{displayReportDate(r.reportDate)} · {r.status==='draft'?'پیش‌نویس':r.seenAt?'دیده‌شده':'ارسال‌شده'} · {num(r.attachments.length)} پیوست{r.reviewScore!==null&&r.reviewScore!==undefined?` · امتیاز ${reportScoreLabel(r)}`:''}</small></span><small><bdi dir="ltr">{time(r.submittedAt)}</bdi></small></button>)}{!reports.length&&<p className="dr-empty">گزارشی با این شرایط پیدا نشد.</p>}{data.nextOffset!==null&&<button type="button" disabled={loadingMore} onClick={()=>void load(data.nextOffset!,false)}>{loadingMore?'در حال دریافت…':'دریافت گزارش‌های بیشتر'}</button>}</div><div className="dr-card dr-viewer" ref={viewer}>{selected?<><button type="button" className="dr-back-list" onClick={()=>setDetailOpen(false)}>بازگشت به فهرست گزارش‌ها</button><h2>{selected.title||'گزارش روزانه'}</h2><p className="dr-hint">{selected.authorName} · {displayReportDate(selected.reportDate)} · {selected.authorRole}</p>{time(selected.submittedAt)&&<p className="dr-hint dr-submitted-at">ارسال‌شده در <bdi dir="ltr" data-report-submitted-at>{time(selected.submittedAt)}</bdi></p>}<div className="dr-report-body">{selected.body||'پیش‌نویس بدون شرح'}</div><h3>پیوست‌ها</h3><FileList files={selected.attachments}/>{!selected.attachments.length&&<p className="dr-hint">بدون پیوست</p>}{(manager||selected.userId===user.id)&&<><DailyReportScore key={selected.id} report={selected} manager={manager&&data.canApprove===true} onSaved={reviewed} formRef={reviewForm} onBusy={setReviewBusy}/><DailyReportDiscussion key={"thread-"+selected.id} onUnreadChange={unreadChanged} reportId={selected.id} approved={!!selected.reviewApproved} userId={user.id} formRef={discussionForm} onBusy={setReviewBusy}/></>}</>:<p className="dr-empty">یک گزارش را از فهرست انتخاب کن.</p>}</div></div>}</>}
      {tab==='missing'&&<><div className="dr-kpis"><div className="dr-card"><small>مشمول گزارش</small><b>{num(roster.length)} نفر</b></div><div className="dr-card"><small>ارسال‌شده</small><b>{num(roster.length-unsubmitted.length)} نفر</b></div><div className="dr-card"><small>هنوز ارسال نکرده‌اند</small><b>{num(unsubmitted.length)} نفر</b></div></div><p className="dr-notice">یادآور پیامکی ساعت ۱۸ فقط برای افراد مشمولی است که گزارش ارسال نکرده‌اند؛ تأخیر پس از ساعت ۲۰ ثبت می‌شود. جریمهٔ عدم ارسال در مهلت، در هر ماه از ۲۰۰ هزار تومان شروع و هر بار ۱۰۰ هزار تومان بیشتر می‌شود و از حقوق همان ماه کسر می‌شود؛ شمارش ابتدای ماه صفر است.</p><div className="dr-card dr-roster">{!roster.length&&<p>این تاریخ مشمول گزارش نیست؛ تقویم رسمی و تنظیم «روزهای کاری» را بررسی کنید.</p>}{roster.map((u,i)=><div key={u.id}><span>{num(i+1)}.</span><b>{u.displayName}</b><small>{u.roleTitle}</small><span className={`dr-badge ${['missing','late'].includes(u.dutyStatus)?'is-late':''}`}>{reportDutyLabels[u.dutyStatus]}</span></div>)}</div></>}
      {tab==='calendar'&&<DraftForm draftId={`daily-report-calendar:${date}`} ref={form} data-bpa-unsaved={calendarDirty?'true':'false'} className="dr-card dr-calendar" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await post({action:'set-workday',reportDate:date,userIds:selectedUsers});setNotice('افراد مشمول ثبت شدند؛ یادآور ساعت ۱۸ و مهلت ساعت ۲۰ است.');setCalendarDirty(false);markFormCommitted(form.current);markFormSaved(form.current);await load();}catch(e){setError(e instanceof Error?e.message:'تنظیم روز کاری انجام نشد.');}finally{setBusy(false);}}}><h2>افراد حاضر در کار در {displayReportDate(date)}</h2><p>فقط افراد انتخاب‌شده موظف به گزارش این روز هستند. شنبه تا چهارشنبه، به‌جز تعطیلات رسمی، به‌صورت خودکار روز کاری است. پنجشنبه و جمعه تعطیل‌اند؛ مدیر مشمول گزارش نیست. با برداشتن تیک می‌توان فردی را برای این روز مستثنا کرد. تنظیم الزام پس از ساعت ۲۰ یا برای روز گذشته مجاز نیست.</p><button type="button" disabled={busy} onClick={()=>{setSelectedUsers(data.users.map(u=>u.id));setCalendarDirty(true);}}>انتخاب همه</button><div className="dr-people">{data.users.map(u=><label key={u.id}><input type="checkbox" checked={selectedUsers.includes(u.id)} disabled={busy} onChange={e=>{setSelectedUsers(old=>e.target.checked?[...old,u.id]:old.filter(id=>id!==u.id));setCalendarDirty(true);}}/><span><b>{u.displayName}</b><small>{u.roleTitle}</small></span></label>)}</div><button className="dr-primary" type="submit" disabled={busy}>{busy?'در حال ثبت…':'ذخیرهٔ روز کاری'}</button></DraftForm>}
    </>}
  </section>;
}
