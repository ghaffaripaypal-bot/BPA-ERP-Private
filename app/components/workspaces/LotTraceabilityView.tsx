"use client";
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {readableError,statusText,traceText,tableSearchText} from "../../lib/ui-feedback.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";










import type {LotTrace} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,DataFeedback,formatNumber,normalizeJalaliDate} from "./WorkspaceShared";
import {formatJalaliDateTime} from './WorkspacePrivate';


export function LotTraceabilityView() {
  const [query, setQuery] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("lot") || "",
  );
  const [recentLots, setRecentLots] = useState<
    Array<{ lot: string; lastDate: string }>
  >([]);
  const [trace, setTrace] = useState<LotTrace | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [chronological,setChronological] = useState(true);
  const requestGeneration = useRef(0);
  const load = useCallback(async (lot = "") => {
    const generation = ++requestGeneration.current;
    setLoading(true);
    setError("");
    setTrace(null);
    try {
      const response = await fetch(
        `/api/lot-traceability${lot ? `?lot=${encodeURIComponent(lot)}` : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        recentLots?: Array<{ lot: string; lastDate: string }>;
        trace?: LotTrace | null;
        error?: string;
      };
      if(generation !== requestGeneration.current)return;
      if (!response.ok) throw new Error(data.error || "گزارش Lot دریافت نشد.");
      setRecentLots(data.recentLots ?? []);
      setTrace(data.trace ?? null);
    } catch (loadError) {
      if(generation === requestGeneration.current)setError(readableError(loadError,"گزارش Lot دریافت نشد."));
    } finally {
      if(generation === requestGeneration.current)setLoading(false);
    }
  }, []);
  useEffect(() => {
    const lot = new URLSearchParams(window.location.search).get("lot") || "";
    void load(lot);
  }, [load]);
  const search = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!query.trim()){setError("شماره Lot را وارد کنید.");return;}
    await load(query.trim());
  };
  const events = useMemo(() => {
    if(!trace)return [];
    if(!chronological)return trace.events;
    return trace.events.map((event,index)=>{
      const formatted=tableSearchText(formatJalaliDateTime(event.date));
      const key=`${formatted.match(/\d{4}\/\d{2}\/\d{2}/)?.[0] || "9999/99/99"} ${formatted.match(/\d{2}:\d{2}(?::\d{2})?/)?.[0] || "00:00:00"}`;
      return {event,index,key};
    }).sort((a,b)=>a.key.localeCompare(b.key)||a.index-b.index).map(row=>row.event);
  },[trace,chronological]);
  const exportExcel = async () => {
    if (!trace) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        events.map((event) => ({
          مرحله: event.stage,
          تاریخ: event.date,
          شرح: event.title,
          جزئیات: traceText(event.detail),
          کاربر: event.user,
          تعداد: event.quantity,
          واحد: event.unit,
          Lot: event.lot,
        })),
      ),
      "مسیر Lot",
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet([
        ...trace.inputs.injectionMaterials.map((row) => ({
          گروه: "مواد تزریق",
          قلم: row.itemName,
          Lot: row.lotNumber,
          مقدار: "",
          واحد: "",
        })),
        ...trace.inputs.assemblyParts.map((row) => ({
          گروه: "قطعات مونتاژ",
          قلم: row.itemName,
          Lot: row.lotNumber,
          مقدار: row.quantity,
          واحد: row.unit,
        })),
        ...trace.inputs.packagingMaterials.map((row) => ({
          گروه: "اقلام بسته‌بندی",
          قلم: row.itemName,
          Lot: row.lotNumber,
          مقدار: row.quantity,
          واحد: row.unit,
        })),
      ]),
      "مواد و قطعات",
    );
    await writeRtlWorkbook(workbook, `BPA-Lot-${trace.requestedLot}.xlsx`);
  };
  const inputRows = trace
    ? [
        ...trace.inputs.injectionMaterials.map((row) => ({
          group: "مواد تزریق",
          ...row,
          quantity: 0,
          unit: "",
        })),
        ...trace.inputs.assemblyParts.map((row) => ({
          group: "قطعات مونتاژ",
          ...row,
        })),
        ...trace.inputs.packagingMaterials.map((row) => ({
          group: "اقلام بسته‌بندی",
          ...row,
        })),
      ]
    : [];
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">شناسنامه کامل ساخت تا خروج</p>
          <h1>ردیابی یکپارچه Lot</h1>
          <p className="muted">
            Lot محصول را جستجو کنید تا برنامه، تزریق، مونتاژ، QC، بسته‌بندی،
            موجودی نهایی و خروج از کارخانه یکجا نمایش داده شود.
          </p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- intentional full navigation to a root query view; the app history layer does not use Next router links */}
          <p className="form-hint">این صفحه برای جست‌وجوی سوابق Lot است. برای ثبت دستی شناسنامهٔ ردیابی، <a href="/?view=qc-inspections&qc=trace_form">فرم شناسایی ردیابی محصول</a> را باز کنید.</p>
        </div>

        {trace && trace.events.length > 0 && (
          <button type="button" className="secondary" onClick={exportExcel}>
            خروجی Excel
          </button>
        )}
      </div>
      <form data-no-unsaved-guard="true" className="panel report-product-filter lot-search-form" noValidate onSubmit={search}>
        <label>
          شماره Lot
          <input
            dir="ltr" aria-label="شماره Lot"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            list="recent-lots"
            placeholder="Lot محصول یا بچ مونتاژ"
            required
          />
          <datalist id="recent-lots">
            {recentLots.map((row) => (
              <option key={row.lot} value={row.lot} />
            ))}
          </datalist>
        </label>
        <button className="primary" disabled={loading}>
          {loading ? "در حال ردیابی…" : "جستجوی Lot"}
        </button>
        <div className="lot-recent" aria-label="Lotهای اخیر">
          <b>Lotهای اخیر</b>
          {recentLots.slice(0,6).map(row => <button key={row.lot} type="button" className="secondary" dir="ltr" onClick={() => {setQuery(row.lot);void load(row.lot);}}><bdi dir="ltr">{row.lot}</bdi></button>)}
          {!recentLots.length && !loading && !error && <span>هنوز Lot ثبت نشده است.</span>}
        </div>
        <DataFeedback loading={loading} error={error} label="مسیر Lot" onRetry={() => load(query.trim())} />
        {!loading && !error && trace && trace.events.length === 0 && <p className="lot-empty" role="status">برای Lot «{trace.requestedLot}» رویدادی پیدا نشد. این نتیجه به معنی کامل‌بودن مسیر تولید نیست.</p>}
      </form>
      {trace && trace.events.length > 0 && (
        <>
          {Boolean(trace.evidenceGaps?.length) && <article className="panel" aria-label="کاستی‌های اسناد ردیابی">
            <h3>کاستی‌های اسناد این LOT</h3>
            <ul>{trace.evidenceGaps?.map(gap => <li key={gap}>{gap}</li>)}</ul>
          </article>}
          <div className="report-kpis">
            <article className="panel">
              <span>محصول</span>
              <strong>{trace.productName}</strong>
              <small>
                {trace.relatedLots.length > 1
                  ? `Lotهای متصل: ${trace.relatedLots.join(" ← ")}`
                  : `Lot: ${trace.requestedLot}`}
              </small>
            </article>
            <article className="panel">
              <span>بسته‌بندی‌شده</span>
              <strong>{formatNumber(trace.totals.packed)}</strong>
              <small>عدد ثبت‌شده برای Lot</small>
            </article>
            <article className="panel">
              <span>موجودی محصول نهایی</span>
              <strong>{formatNumber(trace.totals.finishedStock)}</strong>
              <small>موجودی فعلی همین Lot</small>
            </article>
            <article className="panel">
              <span>خارج‌شده از کارخانه</span>
              <strong>{formatNumber(trace.totals.dispatched)}</strong>
              <small>ارسال برای استریل</small>
            </article>
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>مسیر گردش Lot</h3>
                <p>{chronological ? "رویدادها بر اساس تاریخ سند مرتب‌اند؛ ساعت فقط در اسناد دارای ساعت وجود دارد." : "رویدادها بر اساس مراحل کارخانه مرتب شده‌اند."}</p>
              </div>
              <span className="badge blue">
                {formatNumber(trace.events.length)} رویداد
              </span>
            </div>
            <label className="inline-check no-print"><input type="checkbox" checked={chronological} onChange={event=>setChronological(event.target.checked)}/>مرتب‌سازی بر اساس تاریخ (به‌جای مراحل کارخانه)</label>
            <ol className="lot-timeline" aria-label="رویدادهای گردش Lot">
              {events.map((event,index)=><li key={event.id}>
                <span className="lot-event-index">{formatNumber(index+1)}</span>
                <div><span className="status active">{statusText(event.stage)}</span><time>{displayDigits(normalizeJalaliDate(event.date))}</time>
                <h4>{traceText(event.title)}</h4><p>{traceText(event.detail)}</p>
                <p className="muted">{formatNumber(event.quantity)} {event.unit} · Lot: <b dir="ltr">{event.lot||"—"}</b> · {event.user||"نامشخص"}</p>
                {event.id.startsWith("qc-")&&<a className="text-button" href={`/?view=transfer&release=${encodeURIComponent(event.id.slice(3))}`}>بازکردن بچ مرتبط ←</a>}
                {event.id.startsWith("order-")&&<a className="text-button" href={`/?view=production-orders&task=${encodeURIComponent(event.id.slice(6))}`}>بازکردن برنامهٔ اجرایی مرتبط ←</a>}
                {event.id.startsWith("inspection-")&&<a className="text-button" href={`/?view=qc-inspections&qc=release&lot=${encodeURIComponent(event.lot)}`}>سوابق QC این Lot ←</a>}
                </div>
              </li>)}
            </ol>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>مواد و قطعات مصرف‌شده</h3>
                <p>
                  ردیابی رو به عقب مواد تزریق، قطعات مونتاژ و اقلام بسته‌بندی.
                </p>
              </div>
              <span className="badge amber">
                {formatNumber(inputRows.length)} قلم
              </span>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>قلم</th>
                    <th>Lot ورودی</th>
                    <th>مقدار مصرف</th>
                  </tr>
                </thead>
                <tbody>
                  {inputRows.length ? (
                    inputRows.map((row, index) => (
                      <tr
                        key={`${row.group}-${row.itemName}-${row.lotNumber}-${index}`}
                      >
                        <td>{row.group}</td>
                        <td>
                          <b>{row.itemName || "—"}</b>
                        </td>
                        <td>{row.lotNumber || "ثبت نشده"}</td>
                        <td>
                          {row.quantity
                            ? `${formatNumber(row.quantity)} ${row.unit}`
                            : "—"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="empty-cell">
                        برای این Lot هنوز جزئیات مصرف متصل ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
          </article>
        </>
      )}
    </section>
  );
}
