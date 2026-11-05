"use client";
import {DraftForm,useDraftState,useDraftActions} from './FormDraft';
import {useCallback,useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {Time24Picker} from './Time24Picker';
import {manualAttendanceReasons,manualAttendanceStatus} from '../lib/manual-attendance.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {formatReportInstant} from '../lib/report-time.mjs';

type Person={id:string;fullName:string};
type Attendance={id:string;workDate:string;firstIn:string;lastOut:string;sourceRevision:string;attendanceSource?:string;calculationPending?:boolean};
type History={action:string;before:Record<string,unknown>|null;after:Record<string,unknown>|null;actorName:string;createdAt:string;note:string};
type Proposal={id:string;kind:string;personnelId:string;personnelName:string;workDate:string;firstIn:string;lastOut:string;reason:string;notes:string;status:string;revision:number;createdByName:string;reviewedByName?:string;reviewNote?:string;history?:History[]};
type Data={personnel:Person[];requests:Proposal[];attendance:Attendance[];canRequest:boolean;canApprove:boolean;monthLockAvailable:boolean};
type DateField=ComponentType<{label:string;value?:string;onChange?:(value:string)=>void;required?:boolean;name?:string}>;
const empty:Data={personnel:[],requests:[],attendance:[],canRequest:false,canApprove:false,monthLockAvailable:false};
const digits=(value:string)=>value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const auditTime=(value:string)=>formatReportInstant(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/.test(value)?value.replace(' ','T')+'Z':value);

export default function ManualAttendance({DatePicker,onChanged}:{DatePicker:DateField;onChanged?:()=>void|Promise<void>}){
 const draftId='manual-attendance-request',requestDraft=useDraftActions(draftId);
 const [data,setData]=useState<Data>(empty),[personnelId,setPersonnelId]=useDraftState(draftId,'personnelId',''),[workDate,setWorkDate]=useDraftState(draftId,'workDate',''),[search,setSearch]=useState(''),[reasonFilter,setReasonFilter]=useState('');
 const [sourceId,setSourceId]=useDraftState(draftId,'sourceId',''),[firstIn,setFirstIn]=useDraftState(draftId,'firstIn',''),[lastOut,setLastOut]=useDraftState(draftId,'lastOut',''),[reason,setReason]=useDraftState(draftId,'reason',''),[notes,setNotes]=useDraftState(draftId,'notes','');
 const [review,setReview]=useState<Proposal|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const reviewDraftId=`manual-attendance-review:${review?.id||'none'}`,reviewDraft=useDraftActions(reviewDraftId);
 const [reviewNote,setReviewNote]=useDraftState(reviewDraftId,'reviewNote','');
 const source=data.attendance.find(row=>row.id===sourceId)||null;
 const generation=useRef(0);
 const load=useCallback(async()=>{
  const version=++generation.current;setLoading(true);setError('');
  try{const q=new URLSearchParams();if(personnelId)q.set('personnelId',personnelId);if(/^1[34]\d{2}\/\d{2}\/\d{2}$/.test(workDate))q.set('workDate',workDate);
   const response=await fetch('/api/manual-attendance?'+q.toString(),{cache:'no-store'}),body=await response.json();if(!response.ok)throw Error(body.error||'دریافت تردد انجام نشد.');if(version===generation.current)setData(body);
  }catch(e){if(version===generation.current){setError(e instanceof Error?e.message:'دریافت انجام نشد.');setData(empty);}}
  finally{if(version===generation.current)setLoading(false);}
 },[personnelId,workDate]);
 useEffect(()=>{void load();return()=>{generation.current++;};},[load]);
 const resetSource=()=>{setSourceId('');setFirstIn('');setLastOut('');setReason('');setNotes('');};
 const mutate=async(payload:Record<string,unknown>)=>{
  setBusy(true);setError('');setMessage('');try{const response=await fetch('/api/manual-attendance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),body=await response.json();if(!response.ok)throw Error(body.error||'ثبت انجام نشد.');if(payload.action==='request')requestDraft.commit();else reviewDraft.commit();setMessage(payload.action==='request'?'درخواست ثبت شد؛ تا تأیید مجاز وارد محاسبات نمی‌شود.':'نتیجهٔ بررسی ثبت شد.');setReview(null);setReviewNote('');if(payload.action==='request')resetSource();await load();await onChanged?.();}catch(e){setError(e instanceof Error?e.message:'ثبت انجام نشد.');}finally{setBusy(false);}
 };
 const submit=(event:FormEvent)=>{event.preventDefault();if(!data.canRequest||busy||(sourceId&&!source))return;void mutate({action:'request',kind:source?'device-correction':'manual',personnelId,workDate,firstIn,lastOut,reason,notes,...(source?{sourceId:source.id,sourceRevision:source.sourceRevision}:{})});};
 const visible=data.requests.filter(row=>(!personnelId||row.personnelId===personnelId)&&(!workDate||row.workDate===workDate)&&(!reasonFilter||row.reason===reasonFilter)&&(!search||digits(row.personnelName+' '+row.personnelId+' '+row.notes).includes(digits(search))));
 return <section dir="rtl" aria-label="تردد دستی و اصلاح تردد" style={{fontFamily:'"BPA-Vazir", "Vazir", Tahoma, sans-serif',minWidth:0,maxWidth:'100%'}}>
  <h3>تردد دستی و اصلاح تردد</h3>
  <p>ثبت درخواست با تأیید و اعمال آن جداست. فقط مدیر و رستمی تأیید می‌کنند؛ درخواست تأییدنشده در مغایرت حضور و غیاب اثر ندارد.</p>
  <p className="muted">برای تردد دستی فقط بازه و مدت حضور ثبت می‌شود؛ اضافه‌کاری، تأخیر و سایر مقادیر محاسبه‌نشده نامشخص‌اند.</p>
  {!data.monthLockAvailable&&<p className="muted">کنترل ماه بستهٔ حقوق هنوز در سامانه فعال نیست و در انتظار تعیین سیاست است.</p>}
  <div className="form-grid" style={{display:'flex',flexWrap:'wrap',gap:12}}>
   <label style={{maxWidth:'100%'}}>جست‌وجوی پرسنل یا توضیح<input aria-label="جست‌وجوی پرسنل یا توضیح" value={search} onChange={e=>setSearch(e.target.value)}/></label>
   <label style={{maxWidth:'100%'}}>پرسنل تردد<select aria-label="پرسنل تردد" value={personnelId} disabled={busy} onChange={e=>{setPersonnelId(e.target.value);resetSource();setReview(null);}}><option value="">انتخاب پرسنل</option>{data.personnel.filter(p=>!search||digits(p.fullName+' '+p.id).includes(digits(search))).map(p=><option key={p.id} value={p.id}>{p.fullName} — {p.id}</option>)}</select></label>
   <DatePicker label="تاریخ تردد" name="manualAttendanceDate" value={workDate} onChange={value=>{setWorkDate(digits(value));resetSource();setReview(null);}}/>
   <label>فیلتر علت<select aria-label="فیلتر علت" value={reasonFilter} onChange={e=>setReasonFilter(e.target.value)}><option value="">همه علت‌ها</option>{Object.entries(manualAttendanceReasons).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
   <button type="button" disabled={busy||loading} onClick={()=>void load()}>تازه‌سازی تردد</button>
  </div>
  {loading&&<p role="status">در حال دریافت تردد…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {data.canRequest&&<DraftForm draftId={draftId} onSubmit={submit} aria-label="درخواست تردد" style={{marginBlock:16}}>
   <h4>{source?'درخواست اصلاح تردد':'درخواست تردد دستی'}</h4>
   {source&&<p>اصل تردد: {displayDigits(source.firstIn)} تا {displayDigits(source.lastOut)}</p>}
   <div style={{display:'flex',flexWrap:'wrap',gap:12,alignItems:'end'}}>
    <label>ورود دستی<Time24Picker label="ورود دستی" value={firstIn} onChange={setFirstIn} required disabled={busy}/></label>
    <label>خروج دستی<Time24Picker label="خروج دستی" value={lastOut} onChange={setLastOut} required disabled={busy}/></label>
    <label>علت درخواست<select aria-label="علت درخواست" required value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}><option value="">انتخاب علت</option>{Object.entries(manualAttendanceReasons).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
   </div>
   <label style={{display:'block'}}>توضیح درخواست<textarea aria-label="توضیح درخواست" value={notes} maxLength={2000} disabled={busy} onChange={e=>setNotes(e.target.value)} style={{width:'100%',maxWidth:'100%',boxSizing:'border-box'}}/></label>
   <button type="submit" className="primary" disabled={busy||loading||!personnelId||!workDate||!firstIn||!lastOut||!reason}>ارسال درخواست تردد</button>
   {source&&<button type="button" disabled={busy} onClick={resetSource}>بازگشت به درخواست دستی</button>}
  </DraftForm>}
  {!!personnelId&&!!workDate&&!!data.attendance.length&&<div>
   <h4>تردد ثبت‌شده</h4>{data.attendance.map(row=><div key={row.id} style={{padding:8,border:'1px solid #ddd',marginBlock:8}}><p>{displayDigits(row.workDate)} · {displayDigits(row.firstIn||'نامشخص')} تا {displayDigits(row.lastOut||'نامشخص')} {row.attendanceSource==='manual'?'· دستی':row.attendanceSource==='device-corrected'?'· اصلاح‌شده با تأیید':''}</p>{data.canRequest&&<button type="button" disabled={busy||loading} onClick={()=>{setSourceId(row.id);setFirstIn(row.firstIn);setLastOut(row.lastOut);setReason('');setNotes('');}}>درخواست اصلاح این تردد</button>}</div>)}
  </div>}
  <h4>سابقهٔ درخواست‌ها</h4>
  {!visible.length&&!loading&&<p>درخواستی در محدودهٔ انتخاب‌شده وجود ندارد.</p>}
  <div style={{display:'grid',gap:12}}>{visible.map(row=><article key={row.id} style={{border:'1px solid #ddd',borderRadius:8,padding:12,overflowWrap:'anywhere'}}>
   <strong>{row.personnelName}</strong><p>{displayDigits(row.workDate)} · {displayDigits(row.firstIn)} تا {displayDigits(row.lastOut)} · {row.kind==='manual'?'دستی':'درخواست اصلاح تردد'}</p>
   <p>{manualAttendanceReasons[row.reason]} · <span>{manualAttendanceStatus[row.status]||row.status}</span></p>
   {row.notes&&<p>{row.notes}</p>}<p className="muted">ثبت‌کننده: {row.createdByName||'نامشخص'}{row.reviewedByName&&` · بررسی‌کننده: ${row.reviewedByName}`}</p>{row.reviewNote&&<p>توضیح بررسی: {row.reviewNote}</p>}
   {!!row.history?.length&&<details><summary>اصل و تاریخچهٔ بررسی</summary>{row.history.map((event,index)=><div key={index}><p>{event.action==='requested'?'درخواست':event.action==='approved'?'تأیید و اعمال':'رد'} · {event.actorName} · {auditTime(event.createdAt)}</p>{event.before&&<p>اصل محفوظ: {displayDigits(String(event.before.first_in||'نامشخص'))} تا {displayDigits(String(event.before.last_out||'نامشخص'))}</p>}{event.action==='approved'&&event.after&&<p>پس از تأیید: {displayDigits(String(event.after.first_in||'نامشخص'))} تا {displayDigits(String(event.after.last_out||'نامشخص'))}</p>}{event.note&&<p>{event.note}</p>}</div>)}</details>}
   {data.canApprove&&row.status==='pending'&&<button type="button" disabled={busy||loading} onClick={()=>{setReview(row);}}>بررسی درخواست</button>}
  </article>)}</div>
  {review&&data.canApprove&&<DraftForm draftId={reviewDraftId} onSubmit={event=>event.preventDefault()} role="region" aria-label="بررسی درخواست تردد" style={{border:'2px solid #777',padding:12,marginBlock:16}}>
   <h4>بررسی درخواست {review.personnelName}</h4><p>{displayDigits(review.workDate)} · {displayDigits(review.firstIn)} تا {displayDigits(review.lastOut)}</p>
   <label>توضیح بررسی<textarea aria-label="توضیح بررسی" maxLength={2000} value={reviewNote} onChange={e=>setReviewNote(e.target.value)} style={{width:'100%',boxSizing:'border-box'}}/></label>
   <div style={{display:'flex',flexWrap:'wrap',gap:8}}><button type="button" disabled={busy||loading} onClick={()=>void mutate({action:'approve',id:review.id,expectedRevision:review.revision,reviewNote})}>تأیید و اعمال تردد</button><button type="button" disabled={busy||loading||!reviewNote.trim()} onClick={()=>void mutate({action:'reject',id:review.id,expectedRevision:review.revision,reviewNote})}>رد درخواست</button><button type="button" disabled={busy} onClick={()=>setReview(null)}>انصراف از بررسی</button></div>
  </DraftForm>}
 </section>;
}
