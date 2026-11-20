/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {DraftForm,useDraftState,useDraftActions} from "./FormDraft";
import {useCallback,useEffect,useMemo,useRef,useState,type ComponentType} from 'react';
import {MinimumPurchasePanel} from './MinimumPurchasePanel';
import {InjectionSupplyDraft} from './InjectionSupplyDraft';
import {InjectionEstimateAdditives} from './InjectionEstimateAdditives';
import {InjectionWorkbookReferenceSummary} from './InjectionWorkbookReferenceSummary';
import type {InjectionWorkbookReference} from '../lib/injection-mold-workbook-reference.mjs';
import {summarizeSupply} from '../lib/production-supply-summary.mjs';
import {supplyModuleSources,UNKNOWN_SUPPLY_MODULE} from '../lib/purchase-shortage-modules.mjs';
import {purchaseShortageDisplay} from '../lib/purchase-shortage-presentation.mjs';
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {inputNumber} from '../lib/locale-format.mjs';
import {formatStockQuantity as number} from '../lib/stock-quantity.mjs';
import {usePlanningWorkspace} from './PlanningWorkspace';
import {matchesPlanningScope} from '../lib/planning-workspace.mjs';
import {SupplyMaterialBalance,SupplyPurchaseBalance,SupplyPurchaseReferences,SupplyPhysicalShortage} from './SupplyMaterialBalance';
import './supply-material-balance.css';
import {PlanningMaterialCards,PlanningMaterialDialog} from './PlanningMaterialOverview';
const knownQuantity=(value:number|null|undefined)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?number(value):'نامشخص';
function supplySectionLabel(section:string) {
 return section===UNKNOWN_SUPPLY_MODULE?'بخش نامشخص':section;
}

