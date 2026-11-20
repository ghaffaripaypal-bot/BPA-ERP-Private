/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {usePlanningWorkspace} from '../PlanningWorkspace';
import {matchesPlanningScope} from '../../lib/planning-workspace.mjs';
import {summarizeSupply} from '../../lib/production-supply-summary.mjs';
import "../../injection-workspace.css";
import {WorkspaceSubnav} from "../../components/Workspace";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {ProductionProgressReport} from '../../sections/ProductionProgressReport';
import { displayDigits } from "../../lib/display-format.mjs";
import {planCalendarIssue,productionDateKey} from '../../lib/factory-integrity.mjs';
import {BomCalculationWarning} from '../../components/BomCalculationWarning';
import {
  useEffect,
  useState,
} from "react";










import type {View,FactoryUser,InventoryItem,InventoryCatalogItem,CatalogProduct,BomRevision,BomLine,InjectionWeeklyPlan,ProductionPlanRecord,ProductionOrder,WorkflowRecord} from './WorkspaceTypes';
import {ProductionSupplyPanel,DataFeedback,formatNumber,toJalaliString,JalaliDatePicker} from "./WorkspaceShared";
import {ProductionKpiScopePanel,catalogProductForPlan} from './WorkspacePrivate';


export function PpcView({
  plans,
  orders,
  injectionPlans,
  records,
  products,
  revisions,
  lines,
  catalogItems,
  onNavigate, currentUser,
  loading = false, loadError = "", onRetry,
  injectionLoading = false, injectionError = "", injectionRestricted = false, onRetryInjection,
}: {
  currentUser?: FactoryUser;
  plans: ProductionPlanRecord[];
  orders: ProductionOrder[];
  injectionPlans: InjectionWeeklyPlan[];
  records: WorkflowRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  items: InventoryItem[];
  catalogItems: InventoryCatalogItem[];
  onNavigate: (view: View) => void;
  loading?: boolean; loadError?: string; onRetry?: () => void;
  injectionLoading?: boolean; injectionError?: string; injectionRestricted?: boolean; onRetryInjection?: () => void;
}) {
  const planning = usePlanningWorkspace();
  const hasSupplySection = planning?.available.includes("material-needs");
  const effectiveLoading=loading, effectiveError=loadError;
  const retry=()=>onRetry?.();
  const [tab, setTab] = useState("overview");
  useEffect(() => {
    const root = document.querySelector(".ppc-page");
    const heading = root?.querySelector("h1");
    if (heading) heading.textContent = "مرکز برنامه‌ریزی تولید";
    root?.querySelectorAll("button").forEach((button) => {
      if (button.textContent?.includes("خردکردن و ابلاغ"))
        button.textContent = "تنظیم و ابلاغ برنامه اجرایی";
    });
  }, [tab]);
  
  const availableCatalogItems = catalogItems;
  const activePlans = plans.filter(plan => plan.status === "active" && (!planning || matchesPlanningScope(plan,planning.scope,planning.months)));
  const totalOpenOrders = orders.filter(
    (order) => order.status === "released" && (!planning || matchesPlanningScope(order,planning.scope,planning.months)),
  ).length;
  const [supplyOrders,setSupplyOrders]=useState<any[]|null>(null);
  const [supplyError,setSupplyError]=useState('');
  useEffect(()=>{if(hasSupplySection)return;const c=new AbortController();void(async()=>{try{const r=await fetch('/api/material-needs',{cache:'no-store',signal:c.signal}),d=await r.json();if(!r.ok||!Array.isArray(d.supplyOrders))throw Error(d.error||'محاسبهٔ تأمین دریافت نشد.');setSupplyOrders(d.supplyOrders);setSupplyError('');}catch(e){if(!c.signal.aborted)setSupplyError(e instanceof Error?e.message:'دریافت انجام نشد.');}})();return()=>c.abort();},[orders,hasSupplySection]);
  const allMaterialNeeds=summarizeSupply(supplyOrders||[]);
  if(!supplyOrders||supplyError)allMaterialNeeds.issues.push({lineId:'',itemName:'تأمین',reason:supplyError||'در حال دریافت نیاز واقعی دستورها…'});
  const materialRows = allMaterialNeeds.filter((row) => row.shortage > 0);
  const plansWithoutBom = activePlans.filter((plan) => {
    const product = catalogProductForPlan(products, plan.productName);
    return !revisions.some(
      (revision) =>
        revision.productId === product?.id &&
        revision.status === "active" &&
        lines.some((line) => line.bomRevisionId === revision.id),
    );
  });
  const tabs = [
    { id: "overview", label: "نمای کلی" },
    { id: "schedule", label: "زمان‌بندی" },
    { id: "capacity", label: "ظرفیت و پیشرفت" },
    ...(hasSupplySection ? [] : [{id:"mrp",label:"نیاز مواد MRP"}]),
  ];
  return (
    <section className="ppc-page">
      {activePlans.some(p=>productionDateKey(p.dueDate)<toJalaliString(new Date()))&&<p className="notice">برنامه‌های فعال سررسیدگذشته در MRP حفظ شده‌اند؛ سررسید گذشته به معنی لغو نیاز مواد نیست. آن‌ها را ببندید یا تاریخ اجرا را با ثبت علت اصلاح کنید.</p>}
      {activePlans.some(p=>planCalendarIssue(p))&&<p className="notice">ماه بعضی برنامه‌ها با بازهٔ اجرا متفاوت است؛ عنوان ماه بازنویسی نشده و انتقال/اشتباه باید توسط برنامه‌ریزی تعیین تکلیف شود.</p>}
      {tab==='capacity' && <ProductionProgressReport/>}
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">برنامه‌ریزی، کنترل ظرفیت و نیاز مواد</p>
          <h1>مرکز برنامه‌ریزی PPC</h1>
          <p className="muted">
            تصمیم‌های ماهانه، اجرای روزانه، برنامه تزریق و کمبودهای BOM در یک
            کارپوشه.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => onNavigate("material-needs")}
          >
            ریز MRP و پیشنهاد خرید
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => onNavigate("work-orders")}
          >
            خردکردن و ابلاغ تولید
          </button>
        </div>
      </div>
      <WorkspaceSubnav
        label="بخش‌های PPC"
        items={tabs}
        active={tab}
        onChange={setTab}
      />
      <DataFeedback loading={effectiveLoading} error={effectiveError} onRetry={retry} label="اطلاعات برنامه‌ریزی و تولید"/>
      {!effectiveLoading&&!effectiveError&&<BomCalculationWarning productIds={plans.filter(p=>p.status==="active").map(p=>catalogProductForPlan(products,p.productName)?.id||"")} products={products} revisions={revisions} lines={lines} catalogItems={availableCatalogItems}/>}
      {!effectiveLoading&&!effectiveError&&<section className="kpi-grid plan-kpis">
        <article className="kpi-card">
          <span>دستور باز (همه ابلاغ‌ها)</span>
          <strong>{formatNumber(totalOpenOrders)}</strong>
          <small>نیازمند پیگیری سرپرست تولید</small>
        </article>
        {hasSupplySection
          ? <article className="kpi-card"><button type="button" className="secondary" onClick={()=>planning?.navigate("material-needs")}>کسری مواد سفارش‌های ابلاغ‌شده</button></article>
          : <article className="kpi-card">
          <span>کسری مواد (دامنه مستقل MRP)</span>
          <strong>{allMaterialNeeds.issues.length?"نامشخص":formatNumber(materialRows.length)}</strong>
          <small>{allMaterialNeeds.issues.length?"BOM نیازمند اصلاح است؛ کسری کامل محاسبه نشده":"از "+formatNumber(allMaterialNeeds.length)+" قلم BOM فعال"}</small>
        </article>}
      </section>}
      {plansWithoutBom.length > 0 && (
        <article className="notice">
          <div className="pulse" />
          <div>
            <b>برنامه بدون BOM فعال</b>
            <span>
              {plansWithoutBom
                .map((plan) => `${plan.productName} (${plan.planCode})`)
                .join("، ")}
              ؛ تا تعریف BOM کامل، MRP و ابلاغ تولید برای این ردیف صادر نمی‌شود.
            </span>
          </div>
          <button
            type="button"
            className="row-edit"
            onClick={() => onNavigate("bom")}
          >
            تکمیل BOM
          </button>
        </article>
      )}
      {(tab === "overview" || tab === "capacity") && <ProductionKpiScopePanel currentUser={currentUser} revision={records}/>}
      {tab === "schedule" && (
        <section className="split-grid">
          <article className="panel table-panel">
            <div className="panel-head">
              <h3>دستورهای تولید</h3>
              <button
                type="button"
                className="row-edit"
                onClick={() => onNavigate("work-orders")}
              >
                خردکردن و ابلاغ
              </button>
            </div>
            <ul className="board-list">
              {orders.length ? (
                orders.slice(0, 8).map((order) => (
                  <li key={order.id}>
                    <span>▦</span>
                    <div>
                      <b>{order.productName}</b>
                      <small>
                        {displayDigits(order.workDate)} · {formatNumber(order.targetCount)} عدد
                        · BOM {order.bomRevisionNo}
                      </small>
                    </div>
                  </li>
                ))
              ) : (
                <li>
                  <span>—</span>
                  <div>
                    <b>ابلاغی ثبت نشده است</b>
                    <small>
                      بعد از انتخاب BOM، برنامه ماهانه را برای آقای یزدان به
                      ابلاغ روزانه خرد کنید.
                    </small>
                  </div>
                </li>
              )}
            </ul>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <h3>برنامه تزریق مستقل</h3>
              {!injectionRestricted && <button
                type="button"
                className="row-edit"
                onClick={() => onNavigate("injection-plan")}
              >
                مشاهده همه
              </button>}
            </div>
            {injectionRestricted ? <p className="notice">مشاهدهٔ برنامهٔ تزریق برای این حساب مجاز نیست؛ سایر اطلاعات برنامه‌ریزی و نیاز مواد در دسترس‌اند.</p> : <>
            <DataFeedback loading={injectionLoading} error={injectionError} onRetry={onRetryInjection} label="برنامه‌های تزریق"/>
            {!injectionLoading && !injectionError && <ul className="board-list">
              {injectionPlans.length ? (
                injectionPlans.slice(0, 8).map((row) => (
                  <li key={row.id}>
                    <span>◉</span>
                    <div>
                      <b>{row.partName || row.productName}</b>
                      <small>
                        {row.machineCode} · قالب {row.moldCode || "—"} ·{" "}
                        {formatNumber(row.targetCount)} عدد
                      </small>
                    </div>
                  </li>
                ))
              ) : (
                <li>
                  <span>—</span>
                  <div>
                    <b>برنامه تزریق ثبت نشده است</b>
                    <small>
                      برنامه تزریق مستقل از برنامه ماهانه، براساس قالب و دستگاه
                      ثبت می‌شود.
                    </small>
                  </div>
                </li>
              )}
            </ul>}</>}
          </article>
        </section>
      )}
      {tab === "mrp" && !hasSupplySection && <fieldset disabled={effectiveLoading || Boolean(effectiveError)} style={{border:0,padding:0,margin:0,minWidth:0}} onSubmitCapture={event=>{if(effectiveLoading || effectiveError){event.preventDefault();event.stopPropagation();}}}><ProductionSupplyPanel DatePicker={JalaliDatePicker} refreshToken={orders}/></fieldset>}

    </section>
  );
}
