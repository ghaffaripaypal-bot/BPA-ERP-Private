"use client";

import {useEffect,useMemo,useState,type DragEvent,type FormEvent} from 'react';
import {parseIntegerInput} from '../lib/integer-input.mjs';

export type OperationalRecipeState={flowVersionId:string;revisionId:string;schemaReady:boolean;canEdit:boolean;
 editableStageKeys:string[];overrides:Record<string,{componentKey:string;quantity:number}[]>;lockedStageReasons?:Record<string,string>};
type Component={componentKey:string;quantity:number|string};
type Stage={id:string;name:string;inputs:{id:string;name:string;code:string;quantity:number;unit:string}[]};
type Draft={flowVersionId:string;baseRevisionId:string;stages:Record<string,Component[]>;reason:string};
type Drag={parentKey:string;index:number};
type Props={productName:string;userId:string;recipe:OperationalRecipeState;stages:Stage[];selectedParent:string;
 onSelect:(id:string)=>void;onSaved:(latest:OperationalRecipeState)=>void};

const amount=new Intl.NumberFormat('fa-IR');

export function OperationalRecipeEditor({productName,userId,recipe,stages,selectedParent,onSelect,onSaved}:Props){
 const storageKey='bpa-operational-recipe:'+userId+':'+productName;
 const writable=recipe.schemaReady&&recipe.canEdit;
 const editableStages=useMemo(()=>stages.filter(stage=>recipe.editableStageKeys.includes(stage.id)),[stages,recipe.editableStageKeys]);
 const baseline=useMemo(()=>Object.fromEntries(editableStages.map(stage=>[stage.id,recipe.overrides[stage.id]||stage.inputs.map(input=>({componentKey:input.id,quantity:input.quantity}))])),[editableStages,recipe.overrides]);
 const metadata=new Map(stages.flatMap(stage=>stage.inputs.map(input=>[input.id,input] as const)));
 const [draft,setDraft]=useState<Draft|null>(null);
 const [editing,setEditing]=useState<Drag|null>(null);
 const [destination,setDestination]=useState('');
 const [drag,setDrag]=useState<Drag|null>(null);
 const [review,setReview]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [storageIssue,setStorageIssue]=useState('');
 const [message,setMessage]=useState('');
 const current=draft?.flowVersionId===recipe.flowVersionId&&draft.baseRevisionId===recipe.revisionId;
 const rows=current?draft.stages:baseline;
 const reason=current?draft.reason:'';
 const changes=editableStages.filter(stage=>JSON.stringify(rows[stage.id])!==JSON.stringify(baseline[stage.id]));
 useEffect(()=>{
  const timer=window.setTimeout(()=>{
   try{
    const stored=localStorage.getItem(storageKey);
    if(stored){
     const value=JSON.parse(stored) as Draft;
     if(!value||typeof value.flowVersionId!=='string'||typeof value.baseRevisionId!=='string'||typeof value.reason!=='string'
      ||!value.stages||editableStages.some(stage=>!Array.isArray(value.stages[stage.id])||!value.stages[stage.id].every(row=>row&&typeof row.componentKey==='string'&&(typeof row.quantity==='number'||typeof row.quantity==='string'))))throw Error();
     setDraft(value);
    }
   }catch{setStorageIssue('پیش‌نویس این مرورگر خوانده نشد. تعریف فعلی نمایش داده می‌شود.');}
  },0);
  return()=>window.clearTimeout(timer);
 },[storageKey,editableStages]);

 function change(next:Record<string,Component[]>,nextReason=reason){
  if(!writable||busy||(draft&&!current))return;
  const value={flowVersionId:recipe.flowVersionId,baseRevisionId:recipe.revisionId,stages:next,reason:nextReason};
  setDraft(value);setReview(false);setMessage('');
  try{localStorage.setItem(storageKey,JSON.stringify(value));setStorageIssue('');}
  catch{setStorageIssue('پیش‌نویس فقط تا زمان باز بودن صفحه حفظ می‌شود.');}
 }
 function discard(){
  try{localStorage.removeItem(storageKey);setStorageIssue('');}
  catch{setStorageIssue('پاک‌کردن پیش‌نویس مرورگر انجام نشد.');return;}
  setDraft(null);setReview(false);setEditing(null);setError('');
 }
 function move(from:Drag,to:string,before?:number){
  setDrag(null);setError('');
  if(!writable||busy||(draft&&!current)||!rows[from.parentKey]||!rows[to])return;
  const line=rows[from.parentKey][from.index];if(!line)return;
  const same=from.parentKey===to;
  const rest=rows[from.parentKey].filter((_,index)=>index!==from.index);
  if(!same&&!rest.length){setError('هر مرحله باید دست‌کم یک ورودی مستقیم داشته باشد.');return;}
  if(!same&&rows[to].some(row=>row.componentKey===line.componentKey)){setError('این قطعه از قبل در مرحلهٔ مقصد وجود دارد.');return;}
  const target=[...(same?rest:rows[to])];
  const position=before===undefined?target.length:Math.max(0,before-(same&&before>from.index?1:0));
  target.splice(position,0,line);
  change({...rows,[from.parentKey]:rest,[to]:target});setEditing(null);onSelect(to);
 }
 function drop(event:DragEvent,to:string,before?:number){
  if(!drag)return;
  event.preventDefault();event.stopPropagation();move(drag,to,before);
 }
 async function save(event:FormEvent){
  event.preventDefault();setError('');
  if(!writable||busy||!changes.length||(draft&&!current))return;
  if(reason.trim().length<5){setError('دلیل تغییر را با دست‌کم ۵ نویسه بنویسید.');return;}
  const payload=[];
  for(const stage of changes){
   const inputs=[];
   for(const row of rows[stage.id]){
    const parsed=parseIntegerInput(row.quantity,1);
    if(!parsed.valid||parsed.empty||parsed.value===null){setError('برای هر ورودی مقدار صحیح و مثبت وارد کنید.');return;}
    inputs.push({componentKey:row.componentKey,quantity:parsed.value});
   }
   payload.push({parentKey:stage.id,inputs});
  }
  if(!review){setReview(true);return;}
  setBusy(true);
  try{
   const response=await fetch('/api/assembly-operational-recipes',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({productName,flowVersionId:recipe.flowVersionId,baseRevisionId:recipe.revisionId,reason:reason.trim(),changes:payload})});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'ذخیرهٔ مسیر عملیاتی انجام نشد.');
   if(typeof data.revisionId!=='string'||data.flowVersionId!==recipe.flowVersionId)throw Error('پاسخ ذخیره معتبر نیست. پیش‌نویس حفظ شد.');
   discard();onSaved(data as OperationalRecipeState);setMessage('نسخهٔ جدید مسیر عملیاتی ذخیره شد.');
  }catch(cause){setError(cause instanceof Error?cause.message:'ذخیره انجام نشد.');}
  finally{setBusy(false);}
 }
 if(!selectedParent||!writable||!editableStages.length)return null;
 const selected=editing&&rows[editing.parentKey]?.[editing.index];
 return <form className="product-tree-move" onSubmit={save} aria-label="ویرایش ورودی‌های مسیر عملیاتی">
  <h4>پیش‌نویس ورودی‌های مسیر عملیاتی</h4>
  <p className="muted">این نسخه برای ثبت‌های عملیاتی جدید بدون دستور کار اعمال می‌شود. اگر مرحله بین چند محصول یا گونه مشترک است، تغییر در همهٔ مسیرهای استفاده‌کننده اعمال می‌شود. اسناد قبلی و دستورهای ابلاغ‌شده نسخهٔ خودشان را دارند.</p>
  {error&&<p role="alert" className="form-error">{error}</p>}
  {storageIssue&&<p role="alert">{storageIssue}</p>}
  {message&&<p role="status">{message}</p>}
  {!!draft&&!current&&<p role="alert">نسخهٔ عملیاتی عوض شده است. برای شروع از نسخهٔ فعال، پیش‌نویس قبلی را صریحاً کنار بگذارید.</p>}
  {selected&&<div className="product-tree-move">
   <label>مرحلهٔ مقصد در مسیر عملیاتی<select value={destination} onChange={event=>setDestination(event.target.value)}>
    <option value="">انتخاب مرحله</option>{editableStages.filter(row=>row.id!==editing?.parentKey).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
   </select></label><button type="button" className="secondary" disabled={!destination||busy} onClick={()=>{if(editing)move(editing,destination);}}>انتقال ورودی در پیش‌نویس</button>
   <button type="button" className="ghost" onClick={()=>setEditing(null)}>انصراف از جابه‌جایی</button>
  </div>}
  <ul className="product-tree-branches">{editableStages.map(stage=><li key={stage.id}><details open={stage.id===selectedParent}>
   <summary onDragOver={event=>{if(drag)event.preventDefault();}} onDrop={event=>drop(event,stage.id)}><span>{stage.name}</span></summary>
   <ul onDragOver={event=>{if(drag)event.preventDefault();}} onDrop={event=>drop(event,stage.id)}>
    {rows[stage.id]?.map((row,index)=>{
     const input=metadata.get(row.componentKey),from={parentKey:stage.id,index};
     const disabled=busy||Boolean(draft&&!current);
     return <li className="product-tree-line" key={row.componentKey} onDrop={event=>drop(event,stage.id,index)}>
      <span>{input?.name||row.componentKey} {input?.code&&<bdi>{input.code}</bdi>}</span>
      <label className="product-tree-quantity"><span className="product-tree-sr-only">مقدار {input?.name||row.componentKey} در {stage.name}</span>
       <input inputMode="numeric" disabled={disabled} value={row.quantity} onChange={event=>change({...rows,[stage.id]:rows[stage.id].map((line,i)=>i===index?{...line,quantity:event.target.value}:line)})}/></label>
      <bdi>{input?.unit||'عدد'}</bdi><button type="button" className="ghost" disabled={disabled} draggable={!disabled}
       onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',row.componentKey);setDrag(from);}}
       onDragEnd={()=>setDrag(null)} onClick={()=>{setEditing(from);setDestination('');}} aria-label={'جابه‌جایی عملیاتی '+(input?.name||row.componentKey)}>جابه‌جایی</button>
     </li>;
    })}
   </ul>
  </details></li>)}</ul>
  <label>دلیل اصلاح مسیر عملیاتی<textarea value={reason} disabled={busy||Boolean(draft&&!current)} maxLength={1000} onChange={event=>change(rows,event.target.value)}/></label>
  {review&&<div role="status">
   <p>تغییرهای پیش‌نویس</p>
   <ul>{changes.map(stage=>{
    const previous=new Map(baseline[stage.id].map(line=>[line.componentKey,line.quantity]));
    const next=new Map(rows[stage.id].map(line=>[line.componentKey,parseIntegerInput(line.quantity,1).value]));
    const changed=[...new Set([...previous.keys(),...next.keys()])].filter(key=>previous.get(key)!==next.get(key));
    const quantity=(value:number|null|undefined,unit:string)=>value==null?'—':`${amount.format(value)} ${unit}`;
    return <li key={stage.id}><span>{stage.name}</span>
     {!changed.length?<small>ترتیب نمایش جزءها جابه‌جا شده است.</small>:<ul>{changed.map(key=>{
      const input=metadata.get(key),unit=input?.unit||'عدد';
      return <li key={key} className="product-tree-line"><span>{input?.name||key}</span>
       <small>فعلی <bdi>{quantity(previous.get(key),unit)}</bdi></small>
       <small>پیش‌نویس <bdi>{quantity(next.get(key),unit)}</bdi></small>
      </li>;
     })}</ul>}
    </li>;
   })}</ul>
  </div>}
  <div className="form-actions">
   <button className="primary" disabled={busy||!changes.length||Boolean(draft&&!current)}>{busy?'در حال ذخیره…':review?'فعال‌سازی نسخهٔ عملیاتی':'بازبینی مسیر عملیاتی'}</button>
   {(draft||storageIssue)&&<button type="button" className="secondary" disabled={busy} onClick={discard}>کنارگذاشتن پیش‌نویس عملیاتی</button>}
  </div>
 </form>;
}
