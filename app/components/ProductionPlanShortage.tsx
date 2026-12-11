"use client";
import {useEffect,useId,useState} from 'react';
import {deadlineFetch} from '../lib/injection-plan-client.mjs';
import {planDeadline} from '../lib/production-plan-deadline.mjs';
import {todayInTehran} from '../lib/factory-integrity.mjs';
import {displayDigits} from '../lib/display-format.mjs';
import {formatStockQuantity} from '../lib/stock-quantity.mjs';
import type {PreproductionDetail,PreproductionRawPart,PreproductionStageRow} from '../server/production-plan-shortage-response';
import {
 hasPreproductionContent,preproductionOtherReasonText,preproductionOtherSubtitle,preproductionStageSubtitle,
} from '../lib/production-plan-preproduction.mjs';
type ShortageLine={catalogItemId:string;itemName:string;unit:string;shortage:number|null;stock?:number|null;share?:number|null;required?:number;itemCode?:string;estimatedShortage?:number|null;allocated?:number|null;moduleOffset?:number|null;shortageMin?:number|null;shortageMax?:number|null};
export type PlanShortage={planId:string;complete:boolean;estimatedBomRevisionNo?:number;documentedOnly?:boolean;issues?:Array<{reason:string;itemName?:string}>;lines:ShortageLine[];preproduction?:PreproductionDetail|null};
type ScenarioInput={planId:string;bomRevisionId:string;targetCount:number};
type ScenarioSnapshot={key:string;revision:unknown;summary?:PlanShortage;error:string};
type Snapshot={revision:unknown;attempt:number;plans:Map<string,PlanShortage>;today:string;error:string};
export function useProductionPlanShortages(revision:unknown,enabled=true){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[attempt,setAttempt]=useState(0),[progress,setProgress]=useState('');
 useEffect(()=>{if(!enabled){setProgress('');return;}const controller=new AbortController();void(async()=>{
  const load=deadlineFetch(fetch,20000,'دریافت کسری قطعات در مهلت مقرر کامل نشد؛ دوباره تلاش کنید.');
  let lastError='';
  for(let n=0;n<2;n++){
   if(controller.signal.aborted)return;
   setProgress(n===0?'در حال محاسبهٔ کسری همهٔ برنامه‌های فعال…':'تلاش دوباره برای دریافت کسری قطعات…');
   try{
    const response=await load('/api/production-plan-shortages',{cache:'no-store',signal:controller.signal}),data=await response.json();
    if(!response.ok)throw Error(data.error||'دریافت کسری قطعات انجام نشد.');
    if(!Array.isArray(data.plans)||typeof data.today!=='string'||data.plans.some((p:PlanShortage)=>typeof p.planId!=='string'||typeof p.complete!=='boolean'||!Array.isArray(p.lines))||new Set(data.plans.map((p:PlanShortage)=>p.planId)).size!==data.plans.length)throw Error('پاسخ کسری قطعات کامل نیست.');
    if(!controller.signal.aborted){setSnapshot({revision,attempt,plans:new Map(data.plans.map((p:PlanShortage)=>[p.planId,p])),today:data.today,error:''});setProgress('');}
    return;
   }catch(error){lastError=error instanceof Error?error.message:'دریافت کسری قطعات انجام نشد.';}
  }
  if(!controller.signal.aborted){setSnapshot({revision,attempt,plans:new Map(),today:todayInTehran(),error:lastError});setProgress('');}
 })();return()=>controller.abort();},[revision,attempt,enabled]);
 const current=snapshot&&snapshot.revision===revision&&snapshot.attempt===attempt?snapshot:null;
 return {plans:current?.plans||new Map<string,PlanShortage>(),today:current?.today||todayInTehran(),loading:enabled&&!current,loadingMessage:enabled&&!current?(progress||'در حال محاسبهٔ کسری همهٔ برنامه‌های فعال…'):'',error:current?.error||'',retry:()=>setAttempt(v=>v+1)};
}
function hasQuantity(quantity:unknown):quantity is number {
  return typeof quantity==='number' && Number.isFinite(quantity) && quantity>=0;
}
function quantityLabel(quantity:number|null|undefined) {
  return hasQuantity(quantity) ? <bdi>{formatStockQuantity(quantity)}</bdi> : <span className="production-preview-unknown">نامشخص</span>;
}
function uniqueLines(lines:ShortageLine[]) {
  const seen=new Set<string>(),unique:ShortageLine[]=[];
  for(const line of lines){
    if(!line?.itemName || !line.unit)continue;
    const key=(line.catalogItemId||line.itemName)+'|'+line.unit;
    if(seen.has(key))continue;
    seen.add(key);unique.push(line);
  }
  return unique;
}
// One definite shortage per row: equal bounds, else the exact shortage of a
// complete calculation. A range or an unknown row never becomes a number here.
function knownShortage(line:ShortageLine,complete:boolean):number|null {
  const {shortageMin:min,shortageMax:max}=line;
  const hasRange=hasQuantity(min) && hasQuantity(max) && min<=max;
  const exact=hasRange && min===max ? min : complete ? line.shortage : null;
  return hasQuantity(exact) ? exact : null;
}
type MaterialPreviewProps={summary:PlanShortage;label:string;needLabel:string};
// The visible rows are controlled from outside so the on/off/empty states can be
// rendered and tested without a browser; the table itself keeps no other state.
export function ShortageMaterialTable({summary,label,needLabel,onlyShort,onOnlyShortChange}:MaterialPreviewProps&{onlyShort:boolean;onOnlyShortChange:(value:boolean)=>void}) {
  const hintId=useId();
  const lines=uniqueLines(summary.lines);
  if(!lines.length)return null;
  const showEstimate=!summary.complete && lines.some(line=>hasQuantity(line.estimatedShortage));
  const ranged=lines.some(line=>hasQuantity(line.shortageMin)&&hasQuantity(line.shortageMax)&&line.shortageMin!==line.shortageMax);
  const visible=onlyShort?lines.filter(line=>{const exact=knownShortage(line,summary.complete);return exact!==null&&exact>0;}):lines;
  return <>
    <div className="production-preview-filter">
      <label className="inline-check"><input type="checkbox" checked={onlyShort} aria-describedby={hintId} onChange={event=>onOnlyShortChange(event.target.checked)}/>فقط کسری</label>
      <small id={hintId}>فقط قطعه‌هایی که کسری قطعی بیشتر از صفر دارند؛ ردیف نامشخص یا بازه‌ای نمایش داده نمی‌شود.</small>
      <small role="status"><bdi dir="ltr">{displayDigits(String(visible.length))}</bdi> از <bdi dir="ltr">{displayDigits(String(lines.length))}</bdi> قطعه</small>
    </div>
    {!visible.length
      ? <div className="production-preview-empty" role="status"><p>قطعهٔ کسری‌داری در این محاسبه نیست.</p><button type="button" className="secondary" onClick={()=>onOnlyShortChange(false)}>نمایش همهٔ قطعات</button></div>
      : <div className="production-preview-table-wrap">
    <table className="production-preview-table production-material-table" dir="rtl" aria-label={label}>
      <thead><tr>
        <th scope="col">قطعه</th><th scope="col">واحد</th><th scope="col">موجودی فعلی</th><th scope="col">باقیمانده برای این برنامه</th><th scope="col">{needLabel}</th><th scope="col">{summary.estimatedBomRevisionNo&&ranged?"حدود کسری با این نسخه":"کسری"}</th>{showEstimate && <th scope="col">برآورد کسری با داده‌های مستند</th>}
      </tr></thead>
      <tbody>{visible.map((line,index)=>{
        const {shortageMin:min,shortageMax:max}=line;
        const hasRange=hasQuantity(min) && hasQuantity(max) && min<=max;
        const exact=knownShortage(line,summary.complete);
        return <tr key={line.catalogItemId+'|'+line.unit+'|'+index}>
          <th scope="row">{line.itemName}{line.itemCode && <small className="table-subline"><bdi dir="ltr">{line.itemCode}</bdi></small>}</th><td>{line.unit}</td>
          <td>{quantityLabel(line.stock)}</td><td>{quantityLabel(line.share)}</td><td>{quantityLabel(line.required)}</td>
          <td>{hasRange && min!==max
            ? <span className="production-preview-warning production-preview-range" dir="rtl"><span>از</span>{" "}<bdi dir="ltr">{formatStockQuantity(min)}</bdi>{" "}<span>تا</span>{" "}<bdi dir="ltr">{formatStockQuantity(max)}</bdi></span>
            : hasQuantity(exact)
              ? <span className={exact>0?'production-preview-warning':undefined}>{quantityLabel(exact)}</span>
              : <span className="production-preview-unknown" aria-label="کسری نامشخص">نامشخص</span>}</td>
          {showEstimate && <td>{quantityLabel(line.estimatedShortage)}</td>}
        </tr>;
      })}</tbody>
    </table>
  </div>}
  </>;
}
function MaterialPreviewTable(props:MaterialPreviewProps) {
  const [onlyShort,setOnlyShort]=useState(false);
  return <ShortageMaterialTable {...props} onlyShort={onlyShort} onOnlyShortChange={setOnlyShort}/>;
}

