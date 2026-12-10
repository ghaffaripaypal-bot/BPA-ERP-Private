"use client";
import {Fragment,useEffect,useId,useRef,useState,type ReactNode,type ComponentType} from 'react';
import {formatStockQuantity as number} from '../lib/stock-quantity.mjs';
import {planDeadline} from '../lib/production-plan-deadline.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {
 hasPreproductionContent,
 preproductionDetailsSummaryText,
 preproductionKpiCards,
 preproductionMobileSubtitle,
 preproductionOtherCompactMeta,
 preproductionOtherReasonText,
 preproductionOtherSubtitle,
 preproductionStageSubtitle,
 preproductionStatusMeta,
} from '../lib/production-plan-preproduction.mjs';
import type {PlanShortage} from './ProductionPlanShortage';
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
  if(!hasPreproductionContent(preproduction))return null;
  const detail=preproduction!;
  const cards=preproductionKpiCards(detail);
  const depthPrefix=(d:number)=>d===1?'↳ ':d>=2?'↳↳ ':'';
  return <details className="preproduction-details" data-preproduction-details>
    <summary>{preproductionDetailsSummaryText(detail)}</summary>
    <div className="preproduction-details-body">
      <div className="preproduction-kpis" aria-label="خلاصهٔ پیش‌تولیدهای انبار مونتاژ">
        {cards.map(card=><div className="preproduction-kpi-card" key={card.label}>
          <span className="preproduction-kpi-label"><i className={'preproduction-dot '+card.tone} aria-hidden="true"/>{card.label}</span>
          <strong className="preproduction-kpi-val num">{card.value}</strong>
          <span className="preproduction-kpi-sub">{card.sub}</span>
        </div>)}
      </div>
      <div className="preproduction-section-bar">
        <h4>جزئیات پیش‌تولیدها در انبار مونتاژ (<bdi dir="ltr">WH-ASSEMBLY</bdi>)</h4>
        <span className="preproduction-section-meta">ترتیب مصرف: از مرحلهٔ بالاتر به مرحلهٔ پایین‌تر</span>
      </div>
      <div className="preproduction-table-wrap">
        <table className="preproduction-table" dir="rtl" aria-label="جزئیات پیش‌تولیدهای انبار مونتاژ">
          <thead><tr>
            <th scope="col">مرحله / پیش‌تولید</th><th scope="col">ضریب</th><th scope="col">موجودی مونتاژ</th><th scope="col">آزاد برای این برنامه</th><th scope="col">نیاز این مرحله</th><th scope="col">پوشش از مونتاژ</th><th scope="col">ماندهٔ ساخت / وضعیت</th>
          </tr></thead>
          <tbody>
            {detail.ambiguous&&<tr className="preproduction-group-row is-other"><td colSpan={7}>مسیر مصرف پیش‌تولیدهای این محصول قطعی نیست؛ تخصیص مرحله‌ای انجام نشد.</td></tr>}
            {!detail.ambiguous&&detail.branches.map(branch=><Fragment key={'d-grp-'+branch.branchKey}>
              <tr className={'preproduction-group-row'+(branch.tone==='steel'?' is-steel':'')}><td colSpan={7}>{branch.branchTitle} (ضریب {number(branch.multiplier)} در هر {detail.productName||'محصول'} · نیاز کل {number(branch.totalNeed)} {branch.unit})</td></tr>
              {branch.stages.map((stage,stageIndex)=>{
                const statusMeta=preproductionStatusMeta(stage.status);
                const remClass=stage.remainingToBuild===null?'':stage.remainingToBuild>0?' is-warn':stage.coveredQty&&stage.coveredQty>0?' is-ok':'';
                return <tr key={'d-'+branch.branchKey+'|'+stage.stageKey+'|'+stageIndex}>
                  <th scope="row" className={stage.depth===1?'preproduction-indent-1':stage.depth>=2?'preproduction-indent-2':undefined}>
                    <span className="preproduction-stage-title">{depthPrefix(stage.depth)}{stage.stageName}</span>
                    <span className="preproduction-stage-sub">{preproductionStageSubtitle(stage)}</span>
                  </th>
                  <td className="num">×{number(stage.multiplier)}</td>
                  <td className="num">{number(stage.onHandQty)}</td>
                  <td className="num">{number(stage.availableQty)}</td>
                  <td className="num">{number(stage.stageNeed)}{stage.depth>0&&stage.stageNeed>0&&stage.stageNeed<stage.grossNeed&&<span className="preproduction-cell-sub">از {number(stage.grossNeed)} کل</span>}{stage.depth>0&&stage.stageNeed===0&&stage.grossNeed>0&&<span className="preproduction-cell-sub">تأمین از مرحلهٔ بالا</span>}</td>
                  <td className="num">{stage.coveredQty===null?<span className="production-preview-unknown">نامشخص</span>:number(stage.coveredQty)}</td>
                  <td><div className="preproduction-rem-cell"><span className={'preproduction-rem-num'+remClass}>{stage.remainingToBuild===null?'نامشخص':number(stage.remainingToBuild)}</span><span className={'preproduction-pill '+statusMeta.tone}>{statusMeta.desktop}</span></div></td>
                </tr>;
              })}
            </Fragment>)}
            {detail.otherAssemblyStock.length>0&&<>
              <tr className="preproduction-group-row is-other"><td colSpan={7}>سایر موجودی‌های هم‌محصول در مونتاژ (خارج از کسر خودکار این مسیر)</td></tr>
              {detail.otherAssemblyStock.map(item=><tr className="preproduction-other-row" key={'d-other-'+item.stageKey}>
                <th scope="row"><span className="preproduction-stage-title">{item.stageName}</span><span className="preproduction-stage-sub">{preproductionOtherSubtitle(item)}</span></th>
                <td className="num">–</td><td className="num">{number(item.onHandQty)}</td><td className="num">–</td><td className="num">–</td><td className="num">–</td>
                <td><span className="preproduction-pill neutral is-wrap">{preproductionOtherReasonText(item)}</span></td>
              </tr>)}
            </>}
          </tbody>
        </table>
      </div>
      <div className="preproduction-mobile-cards" aria-label="جزئیات پیش‌تولیدهای انبار مونتاژ در موبایل">
        {detail.ambiguous&&<div className="preproduction-m-group is-other">مسیر مصرف پیش‌تولیدهای این محصول قطعی نیست؛ تخصیص مرحله‌ای انجام نشد.</div>}
        {!detail.ambiguous&&detail.branches.map(branch=><div className="preproduction-m-branch" key={'dm-grp-'+branch.branchKey}>
          <div className={'preproduction-m-group'+(branch.tone==='steel'?' is-steel':'')}>{branch.branchTitle} (ضریب {number(branch.multiplier)} · نیاز کل {number(branch.totalNeed)} {branch.unit})</div>
          {branch.stages.map((stage,stageIndex)=>{
            const statusMeta=preproductionStatusMeta(stage.status);
            const covClass=stage.coveredQty!==null&&stage.coveredQty>0?'is-ok':undefined;
            const remClass=stage.remainingToBuild===null?undefined:stage.remainingToBuild>0?'is-warn':stage.coveredQty&&stage.coveredQty>0?'is-ok':undefined;
            return <div className="preproduction-m-card" key={'dm-'+branch.branchKey+'|'+stage.stageKey+'|'+stageIndex}>
              <div className="preproduction-m-card-top">
                <div><span className="preproduction-m-title">{depthPrefix(stage.depth)}{stage.stageName}</span><span className="preproduction-m-sub">{preproductionMobileSubtitle(stage)}</span></div>
                <span className={'preproduction-pill '+statusMeta.tone}>{statusMeta.mobile}</span>
              </div>
              <div className="preproduction-m-grid">
                <div className="preproduction-m-stat"><span>{stage.onHandQty===0&&stage.availableQty===0?'موجودی':'موجودی / آزاد'}</span><b>{stage.onHandQty===0&&stage.availableQty===0?'۰':`${number(stage.onHandQty)} / ${number(stage.availableQty)}`}</b></div>
                <div className="preproduction-m-stat"><span>نیاز مرحله</span><b>{number(stage.stageNeed)}</b></div>
                <div className="preproduction-m-stat"><span>پوشش</span><b className={covClass}>{stage.coveredQty===null?'نامشخص':number(stage.coveredQty)}</b></div>
                <div className="preproduction-m-stat"><span>مانده ساخت</span><b className={remClass}>{stage.remainingToBuild===null?'نامشخص':number(stage.remainingToBuild)}</b></div>
              </div>
            </div>;
          })}
        </div>)}
        {detail.otherAssemblyStock.length>0&&<>
          <div className="preproduction-m-group is-other">سایر هم‌محصول در مونتاژ (خارج از کسر خودکار)</div>
          {detail.otherAssemblyStock.map(item=><div className="preproduction-m-card is-other" key={'dm-other-'+item.stageKey}>
            <div className="preproduction-m-card-top is-compact">
              <div><span className="preproduction-m-title">{item.stageName} · {preproductionOtherCompactMeta(item)}: <b>{number(item.onHandQty)}</b></span><span className="preproduction-m-sub">{preproductionOtherReasonText(item)}</span></div>
              <span className="preproduction-pill neutral">{item.shortTag}</span>
            </div>
          </div>)}
        </>}
      </div>
    </div>
  </details>;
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