export function ProductionSupplyPanel({canCreatePurchase=false,onOpenPurchase,DatePicker,refreshToken}:{canCreatePurchase?:boolean;onOpenPurchase?:(items:any[])=>void;DatePicker?:ComponentType<any>;refreshToken?:unknown}){
 const planning=usePlanningWorkspace();
 const collectOrders=planning?.collectOrders;
 const[snapshot,setSnapshot]=useState<{orders:any[];bomLines:{id:string;bomRevisionId:string;section:string}[];completeStockScope:boolean;injectionMaterialEstimates:any[]}>({orders:[],bomLines:[],completeStockScope:false,injectionMaterialEstimates:[]});
 const{orders,bomLines,completeStockScope,injectionMaterialEstimates}=snapshot;

 const[moduleFilter,setModuleFilter]=useState('all');
 const[detailKey,setDetailKey]=useState('');
 const[canCancelOrder,setCanCancelOrder]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[selected,setSelected]=useState('all'),[search,setSearch]=useState(''),[shortageOnly,setShortageOnly]=useState(false),[cancelId,setCancelId]=useState(''),[reason,setReason]=useDraftState(`production-order-cancel:${cancelId}`, "reason", '');
 const[canDraftInjection,setCanDraftInjection]=useState(false);
 const[canEditPriority,setCanEditPriority]=useState(false);
 const[priorityDraft,setPriorityDraft]=useState<{id:string;value:string;revision:number}|null>(null);
 const draftActions=useDraftActions(`production-order-cancel:${cancelId}`);
 const[userId,setUserId]=useState('');
 const[purchaseSelection,setPurchaseSelection]=useState<string[]>([]),[issuesOnly,setIssuesOnly]=useState(false);
 const rowKey=(r:any)=>r.catalogItemId+'|'+r.unit;
 const eligible=(r:any)=>completeStockScope&&!r.stockUncertain&&r.purchaseEligible===true&&r.purchaseUncoveredQuantity>0&&!r.purchaseCoverageLegacyBlocked;
 const refreshGeneration=useRef(0);
 const refresh=useCallback(async()=>{
  const generation=++refreshGeneration.current;setLoading(true);setError('');
  try{
   const r=await fetch('/api/material-needs',{cache:'no-store',headers:{'X-BPA-Material-Projection':'workspace'},signal:AbortSignal.timeout(20000)}),d=await r.json();
   if(!r.ok)throw Error(d.error||'دریافت کسری مواد انجام نشد.');
   if(!Array.isArray(d.supplyOrders))throw Error('محاسبهٔ دستورهای ابلاغ‌شده دریافت نشد؛ دوباره تلاش کنید.');
   if(generation!==refreshGeneration.current)return;
   setSnapshot({orders:d.supplyOrders,bomLines:Array.isArray(d.lines)?d.lines:[],completeStockScope:d.completeStockScope===true,injectionMaterialEstimates:Array.isArray(d.injectionMaterialEstimates)?d.injectionMaterialEstimates:[]});setCanCancelOrder(d.canCancelOrder===true);setCanEditPriority(d.canEditPriority===true);setCanDraftInjection(d.canDraftInjection===true);setUserId(d.actorId||'');
  }catch(e){if(generation===refreshGeneration.current)setError(e instanceof Error?e.message:'دریافت انجام نشد.');}
  finally{if(generation===refreshGeneration.current)setLoading(false);}
 },[]);
 useEffect(()=>{void refresh();return()=>{refreshGeneration.current+=1;};},[refresh,refreshToken]);
 useEffect(()=>{collectOrders?.(orders);},[collectOrders,orders]);
 const scope=planning?.scope,months=planning?.months;
 const scopedOrders=useMemo(()=>scope&&months?orders.filter(order=>matchesPlanningScope(order,scope,months)):orders,[orders,scope,months]);
 const currentOrder=scopedOrders.some(order=>order.id===selected)?selected:'all';
 const chosen=useMemo(()=>currentOrder==='all'?scopedOrders:scopedOrders.filter(order=>order.id===currentOrder),[currentOrder,scopedOrders]);
 const rows=useMemo(()=>summarizeSupply(chosen),[chosen]);
 const selectionKey=(row:any)=>planning?JSON.stringify([rowKey(row),row.workOrderIds]):rowKey(row);
 const scopedSources=useMemo(()=>supplyModuleSources(scopedOrders,bomLines),[scopedOrders,bomLines]);
 const moduleSources=useMemo(()=>chosen===scopedOrders?scopedSources:supplyModuleSources(chosen,bomLines),[chosen,scopedOrders,scopedSources,bomLines]);
 const moduleOptions=useMemo(()=>[...new Set([...scopedSources.values()].flatMap(sources=>sources.map(source=>source.section)))].sort((a,b)=>a.localeCompare(b,'fa')),[scopedSources]);
 const activeModule=moduleOptions.includes(moduleFilter)?moduleFilter:'all';
 const filtered=rows.filter(r=>!issuesOnly&&(!shortageOnly||!completeStockScope||r.stockUncertain||r.shortage>0)&&`${r.itemName} ${r.itemCode}`.includes(search.trim())&&(activeModule==='all'||moduleSources.get(rowKey(r))?.some(source=>source.section===activeModule)));
 const visibleEligible=filtered.filter(eligible),selectedRows=visibleEligible.filter(r=>purchaseSelection.includes(selectionKey(r)));
 const materialCounts={shortage:0,ok:0,unknown:rows.issues.length};
 for(const row of rows){if(loading||error||!completeStockScope||row.stockUncertain||!Number.isFinite(row.shortage)||row.shortage<0)materialCounts.unknown++;else if(row.shortage>0)materialCounts.shortage++;else materialCounts.ok++;}
 const detailRow=filtered.find(row=>rowKey(row)===detailKey);
 const purchaseDraft=()=>selectedRows.map(r=>({catalogItemId:r.catalogItemId,itemCode:r.itemCode,itemName:r.itemName,unit:r.unit,quantity:r.purchaseUncoveredQuantity,purchaseGlobalUncoveredQuantity:r.purchaseGlobalUncoveredQuantity,warehouseId:'',sourceType:'production_shortage',workOrderIds:r.workOrderIds,expectedShortage:r.expectedShortage,readRevision:r.readRevision,orderReferences:r.orderReferences,orderCoverage:r.orderCoverage}));
 async function cancelOrder(orderId:string){if(!canCancelOrder||busy||loading||error)return;setBusy(true);setError('');setNotice('');try{const r=await fetch('/api/production-supply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel-order',orderId,reason}),signal:AbortSignal.timeout(20000)}),d=await r.json();if(!r.ok)throw Error(d.error);draftActions.commit();setNotice('باقی‌ماندهٔ دستور لغو شد. سوابق حفظ شدند.');setCancelId('');setReason('');await refresh();}catch(e){setError(e instanceof Error?e.message:'نتیجهٔ ثبت تأیید نشد؛ ابتدا تازه‌سازی کنید.');}finally{setBusy(false);}}
 async function savePriority(formElement?:HTMLFormElement|null){
  if(!priorityDraft||!canEditPriority||busy||loading||error)return;
  const value=priorityDraft.value.trim(), priority=value?inputNumber(value):null;
  if(priority!==null&&(!Number.isSafeInteger(priority)||priority<1||priority>1000000)){
   setError('شمارهٔ اولویت باید عدد صحیح بین ۱ و ۱٬۰۰۰٬۰۰۰ باشد.');return;
  }
  setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/api/production-supply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'set-priority',orderId:priorityDraft.id,priority,expectedRevision:priorityDraft.revision}),signal:AbortSignal.timeout(20000)});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'ذخیرهٔ اولویت انجام نشد.');
   markFormCommitted(formElement);setPriorityDraft(null);setNotice('اولویت تأمین به‌روز شد.');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'ذخیرهٔ اولویت انجام نشد.');setPriorityDraft(null);}
  finally{setBusy(false);}
 }
 return <section dir="rtl" aria-label="تأمین دستورهای تولید">
  <div className="welcome-row compact"><div><p className="eyebrow">نسخهٔ BOM ابلاغ‌شده · ماژول کامل · موجودی آزاد</p><h2>کسری مواد و پیشنهاد خرید</h2><p className="muted">پوشش پیشنهادی دستورها از یک موجودی مشترک محاسبه می‌شود. موجودی هنگام ثبت مصرف یا تحویل دوباره بررسی می‌شود.</p></div><button className="secondary" disabled={loading||busy} onClick={()=>void refresh()}>تازه‌سازی کسری مواد</button></div>
  <p className="context-strip">{completeStockScope?'کسری از موجودی مشترک همهٔ انبارهای فعال به‌جز انبار محصول نهایی محاسبه می‌شود. موجودی انبار دیگر برای مصرف باید طبق گردش انبار منتقل شود.':'این حساب فقط موجودی انبارهای مجاز خود را می‌بیند؛ کسری کل کارخانه ممکن است کمتر باشد.'}</p>
  {planning&&<><PlanningMaterialCards counts={materialCounts} loading={loading||Boolean(error)}/><p className="planning-material-count-basis">خلاصهٔ اقلام دستورهای انتخاب‌شده، پیش از فیلتر قطعه؛ ردیف‌های ناقص هم در «نیازمند بررسی» شمرده می‌شوند.</p></>}
  {error&&<div role="alert" className="form-error">{error}<button className="secondary" onClick={()=>void refresh()}>تلاش مجدد دریافت کسری مواد</button></div>}{notice&&<p role="status" className="info-note">{notice}</p>}
  {(loading||error)&&orders.length>0&&<p className="notice" role="status">{loading?'در حال تازه‌سازی کسری مواد؛ اعداد زیر از دریافت قبلی هستند.':'اعداد زیر از دریافت قبلی هستند؛ برای تصمیم تازه دوباره دریافت کنید.'} اقدام‌های این بخش تا دریافت موفق غیرفعال‌اند.</p>}
  {loading&&!orders.length?<p role="status">در حال محاسبهٔ نیاز دستورها…</p>:<div inert={loading||Boolean(error)} aria-disabled={loading||Boolean(error)} onSubmitCapture={event=>{if(loading||error){event.preventDefault();event.stopPropagation();}}}>
   <article className={planning?"panel planning-supply-filters":"panel"}><div className="fields two"><label>دستور تولید<select value={currentOrder} onChange={e=>setSelected(e.target.value)}><option value="all">همهٔ دستورهای باز</option>{scopedOrders.map(o=><option key={o.id} value={o.id}>{o.orderCode} · {o.productName} · BOM {o.bomRevisionNo}</option>)}</select></label><label>بخش مصرف قطعه<select aria-label="بخش مصرف قطعه" value={activeModule} onChange={e=>setModuleFilter(e.target.value)}><option value="all">همهٔ بخش‌ها</option>{moduleOptions.map(section=><option key={section} value={section}>{supplySectionLabel(section)}</option>)}</select></label><label>جست‌وجوی قطعه یا کد<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label></div><label className={planning?"planning-check":undefined}><input type="checkbox" checked={shortageOnly} onChange={e=>setShortageOnly(e.target.checked)}/> فقط اقلام دارای کسری</label><details className="planning-guide"><summary>راهنمای کسری و فیلتر بخش</summary><p className="muted">فیلتر، سهم دستورهای دیگر را جابه‌جا نمی‌کند. محصول آمادهٔ منتظر اعلام تولید و ماژول کامل دوباره به نیاز قطعات تبدیل نمی‌شوند.</p><p className="muted">با انتخاب بخش، قطعات مصرفی همان بخش نمایش داده می‌شوند. مقدار کسری هر قطعه مجموع کسری آن در همهٔ بخش‌های دستورهای نمایش‌داده‌شده است.</p></details></article>
   {!scopedOrders.length&&<p className="info-note">{orders.length?'دستور بازی برای محصول و ماه انتخاب‌شده یافت نشد.':'دستور ابلاغ‌شدهٔ بازی وجود ندارد؛ برنامهٔ ماهانه به‌تنهایی نیاز قطعی ایجاد نمی‌کند.'}</p>}
   {(rows.issues.length>0||issuesOnly)&&<div className="notice" role="status">محاسبه کامل نیست؛ {number(rows.issues.length)} ردیف نیازمند بررسی کد یا واحد <button type="button" className="secondary" aria-pressed={issuesOnly} onClick={()=>setIssuesOnly(value=>!value)}>{issuesOnly?'نمایش همهٔ ردیف‌ها':'فقط ردیف‌های ناقص'}</button></div>}
   {issuesOnly&&<article className="panel table-panel"><div className="table-wrap"><table className="mobile-card-table"><thead><tr><th>دستور</th><th>قلم ناقص</th><th>علت</th></tr></thead><tbody>{rows.issues.filter((issue:any)=>`${issue.itemName} ${issue.reason} ${issue.orderCode}`.includes(search.trim())).map((issue:any,index:number)=><tr key={`${issue.orderId}|${issue.lineId}|${index}`}><td data-label="دستور"><bdi dir="ltr">{issue.orderCode}</bdi></td><td data-label="قلم ناقص">{issue.itemName}</td><td data-label="علت">{issue.reason}</td></tr>)}</tbody></table></div></article>}
   {canCreatePurchase&&<label className={planning?"planning-check":undefined}><input type="checkbox" aria-label="انتخاب همهٔ اقلام مجاز نمایان" disabled={!visibleEligible.length||loading} checked={visibleEligible.length>0&&selectedRows.length===visibleEligible.length} onChange={e=>setPurchaseSelection(all=>e.target.checked?[...new Set([...all,...visibleEligible.map(selectionKey)])]:all.filter(key=>!visibleEligible.some(r=>selectionKey(r)===key)))}/> انتخاب همهٔ اقلام مجاز نمایان · {number(selectedRows.length)} قلم انتخاب شده</label>}
   {planning&&!issuesOnly&&<p className="muted supply-balance-help">موجودی انبارها بین دستورها مشترک است؛ «سهم پوشش موجودی» مقدار پوشش همین انتخاب را نشان می‌دهد. خرید باز، موجودی فیزیکی نیست و کسری فیزیکی را صفر نمی‌کند.</p>}
   {!issuesOnly&&scopedOrders.length>0&&<p className="supply-filter-status" role="status">{number(filtered.length)} قلم از {number(rows.length)} قلم در این انتخاب{(search||shortageOnly||activeModule!=='all')&&<button type="button" className="secondary" onClick={()=>{setSearch('');setShortageOnly(false);setModuleFilter('all');}}>پاک‌کردن فیلتر قطعات</button>}</p>}
   {planning ? <article hidden={issuesOnly} className="panel table-panel planning-table supply-material-table">
    <div className="table-wrap"><table className="mobile-card-table" aria-label="کسری قطعات ابلاغ‌شده">
     <thead><tr><th>قطعه</th><th>موجودی انبارها</th><th>نیاز قطعه</th><th>سهم پوشش موجودی</th><th>کسری فیزیکی</th>{canCreatePurchase&&<><th>پوشش خرید و مانده</th><th>انتخاب خرید</th></>}</tr></thead>
     <tbody>{filtered.map(row=>{
       const key=selectionKey(row);
       return <tr key={rowKey(row)}>
        <td data-label="قطعه">
          <strong>{row.itemName}</strong><small className="table-subline">{row.unit}</small><bdi className="supply-material-reference" dir="ltr">{row.itemCode}</bdi>
          <button type="button" className="secondary planning-supply-detail" onClick={()=>setDetailKey(rowKey(row))}>جزئیات نیاز و علت</button>
          {!canCreatePurchase&&<SupplyPurchaseReferences row={row}/>}
        </td>
        <td data-label="موجودی انبارها">{knownQuantity(row.stock)}</td>
        <td data-label="نیاز قطعه">{knownQuantity(row.rawRequired)}</td>
        <td data-label="سهم پوشش موجودی">{completeStockScope&&!row.stockUncertain?knownQuantity(row.allocated):'نامشخص'}</td>
        <td data-label="کسری فیزیکی">
          <SupplyPhysicalShortage row={row} completeStockScope={completeStockScope}/>
        </td>
        {canCreatePurchase&&<td data-label="پوشش خرید و مانده"><SupplyPurchaseBalance row={row} completeStockScope={completeStockScope}/></td>}
        {canCreatePurchase&&<td data-label="انتخاب خرید">{eligible(row)
          ? <label className="planning-purchase-choice"><input type="checkbox" aria-label={`انتخاب ${row.itemName}`} checked={purchaseSelection.includes(key)}
              onChange={event=>setPurchaseSelection(all=>event.target.checked?[...all,key]:all.filter(value=>value!==key))}/>انتخاب</label>
          : <small>{row.purchaseReason||"قابل انتخاب نیست"}</small>}</td>}
       </tr>;
     })}</tbody>
    </table></div>
    {!filtered.length&&scopedOrders.length>0&&<p>قلمی مطابق فیلتر وجود ندارد؛ ردیف‌های نیازمند بررسی را هم ببینید.</p>}
   </article> :
   <article hidden={issuesOnly} className="panel table-panel"><div className="table-wrap"><table className="mobile-card-table"><thead><tr>{canCreatePurchase&&<th>انتخاب خرید</th>}<th>قطعه / کد</th><th>بخش مصرف قطعه</th><th>نیاز BOM</th><th>پوشش ماژول / آماده</th><th>نیاز قطعه</th><th>قابل تخصیص</th><th>کسری</th><th>دستورها</th></tr></thead><tbody>{filtered.map(r=><tr key={r.catalogItemId+'|'+r.unit}>{canCreatePurchase&&<td data-label="انتخاب خرید">{eligible(r)?<label style={{display:"inline-flex",alignItems:"center",gap:".4rem"}}><input type="checkbox" aria-label={`انتخاب ${r.itemName}`} checked={purchaseSelection.includes(selectionKey(r))} onChange={e=>setPurchaseSelection(all=>e.target.checked?[...all,selectionKey(r)]:all.filter(key=>key!==selectionKey(r)))}/> انتخاب برای خرید</label>:<small>{r.purchaseReason||"قابل انتخاب برای خرید نیست"}</small>}</td>}<td data-label="قطعه / کد">{r.itemName}<small className="table-subline"><bdi>{r.itemCode}</bdi> · {r.unit}</small>{r.openPurchases?.map((purchase:{requestId?:string;requestNo?:string},index:number)=><small className="table-subline" key={purchase.requestId||index}>{purchase.requestNo||"درخواست خرید باز دارد"}</small>)}</td><td data-label="بخش مصرف قطعه">{moduleSources.get(rowKey(r))?.map(source=><small className="table-subline" key={source.orderId+"|"+source.section}>{supplySectionLabel(source.section)} · <bdi>{source.orderCode}</bdi></small>)}</td><td data-label="نیاز BOM">{number(r.required)}</td><td data-label="پوشش ماژول / آماده">{knownQuantity(r.moduleOffset)}</td><td data-label="نیاز قطعه">{knownQuantity(r.rawRequired)}</td><td data-label="قابل تخصیص">{knownQuantity(r.allocated)}</td><td data-label="کسری"><strong title={completeStockScope&&!r.stockUncertain?`مقدار دقیق کسری: ${r.shortage} ${r.unit}`:undefined} className={r.shortage?'red-text':''}>{!completeStockScope||r.stockUncertain?'نامشخص':purchaseShortageDisplay(r.shortage,r.unit)} کسری</strong>{completeStockScope&&!r.stockUncertain&&!r.purchaseCoverageUncertain&&<small title={`مقدار دقیق پیشنهاد: ${r.purchaseUncoveredQuantity} ${r.unit}`}>ماندهٔ قابل درخواست: {purchaseShortageDisplay(r.purchaseUncoveredQuantity,r.unit)}</small>}{r.purchaseCoverageLegacyBlocked&&<small>پوشش درخواست قدیمی تفکیک نشده؛ نیازمند بررسی</small>}{r.purchaseCoverageUncertain&&<small>پوشش خرید نامشخص؛ انتقال رسید نیازمند بررسی است</small>}</td><td data-label="دستورها">{r.plans.join('، ')}</td></tr>)}</tbody></table></div>{!filtered.length&&orders.length>0&&<p>قلمی مطابق فیلتر وجود ندارد؛ ردیف‌های نیازمند بررسی را هم ببینید.</p>}</article>}
   {(canCancelOrder||canEditPriority)&&chosen.map(o=><article className="panel" key={o.id}><div className="panel-head"><div><h3><bdi dir="ltr">{o.orderCode}</bdi> · {o.productName}</h3><p>BOM {o.bomRevisionNo} · باقی‌مانده تولید {number(o.remainingTarget)} عدد</p>
    <p>موعد تحویل {o.dueDate?<bdi dir="ltr">{o.dueDate}</bdi>:'ثبت نشده'} · {o.manualPriority==null?'اولویت خودکار':'اولویت دستی '+number(o.manualPriority)}</p></div>
    {canEditPriority&&<button type="button" className="secondary" disabled={busy} onClick={()=>setPriorityDraft({id:o.id,value:o.manualPriority==null?'':String(o.manualPriority),revision:o.priorityRevision??0})}>ویرایش اولویت تأمین</button>}
    {canCancelOrder&&<button type="button" className="secondary" disabled={busy} onClick={()=>{setCancelId(o.id);}}>لغو باقی‌مانده دستور</button>}</div>
    {canEditPriority&&priorityDraft?.id===o.id&&<DraftForm draftId={`production-supply-priority:${o.id}`} onSubmit={e=>{e.preventDefault();void savePriority(e.currentTarget);}}><label>شمارهٔ اولویت<input name="priority" type="number" min="1" max="1000000" step="1" value={priorityDraft?.value??''} onChange={e=>{const value=e.currentTarget.value;setPriorityDraft(current=>current&&({...current,value}));}} placeholder="خالی برای ترتیب موعد"/></label><p className="muted">شمارهٔ کمتر زودتر بررسی می‌شود. خانهٔ خالی ترتیب موعد تحویل را برمی‌گرداند.</p><button className="primary" disabled={busy}>ذخیرهٔ اولویت تأمین</button><button type="button" className="secondary" onClick={e=>{markFormCommitted(e.currentTarget.form);setPriorityDraft(null);}}>انصراف</button></DraftForm>}
    {canCancelOrder&&cancelId===o.id&&<DraftForm draftId={`production-order-cancel:${cancelId}`} onSubmit={e=>{e.preventDefault();void cancelOrder(o.id);}}><label>علت لغو<textarea required minLength={5} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="primary" disabled={busy}>تأیید لغو دستور</button><button type="button" className="secondary" onClick={()=>setCancelId('')}>انصراف</button></DraftForm>}</article>)}
   {injectionMaterialEstimates.some(e=>chosen.some(o=>o.id===e.orderId))&&<details className="panel planning-guide"><summary>برآورد مواد قطعات تزریقی</summary><p>نیاز مادهٔ اصلی از وزن کل قطعه در کسری تعداد، از مرجع تأییدشده یا سابقهٔ معتبر به دست می‌آید. اگر وزن ثبت نشده باشد، تنها با اتصال معتبر قطعه، قالب و ماده در آمار تزریق از وزن مرجع اکسل استفاده می‌شود؛ رنگ و نرم‌کننده از وزن کم نمی‌شوند. این عدد BOM مصوب، مصرف واقعی یا مجوز خرید نیست. مقادیر رنگ و نرم‌کننده در جدول مربوط به همان سابقه‌اند و پیش‌بینی مصرف آینده نیستند.</p><div className="table-wrap"><table className="mobile-card-table"><thead><tr><th>دستور و قطعه</th><th>مادهٔ اصلی</th><th>نیاز برآوردی</th><th>کسری برآوردی</th><th>رنگ و افزودنی در سابقه</th><th>مبنای ثبت</th></tr></thead><tbody>{injectionMaterialEstimates.filter(e=>chosen.some(o=>o.id===e.orderId)).map(e=><tr key={e.orderId+'|'+e.partId}><td data-label="دستور و قطعه">{e.orderCode} · {e.partName}</td><td data-label="مادهٔ اصلی">{e.materialName||'نامشخص'}</td><td data-label="نیاز برآوردی">{e.requiredKg==null?'نامشخص':`${number(e.requiredKg)} کیلوگرم`}</td><td data-label="کسری برآوردی">{e.shortageKg==null?'نامشخص':`${number(e.shortageKg)} کیلوگرم`}</td><td data-label="رنگ و افزودنی در سابقه"><InjectionEstimateAdditives estimate={e}/></td><td data-label="مبنای ثبت">{e.date?(e.sourceKind==='approved-standard'?`مرجع وزن ${e.date}`:e.sourceKind==='workbook-reference'?`وزن مرجع اکسل · اتصال ماده از آمار تزریق ${e.date}`:`آمار تزریق ${e.date}`):'فاقد مبنای معتبر'}{e.referenceWarning&&<small className="table-subline">{e.referenceWarning}</small>}{e.reason&&<small className="table-subline">{e.reason}</small>}{e.workbookReferences?.map((reference:InjectionWorkbookReference)=><small className="table-subline" key={reference.moldCode}><InjectionWorkbookReferenceSummary reference={reference}/></small>)}</td></tr>)}</tbody></table></div></details>}
   {canDraftInjection&&userId&&<InjectionSupplyDraft orders={orders} DatePicker={DatePicker} userId={userId} onSaved={()=>void refresh()}/>}
   {canCreatePurchase&&onOpenPurchase&&(planning
     ? <details className="panel planning-guide"><summary>کسری حداقل موجودی انبار</summary><MinimumPurchasePanel onOpenPurchase={onOpenPurchase}/></details>
     : <MinimumPurchasePanel onOpenPurchase={onOpenPurchase}/>)}
   {canCreatePurchase&&onOpenPurchase&&<button className="primary" disabled={loading||busy||!selectedRows.length} onClick={()=>onOpenPurchase(purchaseDraft())}>ثبت درخواست خرید برای کسری<span> · {number(selectedRows.length)} قلم</span></button>}
  </div>}
  {planning&&detailRow&&<PlanningMaterialDialog title={detailRow.itemName} onClose={()=>setDetailKey('')}>
    <div className="planning-material-context"><strong>نیاز دستورهای ابلاغ‌شدهٔ این انتخاب</strong><p><bdi dir="ltr">{detailRow.itemCode}</bdi> · {detailRow.unit}</p><small>مبنای عملیاتی با برآورد کل برنامهٔ ماهانه متفاوت است. موجودی بین دستورهای باز مشترک است.</small></div>
    {(loading||error)&&<p role="status">{error||'در حال تازه‌سازی؛ جزئیات زیر از دریافت قبلی است.'}</p>}
    <div className="planning-material-metrics">
      <div><small>نیاز قطعه پس از پوشش آماده</small><strong>{knownQuantity(detailRow.rawRequired)} <small>{detailRow.unit}</small></strong></div>
      <div><small>سهم پوشش موجودی مشترک</small><strong>{completeStockScope&&!detailRow.stockUncertain?knownQuantity(detailRow.allocated):'نامشخص'} <small>{detailRow.unit}</small></strong></div>
      <div className="shortage"><small>کسری فیزیکی</small><SupplyPhysicalShortage row={detailRow} completeStockScope={completeStockScope}/></div>
    </div>
    <SupplyMaterialBalance row={detailRow} completeStockScope={completeStockScope}/>
    <p>ابلاغ‌ها: <bdi>{detailRow.plans.join('، ')}</bdi></p>
    {moduleSources.get(rowKey(detailRow))?.map(source=><p key={source.orderId+'|'+source.section}>{supplySectionLabel(source.section)} · <bdi>{source.orderCode}</bdi></p>)}
    <div className="planning-material-context"><strong>خرید باز و اقدام بعدی</strong><SupplyPurchaseBalance row={detailRow} completeStockScope={completeStockScope}/><p>خرید باز موجودی فیزیکی نیست؛ فقط پوشش معتبر آن در ماندهٔ قابل درخواست لحاظ می‌شود.</p></div>
  </PlanningMaterialDialog>}
 </section>;
}
