"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {PurchaseCatalogPicker} from '../PurchaseCatalogPicker';
import {JalaliDatePicker,formatNumber,toJalaliString} from './WorkspaceShared';
import {purchaseQuantity} from '../../lib/purchase-form.mjs';

type Catalog={id:string;code:string;name:string;baseUnit:string};
type Goods={id:string;requesterName:string;itemName:string;unit:string;quantity:number;delivered:number;revision:number;catalogItemId:string;notes:string;purchaseId?:string;purchaseStatus?:string;purchaseNo?:string};
type Stock={id:string;warehouseId:string;catalogItemId:string;itemName:string;unit:string;lotNumber:string;currentQty:number;outboundAvailability?:{maxOutboundQty:number|null};outboundLot?:{blocked:boolean;reason:string}};
type Warehouse={id:string;name:string;code:string;isActive:number};
type Inventory={items:Stock[];warehouses:Warehouse[]};
type History={deliveries:{id:string;date:string;warehouse:string;actor:string;quantity:number;unit:string;lot:string}[];purchases:{number:string;status:string;quantity:number;rejectionReason?:string}[]};
const names:Record<string,string>={pending:'منتظر تأیید خرید',under_review:'در حال بررسی خرید',approved:'خرید تأیید شده',rejected:'خرید رد شده',cancelled:'خرید لغو شده',purchasing:'در حال خرید',awaiting_confirmation:'منتظر تأیید خرید',purchased:'منتظر دریافت انبار',partially_received:'بخشی به انبار رسید',received:'خرید به انبار رسید'};
async function json(url:string,init?:RequestInit){
 const response=await fetch(url,{cache:'no-store',...init});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'عملیات انجام نشد.');
 return data;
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
   setCatalog(null);setName('');setUnit('');setQuantity('');setNotes('');setSerial(n=>n+1);setMessage('درخواست برای مسئول انبار ثبت شد.');onSaved();
  }catch(error){setMessage(errorText(error));}finally{lock.current=false;setBusy(false);}
 }
 return <form className="panel" onSubmit={submit}><h3>ثبت درخواست کالا</h3><fieldset disabled={busy} className="form-grid">
  <PurchaseCatalogPicker key={serial} forGoods freeName={{value:name,onChange:value=>{setName(value);if(catalog)setUnit('');setCatalog(null);}}} onSelect={item=>{setCatalog(item);setName(item.name);setUnit(item.baseUnit);}}/>
  {catalog&&<small>کد کالا <bdi>{catalog.code}</bdi></small>}
  <label>واحد<input required maxLength={60} readOnly={Boolean(catalog)} value={unit} onChange={event=>setUnit(event.target.value)}/></label>
  <label>مقدار درخواست<input required inputMode="decimal" value={quantity} onChange={event=>setQuantity(event.target.value)}/></label>
  <label>توضیح اختیاری<textarea maxLength={1500} value={notes} onChange={event=>setNotes(event.target.value)}/></label>
  <button className="primary" type="submit">{busy?'در حال ثبت…':'ارسال به مسئول انبار'}</button>
 </fieldset>{message&&<p role="status">{message}</p>}</form>;
}
function RequestDetails({row,keeper,canPurchase,onSaved}:{row:Goods;keeper:boolean;canPurchase:boolean;onSaved:()=>void}){
 const [history,setHistory]=useState<History|null>(null),[stock,setStock]=useState<Inventory|null>(null),[stockError,setStockError]=useState(''),[error,setError]=useState('');
 const [warehouse,setWarehouse]=useState(''),[itemId,setItemId]=useState(''),[qty,setQty]=useState(''),[confirmed,setConfirmed]=useState(false),[short,setShort]=useState(false);
 const [date,setDate]=useState(()=>toJalaliString(new Date())),[catalog,setCatalog]=useState<Catalog|null>(null),[busy,setBusy]=useState(false);
 const key=useRequestKey(),lock=useRef(false),remaining=Number((row.quantity-row.delivered).toFixed(3));
 useEffect(()=>{
  const controller=new AbortController(),init={signal:controller.signal};
  void json('/api/goods-requests?id='+encodeURIComponent(row.id),init).then(setHistory).catch(error=>{if(!controller.signal.aborted)setError(errorText(error));});
  if(keeper&&remaining>0)void json('/api/warehouses?section=out',init).then(data=>{
   const permissions=data.permissions;
   const ids=new Set<string>([...permissions.recordWarehouseIds,...permissions.packingMovementWarehouseIds,...permissions.assemblyMovementWarehouseIds]);
   const warehouses:Warehouse[]=data.warehouses.filter((w:Warehouse)=>w.isActive&&!['WH-INJECTION','WH-CLEAN'].includes(w.code)&&ids.has(w.id));
   setStock({items:data.items,warehouses});
  }).catch(error=>{if(!controller.signal.aborted)setStockError(errorText(error));});
  return ()=>controller.abort();
 },[row.id,row.revision,keeper,remaining]);
 const chosenCatalog=row.catalogItemId||catalog?.id;
 const items=stock?.items.filter(item=>item.warehouseId===warehouse&&item.unit===row.unit&&item.catalogItemId===chosenCatalog&&item.currentQty>0)||[];
 const selected=items.find(item=>item.id===itemId);
 const canBuy=canPurchase&&(!row.purchaseId||['rejected','cancelled','received'].includes(row.purchaseStatus||''));
 async function record(event:FormEvent,action:'deliver'|'buy'){
  event.preventDefault();if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const common={goodsRequestId:row.id,goodsRevision:row.revision};
   if(action==='deliver'){
    if(!selected)throw Error('ردیف موجودی را انتخاب کنید.');
    await post('/api/warehouses',{...common,action:'record-movement',movementType:'out',warehouseId:warehouse,itemId:selected.id,
     quantity:qty,unit:row.unit,movementDate:date,confirmCatalogId:!row.catalogItemId&&confirmed?selected.catalogItemId:''},key({common,itemId,qty,date}));
   }else{
    const body={...common,action:'create',confirmShortage:short,notes:row.notes,items:[{catalogItemId:row.catalogItemId,itemName:row.itemName,unit:row.unit,quantity:remaining,warehouseId:warehouse}]};
    await post('/api/purchase-requests',body,key(body));
   }
   onSaved();
  }catch(cause){setError(errorText(cause));}finally{lock.current=false;setBusy(false);}
 }
 return <section className="panel" aria-label="جزئیات درخواست کالا">
  {row.notes&&<p>{row.notes}</p>}
  {history?.deliveries.map(d=><p key={d.id}>تحویل {formatNumber(d.quantity)} {d.unit} · {d.warehouse} · {d.actor} · {d.date}{d.lot&&<> · Lot <bdi>{d.lot}</bdi></>}</p>)}
  {history?.purchases.map(p=><p key={p.number}>خرید <bdi>{p.number}</bdi> · {formatNumber(p.quantity)} {row.unit} · {names[p.status]||p.status}{p.rejectionReason&&' · دلیل رد: '+p.rejectionReason}</p>)}
  {keeper&&remaining>0&&<fieldset disabled={busy}>
   {stockError&&<p role="alert">{stockError}</p>}
   <label>انبار تحویل یا مقصد خرید<select value={warehouse} onChange={e=>{setWarehouse(e.target.value);setItemId('');setConfirmed(false);setShort(false);}}>
    <option value="">انتخاب انبار</option>{stock?.warehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
   {warehouse&&<><form onSubmit={e=>void record(e,'deliver')}><h4>تحویل از موجودی</h4>
    {!row.catalogItemId&&<><PurchaseCatalogPicker forGoods onSelect={item=>{setCatalog(item);setConfirmed(false);setItemId('');}}/>
     {catalog&&<label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>کالای {catalog.code} · {catalog.name} با شرح درخواست و واحد آن تطبیق دارد.</label>}</>}
    <label>ردیف موجودی و Lot<select value={itemId} onChange={e=>setItemId(e.target.value)}><option value="">انتخاب ردیف موجودی</option>{items.map(i=><option key={i.id} value={i.id} disabled={i.outboundLot?.blocked}>{i.itemName} · {i.lotNumber||'بدون Lot'} · موجودی {formatNumber(i.currentQty)} {i.unit}{i.outboundLot?.blocked?' · '+i.outboundLot.reason:''}</option>)}</select></label>
    <label>مقدار تحویل واقعی<input required inputMode="decimal" value={qty} onChange={e=>setQty(e.target.value)}/></label>
    <JalaliDatePicker label="تاریخ تحویل" name="movementDate" value={date} onChange={setDate} required/>
    <button className="primary" disabled={!selected||selected.outboundLot?.blocked||(!row.catalogItemId&&!confirmed)||!Number.isFinite(purchaseQuantity(qty))||purchaseQuantity(qty)>remaining}>ثبت تحویل و خروج از انبار</button>
   </form>{canBuy&&<form onSubmit={e=>void record(e,'buy')}><h4>خرید ماندهٔ درخواست</h4>
    <label><input type="checkbox" required checked={short} onChange={e=>setShort(e.target.checked)}/>موجودی قابل‌تحویل را بررسی و تحویل‌های انجام‌شده را ثبت کردم.</label>
    <button className="secondary" disabled={!short}>ثبت درخواست خرید برای {formatNumber(remaining)} {row.unit}</button>
   </form>}</>}
  </fieldset>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
export default function GoodsRequestsView({canPurchase}:{canPurchase:boolean}){
 const [rows,setRows]=useState<Goods[]>([]),[more,setMore]=useState(false),[keeper,setKeeper]=useState(false),[selected,setSelected]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(true);
 const generation=useRef(0);
 const load=useCallback(async(offset=0)=>{
  const id=++generation.current;setError('');setBusy(true);
  try{
   const data=await json('/api/goods-requests?offset='+offset);if(id!==generation.current)return;
   setRows(old=>offset?[...new Map([...old,...data.rows as Goods[]].map(row=>[row.id,row])).values()]:data.rows);
   setKeeper(data.keeper);setMore(data.hasMore);
  }catch(cause){if(id===generation.current)setError(errorText(cause));}finally{if(id===generation.current)setBusy(false);}
 },[]);
 useEffect(()=>{void load();},[load]);
 return <section><h2>درخواست کالا</h2><NewGoods onSaved={()=>void load()}/><article className="panel">
  <h3>{keeper?'کارتابل درخواست‌های کالا':'درخواست‌های من'}</h3>
  <button type="button" className="secondary" disabled={busy} onClick={()=>void load()}>تازه‌سازی</button>
  {error&&<p role="alert">{error}</p>}{busy&&<p role="status">در حال دریافت…</p>}{!busy&&!error&&!rows.length&&<p>درخواستی ثبت نشده است.</p>}
  {rows.map(row=><div key={row.id}><button type="button" className="secondary" aria-expanded={selected===row.id} onClick={()=>setSelected(selected===row.id?'':row.id)}>
   {row.itemName} · {formatNumber(row.delivered)} از {formatNumber(row.quantity)} {row.unit} · {row.delivered===row.quantity?'تحویل کامل':names[row.purchaseStatus||'']||'در انتظار انبار'}{keeper?' · '+row.requesterName:''}
  </button>{selected===row.id&&<RequestDetails key={row.id+':'+row.revision} row={row} keeper={keeper} canPurchase={canPurchase} onSaved={()=>void load()}/>}</div>)}
  {more&&<button className="secondary" disabled={busy} onClick={()=>void load(rows.length)}>نمایش بیشتر</button>}
 </article></section>;
}
