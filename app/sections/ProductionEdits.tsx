/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
'use client';
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm} from "../components/FormDraft";
import {NumericInput} from '../components/NumericInput';
import {formatBusinessDate,formatLocalNumber} from '../lib/locale-format.mjs';
import {isStatisticsRecord} from '../lib/production-record-mode.mjs';

import {ModuleRevisionFields,moduleRevisionValues} from './ModuleRevisionFields';
import {createPortal} from 'react-dom';
import {useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {OperationRecovery} from '../components/OperationRecovery';
import {operationFetch} from '../lib/operation-request.mjs';
export type ProductionConsumption = {status:'applied'|'skipped'|'not_required'|'reversed';reason?:string;message?:string;sourceKind?:string;sourceId?:string;authorityVersion?:string;receiptId?:string;allocations?:Array<{itemId:string;itemName?:string;name?:string;unit:string;quantity:number;lot?:string}>;revision?:number;actorName?:string;at?:string;history?:ProductionConsumption[]};
export function productionConsumptionText(record:{consumption?:ProductionConsumption|null}){
 const consumption=record.consumption;
 if(!consumption)return 'آمار · بدون اثر روی موجودی انبار';
 if(consumption.sourceKind==='forceps_defective')return consumption.message||'رسید ضایعات فورسپس نیاز به بررسی دارد';
 if(consumption.status==='applied')return 'مصرف مواد ثبت شد';
 if(consumption.status==='not_required')return 'این فعالیت مصرف مواد ندارد';
 if(consumption.status==='reversed')return 'مصرف مواد برگشت داده شد';
 const message=consumption.message||'مصرف مواد انجام نشد؛ جزئیات رسید را بررسی کنید.';
 return message.startsWith('فقط آمار ثبت شد')?message:'فقط آمار ثبت شد؛ '+message;
}
export function ProductionConsumptionStatus({record}:{record:{consumption?:ProductionConsumption|null}}){return <small className="table-subline" data-consumption-status={record.consumption?.status||'historical_statistics'}>{productionConsumptionText(record)}</small>;}
type ModuleCancellationRecord = {
  id: string;
  revision?: number;
  canCancel?: boolean;
  cancellation?: { status: 'cancelled'; reason?: string; by?: string; at?: string };
};

export function ModuleCancellationControl({record,userId,onSaved}:{record:ModuleCancellationRecord;userId:string;onSaved:()=>Promise<void>}) {
  const [open,setOpen]=useState(false);
  const [reason,setReason]=useState('');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const focusTarget=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{
    if(!open)return;
    focusTarget.current?.focus();
  },[open]);
  useEffect(()=>{
    if(!open||saving)return;
    const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false);};
    window.addEventListener('keydown',closeOnEscape);
    return ()=>window.removeEventListener('keydown',closeOnEscape);
  },[open,saving]);
  const cancellation=record.cancellation;
  if(cancellation)return <div>
    <span className="badge blue">ابطال‌شده</span>
    {cancellation.reason&&<details>
      <summary>دلیل ابطال</summary>
      <p>{cancellation.reason}</p>
      <small>{[cancellation.by,formatBusinessDate(cancellation.at)].filter(Boolean).join(' · ')}</small>
    </details>}
  </div>;
  if(!record.canCancel)return null;

  async function submit(event:FormEvent) {
    event.preventDefault();
    if(saving||reason.trim().length<5)return;
    setSaving(true);
    setError('');
    try {
      const response=await operationFetch('/api/module-records',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'cancel-own-registration',id:record.id,expectedRevision:record.revision??0,reason:reason.trim()})},userId);
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'ابطال ثبت انجام نشد.');
      setOpen(false);
      await onSaved();
    } catch(caught) {
      setError(caught instanceof Error?caught.message:'ابطال ثبت انجام نشد.');
    } finally {setSaving(false);}
  }
  return <>
    <button className="row-edit danger" type="button" onClick={()=>{setReason('');setError('');setOpen(true);}}>ابطال ثبت</button>
    {open&&createPortal(<div className="production-edit-overlay" role="dialog" aria-modal="true" aria-labelledby="module-cancel-heading">
      <form className="panel production-edit-dialog" onSubmit={submit}>
        <h2 id="module-cancel-heading">ابطال ثبت ماژول</h2>
        <p>این ثبت از آمار فعال خارج می‌شود. سابقهٔ ثبت و دلیل ابطال محفوظ می‌ماند.</p>
        <label>علت ابطال<textarea ref={focusTarget} required minLength={5} maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)}/></label>
        {error&&<p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button className="secondary" type="button" disabled={saving} onClick={()=>setOpen(false)}>انصراف</button>
          <button className="primary" type="submit" disabled={saving||reason.trim().length<5}>{saving?'در حال ابطال…':'تأیید ابطال'}</button>
        </div>
      </form>
    </div>,document.body)}
  </>;
}


