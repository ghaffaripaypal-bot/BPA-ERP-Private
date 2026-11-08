"use client";
import {DraftForm,useDraftState,useDraftActions} from "./FormDraft";
import{useRef,useState,type FormEvent}from'react';
import{parseIntegerInput}from'../lib/integer-input.mjs';
import{operationFetch}from'../lib/operation-request.mjs';
import{OperationRecovery}from'./OperationRecovery';
export type PackagingPendingReceipt={id:string;releaseNo:string;productName:string;declaredQty:number;lotNumber:string;qcStatus:string;canReceive:boolean;createdAt?:string};
type ReceiptHistory={id:string;productName:string;lotNumber:string;declaredQty?:number;quantity?:number;receivedQty?:number|null;discrepancyReason?:string;receivedByName?:string;receivedAt?:string};
const num=(value:number)=>new Intl.NumberFormat('fa-IR').format(value);
export function PackagingReceiptPanel({currentUser,receipts,history=[],canRecord,onChanged}:{currentUser:{id:string};receipts:PackagingPendingReceipt[];history?:ReceiptHistory[];canRecord:boolean;onChanged:()=>Promise<void>}){
 const[chosen,setChosen]=useDraftState("packaging:receipt","chosen",''),[actual,setActual]=useDraftState("packaging:receipt","actual",''),[reason,setReason]=useDraftState("packaging:receipt","reason",''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');const fence=useRef(false);
 const selected=receipts.find(row=>row.id===chosen),parsed=parseIntegerInput(actual),count=parsed.valid&&!parsed.empty?Number(parsed.value):null;
 const difference=selected&&count!==null?count-selected.declaredQty:0;
 const counted=history.filter(row=>row.receivedQty!=null);
 const draftActions=useDraftActions('packaging:receipt');
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!canRecord||fence.current)return;setError('');setMessage('');
  if(!selected?.canReceive||count===null||count>selected.declaredQty){setError('بچ مجاز و تعداد واقعی شمارش‌شده را بررسی کنید.');return;}
  if(difference!==0&&!reason.trim()){setError('علت مغایرت را پس از تطبیق با تحویل‌دهنده وارد کنید.');return;}
  fence.current=true;setBusy(true);
  try{const response=await operationFetch('/api/packaging-batches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'receive',sourceReleaseId:selected.id,receivedQty:count,discrepancyReason:reason.trim()})},currentUser.id);const data=await response.json() as{error?:string};if(!response.ok)throw Error(data.error||'ثبت دریافت انجام نشد.');draftActions.commit();setChosen('');setActual('');setReason('');setMessage('دریافت شمارش‌شده ثبت شد؛ موجودی به تعداد واقعی افزایش یافت.');try{await onChanged();}catch{setMessage('دریافت ثبت شد؛ برای تازه‌شدن فهرست دوباره این بخش را باز کنید.');}}
  catch(e){setError(e instanceof Error?e.message:'ثبت دریافت انجام نشد.');}finally{fence.current=false;setBusy(false);}
 }
 return <article className="panel packaging-receipt-panel" aria-label="دریافت محصول در انبار بسته‌بندی">
  <div className="panel-head"><div><h2>دریافت محصول از مونتاژ</h2><p>دریافت و تطبیق تعداد با مسئول بسته‌بندی است. تعداد اعلام‌شدهٔ یزدان / عزیزی جدا حفظ می‌شود.</p></div><span className="badge blue">{num(receipts.length)} بچ منتظر دریافت</span></div>
  {message&&<p className="notice" role="status">{message}</p>}{error&&<p className="notice error" role="alert">{error}</p>}
  {canRecord&&<OperationRecovery endpoint="/api/packaging-batches" action="receive" userId={currentUser.id} title="نتیجهٔ دریافت قبلی" onResolved={async result=>{if(result.status==='committed'){draftActions.commit();setChosen('');setActual('');setReason('');}await onChanged();}}/>}
  {canRecord&&receipts.length>0?<DraftForm draftId="packaging:receipt" onSubmit={submit} className="fields two">
   <label className="full-field">بچ منتظر دریافت<select value={chosen} disabled={busy} required onChange={event=>{setChosen(event.target.value);setActual('');setReason('');setError('');}}><option value="">انتخاب محصول و لات</option>{receipts.map(row=><option key={row.id} value={row.id}>{row.releaseNo} · {row.productName} · لات {row.lotNumber||'—'} · اعلام {num(row.declaredQty)}</option>)}</select></label>
   {selected&&<><label>تعداد اعلام‌شدهٔ تولید<input value={num(selected.declaredQty)} readOnly/></label><label>تعداد واقعی دریافت<input inputMode="numeric" value={actual} disabled={busy} required onChange={event=>setActual(event.target.value)} aria-invalid={Boolean(actual&&(!parsed.valid||count===null||count>selected.declaredQty))}/></label>
   <p className="form-hint full-field">تعداد واقعی را پس از شمارش وارد کنید. بیشتر از اعلام تولید، ابتدا نیازمند اصلاح سند تولید است.</p>
   <label className="full-field">علت مغایرت و تعیین تکلیف با تحویل‌دهنده<textarea value={reason} disabled={busy} required={difference!==0} maxLength={1000} onChange={event=>setReason(event.target.value)}/></label>
   {count!==null&&<p className="notice full-field">مغایرت: {num(difference)} عدد{difference!==0?'؛ علت و تعیین تکلیف در همین دریافت ثبت می‌شود.':'؛ تعداد شمارش‌شده با اعلام تولید یکسان است.'}</p>}
   {!selected.canReceive&&<p className="notice full-field" role="status">این بچ طبق وضعیت فعلی کیفیت یا دریافت، مجاز به ورود نیست؛ کنترل‌های کیفیت تغییری نکرده‌اند.</p>}
   <button className="primary" type="submit" disabled={busy||!selected.canReceive||count===null||count>selected.declaredQty||(difference!==0&&!reason.trim())}>{busy?'در حال ثبت دریافت…':'ثبت دریافت شمارش‌شده'}</button></>}
  </DraftForm>:<p className="muted">{receipts.length?'دریافت شمارش‌شده به مجوز مسئولیت بسته‌بندی نیاز دارد.':'بچ تازه‌ای برای دریافت در انبار بسته‌بندی وجود ندارد.'}</p>}
  {counted.length>0&&<details><summary>سوابق دریافت شمارش‌شده · {num(counted.length)} بچ</summary><div className="table-wrap"><table className="mobile-card-table"><thead><tr><th>محصول و لات</th><th>اعلام / دریافت</th><th>علت مغایرت</th><th>تحویل‌گیرنده</th></tr></thead><tbody>{counted.map(row=><tr key={row.id}><td data-label="محصول و لات">{row.productName}<small className="table-subline"><bdi dir="ltr">{row.lotNumber}</bdi></small></td><td data-label="اعلام / دریافت">{num(row.declaredQty??row.quantity??0)} / {num(row.receivedQty??0)}</td><td data-label="علت مغایرت">{row.discrepancyReason||'بدون مغایرت'}</td><td data-label="تحویل‌گیرنده">{row.receivedByName||'—'}</td></tr>)}</tbody></table></div></details>}
 </article>;
}
