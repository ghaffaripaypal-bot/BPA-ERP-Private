"use client";
import {useCallback,useEffect,useRef,useState,type ComponentType} from 'react';
import {DAILY_REPORT_RECIPIENT,tehranDay,displayReportDate,parseReportDate,reportDutyLabels,type DailyAttachment} from '../lib/daily-work-report.mjs';
import {requestFormContextChange,markFormSaved} from '../lib/form-context.mjs';
import '../daily-work-reports.css';

type User={id:string;displayName:string;roleTitle:string};
type Report={id:string;userId:string;reportDate:string;authorName:string;authorRole:string;title:string;body:string;attachments:DailyAttachment[];status:string;submittedAt:string;seenAt:string;revision:number};
type Roster=User&{isRequired:number;dutyStatus:string;submittedAt:string;breachStatus?:string};
type Data={userId:string;isManager:boolean;date:string;today:string;mine:Report|null;focused?:Report|null;dutyStatus:string;reports:Report[];nextOffset:number|null;users:Roster[];roster:Roster[]};
const num=(n:number)=>n.toLocaleString('fa-IR');
const time=(iso:string)=>iso?new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',hour:'2-digit',minute:'2-digit'}).format(new Date(iso)):'';
const fileHref=(file:DailyAttachment)=>`/api/files?${new URLSearchParams({key:file.data.slice(3)})}`;
function FileList({files,onRemove}:{files:DailyAttachment[];onRemove?:(index:number)=>void}){
  return <div className="dr-files">{files.map((file,index)=><div className="dr-file" key={file.data}><span className="dr-file-type">{file.name.split('.').at(-1)?.toUpperCase().slice(0,5)||'FILE'}</span><a href={fileHref(file)} download={file.name} target="_blank" rel="noopener noreferrer"><b>{file.name}</b><small>دریافت فایل · {num(Math.ceil(file.size/1024))} کیلوبایت</small></a>{onRemove&&<button type="button" className="dr-remove" aria-label={`حذف پیوست ${file.name}`} onClick={()=>onRemove(index)}>×</button>}</div>)}</div>;
}
export function DailyReportReminder({userId,onOpen}:{userId:string;onOpen:()=>void}){
  const [data,setData]=useState<Data|null>(null),[error,setError]=useState(false);
  useEffect(()=>{let alive=true;const load=async()=>{try{const r=await fetch('/api/daily-reports',{cache:'no-store'});const d=await r.json();if(!r.ok||d.userId!==userId)throw Error();if(alive){setData(d);setError(false);}}catch{if(alive)setError(true);}};void load();const timer=setInterval(()=>void load(),60000);return()=>{alive=false;clearInterval(timer);};},[userId]);
  if(userId===DAILY_REPORT_RECIPIENT||(!data&&!error))return null;
  return <div className={`dr-reminder ${data&&['missing','late'].includes(data.dutyStatus)?'is-late':''}`}><div><b>{error?'وضعیت گزارش روزانه دریافت نشد':data?.mine?.status==='submitted'?'گزارش امروز ارسال شده است':'گزارش کار امروز'}</b><small>{error?'برای بررسی وضعیت وارد بخش گزارش شوید.':reportDutyLabels[data!.dutyStatus]}</small></div><button type="button" onClick={onOpen}>بازکردن گزارش روزانه ←</button></div>;
}
export function DailyWorkReports({user,focus,DatePicker}:{user:User;focus?:{id:string;token:number};DatePicker?:ComponentType<{label:string;value:string;onChange:(value:string)=>void}>}){
  const [date,setDate]=useState(tehranDay),[dateText,setDateText]=useState(()=>displayReportDate(tehranDay()));
  const manager=user.id===DAILY_REPORT_RECIPIENT;
  const [tab,setTab]=useState(manager?'inbox':'today'),[data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [title,setTitle]=useState(''),[body,setBody]=useState(''),[files,setFiles]=useState<DailyAttachment[]>([]),[revision,setRevision]=useState(0),[savedFingerprint,setSavedFingerprint]=useState(''),[selected,setSelected]=useState<Report|null>(null),[search,setSearch]=useState(''),[selectedUsers,setSelectedUsers]=useState<string[]>([]),[calendarDirty,setCalendarDirty]=useState(false);
  const form=useRef<HTMLFormElement>(null),generation=useRef(0),attempt=useRef<{fingerprint:string;requestId:string}|null>(null);
  const fingerprint=JSON.stringify({title,body,files}),dirty=savedFingerprint!==''&&fingerprint!==savedFingerprint;
  const readOnly=data?.mine?.status==='submitted',mode=tab==='inbox'?'inbox':'mine';
  const hydrate=(mine:Report|null)=>{const t=mine?.title||'',b=mine?.body||'',f=mine?.attachments||[];setTitle(t);setBody(b);setFiles(f);setRevision(mine?.revision||0);setSavedFingerprint(JSON.stringify({title:t,body:b,files:f}));};
  const load=useCallback(async(offset=0,hydrateForm=true)=>{
    const token=++generation.current;setLoading(true);setError('');
    try{const response=await fetch(`/api/daily-reports?${new URLSearchParams({date,mode,offset:String(offset),reportId:focus?.id||''})}`,{cache:'no-store'});const result=await response.json() as Data&{error?:string};
      if(!response.ok||result.userId!==user.id)throw Error(result.error||'نشست تغییر کرده است؛ دوباره وارد شوید.');
      if(token!==generation.current)return;
      setData(old=>offset?{...result,reports:[...(old?.reports||[]),...result.reports]}:result);
      if(hydrateForm&&!offset)hydrate(result.mine);
      if(!offset){setSelectedUsers(result.users.filter(u=>u.isRequired).map(u=>u.id));setCalendarDirty(false);setSelected(null);}
    }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:'دریافت گزارش‌ها انجام نشد.');}finally{if(token===generation.current)setLoading(false);}
  },[date,mode,user.id,focus?.id]);
  useEffect(()=>{void load();return()=>{++generation.current;};},[load]);
  useEffect(()=>{if(!focus?.id||!manager)return;const reportDate=focus.id.slice(-10);if(parseReportDate(reportDate)){setDate(reportDate);setDateText(displayReportDate(reportDate));setTab('inbox');}},[focus?.token,focus?.id,manager]);
  useEffect(()=>{if(focus?.id&&data&&!loading){const report=data.focused||data.reports.find(r=>r.id===focus.id);if(report)setSelected(report);}},[focus?.id,data,loading]);
  useEffect(()=>{const onUnload=(e:BeforeUnloadEvent)=>{if(dirty||calendarDirty||uploading||busy){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',onUnload);return()=>window.removeEventListener('beforeunload',onUnload);},[dirty,calendarDirty,uploading,busy]);
  useEffect(()=>{if(form.current)form.current.dispatchEvent(new Event(dirty||calendarDirty?'bpa:form-unsaved':'bpa:form-saved',{bubbles:true}));},[dirty,calendarDirty,tab,loading]);
  const changeContext=(apply:()=>void)=>{if(busy||uploading)return;void requestFormContextChange(form.current,()=>{setNotice('');apply();});};
  const post=async(payload:Record<string,unknown>)=>{const r=await fetch('/api/daily-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const d=await r.json();if(!r.ok)throw Error(d.error||'ثبت انجام نشد.');return d;};
  const save=async(action:'draft'|'submit')=>{
    if(busy||uploading)return;if(action==='submit'&&!body.trim()){setError('شرح گزارش را بنویسید.');return;}
    setBusy(true);setError('');setNotice('');const fp=JSON.stringify({action,date,title,body,files,revision});
    if(attempt.current?.fingerprint!==fp)attempt.current={fingerprint:fp,requestId:crypto.randomUUID()};
    try{const result=await post({action,reportDate:date,title,body,attachments:files,revision,requestId:attempt.current!.requestId});
      hydrate(result.report);setData(d=>d?{...d,mine:result.report}:d);attempt.current=null;markFormSaved(form.current);
      setNotice(action==='submit'?'گزارش ثبت و برای زمانی ارسال شد.':'پیش‌نویس ذخیره شد؛ برای تکمیل الزام روزانه باید ارسال نهایی کنی.');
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
  const see=async(report:Report)=>{setSelected(report);if(manager&&!report.seenAt)try{await post({action:'mark-seen',id:report.id});setData(d=>d?{...d,reports:d.reports.map(r=>r.id===report.id?{...r,seenAt:new Date().toISOString()}:r)}:d);}catch(e){setError(e instanceof Error?e.message:'وضعیت دیده‌شدن ثبت نشد.');}};
  const needle=search.trim().toLocaleLowerCase('fa');const reports=data?.reports.filter(r=>`${r.authorName} ${r.title} ${r.body} ${displayReportDate(r.reportDate)}`.toLocaleLowerCase('fa').includes(needle))||[];
  const roster=(data?.roster||[]).filter(u=>u.isRequired),unsubmitted=roster.filter(u=>['missing','due'].includes(u.dutyStatus));
  const tabItems=manager?[['inbox','گزارش‌های دریافتی'],['missing','پیگیری ثبت روزانه'],['calendar','روزهای کاری']]:[['today','گزارش امروز'],['history','گزارش‌های من']];
  return <section className="daily-reports" dir="rtl">
    <header className="dr-heading"><div><p className="eyebrow">گزارش و پیگیری روزانهٔ همکاران</p><h1>گزارش کار روزانه</h1><p>شرح کار و پیوست‌ها را برای زمانی ارسال کن؛ سوابق هر روز جدا نگهداری می‌شود.</p></div><div className="dr-date">{DatePicker?<DatePicker label="تاریخ گزارش" value={dateText.replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))} onChange={value=>{changeContext(()=>{setDateText(value);const parsed=parseReportDate(value);if(parsed)setDate(parsed);});}}/>:<><label htmlFor="daily-report-date">تاریخ شمسی</label><div><input id="daily-report-date" inputMode="numeric" value={dateText} onChange={e=>setDateText(e.target.value)} placeholder={displayReportDate(tehranDay())}/><button type="button" disabled={busy||uploading} onClick={()=>{const d=parseReportDate(dateText);if(!d){setError(`تاریخ را مانند ${displayReportDate(tehranDay())} وارد کن.`);return;}changeContext(()=>setDate(d));}}>نمایش</button></div></>}</div></header>
    <nav className="dr-tabs" aria-label="بخش‌های گزارش روزانه">{tabItems.map(([id,label])=><button key={id} type="button" className={tab===id?'active':''} aria-current={tab===id?'page':undefined} onClick={()=>changeContext(()=>setTab(id))}>{label}</button>)}</nav>
    {error&&<div className="form-error" role="alert">{error} <button type="button" disabled={busy||uploading} onClick={()=>changeContext(()=>void load())}>دریافت دوباره</button></div>}
    {notice&&<div className="dr-notice" role="status">{notice}</div>}
    {loading&&<p role="status">در حال دریافت گزارش‌ها…</p>}
    {!loading&&data&&<>
      {tab==='today'&&<p className="dr-notice">مهلت ارسال در روز کاری ساعت ۲۰ است؛ عدم ارسال در مهلت مشمول جریمهٔ انضباطی همان ماه است: بار اول ۲۰۰ هزار تومان و هر بار ۱۰۰ هزار تومان بیشتر. پنجشنبه، جمعه و تعطیلات رسمی مستثنا هستند.</p>}
      {tab==='today'&&<div className="dr-grid"><form ref={form} className="dr-card dr-form" data-bpa-unsaved={dirty?'true':'false'} onSubmit={e=>{e.preventDefault();void save('submit');}}>
        <input type="hidden" name="reportAttachments" value={JSON.stringify(files)}/>
        <div className="dr-card-title"><h2>{readOnly?'گزارش ارسال‌شده':'امروز چه کارهایی انجام دادی؟'}</h2><span className="dr-badge">{readOnly?data.mine?.seenAt?'دیده‌شده':'ارسال‌شده':'پیش‌نویس'}</span></div>
        <div className="dr-meta"><div><small>گزارش‌دهنده</small><b>{user.displayName}</b></div><div><small>نقش</small><b>{user.roleTitle}</b></div><div><small>تاریخ گزارش</small><b>{displayReportDate(date)}</b></div></div>
        <label className="dr-label">عنوان کوتاه <small>اختیاری</small><input name="reportTitle" value={title} maxLength={180} disabled={readOnly||busy} onChange={e=>setTitle(e.target.value)}/></label>
        <label className="dr-label">شرح گزارش <small>الزامی</small><textarea name="reportBody" value={body} maxLength={12000} disabled={readOnly||busy} onChange={e=>setBody(e.target.value)} placeholder="کارهای انجام‌شده، نتیجه و موضوعاتی که نیاز به پیگیری دارند…"/></label>
        <p className="dr-hint">{num(body.length)} از ۱۲٬۰۰۰ نویسه · متن آزاد؛ آمار تولید و QC در فرم‌های تخصصی ثبت می‌شوند.</p>
        <div className="dr-label">پیوست گزارش <small>اختیاری · تا ۱۰ فایل</small></div>
        {!readOnly&&<label className="dr-upload"><span><b>{uploading?'در حال بارگذاری…':'عکس یا فایل مرتبط را اضافه کن'}</b><small>حداکثر ۵۰ مگابایت برای هر فایل</small></span><span className="dr-file-button">انتخاب فایل</span><input type="file" multiple disabled={busy||uploading} onChange={e=>{void upload(e.target.files);e.target.value='';}}/></label>}
        <FileList files={files} onRemove={!readOnly&&!busy&&!uploading?i=>setFiles(old=>old.filter((_,index)=>index!==i)):undefined}/>
        {!readOnly&&<footer className="dr-actions"><small>گیرنده: میلاد زمانی</small><div><button type="button" disabled={busy||uploading} onClick={()=>void save('draft')}>ذخیرهٔ پیش‌نویس</button><button className="dr-primary" type="submit" disabled={busy||uploading||!body.trim()}>{busy?'در حال ثبت…':'ارسال گزارش به زمانی'}</button></div></footer>}
        {readOnly&&<p className="dr-notice">ارسال در ساعت {time(data.mine!.submittedAt)}. گزارش نهایی این روز ثبت شده است.</p>}
      </form><aside className="dr-aside"><div className={`dr-card dr-status ${['missing','late'].includes(data.dutyStatus)?'is-late':''}`}><h3>{reportDutyLabels[data.dutyStatus]}</h3><p>{data.dutyStatus==='not-required'?'روزهای حضور در کار توسط زمانی تعیین می‌شوند. امکان ثبت گزارش برای این روز هم وجود دارد.':'گزارش روز کاری باید تا ساعت ۲۰ به وقت تهران ارسال شود. پیش‌نویس، ارسال نهایی محسوب نمی‌شود.'}</p>{['missing','late'].includes(data.dutyStatus)&&<small>تأخیر قابل پیگیری است؛ مبلغ و نوع جریمه هنوز تعیین نشده است.</small>}</div><div className="dr-card"><h3>گیرندهٔ گزارش</h3><b>میلاد زمانی</b><p>فقط خودت و زمانی به متن و پیوست‌ها دسترسی دارند. هنگام ارسال، برای زمانی اعلان ایجاد می‌شود.</p></div></aside></div>}
      {['inbox','history'].includes(tab)&&<><div className="dr-list-top"><h2>{tab==='inbox'?'گزارش‌های دریافتی این روز':'سوابق گزارش‌های من'}</h2><input aria-label="جست‌وجوی گزارش‌ها" value={search} onChange={e=>setSearch(e.target.value)} placeholder="جست‌وجوی نام، عنوان یا متن در فهرست دریافت‌شده"/></div><div className="dr-inbox-grid"><div className="dr-card dr-report-list">{reports.map(r=><button type="button" key={r.id} className={selected?.id===r.id?'active':''} onClick={()=>void see(r)}><span className="dr-avatar">{r.authorName.replace(/^خانم |^آقای /,'').slice(0,1)}</span><span><b>{r.authorName}</b><strong>{r.title||'گزارش روزانه'}</strong><small>{displayReportDate(r.reportDate)} · {r.status==='draft'?'پیش‌نویس':r.seenAt?'دیده‌شده':'ارسال‌شده'} · {num(r.attachments.length)} پیوست</small></span><small>{time(r.submittedAt)}</small></button>)}{!reports.length&&<p className="dr-empty">گزارشی با این شرایط پیدا نشد.</p>}{data.nextOffset!==null&&<button type="button" onClick={()=>void load(data.nextOffset!,false)}>دریافت گزارش‌های بیشتر</button>}</div><div className="dr-card dr-viewer">{selected?<><h2>{selected.title||'گزارش روزانه'}</h2><p className="dr-hint">{selected.authorName} · {displayReportDate(selected.reportDate)} · {selected.authorRole}</p><div className="dr-report-body">{selected.body||'پیش‌نویس بدون شرح'}</div><h3>پیوست‌ها</h3><FileList files={selected.attachments}/>{!selected.attachments.length&&<p className="dr-hint">بدون پیوست</p>}</>:<p className="dr-empty">یک گزارش را از فهرست انتخاب کن.</p>}</div></div></>}
      {tab==='missing'&&<><div className="dr-kpis"><div className="dr-card"><small>مشمول گزارش</small><b>{num(roster.length)} نفر</b></div><div className="dr-card"><small>ارسال‌شده</small><b>{num(roster.length-unsubmitted.length)} نفر</b></div><div className="dr-card"><small>هنوز ارسال نکرده‌اند</small><b>{num(unsubmitted.length)} نفر</b></div></div><p className="dr-notice">یادآور پیامکی ساعت ۱۸ فقط برای افراد مشمولی است که گزارش ارسال نکرده‌اند؛ تأخیر پس از ساعت ۲۰ ثبت می‌شود. جریمهٔ عدم ارسال در مهلت، در هر ماه از ۲۰۰ هزار تومان شروع و هر بار ۱۰۰ هزار تومان بیشتر می‌شود و از حقوق همان ماه کسر می‌شود؛ شمارش ابتدای ماه صفر است.</p><div className="dr-card dr-roster">{!roster.length&&<p>این تاریخ مشمول گزارش نیست؛ تقویم رسمی و تنظیم «روزهای کاری» را بررسی کنید.</p>}{roster.map((u,i)=><div key={u.id}><span>{num(i+1)}.</span><b>{u.displayName}</b><small>{u.roleTitle}</small><span className={`dr-badge ${['missing','late'].includes(u.dutyStatus)?'is-late':''}`}>{reportDutyLabels[u.dutyStatus]}</span></div>)}</div></>}
      {tab==='calendar'&&<form ref={form} data-bpa-unsaved={calendarDirty?'true':'false'} className="dr-card dr-calendar" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await post({action:'set-workday',reportDate:date,userIds:selectedUsers});setNotice('افراد مشمول ثبت شدند؛ یادآور ساعت ۱۸ و مهلت ساعت ۲۰ است.');setCalendarDirty(false);markFormSaved(form.current);await load();}catch(e){setError(e instanceof Error?e.message:'تنظیم روز کاری انجام نشد.');}finally{setBusy(false);}}}><h2>افراد حاضر در کار در {displayReportDate(date)}</h2><p>فقط افراد انتخاب‌شده موظف به گزارش این روز هستند. شنبه تا چهارشنبه، به‌جز تعطیلات رسمی، به‌صورت خودکار روز کاری است. پنجشنبه و جمعه تعطیل‌اند؛ زمانی مشمول گزارش نیست. با برداشتن تیک می‌توان فردی را برای این روز مستثنا کرد. تنظیم الزام پس از ساعت ۲۰ یا برای روز گذشته مجاز نیست.</p><button type="button" disabled={busy} onClick={()=>{setSelectedUsers(data.users.map(u=>u.id));setCalendarDirty(true);}}>انتخاب همه</button><div className="dr-people">{data.users.map(u=><label key={u.id}><input type="checkbox" checked={selectedUsers.includes(u.id)} disabled={busy} onChange={e=>{setSelectedUsers(old=>e.target.checked?[...old,u.id]:old.filter(id=>id!==u.id));setCalendarDirty(true);}}/><span><b>{u.displayName}</b><small>{u.roleTitle}</small></span></label>)}</div><button className="dr-primary" type="submit" disabled={busy}>{busy?'در حال ثبت…':'ذخیرهٔ روز کاری'}</button></form>}
    </>}
  </section>;
}
