/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../components/FormDraft";
import {InjectionColorDescriptions,InjectionStopsEditor} from "../components/InjectionDailyFields";
import {GramWeightField} from '../components/InjectionEntryFields';
import {InjectionConsumptionFields} from '../components/InjectionConsumptionFields';
import {createPortal} from 'react-dom';
import {useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {Time24Picker} from '../components/Time24Picker';
import {OperationRecovery} from '../components/OperationRecovery';
import {operationFetch} from '../lib/operation-request.mjs';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {injectionStatsEditWindow} from '../lib/injection-stats-edit-window.mjs';
import {parseIntegerInput} from '../lib/integer-input.mjs';
export function InjectionStatsEditor({record,userId,canEdit,onSaved,DatePicker}:{record:any;userId:string;canEdit:boolean;onSaved:()=>Promise<void>;DatePicker:ComponentType<any>}) {
 const [open,setOpen]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[now,setNow]=useState(()=>Date.now());
 const draftActions=useDraftActions(`injection-statistics-edit:${record.id}`);
 const [counts,setCounts]=useDraftState(`injection-statistics-edit:${record.id}`, "counts", {totalCount:Number(record.totalCount),acceptedCount:Number(record.acceptedCount),scrapCount:Number(record.scrapCount)});
 useEffect(()=>{if(open&&!draftActions.hydrating&&!draftActions.hasDraft)setCounts({totalCount:Number(record.totalCount),acceptedCount:Number(record.acceptedCount),scrapCount:Number(record.scrapCount)});},[open,record,draftActions.hydrating]);
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const formRef=useRef<HTMLFormElement>(null),busy=useRef(false);busy.current=saving;
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),open?1000:30000);return()=>clearInterval(timer);},[open]);
 let injectionDetails:any={};try{injectionDetails=JSON.parse(record.operationDetails||'{}').injection||{};}catch{ /* best-effort: failure is intentionally ignored */ }
 const window=injectionStatsEditWindow({id:userId},record,now),allowed=canEdit&&window.allowed;
 useEffect(()=>{
  if(!open)return;const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';formRef.current?.querySelector<HTMLElement>('h2')?.focus();
  const keys=(event:KeyboardEvent)=>{const form=formRef.current;if(event.key==='Escape'&&!busy.current){event.preventDefault();setOpen(false);}if(event.key==='Tab'&&form){const fields=Array.from(form.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(e=>e.getClientRects().length);const first=fields[0],last=fields.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}};
  document.addEventListener('keydown',keys);return()=>{document.removeEventListener('keydown',keys);document.body.style.overflow=overflow;if(previous?.isConnected)previous.focus();};
 },[open]);
 const refresh=()=>{void onSaved().catch(()=>setMessage('اصلاح آمار ثبت شد؛ تازه‌سازی سوابق انجام نشد. فهرست را دوباره دریافت کنید.'));};
 const save=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(saving)return;if(!allowed){setError('مهلت ۲۴ساعتهٔ ویرایش پایان یافته است.');return;}
  setSaving(true);setError('');const values=Object.fromEntries(new FormData(event.currentTarget));
  try{
   const payload:Record<string,unknown>={...values,...(values.injectionConsumption?{injectionConsumption:JSON.parse(String(values.injectionConsumption))}:{}),machineStops:JSON.parse(String(values.machineStops||'[]')),action:'update',id:record.id,expectedRevision:record.revision||0};
   for(const key of ['totalCount','acceptedCount','scrapCount']){const parsed=parseIntegerInput(payload[key]);if(!parsed.valid)throw Error('تعدادها باید عدد صحیح نامنفی باشند.');payload[key]=parsed.value;}
   const response=await operationFetch('/api/workflow-records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},userId,deadlineFetch(fetch,20000,'ذخیرهٔ اصلاح آمار در ۲۰ ثانیه کامل نشد؛ ابتدا نتیجهٔ ثبت قبلی را بررسی کنید.'));
   const result=await response.json();if(!response.ok)throw Error(result.error||'اصلاح آمار ذخیره نشد.');
   markFormCommitted(formRef.current);formRef.current?.dispatchEvent(new Event('bpa:form-saved',{bubbles:true}));setOpen(false);setMessage('آمار با حفظ سابقه اصلاح شد؛ تأیید یزدان لازم نیست.');refresh();
  }catch(e){setError(e instanceof Error?e.message:'اصلاح آمار ذخیره نشد.');}finally{setSaving(false);}
 };
 const until=window.expiresAt?new Date(window.expiresAt).toLocaleString('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'short',timeStyle:'short'}):'';
 return <>{allowed?<><button type="button" className="row-edit" onClick={()=>{setError('');setOpen(true);}}>ویرایش آمار تزریق</button><small className="table-subline">مهلت تا {until}</small></>:record.createdByUserId===userId&&userId==='usr-arefnia'?<small className="table-subline">مهلت ویرایش پایان یافته است.</small>:<span>—</span>}{message&&<small role="status">{message}<button type="button" onClick={refresh}>تازه‌سازی سوابق</button></small>}
 {open&&createPortal(<div className="production-edit-overlay" role="dialog" aria-modal="true" aria-label="ویرایش آمار تزریق"><DraftForm draftId={`injection-statistics-edit:${record.id}`} className="panel production-edit-dialog" ref={formRef} onSubmit={save} onChange={event=>{const target=event.target;if(target instanceof HTMLInputElement&&["totalCount","acceptedCount","scrapCount"].includes(target.name))setCounts(old=>({...old,[target.name]:parseIntegerInput(target.value).valid?Number(parseIntegerInput(target.value).value):NaN}));}}><h2 tabIndex={-1}>ویرایش آمار تزریق</h2><p>{record.productName} · {record.moldCode} · {record.machineCode}</p><p className="form-hint">اصلاح فقط تا ۲۴ ساعت از ثبت اولیه و بدون تأیید یزدان انجام می‌شود و در سابقه می‌ماند. اگر قطعات فرآوری یا تحویل شده‌اند، سامانه روش اصلاح سند مرتبط را مشخص می‌کند؛ تأیید QC لازم نیست.</p><p className="form-hint">اگر ساعت تولید معلوم است، شروع و پایان را هر دو وارد کنید.</p><OperationRecovery endpoint="/api/workflow-records" userId={userId} action="update" documentId={record.id} onResolved={result=>{if(result.status==='committed'){markFormCommitted(formRef.current);setOpen(false);setMessage('اصلاح قبلی آمار ثبت شده است.');}refresh();}}/>
 {!allowed&&<p className="form-error" role="alert">مهلت ویرایش پایان یافته است؛ ثبت اصلاح جدید مجاز نیست.</p>}
 <fieldset disabled={saving||!allowed}><div className="fields two"><DatePicker label="تاریخ آمار" name="workDate" defaultValue={record.workDate} required/>{[['totalCount','تعداد کل'],['acceptedCount','تعداد سالم'],['scrapCount','تعداد ضایعات'],['cycleSeconds','زمان سیکل (ثانیه)']].map(([key,label])=><label key={key}>{label}<input inputMode={key==='materialKg'||key==='cycleSeconds'?'decimal':'numeric'} name={key} required defaultValue={record[key]??0}/></label>)}{!injectionDetails.consumption&&<GramWeightField name="materialKg" label="مصرف ماده" required defaultKg={Number(record.materialKg)||0}/>}<label>ساعت شروع<Time24Picker name="startTime" label="شروع آمار تزریق" defaultValue={record.startTime}/></label><label>ساعت پایان<Time24Picker name="endTime" label="پایان آمار تزریق" defaultValue={record.endTime}/></label></div>{injectionDetails.consumption&&<InjectionConsumptionFields {...counts} initial={injectionDetails.consumption}/>}<InjectionColorDescriptions colorName={injectionDetails.colorName??record.colorName??''} masterbatchName={injectionDetails.masterbatchName||''}/><InjectionStopsEditor initialStops={injectionDetails.machineStops||[]}/><label>توضیحات<textarea name="notes" maxLength={5000} defaultValue={record.notes||''}/></label><label>علت اصلاح<textarea name="reason" required minLength={5} maxLength={1000}/></label></fieldset>
 {error&&<p className="form-error" role="alert">{error}</p>}<div className="form-actions"><button type="submit" className="primary" disabled={saving||!allowed}>{saving?'در حال ذخیره…':'ذخیره با تاریخچه'}</button><button type="button" className="secondary" disabled={saving} onClick={()=>setOpen(false)}>انصراف</button></div></DraftForm></div>,document.body)}</>;
}
