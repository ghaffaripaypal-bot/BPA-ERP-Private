"use client";
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {CollectionTable} from "../../components/CollectionTable";
import {BomCalculationWarning} from '../../components/BomCalculationWarning';
import {
  useState,
} from "react";










import type {InventoryItem,InventoryCatalogItem,CatalogProduct,BomRevision,BomLine,ProductionPlanRecord,IssuedMaterialOrder} from './WorkspaceTypes';
import {DataFeedback,formatNumber} from "./WorkspaceShared";
import {catalogProductForPlan,calculateMaterialNeeds} from './WorkspacePrivate';


export function MaterialNeedsView({
  parentPlanVisible = true,
  issuedOrders = [],
  plans,
  loading = false,
  loadError = "",
  products,
  revisions,
  lines,
  items,
  catalogItems,
  onOpenPurchase,
  canCreatePurchase,
}: {
  parentPlanVisible?:boolean;
  issuedOrders?:IssuedMaterialOrder[];
  plans: ProductionPlanRecord[];
  loading?: boolean;
  loadError?: string;
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  items: InventoryItem[];
  catalogItems: InventoryCatalogItem[];
  onOpenPurchase: () => void;
  canCreatePurchase: boolean;
}) {
  const [selectedPlanId, setSelectedPlanId] = useState("all");
  const availableItems=items;
  const availableCatalogItems=catalogItems;
  const effectivePlans:ProductionPlanRecord[]=parentPlanVisible?plans:issuedOrders.map(order=>({id:order.id,planCode:order.orderCode||order.id,planBatchCode:"",planMonth:"",productName:order.productName,bomRevisionId:order.bomRevisionId||"",bomRevisionNo:order.bomRevisionNo||0,targetCount:order.targetCount,startDate:"",dueDate:"",lotNumber:"",priority:"normal",status:"active",notes:"",createdByUserId:"",createdByName:"",createdAt:""}));
  const activePlans = effectivePlans.filter((plan) => plan.status === "active");
  const filteredPlans =
    selectedPlanId === "all"
      ? activePlans
      : activePlans.filter((plan) => plan.id === selectedPlanId);
  // محاسبه باید دقیقاً با همان انتخاب فعلی کاربر انجام شود؛ با تغییر برنامه،
  // حتی اگر داده های انبار هنوز در حال تازه سازی باشند، نتیجه قبلی نمایش داده نشود.
  const needs = calculateMaterialNeeds(
    filteredPlans,
    products,
    revisions,
    lines,
    availableItems,
    availableCatalogItems,
  );
  const missingBomIssues = needs.issues.filter(issue => issue.lineId.startsWith("plan:"));
  const shortageCount = needs.filter((item) => item.shortage > 0).length;
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">{parentPlanVisible?"BOM فعال × برنامه‌های ماهانه × موجودی انبار":"نیاز دستورهای ابلاغ‌شده × موجودی انبار مجاز"}</p>
          <h1>کسری مواد و پیشنهاد خرید</h1>
          <p className="muted">
            {parentPlanVisible?"نمای پیش‌فرض، نیاز تجمیعی همه برنامه‌های فعال است. برای بررسی یک برنامه، آن را از فیلتر انتخاب کنید.":"این بخش فقط نیاز دستورهای ابلاغ‌شده را نشان می‌دهد؛ برنامهٔ ماهانه و هدف‌های ابلاغ‌نشده نمایش داده نمی‌شوند."}
          </p>
        </div>
        {canCreatePurchase && (
          <button type="button" className="primary" onClick={onOpenPurchase} disabled={needs.issues.length > 0} title={needs.issues.length ? "ابتدا ابهام مقدار، واحد یا BOM را رفع کنید." : ""}>
            ثبت درخواست خرید
          </button>
        )}
      </div>
      <article className="panel">
        <div className="fields two">
          <label>
            {parentPlanVisible?"مبنای محاسبه MRP":"مبنای نیاز دستورهای ابلاغ‌شده"}
            <select
              value={selectedPlanId}
              onChange={(event) => setSelectedPlanId(event.target.value)}
            >
              <option value="all">{parentPlanVisible?"تجمیع همه برنامه‌های فعال":"همهٔ دستورهای ابلاغ‌شده"}</option>
              {activePlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.planCode} · {plan.productName} ·{" "}
                  {formatNumber(plan.targetCount)} عدد
                </option>
              ))}
            </select>
          </label>
          <div className="form-hint">
            {selectedPlanId === "all"
              ? `${formatNumber(activePlans.length)} ${parentPlanVisible?"برنامه فعال":"دستور ابلاغ‌شده"} در محاسبه هستند.`
              : parentPlanVisible?"نیاز و کسری فقط برای برنامه انتخاب‌شده محاسبه می‌شود.":"نیاز و کسری فقط برای دستور انتخاب‌شده محاسبه می‌شود."}
          </div>
        </div>
      </article>
      <DataFeedback loading={loading} error={loadError} label="اطلاعات گزارش تولید و موجودی"/>
      {!loading && !loadError && missingBomIssues.length > 0 && <div className="notice bom-calculation-warning" role="alert">
        <b>نیاز مواد بعضی برنامه‌ها نامشخص است؛ محاسبهٔ MRP آن‌ها متوقف شد.</b>
        <p>برای برنامه‌های بدون BOM معتبر، عدد صفر فرض نشده و درخواست خرید تا رفع ابهام فعال نیست.</p>
        <ul>{missingBomIssues.map(issue => <li key={issue.lineId}>{issue.itemName} — {issue.reason}</li>)}</ul>
        <a href="?view=bom">تکمیل و انتخاب BOM</a>
      </div>}
      {!loading&&!loadError&&<BomCalculationWarning productIds={filteredPlans.map(p=>catalogProductForPlan(products,p.productName)?.id||"")} products={products} revisions={revisions} lines={lines} catalogItems={availableCatalogItems}/>}
      {!loading && !loadError && <div className="report-kpis">
        <article className="panel">
          <span>{parentPlanVisible?"برنامه در محاسبه":"دستور در محاسبه"}</span>
          <strong>{formatNumber(filteredPlans.length)}</strong>
          <small>
            {selectedPlanId === "all"
              ? (parentPlanVisible?"تجمیع برنامه‌های فعال":"تجمیع دستورهای ابلاغ‌شده")
              : (parentPlanVisible?"فیلتر برنامه انتخاب‌شده":"فیلتر دستور انتخاب‌شده")}
          </small>
        </article>
        <article className="panel">
          <span>اقلام دارای کسری</span>
          <strong className={shortageCount ? "red-text" : "green-text"}>
            {formatNumber(shortageCount)}
          </strong>
          <small>
            {shortageCount ? "نیازمند تامین یا انتقال" : "کسری محاسبه نشد"}
          </small>
        </article>
        <article className="panel">
          <span>ردیف‌های BOM محاسبه‌شده</span>
          <strong>{formatNumber(needs.length)}</strong>
          <small>نسخه فعال محصول</small>
        </article>
        <article className="panel">
          <span>وضعیت موجودی</span>
          <strong>{shortageCount ? "نیازمند اقدام" : "کافی"}</strong>
          <small>موجودی انبارهای مجاز تجمیع شده است</small>
        </article>
      </div>}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>ریز نیاز مواد و قطعات</h3>
            <p>ردیف‌های قرمز یعنی موجودی ثبت‌شده برای پوشش برنامه کافی نیست.</p>
          </div>
          <span className={`badge ${shortageCount ? "red" : "green"}`}>
            {formatNumber(shortageCount)} کسری
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable label="نیاز مواد" loading={loading} error={loadError}>
            <thead>
              <tr>
                <th>قلم</th>
                <th>{parentPlanVisible?"برنامه‌های مرتبط":"دستورهای مرتبط"}</th>
                <th>نیاز برنامه</th>
                <th>موجودی ثبت‌شده</th>
                <th>کسری / مازاد</th>
              </tr>
            </thead>
            <tbody>
              {needs.length ? (
                needs.map((item) => (
                  <tr key={`${item.itemName}-${item.unit}`}>
                    <td>
                      <b>{item.itemName}</b>
                      <small className="table-subline">{item.unit}</small>
                    </td>
                    <td>{item.plans.join("، ")}</td>
                    <td>
                      {formatNumber(item.required)} {item.unit}
                    </td>
                    <td>
                      {formatNumber(item.stock)} {item.unit}
                    </td>
                    <td className={item.shortage ? "red-text" : "green-text"}>
                      {item.shortage
                        ? `${formatNumber(item.shortage)} کسری`
                        : "کافی"}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    {parentPlanVisible?"برای محاسبه، برنامه فعال و BOM دارای مقدار مصرف لازم است.":"دستور ابلاغ‌شده با BOM معتبر برای محاسبه پیدا نشد."}
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>
    </section>
  );
}
