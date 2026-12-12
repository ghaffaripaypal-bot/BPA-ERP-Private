"use client";
import "./module-performance-summary.css";
import {useState} from "react";
import {ReportTable} from "../ReportTable";
import {displayDigits} from "../../lib/display-format.mjs";
import type {ModulePerformanceGroup, ModulePerformanceRow} from "../../lib/module-performance.mjs";

const number = new Intl.NumberFormat("fa-IR", {maximumFractionDigits: 2});
export const performanceNumber = (value: number | null) => value === null ? "نامشخص" : number.format(value);
export const performanceEffect = (entry: ModulePerformanceRow) => {
  if (entry.reason) return entry.reason;
  if (!entry.eligibleMinutes) return "خارج از محاسبه";
  if (!entry.netMinutes) return "خنثی";
  return performanceNumber(Math.abs(entry.netMinutes)) + (entry.netMinutes > 0 ? " دقیقه مثبت" : " دقیقه منفی");
};

export function performanceGroupSheet(groups: ModulePerformanceGroup[]) {
  return [
    ["دوره", "پرسنل", "تعداد ثبت", "ثبت پس از توقف", "استراحت تکمیلی", "مفید", "هم‌پوشانی", "مرجع شیفت", "فاصله تا مرجع", "در انتظار", "بدون نرخ", "قابل ارزیابی", "مثبت", "منفی", "خالص", "راندمان (درصد)"],
    ...groups.map(g => [
      g.period, g.name, g.count, g.recordedMinutes ?? "نامشخص", g.breakMinutes ?? "نامشخص", g.minutes ?? "نامشخص", g.overlapMinutes,
      g.referenceMinutes ?? "نامشخص", g.gapMinutes ?? "نامشخص", g.pendingMinutes ?? "نامشخص", g.unratedMinutes ?? "نامشخص",
      g.eligibleMinutes, g.eligibleMinutes ? g.positiveMinutes : "—", g.eligibleMinutes ? g.negativeMinutes : "—",
      g.eligibleMinutes ? g.netMinutes : "—", g.efficiency ?? "—",
    ]),
  ];
}

type SummaryProps = {months: ModulePerformanceGroup[]; days: ModulePerformanceGroup[]; supervisorLabels?: Map<string,string>};
export function ModulePerformanceSummary({months, days, supervisorLabels}: SummaryProps) {
  const [period, setPeriod] = useState<"ماهانه" | "روزانه" | null>(null);
  const eligible = months.reduce((sum, group) => sum + group.eligibleMinutes, 0);
  const total = (key: "pendingMinutes" | "unratedMinutes") =>
    months.reduce<number | null>((sum, g) => sum === null || g[key] === null ? null : sum + g[key], 0);
  const pending = total("pendingMinutes");
  const unrated = total("unratedMinutes");
  const selected = period ?? ((eligible || supervisorLabels) ? "ماهانه" : null);
  const groups = selected === "روزانه" ? days : months;
  return (
    <article className="panel table-panel module-performance-summary" id="module-performance-summary">
      <div className="panel-head">
        <div>
          <h2>راندمان وزنی هر نفر</h2>
          <p>دقیقه در بازهٔ انتخابی · قابل ارزیابی {performanceNumber(eligible)} · در انتظار {performanceNumber(pending)} · بدون نرخ {performanceNumber(unrated)}</p>
        </div>
        <div className="row-actions no-print">
          {(["ماهانه","روزانه"] as const).map(value => (
            <button type="button" className={selected === value ? "" : "secondary"} key={value}
              aria-pressed={selected === value} onClick={() => setPeriod(value)}>{value}</button>
          ))}
        </div>
      </div>
      {!eligible && <p className="form-hint">در این فیلتر زمان تأییدشدهٔ قابل ارزیابی نداریم. برای بررسی زمان‌ها، ماهانه یا روزانه را انتخاب کنید.</p>}
      {selected && <>
        <p className="form-hint">فقط کار فردی تأییدشده با نرخ معتبر و زمان روشن در راندمان می‌آید. داخل بازه خنثی است. مازاد با نرخ سقف و کسری با نرخ کف به دقیقه تبدیل می‌شود. راندمان برابر ۱۰۰٪ به‌علاوهٔ درصد خالص از زمان قابل ارزیابی است.</p>
        <div className="responsive-table">
          <ReportTable key={selected} label={`راندمان ${selected}`}>
            <thead>
              <tr>
                <th>دوره</th><th>پرسنل</th><th>راندمان</th><th>قابل ارزیابی</th>
                <th>مثبت</th><th>منفی</th><th>خالص</th><th>مفید</th><th>ثبت پس از توقف</th>
                <th>استراحت تکمیلی</th><th>در انتظار</th><th>بدون نرخ</th><th>هم‌پوشانی</th><th>مرجع شیفت</th><th>فاصله تا مرجع</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g, index) => (
                <tr key={g.key}>
                  <td><bdi dir="ltr">{displayDigits(g.period)}</bdi></td>
                  <td>{g.personnelId ? supervisorLabels?.get("id:"+g.personnelId) ?? g.name : `هویت نامشخص · ردیف ${performanceNumber(index+1)}`}</td>
                  <td>{g.efficiency === null ? "—" : performanceNumber(g.efficiency) + "٪"}</td>
                  <td>{performanceNumber(g.eligibleMinutes)}</td>
                  <td className={g.positiveMinutes ? "green-text" : ""}>{g.eligibleMinutes ? performanceNumber(g.positiveMinutes) : "—"}</td>
                  <td className={g.negativeMinutes ? "red-text" : ""}>{g.eligibleMinutes ? performanceNumber(g.negativeMinutes) : "—"}</td>
                  <td>{g.eligibleMinutes ? performanceNumber(g.netMinutes) : "—"}</td>
                  <td>{performanceNumber(g.minutes)}</td><td>{performanceNumber(g.recordedMinutes)}</td>
                  <td>{performanceNumber(g.breakMinutes)}</td><td>{performanceNumber(g.pendingMinutes)}</td>
                  <td>{performanceNumber(g.unratedMinutes)}</td><td>{performanceNumber(g.overlapMinutes)}</td>
                  <td>{performanceNumber(g.referenceMinutes)}</td><td>{performanceNumber(g.gapMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </ReportTable>
        </div>
        <p className="form-hint">همهٔ زمان‌ها به دقیقه‌اند. استراحت تکمیلی سهم باقی‌مانده پس از توقف ثبت‌شده با عنوان استراحت است. مرجع، هم‌پوشانی و فاصله تا مرجع از کل روزهای دارای ثبت، پیش از فیلتر محصول و وضعیت به دست می‌آیند. حضور واقعی و مرخصی در این گزارش مشخص نیست. فاصله تا مرجع جریمه ندارد و مبلغ حقوق محاسبه نمی‌شود.</p>
      </>}
    </article>
  );
}
