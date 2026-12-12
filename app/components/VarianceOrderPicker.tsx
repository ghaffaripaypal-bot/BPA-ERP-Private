"use client";
import {useEffect,useId,useRef,useState} from 'react';
import {tableSearchText} from '../lib/ui-feedback.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import './variance-order-picker.css';
type Order={id:string;orderCode:string;productName:string;workDate:string;acceptedQty?:number;packedQty?:number};
export function VarianceOrderPicker({orders,value,outputOnly,onSelect}:{orders:Order[];value:string;outputOnly:boolean;onSelect:(id:string)=>void}){
 const id=useId(),[query,setQuery]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(-1);
 const [matches,setMatches]=useState(orders),[nextCursor,setNextCursor]=useState<string|null>(null),[loading,setLoading]=useState(false),[paging,setPaging]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const generation=useRef(0),controller=useRef<AbortController|null>(null);
 const input=useRef<HTMLInputElement>(null),moreButton=useRef<HTMLButtonElement>(null);
 const selected=orders.find(o=>o.id===value);
 const label=(o:Order)=>`${o.orderCode} · ${o.productName} · ${displayDigits(o.workDate)} · قابل قبول ${Number(o.acceptedQty||0).toLocaleString('fa-IR')} · بسته‌بندی ${Number(o.packedQty||0).toLocaleString('fa-IR')}`;
 const terms=tableSearchText(query).split(/\s+/).filter(Boolean);
 const filtered=matches.filter(o=>(!outputOnly||Number(o.acceptedQty)>0||Number(o.packedQty)>0)&&terms.every(term=>tableSearchText(`${o.orderCode} ${o.productName} ${o.workDate}`).includes(term)));
 const pageUrl=(cursor='')=>'/api/consumption-variance?'+new URLSearchParams({ordersOnly:'1',outputOnly:outputOnly?'1':'0',q:query,...(cursor?{cursor}:{})});
 useEffect(()=>{setMatches(orders);},[orders]);
 useEffect(()=>{
  if(!open)return;
  const abort=new AbortController(),sequence=++generation.current;controller.current=abort;setNextCursor(null);setLoading(true);setPaging(false);setError('');
  const timer=setTimeout(()=>{void (async()=>{try{
   const response=await fetch(pageUrl(),{cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(15000)])}),data=await response.json();
   if(!response.ok||!Array.isArray(data.orders))throw Error(data.error||'دریافت دستورهای تولید انجام نشد.');
   if(!abort.signal.aborted&&sequence===generation.current){setMatches(data.orders);setNextCursor(data.nextCursor||null);setActive(-1);}
  }catch(e){if(!abort.signal.aborted&&sequence===generation.current)setError(e instanceof Error?e.message:'دریافت دستورها انجام نشد.');}
  finally{if(!abort.signal.aborted&&sequence===generation.current)setLoading(false);}})();},150);
  return()=>{clearTimeout(timer);abort.abort();};
 },[open,query,outputOnly,retry]);
 useEffect(()=>{if(open&&active>=0)document.getElementById(`${id}-${active}`)?.scrollIntoView({block:'nearest'});},[id,active,open]);
 const more=async()=>{
  if(!nextCursor||loading||paging||!controller.current)return;
  const sequence=generation.current,abort=controller.current;setPaging(true);setError('');
  try{const response=await fetch(pageUrl(nextCursor),{cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(15000)])}),data=await response.json();
   if(!response.ok||!Array.isArray(data.orders))throw Error(data.error||'دریافت صفحهٔ بعد انجام نشد.');
   if(!abort.signal.aborted&&sequence===generation.current){if(!data.nextCursor&&document.activeElement===moreButton.current)input.current?.focus();setMatches(current=>[...current,...data.orders.filter((order:Order)=>!current.some(o=>o.id===order.id))]);setNextCursor(data.nextCursor||null);}
  }catch(e){if(!abort.signal.aborted&&sequence===generation.current)setError(e instanceof Error?e.message:'دریافت صفحهٔ بعد انجام نشد.');}
  finally{if(!abort.signal.aborted&&sequence===generation.current)setPaging(false);}
 };
 const show=()=>{if(!open){setOpen(true);setQuery('');setActive(-1);}};
 const choose=(order:Order)=>{onSelect(order.id);setOpen(false);setQuery('');setActive(-1);};
 return <div className="variance-order-picker no-print" role="presentation" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();input.current?.focus();setOpen(false);setQuery('');setActive(-1);}}}><label htmlFor={id}>دستور تولید</label>
  <input ref={input} id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={id+'-list'} aria-activedescendant={open&&active>=0?`${id}-${active}`:undefined}
   value={open?query:selected?label(selected):''} placeholder="جستجوی کد، محصول یا تاریخ" autoComplete="off"
   onFocus={show} onClick={show}
   onChange={e=>{setQuery(e.target.value);setOpen(true);setActive(-1);}}
   onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(n=>Math.max(0,Math.min(filtered.length-1,n+(e.key==='ArrowDown'?1:-1))));}else if(e.key==='Enter'&&open&&filtered[active]){e.preventDefault();choose(filtered[active]);}}}/>
  {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- option activation is handled by keyboard navigation on the owning combobox input */}
  {open&&<div className="variance-order-dropdown"><ul id={id+'-list'} role="listbox" tabIndex={-1} aria-label="دستورهای تولید" aria-busy={loading}>{filtered.map((order,i)=><li key={order.id} id={`${id}-${i}`} role="option" aria-selected={order.id===value} className={i===active?'active':''}
   onMouseDown={e=>e.preventDefault()} onClick={()=>choose(order)}>{label(order)}{!(Number(order.acceptedQty)>0||Number(order.packedQty)>0)&&<span className="variance-no-output-badge">بدون خروجی</span>}</li>)}
   {!filtered.length && !loading && !error && (
    <li role="status">
     {terms.length
      ? 'دستوری با این جستجو وجود ندارد.'
      : outputOnly && orders.length
       ? 'هیچ دستوری با خروجی قابل قبول یا بسته‌بندی در فهرست نیست.'
       : 'هیچ دستور تولیدی در فهرست نیست.'}
    </li>
   )}
  </ul>
   {(loading||nextCursor||error)&&<footer>{loading&&<p role="status">در حال جستجوی دستورها…</p>}{error&&<p role="alert">{error} <button type="button" onMouseDown={e=>e.preventDefault()} onClick={()=>{input.current?.focus();setRetry(n=>n+1);}}>تلاش دوباره</button></p>}{nextCursor&&<button ref={moreButton} type="button" aria-disabled={loading||paging} onMouseDown={e=>e.preventDefault()} onClick={()=>void more()}>{paging?'در حال دریافت…':'دستورهای بیشتر'}</button>}</footer>}
  </div>}
 </div>;
}