const labels:Record<string,string>={operator_name:'اپراتور',operator_user_id:'شناسه پرسنل',product_name:'محصول',module_name:'ماژول',activity_type:'نوع فعالیت',activity_name:'فعالیت جانبی',work_order:'دستور کار',shift:'شیفت',jawCondition:'وضعیت فک فلزی',disassemblySize:'سایز دمونتاژ',leakTests:'آمار مستقل نشتی',helperDetails:'نفرات کمکی',material_kg:'مصرف ماده (کیلوگرم)',cycle_seconds:'زمان سیکل (ثانیه)',work_date:'تاریخ',total_count:'تعداد کل',healthy_count:'سالم',repair_pending_count:'تعمیری',repaired_count:'تعمیری اصلاح‌شده',washing_count:'شست‌وشو',start_time:'شروع',end_time:'پایان',downtime_minutes:'توقف',notes:'توضیحات',outputLot:'لات',accepted_count:'خروج اعلام‌شده',actual_minutes:'دقیقه مفید',scrap_count:'ضایعات',returned_count:'مرجوعی',workInstruction:'دستورالعمل کار',counter:'شمارنده',productionConditions:'شرایط تولید',lotNumber:'لات',exitDate:'تاریخ خروج انبار',needleType:'نوع سوزن',defects:'ایرادهای نشتی',partWaste:'ضایعات به تفکیک قطعه',partReturns:'مرجوعی به تفکیک قطعه'};
function historyValues(value:any) {
 let operation:any={},parts:any[]=[];try{operation=JSON.parse(value?.operationDetails||'{}');}catch{ /* best-effort: failure is intentionally ignored */ }try{parts=JSON.parse(value?.scrap_details||'[]');}catch{ /* best-effort: failure is intentionally ignored */ }
 labels.supportWork='قطعه / تعداد / سایز فعالیت جانبی';
 labels.printedPart='قطعه چاپ';
 if(operation.printedPart){const part=operation.printedPart;operation.printedPart=`${part.name} · ${part.code}`;}
 if(operation.supportWork){const w=operation.supportWork;operation.supportWork=`${w.partName} · ${w.quantity} عدد · سایز ${w.size}${w.productName?' · '+w.productName:''}`;}
 const describe=(rows:any[])=>rows.map(row=>`${row.part}: ${row.count} · ${row.reason||''} ${row.detail||''}`).join('؛ ');
 return {...value,...operation,jawCondition:operation.jawCondition==='new'?'نو':operation.jawCondition==='disassembled'?'دمونتاژی':'',leakTests:(operation.leakTests||[]).map((r:any)=>`${r.part==='canula'?'کانولا':'اولتراسونیک'}: کل ${r.totalCount}، نشتی ${r.leakCount}`).join('؛ '),helperDetails:(value?.helpers||[]).map((r:any)=>`${r.name_snapshot||r.name}: ${r.start_time||r.startTime} تا ${r.end_time||r.endTime}، توقف ${r.downtime_minutes??r.downtimeMinutes}`).join('؛ '),needleType:operation.needleType==='fire'?'فایر':operation.needleType==='final'?'محصول نهایی':'',defects:(operation.defectRows||[]).map((row:any)=>`${row.reason}: ${row.count}`).join('؛ '),partWaste:describe(parts.filter(p=>p.kind==='waste')),partReturns:describe(parts.filter(p=>p.kind!=='waste'))};
}
export function ProductionEditHistory({record,corrections,sourceType}:{record:any;corrections?:Array<{id?:string;sourceType?:string;sourceId?:string;reason:string;correctionData?:string|Record<string,unknown>;createdByName?:string;createdAt?:string}>;sourceType?:string}) {
 let rows:any[]=[];try{rows=JSON.parse(record.editHistory||'[]').sort((a:any,b:any)=>b.revision-a.revision);}catch{ /* best-effort: failure is intentionally ignored */ }
 const consumptionHistory:ProductionConsumption[]=record.consumption?.history||[];
 const [openHistory,setOpenHistory]=useState(false);
 const [historyResult,setHistoryResult]=useState<{key:string;rows?:typeof corrections;error?:boolean}|null>(null);
 const historyKey=JSON.stringify([sourceType,record.id]);
 useEffect(()=>{
  if(!openHistory || !sourceType)return;
  const abort=new AbortController();
  const query=new URLSearchParams({sourceType,sourceId:record.id});
  void fetch('/api/form-corrections?'+query,{cache:'no-store',signal:abort.signal}).then(async response=>{
   if(!response.ok)throw Error();
   const data=await response.json();
   if(!Array.isArray(data.corrections))throw Error();
   if(!abort.signal.aborted)setHistoryResult({key:historyKey,rows:data.corrections});
  }).catch(()=>{if(!abort.signal.aborted)setHistoryResult({key:historyKey,error:true});});
  return ()=>abort.abort();
 },[openHistory,sourceType,record.id,historyKey,corrections]);
 const scoped=historyResult?.key===historyKey?historyResult:null;
 const correctionRows=(scoped?.rows||corrections||[]).filter(row=>row.sourceId===record.id&&(!sourceType||!row.sourceType||row.sourceType===sourceType));
 const correctionText=(data:string|Record<string,unknown>|undefined)=>{
  if(data==null||data==='')return '';
  let parsed:unknown=data;
  if(typeof data==='string'){try{parsed=JSON.parse(data);}catch{return data;}}
  if(parsed&&typeof parsed==='object'&&'details' in parsed)return String((parsed as {details?:unknown}).details||'');
  return typeof parsed==='string'?parsed:'';
 };
 if(!sourceType&&!rows.length&&!consumptionHistory.length&&!correctionRows.length)return null;
 return <>{rows.length>0&&<details className="production-edit-history"><summary><span className="badge blue">ویرایش‌شده · {rows.length.toLocaleString('fa-IR')}</span> سابقه تغییرات</summary>{rows.map(row=>{const before=historyValues(row.before),after=historyValues(row.after);return <section key={row.revision}><b>{row.name} · {row.at}</b><p>{row.reason}</p><dl>{Object.entries(labels).filter(([key])=>JSON.stringify(before[key])!==JSON.stringify(after[key])).map(([key,label])=><div key={key}><dt>{label}</dt><dd>قبل: {String(before[key]??'—')} ← بعد: {String(after[key]??'—')}</dd></div>)}</dl></section>;})}</details>}{(sourceType||correctionRows.length>0)&&<details className="production-edit-history" data-form-corrections onToggle={event=>setOpenHistory(event.currentTarget.open)}><summary>سابقه اصلاحیه‌ها {correctionRows.length>0&&<span className="badge blue">{correctionRows.length.toLocaleString('fa-IR')}</span>}</summary>{scoped?.error?<p role="alert">دریافت سابقه انجام نشد. برای بررسی مجدد، سابقه را ببندید و باز کنید.</p>:scoped?.rows?.length===0?<p>اصلاحیه‌ای برای نمایش ندارید.</p>:openHistory&&!scoped&&!correctionRows.length?<p>در حال دریافت سابقه…</p>:null}{correctionRows.map((row,index)=>{const details=correctionText(row.correctionData);return <section key={row.id||index}><b>{row.createdByName||'—'} · {row.createdAt||''}</b><p>{row.reason}</p>{details?<p>{details}</p>:null}</section>;})}</details>}{consumptionHistory.length>0&&<details className="production-edit-history" data-consumption-history><summary>سابقهٔ مصرف مواد · {consumptionHistory.length.toLocaleString('fa-IR')}</summary>{consumptionHistory.map((receipt,index)=><section key={receipt.revision??index}><b>نسخهٔ {Number(receipt.revision||index+1).toLocaleString('fa-IR')} · {receipt.actorName} · {receipt.at}</b><ProductionConsumptionStatus record={{consumption:receipt}}/>{receipt.allocations?.map((allocation,i)=><p key={i}>{allocation.itemId} · {Number(allocation.quantity).toLocaleString('fa-IR')} {allocation.unit}{allocation.lot?' · لات '+allocation.lot:''}</p>)}</section>)}</details>}</>;
}
export function ProductionRecordEditor({record,type,userId,onSaved,DatePicker,catalog}:{record:any;type:'module'|'workflow';userId:string;onSaved:()=>Promise<void>;DatePicker:ComponentType<any>;catalog?:any}) {
 const [open,setOpen]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const formRef=useRef<HTMLFormElement>(null),busy=useRef(false);busy.current=saving;
 useEffect(()=>{if(!open)return;const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';const form=formRef.current;form?.querySelector<HTMLElement>('h2')?.focus();
  const keys=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy.current){event.preventDefault();setOpen(false);}if(event.key==='Tab'&&form){const fields=Array.from(form.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(e=>e.getClientRects().length);const first=fields[0],last=fields.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}};document.addEventListener('keydown',keys);return()=>{document.removeEventListener('keydown',keys);document.body.style.overflow=overflow;if(previous?.isConnected)previous.focus();};},[open]);
 let details:any={};try{details=JSON.parse(record.operationDetails||'{}');}catch{ /* best-effort: failure is intentionally ignored */ }
 const save=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(saving)return;setSaving(true);setError('');const values=Object.fromEntries(new FormData(event.currentTarget));
  try{
   const payload:Record<string,unknown>={...values,action:'update',id:record.id,expectedRevision:record.revision||0};
   for(const key of ['totalCount','healthyCount','repairPendingCount','repairedCount','washingCount','downtimeMinutes'])if(key in payload)payload[key]=Number(payload[key]);
   if(type==='module')Object.assign(payload,moduleRevisionValues(values));
   const response=await operationFetch(type==='module'?'/api/module-records':'/api/workflow-records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},userId);const data=await response.json();if(!response.ok)throw Error(data.error||'ویرایش ذخیره نشد.');
   markFormCommitted(formRef.current);formRef.current?.dispatchEvent(new Event('bpa:form-saved',{bubbles:true}));setOpen(false);await onSaved();
  }catch(e){setError(e instanceof Error?e.message:'ویرایش ذخیره نشد.');}finally{setSaving(false);}
 };
 return <><button type="button" className="row-edit" onClick={()=>{setError('');setOpen(true);}}>ویرایش</button>{open&&createPortal(<div className="production-edit-overlay" role="dialog" aria-modal="true" aria-label={type==='module'?'ویرایش آمار ماژول':'ویرایش خروج محصول'}><DraftForm draftId={`production-edit:${type}:${record.id}`} ref={formRef} className="panel production-edit-dialog" onSubmit={save}><h2 tabIndex={-1}>{type==='module'?'ویرایش آمار ماژول':'ویرایش خروج محصول'}</h2><OperationRecovery endpoint={type==='module'?'/api/module-records':'/api/workflow-records'} userId={userId} action="update" documentId={record.id} onResolved={async result=>{if(result.status==='committed'){markFormCommitted(formRef.current);setOpen(false);};await onSaved();}}/><p>{record.productName} · {record.moduleName||record.workOrderCode}</p>{isStatisticsRecord(record)&&<><ProductionConsumptionStatus record={record}/><p className="form-hint">{record.consumption?.sourceKind==='assembly_direct'?'در تغییر محصول یا مرحله، برگشت رسید قبلی و ثبت رسید درست یکجا انجام می‌شود. کمبود موجودی یا سند وابسته ذخیرهٔ این تغییر را متوقف می‌کند.':record.consumption?.status==='applied'?'مصرف قبلی با سابقه برگشت داده می‌شود؛ مصرف جدید فقط با مسیر معتبر و موجودی کامل ثبت می‌شود. آمار در صورت کمبود هم ذخیره می‌شود.':'این ویرایش مصرف تازه‌ای ایجاد نمی‌کند.'}</p></>}<p className="form-hint">اطلاعات قبلی، نام شما و زمان تغییر حفظ می‌شوند.{type==='workflow'&&!isStatisticsRecord(record)?' تغییر تعداد یا لات، بچ را برای QC مجدد برمی‌گرداند؛ دریافت قبلی با سند اصلاحی برگشت می‌خورد.':''}</p><fieldset disabled={saving}>{type==='module'?<ModuleRevisionFields record={record} catalog={catalog} DatePicker={DatePicker} userId={userId}/>:<div className="fields two"><DatePicker name="workDate" label="تاریخ تولید" defaultValue={record.workDate}/><label>تعداد خروجی<NumericInput name="totalCount" type="number" min="1" step="1" required defaultValue={record.totalCount}/></label><label>شماره لات<input name="lotNumber" required maxLength={120} defaultValue={details.lotNumber||''}/></label><label>شمارنده<input name="counter" maxLength={120} defaultValue={details.counter||''}/></label><label>شرایط تولید<input name="productionConditions" maxLength={500} defaultValue={details.productionConditions||''}/></label></div>}<label>توضیحات<textarea name="notes" defaultValue={record.notes||''}/></label><label>علت ویرایش<textarea name="reason" required minLength={5} maxLength={1000}/></label>{error&&<p className="form-error" role="alert">{error}</p>}<div className="form-actions"><button type="submit" className="primary" disabled={saving}>{saving?'در حال ثبت…':'ذخیره با تاریخچه'}</button><button type="button" className="secondary" onClick={()=>setOpen(false)} disabled={saving}>انصراف</button></div></fieldset></DraftForm></div>,document.body)}</>;
}
export {PersonnelWorkRecords} from './PersonnelWorkRecords';

