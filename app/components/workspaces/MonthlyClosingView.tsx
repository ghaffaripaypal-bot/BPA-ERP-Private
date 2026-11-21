"use client";
import {DraftForm} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {MonthlyRecordValue} from '../../components/MonthlyRecordValue';
import {readableError} from "../../lib/ui-feedback.mjs";
import { sameProductionMonth } from "../../lib/production-period.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";










import type {MonthlyReport,MonthlyClosing,MonthlyClosingHistory} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,formatNumber,normalizeJalaliDate} from "./WorkspaceShared";
import {jalaliMonthHasEnded} from './WorkspacePrivate';
import {monthlyCloseHasVariance,monthlyReportExportName,monthlyReportExportReady} from '../../lib/monthly-close-variance.mjs';


export function MonthlyClosingView({ onChanged }: { onChanged: () => Promise<void> }) {
  const { openDialog, dialogNode } = useActionDialog();
  const [months, setMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState("");
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [closings, setClosings] = useState<MonthlyClosing[]>([]);
  const [history, setHistory] = useState<MonthlyClosingHistory[]>([]);
  const [canClose, setCanClose] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const loadSeq=useRef(0);
  const load = useCallback(async (month = "") => {
    const requestId=++loadSeq.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/monthly-closing${month ? `?month=${encodeURIComponent(month)}` : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        months?: string[];
        selectedMonth?: string;
        report?: MonthlyReport;
        reportError?: string;
        closings?: MonthlyClosing[];
        history?: MonthlyClosingHistory[];
        permissions?: { canClose: boolean };
        error?: string;
      };
      if (requestId!==loadSeq.current) return;
      if (!response.ok)
        throw new Error(data.error || "گزارش ماهانه دریافت نشد.");
      setMonths(data.months || []);
      setSelectedMonth(data.selectedMonth || month || "");
      setReport(data.report || null);
      setError(data.reportError || "");
      setClosings(data.closings || []);
      setHistory(data.history || []);
      setCanClose(Boolean(data.permissions?.canClose));
    } catch (loadError) {
      if (requestId!==loadSeq.current) return;
      setReport(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "گزارش ماهانه دریافت نشد.",
      );
    } finally {
      if (requestId===loadSeq.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const currentClosing = closings.find(
    (row) => sameProductionMonth(row.planMonth, selectedMonth),
  );
  const submitClose = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!report) return;
    setSaving(true);
    setError("");
    setMessage("");
    const formElement=event.currentTarget,form = new FormData(formElement);
    try {
      const response = await fetch("/api/monthly-closing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "close",
          planMonth: selectedMonth,
          varianceNotes: form.get("varianceNotes"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
        months?: string[];
        selectedMonth?: string;
        report?: MonthlyReport;
        reportError?: string;
        closings?: MonthlyClosing[];
        history?: MonthlyClosingHistory[];
        permissions?: { canClose: boolean };
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ماه بسته نشد.");
      markFormCommitted(formElement);
      setReport(data.report || null);
      setError(data.reportError || "");
      setClosings(data.closings || []);
      setHistory(data.history || []);
      setMessage("ماه با تصویر ثابت گزارش و تاریخچه مدیریتی بسته شد.");
      await onChanged();
    } catch (closeError) {
      setError(
        closeError instanceof Error ? closeError.message : "ماه بسته نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const reopen = async () => {
    const values = await openDialog({
      draftId:`monthly-reopen:${selectedMonth}`,
      title: `بازگشایی ماه ${selectedMonth}`,
      description: "علت و نام کاربر در تاریخچه مدیریتی غیرقابل حذف ثبت می‌شود.",
      confirmLabel: "بازگشایی ماه",
      tone: "danger",
      fields: [
        {
          name: "reason",
          label: "علت بازگشایی",
          type: "textarea",
          required: true,
        },
      ],
    });
    if (!values?.reason.trim()) return;
    setError("");
    const response = await fetch("/api/monthly-closing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reopen",
        planMonth: selectedMonth,
        reason: values.reason,
      }),
    });
    const data = (await response.json()) as {
      report?: MonthlyReport;
        reportError?: string;
      closings?: MonthlyClosing[];
      history?: MonthlyClosingHistory[];
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "ماه بازگشایی نشد.");
      return;
    }
    setReport(data.report || null);
      setError(data.reportError || "");
    markFormCommitted(values);
    setClosings(data.closings || []);
    setHistory(data.history || []);
    setMessage("ماه با ثبت علت بازگشایی شد.");
    await onChanged();
  };
  const exportMonth = async () => {
    if (!report||!monthlyReportExportReady(report,selectedMonth,loading)) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        report.rows.map((row,index) => ({
          ردیف: index+1,
          محصول: row.productName,
          برنامه: row.target,
          تولید: row.production,
          وضعیت_ثبت_تولید:row.recordCounts?(row.recordCounts.production?'ثبت‌شده':'ثبت نشده'):'پوشش ثبت در گزارش قدیمی مشخص نیست',
          مونتاژ_سالم: row.moduleHealthy ?? 0,
          وضعیت_ثبت_مونتاژ:row.recordCounts?(row.recordCounts.modules?'ثبت‌شده':'ثبت نشده'):'نامشخص در گزارش قدیمی',
          ضایعات_قطعات_مونتاژ: row.modulePartScrap ?? 0,
          تزریق_سالم: row.injectionAccepted,
          وضعیت_ثبت_تزریق:row.recordCounts?(row.recordCounts.injection?'ثبت‌شده':'ثبت نشده'):'نامشخص در گزارش قدیمی',
          بسته_بندی: row.packed,
          وضعیت_ثبت_بسته_بندی:row.recordCounts?(row.recordCounts.packaging?'ثبت‌شده':'ثبت نشده'):'نامشخص در گزارش قدیمی',
          محصول_نهایی: row.finalReceived,
          وضعیت_ثبت_دریافت_نهایی:row.recordCounts?(row.recordCounts.finalReceived?'ثبت‌شده':'ثبت نشده'):'نامشخص در گزارش قدیمی',
          ردیفهای_مصرف_ثبت_شده:row.recordCounts?.materialEntries??'نامشخص در گزارش قدیمی',
          ضایعات: row.productionScrap + row.injectionScrap + row.packagingScrap,
          مانده: row.remaining,
          تحقق: `${row.achievement}%`,
        })),
      ),
      "تولید",
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        report.materials.map((row) => ({
          محصول: row.productName,
          مرحله: row.source,
          قلم: row.itemName,
          مقدار: row.quantity,
          واحد: row.unit,
        })),
      ),
      "مصرف مواد",
    );
    writeRtlWorkbook(
      workbook,
      monthlyReportExportName(report),
    );
  };
  const varianceExists = Boolean(report?.rows.some((row) => monthlyCloseHasVariance(row)));
  const monthEnded = jalaliMonthHasEnded(selectedMonth);
  return (
    <section className="monthly-close-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تصویر نهایی تولید، QC، انبار و خرید</p>
          <h1>بستن ماه و مغایرت‌گیری</h1>
          <p className="muted">
            هر ماه پس از رفع کارهای باز با یک Snapshot غیرقابل تغییر بسته
            می‌شود؛ بازگشایی فقط با ثبت علت امکان دارد.
          </p>
        </div>
        <div className="row-actions no-print">
          <button
            className="secondary"
            onClick={exportMonth}
            disabled={!monthlyReportExportReady(report,selectedMonth,loading)}
          >
            خروجی Excel
          </button>
          <button className="secondary" onClick={() => void authorizedPrint()}>
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <article className="panel monthly-filter">
        <label>
          ماه گزارش
          <select
            value={selectedMonth}
            onChange={(event) => {
              setSelectedMonth(event.target.value);
              setReport(null);
              void load(event.target.value);
            }}
          >
            <option value="">انتخاب ماه</option>
            {months.map((month) => (
              <option key={month}>{month}</option>
            ))}
          </select>
        </label>
        <div>
          <span>وضعیت</span>
          <b
            className={`status ${currentClosing?.status === "closed" ? "done" : "active"}`}
          >
            {currentClosing?.status === "closed"
              ? `بسته‌شده · ${currentClosing.closeNo}`
              : currentClosing?.status === "reopened"
                ? "بازگشایی‌شده"
                : "باز"}
          </b>
        </div>
      </article>
      {canClose && report && !monthEnded && (
        <div className="notice">
          <span>⌛</span>
          <b>بستن ماه تا پایان آخرین روز همان ماه شمسی فعال نیست.</b>
        </div>
      )}
      {loading && <div className="panel">در حال محاسبه گزارش…</div>}
      {report && (
        <>
          <div className="report-kpis">
            <article className="panel">
              <span>برنامه</span>
              <strong>{formatNumber(report.totals.target || 0)}</strong>
              <small>{formatNumber(report.rows.length)} محصول</small>
            </article>
            <article className="panel">
              <span>خروج ثبت‌شدهٔ تولید</span>
              <strong><MonthlyRecordValue value={report.totals.production} records={report.recordCounts?.production}/></strong>
              <small>
                بسته‌بندی: <MonthlyRecordValue value={report.totals.packed} records={report.recordCounts?.packaging}/>
              </small>
            </article>
            <article className="panel">
              <span>محصول نهایی</span>
              <strong><MonthlyRecordValue value={report.totals.finalReceived} records={report.recordCounts?.finalReceived}/></strong>
              <small>دریافت‌شده در انبار</small>
            </article>
            <article className="panel">
              <span>کل ضایعات</span>
              <strong>{formatNumber(report.totals.scrap || 0)}</strong>
              <small>تزریق، مونتاژ و بسته‌بندی</small>
            </article>
          </div>
          <p className="form-hint">تولید و مصرف بر اساس تاریخ سند همین ماه محاسبه می‌شود؛ خروج اعلام‌شده به معنی تأیید QC نیست. «ثبت نشده» یعنی سندی برای آن مرحله نداریم، نه اینکه مقدار واقعی صفر است. ستون مونتاژ، تعداد سالم و ضایعات قطعات همان ماژول‌هاست و با خروج اعلامی محصول یا ضایعات محصول جمع نمی‌شود.</p>
          {report.evidenceVersion!==1&&<p className="notice">پوشش ثبت مراحل در این تصویر تاریخی ذخیره نشده است؛ اعداد قبلی حفظ شده‌اند و با اطلاعات امروز جایگزین نشده‌اند.</p>}
          <div className="monthly-blockers">
            {[["درخواست تزریق باز",report.blockers.openInjection],["مصرف با منبع نامشخص",report.blockers.unresolvedSources],["خروجی ماژول اعلام‌نشده",report.blockers.pendingOutput]].map(([label,count])=><article className={`panel ${count ? "blocked" : "clear"}`} key={String(label)}><b>{formatNumber(Number(count || 0))}</b><span>{label}</span></article>)}
            <article
              className={`panel ${report.blockers.pendingReceipt ? "blocked" : "clear"}`}
            >
              <b>{report.blockers.pendingReceipt===undefined?"نامشخص":formatNumber(report.blockers.pendingReceipt)}</b>
              <span>بچ دریافت‌نشده در انبار</span>
            </article>
            <article
              className="panel"
            >
              <b>{formatNumber(report.blockers.openNcr)}</b>
              <span>NCR باز (اطلاعاتی؛ مانع بستن ماه نیست)</span>
            </article>
            <article
              className={`panel ${report.blockers.openCleanroom ? "blocked" : "clear"}`}
            >
              <b>{formatNumber(report.blockers.openCleanroom)}</b>
              <span>درخواست کلین‌روم باز در همین ماه</span>
            </article>
            <article className="panel warning">
              <b>{formatNumber(report.warnings.lowStock)}</b>
              <span>هشدار حداقل موجودی</span>
            </article>
            <article className="panel warning">
              <b>{formatNumber(report.warnings.openPurchases)}</b>
              <span>خرید در گردش تا تحویل انبار (همهٔ دوره‌ها)</span>
            </article>
            {!!report.warnings.invalidForcepsDefectReceipts && <article className="panel warning"><b>{formatNumber(report.warnings.invalidForcepsDefectReceipts)}</b><span>رسید فورسپس معیوب نیازمند بررسی</span></article>}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>تطبیق برنامه تا محصول نهایی</h3>
                <p>اختلاف هر ایستگاه جداگانه دیده می‌شود.</p>
              </div>
              <span
                className={`badge ${report.readyToClose ? "green" : "amber"}`}
              >
                {report.readyToClose ? "قابل بستن" : "دارای کار باز"}
              </span>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>ردیف</th>
                    <th>محصول</th>
                    <th>برنامه</th>
                    <th>تولید ثبت‌شده محصول</th>
                    <th>مونتاژ سالم</th>
                    <th>ضایعات قطعات مونتاژ</th>
                    <th>تزریق: سالم / ضایعات</th>
                    <th>بسته‌بندی: تعداد / ضایعات</th>
                    <th>محصول نهایی</th>
                    <th>ثبت مصرف</th>
                    <th>مانده</th>
                    <th>تحقق</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row,index) => (
                    <tr key={row.productName}>
                      <td>{formatNumber(index+1)}</td>
                      <td>
                        <b>{row.productName}</b>
                      </td>
                      <td>{formatNumber(row.target)}</td>
                      <td>
                        <MonthlyRecordValue value={row.production} records={row.recordCounts?.production}/>
                        <small className="table-subline">
                          ضایعات محصول <MonthlyRecordValue value={row.productionScrap} records={row.recordCounts?.production}/>
                        </small>
                        {Number(row.forcepsProductDefects)>0 && <small className="table-subline">فورسپس معیوب در کنترل کیفیت: {formatNumber(row.forcepsProductDefects ?? 0)}</small>}
                      </td>
                      <td>
                        <MonthlyRecordValue value={row.moduleHealthy ?? 0} records={row.recordCounts?.modules}/>
                      </td>
                      <td className="red-text">
                        <MonthlyRecordValue value={row.modulePartScrap ?? 0} records={row.recordCounts?.modules}/>
                      </td>
                      <td>
                        <MonthlyRecordValue value={row.injectionAccepted} records={row.recordCounts?.injection}/> /{" "}
                        <span className="red-text">
                          <MonthlyRecordValue value={row.injectionScrap} records={row.recordCounts?.injection}/>
                        </span>
                      </td>
                      <td>
                        <MonthlyRecordValue value={row.packed} records={row.recordCounts?.packaging}/> /{" "}
                        <span className="red-text">
                          <MonthlyRecordValue value={row.packagingScrap} records={row.recordCounts?.packagingScrap}/>
                        </span>
                      </td>
                      <td><MonthlyRecordValue value={row.finalReceived} records={row.recordCounts?.finalReceived}/></td>
                      <td>{row.recordCounts?(row.recordCounts.materialEntries?`${formatNumber(row.recordCounts.materialEntries)} ردیف مصرف`:'مصرف ثبت نشده'):'نامشخص در گزارش قدیمی'}</td>
                      <td className={row.remaining ? "red-text" : "green-text"}>
                        {formatNumber(row.remaining)}
                      </td>
                      <td>{row.target?`${row.achievement.toLocaleString("fa-IR")}٪`:"بدون هدف برنامه در این ماه"}</td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          </article>
          <article className="panel table-panel warehouse-history">
            <div className="panel-head">
              <div>
                <h3>مصرف ثبت‌شده مواد و قطعات</h3>
                <p>
                  مصرف تزریق، قطعات مونتاژ و اقلام بسته‌بندی متصل به همین
                  برنامه‌های ماه.
                </p>
              </div>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>محصول</th>
                    <th>مرحله</th>
                    <th>قلم</th>
                    <th>مقدار</th>
                    <th>واحد</th>
                  </tr>
                </thead>
                <tbody>
                  {report.materials.length ? (
                    report.materials.map((row, index) => (
                      <tr
                        key={`${row.productName}-${row.source}-${row.itemName}-${index}`}
                      >
                        <td>{row.productName}</td>
                        <td>{row.source}</td>
                        <td>
                          <b>{row.itemName}</b>
                        </td>
                        <td>{formatNumber(row.quantity)}</td>
                        <td>{row.unit}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="empty-cell">
                        مصرف متصل به این ماه ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
          </article>
          {canClose && currentClosing?.status === "closed" ? (
            <article className="panel monthly-close-action">
              <div>
                <h3>ماه بسته است</h3>
                <p>
                  {currentClosing.closedByName} ·{" "}
                  {displayDigits(normalizeJalaliDate(currentClosing.closedAt))}
                  {currentClosing.varianceNotes
                    ? ` · ${currentClosing.varianceNotes}`
                    : ""}
                </p>
              </div>
              <button
                className="row-delete no-print"
                onClick={() => void reopen()}
              >
                بازگشایی با ثبت علت
              </button>
            </article>
          ) : (
            canClose && (
              <DraftForm draftId={`monthly-closing:${selectedMonth}`}
                className="panel monthly-close-form no-print"
                onSubmit={submitClose}
              >
                <div className="panel-head">
                  <div>
                    <h3>تأیید بستن ماه</h3>
                    <p>
                      {report.readyToClose
                        ? "کارهای کنترلی باز وجود ندارد."
                        : "ابتدا دریافت‌های فیزیکی و درخواست‌های باز عملیاتی را تکمیل کنید؛ QC و NCR اطلاعاتی‌اند."}
                    </p>
                  </div>
                </div>
                <div className="fields two">
                  <label>
                    توضیح مغایرت‌ها
                    <textarea
                      name="varianceNotes"
                      required={varianceExists}
                      placeholder={
                        varianceExists
                          ? "علت اختلاف برنامه، تولید، بسته‌بندی یا محصول نهایی الزامی است"
                          : "اختیاری"
                      }
                    />
                  </label>
                  <label>
                    یادداشت مدیریت
                    <textarea name="notes" placeholder="جمع‌بندی ماه" />
                  </label>
                </div>
                <div className="form-actions">
                  <button
                    className="primary"
                    disabled={saving || !monthEnded || !report.readyToClose}
                  >
                    {saving ? "در حال بستن…" : "بستن قطعی ماه"}
                  </button>
                </div>
              </DraftForm>
            )
          )}
        </>
      )}
      {!report && canClose && currentClosing?.status === "closed" && (
        <button className="row-delete" onClick={() => void reopen()}>بازگشایی با ثبت علت</button>
      )}
      {(error || message) && (
        <div className={error ? "form-error" : "profile-success"}>
          {error ? readableError(error) : message}
        </div>
      )}
      {currentClosing && (
        <article className="panel table-panel warehouse-history">
          <div className="panel-head">
            <div>
              <h3>تاریخچه بستن و بازگشایی</h3>
              <p>نام کاربر، زمان و علت حذف نمی‌شود.</p>
            </div>
          </div>
          <div className="responsive-table">
            <SortableTable>
              <thead>
                <tr>
                  <th>زمان</th>
                  <th>عملیات</th>
                  <th>کاربر</th>
                  <th>توضیح</th>
                </tr>
              </thead>
              <tbody>
                {history
                  .filter((row) => row.closingId === currentClosing.id)
                  .map((row) => (
                    <tr key={row.id}>
                      <td>{displayDigits(normalizeJalaliDate(row.createdAt))}</td>
                      <td>
                        {row.action === "closed" ? "بستن ماه" : "بازگشایی"}
                      </td>
                      <td>{row.createdByName}</td>
                      <td>{row.detail}</td>
                    </tr>
                  ))}
              </tbody>
            </SortableTable>
          </div>
        </article>
      )}
      {dialogNode}
    </section>
  );
}
