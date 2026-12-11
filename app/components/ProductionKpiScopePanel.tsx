"use client";
import {authorizedPrint} from '../lib/access-output-client.mjs';

import {ProductionPlanProgress} from './ProductionPlanProgress';
import {ReportSourceLink} from './ReportSourceLink';
import {useState,useEffect} from 'react';
import {useScopedProductionKpis,type ScopedPlan} from './useScopedProductionKpis';
import {SortableTable} from './SortableTable';
import {ProductionAchievement} from './ProductionAchievement';
import {canReadScopedKpis,scopeCaption,scopeLocation,scopeSheets,scopeRemaining,scopeAchievement,productResolutionLabel,scopeIssueLabel,defaultScopePlans,partialPeriodProductionMessage} from '../lib/report-plan-scope-client.mjs';
import {jalaliMonths} from '../lib/production-period.mjs';
import {downloadErpWorkbook} from '../lib/erp-workbook.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import type {PlanningScope} from '../lib/planning-workspace.mjs';
import '../production-kpi-scope.css';

const number=(v:number|null)=>v===null?'نامشخص':Number(v).toLocaleString('fa-IR');

export function ProductionKpiScopePanel({currentUser,revision,planningScope}:{currentUser?:{id:string;roleTitle?:string};revision?:unknown;planningScope?:PlanningScope}){
 const authorized=canReadScopedKpis(currentUser),state=useScopedProductionKpis(authorized,revision,planningScope),[exportError,setExportError]=useState('');
 useEffect(()=>{const saved=new Map<HTMLDetailsElement,boolean>();const before=()=>document.querySelectorAll<HTMLDetailsElement>('.production-kpi-scope .scope-definitions,.production-kpi-scope .scope-product-lineage').forEach(el=>{saved.set(el,el.open);el.open=true;});const after=()=>{saved.forEach((open,el)=>{el.open=open;});saved.clear();};window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);return()=>{window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);after();};},[]);
 const {data,scope,loading,error}=state;
 const periodStats=data?.unlinked_period_production;
 if(!authorized)return <p className="notice">گزارش برنامه ماهانه برای این حساب فعال نیست؛ گزارش کلین‌روم و جزئیات اجرایی دسترسی مستقل دارند.</p>;
 const ready=!!data&&!error;
 const exportWorkbook=async()=>{if(!ready||loading)return;try{setExportError('');const XLSX=await import('xlsx-js-style'),book=XLSX.utils.book_new();for(const sheet of scopeSheets(data)){const ws=XLSX.utils.aoa_to_sheet(sheet.rows);XLSX.utils.book_append_sheet(book,ws,sheet.name);}await downloadErpWorkbook(XLSX,book,`BPA-plan-scope-${scope?.period.replace('/','-')}.xlsx`);}catch{setExportError('ساخت اکسل انجام نشد؛ دوباره تلاش کنید.');}};
 const year=Number(scope?.period.slice(0,4)||1405),month=scope?.period.slice(5)||'01';
 const caption=data?scopeCaption(data):'';
 const linkedName=scope?.product_name;
 const card=(label:string,value:number|null,definition:string)=>data?<article className="panel" title={definition}><span>{label}</span><strong>{number(value)}</strong><small>{displayDigits(caption)}</small></article>:null;
 return <section className="production-kpi-scope" aria-label="برنامه و تولید هم‌دامنه">
  <div className="panel-head"><h2>برنامه و تولید هم‌دامنه</h2><div className="row-actions no-print"><button type="button" className="secondary" disabled={!ready||loading} onClick={exportWorkbook}>اکسل همه برنامه‌های دامنه</button><button type="button" className="secondary" disabled={!ready||loading} onClick={()=>void authorizedPrint()}>چاپ / ذخیره PDF دامنه</button></div></div>
  {planningScope&&<p className="form-hint">محصول و ماه از انتخاب بالای برنامه‌ریزی می‌آیند.{!planningScope.month&&" تا انتخاب ماه، گزارش ماه جاری تهران را نشان می‌دهد."}</p>}
  {scope&&!planningScope&&<div className="scope-controls no-print">
   <label>ماه برنامه<select name="kpiMonth" value={month} onChange={e=>state.select({period:`${year}/${e.target.value}`})}>{jalaliMonths.map((name,i)=><option key={name} value={String(i+1).padStart(2,'0')}>{name}</option>)}</select></label>
   <label>سال برنامه<select name="kpiYear" value={year} onChange={e=>state.select({period:`${e.target.value}/${month}`})}>{Array.from({length:401},(_,i)=>1200+i).map(y=><option key={y} value={y}>{y.toLocaleString('fa-IR',{useGrouping:false})}</option>)}</select></label>
   <label>محصول برنامه<select name="kpiProduct" value={linkedName?'linked-product-name':scope.product_id} onChange={e=>state.select({product_id:e.target.value})}><option value="">همه محصولات</option>{linkedName&&<option value="linked-product-name" disabled>{linkedName}</option>}{scope.product_id&&!data?.product_options.some((p:{id:string})=>p.id===scope.product_id)&&<option value={scope.product_id}>{scope.product_id}</option>}{data?.product_options.map((p:{id:string;name:string})=><option key={p.id} value={p.id}>{p.name} ({p.id})</option>)}</select></label>
   <label className="scope-overdue"><input name="kpiOverdue" type="checkbox" checked={scope.include_overdue} onChange={e=>state.select({include_overdue:e.target.checked})}/>شامل برنامه‌های فعال ماه‌های قبل</label>
  </div>}
  {loading&&<p role="status" className="form-hint">{data?"در حال به‌روزرسانی همین دامنه…":"در حال دریافت دامنه برنامه‌ها…"}</p>}
  {error&&<p role="alert">{error} <button type="button" onClick={state.retry}>تلاش دوباره</button>{!scope&&<button type="button" onClick={()=>state.select({})}>بازگشت به ماه جاری</button>}</p>}
  {exportError&&<p role="alert">{exportError}</p>}
  {ready&&<>
   <p className="scope-effective" data-scope={JSON.stringify(data.scope)}>{displayDigits(caption)}؛ تاریخ امروز: {displayDigits(data.as_of_date)}</p>
   {data.issues.length>0&&<div className="scope-warning" role="status"><b>{data.cohort_complete?'برخی داده‌های منبع نامشخص‌اند.':data.scope.product_name&&!data.plans.length?'تعلق هیچ ردیفی به این انتخاب تأیید نشد؛ جمع گزارش نامشخص است.':'دامنه کامل نیست؛ تعداد و جمع‌های زیر فقط زیرجمع برنامه‌های با عضویت مشخص هستند.'}</b><ul>{data.issues.map((issue:{plan_id:string;record_id?:string;reason:string},i:number)=><li key={i}>{issue.plan_id}{issue.record_id?` / ${issue.record_id}`:''}: {scopeIssueLabel(issue.reason)}</li>)}</ul></div>}
   {periodStats?.complete===false&&<p className="scope-warning" role="status">{partialPeriodProductionMessage}</p>}
   <div className="report-kpis scope-kpis">
    {card(data.cohort_complete?'هدف برنامه‌ها':'هدف برنامه‌های مشخص (جزئی)',data.target,data.definitions.target)}
    {card(data.cohort_complete?'خروج اعلام‌شده تجمعی':'خروج تجمعی برنامه‌های مشخص (جزئی)',data.produced,data.definitions.produced)}
    {card('تولید اعلام‌شده در ماه',data.produced_in_period,data.definitions.produced_in_period)}
    {card('مانده برنامه',scopeRemaining(data.target,data.produced,data.cohort_complete),data.definitions.produced)}
    {periodStats&&(periodStats.record_count>0||(periodStats.complete&&periodStats.module_record_count>0))&&card('آمار تولید بدون اتصال به برنامه',periodStats.produced,'ثبت آمار محصول در همین ماه که به شناسه برنامه وصل نشده است؛ با خروج اعلامی برنامه‌ها جمع نمی‌شود.')}
    {periodStats&&periodStats.module_record_count>0&&card('سالم ماژول‌های مونتاژ',periodStats.module_healthy,'جمع تعداد سالم ثبت‌های ماژول در همین ماه؛ خروجی مرحله‌ای است و محصول نهایی نیست.')}
   </div>
   <ProductionPlanProgress plans={defaultScopePlans(data.plans)}/>
   <div className="scope-achievement">تحقق دامنه: <ProductionAchievement target={data.target} produced={data.produced} complete={data.cohort_complete}/></div>
   <nav className="scope-links no-print" aria-label="همین دامنه در گزارش‌های دیگر">{[['reports','گزارش برنامه و تولید'],['ppc','مرکز PPC'],['progress','پیشرفت برنامه‌ها']].map(([view,label])=><a key={view} href={scopeLocation(view,data.scope)}>{label}</a>)}</nav>
   <details className="scope-definitions"><summary>تعریف شاخص‌ها و تفاوت با آمار کلین‌روم</summary>{Object.entries(data.definitions).map(([key,value])=><p key={key}>{String(value)}</p>)}<p>آمار کلین‌روم بر مبنای ثبت تولید در بازه دلخواه و تعداد روزهای بسته‌بندی است؛ اینجا گروه برنامه‌های ماه منتخب و خروج اعلامی همان برنامه‌ها بررسی می‌شود. تفاوت دامنه‌ها الزاماً مغایرت تولید نیست.</p><a href={'?'+new URLSearchParams({view:'reports',report:'cleanroom',from:data.scope.start})}>مشاهده گزارش مستقل کلین‌روم</a></details>
   <small className="scope-export-order no-print">ترتیب اکسل: ماه جدیدتر، سپس کد برنامه.</small><div className="responsive-table scope-table"><SortableTable aria-label="برنامه‌های دامنه"><caption>همه برنامه‌های دامنه؛ {displayDigits(caption)}</caption><thead><tr><th>برنامه / محصول</th><th>ماه و وضعیت دامنه</th><th>هدف</th><th>خروج تجمعی</th><th>تولید ماه</th><th>مانده</th><th>تحقق</th><th title={data.definitions.today_produced}>امروز ({displayDigits(data.as_of_date)})</th><th title={data.definitions.scrap}>ضایعات تجمعی</th></tr></thead><tbody>{defaultScopePlans(data.plans).map((p:ScopedPlan)=><tr key={p.id} data-plan-id={p.id}><td data-sort-value={p.plan_code||p.id}><b>{p.product_name||p.product_id||'محصول نامشخص'}</b><small><ReportSourceLink kind="plan" id={p.id}>{p.plan_code||p.id}</ReportSourceLink>؛ {p.id}</small><details className="scope-product-lineage"><summary>{productResolutionLabel(p.product_resolution)}</summary><small>شناسه محصول: {p.product_id||"نامشخص"}؛ BOM برنامه: {p.product_lineage?.parent_bom_revision_id||"ثبت نشده"}</small>{p.product_lineage?.child_orders.map(o=><small key={o.order_id}>دستور {o.order_id}؛ BOM {o.bom_revision_id||"نامشخص"}؛ محصول {o.product_id||"نامشخص"}</small>)}</details></td><td data-sort-value={`${p.period}/01`}>{displayDigits(p.period)}{p.overdue&&<b className="scope-overdue-badge">معوقه</b>}{p.product_lineage?.child_orders.length===0&&<small className="table-subline status pending" role="status" data-plan-order-warning>بدون دستور تولید؛ صدور دستور را بررسی کنید.</small>}</td><td data-sort-value={p.target??"نامشخص"}>{number(p.target)}</td><td data-sort-value={p.produced??"نامشخص"}>{number(p.produced)}</td><td data-sort-value={p.produced_in_period??"نامشخص"}>{number(p.produced_in_period)}</td><td data-sort-value={scopeRemaining(p.target,p.produced)??"نامشخص"}>{number(scopeRemaining(p.target,p.produced))}</td><td data-sort-value={scopeAchievement(p.target,p.produced)??"نامشخص"}><ProductionAchievement target={p.target} produced={p.produced}/></td><td data-sort-value={p.today_produced??"نامشخص"}>{number(p.today_produced)}</td><td data-sort-value={p.scrap??"نامشخص"}>{number(p.scrap)}</td></tr>)}</tbody></SortableTable>{!data.plans.length&&<p>{data.cohort_complete?'برنامه فعالی در این دامنه ثبت نشده است.':'برنامه با عضویت قطعی در این دامنه یافت نشد؛ مسائل منبع را بررسی کنید.'}</p>}</div>
  </>}
 </section>;
}
