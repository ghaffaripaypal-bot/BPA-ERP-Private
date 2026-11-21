"use client";
import {chartNumber} from '../../lib/report-chart.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {reportRangeError,inReportRange} from '../../lib/management-report-filters.mjs';
import {ReportTable} from '../../components/ReportTable';
import {readableError} from "../../lib/ui-feedback.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import { isQaOwner } from "../../lib/qa-role.mjs";
import {hasIndividualStandard,performanceIneligibilityLabel,performanceIneligibilityReason,performanceReviewState} from "../../lib/assembly-performance-review.mjs";
import {
  useEffect,
  useState,
} from "react";
import type {ModuleRecord,FactoryUser} from './WorkspaceTypes';
import {formatNumber,JalaliDatePicker} from "./WorkspaceShared";


const recordedMinutes = (record: ModuleRecord) => [
  chartNumber(record.actualMinutes),
  ...(record.helpers || []).map(helper => chartNumber(helper.actualMinutes)),
];

export function ProductionPerformanceReviewView({
  records,
  currentUser,
  onChanged,
  focusRecordId="",
  recordsLoading=false,
  recordsLoadError="",
  canLoadRecords=true,
}: {
  records: ModuleRecord[];
  currentUser: FactoryUser;
  onChanged: () => Promise<void>;
  focusRecordId?:string;
  recordsLoading?:boolean;
  recordsLoadError?:string;
  canLoadRecords?:boolean;
}) {
  const [focusedReview,setFocusedReview]=useState(focusRecordId);
  useEffect(()=>setFocusedReview(focusRecordId),[focusRecordId]);
  const [reviewFrom,setReviewFrom]=useState(''),[reviewTo,setReviewTo]=useState('');
  const [reviewPerson,setReviewPerson]=useState(''),[reviewStatus,setReviewStatus]=useState('');
  const reviewRangeError=reportRangeError(reviewFrom,reviewTo);
  const reviewPeople = [...new Set(records.flatMap(record => [
    record.operatorName, ...(record.helpers || []).map(helper => helper.name),
  ]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fa"));
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const canReview =
    currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser) ||
    currentUser.roleTitle.includes("سرپرست تولید");
  const filteredRecords = records.filter(record =>
    (!focusedReview || record.id === focusedReview) &&
    (!reviewPerson || record.operatorName === reviewPerson || record.helpers?.some(helper => helper.name === reviewPerson)) &&
    (!reviewStatus || performanceReviewState(record) === reviewStatus) &&
    inReportRange(record.workDate, reviewFrom, reviewTo),
  );
  const performanceRecords = filteredRecords.filter(hasIndividualStandard);
  const pendingCount = performanceRecords.filter(
    (record) => record.performanceState === "pending_supervisor",
  ).length;
  const approvedCount = performanceRecords.filter(
    (record) => record.performanceState === "approved",
  ).length;

  const review = async (
    recordId: string,
    performanceState: "approved" | "returned",
  ) => {
    setSavingId(recordId);
    setError("");
    try {
      const response = await fetch("/api/module-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "review-performance",
          recordId,
          performanceState,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت تأیید انجام نشد.");
      await onChanged();
    } catch (reviewError) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : "ثبت تأیید انجام نشد.",
      );
    } finally {
      setSavingId("");
    }
  };

  const resultFor = (record: ModuleRecord) => {
    const support = record.activityType === "support";
    const team = Boolean(record.helpers?.length);
    const output = support ? null : chartNumber(record.healthyCount);
    const minutes = recordedMinutes(record);
    const total = minutes.every(value => value !== null) ? minutes.reduce((sum, value) => sum + value, 0) : null;
    const rate = output !== null && total !== null && total > 0 ? output * 60 / total : null;
    const standard = hasIndividualStandard(record);
    const effectiveHours = standard && total !== null && total > 0 ? total / 60 : null;
    const minimum = effectiveHours === null ? null : Number(record.performanceMinPerHour || 0) * effectiveHours;
    const maximum = effectiveHours === null ? null : Number(record.performanceMaxPerHour) * effectiveHours;
    const result = support ? "فعالیت جانبی؛ بدون ارزیابی تولید"
      : team ? "ثبت گروهی؛ بدون ارزیابی فردی"
      : !standard ? "بدون استاندارد"
      : output === null || minimum === null || maximum === null ? "زمان یا خروجی نامشخص"
      : output < minimum ? "کمتر از حداقل"
      : output > maximum ? "بالاتر از حداکثر"
      : "داخل بازه";
    return { output, rate, minutes, minimum, maximum, result };
  };
  const stateLabel = (state: ModuleRecord["performanceState"]) =>
    state === "approved"
      ? "تأیید شده"
      : state === "returned"
        ? "برگشت برای بررسی"
        : state === "pending_supervisor"
          ? "در انتظار تأیید"
          : "بدون استاندارد";
  const approvedSummary = Array.from(
    performanceRecords
      .filter((record) => record.performanceState === "approved")
      .reduce((map, record) => {
        const evaluation = resultFor(record);
        if (evaluation.minimum === null || evaluation.maximum === null || evaluation.output === null) return map;
        const current = map.get(record.operatorName) || {
          minutes: 0,
          below: 0,
          inside: 0,
          above: 0,
        };
        current.minutes += Number(record.actualMinutes || 0);
        if (evaluation.result === "کمتر از حداقل") current.below += 1;
        else if (evaluation.result === "بالاتر از حداکثر") current.above += 1;
        else current.inside += 1;
        map.set(record.operatorName, current);
        return map;
      }, new Map<string, { minutes: number; below: number; inside: number; above: number }>())
      .entries(),
  );

  return (
    <section className="production-performance-report">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">بررسی سرپرست تولید</p>
          <h1>عملکرد پرسنل مونتاژ</h1>
          <p className="muted">
            مبنای ارزیابی، تعداد سالم نسبت به ساعت مفید است؛ تعمیری اصلاح‌شده
            داخل همین تعداد سالم ثبت می‌شود و مرجوعی ماژول قبل در عملکرد این
            اپراتور دخالت ندارد.
          </p>
        </div>
        <span className="revision-chip">تأیید انسانی الزامی</span>
      </div>
      {focusedReview&&<div className="panel" role="status">نمایش فقط رکورد ارجاع‌شده از کارهای من؛ جمع‌ها مربوط به همین رکوردند. <button type="button" className="secondary" onClick={()=>setFocusedReview("")}>نمایش همهٔ عملکردها</button></div>}
      {canLoadRecords&&<div className="panel report-review-filters no-print">
        <JalaliDatePicker label="از تاریخ عملکرد" name="reviewFrom" value={reviewFrom} onChange={setReviewFrom}/>
        <JalaliDatePicker label="تا تاریخ عملکرد" name="reviewTo" value={reviewTo} onChange={setReviewTo}/>
        <label>پرسنل<select name="reviewPerson" value={reviewPerson} onChange={e=>setReviewPerson(e.target.value)}><option value="">همه پرسنل</option>{reviewPeople.map(name=><option key={name}>{name}</option>)}</select></label>
        <label>وضعیت بررسی<select name="reviewStatus" value={reviewStatus} onChange={e=>setReviewStatus(e.target.value)}><option value="">همه وضعیت‌ها</option><option value="pending_supervisor">در انتظار سرپرست</option><option value="approved">تأییدشده</option><option value="returned">برگشتی</option><option value="not_applicable">بدون ارزیابی فردی</option></select></label>
        <button type="button" className="secondary" onClick={()=>{setReviewFrom('');setReviewTo('');setReviewPerson('');setReviewStatus('');}}>پاک‌کردن فیلترهای عملکرد</button>
        {reviewRangeError&&<p className="form-error" role="alert">{reviewRangeError}</p>}
        <p className="form-hint">«بدون ارزیابی فردی» یعنی ثبت گروهی، فعالیت جانبی، یا بدون استاندارد ساعتی است و تأیید نمی‌خواهد. «در انتظار سرپرست» فقط برای ثبت فردی دارای استاندارد است؛ سرپرست تولید با دکمهٔ تأیید یا برگشت وضعیت را مشخص می‌کند و تا تأیید نشود در جمع ماهانه نمی‌آید.</p>
      </div>}
      {!canLoadRecords&&<p className="panel" role="status">برای این بخش دسترسی مشاهدهٔ ثبت‌های ماژول لازم است.</p>}
      {canLoadRecords&&recordsLoading&&<p role="status">در حال دریافت ثبت‌های ماژول…</p>}
      {canLoadRecords&&recordsLoadError&&<div className="form-error" role="alert">{readableError(recordsLoadError)}<button type="button" onClick={()=>void onChanged()}>تلاش دوباره</button></div>}
      {canLoadRecords&&!recordsLoading&&!recordsLoadError&&!reviewRangeError&&<>
      <div className="warehouse-kpis">
        <article className="panel">
          <span>ثبت دارای استاندارد</span>
          <strong>{formatNumber(performanceRecords.length)}</strong>
          <small>از فرم‌های ثبت‌شده</small>
        </article>
        <article className="panel">
          <span>در انتظار سرپرست</span>
          <strong>{formatNumber(pendingCount)}</strong>
          <small>بدون اثر در پاداش یا کسری</small>
        </article>
        <article className="panel">
          <span>تأیید شده</span>
          <strong>{formatNumber(approvedCount)}</strong>
          <small>قابل استفاده در گزارش ماهانه</small>
        </article>
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>ثبت‌های عملکرد و وضعیت بررسی</h2>
            <p>
              خروجی سالم هر ماژول یک‌بار نمایش داده می‌شود. نرخ واقعی ثبت گروهی بر پایهٔ مجموع زمان مفید نفرات است. تأیید برای ثبت فردی دارای استاندارد انجام می‌شود.
            </p>
          </div>
        </div>
        {error && <div className="form-error">{readableError(error)}</div>}
        <div className="responsive-table">
          <ReportTable label="عملکرد پرسنل مونتاژ">
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>پرسنل / ماژول</th>
                <th>ساعت مفید</th>
                <th>استاندارد ساعتی</th>
                <th>خروجی سالم ماژول</th>
                <th>عدد در نفر-ساعت</th>
                <th>بازهٔ استاندارد این ثبت</th>
                <th>نتیجه پیشنهادی</th>
                <th>تأیید سرپرست</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.length ? (
                filteredRecords.map((record) => {
                  const evaluation = resultFor(record);
                  const standard = hasIndividualStandard(record);
                  return (
                    <tr key={record.id} data-workbench-record={record.id} tabIndex={-1}>
                      <td>{displayDigits(record.workDate)}</td>
                      <td>
                        <b>{record.operatorName}</b>
                        <small className="table-subline">
                          {record.moduleName}
                        </small>
                        {record.helpers?.map(helper=><small className="table-subline" key={helper.personnelId}>{helper.name} (کمکی)</small>)}
                      </td>
                      <td>
                        {evaluation.minutes[0] === null ? "نامشخص" : `${formatNumber(evaluation.minutes[0])} دقیقه`}
                        {record.helpers?.map((helper,index)=>{
                          const minutes = evaluation.minutes[index+1];
                          return <small className="table-subline" key={helper.personnelId}>{helper.name} · {minutes === null ? "نامشخص" : `${formatNumber(minutes)} دقیقه`}</small>;
                        })}
                      </td>
                      <td>{standard ? `${formatNumber(record.performanceMinPerHour)} تا ${formatNumber(record.performanceMaxPerHour)}` : "—"}</td>
                      <td className="green-text">{evaluation.output === null ? "—" : formatNumber(evaluation.output)}</td>
                      <td>{evaluation.rate === null ? "—" : evaluation.rate.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}</td>
                      <td>{evaluation.minimum === null || evaluation.maximum === null ? "—" : `${formatNumber(Math.round(evaluation.minimum))} تا ${formatNumber(Math.round(evaluation.maximum))}`}</td>
                      <td
                        className={
                          evaluation.result === "داخل بازه"
                            ? "green-text"
                            : evaluation.result === "کمتر از حداقل" || evaluation.result === "بالاتر از حداکثر" ? "red-text" : "muted"
                        }
                      >
                        {evaluation.result}
                      </td>
                      <td>
                        {standard&&<span
                          className={
                            record.performanceState === "approved"
                              ? "badge green"
                              : record.performanceState === "returned"
                                ? "badge red"
                                : "badge blue"
                          }
                        >
                          {stateLabel(record.performanceState)}
                        </span>}
                        {!standard&&<span className="muted">{performanceIneligibilityLabel(performanceIneligibilityReason(record))||"بدون ارزیابی فردی"}</span>}
                        {standard && record.supervisorReviewName && (
                          <small className="table-subline">
                            {record.supervisorReviewName}
                          </small>
                        )}
                        {standard && canReview &&
                          record.performanceState === "pending_supervisor" && (
                            <span className="row-actions">
                              <button
                                type="button"
                                className="row-edit"
                                disabled={savingId === record.id}
                                onClick={() =>
                                  void review(record.id, "approved")
                                }
                              >
                                تأیید
                              </button>
                              <button
                                type="button"
                                className="row-delete"
                                disabled={savingId === record.id}
                                onClick={() =>
                                  void review(record.id, "returned")
                                }
                              >
                                برگشت
                              </button>
                            </span>
                          )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    ثبت ماژولی در این فیلتر پیدا نشد.
                  </td>
                </tr>
              )}
            </tbody>
          </ReportTable>
        </div>
      </article>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>جمع‌بندی پیشنهادی پاداش و کسری</h2>
            <p>
              فقط ثبت‌های تأییدشدهٔ سرپرست وارد این جدول می‌شوند. این گزارش مبلغ
              حقوق محاسبه نمی‌کند.
            </p>
          </div>
          <span className="badge amber">نیازمند تصمیم مدیریت</span>
        </div>
        <div className="responsive-table">
          <ReportTable label="عملکرد پرسنل مونتاژ">
            <thead>
              <tr>
                <th>پرسنل</th>
                <th>ساعت مفید تأییدشده</th>
                <th>داخل بازه</th>
                <th>کمتر از حداقل</th>
                <th>بالاتر از حداکثر</th>
                <th>پیشنهاد بررسی</th>
              </tr>
            </thead>
            <tbody>
              {approvedSummary.length ? (
                approvedSummary.map(([name, item]) => (
                  <tr key={name}>
                    <td>
                      <b>{name}</b>
                    </td>
                    <td>
                      {(item.minutes / 60).toLocaleString("fa-IR", {
                        maximumFractionDigits: 1,
                      })}
                    </td>
                    <td className="green-text">{formatNumber(item.inside)}</td>
                    <td className="red-text">{formatNumber(item.below)}</td>
                    <td className="green-text">{formatNumber(item.above)}</td>
                    <td>
                      {item.below
                        ? "بررسی کسری"
                        : item.above
                          ? "بررسی پاداش"
                          : "مطابق بازه"}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    پس از تأیید سرپرست، جمع‌بندی ماهانه اینجا ظاهر می‌شود.
                  </td>
                </tr>
              )}
            </tbody>
          </ReportTable>
        </div>
      </article>
      </>}
    </section>
  );
}
