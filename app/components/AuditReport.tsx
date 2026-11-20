'use client';
import {authorizedPrint} from '../lib/access-output-client.mjs';

import {ReportChart} from './ReportChart';
import {useEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {CollectionTable} from './CollectionTable';
import {loadAuditPage,loadReportData} from '../lib/management-report-data.mjs';
import {auditReportLabel,reportTimestamp} from '../lib/report-labels.mjs';
import {downloadErpWorkbook} from '../lib/erp-workbook.mjs';
import {pushAppLocation} from '../lib/app-history.mjs';
import {observeDisplayFetch,displayClockLabel} from '../lib/display-clock.mjs';
import type {DisplayClock,ClockReading} from '../lib/display-clock.mjs';
import {formatReportInstant} from '../lib/report-time.mjs';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
type Event={id:string;area:string;action:string;summary:string;createdAt:string;createdByName:string;entityId:string};
const headings=['ردیف','تاریخ و ساعت','بخش','عملیات','شرح','کاربر','شناسه رویداد','شناسه سند'];
const cells=(row:Event,index:number)=>([index+1,reportTimestamp(row.createdAt),auditReportLabel(row.area),auditReportLabel(row.action),row.summary,row.createdByName,row.id,row.entityId]);
export function AuditReport({from,to,displayClock}:{from:string;to:string;displayClock:DisplayClock}){
 const read=()=>{const q=new URLSearchParams(window.location.search);return{area:q.get('area')||'',user:q.get('user')||'',q:q.get('q')||''};};
 const [filters,setFilters]=useState(()=>typeof window==='undefined'?{area:'',user:'',q:''}:read());
 const [search,setSearch]=useState(filters.q),[revision,setRevision]=useState(0);
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const key=JSON.stringify({from,to,...filters,revision}),activeKey=useRef(key);activeKey.current=key;
 const [pages,setPages]=useState<{key:string;cursors:(string|null)[];index:number}>({key:'',cursors:[null],index:0});
 const page=pages.key===key?pages.index:0,cursor=pages.key===key?pages.cursors[page]:null;
 const [events,setEvents]=useState<Event[]>([]),[nextCursor,setNextCursor]=useState<string|null>(null);
 const [options,setOptions]=useState<{areas:string[];users:string[]}>({areas:[],users:[]});
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[ready,setReady]=useState('');
 const [busy,setBusy]=useState(false),[outputError,setOutputError]=useState('');
 const mounted=useRef(false),outputToken=useRef(0),outputController=useRef<AbortController|null>(null);
 const [received,setReceived]=useState<ClockReading|null>(null),[printRows,setPrintRows]=useState<Event[]|null>(null);
 const params={from,to,...filters};
 const requestKey=key+':'+(cursor||'first'),pending=loading||ready!==requestKey;
 const requestFetch=()=>deadlineFetch(observeDisplayFetch(fetch,displayClock,{origin:location.origin,allowPath:path=>path==='/api/audit-log'}),20000,'دریافت ممیزی بیش از حد طول کشید؛ دوباره تلاش کنید.');
 useEffect(()=>{const restore=()=>{const value=read();setFilters(value);setSearch(value.q);};window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[]);
 // An output belongs to this mounted report and filter scope, independently of page fetches.
 useEffect(()=>{mounted.current=true;setBusy(false);setOutputError('');return()=>{mounted.current=false;outputToken.current++;outputController.current?.abort();outputController.current=null;};},[key]);
 useEffect(()=>{const reset=()=>setPrintRows(null);window.addEventListener('afterprint',reset);return()=>window.removeEventListener('afterprint',reset);},[]);
 useEffect(()=>{const controller=new AbortController();setLoading(true);setError('');setOutputError('');setPrintRows(null);
  void loadAuditPage(requestFetch(),{signal:controller.signal,params:{...params,...(cursor?{cursor}:{})}}).then(data=>{if(controller.signal.aborted)return;setEvents(data.events);setNextCursor(data.nextCursor);if(data.options)setOptions(data.options);setReady(requestKey);setReceived(displayClock.read());}).catch(reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'دریافت ممیزی انجام نشد.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[key,cursor,displayClock]);
 const change=(next:typeof filters)=>{const url=new URL(location.href);for(const [name,value] of Object.entries(next))if(value)url.searchParams.set(name,value);else url.searchParams.delete(name);if(pushAppLocation(window.history.state,'',url.pathname+url.search)){setFilters(next);setSearch(next.q);}};
 const turn=(index:number)=>{setPages(previous=>{const cursors=previous.key===key?[...previous.cursors]:[null];if(index>page)cursors[index]=nextCursor;return{key,cursors,index};});};
 const complete=async(kind:'excel'|'print')=>{
  if(!mounted.current||outputController.current)return;
  const startedKey=key,controller=new AbortController(),token=++outputToken.current;
  outputController.current=controller;setBusy(true);setOutputError('');
  const isCurrent=()=>mounted.current&&!controller.signal.aborted&&outputController.current===controller&&outputToken.current===token&&activeKey.current===startedKey;
  try{
   const raw=await loadReportData(requestFetch(),'audit',{params,signal:controller.signal});if(!isCurrent())return;
   const rows=(raw as {auditEvents:Event[]}).auditEvents;
   if(kind==='excel'){
    const XLSX=await import('xlsx-js-style');if(!isCurrent())return;
    const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headings,...rows.map(cells)]),'ممیزی');XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['دامنه','مقدار'],['از تاریخ',from||'همه'],['تا تاریخ',to||'همه'],['بخش',filters.area?auditReportLabel(filters.area):'همه'],['کاربر',filters.user||'همه'],['جست‌وجو',filters.q||'همه'],['ترتیب','جدیدترین زمان و سپس شناسه رویداد؛ مرتب‌سازی صفحه‌ای اعمال نمی‌شود'],['زمان دریافت خروجی',formatReportInstant(new Date(displayClock.read().epochMs))]]),'دامنه گزارش');
    if(!isCurrent())return;
    await downloadErpWorkbook(XLSX,book,'BPA-audit.xlsx');
   }else{
    if(!isCurrent())return;
    flushSync(()=>setPrintRows(rows));
    if(!isCurrent())return;
    void authorizedPrint();
   }
  }catch(reason){if(isCurrent())setOutputError(reason instanceof Error?reason.message:'دریافت خروجی انجام نشد.');}
  finally{if(outputController.current===controller){outputController.current=null;if(mounted.current&&activeKey.current===startedKey)setBusy(false);}}
 };
 return <article className="panel table-panel audit-report">
  <div className="panel-head"><div><h2>تاریخچه ممیزی سراسری</h2><p>جدیدترین زمان و سپس شناسه رویداد؛ ۵۰ ردیف در هر صفحه. مرتب‌سازی ستون‌ها فقط همین صفحه را تغییر می‌دهد؛ اکسل و چاپ تمام نتایج فیلترشده را با ترتیب اصلی سرور دریافت می‌کنند.</p></div></div>
  <div className="report-global-filters no-print">
   <label>بخش<select name="auditArea" value={filters.area} onChange={e=>change({...filters,area:e.target.value})}><option value="">همه بخش‌ها</option>{Array.from(new Set([...options.areas,...(filters.area?[filters.area]:[])])).map(area=><option key={area} value={area}>{auditReportLabel(area)}</option>)}</select></label>
   <label>کاربر<select name="auditUser" value={filters.user} onChange={e=>change({...filters,user:e.target.value})}><option value="">همه کاربران</option>{Array.from(new Set([...options.users,...(filters.user?[filters.user]:[])])).map(user=><option key={user}>{user}</option>)}</select></label>
   <form onSubmit={e=>{e.preventDefault();change({...filters,q:search});}}><label>جست‌وجو در همه رویدادها<input type="search" name="auditSearch" value={search} onChange={e=>setSearch(e.target.value)} placeholder="شرح، شناسه رویداد یا سند، کاربر"/></label><button type="submit" className="secondary">اعمال جست‌وجوی ممیزی</button></form>
  </div>
  <div className="row-actions no-print"><button type="button" className="secondary" disabled={pending||busy||!!error} onClick={()=>void complete('excel')}>اکسل همه نتایج ممیزی</button><button type="button" className="secondary" disabled={pending||busy||!!error} onClick={()=>void complete('print')}>چاپ کامل نتایج ممیزی</button><button type="button" className="secondary" disabled={pending||busy} onClick={()=>setRevision(value=>value+1)}>تازه‌سازی ممیزی</button></div>
  {busy&&<p role="status" className="no-print">در حال دریافت تمام نتایج فیلترشده برای خروجی…</p>}
  {outputError&&<p role="alert" className="form-error">{outputError}</p>}
  {error?<p role="alert" className="form-error">{error}<button type="button" onClick={()=>setRevision(value=>value+1)}>تلاش دوباره</button></p>:pending?<p role="status">در حال دریافت صفحه ممیزی…</p>:<>
   <p className="report-updated" role="status">آخرین دریافت موفق: {received&&<span data-clock-status={received.status} data-clock-source={received.source} data-clock-sampled-at={received.sampledAtUtc||undefined}>{formatReportInstant(new Date(received.epochMs))} · {displayClockLabel(received)} · ساعت تهران</span>}</p>
   <ReportChart title="تعداد رویدادهای ممیزی به تفکیک روز" series={["رویداد"]} basis={printRows?"تمام نتایج فیلترشده برای چاپ":"فقط همین صفحه سرور؛ نمودار کل تاریخچه نیست"} points={Object.entries((printRows||events).reduce<Record<string,number>>((days,event)=>{const day=reportTimestamp(event.createdAt).split(" ")[0]||"تاریخ نامشخص";days[day]=(days[day]||0)+1;return days;},{})).map(([label,value])=>({label,unit:"رویداد",values:[value]}))}/>
   <div className="responsive-table"><CollectionTable key={requestKey} label="ممیزی این صفحه" compactMobile searchable={false} pageSize={50} numberRows rowOffset={page*50} onExportResults={()=>void complete('excel')}>
    <thead><tr>{headings.map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{events.length?events.map((event,index)=><tr key={event.id}>
     <td>{(page*50+index+1).toLocaleString('fa-IR')}</td><td>{reportTimestamp(event.createdAt)} تهران</td><td>{auditReportLabel(event.area)}</td><td>{auditReportLabel(event.action)}</td><td>{event.summary}</td><td>{event.createdByName}</td><td><bdi dir="ltr">{event.id}</bdi></td><td><bdi dir="ltr">{event.entityId||'—'}</bdi><details><summary>کد خام رویداد</summary><bdi dir="ltr">{event.area} / {event.action}</bdi></details></td>
    </tr>):<tr><td colSpan={8}>در این بازه نتیجه‌ای ثبت نشده است؛ فیلترها را بررسی یا پاک کنید.</td></tr>}</tbody>
   </CollectionTable></div>
   <nav className="collection-pages no-print" aria-label="صفحه‌های ممیزی سرور"><button type="button" className="secondary" disabled={page===0||busy} onClick={()=>turn(page-1)}>صفحه قبل</button><span>صفحه {(page+1).toLocaleString('fa-IR')} · ردیف {events.length?(page*50+1).toLocaleString('fa-IR'):'۰'} تا {(page*50+events.length).toLocaleString('fa-IR')}</span><button type="button" className="secondary" disabled={!nextCursor||busy} onClick={()=>turn(page+1)}>صفحه بعد</button></nav>
  </>}
  <p className="audit-print-guide">برای چاپ همه نتایج فیلترشده از دکمهٔ «چاپ کامل نتایج ممیزی» استفاده کنید.</p>
  {printRows&&<div className="audit-full-print"><p>تمام نتایج فیلترشده · {from||'همه تاریخ‌ها'} تا {to||'همه تاریخ‌ها'} · {filters.area?auditReportLabel(filters.area):'همه بخش‌ها'} · {filters.user||'همه کاربران'} · {filters.q||'بدون جست‌وجو'} · ترتیب اصلی سرور</p><table><thead><tr>{headings.map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{printRows.map((event,index)=><tr key={event.id}>{cells(event,index).map((cell,column)=><td key={column}>{column===0?Number(cell).toLocaleString('fa-IR'):cell}</td>)}</tr>)}</tbody></table></div>}
 </article>;
}
