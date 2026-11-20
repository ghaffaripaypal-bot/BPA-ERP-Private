"use client";
import {formatLocalNumber} from '../../lib/locale-format.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import { displayDigits } from "../../lib/display-format.mjs";
import {
  useEffect,
  useState,
} from "react";










import type {View,CatalogProduct,BomRevision,QualityRelease,ProductionPlanRecord,ProductionOrder,CleanroomMaterialRequest,PackagingBatch,SterileDispatch,WorkflowRecord} from './WorkspaceTypes';
import {formatNumber,toJalaliString,normalizeJalaliDate} from "./WorkspaceShared";


export function ProductionDossierView({
  plans,
  orders,
  records,
  cleanroomRequests,
  qualityReleases,
  packagingBatches,
  sterileDispatches,
  products,
  revisions,
  onNavigate,
}: {
  plans: ProductionPlanRecord[];
  orders: ProductionOrder[];
  records: WorkflowRecord[];
  cleanroomRequests: CleanroomMaterialRequest[];
  qualityReleases: QualityRelease[];
  packagingBatches: PackagingBatch[];
  sterileDispatches: SterileDispatch[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  onNavigate: (view: View) => void;
}) {
  const activeOrders = orders.filter((order) => order.status === "released");
  const archivedOrders = orders.filter(
    (order) => order.status === "closed" || order.status === "cancelled",
  );
  const [showArchive, setShowArchive] = useState(false);
  const visibleOrders = showArchive ? archivedOrders : activeOrders;
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (
      selectedOrderId &&
      !visibleOrders.some((order) => order.id === selectedOrderId)
    )
      setSelectedOrderId("");
  }, [visibleOrders, selectedOrderId]);
  const filteredOrders = visibleOrders.filter((order) =>
    `${order.orderCode} ${order.planCode} ${order.productName} ${order.responsibleName}`.includes(
      query.trim(),
    ),
  );
  const order = visibleOrders.find((item) => item.id === selectedOrderId);
  const orderChooser = (
    <aside className="panel dossier-list">
      <div className="panel-head">
        <div>
          <h3>{showArchive ? "پرونده‌های بسته" : "پرونده‌های جاری"}</h3>
          <p>یک پرونده را انتخاب کنید.</p>
        </div>
      </div>
      <div className="row-actions">
        <button
          type="button"
          className={showArchive ? "secondary" : "row-edit"}
          onClick={() => setShowArchive(false)}
        >
          جاری ({formatLocalNumber(activeOrders.length)})
        </button>
        <button
          type="button"
          className={showArchive ? "row-edit" : "secondary"}
          onClick={() => setShowArchive(true)}
        >
          آرشیو ({formatLocalNumber(archivedOrders.length)})
        </button>
      </div>
      <label className="full-field">
        دستور تولید
        <select
          value={selectedOrderId}
          onChange={(event) => setSelectedOrderId(event.target.value)}
        >
          <option value="">انتخاب دستور تولید</option>
          {visibleOrders.map((item) => (
            <option key={item.id} value={item.id}>
              {item.productName} · {item.orderCode} · {displayDigits(item.workDate)}
            </option>
          ))}
        </select>
      </label>
      <input
        className="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="جست‌وجوی محصول یا دستور…"
      />
      {filteredOrders.map((item) => (
        <button
          type="button"
          key={item.id}
          className={item.id === selectedOrderId ? "active" : ""}
          onClick={() => setSelectedOrderId(item.id)}
        >
          <b>{item.productName}</b>
          <span>{<bdi dir="ltr">{item.orderCode}</bdi>}</span>
          <small>
            {displayDigits(item.workDate)} · {item.responsibleName}
          </small>
        </button>
      ))}
    </aside>
  );
  if (!order)
    return (
      <section className="production-dossier-page">
        <div className="welcome-row compact">
          <div>
            <p className="eyebrow">زنجیره یکپارچه برنامه تا خروج کارخانه</p>
            <h1>{showArchive ? "آرشیو پرونده تولید" : "پرونده تولید"}</h1>
            <p className="muted">
              {visibleOrders.length
                ? "برای مشاهده پرونده و ورود به عملیات مرتبط، یک دستور تولید را صریحاً انتخاب کنید."
                : showArchive
                  ? "پرونده بسته یا لغوشده‌ای در آرشیو نیست."
                  : "برای تشکیل پرونده، ابتدا از برنامه ماهانه یک ابلاغ اجرایی فعال صادر کنید."}
            </p>
          </div>
          <span className="revision-chip">{visibleOrders.length ? "انتخاب نشده" : "بدون پرونده"}</span>
        </div>
        <div className="dossier-layout">
          {orderChooser}
          <article className="panel empty-state">
            <h3>
              {visibleOrders.length
                ? "دستور تولید را انتخاب کنید"
                : showArchive ? "آرشیو خالی است" : "دستور اجرایی فعالی وجود ندارد"}
            </h3>
            <p>
              پرونده تولید محل ورود اطلاعات نیست؛ اطلاعات آن با کد ابلاغ از
              فرم‌های تولید، QC، انبار، بسته‌بندی و خروج کارخانه جمع می‌شود.
            </p>
          </article>
        </div>
      </section>
    );
  const plan = plans.find((item) => item.id === order.planId);
  const product = products.find((item) => item.name === order.productName);
  const revision = revisions.find((item) => item.id === order.bomRevisionId);
  const orderRecords = records.filter(
    (record) => record.workOrderCode === order.orderCode,
  );
  const injectionRecords = orderRecords.filter(
    (record) => record.formType === "injection",
  );
  const productionRecords = orderRecords.filter(
    (record) => record.formType === "production",
  );
  const qcRecords = orderRecords.filter((record) => record.formType === "qc");
  const cleanroom = cleanroomRequests.filter(
    (request) =>
      request.productionOrderId === order.id ||
      request.orderCode === order.orderCode,
  );
  const recordIds = new Set(orderRecords.map((record) => record.id));
  const releases = qualityReleases.filter(
    (release) =>
      recordIds.has(release.sourceRecordId) ||
      release.itemName.includes(order.productName) ||
      order.productName.includes(release.itemName),
  );
  const packages = packagingBatches.filter(
    (batch) =>
      batch.productName === order.productName &&
      (!order.bomRevisionId || batch.bomRevisionId === order.bomRevisionId),
  );
  const finalLots = new Set(
    packages.map((batch) => batch.finalLot).filter(Boolean),
  );
  const dispatches = sterileDispatches.filter(
    (dispatch) =>
      finalLots.has(dispatch.lotNumber) ||
      dispatch.itemName.includes(order.productName) ||
      order.productName.includes(dispatch.itemName),
  );
  const accepted = productionRecords.reduce(
    (sum, record) =>
      sum +
      Number(record.acceptedCount || 0) +
      Number(record.repairedCount || 0),
    0,
  );
  const scrap =
    orderRecords.reduce(
      (sum, record) => sum + Number(record.scrapCount || 0),
      0,
    ) + packages.reduce((sum, batch) => sum + Number(batch.scrapQty || 0), 0);
  const packed = packages.reduce(
    (sum, batch) => sum + Number(batch.packedQty || 0),
    0,
  );
  const dispatched = dispatches.reduce(
    (sum, item) => sum + Number(item.quantity || 0),
    0,
  );
  const stages = [
    {
      label: "برنامه و دستور",
      done: Boolean(plan && order),
      detail: `${plan?.planCode || order.planCode} · ${formatNumber(order.targetCount)} عدد`,
      target: "work-orders" as View,
      action: "مشاهده برنامه اجرایی",
    },
    {
      label: "BOM",
      done: Boolean(revision),
      detail: revision
        ? `${revision.bomName || "BOM"} · نسخه ${formatNumber(revision.revisionNo)}`
        : "BOM متصل نیست",
      target: "bom" as View,
      action: "مشاهده BOM",
    },
    {
      label: "تزریق و مواد",
      done: injectionRecords.length > 0,
      detail: injectionRecords.length
        ? `${formatNumber(injectionRecords.length)} ثبت تزریق`
        : "هنوز ثبت نشده",
      target: "injection-plan" as View,
      action: "بازکردن تزریق",
    },
    {
      label: "QC و کلین‌روم",
      done:
        qcRecords.length > 0 ||
        releases.some((release) => release.status !== "pending_qc"),
      detail: `${formatNumber(qcRecords.length)} فرم QC · ${formatNumber(cleanroom.length)} درخواست قطعه`,
      target: "cleanroom-requests" as View,
      action: "درخواست / مشاهده قطعه",
    },
    {
      label: "ثبت تولید روزانه",
      done: productionRecords.length > 0,
      detail: `${formatNumber(accepted)} عدد قابل قبول`,
      target: "forms" as View,
      action: "ثبت یا مشاهده تولید",
    },
    {
      label: "بسته‌بندی و نهایی",
      done: packages.length > 0,
      detail: `${formatNumber(packed)} عدد بسته‌بندی`,
      target: "packaging" as View,
      action: "مشاهده بسته‌بندی",
    },
    {
      label: "درخواست و چاپ اصالت",
      done: packages.length > 0,
      detail: packages.length
        ? `${formatNumber(packages.length)} بچ آماده چاپ`
        : "پس از ثبت بچ بسته‌بندی",
      target: "packaging" as View,
      action: "درخواست / چاپ اصالت",
    },
    {
      label: "خروج کارخانه",
      done: dispatches.length > 0,
      detail: `${formatNumber(dispatched)} عدد خارج‌شده`,
      target: "sterile-dispatch" as View,
      action: "مشاهده خروج",
    },
  ];
  const completedStages = stages.filter((stage) => stage.done).length;
  const achievement = order.targetCount
    ? Math.min(100, Math.round((accepted / order.targetCount) * 1000) / 10)
    : 0;
  const latestEvents = [
    ...orderRecords.map((record) => ({
      date: record.createdAt,
      title:
        record.formType === "injection"
          ? "ثبت تزریق"
          : record.formType === "qc"
            ? "ثبت QC"
            : "ثبت تولید روزانه",
      detail: `${record.moduleName || record.productName} · ${formatNumber(record.totalCount)} عدد`,
      user: record.createdByName,
    })),
    ...cleanroom.map((request) => ({
      date: request.createdAt,
      title: "درخواست قطعات کلین‌روم",
      detail: `${request.requestNo} · ${request.status}`,
      user: request.requestedByName,
    })),
    ...packages.map((batch) => ({
      date: batch.createdAt,
      title: "ثبت بسته‌بندی",
      detail: `${batch.batchNo} · Lot ${batch.finalLot || "—"}`,
      user: batch.createdByName,
    })),
    ...dispatches.map((dispatch) => ({
      date: dispatch.createdAt,
      title: "خروج از کارخانه",
      detail: `${dispatch.dispatchNo} · ${formatNumber(dispatch.quantity)} ${dispatch.unit}`,
      user: dispatch.createdByName,
    })),
    ...(order.completedDate
      ? [
          {
            date: order.closedAt || order.completedDate,
            title: "ثبت پایان اجرای ابلاغ",
            detail: `تاریخ واقعی ${order.completedDate} · ${order.completedDate === order.workDate ? "طبق برنامه" : order.completedDate < order.workDate ? "زودتر از برنامه" : "دیرتر از برنامه"}`,
            user: order.completedByName || order.responsibleName,
          },
        ]
      : []),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="production-dossier-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">یک شناسه از برنامه تا پایان گردش کارخانه</p>
          <h1>
            {showArchive ? "آرشیو پرونده تولید" : "پرونده تولید"}{" "}
            {<bdi dir="ltr">{order.orderCode}</bdi>}
          </h1>
          <p className="muted">
            تمام ثبت‌های مرتبط با این دستور بدون ورود دوباره اطلاعات در یک نمای
            مدیریتی جمع شده‌اند.
          </p>
        </div>
        <span className="revision-chip">
          {formatNumber(completedStages)} از {formatNumber(stages.length)} مرحله
        </span>
      </div>
      <div className="dossier-layout">
        {orderChooser}
        <div className="dossier-main">
          <div className="warehouse-kpis">
            <article className="panel">
              <span>هدف دستور</span>
              <strong>{formatNumber(order.targetCount)}</strong>
              <small>{displayDigits(plan?.planMonth || "ماه نامشخص")}</small>
            </article>
            <article className="panel">
              <span>خروج اعلام‌شده تولید</span>
              <strong>{formatNumber(accepted)}</strong>
              <small>{achievement.toLocaleString("fa-IR")}٪ تحقق</small>
            </article>
            <article className="panel">
              <span>بسته‌بندی / خروج</span>
              <strong>
                {formatNumber(packed)} / {formatNumber(dispatched)}
              </strong>
              <small>تا پایان گردش کارخانه</small>
            </article>
            <article className="panel">
              <span>ضایعات ثبت‌شده</span>
              <strong>{formatNumber(scrap)}</strong>
              <small>تولید و بسته‌بندی</small>
            </article>
          </div>
          <article className="panel dossier-header">
            <div>
              <span>محصول</span>
              <b>{order.productName}</b>
              <small>{product?.code || "کد محصول نامشخص"}</small>
            </div>
            <div>
              <span>نسخه ساخت</span>
              <b>{revision?.bomName || `BOM ${order.bomRevisionNo || "—"}`}</b>
              <small>{revision?.notes || revision?.sourceName || "توضیحی ثبت نشده"}</small>
            </div>
            <div>
              <span>مسئول تولید</span>
              <b>{order.responsibleName || "—"}</b>
              <small>{order.workDate > toJalaliString(new Date()) ? "برنامه‌ریزی‌شده: " : "تاریخ برنامه: "}{displayDigits(order.workDate)}</small>
            </div>
            <div>
              <span>وضعیت دستور</span>
              <b>
                {order.status === "closed"
                  ? "بسته‌شده"
                  : order.status === "cancelled"
                    ? "لغوشده"
                    : "در جریان"}
              </b>
              <small>{order.notes || "بدون توضیح"}</small>
            </div>
          </article>
          <article className="panel">
            <div className="panel-head">
              <div>
                <h3>مسیر اجرای پرونده</h3>
                <p>
                  هر مرحله یک اقدام دارد؛ برای رفتن به بخش مربوط روی آن بزنید.
                </p>
              </div>
            </div>
            <div className="dossier-stages">
              {stages.map((stage, index) => (
                <button
                  type="button"
                  className={stage.done ? "done" : "pending"}
                  key={stage.label}
                  onClick={() => onNavigate(stage.target)}
                >
                  <i>{stage.done ? "✓" : formatNumber(index + 1)}</i>
                  <b>{stage.label}</b>
                  <small>{stage.detail}</small>
                  <span className="row-edit">{stage.action} ←</span>
                </button>
              ))}
            </div>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>آخرین اسناد متصل</h3>
                <p>کاربر، زمان و سند مبدأ برای پیگیری و ممیزی حفظ می‌شود.</p>
              </div>
              <span className="badge blue">
                {formatNumber(latestEvents.length)} رویداد
              </span>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>رویداد</th>
                    <th>جزئیات</th>
                    <th>ثبت‌کننده</th>
                  </tr>
                </thead>
                <tbody>
                  {latestEvents.length ? (
                    latestEvents.slice(0, 40).map((event, index) => (
                      <tr key={`${event.date}-${index}`}>
                        <td>{displayDigits(normalizeJalaliDate(event.date))}</td>
                        <td>
                          <b>{event.title}</b>
                        </td>
                        <td>{event.detail}</td>
                        <td>{event.user || "—"}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="empty-cell">
                        هنوز سند روزانه‌ای به این دستور متصل نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
