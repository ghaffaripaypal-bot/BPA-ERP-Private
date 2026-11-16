"use client";
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../components/FormDraft";
import {SortableTable} from '../components/SortableTable';

import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {changeFormSelect,markFormSaved,requestFormContextChange} from '../lib/form-context.mjs';
type Item={id:string;code:string;name:string;category:string};
type Product={id:string;code:string;name:string};
type Link={catalogItemId:string;productId:string;productName?:string;productCode?:string;category:string;revision:number;reason:string;sourceReference:string;createdByName:string;createdAt?:string};
export function CatalogIdentityPanel({onClassified}:{onClassified:(id:string,category:string)=>void}){
 const [data,setData]=useState<{catalog:Item[];products:Product[];links:Link[];canEdit:boolean;editableCatalogItemIds?:string[]|null}|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [id,setId]=useDraftState('catalog-identity-selection', "id", ''),[productId,setProductId]=useDraftState(`catalog-identity:${id}`, "productId", ''),[category,setCategory]=useDraftState(`catalog-identity:${id}`, "category", ''),[source,setSource]=useDraftState(`catalog-identity:${id}`, "source", ''),[reason,setReason]=useDraftState(`catalog-identity:${id}`, "reason", '');
 const [history,setHistory]=useState<Link[]>([]),[historyLoaded,setHistoryLoaded]=useState(false);
 const formRef=useRef<HTMLFormElement>(null),inFlight=useRef(false);
 const load=useCallback(async()=>{setLoading(true);setError('');try{const response=await deadlineFetch(fetch,20000,'دریافت شناسنامه کالا کامل نشد؛ دوباره تلاش کنید.')('/api/catalog-identities',{cache:'no-store'});const result=await response.json();if(!response.ok)throw Error(result.error||'دریافت شناسنامه انجام نشد.');setData(result);setHistory([]);}catch(e){setError(e instanceof Error?e.message:'دریافت اطلاعات انجام نشد.');}finally{setLoading(false);}},[]);
 useEffect(()=>{void load();},[load]);
 const current=data?.catalog.find(row=>row.id===id),link=data?.links.find(row=>row.catalogItemId===id);
 const canEdit=Boolean(data?.canEdit&&(!data.editableCatalogItemIds||data.editableCatalogItemIds.includes(id)));
 const itemDraft=useDraftActions(`catalog-identity:${id}`);
 useEffect(()=>{if(!current||itemDraft.hydrating||itemDraft.hasDraft)return;setProductId(link?.productId||'');setCategory(current.category||'');setSource(link?.sourceReference||'');setReason('');},[current,link,id,itemDraft.hydrating]);
 const select=(next:string)=>{setId(next);setHistory([]);setHistoryLoaded(false);setError('');setMessage('');};
 const save=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();if(inFlight.current||!current||!canEdit)return;inFlight.current=true;setBusy(true);setError('');setMessage('');try{
  const response=await deadlineFetch(fetch,20000,'پاسخ ثبت نگاشت نرسید؛ ابتدا اطلاعات جاری را تازه کنید.')('/api/catalog-identities',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({catalogItemId:id,productId,category,sourceReference:source,reason,expectedRevision:link?.revision||0,expectedCategory:current.category})});
  const saved=await response.json();if(!response.ok)throw Error(saved.error||'ثبت نگاشت انجام نشد.');
  setData(value=>value?{...value,catalog:value.catalog.map(row=>row.id===id?{...row,category:saved.category}:row),links:[...value.links.filter(row=>row.catalogItemId!==id),saved]}:value);
  setReason('');setHistory([]);setHistoryLoaded(false);onClassified(id,saved.category);markFormCommitted(formRef.current);markFormSaved(formRef.current);setTimeout(()=>markFormSaved(formRef.current),0);setMessage('دسته‌بندی و پیوند مصوب ثبت شد؛ نام، کد، واحد و مقادیر موجودی حفظ شدند.');
 }catch(e){setError(e instanceof Error?e.message:'ثبت انجام نشد.');}finally{inFlight.current=false;setBusy(false);}};
 const showHistory=async()=>{if(!id||inFlight.current)return;inFlight.current=true;setBusy(true);setError('');try{const response=await deadlineFetch(fetch)('/api/catalog-identities?catalogItemId='+encodeURIComponent(id),{cache:'no-store'});const result=await response.json();if(!response.ok)throw Error(result.error||'دریافت سابقه انجام نشد.');setHistory(result.history||[]);setHistoryLoaded(true);}catch(e){setError(e instanceof Error?e.message:'دریافت سابقه انجام نشد.');}finally{inFlight.current=false;setBusy(false);}};
 return <details className="panel catalog-identity-panel"><summary>دسته‌بندی و پیوند مصوب کالا به محصول {data?`· ${data.catalog.filter(row=>!row.category.trim()).length.toLocaleString('fa-IR')} کالا بدون دسته‌بندی`:''}</summary>
  <p className="form-hint">کدهای متفاوت انبار و محصول بدون تغییر کد اصلی به هم پیوند داده می‌شوند. پیوند محصول اختیاری است و فقط برای قلمی انتخاب شود که خودِ محصول نهایی است؛ قطعات و مواد را به جای محصول نهایی معرفی نکنید. هیچ اتصال یا دسته‌بندی از روی شباهت نام حدس زده نمی‌شود.</p>
  {loading&&<p role="status">در حال دریافت شناسنامه‌ها…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="form-success">{message}</p>}
  <button type="button" className="secondary" disabled={busy||loading} onClick={()=>void requestFormContextChange(formRef.current,()=>void load(),false)}>تازه‌سازی اطلاعات نگاشت</button>
  {data&&!loading&&<DraftForm draftId={`catalog-identity:${id}`} ref={formRef} onSubmit={save} className="warehouse-form"><fieldset disabled={busy}><div className="fields three">
   <label>کالای کاتالوگ<select aria-label="کالای کاتالوگ" data-searchable-select="true" data-form-context="true" value={id} onChange={event=>void changeFormSelect(event,id,select)}><option value="">انتخاب کالا</option>{data.catalog.map(row=><option key={row.id} value={row.id}>{row.code} · {row.name}{!row.category?' · بدون دسته‌بندی':''}</option>)}</select></label>
   {current&&<><label>دسته‌بندی کالا<input value={category} maxLength={100} readOnly={!canEdit} onChange={event=>setCategory(event.currentTarget.value)}/></label><label>محصول نهایی متناظر (اختیاری)<select aria-label="محصول نهایی متناظر" disabled={!canEdit} value={productId} onChange={event=>setProductId(event.currentTarget.value)}><option value="">بدون پیوند به محصول نهایی</option>{productId&&!data.products.some(row=>row.id===productId)&&<option value={productId}>محصول قبلی غیرفعال · {link?.productCode}</option>}{data.products.map(row=><option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</select></label><label>مرجع تصمیم<input required minLength={3} maxLength={500} readOnly={!canEdit} value={source} onChange={event=>setSource(event.currentTarget.value)} placeholder="نام فایل مرجع یا تأیید مسئول"/></label><label className="full-field">دلیل ثبت یا اصلاح<textarea required minLength={5} maxLength={1000} readOnly={!canEdit} value={reason} onChange={event=>setReason(event.currentTarget.value)}/></label></>}
  </div></fieldset>{current&&<div className="form-actions"><button className="primary" disabled={busy||!canEdit||reason.trim().length<5||source.trim().length<3}>ثبت با سابقهٔ نگاشت</button><button type="button" className="secondary" disabled={busy} onClick={()=>void showHistory()}>سوابق این کالا</button></div>}</DraftForm>}
  {historyLoaded&&(!history.length?<p>هنوز تصمیمی برای این کالا ثبت نشده است.</p>:<div className="responsive-table"><SortableTable><thead><tr><th>ردیف</th><th>نسخه</th><th>دسته‌بندی</th><th>محصول</th><th>مرجع / دلیل</th><th>ثبت‌کننده</th></tr></thead><tbody>{history.map((row,index)=><tr key={row.revision}><td data-label="ردیف">{(index+1).toLocaleString('fa-IR')}</td><td data-label="نسخه">{row.revision.toLocaleString('fa-IR')}</td><td data-label="دسته‌بندی">{row.category||'تعیین‌نشده'}</td><td data-label="محصول">{row.productCode?`${row.productCode} · ${row.productName}`:'بدون پیوند'}</td><td data-label="مرجع / دلیل">{row.sourceReference}<small> · {row.reason}</small></td><td data-label="ثبت‌کننده">{row.createdByName}</td></tr>)}</tbody></SortableTable></div>)}
 </details>;
}
