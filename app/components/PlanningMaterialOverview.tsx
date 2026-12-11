"use client";
import {useEffect,useId,useRef,useState,type ReactNode,type ComponentType} from 'react';
import {formatStockQuantity as number} from '../lib/stock-quantity.mjs';
import {planDeadline} from '../lib/production-plan-deadline.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {PreproductionDetailPanel,type PlanShortage} from './ProductionPlanShortage';
import type {PreproductionDetail} from '../server/production-plan-shortage-response';
import type {ProductionPlanRecord} from './workspaces/WorkspaceTypes';

const valid=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
export const planningMaterialDate=(value:string,today:string)=>displayDigits(planDeadline(value,today).date)||'نامشخص';
export function planningMaterialState(summary:PlanShortage|undefined,unavailable=false):State {
  if(unavailable||!summary?.complete||!Array.isArray(summary.lines)||summary.lines.some(line=>!line||!valid(line.shortage)||typeof line.itemName!=='string'||!line.itemName.trim()||typeof line.unit!=='string'||!line.unit.trim()))return 'unknown';
  return summary.lines.some(line=>line.shortage!>0)?'shortage':'ok';
}
const labels={shortage:'دارای کسری',ok:'بدون کسری',unknown:'نیازمند بررسی'};
type State=keyof typeof labels;
export function PlanningMaterialDialog({title,onClose,children,footer}:{title:string;onClose:()=>void;children:ReactNode;footer?:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null),heading=useId();
  useEffect(()=>{
    const dialog=ref.current;if(!dialog)return;
    const previous=document.activeElement as HTMLElement|null;
    dialog.showModal();
    return ()=>{dialog.close();if(previous?.isConnected)previous.focus();};
  },[]);
  return <dialog ref={ref} className="planning-material-dialog" aria-labelledby={heading} onCancel={event=>{event.preventDefault();onClose();}}>
    <header><div><p className="eyebrow">جزئیات نیاز و علت</p><h2 id={heading}>{title}</h2></div><button type="button" className="secondary" onClick={onClose} aria-label="بستن جزئیات و بازگشت به فهرست">×</button></header>
    <div className="planning-material-dialog-body">{children}</div>
    <footer><small>بازکردن جزئیات، موجودی و تخصیص را تغییر نمی‌دهد.</small>{footer||<button type="button" className="secondary" onClick={onClose}>بستن جزئیات</button>}</footer>
  </dialog>;
}
export function PlanningMaterialCards({counts,loading=false}:{counts:Record<State,number>;loading?:boolean}) {
  return <div className="planning-material-kpis" aria-label="خلاصهٔ وضعیت مواد در فهرست">
    {(['shortage','ok','unknown'] as const).map(state=><article key={state} className={'planning-material-kpi '+state}><span><i aria-hidden="true"/>{labels[state]}</span><strong>{loading?'—':number(counts[state])}</strong><small>{loading?'در انتظار محاسبهٔ معتبر':state==='shortage'?'نیازمند تأمین مواد':state==='ok'?'محاسبهٔ کامل در همین مبنا':'نامشخص، به معنی کسری صفر نیست'}</small></article>)}
  </div>;
}
function Badge({state}:{state:State}) {return <span className={'planning-material-badge '+state}>{state==='shortage'?'! ':state==='ok'?'✓ ':'؟ '}{labels[state]}</span>;}
function CoverageNotes({summary}:{summary?:PlanShortage}) {
  const names=[...new Set((summary?.issues??[]).filter(issue=>/پیش‌تولید/.test(issue?.reason||'')).map(issue=>issue.itemName).filter((name):name is string=>Boolean(name&&name.trim())))];
  if(!names.length)return null;
  return <small>{names.join('، ')} · پوشش این پیش‌تولید نامشخص است و در عدد ردیف‌ها فرض نشده</small>;
}
function Quantity({value,unit}:{value:unknown;unit:string}) {return <>{valid(value)?<><bdi>{number(value)}</bdi> <small>{unit}</small></>:'نامشخص'}</>;}
export function DialogPreproductionDetails({preproduction}:{preproduction?:PreproductionDetail|null}) {
 return <PreproductionDetailPanel preproduction={preproduction} mode="monthly" collapsible/>;
}

