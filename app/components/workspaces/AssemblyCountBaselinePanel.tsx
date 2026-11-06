"use client";
import {useEffect,useState} from 'react';
import {formatBusinessDate,formatLocalNumber} from '../../lib/locale-format.mjs';

type Manifest=Record<string,unknown> & {sourceSha256:string;documentDate:string;rows:unknown[]};
type PreviewRow={sourceRow:number;sourceName:string;catalogCode:string;catalogName:string;unit:string;quantity:number;family:string;kind:string;stageName:string};
type Preview={previewToken:string;zeroCountId:string;zeroCountNo?:string;warehouseId:string;documentDate:string;sourceSha256:string;sourceRowCount:number;sourceQtyChecksum:number;rows:PreviewRow[];oldPhysicalCount:number;oldCurrentTotal:number;warnings:string[]};
type Pending={key:string;body:{action:'apply';manifest:Manifest;reason:string;previewToken:string};preview:Preview};
type Draft={fileName:string;manifest:Manifest|null;reason:string;pending:Pending|null};
const familyLabels:Record<string,string>={trocar:'تروکار',stapler:'استپلر',clips:'کلیپس'};
const kindLabels:Record<string,string>={raw:'قطعه',module:'ماژول',ready:'آماده'};
const empty:Draft={fileName:'',manifest:null,reason:'',pending:null};
function isManifest(value:unknown):value is Manifest{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const row=value as Record<string,unknown>;
 return row.format==='bpa-erp-approved-corrected-baseline-v1'&&typeof row.sourceSha256==='string'&&/^[a-f0-9]{64}$/i.test(row.sourceSha256)&&typeof row.documentDate==='string'&&Array.isArray(row.rows)&&row.rows.length===105;
}
export function AssemblyCountBaselinePanel({userId,zeroCountId,zeroCountNo,warehouseId,canApprove,onApplied}:{userId:string;zeroCountId:string;zeroCountNo:string;warehouseId:string;canApprove:boolean;onApplied:()=>Promise<void>}){
 const storageKey=`bpa-assembly-count-baseline:${userId}:${zeroCountId}`;
 const [draft,setDraft]=useState<Draft>(empty),[preview,setPreview]=useState<Preview|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[invalidFile,setInvalidFile]=useState(false);
 const validPreview=(value:unknown,manifest:Manifest):value is Preview=>{
  if(!value||typeof value!=='object')return false;
  const row=value as Preview;
  return typeof row.previewToken==='string'&&Boolean(row.previewToken)&&row.zeroCountId===zeroCountId&&row.warehouseId===warehouseId&&(!row.zeroCountNo||row.zeroCountNo===zeroCountNo)&&row.documentDate===manifest.documentDate&&row.sourceSha256===manifest.sourceSha256&&row.sourceRowCount===105&&row.sourceQtyChecksum===215910&&row.oldCurrentTotal===0&&Number.isSafeInteger(row.oldPhysicalCount)&&row.oldPhysicalCount>=0&&Array.isArray(row.warnings)&&row.warnings.every(w=>typeof w==='string')&&Array.isArray(row.rows)&&row.rows.length===105&&row.rows.every(r=>r&&Number.isSafeInteger(r.sourceRow)&&Number.isFinite(r.quantity)&&r.quantity>=0&&['sourceName','catalogCode','catalogName','unit','family','kind','stageName'].every(k=>typeof r[k as keyof PreviewRow]==='string'));
 };
 useEffect(()=>{
  try{
   const raw=localStorage.getItem(storageKey);
   if(raw){const saved=JSON.parse(raw) as Draft;
    if(typeof saved.fileName!=='string'||typeof saved.reason!=='string'||saved.manifest!==null&&!isManifest(saved.manifest))throw Error('invalid draft');
    if(saved.pending&&(!saved.manifest||!saved.pending.body||saved.pending.body.action!=='apply'||typeof saved.pending.key!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(saved.pending.key)||saved.pending.body.reason!==saved.reason.trim()||JSON.stringify(saved.pending.body.manifest)!==JSON.stringify(saved.manifest)||saved.pending.body.previewToken!==saved.pending.preview?.previewToken||!isManifest(saved.pending.body.manifest)||!validPreview(saved.pending.preview,saved.manifest)))throw Error('invalid pending');
    setDraft(saved);if(saved.pending)setPreview(saved.pending.preview);setNotice('پیش‌نویس ذخیره‌شده بازیابی شد.');
   }
  }catch{setError('پیش‌نویس قابل بازیابی نیست؛ نسخه ذخیره‌شده حفظ شد.');}
  setReady(true);
 // The parent keys the panel by user and approved zero document.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[storageKey]);
 function save(next:Draft){localStorage.setItem(storageKey,JSON.stringify(next));setDraft(next);}
 async function upload(file:File|undefined){
  if(!file)return;setError('');setNotice('');setPreview(null);setBusy(true);
  try{if(!file.name.toLowerCase().endsWith('.json')||file.size>1024*1024)throw Error('فقط فایل JSON مصوب تولیدشده از Corrected با حجم حداکثر یک مگابایت پذیرفته می‌شود.');const manifest:unknown=JSON.parse(await file.text());if(!isManifest(manifest))throw Error('فایل JSON مصوب ۱۰۵ ردیفی معتبر نیست. فایل اصلی Excel را بارگذاری نکنید.');save({...draft,fileName:file.name,manifest,pending:null});setInvalidFile(false);}catch(e){setInvalidFile(true);setError(e instanceof SyntaxError?'محتوای فایل JSON خوانا نیست.':e instanceof Error?e.message:'بارگذاری فایل انجام نشد.');}finally{setBusy(false);}
 }
 async function showPreview(){
  if(!draft.manifest||!draft.reason.trim()||!canApprove)return;setBusy(true);setError('');setPreview(null);
  try{const response=await fetch('/api/assembly-count-baseline',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'preview',manifest:draft.manifest,reason:draft.reason.trim()})}),body=await response.json();if(!response.ok)throw Error(body.error||'پیش‌نمایش شمارش دریافت نشد.');if(!validPreview(body.preview,draft.manifest))throw Error('پیش‌نمایش با سند صفر، منبع و شمارش انتخاب‌شده مطابقت ندارد؛ ثبت انجام نشد.');setPreview(body.preview);}catch(e){setError(e instanceof Error?e.message:'پیش‌نمایش انجام نشد.');}finally{setBusy(false);}
 }
 async function apply(){
  if(!canApprove||!draft.manifest||!draft.pending&&!preview)return;setBusy(true);setError('');
  try{
   const operation:Pending=draft.pending||{key:crypto.randomUUID(),body:{action:'apply',manifest:draft.manifest,reason:draft.reason.trim(),previewToken:preview!.previewToken},preview:preview!};
   save({...draft,pending:operation});
   const response=await fetch('/api/assembly-count-baseline',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':operation.key},body:JSON.stringify(operation.body)}),body=await response.json();
   if(!response.ok){if(response.headers.get('Idempotency-Status')==='rejected'){save({...draft,pending:null});setPreview(null);}throw Error(body.error||'نتیجه ثبت مشخص نیست؛ ثبت قبلی را پیگیری کنید.');}
   const receipt=body.receipt,rowCount=Array.isArray(receipt?.rows)?receipt.rows.length:receipt?.rows;
   if(!receipt||typeof receipt.id!=='string'||!receipt.id||typeof receipt.countNo!=='string'||!receipt.countNo||receipt.zeroCountId!==zeroCountId||receipt.sourceSha256!==operation.body.manifest.sourceSha256||receipt.countDate!==operation.body.manifest.documentDate||rowCount!==105)throw Error('رسید معتبر دریافت نشد؛ برای جلوگیری از ثبت تکراری، همان درخواست را پیگیری کنید.');
   localStorage.removeItem(storageKey);setDraft(empty);setPreview(null);setNotice(`مبنای شمارش با سند ${receipt.countNo} و ۱۰۵ ردیف ثبت شد.`);await onApplied();
  }catch(e){setError(e instanceof Error?e.message:'نتیجه ثبت مشخص نیست؛ ثبت قبلی را پیگیری کنید.');}finally{setBusy(false);}
 }
 const locked=busy||!ready||!canApprove||Boolean(draft.pending);
 return <section className="panel no-print" dir="rtl" aria-label="ادامه شمارش مصوب مونتاژ" style={{padding:20,minWidth:0,marginTop:20}}>
  <h3>ثبت مبنای ۱۰۵ ردیفی شمارش مونتاژ</h3>
  <p>ادامهٔ سند صفر تأییدشده: <bdi>{zeroCountNo}</bdi></p>
  <p>فقط فایل JSON مصوب تولیدشده از شیت Corrected و اتصال کدهای واقعی را انتخاب کنید. ردیف‌ها برای بررسی نمایش داده می‌شوند؛ تغییر کد یا مقدار در این فرم انجام نمی‌شود.</p>
  {!canApprove&&<p role="note">مجوز تأیید این انبار برای شما فعال نیست.</p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <div style={{display:'grid',gap:14,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,280px),1fr))'}}>
   <label>فایل JSON مصوب Corrected<input aria-label="فایل JSON مصوب Corrected" type="file" accept=".json,application/json" disabled={locked} onChange={e=>void upload(e.target.files?.[0])}/></label>
   <label>دلیل ثبت مبنای شمارش<textarea aria-label="دلیل ثبت مبنای شمارش" maxLength={2000} disabled={locked} value={draft.reason} onChange={e=>{try{save({...draft,reason:e.target.value});setPreview(null);setError('');setNotice('');}catch{setError('ذخیره پیش‌نویس روی دستگاه ممکن نیست.');}}}/></label>
  </div>
  {draft.manifest&&<div><p>فایل انتخابی: <bdi>{draft.fileName}</bdi></p><p>تاریخ سند از فایل: {formatBusinessDate(draft.manifest.documentDate)}</p><p style={{overflowWrap:'anywhere'}}>هش منبع: <bdi>{draft.manifest.sourceSha256}</bdi></p></div>}
  <div className="row-actions" style={{display:'flex',flexWrap:'wrap',gap:12,marginTop:16}}>
   <button type="button" disabled={locked||invalidFile||!draft.manifest||!draft.reason.trim()} onClick={()=>void showPreview()}>پیش‌نمایش ۱۰۵ ردیف</button>
   <button type="button" disabled={locked} onClick={()=>{localStorage.removeItem(storageKey);setDraft(empty);setPreview(null);setInvalidFile(false);setError('');setNotice('پیش‌نویس پاک شد.');}}>پاک کردن پیش‌نویس شمارش</button>
  </div>
  {preview&&<div style={{marginTop:20,minWidth:0}}>
   <h4>پیش‌نمایش بررسی‌شدهٔ سرور</h4><p>تاریخ سند: {formatBusinessDate(preview.documentDate)} · ردیف‌های جدید: {formatLocalNumber(preview.sourceRowCount)}</p>
   <p>جمع کنترلی: {formatLocalNumber(preview.sourceQtyChecksum)}</p><p>جمع کنترلی ردیف‌های ناهمگون؛ تعداد محصول نهایی نیست.</p>
   <p>ردیف‌های قبلی محفوظ: {formatLocalNumber(preview.oldPhysicalCount)} · مانده فعلی ردیف‌های قبلی: {formatLocalNumber(preview.oldCurrentTotal)}</p>
   {preview.warnings.map((warning,index)=><p key={index} role="note">{warning}</p>)}
   <div style={{overflowX:'auto',maxHeight:460}}><table aria-label="ردیف‌های مبنای شمارش مصوب" style={{minWidth:950,width:'100%'}}><thead><tr><th>ردیف منبع</th><th>نام منبع</th><th>کد کالا</th><th>نام کاتالوگ</th><th>مقدار</th><th>واحد</th><th>خانواده</th><th>نوع</th><th>مرحله</th></tr></thead><tbody>{preview.rows.map(row=><tr key={row.sourceRow}><td>{formatLocalNumber(row.sourceRow)}</td><td>{row.sourceName}</td><td><bdi>{row.catalogCode}</bdi></td><td>{row.catalogName}</td><td>{formatLocalNumber(row.quantity)}</td><td>{row.unit}</td><td>{familyLabels[row.family]||row.family}</td><td>{kindLabels[row.kind]||row.kind}</td><td>{row.stageName||'—'}</td></tr>)}</tbody></table></div>
   <p>دلیل ثبت: {draft.pending?.body.reason||draft.reason}</p>
   {!draft.pending&&<button type="button" disabled={busy||!canApprove} onClick={()=>void apply()}>تأیید و ثبت مبنای شمارش</button>}
  </div>}
  {draft.pending&&<div><p>نتیجهٔ همان درخواست ذخیره‌شده را پیگیری کنید؛ فایل و مقادیر آن تا تعیین نتیجه ثابت می‌مانند.</p><button type="button" disabled={busy||!canApprove} onClick={()=>void apply()}>پیگیری ثبت مبنای قبلی</button></div>}
 </section>;
}
