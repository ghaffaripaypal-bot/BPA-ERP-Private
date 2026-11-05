"use client";
import {DraftForm,useDraftState,useDraftActions} from '../components/FormDraft';
import {SortableTable} from '../components/SortableTable';

import {useState} from 'react';
import {incomingQcScope,qcIncomingPolicyLabels} from '../lib/qc-incoming-policy.mjs';
import {normalizeSelectSearch} from '../lib/select-search.mjs';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';

type Item={id:string;code:string;name:string};
export type IncomingPolicy={catalogItemId:string;revision:number;status:string;reason:string;createdByName?:string;createdAt?:string};
export function QcIncomingPolicies({catalog,templates,sources,policies,canManage,onSaved}:{catalog:Item[];templates:Array<{stage:string;sourceType:string;isActive:number;catalogItemId:string}>;sources:Array<{stage:string;entityCode:string}>;policies:IncomingPolicy[];canManage:boolean;onSaved:(policy:IncomingPolicy)=>void}){
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('unclassified'),[limit,setLimit]=useState(20);
 const [editing,setEditing]=useState('');
 const policy=policies.find(row=>row.catalogItemId===editing),selectedItem=catalog.find(row=>row.id===editing);
 const scope=selectedItem?incomingQcScope(selectedItem,templates,sources,policies):null;
 const [status,setStatus]=useDraftState(`qc-incoming-policy:${editing}`,'status',policy?.status||scope?.status||'required'),[reason,setReason]=useDraftState(`qc-incoming-policy:${editing}`,'reason',policy?.reason||'');
 const draftActions=useDraftActions(`qc-incoming-policy:${editing}`);
 const expectedRevision=policy?.revision||0;
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const rows=catalog.map(item=>({...item,...incomingQcScope(item,templates,sources,policies)}));
 const normalized=normalizeSelectSearch(query);
 const filtered=rows.filter(row=>(filter==='all'||row.status===filter)&&normalizeSelectSearch(`${row.code} ${row.name}`).includes(normalized));
 const labels=qcIncomingPolicyLabels as Record<string,string>;
 const counts=(key:string)=>rows.filter(row=>row.status===key).length.toLocaleString('fa-IR');
 const save=async()=>{
  if(busy)return;setBusy(true);setError('');setMessage('');
  try{
   const response=await deadlineFetch(fetch,20000,'ثبت تصمیم QC در ۲۰ ثانیه پاسخ نداد؛ ابتدا فهرست را تازه کنید.')('/api/qc-incoming-policies',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({catalogItemId:editing,status,reason,expectedRevision})});
   const result=await response.json();if(!response.ok)throw Error(result.error||'ثبت تصمیم انجام نشد.');
   draftActions.commit();onSaved(result);setEditing('');setMessage('تصمیم دامنه QC ذخیره شد؛ قالب و موجودی کالا تغییر نکرد.');
  }catch(e){setError(e instanceof Error?e.message:'ثبت تصمیم انجام نشد.');}finally{setBusy(false);}
 };
 return <details className="panel qc-incoming-policies"><summary>تعیین دامنه QC ورودی · {counts('unclassified')} کالای تعیین‌نشده</summary>
  <p className="form-hint">فهرست بازرسی فقط اقلام دارای مرجع QC ورودی یا تصمیم صریح «نیازمند QC» را نشان می‌دهد. اقلام اداری و خدماتی را مسئول مجاز با ثبت دلیل معاف می‌کند؛ دسته‌بندی از نام کالا حدس زده نمی‌شود. این تصمیم، قالب رسمی را تأیید نمی‌کند.</p>
  <p>نیازمند QC: {counts('required')} · معاف: {counts('not_required')} · تعیین‌نشده: {counts('unclassified')}</p>
  <div className="fields two"><label>جست‌وجوی نام یا کد کالا<input type="search" value={query} onChange={e=>{setQuery(e.currentTarget.value);setLimit(20);}}/></label>
   <label>وضعیت دامنه QC<select value={filter} onChange={e=>{setFilter(e.currentTarget.value);setLimit(20);}}><option value="all">همهٔ کالاها</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
  {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="form-success">{message}</p>}
  {editing&&<DraftForm draftId={`qc-incoming-policy:${editing}`} className="panel" aria-label="ویرایش دامنه QC" onSubmit={e=>{e.preventDefault();void save();}}><h3>{catalog.find(row=>row.id===editing)?.name}</h3><div className="fields two"><label>تصمیم مسئول QC<select aria-label="تصمیم مسئول QC" disabled={busy} value={status} onChange={e=>setStatus(e.currentTarget.value)}>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{key==='unclassified'?'بازگشت به مبنای مرجع / تعیین‌نشده':label}</option>)}</select></label><label>دلیل تصمیم<textarea disabled={busy} maxLength={500} value={reason} onChange={e=>setReason(e.currentTarget.value)}/></label></div><button className="primary" type="button" disabled={busy||reason.trim().length<3} onClick={()=>void save()}>{busy?'در حال ذخیره…':'ثبت تصمیم با سابقه'}</button> <button className="secondary" type="button" disabled={busy} onClick={()=>setEditing('')}>انصراف</button></DraftForm>}
  <div className="responsive-table"><SortableTable><thead><tr><th>ردیف</th><th>کالا</th><th>وضعیت</th><th>مبنای تصمیم</th><th>عملیات</th></tr></thead><tbody>{filtered.slice(0,limit).map((row,index)=>{
   const policy=policies.find(p=>p.catalogItemId===row.id);
   return <tr key={row.id}><td data-label="ردیف">{(index+1).toLocaleString('fa-IR')}</td><td data-label="کالا">{row.name}<small className="muted"> · <bdi dir="ltr">{row.code}</bdi></small></td><td data-label="وضعیت">{labels[row.status]}</td><td data-label="مبنای تصمیم">{row.basis==='reference'?'فایل مرجع / قالب QC':row.basis==='decision'?row.reason:'نیازمند تصمیم مسئول QC'}{policy&&<small> · {policy.createdByName} · بازنگری {policy.revision.toLocaleString('fa-IR')}</small>}</td><td data-label="عملیات">{canManage?<button className="secondary" type="button" disabled={busy} onClick={()=>{setEditing(row.id);setError('');setMessage('');}}>تعیین / اصلاح</button>:'فقط مشاهده'}</td></tr>;
  })}</tbody></SortableTable></div>
  {!filtered.length&&<p className="muted">کالایی با این جست‌وجو و وضعیت پیدا نشد.</p>}
  {filtered.length>limit&&<button className="secondary" type="button" onClick={()=>setLimit(value=>value+20)}>نمایش بیشتر · {filtered.length.toLocaleString('fa-IR')} نتیجه</button>}
 </details>;
}
