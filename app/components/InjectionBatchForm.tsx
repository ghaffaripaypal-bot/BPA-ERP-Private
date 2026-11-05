"use client";
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState} from "./FormDraft";
import {useState,type ComponentType,type FormEvent} from 'react';
import {OperationRecovery} from './OperationRecovery';
import {injectionOperationFetch} from '../lib/injection-plan-client.mjs';
import {injectionCapacity,injectionHours,injectionPlanDate} from '../lib/injection-plan-input.mjs';
import {parseIntegerInput} from '../lib/integer-input.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {markFormSaved} from '../lib/form-context.mjs';
import {readableError} from '../lib/ui-feedback.mjs';

type Line={key:string;startDate:string;endDate:string;moldCode:string;targetCount:string;materialName:string;colorName:string;estimatedHours:string;protocolNotes:string;notes:string};
const empty=(startDate:string,endDate=startDate):Line=>({key:crypto.randomUUID(),startDate,endDate,moldCode:'',targetCount:'',materialName:'',colorName:'',estimatedHours:'',protocolNotes:'',notes:''});
type Props={userId:string;machines:string[];molds:ReadonlyArray<readonly [string,string]>;materials:string[];colors:string[];DatePicker:ComponentType<{label:string;name:string;required?:boolean;value?:string;onChange?:(value:string)=>void}>;defaultDate:string;busy:boolean;setBusy:(value:boolean)=>void;onChanged:()=>Promise<void>;onSaved?:(plans:unknown[])=>void};
export function InjectionBatchForm({userId,machines,molds,materials,colors,DatePicker,defaultDate,busy,setBusy,onChanged,onSaved}:Props){
 const [lines,setLines]=useDraftState<Line[]>('injection-batch', "lines", ()=>[empty(defaultDate)]),[machine,setMachine]=useDraftState('injection-batch', "machine", machines.includes('120-1')?'120-1':machines[0]||'');
 const [hours,setHours]=useDraftState('injection-batch', "hours", ''),[error,setError]=useState(''),[message,setMessage]=useState(''),[refreshError,setRefreshError]=useState(''),[retry,setRetry]=useState(false);
 const edit=(key:string,field:keyof Line,value:string)=>setLines(rows=>rows.map(row=>row.key===key?{...row,[field]:value}:row));
 const refresh=()=>{setRefreshError('');void onChanged().catch(()=>setRefreshError('برنامه ثبت شده است؛ دریافت دوبارهٔ فهرست انجام نشد. برای تازه‌شدن فهرست تلاش کنید.'));};
 let capacity:{plannedMinutes:number;availableMinutes:number;unknown:number;exceeded:boolean;complete:boolean}|null=null;
 try{capacity=injectionCapacity(lines.map(l=>({estimatedMinutes:injectionHours(l.estimatedHours)})),[],injectionHours(hours));}catch{/* Validation occurs on submit; never present malformed hours as a valid capacity. */}
 const submit=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(busy)return;const form=event.currentTarget,data=new FormData(form);
  setBusy(true);setError('');setMessage('');setRefreshError('');setRetry(false);
  try{
   for(const [index,line] of lines.entries()){const count=parseIntegerInput(line.targetCount,1);if(!line.moldCode||!line.materialName||!count.valid||!count.value)throw Error(`قالب، ماده و تعداد صحیح ردیف ${displayDigits(index+1)} را کامل کنید.`);injectionHours(line.estimatedHours);const start=injectionPlanDate(line.startDate),end=injectionPlanDate(line.endDate);if(!start||!end||end<start)throw Error(`بازهٔ تاریخ ردیف ${displayDigits(index+1)} معتبر نیست؛ پایان باید برابر یا پس از شروع باشد.`);}
   injectionHours(hours);
   const payload={action:'create-batch',saveDraft:data.get('saveDraft')==='on',machineCode:machine,weekLabel:data.get('weekLabel'),availableHours:hours,
    lines:lines.map(({key,...line})=>({...line,startDate:injectionPlanDate(line.startDate),endDate:injectionPlanDate(line.endDate),targetCount:parseIntegerInput(line.targetCount,1).value}))};
   const response=await injectionOperationFetch('/api/injection-weekly-plans',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},userId);
   const result=await response.json();if(!response.ok)throw Error(result.error||'ثبت برنامه تزریق انجام نشد.');
   if(Array.isArray(result.plans))onSaved?.(result.plans);
   markFormCommitted(form);markFormSaved(form);setLines([empty(lines[0].startDate,lines[0].endDate)]);
   const warning=(result.capacity?.exceeded?' هشدار: جمع زمان برآوردی از ظرفیت واردشده بیشتر است.':'')+(!result.capacity?.complete?' کنترل کامل ظرفیت به ساعات دستگاه و زمان همهٔ ردیف‌ها نیاز دارد.':'');
   setMessage(payload.saveDraft?`پیش‌نویس ${displayDigits(payload.lines.length)} قطعه ثبت شد.${warning}`:`برنامهٔ ${displayDigits(payload.lines.length)} قطعه ثبت و برای آقای یزدان ارسال شد.${warning}`);
   refresh();
  }catch(e){setError(readableError(e));setRetry(true);}finally{setBusy(false);}
 };
 return <details className="injection-create panel"><summary>＋ برنامهٔ جدید تزریق</summary>
  <DraftForm draftId={'injection-batch'} className="injection-batch-form" onSubmit={submit}>
   <div className="panel-head"><div><h3>برنامهٔ چندقطعه‌ای دستگاه</h3><p>دستگاه مشترک است؛ تاریخ شروع و پایان هر قطعه را در تقویم همان ردیف وارد کنید. نوشتن تاریخ در توضیحات جایگزین آن نیست. همهٔ ردیف‌ها یکجا برای بررسی یزدان ارسال می‌شوند؛ تأیید هر قالب جداگانه انجام می‌شود.</p></div></div>
   <fieldset disabled={busy} className="injection-batch-fields">
    <div className="fields two"><label>عنوان هفته<input name="weekLabel" placeholder="مثلاً هفتهٔ چهارم مهر" required/></label><label>دستگاه<select name="machineCode" required value={machine} onChange={e=>setMachine(e.currentTarget.value)}>{machines.map(m=><option key={m}>{m}</option>)}</select></label></div>
    <label>ساعات در دسترس دستگاه در کل بازهٔ این برنامه (اختیاری)<input inputMode="decimal" value={hours} onChange={e=>setHours(e.currentTarget.value)} placeholder="از تقویم کاری واقعی دستگاه"/></label>
    <div className="injection-batch-lines">{lines.map((line,index)=><article className="injection-batch-line" key={line.key}>
     <div className="panel-head"><h4>قطعهٔ {displayDigits(index+1)}</h4>{lines.length>1&&<button type="button" className="secondary" onClick={()=>setLines(rows=>rows.filter(r=>r.key!==line.key))}>حذف ردیف {displayDigits(index+1)}</button>}</div>
     <div className="fields two"><label>قالب / قطعهٔ ردیف {displayDigits(index+1)}<select required value={line.moldCode} onChange={e=>edit(line.key,'moldCode',e.currentTarget.value)}><option value="">انتخاب قالب</option>{molds.map(([code,name])=><option key={code} value={code}>{code} — {name}</option>)}</select></label><label>تعداد هدف ردیف {displayDigits(index+1)}<input inputMode="numeric" required value={line.targetCount} onChange={e=>edit(line.key,'targetCount',e.currentTarget.value)}/></label></div>
     <fieldset className="injection-part-dates"><legend>بازهٔ تولید همین قطعه</legend><div className="fields two"><DatePicker label={`تاریخ شروع قطعهٔ ${displayDigits(index+1)}`} name={`startDate-${line.key}`} required value={line.startDate} onChange={value=>edit(line.key,'startDate',value)}/><DatePicker label={`تاریخ پایان قطعهٔ ${displayDigits(index+1)}`} name={`endDate-${line.key}`} required value={line.endDate} onChange={value=>edit(line.key,'endDate',value)}/></div></fieldset>
     <div className="fields three"><label>مادهٔ ردیف {displayDigits(index+1)}<select required value={line.materialName} onChange={e=>edit(line.key,'materialName',e.currentTarget.value)}><option value="">انتخاب ماده</option>{materials.map(m=><option key={m}>{m}</option>)}</select></label><label>رنگ ردیف {displayDigits(index+1)}<select value={line.colorName} onChange={e=>edit(line.key,'colorName',e.currentTarget.value)}><option value="">بدون رنگ / پروتکل</option>{colors.map(c=><option key={c}>{c}</option>)}</select></label><label>زمان برآوردی ردیف {displayDigits(index+1)} (ساعت)<input inputMode="decimal" value={line.estimatedHours} onChange={e=>edit(line.key,'estimatedHours',e.currentTarget.value)} placeholder="اختیاری؛ طبق استاندارد واقعی"/></label></div>
     <details><summary>پروتکل و توضیحات این قطعه</summary><div className="fields two"><label>پروتکل ماده<textarea value={line.protocolNotes} onChange={e=>edit(line.key,'protocolNotes',e.currentTarget.value)}/></label><label>توضیحات اجرایی<textarea value={line.notes} onChange={e=>edit(line.key,'notes',e.currentTarget.value)}/></label></div></details>
    </article>)}</div>
    <button type="button" className="secondary" disabled={lines.length>=50} onClick={()=>setLines(rows=>[...rows,empty('')])}>＋ افزودن قطعه</button>
    {capacity&&<p className={capacity.exceeded?'notice':'form-hint'} role="status">{capacity.exceeded?'هشدار ظرفیت: ':''}زمان ردیف‌های برآوردشدهٔ این برنامه: {capacity.plannedMinutes?`${displayDigits(capacity.plannedMinutes/60)} ساعت`:'ثبت نشده'} · ظرفیت: {capacity.availableMinutes?`${displayDigits(capacity.availableMinutes/60)} ساعت`:'تعریف نشده'}{!capacity.complete?'؛ کنترل کامل ظرفیت بدون ساعات دستگاه و زمان همهٔ ردیف‌ها ممکن نیست.':''}</p>}
    <label><input type="checkbox" name="saveDraft"/>ذخیره به صورت پیش‌نویس</label>
   </fieldset>
   {error&&<div className="form-error" role="alert">{error}</div>}
   {message&&<p className="notice" role="status">{message}</p>}
   {refreshError&&<div className="form-error" role="alert">{refreshError}<button type="button" className="secondary" onClick={refresh}>تازه‌سازی فهرست</button></div>}
   <div className="form-actions"><button className="primary" disabled={busy}>{busy?'در حال ذخیره…':retry?'تلاش مجدد همین ثبت':'ثبت و ارسال برای تأیید یزدان'}</button><p className="form-hint">هر قطعه بازهٔ مستقل دارد؛ ساعات ظرفیت مربوط به کل برنامه است. پس از ثبت، دستگاه و تاریخ قطعهٔ اول حفظ می‌شوند.</p></div>
  </DraftForm>
  <OperationRecovery endpoint="/api/injection-weekly-plans" userId={userId} action="create-batch" client={injectionOperationFetch} title="نتیجهٔ ثبت قبلی برنامهٔ تزریق" onResolved={result=>{if(result.status==='committed'){setLines([empty(lines[0].startDate,lines[0].endDate)]);setMessage(`ثبت قبلی انجام شده است. شماره سند: ${result.documentId}`);setRetry(false);const form=document.querySelector<HTMLFormElement>('.injection-batch-form');if(form){markFormCommitted(form);markFormSaved(form);}}refresh();}}/>
 </details>;
}
