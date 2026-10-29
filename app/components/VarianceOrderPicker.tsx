"use client";
import {useId,useState} from 'react';
import {tableSearchText} from '../lib/ui-feedback.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import './variance-order-picker.css';
type Order={id:string;orderCode:string;productName:string;workDate:string;acceptedQty?:number;packedQty?:number};
export function VarianceOrderPicker({orders,value,onSelect}:{orders:Order[];value:string;onSelect:(id:string)=>void}){
 const id=useId(),[query,setQuery]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(-1);
 const selected=orders.find(o=>o.id===value);
 const label=(o:Order)=>`${o.orderCode} · ${o.productName} · ${displayDigits(o.workDate)} · قابل قبول ${Number(o.acceptedQty||0).toLocaleString('fa-IR')} · بسته‌بندی ${Number(o.packedQty||0).toLocaleString('fa-IR')}`;
 const filtered=orders.filter(o=>tableSearchText(label(o)).includes(tableSearchText(query)));
 const choose=(order:Order)=>{onSelect(order.id);setOpen(false);setQuery('');setActive(-1);};
 return <div className="variance-order-picker no-print"><label htmlFor={id}>دستور تولید</label>
  <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={id+'-list'} aria-activedescendant={open&&active>=0?`${id}-${active}`:undefined}
   value={open?query:selected?label(selected):''} placeholder="جستجوی کد، محصول یا تاریخ" autoComplete="off"
   onFocus={()=>{setOpen(true);setQuery('');setActive(-1);}} onBlur={()=>setOpen(false)}
   onChange={e=>{setQuery(e.target.value);setOpen(true);setActive(-1);}}
   onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(n=>Math.max(0,Math.min(filtered.length-1,n+(e.key==='ArrowDown'?1:-1))));}else if(e.key==='Enter'&&open&&filtered[active]){e.preventDefault();choose(filtered[active]);}else if(e.key==='Escape'){setOpen(false);setQuery('');setActive(-1);}}}/>
  {open&&<ul id={id+'-list'} role="listbox" aria-label="دستورهای تولید">{filtered.map((order,i)=><li key={order.id} id={`${id}-${i}`} role="option" aria-selected={order.id===value} className={i===active?'active':''}
   onMouseDown={e=>e.preventDefault()} onClick={()=>choose(order)}>{label(order)}{!(Number(order.acceptedQty)>0||Number(order.packedQty)>0)&&<span className="variance-no-output-badge">بدون خروجی</span>}</li>)}{!filtered.length&&<li role="status">دستوری با این جستجو وجود ندارد.</li>}</ul>}
 </div>;
}
