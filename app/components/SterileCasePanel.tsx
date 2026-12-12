"use client";
import {DraftForm,useDraftState,useDraftActions} from "./FormDraft";
import {formatEventTime} from '../lib/locale-format.mjs';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {DetailDrawer} from './DetailDrawer';
import {OperationRecovery} from './OperationRecovery';
import {operationFetch} from '../lib/operation-request.mjs';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {sterileDocumentTypes,requiredSterileDocuments} from '../lib/sterile-case.mjs';
import './sterile-case.css';

type Document={id:string;documentType:string;fileKey:string;fileName:string;createdByName:string;createdAt:string};
type CaseEvent={id:string;eventType:string;detailsJson:string;createdByName:string;createdAt:string};
type CaseDetail={id:string;dispatchNo:string;itemName:string;quantity:number;unit:string;lotNumber:string;destinationName:string;status:string;documents:Document[];events:CaseEvent[];missingDocuments:string[]};
type Attachment={data:string;name:string;size:number;type:string};
const number=(n:number)=>new Intl.NumberFormat('fa-IR').format(n);
const timestamp=(value:string)=>formatEventTime(value);
function documentLabel(type:string){return sterileDocumentTypes[type as keyof typeof sterileDocumentTypes]||'مدرک تکمیلی';}
function eventLabel(event:CaseEvent){
 if(event.eventType==='gate_exit'){
  const label='عبور از درب بدون کسر دوباره';
  try{
   const {permitNo,actualExitAt}=JSON.parse(event.detailsJson);
   if(typeof permitNo==='string' && typeof actualExitAt==='string'){
    return <>{label} · مجوز <bdi dir="ltr">{permitNo}</bdi> · زمان واقعی <bdi dir="ltr">{actualExitAt}</bdi></>;
   }
  }catch{ return label; }
  return label;
 }
 if(event.eventType==='closed')return 'پرونده با مدارک کامل بسته شد';
 if(event.eventType==='document_added'){
  try{return 'افزودن '+documentLabel(JSON.parse(event.detailsJson).documentType);}catch{return 'افزودن مدرک';}
 }
 return 'ثبت خروج و کسر موجودی کارخانه';
}

