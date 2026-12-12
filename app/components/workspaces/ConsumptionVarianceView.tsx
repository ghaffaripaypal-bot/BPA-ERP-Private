"use client";
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import {VarianceOrderPicker} from '../../components/VarianceOrderPicker';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {ReportTable} from '../../components/ReportTable';
import {readableError} from "../../lib/ui-feedback.mjs";
import {pushAppLocation,replaceAppLocation} from "../../lib/app-history.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";










import type {ConsumptionVarianceOrder,ConsumptionVarianceRow,ConsumptionVarianceReport} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,formatNumber} from "./WorkspaceShared";

const actualUnknownReasons = {
  provenance: "ارتباط ثبت‌های مصرف تأیید نشده است.",
  identity: "تطبیق کالا و ردیف BOM تأیید نشده است.",
  unit: "واحد ثبت‌ها قابل مقایسه نیست.",
};

function VarianceActualSources({ row }: { row: ConsumptionVarianceRow }) {
  const reason = actualUnknownReasons[row.actualUnknownReason ?? "provenance"];
  return (
    <details className="variance-source-details">
      <summary>جزئیات ثبت‌های مصرف</summary>
      <p>{reason}</p>
      {!!row.actualSources?.length && (
        <ul>
          {row.actualSources.map((source, index) => {
            const kind = source.kind === "request" ? "درخواست مواد" : "رسید ماژول";
            if (source.restricted) {
              return <li key={index}>{kind} · جزئیات در دسترس شما نیست</li>;
            }
            const direction = source.quantity === null || source.quantity === 0
              ? "" : source.quantity < 0 ? " · برگشت" : " · برداشت";
            const amount = source.quantity === null
              ? "مقدار نامشخص" : `${formatNumber(Math.abs(source.quantity))} ${source.unit}`;
            return (
              <li key={index}>
                <span>{kind}{direction} {amount}</span>
                {source.href ? (
                  <a href={source.href}><bdi dir="auto">{source.documentLabel || `باز کردن ${kind}`}</bdi></a>
                ) : source.documentLabel ? <bdi dir="auto">{source.documentLabel}</bdi> : null}
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

export function ConsumptionVarianceView() {
  const [orders, setOrders] = useState<ConsumptionVarianceOrder[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [report, setReport] = useState<ConsumptionVarianceReport | null>(null);
  const [stage, setStage] = useState<"all" | "assembly" | "packaging">("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [outputOnly,setOutputOnly]=useState(true);
  const loadSequence=useRef(0);
  const load = useCallback(async (orderId = "") => {
    const sequence=++loadSequence.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/consumption-variance${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        orders?: ConsumptionVarianceOrder[];
        selectedId?: string;
        report?: ConsumptionVarianceReport | null;
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "گزارش انحراف مصرف دریافت نشد.");
      if(sequence!==loadSequence.current)return;
      const receivedOrders=data.orders||[];
      const selected=data.report?{...data.report.order,acceptedQty:data.report.summary.accepted,packedQty:data.report.summary.packed}:null;
      setOrders(selected&&!receivedOrders.some(o=>o.id===selected.id)?[selected,...receivedOrders]:receivedOrders);
      setSelectedId(data.selectedId || "");
      setReport(data.report || null);
      if(orderId&&selected&&selected.acceptedQty<=0&&selected.packedQty<=0)setOutputOnly(false);
      if(!orderId&&data.selectedId){const url=new URL(window.location.href);url.searchParams.set('wo',data.selectedId);replaceAppLocation(window.history.state,'',url.pathname+url.search);}
    } catch (loadError) {
      if(sequence!==loadSequence.current)return;
      setReport(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "گزارش انحراف مصرف دریافت نشد.",
      );
    } finally {
      if(sequence===loadSequence.current)setLoading(false);
    }
  }, []);
  useEffect(() => {
    const restore=()=>void load(new URLSearchParams(window.location.search).get('wo')||'');
    restore();window.addEventListener('popstate',restore);
    return()=>{loadSequence.current++;window.removeEventListener('popstate',restore);};
  }, [load]);
  const selectOrder=(id:string)=>{const url=new URL(window.location.href);url.searchParams.set('wo',id);if(pushAppLocation(window.history.state,'',url.pathname+url.search)){setSelectedId(id);void load(id);}};
  const hasOutput=!!report&&(report.summary.accepted>0||report.summary.packed>0);
  const unknownCount = report?.rows.filter((row) => row.status === "unknown_actual").length ?? 0;
  const statusLabel: Record<ConsumptionVarianceRow["status"], string> = {
    balanced: "مطابق استاندارد",
    over: "اضافه‌مصرف",
    under: "کمتر از استاندارد",
    missing_actual: "مصرف ثبت نشده",
    unknown_actual: "مصرف نامشخص",
    unconfigured: "استاندارد ناقص",
    no_basis: "هنوز خروجی ندارد",
  };
  const stageLabel = (value: ConsumptionVarianceRow["stage"]) =>
    value === "assembly" ? "مونتاژ" : "بسته‌بندی";
  const visibleRows = (report?.rows || []).filter(
    (row) =>
      (stage === "all" || row.stage === stage) &&
      (statusFilter === "all" || row.status === statusFilter) &&
      (!query.trim() ||
        `${row.itemName} ${row.itemCode} ${row.section}`
          .toLocaleLowerCase("fa-IR")
          .includes(query.trim().toLocaleLowerCase("fa-IR"))),
  );
  const exportExcel = async () => {
    if (!report) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        report.rows.map((row) => ({
          دستور: report.order.orderCode,
          محصول: report.order.productName,
          BOM: report.order.bomRevisionNo,
          مرحله: stageLabel(row.stage),
          گروه: row.section,
          قلم: row.itemName,
          کد: row.itemCode,
          مصرف_هر_محصول_BOM: row.perUnitQty,
          مبنای_تولید: row.basisQty,
          مصرف_استاندارد: row.standardQty,
          مصرف_واقعی: row.actualQty,
          مغایرت: row.varianceQty,
          درصد_انحراف: row.variancePercent === null ? "" : row.variancePercent,
          واحد: row.unit,
          وضعیت: statusLabel[row.status],
        })),
      ),
      "انحراف مصرف",
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        report.excludedRows.map((row) => ({
          گروه: row.section,
          قلم: row.itemName,
          مقدار_BOM: row.quantity,
          واحد: row.unit,
          علت_عدم_محاسبه: row.reason,
        })),
      ),
      "موارد خارج گزارش",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-BOM-Variance-${report.order.orderCode}.xlsx`,
    );
  };
  return (
    <section className="consumption-variance-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">مصرف استاندارد BOM در برابر مصرف ثبت‌شده</p>
          <h1>انحراف مصرف دستور تولید</h1>
          <p className="muted">
            استاندارد مونتاژ بر مبنای محصول سالم و تعمیری و استاندارد بسته‌بندی
            بر مبنای تعداد بسته‌بندی‌شده محاسبه می‌شود؛ مصرف مربوط به ضایعات
            به‌صورت اضافه‌مصرف دیده خواهد شد.
          </p>
        </div>
        <div className="row-actions no-print">
          <button
            className="secondary"
            onClick={exportExcel}
            disabled={!report||loading||!hasOutput}
          >
            خروجی Excel
          </button>
          <button
            className="secondary"
            onClick={() => void authorizedPrint()}
            disabled={!report||loading||!hasOutput}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <article className="panel variance-filter">
        <label className="variance-output-only"><input type="checkbox" checked={outputOnly} onChange={e=>setOutputOnly(e.target.checked)}/>فقط دستورهای دارای خروجی</label>
        <VarianceOrderPicker orders={orders} value={selectedId} outputOnly={outputOnly} onSelect={selectOrder}/>
        <label>
          مرحله
          <select
            value={stage}
            onChange={(event) => setStage(event.target.value as typeof stage)}
          >
            <option value="all">همه مراحل</option>
            <option value="assembly">مونتاژ</option>
            <option value="packaging">بسته‌بندی</option>
          </select>
        </label>
        <label>
          وضعیت
          <select
            aria-label="وضعیت"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">همه وضعیت‌ها</option>
            <option value="over">اضافه‌مصرف</option>
            <option value="under">کمتر از استاندارد</option>
            <option value="missing_actual">مصرف ثبت نشده</option>
            <option value="unknown_actual">مصرف نامشخص</option>
            <option value="balanced">مطابق</option>
            <option value="unconfigured">استاندارد ناقص</option>
            <option value="no_basis">بدون خروجی</option>
          </select>
        </label>
        <label>
          جستجوی قلم
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="نام یا کد قطعه"
          />
        </label>
      </article>
      {loading && (
        <div className="panel">در حال محاسبه مصرف استاندارد و واقعی…</div>
      )}
      {error && <div className="form-error">{readableError(error)}</div>}
      {!report && !loading && !error && (
        <p className="panel variance-no-output">
          <span role="status">
            {!orders.length
              ? "هیچ دستور تولیدی در فهرست نیست."
              : outputOnly
                ? "هیچ دستوری با خروجی قابل قبول یا بسته‌بندی در فهرست نیست. برای بررسی دستورهای بدون خروجی، فیلتر «فقط دستورهای دارای خروجی» را بردارید."
                : "برای بررسی دستورهای بدون خروجی، از فهرست بالا دستور تولید را انتخاب کنید."}
          </span>{" "}
          <a href="?view=forms&form=production">باز کردن فرم ثبت تولید</a>
        </p>
      )}
      {report && !loading && !error && (
        <>
          <article className="panel variance-order">
            <div>
              <span>دستور / محصول</span>
              <b>
                {<bdi dir="ltr">{report.order.orderCode}</bdi>} · {report.order.productName}
              </b>
              <small>
                {report.order.planMonth || "—"} · مسئول:{" "}
                {report.order.responsibleName} · BOM{" "}
                {report.order.bomRevisionNo}
              </small>
            </div>
            <div>
              <span>روش محاسبه</span>
              <b>واقعی منهای استاندارد</b>
              <small>
                عدد مثبت = اضافه‌مصرف · عدد منفی = کمتر از استاندارد
              </small>
            </div>
          </article>
          <div className="report-kpis">
            <article className="panel">
              <span>هدف دستور</span>
              <strong>{formatNumber(report.summary.target)}</strong>
              <small>
                پردازش‌شده: {formatNumber(report.summary.processed)}
              </small>
            </article>
            <article className="panel">
              <span>خروجی قابل قبول</span>
              <strong>{formatNumber(report.summary.accepted)}</strong>
              <small>
                ضایعات تولید: {formatNumber(report.summary.productionScrap)}
              </small>
            </article>
            <article className="panel">
              <span>بسته‌بندی‌شده</span>
              <strong>{formatNumber(report.summary.packed)}</strong>
              <small>
                ضایعات بسته‌بندی: {formatNumber(report.summary.packagingScrap)}
              </small>
            </article>
            <article className="panel">
              <span>اقلام دارای انحراف</span>
              <strong
                className={
                  report.summary.over || report.summary.under
                    ? "red-text"
                    : unknownCount ? "" : "green-text"
                }
              >
                {formatNumber(report.summary.over + report.summary.under)}
              </strong>
              <small>
                {formatNumber(report.summary.over)} اضافه ·{" "}
                {formatNumber(report.summary.under)} کسری
                {unknownCount > 0 && ` · ${formatNumber(unknownCount)} مصرف نامشخص`}
              </small>
            </article>
          </div>
          {!hasOutput && (
            <article className="panel variance-no-output">
              <h2>این دستور هنوز خروجی ندارد</h2>
              {outputOnly && <p role="status">دستور انتخاب‌شده خارج از فهرست فیلترشده است.</p>}
              <p>خروجی قابل قبول یا بسته‌بندی برای این دستور ثبت نشده است؛ مبنای عددی مقایسه مصرف وجود ندارد.</p>
              <a href={'?'+new URLSearchParams({view:'forms',form:'production',order:report.order.id})}>باز کردن فرم ثبت تولید</a>
            </article>
          )}
          {hasOutput&&<><p className="report-empty-help no-print">اگر جست‌وجو نتیجه ندارد، نام یا کد قلم را پاک کنید تا همهٔ اقلام دستور انتخاب‌شده دیده شوند. {query&&<button type="button" className="secondary" onClick={()=>setQuery('')}>پاک‌کردن جست‌وجوی قلم</button>}</p>
      <article className="panel table-panel variance-detail">
            <div className="panel-head">
              <div>
                <h2>ریز انحراف مواد و قطعات</h2>
                <p>
                  مقادیر مستقیماً از BOM انتخاب‌شده همان دستور و مصرف‌های متصل
                  به آن خوانده می‌شوند.
                </p>
              </div>
              <span
                className={`badge ${report.summary.over || report.summary.under || unknownCount ? "amber" : "green"}`}
              >
                {formatNumber(visibleRows.length)} ردیف
              </span>
            </div>
            <div className="responsive-table">
              <ReportTable label="انحراف مصرف">
                <thead>
                  <tr>
                    <th>مرحله / گروه</th>
                    <th>قلم BOM</th>
                    <th>استاندارد هر محصول</th>
                    <th>مبنای محاسبه</th>
                    <th>مصرف استاندارد</th>
                    <th>مصرف واقعی</th>
                    <th>مغایرت</th>
                    <th>درصد</th>
                    <th>وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.length ? (
                    visibleRows.map((row) => (
                      <tr key={row.bomLineId}>
                        <td>
                          <b>{stageLabel(row.stage)}</b>
                          <small className="table-subline">
                            {row.section || "—"}{row.segmentRevisionNo ? ` · نسخهٔ BOM ${formatNumber(row.segmentRevisionNo)}` : ""}
                          </small>
                          {row.quantityError && <small>{row.quantityError}</small>}
                        </td>
                        <td>
                          <b>{row.itemName}</b>
                          <small className="table-subline">
                            {row.itemCode || "بدون کد"}
                            {row.actualItemName &&
                            row.actualItemName !== row.itemName
                              ? ` · ثبت‌شده: ${row.actualItemName}`
                              : ""}
                          </small>
                        </td>
                        <td>
                          {row.status === "unconfigured" || row.quantityError ? "نامشخص" : row.perUnitQty
                            ? `${formatNumber(row.perUnitQty)} ${row.unit}`
                            : row.bomQuantity || "تعریف نشده"}
                        </td>
                        <td>{formatNumber(row.basisQty)} عدد</td>
                        <td>
                          {row.status === "no_basis" || (row.status === "unknown_actual" && row.basisQty <= 0 && !row.quantityError)
                            ? "بدون خروجی دستور"
                            : row.status === "unconfigured" || row.standardQty === null
                            ? "—"
                            : `${formatNumber(row.standardQty)} ${row.unit}`}
                        </td>
                        <td className={row.status === "unknown_actual" ? "variance-actual-unknown" : undefined}>
                          {row.status === "unknown_actual" ? (
                            <div>
                              <span>مصرف واقعی: نامشخص</span>
                              <VarianceActualSources row={row} />
                            </div>
                          ) : row.actualQty===null?'نامشخص':row.status==='missing_actual'?'مصرف ثبت نشده':`${formatNumber(row.actualQty)} ${row.unit}`}
                        </td>
                        <td
                          className={
                            (row.varianceQty ?? 0) > 0
                              ? "red-text"
                              : (row.varianceQty ?? 0) < 0
                                ? "green-text"
                                : ""
                          }
                        >
                          {row.status === "no_basis"
                            ? "بدون خروجی دستور"
                            : row.varianceQty === null
                            ? "—"
                            : formatNumber(row.varianceQty)}
                        </td>
                        <td>
                          {row.variancePercent === null
                            ? "—"
                            : `${row.variancePercent.toLocaleString("fa-IR")}٪`}
                        </td>
                        <td>
                          <span
                            className={`status ${row.status === "balanced" ? "done" : row.status === "over" || row.status === "missing_actual" ? "danger" : "pending"}`}
                          >
                            {statusLabel[row.status]}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={9} className="empty-cell">
                        ردیفی با فیلتر انتخاب‌شده وجود ندارد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </ReportTable>
            </div>
          </article>
          {(report.summary.unconfigured > 0 || report.summary.noBasis > 0) && (
            <div className="form-hint">
              {report.summary.unconfigured > 0
                ? `${formatNumber(report.summary.unconfigured)} ردیف BOM مقدار عددی استاندارد ندارد. `
                : ""}
              {report.summary.noBasis > 0
                ? `${formatNumber(report.summary.noBasis)} ردیف هنوز خروجی تولید یا بسته‌بندی برای محاسبه ندارد.`
                : ""}
            </div>
          )}
          {report.excludedRows.length > 0 && (
            <details className="panel variance-excluded">
              <summary>
                مواد تزریق و اقلام خارج از محاسبه این دستور (
                {formatNumber(report.excludedRows.length)} ردیف)
              </summary>
              <p>
                برنامه تزریق مستقل از دستور مونتاژ ثبت می‌شود؛ تا وقتی استاندارد
                وزن ماده برای هر قطعه و اتصال آن به برنامه تزریق کامل نشود، این
                ردیف‌ها عمداً وارد مقایسه نمی‌شوند.
              </p>
              <ul>
                {report.excludedRows.map((row, index) => (
                  <li key={`${row.itemName}-${index}`}>
                    <b>{row.itemName}</b>
                    <span>
                      {displayDigits(row.quantity)} {row.unit} · {row.section || "بدون گروه"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          </>}
        </>
      )}
    </section>
  );
}
