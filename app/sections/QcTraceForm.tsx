"use client";
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState} from "../components/FormDraft";
import {SortableTable} from '../components/SortableTable';

import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {qcTraceTemplateForProduct} from '../lib/qc-trace-forms.mjs';
import {markFormSaved,requestFormContextChange,changeFormSelect} from '../lib/form-context.mjs';

type Product={id:string;code:string;name:string};
type Entry={value:string;detail:string;date:string};
type TraceRow={id:string;root_id:string;revision:number;product_id:string;product_code:string;product_name:string;lot_number:string;invoice_no?:string;counter:string;source_sheet:string;values_json:string;created_by_name:string;created_at:string};
type Cursor={createdAt:string;id:string};
const blank=():Entry=>({value:'',detail:'',date:''});

export function QcTraceForm(){
 const [products,setProducts]=useState<Product[]>([]),[rows,setRows]=useState<TraceRow[]>([]),[productId,setProductId]=useDraftState('qc-trace-context', "productId", '');
 const [rootId,setRootId]=useDraftState('qc-trace-context', 'rootId', '');
 const traceDraftId=`qc-trace:${rootId||`new:${productId}`}`;
 const [values,setValues]=useDraftState<Record<string,Entry>>(traceDraftId, 'values', {}),[revision,setRevision]=useState(0);
 const [invoiceDraft,setInvoiceDraft]=useDraftState<string|null>(traceDraftId,'invoiceNo',null);
 const [canRecord,setCanRecord]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [nextCursor,setNextCursor]=useState<Cursor|null>(null),[moreLoading,setMoreLoading]=useState(false),[moreError,setMoreError]=useState('');
 const requestId=useRef<string>('');
 const formRef=useRef<HTMLFormElement>(null);
 const load=useCallback(async()=>{setLoading(true);setError('');setMoreError('');try{
  const response=await fetch('/api/qc-trace-forms',{cache:'no-store'});const data=await response.json();
  if(!response.ok)throw Error(data.error||'دریافت فرم‌های ردیابی انجام نشد.');
  setProducts(data.products||[]);setRows(data.forms||[]);setNextCursor(data.nextCursor||null);setCanRecord(Boolean(data.canRecord));
 }catch(e){setError(e instanceof Error?e.message:'دریافت اطلاعات انجام نشد.');}finally{setLoading(false);}},[]);
 useEffect(()=>{void load();},[load]);
 const loadMore=async()=>{
  if(!nextCursor||moreLoading)return;
  setMoreLoading(true);setMoreError('');
  try{
   const query=new URLSearchParams({cursorAt:nextCursor.createdAt,cursorId:nextCursor.id});
   const response=await fetch(`/api/qc-trace-forms?${query}`,{cache:'no-store'});
   const data=await response.json();if(!response.ok)throw Error(data.error||'دریافت فرم‌های قدیمی‌تر انجام نشد.');
   setRows(current=>[...current,...(data.forms||[])]);setNextCursor(data.nextCursor||null);
  }catch(e){setMoreError(e instanceof Error?e.message:'دریافت فرم‌های قدیمی‌تر انجام نشد.');}
  finally{setMoreLoading(false);}
 };
 useEffect(()=>{if(!rootId)return;const current=rows.find(row=>row.root_id===rootId);if(current)setRevision(current.revision);},[rows,rootId]);
 const currentTrace=rows.find(row=>row.root_id===rootId);
 const invoiceNo=invoiceDraft??currentTrace?.invoice_no??'';
 let originalValues:Record<string,Entry>={};try{originalValues=currentTrace?JSON.parse(currentTrace.values_json):{};}catch{/* Keep malformed history out of editable fields. */}
 const entries={...originalValues,...values};
 const product=products.find(row=>row.id===productId);
 const template=qcTraceTemplateForProduct(product);
 const groups=template?[...new Set(template.fields.map(field=>field.group))]:[];
 const requiredFields=template?.fields.filter(field=>['A','B','C','D'].includes(field.column))||[];
 const missingRequired=requiredFields.filter(field=>!entries[field.column]?.value?.trim());
 const start=(id:string)=>{if(busy)return;setProductId(id);setRootId('');setRevision(0);setError('');setMessage('');requestId.current='';};
 const edit=(row:TraceRow)=>{
  let parsed:Record<string,Entry>;
  try{parsed=JSON.parse(row.values_json);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();}
  catch{setError('اطلاعات این نسخه قابل خواندن نیست؛ فرم باز شما حفظ شده است.');return;}
  void requestFormContextChange(formRef.current,()=>{setProductId(row.product_id);setRootId(row.root_id);setRevision(row.revision);setError('');setMessage('');requestId.current='';window.scrollTo({top:0,behavior:'smooth'});});
 };
 const change=(column:string,key:keyof Entry,value:string)=>{if(busy)return;setValues(previous=>({...previous,[column]:{...(previous[column]||entries[column]||blank()),[key]:value}}));requestId.current='';setMessage('');};
 const submit=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();if(!template||!product||busy)return;
  if(rootId&&!currentTrace){setError('برای ادامهٔ اصلاح، نسخهٔ جاری این فرم را از سوابق بارگذاری کنید.');return;}
  if(missingRequired.length){setError(`برای ثبت، این چهار مشخصهٔ اصلی را کامل کنید: ${missingRequired.map(field=>field.label).join('، ')}.`);event.currentTarget.querySelector<HTMLInputElement>(`[data-trace-column="${missingRequired[0].column}"]`)?.focus();return;}
  setBusy(true);setError('');setMessage('');if(!requestId.current)requestId.current=crypto.randomUUID();
  try{
   const response=await fetch('/api/qc-trace-forms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:requestId.current,productId,sourceSheet:template.sheet,rootId,expectedRevision:revision,values:entries,invoiceNo})});
   const data=await response.json();if(!response.ok)throw Error(data.error||'ثبت فرم انجام نشد.');
   setMessage(data.replayed?'این فرم قبلاً ثبت شده بود؛ دوباره ذخیره نشد.':'فرم ردیابی ذخیره شد.');
   setRootId(data.rootId||rootId);setRevision(data.revision||revision);requestId.current='';markFormCommitted(formRef.current);markFormSaved(formRef.current);await load();
  }catch(e){setError(e instanceof Error?e.message:'ذخیره انجام نشد.');}finally{setBusy(false);}
 };
 return <section className="qc-inspection-page qc-trace-form" dir="rtl">
  <div className="welcome-row compact"><div><p className="eyebrow">کنترل کیفیت · FR-QC-04</p><h1>شناسایی ردیابی محصول</h1><p className="muted">برای هر محصول فرم جدا ثبت می‌شود. همهٔ مقدارها را QC دستی وارد می‌کند؛ این فرم از گردش انبار پر نمی‌شود.</p></div></div>
  {loading&&<p role="status">در حال دریافت فرم‌ها…</p>}
  {error&&<p role="alert" className="form-error">{error}</p>}{message&&<p role="status" className="form-success">{message}</p>}
  {!loading&&<DraftForm draftId={traceDraftId} ref={formRef} className="panel warehouse-form" onSubmit={submit} noValidate>
   <div className="fields three"><label>محصول<select aria-label="محصول" data-form-context="true" required disabled={busy} value={productId} onChange={e=>void changeFormSelect(e,productId,start)}><option value="">انتخاب محصول</option>{products.map(row=><option key={row.id} value={row.id}>{row.code} · {row.name}{!qcTraceTemplateForProduct(row)?' · الگوی تأییدشده ندارد':''}</option>)}</select></label>
    {template&&<label>شماره فاکتور/قبض<input type="text" name="invoiceNo" placeholder="اختیاری" dir="auto" autoComplete="off" disabled={busy} readOnly={!canRecord} value={invoiceNo} onChange={e=>{setInvoiceDraft(e.currentTarget.value);requestId.current='';setMessage('');}}/></label>}
    {template&&<p className="form-hint">الگوی مرجع: {template.sheet} · {template.formCode}<br/>فایل: {template.source}</p>}
    {revision>0&&<p className="form-hint">اصلاح فرم ثبت‌شده · نسخه {revision.toLocaleString('fa-IR')}</p>}
   </div>
   {!product&&<p className="form-hint">ابتدا محصول را انتخاب کنید تا فیلدهای فرم مرجع همان محصول نمایش داده شوند.</p>}
   {product&&!template&&<p role="alert" className="form-error">برای «{product.name}» هنوز الگوی ردیابیِ تأییدشده به این کد محصول متصل نیست. این فرم قابل ثبت نیست؛ نگاشت مرجع باید در تعریف فرم بررسی شود.</p>}
   {template&&<p className="form-hint" role="status">{missingRequired.length?`برای ثبت، ${missingRequired.length.toLocaleString('fa-IR')} فیلد اصلی باقی مانده است: ${missingRequired.map(field=>field.label).join('، ')}.`:'چهار فیلد اصلی تکمیل شده‌اند؛ پس از مرور سایر اطلاعات، فرم را ثبت کنید.'}</p>}
   <fieldset disabled={busy} className="module-fields">{template&&groups.map(group=><fieldset key={group} className="qc-trace-group"><legend>{group}</legend><div className="fields three">
    {template.fields.filter(field=>field.group===group).map(field=>{const entry=entries[field.column]||blank();const long=/توضیحات|کدهای/.test(field.label);return <div key={field.column} className="qc-trace-field">
     {/* eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing */}
     <label>{field.label} {['A','B','C','D'].includes(field.column)&&<span aria-label="الزامی">*</span>} <small>ستون {field.column}</small>{long?<textarea data-trace-column={field.column} readOnly={!canRecord} required={['A','B','C','D'].includes(field.column)} value={entry.value} onChange={e=>change(field.column,'value',e.currentTarget.value)}/>:<input data-trace-column={field.column} readOnly={!canRecord} required={['A','B','C','D'].includes(field.column)} value={entry.value} onChange={e=>change(field.column,'value',e.currentTarget.value)}/>}</label>
     {field.detailLabel&&<label>{field.detailLabel}<input readOnly={!canRecord} value={entry.detail} onChange={e=>change(field.column,'detail',e.currentTarget.value)}/></label>}
     {field.dateLabel&&<label>{field.dateLabel}<input readOnly={!canRecord} value={entry.date} onChange={e=>change(field.column,'date',e.currentTarget.value)} placeholder="۱۴۰۵/۰۷/۰۱"/></label>}
    </div>})}</div></fieldset>)}
   </fieldset>
   {template&&!canRecord&&<p className="form-hint">نمایش فرم فعال است؛ ثبت و اصلاح فقط برای نقش QC با مجوز ثبت امکان دارد.</p>}
   <button className="primary" disabled={!template||!canRecord||busy}>{busy?'در حال ذخیره…':revision?'ثبت اصلاحیه ردیابی':'ثبت فرم ردیابی'}</button>
  </DraftForm>}
  <article className="panel"><h2>فرم‌های ثبت‌شده</h2>{!rows.length?<p className="muted">هنوز فرمی ثبت نشده است.</p>:<div className="responsive-table"><SortableTable><thead><tr><th>ردیف</th><th>محصول</th><th>Lot</th><th>شمارنده</th><th>نسخه</th><th>ثبت‌کننده</th><th>عملیات</th></tr></thead><tbody>{rows.map((row,index)=><tr key={row.id}><td>{(index+1).toLocaleString('fa-IR')}</td><td>{row.product_name}</td><td>{row.lot_number}</td><td>{row.counter}</td><td>{row.revision.toLocaleString('fa-IR')}</td><td>{row.created_by_name}</td><td><button type="button" className="secondary" disabled={busy} onClick={()=>edit(row)}>{canRecord?'مشاهده و اصلاح':'مشاهده'}</button></td></tr>)}</tbody></SortableTable></div>}
   {moreError&&<p role="alert" className="form-error">{moreError}</p>}
   {nextCursor&&<button type="button" className="secondary" disabled={moreLoading||busy} onClick={()=>void loadMore()}>{moreLoading?'در حال دریافت…':'بارگذاری فرم‌های قدیمی‌تر'}</button>}
  </article>
 </section>;
}
