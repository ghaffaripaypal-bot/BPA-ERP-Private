"use client";
import {useCallback,useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {PurchaseCatalogPicker} from '../PurchaseCatalogPicker';
import {JalaliDatePicker,formatNumber,toJalaliString} from './WorkspaceShared';
import {purchaseQuantity} from '../../lib/purchase-form.mjs';
import {requiredOutboundStock} from '../../lib/outbound-stock-quantity.mjs';
import {formatNotificationDateTime} from '../../lib/notification-time.mjs';
import './goods-requests.css';

type Catalog={id:string;code:string;name:string;baseUnit:string};
type Goods={id:string;requesterName:string;itemName:string;unit:string;quantity:number;delivered:number;revision:number;catalogItemId:string;notes:string;createdAt?:string;approvalStatus?:'legacy'|'pending'|'approved'|'rejected';decidedName?:string;decidedAt?:string;decisionReason?:string;purchaseId?:string;purchaseStatus?:string;purchaseAction?:'buy'|'deliver'|'open'|'complete';purchaseNo?:string};
type Stock={id:string;warehouseId:string;catalogItemId:string;itemName:string;unit:string;lotNumber:string;currentQty:number;outboundAvailability?:{status:'known'|'unknown';maxOutboundQty:number|null;reason?:string};outboundLot?:{blocked:boolean;reason:string}};
type Warehouse={id:string;name:string;code:string;isActive:number};
type Inventory={items:Stock[];warehouses:Warehouse[]};
type History={row:Goods;deliveries:{id:string;date:string;warehouse:string;actor:string;quantity:number;unit:string;lot:string}[];purchases:{number:string;status:string;quantity:number;rejectionReason?:string}[]};
const names:Record<string,string>={pending:'منتظر تأیید خرید',under_review:'در حال بررسی خرید',approved:'خرید تأیید شده',rejected:'خرید رد شده',cancelled:'خرید لغو شده',purchasing:'در حال خرید',awaiting_confirmation:'منتظر تأیید خرید',purchased:'منتظر دریافت انبار',partially_received:'بخشی به انبار رسید',received:'خرید به انبار رسید'};
async function json(url:string,init?:RequestInit){
 const response=await fetch(url,{cache:'no-store',...init});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'عملیات انجام نشد.');
 return data;
}
function statusLabel(row:Goods){
 if(row.approvalStatus==='pending')return 'در انتظار تأیید مدیر کارخانه';
 if(row.approvalStatus==='rejected')return 'رد شده توسط مدیر کارخانه';
 if(row.delivered===row.quantity)return 'تحویل کامل';
 return names[row.purchaseStatus||'']||'در انتظار انبار';
}
function freeStock(item:Stock){
 const availability=item.outboundAvailability;
 return availability?.status==='known' && typeof availability.maxOutboundQty==='number' && Number.isFinite(availability.maxOutboundQty)
  ? Math.max(0,Math.min(item.currentQty,availability.maxOutboundQty)) : null;
}
function errorText(cause:unknown){return cause instanceof Error?cause.message:'ارتباط با سامانه برقرار نشد.';}
function post(url:string,payload:object,key:string){
 return json(url,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)});
}
function useRequestKey(){
 const held=useRef({payload:'',key:''});
 return (body:object)=>{
  const serialized=JSON.stringify(body);
  if(held.current.payload!==serialized)held.current={payload:serialized,key:crypto.randomUUID()};
  return held.current.key;
 };
}
function NewGoods({onSaved}:{onSaved:()=>void}){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[name,setName]=useState(''),[unit,setUnit]=useState(''),[quantity,setQuantity]=useState(''),[notes,setNotes]=useState('');
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[serial,setSerial]=useState(0);
 const key=useRequestKey(),lock=useRef(false);
 async function submit(event:FormEvent){
  event.preventDefault();
  if(lock.current)return;
  lock.current=true;setBusy(true);setMessage('');
  try{
   const body={itemName:name.trim(),unit:unit.trim(),catalogItemId:catalog?.id||'',quantity,notes:notes.trim()};
   await post('/api/goods-requests',body,key({serial,body}));
   setCatalog(null);setName('');setUnit('');setQuantity('');setNotes('');setSerial(n=>n+1);setMessage('درخواست کالا ثبت شد.');onSaved();
  }catch(error){setMessage(errorText(error));}finally{lock.current=false;setBusy(false);}
 }
 return <form className="panel goods-new" onSubmit={submit}><h3>ثبت درخواست کالا</h3><fieldset disabled={busy} className="goods-entry-grid">
  <PurchaseCatalogPicker key={serial} forGoods freeName={{value:name,onChange:value=>{setName(value);if(catalog)setUnit('');setCatalog(null);}}} onSelect={item=>{setCatalog(item);setName(item.name);setUnit(item.baseUnit);}}/>

  <label>واحد<input required maxLength={60} readOnly={Boolean(catalog)} value={unit} onChange={event=>setUnit(event.target.value)}/></label>
  <label>مقدار درخواست<input required inputMode="decimal" value={quantity} onChange={event=>setQuantity(event.target.value)}/></label>
  <label className="goods-span">توضیح اختیاری<textarea maxLength={1500} value={notes} onChange={event=>setNotes(event.target.value)}/></label>
  <div className="goods-form-footer">{catalog&&<small>کالای انتخاب‌شده: <bdi>{catalog.code}</bdi></small>}<button className="primary" type="submit">{busy?'در حال ثبت…':'ثبت درخواست کالا'}</button></div>
 </fieldset>{message&&<p role="status">{message}</p>}</form>;
}
function RequestDetails({row:listedRow,keeper,reviewer,canPurchase,onSaved}:{row:Goods;keeper:boolean;reviewer:boolean;canPurchase:boolean;onSaved:()=>void}){
 const [history,setHistory]=useState<History|null>(null),[stock,setStock]=useState<Inventory|null>(null),[stockError,setStockError]=useState(''),[error,setError]=useState('');
 const [warehouse,setWarehouse]=useState(''),[itemId,setItemId]=useState(''),[qty,setQty]=useState(''),[confirmed,setConfirmed]=useState(false),[short,setShort]=useState(false);
 const [date,setDate]=useState(()=>toJalaliString(new Date())),[catalog,setCatalog]=useState<Catalog|null>(null),[busy,setBusy]=useState(false);
 const [reason,setReason]=useState(''),[rejecting,setRejecting]=useState(false);
 const quantityHelp=useId(),quantityError=useId(),rejectPanel=useId();
 const row=history?.row&&history.row.id===listedRow.id&&history.row.revision>=listedRow.revision?history.row:listedRow;
 const canFulfil=keeper&&(!row.approvalStatus||['legacy','approved'].includes(row.approvalStatus));
 const key=useRequestKey(),lock=useRef(false),remaining=Number((row.quantity-row.delivered).toFixed(3));
 useEffect(()=>{
  const controller=new AbortController(),init={signal:controller.signal};
  void json('/api/goods-requests?id='+encodeURIComponent(row.id),init).then(setHistory).catch(error=>{if(!controller.signal.aborted)setError(errorText(error));});
  if(canFulfil&&remaining>0)void json('/api/warehouses?section=out',init).then(data=>{
   const permissions=data.permissions;
   const ids=new Set<string>([...permissions.recordWarehouseIds,...permissions.packingMovementWarehouseIds,...permissions.assemblyMovementWarehouseIds]);
   const warehouses:Warehouse[]=data.warehouses.filter((w:Warehouse)=>w.isActive&&!['WH-INJECTION','WH-CLEAN'].includes(w.code)&&ids.has(w.id));
   setStock({items:data.items,warehouses});
  }).catch(error=>{if(!controller.signal.aborted)setStockError(errorText(error));});
  return ()=>controller.abort();
 },[row.id,row.revision,canFulfil,remaining]);
 const chosenCatalog=row.catalogItemId||catalog?.id;
 const items=stock?.items.filter(item=>item.warehouseId===warehouse&&item.unit===row.unit&&item.catalogItemId===chosenCatalog&&item.currentQty>0)||[];
 const selected=items.find(item=>item.id===itemId);
 const available=selected?freeStock(selected):null;
 const limit=selected?Math.min(remaining,available??selected.currentQty):0;
 const entered=purchaseQuantity(qty);
 const required=requiredOutboundStock(qty,entered);
 const quantityIssue=!qty.trim()?'':!Number.isFinite(entered)?'مقدار مثبت وارد کنید.':
  selected&&required>limit?`حداکثر مقدار قابل ثبت ${formatNumber(limit)} ${row.unit} است.`:'';
 const canDeliver=Boolean(selected&&!selected.outboundLot?.blocked&&(row.catalogItemId||confirmed)&&Number.isFinite(entered)&&required<=limit);
 const canBuy=canPurchase&&Boolean(history?.row)&&(row.purchaseAction==='buy'||(!row.purchaseAction&&!row.purchaseId));
 async function record(event:FormEvent,action:'deliver'|'buy'){
  event.preventDefault();if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const common={goodsRequestId:row.id,goodsRevision:row.revision};
   if(action==='deliver'){
    if(!selected||!canDeliver)throw Error(quantityIssue||'ردیف و مقدار قابل تحویل را بررسی کنید.');
    await post('/api/warehouses',{...common,action:'record-movement',movementType:'out',warehouseId:warehouse,itemId:selected.id,
     quantity:qty,unit:row.unit,movementDate:date,confirmCatalogId:!row.catalogItemId&&confirmed?selected.catalogItemId:''},key({common,itemId,qty,date}));
   }else{
    if(!canBuy)throw Error('وضعیت خرید تغییر کرده است. درخواست را تازه‌سازی کنید.');
    const body={...common,action:'create',confirmShortage:short,notes:row.notes,items:[{catalogItemId:row.catalogItemId,itemName:row.itemName,unit:row.unit,quantity:remaining,warehouseId:warehouse}]};
    await post('/api/purchase-requests',body,key(body));
   }
   onSaved();
  }catch(cause){setError(errorText(cause));}finally{lock.current=false;setBusy(false);}
 }
 async function decide(action:'approve'|'reject'){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const body={action,id:row.id,revision:row.revision,...(action==='reject'?{reason:reason.trim()}:{})};
   await post('/api/goods-requests',body,key(body));onSaved();
  }catch(cause){setError(errorText(cause));}finally{lock.current=false;setBusy(false);}
 }
 return <section className="goods-detail" aria-label="جزئیات درخواست کالا">
  <dl className="goods-facts">
   <div><dt>درخواست‌کننده</dt><dd>{row.requesterName}</dd></div>
   <div><dt>مقدار درخواستی</dt><dd>{formatNumber(row.quantity)} {row.unit}</dd></div>
   <div><dt>تحویل‌شده</dt><dd>{formatNumber(row.delivered)} {row.unit}</dd></div>
   <div><dt>ماندهٔ درخواست</dt><dd>{formatNumber(remaining)} {row.unit}</dd></div>
  </dl>
  {row.notes&&<div className="goods-note"><span>توضیح درخواست</span><p>{row.notes}</p></div>}
  {row.decidedName&&<p>{row.approvalStatus==='rejected'?'رد توسط':'تأیید توسط'} {row.decidedName}{row.decisionReason&&' · '+row.decisionReason}</p>}
  {reviewer&&row.approvalStatus==='pending'&&<fieldset className="goods-decision" disabled={busy}>
   <legend>تصمیم مدیر کارخانه</legend>
   <div className="goods-actions">
    <button type="button" className="primary" onClick={()=>void decide('approve')}>تأیید و ارجاع به انبار</button>
    <button type="button" className="secondary goods-reject-trigger" aria-expanded={rejecting} aria-controls={rejectPanel} onClick={()=>setRejecting(!rejecting)}>{rejecting?'انصراف از رد':'رد با ذکر علت'}</button>
   </div>
   <div id={rejectPanel} hidden={!rejecting}>
    <label>علت رد درخواست<textarea maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)}/></label>
    <button type="button" className="secondary goods-reject-trigger" disabled={!reason.trim()} onClick={()=>void decide('reject')}>رد درخواست</button>
   </div>
  </fieldset>}
  {history?.deliveries.map(d=><p key={d.id}>تحویل {formatNumber(d.quantity)} {d.unit} · {d.warehouse} · {d.actor} · {d.date}{d.lot&&<> · Lot <bdi>{d.lot}</bdi></>}</p>)}
  {history?.purchases.map(p=><p key={p.number}>خرید <bdi>{p.number}</bdi> · {formatNumber(p.quantity)} {row.unit} · {names[p.status]||p.status}{p.rejectionReason&&' · دلیل رد: '+p.rejectionReason}</p>)}
  {canFulfil&&remaining>0&&<fieldset className="goods-fulfil" disabled={busy}><legend>اقدام انبار</legend>
   {row.purchaseAction==='deliver'&&<p>خرید قبلی به انبار رسیده است. برای ثبت تحویل به درخواست‌کننده، انبار و ردیف موجودی را انتخاب کنید.</p>}
   {row.purchaseStatus==='partially_received'&&<p>خرید قبلی هنوز باز است. می‌توانید مقدار دریافت‌شده را از موجودی به درخواست‌کننده تحویل دهید.</p>}
   {stockError&&<p role="alert">{stockError}</p>}
   <label>انبار تحویل یا مقصد خرید<select value={warehouse} onChange={e=>{setWarehouse(e.target.value);setItemId('');setConfirmed(false);setShort(false);}}>
    <option value="">انتخاب انبار</option>{stock?.warehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
   {warehouse&&<><form onSubmit={e=>void record(e,'deliver')}><h4>تحویل از موجودی</h4>
    {!row.catalogItemId&&<><PurchaseCatalogPicker forGoods onSelect={item=>{setCatalog(item);setConfirmed(false);setItemId('');}}/>
     {catalog&&<label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>کالای {catalog.code} · {catalog.name} با شرح درخواست و واحد آن تطبیق دارد.</label>}</>}
    <label>ردیف موجودی و Lot<select value={itemId} onChange={e=>setItemId(e.target.value)}>
     <option value="">انتخاب ردیف موجودی</option>
     {items.map(item=><option key={item.id} value={item.id} disabled={item.outboundLot?.blocked}>
      {item.itemName} · {item.lotNumber||'بدون Lot'} · موجودی {formatNumber(item.currentQty)} {item.unit}{item.outboundLot?.blocked?' · '+item.outboundLot.reason:''}
     </option>)}
    </select></label>
    <label>مقدار تحویل واقعی<input required inputMode="decimal" value={qty} onChange={e=>setQty(e.target.value)}
     aria-invalid={Boolean(quantityIssue)} aria-describedby={quantityIssue?quantityHelp+' '+quantityError:quantityHelp}/></label>
    <p id={quantityHelp} className="goods-stock-help" aria-live="polite">
     {selected?<>
      <span>موجودی این Lot: {formatNumber(selected.currentQty)} {row.unit}</span>
      {available===null?<span>موجودی آزاد پس از رزرو نامشخص است؛ هنگام ثبت بررسی می‌شود.</span>:
       <span>قابل خروج پس از رزرو: {formatNumber(available)} {row.unit}</span>}
      <span>{available===null?'سقف بر اساس موجودی فیزیکی و ماندهٔ درخواست':'سقف تحویل این درخواست'}: {formatNumber(limit)} {row.unit}</span>
     </>:'برای دیدن سقف تحویل، ردیف موجودی را انتخاب کنید.'}
    </p>
    {quantityIssue&&<p id={quantityError} className="goods-error" aria-live="polite">{quantityIssue}</p>}
    <JalaliDatePicker label="تاریخ تحویل" name="movementDate" value={date} onChange={setDate} required/>
    <button className="primary" disabled={!canDeliver}>ثبت تحویل و خروج از انبار</button>
   </form>{canBuy&&<form onSubmit={e=>void record(e,'buy')}><h4>خرید ماندهٔ درخواست</h4>
    <label><input type="checkbox" required checked={short} onChange={e=>setShort(e.target.checked)}/>موجودی قابل‌تحویل را بررسی و تحویل‌های انجام‌شده را ثبت کردم.</label>
    <button className="secondary" disabled={!short}>ثبت درخواست خرید برای {formatNumber(remaining)} {row.unit}</button>
   </form>}</>}
  </fieldset>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
export default function GoodsRequestsView({canPurchase,focus}:{canPurchase:boolean;focus?:{id:string;token:number}}){
 const [rows,setRows]=useState<Goods[]>([]),[more,setMore]=useState(false),[keeper,setKeeper]=useState(false),[reviewer,setReviewer]=useState(false),[selected,setSelected]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(true);
 const [focusedRow,setFocusedRow]=useState<Goods|null>(null),[focusError,setFocusError]=useState('');
 const generation=useRef(0);
 useEffect(()=>{setSelected(focus?.id||'');setFocusedRow(null);setFocusError('');},[focus]);

 const load=useCallback(async(offset=0)=>{
  const id=++generation.current;setError('');setBusy(true);
  try{
   const data=await json('/api/goods-requests?offset='+offset);if(id!==generation.current)return;
   setRows(old=>offset?[...new Map([...old,...data.rows as Goods[]].map(row=>[row.id,row])).values()]:data.rows);
   setKeeper(data.keeper);setReviewer(Boolean(data.reviewer));setMore(data.hasMore);
   if(!offset&&focus?.id){
    setFocusError('');
    if(data.rows.some((row:Goods)=>row.id===focus.id))setFocusedRow(null);
    else try{
     const detail=await json('/api/goods-requests?id='+encodeURIComponent(focus.id));
     if(id===generation.current)setFocusedRow(detail.row.id===focus.id?detail.row:null);
    }catch(cause){if(id===generation.current){setFocusedRow(null);setFocusError(errorText(cause));}}
   }
  }catch(cause){if(id===generation.current)setError(errorText(cause));}finally{if(id===generation.current)setBusy(false);}
 },[focus]);
 useEffect(()=>{void load();},[load]);
 const shown=focusedRow&&!rows.some(row=>row.id===focusedRow.id)?[focusedRow,...rows]:rows;
 const inbox=<article className="panel goods-inbox" key="inbox">
  <header className="goods-inbox-head">
   <h3>{reviewer?'درخواست‌های کالا برای تأیید مدیر کارخانه':keeper?'کارتابل درخواست‌های کالا':'درخواست‌های من'}</h3>
   <button type="button" className="secondary" disabled={busy} onClick={()=>void load()}>تازه‌سازی</button>
  </header>
  {error&&<p role="alert">{error}</p>}{busy&&<p role="status">در حال دریافت…</p>}{!busy&&!error&&!shown.length&&<p>درخواستی ثبت نشده است.</p>}
  {focusError&&<p role="alert">{focusError}</p>}
  <div className="goods-list">{shown.map(row=>{
   const expanded=selected===row.id;
   return <div key={row.id} className="goods-row">
    <button data-workbench-record={row.id} type="button" className="goods-row-toggle" aria-expanded={expanded} onClick={()=>setSelected(expanded?'':row.id)}>
     <span className="goods-row-info"><strong>{row.itemName}</strong>
      <span className="goods-meta">{(keeper||reviewer)&&row.requesterName+' · '}{formatNumber(row.quantity)} {row.unit}
       {row.createdAt&&' · '+formatNotificationDateTime(row.createdAt)}</span>
     </span>
     <span className="goods-status" data-status={row.approvalStatus}>{statusLabel(row)}</span>
     <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m3 6 5 5 5-5"/></svg>
    </button>
    {expanded&&<RequestDetails key={row.id+':'+row.revision+':'+row.approvalStatus+':'+row.purchaseStatus+':'+row.purchaseAction} row={row} keeper={keeper} reviewer={reviewer} canPurchase={canPurchase} onSaved={()=>void load()}/>}
   </div>;
  })}</div>
  {more&&<button className="secondary" disabled={busy} onClick={()=>void load(rows.length)}>نمایش بیشتر</button>}
 </article>;
 const form=<NewGoods key="form" onSaved={()=>void load()}/>;
 return <section className="goods-workspace"><h2>درخواست کالا</h2>{reviewer||keeper?[inbox,form]:[form,inbox]}</section>;
}
