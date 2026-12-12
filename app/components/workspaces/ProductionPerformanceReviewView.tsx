"use client";
import {moduleRateBand} from "./module-rate-format";
import {ModuleRatePanel} from "./ModuleRatePanel";
import {modulePerformance, type ModulePerformanceRow} from '../../lib/module-performance.mjs';
import {laborProduct, laborProductMatches} from '../../lib/module-labor.mjs';
import {ModulePerformanceSummary,performanceNumber,performanceEffect} from './ModulePerformanceSummary';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {reportRangeError,inReportRange} from '../../lib/management-report-filters.mjs';
import {ReportTable} from '../../components/ReportTable';
import {readableError} from "../../lib/ui-feedback.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {permissionAllows} from "../../lib/access-policy.mjs";
import {hasIndividualStandard,performanceIneligibilityLabel,performanceIneligibilityReason,performanceReviewState} from "../../lib/assembly-performance-review.mjs";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import type {ModuleRecord,FactoryUser} from './WorkspaceTypes';
import {formatNumber,JalaliDatePicker} from "./WorkspaceShared";


// A legacy name is a label for one record only. It never establishes identity.
function reviewPeopleFor(records: ModuleRecord[]) {
  const people = new Map<string,{name:string;recordId?:string}>();
  for (const row of records) {
    const entries = [[row.operatorPersonnelId, row.operatorName], ...(row.helpers || []).map(h => [h.verifiedPersonnelId,h.name])];
    entries.forEach(([id, name], index) => {
      const key = id ? 'id:'+id : JSON.stringify([row.id,index]);
      if (!people.has(key)) people.set(key,{name:name || "هویت نامشخص",recordId:id ? undefined : row.id});
    });
  }
  const occurrences = new Map<string,number>();
  const ordinals = new Map<string,number>();
  for (const {name} of people.values()) occurrences.set(name,(occurrences.get(name) || 0)+1);
  return [...people].map(([value,{name,recordId}])=>{
    const ordinal=(ordinals.get(name)||0)+1;
    ordinals.set(name,ordinal);
    return {value,recordId,label:occurrences.get(name)===1 ? name : name+' · هم‌نام '+formatNumber(ordinal)};
  }).sort((a,b)=>a.label.localeCompare(b.label,"fa"));
}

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
  const [reviewProduct,setReviewProduct] = useState('');
  const active = useMemo(()=>records.filter(r=>r.cancellation?.status!=="cancelled"),[records]);
  const reviewPeople = useMemo(()=>reviewPeopleFor(active),[active]);
  const labels = new Map(reviewPeople.map(({value,label})=>[value,label]));
  const products = [...new Set(active.map(laborProduct).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"fa"));
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const canReview = permissionAllows(currentUser,"module") && permissionAllows(currentUser,"performance","approve");
  const legacyRecord = reviewPeople.find(option=>option.value===reviewPerson)?.recordId;
  const {rows,days,months} = useMemo(()=>modulePerformance(records,{
    person: legacyRecord ? 'unknown' : reviewPerson,
    include: (record,index) => (!focusedReview || record.id === focusedReview) &&
      (!legacyRecord || JSON.stringify([record.id,index]) === reviewPerson) &&
      laborProductMatches(record,reviewProduct) &&
      (!reviewStatus || (reviewStatus === "no_standard"
        ? performanceIneligibilityReason(record) === "no_standard"
        : performanceReviewState(record) === reviewStatus)) &&
      ((!reviewFrom && !reviewTo) || inReportRange(record.workDate, reviewFrom, reviewTo)),
  }),[records,reviewPerson,reviewProduct,reviewStatus,reviewFrom,reviewTo,focusedReview,legacyRecord]);
  // One decision and one output per source. A person's filter scopes the
  // summary, while the review still shows the whole team's contribution.
  const entries = useMemo(()=>{
    const map = new Map<string,ModulePerformanceRow[]>();
    for (const entry of (reviewPerson ? modulePerformance(records).rows : rows)) {
      const group = map.get(entry.row.id) || [];
      group.push(entry);
      map.set(entry.row.id,group);
    }
    return map;
  },[records,reviewPerson,rows]);
  const filteredRecords = [...new Set(rows.map(entry=>entry.row))];
  const performanceRecords = filteredRecords.filter(hasIndividualStandard);
  const pendingCount = performanceRecords.filter(
    (record) => record.performanceState === "pending_supervisor",
  ).length;
  const approvedCount = performanceRecords.filter(
    (record) => record.performanceState === "approved",
  ).length;

  const review = async (
    record: ModuleRecord,
    performanceState: "approved" | "returned",
  ) => {
    setSavingId(record.id);
    setError("");
    try {
      const response = await fetch("/api/module-records", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          action: "review-performance",
          recordId:record.id,
          expectedRevision:record.revision ?? 0,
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

  const stateLabel = (state: ModuleRecord["performanceState"]) =>
    state === "approved"
      ? "تأیید شده"
      : state === "returned"
        ? "برگشت برای بررسی"
        : state === "pending_supervisor"
          ? "در انتظار تأیید"
          : "بدون استاندارد";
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
      {canLoadRecords && <ModuleRatePanel user={currentUser}/>}
      {canLoadRecords&&<div className="panel report-review-filters no-print">
        <JalaliDatePicker label="از تاریخ عملکرد" name="reviewFrom" value={reviewFrom} onChange={setReviewFrom}/>
        <JalaliDatePicker label="تا تاریخ عملکرد" name="reviewTo" value={reviewTo} onChange={setReviewTo}/>
        <label>پرسنل<select name="reviewPerson" value={reviewPerson} onChange={e=>setReviewPerson(e.target.value)}><option value="">همه پرسنل</option>{reviewPeople.map(({value,label})=><option key={value} value={value}>{label}</option>)}</select></label>
        <label>محصول<select name="reviewProduct" value={reviewProduct} onChange={e=>setReviewProduct(e.target.value)}><option value="">همه محصولات</option>{products.map(name=><option key={name}>{name}</option>)}</select></label>
        <label>وضعیت بررسی<select name="reviewStatus" value={reviewStatus} onChange={e=>setReviewStatus(e.target.value)}><option value="">همه وضعیت‌ها</option><option value="pending_supervisor">در انتظار سرپرست</option><option value="approved">تأییدشده</option><option value="returned">برگشتی</option><option value="no_standard">انفرادی بدون نرخ</option><option value="not_applicable">بدون ارزیابی فردی</option></select></label>
        <button type="button" className="secondary" onClick={()=>{setReviewFrom('');setReviewTo('');setReviewPerson('');setReviewStatus('');setReviewProduct('');}}>پاک‌کردن فیلترهای عملکرد</button>
        {reviewRangeError&&<p className="form-error" role="alert">{reviewRangeError}</p>}
        <p className="form-hint">«انفرادی بدون نرخ» فقط ثبت فردی فاقد نرخ معتبر را نشان می‌دهد. «بدون ارزیابی فردی» شامل این موارد، ثبت گروهی و فعالیت جانبی است. «در انتظار سرپرست» فقط برای ثبت فردی دارای استاندارد است؛ سرپرست تولید با دکمهٔ تأیید یا برگشت وضعیت را مشخص می‌کند و تا تأیید نشود در جمع ماهانه نمی‌آید.</p>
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
          <small>با بررسی هویت، نرخ و زمان</small>
        </article>
        <article className="panel">
          <span>انفرادی بدون نرخ</span>
          <strong>{formatNumber(filteredRecords.filter(record => performanceIneligibilityReason(record) === "no_standard").length)}</strong>
          <small>بدون امتیاز مثبت یا منفی</small>
        </article>
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>ثبت‌های عملکرد و وضعیت بررسی</h2>
            <a className="no-print" href="#module-performance-summary">مشاهدهٔ راندمان ماهانه و روزانه</a>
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
                  const participants = entries.get(record.id)!;
                  const [evaluation] = participants;
                  const minutes = participants.map(p=>p.minutes);
                  const total = minutes.every(n=>n!==null) ? minutes.reduce((sum,n)=>sum+n,0) : null;
                  const rate = evaluation.output!==null && total!==null && total>0 ? evaluation.output*60/total : null;
                  const standard = hasIndividualStandard(record);
                  return (
                    <tr key={record.id} data-workbench-record={record.id} tabIndex={-1}>
                      <td>{displayDigits(record.workDate)}</td>
                      <td>
                        <b>{record.operatorName}</b>
                        <small className="table-subline">
                          {record.moduleName} · {laborProduct(record) || "محصول نامشخص"}
                        </small>
                        {record.helpers?.map(helper=><small className="table-subline" key={helper.personnelId}>{helper.name} (کمکی)</small>)}
                      </td>
                      <td>
                        {evaluation.minutes === null ? "نامشخص" : `${performanceNumber(evaluation.minutes)} دقیقه`}
                        {Boolean(evaluation.breakMinutes) && <small className="table-subline">استراحت تکمیلی {performanceNumber(evaluation.breakMinutes)} دقیقه</small>}
                        {Boolean(evaluation.overlapMinutes) && <small className="table-subline">هم‌پوشانی {performanceNumber(evaluation.overlapMinutes)} دقیقه</small>}
                        {record.helpers?.map((helper,index)=>{
                          const minutes = participants[index+1].minutes;
                          return <small className="table-subline" key={helper.personnelId}>{helper.name} · {minutes === null ? "نامشخص" : `${performanceNumber(minutes)} دقیقه`}</small>;
                        })}
                      </td>
                      <td>{standard ? moduleRateBand(record.performanceMinPerHour, record.performanceMaxPerHour) : "—"}</td>
                      <td className="green-text">{evaluation.output === null ? "—" : formatNumber(evaluation.output)}</td>
                      <td>{rate === null ? "—" : rate.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}</td>
                      <td>{evaluation.minimum === null || evaluation.maximum === null ? "—" : `${performanceNumber(evaluation.minimum)} تا ${performanceNumber(evaluation.maximum)}`}</td>
                      <td
                        className={
                          evaluation.result === "داخل بازه" || evaluation.result === "بالاتر از حداکثر"
                            ? "green-text"
                            : evaluation.result === "کمتر از حداقل" ? "red-text" : "muted"
                        }
                      >
                        {evaluation.result}
                        <small className="table-subline">{performanceEffect(evaluation)}</small>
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
                        {standard && canReview && evaluation.personnelId &&
                          record.performanceState === "pending_supervisor" && (
                            <span className="row-actions">
                              <button
                                type="button"
                                className="row-edit"
                                disabled={Boolean(savingId)}
                                onClick={() =>
                                  void review(record, "approved")
                                }
                              >
                                تأیید
                              </button>
                              <button
                                type="button"
                                className="row-delete"
                                disabled={Boolean(savingId)}
                                onClick={() =>
                                  void review(record, "returned")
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
      <ModulePerformanceSummary days={days} months={months} supervisorLabels={labels}/>
      </>}
    </section>
  );
}
