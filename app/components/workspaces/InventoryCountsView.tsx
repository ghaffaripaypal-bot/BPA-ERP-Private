"use client";
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {formatBusinessDate} from '../../lib/locale-format.mjs';
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {AssemblyCountBaselinePanel} from './AssemblyCountBaselinePanel';
import {InventoryCountGroups} from '../../components/InventoryCountGroups';
import {readableError} from "../../lib/ui-feedback.mjs";
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";










import type {FactoryUser,Warehouse,InventoryCount,InventoryCountLine,InventoryCountHistory} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,userCan,formatNumber,toJalaliString,normalizeJalaliDate,JalaliDatePicker} from "./WorkspaceShared";


export function InventoryCountsView({
  currentUser,
  warehouses,
  onChanged,
}: {
  currentUser: FactoryUser;
  warehouses: Warehouse[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [counts, setCounts] = useState<InventoryCount[]>([]);
  const [lines, setLines] = useState<InventoryCountLine[]>([]);
  const [history, setHistory] = useState<InventoryCountHistory[]>([]);
  const [recordWarehouseIds, setRecordWarehouseIds] = useState<string[]>([]);
  const [approveWarehouseIds, setApproveWarehouseIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useDraftState("inventory-count:selection","id","");
  const [lineEdits, setLineEdits] = useDraftState<
    Record<string, { actualQty: string; notes: string }>
  >(`inventory-count:edit:${selectedId}`,"lines",{});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/inventory-counts", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        documentId?:string;
        counts?: InventoryCount[];
        lines?: InventoryCountLine[];
        history?: InventoryCountHistory[];
        permissions?: {
          recordWarehouseIds?: string[];
          approveWarehouseIds?: string[];
        };
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "اطلاعات انبارگردانی دریافت نشد.");
      setCounts(data.counts || []);
      setLines(data.lines || []);
      setHistory(data.history || []);
      setRecordWarehouseIds(data.permissions?.recordWarehouseIds || []);
      setApproveWarehouseIds(data.permissions?.approveWarehouseIds || []);
      setSelectedId((current) =>
        current && (data.counts || []).some((row) => row.id === current)
          ? current
          : data.counts?.[0]?.id || "",
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "اطلاعات انبارگردانی دریافت نشد.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const selected = counts.find((row) => row.id === selectedId);
  const selectedLines = useMemo(
    () => lines.filter((row) => row.countId === selectedId),
    [lines, selectedId],
  );
  const canRecord = Boolean(
    selected && recordWarehouseIds.includes(selected.warehouseId),
  );
  const canApprove = Boolean(
    selected && approveWarehouseIds.includes(selected.warehouseId),
  );
  const editable = Boolean(
    selected && canRecord && ["draft", "returned"].includes(selected.status),
  );
  const showComparison = Boolean(
    selected &&
      (canApprove || ["submitted", "approved"].includes(selected.status)),
  );
  const createDraftActions=useDraftActions("inventory-count:new");
  const countDraftActions=useDraftActions(`inventory-count:edit:${selectedId}`);
  const draft=Object.fromEntries(selectedLines.map(line=>[line.id,lineEdits[line.id]||{actualQty:line.actualQty===null?"":String(line.actualQty),notes:line.notes||""}]));
  const setDraft=(update:(current:Record<string,{actualQty:string;notes:string}>)=>Record<string,{actualQty:string;notes:string}>)=>setLineEdits(update(draft));
  const counted = selectedLines.filter(
    (line) => draft[line.id]?.actualQty !== "",
  ).length;
  const varianceLines = selectedLines.filter(
    (line) => line.actualQty !== null && Number(line.varianceQty) !== 0,
  );
  const varianceIncrease = varianceLines
    .filter((line) => Number(line.varianceQty) > 0)
    .reduce((sum, line) => sum + Number(line.varianceQty), 0);
  const varianceDecrease = varianceLines
    .filter((line) => Number(line.varianceQty) < 0)
    .reduce((sum, line) => sum + Math.abs(Number(line.varianceQty)), 0);
  const statusLabel = (status: InventoryCount["status"]) =>
    status === "draft"
      ? "پیش‌نویس شمارش"
      : status === "submitted"
        ? "در انتظار تأیید"
        : status === "returned"
          ? "برگشت برای اصلاح"
          : "تأیید و اعمال‌شده";
  const applyData = (data: {
    counts?: InventoryCount[];
    lines?: InventoryCountLine[];
    history?: InventoryCountHistory[];
    permissions?: {
      recordWarehouseIds?: string[];
      approveWarehouseIds?: string[];
    };
  }) => {
    setCounts(data.counts || []);
    setLines(data.lines || []);
    setHistory(data.history || []);
    if (data.permissions) {
      setRecordWarehouseIds(data.permissions.recordWarehouseIds || []);
      setApproveWarehouseIds(data.permissions.approveWarehouseIds || []);
    }
  };
  const createCount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const submittedForm=event.currentTarget,form = new FormData(submittedForm);
    try {
      const response = await operationFetch("/api/inventory-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          warehouseId: form.get("warehouseId"),
          countDate: form.get("countDate"),
          notes: form.get("notes"),
        }),
      }, currentUser.id);
      const data = (await response.json()) as {
        documentId?:string;
        counts?: InventoryCount[];
        lines?: InventoryCountLine[];
        history?: InventoryCountHistory[];
        permissions?: {
          recordWarehouseIds?: string[];
          approveWarehouseIds?: string[];
        };
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "ایجاد انبارگردانی انجام نشد.");
      markFormCommitted(submittedForm);applyData(data);
      setSelectedId(data.documentId || data.counts?.[0]?.id || "");
      setMessage("سند انبارگردانی ایجاد شد؛ شمارش واقعی ردیف‌ها را ثبت کنید.");
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "ایجاد انبارگردانی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const save = async (submit: boolean) => {
    if (!selected) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await operationFetch("/api/inventory-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: submit ? "submit" : "save",
          countId: selected.id,
          notes: selected.notes,
          rows: selectedLines.map((line) => ({
            id: line.id,
            actualQty: draft[line.id]?.actualQty ?? "",
            notes: draft[line.id]?.notes ?? "",
          })),
        }),
      }, currentUser.id);
      const data = (await response.json()) as {
        documentId?:string;
        counts?: InventoryCount[];
        lines?: InventoryCountLine[];
        history?: InventoryCountHistory[];
        permissions?: {
          recordWarehouseIds?: string[];
          approveWarehouseIds?: string[];
        };
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ثبت شمارش انجام نشد.");
      countDraftActions.commit();applyData(data);
      setMessage(
        submit
          ? "شمارش برای تأیید نهایی ارسال شد."
          : "پیش‌نویس شمارش ذخیره شد.",
      );
      await onChanged();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "ثبت شمارش انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const refreshBaseline = async () => {
    if (!selected) return;
    const confirmed = await openDialog({
      title: "به‌روزرسانی موجودی مبنا",
      description:
        "مبنای سیستم با مانده فعلی انبار به‌روز می‌شود؛ شمارش واقعی واردشده حذف نمی‌شود.",
      confirmLabel: "به‌روزرسانی مبنا",
    });
    if (!confirmed) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await operationFetch("/api/inventory-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh", countId: selected.id }),
      }, currentUser.id);
      const data = (await response.json()) as {
        documentId?:string;
        counts?: InventoryCount[];
        lines?: InventoryCountLine[];
        history?: InventoryCountHistory[];
        permissions?: {
          recordWarehouseIds?: string[];
          approveWarehouseIds?: string[];
        };
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "به‌روزرسانی مبنا انجام نشد.");
      applyData(data);
      setMessage("موجودی مبنا با مانده فعلی سیستم به‌روزرسانی شد.");
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : "به‌روزرسانی مبنا انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const review = async (action: "approve" | "return") => {
    if (!selected) return;
    const values = await openDialog({
      draftId: `inventory-count:${action}:${selected.id}`,title:
        action === "approve"
          ? "تأیید و اعمال مغایرت انبارگردانی"
          : "برگشت شمارش برای اصلاح",
      description:
        action === "approve"
          ? "پس از تأیید، موجودی واقعی جایگزین موجودی سیستم و سند اصلاحی ثبت می‌شود."
          : "علت برگشت در تاریخچه غیرقابل حذف ثبت می‌شود.",
      confirmLabel: action === "approve" ? "تأیید و اعمال" : "برگشت برای اصلاح",
      tone: action === "approve" ? "danger" : "default",
      fields: [
        {
          name: "comment",
          label: action === "approve" ? "توضیح تأیید مغایرت‌ها" : "علت برگشت",
          type: "textarea",
          required: action === "return" || varianceLines.length > 0,
        },
      ],
    });
    if (!values) return;
    const comment = values.comment || "";
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await operationFetch("/api/inventory-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, countId: selected.id, comment }),
      }, currentUser.id);
      const data = (await response.json()) as {
        documentId?:string;
        counts?: InventoryCount[];
        lines?: InventoryCountLine[];
        history?: InventoryCountHistory[];
        permissions?: {
          recordWarehouseIds?: string[];
          approveWarehouseIds?: string[];
        };
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "بررسی انبارگردانی انجام نشد.");
      markFormCommitted(values);applyData(data);
      setMessage(
        action === "approve"
          ? "انبارگردانی تأیید و مغایرت موجودی اعمال شد."
          : "سند برای اصلاح به شمارش‌کننده برگشت داده شد.",
      );
      await onChanged();
    } catch (reviewError) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : "بررسی انبارگردانی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const exportExcel = async () => {
    if (!selected) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        selectedLines.map((line) => ({
          انبار: selected.warehouseName,
          سند: selected.countNo,
          تاریخ: selected.countDate,
          کالا: line.itemName,
          کد_کالا: line.catalogCode || "",
          شناسه_موجودی: line.inventoryItemId,
          بارکد: line.barcode,
          Lot: line.lotNumber,
          واحد: line.unit,
          موجودی_سیستم: line.systemQty,
          شمارش_واقعی: line.actualQty,
          مغایرت: line.actualQty === null ? "" : line.varianceQty,
          توضیح: line.notes,
        })),
      ),
      "انبارگردانی",
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        history
          .filter((row) => row.countId === selected.id)
          .map((row) => ({
            زمان: row.createdAt,
            عملیات: row.action,
            کاربر: row.createdByName,
            توضیح: row.detail,
          })),
      ),
      "تاریخچه",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-Inventory-Count-${selected.countNo}.xlsx`,
    );
  };
  const creatableWarehouses = warehouses.filter(
    (warehouse) =>
      Boolean(warehouse.isActive) && recordWarehouseIds.includes(warehouse.id),
  );
  return (
    <section className="inventory-count-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">
            شمارش فیزیکی، تأیید مغایرت و اصلاح کنترل‌شده
          </p>
          <h1>انبارگردانی</h1>
          <p className="muted">
            موجودی سیستم هنگام ایجاد سند ثابت می‌شود؛ انباردار مقدار واقعی را
            ثبت می‌کند و اصلاح موجودی فقط پس از تأیید مجاز انجام می‌شود.
          </p>
        </div>
        <div className="row-actions no-print">
          <button
            className="secondary"
            onClick={exportExcel}
            disabled={!selected}
          >
            خروجی Excel
          </button>
          <button
            className="secondary"
            onClick={() => void authorizedPrint()}
            disabled={!selected}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      {selected?.status === "approved" && selected.countNo === "IC-957022296-1D8C-3" && (
        <AssemblyCountBaselinePanel key={`${currentUser.id}:${selected.id}`} userId={currentUser.id}
          zeroCountId={selected.id} zeroCountNo={selected.countNo} warehouseId={selected.warehouseId}
          canApprove={canApprove} onApplied={async () => { await load(); await onChanged(); }} />
      )}
      {creatableWarehouses.length > 0 && (
        <DraftForm draftId="inventory-count:new"
          className="panel inventory-count-create no-print"
          onSubmit={createCount}
        >
          <div className="panel-head">
            <div>
              <h3>ایجاد شمارش جدید</h3>
              <p>برای هر انبار فقط یک سند باز می‌تواند وجود داشته باشد.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              انبار
              <select name="warehouseId" required>
                <option value="">انتخاب انبار</option>
                {creatableWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <JalaliDatePicker
              label="تاریخ شمارش"
              name="countDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              توضیح دوره
              <input name="notes" placeholder="مثلاً انبارگردانی پایان مرداد" />
            </label>
          </div>
          <div className="form-actions">
            <button className="primary" disabled={saving}>
              ایجاد فرم از موجودی فعلی
            </button>
          </div>
        </DraftForm>
      )}
      <article className="panel inventory-count-selector">
        <label>
          سند انبارگردانی
          <select
            value={selectedId}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="">انتخاب سند</option>
            {counts.map((row) => (
              <option key={row.id} value={row.id}>
                {row.countNo} · {row.warehouseName} · {statusLabel(row.status)}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <div>
            <span>وضعیت</span>
            <b
              className={`status ${selected.status === "approved" ? "done" : selected.status === "returned" ? "danger" : "active"}`}
            >
              {statusLabel(selected.status)}
            </b>
          </div>
        )}
      </article>
      {loading && (
        <div className="panel">در حال دریافت فرم‌های انبارگردانی…</div>
      )}
      {selected && (
        <>
          <div className="report-kpis">
            <article className="panel">
              <span>شناسه‌های فرم</span>
              <strong>{formatNumber(selectedLines.length)}</strong>
              <small>{selected.warehouseName}</small>
            </article>
            <article className="panel">
              <span>شمارش‌شده</span>
              <strong>{formatNumber(counted)}</strong>
              <small>از {formatNumber(selectedLines.length)} ردیف</small>
            </article>
            <article className="panel">
              <span>مغایرت افزایشی</span>
              <strong className="green-text">
                {showComparison ? formatNumber(varianceIncrease) : "—"}
              </strong>
              <small>پس از ارسال قابل مشاهده است</small>
            </article>
            <article className="panel">
              <span>مغایرت کاهشی</span>
              <strong className="red-text">
                {showComparison ? formatNumber(varianceDecrease) : "—"}
              </strong>
              <small>پس از ارسال قابل مشاهده است</small>
            </article>
          </div>
          {selected.status === "returned" && (
            <div className="form-error">
              علت برگشت: {selected.approvalComment}
            </div>
          )}
          <DraftForm draftId={`inventory-count:edit:${selected.id}`} onSubmit={event=>event.preventDefault()} className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>
                  {selected.countNo} · {selected.warehouseName}
                </h3>
                <p>
                  {formatBusinessDate(selected.countDate)} · ایجادکننده: {selected.createdByName} ·
                  برای موجودی صفر نیز عدد ۰ وارد کنید.
                </p>
              </div>
              <span
                className={`badge ${selected.status === "approved" ? "green" : selected.status === "returned" ? "red" : "blue"}`}
              >
                {statusLabel(selected.status)}
              </span>
            </div>
            <InventoryCountGroups
              key={selected.id} lines={selectedLines} warehouseId={selected.warehouseId}
              draft={draft} editable={editable} showComparison={showComparison} saving={saving}
              onDraftChange={next=>setDraft(()=>next)} formatNumber={formatNumber}
            />
            {editable && (
              <div className="inventory-count-actions no-print">
                <button
                  className="secondary"
                  onClick={() => void refreshBaseline()}
                  disabled={saving}
                >
                  به‌روزرسانی مبنا
                </button>
                <button
                  className="secondary"
                  onClick={() => void save(false)}
                  disabled={saving}
                >
                  ذخیره پیش‌نویس
                </button>
                <button
                  className="primary"
                  onClick={() => void save(true)}
                  disabled={saving || counted !== selectedLines.length}
                >
                  ارسال برای تأیید ({formatNumber(counted)}/
                  {formatNumber(selectedLines.length)})
                </button>
              </div>
            )}
            {selected.status === "submitted" && canApprove && (
              <div className="inventory-count-actions no-print">
                <button
                  className="row-delete"
                  onClick={() => void review("return")}
                  disabled={saving}
                >
                  برگشت برای اصلاح
                </button>
                <button
                  className="primary"
                  onClick={() => void review("approve")}
                  disabled={saving}
                >
                  تأیید و اعمال مغایرت
                </button>
              </div>
            )}
          </DraftForm>
          <article className="panel table-panel warehouse-history">
            <div className="panel-head">
              <div>
                <h3>تاریخچه غیرقابل حذف</h3>
                <p>
                  ایجاد، ذخیره، ارسال، برگشت و تأیید با نام کاربر و زمان ثبت
                  می‌شود.
                </p>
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
                    .filter((row) => row.countId === selected.id)
                    .map((row) => (
                      <tr key={row.id}>
                        <td>{displayDigits(normalizeJalaliDate(row.createdAt))}</td>
                        <td>{row.action}</td>
                        <td>{row.createdByName}</td>
                        <td>{row.detail}</td>
                      </tr>
                    ))}
                </tbody>
              </SortableTable>
            </div>
          </article>
        </>
      )}
      {(error || message) && (
        <div className={error ? "form-error" : "profile-success"}>
          {error ? readableError(error) : message}
        </div>
      )}
      {['create','save','submit','refresh','approve','return'].map(action=><OperationRecovery key={action} endpoint="/api/inventory-counts" userId={currentUser.id} action={action}
        title={{create:'نتیجه ایجاد قبلی شمارش',save:'نتیجه ذخیره قبلی شمارش',submit:'نتیجه ارسال قبلی شمارش',refresh:'نتیجه به‌روزرسانی قبلی مبنا',approve:'نتیجه تأیید قبلی شمارش',return:'نتیجه برگشت قبلی شمارش'}[action]}
        canCancel={userCan(currentUser,'inventory-counts',['approve','return'].includes(action)?'approve':'record')}
        onResolved={async(result)=>{setError('');if(result.status==='committed'){if(action==='create')createDraftActions.commit();if(['save','submit'].includes(action)&&result.documentId===selectedId)countDraftActions.commit();await load();setSelectedId(result.documentId);await onChanged();}}}/>)}
      {dialogNode}
    </section>
  );
}
