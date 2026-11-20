"use client";
import {usePlanningWorkspace} from '../PlanningWorkspace';
import {matchesPlanningScope} from '../../lib/planning-workspace.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import { displayDigits } from "../../lib/display-format.mjs";
import {
  useState,
} from "react";










import type {FactoryUser,ProductionOrder,ProductionPlanRecord,WorkflowRecord} from './WorkspaceTypes';
import {formatNumber} from "./WorkspaceShared";
import {ProductionKpiScopePanel} from './WorkspacePrivate';


export function ProgressView({currentUser,records,orders,loading,loadError,onRetry}: {
  currentUser?:FactoryUser;
  plans:ProductionPlanRecord[];
  records:WorkflowRecord[];
  orders?:ProductionOrder[];
  loading?:boolean;
  loadError?:string;
  onRetry?:()=>void;
}) {
  const planning=usePlanningWorkspace();
  const [showReport,setShowReport]=useState(()=>orders===undefined||
    (typeof location!=="undefined"&&["period","product_id","product_name","include_overdue"].some(key=>new URLSearchParams(location.search).has(key))));
  if(!planning) return <section><div className="welcome-row compact"><h1>پیشرفت برنامه‌های تولید</h1></div><ProductionKpiScopePanel currentUser={currentUser} revision={records}/></section>;
  const legacyScope=typeof location!=="undefined"&&["period","product_id","product_name","include_overdue"].some(key=>new URLSearchParams(location.search).has(key));
  const useSharedReport=Boolean(planning.scope.product||planning.scope.month||!legacyScope);
  const openOrders=orders?.filter(order=>order.status==="released" && matchesPlanningScope(order,planning.scope,planning.months));
  return <section className="planning-progress">
    <h2>پیشرفت اجرا</h2>
    {openOrders && <article className="panel table-panel planning-table">
      <div className="panel-head"><h3>دستورهای باز</h3><span>{formatNumber(openOrders.length)} دستور</span></div>
      {loading&&<p role="status">در حال دریافت دستورها…</p>}
      {loadError&&<p role="alert">{loadError} <button type="button" className="secondary" onClick={onRetry}>تلاش دوباره</button></p>}
      {!loading&&!loadError&&(openOrders.length ? <div className="table-wrap"><table className="mobile-card-table" aria-label="دستورهای باز"><thead>
        <tr><th>محصول</th><th>تعداد ابلاغ</th><th>مجری</th><th>آخرین تولید</th><th>جزئیات</th></tr>
      </thead><tbody>{openOrders.map(order=><tr key={order.id}>
        <td data-label="محصول">{order.productName}</td>
        <td data-label="تعداد ابلاغ">{formatNumber(order.targetCount)}</td>
        <td data-label="مجری">{order.responsibleName}</td>
        <td data-label="آخرین تولید">{order.actualLastDate?displayDigits(order.actualLastDate):"ثبت نشده"}</td>
        <td data-label="جزئیات"><details><summary>شناسه و تاریخ ابلاغ</summary><p><bdi>{order.orderCode}</bdi> · {displayDigits(order.workDate)}</p></details></td>
      </tr>)}</tbody></table></div> : <p>دستور بازی در این انتخاب یافت نشد.</p>)}
      <button type="button" className="secondary" onClick={()=>planning.navigate("work-orders")}>بازکردن بخش ابلاغ و اقدامات</button>
    </article>}
    <details className="panel planning-progress-report" open={showReport} onToggle={event=>setShowReport(event.currentTarget.open)}>
      <summary>{useSharedReport?"گزارش تحلیلی برنامه و تولید":"گزارش تحلیلی برنامه و تولید · فیلتر پیوند گزارش"}</summary>
      {showReport&&<ProductionKpiScopePanel currentUser={currentUser} revision={records} planningScope={useSharedReport?planning.scope:undefined}/>}
    </details>
  </section>;
}