export function PlanningMaterialLine({line,complete}:{line:PlanShortage['lines'][number];complete:boolean}) {
  const {shortageMin:min,shortageMax:max}=line;
  const shortage=complete?line.shortage:min===max?min:null;
  const known=valid(shortage);
  return <section className="planning-material-line"><h3>{line.itemName} <small>· {line.unit}</small></h3>
    <div className="planning-material-metrics">
      <div><small>نیاز باقیماندهٔ کل برنامه</small><strong><Quantity value={line.required} unit={line.unit}/></strong></div>
      <div><small>سهم پوشش موجودی مشترک</small><strong><Quantity value={known?line.allocated:null} unit={line.unit}/></strong></div>
      <div className={known&&shortage>0?'shortage':''}><small>کسری فیزیکی این برنامه</small><strong><Quantity value={shortage} unit={line.unit}/></strong></div>
    </div>
    <p className="muted">موجودی فیزیکی در دامنهٔ محاسبه: <Quantity value={line.stock} unit={line.unit}/></p>
    <p className="muted">پوشش ماژول و آماده: <Quantity value={known?line.moduleOffset:null} unit={line.unit}/></p>
    {!known&&valid(min)&&valid(max)&&min<max&&<p>بازهٔ کسری مستند: از <Quantity value={min} unit={line.unit}/> تا <Quantity value={max} unit={line.unit}/></p>}
  </section>;
}
export function PlanningMaterialOverview({plans,summaries,loading,error,today,loadingPlans=false,planError='',onRetry,renderActions,progress,onPreview,Table}:{
  plans:ProductionPlanRecord[];summaries:Map<string,PlanShortage>;loading:boolean;error:string;today:string;loadingPlans?:boolean;planError?:string;onRetry:()=>void;renderActions?:(plan:ProductionPlanRecord)=>ReactNode;progress?:(plan:ProductionPlanRecord)=>ReactNode;onPreview?:(plan:ProductionPlanRecord)=>void;Table:ComponentType<{children:ReactNode;label:string;searchable:boolean}>;
}) {
  const [search,setSearch]=useState(''),[filter,setFilter]=useState('all'),[selected,setSelected]=useState('');
  const unavailable=loading||Boolean(error)||loadingPlans||Boolean(planError);
  const rows=plans.map(plan=>({plan,summary:summaries.get(plan.id),state:planningMaterialState(summaries.get(plan.id),unavailable)}));
  const visible=rows.filter(({plan,state})=>(filter==='all'||filter===state)&&`${plan.productName} ${plan.planCode} ${plan.planBatchCode}`.includes(search.trim()));
  const counts={shortage:0,ok:0,unknown:0};for(const row of visible)counts[row.state]++;
  const detail=rows.find(row=>row.plan.id===selected);
  const clear=()=>{setSearch('');setFilter('all');};
  return <div className="planning-material-overview">
    <section className="planning-material-basis"><strong>مبنای ماهانه: همهٔ انبارهای فعال</strong><small>نسخهٔ ساخت هر برنامه محفوظ است · موجودی بین برنامه‌ها مشترک است · بدون رزرو موجودی</small><span>وضعیت مواد از مهلت پایان مستقل است.</span></section>
    <PlanningMaterialCards counts={counts} loading={unavailable}/>
    <article className="planning-material-list">
      <div className="planning-material-filters"><label className="planning-material-search">جست‌وجوی برنامه یا محصول<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="نام محصول یا کد برنامه"/></label><label>وضعیت مواد<select value={filter} onChange={event=>setFilter(event.target.value)}><option value="all">همهٔ وضعیت‌ها</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><button type="button" className="secondary" onClick={clear}>پاک‌کردن فیلتر</button></div>
      <div className="planning-material-list-head"><div><h3>برنامه‌های فعال تولید</h3><small role="status">{number(visible.length)} برنامه نمایش داده می‌شود؛ جمع‌ها مربوط به همین فیلترند.</small></div></div>
      {unavailable&&<div className="planning-material-state" role={error||planError?'alert':'status'}>{planError||error||(loadingPlans?'در حال دریافت برنامه‌های تولید…':'در حال محاسبهٔ کسری همهٔ برنامه‌های فعال…')}{(error||planError)&&<button type="button" className="secondary" onClick={onRetry}>تلاش دوباره</button>}<small>تا دریافت پاسخ معتبر، وضعیت مواد نامشخص است.</small></div>}
      <div className="planning-material-table-wrap"><Table label="وضعیت مواد برنامه‌های فعال" searchable={false}><thead><tr><th>برنامه / محصول</th><th>هدف ماهانه</th><th>وضعیت مواد</th><th>مهلت پایان</th><th>اقدام</th></tr></thead><tbody>{visible.map(({plan,summary,state})=>{const deadline=planDeadline(plan.dueDate,today);return <tr key={plan.id} data-workbench-record={plan.id} tabIndex={-1}>
        <td data-label="برنامه / محصول"><strong>{plan.productName}</strong><bdi className="planning-material-code" dir="ltr">{plan.planBatchCode||plan.planCode}</bdi><small>{displayDigits(plan.planMonth)}</small></td>
        <td data-label="هدف ماهانه" data-sort-value={plan.targetCount}><strong>{number(plan.targetCount)}</strong><small>محصول{plan.bomRevisionNo?` · نسخهٔ ${number(plan.bomRevisionNo)}`:''}</small>{progress?.(plan)}</td>
        <td data-label="وضعیت مواد" data-sort-value={labels[state]}><Badge state={state}/><small>{state==='unknown'?`${summary?.issues?.length?number(summary.issues.length)+' علت · ':''}کسری نامشخص`:state==='shortage'?`${number(summary!.lines.filter(line=>line.shortage!>0).length)} قلم نیازمند تأمین`:'در همین مبنای محاسبه'}</small>{state!=='unknown' && <CoverageNotes summary={summary}/>}</td>
        <td data-label="مهلت پایان" data-sort-value={deadline.date||''}><bdi dir="ltr">{deadline.date?displayDigits(deadline.date):'نامشخص'}</bdi><small>{deadline.overdue?'سررسید گذشته · مستقل از کسری':'برنامهٔ فعال'}</small>{plan.productionOrderCount===0&&<small data-plan-order-warning>بدون دستور تولید؛ صدور دستور را بررسی کنید.</small>}</td>
        <td data-label="اقدام"><div className="planning-material-actions"><button type="button" className="secondary" onClick={()=>setSelected(plan.id)}>جزئیات نیاز و علت</button>{renderActions?.(plan)}</div></td>
      </tr>;})}</tbody></Table></div>
      {!visible.length&&!loadingPlans&&!planError&&<div className="planning-material-state"><p>{plans.length?'برنامه‌ای مطابق فیلتر پیدا نشد.':'برنامهٔ فعالی وجود ندارد.'}</p>{plans.length>0&&<button type="button" className="secondary" onClick={clear}>پاک‌کردن فیلتر</button>}</div>}
      <p className="planning-material-footnote">فیلتر فقط نمایش را محدود می‌کند؛ سهم مواد همهٔ دستورهای رقیب در محاسبه حفظ می‌شود. گذشت موعد به‌تنهایی به معنی کسری مواد نیست.</p>
    </article>
    {detail&&<PlanningMaterialDialog title={detail.plan.productName} onClose={()=>setSelected('')} footer={onPreview?<button type="button" className="primary" onClick={()=>onPreview(detail.plan)}>رفتن به بخش ابلاغ</button>:undefined}>
      <div className="planning-material-context"><strong>کسری کل برنامهٔ ماهانه</strong><p><bdi dir="ltr">{detail.plan.planCode}</bdi> · {displayDigits(detail.plan.planMonth)} · نسخهٔ ساخت: {detail.plan.bomRevisionNo?number(detail.plan.bomRevisionNo):detail.summary?.estimatedBomRevisionNo?`برآورد نسخهٔ ${number(detail.summary.estimatedBomRevisionNo)}`:'نامشخص'}</p><small>دامنه: همهٔ انبارهای فعال · این اعداد مربوط به کل برنامه‌اند، نه تعداد یک ابلاغ جدید.</small>{detail.summary?.estimatedBomRevisionNo&&<small>بخش ابلاغ‌نشده با تنها نسخهٔ فعال محصول برآورد شده است. نسخهٔ نهایی هنگام ابلاغ انتخاب می‌شود و این برآورد سند یا رزرو نمی‌سازد.</small>}</div>
      <details className="planning-guide"><summary>مشخصات برنامه</summary><p>ثبت‌کننده: {detail.plan.createdByName||'ثبت نشده'}</p><p>{detail.plan.planBatchCode?'ردیف برنامهٔ دوره‌ای':'برنامهٔ تک‌محصولی'}{detail.plan.planBatchCode&&<> · <bdi dir="ltr">{detail.plan.planBatchCode}</bdi></>}</p><p>بازهٔ برنامه: <bdi dir="ltr">{planningMaterialDate(detail.plan.startDate,today)}</bdi> تا <bdi dir="ltr">{planningMaterialDate(detail.plan.dueDate,today)}</bdi></p></details>
      <p><Badge state={detail.state}/></p>
      {unavailable&&<p role="status">{error||planError||'محاسبه هنوز کامل نشده است؛ اعداد قبلی مبنای تصمیم تازه نیستند.'}</p>}
      {detail.state==='unknown'&&<section><h3>علت‌های نیازمند بررسی</h3><ul className="planning-material-reasons">{[...new Set((error||planError)?[error||planError]:Array.isArray(detail.summary?.issues)?detail.summary.issues.map(issue=>issue?.reason).filter(reason=>typeof reason==='string'&&Boolean(reason.trim())):[])].map(reason=><li key={reason}>{reason}</li>)}</ul>{!detail.summary?.issues?.length&&!error&&!planError&&<p>منبع کامل و معتبر کسری قطعات دریافت نشده است؛ نامشخص به معنی صفر نیست.</p>}</section>}
      {detail.state!=='unknown'&&<CoverageNotes summary={detail.summary}/>}
      {!unavailable&&<DialogPreproductionDetails preproduction={detail.summary?.preproduction}/>}
      {!unavailable&&detail.summary?.lines.filter(line=>line&&typeof line.itemName==='string'&&typeof line.unit==='string'&&line.itemName&&line.unit).filter((line,index,lines)=>lines.findIndex(other=>(other.catalogItemId||other.itemName)+'|'+other.unit===(line.catalogItemId||line.itemName)+'|'+line.unit)===index).map((line,index)=><PlanningMaterialLine line={line} complete={detail.summary?.complete===true} key={line.catalogItemId+'|'+line.unit+'|'+index}/>)}
      <div className="planning-material-context"><strong>خرید باز و اقدام بعدی</strong><p>خرید باز موجودی فیزیکی نیست. پوشش خرید این برنامه در پاسخ ماهانه تفکیک نشده؛ برای بررسی پوشش معتبر و ماندهٔ قابل درخواست، بخش کسری مواد را ببینید.</p><small>سهم پوشش به معنی رزرو یا برداشت نیست؛ فیلتر و بازکردن جزئیات ترتیب محاسبه را تغییر نمی‌دهد.</small></div>
    </PlanningMaterialDialog>}
  </div>;
}
