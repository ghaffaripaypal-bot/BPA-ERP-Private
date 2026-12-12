"use client";
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {readNcrRegister,ncrWorkbookRows,filterNcrCases,isClosedNcr} from '../../lib/ncr-register.mjs';
import {CollectionTable} from "../../components/CollectionTable";
import {readableError} from "../../lib/ui-feedback.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useState,
  useRef,
} from "react";










import type {Nonconformity,NcrPerson} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,DataFeedback,formatNumber,toJalaliString,normalizeJalaliDate,JalaliDatePicker} from "./WorkspaceShared";


export function NonconformitiesView({
  onChanged, focus,
}: {
  onChanged: () => Promise<void>;
  focus?: {id:string;token:number};
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [loading,setLoading] = useState(true);
  const [loadError,setLoadError] = useState("");
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]);
  const [people, setPeople] = useState<NcrPerson[]>([]);
  const [permissions, setPermissions] = useState({
    canDisposition: false,
    currentUserId: "",
    canCompleteAny: false,
  });
  const [selected, setSelected] = useState<Nonconformity | null>(null);
  const draftActions=useDraftActions(`ncr-disposition:${selected?.id||"new"}`);
  const [disposition, setDisposition] = useDraftState(`ncr-disposition:${selected?.id||"new"}`, "disposition", selected?.disposition||"quarantine");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const pendingRead = useRef<AbortController|null>(null);
  const [caseFilter,setCaseFilter] = useState('all');
  const [focusedCaseNo,setFocusedCaseNo] = useState('');
  const load = useCallback(async () => {
    pendingRead.current?.abort();
    const controller = new AbortController();
    pendingRead.current = controller;
    setLoading(true);setLoadError('');
    try {
      const id = focus?.id || new URLSearchParams(window.location.search).get('task') || '';
      const data = await readNcrRegister(fetch,id,controller.signal);
      if(controller.signal.aborted)return;
      setNcrs(data.ncrs);
      setFocusedCaseNo(id ? data.ncrs.find((row:Nonconformity)=>row.id===id)?.ncrNo || '' : '');
      setPeople(data.people || []);
      setPermissions(data.permissions || {canDisposition:false,currentUserId:'',canCompleteAny:false});
    } catch(error){if(!controller.signal.aborted)setLoadError(readableError(error));}
    finally {if(!controller.signal.aborted){setLoading(false);controller.abort();}}
  }, [focus?.id]);
  useEffect(() => {
    setCaseFilter('all');
    void load();
    return ()=>pendingRead.current?.abort();
  }, [load, focus?.token]);
  const statusLabels: Record<string, string> = {
    awaiting_disposition: "در انتظار تعیین تکلیف",
    quarantined: "قرنطینه",
    rework_assigned: "در حال اصلاح",
    awaiting_reinspection: "در انتظار کنترل مجدد",
    awaiting_warehouse: "در انتظار دریافت انبار",
    reopened: "مردود در کنترل مجدد",
    closed: "بسته",
    scrapped: "بسته، ضایعات",
    closed_released: "بسته؛ قبول مجدد",
    closed_disposed: "بسته؛ تحویل ضایعات/آسیاب",
  };
  const dispositionLabels: Record<string, string> = {
    quarantine: "قرنطینه",
    rework: "اصلاح",
    scrap: "ضایعات",
    mill: "آسیاب",
  };
  const submitDisposition = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || saving) return;
    const form = new FormData(event.currentTarget);
    const confirmation = await openDialog({title:"تأیید تعیین تکلیف عدم‌انطباق",description:`پرونده ${selected.ncrNo} · ${dispositionLabels[disposition] || disposition} · ${form.get("reason") || ""}`,tone:["scrap","mill"].includes(disposition)?"danger":"default",confirmLabel:"ثبت تصمیم و ارسال به مسئول بعدی"});
    if(!confirmation)return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/nonconformities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set-disposition", ackOnly:true,
          id: selected.id,
          disposition,
          reason: form.get("reason"),
          assignedToUserId: form.get("assignedToUserId"),
          dueDate: form.get("dueDate"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
        ncrs?: Nonconformity[];
        people?: NcrPerson[];
        permissions?: typeof permissions;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "تعیین تکلیف انجام نشد.");
      await load();
      draftActions.commit();setSelected(null);
      setMessage("تعیین تکلیف ثبت و به کارپوشه مسئول بعدی ارسال شد.");
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "تعیین تکلیف انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const completeRework = async (ncr: Nonconformity) => {
    const values = await openDialog({
      draftId:`ncr-rework:${ncr.id}`,
      title: "پایان اصلاح و ارسال برای کنترل مجدد",
      description: `${ncr.productName} · پرونده ${ncr.ncrNo}`,
      confirmLabel: "ارسال به QC",
      fields: [
        {
          name: "quantity",
          label: "تعداد اصلاح‌شده",
          type: "number",
          min: 0.001,
          step: 0.001,
          value: ncr.rejectedQty,
          required: true,
        },
        {
          name: "notes",
          label: "شرح اقدام اصلاحی",
          type: "textarea",
          required: true,
        },
      ],
    });
    if (!values) return;
    const quantity = Number(values.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError("تعداد اصلاح‌شده باید عددی بزرگ‌تر از صفر باشد.");
      return;
    }
    setError("");
    const response = await fetch("/api/nonconformities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "complete-rework", ackOnly:true,
        id: ncr.id,
        quantity,
        notes: values.notes,
      }),
    });
    const data = (await response.json()) as {
      ncrs?: Nonconformity[];
      people?: NcrPerson[];
      permissions?: typeof permissions;
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "ثبت پایان اصلاح انجام نشد.");
      return;
    }
    await load();
    markFormCommitted(values);setMessage("بچ اصلاح‌شده برای کنترل مجدد QC ساخته شد.");
    await onChanged();
  };
  const exportNcr = async () => {
    const XLSX = await loadXlsx();
    const rows = ncrWorkbookRows(ncrs,normalizeJalaliDate,statusLabels,dispositionLabels);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "عدم انطباق",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-NCR-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };
  const openCount = ncrs.filter(
    (ncr) => !isClosedNcr(ncr.status),
  ).length;
  const visibleCases=filterNcrCases(ncrs,caseFilter) as Nonconformity[];
  return (
    <section className="ncr-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">از رد QC تا تعیین تکلیف نهایی</p>
          <h1>عدم انطباق، اصلاح و ضایعات</h1>
          <p className="muted">
            هر رد QC پرونده مستقل می‌سازد؛ هیچ موردی بدون تعیین تکلیف، کنترل
            مجدد یا دریافت انبار بسته نمی‌شود.
          </p>
        </div>
        <div className="row-actions no-print">
          <button className="secondary" onClick={exportNcr} disabled={loading||!!loadError||!ncrs.length}>
            خروجی Excel
          </button>
          <button className="secondary" onClick={() => void authorizedPrint()}>
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <DataFeedback loading={loading} error={loadError} label="عدم‌انطباق‌ها" onRetry={load} />
      {!loading && !loadError && <div className="warehouse-kpis">
        <article className="panel">
          <span>پرونده باز</span>
          <strong>{formatNumber(openCount)}</strong>
          <small>نیازمند اقدام</small>
        </article>
        <article className="panel">
          <span>در حال اصلاح</span>
          <strong>
            {formatNumber(
              ncrs.filter((ncr) => ncr.status === "rework_assigned").length,
            )}
          </strong>
          <small>در کارپوشه تولید یا تزریق</small>
        </article>
        <article className="panel">
          <span>بسته‌شده</span>
          <strong>
            {formatNumber(
              ncrs.filter((ncr) => isClosedNcr(ncr.status)).length,
            )}
          </strong>
          <small>قبول مجدد یا تحویل انبار مقصد</small>
        </article>
      </div>}
      {permissions.canDisposition && selected && (
        <DraftForm draftId={`ncr-disposition:${selected?.id||"new"}`} className="panel ncr-action-form" onSubmit={submitDisposition}>
          <div className="panel-head">
            <div>
              <h3>تعیین تکلیف {<bdi dir="ltr">{selected.ncrNo}</bdi>}</h3>
              <p>
                {selected.productName} · Lot {selected.lotNumber || "—"} ·{" "}
                {formatNumber(selected.rejectedQty)} {selected.unit}
              </p>
            </div>
            <button
              type="button"
              className="row-delete"
              onClick={() => setSelected(null)}
            >
              بستن
            </button>
          </div>
          <div className="fields four">
            <label>
              تصمیم
              <select
                value={disposition}
                onChange={(event) => setDisposition(event.target.value)}
              >
                <option value="quarantine">قرنطینه</option>
                {selected.sourceType !== "incoming" &&
                  !selected.sourceType.startsWith("injection") && (
                    <option value="rework">ارجاع برای اصلاح</option>
                  )}
                <option value="scrap">انبار ضایعات</option>
                {selected.sourceType.startsWith("injection") && (
                  <option value="mill">انبار آسیاب</option>
                )}
              </select>
            </label>
            <label>
              علت
              <input
                name="reason"
                placeholder="علت عدم انطباق / تصمیم"
                required
              />
            </label>
            {disposition === "rework" && (
              <>
                <label>
                  مسئول اصلاح
                  <select name="assignedToUserId" required>
                    <option value="">انتخاب مسئول</option>
                    {people.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.displayName} · {person.roleTitle}
                      </option>
                    ))}
                  </select>
                </label>
                <JalaliDatePicker
                  label="مهلت اصلاح"
                  name="dueDate"
                  defaultValue={toJalaliString(new Date())}
                />
              </>
            )}
          </div>
          <label className="full-field">
            توضیحات تصمیم
            <textarea
              name="notes"
              placeholder="اقدام مورد انتظار، شرایط قرنطینه یا توضیحات تحویل"
            />
          </label>
          <div className="form-actions">
            <button className="primary" disabled={saving}>
              {saving ? "در حال ثبت…" : "ثبت تعیین تکلیف"}
            </button>
          </div>
        </DraftForm>
      )}
      {(error || message) && (
        <div
          data-scope="purchase"
          className={error ? "form-error" : "profile-success"}
        >
          {error ? readableError(error) : message}
        </div>
      )}
      {!loading && !loadError && <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>کارپوشه عدم انطباق‌ها</h3>
            <p>تاریخچه تصمیم و اقدام هر پرونده حفظ می‌شود.</p>
          </div>
          <span className="badge amber">
            {formatNumber(visibleCases.length)} پرونده
          </span>
        </div>
        <div className="responsive-table">
          <label className="no-print">وضعیت پرونده<select value={caseFilter} onChange={event=>setCaseFilter(event.target.value)}>
            <option value="all">همهٔ پرونده‌ها</option><option value="open">پرونده‌های باز</option><option value="closed">پرونده‌های بسته</option>
          </select></label>
          <CollectionTable label="عدم‌انطباق‌ها" initialQuery={focusedCaseNo}>
            <thead>
              <tr>
                <th>پرونده / تاریخ</th>
                <th>محصول / Lot</th>
                <th>مقدار مردود</th>
                <th>وضعیت</th>
                <th>تصمیم / مسئول</th>
                <th>علت</th>
                <th>عملیات</th>
                <th>تاریخچه</th>
              </tr>
            </thead>
            <tbody>
              {visibleCases.length ? (
                visibleCases.map((ncr) => {
                  const canComplete =
                    ncr.status === "rework_assigned" &&
                    (permissions.canCompleteAny ||
                      permissions.currentUserId === ncr.assignedToUserId);
                  const canDecide =
                    permissions.canDisposition &&
                    [
                      "awaiting_disposition",
                      "quarantined",
                      "reopened",
                    ].includes(ncr.status);
                  return (
                    <tr key={ncr.id} data-workbench-record={ncr.id} tabIndex={-1}>
                      <td>
                        <b>{<bdi dir="ltr">{ncr.ncrNo}</bdi>}</b>
                        <small className="table-subline">
                          {displayDigits(normalizeJalaliDate(ncr.createdAt))}
                        </small>
                      </td>
                      <td>
                        <b>{ncr.productName}</b>
                        <small className="table-subline">
                          Lot: {ncr.lotNumber || "—"}
                        </small>
                      </td>
                      <td>
                        {formatNumber(ncr.rejectedQty)} {ncr.unit}
                      </td>
                      <td>
                        <span
                          className={`status ${isClosedNcr(ncr.status) ? "done" : ncr.status === "reopened" ? "pending" : "active"}`}
                        >
                          {statusLabels[ncr.status] || ncr.status || "نامشخص"}
                        </span>
                      </td>
                      <td>
                        {dispositionLabels[ncr.disposition] || "—"}
                        <small className="table-subline">
                          {ncr.assignedToName ||
                            (ncr.status === "awaiting_warehouse"
                              ? "مسئول انبار مقصد"
                              : "—")}
                        </small>
                      </td>
                      <td>{ncr.reason || "—"}</td>
                      <td>
                        <div className="row-actions">
                          {canDecide && (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => {
                                setSelected(ncr);

                              }}
                            >
                              تعیین تکلیف
                            </button>
                          )}
                          {canComplete && (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void completeRework(ncr)}
                            >
                              پایان اصلاح
                            </button>
                          )}
                          {ncr.status === "awaiting_reinspection" && (
                            <span className="muted">در کارپوشه QC</span>
                          )}
                          {ncr.status === "awaiting_warehouse" && (
                            <span className="muted">دریافت از منوی انتقال</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <details>
                          <summary>مشاهده</summary>
                          <ul className="ncr-history">
                            {ncr.history.map((row) => (
                              <li key={row.id}>
                                <b>
                                  {displayDigits(normalizeJalaliDate(row.createdAt))} ·{" "}
                                  {row.createdByName}
                                </b>
                                <span>{row.detail}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    عدم انطباقی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>}
      {dialogNode}
    </section>
  );
}