export function SterileCasePanel({dispatchId,userId,canRecord,onClose,onChanged}:{dispatchId:string;userId:string;canRecord:boolean;onClose:()=>void;onChanged:()=>Promise<void>}){
 const [detail,setDetail]=useState<CaseDetail|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [documentType,setDocumentType]=useDraftState(`sterile:document:${dispatchId}`,"documentType",'exit-form'),[file,setFile]=useState<File|null>(null);
 const draftActions=useDraftActions(`sterile:document:${dispatchId}`);
 const uploaded=useRef<{file:File;attachment:Attachment}|null>(null),form=useRef<HTMLFormElement>(null),fence=useRef(false),feedback=useRef<HTMLParagraphElement>(null);
 useEffect(()=>{if(detail?.status==='dispatched_closed')feedback.current?.focus();},[detail?.status]);
 useEffect(()=>{const node=form.current;if(!node)return;const restore=(event:Event)=>{const field=event.target;if(field instanceof HTMLInputElement&&field.type==='file'){setFile(field.files?.[0]||null);uploaded.current=null;}};node.addEventListener('bpa:draft-files-restored',restore);return()=>node.removeEventListener('bpa:draft-files-restored',restore);},[detail?.id,detail?.status]);
 const load=async(signal?:AbortSignal)=>{
  const response=await deadlineFetch(fetch,20000,'دریافت پرونده زمان برد؛ دوباره تلاش کنید.')('/api/sterile-dispatches?'+new URLSearchParams({dispatchId}),{signal});
  const data=await response.json() as {case?:CaseDetail;error?:string};
  if(!response.ok||!data.case)throw Error(data.error||'پرونده دریافت نشد.');
  if(!signal?.aborted)setDetail(data.case);
 };
 useEffect(()=>{
  const controller=new AbortController();
  void load(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'پرونده دریافت نشد.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[dispatchId]);
 const changed=()=>{void onChanged().catch(()=>{/* The case response is authoritative; history may be retried separately. */});};
 const recover=async()=>{await load();draftActions.commit();uploaded.current=null;setFile(null);form.current?.reset();setDocumentType('exit-form');changed();};
 async function mutate(payload:Record<string,unknown>){
  const response=await operationFetch('/api/sterile-dispatches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},userId,deadlineFetch(fetch,25000,'نتیجهٔ ثبت کامل دریافت نشد؛ از بخش نتیجهٔ ثبت قبلی بررسی کنید.'));
  const data=await response.json() as {case?:CaseDetail;error?:string};
  if(!response.ok||!data.case)throw Error(data.error||'ثبت تغییر پرونده انجام نشد.');
  setDetail(data.case);changed();
 }
 async function addDocument(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!file||fence.current)return;
  if(file.size<=0||file.size>50*1024*1024){setError('فایل باید بین یک بایت و ۵۰ مگابایت باشد.');return;}
  fence.current=true;setBusy(true);setError('');setMessage('');
  try{
   if(uploaded.current?.file!==file){
    const response=await deadlineFetch(fetch,60000,'بارگذاری فایل کامل نشد؛ دوباره تلاش کنید.')('/api/files?'+new URLSearchParams({kind:'sterile',dispatchId}),{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream','x-file-name':encodeURIComponent(file.name)},body:file});
    const data=await response.json() as {attachment?:Attachment;error?:string};
    if(!response.ok||!data.attachment)throw Error(data.error||'بارگذاری فایل انجام نشد.');
    uploaded.current={file,attachment:data.attachment};
   }
   await mutate({action:'add-document',dispatchId,documentType,attachment:uploaded.current!.attachment});
   draftActions.commit();uploaded.current=null;setFile(null);form.current?.reset();setDocumentType('exit-form');setMessage('مدرک به پرونده پیوست شد.');
  }catch(e){setError(e instanceof Error?e.message:'افزودن مدرک انجام نشد.');}finally{fence.current=false;setBusy(false);}
 }
 async function closeCase(){
  if(fence.current)return;fence.current=true;setBusy(true);setError('');setMessage('');
  try{await mutate({action:'close-case',dispatchId});setMessage('پرونده با مدارک کامل بسته شد.');}
  catch(e){setError(e instanceof Error?e.message:'بستن پرونده انجام نشد.');}finally{fence.current=false;setBusy(false);}
 }
 const open=detail?.status==='dispatched_open';
 return <DetailDrawer title="پروندهٔ خروج استریل" onClose={onClose} busy={busy}><div className="sterile-case" dir="rtl">
  {loading&&<p role="status">در حال دریافت پرونده…</p>}
  {error&&<p className="form-error" role="alert">{error}</p>}
  {!loading&&!detail&&<button className="secondary" onClick={()=>{setError('');setLoading(true);void load().catch(e=>setError(e.message)).finally(()=>setLoading(false));}}>دریافت دوبارهٔ پرونده</button>}
  {message&&<p ref={feedback} tabIndex={-1} className="profile-success" role="status">{message}</p>}
  {detail&&<>
   <header className="sterile-case-summary"><div><h3>{detail.itemName}</h3><p><bdi dir="ltr">{detail.dispatchNo}</bdi> · {number(detail.quantity)} {detail.unit}</p><p>لات: <bdi dir="ltr">{detail.lotNumber||'ثبت نشده'}</bdi></p><p>مقصد: {detail.destinationName}</p></div><span className={'status '+(open?'pending':'done')}>{open?'خارج‌شده؛ مدارک در حال تکمیل':'پرونده بسته‌شده'}</span></header>
   <section aria-label="مدارک الزامی"><h3>مدارک الزامی بستن پرونده</h3><ul className="sterile-case-checklist">{requiredSterileDocuments.map(type=>{
    const ready=detail.documents.some(d=>d.documentType===type);
    return <li key={type}><span aria-hidden="true">{ready?'✓':'○'}</span><span>{documentLabel(type)}</span><small>{ready?'پیوست شده':'در انتظار مدرک'}</small></li>;
   })}</ul></section>
   {canRecord&&<><OperationRecovery endpoint="/api/sterile-dispatches" action="add-document" userId={userId} title="نتیجهٔ افزودن مدرک قبلی" onResolved={recover}/><OperationRecovery endpoint="/api/sterile-dispatches" action="close-case" userId={userId} title="نتیجهٔ بستن پروندهٔ قبلی" onResolved={recover}/></>}
   {canRecord&&open&&<DraftForm draftId={`sterile:document:${dispatchId}`} ref={form} onSubmit={addDocument} className="sterile-case-upload"><fieldset disabled={busy}><legend>افزودن مدرک</legend><label>نوع مدرک<select aria-label="نوع مدرک" value={documentType} onChange={e=>setDocumentType(e.target.value)}>{Object.entries(sterileDocumentTypes).map(([type,label])=><option key={type} value={type}>{label}</option>)}</select></label><label>فایل مدرک<input aria-label="فایل مدرک" type="file" name="sterileDocument" required onChange={e=>{setFile(e.target.files?.[0]||null);uploaded.current=null;}}/></label><small>حداکثر ۵۰ مگابایت؛ نام فایل و ثبت‌کننده در سابقه می‌ماند.</small><button className="primary" disabled={busy||!file} type="submit">{busy?'در حال ثبت…':'افزودن مدرک'}</button></fieldset></DraftForm>}
   <section aria-label="پیوست‌های پرونده"><h3>پیوست‌ها</h3>{detail.documents.length?<ul className="sterile-case-documents">{detail.documents.map(document=><li key={document.id} className="sterile-case-document"><div><b>{documentLabel(document.documentType)}</b><small>{document.createdByName} · {timestamp(document.createdAt)}</small></div><a href={'/api/files?'+new URLSearchParams({key:document.fileKey})} target="_blank" rel="noopener noreferrer" download={document.fileName}><bdi>{document.fileName}</bdi></a></li>)}</ul>:<p className="muted">هنوز مدرکی به این پرونده پیوست نشده است.</p>}</section>
   <section aria-label="تاریخچهٔ پرونده"><h3>تاریخچه</h3><ol className="sterile-case-events">{detail.events.map(event=><li key={event.id}><b>{eventLabel(event)}</b><small>{event.createdByName} · {timestamp(event.createdAt)}</small></li>)}</ol></section>
   {canRecord&&open&&<footer className="sterile-case-close"><p>پس از بستن، مدارک قابل تغییر نیستند. تکمیل پرونده موجودی کارخانه را تغییر نمی‌دهد.</p><button type="button" className="primary" disabled={busy||detail.missingDocuments.length>0} onClick={()=>void closeCase()}>بستن پرونده با مدارک کامل</button></footer>}
  </>}
 </div></DetailDrawer>;
}
