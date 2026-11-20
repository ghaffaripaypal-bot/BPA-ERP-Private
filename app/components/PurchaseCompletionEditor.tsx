"use client";
import {DraftForm,useDraftState} from "./FormDraft";
import {markFormCommitted} from "../lib/form-draft-events.mjs";
import {useEffect,useRef,useState} from 'react';
import {containDialogFocus} from '../lib/dialog-focus.mjs';
import {markFormSaved} from '../lib/form-context.mjs';
import {purchaseActualDraft,purchaseActualPayload} from '../lib/purchase-actual-ui.mjs';
import './purchase-completion.css';
export type PurchasedItemInput={lineId:string;quantity:number;orderQuantities?:{orderId:string;quantity:number}[];unallocatedQuantity?:number};
type Request={id:string;requestNo:string;items:string};
export function PurchaseCompletionEditor({request,busy,onSubmit,onCancel}:{request:Request;busy:boolean;onSubmit:(items:PurchasedItemInput[])=>Promise<boolean|undefined>;onCancel:()=>void}){
 type ActualLine=ReturnType<typeof purchaseActualDraft>[number];
 const [edits,setEdits]=useDraftState<Record<string,{quantity:string;allocations:Record<string,string>}>>(`purchase:completion:${request.id}`,"lines",{});
 const rows:ActualLine[]=purchaseActualDraft(request.items).map((row:ActualLine)=>({...row,quantity:edits[row.lineId]?.quantity??row.quantity,allocations:row.allocations.map((slot:ActualLine['allocations'][number])=>({...slot,quantity:edits[row.lineId]?.allocations[slot.orderId]??slot.quantity}))}));
 const setRows=(update:(all:ActualLine[])=>ActualLine[])=>setEdits(Object.fromEntries(update(rows).map(row=>[row.lineId,{quantity:row.quantity,allocations:Object.fromEntries(row.allocations.map(slot=>[slot.orderId,slot.quantity]))}])));
 // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
 const[error,setError]=useState('');const form=useRef<HTMLFormElement>(null),latest=useRef({onCancel,busy});latest.current={onCancel,busy};
 const close=()=>{if(latest.current.busy)return;markFormSaved(form.current);latest.current.onCancel();};
 useEffect(()=>{const release=containDialogFocus(form.current),overflow=document.body.style.overflow;document.body.style.overflow='hidden';const timer=setTimeout(()=>form.current?.querySelector<HTMLInputElement>('input')?.focus(),0);const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close();};window.addEventListener('keydown',key);return()=>{clearTimeout(timer);release();document.body.style.overflow=overflow;window.removeEventListener('keydown',key);};},[]);
 return <div className="action-dialog-backdrop purchase-completion-backdrop"><DraftForm draftId={`purchase:completion:${request.id}`} ref={form} role="dialog" aria-modal="true" aria-labelledby="purchase-completion-title" className="action-dialog purchase-completion-dialog" noValidate onSubmit={async event=>{event.preventDefault();if(busy)return;setError('');try{const values=purchaseActualPayload(rows) as PurchasedItemInput[];const ok=await onSubmit(values);if(ok){markFormCommitted(form.current);markFormSaved(form.current);onCancel();}}catch(cause){setError(cause instanceof Error?cause.message:'ثبت مقدار واقعی انجام نشد؛ مقدارها حفظ شدند.');}}}>
  <div className="action-dialog-head"><div><div><h2 id="purchase-completion-title">ثبت مقدار واقعی خرید</h2><p>درخواست {request.requestNo}</p></div></div><button type="button" className="action-dialog-close" disabled={busy} aria-label="بستن ثبت مقدار واقعی خرید" onClick={close}>×</button></div>
  <p className="form-hint">مقدار خرید هر قلم می‌تواند کمتر یا بیشتر از درخواست باشد. پس از ثبت، خرید این درخواست تمام می‌شود و همان مقدار واقعی برای تحویل به قوام‌زاده می‌رود؛ کسری جدا باقی می‌ماند. این مرحله موجودی یا سند مالی ایجاد نمی‌کند.</p>
  <div className="purchase-completion-lines">{rows.map((row,index)=><fieldset key={row.lineId} disabled={busy}><legend>{row.itemName} · {row.unit}</legend><p>مقدار درخواست: <b>{row.requestedQuantity.toLocaleString('fa-IR')}</b></p><label>مقدار واقعاً خریداری‌شده<input name={`actualPurchase_${index}`} aria-label={`مقدار واقعی خرید ${row.itemName}`} inputMode="decimal" dir="ltr" value={row.quantity} onChange={e=>{const value=e.currentTarget.value;setRows(all=>all.map((r,i)=>i===index?{...r,quantity:value}:r));}}/></label>
   {row.allocations.length>1&&<div className="purchase-completion-allocations"><p>مقدار مربوط به هر دستور را مشخص کنید؛ باقیِ مقدار واقعی، موجودی عمومیِ بدون تخصیص به دستور است.</p>{row.allocations.map((slot,j)=><label key={slot.orderId}>دستور {slot.label} · سقف {slot.limit.toLocaleString('fa-IR')}<input aria-label={`مقدار خرید دستور ${slot.label}`} inputMode="decimal" dir="ltr" value={slot.quantity} onChange={e=>{const value=e.currentTarget.value;setRows(all=>all.map((r,i)=>i===index?{...r,allocations:r.allocations.map((a,k)=>k===j?{...a,quantity:value}:a)}:r));}}/></label>)}</div>}
  </fieldset>)}</div>
  {error&&<p className="feedback error" role="alert">{error}</p>}
  <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>انصراف</button><button type="submit" className="primary" disabled={busy}>{busy?'در حال ثبت…':'ثبت خرید و ارسال مقدار واقعی به انبار'}</button></div>
 </DraftForm></div>;
}