function estimateHint(summary?:PlanShortage) {
  return summary?.estimatedBomRevisionNo
    ? <p className="form-hint">برآورد با نسخهٔ فعال {formatStockQuantity(summary.estimatedBomRevisionNo)} برای بخش ابلاغ‌نشده. نسخهٔ نهایی هنگام ابلاغ انتخاب می‌شود.</p>
    : null;
}
function reasonLines(summary?:PlanShortage) {
  return [...new Set(summary?.issues?.map(issue=>issue.reason?.trim() && (issue.itemName ? issue.itemName+' · '+issue.reason : issue.reason)).filter(Boolean))];
}
export function announcementCoverageSentence(summary?:PlanShortage) {
  const known=summary?.complete===true && Array.isArray(summary.lines) && summary.lines.every(line=>hasQuantity(line?.shortage) && !!line.itemName && !!line.unit);
  if(!known||!summary)return '';
  return summary.lines.some(line=>Number(line.shortage)>0)
    ? 'ابلاغ قابل ثبت است و برای این تعداد باید کسری قطعات را تأمین کنید.'
    : 'این تعداد با موجودی همین محاسبه قابل ابلاغ است.';
}
function PreviewStatus({summary,loading,error,loadingMessage,announcement=false}:{summary?:PlanShortage;loading:boolean;error:string;loadingMessage?:string;announcement?:boolean}) {
  const known=summary?.complete===true && summary.lines.every(line=>hasQuantity(line?.shortage) && !!line.itemName && !!line.unit);
  const notes=reasonLines(summary);
  if(loading)return <p className="muted" role="status">{loadingMessage||'در حال محاسبهٔ کسری قطعات…'}</p>;
  if(!error && known){
    const short=summary!.lines.some(line=>Number(line.shortage)>0);
    const decision=announcement?announcementCoverageSentence(summary):'';
    return <>
      {estimateHint(summary)}
      <p><span className={short?'status pending':'status active'}>{short?'کسری قطعات دارد':'کسری قطعات ندارد'}</span></p>
      {decision && <p className="form-hint">{decision}</p>}
      {notes.length>0 && <ul className="production-preview-reasons">{notes.map(reason=><li key={reason}>{reason}</li>)}</ul>}
    </>;
  }
  const reasons=error ? [error] : notes;
  const hasRange=!error && summary?.lines.some(line=>hasQuantity(line?.shortageMin) && hasQuantity(line?.shortageMax) && line.shortageMin<line.shortageMax);
  return <>
    {!error && estimateHint(summary)}
    <p><span className="status pending">{hasRange?'کسری برخی قطعات به‌صورت بازه است':'کسری قطعات: نامشخص'}</span></p>
    {reasons.length>0
      ? <ul className="production-preview-reasons">{reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>
      : <p className="form-hint">{hasRange?'از موجودی مشترک ممکن است بخشی به نیازهای دیگر برسد.':'منبع کامل و معتبر کسری قطعات دریافت نشده است.'}</p>}
  </>;
}

const quantityText=(value:number|null|undefined,unit='')=>value==null?'نامشخص':
 `${formatStockQuantity(value)}${unit?' '+unit:''}`;

function PreproductionNumbers({entries,inline=false}:{entries:[string,number|null|undefined][];inline?:boolean}){
 if(inline)return <span className="preproduction-numbers">{entries.map(([label,value])=>
  <span key={label}><small>{label}</small><bdi>{quantityText(value)}</bdi></span>)}</span>;
 return <dl className="preproduction-numbers">{entries.map(([label,value])=>
  <div key={label}><dt>{label}</dt><dd><bdi>{quantityText(value)}</bdi></dd></div>)}</dl>;
}

const sourceLabels={
 injection:'تأمین از تزریق',
 external:'سفارش بیرون',
 unknown:'منبع تأمین نیازمند بررسی',
};

function PreproductionRawParts({parts}:{parts:PreproductionRawPart[]}){
 return <div className="preproduction-raw-groups">
  {(Object.keys(sourceLabels) as Array<keyof typeof sourceLabels>).map(source=>{
   const rows=parts.filter(part=>part.source===source);
   if(!rows.length)return null;
   return <div className="preproduction-raw-group" key={source}>
    <h5>{sourceLabels[source]}</h5>
    <ul>{rows.map(part=><li key={part.itemCode+'|'+part.unit}>
     <span>{part.itemName} <small><bdi dir="ltr">{part.itemCode}</bdi> · {part.unit}</small></span>
     <PreproductionNumbers entries={[
      ['مقدار لازم',part.required],['آزاد برای مصرف',part.usable],['کسری',part.shortage],
     ]}/>
    </li>)}</ul>
   </div>;
  })}
 </div>;
}

function PreproductionStage({stage,scope}:{stage:PreproductionStageRow;scope:string}){
 const ready=stage.readyQty===undefined?stage.coveredQty:stage.readyQty;
 return <li className="preproduction-stage" data-depth={Math.min(stage.depth,2)}>
  <details>
   <summary>
    <span className="preproduction-stage-title">{stage.stageName}</span>
    <PreproductionNumbers inline entries={[
     ['نیاز مرحله',stage.stageNeed],['آمادهٔ قابل‌مصرف',ready],
     ['قابل ساخت',stage.buildableQty],['کسری مرحله',stage.unfilledQty],
    ]}/>
   </summary>
   <div className="preproduction-stage-body">
    <p>{preproductionStageSubtitle(stage)} · ضریب ×{formatStockQuantity(stage.multiplier)}</p>
    <PreproductionNumbers entries={[
     ['موجودی فیزیکی مونتاژ',stage.onHandQty],[scope,stage.availableQty],
     ['رزرو همین دستورها',stage.ownReservedQty??0],
     ['ماندهٔ ساخت پس از مونتاژ',ready===null?null:Math.max(0,stage.stageNeed-ready)],
    ]}/>
    {stage.rawParts?.length ? <PreproductionRawParts parts={stage.rawParts}/> : null}
   </div>
  </details>
 </li>;
}

export function PreproductionDetailPanel({preproduction,mode='announcement',collapsible=false,bomName=''}:{preproduction?:PreproductionDetail|null;mode?:'announcement'|'monthly';collapsible?:boolean;bomName?:string}){
 if(!preproduction||!hasPreproductionContent(preproduction))return null;
 const {branches,otherAssemblyStock,calculationIssues=[]}=preproduction;
 const scope=mode==='announcement'?'آزاد برای این ابلاغ':'آزاد برای این برنامه';
 return <section className="preproduction-panel" data-preproduction-panel aria-label="پیش‌تولیدهای انبار مونتاژ">
  <h4>پیش‌تولیدهای انبار مونتاژ</h4>
  {branches.length>0&&<div className="preproduction-branches" aria-label="خلاصهٔ شاخه‌های پیش‌تولید">
   {branches.map(branch=>{
    const linear=branch.stages.every((stage,index)=>index===0||
     stage.multiplier===1&&stage.depth===index&&stage.parentStageKey===branch.stages[index-1].stageKey);
    const root=branch.stages[0];
    const ready=linear?branch.coveredTotal:root?.readyQty;
    const remaining=ready==null?null:Math.max(0,branch.totalNeed-ready);
    return <article key={branch.branchKey} className="preproduction-branch">
     <h5>{branch.branchTitle}</h5>
     <PreproductionNumbers entries={[
      ['نیاز شاخه',branch.totalNeed],['پوشش مونتاژ در مسیر',ready],['ماندهٔ ساخت پس از مونتاژ',remaining],
     ]}/>
    </article>;
   })}
  </div>}
  {calculationIssues.length>0&&<details className="preproduction-review" open={mode==='announcement'}>
   <summary>موارد نیازمند بررسی · {formatStockQuantity(calculationIssues.length)}</summary>
   <ul>{calculationIssues.map(issue=><li key={JSON.stringify(issue)}>
    <span>{issue.stageName}{issue.itemName&&issue.itemName!==issue.stageName?` · ${issue.itemName}`:''}</span>
    {' '}<small><bdi>{issue.reference}</bdi></small>
    <p>{issue.reason}</p>
   </li>)}</ul>
  </details>}
  {branches.length>0&&<details className="preproduction-details" data-preproduction-details open={!collapsible}>
   <summary>درخت مراحل و قطعات · {formatStockQuantity(preproduction.summary.stageCount)} مرحله</summary>
   {branches.map(branch=><section className="preproduction-tree" key={branch.branchKey}>
    <h5>{branch.branchTitle}</h5>
    <ol>{branch.stages.map((stage,index)=><PreproductionStage key={stage.stageKey+'|'+index} stage={stage} scope={scope}/>)}</ol>
   </section>)}
  </details>}
  {otherAssemblyStock.length>0&&<details className="preproduction-details preproduction-other">
   <summary>سایر موجودی‌های هم‌محصول در مونتاژ</summary>
   <ul>{otherAssemblyStock.map(item=><li key={item.stageKey}>
    <span>{item.stageName} · {quantityText(item.onHandQty,item.unit)}</span>
    <small>{preproductionOtherSubtitle(item)} · {preproductionOtherReasonText(item,bomName)}</small>
   </li>)}</ul>
  </details>}
 </section>;
}

export function OrderPlanShortage({dueDate,today,summary,loading,error,onRefresh,bomChanged=false,loadingMessage}:{dueDate:string;today:string;summary?:PlanShortage;loading:boolean;error:string;onRefresh:()=>void;bomChanged?:boolean;loadingMessage?:string}){
  const deadline=planDeadline(dueDate,today);
  return <section className="panel production-preview" dir="rtl" aria-label="کسری قطعات برنامه ماهانه">
    <div className="panel-head"><h3>کسری قطعات برنامه ماهانه</h3><button type="button" className="secondary" onClick={onRefresh} disabled={loading}>تازه‌سازی کسری قطعات</button></div>
    <p className="form-hint">موجودی فعلی، موجودی کل انبار است. باقیمانده برای این برنامه یعنی همان مقدار از این موجودی مشترک که پس از دستورهای ابلاغ‌شده و ماندهٔ برنامه‌های قبلی برای همین برنامه می‌ماند؛ مقدار مصرفی خود این برنامه از آن کم نشده است. پس اگر موجودی فعلی بزرگ باشد و این ستون صفر شود، یعنی تقاضای قبلی همهٔ آن را برداشته است. کسری، نیاز منهای همین باقیمانده است و اگر باقیمانده به نیاز برسد صفر می‌شود. این پیش‌نمایش مختص تعداد این ابلاغ نیست.</p>
    {bomChanged&&<p className="notice">نسخهٔ مصرفی انتخاب‌شده با نسخهٔ برنامه فرق دارد. جدول برنامه کسری BOM انتخابی را نشان نمی‌دهد.</p>}
    <small className="table-subline">مهلت پایان: <bdi dir="ltr">{deadline.date?displayDigits(deadline.date):'نامشخص'}</bdi>{deadline.overdue&&' · موعد گذشته'}</small>
    <div aria-live="polite"><PreviewStatus summary={summary} loading={loading} error={error} loadingMessage={loadingMessage}/></div>
    {!loading && !error && summary?.documentedOnly && <p className="form-hint">جدول فقط اقلام و نیازِ بخش محاسبه‌شده را نشان می‌دهد.</p>}
    {!loading && !error && summary?.preproduction && <PreproductionDetailPanel preproduction={summary.preproduction} mode="monthly" collapsible/>}
    {!loading && !error && summary && <MaterialPreviewTable summary={summary} label="موجودی و کسری قطعات برنامه ماهانه" needLabel="نیاز مانده"/>}
  </section>;
}

export function OrderPlanScenario({planId,bomRevisionId,targetCount,revision,productName='',planCode='',planMonth='',planTargetCount,bomName='',bomRevisionNo}:{revision:unknown;productName?:string;planCode?:string;planMonth?:string;planTargetCount?:number;bomName?:string;bomRevisionNo?:number}&ScenarioInput) {
  const [snapshot,setSnapshot]=useState<ScenarioSnapshot>();
  const [attempt,setAttempt]=useState(0);
  const key=JSON.stringify([planId,bomRevisionId,targetCount,attempt]);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      const query=new URLSearchParams({previewPlanId:planId,previewBomRevisionId:bomRevisionId,previewTargetCount:String(targetCount)});
      try{
        const load=deadlineFetch(fetch,20000,'دریافت کسری این ابلاغ در مهلت مقرر کامل نشد.');
        const response=await load('/api/production-plan-shortages?'+query,{cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||'پیش‌نمایش کسری این ابلاغ دریافت نشد.');
        const scenario=data.scenario;
        if(scenario?.planId!==planId || scenario.bomRevisionId!==bomRevisionId || scenario.targetCount!==targetCount || typeof scenario.complete!=='boolean' || !Array.isArray(scenario.lines))
          throw Error('پیش‌نمایش معتبر برای این ترکیب دریافت نشد.');
        if(!controller.signal.aborted)setSnapshot({key,revision,summary:scenario,error:''});
      }catch(error){
        if(!controller.signal.aborted)setSnapshot({key,revision,error:error instanceof Error?error.message:'پیش‌نمایش کسری این ابلاغ دریافت نشد.'});
      }
    },300);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[key,planId,bomRevisionId,targetCount,revision]);
  const current=snapshot?.key===key&&snapshot.revision===revision?snapshot:undefined;
  const hasPreproduction=hasPreproductionContent(current?.summary?.preproduction);
  const showSubtitle=Boolean(productName||planCode||bomRevisionNo||planTargetCount);
  return <section className="panel production-preview" dir="rtl" aria-label="پیش‌نمایش کسری این ابلاغ">
    <div className="panel-head">
      <div className="preproduction-head-wrap">
        <div className="preproduction-head-row">
          <h3>پیش‌نمایش کسری این ابلاغ</h3>
        </div>
        {showSubtitle && <p className="preproduction-subtitle">
          {productName && <>{productName}</>}
          {planCode && <>{productName?' · ':''}برنامه <bdi dir="ltr">{planCode}</bdi>{planMonth?` (${displayDigits(planMonth)})`:''}</>}
          {bomRevisionNo ? <>{' · '}{bomName?<bdi dir="ltr">{bomName}</bdi>:'BOM'} نسخه {formatStockQuantity(bomRevisionNo)}</> : null}
          {' · '}تعداد این ابلاغ: {formatStockQuantity(targetCount)}{planTargetCount ? ` از ${formatStockQuantity(planTargetCount)}` : ''} عدد
        </p>}
      </div>
      <button type="button" className="secondary" onClick={()=>setAttempt(value=>value+1)} disabled={!current}>تازه‌سازی پیش‌نمایش ابلاغ</button>
    </div>
    <p className="form-hint">برآورد برای {formatStockQuantity(targetCount)} عدد، با نسخهٔ مصرفی انتخاب‌شده و در کنار سایر نیازهای تولید.{hasPreproduction?' نیاز هر مرحله پس از کسر پوشش مرحلهٔ بالاتر به مرحلهٔ پایین‌تر منتقل می‌شود.':''}</p>
    <div aria-live="polite"><PreviewStatus summary={current?.summary} loading={!current} error={current?.error||''} announcement/></div>
    {current?.summary?.documentedOnly && <p className="form-hint">جدول فقط اقلام و نیازِ بخش محاسبه‌شده را نشان می‌دهد.</p>}
    {hasPreproduction && <PreproductionDetailPanel preproduction={current!.summary!.preproduction} mode="announcement" collapsible={false} bomName={bomName}/>}
    {current?.summary && <MaterialPreviewTable summary={current.summary} label="موجودی و کسری قطعات این ابلاغ" needLabel="نیاز این ابلاغ"/>}
  </section>;
}
export function ProductionPlanShortage({dueDate,today,summary,loading=false,error='',loadingMessage}:{dueDate:string;today:string;summary?:PlanShortage;loading?:boolean;error?:string;loadingMessage?:string}){
 const deadline=planDeadline(dueDate,today);
 const known=!loading&&!error&&summary?.complete===true&&Array.isArray(summary.lines)&&summary.lines.every(line=>hasQuantity(line.shortage)&&typeof line.itemName==='string'&&typeof line.unit==='string'&&!!line.unit);
 const shortages=known?uniqueLines(summary!.lines).filter(line=>Number(line.shortage)>0):[];
 const documented=!loading&&!error&&summary?.lines.some(line=>line.itemName&&line.unit);
 const hasPreproduction=!loading&&!error&&hasPreproductionContent(summary?.preproduction);
 const positiveEstimates=summary?.lines.filter(line=>hasQuantity(line.estimatedShortage)&&line.estimatedShortage>0).length??0;
 return <div data-plan-material-shortage>
  <small className="table-subline">مهلت پایان: <bdi dir="ltr">{deadline.date?displayDigits(deadline.date):'نامشخص'}</bdi>{deadline.overdue&&' · موعد گذشته'}</small>
  {loading || !known
    ? <PreviewStatus summary={summary} loading={loading} error={error} loadingMessage={loadingMessage}/>
    : shortages.length
      ? <><span className="status pending">کسری قطعات</span><ul className="bom-preview">{shortages.map((line,index)=><li key={line.catalogItemId+'|'+line.unit+'|'+index}>{line.itemName}: {formatStockQuantity(line.shortage!)} {line.unit}</li>)}</ul></>
      : <span className="status active">کسری قطعات ندارد</span>}
  {(documented||hasPreproduction)&&<details>
    <summary>جزئیات موجودی و نیاز{!known&&positiveEstimates>0&&` · ${formatStockQuantity(positiveEstimates)} قلم با کسری برآوردی`}</summary>
    {summary!.documentedOnly&&<p className="form-hint">نیاز جدول مربوط به بخش مستند برنامه است.</p>}
    {hasPreproduction&&<PreproductionDetailPanel preproduction={summary!.preproduction} mode="monthly" collapsible/>}
    {documented&&<MaterialPreviewTable summary={summary!} label="موجودی و کسری قطعات برنامه ماهانه" needLabel="نیاز مانده"/>}
  </details>}
 </div>;
}
