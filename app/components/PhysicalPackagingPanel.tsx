/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
'use client';
import {DraftForm,useDraftState,useDraftActions} from "./FormDraft";
import {NumericInput} from './NumericInput';
import {useCallback,useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {operationFetch} from '../lib/operation-request.mjs';
import {PHYSICAL_PACKAGING_VERSION} from '../lib/physical-packaging-policy.mjs';
import {calculatePackagingConsumption} from '../lib/packaging-consumption.mjs';
import {calculateHandoffLabelQuantity} from '../lib/assembly-label-handoff.mjs';
import {OperationRecovery} from './OperationRecovery';
import {requestJson} from '../lib/bounded-json-request.mjs';
type Line={id:string;itemName:string;itemCode:string;catalogItemId?:string;unit:string;quantity:string};
type Batch={packaging_batch_id:string;batchNo:string;productName:string;finalLot:string;declared_qty:number;received_qty:number|null;received_at:string;completed_at:string;discrepancy_reason:string;received_by_name:string;recipe:{lines:Line[];error?:string}};
type Item={id:string;warehouseId:string;warehouseName:string;catalogItemId:string;catalogCode:string;itemName:string;lotNumber:string;unit:string;currentQty:number};
type Data={batches:Batch[];items:Item[];canRecord:boolean};
const initial:Data={batches:[],items:[],canRecord:false};
const number=(v:number)=>Number(v).toLocaleString('fa-IR',{maximumFractionDigits:6});
export function PhysicalPackagingPanel({currentUser,DatePicker,onChanged,refreshSignal}:{currentUser:{id:string};DatePicker:ComponentType<any>;onChanged:()=>Promise<void>;refreshSignal?:readonly unknown[]}){
 const [data,setData]=useState<Data>(initial),[batchId,setBatchId]=useDraftState("packaging:carton","batchId",''),[count,setCount]=useDraftState("packaging:carton","count",''),[reason,setReason]=useDraftState("packaging:carton","reason",''),[materials,setMaterials]=useDraftState<Record<string,string>>("packaging:carton","materials",{}),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const draftActions=useDraftActions('packaging:carton');
 const [invoiceNo,setInvoiceNo]=useDraftState('packaging:carton','invoiceNo','');
 const inFlight=useRef<AbortController|null>(null);
 const [loadError,setLoadError]=useState('');
 const reload=useCallback(async()=>{
  inFlight.current?.abort();
  const controller=new AbortController();
  inFlight.current=controller;
  try{
   const value=await requestJson<Data>('/api/physical-packaging',{cache:'no-store',signal:controller.signal});
   if(!controller.signal.aborted){setData(value);setLoadError('');}
  }catch(e){
   if(!controller.signal.aborted)setLoadError(e instanceof Error?e.message:'دریافت اطلاعات انجام نشد.');
  }finally{
   if(inFlight.current===controller)inFlight.current=null;
  }
 },[]);
 useEffect(()=>{setData(initial);setLoadError('');},[currentUser.id]);
 useEffect(()=>{
  void reload();
  return ()=>inFlight.current?.abort();
 },[currentUser.id,refreshSignal,reload]);
 const batch=data.batches.find(b=>b.packaging_batch_id===batchId),lines=batch?.recipe.lines||[];
 let quantities:Record<string,number>={},planError='';
 if(batch?.received_at&&Number(batch.received_qty)>0)try{quantities=calculatePackagingConsumption(lines,Number(batch.received_qty)).quantities;for(const line of lines)if(quantities[line.id]===undefined)quantities[line.id]=calculateHandoffLabelQuantity(line,Number(batch.received_qty),data.items.map(i=>({id:i.catalogItemId,code:i.catalogCode,baseUnit:i.unit})),batch.productName).quantity;}catch(e){planError=e instanceof Error?e.message:'مصرف BOM معتبر نیست.';}
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(busy||!batch)return;setBusy(true);setError('');setMessage('');const form=new FormData(event.currentTarget),action=batch.received_at?'complete-carton':'receive-carton';
  const receiptInvoice=action==='complete-carton'?invoiceNo.trim():'';
  try{const response=await operationFetch('/api/physical-packaging',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,flowVersion:PHYSICAL_PACKAGING_VERSION,batchId,receivedQty:count===''?null:Number(count),discrepancyReason:reason,completionDate:form.get('completionDate'),materials:batch.received_qty===0?{}:materials,...(receiptInvoice?{invoiceNo:receiptInvoice}:{})})},currentUser.id),value=await response.json();if(!response.ok)throw Error(value.error||'ثبت انجام نشد.');draftActions.commit();setInvoiceNo('');setMessage(action==='receive-carton'?'دریافت واقعی ثبت شد؛ اکنون کارتن و لیبل کارتن را تکمیل کنید.':'کارتن تکمیل و فقط تعداد واقعی وارد محصول نهایی شد.');setMaterials({});await reload();await onChanged();}catch(e){setError(e instanceof Error?e.message:'ثبت انجام نشد؛ اطلاعات فرم حفظ شد.');}finally{setBusy(false);}
 }
 async function recoverCartonOperation(result:{status:string}){
  if(result.status==='committed'){draftActions.commit();setMaterials({});setInvoiceNo('');setError('');}
  await reload();
  await onChanged();
 }
 return <section className="panel" aria-label="تحویل و تکمیل کارتن قوام‌زاده"><div className="panel-head"><div><h2>تحویل به قوام‌زاده و تکمیل کارتن</h2><p className="muted">دانش محصول لیبل‌خورده و جعبه‌شده را آماده می‌کند؛ قوام‌زاده دریافت واقعی را می‌شمارد، سپس کارتن و لیبل کارتن را از موجودی انبار خود مصرف می‌کند. QC مانع عملیات نیست.</p></div><button className="secondary" type="button" disabled={busy} onClick={()=>void reload()}>تازه‌سازی مراحل کارتن</button></div>
 {loadError&&<p role="alert" className="notice error">{loadError}</p>}
 {error&&<p role="alert" className="notice error">{error}</p>}{message&&<p role="status" className="notice">{message}</p>}
 {data.canRecord&&['receive-carton','complete-carton'].map(action=><OperationRecovery key={action} endpoint="/api/physical-packaging" action={action} userId={currentUser.id} canCancel={data.canRecord} title={action==='receive-carton'?'نتیجه دریافت قبلی کارتن':'نتیجه تکمیل قبلی کارتن'} onResolved={recoverCartonOperation}/>)}
 {data.canRecord&&<DraftForm draftId="packaging:carton" onSubmit={submit}><div className="fields two"><label>بچ آمادهٔ تحویل یا تکمیل کارتن<select aria-label="بچ آمادهٔ کارتن" required value={batchId} disabled={busy} onChange={e=>{setBatchId(e.target.value);setCount('');setReason('');setMaterials({});setInvoiceNo('');setError('');}}><option value="">انتخاب محصول و لات</option>{data.batches.filter(b=>!b.completed_at).map(b=><option key={b.packaging_batch_id} value={b.packaging_batch_id}>{b.batchNo} · {b.productName} · لات {b.finalLot} · {number(b.declared_qty)} عدد</option>)}</select></label>
 {batch&&!batch.received_at&&<><label>تعداد واقعی دریافت‌شده<NumericInput aria-label="تعداد واقعی دریافت کارتن" type="number" min="0" max={batch.declared_qty} step="1" required value={count} onChange={e=>setCount(e.target.value)} disabled={busy}/></label><label>علت رفع مغایرت با دانش<textarea required={count!==''&&Number(count)!==batch.declared_qty} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label></>}
 {batch?.received_at&&<><p className="notice">اعلام دانش: {number(batch.declared_qty)}؛ دریافت واقعی: {number(Number(batch.received_qty))}؛ دریافت‌کننده: {batch.received_by_name} {batch.discrepancy_reason}</p><DatePicker name="completionDate" label="تاریخ تکمیل کارتن" required/>
 {Number(batch.received_qty)>0&&<label>شماره فاکتور/قبض<input name="invoiceNo" placeholder="اختیاری" dir="auto" autoComplete="off" disabled={busy} value={invoiceNo} onChange={event=>setInvoiceNo(event.target.value)}/></label>}
 {lines.map(line=>{const qty=quantities[line.id]||0;return Number(batch.received_qty)>0&&<label key={line.id}>{line.itemName} · {number(qty)} {line.unit}<select aria-label={'موجودی کارتن '+line.itemName} required disabled={busy} value={materials[line.id]||''} onChange={e=>setMaterials({...materials,[line.id]:e.target.value})}><option value="">انتخاب موجودی انبار قوام‌زاده</option>{data.items.filter(i=>line.catalogItemId?i.catalogItemId===line.catalogItemId:line.itemCode?i.catalogCode===line.itemCode:i.itemName===line.itemName).map(i=><option key={i.id} value={i.id} disabled={i.currentQty<qty}>{i.warehouseName} · {i.itemName} · لات {i.lotNumber} · {number(i.currentQty)} {i.unit}</option>)}</select></label>;})}
 {!lines.length&&<p className="notice warning">BOM این بچ قلم کارتن ندارد؛ پیش از تکمیل، مرجع محصول را بررسی کنید.</p>}{planError&&<p role="alert" className="notice error">{planError}</p>}</>}
 </div><button className="primary" type="submit" disabled={busy||!batch||Boolean(planError)||Boolean(batch?.received_at&&!lines.length)}>{busy?'در حال ثبت…':batch?.received_at?'تکمیل کارتن و ورود محصول نهایی':'ثبت دریافت شمارش‌شده از دانش'}</button></DraftForm>}
 <div className="table-wrap"><table className="mobile-card-table"><thead><tr><th>بچ / محصول</th><th>لات</th><th>اعلام / دریافت</th><th>مرحله</th></tr></thead><tbody>{data.batches.map(b=><tr key={b.packaging_batch_id}><td data-label="بچ / محصول">{b.batchNo} · {b.productName}</td><td data-label="لات">{b.finalLot}</td><td data-label="اعلام / دریافت">{number(b.declared_qty)} / {b.received_qty===null?'نامشخص':number(b.received_qty)}</td><td data-label="مرحله">{b.completed_at?'وارد محصول نهایی':b.received_at?'دریافت شد؛ منتظر تکمیل کارتن':'آماده دریافت قوام‌زاده'}</td></tr>)}</tbody></table></div>
 </section>;
}
