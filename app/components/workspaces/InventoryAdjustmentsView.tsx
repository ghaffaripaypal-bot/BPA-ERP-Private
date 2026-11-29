"use client";
import {useEffect,useState} from 'react';
import {canonicalNumericText,formatLocalNumber} from '../../lib/locale-format.mjs';
import type {AdjustmentReceipt} from '../../lib/manual-inventory-adjustment.mjs';
import type {WarehouseFirstReceipt} from './WorkspaceTypes';
type Item={id:string;warehouseId:string;catalogItemId:string;code:string;itemName:string;unit:string;currentQuantity:number;lotNumber:string;supplier:string};
type UnstockedCatalogItem=Pick<Item,'warehouseId'|'catalogItemId'|'code'|'itemName'|'unit'>&{canOpenFirstReceipt:boolean;canAdjustFirstStock?:boolean};
type Data={warehouses:{id:string;name:string;canAdjust:boolean}[];items:Item[];unstockedCatalog?:UnstockedCatalogItem[]};
type Draft={warehouseId:string;catalogItemId:string;itemId:string;direction:string;quantity:string;reason:string;firstStockLot?:string};
type Pending={key:string;body:Record<string,unknown>};
const blank:Draft={warehouseId:'',catalogItemId:'',itemId:'',direction:'decrease',quantity:'',reason:''};
export function InventoryAdjustmentsView({userId,onFirstReceipt}:{userId:string;onFirstReceipt?:(target:WarehouseFirstReceipt)=>void}){
 const storageKey='bpa-manual-adjustment:'+userId;
 const [draft,setDraft]=useState<Draft>(blank),[pending,setPending]=useState<Pending|null>(null),[ready,setReady]=useState(false),[data,setData]=useState<Data>({warehouses:[],items:[]}),[preview,setPreview]=useState<AdjustmentReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const persist=(next:Draft,operation:Pending|null)=>{localStorage.setItem(storageKey,JSON.stringify({draft:next,pending:operation}));};
 async function refresh(){const response=await fetch('/api/inventory-adjustments');const body=await response.json();if(!response.ok||!Array.isArray(body.items)||!Array.isArray(body.warehouses))throw Error(body.error||'دریافت موجودی انجام نشد.');setData(body);}
 useEffect(()=>{let active=true;try{const raw=localStorage.getItem(storageKey);if(raw){const saved=JSON.parse(raw);if(!saved.draft||Object.keys(blank).some(k=>typeof saved.draft[k]!=='string')||typeof(saved.draft.firstStockLot??'')!=='string')throw Error('پیش‌نویس معتبر نیست.');setDraft(saved.draft);if(saved.pending){if(typeof saved.pending.key!=='string'||!saved.pending.body||saved.pending.body.action!=='apply')throw Error('اطلاعات پیگیری ثبت معتبر نیست.');setPending(saved.pending);}setNotice('پیش‌نویس ذخیره‌شده بازیابی شد.');}}catch{setError('پیش‌نویس قابل بازیابی نیست؛ نسخه ذخیره‌شده حفظ شد.');}setReady(true);void refresh().catch(e=>{if(active)setError(e.message)});return()=>{active=false};},[storageKey]);
 const warehouse=data.warehouses.find(w=>w.id===draft.warehouseId),items=data.items.filter(i=>i.warehouseId===draft.warehouseId);
 const assignments=(data.unstockedCatalog??[]).filter(i=>i.warehouseId===draft.warehouseId);
 const catalog=[...new Map([...assignments,...items].map(i=>[i.catalogItemId,i])).values()];
 const rows=items.filter(i=>i.catalogItemId===draft.catalogItemId),item=rows.find(i=>i.id===draft.itemId);
 const unstocked=rows.length===0?assignments.find(i=>i.catalogItemId===draft.catalogItemId):undefined;
 const firstStock=Boolean(unstocked?.canAdjustFirstStock&&warehouse?.canAdjust);
 const numeric=canonicalNumericText(draft.quantity),valid=Boolean((item||firstStock)&&warehouse?.canAdjust&&numeric&&Number(numeric)>0&&draft.reason.trim());
 function adjustmentBody(action:'preview'|'apply'){
  const {firstStockLot,...fields}=draft;
  return firstStock?{action,...fields,itemId:'',direction:'increase',firstStock:true,lotNumber:firstStockLot?.trim()??''}:{action,...fields};
 }
 function change(patch:Partial<Draft>){const next={...draft,...patch};try{persist(next,pending);setDraft(next);setPreview(null);setError('');setNotice('');}catch{setError('ذخیره پیش‌نویس روی این دستگاه ممکن نیست.');}}
 async function showPreview(){if(!valid)return;setBusy(true);setError('');setPreview(null);try{const response=await fetch('/api/inventory-adjustments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(adjustmentBody('preview'))}),body=await response.json();if(!response.ok)throw Error(body.error||'پیش‌نمایش انجام نشد.');if(!body.preview?.previewToken||!Number.isFinite(body.preview.afterQuantity))throw Error('پیش‌نمایش معتبر دریافت نشد.');setPreview(body.preview);}catch(e){setError(e instanceof Error?e.message:'پیش‌نمایش انجام نشد.');}finally{setBusy(false);}}
 async function apply(){if(!pending&&(!valid||!preview))return;setBusy(true);setError('');try{const operation=pending||{key:crypto.randomUUID(),body:{...adjustmentBody('apply'),previewToken:preview!.previewToken}};persist(draft,operation);setPending(operation);const response=await fetch('/api/inventory-adjustments',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':operation.key},body:JSON.stringify(operation.body)}),body=await response.json();if(!response.ok){if(response.headers.get('Idempotency-Status')==='rejected'){persist(draft,null);setPending(null);setPreview(null);}throw Error(body.error||'نتیجه ثبت مشخص نیست؛ پیگیری ثبت قبلی را بزنید.');}if(!body.receipt?.id||!body.receipt?.countNo||!Number.isFinite(body.receipt.afterQuantity))throw Error('رسید معتبر دریافت نشد؛ ثبت قبلی را پیگیری کنید.');localStorage.removeItem(storageKey);setPending(null);setPreview(null);setDraft(blank);setNotice(`اصلاح با سند ${body.receipt.countNo} ثبت شد. مانده نهایی: ${formatLocalNumber(body.receipt.afterQuantity)}`);await refresh();}catch(e){setError(e instanceof Error?e.message:'نتیجه ثبت مشخص نیست؛ پیگیری ثبت قبلی را بزنید.');}finally{setBusy(false);}}
 const disabled=busy||Boolean(pending)||!ready;
 const detailsDisabled=disabled||Boolean(unstocked&&!firstStock);
 return <section dir="rtl" className="panel" style={{padding:20,maxWidth:980,margin:'auto',minWidth:0}}>
  <h2>اصلاح دستی موجودی</h2><p>کالا را با کد مرکزی انتخاب کنید. اصلاح مانده با دلیل و سند رسمی ثبت می‌شود.</p>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,260px),1fr))',gap:16}}>
   <label>انبار<select aria-label="انبار" disabled={disabled} value={draft.warehouseId} onChange={e=>change({warehouseId:e.target.value,catalogItemId:'',itemId:'',firstStockLot:''})}><option value="">انتخاب انبار</option>{data.warehouses.map(w=><option key={w.id} value={w.id}>{w.name}{w.canAdjust?'':' — فقط مشاهده'}</option>)}</select></label>
   <label>کالای کددار<select aria-label="کالای کددار" disabled={disabled||!warehouse} value={draft.catalogItemId} onChange={e=>change({catalogItemId:e.target.value,itemId:'',firstStockLot:''})}><option value="">انتخاب کالا</option>{catalog.map(i=><option key={i.catalogItemId} value={i.catalogItemId}>{i.code} — {i.itemName}</option>)}</select></label>
   {firstStock?<label>شمارهٔ واقعی Lot (اختیاری)<input aria-describedby="first-stock-lot-hint" disabled={disabled} value={draft.firstStockLot??''} onChange={e=>change({firstStockLot:e.target.value})}/></label>
    :<label>ردیف دقیق موجودی<select aria-label="ردیف دقیق موجودی" disabled={disabled||!rows.length} value={draft.itemId} onChange={e=>change({itemId:e.target.value})}><option value="">انتخاب ردیف برای اصلاح</option>{rows.map(i=><option key={i.id} value={i.id}>{i.lotNumber||'بدون Lot'} · {i.supplier||'بدون تأمین‌کننده'} · {formatLocalNumber(i.currentQuantity)} {i.unit} · {i.id}</option>)}</select></label>}
   <label>نوع اصلاح<select aria-label="نوع اصلاح" disabled={disabled||Boolean(unstocked)} value={firstStock?'increase':draft.direction} onChange={e=>change({direction:e.target.value})}><option value="decrease">کاهش</option><option value="increase">افزایش</option></select></label>
   <label>{firstStock?`ماندهٔ واقعی (${unstocked?.unit})`:'مقدار اصلاح'}<input aria-label={firstStock?'ماندهٔ واقعی':'مقدار اصلاح'} inputMode="decimal" disabled={detailsDisabled} value={draft.quantity} onChange={e=>change({quantity:e.target.value})}/></label>
   <label>دلیل اصلاح<textarea aria-label="دلیل اصلاح" maxLength={2000} disabled={detailsDisabled} value={draft.reason} onChange={e=>change({reason:e.target.value})}/></label>
  </div>
  {item&&<p>مانده فعلی ردیف: {formatLocalNumber(item.currentQuantity)} {item.unit} · کد: {item.code} · Lot: {item.lotNumber||'ثبت نشده'}</p>}
  {unstocked&&<div role="status"><p>{firstStock?'ماندهٔ ثبت‌شده صفر است. ماندهٔ واقعی شمارش‌شده و دلیل ثبت را وارد کنید.':'هنوز ردیف موجودی برای این کالا ثبت نشده است. پس از ثبت اولین ورود واقعی، می‌توانید ردیف را برای اصلاح انتخاب کنید.'}</p>
   {firstStock&&<p id="first-stock-lot-hint">اگر شمارهٔ واقعی را ندارید، فیلد را خالی بگذارید. مانده با وضعیت «Lot ثبت نشده» در انبار دیده می‌شود و برای تحویل مواد تزریق قابل انتخاب نیست.</p>}
   {unstocked.canOpenFirstReceipt&&onFirstReceipt&&<button type="button" className="secondary" disabled={disabled} onClick={()=>onFirstReceipt({warehouseId:unstocked.warehouseId,catalogItemId:unstocked.catalogItemId})}>{firstStock?'ثبت ورود انبار با Lot واقعی':'ثبت اولین موجودی'}</button>}
  </div>}
  {warehouse&&!warehouse.canAdjust&&<p>مجوز تأیید اصلاح این انبار برای شما فعال نیست.</p>}
  {preview&&!pending&&<div style={{marginTop:20}}><h3>بررسی پیش از ثبت</h3><p>{preview.code} — {preview.itemName} · Lot: {preview.lotNumber||'ثبت نشده'}</p><p>مانده پیش از اصلاح: {formatLocalNumber(preview.beforeQuantity)} {preview.unit}</p><p>مانده پس از اصلاح: {formatLocalNumber(preview.afterQuantity)} {preview.unit}</p><p>رزرو این ردیف: {formatLocalNumber(preview.reservedQuantity)} {preview.unit}</p><p>دلیل: {draft.reason}</p></div>}
  {pending&&<p>برای جلوگیری از ثبت دوباره، نتیجه همان درخواست را پیگیری کنید.</p>}
  {!pending&&!preview&&!unstocked&&warehouse?.canAdjust&&<p>برای فعال شدن ثبت، اطلاعات اصلاح را کامل کنید و پیش‌نمایش را بگیرید.</p>}
  <div className="form-actions" style={{flexWrap:'wrap'}}>
   {pending
    ? <button type="button" className="primary" disabled={busy} onClick={()=>void apply()}>پیگیری ثبت قبلی</button>
    : <>
      <button type="button" className="secondary" disabled={disabled||!valid} onClick={()=>void showPreview()}>پیش‌نمایش اصلاح</button>
      <button type="button" className="primary" disabled={disabled||!valid||!preview} onClick={()=>void apply()}>تأیید و ثبت اصلاح</button>
     </>}
   <button type="button" className="secondary" disabled={disabled} onClick={()=>{setPreview(null);void refresh().catch(e=>setError(e.message));}}>رفرش موجودی</button>
   <button type="button" className="secondary" disabled={disabled} onClick={()=>{localStorage.removeItem(storageKey);setDraft(blank);setPreview(null);setNotice('پیش‌نویس پاک شد.');}}>پاک کردن پیش‌نویس</button>
  </div>
 </section>;
}