export function DuplicateProductionCancel({record,original,onSaved,userId}:{record:any;original:any;onSaved:()=>Promise<void>;userId:string}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const formRef=useRef<HTMLFormElement>(null);
 return <><button className="row-edit danger" type="button" onClick={()=>{setError('');setOpen(true);}}>حذف ثبت تکراری</button>{open&&createPortal(<div className="production-edit-overlay" role="dialog" aria-modal="true" aria-label="حذف ثبت تکراری"><DraftForm ref={formRef} draftId={`production-duplicate:${record.id}`} className="panel production-edit-dialog" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);try{const reason=String(new FormData(e.currentTarget).get('reason')||'');const r=await operationFetch('/api/workflow-records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel-duplicate',id:record.id,duplicateOfId:original.id,expectedRevision:record.revision||0,reason})},userId),d=await r.json();if(!r.ok)throw Error(d.error);markFormCommitted(formRef.current);setOpen(false);await onSaved();}catch(e){setError(e instanceof Error?e.message:'ابطال انجام نشد.');}finally{setBusy(false);}}}><h2>حذف ثبت تکراری</h2><OperationRecovery endpoint="/api/workflow-records" userId={userId} action="cancel-duplicate" documentId={record.id} onResolved={async result=>{if(result.status==='committed'){markFormCommitted(formRef.current);setOpen(false);};await onSaved();}}/><p>{record.productName} · {formatBusinessDate(record.workDate)} · {formatLocalNumber(record.totalCount)} عدد</p><p>{isStatisticsRecord(record)?<>این آمار از محاسبات حذف می‌شود؛ سند اصلی {original.id} و سابقهٔ تغییر باقی می‌مانند. {record.consumption?.status==='applied'?'مصرف واقعی ثبت‌شده دقیقاً یک‌بار برگشت داده می‌شود.':'مصرفی برای برگشت ثبت نشده است.'}</>:<>این ثبت از محاسبات و صف QC حذف می‌شود؛ سند اصلی {original.id} و سابقهٔ قبل/بعد باقی می‌مانند. سند دارای بازرسی یا دریافت انبار باید ابتدا در زنجیرهٔ مربوط اصلاح شود.</>}</p><label>علت حذف<textarea name="reason" required minLength={5} maxLength={1000}/></label>{error&&<p role="alert" className="form-error">{error}</p>}<button type="submit" disabled={busy} className="primary">{busy?'در حال ابطال…':'تأیید حذف از محاسبات'}</button><button type="button" disabled={busy} className="secondary" onClick={()=>setOpen(false)}>انصراف</button></DraftForm></div>,document.body)}</>;
}
