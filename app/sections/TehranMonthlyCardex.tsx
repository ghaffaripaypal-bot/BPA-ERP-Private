"use client";
import {DraftForm,useDraftState} from "../components/FormDraft";
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {permissionAllows} from '../lib/access-policy.mjs';
import {authorizedPrint} from '../lib/access-output-client.mjs';
import {downloadErpWorkbook} from '../lib/erp-workbook.mjs';
import './tehran-monthly-cardex.css';

type Material='PC'|'ABS';
type Mass={status:string;kg:number|null;reason?:string};
type Summary={knownKg:number|null;totalKg:number|null;unknownEvents?:number};
type Production={id:string;sourceId:string;kind:string;date:string;productName:string;productCode:string|null;bomRevisionId:string;bomRevisionNo:number|null;quantity:number|null;unit:string;PC:Mass;ABS:Mass;source:{file:string;sha256:string;page:number;bom:string}|null};
type Injection={id:string;sourceId:string;date:string;material:Material|'OTHER'|null;materialCode?:string;massKg:number|null;knownMassKg?:number;weightBasis?:string;reason?:string};
type LineScrap={id:string;sourceId:string;date:string;part?:string;kind:string;quantity:number|null;unit:string;massKg:null;overlap:boolean;reason?:string};
type Report={scope:{month:string;label:string;start:string;end:string};partial:boolean;policy:{monthlyQCIncludesDaily:boolean;monthlyAggregateAddedToDaily:boolean};sourceStatus:{monthlyQC:string};production:Production[];injectionScrap:Injection[];lineScrap:LineScrap[];issues:{code:string;sourceId:string;reason:string}[];definitions:{production:string;mass:string;scrap:string};totals:Record<'production'|'injection'|'line'|'dailyWasteSubtotal'|'wasteTotal'|'accountingConsumption',Record<Material,Summary>>};
type ReportUser={id?:string;roleTitle?:string;permissions?:{viewId:string;canView?:number|boolean;canExport?:number|boolean;canPrint?:number|boolean}[]};
const format=(value:number|null|undefined)=>value==null?'نامشخص':value.toLocaleString('fa-IR',{maximumFractionDigits:9});
const kilograms=(value:number|null|undefined)=>value==null?'نامشخص':format(value)+' کیلوگرم';
function reportBody(body:unknown):Report{
 const report=(body as {report?:Report})?.report;
 if(!report||typeof report.scope?.month!=='string'||!Array.isArray(report.production)||!Array.isArray(report.injectionScrap)||!Array.isArray(report.lineScrap)||!Array.isArray(report.issues)||!report.totals?.wasteTotal||!report.totals?.accountingConsumption||!report.totals?.dailyWasteSubtotal||report.policy?.monthlyQCIncludesDaily!==true||report.policy.monthlyAggregateAddedToDaily!==false||!report.sourceStatus?.monthlyQC)throw Error('پاسخ کامل گزارش دریافت نشد.');
 return report;
}
export function TehranMonthlyCardex({user}:{user?:ReportUser}){
 const [month,setMonth]=useDraftState('tehran-monthly-cardex', "month", ''),[requestedMonth,setRequestedMonth]=useState(''),[reload,setReload]=useState(0);
 const [report,setReport]=useState<Report|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[outputBusy,setOutputBusy]=useState(false);
 const generation=useRef(0),selectedReport=useRef<Report|null>(null);
 const mayExport=Boolean(user&&permissionAllows(user,'reports','export')),mayPrint=Boolean(user&&permissionAllows(user,'reports','print'));
 useEffect(()=>{
  const controller=new AbortController(),current=++generation.current;
  setReport(null);selectedReport.current=null;setLoading(true);setError('');
  const query=new URLSearchParams(requestedMonth?{month:requestedMonth}:{});
  void fetch('/api/tehran-monthly-cardex'+(query.size?'?'+query:''),{cache:'no-store',signal:controller.signal}).then(async response=>{
   const body=await response.json();if(!response.ok)throw Error(body.error||'دریافت گزارش انجام نشد.');const next=reportBody(body);
   if(controller.signal.aborted||generation.current!==current)return;
   selectedReport.current=next;setReport(next);setMonth(current=>current||next.scope.month);
  }).catch(cause=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'دریافت گزارش انجام نشد.');})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[requestedMonth,reload]);
 const applyMonth=(event:FormEvent)=>{event.preventDefault();setRequestedMonth(month);setReload(value=>value+1);};
 const output=async(purpose:'export'|'print')=>{
  const current=generation.current,saved=selectedReport.current;if(!saved||outputBusy||!(purpose==='export'?mayExport:mayPrint))return;
  setOutputBusy(true);setError('');
  try{
   const response=await fetch('/api/tehran-monthly-cardex?'+new URLSearchParams({month:saved.scope.month,purpose}),{cache:'no-store'}),body=await response.json();
   if(!response.ok)throw Error(body.error||'دریافت خروجی گزارش انجام نشد.');const fresh=reportBody(body);
   if(generation.current!==current||selectedReport.current!==saved)return;
   if(purpose==='print'){
    selectedReport.current=fresh;setReport(fresh);await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    if(generation.current===current)await authorizedPrint('reports');
   }else{
    const XLSX=await import('xlsx-js-style'),book=XLSX.utils.book_new();
    const sheet=(name:string,values:(string|number|null)[][])=>XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(values),name);
    sheet('دامنه',[['گزارش','کاردکس ماهانه تهران'],['ماه',fresh.scope.label],['شروع',fresh.scope.start],['پایان انحصاری',fresh.scope.end],['مبنای تولید',fresh.definitions.production],['مبنای مصرف',fresh.definitions.mass],['حدود ضایعات',fresh.definitions.scrap],['قاعده QC ماهانه','تجمیع کل شامل ضایعات روزانه؛ دوباره با روزانه جمع نمی‌شود.']]);
    sheet('تولید و مواد',[['شناسه منبع','تاریخ','محصول','کد محصول','شناسه BOM','نسخه BOM','تعداد محصول','وزن PC کیلوگرم','وزن ABS کیلوگرم','فایل منبع','صفحه','هش منبع'],...fresh.production.map(row=>[row.sourceId,row.date,row.productName,row.productCode||'نامشخص',row.bomRevisionId,row.bomRevisionNo,row.quantity,row.PC.kg??'نامشخص',row.ABS.kg??'نامشخص',row.source?.file||'نامشخص',row.source?.page??null,row.source?.sha256||''])]);
    sheet('ضایعات تزریق',[['شناسه منبع','تاریخ','کد ماده','گروه','وزن کیلوگرم','اجزای معلوم کیلوگرم','مبنای وزن','حدود'],...fresh.injectionScrap.map(row=>[row.sourceId,row.date,row.materialCode||'نامشخص',row.material==='OTHER'?'خارج PC/ABS':row.material||'نامشخص',row.massKg??'نامشخص',row.knownMassKg??null,row.weightBasis==='registered-kg'?'وزن‌های صریح ثبت‌شده':row.weightBasis==='formula-v1'?'فرمول معتبر تزریق':'نامشخص',row.reason||'ضایعات قطعه، راهگاه و دورریز؛ هرکدام یک بار'])]);
    sheet('ضایعات خط',[['شناسه منبع','تاریخ','نوع','قطعه','تعداد','واحد','وزن','هم‌پوشانی','حدود'],...fresh.lineScrap.map(row=>[row.sourceId,row.date,row.kind,row.part||'نامشخص',row.quantity,row.unit,'نامشخص',row.overlap?'نامشخص':'فاقد سند دفع یکتا',row.reason||'وزن قطعه مشخص نیست'])]);
    sheet('جمع و ابهام',[['ماده','ضایعات روزانه معلوم کیلوگرم','ضایعات نهایی ماهانه','مصرف فرمولی + ضایعات روزانه معلوم کیلوگرم','مصرف نهایی ماهانه کیلوگرم'],...(['PC','ABS'] as const).map(material=>[material,fresh.totals.dailyWasteSubtotal[material].knownKg,fresh.totals.wasteTotal[material].totalKg??'نامشخص',fresh.totals.accountingConsumption[material].knownKg,fresh.totals.accountingConsumption[material].totalKg??'نامشخص']),['کد ابهام','شناسه منبع','علت'],...fresh.issues.map(row=>[row.code,row.sourceId,row.reason])]);
    if(generation.current===current)await downloadErpWorkbook(XLSX,book,'کاردکس-تهران-'+fresh.scope.month.replace('/','-')+'.xlsx','reports');
   }
  }catch(cause){if(generation.current===current)setError(cause instanceof Error?cause.message:'دریافت خروجی انجام نشد.');}
  finally{setOutputBusy(false);}
 };
 return <section className="tehran-monthly-cardex" data-tehran-monthly-cardex data-output-scope="reports" dir="rtl" aria-label="کاردکس ماهانه تهران">
  <div className="tehran-cardex-heading"><div><h2>کاردکس ماهانه تهران</h2><p>مصرف فرمولی / حسابداری محصول بسته‌بندی‌شده؛ این گزارش برداشت جدیدی از موجودی انجام نمی‌دهد.</p></div>
   <div className="row-actions no-print"><button type="button" className="secondary" disabled={!report||loading||outputBusy||!mayExport} onClick={()=>void output('export')}>اکسل گزارش</button><button type="button" className="secondary" disabled={!report||loading||outputBusy||!mayPrint} onClick={()=>void output('print')}>چاپ گزارش</button></div></div>
  <DraftForm draftId={'tehran-monthly-cardex'} data-no-unsaved-guard="true" className="tehran-cardex-filter no-print" onSubmit={applyMonth}><label>ماه گزارش<input value={month} placeholder="1405/08" inputMode="numeric" dir="ltr" onChange={event=>setMonth(event.target.value)} required/></label><button type="submit" className="secondary" disabled={loading||outputBusy}>نمایش ماه</button><button type="button" className="secondary" disabled={loading||outputBusy} onClick={()=>setReload(value=>value+1)}>تازه‌سازی گزارش</button></DraftForm>
  {loading&&<p role="status">در حال دریافت منابع گزارش…</p>}{error&&<p className="notice" role="alert">{error}</p>}
  {report&&<><p className="tehran-cardex-scope">{report.scope.label} · از <bdi>{report.scope.start}</bdi> تا پیش از <bdi>{report.scope.end}</bdi> · {report.definitions.production}</p>
   <p>{report.definitions.mass}</p><div className="tehran-cardex-totals">{(['PC','ABS'] as const).map(material=><article className="panel" key={material}><h3>{material}</h3><p>ضایعات روزانه، جمع معلوم: <strong>{kilograms(report.totals.dailyWasteSubtotal[material].knownKg)}</strong></p><p>ضایعات نهایی ماهانه: <strong>{kilograms(report.totals.wasteTotal[material].totalKg)}</strong></p><p>زیرجمع حسابداری مستند: <strong>{kilograms(report.totals.accountingConsumption[material].knownKg)}</strong></p><p>مصرف حسابداری نهایی: <strong>{kilograms(report.totals.accountingConsumption[material].totalKg)}</strong></p><small>زیرجمع مستند از تولید فرمولی و جزئیات معلوم روزانه است؛ مصرف نهایی تا ثبت تجمیع کل QC ماهانه نامشخص می‌ماند.</small></article>)}</div>
   <h3>تولید شناسایی‌شده در بسته‌بندی</h3><div className="tehran-cardex-table"><table><thead><tr><th>محصول / منبع</th><th>تاریخ</th><th>تعداد محصول</th><th>PC کیلوگرم</th><th>ABS کیلوگرم</th><th>فرمول</th></tr></thead><tbody>{report.production.map(row=><tr key={row.id}><td>{row.productName}<small><bdi>{row.sourceId}</bdi></small></td><td><bdi>{row.date}</bdi></td><td>{format(row.quantity)}</td><td title={row.PC.reason}>{format(row.PC.kg)}</td><td title={row.ABS.reason}>{format(row.ABS.kg)}</td><td><details><summary>جزئیات منبع</summary><p><bdi>{row.productCode||'نامشخص'}</bdi> · <bdi>{row.bomRevisionId||'نامشخص'}</bdi> · نسخه {format(row.bomRevisionNo)}</p>{row.source?<p><bdi>{row.source.file}</bdi> · صفحه {format(row.source.page)} · <bdi>{row.source.bom}</bdi><small><bdi>{row.source.sha256}</bdi></small></p>:<p>مرجع کامل وزن مشخص نیست.</p>}</details></td></tr>)}</tbody></table>{!report.production.length&&<p>ثبت بسته‌بندی قطعی در این ماه وجود ندارد؛ ابهام‌های انتساب جدا گزارش می‌شوند.</p>}</div>
   <h3>ضایعات ثبت‌شده تزریق</h3><div className="tehran-cardex-table"><table><thead><tr><th>منبع</th><th>تاریخ</th><th>ماده</th><th>وزن کیلوگرم</th><th>حدود</th></tr></thead><tbody>{report.injectionScrap.map(row=><tr key={row.id}><td><bdi>{row.sourceId}</bdi></td><td><bdi>{row.date}</bdi></td><td><bdi>{row.materialCode||'نامشخص'}</bdi><small>{row.material==='OTHER'?'خارج از PC/ABS':row.material||'نامشخص'}</small></td><td>{format(row.massKg)}{row.massKg===null&&Number(row.knownMassKg)>0&&<small>اجزای معلوم: {kilograms(row.knownMassKg)}</small>}</td><td>{row.reason||(row.weightBasis==='registered-kg'?'وزن‌های صریح ثبت‌شده؛ هر جزء یک بار':'قطعات معیوب + راهگاه + دورریز اضافه؛ هرکدام یک بار')}</td></tr>)}</tbody></table></div>
   <h3>ضایعات روزانهٔ کارکرد و کنترل حین تولید</h3><div className="tehran-cardex-table"><table><thead><tr><th>منبع</th><th>تاریخ</th><th>قطعه</th><th>مقدار / واحد</th><th>وزن و هم‌پوشانی</th></tr></thead><tbody>{report.lineScrap.map(row=><tr key={row.id}><td><bdi>{row.sourceId}</bdi></td><td><bdi>{row.date}</bdi></td><td>{row.part||'نامشخص'}</td><td>{format(row.quantity)} {row.unit}</td><td>وزن نامشخص{row.overlap?' · احتمال هم‌پوشانی':''}<small>{row.reason||'وزن قطعه و سند دفع یکتا مشخص نیست.'}</small></td></tr>)}</tbody></table></div>
   <article className="notice"><h3>تجمیع ماهانه QC</h3><p>{report.definitions.scrap}</p></article>
   {report.partial&&<p className="notice">جمع نهایی ماهانه نامشخص است؛ جزئیات روزانه برای بررسی و تطبیق حفظ شده‌اند و دوباره به تجمیع کل QC اضافه نمی‌شوند.</p>}
   {!!report.issues.length&&<details><summary>ابهام‌ها و حدود منابع ({format(report.issues.length)})</summary><ul>{report.issues.map((row,index)=><li key={row.code+row.sourceId+index}><bdi>{row.sourceId}</bdi>: {row.reason}</li>)}</ul></details>}
  </>}
 </section>;
}
