'use client';
import {useEffect,useMemo,useState,type FormEvent} from 'react';
import {DraftForm,useDraftActions,useDraftState} from './FormDraft';

type Mold={code:string;name:string};
type Part={code:string;name:string;molds:Mold[]};
type Material={id:string;code:string;name:string;unit:string};
type Standard={partCode:string;materialId:string;moldCode:string;gramsPerPiece:number;effectiveDate:string;revision:number};
type Options={parts:Part[];materials:Material[];standards:Standard[]};
type WeightInput={mode:'manual';action:'preview'|'apply';operationId:string;partCode:string;moldCode:string;materialId:string;materialName:string;gramsPerPiece:number;effectiveDate:string;reason:string;note:string;previewHash?:string;acknowledgeNotes?:boolean};
type Preview={previewHash:string;rows:Array<{partCode:string;partName:string;materialName:string;moldCode:string;gramsPerPiece:number;revision:number}>;warnings:Array<{message:string}>};
const latin=(value:string)=>value.replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replaceAll('٫','.');
function today(){const fields=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${fields.year}/${fields.month}/${fields.day}`;}

export function InjectionWeightEntry(){
 const [options,setOptions]=useState<Options|null>(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const draftId='injection-weight-manual',draft=useDraftActions(draftId);
 const [partCode,setPartCode]=useDraftState(draftId,'partCode',''),[moldCode,setMoldCode]=useDraftState(draftId,'moldCode',''),[materialId,setMaterialId]=useDraftState(draftId,'materialId',''),[weight,setWeight]=useDraftState(draftId,'weight',''),[date,setDate]=useDraftState(draftId,'date',today),[reason,setReason]=useDraftState(draftId,'reason',''),[note,setNote]=useDraftState(draftId,'note',''),[operationId,setOperationId]=useDraftState(draftId,'operationId',''),[ack,setAck]=useState(false);
 const [preview,setPreview]=useState<{response:Preview;input:WeightInput}|null>(null);
 const selected=useMemo(()=>options?.parts.find(p=>p.code===partCode),[options,partCode]);
 const current=useMemo(()=>options?.standards.find(s=>s.partCode===partCode),[options,partCode]);
 const invalidate=()=>{setPreview(null);setAck(false);setOperationId('');setMessage('');setError('');};
 const load=async(signal?:AbortSignal)=>{const response=await fetch('/api/injection-weight-standards',{cache:'no-store',signal});const data=await response.json();if(!response.ok)throw Error(data.error||'دریافت مرجع وزن انجام نشد.');setOptions(data as Options);};
 useEffect(()=>{const controller=new AbortController();void load(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'دریافت اطلاعات انجام نشد.');});return()=>controller.abort();},[]);
 const inspect=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();setPreview(null);setAck(false);setMessage('');setError('');const material=options?.materials.find(m=>m.id===materialId);const numberText=latin(weight).trim();
  if(!selected||!selected.molds.some(m=>m.code===moldCode)||!material||!/^\d+(?:\.\d+)?$/.test(numberText)||Number(numberText)<=0){setError('قطعه، قالب و ماده معتبر و وزن بیشتر از صفر را وارد کنید.');return;}
  const id=operationId||'IWM-'+crypto.randomUUID();if(!operationId)setOperationId(id);
  const input:WeightInput={mode:'manual',action:'preview',operationId:id,partCode,moldCode,materialId,materialName:material.name,gramsPerPiece:Number(numberText),effectiveDate:latin(date).trim(),reason:reason.trim(),note:note.trim()};
  setBusy(true);try{const response=await fetch('/api/injection-weight-standards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});const data=await response.json();if(!response.ok)throw Error(data.error||'بررسی اطلاعات انجام نشد.');if(data.replayed){draft.commit();setMessage('این اطلاعات قبلاً ثبت شده است.');return;}if(!data.previewHash||!Array.isArray(data.rows))throw Error('پاسخ بررسی کامل نیست.');setPreview({response:data as Preview,input});}catch(e){setError(e instanceof Error?e.message:'بررسی اطلاعات انجام نشد.');}finally{setBusy(false);}
 };
 const save=async()=>{if(!preview)return;setBusy(true);setError('');try{const response=await fetch('/api/injection-weight-standards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...preview.input,action:'apply',previewHash:preview.response.previewHash,acknowledgeNotes:ack})});const data=await response.json();if(!response.ok)throw Error(data.error||'ثبت مرجع وزن انجام نشد.');draft.commit();setPreview(null);setAck(false);setMessage(data.replayed?'این اطلاعات قبلاً ثبت شده است.':'مرجع وزن ثبت شد.');await load();}catch(e){setError(e instanceof Error?e.message:'ثبت مرجع وزن انجام نشد.');}finally{setBusy(false);}};
 if(!options)return <div className="panel">{error?<p role="alert">{error}</p>:<p>در حال دریافت قطعات و مواد…</p>}</div>;
 return <section className="panel" aria-label="مرجع وزن قطعات تزریقی">
  <div className="panel-head"><div><h3>وزن و مادهٔ قطعات تزریقی</h3><p className="muted">برای هر قطعه، وزن یک عدد و مادهٔ اصلی را ثبت کنید. ثبت این مرجع موجودی یا آمار تولید را تغییر نمی‌دهد. اگر اطلاعات با سابقهٔ تولید تعارض داشته باشد، برآورد تا بررسی نامشخص می‌ماند.</p></div></div>
  <DraftForm draftId={draftId} onSubmit={inspect} className="warehouse-form">
   <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
   <div className="fields three">
    <label>قطعه تزریقی<select aria-label="قطعه تزریقی" value={partCode} required onChange={e=>{invalidate();setPartCode(e.target.value);setMoldCode('');}}><option value="">انتخاب قطعه</option>{options.parts.map(p=><option key={p.code} value={p.code}>{p.name} · {p.code}</option>)}</select></label>
    <label>قالب<select aria-label="قالب" value={moldCode} required onChange={e=>{invalidate();setMoldCode(e.target.value);}}><option value="">انتخاب قالب</option>{selected?.molds.map(m=><option key={m.code} value={m.code}>{m.name} · {m.code}</option>)}</select></label>
    <label>ماده اصلی<select aria-label="ماده اصلی" value={materialId} required onChange={e=>{invalidate();setMaterialId(e.target.value);}}><option value="">انتخاب ماده از کاتالوگ</option>{options.materials.map(m=><option key={m.id} value={m.id}>{m.name} · {m.code} · {m.unit}</option>)}</select></label>
    <label>وزن یک قطعه (گرم)<input aria-label="وزن یک قطعه (گرم)" inputMode="decimal" value={weight} required onChange={e=>{invalidate();setWeight(e.target.value);}} /></label>
    <label>تاریخ مؤثر<input aria-label="تاریخ مؤثر" dir="ltr" value={date} required placeholder="1405/08/26" onChange={e=>{invalidate();setDate(e.target.value);}} /></label>
    <label>دلیل ثبت یا تغییر<input aria-label="دلیل ثبت یا تغییر" value={reason} minLength={5} required onChange={e=>{invalidate();setReason(e.target.value);}} /></label>
   </div>
   <label>توضیحات (اختیاری)<input value={note} maxLength={500} onChange={e=>{invalidate();setNote(e.target.value);}} /></label>
   {current&&<p className="muted">مرجع قبلی: {current.gramsPerPiece} گرم · نسخه {current.revision} · {current.effectiveDate}. با ثبت، نسخهٔ قبلی محفوظ می‌ماند.</p>}
   {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
   <div className="form-actions"><button className="secondary" disabled={busy}>{busy?'در حال بررسی…':'بررسی اطلاعات'}</button></div>
   </fieldset>
  </DraftForm>
  {preview&&<div className="panel" aria-label="پیش‌نمایش مرجع وزن"><h4>پیش‌نمایش مرجع وزن</h4>{preview.response.rows.map(r=><p key={r.partCode}><strong>{r.partName} · {r.partCode}</strong> — {r.gramsPerPiece} گرم، {r.materialName}، قالب {r.moldCode}، نسخه {r.revision}</p>)}{preview.response.warnings.length>0&&<label><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)} /> توضیحات را خواندم و تأیید می‌کنم.</label>}<div className="form-actions"><button type="button" className="primary" disabled={busy||preview.response.warnings.length>0&&!ack} onClick={()=>void save()}>ثبت مرجع وزن</button></div></div>}
 </section>;
}
