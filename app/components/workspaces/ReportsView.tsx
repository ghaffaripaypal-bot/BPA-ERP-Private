"use client";
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import { moduleLaborMinutes, productLaborRecords } from "../../lib/module-labor.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import { isQaOwner } from "../../lib/qa-role.mjs";
import {OPEN_PURCHASE_STATES} from '../../lib/factory-integrity.mjs';
import {
  useMemo, useState,
} from "react";










import type {ModuleRecord,FactoryUser,InventoryItem,InventoryMovement,FormCorrection,PurchaseRequest,ProductionPlanRecord,WorkflowRecord} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,formatNumber,toJalaliString,normalizeJalaliDate} from "./WorkspaceShared";


export function ReportsView({
  records,
  plans,
  workflowRecords,
  items,
  movements,
  purchaseRequests,
  corrections,
  currentUser,
  onPlansChanged,
}: {
  records: ModuleRecord[];
  plans: ProductionPlanRecord[];
  workflowRecords: WorkflowRecord[];
  items: InventoryItem[];
  movements: InventoryMovement[];
  purchaseRequests: PurchaseRequest[];
  corrections: FormCorrection[];
  currentUser: FactoryUser;
  onPlansChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [reportProduct, setReportProduct] = useState("");
  const reportProducts = Array.from(
    new Set(
      [
        ...plans.map((plan) => plan.productName),
        ...records.map((record) => record.productName),
        ...workflowRecords.map((record) => record.productName),
      ].filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b, "fa"));
  const productPlans = reportProduct
    ? plans.filter((plan) => plan.productName === reportProduct)
    : plans;
  const effectiveRecords: ModuleRecord[] = useMemo(() => productLaborRecords(records), [records]);
  const productRecords = reportProduct
    ? effectiveRecords.filter((record) => record.productName === reportProduct)
    : effectiveRecords;
  const productWorkflowRecords = reportProduct
    ? workflowRecords.filter((record) => record.productName === reportProduct)
    : workflowRecords;
  const latestPlan = productPlans[0];
  const totals = productRecords.reduce(
    (sum, record) => ({
      total: sum.total + record.totalCount,
      healthy: sum.healthy + record.healthyCount,
      repairRequired: sum.repairRequired + record.repairPendingCount,
      repairedCorrected: sum.repairedCorrected + record.repairedCount,
      previousReturns: sum.previousReturns + record.returnedCount,
      minutes: sum.minutes + moduleLaborMinutes(record),
    }),
    {
      total: 0,
      healthy: 0,
      repairRequired: 0,
      repairedCorrected: 0,
      previousReturns: 0,
      minutes: 0,
    },
  );
  const target = productPlans.reduce(
    (sum, plan) => sum + Number(plan.targetCount),
    0,
  );
  const accepted = totals.healthy;
  const yieldRate = totals.total
    ? Math.round((accepted / totals.total) * 1000) / 10
    : 0;
  const percent = (value: number) =>
    `${target ? Math.min(100, Math.round((value / target) * 100)) : 0}%`;
  const grouped = Array.from(
    productRecords
      .reduce((map, record) => {
        const current = map.get(record.moduleName) || {
          healthy: 0,
          minutes: 0,
          repairRequired: 0,
          repairedCorrected: 0,
          previousReturns: 0,
        };
        current.healthy += record.healthyCount;
        current.minutes += moduleLaborMinutes(record);
        current.repairRequired += record.repairPendingCount;
        current.repairedCorrected += record.repairedCount;
        current.previousReturns += record.returnedCount;
        map.set(record.moduleName, current);
        return map;
      }, new Map<string, { healthy: number; minutes: number; repairRequired: number; repairedCorrected: number; previousReturns: number }>())
      .entries(),
  );
  const injection = productWorkflowRecords.filter(
    (record) => record.formType === "injection",
  );
  const injectionTotals = injection.reduce(
    (sum, record) => ({
      accepted: sum.accepted + record.acceptedCount,
      scrap: sum.scrap + record.scrapCount,
    }),
    { accepted: 0, scrap: 0 },
  );
  const qcRecords = productWorkflowRecords.filter(
    (record) => record.formType === "qc",
  );
  const qcTotals = qcRecords.reduce(
    (sum, record) => ({
      accepted: sum.accepted + record.acceptedCount,
      rejected: sum.rejected + record.rejectedCount,
    }),
    { accepted: 0, rejected: 0 },
  );
  const activeStock = items.filter(
    (item) => Number(item.currentQty) > 0,
  ).length;
  const lowStock = items.filter(
    (item) =>
      Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty),
  ).length;
  const openPurchases = purchaseRequests.filter(
    (request) => OPEN_PURCHASE_STATES.includes(request.status),
  ).length;
  const planClosures = plans.map((plan) => {
    const planRecords = workflowRecords.filter(
      (record) => record.planId === plan.id,
    );
    const production = planRecords
      .filter((record) => record.formType === "production")
      .reduce(
        (sum, record) => sum + record.acceptedCount + record.repairedCount,
        0,
      );
    const injection = planRecords
      .filter((record) => record.formType === "injection")
      .reduce((sum, record) => sum + record.acceptedCount, 0);
    const qc = planRecords
      .filter((record) => record.formType === "qc")
      .reduce(
        (sum, record) => ({
          accepted: sum.accepted + record.acceptedCount,
          rejected: sum.rejected + record.rejectedCount,
        }),
        { accepted: 0, rejected: 0 },
      );
    return {
      plan,
      production,
      injection,
      qc,
      remaining: Math.max(0, Number(plan.targetCount) - production),
      percent: Number(plan.targetCount)
        ? Math.min(
            100,
            Math.round((production / Number(plan.targetCount)) * 100),
          )
        : 0,
    };
  });
  const closePlan = async (plan: ProductionPlanRecord) => {
    const confirmed = await openDialog({
      title: "بستن برنامه تولید",
      description: `برنامه «${plan.planCode}» از محاسبه کسری مواد فعال خارج و به آرشیو منتقل می‌شود.`,
      confirmLabel: "بستن و آرشیو",
      tone: "danger",
    });
    if (!confirmed) return;
    const response = await fetch("/api/production-plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close", planId: plan.id }),
    });
    if (!response.ok) {
      await openDialog({
        title: "بستن برنامه انجام نشد",
        description: "پاسخ نامعتبر از سرور دریافت شد. دوباره تلاش کنید.",
        confirmLabel: "متوجه شدم",
      });
      return;
    }
    await onPlansChanged();
  };

  const exportReport = async () => {
    const XLSX = await loadXlsx();
    const rows: (string | number)[][] = [
      ["گزارش تولید BPA", ""],
      ["تاریخ گزارش شمسی", toJalaliString(new Date())],
      ["محصول", reportProduct || "همه محصولات"],
      ["برنامه تولید", target],
      ["تولید ناخالص ماژول‌ها", totals.total],
      ["خروجی قابل قبول", accepted],
      ["تعداد تعمیری", totals.repairRequired],
      ["تعمیری اصلاح‌شده (زیرمجموعه سالم)", totals.repairedCorrected],
      ["مرجوعی ماژول قبل", totals.previousReturns],
      ["نفر-ساعت مؤثر پس از استراحت", (totals.minutes / 60).toFixed(1)],
      ["خروجی سالم تزریق", injectionTotals.accepted],
      ["قبول QC", qcTotals.accepted],
      ["رد QC", qcTotals.rejected],
      ["اقلام موجود انبار", activeStock],
      ["درخواست خرید باز", openPurchases],
      [],
      [
        "ماژول",
        "خروجی قابل قبول",
        "تعداد تعمیری",
        "تعمیری اصلاح‌شده",
        "مرجوعی ماژول قبل",
        "نفر-ساعت مؤثر",
      ],
      ...grouped.map(([name, item]) => [
        name,
        item.healthy,
        item.repairRequired,
        item.repairedCorrected,
        item.previousReturns,
        (item.minutes / 60).toFixed(1),
      ]),
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      Object.assign(XLSX.utils.aoa_to_sheet(rows),{"!bpaHeaderRow":rows.findIndex(row=>row[0]==="ماژول")}),
      "گزارش مدیریتی",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-production-report-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">گزارش مدیریتی · داده ثبت‌شده</p>
          <h1>عملکرد و گردش BPA</h1>
          <p className="muted">
            این صفحه فقط از فرم‌های ثبت‌شده تغذیه می‌شود: برنامه، ماژول، تزریق،
            QC، انبار و خرید.
          </p>
        </div>
        <button className="secondary" onClick={exportReport}>
          خروجی Excel
        </button>
      </div>
      <div className="panel report-product-filter">
        <label>
          محصول گزارش
          <select
            value={reportProduct}
            onChange={(event) => setReportProduct(event.target.value)}
          >
            <option value="">همه محصولات</option>
            {reportProducts.map((product) => (
              <option key={product} value={product}>
                {product}
              </option>
            ))}
          </select>
        </label>
        <small>
          با انتخاب محصول، شاخص‌ها و خروجی Excel فقط بر اساس همان محصول محاسبه
          می‌شوند.
        </small>
      </div>
      <div className="report-kpis">
        <article className="panel">
          <span>خروجی سالم تزریق</span>
          <strong>{formatNumber(injectionTotals.accepted)}</strong>
          <small>ضایعات تزریق: {formatNumber(injectionTotals.scrap)}</small>
        </article>
        <article className="panel">
          <span>کنترل کیفیت</span>
          <strong>{formatNumber(qcTotals.accepted)}</strong>
          <small>رد QC: {formatNumber(qcTotals.rejected)}</small>
        </article>
        <article className="panel">
          <span>موجودی فعال</span>
          <strong>{formatNumber(activeStock)}</strong>
          <small>
            {lowStock
              ? `${formatNumber(lowStock)} قلم در حد حداقل`
              : "بدون هشدار حداقل موجودی"}
          </small>
        </article>
        <article className="panel">
          <span>خریدهای باز</span>
          <strong>{formatNumber(openPurchases)}</strong>
          <small>{formatNumber(movements.length)} گردش اخیرِ دریافت‌شده</small>
        </article>
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>بستن ماه و مقایسه هر برنامه</h3>
            <p>
              پس از کنترل تولید، QC و کسری مواد، مدیر تولید می‌تواند برنامه را
              ببندد.
            </p>
          </div>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>برنامه / محصول</th>
                <th>هدف</th>
                <th>تولید ثبت‌شده</th>
                <th>تزریق سالم</th>
                <th>QC قبول / رد</th>
                <th>مانده</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {planClosures.length ? (
                planClosures.map(
                  ({ plan, production, injection, qc, remaining, percent }) => (
                    <tr key={plan.id}>
                      <td>
                        <b>{plan.productName}</b>
                        <small className="table-subline">
                          {plan.planCode} · {displayDigits(plan.planMonth)}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      <td>
                        {formatNumber(production)}{" "}
                        <small>{formatNumber(percent)}٪</small>
                      </td>
                      <td>{formatNumber(injection)}</td>
                      <td>
                        {formatNumber(qc.accepted)} /{" "}
                        <span className="red-text">
                          {formatNumber(qc.rejected)}
                        </span>
                      </td>
                      <td className={remaining ? "red-text" : "green-text"}>
                        {remaining ? formatNumber(remaining) : "تکمیل"}
                      </td>
                      <td>
                        <span
                          className={`status ${plan.status === "closed" ? "done" : "active"}`}
                        >
                          {plan.status === "closed" ? "بسته‌شده" : "فعال"}
                        </span>
                      </td>
                      <td>
                        {(currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser)) &&
                        plan.status === "active" ? (
                          <button
                            type="button"
                            className="row-edit"
                            onClick={() => void closePlan(plan)}
                          >
                            بستن ماه
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ),
                )
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    هنوز برنامه‌ای ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
      </article>
      <div className="report-grid">
        <article className="panel report-main">
          <div className="panel-head">
            <div>
              <h3>برنامه در مقابل عملکرد ثبت‌شده</h3>
              <p>{latestPlan?.planMonth || "بدون برنامه فعال"}</p>
            </div>
            <span className="badge blue">{reportProduct || "همه محصولات"}</span>
          </div>
          <div className="report-bars">
            <div>
              <span>برنامه تولید</span>
              <i>
                <b style={{ width: target ? "100%" : "0%" }} />
              </i>
              <strong>{formatNumber(target)}</strong>
            </div>
            <div>
              <span>تولید ناخالص ماژول‌ها</span>
              <i>
                <b style={{ width: percent(totals.total) }} />
              </i>
              <strong>{formatNumber(totals.total)}</strong>
            </div>
            <div>
              <span>خروجی قابل قبول</span>
              <i>
                <b style={{ width: percent(accepted) }} />
              </i>
              <strong>{formatNumber(accepted)}</strong>
            </div>
            <div>
              <span>تعداد تعمیری</span>
              <i>
                <b style={{ width: percent(totals.repairRequired) }} />
              </i>
              <strong>{formatNumber(totals.repairRequired)}</strong>
            </div>
            <div>
              <span>تعمیری اصلاح‌شده</span>
              <i>
                <b style={{ width: percent(totals.repairedCorrected) }} />
              </i>
              <strong>{formatNumber(totals.repairedCorrected)}</strong>
            </div>
            <div>
              <span>مرجوعی ماژول قبل</span>
              <i>
                <b style={{ width: percent(totals.previousReturns) }} />
              </i>
              <strong>{formatNumber(totals.previousReturns)}</strong>
            </div>
          </div>
        </article>
        <article className="panel donut-card">
          <div
            className="donut"
            style={{
              background: totals.total
                ? `conic-gradient(var(--green) 0 ${yieldRate}%,#c2544c ${yieldRate}% 100%)`
                : "#e8edeb",
            }}
          >
            <div>
              <strong>{yieldRate.toLocaleString("fa-IR")}٪</strong>
              <span>بازده ثبت‌شده</span>
            </div>
          </div>
          <div className="legend">
            <span>
              <i className="lg-green" /> سالم {formatNumber(totals.healthy)}
            </span>
            <span>
              <i className="lg-amber" /> تعمیری{" "}
              {formatNumber(totals.repairRequired)}
            </span>
            <span>
              <i className="lg-blue" /> اصلاح‌شده{" "}
              {formatNumber(totals.repairedCorrected)}
            </span>
            <span>
              <i className="lg-red" /> مرجوعی مرحله قبل{" "}
              {formatNumber(totals.previousReturns)}
            </span>
          </div>
        </article>
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>تحلیل نفر–محصول ماژول‌ها</h3>
            <p>زمان استاندارد بعد از تأیید زمان‌سنجی هر ماژول افزوده می‌شود.</p>
          </div>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>ماژول</th>
                <th>تعداد قابل قبول</th>
                <th>تعداد تعمیری</th>
                <th>تعمیری اصلاح‌شده</th>
                <th>مرجوعی ماژول قبل</th>
                <th>نفر–ساعت مؤثر</th>
                <th>نفر–ساعت استاندارد</th>
                <th>انحراف زمان</th>
              </tr>
            </thead>
            <tbody>
              {grouped.length ? (
                grouped.map(([name, item]) => (
                  <tr key={name}>
                    <td>
                      <b>{name}</b>
                    </td>
                    <td>{formatNumber(item.healthy)}</td>
                    <td>{formatNumber(item.repairRequired)}</td>
                    <td>{formatNumber(item.repairedCorrected)}</td>
                    <td>{formatNumber(item.previousReturns)}</td>
                    <td>
                      {(item.minutes / 60).toLocaleString("fa-IR", {
                        maximumFractionDigits: 1,
                      })}
                    </td>
                    <td>—</td>
                    <td>—</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    هنوز فرم ماژولی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
      </article>
      <article className="panel table-panel warehouse-history">
        <div className="panel-head">
          <div>
            <h3>لاگ اصلاح فرم‌ها</h3>
            <p>
              هر اصلاحیه با فرم مرجع، علت، کاربر و زمان ثبت حفظ می‌شود و حذف یا
              جایگزینی ندارد.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(corrections.length)} اصلاحیه
          </span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>زمان</th>
                <th>فرم مرجع</th>
                <th>شناسه</th>
                <th>علت</th>
                <th>کاربر</th>
              </tr>
            </thead>
            <tbody>
              {corrections.length ? (
                corrections.map((correction) => (
                  <tr key={correction.id}>
                    <td>{displayDigits(normalizeJalaliDate(correction.createdAt))}</td>
                    <td>
                      {correction.sourceType === "module"
                        ? "آمار ماژول"
                        : "فرم واحد"}
                    </td>
                    <td>{correction.sourceId}</td>
                    <td>{correction.reason}</td>
                    <td>{correction.createdByName}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    هنوز اصلاحیه‌ای ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}
