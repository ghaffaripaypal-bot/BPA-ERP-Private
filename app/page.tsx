"use client";

import {
  FormEvent,
  Fragment,
  InputHTMLAttributes,
  lazy,
  ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { WorkBook } from "xlsx-js-style";
import {
  authoritativeInjectionMolds,
  modulesForProduct,
} from "./data/factory-source-data";
import {
  commitSelectValue,
  filterSelectOptions,
  nextEnabledOptionIndex,
  normalizeSelectSearch,
  shouldUseSelectSearch,
} from "./lib/select-search.mjs";
import {
  extractAttendanceBlockIdentity,
  isDailyLeaveStatus,
} from "./lib/personnel-identity.mjs";
import {
  OFFICIAL_CRITERIA_GAP_MESSAGE,
  applyProductionEditorAction,
  choosePersonnelId,
  createProductionInspection,
  deriveProductionParameterStatus,
  resolveInProcessCriteria,
  validateProductionChildren,
} from "./lib/production-inspection.mjs";
import type {
  ProductionInspectionRow,
  ProductionWasteRow,
} from "./lib/production-inspection";

const APP_VERSION = "0.19.21";
const LazyChatView = lazy(() => import("./sections/chat-view"));
let XLSX: typeof import("xlsx-js-style");
const loadXlsx = async () => XLSX || (XLSX = await import("xlsx-js-style"));

async function writeRtlWorkbook(workbook: WorkBook, fileName: string) {
  const XLSX = await loadXlsx();
  workbook.Workbook = workbook.Workbook || {};
  workbook.Workbook.Views = [
    { ...(workbook.Workbook.Views?.[0] || {}), RTL: true },
  ];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.["!ref"]) continue;
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const widths: number[] = [];
    for (let row = range.s.r; row <= range.e.r; row += 1) {
      for (let column = range.s.c; column <= range.e.c; column += 1) {
        const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
        if (!cell) continue;
        const header = row === range.s.r;
        cell.s = {
          ...(cell.s || {}),
          font: {
            ...(cell.s?.font || {}),
            name: "Vazir",
            sz: header ? 11 : 10,
            bold: header,
          },
          alignment: {
            ...(cell.s?.alignment || {}),
            horizontal: "right",
            vertical: "center",
            readingOrder: 2,
            wrapText: true,
          },
          ...(header
            ? { fill: { patternType: "solid", fgColor: { rgb: "DCEAF5" } } }
            : {}),
        };
        widths[column] = Math.max(
          widths[column] || 0,
          String(cell.v ?? "").length,
        );
      }
    }
    sheet["!cols"] = widths.map((width) => ({
      wch: Math.min(38, Math.max(12, width + 3)),
    }));
    sheet["!rows"] = [{ hpt: 26 }];
  }
  await XLSX.writeFile(workbook, fileName);
}

async function exportVisibleTablesToExcel(viewLabel: string) {
  const tables = Array.from(
    document.querySelectorAll<HTMLTableElement>(".content table"),
  ).filter((table) => table.getClientRects().length > 0);
  if (!tables.length) return 0;
  const XLSX = await loadXlsx();
  const workbook = XLSX.utils.book_new();
  tables.forEach((table, index) => {
    const sheet = XLSX.utils.table_to_sheet(table, { raw: true });
    XLSX.utils.book_append_sheet(workbook, sheet, `جدول ${index + 1}`);
  });
  const safeLabel = viewLabel.replace(/[\\/:*?"<>|]/g, "-").trim() || "report";
  await writeRtlWorkbook(workbook, `BPA-${safeLabel}.xlsx`);
  return tables.length;
}

type View =
  | "dashboard"
  | "chat"
  | "ppc"
  | "module"
  | "plan"
  | "work-orders"
  | "production-dossier"
  | "progress"
  | "injection-plan"
  | "qc-inspections"
  | "nonconformities"
  | "bom"
  | "master-definitions"
  | "material-needs"
  | "warehouse"
  | "inventory-counts"
  | "cleanroom-requests"
  | "packaging"
  | "sterile-dispatch"
  | "transfer"
  | "purchase"
  | "finance"
  | "forms"
  | "reports"
  | "monthly-closing"
  | "consumption-variance"
  | "lot-traceability"
  | "performance"
  | "payroll"
  | "shift-definitions"
  | "system-alerts"
  | "admin"
  | "backup"
  | "profile";

type ActionDialogField = {
  name: string;
  label: string;
  value?: string | number;
  placeholder?: string;
  required?: boolean;
  type?: "text" | "number" | "textarea";
  min?: number;
  step?: number;
  hint?: string;
};

type ActionDialogOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  fields?: ActionDialogField[];
};

function ActionDialog({
  options,
  onCancel,
  onConfirm,
}: {
  options: ActionDialogOptions;
  onCancel: () => void;
  onConfirm: (values: Record<string, string>) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(
      () =>
        formRef.current
          ?.querySelector<HTMLElement>("input, textarea, button")
          ?.focus(),
      40,
    );
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onCancel]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onConfirm(Object.fromEntries(form.entries()) as Record<string, string>);
  };
  return (
    <div className="action-dialog-backdrop" role="presentation">
      <form
        ref={formRef}
        className={`action-dialog ${options.tone === "danger" ? "danger" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="action-dialog-title"
        onSubmit={submit}
      >
        <div className="action-dialog-head">
          <div>
            <span>{options.tone === "danger" ? "!" : "✓"}</span>
            <div>
              <h2 id="action-dialog-title">{options.title}</h2>
              {options.description && <p>{options.description}</p>}
            </div>
          </div>
          <button
            type="button"
            className="action-dialog-close"
            aria-label="بستن"
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        {Boolean(options.fields?.length) && (
          <div className="action-dialog-fields">
            {options.fields?.map((field) => (
              <label key={field.name}>
                {field.label}
                {field.type === "textarea" ? (
                  <textarea
                    name={field.name}
                    defaultValue={field.value}
                    placeholder={field.placeholder}
                    required={field.required}
                  />
                ) : field.type === "number" ? (
                  <IntegerInput
                    name={field.name}
                    defaultValue={field.value}
                    placeholder={field.placeholder}
                    required={field.required}
                    min={field.min}
                    step={field.step}
                  />
                ) : (
                  <input
                    name={field.name}
                    type={field.type || "text"}
                    defaultValue={field.value}
                    placeholder={field.placeholder}
                    required={field.required}
                    min={field.min}
                    step={field.step}
                  />
                )}
                {field.hint && <small>{field.hint}</small>}
              </label>
            ))}
          </div>
        )}
        <div className="action-dialog-actions">
          <button type="button" className="secondary" onClick={onCancel}>
            {options.cancelLabel || "انصراف"}
          </button>
          <button
            type="submit"
            className={
              options.tone === "danger" ? "dialog-danger-action" : "primary"
            }
          >
            {options.confirmLabel || "تأیید و ادامه"}
          </button>
        </div>
      </form>
    </div>
  );
}

function OperationFeedback({
  error,
  message,
  documentNo,
  onOpen,
  openLabel = "مشاهده در فهرست",
}: {
  error?: string;
  message?: string;
  documentNo?: string;
  onOpen?: () => void;
  openLabel?: string;
}) {
  if (!error && !message) return null;
  if (error)
    return (
      <div
        className="form-error operation-feedback"
        role="alert"
        aria-live="assertive"
      >
        <span>!</span>
        <div>
          <b>انجام عملیات ممکن نشد</b>
          <small>{error}</small>
        </div>
      </div>
    );
  return (
    <div className="toast operation-feedback" role="status" aria-live="polite">
      <span>✓</span>
      <div>
        <b>{message}</b>
        {documentNo && <small>شماره سند: {documentNo}</small>}
      </div>
      {onOpen && (
        <button
          type="button"
          className="secondary small-action"
          onClick={onOpen}
        >
          {openLabel}
        </button>
      )}
    </div>
  );
}

function CollapsibleFilters({
  title = "فیلترها",
  summary,
  children,
  defaultOpen = false,
}: {
  title?: string;
  summary: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`collapsible-filters ${open ? "is-open" : ""}`}>
      <button
        type="button"
        className="collapsible-filters-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>
          <b>{title}</b>
          <small>{summary}</small>
        </span>
        <i aria-hidden="true">{open ? "−" : "+"}</i>
      </button>
      {open && <div className="collapsible-filters-body">{children}</div>}
    </section>
  );
}

function useActionDialog() {
  const [options, setOptions] = useState<ActionDialogOptions | null>(null);
  const resolver = useRef<
    ((value: Record<string, string> | null) => void) | null
  >(null);
  const close = useCallback((value: Record<string, string> | null) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  }, []);
  const openDialog = useCallback(
    (nextOptions: ActionDialogOptions) =>
      new Promise<Record<string, string> | null>((resolve) => {
        resolver.current?.(null);
        resolver.current = resolve;
        setOptions(nextOptions);
      }),
    [],
  );
  // Keep dialog callbacks stable while the application clock refreshes the
  // shell every second. Recreating onCancel retriggered the focus effect and
  // pulled the cursor back to the first BOM field during typing.
  const cancelDialog = useCallback(() => close(null), [close]);
  const confirmDialog = useCallback(
    (values: Record<string, string>) => close(values),
    [close],
  );
  const dialogNode: ReactNode = options ? (
    <ActionDialog
      options={options}
      onCancel={cancelDialog}
      onConfirm={confirmDialog}
    />
  ) : null;
  return { openDialog, dialogNode };
}

function useResponsiveTableCards(viewKey: string) {
  useEffect(() => {
    let frame = 0;
    const applyLabels = () => {
      document
        .querySelectorAll<HTMLElement>(
          ".form-error,.toast,.profile-success,.notice",
        )
        .forEach((message) => {
          const isError = message.classList.contains("form-error");
          message.setAttribute("role", isError ? "alert" : "status");
          message.setAttribute("aria-live", isError ? "assertive" : "polite");
        });
      document
        .querySelectorAll<HTMLTableElement>(".responsive-table table")
        .forEach((table) => {
          const labels = Array.from(
            table.querySelectorAll<HTMLTableCellElement>("thead th"),
          ).map((cell) => cell.textContent?.trim() || "");
          if (!labels.length) return;
          table.classList.add("mobile-card-table");
          table
            .querySelectorAll<HTMLTableRowElement>(
              "tbody tr:not([data-mobile-card-ready])",
            )
            .forEach((row) => {
              Array.from(row.cells).forEach((cell, index) => {
                if (cell.colSpan <= 1 && labels[index])
                  cell.dataset.label = labels[index];
              });
              row.dataset.mobileCardReady = "true";
            });
          table.dataset.mobileCardReady = "true";
        });
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(applyLabels);
    };
    schedule();
    const observer = new MutationObserver(schedule);
    const root = document.querySelector(".content");
    if (root) observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [viewKey]);
}

function DataFeedback({
  loading = false,
  error = "",
  onRetry,
  label = "اطلاعات",
}: {
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  label?: string;
}) {
  if (loading)
    return (
      <div className="data-feedback loading" role="status" aria-live="polite">
        <span className="section-loading-spinner" />
        <div>
          <b>در حال دریافت {label}…</b>
          <small>لطفاً چند لحظه صبر کنید.</small>
        </div>
      </div>
    );
  if (!error) return null;
  return (
    <div className="data-feedback error" role="alert">
      <span>!</span>
      <div>
        <b>دریافت {label} انجام نشد</b>
        <small>{error}</small>
      </div>
      {onRetry && (
        <button type="button" className="secondary" onClick={onRetry}>
          تلاش دوباره
        </button>
      )}
    </div>
  );
}

function useUnsavedFormChanges() {
  const baselines = useRef(new WeakMap<HTMLFormElement, string>());
  const dirtyForms = useRef(new Set<HTMLFormElement>());
  const [hasUnsavedFormChanges, setHasUnsavedFormChanges] = useState(false);

  const isTrackedForm = (form: HTMLFormElement) =>
    Boolean(form.closest(".content")) &&
    !form.hasAttribute("data-no-unsaved-guard") &&
    !form.closest(".action-dialog");

  const snapshot = (form: HTMLFormElement) =>
    Array.from(new FormData(form).entries())
      .map(([name, value]) => `${name}=${value instanceof File ? value.name : value}`)
      .join("&");

  const syncDirtyState = () => setHasUnsavedFormChanges(dirtyForms.current.size > 0);

  useEffect(() => {
    const formFor = (event: Event) => {
      const target = event.target;
      return target instanceof Element ? target.closest<HTMLFormElement>("form") : null;
    };
    const rememberBaseline = (form: HTMLFormElement) => {
      if (!isTrackedForm(form) || baselines.current.has(form)) return;
      baselines.current.set(form, snapshot(form));
    };
    const updateDirtyState = (event: Event) => {
      const form = formFor(event);
      if (!form || !isTrackedForm(form)) return;
      rememberBaseline(form);
      if (snapshot(form) === baselines.current.get(form)) dirtyForms.current.delete(form);
      else dirtyForms.current.add(form);
      syncDirtyState();
    };
    const resetForm = (event: Event) => {
      const form = formFor(event);
      if (!form || !isTrackedForm(form)) return;
      window.setTimeout(() => {
        baselines.current.set(form, snapshot(form));
        dirtyForms.current.delete(form);
        syncDirtyState();
      });
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyForms.current.size) return;
      event.preventDefault();
      event.returnValue = "";
    };
    document.addEventListener("focusin", updateDirtyState, true);
    document.addEventListener("input", updateDirtyState, true);
    document.addEventListener("change", updateDirtyState, true);
    document.addEventListener("reset", resetForm, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("focusin", updateDirtyState, true);
      document.removeEventListener("input", updateDirtyState, true);
      document.removeEventListener("change", updateDirtyState, true);
      document.removeEventListener("reset", resetForm, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  const discardUnsavedFormChanges = useCallback(() => {
    dirtyForms.current.clear();
    setHasUnsavedFormChanges(false);
  }, []);

  return { hasUnsavedFormChanges, discardUnsavedFormChanges };
}

type MasterDefinition = {
  id: string;
  category: string;
  code: string;
  name: string;
  sortOrder: number;
  isActive: number | boolean;
  updatedAt: string;
};

type ModuleRecord = {
  id: string;
  workDate: string;
  operatorUserId: string;
  operatorName: string;
  shift: string;
  moduleName: string;
  productName: string;
  workOrder: string;
  totalCount: number;
  healthyCount: number;
  repairedCount: number;
  repairPendingCount: number;
  washingCount: number;
  returnedCount: number;
  actualMinutes: number;
  downtimeMinutes: number;
  downtimeReason: string;
  performanceMinPerHour: number;
  performanceMaxPerHour: number;
  performanceState:
    | "pending_supervisor"
    | "approved"
    | "returned"
    | "not_applicable";
  supervisorReviewName: string;
  supervisorReviewAt: string;
  createdAt: string;
};

type FactoryUser = {
  id: string;
  username: string;
  displayName: string;
  roleTitle: string;
  email: string;
  mobile: string;
  avatarKey?: string;
  isActive: number | boolean;
  mustChangePin?: number | boolean;
  permissions?: RolePermission[];
};

type RolePermission = {
  roleTitle: string;
  viewId: string;
  canView: number | boolean;
  canRecord: number | boolean;
  canEdit: number | boolean;
  canApprove: number | boolean;
};

type ChatMode = "direct" | "group" | "channel";
type BackupHistory = {
  id: string;
  action: string;
  fileName: string;
  schemaVersion: number;
  tableCount: number;
  recordCount: number;
  detail: string;
  createdByName: string;
  createdAt: string;
};
type PersonnelRecord = {
  id: string;
  personnelNo: string;
  fullName: string;
  department: string;
  jobTitle: string;
  mobile: string;
  employmentStartDate: string;
  maritalStatus: string;
  childrenCount: number;
  childrenStatus: string;
  insuranceHistory: string;
  bankName: string;
  cardNo: string;
  iban: string;
  accountHolderName: string;
  defaultShiftId: string;
  serviceRoute: string;
  isActive: number | boolean;
  createdAt: string;
  updatedAt: string;
};
type WorkShift = {
  id: string;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  isActive: number | boolean;
  createdAt: string;
  updatedAt: string;
};
type PayrollEntry = {
  id: string;
  periodLabel: string;
  personnelId: string;
  personnelName: string;
  workDays: number;
  reportedLeaveDays: number;
  reportedLeaveMinutes: number;
  totalLeaveUsedText: string;
  leaveDays: number;
  leaveMinutes: number;
  baseSalary: number;
  overtimeMinutes: number;
  overtimeAmount: number;
  undertimeMinutes: number;
  undertimeAmount: number;
  lunchCost: number;
  disciplinaryFine: number;
  performanceFine: number;
  performanceReward: number;
  advanceDeduction: number;
  advanceSequence: number;
  insuranceDeduction: number;
  taxDeduction: number;
  otherEarnings: number;
  otherDeductions: number;
  serviceDriverCost: number;
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  notes: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
};
type AttendanceRecord = {
  id: string;
  personnelId: string;
  personnelName: string;
  deviceCode: string;
  workDate: string;
  weekday: string;
  status: string;
  firstIn: string;
  lastOut: string;
  workedMinutes: number;
  overtimeMinutes: number;
  undertimeMinutes: number;
  delayMinutes: number;
  earlyLeaveMinutes: number;
  hourlyLeaveMinutes: number;
  sourceFile: string;
  createdAt: string;
};
type PersonnelLeave = {
  id: string;
  personnelId: string;
  personnelName: string;
  leaveType: string;
  leaveDate: string;
  leaveEndDate: string;
  durationDays: number;
  coveredDates: string;
  startTime: string;
  endTime: string;
  minutes: number;
  notes: string;
  status: string;
  createdByName: string;
  createdAt: string;
};
type PayrollAdvance = {
  id: string;
  advanceNo: string;
  personnelId: string;
  personnelName: string;
  requestDate: string;
  amount: number;
  installmentCount: number;
  installmentAmount: number;
  firstDeductionPeriod: string;
  status: "active" | "settled" | "cancelled";
  notes: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
};
type PayrollImportBatch = {
  id: string;
  importType: "payroll" | "attendance";
  periodLabel: string;
  sourceFile: string;
  totalRows: number;
  matchedRows: number;
  unmatchedRows: number;
  detailJson: string;
  createdByName: string;
  createdAt: string;
};
type FinanceAccount = {
  id: string;
  accountType: string;
  name: string;
  bankName: string;
  accountNo: string;
  cardNo: string;
  iban: string;
  openingBalance: number;
  isActive: number | boolean;
};
type FinanceTransaction = {
  id: string;
  accountId: string;
  accountName: string;
  transactionDate: string;
  transactionType: string;
  counterparty: string;
  description: string;
  category: string;
  debit: number;
  credit: number;
  referenceNo: string;
  notes: string;
  createdByName: string;
  createdAt: string;
};

type ApiToken = {
  id: string;
  label: string;
  prefix: string;
  lastUsedAt: string;
  createdAt: string;
};
type AuditEvent = {
  id: string;
  area: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeData: string;
  afterData: string;
  createdByName: string;
  createdAt: string;
};
type MaintenanceCount = { table: string; total: number };

const maintenanceTableLabels: Record<string, string> = {
  module_records: "ثبت آمار ماژول",
  production_plans: "برنامه‌های ماهانه تولید",
  production_orders: "برنامه‌های اجرایی تولید",
  workflow_records: "گردش تولید",
  cleanroom_material_requests: "درخواست‌های قطعات کلین‌روم",
  cleanroom_material_request_lines: "ردیف‌های درخواست کلین‌روم",
  cleanroom_material_request_history: "تاریخچه درخواست کلین‌روم",
  assembly_consumptions: "مصرف مونتاژ",
  packaging_batches: "بچ‌های بسته‌بندی",
  packaging_consumptions: "مصرف بسته‌بندی",
  sterile_dispatches: "خروج کارخانه",
  inventory_items: "موجودی ثبت‌شده",
  inventory_movements: "گردش‌های انبار",
  stock_reservations: "رزرو موجودی",
  purchase_requests: "درخواست‌های خرید",
  purchase_request_history: "تاریخچه درخواست خرید",
  warehouse_transfers: "انتقال بین انبارها",
  quality_releases: "آزادسازی‌های کیفیت",
  qc_inspections: "بازرسی‌های QC",
  qc_inspection_results: "نتایج بازرسی QC",
  quality_nonconformities: "عدم انطباق‌ها",
  quality_nonconformity_history: "تاریخچه عدم انطباق",
  monthly_closings: "بستن ماه",
  monthly_closing_history: "تاریخچه بستن ماه",
  inventory_counts: "انبارگردانی‌ها",
  inventory_count_lines: "ردیف‌های انبارگردانی",
  inventory_count_history: "تاریخچه انبارگردانی",
  user_notifications: "اعلان‌ها",
  form_corrections: "سوابق اصلاح فرم",
  injection_weekly_plans: "برنامه‌های تزریق",
  injection_material_requests: "درخواست مواد تزریق",
  conversation_messages: "پیام‌های گفت‌وگو",
  conversation_members: "اعضای گفت‌وگو",
  conversations: "گفت‌وگوها",
  attendance_records: "حضور و غیاب",
  personnel_leaves: "مرخصی‌ها",
  payroll_entries: "محاسبات حقوق",
  finance_transactions: "گردش‌های مالی",
};

type Warehouse = {
  id: string;
  code: string;
  name: string;
  warehouseType: string;
  keeperUserId: string;
  keeperName: string;
  isActive: number | boolean;
};
type InventoryItem = {
  id: string;
  warehouseId: string;
  catalogItemId: string;
  itemName: string;
  barcode: string;
  itemCategory: string;
  unit: string;
  supplier: string;
  lotNumber: string;
  currentQty: number;
  minQty: number;
  reorderQty: number;
  lastMovementAt: string;
};
type InventoryCatalogItem = {
  id: string;
  code: string;
  name: string;
  category: string;
  baseUnit: string;
  barcode: string;
  description: string;
  isActive: number | boolean;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  updatedAt: string;
};
type InventoryMovement = {
  id: string;
  movementType:
    | "in"
    | "out"
    | "return"
    | "initial_import"
    | "count_adjustment_in"
    | "count_adjustment_out";
  warehouseId: string;
  warehouseName: string;
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  supplier: string;
  lotNumber: string;
  movementDate: string;
  requesterName: string;
  delivererName: string;
  keeperName: string;
  referenceNo: string;
  notes: string;
  createdByName: string;
  createdAt: string;
};
type InventoryCardex = {
  catalogItem: { id: string; code: string; name: string; baseUnit: string };
  warehouseId: string;
  totalIn: number;
  totalOut: number;
  balance: number;
  entries: Array<
    InventoryMovement & {
      incomingQty: number;
      outgoingQty: number;
      runningBalance: number;
    }
  >;
};
type WarehousePermissions = {
  canManage: boolean;
  canMove: boolean;
  access?: WarehouseAccess[];
};
type WarehouseAccess = {
  warehouseId: string;
  userId: string;
  canView: number | boolean;
  canRecord: number | boolean;
  canEdit: number | boolean;
  canApprove: number | boolean;
  updatedAt?: string;
};
type InventoryCount = {
  id: string;
  countNo: string;
  warehouseId: string;
  warehouseName: string;
  countDate: string;
  status: "draft" | "submitted" | "returned" | "approved";
  notes: string;
  approvalComment: string;
  createdByUserId: string;
  createdByName: string;
  submittedByName: string;
  submittedAt: string;
  approvedByName: string;
  approvedAt: string;
  updatedAt: string;
};
type InventoryCountLine = {
  id: string;
  countId: string;
  inventoryItemId: string;
  itemName: string;
  barcode: string;
  lotNumber: string;
  unit: string;
  systemQty: number;
  actualQty: number | null;
  varianceQty: number;
  notes: string;
  countedByName: string;
  countedAt: string;
};

/**
 * API routes normally return JSON.  A Worker/intermediary error page is HTML;
 * parsing it directly hid the real problem behind "Unexpected token '<'".
 */
async function readApiJson<T extends { error?: string }>(
  response: Response,
  fallback: string,
): Promise<T> {
  const contentType = response.headers.get("content-type") || "";
  const raw = await response.text();
  if (!contentType.includes("application/json")) {
    const status = response.status ? ` (${response.status})` : "";
    return {
      error: `${fallback}${status}؛ پاسخ سرور معتبر نیست. دوباره تلاش کنید.`,
    } as T;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return {
      error: `${fallback}؛ پاسخ سرور قابل خواندن نیست. دوباره تلاش کنید.`,
    } as T;
  }
}
type InventoryCountHistory = {
  id: string;
  countId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};
type ConsumptionVarianceOrder = {
  id: string;
  orderCode: string;
  planId: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  workDate: string;
  targetCount: number;
  responsibleName: string;
  status: string;
  planMonth: string;
};
type ConsumptionVarianceRow = {
  bomLineId: string;
  stage: "assembly" | "packaging";
  section: string;
  itemName: string;
  itemCode: string;
  bomQuantity: string;
  unit: string;
  perUnitQty: number;
  basisQty: number;
  standardQty: number;
  actualQty: number;
  varianceQty: number;
  variancePercent: number | null;
  actualItemName: string;
  status:
    | "balanced"
    | "over"
    | "under"
    | "missing_actual"
    | "unconfigured"
    | "no_basis";
};
type ConsumptionVarianceReport = {
  order: ConsumptionVarianceOrder;
  rows: ConsumptionVarianceRow[];
  excludedRows: Array<{
    itemName: string;
    section: string;
    quantity: string;
    unit: string;
    reason: string;
  }>;
  summary: {
    target: number;
    processed: number;
    accepted: number;
    productionScrap: number;
    packed: number;
    packagingScrap: number;
    balanced: number;
    over: number;
    under: number;
    unconfigured: number;
    noBasis: number;
  };
  generatedAt: string;
};
type CatalogProduct = {
  id: string;
  code: string;
  name: string;
  family: string;
  variant: string;
  bomStatus: "ready" | "needs_source";
  isActive: number | boolean;
  createdAt: string;
};
type BomRevision = {
  id: string;
  productId: string;
  revisionNo: number;
  status: string;
  bomName: string;
  sourceName: string;
  notes: string;
  createdByName: string;
  createdAt: string;
};
type BomLine = {
  id: string;
  bomRevisionId: string;
  section: string;
  itemName: string;
  itemCode: string;
  catalogItemId: string;
  quantity: string;
  unit: string;
  notes: string;
};
type FormCorrection = {
  id: string;
  sourceType: string;
  sourceId: string;
  reason: string;
  correctionData: string;
  createdByName: string;
  createdAt: string;
};
type PurchaseRequest = {
  id: string;
  requestNo: string;
  status: "pending" | "approved" | "rejected" | "purchased" | "received";
  subject: string;
  warehouseId: string;
  supplierName: string;
  priority: string;
  items: string;
  notes: string;
  approvalComment: string;
  attachmentUrl: string;
  attachmentName: string;
  attachmentType: string;
  attachmentData: string;
  requestedByUserId: string;
  requestedByName: string;
  approvedByName: string;
  approvedAt: string;
  buyerName: string;
  purchasedAt: string;
  receivedAt: string;
  createdAt: string;
};
type SmsRelayRequest = {
  url: string;
  body: string;
  timestamp: string;
  signature: string;
};
type PurchaseHistory = {
  id: string;
  purchaseRequestId: string;
  requestNo: string;
  action: string;
  comment: string;
  beforeData: string;
  afterData: string;
  createdByName: string;
  createdAt: string;
};
type WarehouseTransfer = {
  id: string;
  transferNo: string;
  status: "requested" | "dispatched" | "received";
  qcStatus: "pending" | "approved" | "rejected" | "not_required";
  qcByName: string;
  qcComment: string;
  qcAt: string;
  sourceWarehouseId: string;
  targetWarehouseId: string;
  itemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  lotNumber: string;
  supplier: string;
  notes: string;
  requestedByName: string;
  dispatchedByName: string;
  receivedByName: string;
  requestedAt: string;
  dispatchedAt: string;
  receivedAt: string;
  sourceWarehouseName: string;
  targetWarehouseName: string;
};
type QualityRelease = {
  id: string;
  releaseNo: string;
  sourceType: "injection" | "production" | "packaging";
  sourceRecordId: string;
  targetWarehouseId: string;
  targetWarehouseName: string;
  targetKeeperUserId: string;
  itemName: string;
  moduleName?: string;
  productId?: string;
  productFamily?: string;
  unit: string;
  quantity: number;
  lotNumber: string;
  status: "pending_qc" | "qc_approved" | "qc_rejected" | "received";
  qcByName: string;
  qcComment: string;
  qcAt: string;
  receivedByName: string;
  receivedAt: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
};
type QcTemplateItem = {
  id: string;
  templateId: string;
  sortOrder: number;
  category: string;
  criterion: string;
  specification: string;
  resultType: "pass_fail" | "number";
  minValue: number | null;
  maxValue: number | null;
  unit: string;
  methodTool: string;
  checkFrequency: string;
  isRequired: number | boolean;
};
type QcTemplate = {
  id: string;
  name: string;
  stage: "incoming" | "injection" | "in_process" | "final";
  productPattern: string;
  modulePattern: string;
  sourceType: string;
  governanceStatus: string;
  ready: number | boolean;
  productId: string;
  productFamily: string;
  isActive: number | boolean;
  items: QcTemplateItem[];
};
type ProductionCriteriaTemplate = Pick<
  QcTemplate,
  "id" | "name" | "governanceStatus" | "ready" | "productId" | "productFamily"
> & { parameters: QcTemplateItem[] };
type QcInspectionResult = {
  id: string;
  inspectionId: string;
  templateItemId: string;
  criterion: string;
  specification: string;
  resultValue: string;
  status: "pass" | "fail";
  notes: string;
};
type QcInspection = {
  id: string;
  inspectionNo: string;
  templateId: string;
  templateName: string;
  stage: string;
  sourceReleaseId: string;
  productName: string;
  moduleName: string;
  partName: string;
  traceReference: string;
  productionDate: string;
  batchCounter: string;
  inspectionTime: string;
  lotNumber: string;
  supplierName: string;
  sourceMachine: string;
  sourceMaterial: string;
  sourceOperatorPersonnelId: string;
  sourceOperator: string;
  stopFormNo: string;
  receivedQty: number;
  sampleSize: number;
  acceptedQty: number;
  rejectedQty: number;
  result: "pass" | "fail";
  finalizedRelease: number;
  notes: string;
  inspectedByName: string;
  inspectedAt: string;
  results: QcInspectionResult[];
};
type NonconformityHistory = {
  id: string;
  ncrId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};
type Nonconformity = {
  id: string;
  ncrNo: string;
  inspectionId: string;
  sourceReleaseId: string;
  productName: string;
  lotNumber: string;
  sourceType: string;
  unit: string;
  rejectedQty: number;
  status: string;
  disposition: string;
  reason: string;
  assignedToUserId: string;
  assignedToName: string;
  dueDate: string;
  dispositionNotes: string;
  followupReleaseId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  closedByName: string;
  closedAt: string;
  history: NonconformityHistory[];
};
type NcrPerson = { id: string; displayName: string; roleTitle: string };
type MonthlyReportRow = {
  productName: string;
  target: number;
  production: number;
  productionScrap: number;
  injectionAccepted: number;
  injectionScrap: number;
  packed: number;
  packagingScrap: number;
  finalReceived: number;
  remaining: number;
  achievement: number;
};
type MonthlyReport = {
  planMonth: string;
  rows: MonthlyReportRow[];
  materials: Array<{
    productName: string;
    itemName: string;
    unit: string;
    quantity: number;
    source: string;
  }>;
  totals: {
    target: number;
    production: number;
    packed: number;
    finalReceived: number;
    scrap: number;
  };
  blockers: { pendingQc: number; openNcr: number; openCleanroom: number };
  warnings: { lowStock: number; openPurchases: number };
  readyToClose: boolean;
};
type MonthlyClosing = {
  id: string;
  closeNo: string;
  planMonth: string;
  status: string;
  snapshotJson: string;
  notes: string;
  varianceNotes: string;
  closedByName: string;
  closedAt: string;
  reopenedByName: string;
  reopenedAt: string;
  reopenReason: string;
  updatedAt: string;
};
type MonthlyClosingHistory = {
  id: string;
  closingId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};
type UserNotification = {
  id: string;
  title: string;
  detail: string;
  targetView: View;
  isRead: number | boolean;
  readAt: string;
  createdAt: string;
};
type InjectionWeeklyPlan = {
  id: string;
  weekLabel: string;
  planId: string;
  productName: string;
  targetCount: number;
  machineCode: string;
  replacementMoldCode: string;
  replacementTargetCount?: number;
  replacementMaterialName?: string;
  replacementColorName?: string;
  moldCode: string;
  partName: string;
  startDate: string;
  endDate: string;
  materialName: string;
  colorName: string;
  protocolNotes: string;
  status: string;
  notes: string;
  announcedByUserId: string;
  announcedByName: string;
  createdAt: string;
  updatedByName?: string;
  updatedAt?: string;
};
type InjectionMaterial = {
  id: string;
  itemName: string;
  lotNumber: string;
  currentQty: number;
  unit: string;
  supplier: string;
};
type InjectionMaterialRequest = {
  id: string;
  requestNo: string;
  requestDate: string;
  machineCode: string;
  moldCode: string;
  partName: string;
  materialItemId: string;
  materialName: string;
  materialLot: string;
  requestedKg: number;
  approvedKg: number;
  deliveredKg: number;
  consumedKg: number;
  colorType: string;
  colorName: string;
  colorCode: string;
  colorWeightKg: number;
  colorPercent: number;
  dryingTemperature: number;
  status: string;
  notes: string;
  requestedByName: string;
  approvedByName: string;
  deliveredByName: string;
  createdAt: string;
};

type ProductionPlanRecord = {
  id: string;
  planCode: string;
  planBatchCode: string;
  planMonth: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  targetCount: number;
  startDate: string;
  dueDate: string;
  lotNumber: string;
  priority: string;
  status: string;
  notes: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
};

type ProductionOrder = {
  id: string;
  orderCode: string;
  planId: string;
  planCode: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  workDate: string;
  lotNumber: string;
  targetCount: number;
  responsibleName: string;
  completedDate: string;
  completedByName: string;
  closedAt: string;
  status: "released" | "closed" | "cancelled";
  notes: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
};
type CleanroomRequestLine = {
  id: string;
  requestId: string;
  bomLineId: string;
  section: string;
  itemName: string;
  itemCode: string;
  unit: string;
  perProductQty: number;
  requestedQty: number;
  deliveredQty: number;
  consumedQty: number;
  inventoryItemId: string;
  lotNumber: string;
  updatedAt: string;
};
type CleanroomMaterialRequest = {
  id: string;
  requestNo: string;
  productionOrderId: string;
  orderCode: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  cleanroomWarehouseId: string;
  status: "requested" | "partially_delivered" | "delivered" | "cancelled";
  neededDate: string;
  notes: string;
  requestedByUserId: string;
  requestedByName: string;
  completedByName: string;
  completedAt: string;
  createdAt: string;
  lines: CleanroomRequestLine[];
};
type CleanroomRequestHistory = {
  id: string;
  requestId: string;
  action: string;
  detail: string;
  createdByName: string;
  createdAt: string;
};
type PackagingSource = {
  id: string;
  releaseNo: string;
  sourceWorkflowRecordId: string;
  productName: string;
  quantity: number;
  lotNumber: string;
  receivedAt: string;
  warehouseId: string;
  warehouseName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  sourceInventoryItemId: string;
  currentQty: number;
  remainingReleaseQty: number;
};
type PackagingConsumption = {
  id: string;
  packagingBatchId: string;
  bomLineId: string;
  inventoryItemId: string;
  itemName: string;
  lotNumber: string;
  unit: string;
  quantity: number;
};
type PackagingBatch = {
  id: string;
  batchNo: string;
  sourceReleaseId: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  sourceLot: string;
  finalLot: string;
  packedQty: number;
  scrapQty: number;
  packagingCounter: string;
  deliveredQty: number;
  boxConsumedQty: number;
  boxScrapQty: number;
  cartonConsumedQty: number;
  cartonScrapQty: number;
  discrepancyQty: number;
  packagingDate: string;
  status: string;
  notes: string;
  createdByName: string;
  createdAt: string;
  consumptions: PackagingConsumption[];
};
type SterileDispatch = {
  id: string;
  dispatchNo: string;
  warehouseId: string;
  inventoryItemId: string;
  itemName: string;
  unit: string;
  quantity: number;
  lotNumber: string;
  dispatchDate: string;
  dispatchTime: string;
  destinationName: string;
  waybillNo: string;
  recipientName: string;
  driverName: string;
  vehiclePlate: string;
  notes: string;
  status: string;
  createdByName: string;
  createdAt: string;
};
type LotTraceEvent = {
  id: string;
  stage: string;
  title: string;
  date: string;
  detail: string;
  user: string;
  quantity: number;
  unit: string;
  lot: string;
  rank: number;
};
type LotTrace = {
  requestedLot: string;
  relatedLots: string[];
  productName: string;
  events: LotTraceEvent[];
  inputs: {
    injectionMaterials: Array<{ itemName: string; lotNumber: string }>;
    assemblyParts: Array<{
      itemName: string;
      lotNumber: string;
      quantity: number;
      unit: string;
    }>;
    packagingMaterials: Array<{
      itemName: string;
      lotNumber: string;
      quantity: number;
      unit: string;
    }>;
  };
  totals: { packed: number; finishedStock: number; dispatched: number };
};

type WorkflowRecord = {
  id: string;
  formType: "production" | "injection" | "qc";
  planId: string;
  planCode: string;
  workOrderCode: string;
  cleanroomRequestId: string;
  injectionMaterialRequestId: string;
  productName: string;
  bomRevisionId: string;
  bomRevisionNo: number;
  workDate: string;
  shift: string;
  moduleName: string;
  machineCode: string;
  moldCode: string;
  materialName: string;
  colorName: string;
  materialLot: string;
  qcStage: string;
  plannedCount: number;
  totalCount: number;
  acceptedCount: number;
  repairedCount: number;
  scrapCount: number;
  rejectedCount: number;
  cycleSeconds: number;
  materialKg: number;
  startTime: string;
  endTime: string;
  result: string;
  inspectionDetails: string;
  operatorPersonnelId: string;
  operatorNameSnapshot: string;
  wasteRows: Array<ProductionWasteRow & { id: string; sortOrder: number }>;
  inspections: Array<ProductionInspectionRow & {
    id: string;
    sortOrder: number;
    productNameSnapshot: string;
    productFamilySnapshot: string;
    operatorPersonnelId: string;
    operatorNameSnapshot: string;
  }>;
  notes: string;
  createdByName: string;
  createdAt: string;
};

type ProductionPersonnel = Pick<
  PersonnelRecord,
  "id" | "personnelNo" | "fullName" | "department" | "jobTitle"
>;

function emptyProductionInspection(): ProductionInspectionRow {
  return createProductionInspection();
}

function isOperationalQcTemplate(template: QcTemplate) {
  return template.governanceStatus === "Official Controlled Current" && Boolean(template.ready);
}

type NavGroup =
  | "داشبورد"
  | "گفت‌وگو"
  | "برنامه‌ریزی و تولید"
  | "تولید"
  | "تزریق"
  | "کنترل کیفیت"
  | "انبار"
  | "خرید و تدارکات"
  | "مالی"
  | "حقوق و دستمزد"
  | "تعاریف پایه"
  | "گزارش‌ها"
  | "تنظیمات";
const navItems: { id: View; label: string; icon: string; group: NavGroup }[] = [
  {
    id: "dashboard",
    label: "نمای کلی و کارهای من",
    icon: "⌂",
    group: "داشبورد",
  },
  { id: "chat", label: "گفت‌وگوی سازمانی", icon: "◌", group: "گفت‌وگو" },
  {
    id: "plan",
    label: "برنامه تولید ماهانه",
    icon: "▦",
    group: "برنامه‌ریزی و تولید",
  },
  {
    id: "ppc",
    label: "مرکز برنامه‌ریزی تولید",
    icon: "◎",
    group: "برنامه‌ریزی و تولید",
  },
  {
    id: "work-orders",
    label: "برنامه اجرایی تولید",
    icon: "☷",
    group: "برنامه‌ریزی و تولید",
  },
  {
    id: "progress",
    label: "پیشرفت برنامه تولید",
    icon: "◔",
    group: "برنامه‌ریزی و تولید",
  },
  {
    id: "production-dossier",
    label: "پرونده تولید",
    icon: "◉",
    group: "تولید",
  },
  { id: "injection-plan", label: "برنامه تزریق", icon: "◫", group: "تزریق" },
  { id: "forms", label: "ثبت روزانه واحد", icon: "□", group: "تولید" },
  { id: "module", label: "ثبت آمار ماژول", icon: "＋", group: "تولید" },
  {
    id: "cleanroom-requests",
    label: "درخواست قطعه از انبار کلین‌روم",
    icon: "⇥",
    group: "تولید",
  },
  {
    id: "qc-inspections",
    label: "فرم‌ها و بازرسی QC",
    icon: "✓",
    group: "کنترل کیفیت",
  },
  {
    id: "nonconformities",
    label: "NCR، اصلاح و ضایعات",
    icon: "!",
    group: "کنترل کیفیت",
  },
  { id: "warehouse", label: "موجودی، ورود و خروج", icon: "▣", group: "انبار" },
  { id: "inventory-counts", label: "انبارگردانی", icon: "#", group: "انبار" },
  {
    id: "packaging",
    label: "بسته‌بندی و محصول نهایی",
    icon: "▤",
    group: "انبار",
  },
  {
    id: "sterile-dispatch",
    label: "خروج کارخانه برای استریل",
    icon: "↗",
    group: "انبار",
  },
  { id: "transfer", label: "انتقال بین انبارها", icon: "⇄", group: "انبار" },
  {
    id: "purchase",
    label: "درخواست و پیگیری خرید",
    icon: "▤",
    group: "خرید و تدارکات",
  },
  {
    id: "material-needs",
    label: "کسری مواد و پیشنهاد خرید",
    icon: "!",
    group: "برنامه‌ریزی و تولید",
  },
  {
    id: "finance",
    label: "بانک، تنخواه و گردش مالی",
    icon: "¤",
    group: "مالی",
  },
  { id: "bom", label: "محصولات و BOM", icon: "⌘", group: "تعاریف پایه" },
  {
    id: "master-definitions",
    label: "دستگاه، قالب و گزینه‌ها",
    icon: "≡",
    group: "تعاریف پایه",
  },
  { id: "reports", label: "گزارش‌های مدیریتی", icon: "↗", group: "گزارش‌ها" },
  {
    id: "monthly-closing",
    label: "بستن ماه و مغایرت",
    icon: "✓",
    group: "گزارش‌ها",
  },
  {
    id: "consumption-variance",
    label: "انحراف مصرف از BOM",
    icon: "≠",
    group: "گزارش‌ها",
  },
  { id: "lot-traceability", label: "ردیابی Lot", icon: "⌕", group: "گزارش‌ها" },
  { id: "performance", label: "عملکرد پرسنل", icon: "◷", group: "گزارش‌ها" },
  { id: "system-alerts", label: "نیازمند اقدام", icon: "!", group: "گزارش‌ها" },
  {
    id: "payroll",
    label: "پرسنل، حضور و حقوق",
    icon: "◷",
    group: "حقوق و دستمزد",
  },
  {
    id: "shift-definitions",
    label: "تعریف شیفت‌ها",
    icon: "◷",
    group: "تعاریف پایه",
  },
  {
    id: "admin",
    label: "کاربران، نقش‌ها و دسترسی",
    icon: "⚙",
    group: "تعاریف پایه",
  },
  {
    id: "backup",
    label: "پشتیبان‌گیری و بازیابی",
    icon: "⇩",
    group: "تنظیمات",
  },
  { id: "profile", label: "پروفایل من", icon: "◉", group: "تنظیمات" },
];

function isFullAccessUser(
  user: Pick<FactoryUser, "id" | "username" | "displayName" | "roleTitle">,
) {
  return (
    user.id === "usr-milad-zamani"
  );
}

function GlobalSelectSearch() {
  const [target, setTarget] = useState<HTMLSelectElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const close = useCallback(() => {
    const previous = target;
    setTarget(null);
    setQuery("");
    setActiveIndex(0);
    window.requestAnimationFrame(() => previous?.focus({ preventScroll: true }));
  }, [target]);

  useEffect(() => {
    const isSearchable = (select: HTMLSelectElement) =>
      shouldUseSelectSearch({
        searchableSelect: select.dataset.searchableSelect,
        nativeSelect: select.dataset.nativeSelect,
        disabled: select.disabled,
        multiple: select.multiple,
      });
    const markSearchableSelects = () => {
      document.querySelectorAll<HTMLSelectElement>("select").forEach((select) => {
        const searchable = isSearchable(select);
        select.classList.toggle("searchable-select", searchable);
        if (searchable) {
          select.title = select.title || "برای جست‌وجو، فهرست را باز کنید";
          select.setAttribute("aria-haspopup", "dialog");
        } else {
          select.classList.remove("searchable-select");
          select.removeAttribute("aria-haspopup");
        }
      });
    };
    let frame = window.requestAnimationFrame(markSearchableSelects);
    const observer = new MutationObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(markSearchableSelects);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const shouldEnhance = (element: EventTarget | null) => {
      const select = element instanceof HTMLSelectElement ? element : null;
      return select && isSearchable(select) ? select : null;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const select = shouldEnhance(event.target);
      if (!select) return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(select);
      setQuery("");
      setActiveIndex(0);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const select = shouldEnhance(event.target);
      if (!select || !["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      setTarget(select);
      setQuery("");
      setActiveIndex(0);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!target) return;
    const body = document.body;
    const root = document.documentElement;
    const previous = {
      overflow: body.style.overflow,
      overscrollBehavior: root.style.overscrollBehavior,
    };
    body.style.overflow = "hidden";
    root.style.overscrollBehavior = "none";
    const timer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 30);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onEscape);
      body.style.overflow = previous.overflow;
      root.style.overscrollBehavior = previous.overscrollBehavior;
    };
  }, [close, target]);

  if (!target) return null;
  const rawOptions = Array.from(target.options)
    .map((option) => ({
      value: option.value,
      label: option.text.trim() || "بدون عنوان",
      group: option.parentElement instanceof HTMLOptGroupElement ? option.parentElement.label : "",
      disabled: option.disabled || Boolean(option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled),
    }));
  const filtered = filterSelectOptions(rawOptions, query, target.value, 100);
  const options = filtered.matches;
  const fieldLabel =
    target.getAttribute("aria-label") ||
    target.labels?.[0]?.firstChild?.textContent?.trim() ||
    "انتخاب گزینه";
  const choose = (value: string) => {
    commitSelectValue(target, value);
    close();
  };
  const moveActiveOption = (direction: 1 | -1) => {
    if (!options.length) return;
    const next = nextEnabledOptionIndex(options, activeIndex, direction);
    if (next < 0) return;
    setActiveIndex(next);
    window.requestAnimationFrame(() =>
      resultRefs.current[next]?.scrollIntoView({ block: "nearest" }),
    );
  };
  return (
    <div className="select-search-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) close();
    }}>
      <section className="select-search-dialog" role="dialog" aria-modal="true" aria-label={fieldLabel}>
        <header>
          <div><small>انتخاب از فهرست</small><h2>{fieldLabel}</h2></div>
          <button type="button" onClick={close} aria-label="بستن">×</button>
        </header>
        <div className="select-search-input-wrap">
          <span aria-hidden="true">⌕</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                moveActiveOption(1);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                moveActiveOption(-1);
              } else if (event.key === "Enter" && options[activeIndex] && !options[activeIndex].disabled) {
                event.preventDefault();
                choose(options[activeIndex].value);
              }
            }}
            placeholder="جست‌وجوی عنوان، کد یا گروه…"
            autoComplete="off"
            aria-controls="global-select-search-results"
            aria-activedescendant={options[activeIndex] ? `select-search-option-${activeIndex}` : undefined}
          />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="پاک‌کردن جست‌وجو">×</button>}
        </div>
        <div className="select-search-results" role="listbox" id="global-select-search-results">
          {options.length ? options.map((option, index) => (
            <button
              ref={(node) => { resultRefs.current[index] = node; }}
              id={`select-search-option-${index}`}
              type="button"
              role="option"
              aria-selected={target.value === option.value}
              className={`${target.value === option.value ? "selected" : ""} ${activeIndex === index ? "active" : ""}`.trim()}
              disabled={option.disabled}
              key={`${option.value}-${index}`}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(option.value)}
            >
              <span><b>{option.label}</b>{option.group && <small>{option.group}</small>}</span>
              {target.value === option.value && <i aria-hidden="true">✓</i>}
            </button>
          )) : <p>گزینه‌ای با این عبارت پیدا نشد.</p>}
        </div>
        <footer>
          <span>{formatNumber(filtered.total)} گزینه پیدا شد</span>
          {filtered.total > options.length && (
            <small>
              برای نتیجه دقیق‌تر عبارت بیشتری بنویسید؛ {formatNumber(options.length)} گزینه اول نمایش داده شده است.
            </small>
          )}
        </footer>
      </section>
    </div>
  );
}

function roleVisibleViews(roleTitle: string): Set<View> {
  const base: View[] = ["dashboard"];
  if (/مدیر تولید|مدیر کل|ادمین سیستم/.test(roleTitle))
    return new Set([...navItems.map((item) => item.id), "profile"]);
  if (/برنامه.?ریزی/.test(roleTitle))
    return new Set([
      ...base,
      "ppc",
      "plan",
      "work-orders",
      "production-dossier",
      "progress",
      "injection-plan",
      "material-needs",
      "reports",
      "consumption-variance",
      "lot-traceability",
      "profile",
    ]);
  if (/سرپرست تولید|کمک.?سرپرست تولید/.test(roleTitle))
    return new Set([
      ...base,
      "module",
      "plan",
      "work-orders",
      "production-dossier",
      "progress",
      "forms",
      "qc-inspections",
      "nonconformities",
      "bom",
      "master-definitions",
      "material-needs",
      "cleanroom-requests",
      "transfer",
      "reports",
      "monthly-closing",
      "consumption-variance",
      "lot-traceability",
      "performance",
      "profile",
    ]);
  if (roleTitle.includes("تزریق"))
    return new Set([
      ...base,
      "injection-plan",
      "forms",
      "nonconformities",
      "master-definitions",
      "profile",
    ]);
  if (roleTitle.includes("QC"))
    return new Set([
      ...base,
      "qc-inspections",
      "nonconformities",
      "transfer",
      "profile",
    ]);
  if (roleTitle.includes("سرپرست انبارها"))
    return new Set([
      ...base,
      "bom",
      "master-definitions",
      "warehouse",
      "inventory-counts",
      "cleanroom-requests",
      "packaging",
      "sterile-dispatch",
      "transfer",
      "material-needs",
      "consumption-variance",
      "purchase",
      "profile",
    ]);
  if (roleTitle.includes("کلین‌روم"))
    return new Set([
      ...base,
      "injection-plan",
      "warehouse",
      "inventory-counts",
      "cleanroom-requests",
      "transfer",
      "profile",
    ]);
  if (roleTitle.includes("بسته‌بندی"))
    return new Set([
      ...base,
      "module",
      "forms",
      "warehouse",
      "inventory-counts",
      "packaging",
      "transfer",
      "profile",
    ]);
  if (roleTitle.includes("کارمند اداری"))
    return new Set([
      ...base,
      "purchase",
      "finance",
      "payroll",
      "shift-definitions",
      "profile",
    ]);
  return new Set([...base, "profile"]);
}

function userVisibleViews(user: FactoryUser): Set<View> {
  if (isFullAccessUser(user))
    return new Set([...navItems.map((item) => item.id), "profile"]);
  if (user.permissions?.length) {
    const views = new Set(
      user.permissions
        .filter((permission) => Boolean(permission.canView))
        .map((permission) => permission.viewId as View),
    );
    views.add("dashboard");
    views.add("profile");
    return views;
  }
  // Missing permission data must fail closed. Dashboard and profile are the
  // only shell pages that remain available while the session is refreshed.
  return roleVisibleViews("__permission_data_missing__");
}

function WorkspaceSubnav({
  label,
  items,
  active,
  onChange,
}: {
  label: string;
  items: Array<{ id: string; label: string }>;
  active: string;
  onChange: (id: string) => void;
}) {
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current
      ?.querySelector<HTMLElement>("[aria-selected='true']")
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [active]);
  return (
    <div
      ref={tabsRef}
      className="workspace-subnav no-print"
      role="tablist"
      aria-label={label}
    >
      {items.map((item) => (
        <button
          type="button"
          role="tab"
          aria-selected={active === item.id}
          className={active === item.id ? "active" : ""}
          key={item.id}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function PageContext({
  item,
  notice,
}: {
  item?: { label: string; group: NavGroup };
  notice: string;
}) {
  return (
    <>
      <nav className="page-context no-print" aria-label="مسیر فعلی صفحه">
        <span>سامانه BPA</span>
        <i>‹</i>
        <span>{item?.group || "نمای کلی"}</span>
        <i>‹</i>
        <strong>{item?.label || "کارهای من"}</strong>
      </nav>
      {notice && (
        <div
          className="navigation-notice no-print"
          role="status"
          aria-live="polite"
        >
          <span>✓</span>
          {notice}
        </div>
      )}
    </>
  );
}

type IntegerInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "defaultValue" | "onChange" | "min"
> & {
  value?: number | string;
  defaultValue?: number | string;
  min?: number;
  onValueChange?: (value: number) => void;
};
function IntegerInput({
  name,
  value,
  defaultValue,
  min = 0,
  readOnly = false,
  required = false,
  placeholder,
  className,
  onValueChange,
  ...rest
}: IntegerInputProps) {
  const controlled = value !== undefined;
  const [internal, setInternal] = useState(String(defaultValue ?? ""));
  const [focused, setFocused] = useState(false);
  const raw = controlled ? String(value ?? "") : internal;
  const digits = raw
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[^0-9-]/g, "");
  const numeric =
    digits === "" || digits === "-"
      ? 0
      : Math.max(min, Math.trunc(Number(digits) || 0));
  const display = digits === "" ? "" : focused ? digits : numeric.toLocaleString("en-US");
  return (
    <>
      <input
        {...rest}
        className={className}
        type="text"
        inputMode="numeric"
        value={display}
        readOnly={readOnly}
        required={required}
        placeholder={placeholder}
        onFocus={(event) => {
          setFocused(true);
          event.currentTarget.select();
        }}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          const nextDigits = event.target.value
            .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
            .replace(/[^0-9-]/g, "");
          const next =
            nextDigits === "" || nextDigits === "-"
              ? 0
              : Math.max(min, Math.trunc(Number(nextDigits) || 0));
          if (!controlled) setInternal(nextDigits);
          onValueChange?.(next);
        }}
      />
      {name && (
        <input type="hidden" name={name} value={digits === "" ? "" : numeric} />
      )}
    </>
  );
}

function userCan(
  user: FactoryUser,
  viewId: View,
  action: "record" | "edit" | "approve",
) {
  if (isFullAccessUser(user)) return true;
  const permission = user.permissions?.find((row) => row.viewId === viewId);
  // سطح دسترسی باید پیش‌فرضِ بسته داشته باشد؛ نبودن رکورد مجوز به معنی اجازه‌دادن نیست.
  if (!permission) return false;
  return Boolean(
    action === "record"
      ? permission.canRecord
      : action === "edit"
        ? permission.canEdit
        : permission.canApprove,
  );
}

function useMasterDefinitions() {
  const [definitions, setDefinitions] = useState<MasterDefinition[]>([]);
  const refresh = useCallback(async () => {
    const response = await fetch("/api/master-definitions", {
      cache: "no-store",
    });
    if (response.ok)
      setDefinitions(
        ((await response.json()) as { definitions?: MasterDefinition[] })
          .definitions || [],
      );
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const active = useCallback(
    (category: string) =>
      definitions
        .filter((row) => row.category === category && Boolean(row.isActive))
        .sort(
          (a, b) =>
            a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "fa"),
        ),
    [definitions],
  );
  return { definitions, active, refresh };
}

function MasterDefinitionsView({ currentUser }: { currentUser: FactoryUser }) {
  const { openDialog, dialogNode } = useActionDialog();
  const { definitions, refresh } = useMasterDefinitions();
  const [category, setCategory] = useState("machine");
  const [editing, setEditing] = useState<MasterDefinition | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const canCreate = userCan(currentUser, "master-definitions", "record");
  const canEdit = userCan(currentUser, "master-definitions", "edit");
  const categories = [
    ["machine", "دستگاه‌ها"],
    ["mold", "قالب‌ها و قطعات"],
    ["material", "مواد اولیه تزریق"],
    ["color", "رنگ، پیگمنت و مستربچ"],
    ["unit", "واحدهای سنجش"],
    ["department", "واحدهای سازمانی"],
    ["job_title", "سمت‌های پرسنلی"],
    ["product_variant", "گونه‌های محصول"],
    ["marital_status", "وضعیت تأهل"],
    ["scrap_reason", "دلایل ضایعات"],
  ] as const;
  const rows = definitions.filter((row) => row.category === category);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if ((editing && !canEdit) || (!editing && !canCreate)) {
      setError("اجازه ثبت یا ویرایش تعریف پایه برای نقش شما فعال نیست.");
      return;
    }
    // React clears currentTarget after an awaited update; retain the form before saving.
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/master-definitions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          id: editing?.id,
          category,
          code: form.get("code"),
          name: form.get("name"),
          sortOrder: form.get("sortOrder"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ذخیره تعریف انجام نشد.");
      setEditing(null);
      formElement.reset();
      await refresh();
      setMessage("تعریف پایه ذخیره شد و در منوهای کشویی قابل استفاده است.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "ذخیره تعریف انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const toggle = async (row: MasterDefinition) => {
    const response = await fetch("/api/master-definitions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-active",
        id: row.id,
        isActive: !row.isActive,
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "تغییر وضعیت انجام نشد.");
      return;
    }
    await refresh();
  };
  const remove = async (row: MasterDefinition) => {
    const confirmed = await openDialog({
      title: "حذف کامل تعریف پایه",
      description: `تعریف «${row.name}» حذف می‌شود؛ عنوان ذخیره‌شده در سوابق قدیمی تغییر نمی‌کند.`,
      confirmLabel: "حذف کامل",
      tone: "danger",
    });
    if (!confirmed) return;
    const response = await fetch("/api/master-definitions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id: row.id }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "حذف تعریف انجام نشد.");
      return;
    }
    if (editing?.id === row.id) setEditing(null);
    await refresh();
    setMessage("تعریف پایه حذف شد.");
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تعاریف پایه دسته‌بندی‌شده</p>
          <h1>دستگاه، قالب و گزینه‌های منو</h1>
          <p className="muted">
            هر گزینه یک کد یکتا دارد؛ حذف عملیاتی به‌صورت بایگانی انجام می‌شود
            تا سوابق قبلی خراب نشوند.
          </p>
        </div>
      </div>
      <WorkspaceSubnav
        label="دسته تعاریف"
        items={categories.map(([id, label]) => ({ id, label }))}
        active={category}
        onChange={(id) => {
          setCategory(id);
          setEditing(null);
        }}
      />
      <form
        key={editing?.id || `new-${category}`}
        className="panel warehouse-form"
        onSubmit={save}
      >
        <div className="panel-head">
          <div>
            <h3>{editing ? "ویرایش تعریف" : "افزودن تعریف جدید"}</h3>
            <p>{categories.find(([id]) => id === category)?.[1]}</p>
          </div>
          {editing && (
            <button
              type="button"
              className="secondary"
              onClick={() => setEditing(null)}
            >
              انصراف
            </button>
          )}
        </div>
        <div className="fields three">
          <label>
            کد یکتا
            <input
              name="code"
              defaultValue={editing?.code || ""}
              dir="ltr"
              required
            />
          </label>
          <label>
            عنوان فارسی
            <input name="name" defaultValue={editing?.name || ""} required />
          </label>
          <label>
            ترتیب نمایش (عدد کمتر، بالاتر)
            <input
              name="sortOrder"
              type="number"
              min="0"
              defaultValue={editing?.sortOrder || Math.max(0, ...rows.map((row) => row.sortOrder)) + 10}
            />
            <small>۱۰، ۲۰، ۳۰… فاصله‌گذاری عمدی است؛ مثلاً با ۱۵ می‌توانید گزینه‌ای را بین ۱۰ و ۲۰ قرار دهید.</small>
          </label>
        </div>
        {error && <div className="form-error">{error}</div>}
        {message && <div className="profile-success">{message}</div>}
        <div className="form-actions">
          <button className="primary" disabled={saving}>
            {saving ? "در حال ذخیره…" : "ذخیره تعریف"}
          </button>
        </div>
      </form>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>{categories.find(([id]) => id === category)?.[1]}</h3>
            <p>
              فعال‌ها در Dropdown دیده می‌شوند؛ بایگانی سابقه را حفظ می‌کند و
              حذف کامل نیز با ثبت ممیزی در دسترس است.
            </p>
          </div>
          <span className="badge blue">{formatNumber(rows.length)} ردیف</span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>ترتیب</th>
                <th>کد</th>
                <th>عنوان</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatNumber(row.sortOrder)}</td>
                  <td dir="ltr">{row.code}</td>
                  <td>
                    <b>{row.name}</b>
                  </td>
                  <td>
                    <span
                      className={`status ${row.isActive ? "done" : "pending"}`}
                    >
                      {row.isActive ? "فعال" : "بایگانی"}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      {canEdit && <button
                        type="button"
                        className="row-edit"
                        onClick={() => setEditing(row)}
                      >
                        ویرایش
                      </button>}
                      {canEdit && <button
                        type="button"
                        className={row.isActive ? "row-delete" : "secondary"}
                        onClick={() => void toggle(row)}
                      >
                        {row.isActive ? "بایگانی" : "بازگردانی"}
                      </button>}
                      {canEdit && <button
                        type="button"
                        className="row-delete"
                        onClick={() => void remove(row)}
                      >
                        حذف کامل
                      </button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}

const moldOptions = authoritativeInjectionMolds.map(
  ({ code, name }) => [code, name] as const,
);

const injectionMaterials = [
  "پلی‌کربنات PC 121R",
  "ABS 757K",
  "POM Customized",
  "LDPE MG70",
  "PP 340R",
  "PPA HTN51",
  "PEI 2110",
  "PEI 2200",
  "LCP 22H03",
  "TPE",
];
const colorOptions = [
  "بدون رنگ",
  "پیگمنت آبی",
  "پیگمنت قرمز",
  "پیگمنت مشکی",
  "پیگمنت بنفش",
  "پیگمنت سفید",
  "پیگمنت نارنجی",
  "پیگمنت طلایی",
  "مستربچ آبی",
  "مستربچ قرمز",
  "مستربچ مشکی",
  "مستربچ بنفش",
  "مستربچ سفید",
  "مستربچ نارنجی",
  "مستربچ طلایی",
  "مستربچ سبز",
  "مستربچ زرد",
];
const scrapReasonOptions = [
  "پلیسه",
  "جوش ناقص",
  "شکستگی",
  "آلودگی ظاهری",
  "عدم انطباق ابعادی",
  "تغییر رنگ",
  "نشتی",
  "سایر",
];

function partsForModule(
  moduleName: string,
  productName: string,
  bomParts: string[] = [],
) {
  const source = modulesForProduct(productName).find(
    (module) => module.label === moduleName,
  );
  const parts = source?.parts.length ? source.parts : bomParts.filter(Boolean);
  return Array.from(new Set([...parts, "سایر"]));
}

function normalizeModuleText(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\s+/g, " ")
    .trim();
}

function moduleOrdinal(value: string) {
  return /ماژول\s*([0-9]+)/.exec(normalizeModuleText(value))?.[1] || "";
}

function belongsToModule(section: string, moduleName: string) {
  const normalizedSection = normalizeModuleText(section);
  const normalizedModule = normalizeModuleText(moduleName);
  const index = moduleOrdinal(moduleName);
  if (!index)
    return (
      normalizedSection === normalizedModule ||
      normalizedSection.includes(normalizedModule)
    );
  return (
    new RegExp(`(^|\\D)ماژول\\s*${index}(?![0-9])`).test(normalizedSection) ||
    normalizedSection === normalizedModule
  );
}

function catalogProductForPlan(
  products: CatalogProduct[],
  productName: string,
) {
  const exact = products.find(
    (product) => product.name.trim() === productName.trim(),
  );
  if (exact) return exact;
  const normalized = productName
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .toUpperCase();
  const size = ["5", "10", "12"].find((value) =>
    new RegExp(`(^|\\D)${value}(\\D|$)`).test(normalized),
  );
  if (!size) return undefined;
  const variant = /اپتیک|OPTICAL/.test(normalized)
    ? "BPO"
    : /دوقلو|DUAL|\dD\b/.test(normalized)
      ? "BPD"
      : /سینگل|SINGLE|\dS\b/.test(normalized)
        ? "BPS"
        : "";
  return (
    products.find(
      (product) => product.code === (variant ? `${variant}-${size}` : ""),
    ) || products.find((product) => product.code.endsWith(`-${size}`))
  );
}
type PerformanceStandard = {
  moduleName: string;
  minPerHour: number;
  maxPerHour: number;
};
const performanceStandards: PerformanceStandard[] = [
  { moduleName: "QC قفل", minPerHour: 81, maxPerHour: 91 },
  { moduleName: "پرچ بغل", minPerHour: 120, maxPerHour: 130 },
  { moduleName: "پرس کلیپس", minPerHour: 250, maxPerHour: 275 },
  { moduleName: "مونتاژ کلیپس", minPerHour: 106, maxPerHour: 116 },
  { moduleName: "چک قفل و پرس لوله", minPerHour: 95, maxPerHour: 105 },
  { moduleName: "مغزی کانولا", minPerHour: 120, maxPerHour: 175 },
  { moduleName: "مونتاژ شیر کانولا", minPerHour: 120, maxPerHour: 175 },
  { moduleName: "پرس لوله و قفل", minPerHour: 95, maxPerHour: 105 },
  { moduleName: "مونتاژ فک فلزی", minPerHour: 40, maxPerHour: 45 },
  { moduleName: "هولدر اسلایدر", minPerHour: 75, maxPerHour: 85 },
  { moduleName: "ماندرن ۲", minPerHour: 42, maxPerHour: 55 },
  { moduleName: "QC پوشر", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "QC نهایی", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "ربات پوشر", minPerHour: 64, maxPerHour: 68 },
  { moduleName: "QC سوزن", minPerHour: 56, maxPerHour: 62 },
  { moduleName: "مونتاژ ناخنی", minPerHour: 105, maxPerHour: 115 },
  { moduleName: "ماندرن ۱", minPerHour: 68, maxPerHour: 81 },
  { moduleName: "بسته‌بندی تروکار ۱۰ دوقلو", minPerHour: 70, maxPerHour: 85 },
  { moduleName: "ماژول ۲ ماندرن", minPerHour: 68, maxPerHour: 81 },
];

const qcChecklist = {
  incoming: [
    ["visual", "ظاهر و سلامت بسته‌بندی", "عدم پارگی، آلودگی یا صدمه ظاهری"],
    [
      "identity",
      "مشخصات کالا و Lot",
      "تطابق نام، کد، Lot و تعداد با مدارک ورودی",
    ],
    [
      "quantity",
      "تعداد / وزن دریافتی",
      "مطابق مقدار اعلام‌شده و واحد اندازه‌گیری",
    ],
    ["test", "آزمون یا ابزار کنترلی", "طبق پروتکل مورد تأیید QC"],
  ],
  "in-process": [
    [
      "ultrasonic",
      "پرس التراسونیک ۴تکه و ناخنی",
      "جوش صحیح، بدون له‌شدگی قطعات یا سیلیکون و بدون فرورفتگی ناخواسته",
    ],
    [
      "cannula",
      "کانولا و قفل کانولا",
      "مونتاژ صحیح، سلامت ظاهری و عملکرد صحیح",
    ],
    [
      "valve",
      "ولو / اجزای سیلیکونی",
      "قرارگیری صحیح، نبود آسیب و عملکرد قابل قبول",
    ],
    ["appearance", "کنترل ظاهری قطعه", "بدون پلیسه، آلودگی، ترک یا تغییر شکل"],
  ],
  final: [
    [
      "secondary-pack",
      "بسته‌بندی ثانویه",
      "چیدمان صحیح ۶ عدد تایوک در جعبه و سلامت جعبه",
    ],
    ["box-label", "برچسب کف جعبه", "نصب صحیح و خوانا بودن اطلاعات چاپ‌شده"],
    ["box-weight", "وزن جعبه تکمیل‌شده سایز ۱۰", "۸۴۰ ± ۲۰ گرم"],
    [
      "master-carton",
      "کارتن مادر",
      "سالم، تمیز و دارای برچسب و برچسب تعیین سایز صحیح",
    ],
    ["carton-count", "تعداد جعبه در کارتن مادر", "۱۲ عدد جعبه"],
  ],
} as const;

const formatNumber = (value: number) =>
  new Intl.NumberFormat("fa-IR").format(value || 0);
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

async function uploadPrivateAttachment(
  file: File,
  kind: "chat" | "purchase",
  conversationId = "",
) {
  if (file.size > MAX_ATTACHMENT_BYTES)
    throw new Error("حجم پیوست حداکثر ۵۰ مگابایت است.");
  const params = new URLSearchParams({ kind });
  if (conversationId) params.set("conversationId", conversationId);
  const response = await fetch(`/api/files?${params.toString()}`, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
    },
    body: file,
  });
  const data = (await response.json()) as {
    attachment?: { name: string; type: string; data: string };
    error?: string;
  };
  if (!response.ok || !data.attachment)
    throw new Error(data.error || "بارگذاری فایل انجام نشد.");
  return data.attachment;
}

async function deliverSignedSmsRelay(relayRequest?: SmsRelayRequest | null) {
  if (!relayRequest) return false;
  const response = await fetch(relayRequest.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-BPA-Timestamp": relayRequest.timestamp,
      "X-BPA-Signature": relayRequest.signature,
    },
    body: relayRequest.body,
  });
  const responseText = await response.text();
  if (response.status === 429)
    throw new Error(
      "محدودیت موقت IPPanel فعال شده است؛ ۶۰ ثانیه صبر کنید و فقط یک‌بار دوباره بزنید.",
    );
  if (!response.ok) {
    let detail = responseText.slice(0, 700);
    try {
      const relayError = JSON.parse(responseText) as {
        detail?: string | Record<string, unknown>;
        error?: string;
      };
      const provider =
        typeof relayError.detail === "string"
          ? (JSON.parse(relayError.detail) as {
              meta?: { message?: string; errors?: Record<string, unknown> };
            })
          : (relayError.detail as {
              meta?: { message?: string; errors?: Record<string, unknown> };
            });
      const message =
        provider?.meta?.message ||
        relayError.error ||
        "خطای نامشخص سرویس پیامک";
      const fields = Object.keys(provider?.meta?.errors || {});
      detail = fields.length
        ? `${message} — فیلدهای لازم: ${fields.join("، ")}`
        : message;
    } catch {
      /* متن خام پاسخ رله پایین‌تر نمایش داده می‌شود. */
    }
    throw new Error(
      `ارسال از رله ایران انجام نشد (${response.status}): ${detail}`,
    );
  }
  return true;
}

function UserAvatar({
  name,
  avatarKey,
  large = false,
}: {
  name: string;
  avatarKey?: string;
  large?: boolean;
}) {
  return (
    <span className={`user-avatar ${large ? "large" : ""}`}>
      {avatarKey ? (
        <img
          src={`/api/files?key=${encodeURIComponent(avatarKey)}`}
          alt={`عکس ${name}`}
        />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  );
}

const workflowTabs: {
  id: WorkflowRecord["formType"];
  label: string;
  step: string;
}[] = [
  { id: "production", label: "ثبت تولید روزانه", step: "۱" },
  { id: "injection", label: "تزریق", step: "۲" },
];

function allowedWorkflowTypes(roleTitle: string): WorkflowRecord["formType"][] {
  if (roleTitle.includes("تزریق")) return ["injection"];
  // QC فقط از فرم تخصصی «فرم‌ها و بازرسی QC» ثبت می‌شود؛ فرم عمومی
  // روزانه، محصول/ماژول/قطعه را دقیق تشخیص نمی‌داد.
  if (roleTitle.includes("QC")) return [];
  if (/سرپرست تولید|کمک.سرپرست تولید|بسته.بندی/.test(roleTitle))
    return ["production"];
  return [];
}

const persianDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Tehran",
});
const jalaliMonths = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];
const jalaliWeekdays = ["ش", "ی", "د", "س", "چ", "پ", "ج"];
const jalaliDateCache = new Map<string, number>();

function jalaliParts(date: Date) {
  const parts = persianDateFormatter.formatToParts(date);
  const numberPart = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value || 0);
  return {
    year: numberPart("year"),
    month: numberPart("month"),
    day: numberPart("day"),
  };
}

function toJalaliString(date: Date) {
  const parts = jalaliParts(date);
  return `${parts.year}/${String(parts.month).padStart(2, "0")}/${String(parts.day).padStart(2, "0")}`;
}

function normalizeJalaliDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}/.test(value) && Number(value.slice(0, 4)) > 1500) {
    return toJalaliString(
      new Date(value.length === 10 ? `${value}T00:00:00Z` : value),
    );
  }
  return value.replaceAll("-", "/");
}

function formatJalaliDateTime(value: string) {
  if (!value) return "—";
  const source =
    /^\d{4}-\d{2}-\d{2}(?:\s|T)/.test(value) &&
    !/[zZ]|[+-]\d\d:?\d\d$/.test(value)
      ? `${value.replace(" ", "T")}Z`
      : value;
  const date = new Date(source);
  if (Number.isNaN(date.getTime())) return normalizeJalaliDate(value);
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Tehran",
  }).format(date);
}

function jalaliMonthHasEnded(planMonth: string) {
  const [monthName = "", rawYear = ""] = planMonth.trim().split(/\s+/);
  const month = jalaliMonths.indexOf(monthName) + 1;
  const year = Number(
    rawYear.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))),
  );
  if (!month || !year) return false;
  const today = jalaliParts(new Date());
  if (today.year !== year) return today.year > year;
  if (today.month !== month) return today.month > month;
  return today.day >= (month <= 6 ? 31 : month <= 11 ? 30 : 29);
}

function findGregorianDate(year: number, month: number, day: number) {
  const key = `${year}/${month}/${day}`;
  const cached = jalaliDateCache.get(key);
  if (cached) return new Date(cached);
  const start = Date.UTC(year + 621, 2, 1);
  for (let offset = 0; offset < 430; offset += 1) {
    const candidate = new Date(start + offset * 86_400_000);
    const parts = jalaliParts(candidate);
    if (parts.year === year && parts.month === month && parts.day === day) {
      jalaliDateCache.set(key, candidate.getTime());
      return candidate;
    }
  }
  return null;
}

function jalaliDateRange(startValue: string, endValue: string) {
  const [startYear, startMonth, startDay] = startValue.split("/").map(Number);
  const [endYear, endMonth, endDay] = endValue.split("/").map(Number);
  const start = findGregorianDate(startYear, startMonth, startDay);
  const end = findGregorianDate(endYear, endMonth, endDay);
  if (!start || !end || end.getTime() < start.getTime()) return [];
  const values: string[] = [];
  for (let stamp = start.getTime(); stamp <= end.getTime() && values.length <= 366; stamp += 86_400_000) {
    values.push(toJalaliString(new Date(stamp)));
  }
  return values.length <= 366 ? values : [];
}

function JalaliDatePicker({
  label,
  name = "",
  defaultValue = "",
  value: controlledValue,
  onChange,
}: {
  label: string;
  name?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const normalizedDefault = normalizeJalaliDate(
    controlledValue ?? defaultValue,
  );
  const initial = normalizedDefault.split("/").map(Number);
  const todayValue = toJalaliString(new Date());
  const [internalValue, setInternalValue] = useState(
    normalizedDefault || todayValue,
  );
  const value = controlledValue ?? internalValue;
  const setValue = (nextValue: string) => {
    setInternalValue(nextValue);
    onChange?.(nextValue);
  };
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(
    initial[0] || Number(todayValue.slice(0, 4)),
  );
  const [viewMonth, setViewMonth] = useState(
    initial[1] || Number(todayValue.slice(5, 7)),
  );
  const daysInMonth =
    viewMonth <= 6
      ? 31
      : viewMonth <= 11
        ? 30
        : findGregorianDate(viewYear, 12, 30)
          ? 30
          : 29;
  const firstDate = findGregorianDate(viewYear, viewMonth, 1);
  const startOffset = firstDate ? (firstDate.getUTCDay() + 1) % 7 : 0;

  const changeMonth = (amount: number) => {
    let nextMonth = viewMonth + amount;
    let nextYear = viewYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    }
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setViewMonth(nextMonth);
    setViewYear(nextYear);
  };

  const selectDate = (day: number) => {
    setValue(
      `${viewYear}/${String(viewMonth).padStart(2, "0")}/${String(day).padStart(2, "0")}`,
    );
    setOpen(false);
  };

  const goToday = () => {
    const [year, month] = todayValue.split("/").map(Number);
    setViewYear(year);
    setViewMonth(month);
    setValue(todayValue);
    setOpen(false);
  };

  return (
    <label className="jalali-field">
      <span>{label}</span>
      <div className="jalali-picker">
        <input
          name={name}
          value={value}
          readOnly
          onClick={() => setOpen(!open)}
          aria-label={`${label} شمسی`}
        />
        <button
          type="button"
          className="calendar-trigger"
          onClick={() => setOpen(!open)}
        >
          ▦
        </button>
        {open && (
          <div className="calendar-popover">
            <div className="calendar-head">
              <button type="button" onClick={() => changeMonth(1)}>
                ‹
              </button>
              <b>
                {jalaliMonths[viewMonth - 1]}{" "}
                {viewYear.toLocaleString("fa-IR", { useGrouping: false })}
              </b>
              <button type="button" onClick={() => changeMonth(-1)}>
                ›
              </button>
            </div>
            <div className="calendar-week">
              {jalaliWeekdays.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="calendar-days">
              {Array.from({ length: startOffset }).map((_, index) => (
                <i key={`blank-${index}`} />
              ))}
              {Array.from({ length: daysInMonth }, (_, index) => index + 1).map(
                (day) => {
                  const dateValue = `${viewYear}/${String(viewMonth).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
                  return (
                    <button
                      type="button"
                      className={
                        dateValue === value
                          ? "selected"
                          : dateValue === todayValue
                            ? "today"
                            : ""
                      }
                      key={day}
                      onClick={() => selectDate(day)}
                    >
                      {formatNumber(day)}
                    </button>
                  );
                },
              )}
            </div>
            <button type="button" className="calendar-today" onClick={goToday}>
              امروز · {todayValue}
            </button>
          </div>
        )}
      </div>
    </label>
  );
}

function PayrollPeriodPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [yearValue, monthValue] = (
    value || toJalaliString(new Date()).slice(0, 7)
  ).split("/");
  const currentYear = Number(toJalaliString(new Date()).slice(0, 4));
  const years = Array.from(
    { length: 7 },
    (_, index) => currentYear - 3 + index,
  );
  const months = [
    "فروردین",
    "اردیبهشت",
    "خرداد",
    "تیر",
    "مرداد",
    "شهریور",
    "مهر",
    "آبان",
    "آذر",
    "دی",
    "بهمن",
    "اسفند",
  ];
  const update = (year: string, month: string) =>
    onChange(`${year}/${String(month).padStart(2, "0")}`);
  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h3>انتخاب دوره حقوق</h3>
          <p>سال و ماه دوره را از فهرست انتخاب کنید.</p>
        </div>
      </div>
      <div className="fields two">
        <label>
          سال
          <select
            value={yearValue}
            onChange={(event) => update(event.target.value, monthValue)}
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year.toLocaleString("fa-IR", { useGrouping: false })}
              </option>
            ))}
          </select>
        </label>
        <label>
          ماه
          <select
            value={Number(monthValue)}
            onChange={(event) => update(yearValue, event.target.value)}
          >
            {months.map((month, index) => (
              <option value={index + 1} key={month}>
                {month}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

function JalaliMonthPicker({ name = "planMonth" }: { name?: string }) {
  const current = jalaliParts(new Date());
  const [year, setYear] = useState(current.year);
  const [month, setMonth] = useState(current.month);
  const years = Array.from(
    { length: 8 },
    (_, index) => current.year - 2 + index,
  );
  return (
    <label>
      <span>ماه و سال برنامه</span>
      <div className="inline-inputs month-year-picker">
        <label>
          <span>ماه</span>
          <select
            value={month}
            onChange={(event) => setMonth(Number(event.target.value))}
            aria-label="ماه برنامه"
          >
            {jalaliMonths.map((label, index) => (
              <option value={index + 1} key={label}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>سال</span>
          <select
            value={year}
            onChange={(event) => setYear(Number(event.target.value))}
            aria-label="سال برنامه"
          >
            {years.map((value) => (
              <option value={value} key={value}>
                {value.toLocaleString("fa-IR", { useGrouping: false })}
              </option>
            ))}
          </select>
        </label>
      </div>
      <input
        type="hidden"
        name={name}
        value={`${jalaliMonths[month - 1]} ${year.toLocaleString("fa-IR", { useGrouping: false })}`}
      />
    </label>
  );
}

export function Login({
  onLogin,
}: {
  onLogin: (identity: string, pin: string) => Promise<string | null>;
}) {
  const [identity, setIdentity] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryIdentity, setRecoveryIdentity] = useState("");
  const [recoveryContact, setRecoveryContact] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryNewPin, setRecoveryNewPin] = useState("");
  const [recoveryConfirmPin, setRecoveryConfirmPin] = useState("");
  const [recoveryStep, setRecoveryStep] = useState<"request" | "reset">(
    "request",
  );
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!identity.trim()) return;
    setSubmitting(true);
    setError("");
    const loginError = await onLogin(identity, pin);
    if (loginError) setError(loginError);
    setSubmitting(false);
  };
  const requestRecovery = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setRecoveryMessage("");
    try {
      const response = await fetch("/api/auth/pin-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request",
          identity: recoveryIdentity,
          contact: recoveryContact,
        }),
      });
      const data = (await response.json()) as {
        message?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ارسال کد انجام نشد.");
      setRecoveryStep("reset");
      setRecoveryMessage(data.message || "کد بازیابی ارسال شد.");
    } catch (recoveryError) {
      setRecoveryMessage(
        recoveryError instanceof Error
          ? recoveryError.message
          : "ارتباط با سامانه برقرار نشد.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-page" dir="rtl">
      <section className="login-brand">
        <div className="brand-mark brand-mark-large">
          <img src="/persian-arsa-logo.png" alt="لوگوی پرشین ارسا" />
        </div>
        <div>
          <p className="eyebrow light">سامانه یکپارچه کارخانه</p>
          <h1>BPA ERP</h1>
          <p className="brand-copy">
            تولید، کنترل کیفیت، انبار و گزارش مدیریت؛ همه در یک مسیر متصل.
          </p>
        </div>
        <div className="login-flow">
          <div>
            <b>۱</b>
            <span>برنامه ماهانه</span>
          </div>
          <i />
          <div>
            <b>۲</b>
            <span>تولید روزانه</span>
          </div>
          <i />
          <div>
            <b>۳</b>
            <span>گزارش مدیریت</span>
          </div>
        </div>
      </section>

      <section className="login-panel">
        <div
          className="app-version login-version"
          dir="ltr"
          title="نسخه نرم‌افزار BPA ERP"
        >
          v{APP_VERSION}
        </div>
        <div className="demo-pill">
          <span /> ورود امن کارکنان BPA
        </div>
        <div className="login-card">
          <div className="mobile-brand">
            <div className="brand-mark">
              <img src="/persian-arsa-logo.png" alt="لوگوی پرشین ارسا" />
            </div>
            <b>BPA ERP</b>
          </div>
          <p className="eyebrow">ورود به سامانه</p>
          <h2>خوش آمدید</h2>
          <p className="muted">
            نام کاربری و رمز ورود شخصی خود را وارد کنید؛ دسترسی‌ها متناسب با نقش شما
            اعمال می‌شود.
          </p>
          <form onSubmit={submit}>
            <label>
              نام کاربری یا ایمیل
              <input
                value={identity}
                onChange={(event) => setIdentity(event.target.value)}
                autoComplete="username"
                placeholder="مثلاً milad.zamani"
                required
              />
            </label>
            <label>
              رمز ورود
              <input
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                minLength={6}
                maxLength={12}
                required
              />
            </label>
            {error && <div className="form-error">{error}</div>}
            <button
              className="primary login-button"
              type="submit"
              disabled={!identity.trim() || pin.length < 6 || submitting}
            >
              {submitting ? (
                "در حال ورود…"
              ) : (
                <>
                  ورود به سامانه <span>←</span>
                </>
              )}
            </button>
          </form>
          <button
            type="button"
            className="wide-link"
            onClick={() => {
              setRecoveryOpen((open) => !open);
              setRecoveryStep("request");
              setRecoveryMessage("");
            }}
          >
            رمز ورود را فراموش کرده‌ام
          </button>
          {!recoveryOpen && recoveryMessage && (
            <div className="profile-success">{recoveryMessage}</div>
          )}
          {recoveryOpen &&
            (recoveryStep === "request" ? (
              <form className="login-recovery" onSubmit={requestRecovery}>
                <p>
                  نام کاربری و شماره موبایل ثبت‌شده را وارد کنید تا کد بازیابی
                  برای همان شماره پیامک شود.
                </p>
                <label>
                  نام کاربری یا ایمیل
                  <input
                    value={recoveryIdentity}
                    onChange={(event) =>
                      setRecoveryIdentity(event.target.value)
                    }
                    required
                  />
                </label>
                <label>
                  شماره موبایل ثبت‌شده
                  <input
                    type="tel"
                    dir="ltr"
                    value={recoveryContact}
                    onChange={(event) => setRecoveryContact(event.target.value)}
                    placeholder="0912xxxxxxx"
                    required
                  />
                </label>
                <button
                  className="secondary"
                  type="submit"
                  disabled={
                    submitting ||
                    !recoveryIdentity.trim() ||
                    !recoveryContact.trim()
                  }
                >
                  {submitting ? "در حال ارسال…" : "ارسال کد پیامکی"}
                </button>
                {recoveryMessage && (
                  <div className="profile-success">{recoveryMessage}</div>
                )}
              </form>
            ) : (
              <form
                className="login-recovery"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (recoveryNewPin !== recoveryConfirmPin) {
                    setRecoveryMessage("تکرار رمز ورود یکسان نیست.");
                    return;
                  }
                  setSubmitting(true);
                  try {
                    const response = await fetch("/api/auth/pin-recovery", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "reset",
                        identity: recoveryIdentity,
                        code: recoveryCode,
                        newPin: recoveryNewPin,
                      }),
                    });
                    const data = (await response.json()) as {
                      error?: string;
                      message?: string;
                    };
                    if (!response.ok)
                      throw new Error(data.error || "بازنشانی انجام نشد.");
                    setRecoveryMessage(
                      data.message ||
                        "رمز با موفقیت تغییر کرد؛ اکنون با رمز جدید وارد شوید.",
                    );
                    setRecoveryOpen(false);
                    setRecoveryStep("request");
                    setPin("");
                  } catch (resetError) {
                    setRecoveryMessage(
                      resetError instanceof Error
                        ? resetError.message
                        : "بازنشانی انجام نشد.",
                    );
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                <p>
                  کد پیامک‌شده و رمز ورود جدید را وارد کنید. کد فقط ۵ دقیقه اعتبار
                  دارد.
                </p>
                <label>
                  کد پیامکی
                  <input
                    value={recoveryCode}
                    onChange={(event) => setRecoveryCode(event.target.value)}
                    inputMode="numeric"
                    maxLength={6}
                    required
                  />
                </label>
                <label>
                  رمز ورود جدید
                  <input
                    value={recoveryNewPin}
                    onChange={(event) => setRecoveryNewPin(event.target.value)}
                    type="password"
                    inputMode="numeric"
                    minLength={6}
                    required
                  />
                </label>
                <label>
                  تکرار رمز ورود جدید
                  <input
                    value={recoveryConfirmPin}
                    onChange={(event) =>
                      setRecoveryConfirmPin(event.target.value)
                    }
                    type="password"
                    inputMode="numeric"
                    minLength={6}
                    required
                  />
                </label>
                <button
                  className="secondary"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? "در حال ثبت…" : "ثبت رمز ورود جدید"}
                </button>
                <button
                  type="button"
                  className="wide-link"
                  onClick={() => setRecoveryStep("request")}
                >
                  ارسال دوباره کد
                </button>
                {recoveryMessage && (
                  <div className="profile-success">{recoveryMessage}</div>
                )}
              </form>
            ))}
          <p className="demo-note">
            پس از پنج تلاش ناموفق، ورود برای ۱۵ دقیقه موقتاً قفل می‌شود.
          </p>
        </div>
      </section>
    </main>
  );
}

function Dashboard({
  setView,
  records,
  plans,
  inventoryItems,
  transfers,
  loading,
  canRecordModule,
  canReviewPerformance,
}: {
  setView: (view: View) => void;
  records: ModuleRecord[];
  plans: ProductionPlanRecord[];
  inventoryItems: InventoryItem[];
  transfers: WarehouseTransfer[];
  loading: boolean;
  canRecordModule: boolean;
  canReviewPerformance: boolean;
}) {
  const today = toJalaliString(new Date());
  const totals = records.reduce(
    (sum, record) => ({
      total: sum.total + record.totalCount,
      healthy: sum.healthy + record.healthyCount,
      repairRequired: sum.repairRequired + record.repairPendingCount,
      repairedCorrected: sum.repairedCorrected + record.repairedCount,
      previousReturns: sum.previousReturns + record.returnedCount,
      minutes: sum.minutes + record.actualMinutes,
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
  const repairRate = totals.total
    ? Math.round((totals.repairRequired / totals.total) * 1000) / 10
    : 0;
  const activePlans = plans.filter((plan) => plan.status === "active");
  const todayPlans = activePlans.filter(
    (plan) => plan.startDate <= today && plan.dueDate >= today,
  );
  const visiblePlans = todayPlans.length ? todayPlans : activePlans.slice(0, 4);
  const lowStock = inventoryItems.filter(
    (item) =>
      Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty),
  );
  const pendingPerformance = records.filter(
    (record) => record.performanceState === "pending_supervisor",
  );
  const pendingTransfers = transfers.filter(
    (transfer) => transfer.status !== "received",
  );
  const todayRecords = records.filter((record) => record.workDate === today);
  const latestPlan = activePlans[0] || plans[0];
  const latestBatchCode =
    latestPlan?.planBatchCode || latestPlan?.planCode || "";
  const latestPlanRows = latestPlan
    ? plans.filter(
        (plan) => (plan.planBatchCode || plan.planCode) === latestBatchCode,
      )
    : [];
  const latestBatchTarget = latestPlanRows.reduce(
    (sum, plan) => sum + Number(plan.targetCount),
    0,
  );
  const roleTasks: Array<{
    label: string;
    detail: string;
    view: View;
    tone: string;
  }> = [];
  if (canRecordModule)
    roleTasks.push({
      label: "ثبت آمار ماژول امروز",
      detail: `${formatNumber(todayRecords.length)} ثبت امروز`,
      view: "module",
      tone: "blue",
    });
  if (canReviewPerformance)
    roleTasks.push({
      label: "تأیید عملکرد پرسنل",
      detail: `${formatNumber(pendingPerformance.length)} مورد منتظر بررسی`,
      view: "performance",
      tone: pendingPerformance.length ? "amber" : "green",
    });
  if (pendingTransfers.length)
    roleTasks.push({
      label: "پیگیری حواله‌های انبار",
      detail: `${formatNumber(pendingTransfers.length)} حواله باز`,
      view: "transfer",
      tone: "amber",
    });
  if (lowStock.length)
    roleTasks.push({
      label: "رسیدگی به کسری موجودی",
      detail: `${formatNumber(lowStock.length)} هشدار`,
      view: "warehouse",
      tone: "red",
    });
  if (!roleTasks.length)
    roleTasks.push({
      label: "مشاهده گزارش‌های مدیریتی",
      detail: "اقدام فوری ثبت نشده است",
      view: "reports",
      tone: "green",
    });
  return (
    <>
      <section className="welcome-row">
        <div>
          <p className="eyebrow">نمای کلی امروز</p>
          <h1>تابلوی تولید کارخانه</h1>
          <p className="muted">
            پیگیری برنامه تیر، ماژول‌های تولید و وضعیت کنترل کیفیت
          </p>
        </div>
        <button
          className="primary"
          onClick={() => setView(canRecordModule ? "module" : "reports")}
        >
          <span>{canRecordModule ? "＋" : "↗"}</span>{" "}
          {canRecordModule ? "ثبت آمار امروز" : "مشاهده گزارش‌ها"}
        </button>
      </section>

      <section className="notice">
        <div className="pulse" />
        <b>تابلوی امروز کارخانه</b>
        <span>
          {loading
            ? "در حال دریافت اطلاعات…"
            : `${formatNumber(todayRecords.length)} ثبت امروز · ${formatNumber(visiblePlans.length)} برنامه در جریان · بدون داده آزمایشی`}
        </span>
      </section>

      <section
        className="panel role-workbench"
        aria-labelledby="my-tasks-title"
      >
        <div className="panel-head">
          <div>
            <p className="eyebrow">کارپوشه نقش شما</p>
            <h2 id="my-tasks-title">کارهای من</h2>
          </div>
          <span className="badge blue">
            {formatNumber(roleTasks.length)} مسیر
          </span>
        </div>
        <div className="role-task-grid">
          {roleTasks.slice(0, 4).map((task) => (
            <button
              type="button"
              key={`${task.view}-${task.label}`}
              onClick={() => setView(task.view)}
            >
              <span className={`badge ${task.tone}`}>{task.detail}</span>
              <b>{task.label}</b>
              <i aria-hidden="true">←</i>
            </button>
          ))}
        </div>
      </section>

      <section className="kpi-grid">
        <article className="kpi-card accent-card">
          <div className="kpi-top">
            <span>آخرین برنامه ماهانه</span>
            <b className={`badge ${latestPlan ? "green" : "neutral"}`}>
              {latestPlan
                ? `${formatNumber(latestPlanRows.length)} محصول`
                : "بدون برنامه"}
            </b>
          </div>
          <strong>{latestPlan ? formatNumber(latestBatchTarget) : "—"}</strong>
          <div className="progress">
            <i style={{ width: latestPlan ? "8%" : "0%" }} />
          </div>
          <small>
            {latestPlan
              ? `${latestPlanRows.map((plan) => plan.productName).join("، ")} · ${latestPlan.planMonth}`
              : "از بخش برنامه تولید، اولین برنامه را ثبت کنید."}
          </small>
        </article>
        <article className="kpi-card">
          <div className="kpi-top">
            <span>تولید سالم ثبت‌شده</span>
            <b className="badge blue">داده واقعی</b>
          </div>
          <strong>{formatNumber(totals.healthy)}</strong>
          <small>از {formatNumber(totals.total)} عدد تولید ناخالص</small>
        </article>
        <article className="kpi-card">
          <div className="kpi-top">
            <span>نفر–محصول ثبت‌شده</span>
            <b className="badge neutral">
              {formatNumber(
                new Set(records.map((item) => item.operatorName)).size,
              )}{" "}
              اپراتور
            </b>
          </div>
          <strong>
            {(totals.minutes / 60).toLocaleString("fa-IR", {
              maximumFractionDigits: 1,
            })}
          </strong>
          <small>ساعت کارکرد واقعی ثبت‌شده</small>
        </article>
        <article className="kpi-card">
          <div className="kpi-top">
            <span>نرخ تعمیری ثبت‌شده</span>
            <b className="badge amber">محاسبه خودکار</b>
          </div>
          <strong>{repairRate.toLocaleString("fa-IR")}٪</strong>
          <small>
            {formatNumber(totals.repairRequired)} تعمیری · {formatNumber(totals.repairedCorrected)} اصلاح‌شده
          </small>
        </article>
      </section>

      <section className="factory-board">
        <article className="panel board-card plan-board">
          <div className="panel-head">
            <div>
              <p className="eyebrow">۱. کار امروز</p>
              <h3>برنامه‌های در جریان</h3>
            </div>
            <span className="badge blue">
              {formatNumber(visiblePlans.length)} برنامه
            </span>
          </div>
          {visiblePlans.length ? (
            <ul className="board-list">
              {visiblePlans.slice(0, 3).map((plan) => (
                <li key={plan.id}>
                  <span>▦</span>
                  <div>
                    <b>{plan.productName}</b>
                    <small>
                      {plan.planCode} · هدف {formatNumber(plan.targetCount)} ·
                      تا {normalizeJalaliDate(plan.dueDate)}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="board-empty">
              برای امروز برنامهٔ فعالی ثبت نشده است.
            </p>
          )}
          <button className="wide-link" onClick={() => setView("plan")}>
            برنامه تولید را باز کن ←
          </button>
        </article>
        <article
          className={`panel board-card ${lowStock.length ? "alert-board" : "safe-board"}`}
        >
          <div className="panel-head">
            <div>
              <p className="eyebrow">۲. تامین و انبار</p>
              <h3>هشدار موجودی</h3>
            </div>
            <span className={`badge ${lowStock.length ? "red" : "green"}`}>
              {lowStock.length
                ? `${formatNumber(lowStock.length)} هشدار`
                : "کافی"}
            </span>
          </div>
          {lowStock.length ? (
            <ul className="board-list">
              {lowStock.slice(0, 3).map((item) => (
                <li key={item.id}>
                  <span>!</span>
                  <div>
                    <b>{item.itemName}</b>
                    <small>
                      {formatNumber(item.currentQty)} از حداقل{" "}
                      {formatNumber(item.minQty)} {item.unit} ·{" "}
                      {item.lotNumber || "بدون Lot"}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="board-empty">هیچ قلمی در حداقل موجودی نیست.</p>
          )}
          <button className="wide-link" onClick={() => setView("warehouse")}>
            موجودی و هشدارها ←
          </button>
        </article>
        <article
          className={`panel board-card ${pendingPerformance.length || pendingTransfers.length ? "attention-board" : "safe-board"}`}
        >
          <div className="panel-head">
            <div>
              <p className="eyebrow">۳. اقدام سرپرست</p>
              <h3>موارد منتظر تأیید</h3>
            </div>
            <span
              className={`badge ${pendingPerformance.length || pendingTransfers.length ? "amber" : "green"}`}
            >
              {formatNumber(
                pendingPerformance.length + pendingTransfers.length,
              )}{" "}
              مورد
            </span>
          </div>
          <ul className="board-list">
            <li>
              <span>◷</span>
              <div>
                <b>عملکرد پرسنل</b>
                <small>
                  {pendingPerformance.length
                    ? `${formatNumber(pendingPerformance.length)} فرم منتظر تأیید سرپرست`
                    : "فرم تأییدنشده‌ای وجود ندارد"}
                </small>
              </div>
            </li>
            <li>
              <span>⇄</span>
              <div>
                <b>حواله‌های انبار</b>
                <small>
                  {pendingTransfers.length
                    ? `${formatNumber(pendingTransfers.length)} حواله منتظر ارسال یا دریافت`
                    : "حواله بازی وجود ندارد"}
                </small>
              </div>
            </li>
          </ul>
          <button
            className="wide-link"
            onClick={() =>
              setView(canReviewPerformance ? "performance" : "transfer")
            }
          >
            {canReviewPerformance
              ? "کارپوشه تأیید عملکرد ←"
              : "مشاهده حواله‌ها ←"}
          </button>
        </article>
      </section>

      <section className="dashboard-grid">
        <article className="panel activity-panel">
          <div className="panel-head">
            <div>
              <h3>آخرین ثبت‌های امروز</h3>
              <p>ماژول‌های ثبت‌شده در تاریخ {today}</p>
            </div>
            <span className="live">
              <i /> زنده
            </span>
          </div>
          <ul className="activity-list">
            {todayRecords.length ? (
              todayRecords.slice(0, 5).map((record) => (
                <li key={record.id}>
                  <span className="activity-icon done">✓</span>
                  <div>
                    <b>{record.moduleName}</b>
                    <small>
                      ثبت توسط {record.operatorName} · تعمیری{" "}
                      {formatNumber(record.repairPendingCount)} · مرجوعی مرحله قبل{" "}
                      {formatNumber(record.returnedCount)}
                    </small>
                  </div>
                  <strong>{formatNumber(record.healthyCount)} سالم</strong>
                </li>
              ))
            ) : (
              <li>
                <span className="activity-icon wait">…</span>
                <div>
                  <b>هنوز ثبت امروز نداریم</b>
                  <small>اولین فرم ماژول را ثبت کنید.</small>
                </div>
                <strong>باز</strong>
              </li>
            )}
          </ul>
          <button
            className="wide-link"
            onClick={() => setView(canRecordModule ? "module" : "reports")}
          >
            {canRecordModule ? "ثبت آمار امروز ←" : "مشاهده گزارش ماژول‌ها ←"}
          </button>
        </article>
      </section>

      <section className="panel today-plan">
        <div className="panel-head">
          <div>
            <h3>
              {latestPlan
                ? `برنامه فعال ${latestPlan.productName}`
                : "هنوز برنامه تولیدی ثبت نشده است"}
            </h3>
            <p>
              {latestPlan
                ? `هدف ${formatNumber(latestPlan.targetCount)} عدد · موعد ${normalizeJalaliDate(latestPlan.dueDate)}`
                : "اولین برنامه واقعی را ثبت کنید؛ برنامه نمونه حذف شده است."}
            </p>
          </div>
          <button className="ghost" onClick={() => setView("plan")}>
            {latestPlan ? "مشاهده برنامه" : "ثبت برنامه"}
          </button>
        </div>
        <div className="empty-plan-flow">
          <span>{latestPlan ? "مرحله بعد" : "شروع"}</span>
          <div>
            <b>
              {latestPlan
                ? "ساخت دستور تولید و برنامه هفتگی"
                : "ثبت برنامه ماهانه توسط مدیر تولید"}
            </b>
            <small>
              {latestPlan
                ? "این اتصال در مرحله بعد ساخته می‌شود."
                : "هیچ عدد آزمایشی در این بخش نمایش داده نمی‌شود."}
            </small>
          </div>
        </div>
      </section>
    </>
  );
}

function moduleOptionsForProduct(productName: string) {
  return modulesForProduct(productName).map((module) => module.label);
}

function effectiveWorkMinutes(
  startTime: string,
  endTime: string,
  downtimeMinutes: number,
) {
  const toMinutes = (value: string) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return 0;
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  const elapsed =
    end > start ? end - start : end < start ? end + 1440 - start : 0;
  return Math.max(0, elapsed - Math.max(0, Math.trunc(downtimeMinutes || 0)));
}

function ModuleForm({
  onSaved,
  records,
  currentUser,
  products,
  revisions,
  bomLines,
}: {
  onSaved: () => Promise<void>;
  records: ModuleRecord[];
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  bomLines: BomLine[];
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const { active: activeDefinitions } = useMasterDefinitions();
  const returnReasonOptions = activeDefinitions("scrap_reason").map(
    (row) => row.name,
  );
  const moduleProducts = products.filter((product) =>
    Boolean(product.isActive),
  );
  const [productName, setProductName] = useState(moduleProducts[0]?.name || "");
  const [module, setModule] = useState("");
  const [personnel, setPersonnel] = useState<PersonnelRecord[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [operatorName, setOperatorName] = useState("");
  const [total, setTotal] = useState(0);
  const [healthy, setHealthy] = useState(0);
  const [repairRequired, setRepairRequired] = useState(0);
  const [repairedCorrected, setRepairedCorrected] = useState(0);
  const [washing, setWashing] = useState(0);
  const [previousModuleReturn, setPreviousModuleReturn] = useState(0);
  const [startTime, setStartTime] = useState("07:00");
  const [endTime, setEndTime] = useState("17:00");
  const [downtimeMinutes, setDowntimeMinutes] = useState(0);
  const [returnRows, setReturnRows] = useState([
    { part: "سایر", count: 0, reason: "سایر", detail: "" },
  ]);
  const [savedId, setSavedId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const accountedTotal = healthy + repairRequired;
  const countsBalanced = accountedTotal === total;
  const correctedCountValid = repairedCorrected <= healthy;
  const yieldRate = total ? Math.round((healthy / total) * 1000) / 10 : 0;
  const previousModuleReturnDetailTotal = returnRows.reduce(
    (sum, row) => sum + Number(row.count || 0),
    0,
  );
  const moduleOptions = useMemo(
    () => moduleOptionsForProduct(productName),
    [productName],
  );
  const activeRevision = revisions
    .filter(
      (revision) =>
        revision.productId ===
        products.find((product) => product.name === productName)?.id,
    )
    .sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        b.revisionNo - a.revisionNo,
    )[0];
  const bomDefectParts = useMemo(
    () =>
      bomLines
        .filter(
          (line) =>
            line.bomRevisionId === activeRevision?.id &&
            belongsToModule(line.section || "", module),
        )
        .map((line) => line.itemName),
    [bomLines, activeRevision?.id, module],
  );
  const defectParts = useMemo(
    () => partsForModule(module, productName, bomDefectParts),
    [module, productName, bomDefectParts],
  );
  const actualMinutes = effectiveWorkMinutes(
    startTime,
    endTime,
    downtimeMinutes,
  );
  const performanceStandard = performanceStandards.find(
    (standard) => standard.moduleName === module,
  );
  const performanceOutput = healthy;
  const effectiveHours = actualMinutes / 60;
  const expectedMinimum = performanceStandard
    ? performanceStandard.minPerHour * effectiveHours
    : 0;
  const expectedMaximum = performanceStandard
    ? performanceStandard.maxPerHour * effectiveHours
    : 0;
  const performanceResult =
    !performanceStandard || !actualMinutes
      ? "ثبت ساعت مفید لازم است"
      : performanceOutput < expectedMinimum
        ? "کمتر از حداقل"
        : performanceOutput > expectedMaximum
          ? "بالاتر از حداکثر"
          : "داخل بازه";

  useEffect(() => {
    void fetch("/api/payroll", { cache: "no-store" }).then(async (response) => {
      const data = (await response.json()) as {
        personnel?: PersonnelRecord[];
        shifts?: WorkShift[];
      };
      if (response.ok) {
        setPersonnel(data.personnel || []);
        setShifts(data.shifts || []);
      }
    });
  }, []);

  const assemblyOperators = personnel.filter(
    (person) =>
      Boolean(person.isActive) &&
      /مونتاژ|بسته.?بندی/.test(`${person.jobTitle} ${person.department}`),
  );

  useEffect(() => {
    if (
      moduleProducts.length &&
      !moduleProducts.some((product) => product.name === productName)
    )
      setProductName(moduleProducts[0].name);
  }, [moduleProducts, productName]);

  useEffect(() => {
    if (moduleOptions.length && !moduleOptions.includes(module))
      setModule(moduleOptions[0]);
    if (!moduleOptions.length && module) setModule("");
  }, [module, moduleOptions]);

  useEffect(() => {
    setReturnRows([
      { part: defectParts[0] || "سایر", count: 0, reason: "سایر", detail: "" },
    ]);
  }, [defectParts]);

  const saveDraft = (form: HTMLFormElement) => {
    const values = Object.fromEntries(new FormData(form).entries());
    localStorage.setItem(
      `bpa-module-draft-${currentUser.id}`,
      JSON.stringify({
        values,
        productName,
        module,
        total,
        healthy,
        repairRequired,
        repairedCorrected,
        washing,
        previousModuleReturn,
        actualMinutes,
        downtimeMinutes,
        returnRows,
      }),
    );
    setSavedId("پیش‌نویس روی همین دستگاه ذخیره شد");
    window.setTimeout(() => setSavedId(""), 3500);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!countsBalanced || !correctedCountValid) return;
    if (!productName || !module) {
      setError("ابتدا محصول و سپس ماژول همان محصول را انتخاب کنید.");
      return;
    }
    if (!operatorName) {
      setError("نام پرسنل مونتاژ را انتخاب کنید.");
      return;
    }
    if (actualMinutes <= 0) {
      setError(
        "ساعت شروع، پایان و توقف باید کارکرد مفید بیشتر از صفر ایجاد کنند.",
      );
      return;
    }
    if (
      previousModuleReturnDetailTotal !== previousModuleReturn
    ) {
      setError(
        "جمع ردیف‌های مرجوعی ماژول قبل باید با تعداد مرجوعی برابر باشد.",
      );
      return;
    }
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/module-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workDate: form.get("workDate"),
          operatorUserId: currentUser.id,
          operatorName,
          shift: form.get("shift"),
          moduleName: module,
          productName,
          workOrder: `WO-${productName}`,
          totalCount: total,
          healthyCount: healthy,
          repairedCount: repairedCorrected,
          repairPendingCount: repairRequired,
          washingCount: washing,
          returnedCount: previousModuleReturn,
          startTime,
          endTime,
          actualMinutes,
          downtimeMinutes,
          downtimeReason: form.get("downtimeReason"),
          previousModuleReturnDetails: returnRows.filter(
            (row) => Number(row.count) > 0,
          ),
          performanceMinPerHour: performanceStandard?.minPerHour || 0,
          performanceMaxPerHour: performanceStandard?.maxPerHour || 0,
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
        record?: { id?: string };
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ثبت فرم انجام نشد.");
      setSavedId(data.record?.id || "ثبت جدید");
      await onSaved();
      window.setTimeout(() => setSavedId(""), 4500);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت فرم انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const requestModuleCorrection = async (record: ModuleRecord) => {
    const values = await openDialog({
      title: "ثبت اصلاحیه فرم ماژول",
      description:
        "فرم اصلی قفل می‌ماند و اصلاحیه با تاریخ، ساعت و نام کاربر ذخیره می‌شود.",
      confirmLabel: "ثبت اصلاحیه",
      fields: [
        {
          name: "reason",
          label: "علت اصلاحیه",
          type: "textarea",
          required: true,
        },
        {
          name: "details",
          label: "شرح مقدار یا اطلاعات صحیح",
          type: "textarea",
        },
      ],
    });
    if (!values?.reason.trim()) return;
    const response = await fetch("/api/form-corrections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceType: "module",
        sourceId: record.id,
        reason: values.reason,
        correctionData: { details: values.details },
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "ثبت اصلاحیه انجام نشد.");
      return;
    }
    setSavedId("اصلاحیه با سابقه ثبت شد");
    window.setTimeout(() => setSavedId(""), 4000);
  };

  return (
    <section className="form-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">فرم روزانه اپراتور</p>
          <h1>ثبت آمار ماژول</h1>
          <p className="muted">
            هر ثبت متعلق به یک ماژول، یک اپراتور و یک بازه کاری است.
          </p>
        </div>
        <span className="draft-chip">● پیش‌نویس خودکار</span>
      </div>
      <div className="module-layout">
        <form className="panel module-form" onSubmit={submit}>
          <div className="form-section-head">
            <span>۱</span>
            <div>
              <h3>مشخصات کار</h3>
              <p>ماژول انجام‌شده را انتخاب کنید.</p>
            </div>
          </div>
          <div className="fields four">
            <JalaliDatePicker
              label="تاریخ"
              name="workDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              محصول
              <select
                value={productName}
                onChange={(event) => {
                  setProductName(event.target.value);
                  setModule("");
                }}
                required
              >
                <option value="">انتخاب محصول</option>
                {moduleProducts.map((product) => (
                  <option key={product.id} value={product.name}>
                    {product.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              پرسنل مونتاژ
              <select
                name="operatorName"
                value={operatorName}
                onChange={(event) => setOperatorName(event.target.value)}
                required
              >
                <option value="">
                  {assemblyOperators.length
                    ? "انتخاب پرسنل"
                    : "ابتدا فهرست پرسنل را تعریف کنید"}
                </option>
                {assemblyOperators.map((person) => (
                  <option key={person.id} value={person.fullName}>
                    {person.fullName} · {person.personnelNo}
                  </option>
                ))}
              </select>
            </label>
            <label>
              شیفت
              <select
                name="shift"
                defaultValue={
                  shifts.find((shift) => Boolean(shift.isActive))?.code || "1"
                }
              >
                {shifts
                  .filter((shift) => Boolean(shift.isActive))
                  .map((shift) => (
                    <option value={shift.code} key={shift.id}>
                      {shift.name} · {shift.startTime} تا {shift.endTime}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <label className="full-field">
            نام ماژول
            <select
              value={module}
              onChange={(e) => setModule(e.target.value)}
              required
              disabled={!productName || !moduleOptions.length}
            >
              <option value="">
                {productName
                  ? moduleOptions.length
                    ? "انتخاب ماژول"
                    : "برای این محصول هنوز ماژول تعریف نشده"
                  : "ابتدا محصول را انتخاب کنید"}
              </option>
              {moduleOptions.map((item) => {
                const standard = performanceStandards.find(
                  (row) => row.moduleName === item,
                );
                return (
                  <option key={item} value={item}>
                    {item}
                    {standard
                      ? ` · استاندارد ${standard.minPerHour} تا ${standard.maxPerHour} در ساعت`
                      : ""}
                  </option>
                );
              })}
            </select>
          </label>
          <div className="context-strip">
            <span>محصول مرتبط</span>
            <b>{productName || "انتخاب نشده"}</b>
            <span>ماژول‌های قابل انتخاب</span>
            <b>{formatNumber(moduleOptions.length)} مورد</b>
          </div>

          <div className="form-section-head separated">
            <span>۲</span>
            <div>
              <h3>آمار تولید</h3>
              <p>تعداد قطعات این بازه کاری را وارد کنید.</p>
            </div>
          </div>
          <div className="fields four numeric-fields">
            <label htmlFor="module-total-count">
              تعداد کل
              <IntegerInput id="module-total-count" value={total} onValueChange={setTotal} />
            </label>
            <label className="healthy" htmlFor="module-healthy-count">
              تعداد سالم
              <IntegerInput id="module-healthy-count" value={healthy} onValueChange={setHealthy} />
            </label>
            <label htmlFor="module-repair-count">
              تعداد تعمیری
              <IntegerInput
                id="module-repair-count"
                value={repairRequired}
                onValueChange={setRepairRequired}
              />
            </label>
            <label className="healthy" htmlFor="module-repaired-corrected-count">
              تعمیری اصلاح‌شده
              <IntegerInput
                id="module-repaired-corrected-count"
                value={repairedCorrected}
                onValueChange={setRepairedCorrected}
              />
              <small className="table-subline">زیرمجموعه تعداد سالم</small>
            </label>
            <label htmlFor="module-previous-return-count">
              مرجوعی ماژول قبل
              <IntegerInput
                id="module-previous-return-count"
                value={previousModuleReturn}
                onValueChange={setPreviousModuleReturn}
              />
            </label>
            <label htmlFor="module-washing-count">
              تعداد شست‌وشو
              <IntegerInput id="module-washing-count" value={washing} onValueChange={setWashing} />
            </label>
          </div>
          <div
            className={`balance-check ${countsBalanced && correctedCountValid ? "ok" : "bad"}`}
          >
            <span>{countsBalanced && correctedCountValid ? "✓" : "!"}</span>
            <div>
              <b>
                {countsBalanced && correctedCountValid
                  ? "تراز تعداد صحیح است"
                  : !countsBalanced
                    ? "تعداد کل باید برابر سالم + تعمیری باشد"
                    : "تعمیری اصلاح‌شده نمی‌تواند از تعداد سالم بیشتر باشد"}
              </b>
              <small>
                تعمیری اصلاح‌شده داخل تعداد سالم است و دوباره به تعداد کل اضافه
                نمی‌شود. مرجوعی ماژول قبل نیز آمار مرحله قبلی است.
              </small>
            </div>
            <strong>بازده {yieldRate.toLocaleString("fa-IR")}٪</strong>
          </div>

          <div className="form-section-head separated">
            <span>۳</span>
            <div>
              <h3>زمان و توقف</h3>
              <p>زمان خالص کارکرد از زمان حضور جدا ثبت می‌شود.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              ساعت شروع
              <input
                name="startTime"
                type="time"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
                required
              />
            </label>
            <label>
              ساعت پایان
              <input
                name="endTime"
                type="time"
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
                required
              />
            </label>
            <label>
              کارکرد مفید (دقیقه)
              <input
                name="actualMinutes"
                type="number"
                value={actualMinutes}
                readOnly
                aria-readonly="true"
              />
              <small className="table-subline">پایان − شروع − توقف</small>
            </label>
          </div>
          <div className="fields two">
            <label>
              مدت توقف (دقیقه)
              <input
                name="downtimeMinutes"
                type="number"
                min="0"
                value={downtimeMinutes || ""}
                onChange={(event) =>
                  setDowntimeMinutes(Math.max(0, Number(event.target.value)))
                }
              />
            </label>
            <label>
              علت توقف
              <select name="downtimeReason" defaultValue="">
                <option value="">بدون توقف</option>
                <option>تنظیم دستگاه</option>
                <option>کمبود قطعه</option>
                <option>انتظار QC</option>
                <option>استراحت</option>
                <option>سایر</option>
              </select>
            </label>
          </div>
          <div
            className={`balance-check ${performanceResult === "داخل بازه" ? "ok" : performanceResult === "ثبت ساعت مفید لازم است" ? "" : "bad"}`}
          >
            <span>◷</span>
            <div>
              <b>ارزیابی عملکرد با ساعت مفید</b>
              <small>
                {performanceStandard
                  ? `خروجی سالم: ${formatNumber(performanceOutput)} · بازه مجاز این زمان: ${formatNumber(Math.round(expectedMinimum))} تا ${formatNumber(Math.round(expectedMaximum))}`
                  : "برای این ماژول هنوز استاندارد تاریخی تعریف نشده است."}
              </small>
            </div>
            <strong>{performanceResult}</strong>
          </div>

          <div className="form-section-head separated">
            <span>۴</span>
            <div>
              <h3>مرجوعی ماژول قبل به تفکیک قطعه</h3>
              <p>
                قطعه معیوبی که از مرحله قبل تحویل شده است اینجا ثبت می‌شود تا
                به عملکرد ماژول فعلی نسبت داده نشود.
              </p>
            </div>
          </div>
          {returnRows.length ? returnRows.map((row, index) => (
            <div className="defect-row detailed" key={index}>
              <select
                value={row.part}
                onChange={(event) =>
                  setReturnRows((all) =>
                    all.map((item, i) =>
                      i === index
                        ? { ...item, part: event.target.value }
                        : item,
                    ),
                  )
                }
              >
                {defectParts.map((part) => (
                  <option key={part}>{part}</option>
                ))}
              </select>
              <IntegerInput
                value={row.count}
                onValueChange={(count) =>
                  setReturnRows((all) =>
                    all.map((item, i) =>
                      i === index ? { ...item, count } : item,
                    ),
                  )
                }
                aria-label={`تعداد مرجوعی ماژول قبل ${index + 1}`}
              />
              <select
                value={row.reason}
                onChange={(event) =>
                  setReturnRows((all) =>
                    all.map((item, i) =>
                      i === index
                        ? { ...item, reason: event.target.value }
                        : item,
                    ),
                  )
                }
              >
                {(returnReasonOptions.length
                  ? returnReasonOptions
                  : scrapReasonOptions
                ).map((reason) => (
                  <option key={reason}>{reason}</option>
                ))}
              </select>
              <input
                value={row.detail}
                onChange={(event) =>
                  setReturnRows((all) =>
                    all.map((item, i) =>
                      i === index
                        ? { ...item, detail: event.target.value }
                        : item,
                    ),
                  )
                }
                placeholder="شرح دقیق عیب / محل خرابی"
              />
              <button
                type="button"
                onClick={() =>
                  setReturnRows((all) =>
                    all.filter((_, i) => i !== index),
                  )
                }
                aria-label="حذف ردیف"
              >
                ×
              </button>
            </div>
          )) : (
            <div className="form-hint">هنوز ردیف مرجوعی ثبت نشده است؛ برای افزودن ردیف روی دکمه زیر بزنید.</div>
          )}
          <div
            className={`form-hint ${previousModuleReturn === previousModuleReturnDetailTotal ? "" : "form-error"}`}
          >
            جمع جزئیات مرجوعی ماژول قبل: {formatNumber(previousModuleReturnDetailTotal)} از{" "}
            {formatNumber(previousModuleReturn)}
          </div>
          <button
            type="button"
            className="add-row"
            onClick={() =>
              setReturnRows((all) => [
                ...all,
                {
                  part: defectParts[0] || "سایر",
                  count: 0,
                  reason: "سایر",
                  detail: "",
                },
              ])
            }
          >
            ＋ افزودن ردیف مرجوعی
          </button>
          <label className="full-field note-field">
            توضیحات اپراتور
            <textarea
              name="notes"
              placeholder="در صورت نیاز توضیح تکمیلی بنویسید…"
            />
          </label>
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={(event) => saveDraft(event.currentTarget.form!)}
            >
              ذخیره پیش‌نویس
            </button>
            <button
              className="primary"
              type="submit"
              disabled={
                saving ||
                !countsBalanced ||
                !correctedCountValid ||
                previousModuleReturnDetailTotal !== previousModuleReturn
              }
            >
              {saving ? "در حال ذخیره…" : "ثبت نهایی فرم"}
            </button>
          </div>
        </form>
        <aside className="side-summary">
          <article className="panel summary-card">
            <p className="eyebrow">خلاصه ثبت</p>
            <h3>{module}</h3>
            <dl>
              <div>
                <dt>کل تولید</dt>
                <dd>{formatNumber(total)}</dd>
              </div>
              <div>
                <dt>خروجی سالم</dt>
                <dd className="green-text">{formatNumber(healthy)}</dd>
              </div>
              <div>
                <dt>تعداد تعمیری</dt>
                <dd>{formatNumber(repairRequired)}</dd>
              </div>
              <div>
                <dt>تعمیری اصلاح‌شده</dt>
                <dd className="green-text">
                  {formatNumber(repairedCorrected)}
                </dd>
              </div>
              <div>
                <dt>مرجوعی ماژول قبل</dt>
                <dd className="red-text">
                  {formatNumber(previousModuleReturn)}
                </dd>
              </div>
              <div>
                <dt>بازده</dt>
                <dd>{yieldRate.toLocaleString("fa-IR")}٪</dd>
              </div>
            </dl>
          </article>
          <article className="panel help-card">
            <span>i</span>
            <div>
              <b>قاعده ثبت فرم</b>
              <p>
                اگر اپراتور در یک روز روی دو ماژول کار کرد، برای هر ماژول یک ثبت
                جدا ایجاد می‌کند.
              </p>
            </div>
          </article>
        </aside>
      </div>
      <article className="panel table-panel recent-records">
        <div className="panel-head">
          <div>
            <h3>سوابق ثبت‌شده</h3>
            <p>فرم اصلی قفل است؛ اصلاحیه با تاریخ، ساعت و کاربر ثبت می‌شود.</p>
          </div>
          <span className="badge blue">{formatNumber(records.length)} ثبت</span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>ماژول</th>
                <th>اپراتور</th>
                <th>کل</th>
                <th>سالم</th>
                <th>تعمیری</th>
                <th>تعمیری اصلاح‌شده</th>
                <th>مرجوعی ماژول قبل</th>
                <th>کارکرد واقعی</th>
                <th>اصلاحیه</th>
              </tr>
            </thead>
            <tbody>
              {records.length ? (
                records.slice(0, 10).map((record) => (
                  <tr key={record.id}>
                    <td>{record.workDate}</td>
                    <td>
                      <b>{record.moduleName}</b>
                    </td>
                    <td>{record.operatorName}</td>
                    <td>{formatNumber(record.totalCount)}</td>
                    <td className="green-text">
                      {formatNumber(record.healthyCount)}
                    </td>
                    <td>{formatNumber(record.repairPendingCount)}</td>
                    <td>{formatNumber(record.repairedCount)}</td>
                    <td className="red-text">
                      {formatNumber(record.returnedCount)}
                    </td>
                    <td>{formatNumber(record.actualMinutes)} دقیقه</td>
                    <td>
                      {currentUser.roleTitle.includes("مدیر تولید") ||
                      record.operatorUserId === currentUser.id ? (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void requestModuleCorrection(record)}
                        >
                          ثبت اصلاحیه
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    هنوز فرمی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <OperationFeedback
        message={savedId ? "فرم با موفقیت ثبت شد" : ""}
        documentNo={savedId}
      />
      {dialogNode}
    </section>
  );
}

function ProductionPlan({
  plans,
  loading,
  loadError,
  currentUser,
  products,
  onChanged,
  onRetry,
}: {
  plans: ProductionPlanRecord[];
  loading: boolean;
  loadError: string;
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  onChanged: () => Promise<void>;
  onRetry: () => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [showForm, setShowForm] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedCode, setSavedCode] = useState("");
  const [planLines, setPlanLines] = useState([
    { key: "line-1", productId: "", targetCount: "", priority: "normal" },
  ]);
  const planLineSequence = useRef(1);
  const activePlans = plans.filter((plan) => plan.status !== "closed");
  const archivedPlans = plans.filter((plan) => plan.status === "closed");
  const latestPlan = activePlans[0];
  const today = new Date();
  const due = new Date(today);
  due.setDate(due.getDate() + 30);
  const activeProducts = products.filter((product) =>
    Boolean(product.isActive),
  );
  const canCreatePlan =
    (currentUser.roleTitle.includes("مدیر تولید") ||
      /برنامه.?ریزی/.test(currentUser.roleTitle)) &&
    userCan(currentUser, "plan", "record");
  const canEditPlan =
    (currentUser.roleTitle.includes("مدیر تولید") ||
      /برنامه.?ریزی/.test(currentUser.roleTitle)) &&
    userCan(currentUser, "plan", "edit");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/production-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-batch",
          planMonth: form.get("planMonth"),
          startDate: form.get("startDate"),
          dueDate: form.get("dueDate"),
          lines: planLines.map((line) => ({
            productName:
              activeProducts.find((product) => product.id === line.productId)
                ?.name || "",
            targetCount: line.targetCount,
            priority: line.priority,
          })),
          notes: form.get("notes"),
          createdByUserId: currentUser.id,
          createdByName: currentUser.displayName,
        }),
      });
      const data = await readApiJson<{ batchCode?: string; error?: string }>(
        response,
        "ثبت برنامه انجام نشد",
      );
      if (!response.ok) throw new Error(data.error || "ثبت برنامه انجام نشد.");
      setSavedCode(data.batchCode || "برنامه جدید");
      formElement.reset();
      setPlanLines([
        {
          key: `line-${++planLineSequence.current}`,
          productId: activeProducts[0]?.id || "",
          targetCount: "",
          priority: "normal",
        },
      ]);
      setShowForm(false);
      await onChanged();
      window.setTimeout(() => setSavedCode(""), 4000);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت برنامه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const editPlan = async (plan: ProductionPlanRecord) => {
    const values = await openDialog({
      title: `اصلاح برنامه ${plan.planCode}`,
      description: "تغییرات با سابقه کاربر و زمان ثبت می‌شوند.",
      confirmLabel: "ذخیره اصلاح",
      fields: [
        {
          name: "targetCount",
          label: "تعداد هدف جدید",
          type: "number",
          min: 1,
          value: plan.targetCount,
          required: true,
        },
        {
          name: "startDate",
          label: "تاریخ شروع شمسی",
          value: plan.startDate,
          required: true,
        },
        {
          name: "dueDate",
          label: "تاریخ پایان شمسی",
          value: plan.dueDate,
          required: true,
        },
        {
          name: "notes",
          label: "توضیحات اصلاح",
          type: "textarea",
          value: plan.notes,
        },
      ],
    });
    if (!values) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/production-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          planId: plan.id,
          targetCount: values.targetCount,
          startDate: values.startDate,
          dueDate: values.dueDate,
          priority: plan.priority,
          notes: values.notes,
        }),
      });
      const data = await readApiJson<{ error?: string }>(
        response,
        "اصلاح برنامه انجام نشد",
      );
      if (!response.ok)
        throw new Error(data.error || "اصلاح برنامه انجام نشد.");
      setSavedCode(`اصلاح ${plan.planCode}`);
      await onChanged();
      window.setTimeout(() => setSavedCode(""), 4000);
    } catch (editError) {
      setError(
        editError instanceof Error
          ? editError.message
          : "اصلاح برنامه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const closePlan = async (plan: ProductionPlanRecord) => {
    const confirmed = await openDialog({
      title: "بستن برنامه تولید",
      description: `برنامه ${plan.planCode} از محاسبات فعال PPC و MRP خارج و به آرشیو منتقل می‌شود.`,
      confirmLabel: "بستن و انتقال به آرشیو",
      tone: "danger",
    });
    if (!confirmed) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/production-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close", planId: plan.id }),
      });
      const data = await readApiJson<{ error?: string }>(
        response,
        "بستن برنامه انجام نشد",
      );
      if (!response.ok) throw new Error(data.error || "بستن برنامه انجام نشد.");
      setSavedCode(`بستن ${plan.planCode}`);
      await onChanged();
      window.setTimeout(() => setSavedCode(""), 4000);
    } catch (closeError) {
      setError(
        closeError instanceof Error
          ? closeError.message
          : "بستن برنامه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const exportPlans = async () => {
    const XLSX = await loadXlsx();
    const rows = plans.map((plan) => ({
      "کد برنامه": plan.planCode,
      "کد برنامه ماهانه": plan.planBatchCode || plan.planCode,
      ماه: plan.planMonth,
      محصول: plan.productName,
      "تعداد هدف": plan.targetCount,
      "تاریخ شروع شمسی": normalizeJalaliDate(plan.startDate),
      "مهلت پایان شمسی": normalizeJalaliDate(plan.dueDate),
      اولویت: plan.priority,
      ثبت‌کننده: plan.createdByName,
      وضعیت:
        plan.status === "closed"
          ? "بسته"
          : plan.dueDate < toJalaliString(new Date())
            ? "سررسید گذشته"
            : "فعال",
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "برنامه تولید",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-production-plans-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">از هدف ماهانه تا برنامه اجرایی تولید</p>
          <h1>برنامه تولید ماهانه</h1>
          <p className="muted">
            برنامه پس از پایان مهلت خودکار حذف یا بسته نمی‌شود؛ با وضعیت «سررسید
            گذشته» باقی می‌ماند و از ویرایش با سابقه می‌توانید مهلت را تمدید
            کنید.
          </p>
        </div>
        <div className="page-actions no-print">
          <button
            className="secondary"
            onClick={exportPlans}
            disabled={!plans.length}
          >
            خروجی Excel
          </button>
          <button
            className="secondary"
            onClick={() => window.print()}
            disabled={!plans.length}
          >
            چاپ / ذخیره PDF
          </button>
          {canCreatePlan && (
            <button
              className="primary"
              onClick={() => {
                setShowForm(!showForm);
                setError("");
              }}
            >
              {showForm ? "بستن فرم" : "＋ برنامه جدید"}
            </button>
          )}
        </div>
      </div>
      <DataFeedback
        loading={loading && !plans.length}
        error={loadError}
        onRetry={onRetry}
        label="برنامه‌های تولید"
      />

      {showForm && (
        <form className="panel production-plan-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>ثبت برنامه ماهانه جدید</h3>
              <p>
                یک برنامه ماهانه می‌تواند چند محصول داشته باشد؛ هر محصول یک ردیف
                برنامه مستقل و قابل‌پیگیری خواهد داشت.
              </p>
            </div>
            <span className="badge blue">
              ثبت‌کننده: {currentUser.displayName}
            </span>
          </div>
          <div className="fields three">
            <JalaliMonthPicker />
            <JalaliDatePicker
              label="تاریخ شروع"
              name="startDate"
              defaultValue={toJalaliString(today)}
            />
            <JalaliDatePicker
              label="مهلت پایان"
              name="dueDate"
              defaultValue={toJalaliString(due)}
            />
          </div>
          <div className="plan-lines">
            <div className="plan-lines-head">
              <b>ردیف‌های محصولات برنامه</b>
              <small>
                در این مرحله فقط محصول و تعداد برنامه ثبت می‌شود؛ BOM و Lot در
                گردش تولید و بسته‌بندی تعیین می‌شوند.
              </small>
            </div>
            {planLines.map((line, index) => (
              <div className="plan-product-row" key={line.key}>
                <b>{index + 1}</b>
                <label>
                  محصول
                  <select
                    value={line.productId}
                    onChange={(event) =>
                      setPlanLines((current) =>
                        current.map((item) =>
                          item.key === line.key
                            ? { ...item, productId: event.target.value }
                            : item,
                        ),
                      )
                    }
                    required
                  >
                    <option value="">انتخاب محصول</option>
                    {activeProducts.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name} · {product.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label htmlFor={`plan-target-${line.key}`}>
                  تعداد هدف
                  <IntegerInput
                    id={`plan-target-${line.key}`}
                    min={1}
                    value={line.targetCount}
                    onValueChange={(targetCount) =>
                      setPlanLines((current) =>
                        current.map((item) =>
                          item.key === line.key
                            ? { ...item, targetCount: String(targetCount) }
                            : item,
                        ),
                      )
                    }
                    placeholder="مثلاً ۲٬۵۰۰"
                    required
                  />
                </label>
                <label>
                  اولویت
                  <select
                    value={line.priority}
                    onChange={(event) =>
                      setPlanLines((current) =>
                        current.map((item) =>
                          item.key === line.key
                            ? { ...item, priority: event.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    <option value="normal">عادی</option>
                    <option value="high">بالا</option>
                    <option value="urgent">فوری</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="row-delete"
                  disabled={planLines.length === 1}
                  onClick={() =>
                    setPlanLines((current) =>
                      current.filter((item) => item.key !== line.key),
                    )
                  }
                >
                  حذف
                </button>
              </div>
            ))}
            <button
              type="button"
              className="add-row"
              onClick={() =>
                setPlanLines((current) => [
                  ...current,
                  {
                    key: `line-${++planLineSequence.current}`,
                    productId: "",
                    targetCount: "",
                    priority: "normal",
                  },
                ])
              }
            >
              ＋ افزودن محصول به برنامه
            </button>
          </div>
          <label className="full-field note-field">
            توضیحات برنامه
            <textarea
              name="notes"
              placeholder="توضیح، اولویت مشتری یا نکته مدیریتی…"
            />
          </label>
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setShowForm(false)}
            >
              انصراف
            </button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? "در حال ذخیره…" : "ثبت برنامه تولید"}
            </button>
          </div>
        </form>
      )}

      <section className="kpi-grid plan-kpis">
        <article className="kpi-card">
          <span>تعداد برنامه‌های ثبت‌شده</span>
          <strong>{formatNumber(plans.length)}</strong>
          <small>بدون داده نمایشی</small>
        </article>
        <article className="kpi-card">
          <span>ماه آخرین برنامه</span>
          <strong className="plan-text-value">
            {latestPlan?.planMonth || "—"}
          </strong>
          <small>
            {latestPlan
              ? `شروع ${normalizeJalaliDate(latestPlan.startDate)}`
              : "—"}
          </small>
        </article>
        <article className="kpi-card">
          <span>مهلت پایان</span>
          <strong className="plan-text-value">
            {latestPlan ? normalizeJalaliDate(latestPlan.dueDate) : "—"}
          </strong>
          <small>{latestPlan ? "در انتظار ساخت دستور تولید" : "—"}</small>
        </article>
      </section>

      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>برنامه‌های فعال تولید</h3>
            <p>
              در سررسید، برنامه حذف یا بسته نمی‌شود و «سررسید گذشته» می‌ماند؛
              می‌توانید آن را تمدید یا پس از تعیین تکلیف دستی ببندید.
            </p>
          </div>
          <span className={`badge ${activePlans.length ? "green" : "neutral"}`}>
            {loading
              ? "در حال دریافت…"
              : `${formatNumber(activePlans.length)} ردیف فعال`}
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>کد برنامه / ردیف</th>
                <th>ماه / محصول</th>
                <th>تعداد هدف</th>
                <th>بازه برنامه</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th>
                {canEditPlan && <th>اقدام</th>}
              </tr>
            </thead>
            <tbody>
              {activePlans.length ? (
                activePlans.map((plan) => {
                  const overdue = plan.dueDate < toJalaliString(new Date());
                  return (
                    <tr key={plan.id}>
                      <td>
                        <b>{plan.planBatchCode || plan.planCode}</b>
                        <small className="table-subline">
                          {plan.planBatchCode
                            ? `ردیف: ${plan.planCode.slice(-2)}`
                            : "برنامه تک‌محصولی"}
                        </small>
                      </td>
                      <td>
                        <b>{plan.productName}</b>
                        <small className="table-subline">
                          {plan.planMonth}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      <td>
                        {normalizeJalaliDate(plan.startDate)}
                        <small className="table-subline">
                          تا {normalizeJalaliDate(plan.dueDate)}
                        </small>
                      </td>
                      <td>{plan.createdByName}</td>
                      <td>
                        <span
                          className={`status ${overdue ? "pending" : "active"}`}
                        >
                          {overdue ? "سررسید گذشته" : "فعال"}
                        </span>
                      </td>
                      {canEditPlan && (
                        <td>
                          <div className="page-actions">
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void editPlan(plan)}
                            >
                              {overdue ? "تمدید / اصلاح" : "ویرایش با سابقه"}
                            </button>
                            <button
                              type="button"
                              className="row-delete"
                              onClick={() => void closePlan(plan)}
                            >
                              بستن برنامه
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={canEditPlan ? 7 : 6} className="empty-cell">
                    برنامه فعالی وجود ندارد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <article className="panel table-panel archive-panel">
        <div className="panel-head">
          <div>
            <h3>آرشیو برنامه‌های بسته‌شده</h3>
            <p>
              برنامه‌های بسته از عملیات روزانه کنار می‌روند اما برای گزارش،
              ردیابی و خروجی باقی می‌مانند.
            </p>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => setShowArchive((visible) => !visible)}
          >
            {showArchive
              ? "بستن آرشیو"
              : `مشاهده آرشیو (${formatNumber(archivedPlans.length)})`}
          </button>
        </div>
        {showArchive && (
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>کد برنامه / ردیف</th>
                  <th>ماه / محصول</th>
                  <th>تعداد هدف</th>
                  <th>بازه برنامه</th>
                  <th>ثبت‌کننده</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {archivedPlans.length ? (
                  archivedPlans.map((plan) => (
                    <tr key={plan.id}>
                      <td>
                        <b>{plan.planBatchCode || plan.planCode}</b>
                        <small className="table-subline">
                          {plan.planBatchCode
                            ? `ردیف: ${plan.planCode.slice(-2)}`
                            : "برنامه تک‌محصولی"}
                        </small>
                      </td>
                      <td>
                        <b>{plan.productName}</b>
                        <small className="table-subline">
                          {plan.planMonth}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      <td>
                        {normalizeJalaliDate(plan.startDate)}
                        <small className="table-subline">
                          تا {normalizeJalaliDate(plan.dueDate)}
                        </small>
                      </td>
                      <td>{plan.createdByName}</td>
                      <td>
                        <span className="status done">بسته</span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty-cell">
                      برنامه بسته‌شده‌ای وجود ندارد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </article>
      {!showForm && (
        <OperationFeedback
          error={error}
          message={savedCode ? "برنامه تولید با موفقیت ذخیره شد" : ""}
          documentNo={savedCode}
        />
      )}
      {dialogNode}
    </section>
  );
}

/* eslint-disable @typescript-eslint/no-unused-vars -- legacy reference table and UI retained for migration comparison */
const bomRows = [
  ["شفت سایز ۱۰", "ماندرن", "AL-LY12", "۱", "عدد"],
  ["تیغ سایز ۱۰", "ماندرن", "420J2", "۱", "عدد"],
  ["پین", "ماندرن", "SS303", "۲", "عدد"],
  ["فنر پین", "ماندرن", "—", "۲", "عدد"],
  ["فنر وسط", "ماندرن", "—", "۱", "عدد"],
  ["فنر کلید", "ماندرن", "—", "۱", "عدد"],
  ["فنر قفل کانولا", "کانولا", "—", "۸", "عدد"],
  ["سیلیکون سایز ۱۰", "کانولا", "LSR Valve 1", "۲", "عدد"],
  ["سیلیکون ۴ تکه", "التراسونیک", "Valve 3", "۸", "عدد"],
  ["سیلیکون کف", "التراسونیک", "Valve 2", "۲", "عدد"],
  ["سیلیکون کامل کوچک", "التراسونیک", "Valve 4", "۲", "عدد"],
  ["ABS", "مواد اولیه تزریق", "757K", "۴۶٫۹۳", "گرم"],
  ["پلی‌کربنات PC121", "مواد اولیه تزریق", "121R", "۶۸٫۰۶", "گرم"],
  ["PE", "مواد اولیه تزریق", "LDPE-MG70", "۳٫۸۱", "گرم"],
  ["TPE", "مواد اولیه تزریق", "—", "۱۶٫۳", "گرم"],
  ["مستربچ", "مواد اولیه تزریق", "—", "۲۹٫۱۱", "گرم"],
  ["روغن سیلیکون", "مواد مصرفی", "—", "۰٫۴", "گرم"],
  ["حلال پلی‌کربنات", "مواد مصرفی", "—", "۰٫۱۹", "cc"],
  ["پاکت چاپ‌دار سایز ۱۰", "بسته‌بندی کلین‌روم", "عرض ۲۰", "۱", "عدد"],
  ["جعبه سایز ۱۰", "بسته‌بندی ثانویه", "—", "۱/۶", "عدد"],
  ["کارتن مادر سایز ۱۰", "بسته‌بندی ثانویه", "—", "۱/۷۲", "عدد"],
  ["لیبل اصالت کالا", "بسته‌بندی ثانویه", "—", "۱", "عدد"],
  ["لیبل سایز کارتن مادر", "بسته‌بندی ثانویه", "—", "۱", "عدد"],
  ["لیبل ۴ تکه", "بسته‌بندی ثانویه", "—", "۱", "عدد"],
] as const;

function ProductionOrdersView({
  currentUser,
  users,
  plans,
  products,
  revisions,
  lines,
  orders,
  onChanged,
}: {
  currentUser: FactoryUser;
  users: FactoryUser[];
  plans: ProductionPlanRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  orders: ProductionOrder[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const activePlans = plans.filter((plan) => plan.status === "active");
  const [selectedPlanId, setSelectedPlanId] = useState(
    activePlans[0]?.id || "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedPlan =
    activePlans.find((plan) => plan.id === selectedPlanId) || activePlans[0];
  const selectedProduct = catalogProductForPlan(
    products,
    selectedPlan?.productName || "",
  );
  const matchingRevisions = revisions
    .filter((revision) => revision.productId === selectedProduct?.id)
    .sort((a, b) => b.revisionNo - a.revisionNo);
  const canCreate =
    /مدیر تولید|برنامه.?ریزی/.test(currentUser.roleTitle) &&
    userCan(currentUser, "work-orders", "record");
  const canClose =
    /مدیر تولید|برنامه.?ریزی|سرپرست تولید|کمک.?سرپرست تولید/.test(
      currentUser.roleTitle,
    );
  const visibleOrders = canCreate
    ? orders
    : orders.filter(
        (order) =>
          order.responsibleName === currentUser.displayName &&
          order.status === "released",
      );
  const executors = users.filter(
    (person) =>
      Boolean(person.isActive) &&
      /سرپرست تولید|کمک.?سرپرست تولید/.test(person.roleTitle),
  );
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/production-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: selectedPlan?.id,
          bomRevisionId: form.get("bomRevisionId"),
          workDate: form.get("workDate"),
          lotNumber: form.get("lotNumber"),
          targetCount: form.get("targetCount"),
          responsibleName: form.get("responsibleName"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
        order?: ProductionOrder;
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "ثبت دستور تولید انجام نشد.");
      setMessage(`دستور ${data.order?.orderCode || "جدید"} ثبت شد.`);
      formElement.reset();
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت دستور تولید انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const closeOrder = async (id: string) => {
    const values = await openDialog({
      title: "ثبت انجام ابلاغ تولید",
      description:
        "تاریخ واقعی با تاریخ برنامه مقایسه و در گزارش زودتر/طبق برنامه/دیرتر ثبت می‌شود.",
      confirmLabel: "ثبت انجام",
      fields: [
        {
          name: "completedDate",
          label: "تاریخ واقعی انجام (شمسی)",
          value: toJalaliString(new Date()),
          required: true,
        },
      ],
    });
    if (!values?.completedDate) return;
    const completedDate = values.completedDate;
    const response = await fetch("/api/production-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close", id, completedDate }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "ثبت انجام ابلاغ انجام نشد.");
      return;
    }
    setMessage(`انجام ابلاغ با تاریخ ${completedDate} ثبت شد.`);
    await onChanged();
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">
            تبدیل برنامه ماهانه به ردیف‌های اجرایی توسط PPC
          </p>
          <h1>برنامه اجرایی تولید</h1>
          <p className="muted">
            مدیر هدف ماهانه را ثبت می‌کند؛ PPC آن را براساس BOM، موجودی، مجری و
            موعد پایان به ردیف‌های قابل اجرا تبدیل و برای سرپرست تولید ابلاغ
            می‌کند.
          </p>
        </div>
        <span className="revision-chip">
          {canCreate ? "کارپوشه PPC" : "کارپوشه مجری"}
        </span>
      </div>
      {canCreate && (
        <form className="panel production-plan-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>خردکردن و ابلاغ برنامه</h3>
              <p>
                جمع ابلاغ‌ها نمی‌تواند از هدف برنامه ماهانه بیشتر شود و نسخه BOM
                هر ابلاغ ثابت می‌ماند.
              </p>
            </div>
          </div>
          <div className="fields three">
            <label>
              محصول از برنامه ماهانه
              <select
                value={selectedPlan?.id || ""}
                onChange={(event) => setSelectedPlanId(event.target.value)}
                required
              >
                <option value="">انتخاب برنامه</option>
                {activePlans.map((plan) => (
                  <option value={plan.id} key={plan.id}>
                    {plan.productName} · {plan.planMonth} · هدف{" "}
                    {formatNumber(plan.targetCount)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              BOM مصرفی
              <select
                name="bomRevisionId"
                required
                disabled={!matchingRevisions.length}
              >
                <option value="">
                  {matchingRevisions.length ? "انتخاب BOM" : "BOM تعریف نشده"}
                </option>
                {matchingRevisions.map((revision) => (
                  <option value={revision.id} key={revision.id}>
                    {revision.bomName || `BOM ${revision.revisionNo}`}
                  </option>
                ))}
              </select>
            </label>
            <JalaliDatePicker
              label="تاریخ اجرا"
              name="workDate"
              defaultValue={toJalaliString(new Date())}
            />
          </div>
          <div className="fields two">
            <label htmlFor="production-order-target-count">
              تعداد این ابلاغ
              <IntegerInput
                id="production-order-target-count"
                name="targetCount"
                min={1}
                placeholder="مثلاً ۲٬۵۰۰"
                required
              />
            </label>
            <label>
              مجری تولید
              <select
                name="responsibleName"
                defaultValue={
                  executors.find((person) => person.username === "yazdan")
                    ?.displayName || ""
                }
                required
              >
                <option value="">انتخاب مجری</option>
                {executors.map((person) => (
                  <option key={person.id}>{person.displayName}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="full-field note-field">
            توضیحات ابلاغ
            <textarea
              name="notes"
              placeholder="اولویت، شیفت یا توضیح اجرایی PPC"
            />
          </label>
          <OperationFeedback error={error} message={message} />
          <div className="form-actions">
            <button
              className="primary"
              disabled={
                saving ||
                !activePlans.length ||
                !matchingRevisions.length ||
                !executors.length
              }
            >
              {saving ? "در حال ثبت…" : "ثبت و ابلاغ به مجری"}
            </button>
          </div>
        </form>
      )}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>{canCreate ? "ابلاغ‌های ثبت‌شده" : "ابلاغ‌های اجرایی من"}</h3>
            <p>
              {canCreate
                ? "هر ابلاغ تا ثبت انجام واقعی باز می‌ماند؛ ابلاغ‌های بسته در آرشیو پرونده تولید هستند."
                : "فقط ابلاغ‌های بازِ خودتان دیده می‌شود؛ ریز BOM فقط برای مشاهده است."}
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(visibleOrders.length)} ابلاغ
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>کد ابلاغ</th>
                <th>تاریخ اجرا</th>
                <th>محصول</th>
                <th>ریز BOM</th>
                <th>تعداد</th>
                <th>مجری</th>
                <th>وضعیت / انجام</th>
              </tr>
            </thead>
            <tbody>
              {visibleOrders.length ? (
                visibleOrders.map((order) => {
                  const timing = !order.completedDate
                    ? ""
                    : order.completedDate === order.workDate
                      ? "طبق برنامه"
                      : order.completedDate < order.workDate
                        ? "زودتر از برنامه"
                        : "دیرتر از برنامه";
                  return (
                    <tr key={order.id}>
                      <td>
                        <b>{order.orderCode}</b>
                        <small className="table-subline">
                          {order.planCode}
                        </small>
                      </td>
                      <td>{order.workDate}</td>
                      <td>{order.productName}</td>
                      <td>
                        <details>
                          <summary>BOM {order.bomRevisionNo}</summary>
                          <ul className="bom-preview">
                            {lines
                              .filter(
                                (line) =>
                                  line.bomRevisionId === order.bomRevisionId,
                              )
                              .map((line) => (
                                <li key={line.id}>
                                  {line.itemName} · {line.quantity}
                                  {line.unit ? ` ${line.unit}` : ""}
                                </li>
                              ))}
                          </ul>
                        </details>
                      </td>
                      <td>{formatNumber(order.targetCount)}</td>
                      <td>{order.responsibleName}</td>
                      <td>
                        {order.status === "released" ? (
                          canClose ? (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void closeOrder(order.id)}
                            >
                              ✓ ثبت انجام
                            </button>
                          ) : (
                            <span className="status active">در اجرا</span>
                          )
                        ) : (
                          <span className="status done">
                            انجام: {order.completedDate || "تاریخ ثبت نشده"}
                            <small className="table-subline">{timing}</small>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    {canCreate
                      ? "هنوز ابلاغی ثبت نشده است."
                      : "ابلاغ باز برای شما وجود ندارد."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}

function parseBomQuantity(value: string) {
  const normalized = value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٫,]/g, ".")
    .trim();
  // مقدارهای BOM معمولاً همراه واحد ثبت شده‌اند: «۸ عدد»، «۴۸٫۳۱ گرم» یا «۱/۷۲».
  // Number("۸ عدد") صفر می‌شد و باعث می‌شد MRP فقط چند ردیف کسری را ببیند.
  const fraction = normalized.match(/(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (fraction)
    return Number(fraction[2]) ? Number(fraction[1]) / Number(fraction[2]) : 0;
  const number = normalized.match(/-?\d+(?:\.\d+)?/);
  return number ? Number(number[0]) || 0 : 0;
}

function bomLineUnit(line: BomLine, catalogItems: InventoryCatalogItem[] = []) {
  const linked = catalogItems.find((item) => item.id === line.catalogItemId);
  if (linked?.baseUnit?.trim()) return linked.baseUnit.trim();
  if (line.unit?.trim()) return line.unit.trim();
  const quantity = line.quantity || "";
  if (/گرم|g\b/i.test(quantity)) return "گرم";
  if (/کیلو|kg\b/i.test(quantity)) return "کیلوگرم";
  if (/رول/i.test(quantity)) return "رول";
  if (/بسته/i.test(quantity)) return "بسته";
  if (/cc|سی\s*سی/i.test(quantity)) return "cc";
  return "عدد";
}

function normalizeMaterialKey(value: string) {
  return value
    .toLowerCase()
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replaceAll("‌", " ")
    .replace(/تیکه/g, "تکه")
    .replace(/پلی\s*کربنات|polycarbonate/g, "pc")
    .replace(/[^a-z0-9آ-ی]+/g, "");
}

function normalizeMaterialUnit(value: string) {
  const unit = value.toLowerCase().replaceAll("‌", " ").trim();
  if (/کیلو|kg/.test(unit)) return "kg";
  if (/گرم|\bg\b/.test(unit)) return "g";
  if (/سی\s*سی|\bcc\b/.test(unit)) return "cc";
  if (/رول/.test(unit)) return "roll";
  if (/بسته/.test(unit)) return "pack";
  return "count";
}

function convertMaterialQuantity(
  value: number,
  fromUnit: string,
  toUnit: string,
) {
  const from = normalizeMaterialUnit(fromUnit);
  const to = normalizeMaterialUnit(toUnit);
  if (from === to || !value) return value;
  if (from === "kg" && to === "g") return value * 1000;
  if (from === "g" && to === "kg") return value / 1000;
  return value;
}

function calculateMaterialNeeds(
  plans: ProductionPlanRecord[],
  products: CatalogProduct[],
  revisions: BomRevision[],
  lines: BomLine[],
  items: InventoryItem[],
  catalogItems: InventoryCatalogItem[] = [],
) {
  const grouped = new Map<
    string,
    {
      itemName: string;
      unit: string;
      required: number;
      plans: string[];
      products: string[];
      itemCodes: string[];
      catalogItemIds: string[];
    }
  >();
  for (const plan of plans.filter((item) => item.status === "active")) {
    const product = catalogProductForPlan(products, plan.productName);
    const revision = revisions
      .filter((item) => item.productId === product?.id)
      .sort(
        (a, b) =>
          (a.status === "active" ? -1 : 0) - (b.status === "active" ? -1 : 0) ||
          b.revisionNo - a.revisionNo,
      )[0];
    if (!revision) continue;
    for (const line of lines.filter(
      (item) => item.bomRevisionId === revision.id,
    )) {
      const perUnit = parseBomQuantity(line.quantity);
      if (!perUnit) continue;
      const unit = bomLineUnit(line, catalogItems);
      const catalogItemId = line.catalogItemId?.trim() || "";
      const key = catalogItemId
        ? `catalog-${catalogItemId}-${normalizeMaterialKey(unit)}`
        : `unlinked-${normalizeMaterialKey(line.itemName)}-${normalizeMaterialKey(line.itemCode)}-${normalizeMaterialKey(unit)}`;
      const current = grouped.get(key) || {
        itemName: line.itemName,
        unit,
        required: 0,
        plans: [],
        products: [],
        itemCodes: [],
        catalogItemIds: [],
      };
      current.required += perUnit * Number(plan.targetCount || 0);
      if (!current.plans.includes(plan.planCode))
        current.plans.push(plan.planCode);
      if (!current.products.includes(plan.productName))
        current.products.push(plan.productName);
      if (
        line.itemCode?.trim() &&
        !current.itemCodes.includes(line.itemCode.trim())
      )
        current.itemCodes.push(line.itemCode.trim());
      if (catalogItemId && !current.catalogItemIds.includes(catalogItemId))
        current.catalogItemIds.push(catalogItemId);
      grouped.set(key, current);
    }
  }
  return Array.from(grouped.values())
    .map((need) => {
      const matchingItems = need.catalogItemIds.length
        ? items.filter((item) =>
            need.catalogItemIds.includes(item.catalogItemId),
          )
        : [];
      const stock = matchingItems.reduce(
        (sum, item) =>
          sum +
          convertMaterialQuantity(
            Number(item.currentQty || 0),
            item.unit,
            need.unit,
          ),
        0,
      );
      const key = `${need.itemName}-${need.unit}`;
      // PPC برای تصمیم تامین با عدد کامل نمایش داده می‌شود؛ هیچ اعشاری به کاربر نشان نمی‌دهیم.
      // کسری از مقدار واقعی محاسبه و سپس رو به بالا گرد می‌شود تا مقدار خرید کمتر از نیاز نشود.
      const needed = Math.ceil(need.required);
      const onHand = Math.ceil(stock);
      const shortage = Math.ceil(Math.max(0, need.required - stock));
      const matchedCatalog = catalogItems.filter((item) =>
        need.catalogItemIds.includes(item.id),
      );
      const displayItemName =
        matchedCatalog.length === 1 ? matchedCatalog[0].name : need.itemName;
      return {
        ...need,
        itemName: displayItemName,
        required: needed,
        stock: onHand,
        shortage,
        needed,
        onHand,
        isMapped: need.catalogItemIds.length > 0,
        catalogCodes: matchedCatalog.map((item) => item.code),
        matchedInventory: Array.from(
          new Set(matchingItems.map((item) => item.itemName)),
        ).slice(0, 4),
        plan: { id: key, productName: need.products.join("، ") },
        line: { id: key, itemName: displayItemName, unit: need.unit },
      };
    })
    .sort(
      (a, b) =>
        b.shortage - a.shortage || a.itemName.localeCompare(b.itemName, "fa"),
    );
}

function isAssemblyBomLine(line: BomLine) {
  const value = `${line.section} ${line.itemName}`;
  return !/مواد اولیه|تزریق|پلیمر|گرانول|مستربچ|پیگمنت|مصرفی|بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek/i.test(
    value,
  );
}

function CleanroomRequestsView({
  currentUser,
  orders,
  bomLines,
  warehouses,
  inventoryItems,
  requests,
  history,
  onChanged,
}: {
  currentUser: FactoryUser;
  orders: ProductionOrder[];
  bomLines: BomLine[];
  warehouses: Warehouse[];
  inventoryItems: InventoryItem[];
  requests: CleanroomMaterialRequest[];
  history: CleanroomRequestHistory[];
  onChanged: () => Promise<void>;
}) {
  const openOrders = orders.filter(
    (order) =>
      order.status === "released" &&
      !requests.some(
        (request) =>
          request.productionOrderId === order.id &&
          request.status !== "cancelled",
      ),
  );
  const [orderId, setOrderId] = useState("");
  const [selectedLineIds, setSelectedLineIds] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [deliveryDraft, setDeliveryDraft] = useState<
    Record<string, { inventoryItemId: string; quantity: string }>
  >({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedOrder = openOrders.find((order) => order.id === orderId);
  const suggestedLines = bomLines.filter(
    (line) =>
      line.bomRevisionId === selectedOrder?.bomRevisionId &&
      isAssemblyBomLine(line),
  );
  const cleanroom =
    warehouses.find((warehouse) => warehouse.code === "WH-CLEAN") ||
    warehouses.find((warehouse) => warehouse.warehouseType === "cleanroom");
  const cleanroomItems = inventoryItems.filter(
    (item) => item.warehouseId === cleanroom?.id,
  );
  const canCreate = /سرپرست تولید|کمک.?سرپرست تولید/.test(
    currentUser.roleTitle,
  );
  const canDeliver =
    currentUser.roleTitle.includes("انبار کلین‌روم") ||
    currentUser.roleTitle.includes("سرپرست انبارها");

  const chooseOrder = (id: string) => {
    setOrderId(id);
    const order = openOrders.find((item) => item.id === id);
    const lines = bomLines.filter(
      (line) =>
        line.bomRevisionId === order?.bomRevisionId && isAssemblyBomLine(line),
    );
    setSelectedLineIds(lines.map((line) => line.id));
    setQuantities(
      Object.fromEntries(
        lines.map((line) => [
          line.id,
          String(
            Math.round(
              parseBomQuantity(line.quantity) *
                Number(order?.targetCount || 0) *
                1000,
            ) / 1000,
          ),
        ]),
      ),
    );
  };

  const createRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/cleanroom-material-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          productionOrderId: orderId,
          neededDate: form.get("neededDate"),
          notes: form.get("notes"),
          lines: selectedLineIds.map((bomLineId) => ({
            bomLineId,
            requestedQty: quantities[bomLineId],
          })),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت درخواست انجام نشد.");
      setMessage("درخواست قطعات کلین‌روم ثبت و برای مسئول انبار ارسال شد.");
      setOrderId("");
      await onChanged();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "ثبت درخواست انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const deliver = async (request: CleanroomMaterialRequest) => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const fulfillments = request.lines.map((line) => ({
        lineId: line.id,
        inventoryItemId: deliveryDraft[line.id]?.inventoryItemId || "",
        quantity: deliveryDraft[line.id]?.quantity || "",
      }));
      const response = await fetch("/api/cleanroom-material-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deliver",
          requestId: request.id,
          deliveryDate: toJalaliString(new Date()),
          fulfillments,
          comment: "تحویل دستی قطعات به مونتاژ",
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت تحویل انجام نشد.");
      setMessage("مقدار تحویل ثبت و موجودی کلین‌روم به‌روزرسانی شد.");
      setDeliveryDraft({});
      await onChanged();
    } catch (deliveryError) {
      setError(
        deliveryError instanceof Error
          ? deliveryError.message
          : "ثبت تحویل انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const statusLabel: Record<string, string> = {
    requested: "در انتظار تحویل",
    partially_delivered: "تحویل ناقص",
    delivered: "تحویل کامل",
    cancelled: "لغو شده",
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">اتصال BOM، دستور تولید و موجودی</p>
          <h1>درخواست قطعات از انبار کلین‌روم</h1>
          <p className="muted">
            سرپرست تولید درخواست را از روی BOM می‌سازد؛ مسئول کلین‌روم قلم واقعی
            موجودی و تعداد تحویلی را دستی ثبت می‌کند.
          </p>
        </div>
        <span className="revision-chip">
          {canCreate
            ? "ثبت درخواست"
            : canDeliver
              ? "کارپوشه تحویل"
              : "مشاهده مدیریتی"}
        </span>
      </div>
      {canCreate && (
        <form className="panel production-plan-form" onSubmit={createRequest}>
          <div className="panel-head">
            <div>
              <h3>درخواست جدید مونتاژ</h3>
              <p>
                اقلام غیرمونتاژی مثل پلیمر، مواد تزریق و بسته‌بندی از پیشنهاد
                خودکار کنار گذاشته شده‌اند.
              </p>
            </div>
          </div>
          <div className="fields two">
            <label>
              دستور تولید
              <select
                value={orderId}
                onChange={(event) => chooseOrder(event.target.value)}
                required
              >
                <option value="">انتخاب دستور باز</option>
                {openOrders.map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.orderCode} · {order.productName} ·{" "}
                    {formatNumber(order.targetCount)} عدد · BOM{" "}
                    {order.bomRevisionNo}
                  </option>
                ))}
              </select>
            </label>
            <JalaliDatePicker
              label="تاریخ نیاز"
              name="neededDate"
              defaultValue={toJalaliString(new Date())}
            />
          </div>
          {selectedOrder && (
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>انتخاب</th>
                    <th>ماژول / گروه</th>
                    <th>قطعه</th>
                    <th>کد</th>
                    <th>مصرف BOM</th>
                    <th>تعداد درخواستی</th>
                  </tr>
                </thead>
                <tbody>
                  {suggestedLines.length ? (
                    suggestedLines.map((line) => (
                      <tr key={line.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedLineIds.includes(line.id)}
                            onChange={(event) =>
                              setSelectedLineIds((ids) =>
                                event.target.checked
                                  ? [...ids, line.id]
                                  : ids.filter((id) => id !== line.id),
                              )
                            }
                          />
                        </td>
                        <td>{line.section || "—"}</td>
                        <td>
                          <b>{line.itemName}</b>
                        </td>
                        <td>{line.itemCode || "—"}</td>
                        <td>
                          {line.quantity} {line.unit}
                        </td>
                        <td>
                          <input
                            className="table-input"
                            type="number"
                            min="0.001"
                            step="0.001"
                            value={quantities[line.id] || ""}
                            onChange={(event) =>
                              setQuantities((values) => ({
                                ...values,
                                [line.id]: event.target.value,
                              }))
                            }
                            disabled={!selectedLineIds.includes(line.id)}
                          />
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="empty-cell">
                        در BOM این دستور، ردیف مونتاژی قابل پیشنهاد پیدا نشد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <label className="full-field note-field">
            توضیحات درخواست
            <textarea name="notes" placeholder="اولویت یا توضیح مونتاژ" />
          </label>
          <div className="form-actions">
            <button
              className="primary"
              disabled={saving || !selectedLineIds.length}
            >
              {saving ? "در حال ثبت…" : "ارسال درخواست به کلین‌روم"}
            </button>
          </div>
        </form>
      )}
      {error && <div className="form-error">{error}</div>}
      {message && <div className="profile-success">{message}</div>}
      <div className="request-board">
        {requests.map((request) => (
          <article className="panel table-panel" key={request.id}>
            <div className="panel-head">
              <div>
                <h3>
                  {request.requestNo} · {request.productName}
                </h3>
                <p>
                  {request.orderCode} · نیاز: {request.neededDate} ·
                  درخواست‌کننده: {request.requestedByName}
                </p>
              </div>
              <span
                className={`status ${request.status === "delivered" ? "done" : "active"}`}
              >
                {statusLabel[request.status]}
              </span>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>قطعه</th>
                    <th>درخواست</th>
                    <th>تحویل‌شده</th>
                    <th>مصرف مونتاژ</th>
                    {canDeliver && request.status !== "delivered" && (
                      <>
                        <th>قلم موجودی کلین‌روم</th>
                        <th>تحویل جدید</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {request.lines.map((line) => {
                    const remaining = Math.max(
                      0,
                      Number(line.requestedQty) - Number(line.deliveredQty),
                    );
                    const usable = Math.max(
                      0,
                      Number(line.deliveredQty) - Number(line.consumedQty || 0),
                    );
                    const automaticItem = cleanroomItems.find(
                      (item) =>
                        item.itemName.includes(line.itemName) ||
                        line.itemName.includes(item.itemName),
                    );
                    const draft = deliveryDraft[line.id] || {
                      inventoryItemId: automaticItem?.id || "",
                      quantity: "",
                    };
                    return (
                      <tr key={line.id}>
                        <td>{line.section || "—"}</td>
                        <td>
                          <b>{line.itemName}</b>
                          <small className="table-subline">
                            {line.itemCode || "بدون کد"}
                          </small>
                        </td>
                        <td>
                          {formatNumber(line.requestedQty)} {line.unit}
                        </td>
                        <td>
                          {formatNumber(line.deliveredQty)}
                          <small className="table-subline">
                            مانده تحویل: {formatNumber(remaining)}
                          </small>
                        </td>
                        <td>
                          {formatNumber(line.consumedQty || 0)}
                          <small className="table-subline">
                            قابل مصرف: {formatNumber(usable)}
                          </small>
                        </td>
                        {canDeliver && request.status !== "delivered" && (
                          <>
                            <td>
                              <select
                                value={draft.inventoryItemId}
                                onChange={(event) =>
                                  setDeliveryDraft((all) => ({
                                    ...all,
                                    [line.id]: {
                                      ...draft,
                                      inventoryItemId: event.target.value,
                                    },
                                  }))
                                }
                              >
                                <option value="">انتخاب قلم واقعی</option>
                                {cleanroomItems.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.itemName} · موجودی{" "}
                                    {formatNumber(item.currentQty)} {item.unit}{" "}
                                    · Lot {item.lotNumber || "—"}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <input
                                className="table-input"
                                type="number"
                                min="0"
                                max={remaining}
                                step="0.001"
                                value={draft.quantity}
                                onChange={(event) =>
                                  setDeliveryDraft((all) => ({
                                    ...all,
                                    [line.id]: {
                                      ...draft,
                                      quantity: event.target.value,
                                    },
                                  }))
                                }
                                placeholder={String(remaining)}
                              />
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {canDeliver && request.status !== "delivered" && (
              <div className="form-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={saving}
                  onClick={() => void deliver(request)}
                >
                  ثبت تحویل دستی
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>تاریخچه درخواست و تحویل</h3>
            <p>هر ثبت و تحویل با کاربر و زمان نگهداری می‌شود.</p>
          </div>
          <span className="badge blue">
            {formatNumber(history.length)} رویداد
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>زمان</th>
                <th>درخواست</th>
                <th>عملیات</th>
                <th>شرح</th>
                <th>کاربر</th>
              </tr>
            </thead>
            <tbody>
              {history.length ? (
                history.slice(0, 100).map((entry) => (
                  <tr key={entry.id}>
                    <td>{normalizeJalaliDate(entry.createdAt)}</td>
                    <td>
                      {requests.find(
                        (request) => request.id === entry.requestId,
                      )?.requestNo || "—"}
                    </td>
                    <td>
                      {entry.action === "created"
                        ? "ثبت درخواست"
                        : entry.action === "delivered"
                          ? "تحویل کامل"
                          : "تحویل ناقص"}
                    </td>
                    <td>{entry.detail}</td>
                    <td>{entry.createdByName}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    هنوز رویدادی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}

function isPackagingBomLine(line: BomLine) {
  return /بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek|پاکت/i.test(
    `${line.section} ${line.itemName}`,
  );
}

function PackagingView({
  currentUser,
  sources,
  batches,
  bomLines,
  warehouses,
  inventoryItems,
  onChanged,
}: {
  currentUser: FactoryUser;
  sources: PackagingSource[];
  batches: PackagingBatch[];
  bomLines: BomLine[];
  warehouses: Warehouse[];
  inventoryItems: InventoryItem[];
  onChanged: () => Promise<void>;
}) {
  const availableSources = sources.filter(
    (source) =>
      Number(source.remainingReleaseQty) > 0 && Number(source.currentQty) > 0,
  );
  const [sourceId, setSourceId] = useState("");
  const [packedQty, setPackedQty] = useState(0);
  const [scrapQty, setScrapQty] = useState(0);
  const [draft, setDraft] = useState<
    Record<string, { inventoryItemId: string; quantity: string }>
  >({});
  const [authenticityBatchId, setAuthenticityBatchId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedSource = availableSources.find(
    (source) => source.id === sourceId,
  );
  const packagingLines = bomLines.filter(
    (line) =>
      line.bomRevisionId === selectedSource?.bomRevisionId &&
      isPackagingBomLine(line),
  );
  const packagingWarehouse = warehouses.find(
    (warehouse) => warehouse.code === "WH-PACK",
  );
  const packagingItems = inventoryItems.filter(
    (item) =>
      item.warehouseId === packagingWarehouse?.id &&
      item.id !== selectedSource?.sourceInventoryItemId &&
      Number(item.currentQty) > 0,
  );
  const canCreate =
    currentUser.roleTitle.includes("بسته‌بندی") &&
    userCan(currentUser, "packaging", "record");
  const authenticityBatch = batches.find(
    (batch) => batch.id === authenticityBatchId,
  );
  const printAuthenticityRequest = () => {
    if (authenticityBatch) window.setTimeout(() => window.print(), 50);
  };

  const chooseSource = (id: string) => {
    setSourceId(id);
    setPackedQty(0);
    setScrapQty(0);
    setDraft({});
    setError("");
  };
  const updatePackedQty = (value: number) => {
    const safeValue = Math.max(0, value);
    setPackedQty(safeValue);
    setDraft((current) =>
      Object.fromEntries(
        packagingLines.map((line) => [
          line.id,
          {
            inventoryItemId: current[line.id]?.inventoryItemId || "",
            quantity: String(
              Math.round(parseBomQuantity(line.quantity) * safeValue * 1000) /
                1000,
            ),
          },
        ]),
      ),
    );
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/packaging-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceReleaseId: sourceId,
          packagingDate: form.get("packagingDate"),
          finalLot: form.get("finalLot"),
          packagingCounter: form.get("packagingCounter"),
          deliveredQty: form.get("deliveredQty"),
          boxConsumedQty: form.get("boxConsumedQty"),
          boxScrapQty: form.get("boxScrapQty"),
          cartonConsumedQty: form.get("cartonConsumedQty"),
          cartonScrapQty: form.get("cartonScrapQty"),
          packedQty,
          scrapQty,
          notes: form.get("notes"),
          consumptions: packagingLines.map((line) => ({
            bomLineId: line.id,
            inventoryItemId: draft[line.id]?.inventoryItemId || "",
            quantity: draft[line.id]?.quantity || "",
          })),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت بسته‌بندی انجام نشد.");
      setMessage("بچ بسته‌بندی ثبت شد و خروجی برای QC نهایی ارسال گردید.");
      setSourceId("");
      setPackedQty(0);
      setScrapQty(0);
      setDraft({});
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت بسته‌بندی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const statusLabel: Record<string, string> = {
    pending_qc: "در انتظار QC نهایی",
    qc_approved: "تأیید QC؛ آماده انبار نهایی",
    qc_rejected: "رد QC",
    received: "وارد محصول نهایی شد",
    pending_final_qc: "در انتظار QC نهایی",
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تکمیل محصول و ردیابی Lot</p>
          <h1>ثبت بسته‌بندی محصول</h1>
          <p className="muted">
            محصول مونتاژشده از بچ دریافت‌شده انتخاب می‌شود؛ مصرف تایوک، لیبل،
            جعبه و کارتن از موجودی واقعی کم و خروجی برای QC نهایی ارسال می‌شود.
          </p>
        </div>
        <span className="revision-chip">
          {canCreate ? "ثبت خانم دانش" : "مشاهده مدیریتی"}
        </span>
      </div>
      {canCreate && (
        <form className="panel production-plan-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>بچ بسته‌بندی جدید</h3>
              <p>
                منبع فقط بچ مونتاژی است که QC شده و وارد انبار بسته‌بندی شده
                باشد.
              </p>
            </div>
          </div>
          <div className="fields four">
            <label>
              بچ مونتاژ دریافت‌شده
              <select
                value={sourceId}
                onChange={(event) => chooseSource(event.target.value)}
                required
              >
                <option value="">انتخاب بچ</option>
                {availableSources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.releaseNo} · {source.productName} · Lot{" "}
                    {source.lotNumber} · مانده{" "}
                    {formatNumber(
                      Math.min(source.remainingReleaseQty, source.currentQty),
                    )}
                  </option>
                ))}
              </select>
            </label>
            <JalaliDatePicker
              label="تاریخ بسته‌بندی"
              name="packagingDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              کانتر بسته‌بندی
              <input name="packagingCounter" />
            </label>
            <label>
              Lot محصول نهایی
              <input
                key={selectedSource?.id || "no-source"}
                name="finalLot"
                defaultValue={selectedSource?.lotNumber || ""}
                required
              />
            </label>
          </div>
          <div className="fields four">
            <label>
              تعداد تحویلی از مونتاژ
              <input
                name="deliveredQty"
                type="number"
                min="1"
                defaultValue={selectedSource?.remainingReleaseQty || ""}
                required
              />
            </label>
            <label>
              تعداد بسته‌بندی‌شده
              <input
                type="number"
                min="1"
                max={
                  selectedSource
                    ? Math.min(
                        selectedSource.remainingReleaseQty,
                        selectedSource.currentQty,
                      )
                    : undefined
                }
                value={packedQty || ""}
                onChange={(event) =>
                  updatePackedQty(Number(event.target.value))
                }
                required
              />
            </label>
            <label>
              ضایعات بسته‌بندی
              <input
                type="number"
                min="0"
                value={scrapQty || ""}
                onChange={(event) =>
                  setScrapQty(Math.max(0, Number(event.target.value)))
                }
              />
            </label>
            <label>
              نسخه BOM
              <input
                value={
                  selectedSource ? `BOM ${selectedSource.bomRevisionNo}` : "—"
                }
                disabled
              />
            </label>
          </div>
          <div className="fields four">
            <label>
              جعبه مصرفی
              <input name="boxConsumedQty" type="number" min="0" />
            </label>
            <label>
              ضایعات جعبه
              <input name="boxScrapQty" type="number" min="0" />
            </label>
            <label>
              کارتن مصرفی
              <input name="cartonConsumedQty" type="number" min="0" />
            </label>
            <label>
              ضایعات کارتن
              <input name="cartonScrapQty" type="number" min="0" />
            </label>
          </div>
          {selectedSource && (
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>قلم BOM</th>
                    <th>مصرف استاندارد</th>
                    <th>قلم واقعی انبار بسته‌بندی</th>
                    <th>مصرف واقعی</th>
                  </tr>
                </thead>
                <tbody>
                  {packagingLines.length ? (
                    packagingLines.map((line) => {
                      const row = draft[line.id] || {
                        inventoryItemId: "",
                        quantity: "",
                      };
                      return (
                        <tr key={line.id}>
                          <td>{line.section}</td>
                          <td>
                            <b>{line.itemName}</b>
                            <small className="table-subline">
                              {line.itemCode || "بدون کد"}
                            </small>
                          </td>
                          <td>
                            {line.quantity} {line.unit}
                          </td>
                          <td>
                            <select
                              value={row.inventoryItemId}
                              onChange={(event) =>
                                setDraft((all) => ({
                                  ...all,
                                  [line.id]: {
                                    ...row,
                                    inventoryItemId: event.target.value,
                                  },
                                }))
                              }
                              required
                            >
                              <option value="">انتخاب موجودی</option>
                              {packagingItems.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.itemName} · Lot {item.lotNumber || "—"}{" "}
                                  · مانده {formatNumber(item.currentQty)}{" "}
                                  {item.unit}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input
                              className="table-input"
                              type="number"
                              min="0.001"
                              step="0.001"
                              value={row.quantity}
                              onChange={(event) =>
                                setDraft((all) => ({
                                  ...all,
                                  [line.id]: {
                                    ...row,
                                    quantity: event.target.value,
                                  },
                                }))
                              }
                              required
                            />
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={5} className="empty-cell">
                        در BOM این محصول اقلام بسته‌بندی تعریف نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <label className="full-field note-field">
            توضیحات
            <textarea
              name="notes"
              placeholder="مغایرت چاپ، لیبل، جعبه یا توضیحات بچ"
            />
          </label>
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button
              className="primary"
              disabled={
                saving ||
                !selectedSource ||
                !packedQty ||
                !packagingLines.length
              }
            >
              {saving ? "در حال ثبت…" : "ثبت و ارسال برای QC نهایی"}
            </button>
          </div>
        </form>
      )}
      {error && !canCreate && <div className="form-error">{error}</div>}
      {message && <div className="profile-success">{message}</div>}
      <article className="panel authenticity-action no-print">
        <div className="panel-head">
          <div>
            <h3>درخواست و چاپ اصالت</h3>
            <p>
              پس از ثبت بچ بسته‌بندی، بچ و Lot را انتخاب و درخواست برچسب اصالت
              را چاپ کنید.
            </p>
          </div>
        </div>
        <div className="fields two">
          <label>
            بچ بسته‌بندی
            <select
              value={authenticityBatchId}
              onChange={(event) => setAuthenticityBatchId(event.target.value)}
            >
              <option value="">انتخاب بچ</option>
              {batches.map((batch) => (
                <option value={batch.id} key={batch.id}>
                  {batch.batchNo} · {batch.productName} · Lot {batch.finalLot}
                </option>
              ))}
            </select>
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="primary"
              disabled={!authenticityBatch}
              onClick={printAuthenticityRequest}
            >
              چاپ درخواست اصالت
            </button>
          </div>
        </div>
      </article>
      {authenticityBatch && (
        <article className="authenticity-print">
          <h1>درخواست چاپ برچسب اصالت کالا</h1>
          <dl>
            <div>
              <dt>محصول</dt>
              <dd>{authenticityBatch.productName}</dd>
            </div>
            <div>
              <dt>بچ بسته‌بندی</dt>
              <dd>{authenticityBatch.batchNo}</dd>
            </div>
            <div>
              <dt>Lot محصول نهایی</dt>
              <dd>{authenticityBatch.finalLot}</dd>
            </div>
            <div>
              <dt>تعداد</dt>
              <dd>{formatNumber(authenticityBatch.packedQty)} عدد</dd>
            </div>
            <div>
              <dt>تاریخ بسته‌بندی</dt>
              <dd>{authenticityBatch.packagingDate}</dd>
            </div>
            <div>
              <dt>درخواست‌کننده</dt>
              <dd>{currentUser.displayName}</dd>
            </div>
          </dl>
          <p>امضای درخواست‌کننده: ....................</p>
          <p>تأیید و تحویل لیبل: ....................</p>
        </article>
      )}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>سوابق بچ‌های بسته‌بندی</h3>
            <p>
              مصرف اقلام، Lot اولیه و نهایی و وضعیت QC غیرقابل حذف نگهداری
              می‌شود.
            </p>
          </div>
          <span className="badge blue">{formatNumber(batches.length)} بچ</span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>بچ</th>
                <th>محصول / BOM</th>
                <th>Lot اولیه → نهایی</th>
                <th>سالم / ضایعات</th>
                <th>اقلام مصرفی</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {batches.length ? (
                batches.map((batch) => (
                  <tr key={batch.id}>
                    <td>
                      <b>{batch.batchNo}</b>
                      <small className="table-subline">
                        {batch.packagingDate}
                      </small>
                    </td>
                    <td>
                      {batch.productName}
                      <small className="table-subline">
                        BOM {batch.bomRevisionNo}
                      </small>
                    </td>
                    <td>
                      {batch.sourceLot} → <b>{batch.finalLot}</b>
                    </td>
                    <td className="green-text">
                      {formatNumber(batch.packedQty)}
                      <small className="table-subline red-text">
                        ضایعات: {formatNumber(batch.scrapQty)}
                      </small>
                    </td>
                    <td>
                      {batch.consumptions
                        .map(
                          (item) =>
                            `${item.itemName}: ${formatNumber(item.quantity)} ${item.unit}`,
                        )
                        .join("، ")}
                    </td>
                    <td>{batch.createdByName}</td>
                    <td>
                      <span
                        className={`status ${batch.status === "received" ? "done" : batch.status === "qc_rejected" ? "pending" : "active"}`}
                      >
                        {statusLabel[batch.status] || batch.status}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    هنوز بچ بسته‌بندی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}

function SterileDispatchView({
  items,
  dispatches,
  canCreate,
  onChanged,
}: {
  items: InventoryItem[];
  dispatches: SterileDispatch[];
  canCreate: boolean;
  onChanged: () => Promise<void>;
}) {
  const [itemId, setItemId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedItem = items.find((item) => item.id === itemId);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/sterile-dispatches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inventoryItemId: itemId,
          quantity: form.get("quantity"),
          dispatchDate: form.get("dispatchDate"),
          dispatchTime: form.get("dispatchTime"),
          destinationName: form.get("destinationName"),
          waybillNo: form.get("waybillNo"),
          recipientName: form.get("recipientName"),
          driverName: form.get("driverName"),
          vehiclePlate: form.get("vehiclePlate"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت خروج از کارخانه انجام نشد.");
      formElement.reset();
      setItemId("");
      setMessage(
        "حواله خروج ثبت شد؛ موجودی محصول نهایی کاهش یافت و گردش کارخانه برای این مقدار پایان یافت.",
      );
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت خروج از کارخانه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">آخرین مرحله گردش داخل کارخانه</p>
          <h1>خروج محصول نهایی برای استریل</h1>
          <p className="muted">
            این فرم فقط خروج از کارخانه را ثبت می‌کند. پیگیری، برگشت و نتیجه
            استریل در دفتر مرکزی انجام می‌شود.
          </p>
        </div>
        <span className="revision-chip">پایان گردش کارخانه</span>
      </div>
      {canCreate && (
        <form className="panel production-plan-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>حواله خروج جدید</h3>
              <p>
                محصول فقط از موجودی تأییدشده انبار محصول نهایی و بر اساس Lot
                انتخاب می‌شود.
              </p>
            </div>
          </div>
          <div className="fields three">
            <label>
              محصول و Lot
              <select
                value={itemId}
                onChange={(event) => setItemId(event.target.value)}
                required
              >
                <option value="">انتخاب موجودی محصول نهایی</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.itemName} · Lot {item.lotNumber || "—"} · موجودی{" "}
                    {formatNumber(item.currentQty)} {item.unit}
                  </option>
                ))}
              </select>
            </label>
            <label>
              تعداد خروج
              <input
                name="quantity"
                type="number"
                min={selectedItem?.unit === "عدد" ? 1 : 0.001}
                max={selectedItem?.currentQty}
                step={selectedItem?.unit === "عدد" ? 1 : 0.001}
                required
              />
            </label>
            <JalaliDatePicker
              label="تاریخ خروج"
              name="dispatchDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              ساعت خروج
              <input name="dispatchTime" type="time" />
            </label>
            <label>
              مقصد استریل
              <input
                name="destinationName"
                placeholder="نام مرکز استریل"
                required
              />
            </label>
            <label>
              تحویل‌گیرنده
              <input
                name="recipientName"
                placeholder="نام شخص یا شرکت حمل"
                required
              />
            </label>
          </div>
          <div className="fields three">
            <label>
              شماره حواله / بارنامه
              <input name="waybillNo" />
            </label>
            <label>
              نام راننده
              <input name="driverName" />
            </label>
            <label>
              پلاک خودرو
              <input name="vehiclePlate" />
            </label>
          </div>
          <label className="full-field note-field">
            توضیحات
            <textarea
              name="notes"
              placeholder="شرایط تحویل، تعداد کارتن یا توضیح تکمیلی"
            />
          </label>
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button className="primary" disabled={saving || !selectedItem}>
              {saving ? "در حال ثبت…" : "ثبت خروج و کسر موجودی"}
            </button>
          </div>
        </form>
      )}
      {error && !canCreate && <div className="form-error">{error}</div>}
      {message && <div className="profile-success">{message}</div>}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>دفتر حواله‌های خروج برای استریل</h3>
            <p>
              سوابق ثبت‌شده حذف نمی‌شوند و برای دفتر مرکزی قابل گزارش‌گیری
              هستند.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(dispatches.length)} حواله
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>حواله</th>
                <th>تاریخ و ساعت</th>
                <th>محصول / Lot</th>
                <th>مقدار</th>
                <th>مقصد / تحویل‌گیرنده</th>
                <th>حمل</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {dispatches.length ? (
                dispatches.map((dispatch) => (
                  <tr key={dispatch.id}>
                    <td>
                      <b>{dispatch.dispatchNo}</b>
                      <small className="table-subline">
                        {dispatch.waybillNo
                          ? `بارنامه ${dispatch.waybillNo}`
                          : "بدون بارنامه"}
                      </small>
                    </td>
                    <td>
                      {dispatch.dispatchDate}
                      <small className="table-subline">
                        {dispatch.dispatchTime || "ساعت ثبت نشده"}
                      </small>
                    </td>
                    <td>
                      <b>{dispatch.itemName}</b>
                      <small className="table-subline">
                        Lot: {dispatch.lotNumber || "—"}
                      </small>
                    </td>
                    <td>
                      {formatNumber(dispatch.quantity)} {dispatch.unit}
                    </td>
                    <td>
                      {dispatch.destinationName}
                      <small className="table-subline">
                        تحویل: {dispatch.recipientName}
                      </small>
                    </td>
                    <td>
                      {dispatch.driverName || "—"}
                      <small className="table-subline">
                        {dispatch.vehiclePlate || "پلاک ثبت نشده"}
                      </small>
                    </td>
                    <td>{dispatch.createdByName}</td>
                    <td>
                      <span className="status done">
                        خارج‌شده؛ پایان کارخانه
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    هنوز خروجی برای استریل ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}

function LegacyBomView({
  currentUser,
  products,
  revisions,
  lines,
  onChanged,
}: {
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [query, setQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedRevisionId, setSelectedRevisionId] = useState("");
  const [notice, setNotice] = useState("");
  const isManager = userCan(currentUser, "bom", "record") || userCan(currentUser, "bom", "edit");
  const selectedProduct =
    products.find((product) => product.id === selectedProductId) ||
    products.find((product) => product.code === "BPD-10") ||
    products[0];
  const productRevisions = revisions.filter(
    (revision) => revision.productId === selectedProduct?.id,
  );
  const activeRevision =
    productRevisions.find((revision) => revision.status === "active") ||
    productRevisions[0];
  const rows = lines.filter(
    (line) =>
      line.bomRevisionId === activeRevision?.id &&
      `${line.section} ${line.itemName} ${line.itemCode}`.includes(query),
  );
  useEffect(() => {
    if (!selectedProductId && selectedProduct)
      setSelectedProductId(selectedProduct.id);
  }, [selectedProduct, selectedProductId]);
  useEffect(() => {
    const head = document.querySelector(".bom-table .panel-head");
    if (!head || productRevisions.length < 2) return;
    const wrapper = document.createElement("label");
    wrapper.className = "bom-revision-picker";
    wrapper.textContent = "نسخه BOM ";
    const selector = document.createElement("select");
    selector.setAttribute("aria-label", "انتخاب نسخه BOM");
    for (const revision of productRevisions) {
      const option = document.createElement("option");
      option.value = revision.id;
      option.textContent = `${revision.bomName || `BOM ${revision.revisionNo}`} · نسخه ${revision.revisionNo}${revision.status === "active" ? " (فعال)" : ""}`;
      option.selected = revision.id === activeRevision?.id;
      selector.append(option);
    }
    selector.addEventListener("change", () =>
      setSelectedRevisionId(selector.value),
    );
    wrapper.append(selector);
    head.append(wrapper);
    return () => wrapper.remove();
  }, [activeRevision?.id, productRevisions]);
  const mutate = async (payload: Record<string, unknown>) => {
    const response = await fetch("/api/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
    await onChanged();
  };
  const addProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "create-product",
        code: form.get("code"),
        name: form.get("name"),
        variant: form.get("variant"),
      });
      setNotice("محصول جدید ثبت شد؛ سپس نسخه BOM آن را ایجاد کنید.");
      formElement.reset();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ثبت محصول انجام نشد.",
      );
    }
  };
  const addRevision = async () => {
    if (!selectedProduct) return;
    const values = await openDialog({
      title: "ایجاد نسخه جدید BOM",
      description: `نسخه جدید برای ${selectedProduct.name} ساخته می‌شود.`,
      confirmLabel: "ایجاد نسخه",
      fields: [
        {
          name: "notes",
          label: "توضیحات نسخه",
          placeholder: "اختیاری؛ مثلاً دلیل ایجاد این نسخه",
          type: "textarea",
        },
      ],
    });
    if (!values) return;
    try {
      await mutate({
        action: "create-revision",
        productId: selectedProduct.id,
        sourceName: "",
        notes: values.notes,
      });
      setNotice("نسخه جدید ساخته شد؛ اقلام آن را وارد کنید.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ایجاد نسخه انجام نشد.",
      );
    }
  };
  const addLine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeRevision) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "add-line",
        bomRevisionId: activeRevision.id,
        section: form.get("section"),
        itemName: form.get("itemName"),
        itemCode: form.get("itemCode"),
        quantity: form.get("quantity"),
      });
      setNotice("قلم به نسخه فعال BOM اضافه شد.");
      formElement.reset();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ثبت قلم انجام نشد.");
    }
  };
  const quickAddLine = async () => {
    if (!activeRevision) {
      setNotice("ابتدا BOM نسخه فعال را ایجاد کنید.");
      return;
    }
    const values = await openDialog({
      title: "افزودن ردیف BOM",
      confirmLabel: "افزودن ردیف",
      fields: [
        { name: "section", label: "گروه قلم" },
        { name: "itemName", label: "شرح قلم", required: true },
        { name: "itemCode", label: "کد یا گرید" },
        { name: "quantity", label: "مقدار مصرف", required: true },
        { name: "unit", label: "واحد", value: "عدد" },
      ],
    });
    if (!values) return;
    try {
      await mutate({
        action: "add-line",
        bomRevisionId: activeRevision.id,
        ...values,
      });
      setNotice("ردیف جدید به BOM فعال اضافه شد.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ثبت قلم انجام نشد.");
    }
  };
  const editLine = async (line: BomLine) => {
    const values = await openDialog({
      title: "ویرایش ردیف BOM",
      confirmLabel: "ذخیره تغییرات",
      fields: [
        { name: "section", label: "گروه", value: line.section },
        {
          name: "itemName",
          label: "شرح قلم",
          value: line.itemName,
          required: true,
        },
        { name: "itemCode", label: "کد یا گرید", value: line.itemCode },
        {
          name: "quantity",
          label: "مقدار مصرف",
          value: line.quantity,
          required: true,
        },
        { name: "unit", label: "واحد", value: line.unit },
      ],
    });
    if (!values) return;
    try {
      await mutate({ action: "update-line", lineId: line.id, ...values });
      setNotice("ردیف BOM ویرایش شد.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ویرایش ردیف انجام نشد.",
      );
    }
  };
  const deleteLine = async (line: BomLine) => {
    const values = await openDialog({
      title: "حذف ردیف BOM",
      description: `ردیف «${line.itemName}» از نسخه فعال حذف شود؟`,
      confirmLabel: "حذف ردیف",
      tone: "danger",
    });
    if (!values) return;
    try {
      await mutate({ action: "delete-line", lineId: line.id });
      setNotice("ردیف از BOM حذف شد.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "حذف ردیف انجام نشد.");
    }
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">کاتالوگ محصول و BOM نسخه‌ای</p>
          <h1>
            {selectedProduct ? `BOM ${selectedProduct.name}` : "BOM محصولات"}
          </h1>
          <p className="muted">
            هر نسخه به‌صورت مستقل نگهداری می‌شود؛ ساخت یا تغییر BOM فقط برای
            مدیر تولید فعال است.
          </p>
        </div>
        <span className="revision-chip">
          {activeRevision
            ? `نسخه ${activeRevision.revisionNo}`
            : "نیازمند کاردکس"}
        </span>
      </div>
      <label className="bom-mobile-product-picker">
        انتخاب محصول
        <select
          aria-label="انتخاب محصول برای مشاهده BOM"
          data-searchable-select="false"
          data-native-select="true"
          value={selectedProduct?.id || ""}
          onChange={(event) => setSelectedProductId(event.target.value)}
        >
          {products.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name} · {product.code} · {product.variant}
            </option>
          ))}
        </select>
      </label>
      <div className="bom-layout">
        <article className="panel bom-tree">
          <div className="panel-head">
            <div>
              <h3>محصولات</h3>
              <p>محصول موردنظر را انتخاب کنید.</p>
            </div>
          </div>
          <div className="tree">
            {products.map((product) => (
              <button
                type="button"
                className={`tree-node level-0 ${selectedProduct?.id === product.id ? "active" : ""}`}
                key={product.id}
                onClick={() => setSelectedProductId(product.id)}
              >
                <span>{product.bomStatus === "ready" ? "✓" : "!"}</span>
                <b>{product.name}</b>
                <small>
                  {product.code} · {product.variant} ·{" "}
                  {product.bomStatus === "ready" ? "BOM آماده" : "کاردکس لازم"}
                </small>
              </button>
            ))}
          </div>
        </article>
        <article className="panel bom-table">
          <div className="panel-head">
            <div>
              <h3>اقلام نسخه فعال</h3>
              <p>
                {activeRevision?.notes || activeRevision?.sourceName ||
                  "برای این مدل هنوز کاردکس وارد نشده است."}
              </p>
            </div>
            <input
              className="search"
              placeholder="جست‌وجوی قلم…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>گروه</th>
                  <th>شرح قلم</th>
                  <th>کد / گرید</th>
                  <th>مقدار مصرف</th>
                  {isManager && <th>عملیات</th>}
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.section}</td>
                      <td>
                        <b>{row.itemName}</b>
                      </td>
                      <td>{row.itemCode || "—"}</td>
                      <td>
                        {row.quantity} {row.unit}
                      </td>
                      {isManager && (
                        <td>
                          <button
                            type="button"
                            className="row-edit"
                            onClick={() => void editLine(row)}
                          >
                            ویرایش
                          </button>
                          <button
                            type="button"
                            className="row-edit"
                            onClick={() => void deleteLine(row)}
                          >
                            حذف
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={isManager ? 5 : 4} className="empty-cell">
                      برای این محصول BOM آماده نیست. لطفاً کاردکس یا نسخه BOM را
                      ثبت کنید.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="bom-foot">
            <span>{rows.length.toLocaleString("fa-IR")} قلم در نسخه فعال</span>
            <b>
              {activeRevision
                ? `ثبت‌کننده نسخه: ${activeRevision.createdByName}`
                : ""}
            </b>
          </div>
        </article>
      </div>
      {isManager && (
        <div className="warehouse-admin-grid">
          <form className="panel warehouse-form" onSubmit={addProduct}>
            <div className="panel-head">
              <div>
                <h3>تعریف محصول</h3>
                <p>این بخش برای افزودن محصول جدید فعال است.</p>
              </div>
            </div>
            <div className="fields two">
              <label>
                کد محصول
                <input name="code" placeholder="مثلاً BPO-10" required />
              </label>
              <label>
                نام محصول
                <input
                  name="name"
                  placeholder="مثلاً تروکار 10 اپتیک"
                  required
                />
              </label>
              <label>
                گونه
                <select name="variant">
                  <option>سینگل</option>
                  <option>دوقلو</option>
                  <option>اپتیک</option>
                  <option>سایر</option>
                </select>
              </label>
            </div>
            <div className="form-actions">
              <button className="secondary" type="submit">
                ثبت محصول
              </button>
            </div>
          </form>
          <article className="panel warehouse-form">
            <div className="panel-head">
              <div>
                <h3>نسخه‌بندی و تکمیل BOM</h3>
                <p>نسخه قبل بایگانی می‌شود و سابقه آن باقی می‌ماند.</p>
              </div>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => void addRevision()}
                disabled={!selectedProduct}
              >
                ایجاد BOM نسخه جدید
              </button>
            </div>
            {activeRevision && (
              <form className="fields four" onSubmit={addLine}>
                <label>
                  گروه
                  <input name="section" placeholder="مواد اولیه" />
                </label>
                <label>
                  شرح قلم
                  <input name="itemName" required />
                </label>
                <label>
                  کد
                  <input name="itemCode" />
                </label>
                <label>
                  مقدار
                  <input name="quantity" required />
                </label>
                <label>
                  واحد
                  <input name="unit" placeholder="عدد / گرم" />
                </label>
                <div className="form-actions">
                  <button className="primary" type="submit">
                    افزودن قلم
                  </button>
                </div>
              </form>
            )}
          </article>
        </div>
      )}
      {notice && (
        <div className="toast">
          <span>✓</span>
          <div>
            <b>{notice}</b>
          </div>
        </div>
      )}
    </section>
  );
}

/* eslint-enable @typescript-eslint/no-unused-vars */
function BomView({
  currentUser,
  products,
  revisions,
  lines,
  catalogItems,
  onChanged,
  loading,
  loadError,
  onRetry,
}: {
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  catalogItems: InventoryCatalogItem[];
  onChanged: () => Promise<void>;
  loading: boolean;
  loadError: string;
  onRetry: () => void;
}) {
  const { active: activeDefinitions } = useMasterDefinitions();
  const { openDialog, dialogNode } = useActionDialog();
  const unitDefinitions = activeDefinitions("unit");
  const variantDefinitions = activeDefinitions("product_variant");
  const [query, setQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedRevisionId, setSelectedRevisionId] = useState("");
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productPickerQuery, setProductPickerQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [catalogLinkDrafts, setCatalogLinkDrafts] = useState<
    Record<string, string>
  >({});
  const [catalogPickerLineId, setCatalogPickerLineId] = useState("");
  const [catalogPickerQuery, setCatalogPickerQuery] = useState("");
  const [addLineCatalogItemId, setAddLineCatalogItemId] = useState("");
  const isManager =
    userCan(currentUser, "bom", "record") ||
    userCan(currentUser, "bom", "edit");
  const selectedProduct =
    products.find((product) => product.id === selectedProductId) ||
    products.find((product) => product.code === "BPD-10") ||
    products[0];
  const productRevisions = revisions.filter(
    (revision) => revision.productId === selectedProduct?.id,
  );
  const activeRevision =
    productRevisions.find((revision) => revision.id === selectedRevisionId) ||
    productRevisions.find((revision) => revision.status === "active") ||
    productRevisions[0];
  const rows = lines.filter(
    (line) =>
      line.bomRevisionId === activeRevision?.id &&
      `${line.section} ${line.itemName} ${line.itemCode}`.includes(query),
  );
  const visibleProducts = products.filter((product) => {
    const needle = normalizeSelectSearch(productPickerQuery);
    return !needle || normalizeSelectSearch(
      `${product.name} ${product.code} ${product.variant} ${product.family}`,
    ).includes(needle);
  });

  const selectBomProduct = (productId: string) => {
    setSelectedProductId(productId);
    setProductPickerOpen(false);
    setProductPickerQuery("");
  };

  useEffect(() => {
    if (!selectedProductId && selectedProduct)
      setSelectedProductId(selectedProduct.id);
  }, [selectedProduct, selectedProductId]);
  useEffect(() => {
    setSelectedRevisionId("");
  }, [selectedProductId]);
  const mutate = async (payload: Record<string, unknown>) => {
    const response = await fetch("/api/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json()) as {
      error?: string;
      products?: CatalogProduct[];
      revisions?: BomRevision[];
      lines?: BomLine[];
    };
    if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
    await onChanged();
    return data;
  };
  const addProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const data = await mutate({
        action: "create-product",
        code: form.get("code"),
        name: form.get("name"),
        family: form.get("family"),
        variant: form.get("variant"),
      });
      const createdProduct = data.products?.find(
        (product) => product.code === String(form.get("code") || "").toUpperCase(),
      );
      if (createdProduct) setSelectedProductId(createdProduct.id);
      setNotice("محصول جدید ثبت شد؛ اکنون می‌توانید برای آن BOM بسازید.");
      formElement.reset();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ثبت محصول انجام نشد.",
      );
    }
  };
  const addRevision = async () => {
    if (!selectedProduct) return;
    const values = await openDialog({
      title: "ایجاد BOM جدید",
      description: activeRevision
        ? `قطعات «${activeRevision.bomName || `BOM ${activeRevision.revisionNo}`}» برای «${selectedProduct.name}» کپی می‌شوند؛ سپس می‌توانید منبع هر ردیف را تعیین، ردیف اضافه یا حذف کنید.`
        : `نسخه جدید و خالی برای «${selectedProduct.name}» ساخته می‌شود.`,
      confirmLabel: "ایجاد BOM",
      fields: [
        {
          name: "bomName",
          label: "نام BOM",
          value: `BOM ${productRevisions.length + 1}`,
          required: true,
        },
        {
          name: "notes",
          label: "توضیحات نسخه",
          value: activeRevision?.notes || activeRevision?.sourceName || "",
          placeholder: "اختیاری؛ دلیل یا نکته مهم این BOM",
          type: "textarea",
        },
      ],
    });
    if (!values?.bomName.trim()) return;
    try {
      const data = await mutate({
        action: "create-revision",
        productId: selectedProduct.id,
        sourceRevisionId: activeRevision?.id || "",
        bomName: values.bomName.trim(),
        sourceName: "",
        notes: values.notes,
      });
      const createdRevision = data.revisions
        ?.filter((revision) => revision.productId === selectedProduct.id)
        .sort((first, second) => second.revisionNo - first.revisionNo)[0];
      setSelectedRevisionId(createdRevision?.id || "");
      setNotice(
        activeRevision
          ? `«${values.bomName.trim()}» با قطعات نسخه قبلی ساخته شد؛ اکنون منبع ردیف‌ها را بررسی کنید.`
          : `«${values.bomName.trim()}» ساخته شد و نسخه فعال محصول است.`,
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ایجاد BOM انجام نشد.",
      );
    }
  };
  const editRevision = async () => {
    if (!activeRevision) return;
    const values = await openDialog({
      title: "ویرایش مشخصات BOM",
      description:
        "نام و توضیحات نسخه تغییر می‌کند؛ ردیف‌های BOM دست‌نخورده می‌مانند.",
      confirmLabel: "ذخیره ویرایش",
      fields: [
        {
          name: "bomName",
          label: "نام BOM",
          value: activeRevision.bomName || `BOM ${activeRevision.revisionNo}`,
          required: true,
        },
        {
          name: "notes",
          label: "توضیحات نسخه",
          type: "textarea",
          value: activeRevision.notes || activeRevision.sourceName,
        },
      ],
    });
    if (!values?.bomName.trim()) return;
    try {
      await mutate({
        action: "update-revision",
        revisionId: activeRevision.id,
        bomName: values.bomName.trim(),
        notes: values.notes,
      });
      setNotice("نام و مشخصات BOM ویرایش شد.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ویرایش BOM انجام نشد.",
      );
    }
  };
  const deleteRevision = async () => {
    if (!activeRevision) return;
    const confirmed = await openDialog({
      title: "حذف BOM",
      description: `BOM «${activeRevision.bomName || activeRevision.revisionNo}» و ردیف‌های آن حذف می‌شود. سوابق تولید ثبت‌شده تغییر نمی‌کنند.`,
      confirmLabel: "حذف BOM",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await mutate({
        action: "delete-revision",
        revisionId: activeRevision.id,
      });
      setNotice(
        "BOM حذف شد؛ اگر نسخه دیگری وجود داشته باشد، آخرین نسخه فعال شد.",
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "حذف BOM انجام نشد.");
    }
  };
  const deleteProduct = async () => {
    if (!selectedProduct) return;
    const confirmed = await openDialog({
      title: "حذف کامل محصول",
      description: `محصول «${selectedProduct.name}» و تمام BOMهای آن از کاتالوگ حذف می‌شود؛ سوابق تولید ثبت‌شده باقی می‌مانند.`,
      confirmLabel: "حذف محصول",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await mutate({ action: "delete-product", productId: selectedProduct.id });
      setSelectedProductId("");
      setNotice("محصول و BOMهای آن از کاتالوگ حذف شد.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "حذف محصول انجام نشد.",
      );
    }
  };
  const changeProductStatus = async (product: CatalogProduct) => {
    const restore = !product.isActive;
    if (!restore) {
      const confirmed = await openDialog({
        title: "غیرفعال‌کردن محصول",
        description: `«${product.name}» از انتخاب‌های عملیاتی جدید کنار گذاشته می‌شود؛ سوابق و BOM آن محفوظ می‌مانند.`,
        confirmLabel: "غیرفعال شود",
        tone: "danger",
      });
      if (!confirmed) return;
    }
    try {
      await mutate({
        action: restore ? "restore-product" : "deactivate-product",
        productId: product.id,
      });
      setNotice(
        restore
          ? "محصول دوباره فعال شد."
          : "محصول غیرفعال شد و سوابق آن باقی ماند.",
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "تغییر وضعیت محصول انجام نشد.",
      );
    }
  };
  const addLine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeRevision) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "add-line",
        bomRevisionId: activeRevision.id,
        section: form.get("section"),
        itemName: form.get("itemName"),
        itemCode: form.get("itemCode"),
        catalogItemId: form.get("catalogItemId"),
        quantity: form.get("quantity"),
        unit: form.get("unit"),
      });
      setNotice("قلم به BOM فعال اضافه شد.");
      formElement.reset();
      setAddLineCatalogItemId("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ثبت قلم انجام نشد.");
    }
  };
  const editLine = async (line: BomLine) => {
    const values = await openDialog({
      title: "ویرایش ردیف BOM",
      description: `ویرایش «${line.itemName}» در نسخه انتخاب‌شده`,
      confirmLabel: "ذخیره ردیف",
      fields: [
        { name: "section", label: "گروه", value: line.section },
        {
          name: "itemName",
          label: "شرح قلم",
          value: line.itemName,
          required: true,
        },
        { name: "itemCode", label: "کد مهندسی / گرید", value: line.itemCode },
        {
          name: "quantity",
          label: "مقدار مصرف",
          value: line.quantity,
          required: true,
        },
        ...(linkedCatalogItem
          ? []
          : [{ name: "unit", label: "واحد", value: line.unit, required: true }]),
      ],
    });
    if (!values?.itemName.trim()) return;
    try {
      await mutate({
        action: "update-line",
        lineId: line.id,
        section: values.section,
        itemName: values.itemName.trim(),
        itemCode: values.itemCode,
        catalogItemId: line.catalogItemId,
        quantity: values.quantity,
        unit: linkedCatalogItem?.baseUnit || values.unit,
      });
      setNotice("ردیف BOM ویرایش شد.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ویرایش ردیف انجام نشد.",
      );
    }
  };
  const deleteLine = async (line: BomLine) => {
    const confirmed = await openDialog({
      title: "حذف ردیف BOM",
      description: `ردیف «${line.itemName}» از نسخه فعال حذف می‌شود.`,
      confirmLabel: "حذف ردیف",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await mutate({ action: "delete-line", lineId: line.id });
      setNotice("ردیف از BOM حذف شد.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "حذف ردیف انجام نشد.");
    }
  };
  const updateCatalogLink = async (line: BomLine, catalogItemId: string) => {
    const catalogItem = catalogItems.find((item) => item.id === catalogItemId);
    setCatalogLinkDrafts((drafts) => ({ ...drafts, [line.id]: catalogItemId }));
    try {
      await mutate({
        action: "update-line",
        lineId: line.id,
        section: line.section,
        itemName: catalogItem?.name || line.itemName,
        itemCode: catalogItem?.code || line.itemCode,
        catalogItemId,
        quantity: line.quantity,
        unit: catalogItem?.baseUnit || "",
        notes: line.notes,
      });
      setCatalogLinkDrafts((drafts) => {
        const next = { ...drafts };
        delete next[line.id];
        return next;
      });
      setNotice(
        catalogItemId
          ? "کالای مرکزی و کد یکتای انبار به ردیف BOM متصل شد."
          : "اتصال کالای مرکزی از ردیف BOM برداشته شد.",
      );
    } catch (error) {
      setCatalogLinkDrafts((drafts) => {
        const next = { ...drafts };
        delete next[line.id];
        return next;
      });
      setNotice(
        error instanceof Error ? error.message : "اتصال کالای مرکزی انجام نشد.",
      );
    }
  };

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">کاتالوگ محصول و BOM نسخه‌ای</p>
          <h1>
            {selectedProduct ? `BOM ${selectedProduct.name}` : "BOM محصولات"}
          </h1>
          <p className="muted">
            هر نسخه مستقل نگهداری می‌شود؛ حذف، فقط تنظیمات کاتالوگ را پاک می‌کند
            و سوابق ثبت‌شده باقی می‌ماند.
          </p>
        </div>
        <span className="revision-chip">
          {activeRevision
            ? activeRevision.bomName || `BOM ${activeRevision.revisionNo}`
            : "نیازمند BOM"}
        </span>
      </div>
      <DataFeedback
        loading={loading && !products.length}
        error={loadError}
        onRetry={onRetry}
        label="کاتالوگ محصول و BOM"
      />
      <section className="bom-mobile-product-picker" aria-label="انتخاب محصول برای مدیریت BOM">
        <span>انتخاب محصول</span>
        <button
          type="button"
          className="bom-product-picker-toggle"
          aria-expanded={productPickerOpen}
          onClick={() => {
            productPickerScrollY.current = window.scrollY;
            setProductPickerOpen((open) => !open);
          }}
        >
          <b>{selectedProduct?.name || "انتخاب محصول"}</b>
          <small>{selectedProduct ? `${selectedProduct.code} · ${selectedProduct.variant}` : ""}</small>
          <i aria-hidden="true">{productPickerOpen ? "⌃" : "⌄"}</i>
        </button>
        {productPickerOpen && (
          <div className="bom-product-picker-menu">
            <input
              aria-label="جست‌وجوی محصول BOM"
              value={productPickerQuery}
              onChange={(event) => setProductPickerQuery(event.target.value)}
              placeholder="جست‌وجوی نام یا کد محصول…"
              autoComplete="off"
            />
            <div role="listbox" className="bom-product-picker-results">
              {visibleProducts.length ? visibleProducts.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  role="option"
                  aria-selected={selectedProduct?.id === product.id}
                  className={selectedProduct?.id === product.id ? "selected" : ""}
                  onClick={() => selectBomProduct(product.id)}
                >
                  <b>{product.name}</b>
                  <small>{product.code} · {product.variant}</small>
                </button>
              )) : <p>محصولی با این عبارت پیدا نشد.</p>}
            </div>
          </div>
        )}
      </section>
      <div className="bom-layout">
        <article className="panel bom-tree">
          <div className="panel-head">
            <div>
              <h3>محصولات</h3>
              <p>محصول موردنظر را انتخاب کنید.</p>
            </div>
          </div>
          <div className="tree">
            {products.length ? products.map((product) => (
              <button
                type="button"
                className={`tree-node level-0 ${selectedProduct?.id === product.id ? "active" : ""}`}
                key={product.id}
                onClick={() => setSelectedProductId(product.id)}
              >
                <span>{product.bomStatus === "ready" ? "✓" : "!"}</span>
                <b>{product.name}</b>
                <small>
                  {product.code} · {product.variant} ·{" "}
                  {product.bomStatus === "ready" ? "BOM آماده" : "نیازمند BOM"}
                </small>
              </button>
            )) : !loading && !loadError && (
              <p className="empty-tree">هنوز محصولی تعریف نشده است؛ ابتدا محصول جدید را ثبت کنید.</p>
            )}
          </div>
        </article>
        <article className="panel bom-table">
          <div className="panel-head">
            <div>
              <h3>
                {activeRevision
                  ? `اقلام ${activeRevision.bomName || `BOM ${activeRevision.revisionNo}`}`
                  : "اقلام BOM"}
              </h3>
              <p>
                {activeRevision?.notes || activeRevision?.sourceName ||
                  "برای این مدل BOM آماده نشده است."}
              </p>
            </div>
            <div className="row-actions">
              {isManager && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => void addRevision()}
                  disabled={!selectedProduct}
                >
                  ＋ BOM جدید
                </button>
              )}
              {productRevisions.length > 0 && (
                <label className="bom-revision-picker">
                  انتخاب BOM
                  <select
                    aria-label="انتخاب BOM"
                    data-searchable-select="false"
                    data-native-select="true"
                    value={activeRevision?.id || ""}
                    onChange={(event) =>
                      setSelectedRevisionId(event.target.value)
                    }
                  >
                    {productRevisions.map((revision) => (
                      <option key={revision.id} value={revision.id}>
                        {revision.bomName || `BOM ${revision.revisionNo}`} ·
                        نسخه {revision.revisionNo}
                        {revision.status === "active" ? " (فعال)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <input
                className="search"
                placeholder="جست‌وجوی قلم…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {isManager && activeRevision && (
                <>
                  <button
                    type="button"
                    className="row-edit"
                    onClick={() => void editRevision()}
                  >
                    ویرایش نام BOM
                  </button>
                  <button
                    type="button"
                    className="row-delete"
                    onClick={() => void deleteRevision()}
                  >
                    حذف BOM
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="responsive-table">
            <table className="mobile-card-table bom-lines-table">
              <thead>
                <tr>
                  <th>گروه</th>
                  <th>شرح قلم</th>
                  <th>کد یکتای کالا / گرید</th>
                  <th>کالای مرکزی انبار</th>
                  <th>مقدار مصرف</th>
                  {isManager && <th>عملیات</th>}
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((row) => {
                    const linked = catalogItems.find(
                      (item) => item.id === row.catalogItemId,
                    );
                    return (
                      <tr key={row.id}>
                        <td data-label="گروه">{row.section}</td>
                        <td data-label="شرح قلم">
                          <b>{row.itemName}</b>
                        </td>
                        <td data-label="کد یکتای کالا / گرید">
                          {row.itemCode || "—"}
                        </td>
                        <td data-label="کالای مرکزی انبار">
                          {isManager ? (
                            <div className="bom-catalog-picker">
                              <button
                                type="button"
                                className="bom-catalog-picker-toggle"
                                aria-expanded={catalogPickerLineId === row.id}
                                aria-label={`کالای مرکزی ${row.itemName}`}
                                onClick={() => {
                                  setCatalogPickerLineId((current) => current === row.id ? "" : row.id);
                                  setCatalogPickerQuery("");
                                }}
                              >
                                <span>
                                  <b>{linked ? `${linked.code} — ${linked.name}` : "نیازمند اتصال"}</b>
                                  {linked && <small>{linked.baseUnit}</small>}
                                </span>
                                <i aria-hidden="true">{catalogPickerLineId === row.id ? "⌃" : "⌄"}</i>
                              </button>
                              {catalogPickerLineId === row.id && (
                                <div className="bom-catalog-picker-menu">
                                  <input
                                    autoComplete="off"
                                    aria-label={`جست‌وجوی کالای مرکزی ${row.itemName}`}
                                    placeholder="جست‌وجوی کد یا نام کالا…"
                                    value={catalogPickerQuery}
                                    onChange={(event) => setCatalogPickerQuery(event.target.value)}
                                  />
                                  <div className="bom-catalog-picker-results" role="listbox">
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={!linked}
                                      onClick={() => {
                                        setCatalogPickerLineId("");
                                        setCatalogPickerQuery("");
                                        void updateCatalogLink(row, "");
                                      }}
                                    >
                                      <b>نیازمند اتصال</b>
                                    </button>
                                    {catalogItems
                                      .filter((item) => {
                                        const needle = normalizeSelectSearch(catalogPickerQuery);
                                        return !needle || normalizeSelectSearch(`${item.code} ${item.name} ${item.category}`).includes(needle);
                                      })
                                      .map((item) => (
                                        <button
                                          key={item.id}
                                          type="button"
                                          role="option"
                                          aria-selected={item.id === (catalogLinkDrafts[row.id] ?? row.catalogItemId)}
                                          className={item.id === (catalogLinkDrafts[row.id] ?? row.catalogItemId) ? "selected" : ""}
                                          onClick={() => {
                                            setCatalogPickerLineId("");
                                            setCatalogPickerQuery("");
                                            void updateCatalogLink(row, item.id);
                                          }}
                                        >
                                          <b>{item.code} — {item.name}</b>
                                          <small>{item.baseUnit}{item.category ? ` · ${item.category}` : ""}</small>
                                        </button>
                                      ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : linked ? (
                            <>
                              <b>{linked.code}</b>
                              <small className="table-subline">
                                {linked.name}
                              </small>
                            </>
                          ) : (
                            <span className="status pending">
                              نیازمند اتصال
                            </span>
                          )}
                        </td>
                        <td data-label="مقدار مصرف">
                          {row.quantity} {linked?.baseUnit || row.unit}
                        </td>
                        {isManager && (
                          <td data-label="عملیات">
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void editLine(row)}
                            >
                              ویرایش
                            </button>
                            <button
                              type="button"
                              className="row-delete"
                              onClick={() => void deleteLine(row)}
                            >
                              حذف
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={isManager ? 6 : 5} className="empty-cell">
                      برای این محصول BOM آماده نیست.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {isManager && activeRevision && (
            <form
              key={`add-line-${activeRevision.id}`}
              className="bom-inline-line-form fields four"
              onSubmit={addLine}
            >
              <label>
                گروه
                <input name="section" placeholder="قطعات اصلی / مواد اولیه" />
              </label>
              <label>
                کالای مرکزی / منبع
                <select
                  name="catalogItemId"
                  value={addLineCatalogItemId}
                  onChange={(event) => setAddLineCatalogItemId(event.target.value)}
                >
                  <option value="">بدون اتصال مرکزی</option>
                  {catalogItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code} — {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                شرح قلم دستی
                <input
                  name="itemName"
                  placeholder="اگر منبع مرکزی انتخاب نشده"
                />
              </label>
              <label>
                کد / گرید
                <input name="itemCode" />
              </label>
              <label>
                مقدار
                <input name="quantity" required />
              </label>
              <label>
                واحد
                <select
                  name="unit"
                  required={!addLineCatalogItemId}
                  disabled={Boolean(addLineCatalogItemId)}
                  value={catalogItems.find((item) => item.id === addLineCatalogItemId)?.baseUnit || ""}
                  onChange={() => undefined}
                >
                  <option value="">انتخاب واحد</option>
                  {(unitDefinitions.length
                    ? unitDefinitions.map((row) => row.name)
                    : ["عدد", "گرم", "کیلوگرم", "رول", "بسته"]
                  ).map((unit) => (
                    <option key={unit}>{unit}</option>
                  ))}
                </select>
              </label>
              <div className="form-actions">
                <button className="primary" type="submit">
                  ＋ افزودن ردیف به همین BOM
                </button>
              </div>
            </form>
          )}
          <div className="bom-foot">
            <span>
              {rows.length.toLocaleString("fa-IR")} قلم در نسخه انتخاب‌شده
            </span>
            <b>
              {activeRevision
                ? `ثبت‌کننده: ${activeRevision.createdByName}`
                : ""}
            </b>
          </div>
        </article>
      </div>
      {isManager && (
        <div className="warehouse-admin-grid">
          <form
            className="panel warehouse-form bom-product-admin"
            onSubmit={addProduct}
          >
            <div className="panel-head">
              <div>
                <h3>مدیریت محصولات</h3>
                <p>
                  افزودن، غیرفعال‌کردن، بازگردانی و حذف محصول از همین بخش انجام
                  می‌شود.
                </p>
              </div>
            </div>
            <div className="fields two">
              <label>
                کد محصول
                <input name="code" placeholder="مثلاً BPO-10" required />
              </label>
              <label>
                نام محصول
                <input
                  name="name"
                  placeholder="مثلاً تروکار 10 اپتیک"
                  required
                />
              </label>
              <label>
                خانواده
                <input name="family" placeholder="مثلاً تروکار" required />
              </label>
              <label>
                گونه
                <select name="variant">
                  {(variantDefinitions.length
                    ? variantDefinitions.map((row) => row.name)
                    : ["سینگل", "دوقلو", "اپتیک", "سایر"]
                  ).map((variant) => (
                    <option key={variant}>{variant}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-actions">
              <button className="secondary" type="submit">
                ثبت محصول
              </button>
              <button
                className="row-edit"
                type="button"
                onClick={() =>
                  selectedProduct && void changeProductStatus(selectedProduct)
                }
                disabled={!selectedProduct}
              >
                {selectedProduct?.isActive ? "غیرفعال‌کردن" : "بازگردانی"}
              </button>
              <button
                className="row-delete"
                type="button"
                onClick={() => void deleteProduct()}
                disabled={!selectedProduct}
              >
                حذف کامل محصول
              </button>
            </div>
          </form>
        </div>
      )}
      {notice && (
        <div className="toast">
          <span>✓</span>
          <div>
            <b>{notice}</b>
          </div>
        </div>
      )}
      {dialogNode}
    </section>
  );
}

function InjectionMaterialRequestsPanel({
  currentUser,
  compact = false,
  onUpdated,
}: {
  currentUser: FactoryUser;
  compact?: boolean;
  onUpdated?: (requests: InjectionMaterialRequest[]) => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const { active: activeDefinitions } = useMasterDefinitions();
  const machineDefinitions = activeDefinitions("machine");
  const moldDefinitions = activeDefinitions("mold");
  const colorDefinitions = activeDefinitions("color");
  const [requests, setRequests] = useState<InjectionMaterialRequest[]>([]);
  const [materials, setMaterials] = useState<InjectionMaterial[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const canCreate =
    (currentUser.roleTitle.includes("تزریق") ||
      currentUser.roleTitle.includes("مدیر تولید")) &&
    userCan(currentUser, "forms", "record");
  const canWarehouse =
    (currentUser.roleTitle.includes("انبار") ||
      currentUser.roleTitle.includes("مدیر تولید")) &&
    userCan(currentUser, "warehouse", "approve");
  const load = useCallback(async () => {
    const response = await fetch("/api/injection-material-requests", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      requests?: InjectionMaterialRequest[];
      materials?: InjectionMaterial[];
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "دریافت درخواست مواد انجام نشد.");
      return;
    }
    setRequests(data.requests || []);
    setMaterials(data.materials || []);
    onUpdated?.(data.requests || []);
  }, [onUpdated]);
  useEffect(() => {
    void load();
  }, [load]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/injection-material-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          requestDate: form.get("requestDate"),
          machineCode: form.get("machineCode"),
          moldCode: form.get("moldCode"),
          partName: form.get("partName"),
          materialItemId: form.get("materialItemId"),
          requestedKg: form.get("requestedKg"),
          colorType: form.get("colorType"),
          colorName: form.get("colorName"),
          colorCode: form.get("colorCode"),
          colorWeightKg: form.get("colorWeightKg"),
          colorPercent: form.get("colorPercent"),
          dryingTemperature: form.get("dryingTemperature"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت درخواست مواد انجام نشد.");
      formElement.reset();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت درخواست مواد انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const act = async (
    row: InjectionMaterialRequest,
    action: "approve" | "deliver" | "return-remainder",
  ) => {
    const suggested =
      action === "approve"
        ? row.requestedKg
        : action === "deliver"
          ? row.approvedKg
          : row.deliveredKg - row.consumedKg;
    let entered = suggested;
    if (action !== "return-remainder") {
      const values = await openDialog({
        title:
          action === "approve"
            ? "تأیید وزن درخواست مواد"
            : "ثبت وزن تحویلی به تزریق",
        description: `${row.materialName} · Lot ${row.materialLot || "—"}`,
        confirmLabel: action === "approve" ? "تأیید وزن" : "ثبت تحویل",
        fields: [
          {
            name: "weight",
            label: "وزن (کیلوگرم)",
            type: "number",
            min: 0.001,
            step: 0.001,
            value: suggested,
            required: true,
          },
        ],
      });
      if (!values) return;
      entered = Number(values.weight);
      if (!Number.isFinite(entered) || entered <= 0) {
        setError("وزن باید عددی بزرگ‌تر از صفر باشد.");
        return;
      }
    }
    setError("");
    const response = await fetch("/api/injection-material-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        id: row.id,
        approvedKg: entered,
        deliveredKg: entered,
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "عملیات درخواست مواد انجام نشد.");
      return;
    }
    await load();
  };
  const statusLabel: Record<string, string> = {
    requested: "در انتظار تأیید انبار",
    approved: "تأییدشده",
    delivered: "تحویل تزریق",
    in_use: "در حال مصرف",
    consumed: "مصرف کامل",
    closed: "بسته / مانده برگشت",
  };
  return (
    <article
      className={`panel table-panel injection-material-panel ${compact ? "compact" : ""}`}
    >
      <div className="panel-head">
        <div>
          <h3>درخواست روزانه مواد تزریق</h3>
          <p>
            درخواست سرپرست تزریق، تأیید و تحویل انبار مواد اولیه، مصرف واقعی و
            برگشت مانده در یک زنجیره ثبت می‌شود.
          </p>
        </div>
        <span className="badge blue">
          {formatNumber(requests.length)} درخواست
        </span>
      </div>
      {canCreate && (
        <form className="warehouse-form" onSubmit={submit}>
          <div className="fields four">
            <JalaliDatePicker
              label="تاریخ درخواست"
              name="requestDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              دستگاه
              <select name="machineCode">
                {(machineDefinitions.length
                  ? machineDefinitions.map((row) => row.name)
                  : ["60 تن", "120-1", "120-2"]
                ).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              قالب
              <select name="moldCode" required>
                <option value="">انتخاب قالب</option>
                {(moldDefinitions.length
                  ? moldDefinitions.map((row) => [row.code, row.name] as const)
                  : moldOptions
                ).map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} — {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              قطعه
              <input name="partName" required />
            </label>
          </div>
          <div className="fields four">
            <label>
              ماده و Lot
              <select name="materialItemId" required>
                <option value="">انتخاب از موجودی مواد اولیه</option>
                {materials
                  .filter((item) => Number(item.currentQty) > 0)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.itemName} · Lot {item.lotNumber || "—"} ·{" "}
                      {formatNumber(item.currentQty)} {item.unit}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              وزن درخواستی kg
              <input
                name="requestedKg"
                type="number"
                min="0.001"
                step="0.001"
                required
              />
            </label>
            <label>
              نوع رنگ
              <select name="colorType">
                <option value="">بدون رنگ</option>
                <option>پیگمنت</option>
                <option>مستربچ</option>
              </select>
            </label>
            <label>
              رنگ
              <select name="colorName">
                <option value="">—</option>
                {(colorDefinitions.length
                  ? colorDefinitions.map((row) => row.name)
                  : colorOptions
                ).map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields four">
            <label>
              کد رنگ
              <input name="colorCode" />
            </label>
            <label>
              وزن رنگ kg
              <input name="colorWeightKg" type="number" min="0" step="0.001" />
            </label>
            <label>
              درصد رنگ
              <input name="colorPercent" type="number" min="0" step="0.01" />
            </label>
            <label>
              دمای خشک‌کن °C
              <input name="dryingTemperature" type="number" min="0" step="1" />
            </label>
          </div>
          <label className="full-field">
            توضیحات
            <textarea name="notes" />
          </label>
          <div className="form-actions">
            <button className="primary" disabled={saving}>
              {saving ? "در حال ثبت…" : "ارسال درخواست به انبار"}
            </button>
          </div>
        </form>
      )}
      {error && <div className="form-error">{error}</div>}
      <div className="responsive-table">
        <table>
          <thead>
            <tr>
              <th>شماره / تاریخ</th>
              <th>دستگاه / قالب</th>
              <th>قطعه</th>
              <th>ماده / Lot</th>
              <th>درخواست / تحویل / مصرف</th>
              <th>رنگ</th>
              <th>وضعیت</th>
              <th>عملیات</th>
            </tr>
          </thead>
          <tbody>
            {requests.length ? (
              requests.map((row) => (
                <tr key={row.id}>
                  <td>
                    <b>{row.requestNo}</b>
                    <small className="table-subline">
                      {normalizeJalaliDate(row.requestDate)}
                    </small>
                  </td>
                  <td>
                    {row.machineCode}
                    <small className="table-subline">{row.moldCode}</small>
                  </td>
                  <td>{row.partName}</td>
                  <td>
                    <b>{row.materialName}</b>
                    <small className="table-subline">
                      Lot {row.materialLot || "—"}
                    </small>
                  </td>
                  <td>
                    {formatNumber(row.requestedKg)} /{" "}
                    {formatNumber(row.deliveredKg)} /{" "}
                    {formatNumber(row.consumedKg)} kg
                  </td>
                  <td>
                    {row.colorType || "—"} {row.colorName || ""}
                    <small className="table-subline">
                      {row.colorPercent ? `${row.colorPercent}%` : ""}
                    </small>
                  </td>
                  <td>
                    <span
                      className={`status ${["consumed", "closed"].includes(row.status) ? "done" : "active"}`}
                    >
                      {statusLabel[row.status] || row.status}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      {canWarehouse && row.status === "requested" && (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void act(row, "approve")}
                        >
                          تأیید وزن
                        </button>
                      )}
                      {canWarehouse && row.status === "approved" && (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void act(row, "deliver")}
                        >
                          ثبت تحویل
                        </button>
                      )}
                      {canWarehouse &&
                        ["delivered", "in_use"].includes(row.status) &&
                        row.deliveredKg > row.consumedKg && (
                          <button
                            type="button"
                            className="secondary small-action"
                            onClick={() => void act(row, "return-remainder")}
                          >
                            برگشت مانده
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={8} className="empty-cell">
                  هنوز درخواست مواد تزریق ثبت نشده است.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {dialogNode}
    </article>
  );
}

export function FormsView({
  plans,
  productionOrders,
  cleanroomRequests,
  currentUser,
  records,
  products,
  revisions,
  bomLines,
  personnel,
  productionCriteriaTemplates,
  warehouses,
  onChanged,
}: {
  plans: ProductionPlanRecord[];
  productionOrders: ProductionOrder[];
  cleanroomRequests: CleanroomMaterialRequest[];
  currentUser: FactoryUser;
  records: WorkflowRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  bomLines: BomLine[];
  personnel: ProductionPersonnel[];
  productionCriteriaTemplates: ProductionCriteriaTemplate[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const allowedFormTypes = allowedWorkflowTypes(currentUser.roleTitle);
  const roleDefault: WorkflowRecord["formType"] =
    allowedFormTypes[0] || "production";
  const [formType, setFormType] =
    useState<WorkflowRecord["formType"]>(roleDefault);
  const [selectedPlanId, setSelectedPlanId] = useState(
    plans.find((plan) => plan.status === "active")?.id || plans[0]?.id || "",
  );
  const [selectedOrderId, setSelectedOrderId] = useState(
    productionOrders.find((order) => order.status === "released")?.id || "",
  );
  const [selectedCleanroomRequestId, setSelectedCleanroomRequestId] =
    useState("");
  const [operatorPersonnelId, setOperatorPersonnelId] = useState("");
  const [personnelSearch, setPersonnelSearch] = useState("");
  const [wasteRows, setWasteRows] = useState<ProductionWasteRow[]>([]);
  const [inspectionRows, setInspectionRows] = useState<ProductionInspectionRow[]>([
    emptyProductionInspection(),
  ]);
  const [total, setTotal] = useState(0);
  const [accepted, setAccepted] = useState(0);
  const [repaired, setRepaired] = useState(0);
  const [scrap, setScrap] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [qcStage, setQcStage] = useState<"incoming" | "in-process" | "final">(
    "in-process",
  );
  const [qcChecks, setQcChecks] = useState<Record<string, string>>({});
  const [qcDefects, setQcDefects] = useState([
    { part: "سایر", count: 0, reason: "سایر" },
  ]);
  const [selectedBomRevisionId, setSelectedBomRevisionId] = useState("");
  const [injectionMaterialRequestId, setInjectionMaterialRequestId] =
    useState("");
  const [injectionMaterialRequests, setInjectionMaterialRequests] = useState<
    InjectionMaterialRequest[]
  >([]);
  const [injectionOutputItemName, setInjectionOutputItemName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const selectedOrder =
    productionOrders.find(
      (order) => order.id === selectedOrderId && order.status === "released",
    ) || productionOrders.find((order) => order.status === "released");
  const eligibleCleanroomRequests = cleanroomRequests.filter(
    (request) =>
      request.productionOrderId === selectedOrder?.id &&
      ["partially_delivered", "delivered"].includes(request.status),
  );
  const selectedCleanroomRequest =
    eligibleCleanroomRequests.find(
      (request) => request.id === selectedCleanroomRequestId,
    ) || eligibleCleanroomRequests[0];
  const selectedPlan =
    formType === "production" && selectedOrder
      ? plans.find((plan) => plan.id === selectedOrder.planId)
      : plans.find((plan) => plan.id === selectedPlanId) ||
        plans.find((plan) => plan.status === "active") ||
        plans[0];
  const selectedProduct = catalogProductForPlan(
    products,
    selectedPlan?.productName || "",
  );
  const productRevisions = revisions
    .filter((revision) => revision.productId === selectedProduct?.id)
    .sort((a, b) => b.revisionNo - a.revisionNo);
  const selectedBomRevision =
    formType === "production" && selectedOrder
      ? productRevisions.find(
          (revision) => revision.id === selectedOrder.bomRevisionId,
        )
      : productRevisions.find(
          (revision) => revision.id === selectedBomRevisionId,
        ) ||
        productRevisions.find((revision) => revision.status === "active") ||
        productRevisions[0];
  const wasteItemOptions = Array.from(
    new Set(
      bomLines
        .filter((line) => line.bomRevisionId === selectedBomRevision?.id)
        .map((line) => line.itemName.trim())
        .filter(Boolean),
    ),
  );
  const visiblePersonnel = personnel.filter((person) => {
    const query = personnelSearch.trim().toLocaleLowerCase("fa");
    if (!query) return true;
    return `${person.fullName} ${person.personnelNo} ${person.department} ${person.jobTitle}`
      .toLocaleLowerCase("fa")
      .includes(query);
  });
  const currentBomRevision = productRevisions.find((revision) => revision.status === "active");
  const criteriaResolution = useMemo(
    () => resolveInProcessCriteria(
      selectedProduct &&
        selectedBomRevision?.status === "active" &&
        selectedBomRevision.id === currentBomRevision?.id
        ? { id: selectedProduct.id, family: selectedProduct.family }
        : null,
      productionCriteriaTemplates,
    ),
    [
      currentBomRevision?.id,
      productionCriteriaTemplates,
      selectedBomRevision?.id,
      selectedBomRevision?.status,
      selectedProduct,
    ],
  );
  const packingWarehouse = warehouses.find(
    (warehouse) => warehouse.code === "WH-PACK" && warehouse.isActive,
  );
  const usableInjectionRequests = injectionMaterialRequests.filter(
    (row) =>
      ["delivered", "in_use"].includes(row.status) &&
      Number(row.deliveredKg) > Number(row.consumedKg),
  );
  const selectedInjectionRequest = usableInjectionRequests.find(
    (row) => row.id === injectionMaterialRequestId,
  );
  const workOrderCode =
    formType === "production"
      ? selectedOrder?.orderCode || "—"
      : formType === "injection"
        ? selectedInjectionRequest?.requestNo || "درخواست مواد"
        : selectedPlan
          ? `WO-${selectedPlan.planCode}`
          : "—";
  const labels = {
    production: "ثبت تولید روزانه",
    injection: "تزریق",
    qc: "کنترل کیفیت",
  };
  const activeQcChecks = qcChecklist[qcStage];
  const qcReady =
    formType !== "qc" ||
    activeQcChecks.every(([key]) => Boolean(qcChecks[key]));
  const qcDefectTotal = qcDefects.reduce(
    (sum, row) => sum + Number(row.count || 0),
    0,
  );
  const qcDefectsReady =
    formType !== "qc" || rejected === 0 || qcDefectTotal === rejected;
  const qcDefectPartOptions = Array.from(
    new Set(
      modulesForProduct(selectedPlan?.productName || "").flatMap(
        (module) => module.parts,
      ),
    ),
  );
  if (!qcDefectPartOptions.includes("سایر")) qcDefectPartOptions.push("سایر");
  const isManager = currentUser.roleTitle.includes("مدیر تولید");
  const visibleRecords = records.filter((record) =>
    allowedFormTypes.includes(record.formType),
  );
  const requestCorrection = async (record: WorkflowRecord) => {
    const values = await openDialog({
      title: "ثبت اصلاحیه فرم قفل‌شده",
      description:
        "فرم اصلی تغییر نمی‌کند؛ اصلاحیه با تاریخ، ساعت و نام کاربر در سابقه می‌ماند.",
      confirmLabel: "ثبت اصلاحیه",
      fields: [
        { name: "reason", label: "علت اصلاحیه", required: true },
        {
          name: "details",
          label: "شرح مقدار یا اطلاعات صحیح",
          type: "textarea",
          placeholder: "اختیاری",
        },
      ],
    });
    if (!values?.reason.trim()) return;
    const response = await fetch("/api/form-corrections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceType: "workflow",
        sourceId: record.id,
        reason: values.reason,
        correctionData: { details: values.details || "" },
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "ثبت اصلاحیه انجام نشد.");
      return;
    }
    setSavedId("اصلاحیه با سابقه ثبت شد");
    window.setTimeout(() => setSavedId(""), 4000);
  };

  useEffect(() => {
    const firstActivePlan =
      plans.find((plan) => plan.status === "active") || plans[0];
    if (
      firstActivePlan &&
      (!selectedPlanId ||
        !plans.some(
          (plan) => plan.id === selectedPlanId && plan.status === "active",
        ))
    )
      setSelectedPlanId(firstActivePlan.id);
  }, [plans, selectedPlanId]);

  useEffect(() => {
    if (
      !productionOrders.some(
        (order) => order.id === selectedOrderId && order.status === "released",
      )
    )
      setSelectedOrderId(
        productionOrders.find((order) => order.status === "released")?.id || "",
      );
  }, [productionOrders, selectedOrderId]);

  useEffect(() => {
    if (
      !productRevisions.some(
        (revision) => revision.id === selectedBomRevisionId,
      )
    ) {
      setSelectedBomRevisionId(
        productRevisions.find((revision) => revision.status === "active")?.id ||
          productRevisions[0]?.id ||
          "",
      );
    }
  }, [productRevisions, selectedBomRevisionId]);

  useEffect(() => {
    if (!allowedFormTypes.includes(formType) && allowedFormTypes[0])
      setFormType(allowedFormTypes[0]);
  }, [allowedFormTypes, formType]);

  useEffect(() => {
    setTotal(0);
    setAccepted(0);
    setRepaired(0);
    setScrap(0);
    setRejected(0);
    setQcDefects([{ part: "سایر", count: 0, reason: "سایر" }]);
    setOperatorPersonnelId("");
    setPersonnelSearch("");
    setWasteRows([]);
    setInspectionRows([emptyProductionInspection()]);
    setError("");
  }, [formType]);

  useEffect(() => {
    setWasteRows([]);
    setInspectionRows([emptyProductionInspection()]);
  }, [selectedOrderId]);

  useEffect(() => {
    setInspectionRows((all) => all.map((row) => {
      const official = createProductionInspection(criteriaResolution, row.inspectionTime);
      return {
        ...row,
        criteriaTemplateId: official.criteriaTemplateId,
        criteriaTemplateNameSnapshot: official.criteriaTemplateNameSnapshot,
        parameterResults: official.parameterResults,
      };
    }));
  }, [criteriaResolution]);

  useEffect(() => {
    if (
      injectionMaterialRequestId &&
      !usableInjectionRequests.some(
        (row) => row.id === injectionMaterialRequestId,
      )
    )
      setInjectionMaterialRequestId("");
  }, [injectionMaterialRequestId, usableInjectionRequests]);

  // When an optional cleanroom request is selected, مصرف هر قطعه متناسب با تعداد کل تولید is calculated by the API.
  const balanced =
    formType === "production"
      ? accepted + repaired === total
      : formType === "injection"
        ? accepted + scrap === total
        : accepted + rejected === total;
  const productionChildrenValidation =
    formType === "production"
      ? validateProductionChildren({
          totalCount: total,
          operatorPersonnelId,
          wasteRows,
          inspections: inspectionRows,
          criteriaResolution,
        })
      : { ok: true, error: "" };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (
      !allowedFormTypes.includes(formType) ||
      (formType !== "injection" && !selectedPlan) ||
      !balanced ||
      total <= 0 ||
      !qcReady ||
      !qcDefectsReady ||
      (formType === "production" && (!selectedBomRevision || !selectedOrder))
    )
      return;
    if (!productionChildrenValidation.ok) {
      setError(productionChildrenValidation.error);
      return;
    }
    if (
      formType === "injection" &&
      (!injectionMaterialRequestId ||
        !injectionOutputItemName.trim() ||
        !String(form.get("outputLotNumber") ?? "").trim())
    ) {
      setError(
        "ابتدا درخواست مواد تحویل‌شده، نام قطعه و Lot خروجی را مشخص کنید.",
      );
      return;
    }
    if (
      formType === "production" &&
      (!packingWarehouse ||
        !selectedOrder?.productName ||
        !selectedOrder.lotNumber)
    ) {
      setError("محصول و Lot باید در برنامه اجرایی مشخص شده باشند.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/workflow-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formType,
          planId: formType === "injection" ? "" : selectedPlan?.id || "",
          planCode:
            formType === "injection" ? "" : selectedPlan?.planCode || "",
          workOrderCode,
          productName:
            formType === "injection"
              ? selectedInjectionRequest?.partName || injectionOutputItemName
              : selectedPlan?.productName || "",
          bomRevisionId:
            formType === "production" ? selectedBomRevision?.id : "",
          bomRevisionNo:
            formType === "production" ? selectedBomRevision?.revisionNo : 0,
          productionOrderId: formType === "production" ? selectedOrder?.id : "",
          operatorPersonnelId: formType === "production" ? operatorPersonnelId : "",
          wasteRows: formType === "production" ? wasteRows : [],
          inspections: formType === "production" ? inspectionRows : [],
          cleanroomRequestId:
            formType === "production" ? selectedCleanroomRequest?.id || "" : "",
          workDate: form.get("workDate"),
          shift: "",
          moduleName:
            formType === "injection"
              ? form.get("outputItemName")
              : form.get("moduleName"),
          machineCode: form.get("machineCode"),
          moldCode: form.get("moldCode"),
          injectionMaterialRequestId,
          materialName:
            selectedInjectionRequest?.materialName || form.get("materialName"),
          colorName:
            selectedInjectionRequest?.colorName || form.get("colorName"),
          materialLot:
            selectedInjectionRequest?.materialLot || form.get("materialLot"),
          qcStage,
          plannedCount:
            formType === "production" ? 0 : form.get("plannedCount"),
          totalCount: total,
          acceptedCount: accepted,
          repairedCount: repaired,
          scrapCount: formType === "production" ? 0 : scrap,
          rejectedCount: rejected,
          cycleSeconds: form.get("cycleSeconds"),
          materialKg: form.get("materialKg"),
          materialItemId: selectedInjectionRequest?.materialItemId || "",
          outputWarehouseId:
            formType === "production" ? packingWarehouse?.id : "",
          outputItemName:
            formType === "production"
              ? selectedOrder?.productName
              : form.get("outputItemName"),
          outputLotNumber:
            formType === "production"
              ? selectedOrder?.lotNumber
              : form.get("outputLotNumber"),
          startTime: form.get("startTime"),
          endTime: form.get("endTime"),
          result: form.get("result"),
          inspectionDetails: JSON.stringify({
            checks: activeQcChecks.map(([key, item, requirement]) => ({
              key,
              item,
              requirement,
              status: qcChecks[key] || "",
            })),
            defects:
              formType === "qc"
                ? qcDefects.filter((row) => Number(row.count) > 0)
                : [],
            injection:
              formType === "injection"
                ? {
                    scrapPartWeightKg: form.get("scrapPartWeightKg"),
                    runnerScrapKg: form.get("runnerScrapKg"),
                    clumpKg: form.get("clumpKg"),
                    returnedMaterialKg: form.get("returnedMaterialKg"),
                    polystyreneKg: form.get("polystyreneKg"),
                  }
                : undefined,
          }),
          notes: form.get("notes"),
          createdByUserId: currentUser.id,
          createdByName: currentUser.displayName,
        }),
      });
      const data = (await response.json()) as {
        record?: WorkflowRecord;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ثبت فرم انجام نشد.");
      setSavedId(data.record?.id || "ثبت جدید");
      setTotal(0);
      setAccepted(0);
      setRepaired(0);
      setScrap(0);
      setRejected(0);
      setWasteRows([]);
      setInspectionRows([emptyProductionInspection()]);
      await onChanged();
      window.setTimeout(() => setSavedId(""), 4000);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت فرم انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (!allowedFormTypes.length)
    return (
      <section className="notice">
        <div className="pulse" />
        <b>ثبت QC از فرم تخصصی انجام می‌شود</b>
        <span>
          برای انتخاب محصول، ماژول، قطعه، قالب و ردیابی Lot به «فرم‌ها و بازرسی
          QC» بروید.
        </span>
      </section>
    );

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">گردش متصل کارخانه</p>
          <h1>
            {isManager
              ? "فرم‌های تولید و تزریق"
              : `فرم روزانه ${labels[roleDefault]}`}
          </h1>
          <p className="muted">
            دسترسی این صفحه بر اساس سمت کاربر محدود شده و هر ثبت به دستور تولید
            متصل می‌شود.
          </p>
        </div>
        <span className="revision-chip">
          دسترسی نقش: {currentUser.roleTitle}
        </span>
      </div>
      <div className="workflow-tabs">
        {workflowTabs
          .filter((tab) => allowedFormTypes.includes(tab.id))
          .map((tab, index, tabs) => (
            <Fragment key={tab.id}>
              <button
                className={formType === tab.id ? "active" : ""}
                onClick={() => setFormType(tab.id)}
              >
                <b>{tab.step}</b>
                <span>{tab.label}</span>
              </button>
              {index < tabs.length - 1 && <i>←</i>}
            </Fragment>
          ))}
      </div>
      {formType === "injection" && (
        <InjectionMaterialRequestsPanel
          currentUser={currentUser}
          compact
          onUpdated={setInjectionMaterialRequests}
        />
      )}
      {formType === "production" &&
      !productionOrders.some((order) => order.status === "released") ? (
        <div className="notice">
          <div className="pulse" />
          <b>ابتدا دستور تولید روزانه ثبت کنید</b>
          <span>
            فرم تولید فقط از روی دستور بازِ دارای محصول، تعداد و BOM قابل ثبت
            است.
          </span>
        </div>
      ) : formType !== "injection" && !plans.length ? (
        <div className="notice">
          <div className="pulse" />
          <b>ابتدا برنامه تولید ثبت کنید</b>
          <span>بدون برنامه فعال، فرم‌های تولید و QC قابل ثبت نیستند.</span>
        </div>
      ) : (
        <form key={formType} className="panel workflow-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>فرم روزانه {labels[formType]}</h3>
              <p>
                ثبت‌کننده: {currentUser.displayName} · {currentUser.roleTitle}
              </p>
            </div>
            <span className="badge blue">{workOrderCode}</span>
          </div>
          <div className="workflow-link-strip">
            <div>
              <span>
                {formType === "injection" ? "درخواست مواد" : "برنامه تولید"}
              </span>
              <b>
                {formType === "injection"
                  ? selectedInjectionRequest?.requestNo || "انتخاب نشده"
                  : selectedPlan?.planCode}
              </b>
            </div>
            <div>
              <span>{formType === "injection" ? "قطعه تزریقی" : "محصول"}</span>
              <b>
                {formType === "injection"
                  ? selectedInjectionRequest?.partName || "—"
                  : selectedPlan?.productName}
              </b>
            </div>
            <div>
              <span>
                {formType === "injection" ? "مرجع روزانه" : "دستور تولید"}
              </span>
              <b>{workOrderCode}</b>
            </div>
            {formType === "production" && (
              <div>
                <span>BOM مصرف‌شده امروز</span>
                <b>
                  {selectedBomRevision
                    ? `BOM ${selectedBomRevision.revisionNo}`
                    : "تعریف نشده"}
                </b>
              </div>
            )}
          </div>
          <div className="fields two">
            {formType === "production" ? (
              <label>
                محصول از برنامه اجرایی
                <select
                  value={selectedOrder?.id || ""}
                  onChange={(event) => {
                    setSelectedOrderId(event.target.value);
                    setSelectedCleanroomRequestId("");
                  }}
                >
                  {productionOrders
                    .filter((order) => order.status === "released")
                    .map((order) => (
                      <option value={order.id} key={order.id}>
                        {order.orderCode} · {order.productName} · Lot{" "}
                        {order.lotNumber || "—"}
                      </option>
                    ))}
                </select>
              </label>
            ) : formType === "injection" ? (
              <label>
                مرجع فرم
                <input
                  value={
                    selectedInjectionRequest?.requestNo ||
                    "از بخش درخواست مواد انتخاب کنید"
                  }
                  readOnly
                />
              </label>
            ) : (
              <label>
                محصول / ردیف برنامه
                <select
                  value={selectedPlanId}
                  onChange={(event) => {
                    setSelectedPlanId(event.target.value);
                    setSelectedBomRevisionId("");
                  }}
                >
                  {plans
                    .filter((plan) => plan.status === "active")
                    .map((plan) => (
                      <option value={plan.id} key={plan.id}>
                        {plan.productName} · هدف:{" "}
                        {formatNumber(plan.targetCount)} · {plan.planMonth}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <JalaliDatePicker
              label="تاریخ"
              name="workDate"
              defaultValue={
                selectedOrder?.workDate || toJalaliString(new Date())
              }
            />
          </div>
          {formType === "production" && (
            <>
              <div className="fields two">
                <label>
                  نسخه BOM برنامه اجرایی
                  <input
                    value={
                      selectedBomRevision
                        ? `${selectedBomRevision.bomName || `BOM ${selectedBomRevision.revisionNo}`} · نسخه ${selectedBomRevision.revisionNo}`
                        : "تعریف نشده"
                    }
                    disabled
                  />
                </label>
                <p className="form-hint">
                  نسخه BOM در ابلاغ اجرایی ثابت است. مسئول اجرا:{" "}
                  {selectedOrder?.responsibleName || "—"}
                </p>
              </div>
              <div className="fields two">
                <label>
                  درخواست قطعات کلین‌روم (اختیاری)
                  <select
                    value={selectedCleanroomRequest?.id || ""}
                    onChange={(event) =>
                      setSelectedCleanroomRequestId(event.target.value)
                    }
                  >
                    <option value="">بدون اتصال به درخواست قطعه</option>
                    {eligibleCleanroomRequests.map((request) => (
                      <option value={request.id} key={request.id}>
                        {request.requestNo} ·{" "}
                        {request.status === "delivered"
                          ? "تحویل کامل"
                          : "تحویل ناقص"}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="form-hint">
                  در صورت انتخاب، مصرف قطعات به همان درخواست کلین‌روم متصل
                  می‌شود.
                </p>
              </div>
              <div className="fields three">
                <label>
                  محصول تحویلی به بسته‌بندی
                  <select
                    name="outputItemName"
                    value={selectedOrder?.productName || ""}
                    disabled
                  >
                    <option>
                      {selectedOrder?.productName ||
                        "از برنامه اجرایی انتخاب کنید"}
                    </option>
                  </select>
                </label>
                <label>
                  Lot تحویل مونتاژ
                  <input
                    name="outputLotNumber"
                    value={selectedOrder?.lotNumber || ""}
                    readOnly
                  />
                </label>
                <label>
                  مسیر تحویل
                  <input
                    value={`QC → ${packingWarehouse?.name || "انبار بسته‌بندی"} → انبار محصول نهایی`}
                    disabled
                  />
                </label>
              </div>
              <p className="form-hint">
                خروجی سالم با Lot برنامه اجرایی در انتظار QC قرار می‌گیرد؛ سپس
                به انبار بسته‌بندی و بعد از بسته‌بندی و QC نهایی به انبار محصول
                نهایی می‌رود.
              </p>
              <div className="production-parent-section">
                <div className="form-section-head separated">
                  <span>۱</span>
                  <div>
                    <h3>اطلاعات تولید و اپراتور</h3>
                    <p>
                      خانواده دقیق Product Master: {selectedProduct?.family || "—"}
                    </p>
                  </div>
                </div>
                <div className="fields two">
                  <label>
                    جست‌وجوی پرسنل
                    <input
                      type="search"
                      value={personnelSearch}
                      onChange={(event) => setPersonnelSearch(event.target.value)}
                      placeholder="جست‌وجوی پرسنل با نام یا شماره پرسنلی"
                    />
                  </label>
                  <label>
                    اپراتور فعال از Personnel Master
                    <select
                      name="operatorPersonnelId"
                      value={operatorPersonnelId}
                      onChange={(event) =>
                        setOperatorPersonnelId(
                          choosePersonnelId(event.target.value, personnel),
                        )
                      }
                      required
                    >
                      <option value="">انتخاب اپراتور</option>
                      {visiblePersonnel.map((person) => (
                        <option value={person.id} key={person.id}>
                          {person.fullName} · {person.personnelNo} · {person.department}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="production-qc-gap" role="status">
                  <b>وضعیت معیار رسمی بازرسی حین فرآیند</b>
                  <span>
                    {criteriaResolution.ready
                      ? criteriaResolution.templateName
                      : criteriaResolution.message || OFFICIAL_CRITERIA_GAP_MESSAGE}
                  </span>
                </div>
              </div>
            </>
          )}
          {formType === "injection" && (
            <>
              <div className="fields three">
                <label>
                  درخواست مواد تحویل‌شده
                  <select
                    value={injectionMaterialRequestId}
                    onChange={(event) => {
                      const id = event.target.value;
                      setInjectionMaterialRequestId(id);
                      const row = usableInjectionRequests.find(
                        (item) => item.id === id,
                      );
                      if (row) setInjectionOutputItemName(row.partName);
                    }}
                    required
                  >
                    <option value="">انتخاب درخواست</option>
                    {usableInjectionRequests.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.requestNo} · {row.materialName} · Lot{" "}
                        {row.materialLot || "—"} · مانده{" "}
                        {formatNumber(row.deliveredKg - row.consumedKg)} kg
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  دستگاه
                  <input
                    name="machineCode"
                    value={selectedInjectionRequest?.machineCode || ""}
                    readOnly
                  />
                </label>
                <label>
                  قالب
                  <input
                    name="moldCode"
                    value={selectedInjectionRequest?.moldCode || ""}
                    readOnly
                  />
                </label>
              </div>
              <div className="fields four">
                <label>
                  ماده / Lot
                  <input
                    value={
                      selectedInjectionRequest
                        ? `${selectedInjectionRequest.materialName} · ${selectedInjectionRequest.materialLot || "بدون Lot"}`
                        : "ابتدا درخواست را انتخاب کنید"
                    }
                    readOnly
                  />
                </label>
                <label>
                  رنگ / مستربچ
                  <input
                    name="colorName"
                    value={selectedInjectionRequest?.colorName || "بدون رنگ"}
                    readOnly
                  />
                </label>
                <label>
                  سیکل تزریق (ثانیه)
                  <input name="cycleSeconds" type="number" min="0" step="0.1" />
                </label>
                <label>
                  مصرف ماده (kg)
                  <input
                    name="materialKg"
                    type="number"
                    min="0.001"
                    max={
                      selectedInjectionRequest
                        ? selectedInjectionRequest.deliveredKg -
                          selectedInjectionRequest.consumedKg
                        : undefined
                    }
                    step="0.001"
                    required
                  />
                </label>
              </div>
              <div className="fields three">
                <label>
                  ضایعات قطعه (kg)
                  <input
                    name="scrapPartWeightKg"
                    type="number"
                    min="0"
                    step="0.001"
                  />
                </label>
                <label>
                  راهگاه (kg)
                  <input
                    name="runnerScrapKg"
                    type="number"
                    min="0"
                    step="0.001"
                  />
                </label>
                <label>
                  کلوخه (kg)
                  <input name="clumpKg" type="number" min="0" step="0.001" />
                </label>
                <label>
                  مواد برگشتی (kg)
                  <input
                    name="returnedMaterialKg"
                    type="number"
                    min="0"
                    step="0.001"
                  />
                </label>
                <label>
                  پلی‌استایرن (kg)
                  <input
                    name="polystyreneKg"
                    type="number"
                    min="0"
                    step="0.001"
                  />
                </label>
                <label>
                  هدف تزریق
                  <input
                    name="plannedCount"
                    type="number"
                    min="0"
                    placeholder="تعداد برنامه امروز"
                  />
                </label>
              </div>
              <div className="fields two">
                <label>
                  قطعه خروجی
                  <input
                    name="outputItemName"
                    value={injectionOutputItemName}
                    onChange={(event) =>
                      setInjectionOutputItemName(event.target.value)
                    }
                    placeholder="مثلاً کانولای 10D"
                    required
                  />
                </label>
                <label>
                  Lot قطعه خروجی
                  <input
                    name="outputLotNumber"
                    defaultValue={selectedPlan?.lotNumber || ""}
                    required
                  />
                </label>
              </div>
              <p className="form-hint">
                ماده هنگام تحویل انبار از موجودی کم شده است؛ این فرم فقط مصرف
                واقعی را روی همان درخواست جمع می‌کند. باقی‌مانده نو در پایان
                برنامه توسط انبار به انبار مواد اولیه برگشت می‌خورد.
              </p>
            </>
          )}
          {formType === "qc" && (
            <>
              <div className="fields three">
                <label>
                  مرحله کنترل
                  <select
                    value={qcStage}
                    onChange={(event) => {
                      setQcStage(
                        event.target.value as
                          | "incoming"
                          | "in-process"
                          | "final",
                      );
                      setQcChecks({});
                    }}
                  >
                    <option value="in-process">کنترل حین تولید</option>
                    <option value="incoming">کنترل اقلام ورودی</option>
                    <option value="final">کنترل محصول نهایی</option>
                  </select>
                </label>
                <label>
                  نتیجه نهایی
                  <select name="result">
                    <option value="pass">تأیید</option>
                    <option value="conditional">تأیید مشروط</option>
                    <option value="fail">عدم تأیید</option>
                  </select>
                </label>
                <label>
                  شماره Lot
                  <input
                    name="materialLot"
                    defaultValue={selectedPlan?.lotNumber}
                  />
                </label>
              </div>
              <div className="qc-checklist">
                <div className="qc-checklist-head">
                  <b>
                    چک‌لیست{" "}
                    {qcStage === "final"
                      ? "محصول نهایی تروکار 10"
                      : qcStage === "incoming"
                        ? "اقلام ورودی"
                        : "حین تولید تروکار 10"}
                  </b>
                  <small>وضعیت همه موارد را قبل از ثبت مشخص کنید.</small>
                </div>
                {activeQcChecks.map(([key, item, requirement]) => (
                  <div className="qc-check-row" key={key}>
                    <div>
                      <b>{item}</b>
                      <small>{requirement}</small>
                    </div>
                    <select
                      aria-label={`وضعیت ${item}`}
                      value={qcChecks[key] || ""}
                      onChange={(event) =>
                        setQcChecks((current) => ({
                          ...current,
                          [key]: event.target.value,
                        }))
                      }
                    >
                      <option value="">وضعیت</option>
                      <option value="ok">تأیید</option>
                      <option value="ng">عدم تأیید</option>
                      <option value="na">نامرتبط</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="form-section-head separated">
                <span>ض</span>
                <div>
                  <h3>علت ردیف‌های ردشده</h3>
                  <p>
                    اگر نمونه رد شده دارید، جمع این ردیف‌ها باید با تعداد رد
                    برابر باشد.
                  </p>
                </div>
              </div>
              {qcDefects.map((row, index) => (
                <div className="defect-row" key={index}>
                  <select
                    value={row.part}
                    onChange={(event) =>
                      setQcDefects((all) =>
                        all.map((item, i) =>
                          i === index
                            ? { ...item, part: event.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    {qcDefectPartOptions.map((part) => (
                      <option key={part}>{part}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    value={row.count}
                    onChange={(event) =>
                      setQcDefects((all) =>
                        all.map((item, i) =>
                          i === index
                            ? { ...item, count: Number(event.target.value) }
                            : item,
                        ),
                      )
                    }
                    aria-label={`تعداد رد QC ${index + 1}`}
                  />
                  <select
                    value={row.reason}
                    onChange={(event) =>
                      setQcDefects((all) =>
                        all.map((item, i) =>
                          i === index
                            ? { ...item, reason: event.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    {scrapReasonOptions.map((reason) => (
                      <option key={reason}>{reason}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setQcDefects((all) =>
                        all.length > 1
                          ? all.filter((_, i) => i !== index)
                          : all,
                      )
                    }
                    aria-label="حذف ردیف"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div
                className={`form-hint ${qcDefectsReady ? "" : "form-error"}`}
              >
                جمع علل رد: {formatNumber(qcDefectTotal)} از{" "}
                {formatNumber(rejected)}
              </div>
              <button
                type="button"
                className="add-row"
                onClick={() =>
                  setQcDefects((all) => [
                    ...all,
                    { part: "سایر", count: 0, reason: "سایر" },
                  ])
                }
              >
                ＋ افزودن علت رد
              </button>
            </>
          )}
          <div
            className={`fields ${formType === "production" ? "three" : "three"} numeric-fields workflow-counts`}
          >
            <label htmlFor="workflow-total-count">
              {formType === "qc" ? "تعداد نمونه" : "تعداد کل"}
              <IntegerInput id="workflow-total-count" value={total} onValueChange={setTotal} />
            </label>
            <label className="healthy" htmlFor="workflow-accepted-count">
              {formType === "qc" ? "تعداد قبول" : "تعداد سالم"}
              <IntegerInput id="workflow-accepted-count" value={accepted} onValueChange={setAccepted} />
            </label>
            {formType === "production" && (
              <label htmlFor="workflow-repaired-count">
                تعمیری
                <IntegerInput id="workflow-repaired-count" value={repaired} onValueChange={setRepaired} />
              </label>
            )}
            {formType === "qc" ? (
              <label className="scrap" htmlFor="workflow-rejected-count">
                تعداد رد
                <IntegerInput id="workflow-rejected-count" value={rejected} onValueChange={setRejected} />
              </label>
            ) : formType === "injection" ? (
              <label className="scrap" htmlFor="workflow-scrap-count">
                ضایعات
                <IntegerInput id="workflow-scrap-count" value={scrap} onValueChange={setScrap} />
              </label>
            ) : null}
          </div>
          <div
            className={`balance-check ${balanced && total > 0 ? "ok" : "bad"}`}
          >
            <span>{balanced && total > 0 ? "✓" : "!"}</span>
            <div>
              <b>
                {balanced && total > 0
                  ? "تراز تعداد صحیح است"
                  : "جمع مقادیر با تعداد کل برابر نیست"}
              </b>
              <small>
                {formType === "production"
                  ? "سالم + تعمیری"
                  : formType === "injection"
                    ? "سالم + ضایعات"
                    : "قبول + رد"}{" "}
                ={" "}
                {formatNumber(
                  formType === "production"
                    ? accepted + repaired
                    : formType === "injection"
                      ? accepted + scrap
                      : accepted + rejected,
                )}
              </small>
            </div>
          </div>
          {formType === "production" && (
            <>
              <section className="production-child-section" aria-labelledby="production-waste-title">
                <div className="production-child-head">
                  <div>
                    <span>۲</span>
                    <div>
                      <h3 id="production-waste-title">ضایعات چندردیفی</h3>
                      <p>قلم ضایعات فقط از اقلام BOM همین محصول انتخاب می‌شود.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="add-row"
                    onClick={() =>
                      setWasteRows((all) =>
                        applyProductionEditorAction(
                          { wasteRows: all, inspections: inspectionRows },
                          {
                            type: "add-waste",
                            row: {
                              itemName: wasteItemOptions[0] || "",
                              quantity: 0,
                              reason: "سایر",
                            },
                          },
                        ).wasteRows,
                      )
                    }
                    disabled={!wasteItemOptions.length}
                  >
                    + افزودن ضایعات
                  </button>
                </div>
                {wasteRows.length ? (
                  <div className="production-child-list">
                    {wasteRows.map((row, index) => (
                      <div className="production-waste-row" key={`waste-${index}`}>
                        <label>
                          قلم / نوع
                          <select
                            value={row.itemName}
                            onChange={(event) =>
                              setWasteRows((all) =>
                                all.map((item, itemIndex) =>
                                  itemIndex === index
                                    ? { ...item, itemName: event.target.value }
                                    : item,
                                ),
                              )
                            }
                            required
                          >
                            <option value="">انتخاب قلم BOM</option>
                            {wasteItemOptions.map((itemName) => (
                              <option key={itemName} value={itemName}>
                                {itemName}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label htmlFor={`production-waste-quantity-${index}`}>
                          تعداد
                          <IntegerInput
                            id={`production-waste-quantity-${index}`}
                            value={row.quantity}
                            onValueChange={(quantity) =>
                              setWasteRows((all) =>
                                all.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, quantity } : item,
                                ),
                              )
                            }
                          />
                        </label>
                        <label>
                          علت موجود
                          <select
                            value={row.reason || ""}
                            onChange={(event) =>
                              setWasteRows((all) =>
                                all.map((item, itemIndex) =>
                                  itemIndex === index
                                    ? { ...item, reason: event.target.value }
                                    : item,
                                ),
                              )
                            }
                          >
                            {scrapReasonOptions.map((reason) => (
                              <option key={reason} value={reason}>
                                {reason}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="production-row-remove"
                          aria-label={`حذف ضایعات ${index + 1}`}
                          onClick={() =>
                            setWasteRows((all) =>
                              applyProductionEditorAction(
                                { wasteRows: all, inspections: inspectionRows },
                                { type: "remove-waste", index },
                              ).wasteRows,
                            )
                          }
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="production-child-empty">ضایعاتی برای این ثبت اضافه نشده است.</p>
                )}
              </section>

              <section className="production-child-section" aria-labelledby="production-inspection-title">
                <div className="production-child-head">
                  <div>
                    <span>۳</span>
                    <div>
                      <h3 id="production-inspection-title">بازرسی‌های حین فرآیند</h3>
                      <p>هر ساعت بازرسی یک شاهد مستقل است؛ تولید تجمعی با تعداد نمونه یکی نیست.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="add-row"
                    onClick={() =>
                      setInspectionRows((all) =>
                        applyProductionEditorAction(
                          { wasteRows, inspections: all },
                          { type: "add-inspection", criteriaResolution },
                        ).inspections,
                      )
                    }
                  >
                    + افزودن بازرسی
                  </button>
                </div>
                <div className="production-child-list">
                  {inspectionRows.map((row, index) => {
                    const sampleBalanced =
                      row.healthyCount + row.rejectedCount === row.sampleCount;
                    return (
                      <article className="production-inspection-card" key={`inspection-${index}`}>
                        <div className="production-inspection-card-head">
                          <b>بازرسی {formatNumber(index + 1)}</b>
                          <button
                            type="button"
                            className="production-row-remove"
                            aria-label={`حذف بازرسی ${index + 1}`}
                            onClick={() =>
                              setInspectionRows((all) =>
                                applyProductionEditorAction(
                                  { wasteRows, inspections: all },
                                  { type: "remove-inspection", index },
                                ).inspections,
                              )
                            }
                          >
                            ×
                          </button>
                        </div>
                        <div className="production-inspection-grid">
                          <label>
                            ساعت بازرسی
                            <input
                              type="time"
                              value={row.inspectionTime}
                              onChange={(event) =>
                                setInspectionRows((all) =>
                                  all.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, inspectionTime: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              required
                            />
                          </label>
                          <label htmlFor={`inspection-cumulative-${index}`}>
                            کل تولید تا این ساعت
                            <IntegerInput
                              id={`inspection-cumulative-${index}`}
                              value={row.cumulativeTotalCount}
                              onValueChange={(cumulativeTotalCount) =>
                                setInspectionRows((all) =>
                                  all.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, cumulativeTotalCount }
                                      : item,
                                  ),
                                )
                              }
                            />
                          </label>
                          <label htmlFor={`inspection-sample-${index}`}>
                            تعداد نمونه
                            <IntegerInput
                              id={`inspection-sample-${index}`}
                              value={row.sampleCount}
                              onValueChange={(sampleCount) =>
                                setInspectionRows((all) =>
                                  all.map((item, itemIndex) =>
                                    itemIndex === index ? { ...item, sampleCount } : item,
                                  ),
                                )
                              }
                            />
                          </label>
                          <label htmlFor={`inspection-healthy-${index}`}>
                            سالم
                            <IntegerInput
                              id={`inspection-healthy-${index}`}
                              value={row.healthyCount}
                              onValueChange={(healthyCount) =>
                                setInspectionRows((all) =>
                                  all.map((item, itemIndex) =>
                                    itemIndex === index ? { ...item, healthyCount } : item,
                                  ),
                                )
                              }
                            />
                          </label>
                          <label htmlFor={`inspection-rejected-${index}`}>
                            ردشده
                            <IntegerInput
                              id={`inspection-rejected-${index}`}
                              value={row.rejectedCount}
                              onValueChange={(rejectedCount) =>
                                setInspectionRows((all) =>
                                  all.map((item, itemIndex) =>
                                    itemIndex === index ? { ...item, rejectedCount } : item,
                                  ),
                                )
                              }
                            />
                          </label>
                          <label>
                            نتیجه
                            <select
                              value={row.result}
                              onChange={(event) =>
                                setInspectionRows((all) =>
                                  all.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? {
                                          ...item,
                                          result: event.target.value as "healthy" | "rejected",
                                        }
                                      : item,
                                  ),
                                )
                              }
                            >
                              <option value="healthy">سالم</option>
                              <option value="rejected">ردشده</option>
                            </select>
                          </label>
                          <label className="production-inspection-notes">
                            یادداشت
                            <input
                              value={row.notes || ""}
                              onChange={(event) =>
                                setInspectionRows((all) =>
                                  all.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? { ...item, notes: event.target.value }
                                      : item,
                                  ),
                                )
                              }
                              placeholder="مشاهده یا توضیح تکمیلی"
                            />
                          </label>
                        </div>
                        <div className={`production-count-check ${sampleBalanced ? "ok" : "bad"}`}>
                          سالم + ردشده = {formatNumber(row.healthyCount + row.rejectedCount)} از {formatNumber(row.sampleCount)} نمونه
                        </div>
                        {criteriaResolution.ready && (
                          <div className="production-criteria-results">
                            <b>{criteriaResolution.templateName}</b>
                            {criteriaResolution.parameters.map((parameter) => {
                              const parameterResult = row.parameterResults?.find(
                                (result) => result.criterionId === parameter.id,
                              ) || {
                                criterionId: parameter.id,
                                resultValue: "",
                                status: "" as const,
                                notes: "",
                              };
                              const required = parameter.isRequired === true || Number(parameter.isRequired) === 1;
                              const updateParameter = (change: Record<string, string>) =>
                                setInspectionRows((all) => all.map((inspection, inspectionIndex) => {
                                  if (inspectionIndex !== index) return inspection;
                                  return {
                                    ...inspection,
                                    parameterResults: (inspection.parameterResults || []).map((result) =>
                                      result.criterionId === parameter.id ? { ...result, ...change } : result,
                                    ),
                                  };
                                }));
                              return (
                                <div className="production-criterion-row" key={parameter.id}>
                                  <div>
                                    <b>{parameter.criterion}</b>
                                    <span>{parameter.specification || "—"}</span>
                                  </div>
                                  {parameter.resultType === "number" ? (
                                    <label>
                                      نتیجه اندازه‌گیری{parameter.unit ? ` (${parameter.unit})` : ""}
                                      <input
                                        type="number"
                                        step="any"
                                        value={parameterResult.resultValue || ""}
                                        onChange={(event) => updateParameter({
                                          resultValue: event.target.value,
                                          status: deriveProductionParameterStatus(parameter, event.target.value),
                                        })}
                                        required={required}
                                      />
                                    </label>
                                  ) : (
                                    <label>
                                      نتیجه معیار
                                      <select
                                        value={parameterResult.status || ""}
                                        onChange={(event) => updateParameter({ status: event.target.value })}
                                        required={required}
                                      >
                                        <option value="">انتخاب</option>
                                        <option value="healthy">قبول</option>
                                        <option value="rejected">رد</option>
                                      </select>
                                    </label>
                                  )}
                                  <label>
                                    یادداشت معیار
                                    <input
                                      value={parameterResult.notes || ""}
                                      onChange={(event) => updateParameter({ notes: event.target.value })}
                                      placeholder="اختیاری"
                                    />
                                  </label>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            </>
          )}
          <label className="full-field note-field">
            توضیحات
            <textarea
              name="notes"
              placeholder="توقف، مغایرت، اقدام اصلاحی یا توضیح تکمیلی…"
            />
          </label>
          {formType === "qc" && !qcReady && (
            <div className="form-hint">
              برای ثبت فرم QC، وضعیت همه ردیف‌های چک‌لیست را مشخص کنید.
            </div>
          )}
          {formType === "qc" && !qcDefectsReady && (
            <div className="form-hint form-error">
              جمع علت‌های رد باید با تعداد رد QC برابر باشد.
            </div>
          )}
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button
              className="primary"
              type="submit"
              disabled={
                saving || !balanced || total <= 0 || !qcReady || !qcDefectsReady
              }
            >
              {saving ? "در حال ذخیره…" : `ثبت نهایی فرم ${labels[formType]}`}
            </button>
          </div>
        </form>
      )}
      <article className="panel table-panel workflow-history">
        <div className="panel-head">
          <div>
            <h3>سوابق فرم‌های قابل مشاهده</h3>
            <p>
              هر ثبت پس از نهایی‌شدن قفل می‌شود؛ در صورت اشتباه، اصلاحیه جداگانه
              همراه تاریخ، ساعت و نام کاربر ثبت می‌شود.
            </p>
          </div>
          <span className="badge green">
            {formatNumber(visibleRecords.length)} ثبت
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>نوع فرم</th>
                <th>تاریخ</th>
                <th>دستور تولید</th>
                <th>BOM</th>
                <th>شرح</th>
                <th>کل/نمونه</th>
                <th>قبول</th>
                <th>ضایعات/رد</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th>
                <th>اصلاحیه</th>
              </tr>
            </thead>
            <tbody>
              {visibleRecords.length ? (
                visibleRecords.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <span className="status active">
                        {labels[record.formType]}
                      </span>
                    </td>
                    <td>{normalizeJalaliDate(record.workDate)}</td>
                    <td>
                      <b>{record.workOrderCode}</b>
                    </td>
                    <td>
                      {record.formType === "production" && record.bomRevisionNo
                        ? `BOM ${record.bomRevisionNo}`
                        : "—"}
                    </td>
                    <td>
                      {record.moduleName ||
                        record.machineCode ||
                        ({
                          "in-process": "کنترل حین تولید",
                          incoming: "کنترل ورودی",
                          final: "کنترل نهایی",
                        }[record.qcStage] ??
                          record.qcStage)}
                    </td>
                    <td>{formatNumber(record.totalCount)}</td>
                    <td className="green-text">
                      {formatNumber(
                        record.acceptedCount + record.repairedCount,
                      )}
                    </td>
                    <td className="red-text">
                      {formatNumber(record.scrapCount + record.rejectedCount)}
                    </td>
                    <td>{record.createdByName}</td>
                    <td>
                      <span className="status done">قفل‌شده</span>
                    </td>
                    <td>
                      {isManager ||
                      record.createdByName === currentUser.displayName ? (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void requestCorrection(record)}
                        >
                          ثبت اصلاحیه
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={11} className="empty-cell">
                    هنوز فرمی برای این واحد ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      {savedId && (
        <div className="toast">
          <span>✓</span>
          <div>
            <b>
              {savedId.includes("اصلاحیه")
                ? "اصلاحیه در سابقه فرم ثبت شد"
                : "فرم به دستور تولید متصل و ذخیره شد"}
            </b>
            <small>{savedId}</small>
          </div>
        </div>
      )}
      {dialogNode}
    </section>
  );
}

function MaterialNeedsView({
  plans,
  products,
  revisions,
  lines,
  items,
  catalogItems,
  onOpenPurchase,
  canCreatePurchase,
}: {
  plans: ProductionPlanRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  items: InventoryItem[];
  catalogItems: InventoryCatalogItem[];
  onOpenPurchase: () => void;
  canCreatePurchase: boolean;
}) {
  const [liveItems, setLiveItems] = useState<InventoryItem[] | null>(null);
  const [liveCatalogItems, setLiveCatalogItems] = useState<
    InventoryCatalogItem[] | null
  >(null);
  const [selectedPlanId, setSelectedPlanId] = useState("all");
  useEffect(() => {
    let active = true;
    void fetch("/api/warehouses", { cache: "no-store" })
      .then(async (response) => ({
        ok: response.ok,
        data: (await response.json()) as {
          items?: InventoryItem[];
          catalogItems?: InventoryCatalogItem[];
        },
      }))
      .then(({ ok, data }) => {
        if (active && ok) {
          if (Array.isArray(data.items)) setLiveItems(data.items);
          if (Array.isArray(data.catalogItems))
            setLiveCatalogItems(data.catalogItems);
        }
      })
      .catch(() => {
        /* The normal application inventory remains available as fallback. */
      });
    return () => {
      active = false;
    };
  }, []);
  const availableItems = liveItems ?? items;
  const availableCatalogItems = liveCatalogItems ?? catalogItems;
  const activePlans = plans.filter((plan) => plan.status === "active");
  const filteredPlans =
    selectedPlanId === "all"
      ? activePlans
      : activePlans.filter((plan) => plan.id === selectedPlanId);
  // محاسبه باید دقیقاً با همان انتخاب فعلی کاربر انجام شود؛ با تغییر برنامه،
  // حتی اگر داده های انبار هنوز در حال تازه سازی باشند، نتیجه قبلی نمایش داده نشود.
  const needs = calculateMaterialNeeds(
    filteredPlans,
    products,
    revisions,
    lines,
    availableItems,
    availableCatalogItems,
  );
  const shortageCount = needs.filter((item) => item.shortage > 0).length;
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">BOM فعال × برنامه‌های ماهانه × موجودی انبار</p>
          <h1>کسری مواد و پیشنهاد خرید</h1>
          <p className="muted">
            نمای پیش‌فرض، نیاز تجمیعی همه برنامه‌های فعال است. برای بررسی یک
            برنامه، آن را از فیلتر انتخاب کنید.
          </p>
        </div>
        {canCreatePurchase && (
          <button type="button" className="primary" onClick={onOpenPurchase}>
            ثبت درخواست خرید
          </button>
        )}
      </div>
      <article className="panel">
        <div className="fields two">
          <label>
            مبنای محاسبه MRP
            <select
              value={selectedPlanId}
              onChange={(event) => setSelectedPlanId(event.target.value)}
            >
              <option value="all">تجمیع همه برنامه‌های فعال</option>
              {activePlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.planCode} · {plan.productName} ·{" "}
                  {formatNumber(plan.targetCount)} عدد
                </option>
              ))}
            </select>
          </label>
          <div className="form-hint">
            {selectedPlanId === "all"
              ? `${formatNumber(activePlans.length)} برنامه فعال در محاسبه هستند.`
              : "نیاز و کسری فقط برای برنامه انتخاب‌شده محاسبه می‌شود."}
          </div>
        </div>
      </article>
      <div className="report-kpis">
        <article className="panel">
          <span>برنامه در محاسبه</span>
          <strong>{formatNumber(filteredPlans.length)}</strong>
          <small>
            {selectedPlanId === "all"
              ? "تجمیع برنامه‌های فعال"
              : "فیلتر برنامه انتخاب‌شده"}
          </small>
        </article>
        <article className="panel">
          <span>اقلام دارای کسری</span>
          <strong className={shortageCount ? "red-text" : "green-text"}>
            {formatNumber(shortageCount)}
          </strong>
          <small>
            {shortageCount ? "نیازمند تامین یا انتقال" : "کسری محاسبه نشد"}
          </small>
        </article>
        <article className="panel">
          <span>ردیف‌های BOM محاسبه‌شده</span>
          <strong>{formatNumber(needs.length)}</strong>
          <small>نسخه فعال محصول</small>
        </article>
        <article className="panel">
          <span>وضعیت موجودی</span>
          <strong>{shortageCount ? "نیازمند اقدام" : "کافی"}</strong>
          <small>موجودی همه انبارها تجمیع شده است</small>
        </article>
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>ریز نیاز مواد و قطعات</h3>
            <p>ردیف‌های قرمز یعنی موجودی ثبت‌شده برای پوشش برنامه کافی نیست.</p>
          </div>
          <span className={`badge ${shortageCount ? "red" : "green"}`}>
            {formatNumber(shortageCount)} کسری
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>قلم</th>
                <th>برنامه‌های مرتبط</th>
                <th>نیاز برنامه</th>
                <th>موجودی ثبت‌شده</th>
                <th>کسری / مازاد</th>
              </tr>
            </thead>
            <tbody>
              {needs.length ? (
                needs.map((item) => (
                  <tr key={`${item.itemName}-${item.unit}`}>
                    <td>
                      <b>{item.itemName}</b>
                      <small className="table-subline">{item.unit}</small>
                    </td>
                    <td>{item.plans.join("، ")}</td>
                    <td>
                      {formatNumber(item.required)} {item.unit}
                    </td>
                    <td>
                      {formatNumber(item.stock)} {item.unit}
                    </td>
                    <td className={item.shortage ? "red-text" : "green-text"}>
                      {item.shortage
                        ? `${formatNumber(item.shortage)} کسری`
                        : "کافی"}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    برای محاسبه، برنامه فعال و BOM دارای مقدار مصرف لازم است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}

type ActionAlert = {
  id: string;
  level: "critical" | "warning" | "info";
  title: string;
  detail: string;
  target: View;
  count: number;
  owner: string;
  nextStep: string;
  buttonLabel: string;
  examples: string[];
};
function SystemAlertsView({
  items,
  products,
  revisions,
  lines,
  purchases,
  releases,
  orders,
  onNavigate,
}: {
  items: InventoryItem[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  purchases: PurchaseRequest[];
  releases: QualityRelease[];
  orders: ProductionOrder[];
  onNavigate: (view: View) => void;
}) {
  const alerts = useMemo<ActionAlert[]>(() => {
    const examples = (values: string[]) => [...new Set(values.filter(Boolean))].slice(0, 3);
    const negative = items.filter((item) => Number(item.currentQty) < 0);
    const reorder = items.filter(
      (item) =>
        Number(item.minQty) > 0 &&
        Number(item.currentQty) >= 0 &&
        Number(item.currentQty) <= Number(item.minQty),
    );
    const withoutMinimum = items.filter((item) => Number(item.minQty) <= 0);
    const incompleteBom = products.filter(
      (product) =>
        Boolean(product.isActive) &&
        (() => {
          const revision = revisions.find(
            (row) => row.productId === product.id && row.status === "active",
          );
          if (!revision) return true;
          const revisionLines = lines.filter((line) => line.bomRevisionId === revision.id);
          return !revisionLines.length || revisionLines.some((line) => !line.catalogItemId);
        })(),
    );
    const pendingApproval = purchases.filter((request) => request.status === "pending");
    const awaitingPurchase = purchases.filter((request) => request.status === "approved");
    const awaitingReceipt = purchases.filter((request) => request.status === "purchased");
    const rejected = releases.filter((release) => release.status === "qc_rejected");
    const pendingQc = releases.filter((release) => release.status === "pending_qc");
    const openOrders = orders.filter((order) => order.status === "released");
    const levelOrder = { critical: 0, warning: 1, info: 2 } as const;
    return [
      negative.length
        ? {
            id: "negative",
            level: "critical",
            title: "موجودی منفی",
            detail: "گردش انبار این اقلام باید قبل از ادامه ثبت اصلاح شود.",
            target: "warehouse",
            count: negative.length,
            owner: "سرپرست انبار مربوط",
            nextStep: "کاردکس کالا را باز کنید، گردش اشتباه را اصلاح و مانده را تأیید کنید.",
            buttonLabel: "اصلاح موجودی",
            examples: examples(negative.map((item) => item.itemName)),
          }
        : null,
      reorder.length
        ? {
            id: "reorder",
            level: "warning",
            title: "رسیدن به حد سفارش",
            detail: "موجودی به حداقل تعریف‌شده رسیده و نیازمند تصمیم خرید است.",
            target: "warehouse",
            count: reorder.length,
            owner: "انبار و واحد خرید",
            nextStep: "موجودی واقعی و نیاز تولید را بررسی و در صورت نیاز درخواست خرید ثبت کنید.",
            buttonLabel: "بررسی کسری‌ها",
            examples: examples(reorder.map((item) => item.itemName)),
          }
        : null,
      withoutMinimum.length
        ? {
            id: "minimum",
            level: "info",
            title: "کالاهای بدون حد سفارش",
            detail: "برای این اقلام حداقل موجودی تعریف نشده؛ هشدار کمبود آن‌ها قابل محاسبه نیست.",
            target: "warehouse",
            count: withoutMinimum.length,
            owner: "سرپرست انبار",
            nextStep: "حداقل و مقدار سفارش هر کالای فعال را در اطلاعات موجودی تکمیل کنید.",
            buttonLabel: "تکمیل حد سفارش",
            examples: examples(withoutMinimum.map((item) => item.itemName)),
          }
        : null,
      incompleteBom.length
        ? {
            id: "bom",
            level: "warning",
            title: "BOM ناقص یا بدون اتصال کالا",
            detail:
              "تا اتصال همه اقلام به کد کالای مرکزی، محاسبه MRP قابل اتکا نیست.",
            target: "bom",
            count: incompleteBom.length,
            owner: "مهندسی محصول / مدیر BOM",
            nextStep: "ردیف‌های فاقد اتصال را به کالای مرکزی انبار متصل کنید.",
            buttonLabel: "تکمیل BOM",
            examples: examples(incompleteBom.map((product) => product.name)),
          }
        : null,
      pendingApproval.length
        ? {
            id: "purchase-approval",
            level: "warning",
            title: "خریدهای منتظر تأیید",
            detail: "درخواست ثبت شده اما هنوز تأیید یا رد نشده است.",
            target: "purchase",
            count: pendingApproval.length,
            owner: "تأییدکننده خرید",
            nextStep: "ضرورت، مقدار و اولویت را بررسی و نتیجه را ثبت کنید.",
            buttonLabel: "تأیید درخواست‌ها",
            examples: examples(pendingApproval.map((request) => request.subject)),
          }
        : null,
      awaitingPurchase.length
        ? {
            id: "purchase-order",
            level: "info",
            title: "خریدهای تأییدشده و انجام‌نشده",
            detail: "درخواست تأیید شده اما خرید آن هنوز ثبت نشده است.",
            target: "purchase",
            count: awaitingPurchase.length,
            owner: "مسئول خرید",
            nextStep: "تأمین‌کننده و نتیجه خرید را ثبت کنید.",
            buttonLabel: "ثبت نتیجه خرید",
            examples: examples(awaitingPurchase.map((request) => request.subject)),
          }
        : null,
      awaitingReceipt.length
        ? {
            id: "purchase-receipt",
            level: "warning",
            title: "خریدهای منتظر تحویل انبار",
            detail: "خرید انجام شده اما رسید انبار هنوز نهایی نشده است.",
            target: "purchase",
            count: awaitingReceipt.length,
            owner: "سرپرست انبار",
            nextStep: "کالا را کنترل و تحویل انبار را در همان درخواست ثبت کنید.",
            buttonLabel: "ثبت تحویل انبار",
            examples: examples(awaitingReceipt.map((request) => request.subject)),
          }
        : null,
      rejected.length
        ? {
            id: "qc",
            level: "critical",
            title: "بچ‌های ردشده در QC",
            detail: "بچ رد شده و باید NCR، اصلاح یا تصمیم ضایعات برای آن ثبت شود.",
            target: "qc-inspections",
            count: rejected.length,
            owner: "سرپرست QC و مسئول تولید",
            nextStep: "علت عدم انطباق و تصمیم نهایی بچ را ثبت کنید.",
            buttonLabel: "تعیین تکلیف QC",
            examples: examples(rejected.map((release) => release.itemName)),
          }
        : null,
      pendingQc.length
        ? {
            id: "qc-pending",
            level: "warning",
            title: "بچ‌های منتظر بازرسی QC",
            detail: "بچ تحویل کنترل کیفیت شده اما نتیجه بازرسی ثبت نشده است.",
            target: "qc-inspections",
            count: pendingQc.length,
            owner: "واحد کنترل کیفیت",
            nextStep: "چک‌لیست را تکمیل و نتیجه تأیید یا رد را ثبت کنید.",
            buttonLabel: "انجام بازرسی",
            examples: examples(pendingQc.map((release) => release.itemName)),
          }
        : null,
      openOrders.length
        ? {
            id: "orders",
            level: "info",
            title: "ابلاغ‌های اجرایی باز",
            detail:
              "دستورهای تولیدی که هنوز تاریخ انجام واقعی و بستن ابلاغ ندارند.",
            target: "work-orders",
            count: openOrders.length,
            owner: "مسئول تولید هر دستور",
            nextStep: "پیشرفت واقعی را ثبت و دستورهای تکمیل‌شده را ببندید.",
            buttonLabel: "پیگیری ابلاغ‌ها",
            examples: examples(openOrders.map((order) => order.orderCode)),
          }
        : null,
    ].filter((alert): alert is ActionAlert => Boolean(alert)).sort((left, right) => levelOrder[left.level] - levelOrder[right.level]);
  }, [items, lines, orders, products, purchases, releases, revisions]);
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">کنترل مدیریتی روزانه</p>
          <h1>نیازمند اقدام</h1>
          <p className="muted">
            این صفحه از موجودی، BOM، خرید، QC و ابلاغ تولید ساخته می‌شود؛ هر
            کارت شما را به همان بخش عملیاتی می‌برد.
          </p>
        </div>
        <span className="revision-chip">
          {formatNumber(alerts.reduce((sum, alert) => sum + alert.count, 0))}{" "}
          مورد باز
        </span>
      </div>
      <div className="action-summary" aria-label="خلاصه موارد نیازمند اقدام">
        {(["critical", "warning", "info"] as const).map((level) => (
          <article className={`panel ${level}`} key={level}>
            <span>{level === "critical" ? "فوری" : level === "warning" ? "امروز" : "برنامه‌ریزی"}</span>
            <strong>{formatNumber(alerts.filter((alert) => alert.level === level).reduce((sum, alert) => sum + alert.count, 0))}</strong>
            <small>مورد باز</small>
          </article>
        ))}
      </div>
      <div className="action-alert-grid">
        {alerts.length ? (
          alerts.map((alert) => (
            <article
              className={`panel action-alert ${alert.level}`}
              key={alert.id}
            >
              <span className="badge">{formatNumber(alert.count)} مورد</span>
              <h3>{alert.title}</h3>
              <p>{alert.detail}</p>
              {alert.examples.length > 0 && <small className="action-examples">نمونه: {alert.examples.join("، ")}</small>}
              <dl>
                <div><dt>مسئول پیگیری</dt><dd>{alert.owner}</dd></div>
                <div><dt>اقدام بعدی</dt><dd>{alert.nextStep}</dd></div>
              </dl>
              <button
                type="button"
                className="row-edit"
                onClick={() => onNavigate(alert.target)}
              >
                {alert.buttonLabel}
              </button>
            </article>
          ))
        ) : (
          <article className="panel action-alert-empty">
            <b>✓ هیچ مورد بازی نیازمند اقدام نیست.</b>
            <p>
              ثبت‌های فعلی از نظر هشدارهای پایه انبار، BOM، خرید، QC و ابلاغ
              بررسی شده‌اند.
            </p>
          </article>
        )}
      </div>
      <article className="panel alert-guidance">
        <h3>منطق این صفحه</h3>
        <p>
          این فهرست زنده از وضعیت ثبت‌شده سامانه ساخته می‌شود و «کار»، «مسئول»
          و «قدم بعدی» را نشان می‌دهد. پس از اصلاح داده در بخش مربوط، کارت
          خودکار از این صفحه حذف یا تعدادش کم می‌شود.
        </p>
      </article>
    </section>
  );
}

function WarehouseView({
  currentUser,
  users,
  warehouses,
  items,
  catalogItems,
  movements,
  workflowRecords,
  accesses,
  permissions,
  onChanged,
  initialMovementType = "in",
}: {
  currentUser: FactoryUser;
  users: FactoryUser[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  movements: InventoryMovement[];
  workflowRecords: WorkflowRecord[];
  catalogItems: InventoryCatalogItem[];
  accesses: WarehouseAccess[];
  permissions: WarehousePermissions;
  onChanged: (data: {
    warehouses?: Warehouse[];
    items?: InventoryItem[];
    catalogItems?: InventoryCatalogItem[];
    movements?: InventoryMovement[];
    accesses?: WarehouseAccess[];
  }) => void;
  initialMovementType?: "in" | "out" | "return";
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [movementType, setMovementType] = useState<"in" | "out" | "return">(
    initialMovementType,
  );
  const [selectedWarehouseId, setSelectedWarehouseId] = useState("");
  const [centralItemPickerOpen, setCentralItemPickerOpen] = useState(false);
  const [centralItemPickerQuery, setCentralItemPickerQuery] = useState("");
  const [selectedCentralItemId, setSelectedCentralItemId] = useState("");
  const [warehouseIdForImport, setWarehouseIdForImport] = useState("");
  const [movementError, setMovementError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [fileHeaders, setFileHeaders] = useState<string[]>([]);
  const [fileRows, setFileRows] = useState<string[][]>([]);
  const [importMap, setImportMap] = useState<Record<string, number>>({});
  const [importing, setImporting] = useState(false);
  const [stockQuery, setStockQuery] = useState("");
  const [stockWarehouseId, setStockWarehouseId] = useState("all");
  const [stockSort, setStockSort] = useState<
    | "warehouse"
    | "item"
    | "lot"
    | "quantity"
    | "minimum"
    | "reorder"
    | "unit"
    | "supplier"
    | "date"
  >("item");
  const [stockSortDirection, setStockSortDirection] = useState<"asc" | "desc">(
    "asc",
  );
  const [movementSort, setMovementSort] = useState<
    | "type"
    | "date"
    | "warehouse"
    | "item"
    | "quantity"
    | "lot"
    | "requester"
    | "deliverer"
    | "keeper"
  >("date");
  const [movementSortDirection, setMovementSortDirection] = useState<
    "asc" | "desc"
  >("desc");
  const [cardex, setCardex] = useState<InventoryCardex | null>(null);
  const [cardexLoading, setCardexLoading] = useState(false);
  const [editingWarehouseId, setEditingWarehouseId] = useState("");
  const activeWarehouses = warehouses.filter((warehouse) =>
    Boolean(warehouse.isActive),
  );
  const editingWarehouse =
    warehouses.find((warehouse) => warehouse.id === editingWarehouseId) || null;
  const warehouseSuggestions = workflowRecords
    .filter(
      (record) =>
        record.formType === "injection" &&
        (record.acceptedCount > 0 || record.scrapCount > 0),
    )
    .flatMap((record) => [
      ...(record.acceptedCount > 0
        ? [
            {
              id: `${record.id}-clean`,
              itemName:
                record.moduleName || record.moldCode || record.productName,
              quantity: record.acceptedCount,
              unit: "عدد",
              target: "انبار کلین‌روم",
              reason: "قطعه سالم تزریق پس از تأیید QC",
              lotNumber: record.materialLot,
              workDate: record.workDate,
            },
          ]
        : []),
      ...(record.scrapCount > 0
        ? [
            {
              id: `${record.id}-mill`,
              itemName:
                record.moduleName || record.moldCode || record.productName,
              quantity: record.scrapCount,
              unit: "عدد",
              target: "انبار آسیاب",
              reason: "ضایعات پلیمری تزریق",
              lotNumber: record.materialLot,
              workDate: record.workDate,
            },
          ]
        : []),
    ])
    .filter((suggestion) => {
      const targetId = activeWarehouses.find(
        (warehouse) => warehouse.name === suggestion.target,
      )?.id;
      return !movements.some(
        (movement) =>
          movement.warehouseId === targetId &&
          movement.itemName === suggestion.itemName &&
          Number(movement.quantity) >= Number(suggestion.quantity),
      );
    })
    .slice(0, 30);
  const stockForMovement = items.filter(
    (item) =>
      item.warehouseId === selectedWarehouseId && Number(item.currentQty) > 0,
  );
  const activeCentralItems = catalogItems.filter((item) => Boolean(item.isActive));
  const visibleCentralItems = activeCentralItems.filter((item) => {
    const needle = normalizeSelectSearch(centralItemPickerQuery);
    return !needle || normalizeSelectSearch(
      `${item.code} ${item.name} ${item.category} ${item.baseUnit}`,
    ).includes(needle);
  });
  const selectedCentralItem = activeCentralItems.find(
    (item) => item.id === selectedCentralItemId,
  );
  const reorderAlerts = items.filter(
    (item) =>
      Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty),
  );
  const movementLabel =
    movementType === "in"
      ? "ورود کالا"
      : movementType === "out"
        ? "خروج / تحویل کالا"
        : "برگشت به انبار";
  const movementLabels: Record<InventoryMovement["movementType"], string> = {
    in: "ورود",
    out: "خروج",
    return: "برگشت",
    initial_import: "موجودی اولیه",
    count_adjustment_in: "اصلاح افزایشی انبارگردانی",
    count_adjustment_out: "اصلاح کاهشی انبارگردانی",
  };
  const [accessWarehouseId, setAccessWarehouseId] = useState("");
  const [accessUserId, setAccessUserId] = useState("");
  const [accessLevel, setAccessLevel] = useState("view");

  useEffect(() => {
    if (!selectedWarehouseId && activeWarehouses.length)
      setSelectedWarehouseId(activeWarehouses[0].id);
    if (!warehouseIdForImport && activeWarehouses.length)
      setWarehouseIdForImport(activeWarehouses[0].id);
    if (!accessWarehouseId && activeWarehouses.length)
      setAccessWarehouseId(activeWarehouses[0].id);
  }, [
    accessWarehouseId,
    activeWarehouses,
    selectedWarehouseId,
    warehouseIdForImport,
  ]);
  useEffect(() => {
    const input = document.querySelector<HTMLInputElement>(
      '.warehouse-movement-form input[name="itemName"]',
    );
    if (input) input.setAttribute("list", "warehouse-catalog-options");
  }, [movementType, selectedWarehouseId]);

  const selectedAccessWarehouse =
    activeWarehouses.find((warehouse) => warehouse.id === accessWarehouseId) ||
    null;
  const accessRowsForWarehouse = accessWarehouseId
    ? accesses.filter((access) => access.warehouseId === accessWarehouseId)
    : [];
  const accessUserIds = new Set(
    accessRowsForWarehouse.map((access) => access.userId),
  );
  const accessMemberCount =
    accessRowsForWarehouse.length +
    (selectedAccessWarehouse?.keeperUserId &&
    !accessUserIds.has(selectedAccessWarehouse.keeperUserId)
      ? 1
      : 0);
  const selectableAccessUsers = users.filter(
    (person) =>
      Boolean(person.isActive) &&
      (person.id === accessUserId || !accessUserIds.has(person.id)),
  );
  const accessLevelLabel = (access: WarehouseAccess) =>
    access.canApprove
      ? "ثبت و تأیید"
      : access.canEdit
        ? "ثبت و ویرایش"
        : access.canRecord
          ? "ثبت گردش"
          : "مشاهده";
  const applyResponse = (data: {
    warehouses?: Warehouse[];
    items?: InventoryItem[];
    catalogItems?: InventoryCatalogItem[];
    movements?: InventoryMovement[];
    accesses?: WarehouseAccess[];
  }) => onChanged(data);

  const saveCatalogItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setMovementError("");
    setMessage("");
    const form = new FormData(formElement);
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create-catalog-item",
        code: form.get("code"),
        name: form.get("name"),
        category: form.get("category"),
        baseUnit: form.get("baseUnit"),
        barcode: form.get("barcode"),
        description: form.get("description"),
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "ثبت شناسنامه کالا انجام نشد.");
      return;
    }
    applyResponse(data);
    formElement.reset();
    setMessage("شناسنامه مرکزی کالا ثبت شد.");
  };
  const editCatalogItem = async (item: InventoryCatalogItem) => {
    const values = await openDialog({
      title: "ویرایش شناسنامه کالا",
      description:
        "کد یکتا در BOM، موجودی و کاردکس استفاده می‌شود؛ فقط در صورت اطمینان آن را تغییر دهید.",
      confirmLabel: "ذخیره شناسنامه",
      fields: [
        { name: "name", label: "نام کالا", value: item.name, required: true },
        {
          name: "code",
          label: "کد یکتای کالا",
          value: item.code,
          required: true,
        },
        { name: "category", label: "گروه کالا", value: item.category },
        {
          name: "baseUnit",
          label: "واحد پایه",
          value: item.baseUnit,
          required: true,
        },
      ],
    });
    if (!values?.name.trim() || !values.code.trim()) return;
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update-catalog-item",
        id: item.id,
        code: values.code.trim(),
        name: values.name.trim(),
        category: values.category,
        baseUnit: values.baseUnit,
        barcode: item.barcode,
        description: item.description,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "ویرایش شناسنامه انجام نشد.");
      return;
    }
    applyResponse(data);
    setMessage("شناسنامه کالا و موجودی‌های مرتبط به‌روزرسانی شد.");
  };
  const toggleCatalogItem = async (item: InventoryCatalogItem) => {
    const active = !item.isActive;
    const confirmed = await openDialog({
      title: `${active ? "فعال‌کردن" : "غیرفعال‌کردن"} کالا`,
      description: `کالای «${item.name}» ${active ? "دوباره در فرم‌های جدید قابل انتخاب می‌شود" : "از انتخاب‌های جدید کنار گذاشته می‌شود؛ کاردکس و سوابق آن باقی می‌ماند"}.`,
      confirmLabel: active ? "فعال شود" : "غیرفعال شود",
      tone: active ? "default" : "danger",
    });
    if (!confirmed) return;
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-catalog-item-active",
        id: item.id,
        isActive: active,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "تغییر وضعیت کالا انجام نشد.");
      return;
    }
    applyResponse(data);
    setMessage(`کالا ${active ? "فعال" : "غیرفعال"} شد.`);
  };

  const submitWarehouse = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMovementError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: editingWarehouse ? "update-warehouse" : "create-warehouse",
        id: editingWarehouse?.id || "",
        code: form.get("code"),
        name: form.get("name"),
        warehouseType: form.get("warehouseType"),
        keeperUserId: form.get("keeperUserId"),
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "تعریف انبار انجام نشد.");
      return;
    }
    applyResponse(data);
    setEditingWarehouseId("");
    formElement.reset();
    setMessage(
      editingWarehouse ? "مشخصات انبار ویرایش شد." : "انبار جدید تعریف شد.",
    );
  };
  const archiveWarehouse = async (target: Warehouse) => {
    const confirmed = await openDialog({
      title: "بایگانی انبار",
      description: `انبار «${target.name}» فقط در صورت نداشتن موجودی بایگانی می‌شود. تمام گردش‌ها و کاردکس آن محفوظ می‌ماند.`,
      confirmLabel: "بایگانی انبار",
      tone: "danger",
    });
    if (!confirmed) return;
    setMovementError("");
    setMessage("");
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "archive-warehouse", id: target.id }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "بایگانی انبار انجام نشد.");
      return;
    }
    applyResponse(data);
    if (editingWarehouseId === target.id) setEditingWarehouseId("");
    setMessage(
      `انبار «${target.name}» بایگانی شد؛ سوابق گردش و کاردکس آن باقی است.`,
    );
  };
  const saveAccess = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMovementError("");
    if (!accessWarehouseId || !accessUserId) {
      setMovementError("انبار و کاربر را انتخاب کنید.");
      return;
    }
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-access",
        warehouseId: accessWarehouseId,
        userId: accessUserId,
        canView: true,
        canRecord: accessLevel !== "view",
        canEdit: accessLevel === "edit",
        canApprove: accessLevel === "approve",
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
    };
    if (!response.ok) {
      setMovementError(data.error || "ذخیره دسترسی انجام نشد.");
      return;
    }
    applyResponse(data);
    setAccessUserId("");
    setAccessLevel("view");
    setMessage("سطح دسترسی انبار ذخیره شد.");
  };
  const editAccess = (access: WarehouseAccess) => {
    setAccessWarehouseId(access.warehouseId);
    setAccessUserId(access.userId);
    setAccessLevel(
      access.canApprove
        ? "approve"
        : access.canEdit
          ? "edit"
          : access.canRecord
            ? "record"
            : "view",
    );
  };
  const removeAccess = async (access: WarehouseAccess) => {
    const person = users.find((item) => item.id === access.userId);
    const warehouse = warehouses.find((item) => item.id === access.warehouseId);
    const confirmed = await openDialog({
      title: "لغو دسترسی انبار",
      description: `دسترسی «${person?.displayName || "کاربر"}» از «${warehouse?.name || "انبار"}» حذف می‌شود. سوابق گردش او حذف نخواهد شد.`,
      confirmLabel: "لغو دسترسی",
      tone: "danger",
    });
    if (!confirmed) return;
    setMovementError("");
    setMessage("");
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "remove-access",
        warehouseId: access.warehouseId,
        userId: access.userId,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
    };
    if (!response.ok) {
      setMovementError(data.error || "لغو دسترسی انجام نشد.");
      return;
    }
    applyResponse(data);
    if (accessUserId === access.userId) setAccessUserId("");
    setMessage("دسترسی اختصاصی کاربر از انبار لغو شد.");
  };
  const setReorder = async (item: InventoryItem) => {
    const values = await openDialog({
      title: "نقطه سفارش و حداقل موجودی",
      description: `تنظیم هشدار خرید برای «${item.itemName}» با واحد ${item.unit}`,
      confirmLabel: "ذخیره حدود",
      fields: [
        {
          name: "minQty",
          label: "حداقل موجودی هشدار",
          type: "number",
          value: item.minQty || 0,
          min: 0,
          step: item.unit === "عدد" ? 1 : 0.001,
          required: true,
          hint: "وقتی موجودی به این عدد برسد هشدار فعال می‌شود.",
        },
        {
          name: "reorderQty",
          label: "حداقل مقدار سفارش پیشنهادی",
          type: "number",
          value: item.reorderQty || 0,
          min: 0,
          step: item.unit === "عدد" ? 1 : 0.001,
          required: true,
          hint: "مقداری که در پیشنهاد خرید نمایش داده می‌شود.",
        },
      ],
    });
    if (!values) return;
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-reorder",
        itemId: item.id,
        warehouseId: item.warehouseId,
        catalogItemId: item.catalogItemId,
        minQty: values.minQty,
        reorderQty: values.reorderQty,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
    };
    if (!response.ok) {
      setMovementError(data.error || "تنظیم حداقل سفارش انجام نشد.");
      return;
    }
    applyResponse(data);
    setMessage("حداقل موجودی و سفارش پیشنهادی ذخیره شد.");
  };

  const submitMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setMovementError("");
    setMessage("");
    setSaving(true);
    try {
      const form = new FormData(formElement);
      const response = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record-movement",
          movementType,
          warehouseId: form.get("warehouseId"),
          itemId: form.get("itemId"),
          catalogItemId: form.get("catalogItemId"),
          itemName: form.get("itemName"),
          itemCategory: form.get("itemCategory"),
          quantity: form.get("quantity"),
          unit: form.get("unit"),
          supplier: movementType === "out" ? "" : form.get("supplier"),
          lotNumber: form.get("lotNumber"),
          movementDate: form.get("movementDate"),
          requesterName: form.get("requesterName"),
          delivererName: form.get("delivererName"),
          referenceNo: form.get("referenceNo"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        warehouses?: Warehouse[];
        items?: InventoryItem[];
        movements?: InventoryMovement[];
      };
      if (!response.ok) throw new Error(data.error || "ثبت گردش انجام نشد.");
      applyResponse(data);
      formElement.reset();
      setSelectedCentralItemId("");
      setCentralItemPickerQuery("");
      setCentralItemPickerOpen(false);
      setMessage(
        `${movementLabel} با نام درخواست‌کننده، تحویل‌دهنده و انباردار ثبت شد.`,
      );
    } catch (error) {
      setMovementError(
        error instanceof Error ? error.message : "ثبت گردش انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const columnIndex = (headers: string[], words: string[]) =>
    headers.findIndex((header) =>
      words.some((word) =>
        header.replaceAll("‌", " ").toLowerCase().includes(word),
      ),
    );
  const parseFile = async (file: File) => {
    setMovementError("");
    setMessage("");
    try {
      const XLSX = await loadXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
        raw: false,
      }) as unknown[][];
      const headers = (data[0] ?? []).map((value, index) =>
        String(value || `ستون ${index + 1}`).trim(),
      );
      const rows = data
        .slice(1)
        .map((row) =>
          headers.map((_, index) => String(row[index] ?? "").trim()),
        )
        .filter((row) => row.some(Boolean));
      if (!headers.length || !rows.length)
        throw new Error("فایل Excel دارای سطر عنوان و داده قابل خواندن نیست.");
      setFileHeaders(headers);
      setFileRows(rows);
      setImportMap({
        itemName: columnIndex(headers, [
          "نام کالا",
          "کالا",
          "شرح",
          "قطعه",
          "item",
        ]),
        itemCode: columnIndex(headers, ["کد کالا", "item code", "کد انبار"]),
        barcode: columnIndex(headers, ["بارکد", "barcode"]),
        quantity: columnIndex(headers, [
          "موجودی",
          "مقدار",
          "تعداد",
          "وزن",
          "qty",
        ]),
        unit: columnIndex(headers, ["واحد", "unit"]),
        lotNumber: columnIndex(headers, ["لات", "lot"]),
        supplier: columnIndex(headers, ["تامین", "تأمین", "supplier"]),
      });
    } catch (error) {
      setFileHeaders([]);
      setFileRows([]);
      setMovementError(
        error instanceof Error ? error.message : "خواندن فایل Excel انجام نشد.",
      );
    }
  };

  const normalizeNumber = (value: string) =>
    Number(
      value
        .replace(/[۰-۹]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit).toString())
        .replaceAll(",", "")
        .replaceAll("٫", "."),
    );
  const parsedImportRows = fileRows.map((row) => {
    const quantityText =
      importMap.quantity >= 0 ? row[importMap.quantity].trim() : "";
    return {
      itemName: importMap.itemName >= 0 ? row[importMap.itemName] : "",
      itemCode: importMap.itemCode >= 0 ? row[importMap.itemCode] : "",
      quantityText,
      quantity: quantityText ? normalizeNumber(quantityText) : Number.NaN,
      barcode: importMap.barcode >= 0 ? row[importMap.barcode] : "",
      unit: importMap.unit >= 0 ? row[importMap.unit] : "عدد",
      lotNumber: importMap.lotNumber >= 0 ? row[importMap.lotNumber] : "",
      supplier: importMap.supplier >= 0 ? row[importMap.supplier] : "",
    };
  });
  const invalidImportRows = parsedImportRows.filter(
    (row) =>
      row.itemName &&
      (!row.quantityText || !Number.isFinite(row.quantity) || row.quantity < 0),
  );
  const normalizedImportRows = parsedImportRows
    .filter(
      (row) =>
        row.itemName &&
        row.quantityText &&
        Number.isFinite(row.quantity) &&
        row.quantity >= 0,
    )
    .map((sourceRow) => {
      const { quantityText, ...row } = sourceRow;
      void quantityText;
      return row;
    });
  const normalizedStockQuery = stockQuery.trim().toLocaleLowerCase("fa-IR");
  const visibleStockItems = items.filter(
    (item) =>
      (stockWarehouseId === "all" || item.warehouseId === stockWarehouseId) &&
      (!normalizedStockQuery ||
        [
          item.itemName,
          item.barcode,
          item.lotNumber,
          item.supplier,
          catalogItems.find((row) => row.id === item.catalogItemId)?.code || "",
        ].some((value) =>
          value.toLocaleLowerCase("fa-IR").includes(normalizedStockQuery),
        )),
  );
  const stockSummaryRows = Array.from(
    visibleStockItems
      .reduce((groups, item) => {
        const key = `${item.warehouseId}:${item.catalogItemId || item.itemName}`;
        const current = groups.get(key) || {
          ...item,
          currentQty: 0,
          suppliers: new Map<string, number>(),
          lots: new Set<string>(),
        };
        current.currentQty += Number(item.currentQty || 0);
        current.minQty = Math.max(
          Number(current.minQty || 0),
          Number(item.minQty || 0),
        );
        current.reorderQty = Math.max(
          Number(current.reorderQty || 0),
          Number(item.reorderQty || 0),
        );
        if (item.supplier?.trim())
          current.suppliers.set(
            item.supplier.trim(),
            Number(current.suppliers.get(item.supplier.trim()) || 0) +
              Number(item.currentQty || 0),
          );
        if (item.lotNumber?.trim()) current.lots.add(item.lotNumber.trim());
        if (
          String(item.lastMovementAt || "") >
          String(current.lastMovementAt || "")
        )
          current.lastMovementAt = item.lastMovementAt;
        groups.set(key, current);
        return groups;
      }, new Map<string, InventoryItem & { suppliers: Map<string, number>; lots: Set<string> }>())
      .values(),
  );
  const toggleStockSort = (key: typeof stockSort) => {
    if (stockSort === key)
      setStockSortDirection((direction) =>
        direction === "asc" ? "desc" : "asc",
      );
    else {
      setStockSort(key);
      setStockSortDirection("asc");
    }
  };
  const toggleMovementSort = (key: typeof movementSort) => {
    if (movementSort === key)
      setMovementSortDirection((direction) =>
        direction === "asc" ? "desc" : "asc",
      );
    else {
      setMovementSort(key);
      setMovementSortDirection(key === "date" ? "desc" : "asc");
    }
  };
  const sortedStockItems = [...stockSummaryRows].sort((left, right) => {
    const leftCatalog = catalogItems.find(
      (row) => row.id === left.catalogItemId,
    );
    const rightCatalog = catalogItems.find(
      (row) => row.id === right.catalogItemId,
    );
    const value = (
      item: InventoryItem & {
        suppliers: Map<string, number>;
        lots: Set<string>;
      },
      catalog: InventoryCatalogItem | undefined,
    ) =>
      stockSort === "warehouse"
        ? warehouses.find((warehouse) => warehouse.id === item.warehouseId)
            ?.name || ""
        : stockSort === "item"
          ? `${catalog?.code || ""} ${item.itemName}`
          : stockSort === "lot"
            ? Array.from(item.lots).join(" ")
            : stockSort === "quantity"
              ? Number(item.currentQty)
              : stockSort === "minimum"
                ? Number(item.minQty)
                : stockSort === "reorder"
                  ? Number(item.reorderQty)
                  : stockSort === "unit"
                    ? item.unit
                    : stockSort === "supplier"
                      ? Array.from(item.suppliers.keys()).join(" ")
                      : item.lastMovementAt;
    const a = value(left, leftCatalog);
    const b = value(right, rightCatalog);
    const result =
      typeof a === "number" && typeof b === "number"
        ? a - b
        : String(a).localeCompare(String(b), "fa");
    return stockSortDirection === "asc" ? result : -result;
  });
  const sortedMovements = [...movements].sort((left, right) => {
    const value = (item: InventoryMovement) =>
      movementSort === "type"
        ? movementLabels[item.movementType]
        : movementSort === "date"
          ? item.movementDate
          : movementSort === "warehouse"
            ? item.warehouseName
            : movementSort === "item"
              ? item.itemName
              : movementSort === "quantity"
                ? Number(item.quantity)
                : movementSort === "lot"
                  ? item.lotNumber
                  : movementSort === "requester"
                    ? item.requesterName
                    : movementSort === "deliverer"
                      ? item.delivererName
                      : item.keeperName;
    const a = value(left);
    const b = value(right);
    const result =
      typeof a === "number" && typeof b === "number"
        ? a - b
        : String(a).localeCompare(String(b), "fa");
    return movementSortDirection === "asc" ? result : -result;
  });
  const stockHeader = (label: string, key: typeof stockSort) => (
    <th>
      <button
        type="button"
        className="table-sort"
        onClick={() => toggleStockSort(key)}
      >
        {label}
        <i>
          {stockSort === key
            ? stockSortDirection === "asc"
              ? "↑"
              : "↓"
            : "↕"}
        </i>
      </button>
    </th>
  );
  const movementHeader = (label: string, key: typeof movementSort) => (
    <th>
      <button
        type="button"
        className="table-sort"
        onClick={() => toggleMovementSort(key)}
      >
        {label}
        <i>
          {movementSort === key
            ? movementSortDirection === "asc"
              ? "↑"
              : "↓"
            : "↕"}
        </i>
      </button>
    </th>
  );
  const exportStock = async () => {
    const XLSX = await loadXlsx();
    const rows = visibleStockItems.map((item) => ({
      انبار:
        warehouses.find((warehouse) => warehouse.id === item.warehouseId)
          ?.name || "—",
      کالا: item.itemName,
      بارکد: item.barcode,
      Lot: item.lotNumber,
      موجودی: item.currentQty,
      حداقل_موجودی: item.minQty,
      حداقل_سفارش: item.reorderQty,
      واحد: item.unit,
      تامین_کننده: item.supplier,
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(rows),
      "موجودی",
    );
    await writeRtlWorkbook(book, "BPA-inventory.xlsx");
  };
  const openCardex = async (item: InventoryItem) => {
    setCardexLoading(true);
    setMovementError("");
    try {
      const response = await fetch(
        `/api/warehouses?catalogItemId=${encodeURIComponent(item.catalogItemId)}&warehouseId=${encodeURIComponent(item.warehouseId)}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        cardex?: InventoryCardex;
        error?: string;
      };
      if (!response.ok || !data.cardex)
        throw new Error(data.error || "دریافت کاردکس انجام نشد.");
      setCardex(data.cardex);
      window.requestAnimationFrame(() =>
        document
          .querySelector(".inventory-cardex-panel")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (loadError) {
      setMovementError(
        loadError instanceof Error
          ? loadError.message
          : "دریافت کاردکس انجام نشد.",
      );
    } finally {
      setCardexLoading(false);
    }
  };
  const exportCardex = async () => {
    const XLSX = await loadXlsx();
    if (!cardex) return;
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(
        cardex.entries.map((row) => ({
          تاریخ: row.movementDate,
          انبار: row.warehouseName,
          نوع: movementLabels[row.movementType],
          سند: row.referenceNo,
          Lot: row.lotNumber,
          ورود: row.incomingQty,
          خروج: row.outgoingQty,
          مانده: row.runningBalance,
          درخواست_کننده: row.requesterName,
          تحویل_دهنده: row.delivererName,
          ثبت_کننده: row.createdByName,
          توضیحات: row.notes,
        })),
      ),
      "کاردکس",
    );
    await writeRtlWorkbook(book, `BPA-cardex-${cardex.catalogItem.code}.xlsx`);
  };

  const importInitial = async () => {
    setMovementError("");
    setMessage("");
    if (invalidImportRows.length) {
      setMovementError(
        `${formatNumber(invalidImportRows.length)} ردیف دارای مقدار خالی، نامعتبر یا منفی است. مقدار هر ردیف را در Excel اصلاح کنید.`,
      );
      return;
    }
    if (!warehouseIdForImport || !normalizedImportRows.length) {
      setMovementError(
        "ستون نام کالا و مقدار را انتخاب کنید تا حداقل یک ردیف معتبر پیدا شود.",
      );
      return;
    }
    const selectedImportWarehouse = activeWarehouses.find(
      (warehouse) => warehouse.id === warehouseIdForImport,
    );
    const confirmed = await openDialog({
      title: "ثبت موجودی اولیه",
      description: `${formatNumber(normalizedImportRows.length)} ردیف در «${selectedImportWarehouse?.name || "انبار انتخاب‌شده"}» ثبت می‌شود. این عملیات برای هر انبار فقط یک بار مجاز است.`,
      confirmLabel: "ثبت موجودی اولیه",
    });
    if (!confirmed) return;
    setImporting(true);
    try {
      const response = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import-initial",
          warehouseId: warehouseIdForImport,
          movementDate: toJalaliString(new Date()),
          rows: normalizedImportRows,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        imported?: number;
        warehouses?: Warehouse[];
        items?: InventoryItem[];
        movements?: InventoryMovement[];
      };
      if (!response.ok)
        throw new Error(data.error || "ورود موجودی اولیه انجام نشد.");
      applyResponse(data);
      setMessage(
        `${formatNumber(data.imported || 0)} ردیف موجودی اولیه از Excel ثبت شد.`,
      );
      setFileHeaders([]);
      setFileRows([]);
      setImportMap({});
    } catch (error) {
      setMovementError(
        error instanceof Error ? error.message : "ورود موجودی اولیه انجام نشد.",
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">انبار، موجودی و گردش قابل پیگیری</p>
          <h1>انبارهای BPA</h1>
          <p className="muted">
            هر گردش به انبار، کالا، Lot، درخواست‌کننده، تحویل‌دهنده و انباردار
            متصل می‌شود. موجودی اولیه هر انبار یک‌بار از Excel وارد می‌شود.
          </p>
        </div>
        <span className="revision-chip">
          {formatNumber(items.length)} قلم فعال
        </span>
      </div>
      <InjectionMaterialRequestsPanel currentUser={currentUser} />
      <div className="warehouse-kpis">
        <article className="panel">
          <span>انبارهای فعال</span>
          <strong>{formatNumber(activeWarehouses.length)}</strong>
          <small>قابل تعریف و ویرایش توسط سرپرست انبارها</small>
        </article>
        <article className="panel">
          <span>موجودی ثبت‌شده</span>
          <strong>
            {formatNumber(
              items.filter((item) => Number(item.currentQty) > 0).length,
            )}
          </strong>
          <small>قلم / Lot با مانده بیشتر از صفر</small>
        </article>
        <article className="panel">
          <span>آخرین گردش‌ها</span>
          <strong>{formatNumber(movements.length)}</strong>
          <small>۲۵۰ گردش آخر قابل مشاهده است</small>
        </article>
      </div>
      {permissions.canManage && (
        <div className="warehouse-admin-grid">
          <article className="panel warehouse-form">
            <div className="panel-head">
              <div>
                <h3>مدیریت انبارها</h3>
                <p>
                  ابتدا انبار را از فهرست انتخاب کنید؛ سپس ویرایش یا بایگانی
                  انجام دهید.
                </p>
              </div>
              <button
                type="button"
                className="secondary"
                onClick={() => setEditingWarehouseId("")}
              >
                + انبار جدید
              </button>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>کد</th>
                    <th>نام انبار</th>
                    <th>نوع</th>
                    <th>مسئول</th>
                    <th>موجودی غیرصفر</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {warehouses.map((warehouse) => {
                    const nonZeroItems = items.filter(
                      (item) =>
                        item.warehouseId === warehouse.id &&
                        Number(item.currentQty) !== 0,
                    ).length;
                    return (
                      <tr
                        key={warehouse.id}
                        className={
                          editingWarehouseId === warehouse.id
                            ? "selected-row"
                            : ""
                        }
                      >
                        <td>
                          <b>{warehouse.code}</b>
                        </td>
                        <td>
                          {warehouse.name}
                          <small className="table-subline">
                            {warehouse.isActive ? "فعال" : "بایگانی‌شده"}
                          </small>
                        </td>
                        <td>{warehouse.warehouseType || "عمومی"}</td>
                        <td>{warehouse.keeperName || "—"}</td>
                        <td
                          className={nonZeroItems ? "amber-text" : "green-text"}
                        >
                          {formatNumber(nonZeroItems)} قلم
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() =>
                                setEditingWarehouseId(warehouse.id)
                              }
                            >
                              انتخاب / ویرایش
                            </button>
                            {Boolean(warehouse.isActive) && (
                              <button
                                type="button"
                                className="row-delete"
                                disabled={Boolean(nonZeroItems)}
                                title={
                                  nonZeroItems
                                    ? "ابتدا موجودی این انبار را انتقال یا صفر کنید"
                                    : "بایگانی انبار"
                                }
                                onClick={() => void archiveWarehouse(warehouse)}
                              >
                                بایگانی
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </article>
          <form
            key={editingWarehouse?.id || "new-warehouse"}
            className="panel warehouse-form"
            onSubmit={submitWarehouse}
          >
            <div className="panel-head">
              <div>
                <h3>
                  {editingWarehouse
                    ? `ویرایش انبار ${editingWarehouse.name}`
                    : "تعریف انبار جدید"}
                </h3>
                <p>
                  {editingWarehouse
                    ? "کد، نام، نوع و انباردار مسئول را ویرایش کنید."
                    : "این بخش برای خانم قوام‌زاده و مدیر تولید فعال است."}
                </p>
              </div>
              {editingWarehouse && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEditingWarehouseId("")}
                >
                  انصراف
                </button>
              )}
            </div>
            <div className="fields two">
              <label>
                کد انبار
                <input
                  name="code"
                  defaultValue={editingWarehouse?.code || ""}
                  placeholder="مثلاً WH-QC"
                  required
                />
              </label>
              <label>
                نام انبار
                <input
                  name="name"
                  defaultValue={editingWarehouse?.name || ""}
                  placeholder="مثلاً انبار قرنطینه QC"
                  required
                />
              </label>
              <label>
                نوع انبار
                <select
                  name="warehouseType"
                  defaultValue={editingWarehouse?.warehouseType || "general"}
                >
                  <option value="general">عمومی</option>
                  <option value="raw">مواد اولیه</option>
                  <option value="cleanroom">کلین‌روم</option>
                  <option value="packaging">بسته‌بندی</option>
                  <option value="finished">محصول نهایی</option>
                  <option value="scrap">ضایعات</option>
                </select>
              </label>
              <label>
                انباردار مسئول
                <select
                  name="keeperUserId"
                  defaultValue={editingWarehouse?.keeperUserId || ""}
                >
                  <option value="">انتخاب بعداً</option>
                  {users.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.displayName} — {person.roleTitle}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-actions">
              <button className="secondary" type="submit">
                {editingWarehouse ? "ذخیره ویرایش انبار" : "تعریف انبار"}
              </button>
            </div>
          </form>
          <article className="panel import-panel">
            <div className="panel-head">
              <div>
                <h3>ورود اولیه از Excel</h3>
                <p>
                  کد کالا باید همان کد یکتای انبار آنلاین باشد؛ سیستم برای کالا
                  کد تصادفی نمی‌سازد.
                </p>
              </div>
              <span className="badge blue">فقط یک‌بار</span>
            </div>
            <div className="fields two">
              <label>
                انبار مقصد
                <select
                  value={warehouseIdForImport}
                  onChange={(event) =>
                    setWarehouseIdForImport(event.target.value)
                  }
                >
                  {activeWarehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                فایل موجودی (.xlsx / .xls / .csv)
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void parseFile(file);
                  }}
                />
              </label>
            </div>
            {fileHeaders.length > 0 && (
              <>
                <div className="import-mapping">
                  <b>ستون‌های فایل</b>
                  {(
                    [
                      ["itemName", "نام کالا"],
                      ["itemCode", "کد کالا (انبار آنلاین)"],
                      ["barcode", "بارکد"],
                      ["quantity", "مقدار / موجودی"],
                      ["unit", "واحد"],
                      ["lotNumber", "Lot"],
                      ["supplier", "تأمین‌کننده"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <select
                        value={importMap[key] ?? -1}
                        onChange={(event) =>
                          setImportMap((current) => ({
                            ...current,
                            [key]: Number(event.target.value),
                          }))
                        }
                      >
                        <option value={-1}>— ندارد —</option>
                        {fileHeaders.map((header, index) => (
                          <option key={`${header}-${index}`} value={index}>
                            {header}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="import-preview">
                  <b>
                    پیش‌نمایش: {formatNumber(normalizedImportRows.length)} ردیف
                    معتبر از {formatNumber(fileRows.length)} ردیف
                  </b>
                  {invalidImportRows.length > 0 && (
                    <small className="red-text">
                      {formatNumber(invalidImportRows.length)} ردیف مقدار خالی،
                      نامعتبر یا منفی دارد و ثبت نمی‌شود.
                    </small>
                  )}
                  <div className="responsive-table">
                    <table>
                      <thead>
                        <tr>
                          <th>کد کالا</th>
                          <th>کالا</th>
                          <th>بارکد</th>
                          <th>مقدار</th>
                          <th>واحد</th>
                          <th>Lot</th>
                          <th>تأمین‌کننده</th>
                        </tr>
                      </thead>
                      <tbody>
                        {normalizedImportRows.slice(0, 5).map((row, index) => (
                          <tr key={`${row.itemName}-${index}`}>
                            <td>{row.itemCode || row.barcode || "—"}</td>
                            <td>{row.itemName}</td>
                            <td>{row.barcode || "—"}</td>
                            <td>{formatNumber(row.quantity)}</td>
                            <td>{row.unit}</td>
                            <td>{row.lotNumber || "—"}</td>
                            <td>{row.supplier || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="form-actions">
                  <button
                    className="primary"
                    type="button"
                    onClick={() => void importInitial()}
                    disabled={
                      importing ||
                      !normalizedImportRows.length ||
                      Boolean(invalidImportRows.length)
                    }
                  >
                    {importing
                      ? "در حال ثبت موجودی…"
                      : "ثبت موجودی اولیه از Excel"}
                  </button>
                </div>
              </>
            )}
          </article>
        </div>
      )}
      {permissions.canManage && (
        <article className="panel warehouse-form warehouse-history warehouse-access-card">
          <div className="panel-head">
            <div>
              <h3>کاربران دارای دسترسی به انبار</h3>
              <p>
                برای هر انبار می‌توانید چند نفر با سطح دسترسی مستقل داشته باشید.
                مسئول اصلی انبار جداگانه در «مدیریت انبارها» تعیین می‌شود.
              </p>
            </div>
            <span className="badge blue">
              {formatNumber(accessMemberCount)} کاربر
            </span>
          </div>
          <div className="fields two warehouse-access-picker">
            <label>
              انبار
              <select
                value={accessWarehouseId}
                onChange={(event) => {
                  setAccessWarehouseId(event.target.value);
                  setAccessUserId("");
                  setAccessLevel("view");
                }}
              >
                <option value="">انتخاب انبار</option>
                {activeWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name} · {warehouse.code}
                  </option>
                ))}
              </select>
            </label>
            <div className="warehouse-access-summary">
              <b>
                مسئول اصلی:{" "}
                {selectedAccessWarehouse?.keeperName || "هنوز تعیین نشده"}
              </b>
              <small>
                کاربران اضافه فقط در همین انبار اجازه مشاهده، ثبت، ویرایش یا
                تأیید می‌گیرند.
              </small>
            </div>
          </div>
          <form className="fields four" onSubmit={saveAccess}>
            <label>
              افزودن کاربر
              <select
                value={accessUserId}
                onChange={(event) => setAccessUserId(event.target.value)}
                disabled={!accessWarehouseId}
              >
                <option value="">انتخاب کاربر</option>
                {selectableAccessUsers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.displayName} — {person.roleTitle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              سطح دسترسی
              <select
                value={accessLevel}
                onChange={(event) => setAccessLevel(event.target.value)}
              >
                <option value="view">فقط مشاهده</option>
                <option value="record">ثبت گردش</option>
                <option value="edit">ثبت و ویرایش</option>
                <option value="approve">ثبت و تأیید</option>
              </select>
            </label>
            <div className="form-hint">
              برای تغییر سطح یک کاربر، روی «ویرایش» همان ردیف بزنید؛ سپس سطح
              جدید را ذخیره کنید.
            </div>
            <div className="form-actions">
              <button
                className="primary"
                type="submit"
                disabled={!accessWarehouseId || !accessUserId}
              >
                {accessUserId ? "ذخیره تغییر سطح" : "افزودن دسترسی"}
              </button>
            </div>
          </form>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>کاربر / نقش</th>
                  <th>نوع دسترسی</th>
                  <th>آخرین تغییر</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {selectedAccessWarehouse?.keeperUserId && (
                  <tr className="warehouse-keeper-row">
                    <td>
                      <b>
                        {selectedAccessWarehouse.keeperName || "مسئول اصلی"}
                      </b>
                      <small className="table-subline">مسئول اصلی انبار</small>
                    </td>
                    <td>
                      <span className="badge green">دسترسی کامل</span>
                    </td>
                    <td>از فرم مدیریت انبار</td>
                    <td>برای تغییر، انبار را ویرایش کنید</td>
                  </tr>
                )}
                {accessRowsForWarehouse
                  .filter(
                    (access) =>
                      access.userId !== selectedAccessWarehouse?.keeperUserId,
                  )
                  .map((access) => {
                    const person = users.find(
                      (item) => item.id === access.userId,
                    );
                    return (
                      <tr key={`${access.warehouseId}-${access.userId}`}>
                        <td>
                          <b>{person?.displayName || "کاربر حذف‌شده"}</b>
                          <small className="table-subline">
                            {person?.roleTitle || "—"}
                          </small>
                        </td>
                        <td>
                          <span className="badge blue">
                            {accessLevelLabel(access)}
                          </span>
                        </td>
                        <td>{formatJalaliDateTime(access.updatedAt || "")}</td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => editAccess(access)}
                            >
                              ویرایش
                            </button>
                            <button
                              type="button"
                              className="row-delete"
                              onClick={() => void removeAccess(access)}
                            >
                              لغو دسترسی
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                {!selectedAccessWarehouse?.keeperUserId &&
                  !accessRowsForWarehouse.length && (
                    <tr>
                      <td colSpan={4} className="empty-cell">
                        ابتدا انبار را انتخاب کنید یا برای آن کاربر اضافه کنید.
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
        </article>
      )}
      {permissions.canManage && (
        <article className="panel warehouse-catalog-panel">
          <div className="panel-head">
            <div>
              <h3>شناسنامه مرکزی کالا</h3>
              <p>
                هر کالا یک کد و واحد پایه دارد؛ موجودی همه Lotها، رزرو
                درخواست‌های مونتاژ و مقدار آزاد یکجا محاسبه می‌شود.
              </p>
            </div>
            <span className="badge blue">
              {formatNumber(catalogItems.length)} کالا
            </span>
          </div>
          <form className="fields four" onSubmit={saveCatalogItem}>
            <label>
              کد یکتا
              <input name="code" placeholder="مثلاً PART-UPPER-10" required />
            </label>
            <label>
              نام کالا
              <input name="name" required />
            </label>
            <label>
              گروه
              <input name="category" placeholder="تزریقی، مونتاژ، بسته‌بندی…" />
            </label>
            <label>
              واحد پایه
              <select name="baseUnit">
                <option>عدد</option>
                <option>گرم</option>
                <option>کیلوگرم</option>
                <option>رول</option>
                <option>بسته</option>
              </select>
            </label>
            <label>
              بارکد
              <input name="barcode" />
            </label>
            <label className="full-field">
              توضیحات
              <input name="description" />
            </label>
            <div className="form-actions">
              <button className="primary">افزودن کالا</button>
            </div>
          </form>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>کد / کالا</th>
                  <th>گروه</th>
                  <th>موجودی کل</th>
                  <th>رزروشده</th>
                  <th>قابل مصرف آزاد</th>
                  <th>واحد</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {catalogItems.length ? (
                  catalogItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <b>{item.name}</b>
                        <small className="table-subline">{item.code}</small>
                      </td>
                      <td>{item.category || "—"}</td>
                      <td>{formatNumber(item.onHandQty)}</td>
                      <td
                        className={Number(item.reservedQty) ? "amber-text" : ""}
                      >
                        {formatNumber(item.reservedQty)}
                      </td>
                      <td
                        className={
                          Number(item.availableQty) <= 0 &&
                          Number(item.onHandQty) > 0
                            ? "red-text"
                            : "green-text"
                        }
                      >
                        {formatNumber(item.availableQty)}
                      </td>
                      <td>{item.baseUnit}</td>
                      <td>
                        <span
                          className={`status ${item.isActive ? "done" : "pending"}`}
                        >
                          {item.isActive ? "فعال" : "غیرفعال"}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="row-edit"
                            onClick={() => void editCatalogItem(item)}
                          >
                            ویرایش
                          </button>
                          <button
                            type="button"
                            className={
                              item.isActive
                                ? "row-delete"
                                : "secondary small-action"
                            }
                            onClick={() => void toggleCatalogItem(item)}
                          >
                            {item.isActive ? "غیرفعال" : "فعال"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={8} className="empty-cell">
                      با ثبت یا ورود موجودی، شناسنامه کالا به‌صورت خودکار ساخته
                      می‌شود.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      )}
      {permissions.canMove && (
        <form
          className="panel warehouse-form warehouse-movement-form"
          onSubmit={submitMovement}
        >
          <datalist id="warehouse-people">
            {users.map((person) => (
              <option value={person.displayName} key={person.id} />
            ))}
          </datalist>
          <div className="panel-head">
            <div>
              <h3>{movementLabel}</h3>
              <p>
                کالا با کد مرکزی انتخاب می‌شود؛ در خروج، Lot از موجودی همان
                انبار خوانده می‌شود.
              </p>
            </div>
            <div className="warehouse-switch">
              <button
                type="button"
                className={movementType === "in" ? "active" : ""}
                onClick={() => setMovementType("in")}
              >
                ورود
              </button>
              <button
                type="button"
                className={movementType === "out" ? "active" : ""}
                onClick={() => setMovementType("out")}
              >
                خروج
              </button>
              <button
                type="button"
                className={movementType === "return" ? "active" : ""}
                onClick={() => setMovementType("return")}
              >
                برگشت
              </button>
            </div>
          </div>
          <div className="fields four">
            <label>
              انبار
              <select
                name="warehouseId"
                value={selectedWarehouseId}
                onChange={(event) => setSelectedWarehouseId(event.target.value)}
              >
                {activeWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name} · {warehouse.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {movementType === "out" ? "کالا / Lot موجود" : "کالای مرکزی"}
              {movementType === "out" ? (
                <select name="itemId" required>
                  <option value="">انتخاب کالا</option>
                  {stockForMovement.map((item) => (
                    <option key={item.id} value={item.id}>
                      {catalogItems.find((row) => row.id === item.catalogItemId)
                        ?.code || "—"}{" "}
                      · {item.itemName} · Lot: {item.lotNumber || "—"} · مانده:{" "}
                      {formatNumber(item.currentQty)} {item.unit}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="central-item-picker">
                  <input
                    type="hidden"
                    name="catalogItemId"
                    value={selectedCentralItemId}
                    required
                  />
                  <button
                    type="button"
                    className="central-item-picker-toggle"
                    aria-expanded={centralItemPickerOpen}
                    aria-label="انتخاب کالای مرکزی انبار"
                    onClick={() => setCentralItemPickerOpen((open) => !open)}
                  >
                    <span>
                      <b>{selectedCentralItem ? `${selectedCentralItem.code} · ${selectedCentralItem.name}` : "انتخاب کد / کالا"}</b>
                      {selectedCentralItem && <small>{selectedCentralItem.baseUnit}{selectedCentralItem.category ? ` · ${selectedCentralItem.category}` : ""}</small>}
                    </span>
                    <i aria-hidden="true">{centralItemPickerOpen ? "⌃" : "⌄"}</i>
                  </button>
                  {centralItemPickerOpen && (
                    <div className="central-item-picker-menu">
                      <input
                        autoComplete="off"
                        aria-label="جست‌وجوی کالای مرکزی انبار"
                        placeholder="جست‌وجوی کد یا نام کالا…"
                        value={centralItemPickerQuery}
                        onChange={(event) => setCentralItemPickerQuery(event.target.value)}
                      />
                      <div className="central-item-picker-results" role="listbox">
                        {visibleCentralItems.length ? visibleCentralItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            aria-selected={item.id === selectedCentralItemId}
                            className={item.id === selectedCentralItemId ? "selected" : ""}
                            onClick={() => {
                              setSelectedCentralItemId(item.id);
                              setCentralItemPickerOpen(false);
                              setCentralItemPickerQuery("");
                            }}
                          >
                            <b>{item.code} · {item.name}</b>
                            <small>{item.baseUnit}{item.category ? ` · ${item.category}` : ""}</small>
                          </button>
                        )) : <p>کالایی با این عبارت پیدا نشد.</p>}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </label>
            <label>
              مقدار
              <input
                name="quantity"
                type="number"
                min="0.001"
                step="0.001"
                required
              />
            </label>
            <label>
              واحد
              <input
                value={
                  movementType === "out"
                    ? "از موجودی خوانده می‌شود"
                    : "از شناسنامه کالا خوانده می‌شود"
                }
                disabled
              />
            </label>
          </div>
          <div className="fields four">
            <label>
              Lot
              <input
                name="lotNumber"
                disabled={movementType === "out"}
                placeholder={
                  movementType === "out"
                    ? "از کالا خوانده می‌شود"
                    : "Lot (در صورت وجود)"
                }
              />
            </label>
            {movementType !== "out" && (
              <label>
                تأمین‌کننده
                <input name="supplier" placeholder="برای ورود کالا" />
              </label>
            )}
            <label>
              درخواست‌کننده
              <input
                name="requesterName"
                list="warehouse-people"
                defaultValue={currentUser.displayName}
                placeholder="نام را انتخاب یا تایپ کنید"
              />
            </label>
            <label>
              تحویل‌دهنده
              <input
                name="delivererName"
                list="warehouse-people"
                defaultValue={currentUser.displayName}
                placeholder="نام را انتخاب یا تایپ کنید"
              />
            </label>
          </div>
          <div className="fields three">
            <JalaliDatePicker
              label="تاریخ ثبت ورود / خروج"
              name="movementDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              شماره فاکتور
              <input name="referenceNo" placeholder="اختیاری" />
            </label>
            <label>
              توضیحات
              <textarea name="notes" placeholder="علت، مقصد یا توضیح تکمیلی" />
            </label>
          </div>
          <p className="form-hint">
            تاریخ ثبت، همان تاریخ واقعی گردش ورود، خروج یا برگشت کالا است.
          </p>
          <div className="context-strip">
            <span>ثبت‌کننده</span>
            <b>{currentUser.displayName}</b>
            <span>انباردار ثبت‌شده</span>
            <b>
              {activeWarehouses.find(
                (warehouse) => warehouse.id === selectedWarehouseId,
              )?.keeperName || currentUser.displayName}
            </b>
          </div>
          <div className="form-actions">
            <button className="primary" type="submit" disabled={saving}>
              {saving ? "در حال ثبت…" : `ثبت ${movementLabel}`}
            </button>
          </div>
        </form>
      )}
      <datalist id="warehouse-catalog-options">
        {catalogItems
          .filter((item) => Boolean(item.isActive))
          .map((item) => (
            <option value={item.name} key={item.id}>
              {item.code} · {item.baseUnit}
            </option>
          ))}
      </datalist>
      {(movementError || message) && (
        <div className={movementError ? "form-error" : "profile-success"}>
          {movementError || message}
        </div>
      )}
      {reorderAlerts.length > 0 && (
        <article className="panel alert-board">
          <div className="panel-head">
            <div>
              <h3>هشدار نقطه سفارش انبار</h3>
              <p>
                این هشدار مستقل از برنامه تولید و فقط بر اساس حداقل موجودی
                تعریف‌شده هر انبار است.
              </p>
            </div>
            <span className="badge red">
              {formatNumber(reorderAlerts.length)} قلم
            </span>
          </div>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>انبار</th>
                  <th>کالا / Lot</th>
                  <th>موجودی</th>
                  <th>نقطه سفارش</th>
                  <th>مقدار سفارش پیشنهادی</th>
                </tr>
              </thead>
              <tbody>
                {reorderAlerts.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {warehouses.find(
                        (warehouse) => warehouse.id === item.warehouseId,
                      )?.name || "—"}
                    </td>
                    <td>
                      <b>{item.itemName}</b>
                      <small className="table-subline">
                        {item.lotNumber || "بدون Lot"}
                      </small>
                    </td>
                    <td className="red-text">
                      {formatNumber(item.currentQty)} {item.unit}
                    </td>
                    <td>{formatNumber(item.minQty)}</td>
                    <td>
                      {formatNumber(item.reorderQty)} {item.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}
      <article className="panel">
        <div className="panel-head">
          <div>
            <h3>نمای موجودی تعدادی</h3>
            <p>
              برای مشاهده تفکیکی، یک انبار را انتخاب کنید؛ خروجی بر اساس همین
              فیلتر ساخته می‌شود.
            </p>
          </div>
          <div className="form-actions">
            <button type="button" className="secondary" onClick={exportStock}>
              خروجی Excel موجودی
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => window.print()}
            >
              PDF / چاپ
            </button>
          </div>
        </div>
        <div className="fields two">
          <label>
            انبار
            <select
              value={stockWarehouseId}
              onChange={(event) => setStockWarehouseId(event.target.value)}
            >
              <option value="all">همه انبارها</option>
              {activeWarehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            جست‌وجوی موجودی
            <input
              value={stockQuery}
              onChange={(event) => setStockQuery(event.target.value)}
              placeholder="نام کالا، بارکد، Lot یا تأمین‌کننده"
            />
          </label>
        </div>
      </article>
      <article className="panel table-panel warehouse-history">
        <div className="panel-head">
          <div>
            <h3>پیشنهادهای انبار از تولید و QC</h3>
            <p>
              این‌ها موجودی را جابه‌جا نمی‌کنند؛ مسئول انبار پس از کنترل فیزیکی
              و QC، گردش واقعی را دستی ثبت می‌کند.
            </p>
          </div>
          <span className="badge amber">
            {formatNumber(warehouseSuggestions.length)} پیشنهاد
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>کالا / قطعه</th>
                <th>تعداد</th>
                <th>مقصد پیشنهادی</th>
                <th>علت</th>
                <th>Lot ماده</th>
              </tr>
            </thead>
            <tbody>
              {warehouseSuggestions.length ? (
                warehouseSuggestions.map((suggestion) => (
                  <tr key={suggestion.id}>
                    <td>{normalizeJalaliDate(suggestion.workDate)}</td>
                    <td>
                      <b>{suggestion.itemName}</b>
                    </td>
                    <td>
                      {formatNumber(suggestion.quantity)} {suggestion.unit}
                    </td>
                    <td>{suggestion.target}</td>
                    <td>{suggestion.reason}</td>
                    <td>{suggestion.lotNumber || "—"}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    پس از ثبت تزریق، پیشنهاد تحویل قطعه سالم به کلین‌روم یا
                    ضایعات پلیمری به آسیاب اینجا نمایش داده می‌شود.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <article className="panel table-panel warehouse-stock-table">
        <div className="panel-head">
          <div>
            <h3>موجودی فعلی به تفکیک انبار و کالا</h3>
            <p>
              هر ردیف، موجودی تجمیعی یک کالا در یک انبار است؛ تأمین‌کننده و
              مقدار موجود از هرکدام در همان ردیف نمایش داده می‌شود. Lotها و تمام
              اسناد در کاردکس باقی می‌مانند.
            </p>
          </div>
          <label className="table-search">
            جست‌وجوی کالا یا کد
            <input
              value={stockQuery}
              onChange={(event) => setStockQuery(event.target.value)}
              placeholder="نام، کد، بارکد، Lot یا تأمین‌کننده"
            />
          </label>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                {stockHeader("انبار", "warehouse")}
                {stockHeader("کد کالا", "item")}
                {stockHeader("کالا", "item")}
                {stockHeader("موجودی", "quantity")}
                {stockHeader("واحد", "unit")}
                {stockHeader("تأمین‌کننده", "supplier")}
                {stockHeader("حداقل سفارش", "reorder")}
                {stockHeader("حداقل موجودی", "minimum")}
                {stockHeader("آخرین گردش", "date")}
                <th>کاردکس</th>
                {permissions.canManage && <th>ویرایش</th>}
              </tr>
            </thead>
            <tbody>
              {sortedStockItems.length ? (
                sortedStockItems.map((item) => {
                  const low =
                    Number(item.minQty) > 0 &&
                    Number(item.currentQty) <= Number(item.minQty);
                  const catalog = catalogItems.find(
                    (row) => row.id === item.catalogItemId,
                  );
                  const suppliers = Array.from(item.suppliers.entries());
                  return (
                    <tr
                      key={`${item.warehouseId}-${item.catalogItemId || item.id}`}
                    >
                      <td>
                        <b>
                          {warehouses.find(
                            (warehouse) => warehouse.id === item.warehouseId,
                          )?.name || "—"}
                        </b>
                      </td>
                      <td>
                        <b>{catalog?.code || "بدون کد مرکزی"}</b>
                      </td>
                      <td>
                        <b>{item.itemName}</b>
                        <small className="table-subline">
                          {item.lots.size
                            ? `${formatNumber(item.lots.size)} Lot`
                            : "بدون Lot"}
                        </small>
                      </td>
                      <td
                        className={
                          low || Number(item.currentQty) < 0
                            ? "red-text"
                            : "green-text"
                        }
                      >
                        {formatNumber(item.currentQty)}
                        {low && " ⚠"}
                      </td>
                      <td>{item.unit}</td>
                      <td>
                        {suppliers.length
                          ? suppliers.map(([name, quantity]) => (
                              <small className="table-subline" key={name}>
                                {name}: {formatNumber(quantity)}
                              </small>
                            ))
                          : "—"}
                      </td>
                      <td>
                        {Number(item.reorderQty)
                          ? formatNumber(item.reorderQty)
                          : "—"}
                      </td>
                      <td>
                        {Number(item.minQty) ? formatNumber(item.minQty) : "—"}
                      </td>
                      <td>{normalizeJalaliDate(item.lastMovementAt) || "—"}</td>
                      <td>
                        <button
                          type="button"
                          className="row-edit"
                          disabled={cardexLoading || !item.catalogItemId}
                          onClick={() => void openCardex(item)}
                        >
                          مشاهده
                        </button>
                      </td>
                      {permissions.canManage && (
                        <td>
                          <button
                            type="button"
                            className="row-edit"
                            onClick={() => void setReorder(item)}
                          >
                            تنظیم
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={permissions.canManage ? 11 : 10}
                    className="empty-cell"
                  >
                    {items.length
                      ? "موردی مطابق جست‌وجو پیدا نشد."
                      : "هنوز موجودی ثبت نشده است. خانم قوام‌زاده می‌تواند فایل Excel موجودی اولیه را وارد کند."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      {cardex && (
        <article className="panel table-panel inventory-cardex-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">کاردکس تعدادی</p>
              <h3>
                {cardex.catalogItem.name} · {cardex.catalogItem.code}
              </h3>
              <p>
                {warehouses.find(
                  (warehouse) => warehouse.id === cardex.warehouseId,
                )?.name || "همه انبارها"}
              </p>
            </div>
            <div className="row-actions no-print">
              <button
                type="button"
                className="secondary"
                onClick={exportCardex}
              >
                خروجی Excel
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => window.print()}
              >
                PDF / چاپ
              </button>
              <button
                type="button"
                className="row-delete"
                onClick={() => setCardex(null)}
              >
                بستن
              </button>
            </div>
          </div>
          <div className="report-kpis">
            <article className="panel">
              <span>جمع ورود</span>
              <strong className="green-text">
                {formatNumber(cardex.totalIn)}
              </strong>
              <small>{cardex.catalogItem.baseUnit}</small>
            </article>
            <article className="panel">
              <span>جمع خروج</span>
              <strong className="red-text">
                {formatNumber(cardex.totalOut)}
              </strong>
              <small>{cardex.catalogItem.baseUnit}</small>
            </article>
            <article className="panel">
              <span>مانده فعلی</span>
              <strong>{formatNumber(cardex.balance)}</strong>
              <small>{cardex.catalogItem.baseUnit}</small>
            </article>
          </div>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>تاریخ / سند</th>
                  <th>نوع گردش</th>
                  <th>Lot</th>
                  <th>ورود</th>
                  <th>خروج</th>
                  <th>مانده</th>
                  <th>درخواست‌کننده / تحویل‌دهنده</th>
                  <th>ثبت‌کننده</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {cardex.entries.length ? (
                  cardex.entries.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <b>{normalizeJalaliDate(row.movementDate)}</b>
                        <small className="table-subline">
                          {row.referenceNo || "بدون شماره سند"}
                        </small>
                      </td>
                      <td>{movementLabels[row.movementType]}</td>
                      <td>{row.lotNumber || "—"}</td>
                      <td className="green-text">
                        {row.incomingQty ? formatNumber(row.incomingQty) : "—"}
                      </td>
                      <td className="red-text">
                        {row.outgoingQty ? formatNumber(row.outgoingQty) : "—"}
                      </td>
                      <td>
                        <b>{formatNumber(row.runningBalance)}</b>
                      </td>
                      <td>
                        {row.requesterName || "—"}
                        <small className="table-subline">
                          تحویل: {row.delivererName || "—"}
                        </small>
                      </td>
                      <td>{row.createdByName}</td>
                      <td>{row.notes || "—"}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={9} className="empty-cell">
                      برای این کالا در این انبار گردش ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      )}
      <article className="panel table-panel warehouse-history">
        <div className="panel-head">
          <div>
            <h3>گردش‌های ورود و خروج</h3>
            <p>
              برای مرتب‌سازی، روی عنوان ستون بزنید. این سوابق حذف نمی‌شوند تا
              ردگیری انبار حفظ شود.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(movements.length)} گردش
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                {movementHeader("نوع", "type")}
                {movementHeader("تاریخ", "date")}
                {movementHeader("انبار", "warehouse")}
                {movementHeader("کالا", "item")}
                {movementHeader("مقدار", "quantity")}
                {movementHeader("Lot", "lot")}
                {movementHeader("درخواست‌کننده", "requester")}
                {movementHeader("تحویل‌دهنده", "deliverer")}
                {movementHeader("انباردار", "keeper")}
              </tr>
            </thead>
            <tbody>
              {sortedMovements.length ? (
                sortedMovements.map((movement) => (
                  <tr key={movement.id}>
                    <td>
                      <span
                        className={`status ${movement.movementType === "out" ? "pending" : "done"}`}
                      >
                        {movementLabels[movement.movementType]}
                      </span>
                    </td>
                    <td>{normalizeJalaliDate(movement.movementDate)}</td>
                    <td>{movement.warehouseName}</td>
                    <td>
                      <b>{movement.itemName}</b>
                    </td>
                    <td>
                      {formatNumber(movement.quantity)} {movement.unit}
                    </td>
                    <td>{movement.lotNumber || "—"}</td>
                    <td>{movement.requesterName || "—"}</td>
                    <td>{movement.delivererName || "—"}</td>
                    <td>{movement.keeperName || "—"}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    هنوز گردش انباری ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}

function QcInspectionsView({
  products,
  revisions,
  bomLines,
  onChanged,
}: {
  products: CatalogProduct[];
  revisions: BomRevision[];
  bomLines: BomLine[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [templates, setTemplates] = useState<QcTemplate[]>([]);
  const [releases, setReleases] = useState<QualityRelease[]>([]);
  const [inspections, setInspections] = useState<QcInspection[]>([]);
  const [incomingItems, setIncomingItems] = useState<string[]>([]);
  const [personnel, setPersonnel] = useState<ProductionPersonnel[]>([]);
  const [sourceOperatorPersonnelId, setSourceOperatorPersonnelId] = useState("");
  const [sourceOperatorSearch, setSourceOperatorSearch] = useState("");
  const [incomingProductName, setIncomingProductName] = useState("");
  const [traceLot, setTraceLot] = useState("");
  const [permissions, setPermissions] = useState({
    canInspect: false,
    canManage: false,
  });
  const [mode, setMode] = useState<"release" | "incoming" | "independent">(
    "independent",
  );
  const [independentStage, setIndependentStage] = useState<
    "injection" | "in_process" | "final"
  >("in_process");
  const [qcProductId, setQcProductId] = useState("");
  const [qcModule, setQcModule] = useState("");
  const [qcPart, setQcPart] = useState("");
  const [releaseId, setReleaseId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [templateQuery, setTemplateQuery] = useState("");
  const [results, setResults] = useState<
    Record<string, { resultValue: string; status: string; notes: string }>
  >({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/qc-inspections", { cache: "no-store" });
    const data = (await response.json()) as {
      templates?: QcTemplate[];
      releases?: QualityRelease[];
      inspections?: QcInspection[];
      incomingItems?: string[];
      personnel?: ProductionPersonnel[];
      permissions?: { canInspect: boolean; canManage: boolean };
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "دریافت کنترل‌های کیفیت انجام نشد.");
      return;
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    setIncomingItems(data.incomingItems || []);
    setPersonnel(data.personnel || []);
    setPermissions(data.permissions || { canInspect: false, canManage: false });
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const selectedRelease = releases.find((release) => release.id === releaseId);
  const visibleSourceOperators = personnel.filter((person) => {
    const query = sourceOperatorSearch.trim().toLocaleLowerCase("fa");
    if (!query) return true;
    return `${person.fullName} ${person.personnelNo} ${person.department} ${person.jobTitle}`
      .toLocaleLowerCase("fa")
      .includes(query);
  });
  const qcProduct = products.find((product) => product.id === qcProductId);
  const qcRevision = revisions
    .filter((revision) => revision.productId === qcProductId)
    .sort(
      (a, b) =>
        (a.status === "active" ? -1 : 0) - (b.status === "active" ? -1 : 0) ||
        b.revisionNo - a.revisionNo,
    )[0];
  const qcProductLines = bomLines.filter(
    (line) => line.bomRevisionId === qcRevision?.id,
  );
  const sourceQcModules = moduleOptionsForProduct(qcProduct?.name || "");
  const qcModules = sourceQcModules.length
    ? sourceQcModules
    : Array.from(
        new Set(qcProductLines.map((line) => line.section).filter(Boolean)),
      );
  const qcParts = (() => {
    const fromBom = qcProductLines
      .filter(
        (line) => !qcModule || belongsToModule(line.section || "", qcModule),
      )
      .map((line) => ({
        id: line.id,
        name: line.itemName,
        code: line.itemCode,
      }));
    const sourceParts = partsForModule(qcModule, qcProduct?.name || "").filter(
      (name) => name !== "سایر",
    );
    return sourceParts.length
      ? sourceParts.map((name) => ({ id: `source-${name}`, name, code: "" }))
      : fromBom;
  })();
  const releaseStage =
    selectedRelease?.sourceType === "injection"
      ? "injection"
      : selectedRelease?.sourceType === "packaging"
        ? "final"
        : "in_process";
  const eligibleTemplates = templates
    .filter((template) => {
      if (!template.isActive || !isOperationalQcTemplate(template)) return false;
      if (mode === "incoming")
        return (
          template.stage === "incoming" &&
          (template.productPattern === "*" ||
            incomingProductName.includes(template.productPattern))
        );
      if (mode === "independent")
        return (
          template.stage === independentStage &&
          (independentStage !== "in_process" ||
            (template.productId === qcProduct?.id &&
              template.productFamily === qcProduct?.family)) &&
          (template.productPattern === "*" ||
            (qcProduct?.name || "").includes(template.productPattern)) &&
          (!template.modulePattern ||
            template.modulePattern === "*" ||
            `${qcModule} ${qcPart}`.includes(template.modulePattern))
        );
      if (!selectedRelease || template.stage !== releaseStage) return false;
      return (
        (!template.sourceType ||
          selectedRelease.sourceType.startsWith(template.sourceType)) &&
        (template.productPattern === "*" ||
          selectedRelease.itemName.includes(template.productPattern)) &&
        (!template.modulePattern ||
          template.modulePattern === "*" ||
          (selectedRelease.moduleName || "").includes(template.modulePattern))
      );
    })
    .sort((a, b) => {
      const moduleSpecificity =
        Number(b.modulePattern !== "*") - Number(a.modulePattern !== "*");
      if (moduleSpecificity) return moduleSpecificity;
      return b.productPattern.length - a.productPattern.length;
    });
  const selectedTemplate = eligibleTemplates.find(
    (template) => template.id === templateId,
  );
  useEffect(() => {
    const next = eligibleTemplates.some(
      (template) => template.id === templateId,
    )
      ? templateId
      : eligibleTemplates[0]?.id || "";
    if (next !== templateId) {
      setTemplateId(next);
      setResults({});
    }
  }, [eligibleTemplates, templateId]);

  const setResult = (
    id: string,
    patch: Partial<{ resultValue: string; status: string; notes: string }>,
  ) =>
    setResults((current) => ({
      ...current,
      [id]: {
        ...(current[id] || { resultValue: "", status: "", notes: "" }),
        ...patch,
      },
    }));
  const submitInspection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const payload = {
      action:
        mode === "release"
          ? "inspect-release"
          : mode === "incoming"
            ? "inspect-incoming"
            : "inspect-independent",
      sourceReleaseId: releaseId,
      templateId,
      stage: independentStage,
      productName:
        mode === "incoming"
          ? incomingProductName
          : mode === "independent"
            ? qcProduct?.name
            : form.get("productName"),
      moduleName: mode === "independent" ? qcModule : form.get("moduleName"),
      partName:
        mode === "incoming"
          ? incomingProductName
          : mode === "independent"
            ? qcPart
            : "",
      traceReference: form.get("traceReference"),
      lotNumber: form.get("lotNumber"),
      supplierName: form.get("supplierName"),
      sourceMachine: form.get("sourceMachine"),
      sourceMaterial: form.get("sourceMaterial"),
      sourceOperatorPersonnelId,
      stopFormNo: form.get("stopFormNo"),
      productionDate: form.get("productionDate"),
      batchCounter: form.get("batchCounter"),
      inspectionTime: form.get("inspectionTime"),
      receivedQty: form.get("receivedQty"),
      sampleSize: form.get("sampleSize"),
      rejectedQty: form.get("rejectedQty"),
      notes: form.get("notes"),
      finalizeRelease: form.get("finalizeRelease") === "on",
      results: (selectedTemplate?.items || []).map((item) => ({
        templateItemId: item.id,
        ...(results[item.id] || {}),
      })),
    };
    try {
      const response = await fetch("/api/qc-inspections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        error?: string;
        templates?: QcTemplate[];
        releases?: QualityRelease[];
        inspections?: QcInspection[];
      };
      if (!response.ok)
        throw new Error(data.error || "ثبت کنترل کیفیت انجام نشد.");
      setTemplates(data.templates || []);
      setReleases(data.releases || []);
      setInspections(data.inspections || []);
      setResults({});
      setReleaseId("");
      setSourceOperatorPersonnelId("");
      setSourceOperatorSearch("");
      if (mode === "incoming") setIncomingProductName("");
      setMessage("نتیجه QC ثبت و وضعیت بچ به‌روزرسانی شد.");
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت کنترل کیفیت انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const createTemplate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setError("");
    const response = await fetch("/api/qc-inspections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create-template",
        name: form.get("name"),
        stage: form.get("stage"),
        productPattern: form.get("productPattern"),
        modulePattern: form.get("modulePattern"),
        sourceType: form.get("sourceType"),
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      templates?: QcTemplate[];
      releases?: QualityRelease[];
      inspections?: QcInspection[];
    };
    if (!response.ok) {
      setError(data.error || "قالب ساخته نشد.");
      return;
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    formElement.reset();
    setMessage("قالب QC ساخته شد؛ اکنون مشخصه‌های آن را اضافه کنید.");
  };
  const addCriterion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setError("");
    const response = await fetch("/api/qc-inspections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add-template-item",
        templateId: form.get("templateId"),
        category: form.get("category"),
        criterion: form.get("criterion"),
        specification: form.get("specification"),
        resultType: form.get("resultType"),
        minValue: form.get("minValue"),
        maxValue: form.get("maxValue"),
        unit: form.get("unit"),
        methodTool: form.get("methodTool"),
        checkFrequency: form.get("checkFrequency"),
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      templates?: QcTemplate[];
      releases?: QualityRelease[];
      inspections?: QcInspection[];
    };
    if (!response.ok) {
      setError(data.error || "مشخصه اضافه نشد.");
      return;
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    formElement.reset();
    setMessage("مشخصه کنترلی به قالب اضافه شد.");
  };
  const manageQc = async (
    payload: Record<string, unknown>,
    success: string,
  ) => {
    setError("");
    setMessage("");
    const response = await fetch("/api/qc-inspections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json()) as {
      error?: string;
      templates?: QcTemplate[];
      releases?: QualityRelease[];
      inspections?: QcInspection[];
    };
    if (!response.ok) {
      setError(data.error || "تغییر قالب QC انجام نشد.");
      return;
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    setMessage(success);
  };
  const editTemplate = async (template: QcTemplate) => {
    const values = await openDialog({
      title: "ویرایش قالب کنترل کیفیت",
      description:
        "محدوده محصول و ماژول تعیین می‌کند این قالب در کدام فرم‌ها قابل انتخاب باشد.",
      confirmLabel: "ذخیره قالب",
      fields: [
        {
          name: "name",
          label: "نام قالب",
          value: template.name,
          required: true,
        },
        {
          name: "productPattern",
          label: "عبارت محصول",
          value: template.productPattern,
          required: true,
          hint: "برای همه محصولات از * استفاده کنید.",
        },
        {
          name: "modulePattern",
          label: "عبارت ماژول",
          value: template.modulePattern,
          required: true,
          hint: "برای همه ماژول‌ها از * استفاده کنید.",
        },
      ],
    });
    if (!values?.name.trim()) return;
    await manageQc(
      {
        action: "update-template",
        templateId: template.id,
        name: values.name.trim(),
        stage: template.stage,
        productPattern: values.productPattern,
        modulePattern: values.modulePattern,
        sourceType: template.sourceType,
      },
      "قالب QC ویرایش شد.",
    );
  };
  const toggleTemplate = async (template: QcTemplate) => {
    const active = !template.isActive;
    const confirmed = await openDialog({
      title: `${active ? "فعال‌کردن" : "غیرفعال‌کردن"} قالب QC`,
      description: `قالب «${template.name}» ${active ? "دوباره در ثبت‌های جدید قابل استفاده می‌شود" : "از انتخاب‌های جدید حذف می‌شود؛ سوابق کنترل قبلی باقی می‌ماند"}.`,
      confirmLabel: active ? "فعال شود" : "غیرفعال شود",
      tone: active ? "default" : "danger",
    });
    if (!confirmed) return;
    await manageQc(
      {
        action: "set-template-active",
        templateId: template.id,
        isActive: active,
      },
      `قالب ${active ? "فعال" : "غیرفعال"} شد.`,
    );
  };
  const deleteTemplate = async (template: QcTemplate) => {
    const confirmed = await openDialog({
      title: "حذف قالب QC",
      description: `قالب «${template.name}» و مشخصه‌های بدون سابقه آن حذف می‌شود. قالب دارای سابقه توسط سرور محافظت می‌شود.`,
      confirmLabel: "حذف قالب",
      tone: "danger",
    });
    if (!confirmed) return;
    await manageQc(
      { action: "delete-template", templateId: template.id },
      "قالب بدون سابقه حذف شد.",
    );
  };
  const editCriterion = async (item: QcTemplateItem) => {
    const values = await openDialog({
      title: "ویرایش مشخصه QC",
      description:
        "متن استاندارد پذیرش و روش کنترل را واضح و قابل ممیزی ثبت کنید.",
      confirmLabel: "ذخیره مشخصه",
      fields: [
        {
          name: "criterion",
          label: "عنوان مشخصه",
          value: item.criterion,
          required: true,
        },
        {
          name: "specification",
          label: "استاندارد پذیرش",
          type: "textarea",
          value: item.specification,
          required: true,
        },
        {
          name: "methodTool",
          label: "روش یا ابزار کنترل",
          value: item.methodTool,
        },
        {
          name: "checkFrequency",
          label: "تناوب کنترل",
          value: item.checkFrequency,
        },
      ],
    });
    if (!values?.criterion.trim()) return;
    await manageQc(
      {
        action: "update-template-item",
        itemId: item.id,
        category: item.category,
        criterion: values.criterion.trim(),
        specification: values.specification,
        resultType: item.resultType,
        minValue: item.minValue,
        maxValue: item.maxValue,
        unit: item.unit,
        methodTool: values.methodTool,
        checkFrequency: values.checkFrequency,
        isRequired: Boolean(item.isRequired),
      },
      "مشخصه QC ویرایش شد.",
    );
  };
  const deleteCriterion = async (item: QcTemplateItem) => {
    const confirmed = await openDialog({
      title: "حذف مشخصه QC",
      description: `مشخصه «${item.criterion}» از قالب حذف می‌شود؛ مشخصه دارای سابقه کنترل توسط سرور محافظت می‌شود.`,
      confirmLabel: "حذف مشخصه",
      tone: "danger",
    });
    if (!confirmed) return;
    await manageQc(
      { action: "delete-template-item", itemId: item.id },
      "مشخصه بدون سابقه حذف شد.",
    );
  };
  const visibleAdminTemplates = templates.filter(
    (template) =>
      !templateQuery.trim() ||
      [template.name, template.productPattern, template.modulePattern].some(
        (value) =>
          value
            .toLocaleLowerCase("fa-IR")
            .includes(templateQuery.trim().toLocaleLowerCase("fa-IR")),
      ),
  );
  const exportQc = async () => {
    const XLSX = await loadXlsx();
    const rows = inspections.map((inspection) => ({
      شماره: inspection.inspectionNo,
      تاریخ: normalizeJalaliDate(inspection.inspectedAt),
      ساعت: inspection.inspectionTime,
      مرحله: inspection.templateName,
      محصول: inspection.productName,
      ماژول: inspection.moduleName,
      قطعه: inspection.partName,
      Lot: inspection.lotNumber,
      کد_ردیابی: inspection.traceReference,
      تامین_کننده: inspection.supplierName,
      دستگاه: inspection.sourceMachine,
      جنس_مواد: inspection.sourceMaterial,
      اپراتور_منبع: inspection.sourceOperator,
      فرم_توقف_یا_نامنطبق: inspection.stopFormNo,
      دریافت: inspection.receivedQty,
      نمونه: inspection.sampleSize,
      قبول: inspection.acceptedQty,
      رد: inspection.rejectedQty,
      نتیجه: inspection.result === "pass" ? "قبول" : "رد",
      بازرس: inspection.inspectedByName,
      توضیحات: inspection.notes,
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "سوابق QC",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-QC-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };

  const activeTraceLot = selectedRelease?.lotNumber || traceLot;
  return (
    <section className="qc-inspection-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">کنترل محصول‌محور و متصل به Lot</p>
          <h1>کنترل کیفیت تخصصی</h1>
          <p className="muted">
            تأیید یا رد بچ فقط از روی چک‌لیست مرحله و محصول انجام می‌شود؛ پس از
            قبولی، انبار مقصد اجازه دریافت دارد.
          </p>
        </div>
        <div className="row-actions no-print">
          <a
            className="secondary"
            href={`/?view=lot-traceability${activeTraceLot ? `&lot=${encodeURIComponent(activeTraceLot)}` : ""}`}
          >
            ⌕ ردیابی Lot / بچ
          </a>
          <button className="secondary" type="button" onClick={exportQc}>
            خروجی Excel
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => window.print()}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <div className="warehouse-kpis">
        <article className="panel">
          <span>در انتظار QC</span>
          <strong>{formatNumber(releases.length)}</strong>
          <small>بچ تزریق، مونتاژ یا بسته‌بندی</small>
        </article>
        <article className="panel">
          <span>بازرسی ثبت‌شده</span>
          <strong>{formatNumber(inspections.length)}</strong>
          <small>سوابق غیرقابل حذف</small>
        </article>
        <article className="panel">
          <span>ردشده</span>
          <strong>
            {formatNumber(
              inspections.filter((row) => row.result === "fail").length,
            )}
          </strong>
          <small>نیازمند اقدام اصلاحی یا ضایعات</small>
        </article>
      </div>
      {permissions.canInspect && (
        <form
          className="panel warehouse-form qc-form"
          onSubmit={submitInspection}
        >
          <div className="panel-head">
            <div>
              <h3>ثبت نتیجه کنترل</h3>
              <p>
                کنترل مستقل برای ثبت روزانه محصول/ماژول/قطعه است؛ کنترل بچ برای
                آزادسازی انبار استفاده می‌شود.
              </p>
            </div>
            <div className="warehouse-switch">
              <button
                type="button"
                className={mode === "independent" ? "active" : ""}
                onClick={() => {
                  setMode("independent");
                  setTemplateId("");
                  setResults({});
                }}
              >
                کنترل مستقل
              </button>
              <button
                type="button"
                className={mode === "release" ? "active" : ""}
                onClick={() => {
                  setMode("release");
                  setTemplateId("");
                  setResults({});
                }}
              >
                تعیین تکلیف بچ
              </button>
              <button
                type="button"
                className={mode === "incoming" ? "active" : ""}
                onClick={() => {
                  setMode("incoming");
                  setTemplateId("");
                  setResults({});
                }}
              >
                اقلام ورودی
              </button>
            </div>
          </div>
          {mode === "release" ? (
            <div className="fields three">
              <label>
                بچ منتظر کنترل
                <select
                  value={releaseId}
                  onChange={(event) => {
                    setReleaseId(event.target.value);
                    setTemplateId("");
                    setResults({});
                  }}
                  required
                >
                  <option value="">انتخاب بچ</option>
                  {releases.map((release) => (
                    <option key={release.id} value={release.id}>
                      {release.releaseNo} · {release.itemName}
                      {release.moduleName ? ` · ${release.moduleName}` : ""} ·
                      Lot {release.lotNumber || "—"} ·{" "}
                      {formatNumber(release.quantity)} {release.unit}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                قالب متناسب
                <select
                  value={templateId}
                  onChange={(event) => {
                    setTemplateId(event.target.value);
                    setResults({});
                  }}
                  required
                >
                  <option value="">انتخاب قالب</option>
                  {eligibleTemplates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                کد ردیابی / مرجع
                <input
                  name="traceReference"
                  placeholder="مثلاً شماره فرم یا کد رهگیری"
                />
              </label>
            </div>
          ) : mode === "incoming" ? (
            <>
              <div className="fields four">
                <label>
                  قطعه / قلم ورودی
                  <select
                    value={incomingProductName}
                    onChange={(event) => {
                      setIncomingProductName(event.target.value);
                      setTemplateId("");
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب قطعه</option>
                    {incomingItems.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  <small className="table-subline">
                    هر قطعه قالب کنترل اختصاصی خودش را باز می‌کند.
                  </small>
                </label>
                <label>
                  Lot / پارت
                  <input
                    name="lotNumber"
                    value={traceLot}
                    onChange={(event) => setTraceLot(event.target.value)}
                  />
                </label>
                <label>
                  کد ردیابی / مرجع
                  <input
                    name="traceReference"
                    placeholder="شماره فاکتور، فرم یا ردیابی"
                  />
                </label>
                <label>
                  تأمین‌کننده
                  <input name="supplierName" />
                </label>
              </div>
              <div className="fields four">
                <label>
                  قالب اختصاصی قطعه
                  <select
                    value={templateId}
                    onChange={(event) => {
                      setTemplateId(event.target.value);
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب قالب</option>
                    {eligibleTemplates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  دستگاه / قالب
                  <input name="sourceMachine" />
                </label>
                <label>
                  جنس مواد
                  <input name="sourceMaterial" />
                </label>
                <label>
                  جست‌وجوی اپراتور در Personnel Master
                  <input
                    type="search"
                    value={sourceOperatorSearch}
                    onChange={(event) => setSourceOperatorSearch(event.target.value)}
                    placeholder="نام یا شماره پرسنلی"
                  />
                </label>
                <label>
                  اپراتور تزریق / منبع
                  <select
                    name="sourceOperatorPersonnelId"
                    value={sourceOperatorPersonnelId}
                    onChange={(event) => setSourceOperatorPersonnelId(event.target.value)}
                  >
                    <option value="">انتخاب پرسنل فعال</option>
                    {visibleSourceOperators.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.fullName} · {person.personnelNo}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="fields one">
                <label>
                  شماره فرم توقف / نامنطبق
                  <input name="stopFormNo" />
                </label>
              </div>
            </>
          ) : (
            <>
              <div className="fields four">
                <label>
                  مرحله کنترل
                  <select
                    value={independentStage}
                    onChange={(event) => {
                      setIndependentStage(
                        event.target.value as typeof independentStage,
                      );
                      setQcModule("");
                      setQcPart("");
                      setTemplateId("");
                      setResults({});
                    }}
                  >
                    <option value="injection">قطعات تزریقی</option>
                    <option value="in_process">حین تولید / مونتاژ</option>
                    <option value="final">محصول نهایی</option>
                  </select>
                </label>
                <label>
                  محصول
                  <select
                    value={qcProductId}
                    onChange={(event) => {
                      setQcProductId(event.target.value);
                      setQcModule("");
                      setQcPart("");
                      setTemplateId("");
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب محصول</option>
                    {products
                      .filter((product) => Boolean(product.isActive))
                      .map((product) => (
                        <option value={product.id} key={product.id}>
                          {product.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  ماژول
                  <select
                    value={qcModule}
                    onChange={(event) => {
                      setQcModule(event.target.value);
                      setQcPart("");
                      setTemplateId("");
                      setResults({});
                    }}
                    required={independentStage === "in_process"}
                  >
                    <option value="">
                      {independentStage === "in_process"
                        ? "انتخاب ماژول"
                        : "کل محصول / بدون ماژول"}
                    </option>
                    {qcModules.map((module) => (
                      <option value={module} key={module}>
                        {module}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  قطعه
                  <select
                    value={qcPart}
                    onChange={(event) => {
                      setQcPart(event.target.value);
                      setTemplateId("");
                      setResults({});
                    }}
                  >
                    <option value="">کل ماژول / بدون قطعه</option>
                    {qcParts.map((part) => (
                      <option value={part.name} key={part.id}>
                        {part.name}
                        {part.code ? ` · ${part.code}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="fields four">
                <label>
                  قالب QC
                  <select
                    value={templateId}
                    onChange={(event) => {
                      setTemplateId(event.target.value);
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب قالب متناسب</option>
                    {eligibleTemplates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Lot / پارت
                  <input
                    name="lotNumber"
                    value={traceLot}
                    onChange={(event) => setTraceLot(event.target.value)}
                  />
                </label>
                <label>
                  کد ردیابی / مرجع
                  <input
                    name="traceReference"
                    placeholder="شماره فرم یا ردیابی"
                  />
                </label>
                <label>
                  دستگاه / قالب
                  <input name="sourceMachine" />
                </label>
              </div>
              <div className="fields two">
                <label>
                  جست‌وجوی پرسنل
                  <input
                    type="search"
                    value={sourceOperatorSearch}
                    onChange={(event) => setSourceOperatorSearch(event.target.value)}
                    placeholder="نام یا شماره پرسنلی"
                  />
                </label>
                <label>
                  اپراتور / منبع
                  <select
                    name="sourceOperatorPersonnelId"
                    value={sourceOperatorPersonnelId}
                    onChange={(event) => setSourceOperatorPersonnelId(event.target.value)}
                    required={independentStage === "in_process"}
                  >
                    <option value="">انتخاب پرسنل فعال</option>
                    {visibleSourceOperators.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.fullName} · {person.personnelNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  شماره فرم توقف / نامنطبق
                  <input name="stopFormNo" />
                </label>
              </div>
            </>
          )}
          {selectedTemplate?.id.startsWith("QCT-FR-QC-0") && (
            <div className="qc-source-strip">
              <span>فرم مرجع</span>
              <b>
                {selectedTemplate.id.startsWith("QCT-FR-QC-01")
                  ? "FR-QC-01"
                  : "FR-QC-02"}{" "}
                · بازنگری 02
              </b>
              <span>تناوب</span>
              <b>هر ساعت · نمونه ۱۰ عددی</b>
              <span>
                {mode === "incoming"
                  ? "کالا"
                  : mode === "independent"
                    ? "محصول / ماژول / قطعه"
                    : "ماژول"}
              </span>
              <b>
                {mode === "incoming"
                  ? incomingProductName || "—"
                  : mode === "independent"
                    ? [qcProduct?.name, qcModule, qcPart]
                        .filter(Boolean)
                        .join(" · ") || "—"
                    : selectedRelease?.moduleName || "—"}
              </b>
            </div>
          )}
          <div className="fields four">
            <JalaliDatePicker
              label="تاریخ تولید / ورود"
              name="productionDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              کانتر / شماره بچ
              <input name="batchCounter" />
            </label>
            <label>
              ساعت بازرسی
              <input name="inspectionTime" type="time" required />
            </label>
            <label>
              تعداد دریافتی
              <input
                key={
                  selectedRelease?.id || incomingProductName || "incoming-qty"
                }
                name="receivedQty"
                type="number"
                min="0"
                step="0.001"
                defaultValue={selectedRelease?.quantity || ""}
                required
              />
            </label>
          </div>
          <div className="fields three">
            <label>
              تعداد نمونه
              <input
                key={selectedTemplate?.id || "sample"}
                name="sampleSize"
                type="number"
                min="1"
                step="1"
                defaultValue={
                  selectedTemplate?.id.startsWith("QCT-FR-QC-0")
                    ? 10
                    : undefined
                }
                required
              />
            </label>
            <label>
              تعداد ردشده
              <input
                name="rejectedQty"
                type="number"
                min="0"
                step="0.001"
                defaultValue="0"
                required
              />
            </label>
            <label>
              توضیحات کلی
              <input name="notes" />
            </label>
          </div>
          {mode === "release" && (
            <label
              key={selectedRelease?.id || "release-finalize"}
              className="qc-finalize-check"
              htmlFor="qc-finalize-release"
              aria-label="پایان کنترل این بچ و تعیین تکلیف انبار"
            >
              <input id="qc-finalize-release" name="finalizeRelease" type="checkbox" />
              <span>
                <b>پایان کنترل این بچ و تعیین تکلیف انبار</b>
                <small>
                  برای بازدیدهای ساعتی تیک نزنید؛ فقط در آخرین کنترلِ قابل قبول
                  فعال شود.
                </small>
              </span>
            </label>
          )}
          {selectedTemplate && (
            <div className="responsive-table qc-checklist">
              <table>
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>مشخصه</th>
                    <th>استاندارد پذیرش</th>
                    <th>روش / تناوب</th>
                    <th>نتیجه</th>
                    <th>یادداشت</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedTemplate.items.map((item) => {
                    const row = results[item.id] || {
                      resultValue: "",
                      status: "",
                      notes: "",
                    };
                    const numeric = Number(row.resultValue);
                    const numericStatus =
                      row.resultValue && Number.isFinite(numeric)
                        ? (item.minValue == null || numeric >= item.minValue) &&
                          (item.maxValue == null || numeric <= item.maxValue)
                          ? "pass"
                          : "fail"
                        : "";
                    return (
                      <tr key={item.id}>
                        <td>{item.category || "—"}</td>
                        <td>
                          <b>{item.criterion}</b>
                        </td>
                        <td>
                          {item.specification}
                          <small className="table-subline">
                            {item.resultType === "number"
                              ? `${item.minValue ?? "—"} تا ${item.maxValue ?? "—"} ${item.unit}`
                              : ""}
                          </small>
                        </td>
                        <td>
                          {item.methodTool || "—"}
                          <small className="table-subline">
                            {item.checkFrequency || "—"}
                          </small>
                        </td>
                        <td>
                          {item.resultType === "number" ? (
                            <div>
                              <input
                                type="number"
                                step="any"
                                value={row.resultValue}
                                onChange={(event) =>
                                  setResult(item.id, {
                                    resultValue: event.target.value,
                                  })
                                }
                                required
                              />
                              <span
                                className={`status ${numericStatus === "pass" ? "done" : numericStatus === "fail" ? "pending" : "active"}`}
                              >
                                {numericStatus === "pass"
                                  ? "قبول"
                                  : numericStatus === "fail"
                                    ? "رد"
                                    : "اندازه‌گیری"}
                              </span>
                            </div>
                          ) : (
                            <select
                              value={row.status}
                              onChange={(event) =>
                                setResult(item.id, {
                                  status: event.target.value,
                                })
                              }
                              required
                            >
                              <option value="">انتخاب</option>
                              <option value="pass">قبول</option>
                              <option value="fail">رد</option>
                            </select>
                          )}
                        </td>
                        <td>
                          <input
                            value={row.notes}
                            onChange={(event) =>
                              setResult(item.id, { notes: event.target.value })
                            }
                            placeholder="اختیاری"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="form-actions">
            <button className="primary" disabled={saving || !selectedTemplate}>
              {saving ? "در حال ثبت…" : "ثبت نهایی کنترل کیفیت"}
            </button>
          </div>
        </form>
      )}
      {(error || message) && (
        <div
          data-scope="warehouse-transfer"
          className={error ? "form-error" : "profile-success"}
        >
          {error || message}
        </div>
      )}
      {permissions.canManage && (
        <details className="panel qc-template-admin no-print">
          <summary>
            <b>مدیریت قالب‌ها و مشخصه‌های QC</b>
            <span>ساخت، ویرایش، غیرفعال‌سازی و حذف امن</span>
          </summary>
          <div className="qc-admin-grid">
            <form onSubmit={createTemplate}>
              <h3>قالب جدید</h3>
              <div className="fields two">
                <label>
                  نام قالب
                  <input name="name" required />
                </label>
                <label>
                  مرحله
                  <select name="stage">
                    <option value="incoming">اقلام ورودی</option>
                    <option value="injection">تزریق</option>
                    <option value="in_process">حین تولید</option>
                    <option value="final">محصول نهایی</option>
                  </select>
                </label>
                <label>
                  عبارت محصول
                  <input
                    name="productPattern"
                    placeholder="مثلاً تروکار 10 یا *"
                  />
                </label>
                <label>
                  عبارت ماژول
                  <input name="modulePattern" placeholder="مثلاً ماندرن یا *" />
                </label>
                <label>
                  نوع منبع
                  <select name="sourceType">
                    <option value="">عمومی</option>
                    <option value="injection">تزریق</option>
                    <option value="production">تولید</option>
                    <option value="packaging">بسته‌بندی</option>
                  </select>
                </label>
              </div>
              <button className="secondary">ساخت قالب</button>
            </form>
            <form onSubmit={addCriterion}>
              <h3>افزودن مشخصه</h3>
              <div className="fields two">
                <label>
                  قالب
                  <select name="templateId" required>
                    <option value="">انتخاب</option>
                    {templates.map((template) => (
                      <option value={template.id} key={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  گروه
                  <input name="category" />
                </label>
                <label>
                  عنوان مشخصه
                  <input name="criterion" required />
                </label>
                <label>
                  استاندارد پذیرش
                  <input name="specification" />
                </label>
                <label>
                  روش / ابزار کنترل
                  <input
                    name="methodTool"
                    placeholder="کولیس، ترازو، تست دستی…"
                  />
                </label>
                <label>
                  تناوب کنترل
                  <input name="checkFrequency" placeholder="هر ساعت، هر بچ…" />
                </label>
                <label>
                  نوع نتیجه
                  <select name="resultType">
                    <option value="pass_fail">قبول / رد</option>
                    <option value="number">عددی</option>
                  </select>
                </label>
                <label>
                  واحد
                  <input name="unit" />
                </label>
                <label>
                  حداقل
                  <input name="minValue" type="number" step="any" />
                </label>
                <label>
                  حداکثر
                  <input name="maxValue" type="number" step="any" />
                </label>
              </div>
              <button className="secondary">افزودن مشخصه</button>
            </form>
          </div>
          <div className="qc-template-library">
            <label className="table-search">
              جست‌وجوی قالب
              <input
                value={templateQuery}
                onChange={(event) => setTemplateQuery(event.target.value)}
                placeholder="نام محصول، ماژول یا قالب"
              />
            </label>
            {visibleAdminTemplates.map((template) => (
              <details key={template.id} className="qc-template-row">
                <summary>
                  <span>
                    <b>{template.name}</b>
                    <small>
                      {template.stage} · {template.productPattern} ·{" "}
                      {formatNumber(template.items.length)} مشخصه
                    </small>
                  </span>
                  <span
                    className={`status ${template.isActive ? "done" : "pending"}`}
                  >
                    {template.isActive ? "فعال" : "غیرفعال"}
                  </span>
                </summary>
                <div className="row-actions">
                  <button
                    type="button"
                    className="row-edit"
                    onClick={() => void editTemplate(template)}
                  >
                    ویرایش قالب
                  </button>
                  <button
                    type="button"
                    className="secondary small-action"
                    onClick={() => void toggleTemplate(template)}
                  >
                    {template.isActive ? "غیرفعال‌سازی" : "فعال‌سازی"}
                  </button>
                  <button
                    type="button"
                    className="row-delete"
                    onClick={() => void deleteTemplate(template)}
                  >
                    حذف امن
                  </button>
                </div>
                <div className="responsive-table">
                  <table>
                    <thead>
                      <tr>
                        <th>مشخصه</th>
                        <th>استاندارد</th>
                        <th>روش / تناوب</th>
                        <th>عملیات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {template.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <b>{item.criterion}</b>
                            <small className="table-subline">
                              {item.category || "—"}
                            </small>
                          </td>
                          <td>{item.specification || "—"}</td>
                          <td>
                            {item.methodTool || "—"}
                            <small className="table-subline">
                              {item.checkFrequency || "—"}
                            </small>
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                type="button"
                                className="row-edit"
                                onClick={() => void editCriterion(item)}
                              >
                                ویرایش
                              </button>
                              <button
                                type="button"
                                className="row-delete"
                                onClick={() => void deleteCriterion(item)}
                              >
                                حذف
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>
        </details>
      )}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>سوابق کنترل کیفیت</h3>
            <p>نتیجه، بازرس، Lot و جزئیات هر مشخصه نگهداری می‌شود.</p>
          </div>
          <span className="badge blue">
            {formatNumber(inspections.length)} رکورد
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>شماره / تاریخ</th>
                <th>قالب / محصول</th>
                <th>Lot</th>
                <th>نمونه</th>
                <th>نوع بازدید</th>
                <th>قبول / رد</th>
                <th>بازرس</th>
                <th>جزئیات</th>
                <th>ردیابی</th>
              </tr>
            </thead>
            <tbody>
              {inspections.length ? (
                inspections.map((inspection) => (
                  <tr key={inspection.id}>
                    <td>
                      <b>{inspection.inspectionNo}</b>
                      <small className="table-subline">
                        {normalizeJalaliDate(inspection.inspectedAt)} ·{" "}
                        {inspection.inspectionTime || "—"}
                      </small>
                    </td>
                    <td>
                      <b>{inspection.productName}</b>
                      <small className="table-subline">
                        {inspection.templateName}
                      </small>
                    </td>
                    <td>{inspection.lotNumber || "—"}</td>
                    <td>{formatNumber(inspection.sampleSize)}</td>
                    <td>
                      <span
                        className={`status ${inspection.finalizedRelease ? "done" : "active"}`}
                      >
                        {inspection.finalizedRelease ? "نهایی" : "مرحله‌ای"}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`status ${inspection.result === "pass" ? "done" : "pending"}`}
                      >
                        {inspection.result === "pass" ? "قبول" : "رد"}
                      </span>
                      <small className="table-subline">
                        {formatNumber(inspection.acceptedQty)} /{" "}
                        {formatNumber(inspection.rejectedQty)}
                      </small>
                    </td>
                    <td>{inspection.inspectedByName}</td>
                    <td>
                      <details>
                        <summary>مشاهده</summary>
                        <ul className="qc-result-list">
                          {inspection.results.map((result) => (
                            <li
                              key={result.id}
                              className={
                                result.status === "pass"
                                  ? "green-text"
                                  : "red-text"
                              }
                            >
                              {result.criterion}:{" "}
                              {result.resultValue ||
                                (result.status === "pass" ? "قبول" : "رد")}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td>
                      {inspection.lotNumber ? (
                        <a
                          className="row-edit"
                          href={`/?view=lot-traceability&lot=${encodeURIComponent(inspection.lotNumber)}`}
                        >
                          نمایش مسیر
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    هنوز بازرسی تخصصی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      {inspections.some((inspection) => inspection.lotNumber) && (
        <article className="panel qc-trace-actions">
          <div className="panel-head">
            <div>
              <h3>ردیابی سوابق QC</h3>
              <p>
                هر بازرسی دارای Lot مستقیماً به پرونده ردیابی مواد، تولید، انبار
                و بسته‌بندی متصل است.
              </p>
            </div>
          </div>
          <div className="row-actions">
            {inspections
              .filter((inspection) => inspection.lotNumber)
              .slice(0, 12)
              .map((inspection) => (
                <a
                  className="secondary"
                  key={`trace-${inspection.id}`}
                  href={`/?view=lot-traceability&lot=${encodeURIComponent(inspection.lotNumber)}`}
                >
                  {inspection.inspectionNo} · Lot {inspection.lotNumber}
                </a>
              ))}
          </div>
        </article>
      )}
      {dialogNode}
    </section>
  );
}

function NonconformitiesView({
  onChanged,
}: {
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]);
  const [people, setPeople] = useState<NcrPerson[]>([]);
  const [permissions, setPermissions] = useState({
    canDisposition: false,
    currentUserId: "",
    canCompleteAny: false,
  });
  const [selected, setSelected] = useState<Nonconformity | null>(null);
  const [disposition, setDisposition] = useState("quarantine");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch("/api/nonconformities", { cache: "no-store" });
    const data = (await response.json()) as {
      ncrs?: Nonconformity[];
      people?: NcrPerson[];
      permissions?: {
        canDisposition: boolean;
        currentUserId: string;
        canCompleteAny: boolean;
      };
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "دریافت عدم انطباق‌ها انجام نشد.");
      return;
    }
    setNcrs(data.ncrs || []);
    setPeople(data.people || []);
    setPermissions(
      data.permissions || {
        canDisposition: false,
        currentUserId: "",
        canCompleteAny: false,
      },
    );
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const statusLabels: Record<string, string> = {
    awaiting_disposition: "در انتظار تعیین تکلیف",
    quarantined: "قرنطینه",
    rework_assigned: "در حال اصلاح",
    awaiting_reinspection: "در انتظار کنترل مجدد",
    awaiting_warehouse: "در انتظار دریافت انبار",
    reopened: "مردود در کنترل مجدد",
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
    if (!selected) return;
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/nonconformities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set-disposition",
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
      setNcrs(data.ncrs || []);
      setPeople(data.people || []);
      if (data.permissions) setPermissions(data.permissions);
      setSelected(null);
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
        action: "complete-rework",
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
    setNcrs(data.ncrs || []);
    setPeople(data.people || []);
    if (data.permissions) setPermissions(data.permissions);
    setMessage("بچ اصلاح‌شده برای کنترل مجدد QC ساخته شد.");
    await onChanged();
  };
  const exportNcr = async () => {
    const XLSX = await loadXlsx();
    const rows = ncrs.map((ncr) => ({
      شماره: ncr.ncrNo,
      تاریخ: normalizeJalaliDate(ncr.createdAt),
      محصول: ncr.productName,
      Lot: ncr.lotNumber,
      تعداد_مردود: ncr.rejectedQty,
      واحد: ncr.unit,
      وضعیت: statusLabels[ncr.status] || ncr.status,
      تعیین_تکلیف: dispositionLabels[ncr.disposition] || ncr.disposition,
      علت: ncr.reason,
      مسئول: ncr.assignedToName,
      مهلت: ncr.dueDate,
      توضیحات: ncr.dispositionNotes,
      بسته_توسط: ncr.closedByName,
    }));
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
    (ncr) => !ncr.status.startsWith("closed_"),
  ).length;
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
          <button className="secondary" onClick={exportNcr}>
            خروجی Excel
          </button>
          <button className="secondary" onClick={() => window.print()}>
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <div className="warehouse-kpis">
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
              ncrs.filter((ncr) => ncr.status.startsWith("closed_")).length,
            )}
          </strong>
          <small>قبول مجدد یا تحویل انبار مقصد</small>
        </article>
      </div>
      {permissions.canDisposition && selected && (
        <form className="panel ncr-action-form" onSubmit={submitDisposition}>
          <div className="panel-head">
            <div>
              <h3>تعیین تکلیف {selected.ncrNo}</h3>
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
        </form>
      )}
      {(error || message) && (
        <div
          data-scope="purchase"
          className={error ? "form-error" : "profile-success"}
        >
          {error || message}
        </div>
      )}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>کارپوشه عدم انطباق‌ها</h3>
            <p>تاریخچه تصمیم و اقدام هر پرونده حفظ می‌شود.</p>
          </div>
          <span className="badge amber">
            {formatNumber(ncrs.length)} پرونده
          </span>
        </div>
        <div className="responsive-table">
          <table>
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
              {ncrs.length ? (
                ncrs.map((ncr) => {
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
                    <tr key={ncr.id}>
                      <td>
                        <b>{ncr.ncrNo}</b>
                        <small className="table-subline">
                          {normalizeJalaliDate(ncr.createdAt)}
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
                          className={`status ${ncr.status.startsWith("closed_") ? "done" : ncr.status === "reopened" ? "pending" : "active"}`}
                        >
                          {statusLabels[ncr.status] || ncr.status}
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
                                setDisposition(ncr.disposition || "quarantine");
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
                                  {normalizeJalaliDate(row.createdAt)} ·{" "}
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
          </table>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}

function TransfersView({
  currentUser,
  warehouses,
  items,
  transfers,
  releases,
  onChanged,
}: {
  currentUser: FactoryUser;
  warehouses: Warehouse[];
  items: InventoryItem[];
  transfers: WarehouseTransfer[];
  releases: QualityRelease[];
  onChanged: () => Promise<void>;
}) {
  const [sourceWarehouseId, setSourceWarehouseId] = useState("");
  const [targetWarehouseId, setTargetWarehouseId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [qcComments, setQcComments] = useState<Record<string, string>>({});
  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const sourceItems = items.filter(
    (item) =>
      item.warehouseId === sourceWarehouseId && Number(item.currentQty) > 0,
  );
  const isManager = currentUser.roleTitle.includes("سرپرست انبارها");
  const isQc = currentUser.roleTitle.includes("QC");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/warehouse-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          sourceWarehouseId,
          targetWarehouseId,
          itemId: form.get("itemId"),
          quantity: form.get("quantity"),
          movementDate: form.get("movementDate"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت حواله انجام نشد.");
      formElement.reset();
      setTargetWarehouseId("");
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت حواله انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const act = async (
    transfer: WarehouseTransfer,
    action: "dispatch" | "receive" | "qc-approve" | "qc-reject",
  ) => {
    setError("");
    const response = await fetch("/api/warehouse-transfers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        id: transfer.id,
        movementDate: toJalaliString(new Date()),
        comment: qcComments[`transfer-${transfer.id}`] || "",
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "عملیات حواله انجام نشد.");
      return;
    }
    await onChanged();
  };
  const receiveRelease = async (release: QualityRelease) => {
    setError("");
    const response = await fetch("/api/quality-releases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "receive",
        id: release.id,
        comment: "دریافت پس از بازرسی تخصصی QC",
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "ثبت ورود بچ انجام نشد.");
      return;
    }
    await onChanged();
  };
  const statusLabel: Record<WarehouseTransfer["status"], string> = {
    requested: "در انتظار ارسال مبدا",
    dispatched: "ارسال شد - منتظر تایید مقصد",
    received: "دریافت و تکمیل شد",
  };
  const quickRoutes = [
    ["WH-CLEAN", "WH-PACK", "کلین‌روم → بسته‌بندی"],
    ["WH-PACK", "WH-FIN", "بسته‌بندی → محصول نهایی"],
    ["WH-RAW", "WH-CLEAN", "مواد اولیه → کلین‌روم"],
    ["WH-CLEAN", "WH-SCRAP", "کلین‌روم → ضایعات"],
    ["WH-SCRAP", "WH-MILL", "ضایعات پلیمری → آسیاب"],
  ] as const;
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">حواله، QC و تأیید دریافت مقصد</p>
          <h1>انتقال بین انبارها</h1>
          <p className="muted">
            در مسیرهای کلین‌روم، بسته‌بندی و محصول نهایی، ورود مقصد فقط پس از
            تأیید QC فعال می‌شود و Lot در تمام مسیر حفظ می‌گردد.
          </p>
        </div>
        <span className="revision-chip">چرخه کنترل‌شده</span>
      </div>
      <form className="panel transfer-form" onSubmit={submit}>
        <div className="panel-head">
          <div>
            <h3>ثبت حواله انتقال</h3>
            <p>
              برای تحویل قطعه به کلین‌روم، انتقال به بسته‌بندی، محصول نهایی و
              ضایعات از مسیر آماده استفاده کنید.
            </p>
          </div>
        </div>
        <div className="quick-routes">
          <b>مسیر آماده:</b>
          {quickRoutes.map(([sourceCode, targetCode, label]) => (
            <button
              type="button"
              key={label}
              onClick={() => {
                setSourceWarehouseId(
                  activeWarehouses.find(
                    (warehouse) => warehouse.code === sourceCode,
                  )?.id || "",
                );
                setTargetWarehouseId(
                  activeWarehouses.find(
                    (warehouse) => warehouse.code === targetCode,
                  )?.id || "",
                );
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="fields four">
          <label>
            انبار مبدا
            <select
              value={sourceWarehouseId}
              onChange={(event) => {
                setSourceWarehouseId(event.target.value);
                if (event.target.value === targetWarehouseId)
                  setTargetWarehouseId("");
              }}
              required
            >
              <option value="">انتخاب مبدا</option>
              {activeWarehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            انبار مقصد
            <select
              value={targetWarehouseId}
              onChange={(event) => setTargetWarehouseId(event.target.value)}
              required
            >
              <option value="">انتخاب مقصد</option>
              {activeWarehouses
                .filter((warehouse) => warehouse.id !== sourceWarehouseId)
                .map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            کالا / Lot مبدا
            <select name="itemId" required disabled={!sourceWarehouseId}>
              <option value="">انتخاب کالا</option>
              {sourceItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.itemName} · Lot {item.lotNumber || "—"} · مانده{" "}
                  {formatNumber(item.currentQty)} {item.unit}
                </option>
              ))}
            </select>
          </label>
          <label>
            مقدار
            <input
              name="quantity"
              type="number"
              min="0.001"
              step="0.001"
              required
            />
          </label>
        </div>
        <div className="fields two">
          <JalaliDatePicker
            label="تاریخ حواله"
            name="movementDate"
            defaultValue={toJalaliString(new Date())}
          />
          <label>
            توضیحات
            <textarea
              name="notes"
              placeholder="مثلاً تحویل قطعه تزریق‌شده به کلین‌روم"
            />
          </label>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="form-actions">
          <button className="primary" disabled={saving}>
            {saving ? "در حال ثبت…" : "ثبت حواله"}
          </button>
        </div>
      </form>
      <article className="panel table-panel quality-release-table">
        <div className="panel-head">
          <div>
            <h3>بچ‌های خروجی تولید در انتظار QC</h3>
            <p>
              تعیین نتیجه فقط در منوی «کنترل کیفیت تخصصی» انجام می‌شود؛ اینجا
              انبار مقصد فقط بچ تأییدشده را دریافت می‌کند.
            </p>
          </div>
          <span className="badge amber">
            {formatNumber(
              releases.filter((release) => release.status !== "received")
                .length,
            )}{" "}
            باز
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>بچ</th>
                <th>مبدأ / مقصد</th>
                <th>کالا و Lot</th>
                <th>تعداد</th>
                <th>وضعیت</th>
                <th>توضیح QC</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {releases.length ? (
                releases.map((release) => {
                  const canReceiveRelease =
                    isManager || release.targetKeeperUserId === currentUser.id;
                  return (
                    <tr key={release.id}>
                      <td>
                        <b>{release.releaseNo}</b>
                        <small className="table-subline">
                          {normalizeJalaliDate(release.createdAt)}
                        </small>
                      </td>
                      <td>
                        {release.sourceType === "injection"
                          ? "تزریق"
                          : release.sourceType === "packaging"
                            ? "بسته‌بندی"
                            : "مونتاژ"}{" "}
                        → {release.targetWarehouseName}
                      </td>
                      <td>
                        <b>{release.itemName}</b>
                        <small className="table-subline">
                          Lot: {release.lotNumber || "—"}
                        </small>
                      </td>
                      <td>
                        {formatNumber(release.quantity)} {release.unit}
                      </td>
                      <td>
                        <span
                          className={`status ${release.status === "received" ? "done" : release.status === "qc_rejected" ? "pending" : "active"}`}
                        >
                          {release.status === "pending_qc"
                            ? "در انتظار QC تخصصی"
                            : release.status === "qc_approved"
                              ? "تأیید QC؛ آماده دریافت"
                              : release.status === "qc_rejected"
                                ? "رد QC"
                                : "وارد انبار شد"}
                        </span>
                      </td>
                      <td>
                        {release.qcComment ||
                          (release.status === "pending_qc"
                            ? "از فرم تخصصی ثبت شود"
                            : "—")}
                      </td>
                      <td>
                        <div className="row-actions">
                          {release.status === "pending_qc" && (
                            <span className="muted">منتظر چک‌لیست QC</span>
                          )}
                          {release.status === "qc_approved" &&
                            canReceiveRelease && (
                              <button
                                type="button"
                                className="row-edit"
                                onClick={() => void receiveRelease(release)}
                              >
                                ثبت ورود انبار
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    هنوز خروجی تولیدی برای کنترل و تحویل ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <article className="panel table-panel transfer-table">
        <div className="panel-head">
          <div>
            <h3>کارپوشه حواله‌های انبار</h3>
            <p>
              پس از ارسال مبدا، حواله‌های حساس باید توسط QC تأیید شوند و سپس
              مسئول مقصد دریافت را ثبت کند.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(transfers.length)} حواله
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>حواله</th>
                <th>مسیر</th>
                <th>کالا / Lot</th>
                <th>مقدار</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت / QC</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {transfers.length ? (
                transfers.map((transfer) => {
                  const source = warehouses.find(
                    (warehouse) => warehouse.id === transfer.sourceWarehouseId,
                  );
                  const target = warehouses.find(
                    (warehouse) => warehouse.id === transfer.targetWarehouseId,
                  );
                  const canDispatch =
                    isManager || source?.keeperUserId === currentUser.id;
                  const canReceive =
                    (isManager || target?.keeperUserId === currentUser.id) &&
                    ["approved", "not_required"].includes(transfer.qcStatus);
                  return (
                    <tr key={transfer.id}>
                      <td>
                        <b>{transfer.transferNo}</b>
                        <small className="table-subline">
                          {normalizeJalaliDate(transfer.requestedAt)}
                        </small>
                      </td>
                      <td>
                        {transfer.sourceWarehouseName} →{" "}
                        {transfer.targetWarehouseName}
                      </td>
                      <td>
                        <b>{transfer.itemName}</b>
                        <small className="table-subline">
                          Lot: {transfer.lotNumber || "—"}
                        </small>
                      </td>
                      <td>
                        {formatNumber(transfer.quantity)} {transfer.unit}
                      </td>
                      <td>{transfer.requestedByName}</td>
                      <td>
                        <span
                          className={`status ${transfer.status === "received" ? "done" : "active"}`}
                        >
                          {statusLabel[transfer.status]}
                        </span>
                        {transfer.qcStatus !== "not_required" && (
                          <small className="table-subline">
                            QC:{" "}
                            {transfer.qcStatus === "pending"
                              ? "در انتظار"
                              : transfer.qcStatus === "approved"
                                ? `تأیید ${transfer.qcByName}`
                                : `رد ${transfer.qcByName}`}
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          {transfer.status === "requested" && canDispatch && (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void act(transfer, "dispatch")}
                            >
                              ارسال از مبدا
                            </button>
                          )}
                          {transfer.status === "dispatched" &&
                            transfer.qcStatus === "pending" &&
                            isQc && (
                              <>
                                <textarea
                                  className="approval-comment compact-comment"
                                  value={
                                    qcComments[`transfer-${transfer.id}`] || ""
                                  }
                                  onChange={(event) =>
                                    setQcComments((comments) => ({
                                      ...comments,
                                      [`transfer-${transfer.id}`]:
                                        event.target.value,
                                    }))
                                  }
                                  placeholder="توضیح QC…"
                                />
                                <button
                                  type="button"
                                  className="row-edit"
                                  onClick={() =>
                                    void act(transfer, "qc-approve")
                                  }
                                >
                                  تأیید QC
                                </button>
                                <button
                                  type="button"
                                  className="row-delete"
                                  onClick={() =>
                                    void act(transfer, "qc-reject")
                                  }
                                >
                                  رد QC
                                </button>
                              </>
                            )}
                          {transfer.status === "dispatched" && canReceive && (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void act(transfer, "receive")}
                            >
                              تأیید دریافت
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    هنوز حواله انتقالی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}

function PurchaseView({
  currentUser,
  warehouses,
  requests: allRequests,
  history,
  onChanged,
  initialShowForm = false,
}: {
  currentUser: FactoryUser;
  warehouses: Warehouse[];
  requests: PurchaseRequest[];
  history: PurchaseHistory[];
  onChanged: () => Promise<void>;
  initialShowForm?: boolean;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const { active: activeDefinitions } = useMasterDefinitions();
  const purchaseUnits = activeDefinitions("unit").map((row) => row.name);
  type PurchaseItem = {
    itemName: string;
    quantity: string;
    unit: string;
    description: string;
    warehouseId: string;
    supplierName: string;
    attachmentUrl: string;
    attachmentName?: string;
    attachmentType?: string;
    attachmentData?: string;
  };
  const emptyItem: PurchaseItem = {
    itemName: "",
    quantity: "",
    unit: "عدد",
    description: "",
    warehouseId: "",
    supplierName: "",
    attachmentUrl: "",
    attachmentName: "",
    attachmentType: "",
    attachmentData: "",
  };
  const [showForm, setShowForm] = useState(initialShowForm);
  const [rows, setRows] = useState<PurchaseItem[]>([{ ...emptyItem }]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [smsTesting, setSmsTesting] = useState(false);
  const [editingRequest, setEditingRequest] = useState<PurchaseRequest | null>(
    null,
  );
  const [editRows, setEditRows] = useState<PurchaseItem[]>([{ ...emptyItem }]);
  const [reviewComments, setReviewComments] = useState<Record<string, string>>(
    {},
  );
  const [detailRequest, setDetailRequest] = useState<PurchaseRequest | null>(
    null,
  );
  useEffect(() => {
    if (initialShowForm) setShowForm(true);
  }, [initialShowForm]);
  const canApprovePurchase = userCan(currentUser, "purchase", "approve");
  const canEditPurchase = userCan(currentUser, "purchase", "edit");
  const isManager = canApprovePurchase || canEditPurchase;
  const isRequester = userCan(currentUser, "purchase", "record");
  const isBuyer =
    currentUser.id === "usr-saghian" || currentUser.username === "saghian";
  const isWarehouseReceiver =
    currentUser.id === "usr-ghavamzadeh" ||
    currentUser.username === "ghavamzadeh";
  const activeRequests = isBuyer
    ? allRequests.filter((request) => request.status === "approved")
    : isWarehouseReceiver
      ? allRequests.filter((request) => request.status === "purchased")
      : isManager
        ? allRequests.filter(
            (request) =>
              request.status === "pending" || request.status === "approved",
          )
        : allRequests.filter(
            (request) =>
              request.status === "pending" || request.status === "approved",
          );
  const archivedRequests = isBuyer
    ? allRequests.filter(
        (request) =>
          request.status === "purchased" || request.status === "received",
      )
    : isWarehouseReceiver
      ? allRequests.filter((request) => request.status === "received")
      : allRequests.filter(
          (request) =>
            request.status === "purchased" ||
            request.status === "received" ||
            request.status === "rejected",
        );
  const requests = activeRequests;
  const labels: Record<PurchaseRequest["status"], string> = {
    pending: "در انتظار تأیید",
    approved: "تأییدشده",
    rejected: "ردشده",
    purchased: "خرید انجام شد",
    received: "تحویل انبار",
  };
  const currentActionGuide = isBuyer
    ? "درخواست‌های تأییدشده را بررسی و فقط پس از انجام خرید، «ثبت خرید» را بزنید."
    : isWarehouseReceiver
      ? "فقط خریدهای ثبت‌شده را می‌بینید؛ هنگام تحویل، Lot هر قلم را ثبت کنید."
      : isManager
        ? "درخواست‌های در انتظار را تأیید یا رد کنید؛ پس از تأیید، مسئول خرید ادامه می‌دهد."
        : isRequester
          ? "درخواست جدید ثبت کنید و وضعیت آن را تا تحویل انبار پیگیری کنید."
          : "در این بخش فقط درخواست‌های مجاز برای نقش شما نمایش داده می‌شود.";
  const openNewRequest = () => {
    setError("");
    setMessage("");
    setShowForm(true);
    requestAnimationFrame(() =>
      document
        .getElementById("purchase-new-request")
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const uploadLineAttachment = async (
    file: File | undefined,
    index: number,
    update: (fn: (all: PurchaseItem[]) => PurchaseItem[]) => void,
  ) => {
    if (!file) return;
    try {
      const attachment = await uploadPrivateAttachment(file, "purchase");
      update((all) =>
        all.map((item, rowIndex) =>
          rowIndex === index
            ? {
                ...item,
                attachmentUrl: "",
                attachmentName: attachment.name,
                attachmentType: attachment.type,
                attachmentData: attachment.data,
              }
            : item,
        ),
      );
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "بارگذاری پیوست انجام نشد.",
      );
    }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const items = rows.filter(
      (row) => row.itemName && Number(row.quantity) > 0,
    );
    try {
      const response = await fetch("/api/purchase-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          priority: form.get("priority"),
          notes: form.get("notes"),
          items,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        relayRequest?: SmsRelayRequest | null;
      };
      if (!response.ok) throw new Error(data.error || "ثبت درخواست انجام نشد.");
      await deliverSignedSmsRelay(data.relayRequest);
      setShowForm(false);
      setRows([{ ...emptyItem }]);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت درخواست انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const changeStatus = async (
    request: PurchaseRequest,
    action: "approve" | "reject" | "mark-purchased" | "mark-received",
  ) => {
    setError("");
    const payload: {
      action: string;
      id: string;
      lots?: Record<string, string>;
      approvalComment?: string;
    } = { action, id: request.id };
    if (action === "approve" || action === "reject")
      payload.approvalComment = reviewComments[request.id]?.trim() || "";
    if (action === "mark-received") {
      let receivedItems: { itemName: string }[] = [];
      try {
        receivedItems = JSON.parse(request.items);
      } catch {
        // Invalid legacy item payloads are handled as an empty list.
      }
      const values = await openDialog({
        title: "ثبت تحویل خرید به انبار",
        description: `برای هر قلم درخواست ${request.requestNo} شماره Lot یا پارت دریافتی را ثبت کنید.`,
        confirmLabel: "ثبت تحویل",
        fields: receivedItems.map((item, index) => ({
          name: `lot_${index}`,
          label: `Lot / پارت «${item.itemName}»`,
          required: true,
        })),
      });
      if (!values) return;
      const lots: Record<string, string> = {};
      for (const [index, item] of receivedItems.entries()) {
        const lot = values[`lot_${index}`]?.trim();
        if (!lot) {
          setError(`Lot «${item.itemName}» الزامی است.`);
          return;
        }
        lots[String(index)] = lot;
      }
      payload.lots = lots;
    }
    const response = await fetch("/api/purchase-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json()) as {
      error?: string;
      relayRequest?: SmsRelayRequest | null;
    };
    if (!response.ok) {
      setError(data.error || "عملیات انجام نشد.");
      return;
    }
    await deliverSignedSmsRelay(data.relayRequest);
    setReviewComments((comments) => ({ ...comments, [request.id]: "" }));
    await onChanged();
  };
  const startEdit = (request: PurchaseRequest) => {
    let parsed: PurchaseItem[] = [];
    try {
      parsed = JSON.parse(request.items);
    } catch {
      // Invalid legacy item payloads are handled as an empty list.
    }
    const normalized = parsed.map((row) => ({
      ...emptyItem,
      ...row,
      warehouseId: row.warehouseId || request.warehouseId,
      supplierName: row.supplierName || request.supplierName,
      attachmentUrl: row.attachmentUrl || request.attachmentUrl,
    }));
    setEditingRequest(request);
    setEditRows(normalized.length ? normalized : [{ ...emptyItem }]);
    setError("");
  };
  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingRequest) return;
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const items = editRows.filter(
      (row) => row.itemName && Number(row.quantity) > 0,
    );
    try {
      const response = await fetch("/api/purchase-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit-request",
          id: editingRequest.id,
          priority: form.get("priority"),
          notes: form.get("notes"),
          editComment: form.get("editComment"),
          items,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ویرایش درخواست انجام نشد.");
      setEditingRequest(null);
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ویرایش درخواست انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  // Kept only for compatibility with the older, unreachable form markup below;
  // the public interface no longer exposes SMS test controls.
  const testPurchaseSms = async (recipient: "manager" | "buyer") => {
    setSmsTesting(true);
    setError("");
    setMessage("");
    try {
      const action = recipient === "manager" ? "test-manager-sms" : "test-buyer-sms";
      const response = await fetch("/api/purchase-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json()) as {
        sent?: boolean;
        relayRequest?: unknown;
        provider?: string;
        reason?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || data.reason || "آزمون پیامک انجام نشد.");
      setMessage(
        data.sent
          ? `آزمون پیامک ${recipient === "manager" ? "زمانی" : "سقاییان"} با موفقیت به سرویس ارسال تحویل شد${data.provider ? ` (${data.provider})` : ""}.`
          : data.relayRequest
            ? `آزمون پیامک ${recipient === "manager" ? "زمانی" : "سقاییان"} در صف ارسال قرار گرفت.`
            : data.reason || "سرویس پیامک ارسال را تأیید نکرد.",
      );
    } catch (smsError) {
      setError(smsError instanceof Error ? smsError.message : "آزمون پیامک انجام نشد.");
    } finally {
      setSmsTesting(false);
    }
  };
  const historyLabels: Record<string, string> = {
    create: "ثبت درخواست",
    edit: "ویرایش درخواست",
    approve: "تأیید درخواست",
    reject: "رد درخواست",
    sms_manager: "اطلاع به مدیر",
    sms_buyer: "اطلاع به مسئول خرید",
    "mark-purchased": "ثبت انجام خرید",
    "mark-received": "تحویل به انبار",
  };
  const readableHistory = (entry: PurchaseHistory) =>
    historyLabels[entry.action] || "ثبت گردش";
  const historyDetail = (entry: PurchaseHistory) =>
    entry.action === "edit" && entry.comment ? entry.comment : "—";
  // Older requests can predate purchase_request_history. Preserve their
  // already-recorded lifecycle fields in the visible timeline so the archive
  // remains useful after an upgrade.
  const displayedHistory = history.length
    ? history
    : allRequests.flatMap((request) => {
        const entries: PurchaseHistory[] = [
          {
            id: `legacy-${request.id}-create`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: "create",
            comment: "ثبت درخواست خرید",
            beforeData: "{}",
            afterData: "{}",
            createdByName: request.requestedByName,
            createdAt: request.createdAt,
          },
        ];
        if (request.approvedAt) {
          entries.push({
            id: `legacy-${request.id}-approve`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: request.status === "rejected" ? "reject" : "approve",
            comment: request.approvalComment || "",
            beforeData: "{}",
            afterData: "{}",
            createdByName: request.approvedByName || "مدیر تولید",
            createdAt: request.approvedAt,
          });
        }
        if (request.purchasedAt) {
          entries.push({
            id: `legacy-${request.id}-purchased`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: "mark-purchased",
            comment: "ثبت انجام خرید",
            beforeData: "{}",
            afterData: "{}",
            createdByName: request.buyerName || "مسئول خرید",
            createdAt: request.purchasedAt,
          });
        }
        if (request.receivedAt) {
          entries.push({
            id: `legacy-${request.id}-received`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: "mark-received",
            comment: "تحویل به انبار",
            beforeData: "{}",
            afterData: "{}",
            createdByName: "انباردار",
            createdAt: request.receivedAt,
          });
        }
        return entries;
      });
  const historyPanel = (
    <>
      <article className="panel table-panel archive-panel purchase-archive">
        <div className="panel-head">
          <div>
            <h3>
              {isBuyer
                ? "آرشیو خریدهای سقاییان"
                : isWarehouseReceiver
                  ? "آرشیو تحویل‌های قوام‌زاده"
                  : "آرشیو درخواست‌های خرید"}
            </h3>
            <p>
              {isBuyer
                ? "درخواست‌ها بلافاصله پس از ثبت خرید به این بخش منتقل می‌شوند."
                : isWarehouseReceiver
                  ? "درخواست‌ها بلافاصله پس از ثبت تحویل انبار به این بخش منتقل می‌شوند."
                  : "درخواست‌های تحویل‌شده یا ردشده از کارپوشه فعال جدا نگهداری می‌شوند."}
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(archivedRequests.length)} مورد
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>شماره</th>
                <th>اقلام</th>
                <th>درخواست‌کننده</th>
                <th>وضعیت نهایی</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {archivedRequests.length ? (
                archivedRequests.map((request) => (
                  <tr key={request.id}>
                    <td>
                      <b>{request.requestNo}</b>
                      <small className="table-subline">
                        {normalizeJalaliDate(request.createdAt)}
                      </small>
                    </td>
                    <td>{request.subject}</td>
                    <td>{request.requestedByName}</td>
                    <td>
                      <span className="status done">
                        {labels[request.status]}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary small-action"
                        onClick={() => setDetailRequest(request)}
                      >
                        مشاهده جزئیات
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    هنوز موردی به این آرشیو منتقل نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <article className="panel table-panel purchase-history">
        <div className="panel-head">
          <div>
            <h3>تاریخچه غیرقابل حذف خرید</h3>
            <p>
              روال درخواست به‌صورت روشن ثبت می‌شود: ثبت درخواست، تأیید مدیر،
              اطلاع مسئول خرید، ثبت خرید و تحویل انبار.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(history.length)} رویداد
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>زمان</th>
                <th>درخواست</th>
                <th>مرحله</th>
                <th>توضیح</th>
                <th>کاربر</th>
              </tr>
            </thead>
            <tbody>
              {displayedHistory.length ? (
                [...displayedHistory]
                  .sort(
                    (left, right) =>
                      left.createdAt.localeCompare(right.createdAt) ||
                      left.id.localeCompare(right.id),
                  )
                  .map((entry) => {
                    const request = allRequests.find(
                      (item) => item.id === entry.purchaseRequestId,
                    );
                    return (
                      <tr key={entry.id}>
                        <td>{formatJalaliDateTime(entry.createdAt)}</td>
                        <td>
                          {request ? (
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => setDetailRequest(request)}
                            >
                              {entry.requestNo}
                            </button>
                          ) : (
                            <b>{entry.requestNo}</b>
                          )}
                        </td>
                        <td>{readableHistory(entry)}</td>
                        <td>{historyDetail(entry)}</td>
                        <td>{entry.createdByName}</td>
                      </tr>
                    );
                  })
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    تاریخچه درخواست‌های جدید از این نسخه ثبت می‌شود.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </>
  );
  const purchaseLineEditor = (
    row: PurchaseItem,
    index: number,
    update: (fn: (all: PurchaseItem[]) => PurchaseItem[]) => void,
    allRows: PurchaseItem[],
  ) => (
    <div className="purchase-item-row purchase-item-row-expanded" key={index}>
      <input
        className="purchase-item-name"
        value={row.itemName}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, itemName: e.target.value } : item,
            ),
          )
        }
        placeholder="نام کالا"
        required
      />
      <input
        value={row.quantity}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, quantity: e.target.value } : item,
            ),
          )
        }
        type="number"
        min="0.001"
        step="0.001"
        placeholder="مقدار"
        required
      />
      <select
        value={row.unit}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, unit: e.target.value } : item,
            ),
          )
        }
      >
        {(purchaseUnits.length ? purchaseUnits : ["عدد"]).map((unit) => (
          <option key={unit}>{unit}</option>
        ))}
      </select>
      <select
        value={row.warehouseId}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, warehouseId: e.target.value } : item,
            ),
          )
        }
        required
      >
        <option value="">انبار مقصد</option>
        {warehouses
          .filter((warehouse) => warehouse.isActive)
          .map((warehouse) => (
            <option key={warehouse.id} value={warehouse.id}>
              {warehouse.name}
            </option>
          ))}
      </select>
      <input
        value={row.supplierName}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, supplierName: e.target.value } : item,
            ),
          )
        }
        placeholder="تأمین‌کننده"
      />
      <label className="purchase-file-field">
        {row.attachmentData
          ? `📎 ${row.attachmentName || "پیوست انتخاب شده"}`
          : "📎 بارگذاری فایل"}
        <input
          type="file"
          onChange={(event) =>
            void uploadLineAttachment(event.target.files?.[0], index, update)
          }
        />
      </label>
      <input
        value={row.description}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, description: e.target.value } : item,
            ),
          )
        }
        placeholder="توضیحات کالا"
      />
      {allRows.length > 1 && (
        <button
          type="button"
          className="row-delete"
          onClick={() => update((all) => all.filter((_, i) => i !== index))}
        >
          ×
        </button>
      )}
    </div>
  );
  const detailLines = detailRequest
    ? (() => {
        try {
          return JSON.parse(detailRequest.items) as PurchaseItem[];
        } catch {
          return [];
        }
      })()
    : [];
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">درخواست، تأیید، خرید و رسید انبار</p>
          <h1>خرید و تدارکات</h1>
          <p className="muted">
            مشخصات هر کالا مستقل ثبت می‌شود؛ موضوع مشترک حذف شده است.
          </p>
        </div>
        <div className="row-actions">
          {canApprovePurchase && (
            <>
              <button
                type="button"
                className="secondary"
                disabled={smsTesting}
                onClick={() => void testPurchaseSms("manager")}
              >
                {smsTesting ? "در حال ارسال…" : "تست پیامک زمانی"}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={smsTesting}
                onClick={() => void testPurchaseSms("buyer")}
              >
                {smsTesting ? "در حال ارسال…" : "تست پیامک سقاییان"}
              </button>
            </>
          )}
          {isRequester && (
            <button type="button" className="primary" onClick={openNewRequest}>
              ＋ درخواست خرید جدید
            </button>
          )}
        </div>
      </div>
      <div className="role-action-guide" role="status">
        <span>راهنمای اقدام شما</span>
        <b>{currentActionGuide}</b>
      </div>
      <OperationFeedback error={error} message={message} />
      {showForm && (
        <form
          id="purchase-new-request"
          className={`panel purchase-form${showForm ? " purchase-form-open" : ""}`}
          onSubmit={submit}
        >
          <div className="panel-head">
            <div>
              <h3>درخواست خرید جدید</h3>
              <p>
                برای هر ردیف، مقصد، تأمین‌کننده و لینک پیوست را جدا وارد کنید.
              </p>
            </div>
            <span className="badge blue">
              ثبت‌کننده: {currentUser.displayName}
            </span>
          </div>
          <label>
            فوریت
            <select name="priority" defaultValue="normal">
              <option value="normal">عادی</option>
              <option value="high">بالا</option>
              <option value="urgent">فوری</option>
            </select>
          </label>
          <div className="purchase-items">
            <b>اقلام درخواست</b>
            {rows.map((row, index) =>
              purchaseLineEditor(row, index, setRows, rows),
            )}
            <button
              type="button"
              className="add-row"
              onClick={() => setRows((all) => [...all, { ...emptyItem }])}
            >
              ＋ افزودن قلم
            </button>
          </div>
          <label className="full-field note-field">
            توضیحات کلی درخواست
            <textarea name="notes" />
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setShowForm(false)}
            >
              انصراف
            </button>
            <button className="primary" disabled={saving}>
              {saving ? "در حال ثبت…" : "ارسال برای تأیید"}
            </button>
          </div>
        </form>
      )}
      {editingRequest && (
        <form
          className="panel purchase-form purchase-edit-form"
          onSubmit={saveEdit}
        >
          <div className="panel-head">
            <div>
              <h3>ویرایش درخواست {editingRequest.requestNo}</h3>
              <p>ویرایش ردیف‌ها با سابقه ثبت می‌شود.</p>
            </div>
          </div>
          <label>
            فوریت
            <select name="priority" defaultValue={editingRequest.priority}>
              <option value="normal">عادی</option>
              <option value="high">بالا</option>
              <option value="urgent">فوری</option>
            </select>
          </label>
          <div className="purchase-items">
            <b>اقلام درخواست</b>
            {editRows.map((row, index) =>
              purchaseLineEditor(row, index, setEditRows, editRows),
            )}
            <button
              type="button"
              className="add-row"
              onClick={() => setEditRows((all) => [...all, { ...emptyItem }])}
            >
              ＋ افزودن قلم
            </button>
          </div>
          <div className="fields two">
            <label>
              توضیحات درخواست
              <textarea name="notes" defaultValue={editingRequest.notes} />
            </label>
            <label>
              علت ویرایش
              <textarea name="editComment" required />
            </label>
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setEditingRequest(null)}
            >
              انصراف
            </button>
            <button className="primary" disabled={saving}>
              {saving ? "در حال ذخیره…" : "ذخیره تغییرات"}
            </button>
          </div>
        </form>
      )}
      {detailRequest && (
        <article className="panel purchase-detail">
          <div className="panel-head">
            <div>
              <h3>جزئیات {detailRequest.requestNo}</h3>
              <p>ثبت: {formatJalaliDateTime(detailRequest.createdAt)}</p>
            </div>
            <div className="row-actions no-print">
              <button type="button" className="primary" onClick={() => window.print()}>
                چاپ درخواست خرید
              </button>
              <button type="button" className="secondary" onClick={() => setDetailRequest(null)}>
                بستن
              </button>
            </div>
          </div>
          <div className="report-kpis">
            <article><span>درخواست‌کننده</span><strong>{detailRequest.requestedByName}</strong></article>
            <article><span>وضعیت</span><strong>{labels[detailRequest.status]}</strong></article>
            <article><span>تأییدکننده</span><strong>{detailRequest.approvedByName || "—"}</strong></article>
            <article><span>مسئول خرید</span><strong>{detailRequest.buyerName || "—"}</strong></article>
          </div>
          {detailRequest.notes && <p className="purchase-print-notes"><b>توضیحات درخواست:</b> {detailRequest.notes}</p>}
          <div className="responsive-table purchase-screen-table">
            <table>
              <thead>
                <tr>
                  <th>کالا</th>
                  <th>مقدار</th>
                  <th>واحد</th>
                  <th>انبار مقصد</th>
                  <th>تأمین‌کننده</th>
                  <th>پیوست</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {detailLines.map((line, index) => (
                  <tr key={index}>
                    <td>{line.itemName}</td>
                    <td>{formatNumber(Number(line.quantity))}</td>
                    <td>{line.unit}</td>
                    <td>
                      {warehouses.find(
                        (warehouse) => warehouse.id === line.warehouseId,
                      )?.name || "—"}
                    </td>
                    <td>{line.supplierName || "—"}</td>
                    <td>
                      {line.attachmentData ? (
                        <span>📎 {line.attachmentName || "پیوست ذخیره‌شده"}</span>
                      ) : line.attachmentUrl ? (
                        <a
                          href={line.attachmentUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          مشاهده
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{line.description || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="purchase-print-table" aria-hidden="true">
            <table>
              <colgroup>
                <col className="purchase-print-item-column" />
                <col className="purchase-print-quantity-column" />
                <col className="purchase-print-description-column" />
              </colgroup>
              <thead>
                <tr>
                  <th>کالا</th>
                  <th>مقدار / تعداد</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {detailLines.map((line, index) => {
                  const warehouseName = warehouses.find(
                    (warehouse) => warehouse.id === line.warehouseId,
                  )?.name;
                  const attachmentName = line.attachmentData
                    ? line.attachmentName || "پیوست ذخیره‌شده"
                    : line.attachmentUrl
                      ? "پیوست اینترنتی"
                      : "";
                  return (
                    <tr key={`print-${index}`}>
                      <td><b>{line.itemName}</b></td>
                      <td>
                        <b>{formatNumber(Number(line.quantity))}</b>
                        <small>{line.unit}</small>
                      </td>
                      <td>
                        <div className="purchase-print-description">
                          {line.description && <span>{line.description}</span>}
                          {warehouseName && <span><b>انبار مقصد:</b> {warehouseName}</span>}
                          {line.supplierName && <span><b>تأمین‌کننده:</b> {line.supplierName}</span>}
                          {attachmentName && <span><b>پیوست:</b> {attachmentName}</span>}
                          {!line.description && !warehouseName && !line.supplierName && !attachmentName && <span>—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="purchase-history-list">
            <h4>تاریخچه کامل درخواست</h4>
            {displayedHistory
              .filter((entry) => entry.purchaseRequestId === detailRequest.id)
              .map((entry) => (
                <div key={entry.id}>
                  <b>{entry.createdByName}</b>
                  <span>{readableHistory(entry)}</span>
                  <time>{formatJalaliDateTime(entry.createdAt)}</time>
                </div>
              ))}
          </div>
        </article>
      )}
      <article className="panel table-panel purchase-table">
        <div className="panel-head">
          <div>
            <h3>کارپوشه درخواست‌های خرید</h3>
            <p>برای دیدن هر قلم و وضعیت آن، جزئیات را باز کنید.</p>
          </div>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>شماره</th>
                <th>اقلام</th>
                <th>درخواست‌کننده</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.id}>
                  <td>
                    {request.requestNo}
                    <small className="table-subline">
                      {normalizeJalaliDate(request.createdAt)}
                    </small>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setDetailRequest(request)}
                    >
                      {request.subject}
                    </button>
                  </td>
                  <td>{request.requestedByName}</td>
                  <td>{labels[request.status]}</td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="secondary small-action"
                        onClick={() => setDetailRequest(request)}
                      >
                        جزئیات
                      </button>
                      {(canApprovePurchase || canEditPurchase) && request.status === "pending" && (
                        <>
                          {canEditPurchase && <button
                            type="button"
                            className="secondary small-action"
                            onClick={() => startEdit(request)}
                          >
                            ویرایش
                          </button>}
                          {canApprovePurchase && <button
                            type="button"
                            className="row-edit"
                            onClick={() =>
                              void changeStatus(request, "approve")
                            }
                          >
                            تأیید
                          </button>}
                          {canApprovePurchase && <button
                            type="button"
                            className="row-delete"
                            onClick={() => void changeStatus(request, "reject")}
                          >
                            رد
                          </button>}
                        </>
                      )}
                      {isBuyer && request.status === "approved" && (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() =>
                            void changeStatus(request, "mark-purchased")
                          }
                        >
                          ثبت خرید
                        </button>
                      )}
                      {isWarehouseReceiver &&
                        request.status === "purchased" && (
                          <button
                            type="button"
                            className="row-edit"
                            onClick={() =>
                              void changeStatus(request, "mark-received")
                            }
                          >
                            تحویل انبار
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      {historyPanel}
    </section>
  );
  const lineEditor = (
    row: PurchaseItem,
    index: number,
    update: (fn: (all: PurchaseItem[]) => PurchaseItem[]) => void,
    allRows: PurchaseItem[],
  ) => (
    <div className="purchase-item-row purchase-item-row-expanded" key={index}>
      <input
        value={row.itemName}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, itemName: e.target.value } : item,
            ),
          )
        }
        placeholder="نام کالا"
        required
      />
      <input
        value={row.quantity}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, quantity: e.target.value } : item,
            ),
          )
        }
        type="number"
        min="0.001"
        step="0.001"
        placeholder="تعداد"
        required
      />
      <select
        value={row.unit}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, unit: e.target.value } : item,
            ),
          )
        }
      >
        {purchaseUnits.map((unit) => (
          <option key={unit}>{unit}</option>
        ))}
      </select>
      <select
        value={row.warehouseId}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, warehouseId: e.target.value } : item,
            ),
          )
        }
        required
      >
        <option value="">انبار مقصد</option>
        {warehouses
          .filter((warehouse) => warehouse.isActive)
          .map((warehouse) => (
            <option key={warehouse.id} value={warehouse.id}>
              {warehouse.name}
            </option>
          ))}
      </select>
      <input
        value={row.supplierName}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, supplierName: e.target.value } : item,
            ),
          )
        }
        placeholder="تأمین‌کننده"
      />
      <input
        value={row.attachmentUrl}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, attachmentUrl: e.target.value } : item,
            ),
          )
        }
        type="url"
        placeholder="لینک تصویر / پیوست"
      />
      <input
        value={row.description}
        onChange={(e) =>
          update((all) =>
            all.map((item, i) =>
              i === index ? { ...item, description: e.target.value } : item,
            ),
          )
        }
        placeholder="توضیحات کالا"
      />
      {allRows.length > 1 && (
        <button
          type="button"
          className="row-delete"
          onClick={() => update((all) => all.filter((_, i) => i !== index))}
        >
          ×
        </button>
      )}
    </div>
  );
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">درخواست، تأیید، خرید و رسید انبار</p>
          <h1>خرید و تدارکات</h1>
          <p className="muted">
            هر قلم درخواست، انبار مقصد، تأمین‌کننده و پیوست مستقل خود را دارد.
          </p>
        </div>
        <div className="row-actions">
          {canApprovePurchase && (
            <>
              <button
                type="button"
                className="secondary"
                disabled={smsTesting}
                onClick={() => void testPurchaseSms("manager")}
              >
                {smsTesting ? "در حال ارسال…" : "تست پیامک زمانی"}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={smsTesting}
                onClick={() => void testPurchaseSms("buyer")}
              >
                {smsTesting ? "در حال ارسال…" : "تست پیامک سقاییان"}
              </button>
            </>
          )}
          {isRequester && (
            <button type="button" className="primary" onClick={openNewRequest}>
              ＋ درخواست خرید جدید
            </button>
          )}
        </div>
      </div>
      {(error || message) && (
        <div className={error ? "form-error" : "notice"}>
          {error || message}
        </div>
      )}
      {showForm && (
        <form
          id="purchase-new-request"
          className={`panel purchase-form${showForm ? " purchase-form-open" : ""}`}
          onSubmit={submit}
        >
          <div className="panel-head">
            <div>
              <h3>درخواست خرید جدید</h3>
              <p>
                موضوع مشترک حذف شده است؛ مشخصات هر قلم را در همان ردیف وارد
                کنید.
              </p>
            </div>
            <span className="badge blue">
              ثبت‌کننده: {currentUser.displayName}
            </span>
          </div>
          <div className="fields three">
            <label>
              فوریت
              <select name="priority" defaultValue="normal">
                <option value="normal">عادی</option>
                <option value="high">بالا</option>
                <option value="urgent">فوری</option>
              </select>
            </label>
          </div>
          <div className="purchase-items">
            <b>اقلام درخواست</b>
            <p className="form-hint">
              کالا، مقدار، واحد، انبار مقصد، تأمین‌کننده، لینک تصویر/پیوست و
              توضیح برای هر ردیف مستقل است.
            </p>
            {rows.map((row, index) => lineEditor(row, index, setRows, rows))}
            <button
              type="button"
              className="add-row"
              onClick={() => setRows((all) => [...all, { ...emptyItem }])}
            >
              ＋ افزودن قلم
            </button>
          </div>
          <label className="full-field note-field">
            توضیحات کلی درخواست
            <textarea name="notes" placeholder="علت خرید یا توضیح عمومی…" />
          </label>
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setShowForm(false)}
            >
              انصراف
            </button>
            <button className="primary" disabled={saving}>
              {saving ? "در حال ثبت…" : "ارسال برای تأیید"}
            </button>
          </div>
        </form>
      )}
      {historyPanel}
      {editingRequest && (
        <form
          className="panel purchase-form purchase-edit-form"
          onSubmit={saveEdit}
        >
          <div className="panel-head">
            <div>
              <h3>ویرایش درخواست {editingRequest.requestNo}</h3>
              <p>
                ویرایش فقط تا پیش از تأیید مدیر امکان‌پذیر است و در تاریخچه باقی
                می‌ماند.
              </p>
            </div>
            <span className="badge amber">در انتظار تأیید</span>
          </div>
          <div className="fields three">
            <label>
              موضوع درخواست
              <input
                name="subject"
                defaultValue={editingRequest.subject}
                required
              />
            </label>
            <label>
              انبار مقصد
              <select
                name="warehouseId"
                defaultValue={editingRequest.warehouseId}
                required
              >
                {warehouses
                  .filter((w) => w.isActive)
                  .map((w) => (
                    <option value={w.id} key={w.id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              فوریت
              <select name="priority" defaultValue={editingRequest.priority}>
                <option value="normal">عادی</option>
                <option value="high">بالا</option>
                <option value="urgent">فوری</option>
              </select>
            </label>
          </div>
          <label className="full-field">
            تأمین‌کننده پیشنهادی
            <input
              name="supplierName"
              defaultValue={editingRequest.supplierName}
            />
          </label>
          <div className="purchase-items">
            <b>اقلام درخواست</b>
            {editRows.map((row, index) => (
              <div className="purchase-item-row" key={index}>
                <input
                  value={row.itemName}
                  onChange={(e) =>
                    setEditRows((all) =>
                      all.map((item, i) =>
                        i === index
                          ? { ...item, itemName: e.target.value }
                          : item,
                      ),
                    )
                  }
                  placeholder="نام کالا"
                  required
                />
                <input
                  value={row.quantity}
                  onChange={(e) =>
                    setEditRows((all) =>
                      all.map((item, i) =>
                        i === index
                          ? { ...item, quantity: e.target.value }
                          : item,
                      ),
                    )
                  }
                  type="number"
                  min="0.001"
                  step="0.001"
                  placeholder="تعداد"
                  required
                />
                <select
                  value={row.unit}
                  onChange={(e) =>
                    setEditRows((all) =>
                      all.map((item, i) =>
                        i === index ? { ...item, unit: e.target.value } : item,
                      ),
                    )
                  }
                >
                  <option>عدد</option>
                  <option>گرم</option>
                  <option>کیلوگرم</option>
                  <option>رول</option>
                  <option>بسته</option>
                </select>
                <input
                  value={row.description || ""}
                  onChange={(e) =>
                    setEditRows((all) =>
                      all.map((item, i) =>
                        i === index
                          ? { ...item, description: e.target.value }
                          : item,
                      ),
                    )
                  }
                  placeholder="توضیحات کالا"
                />
                {editRows.length > 1 && (
                  <button
                    type="button"
                    className="row-delete"
                    onClick={() =>
                      setEditRows((all) => all.filter((_, i) => i !== index))
                    }
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="add-row"
              onClick={() => setEditRows((all) => [...all, { ...emptyItem }])}
            >
              ＋ افزودن قلم
            </button>
          </div>
          <div className="fields two">
            <label>
              توضیحات درخواست
              <textarea name="notes" defaultValue={editingRequest.notes} />
            </label>
            <label>
              علت ویرایش
              <textarea
                name="editComment"
                placeholder="مثلاً اصلاح تعداد یا تأمین‌کننده"
                required
              />
            </label>
          </div>
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setEditingRequest(null)}
            >
              انصراف
            </button>
            <button className="primary" disabled={saving}>
              {saving ? "در حال ذخیره…" : "ذخیره تغییرات"}
            </button>
          </div>
        </form>
      )}
      {error && !showForm && !editingRequest && (
        <div className="form-error">{error}</div>
      )}
      {detailRequest &&
        (() => {
          let lines: PurchaseItem[] = [];
          try {
            lines = JSON.parse(detailRequest.items);
          } catch {
            // Invalid legacy item payloads are handled as an empty list.
          }
          const requestHistory = history.filter(
            (row) => row.purchaseRequestId === detailRequest.id,
          );
          return (
            <article className="panel purchase-detail">
              <div className="panel-head">
                <div>
                  <h3>جزئیات {detailRequest.requestNo}</h3>
                  <p>
                    {detailRequest.subject} · ثبت{" "}
                    {normalizeJalaliDate(detailRequest.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setDetailRequest(null)}
                >
                  بستن
                </button>
              </div>
              <div className="report-kpis">
                <article>
                  <span>درخواست‌کننده</span>
                  <strong>{detailRequest.requestedByName}</strong>
                </article>
                <article>
                  <span>وضعیت</span>
                  <strong>{labels[detailRequest.status]}</strong>
                </article>
                <article>
                  <span>تأییدکننده</span>
                  <strong>{detailRequest.approvedByName || "—"}</strong>
                </article>
                <article>
                  <span>مسئول خرید</span>
                  <strong>{detailRequest.buyerName || "—"}</strong>
                </article>
              </div>
              <div className="responsive-table">
                <table>
                  <thead>
                    <tr>
                      <th>ردیف</th>
                      <th>کالا</th>
                      <th>مقدار</th>
                      <th>واحد سنجش</th>
                      <th>توضیحات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => (
                      <tr key={index}>
                        <td>{formatNumber(index + 1)}</td>
                        <td>
                          <b>{line.itemName}</b>
                        </td>
                        <td>{formatNumber(Number(line.quantity))}</td>
                        <td>{line.unit}</td>
                        <td>{line.description || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="purchase-history-list">
                <h4>تاریخچه کامل درخواست</h4>
                {requestHistory.map((row) => (
                  <div key={row.id}>
                    <b>{row.createdByName}</b>
                    <span>{row.comment || row.action}</span>
                    <time>{normalizeJalaliDate(row.createdAt)}</time>
                  </div>
                ))}
              </div>
            </article>
          );
        })()}
      <article className="panel table-panel purchase-table">
        <div className="panel-head">
          <div>
            <h3>کارپوشه درخواست‌های خرید</h3>
            <p>
              هر درخواست را باز کنید تا اقلام، تعداد، واحد، توضیحات و تاریخچه آن
              جداگانه دیده شود.
            </p>
          </div>
          <span className="badge green">
            {formatNumber(requests.length)} درخواست
          </span>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>شماره</th>
                <th>موضوع</th>
                <th>درخواست‌کننده</th>
                <th>وضعیت</th>
                <th>نظر مدیر</th>
                <th>خرید</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {requests.length ? (
                requests.map((request) => {
                  const attachmentHref = request.attachmentData.startsWith(
                    "r2:",
                  )
                    ? `/api/files?key=${encodeURIComponent(request.attachmentData.slice(3))}`
                    : request.attachmentData;
                  return (
                    <tr key={request.id}>
                      <td>
                        <b>{request.requestNo}</b>
                        <small className="table-subline">
                          {normalizeJalaliDate(request.createdAt)}
                        </small>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setDetailRequest(request)}
                        >
                          {request.subject}
                        </button>
                      </td>
                      <td>
                        {request.requestedByName}
                        {request.attachmentData ? (
                          <a
                            className="table-subline file-link"
                            href={attachmentHref}
                            download={request.attachmentName || "پیوست"}
                          >
                            📎 {request.attachmentName || "پیوست"}
                          </a>
                        ) : null}
                      </td>
                      <td>
                        <span
                          className={`status ${request.status === "rejected" ? "pending" : request.status === "received" ? "done" : "active"}`}
                        >
                          {labels[request.status]}
                        </span>
                      </td>
                      <td>
                        {canApprovePurchase && request.status === "pending" ? (
                          <textarea
                            className="approval-comment"
                            value={reviewComments[request.id] || ""}
                            onChange={(e) =>
                              setReviewComments((comments) => ({
                                ...comments,
                                [request.id]: e.target.value,
                              }))
                            }
                            placeholder="توضیح قبل از تأیید یا رد…"
                          />
                        ) : (
                          request.approvalComment ||
                          request.approvedByName ||
                          "—"
                        )}
                      </td>
                      <td>{request.buyerName || "—"}</td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="secondary small-action"
                            onClick={() => setDetailRequest(request)}
                          >
                            مشاهده جزئیات
                          </button>
                          {(canApprovePurchase || canEditPurchase) && request.status === "pending" && (
                            <>
                              {canEditPurchase && <button
                                type="button"
                                className="secondary small-action"
                                onClick={() => startEdit(request)}
                              >
                                ویرایش
                              </button>}
                              {canApprovePurchase && <button
                                type="button"
                                className="row-edit"
                                onClick={() =>
                                  void changeStatus(request, "approve")
                                }
                              >
                                تأیید
                              </button>}
                              {canApprovePurchase && <button
                                type="button"
                                className="row-delete"
                                onClick={() =>
                                  void changeStatus(request, "reject")
                                }
                              >
                                رد
                              </button>}
                            </>
                          )}
                          {isBuyer && request.status === "approved" && (
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() =>
                                void changeStatus(request, "mark-purchased")
                              }
                            >
                              ثبت خرید
                            </button>
                          )}
                          {isWarehouseReceiver &&
                            request.status === "purchased" && (
                              <button
                                type="button"
                                className="row-edit"
                                onClick={() =>
                                  void changeStatus(request, "mark-received")
                                }
                              >
                                تحویل انبار
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    هنوز درخواست خریدی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      {historyPanel}
      {dialogNode}
    </section>
  );
}

function UserAdminView({
  users,
  currentUser,
  onChanged,
  onSessionChanged,
}: {
  users: FactoryUser[];
  currentUser: FactoryUser;
  onChanged: (users: FactoryUser[]) => void;
  onSessionChanged: (user: FactoryUser) => void;
}) {
  const [selected, setSelected] = useState<FactoryUser | null>(null);
  const [adminTab, setAdminTab] = useState<"roles" | "users">("roles");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [permissions, setPermissions] = useState<RolePermission[]>([]);

  const refreshRoleAccess = useCallback(async () => {
    const response = await fetch("/api/admin/roles", { cache: "no-store" });
    const data = (await response.json()) as {
      roles?: string[];
      permissions?: RolePermission[];
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "دریافت سطح دسترسی انجام نشد.");
      return;
    }
    setRoles(data.roles ?? []);
    setPermissions(data.permissions ?? []);
    setSelectedRole((current) => current || data.roles?.[0] || "");
  }, []);
  useEffect(() => {
    void refreshRoleAccess();
  }, [refreshRoleAccess]);

  const accessNavItems = navItems.filter((item) => item.id !== "profile");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selected?.id || "",
          username: form.get("username"),
          displayName: form.get("displayName"),
          roleTitle: form.get("roleTitle"),
          email: form.get("email"),
          newPin: form.get("newPin"),
          isActive: form.get("isActive") === "on",
        }),
      });
      const data = (await response.json()) as {
        users?: FactoryUser[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
      onChanged(data.users || []);
      setSelected(null);
      setMessage("اطلاعات کاربر ذخیره شد.");
      formElement.reset();
      await refreshRoleAccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ذخیره انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const rolePermissions = accessNavItems.map(
    (item) =>
      permissions.find(
        (permission) =>
          permission.roleTitle === selectedRole &&
          permission.viewId === item.id,
      ) ?? {
        roleTitle: selectedRole,
        viewId: item.id,
        canView: false,
        canRecord: false,
        canEdit: false,
        canApprove: false,
      },
  );
  const setPermission = (
    viewId: string,
    field: keyof Pick<
      RolePermission,
      "canView" | "canRecord" | "canEdit" | "canApprove"
    >,
    value: boolean,
  ) =>
    setPermissions((all) => {
      const existing = all.find(
        (permission) =>
          permission.roleTitle === selectedRole && permission.viewId === viewId,
      );
      const next = existing
        ? { ...existing, [field]: value }
        : {
            roleTitle: selectedRole,
            viewId,
            canView: field === "canView" ? value : false,
            canRecord: field === "canRecord" ? value : false,
            canEdit: field === "canEdit" ? value : false,
            canApprove: field === "canApprove" ? value : false,
          };
      if (field !== "canView" && value) next.canView = true;
      if (field === "canView" && !value) {
        next.canRecord = false;
        next.canEdit = false;
        next.canApprove = false;
      }
      return [
        ...all.filter(
          (permission) =>
            !(
              permission.roleTitle === selectedRole &&
              permission.viewId === viewId
            ),
        ),
        next,
      ];
    });
  const toggleGroup = (group: NavGroup, enabled: boolean) =>
    accessNavItems
      .filter((item) => item.group === group)
      .forEach((item) => {
        setPermission(item.id, "canView", enabled);
        setPermission(item.id, "canRecord", enabled);
        setPermission(item.id, "canEdit", enabled);
      });
  const savePermissions = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roleTitle: selectedRole,
          permissions: rolePermissions,
        }),
      });
      const data = (await response.json()) as {
        roles?: string[];
        permissions?: RolePermission[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "ذخیره دسترسی انجام نشد.");
      setRoles(data.roles ?? []);
      setPermissions(data.permissions ?? []);
      if (selectedRole === currentUser.roleTitle) {
        const sessionResponse = await fetch("/api/auth/me", {
          cache: "no-store",
        });
        const session = (await sessionResponse.json()) as {
          user?: FactoryUser;
        };
        if (session.user) onSessionChanged(session.user);
      }
      setMessage(`سطح دسترسی نقش «${selectedRole}» ذخیره شد.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ذخیره دسترسی انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const createRole = async () => {
    const roleTitle = newRoleName.trim();
    if (!roleTitle) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleTitle, permissions: [] }),
      });
      const data = (await response.json()) as {
        roles?: string[];
        permissions?: RolePermission[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "تعریف نقش انجام نشد.");
      setRoles(data.roles ?? []);
      setPermissions(data.permissions ?? []);
      setSelectedRole(roleTitle);
      setNewRoleName("");
      setMessage(
        `نقش «${roleTitle}» تعریف شد؛ اکنون دسترسی‌های آن را تنظیم کنید.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعریف نقش انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    if (selected && adminTab === "users")
      window.requestAnimationFrame(() =>
        document
          .querySelector(".user-admin-form")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
  }, [adminTab, selected]);
  const navGroups: NavGroup[] = [
    "داشبورد",
    "گفت‌وگو",
    "برنامه‌ریزی و تولید",
    "تولید",
    "تزریق",
    "کنترل کیفیت",
    "انبار",
    "خرید و تدارکات",
    "مالی",
    "حقوق و دستمزد",
    "تعاریف پایه",
    "گزارش‌ها",
    "تنظیمات",
  ];

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تعاریف پایه · امنیت سامانه</p>
          <h1>کاربران، نقش‌ها و سطح دسترسی</h1>
          <p className="muted">
            مدیریت محصول در «محصولات و BOM» و تاریخچه ممیزی در «گزارش‌ها» قرار
            دارد.
          </p>
        </div>
        {adminTab === "users" && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setSelected(null);
              setError("");
            }}
          >
            ＋ کاربر جدید
          </button>
        )}
      </div>
      <div
        className="admin-section-tabs"
        role="tablist"
        aria-label="بخش مدیریت"
      >
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "roles"}
          className={adminTab === "roles" ? "active" : ""}
          onClick={() => setAdminTab("roles")}
        >
          <b>۱</b>
          <span>تعریف نقش و دسترسی</span>
          <small>{formatNumber(roles.length)} نقش</small>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={adminTab === "users"}
          className={adminTab === "users" ? "active" : ""}
          onClick={() => setAdminTab("users")}
        >
          <b>۲</b>
          <span>مدیریت کاربران</span>
          <small>{formatNumber(users.length)} کاربر</small>
        </button>
      </div>
      {error && <div className="form-error">{error}</div>}
      {message && (
        <div className="notice">
          <div className="pulse" />
          <span>{message}</span>
        </div>
      )}
      {adminTab === "roles" && (
        <article className="panel role-access-panel">
          <div className="panel-head">
            <div>
              <h3>تعریف نقش و سطح دسترسی</h3>
              <p>
                مانند ساختار انبارآنلاین، نقش جدید بسازید؛ سرتیتر هر گروه همه
                زیرمنوها را انتخاب می‌کند و هر زیرمنو نیز مستقل قابل تنظیم است.
              </p>
            </div>
            <div className="role-access-tools">
              <label className="role-picker">
                نقش
                <select
                  value={selectedRole}
                  onChange={(event) => setSelectedRole(event.target.value)}
                >
                  {roles.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <label>
                نقش جدید
                <span className="inline-role-create">
                  <input
                    value={newRoleName}
                    onChange={(event) => setNewRoleName(event.target.value)}
                    placeholder="مثلاً مسئول فنی"
                  />
                  <button
                    type="button"
                    className="secondary"
                    disabled={saving || !newRoleName.trim()}
                    onClick={() => void createRole()}
                  >
                    ＋ ثبت نقش جدید
                  </button>
                </span>
              </label>
            </div>
          </div>
          <div className="permission-legend">
            <span>منو / زیرمنو</span>
            <span>مشاهده</span>
            <span>ثبت</span>
            <span>ویرایش</span>
            <span>تأیید</span>
          </div>
          <p className="muted permission-policy-note">
            «نمای کلی» صفحه امن ورود و «پروفایل من» بخش شخصی هر کاربر است و
            همیشه در دسترس می‌ماند. دسترسی حساب مالک سامانه نیز مستقل از نقش
            حفظ می‌شود؛ سایر نقش‌ها دقیقاً از همین جدول پیروی می‌کنند.
          </p>
          {navGroups.map((group) => {
            const groupItems = accessNavItems.filter((item) => item.group === group);
            const allChecked = groupItems.every((item) =>
              Boolean(
                rolePermissions.find(
                  (permission) => permission.viewId === item.id,
                )?.canView,
              ),
            );
            const fieldLabels = {
              canView: "مشاهده",
              canRecord: "ثبت",
              canEdit: "ویرایش",
              canApprove: "تأیید",
            };
            return (
              <div className="permission-group" key={group}>
                <div className="permission-group-head">
                  <label>
                    <input
                      type="checkbox"
                      checked={allChecked}
                      onChange={(event) =>
                        toggleGroup(group, event.target.checked)
                      }
                    />{" "}
                    <b>{group}</b>
                  </label>
                  <small>انتخاب همه زیرمنوها</small>
                </div>
                {groupItems.map((item) => {
                  const permission = rolePermissions.find(
                    (row) => row.viewId === item.id,
                  )!;
                  return (
                    <div className="permission-row" key={item.id}>
                      <span>
                        {item.icon} {item.label}
                      </span>
                      {(
                        [
                          "canView",
                          "canRecord",
                          "canEdit",
                          "canApprove",
                        ] as const
                      ).map((field) => (
                        <label
                          key={field}
                          title={`${fieldLabels[field]} ${item.label}`}
                        >
                          <span className="sr-only">
                            {fieldLabels[field]} {item.label}
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(permission[field])}
                            disabled={field === "canView" && item.id === "dashboard"}
                            onChange={(event) =>
                              setPermission(
                                item.id,
                                field,
                                event.target.checked,
                              )
                            }
                          />
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })}
          <div className="form-actions">
            <button
              type="button"
              className="primary"
              disabled={saving || !selectedRole}
              onClick={() => void savePermissions()}
            >
              {saving ? "در حال ذخیره…" : "ذخیره سطح دسترسی نقش"}
            </button>
          </div>
        </article>
      )}
      {adminTab === "users" && (
        <>
          <form
            key={selected?.id || "new-user"}
            className="panel user-admin-form"
            onSubmit={submit}
          >
            <div className="panel-head">
              <div>
                <h3>
                  {selected
                    ? `ویرایش ${selected.displayName}`
                    : "تعریف کاربر جدید"}
                </h3>
                <p>
                  برای کاربر جدید رمز ورود اولیه الزامی است و کاربر در اولین ورود
                  باید آن را تغییر دهد.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                نام و نام خانوادگی
                <input
                  name="displayName"
                  defaultValue={selected?.displayName || ""}
                  required
                />
              </label>
              <label>
                نام کاربری انگلیسی
                <input
                  name="username"
                  defaultValue={selected?.username || ""}
                  required
                />
              </label>
              <label>
                نقش
                <select
                  name="roleTitle"
                  defaultValue={selected?.roleTitle || "کارمند اداری"}
                >
                  {(roles.length
                    ? roles
                    : [
                        "مدیر تولید",
                        "سرپرست تولید",
                        "سرپرست تزریق",
                        "سرپرست QC",
                        "مسئول QC",
                        "سرپرست انبارها",
                        "مسئول انبار کلین‌روم",
                        "مسئول واحد بسته‌بندی",
                        "کمک‌سرپرست تولید",
                        "کارمند اداری",
                      ]
                  ).map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              <label>
                رمز ورود جدید
                <input
                  name="newPin"
                  type="password"
                  minLength={6}
                  required={!selected}
                  placeholder={selected ? "بدون تغییر" : "حداقل ۶ رقم"}
                />
              </label>
            </div>
            <div className="fields two">
              <label>
                ایمیل
                <input
                  name="email"
                  type="email"
                  defaultValue={selected?.email || ""}
                />
              </label>
              <label>
                <span>وضعیت حساب</span>
                <span className="checkbox-line">
                  <input
                    name="isActive"
                    type="checkbox"
                    defaultChecked={
                      selected ? Boolean(selected.isActive) : true
                    }
                  />{" "}
                  فعال
                </span>
              </label>
            </div>
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                {saving ? "در حال ذخیره…" : "ذخیره کاربر"}
              </button>
            </div>
          </form>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>فهرست کاربران</h3>
                <p>برای ویرایش، روی دکمه همان ردیف بزنید.</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>نام</th>
                    <th>نام کاربری</th>
                    <th>نقش</th>
                    <th>وضعیت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <b>{user.displayName}</b>
                      </td>
                      <td>{user.username}</td>
                      <td>{user.roleTitle}</td>
                      <td>
                        <span
                          className={`status ${user.isActive ? "done" : "pending"}`}
                        >
                          {user.isActive ? "فعال" : "غیرفعال"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => {
                            setSelected(user);
                            setError("");
                          }}
                        >
                          ویرایش
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
    </section>
  );
}

function ProfileView({
  currentUser,
  onChanged,
}: {
  currentUser: FactoryUser;
  onChanged: (user: FactoryUser) => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [email, setEmail] = useState(currentUser.email || "");
  const [mobile, setMobile] = useState(currentUser.mobile || "");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [avatarData, setAvatarData] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [tokenLabel, setTokenLabel] = useState("اتصال گزارش‌گیری");
  const [newApiToken, setNewApiToken] = useState("");
  const canManageApi = currentUser.id === "usr-milad-zamani";
  const apiBase =
    typeof window === "undefined" ? "" : `${window.location.origin}/api/v1`;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/profile", { cache: "no-store" });
    const data = (await response.json()) as {
      user?: FactoryUser;
      apiTokens?: ApiToken[];
    };
    if (response.ok) {
      if (data.user) {
        onChanged(data.user);
        setEmail(data.user.email || "");
        setMobile(data.user.mobile || "");
      }
      setTokens(data.apiTokens ?? []);
    }
  }, [onChanged]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (newPin && newPin !== confirmPin) {
      setError("رمز ورود جدید و تکرار آن یکسان نیست.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, mobile, currentPin, newPin, avatarData }),
      });
      const data = (await response.json()) as {
        user?: FactoryUser;
        error?: string;
      };
      if (!response.ok || !data.user)
        throw new Error(data.error || "ذخیره تغییرات انجام نشد.");
      onChanged(data.user);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      setAvatarData("");
      setMessage("اطلاعات حساب شما ذخیره شد.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "ذخیره تغییرات انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const chooseAvatar = (file?: File) => {
    if (!file) return;
    if (
      !/^image\/(png|jpeg|webp)$/.test(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      setError("عکس PNG، JPG یا WebP و حداکثر ۲ مگابایت انتخاب کنید.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setAvatarData(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const createToken = async () => {
    setError("");
    setNewApiToken("");
    const response = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create-token", label: tokenLabel }),
    });
    const data = (await response.json()) as {
      apiToken?: { token: string };
      error?: string;
    };
    if (!response.ok || !data.apiToken) {
      setError(data.error || "ساخت کلید API انجام نشد.");
      return;
    }
    setNewApiToken(data.apiToken.token);
    await refresh();
  };

  const revokeToken = async (id: string) => {
    const confirmed = await openDialog({
      title: "غیرفعال‌کردن کلید API",
      description:
        "اتصال هر نرم‌افزاری که از این کلید استفاده می‌کند بلافاصله قطع می‌شود.",
      confirmLabel: "غیرفعال‌کردن",
      tone: "danger",
    });
    if (!confirmed) return;
    await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke-token", id }),
    });
    await refresh();
  };

  return (
    <section>
      {currentUser.mustChangePin && (
        <div className="notice">
          <div className="pulse" />
          <b>تغییر رمز ورود الزامی است</b>
          <span>
            برای ادامه کار در سامانه، رمز ورود اولیه را همین حالا به رمز شخصی تغییر
            دهید.
          </span>
        </div>
      )}
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">حساب کاربری و اتصال‌ها</p>
          <h1>پروفایل {currentUser.displayName}</h1>
          <p className="muted">
            شماره موبایل، ایمیل، عکس و رمز ورود شخصی خود را مدیریت کنید. تغییر رمز
            فقط با واردکردن رمز ورود فعلی انجام می‌شود.
          </p>
        </div>
        <span className="revision-chip">{currentUser.roleTitle}</span>
      </div>
      <article className="panel profile-photo-panel">
        <div>
          <UserAvatar
            name={currentUser.displayName}
            avatarKey={avatarData ? undefined : currentUser.avatarKey}
            large
          />
          {avatarData && (
            <img
              className="profile-avatar-preview"
              src={avatarData}
              alt="پیش‌نمایش عکس پروفایل"
            />
          )}
        </div>
        <span>
          <b>عکس پروفایل</b>
          <small>در چت و سربرگ حساب نمایش داده می‌شود.</small>
        </span>
        <label className="backup-file">
          انتخاب عکس
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => chooseAvatar(event.target.files?.[0])}
          />
        </label>
      </article>
      <div className="profile-layout">
        <form className="panel profile-form" onSubmit={saveProfile}>
          <div className="panel-head">
            <div>
              <h3>اطلاعات ورود و تماس</h3>
              <p>این تنظیمات فقط مربوط به حساب خود شماست.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              نام کاربری
              <input value={currentUser.username} disabled />
            </label>
            <label>
              شماره موبایل
              <input
                type="tel"
                inputMode="numeric"
                dir="ltr"
                value={mobile}
                onChange={(event) => setMobile(event.target.value)}
                placeholder="0912xxxxxxx"
              />
            </label>
            <label>
              ایمیل
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
              />
            </label>
          </div>
          <div className="form-section-head separated">
            <span>۱</span>
            <div>
              <h3>تغییر رمز ورود</h3>
              <p>اگر قصد تغییر رمز ورود ندارید، این بخش را خالی بگذارید.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              رمز ورود فعلی
              <input
                type="password"
                value={currentPin}
                onChange={(event) => setCurrentPin(event.target.value)}
              />
            </label>
            <label>
              رمز ورود جدید
              <input
                type="password"
                minLength={6}
                value={newPin}
                onChange={(event) => setNewPin(event.target.value)}
              />
            </label>
            <label>
              تکرار رمز ورود جدید
              <input
                type="password"
                minLength={6}
                value={confirmPin}
                onChange={(event) => setConfirmPin(event.target.value)}
              />
            </label>
          </div>
          {error && <div className="form-error">{error}</div>}
          {message && <div className="profile-success">{message}</div>}
          <div className="form-actions">
            <button className="primary" type="submit" disabled={saving}>
              {saving ? "در حال ذخیره…" : "ذخیره تغییرات"}
            </button>
          </div>
        </form>
        {canManageApi && (
          <article className="panel api-panel">
            <div className="panel-head">
              <div>
                <h3>اتصال API</h3>
                <p>
                  برای اتصال ابزار گزارش‌گیری یا نرم‌افزار دیگر به داده‌های BPA
                  ERP.
                </p>
              </div>
              <span className="badge blue">v1</span>
            </div>
            <div className="fields two">
              <label>
                نام اتصال
                <input
                  value={tokenLabel}
                  onChange={(event) => setTokenLabel(event.target.value)}
                />
              </label>
              <div className="api-create">
                <button
                  className="secondary"
                  type="button"
                  onClick={() => void createToken()}
                >
                  ساخت کلید API
                </button>
              </div>
            </div>
            {newApiToken && (
              <div className="api-secret">
                <b>این کلید فقط همین یک‌بار نمایش داده می‌شود:</b>
                <code>{newApiToken}</code>
                <button
                  type="button"
                  className="row-edit"
                  onClick={() =>
                    void navigator.clipboard?.writeText(newApiToken)
                  }
                >
                  کپی
                </button>
              </div>
            )}
            <div className="api-docs">
              <b>آدرس‌های اتصال</b>
              <code>GET {apiBase}/health</code>
              <code>GET {apiBase}/production-plans</code>
              <code>
                GET {apiBase}/workflow-records?formType=qc&amp;from=1405/01/01
              </code>
              <small>
                در هدر درخواست بفرستید: Authorization: Bearer کلید-API
              </small>
            </div>
            <div className="token-list">
              {tokens.length ? (
                tokens.map((token) => (
                  <div key={token.id}>
                    <span>
                      <b>{token.label}</b>
                      <small>
                        {token.prefix}… · آخرین استفاده:{" "}
                        {token.lastUsedAt || "هنوز استفاده نشده"}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="row-delete"
                      onClick={() => void revokeToken(token.id)}
                    >
                      غیرفعال‌کردن
                    </button>
                  </div>
                ))
              ) : (
                <p className="muted">هنوز کلید API ساخته نشده است.</p>
              )}
            </div>
          </article>
        )}
      </div>
      {dialogNode}
    </section>
  );
}

function InjectionWeeklyView({
  currentUser,
  notices,
  records,
  onChanged,
}: {
  currentUser: FactoryUser;
  notices: InjectionWeeklyPlan[];
  records: WorkflowRecord[];
  onChanged: () => Promise<void>;
}) {
  const { active: activeDefinitions } = useMasterDefinitions();
  const [injectionTab, setInjectionTab] = useState<
    "schedule" | "archive" | "report"
  >("schedule");
  const [machineCode, setMachineCode] = useState("120-1");
  const [moldCode, setMoldCode] = useState("");
  const [editing, setEditing] = useState<InjectionWeeklyPlan | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canAnnounce =
    currentUser.id === "usr-vahedi" ||
    currentUser.roleTitle.includes("مدیر تولید");
  const machines = activeDefinitions("machine").map((row) => row.name).length
    ? activeDefinitions("machine").map((row) => row.name)
    : ["60 تن", "120-1", "120-2"];
  const activeMolds = activeDefinitions("mold").length
    ? activeDefinitions("mold").map((row) => [row.code, row.name] as const)
    : moldOptions;
  const activeMaterials = activeDefinitions("material").map((row) => row.name)
    .length
    ? activeDefinitions("material").map((row) => row.name)
    : injectionMaterials;
  const activeColors = activeDefinitions("color").map((row) => row.name).length
    ? activeDefinitions("color").map((row) => row.name)
    : colorOptions;
  const today = toJalaliString(new Date());
  const visibleNotices =
    injectionTab === "archive"
      ? notices.filter((notice) => notice.endDate && notice.endDate < today)
      : notices.filter((notice) => !notice.endDate || notice.endDate >= today);
  const injectionRecords = records.filter(
    (record) => record.formType === "injection",
  );
  const injectionDetail = (record: WorkflowRecord) => {
    try {
      return (
        (
          JSON.parse(record.inspectionDetails || "{}") as {
            injection?: Record<string, string | number>;
          }
        ).injection || {}
      );
    } catch {
      return {};
    }
  };
  const machineReports = machines.map((machine) => {
    const rows = injectionRecords.filter(
      (record) => record.machineCode === machine,
    );
    return {
      machine,
      rows,
      total: rows.reduce((sum, row) => sum + Number(row.totalCount), 0),
      accepted: rows.reduce((sum, row) => sum + Number(row.acceptedCount), 0),
      scrap: rows.reduce((sum, row) => sum + Number(row.scrapCount), 0),
      minutes: rows.reduce(
        (sum, row) => sum + effectiveWorkMinutes(row.startTime, row.endTime, 0),
        0,
      ),
    };
  });
  const injectionTabs = [
    { id: "schedule", label: "برنامه تزریق" },
    { id: "archive", label: "آرشیو برنامه‌های قبلی" },
    { id: "report", label: "گزارش تزریق" },
  ];
  const selectedMoldName =
    activeMolds.find(([code]) => code === moldCode)?.[1] || "";

  const startEdit = (notice: InjectionWeeklyPlan) => {
    setEditing(notice);
    setMachineCode(notice.machineCode || "120-1");
    setMoldCode(notice.moldCode);
    setInjectionTab("schedule");
    setError("");
    window.requestAnimationFrame(() =>
      document
        .querySelector(".injection-plan-form")
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/injection-weekly-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: editing ? "update" : "create",
          id: editing?.id,
          weekLabel: form.get("weekLabel"),
          planId: "",
          productName: selectedMoldName,
          targetCount: form.get("targetCount"),
          machineCode,
          replacementMoldCode: form.get("replacementMoldCode"),
          replacementTargetCount: form.get("replacementTargetCount"),
          replacementMaterialName: form.get("replacementMaterialName"),
          replacementColorName: form.get("replacementColorName"),
          moldCode,
          partName: selectedMoldName,
          startDate: form.get("startDate"),
          endDate: form.get("endDate"),
          materialName: form.get("materialName"),
          colorName: form.get("colorName"),
          protocolNotes: form.get("protocolNotes"),
          notes: form.get("notes"),
          editComment: form.get("editComment"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت برنامه تزریق انجام نشد.");
      await onChanged();
      formElement.reset();
      setEditing(null);
      setMoldCode("");
      setMachineCode("120-1");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت برنامه تزریق انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const exportInjection = async () => {
    const XLSX = await loadXlsx();
    const sorted = [...notices].sort(
      (a, b) =>
        b.weekLabel.localeCompare(a.weekLabel, "fa") ||
        a.machineCode.localeCompare(b.machineCode, "fa") ||
        a.moldCode.localeCompare(b.moldCode, "fa"),
    );
    const rows = [
      [
        "ردیف",
        "تاریخ ثبت",
        "شروع",
        "پایان",
        "دستگاه",
        "قالب اصلی",
        "قطعه اصلی",
        "هدف اصلی",
        "ماده اصلی",
        "رنگ اصلی",
        "قالب جایگزین",
        "قطعه جایگزین",
        "هدف جایگزین",
        "ماده جایگزین",
        "رنگ جایگزین",
        "پروتکل",
        "توضیحات",
        "ثبت‌کننده",
        "آخرین ویرایش",
      ],
      ...sorted.map((notice, index) => [
        index + 1,
        notice.weekLabel,
        notice.startDate,
        notice.endDate,
        notice.machineCode,
        notice.moldCode,
        notice.partName || notice.productName,
        notice.targetCount,
        notice.materialName,
        notice.colorName,
        notice.replacementMoldCode,
        activeMolds.find(
          ([code]) => code === notice.replacementMoldCode,
        )?.[1] || "",
        notice.replacementTargetCount || "",
        notice.replacementMaterialName || "",
        notice.replacementColorName || "",
        notice.protocolNotes,
        notice.notes,
        notice.announcedByName,
        notice.updatedByName || "",
      ]),
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(rows),
      "برنامه تزریق",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-injection-plan-${today.replaceAll("/", "-")}.xlsx`,
    );
  };

  return (
    <section className="injection-plan-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">برنامه مستقل سه دستگاه تزریق</p>
          <h1>برنامه تزریق</h1>
          <p className="muted">
            قطعه از روی قالب انتخاب می‌شود؛ قالب جایگزین برای همان دستگاه ثبت
            می‌شود و برنامه به برنامه تولید ماهانه وابسته نیست.
          </p>
        </div>
        <div className="page-actions no-print">
          <button
            className="secondary"
            type="button"
            onClick={exportInjection}
            disabled={!notices.length}
          >
            خروجی Excel
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => window.print()}
            disabled={!notices.length}
          >
            چاپ / ذخیره PDF
          </button>
          <span className="revision-chip">
            {canAnnounce ? "ثبت و ویرایش فعال" : "مشاهده و خروجی"}
          </span>
        </div>
      </div>
      <WorkspaceSubnav
        label="کارپوشه تزریق"
        items={injectionTabs}
        active={injectionTab}
        onChange={(id) =>
          setInjectionTab(id as "schedule" | "archive" | "report")
        }
      />
      {canAnnounce && injectionTab === "schedule" && (
        <form
          key={editing?.id || "new-injection-plan"}
          className="panel production-plan-form injection-plan-form"
          onSubmit={submit}
        >
          <div className="panel-head">
            <div>
              <h3>
                {editing
                  ? `ویرایش ردیف ${editing.partName || editing.productName}`
                  : "ثبت ردیف برنامه تزریق"}
              </h3>
              <p>
                برای هر قطعه و دستگاه یک ردیف ثبت کنید؛ نام قطعه از قالب
                انتخاب‌شده خوانده می‌شود.
              </p>
            </div>
            {editing && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setEditing(null);
                  setMoldCode("");
                  setMachineCode("120-1");
                }}
              >
                انصراف از ویرایش
              </button>
            )}
          </div>
          <div className="fields three">
            <JalaliDatePicker
              label="تاریخ ثبت برنامه"
              name="weekLabel"
              defaultValue={editing?.weekLabel || today}
            />
            <label>
              دستگاه
              <select
                name="machineCode"
                value={machineCode}
                onChange={(event) => setMachineCode(event.target.value)}
                required
              >
                {machines.map((machine) => (
                  <option key={machine}>{machine}</option>
                ))}
              </select>
            </label>
            <label>
              قالب اصلی / قطعه
              <select
                name="moldCode"
                value={moldCode}
                onChange={(event) => setMoldCode(event.target.value)}
                required
              >
                <option value="">ابتدا قالب را انتخاب کنید</option>
                {activeMolds.map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} — {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields three">
            <label htmlFor="injection-main-target-count">
              تعداد هدف قالب اصلی
              <IntegerInput
                id="injection-main-target-count"
                name="targetCount"
                min={1}
                defaultValue={editing?.targetCount || ""}
                required
              />
            </label>
            <label>
              ماده اولیه قالب اصلی
              <select
                name="materialName"
                defaultValue={editing?.materialName || ""}
              >
                <option value="">— انتخاب کنید —</option>
                {activeMaterials.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              رنگ / مستربچ
              <select name="colorName" defaultValue={editing?.colorName || ""}>
                <option value="">بدون رنگ یا پروتکل</option>
                {activeColors.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields four">
            <label>
              قالب جایگزین
              <select
                name="replacementMoldCode"
                defaultValue={editing?.replacementMoldCode || ""}
              >
                <option value="">بدون قالب جایگزین</option>
                {activeMolds
                  .filter(([code]) => code !== moldCode)
                  .map(([code, name]) => (
                    <option key={code} value={code}>
                      {code} — {name}
                    </option>
                  ))}
              </select>
            </label>
            <label htmlFor="injection-replacement-target-count">
              تعداد هدف قالب جایگزین
              <IntegerInput
                id="injection-replacement-target-count"
                name="replacementTargetCount"
                min={0}
                defaultValue={editing?.replacementTargetCount || ""}
                placeholder="هدف جایگزین"
              />
            </label>
            <label>
              ماده اولیه قالب جایگزین
              <select
                name="replacementMaterialName"
                defaultValue={editing?.replacementMaterialName || ""}
              >
                <option value="">— انتخاب ماده —</option>
                {activeMaterials.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              رنگ قالب جایگزین
              <select
                name="replacementColorName"
                defaultValue={editing?.replacementColorName || ""}
              >
                <option value="">بدون رنگ یا پروتکل</option>
                {activeColors.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
          {selectedMoldName && (
            <div className="notice">
              <span>✓</span>
              <b>قطعه انتخاب‌شده: {selectedMoldName}</b>
              <span>کد قالب: {moldCode}</span>
            </div>
          )}
          <div className="fields two">
            <JalaliDatePicker
              label="تاریخ شروع"
              name="startDate"
              defaultValue={editing?.startDate || today}
            />
            <JalaliDatePicker
              label="تاریخ پایان"
              name="endDate"
              defaultValue={editing?.endDate || today}
            />
          </div>
          <div className="fields two">
            <label>
              پروتکل ماده
              <textarea
                name="protocolNotes"
                defaultValue={editing?.protocolNotes || ""}
                placeholder="مثلاً ۳٪ مستربچ آبی"
              />
            </label>
            <label>
              توضیحات اجرایی
              <textarea
                name="notes"
                defaultValue={editing?.notes || ""}
                placeholder="اولویت، نکته قالب یا هماهنگی کلین‌روم"
              />
            </label>
          </div>
          {editing && (
            <label className="full-field">
              علت ویرایش
              <textarea
                name="editComment"
                placeholder="علت تغییر برنامه برای ثبت در تاریخچه"
                required
              />
            </label>
          )}
          {error && <div className="form-error">{error}</div>}
          <div className="form-actions">
            <button className="primary" disabled={saving || !moldCode}>
              {saving
                ? "در حال ذخیره…"
                : editing
                  ? "ذخیره ویرایش با سابقه"
                  : "ثبت ردیف برنامه"}
            </button>
          </div>
        </form>
      )}
      {injectionTab === "report" && (
        <>
          <section className="warehouse-kpis">
            {machineReports.map((report) => (
              <article className="panel" key={report.machine}>
                <span>{report.machine}</span>
                <strong>{formatNumber(report.accepted)}</strong>
                <small>
                  {formatNumber(report.rows.length)} ثبت ·{" "}
                  {formatNumber(report.minutes)} دقیقه · ضایعات{" "}
                  {formatNumber(report.scrap)}
                </small>
              </article>
            ))}
          </section>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>پایش تولید و ضایعات سالن تزریق</h3>
                <p>
                  مطابق فرم FR-PL-07: هر دستگاه، قالب/قطعه، زمان، تعداد تولیدی،
                  ضایعات تعدادی و وزنی و گردش ماده در یک ردیف.
                </p>
              </div>
              <span className="badge blue">
                {formatNumber(injectionRecords.length)} ردیف واقعی
              </span>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>دستگاه</th>
                    <th>قالب / قطعه</th>
                    <th>زمان کار</th>
                    <th>تولیدی / سالم</th>
                    <th>ضایعات تعدادی</th>
                    <th>وزن قطعه ضایعاتی</th>
                    <th>وزن راهگاه</th>
                    <th>وزن کلوخه</th>
                    <th>مواد برگشتی</th>
                    <th>پلی‌استایرن مصرفی</th>
                    <th>ماده / Lot</th>
                  </tr>
                </thead>
                <tbody>
                  {injectionRecords.length ? (
                    injectionRecords.map((record) => {
                      const detail = injectionDetail(record);
                      return (
                        <tr key={record.id}>
                          <td>{normalizeJalaliDate(record.workDate)}</td>
                          <td>
                            <b>{record.machineCode || "—"}</b>
                          </td>
                          <td>
                            {record.moldCode || "—"}
                            <small className="table-subline">
                              {record.moduleName || record.productName}
                            </small>
                          </td>
                          <td>
                            {record.startTime || "—"} تا {record.endTime || "—"}
                            <small className="table-subline">
                              {formatNumber(
                                effectiveWorkMinutes(
                                  record.startTime,
                                  record.endTime,
                                  0,
                                ),
                              )}{" "}
                              دقیقه
                            </small>
                          </td>
                          <td>
                            {formatNumber(record.totalCount)} /{" "}
                            <span className="green-text">
                              {formatNumber(record.acceptedCount)}
                            </span>
                          </td>
                          <td className="red-text">
                            {formatNumber(record.scrapCount)}
                          </td>
                          <td>
                            {formatNumber(
                              Number(detail.scrapPartWeightKg || 0),
                            )}{" "}
                            kg
                          </td>
                          <td>
                            {formatNumber(Number(detail.runnerScrapKg || 0))} kg
                          </td>
                          <td>
                            {formatNumber(Number(detail.clumpKg || 0))} kg
                          </td>
                          <td>
                            {formatNumber(
                              Number(detail.returnedMaterialKg || 0),
                            )}{" "}
                            kg
                          </td>
                          <td>
                            {formatNumber(Number(detail.polystyreneKg || 0))} kg
                          </td>
                          <td>
                            {record.materialName || "—"}
                            <small className="table-subline">
                              Lot {record.materialLot || "—"}
                            </small>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={12} className="empty-cell">
                        هنوز فرم روزانه تزریق ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {injectionTab !== "report" && (
        <article className="panel table-panel">
          <div className="panel-head">
            <div>
              <h3>
                {injectionTab === "archive"
                  ? "آرشیو برنامه‌های تزریق"
                  : "برنامه ثبت‌شده"}
              </h3>
              <p>
                مشخصات قالب اصلی و جایگزین هر دو در جدول نمایش داده می‌شوند.
              </p>
            </div>
            <span className="badge blue">
              {formatNumber(visibleNotices.length)} ردیف
            </span>
          </div>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>تاریخ / دستگاه</th>
                  <th>قالب / قطعه</th>
                  <th>هدف</th>
                  <th>ماده / رنگ</th>
                  <th>ثبت و ویرایش</th>
                </tr>
              </thead>
              <tbody>
                {visibleNotices.length ? (
                  visibleNotices.map((notice) => (
                    <Fragment key={notice.id}>
                      <tr>
                        <td>
                          <b>{notice.weekLabel}</b>
                          <small className="table-subline">
                            {notice.machineCode} · {notice.startDate || "—"} تا{" "}
                            {notice.endDate || "—"}
                          </small>
                        </td>
                        <td>
                          <b>
                            {notice.moldCode || "—"} ·{" "}
                            {notice.partName || notice.productName}
                          </b>
                        </td>
                        <td>{formatNumber(notice.targetCount)}</td>
                        <td>
                          {notice.materialName || "—"}
                          <small className="table-subline">
                            {notice.colorName || "بدون رنگ"}
                          </small>
                        </td>
                        <td>
                          {notice.announcedByName}
                          <small className="table-subline">
                            {notice.updatedByName
                              ? `ویرایش: ${notice.updatedByName} · ${normalizeJalaliDate(notice.updatedAt || "")}`
                              : "بدون ویرایش"}
                          </small>
                          {canAnnounce &&
                            (currentUser.roleTitle.includes("مدیر تولید") ||
                              notice.announcedByUserId === currentUser.id) && (
                              <button
                                type="button"
                                className="row-edit no-print"
                                onClick={() => startEdit(notice)}
                              >
                                ویرایش با سابقه
                              </button>
                            )}
                        </td>
                      </tr>
                      {notice.replacementMoldCode && (
                        <tr className="sub-row">
                          <td>
                            <span className="badge blue">قالب جایگزین</span>
                          </td>
                          <td>
                            <b>
                              {notice.replacementMoldCode} ·{" "}
                              {activeMolds.find(
                                ([code]) => code === notice.replacementMoldCode,
                              )?.[1] || "قطعه تعریف‌شده قالب"}
                            </b>
                          </td>
                          <td>
                            {formatNumber(notice.replacementTargetCount || 0)}
                          </td>
                          <td>
                            {notice.replacementMaterialName || "—"}
                            <small className="table-subline">
                              {notice.replacementColorName || "بدون رنگ"}
                            </small>
                          </td>
                          <td>روی همان دستگاه و بازه</td>
                        </tr>
                      )}
                    </Fragment>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="empty-cell">
                      ردیفی در این بخش وجود ندارد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      )}
      {injectionTab === "schedule" && (
        <section className="machine-schedule">
          {machines.map((machine) => {
            const machineRows = visibleNotices.filter(
              (notice) => notice.machineCode === machine,
            );
            return (
              <article className="panel" key={machine}>
                <div className="panel-head">
                  <div>
                    <p className="eyebrow">کارپوشه دستگاه</p>
                    <h3>{machine}</h3>
                  </div>
                  <span className="badge blue">
                    {formatNumber(machineRows.length)} ردیف
                  </span>
                </div>
                {machineRows.length ? (
                  <ul className="board-list">
                    {machineRows.slice(0, 8).map((notice) => (
                      <li key={notice.id}>
                        <span>▦</span>
                        <div>
                          <b>{notice.partName || notice.productName}</b>
                          <small>
                            {notice.startDate} تا {notice.endDate} ·{" "}
                            {formatNumber(notice.targetCount)} عدد · قالب:{" "}
                            {notice.moldCode || "—"} · جایگزین:{" "}
                            {notice.replacementMoldCode || "—"}
                          </small>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="board-empty">
                    برای این دستگاه برنامه‌ای ثبت نشده است.
                  </p>
                )}
              </article>
            );
          })}
        </section>
      )}
    </section>
  );
}

function PpcView({
  plans,
  orders,
  injectionPlans,
  records,
  products,
  revisions,
  lines,
  items,
  catalogItems,
  onNavigate,
}: {
  plans: ProductionPlanRecord[];
  orders: ProductionOrder[];
  injectionPlans: InjectionWeeklyPlan[];
  records: WorkflowRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  items: InventoryItem[];
  catalogItems: InventoryCatalogItem[];
  onNavigate: (view: View) => void;
}) {
  const [tab, setTab] = useState("overview");
  const [mrpPlanFilter, setMrpPlanFilter] = useState("all");
  const [liveItems, setLiveItems] = useState<InventoryItem[] | null>(null);
  const [liveCatalogItems, setLiveCatalogItems] = useState<
    InventoryCatalogItem[] | null
  >(null);
  useEffect(() => {
    const root = document.querySelector(".ppc-page");
    const heading = root?.querySelector("h1");
    if (heading) heading.textContent = "مرکز برنامه‌ریزی تولید";
    root?.querySelectorAll("button").forEach((button) => {
      if (button.textContent?.includes("خردکردن و ابلاغ"))
        button.textContent = "تنظیم و ابلاغ برنامه اجرایی";
    });
  }, [tab]);
  useEffect(() => {
    let active = true;
    void fetch("/api/warehouses", { cache: "no-store" })
      .then(async (response) => ({
        ok: response.ok,
        data: (await response.json()) as {
          items?: InventoryItem[];
          catalogItems?: InventoryCatalogItem[];
        },
      }))
      .then(({ ok, data }) => {
        if (active && ok) {
          if (Array.isArray(data.items)) setLiveItems(data.items);
          if (Array.isArray(data.catalogItems))
            setLiveCatalogItems(data.catalogItems);
        }
      })
      .catch(() => {
        /* PPC falls back to the already-loaded application inventory. */
      });
    return () => {
      active = false;
    };
  }, []);
  const availableItems = liveItems ?? items;
  const availableCatalogItems = liveCatalogItems ?? catalogItems;
  const activePlans = plans.filter((plan) => plan.status === "active");
  const totalTarget = activePlans.reduce(
    (sum, plan) => sum + Number(plan.targetCount),
    0,
  );
  const producedFor = (plan: ProductionPlanRecord) =>
    records
      .filter(
        (record) =>
          record.formType === "production" && record.planId === plan.id,
      )
      .reduce(
        (sum, record) =>
          sum +
          Number(record.acceptedCount || 0) +
          Number(record.repairedCount || 0),
        0,
      );
  const totalProduced = activePlans.reduce(
    (sum, plan) => sum + producedFor(plan),
    0,
  );
  const totalOpenOrders = orders.filter(
    (order) => order.status === "released",
  ).length;
  const allMaterialNeeds = calculateMaterialNeeds(
    activePlans,
    products,
    revisions,
    lines,
    availableItems,
    availableCatalogItems,
  );
  const filteredMrpPlans =
    mrpPlanFilter === "all"
      ? activePlans
      : activePlans.filter((plan) => plan.id === mrpPlanFilter);
  const materialNeeds = calculateMaterialNeeds(
    filteredMrpPlans,
    products,
    revisions,
    lines,
    availableItems,
    availableCatalogItems,
  );
  const materialRows = allMaterialNeeds.filter((row) => row.shortage > 0);
  const plansWithoutBom = activePlans.filter((plan) => {
    const product = catalogProductForPlan(products, plan.productName);
    return !revisions.some(
      (revision) =>
        revision.productId === product?.id &&
        revision.status === "active" &&
        lines.some((line) => line.bomRevisionId === revision.id),
    );
  });
  const tabs = [
    { id: "overview", label: "نمای کلی" },
    { id: "schedule", label: "زمان‌بندی" },
    { id: "capacity", label: "ظرفیت و پیشرفت" },
    { id: "mrp", label: "نیاز مواد MRP" },
  ];
  return (
    <section className="ppc-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">برنامه‌ریزی، کنترل ظرفیت و نیاز مواد</p>
          <h1>مرکز برنامه‌ریزی PPC</h1>
          <p className="muted">
            تصمیم‌های ماهانه، اجرای روزانه، برنامه تزریق و کمبودهای BOM در یک
            کارپوشه.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => onNavigate("material-needs")}
          >
            ریز MRP و پیشنهاد خرید
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => onNavigate("work-orders")}
          >
            خردکردن و ابلاغ تولید
          </button>
        </div>
      </div>
      <WorkspaceSubnav
        label="بخش‌های PPC"
        items={tabs}
        active={tab}
        onChange={setTab}
      />
      <section className="kpi-grid plan-kpis">
        <article className="kpi-card">
          <span>هدف فعال</span>
          <strong>{formatNumber(totalTarget)}</strong>
          <small>{formatNumber(activePlans.length)} ردیف برنامه</small>
        </article>
        <article className="kpi-card">
          <span>تولید ثبت‌شده</span>
          <strong>{formatNumber(totalProduced)}</strong>
          <small>
            {totalTarget
              ? `${Math.round((totalProduced / totalTarget) * 100)}٪ تحقق`
              : "—"}
          </small>
        </article>
        <article className="kpi-card">
          <span>دستور باز</span>
          <strong>{formatNumber(totalOpenOrders)}</strong>
          <small>نیازمند پیگیری سرپرست تولید</small>
        </article>
        <article className="kpi-card">
          <span>کسری مواد</span>
          <strong>{formatNumber(materialRows.length)}</strong>
          <small>از {formatNumber(allMaterialNeeds.length)} قلم BOM فعال</small>
        </article>
      </section>
      {plansWithoutBom.length > 0 && (
        <article className="notice">
          <div className="pulse" />
          <div>
            <b>برنامه بدون BOM فعال</b>
            <span>
              {plansWithoutBom
                .map((plan) => `${plan.productName} (${plan.planCode})`)
                .join("، ")}
              ؛ تا تعریف BOM کامل، MRP و ابلاغ تولید برای این ردیف صادر نمی‌شود.
            </span>
          </div>
          <button
            type="button"
            className="row-edit"
            onClick={() => onNavigate("bom")}
          >
            تکمیل BOM
          </button>
        </article>
      )}
      {tab === "overview" && (
        <article className="panel table-panel">
          <div className="panel-head">
            <div>
              <h3>برنامه در برابر عملکرد</h3>
              <p>هر ردیف با ثبت تولید روزانه همان برنامه جمع می‌شود.</p>
            </div>
          </div>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>محصول</th>
                  <th>هدف</th>
                  <th>تولید</th>
                  <th>مانده</th>
                  <th>پیشرفت</th>
                </tr>
              </thead>
              <tbody>
                {activePlans.length ? (
                  activePlans.map((plan) => {
                    const produced = producedFor(plan);
                    const ratio = plan.targetCount
                      ? Math.min(
                          100,
                          Math.round((produced / plan.targetCount) * 100),
                        )
                      : 0;
                    return (
                      <tr key={plan.id}>
                        <td>
                          <b>{plan.productName}</b>
                          <small className="table-subline">
                            {plan.planCode}
                          </small>
                        </td>
                        <td>{formatNumber(plan.targetCount)}</td>
                        <td>{formatNumber(produced)}</td>
                        <td>
                          {formatNumber(
                            Math.max(0, plan.targetCount - produced),
                          )}
                        </td>
                        <td>
                          <span className="status active">{ratio}٪</span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5} className="empty-cell">
                      برنامه فعال ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      )}
      {tab === "schedule" && (
        <section className="split-grid">
          <article className="panel table-panel">
            <div className="panel-head">
              <h3>دستورهای تولید</h3>
              <button
                type="button"
                className="row-edit"
                onClick={() => onNavigate("work-orders")}
              >
                خردکردن و ابلاغ
              </button>
            </div>
            <ul className="board-list">
              {orders.length ? (
                orders.slice(0, 8).map((order) => (
                  <li key={order.id}>
                    <span>▦</span>
                    <div>
                      <b>{order.productName}</b>
                      <small>
                        {order.workDate} · {formatNumber(order.targetCount)} عدد
                        · BOM {order.bomRevisionNo}
                      </small>
                    </div>
                  </li>
                ))
              ) : (
                <li>
                  <span>—</span>
                  <div>
                    <b>ابلاغی ثبت نشده است</b>
                    <small>
                      بعد از انتخاب BOM، برنامه ماهانه را برای آقای یزدان به
                      ابلاغ روزانه خرد کنید.
                    </small>
                  </div>
                </li>
              )}
            </ul>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <h3>برنامه تزریق مستقل</h3>
              <button
                type="button"
                className="row-edit"
                onClick={() => onNavigate("injection-plan")}
              >
                مشاهده همه
              </button>
            </div>
            <ul className="board-list">
              {injectionPlans.length ? (
                injectionPlans.slice(0, 8).map((row) => (
                  <li key={row.id}>
                    <span>◉</span>
                    <div>
                      <b>{row.partName || row.productName}</b>
                      <small>
                        {row.machineCode} · قالب {row.moldCode || "—"} ·{" "}
                        {formatNumber(row.targetCount)} عدد
                      </small>
                    </div>
                  </li>
                ))
              ) : (
                <li>
                  <span>—</span>
                  <div>
                    <b>برنامه تزریق ثبت نشده است</b>
                    <small>
                      برنامه تزریق مستقل از برنامه ماهانه، براساس قالب و دستگاه
                      ثبت می‌شود.
                    </small>
                  </div>
                </li>
              )}
            </ul>
          </article>
        </section>
      )}
      {tab === "capacity" && (
        <article className="panel table-panel">
          <div className="panel-head">
            <div>
              <h3>ظرفیت و پیشرفت محصولی</h3>
              <p>
                پیشرفت از فرم‌های تولید ثبت‌شده جمع می‌شود؛ ظرفیت واقعی بعد از
                ثبت استاندارد نفر–محصول نمایش داده خواهد شد.
              </p>
            </div>
            <button
              type="button"
              className="row-edit"
              onClick={() => onNavigate("performance")}
            >
              عملکرد نفر-محصول
            </button>
          </div>
          <div className="progress-list">
            {activePlans.map((plan) => {
              const done = producedFor(plan);
              const ratio = plan.targetCount
                ? Math.min(100, Math.round((done / plan.targetCount) * 100))
                : 0;
              return (
                <div className="progress-row" key={plan.id}>
                  <span>{plan.productName}</span>
                  <div className="progress-track">
                    <i style={{ width: `${ratio}%` }} />
                  </div>
                  <b>{ratio}٪</b>
                </div>
              );
            })}
          </div>
        </article>
      )}
      {tab === "mrp" && (
        <article className="panel table-panel">
          <div className="panel-head">
            <div>
              <h3>نیاز مواد MRP از BOM فعال</h3>
              <p>
                پیش‌فرض، تجمیع همه برنامه‌های فعال است؛ با فیلتر زیر می‌توانید
                نیاز یک برنامه را جداگانه ببینید.
              </p>
            </div>
            <button
              type="button"
              className="row-edit"
              onClick={() => onNavigate("material-needs")}
            >
              باز کردن ریز MRP
            </button>
          </div>
          <div className="fields two">
            <label>
              برنامه مورد بررسی
              <select
                value={mrpPlanFilter}
                onChange={(event) => setMrpPlanFilter(event.target.value)}
              >
                <option value="all">تجمیع همه برنامه‌های فعال</option>
                {activePlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.planCode} · {plan.productName} ·{" "}
                    {formatNumber(plan.targetCount)} عدد
                  </option>
                ))}
              </select>
            </label>
            <div className="form-hint">
              {mrpPlanFilter === "all"
                ? `${formatNumber(activePlans.length)} برنامه فعال در محاسبه هستند.`
                : "نیاز و کسری فقط برای برنامه انتخاب‌شده محاسبه می‌شود."}
            </div>
          </div>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>محصول</th>
                  <th>قلم BOM</th>
                  <th>نیاز برنامه</th>
                  <th>موجودی</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {materialNeeds.length ? (
                  materialNeeds.slice(0, 120).map((row, index) => (
                    <tr key={`${row.plan.id}-${row.line.id}-${index}`}>
                      <td>{row.plan.productName}</td>
                      <td>
                        <b>{row.line.itemName}</b>
                        <small className="table-subline">{row.line.unit}</small>
                      </td>
                      <td>{formatNumber(row.needed)}</td>
                      <td>{formatNumber(row.onHand)}</td>
                      <td>
                        <span
                          className={`status ${row.shortage ? "pending" : "done"}`}
                        >
                          {row.shortage
                            ? `${formatNumber(row.shortage)} کسری`
                            : "کافی"}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="empty-cell">
                      برای محاسبه، برنامه فعال و BOM دارای مقدار مصرف لازم است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      )}
    </section>
  );
}

function ProgressView({
  plans,
  records,
}: {
  plans: ProductionPlanRecord[];
  records: WorkflowRecord[];
}) {
  const today = toJalaliString(new Date());
  const rows = plans
    .filter((plan) => plan.status === "active")
    .map((plan) => {
      const planRecords = records.filter(
        (record) =>
          record.formType === "production" && record.planId === plan.id,
      );
      const completed = planRecords.reduce(
        (sum, record) =>
          sum + Number(record.acceptedCount) + Number(record.repairedCount),
        0,
      );
      const scrap = planRecords.reduce(
        (sum, record) => sum + Number(record.scrapCount),
        0,
      );
      const todayCompleted = planRecords
        .filter((record) => record.workDate === today)
        .reduce(
          (sum, record) =>
            sum + Number(record.acceptedCount) + Number(record.repairedCount),
          0,
        );
      const percent = plan.targetCount
        ? Math.min(100, Math.round((completed / plan.targetCount) * 1000) / 10)
        : 0;
      return {
        plan,
        completed,
        scrap,
        todayCompleted,
        percent,
        remaining: Math.max(0, plan.targetCount - completed),
      };
    });
  const totalTarget = rows.reduce(
    (sum, item) => sum + item.plan.targetCount,
    0,
  );
  const totalCompleted = rows.reduce((sum, item) => sum + item.completed, 0);
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">ثبت آقای یزدان در برابر هدف مدیر کارخانه</p>
          <h1>پیشرفت برنامه‌های تولید</h1>
          <p className="muted">
            فقط «ثبت تولید روزانه» در این گزارش جمع می‌شود؛ BOM در این مرحله
            دخالتی ندارد.
          </p>
        </div>
        <span className="revision-chip">
          تا امروز: {normalizeJalaliDate(today)}
        </span>
      </div>
      <div className="warehouse-kpis">
        <article className="panel">
          <span>هدف برنامه‌ها</span>
          <strong>{formatNumber(totalTarget)}</strong>
          <small>جمع برنامه‌های فعال</small>
        </article>
        <article className="panel">
          <span>تولید قابل قبول تجمعی</span>
          <strong>{formatNumber(totalCompleted)}</strong>
          <small>
            {totalTarget
              ? `${Math.round((totalCompleted / totalTarget) * 100)}٪ تحقق کل`
              : "بدون برنامه"}
          </small>
        </article>
        <article className="panel">
          <span>مانده کل برنامه</span>
          <strong>
            {formatNumber(Math.max(0, totalTarget - totalCompleted))}
          </strong>
          <small>براساس ثبت‌های روزانه سرپرست تولید</small>
        </article>
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>مقایسه هر محصول با برنامه اصلی</h3>
            <p>
              هر ردیف برنامه مستقلاً جمع می‌شود و پایان ماه قابل مقایسه است.
            </p>
          </div>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>برنامه / محصول</th>
                <th>هدف</th>
                <th>امروز</th>
                <th>تجمعی قابل قبول</th>
                <th>مانده</th>
                <th>ضایعات</th>
                <th>تحقق</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map(
                  ({
                    plan,
                    completed,
                    scrap,
                    todayCompleted,
                    remaining,
                    percent,
                  }) => (
                    <tr key={plan.id}>
                      <td>
                        <b>{plan.productName}</b>
                        <small className="table-subline">
                          {plan.planCode} · {plan.planMonth}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      <td className="green-text">
                        {formatNumber(todayCompleted)}
                      </td>
                      <td className="green-text">{formatNumber(completed)}</td>
                      <td>{formatNumber(remaining)}</td>
                      <td className="red-text">{formatNumber(scrap)}</td>
                      <td>
                        <div className="progress">
                          <i style={{ width: `${percent}%` }} />
                        </div>
                        <small>{percent.toLocaleString("fa-IR")}٪</small>
                      </td>
                    </tr>
                  ),
                )
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    ابتدا برنامه ماهانه ثبت کنید؛ سپس ثبت‌های روزانه آقای یزدان
                    این جدول را تکمیل می‌کند.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}

function ProductionDossierView({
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
  const [selectedOrderId, setSelectedOrderId] = useState(
    activeOrders[0]?.id || "",
  );
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!visibleOrders.some((order) => order.id === selectedOrderId))
      setSelectedOrderId(visibleOrders[0]?.id || "");
  }, [visibleOrders, selectedOrderId]);
  const filteredOrders = visibleOrders.filter((order) =>
    `${order.orderCode} ${order.planCode} ${order.productName} ${order.responsibleName}`.includes(
      query.trim(),
    ),
  );
  const order =
    visibleOrders.find((item) => item.id === selectedOrderId) ||
    filteredOrders[0] ||
    visibleOrders[0];
  if (!order)
    return (
      <section>
        <div className="welcome-row compact">
          <div>
            <p className="eyebrow">زنجیره یکپارچه برنامه تا خروج کارخانه</p>
            <h1>{showArchive ? "آرشیو پرونده تولید" : "پرونده تولید"}</h1>
            <p className="muted">
              {showArchive
                ? "پرونده بسته یا لغوشده‌ای در آرشیو نیست."
                : "برای تشکیل پرونده، ابتدا از برنامه ماهانه یک ابلاغ اجرایی فعال صادر کنید."}
            </p>
          </div>
          <span className="revision-chip">بدون پرونده</span>
        </div>
        <article className="panel empty-state">
          <h3>
            {showArchive ? "آرشیو خالی است" : "دستور اجرایی فعالی وجود ندارد"}
          </h3>
          <p>
            پرونده تولید محل ورود اطلاعات نیست؛ اطلاعات آن با کد ابلاغ از
            فرم‌های تولید، QC، انبار، بسته‌بندی و خروج کارخانه جمع می‌شود.
          </p>
        </article>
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
        ? `${revision.bomName || `BOM ${revision.revisionNo}`} · نسخه ${revision.revisionNo}`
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
            {order.orderCode}
          </h1>
          <p className="muted">
            تمام ثبت‌های مرتبط با این دستور بدون ورود دوباره اطلاعات در یک نمای
            مدیریتی جمع شده‌اند.
          </p>
        </div>
        <span className="revision-chip">
          {completedStages} از {stages.length} مرحله
        </span>
      </div>
      <div className="dossier-layout">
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
              جاری ({activeOrders.length})
            </button>
            <button
              type="button"
              className={showArchive ? "row-edit" : "secondary"}
              onClick={() => setShowArchive(true)}
            >
              آرشیو ({archivedOrders.length})
            </button>
          </div>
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
              className={item.id === order.id ? "active" : ""}
              onClick={() => setSelectedOrderId(item.id)}
            >
              <b>{item.productName}</b>
              <span>{item.orderCode}</span>
              <small>
                {item.workDate} · {item.responsibleName}
              </small>
            </button>
          ))}
        </aside>
        <div className="dossier-main">
          <div className="warehouse-kpis">
            <article className="panel">
              <span>هدف دستور</span>
              <strong>{formatNumber(order.targetCount)}</strong>
              <small>{plan?.planMonth || "ماه نامشخص"}</small>
            </article>
            <article className="panel">
              <span>تولید قابل قبول</span>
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
              <small>{order.workDate}</small>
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
                  <i>{stage.done ? "✓" : index + 1}</i>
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
              <table>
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
                        <td>{normalizeJalaliDate(event.date)}</td>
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
              </table>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

function PerformanceReviewView({
  records,
  currentUser,
  onChanged,
}: {
  records: ModuleRecord[];
  currentUser: FactoryUser;
  onChanged: () => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const canReview =
    currentUser.roleTitle.includes("مدیر تولید") ||
    currentUser.roleTitle.includes("سرپرست تولید");
  const performanceRecords = records.filter(
    (record) => Number(record.performanceMaxPerHour) > 0,
  );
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
    const effectiveHours = Number(record.actualMinutes || 0) / 60;
    const output = Number(record.healthyCount || 0);
    const minimum = Number(record.performanceMinPerHour || 0) * effectiveHours;
    const maximum = Number(record.performanceMaxPerHour || 0) * effectiveHours;
    const result =
      output < minimum
        ? "کمتر از حداقل"
        : output > maximum
          ? "بالاتر از حداکثر"
          : "داخل بازه";
    return { output, minimum, maximum, result };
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
    <section>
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
            <h3>کارپوشه تأیید عملکرد</h3>
            <p>
              حداقل و حداکثر از رکوردهای تاریخی استخراج شده‌اند؛ نتیجه خودکار
              فقط پیشنهاد است.
            </p>
          </div>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>پرسنل / ماژول</th>
                <th>ساعت مفید</th>
                <th>استاندارد ساعتی</th>
                <th>خروجی قابل محاسبه</th>
                <th>بازه مجاز این ثبت</th>
                <th>نتیجه پیشنهادی</th>
                <th>تأیید سرپرست</th>
              </tr>
            </thead>
            <tbody>
              {performanceRecords.length ? (
                performanceRecords.map((record) => {
                  const evaluation = resultFor(record);
                  return (
                    <tr key={record.id}>
                      <td>{record.workDate}</td>
                      <td>
                        <b>{record.operatorName}</b>
                        <small className="table-subline">
                          {record.moduleName}
                        </small>
                      </td>
                      <td>{formatNumber(record.actualMinutes)} دقیقه</td>
                      <td>
                        {formatNumber(record.performanceMinPerHour)} تا{" "}
                        {formatNumber(record.performanceMaxPerHour)}
                      </td>
                      <td className="green-text">
                        {formatNumber(evaluation.output)}
                      </td>
                      <td>
                        {formatNumber(Math.round(evaluation.minimum))} تا{" "}
                        {formatNumber(Math.round(evaluation.maximum))}
                      </td>
                      <td
                        className={
                          evaluation.result === "داخل بازه"
                            ? "green-text"
                            : "red-text"
                        }
                      >
                        {evaluation.result}
                      </td>
                      <td>
                        <span
                          className={
                            record.performanceState === "approved"
                              ? "badge green"
                              : record.performanceState === "returned"
                                ? "badge red"
                                : "badge blue"
                          }
                        >
                          {stateLabel(record.performanceState)}
                        </span>
                        {record.supervisorReviewName && (
                          <small className="table-subline">
                            {record.supervisorReviewName}
                          </small>
                        )}
                        {canReview &&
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
                  <td colSpan={8} className="empty-cell">
                    هنوز ثبت ماژولی با استاندارد عملکرد وجود ندارد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>جمع‌بندی پیشنهادی پاداش و کسری</h3>
            <p>
              فقط ثبت‌های تأییدشدهٔ سرپرست وارد این جدول می‌شوند. این گزارش مبلغ
              حقوق محاسبه نمی‌کند.
            </p>
          </div>
          <span className="badge amber">نیازمند تصمیم مدیریت</span>
        </div>
        <div className="responsive-table">
          <table>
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
          </table>
        </div>
      </article>
    </section>
  );
}

function LotTraceabilityView() {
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
  const load = useCallback(async (lot = "") => {
    setLoading(true);
    setError("");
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
      if (!response.ok) throw new Error(data.error || "گزارش Lot دریافت نشد.");
      setRecentLots(data.recentLots ?? []);
      setTrace(data.trace ?? null);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "گزارش Lot دریافت نشد.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const lot = new URLSearchParams(window.location.search).get("lot") || "";
    if (lot) setQuery(lot);
    void load(lot);
  }, [load]);
  const search = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (query.trim()) await load(query.trim());
  };
  const exportExcel = async () => {
    if (!trace) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        trace.events.map((event) => ({
          مرحله: event.stage,
          تاریخ: event.date,
          شرح: event.title,
          جزئیات: event.detail,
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
        </div>
        {trace && (
          <button type="button" className="secondary" onClick={exportExcel}>
            خروجی Excel
          </button>
        )}
      </div>
      <form className="panel report-product-filter" onSubmit={search}>
        <label>
          شماره Lot
          <input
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
        <small>
          آخرین Lotها:{" "}
          {recentLots
            .slice(0, 6)
            .map((row) => row.lot)
            .join("، ") || "هنوز Lot ثبت نشده است."}
        </small>
      </form>
      {error && <div className="form-error">{error}</div>}
      {trace && (
        <>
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
                <p>رویدادها بر اساس مرحله واقعی کارخانه مرتب شده‌اند.</p>
              </div>
              <span className="badge blue">
                {formatNumber(trace.events.length)} رویداد
              </span>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>مرحله</th>
                    <th>تاریخ</th>
                    <th>سند / شرح</th>
                    <th>تعداد</th>
                    <th>Lot</th>
                    <th>کاربر</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.events.length ? (
                    trace.events.map((event) => (
                      <tr key={event.id}>
                        <td>
                          <span className="status active">{event.stage}</span>
                        </td>
                        <td>{normalizeJalaliDate(event.date)}</td>
                        <td>
                          <b>{event.title}</b>
                          <small className="table-subline">
                            {event.detail}
                          </small>
                        </td>
                        <td>
                          {formatNumber(event.quantity)} {event.unit}
                        </td>
                        <td>{event.lot || "—"}</td>
                        <td>{event.user || "—"}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="empty-cell">
                        برای این Lot رویداد متصلی پیدا نشد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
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
              <table>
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
              </table>
            </div>
          </article>
        </>
      )}
    </section>
  );
}

function InventoryCountsView({
  warehouses,
  onChanged,
}: {
  warehouses: Warehouse[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const [counts, setCounts] = useState<InventoryCount[]>([]);
  const [lines, setLines] = useState<InventoryCountLine[]>([]);
  const [history, setHistory] = useState<InventoryCountHistory[]>([]);
  const [recordWarehouseIds, setRecordWarehouseIds] = useState<string[]>([]);
  const [approveWarehouseIds, setApproveWarehouseIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<
    Record<string, { actualQty: string; notes: string }>
  >({});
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
  useEffect(() => {
    setDraft(
      Object.fromEntries(
        selectedLines.map((line) => [
          line.id,
          {
            actualQty: line.actualQty === null ? "" : String(line.actualQty),
            notes: line.notes || "",
          },
        ]),
      ),
    );
  }, [selectedLines]);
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
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/inventory-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          warehouseId: form.get("warehouseId"),
          countDate: form.get("countDate"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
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
      applyData(data);
      setSelectedId(data.counts?.[0]?.id || "");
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
      const response = await fetch("/api/inventory-counts", {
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
      });
      const data = (await response.json()) as {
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
      applyData(data);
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
      const response = await fetch("/api/inventory-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh", countId: selected.id }),
      });
      const data = (await response.json()) as {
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
      title:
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
      const response = await fetch("/api/inventory-counts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, countId: selected.id, comment }),
      });
      const data = (await response.json()) as {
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
      applyData(data);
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
            onClick={() => window.print()}
            disabled={!selected}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      {creatableWarehouses.length > 0 && (
        <form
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
        </form>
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
              <span>ردیف‌های فرم</span>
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
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>
                  {selected.countNo} · {selected.warehouseName}
                </h3>
                <p>
                  {selected.countDate} · ایجادکننده: {selected.createdByName} ·
                  برای موجودی صفر نیز عدد ۰ وارد کنید.
                </p>
              </div>
              <span
                className={`badge ${selected.status === "approved" ? "green" : selected.status === "returned" ? "red" : "blue"}`}
              >
                {statusLabel(selected.status)}
              </span>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>کالا / کد</th>
                    <th>Lot</th>
                    <th>واحد</th>
                    <th>موجودی سیستم</th>
                    <th>شمارش واقعی</th>
                    <th>مغایرت</th>
                    <th>توضیح ردیف</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedLines.map((line) => {
                    const actual = draft[line.id]?.actualQty ?? "";
                    const liveVariance =
                      actual === ""
                        ? null
                        : Number(actual) - Number(line.systemQty);
                    return (
                      <tr key={line.id}>
                        <td>
                          <b>{line.itemName}</b>
                          <small className="table-subline">
                            {line.barcode || "بدون کد"}
                          </small>
                        </td>
                        <td>{line.lotNumber || "—"}</td>
                        <td>{line.unit}</td>
                        <td>
                          {showComparison ? (
                            formatNumber(line.systemQty)
                          ) : (
                            <span className="muted">پس از ارسال</span>
                          )}
                        </td>
                        <td>
                          {editable ? (
                            <input
                              className="count-input"
                              type="number"
                              min="0"
                              step="any"
                              value={actual}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  [line.id]: {
                                    actualQty: event.target.value,
                                    notes: current[line.id]?.notes || "",
                                  },
                                }))
                              }
                              aria-label={`موجودی واقعی ${line.itemName}`}
                            />
                          ) : line.actualQty === null ? (
                            "ثبت نشده"
                          ) : (
                            formatNumber(line.actualQty)
                          )}
                        </td>
                        <td
                          className={
                            Number(liveVariance ?? line.varianceQty) < 0
                              ? "red-text"
                              : Number(liveVariance ?? line.varianceQty) > 0
                                ? "green-text"
                                : ""
                          }
                        >
                          {showComparison &&
                          (line.actualQty !== null || liveVariance !== null)
                            ? formatNumber(liveVariance ?? line.varianceQty)
                            : "—"}
                        </td>
                        <td>
                          {editable ? (
                            <input
                              value={draft[line.id]?.notes || ""}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  [line.id]: {
                                    actualQty:
                                      current[line.id]?.actualQty || "",
                                    notes: event.target.value,
                                  },
                                }))
                              }
                              placeholder="اختیاری"
                            />
                          ) : (
                            line.notes || "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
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
          </article>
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
              <table>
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
                        <td>{normalizeJalaliDate(row.createdAt)}</td>
                        <td>{row.action}</td>
                        <td>{row.createdByName}</td>
                        <td>{row.detail}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {(error || message) && (
        <div className={error ? "form-error" : "profile-success"}>
          {error || message}
        </div>
      )}
      {dialogNode}
    </section>
  );
}

function ConsumptionVarianceView() {
  const [orders, setOrders] = useState<ConsumptionVarianceOrder[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [report, setReport] = useState<ConsumptionVarianceReport | null>(null);
  const [stage, setStage] = useState<"all" | "assembly" | "packaging">("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (orderId = "") => {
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
      setOrders(data.orders || []);
      setSelectedId(data.selectedId || "");
      setReport(data.report || null);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "گزارش انحراف مصرف دریافت نشد.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const statusLabel: Record<ConsumptionVarianceRow["status"], string> = {
    balanced: "مطابق استاندارد",
    over: "اضافه‌مصرف",
    under: "کمتر از استاندارد",
    missing_actual: "مصرف ثبت نشده",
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
            disabled={!report}
          >
            خروجی Excel
          </button>
          <button
            className="secondary"
            onClick={() => window.print()}
            disabled={!report}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <article className="panel variance-filter">
        <label>
          دستور تولید
          <select
            value={selectedId}
            onChange={(event) => {
              setSelectedId(event.target.value);
              void load(event.target.value);
            }}
          >
            <option value="">انتخاب دستور تولید</option>
            {orders.map((order) => (
              <option key={order.id} value={order.id}>
                {order.orderCode} · {order.productName} · BOM{" "}
                {order.bomRevisionNo} · {order.workDate}
              </option>
            ))}
          </select>
        </label>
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
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">همه وضعیت‌ها</option>
            <option value="over">اضافه‌مصرف</option>
            <option value="under">کمتر از استاندارد</option>
            <option value="missing_actual">مصرف ثبت نشده</option>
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
      {error && <div className="form-error">{error}</div>}
      {report && (
        <>
          <article className="panel variance-order">
            <div>
              <span>دستور / محصول</span>
              <b>
                {report.order.orderCode} · {report.order.productName}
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
                    : "green-text"
                }
              >
                {formatNumber(report.summary.over + report.summary.under)}
              </strong>
              <small>
                {formatNumber(report.summary.over)} اضافه ·{" "}
                {formatNumber(report.summary.under)} کسری
              </small>
            </article>
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>ریز انحراف مواد و قطعات</h3>
                <p>
                  مقادیر مستقیماً از BOM انتخاب‌شده همان دستور و مصرف‌های متصل
                  به آن خوانده می‌شوند.
                </p>
              </div>
              <span
                className={`badge ${report.summary.over || report.summary.under ? "amber" : "green"}`}
              >
                {formatNumber(visibleRows.length)} ردیف
              </span>
            </div>
            <div className="responsive-table">
              <table>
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
                            {row.section || "—"}
                          </small>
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
                          {row.perUnitQty
                            ? `${formatNumber(row.perUnitQty)} ${row.unit}`
                            : row.bomQuantity || "تعریف نشده"}
                        </td>
                        <td>{formatNumber(row.basisQty)} عدد</td>
                        <td>
                          {row.status === "unconfigured" ||
                          row.status === "no_basis"
                            ? "—"
                            : `${formatNumber(row.standardQty)} ${row.unit}`}
                        </td>
                        <td>
                          {formatNumber(row.actualQty)} {row.unit}
                        </td>
                        <td
                          className={
                            row.varianceQty > 0
                              ? "red-text"
                              : row.varianceQty < 0
                                ? "green-text"
                                : ""
                          }
                        >
                          {row.status === "no_basis"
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
              </table>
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
                      {row.quantity} {row.unit} · {row.section || "بدون گروه"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function MonthlyClosingView({ onChanged }: { onChanged: () => Promise<void> }) {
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
  const load = useCallback(async (month = "") => {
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
        closings?: MonthlyClosing[];
        history?: MonthlyClosingHistory[];
        permissions?: { canClose: boolean };
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "گزارش ماهانه دریافت نشد.");
      setMonths(data.months || []);
      setSelectedMonth(data.selectedMonth || "");
      setReport(data.report || null);
      setClosings(data.closings || []);
      setHistory(data.history || []);
      setCanClose(Boolean(data.permissions?.canClose));
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "گزارش ماهانه دریافت نشد.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const currentClosing = closings.find(
    (row) => row.planMonth === selectedMonth,
  );
  const submitClose = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!report) return;
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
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
        closings?: MonthlyClosing[];
        history?: MonthlyClosingHistory[];
        permissions?: { canClose: boolean };
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ماه بسته نشد.");
      setReport(data.report || null);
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
      closings?: MonthlyClosing[];
      history?: MonthlyClosingHistory[];
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "ماه بازگشایی نشد.");
      return;
    }
    setReport(data.report || null);
    setClosings(data.closings || []);
    setHistory(data.history || []);
    setMessage("ماه با ثبت علت بازگشایی شد.");
    await onChanged();
  };
  const exportMonth = async () => {
    if (!report) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        report.rows.map((row) => ({
          محصول: row.productName,
          برنامه: row.target,
          تولید: row.production,
          تزریق_سالم: row.injectionAccepted,
          بسته_بندی: row.packed,
          محصول_نهایی: row.finalReceived,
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
      `BPA-Month-${selectedMonth.replaceAll("/", "-")}.xlsx`,
    );
  };
  const varianceExists = Boolean(
    report?.rows.some(
      (row) =>
        row.remaining > 0 ||
        row.packed !== row.production ||
        row.finalReceived !== row.packed,
    ),
  );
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
            disabled={!report}
          >
            خروجی Excel
          </button>
          <button className="secondary" onClick={() => window.print()}>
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
              <span>تولید قابل قبول</span>
              <strong>{formatNumber(report.totals.production || 0)}</strong>
              <small>
                بسته‌بندی: {formatNumber(report.totals.packed || 0)}
              </small>
            </article>
            <article className="panel">
              <span>محصول نهایی</span>
              <strong>{formatNumber(report.totals.finalReceived || 0)}</strong>
              <small>دریافت‌شده در انبار</small>
            </article>
            <article className="panel">
              <span>کل ضایعات</span>
              <strong>{formatNumber(report.totals.scrap || 0)}</strong>
              <small>تزریق، مونتاژ و بسته‌بندی</small>
            </article>
          </div>
          <div className="monthly-blockers">
            <article
              className={`panel ${report.blockers.pendingQc ? "blocked" : "clear"}`}
            >
              <b>{formatNumber(report.blockers.pendingQc)}</b>
              <span>بچ QC باز</span>
            </article>
            <article
              className={`panel ${report.blockers.openNcr ? "blocked" : "clear"}`}
            >
              <b>{formatNumber(report.blockers.openNcr)}</b>
              <span>NCR باز</span>
            </article>
            <article
              className={`panel ${report.blockers.openCleanroom ? "blocked" : "clear"}`}
            >
              <b>{formatNumber(report.blockers.openCleanroom)}</b>
              <span>درخواست کلین‌روم باز</span>
            </article>
            <article className="panel warning">
              <b>{formatNumber(report.warnings.lowStock)}</b>
              <span>هشدار حداقل موجودی</span>
            </article>
            <article className="panel warning">
              <b>{formatNumber(report.warnings.openPurchases)}</b>
              <span>خرید باز</span>
            </article>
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
              <table>
                <thead>
                  <tr>
                    <th>محصول</th>
                    <th>برنامه</th>
                    <th>تولید</th>
                    <th>تزریق سالم / ضایعات</th>
                    <th>بسته‌بندی / ضایعات</th>
                    <th>محصول نهایی</th>
                    <th>مانده</th>
                    <th>تحقق</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.productName}>
                      <td>
                        <b>{row.productName}</b>
                      </td>
                      <td>{formatNumber(row.target)}</td>
                      <td>
                        {formatNumber(row.production)}
                        <small className="table-subline">
                          ضایعات {formatNumber(row.productionScrap)}
                        </small>
                      </td>
                      <td>
                        {formatNumber(row.injectionAccepted)} /{" "}
                        <span className="red-text">
                          {formatNumber(row.injectionScrap)}
                        </span>
                      </td>
                      <td>
                        {formatNumber(row.packed)} /{" "}
                        <span className="red-text">
                          {formatNumber(row.packagingScrap)}
                        </span>
                      </td>
                      <td>{formatNumber(row.finalReceived)}</td>
                      <td className={row.remaining ? "red-text" : "green-text"}>
                        {formatNumber(row.remaining)}
                      </td>
                      <td>{row.achievement.toLocaleString("fa-IR")}٪</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
              <table>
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
              </table>
            </div>
          </article>
          {canClose && currentClosing?.status === "closed" ? (
            <article className="panel monthly-close-action">
              <div>
                <h3>ماه بسته است</h3>
                <p>
                  {currentClosing.closedByName} ·{" "}
                  {normalizeJalaliDate(currentClosing.closedAt)}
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
              <form
                className="panel monthly-close-form no-print"
                onSubmit={submitClose}
              >
                <div className="panel-head">
                  <div>
                    <h3>تأیید بستن ماه</h3>
                    <p>
                      {report.readyToClose
                        ? "کارهای کنترلی باز وجود ندارد."
                        : "ابتدا بچ‌های QC، NCR و درخواست‌های کلین‌روم را ببندید."}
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
                    disabled={saving || !report.readyToClose}
                  >
                    {saving ? "در حال بستن…" : "بستن قطعی ماه"}
                  </button>
                </div>
              </form>
            )
          )}
        </>
      )}
      {(error || message) && (
        <div className={error ? "form-error" : "profile-success"}>
          {error || message}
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
            <table>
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
                      <td>{normalizeJalaliDate(row.createdAt)}</td>
                      <td>
                        {row.action === "closed" ? "بستن ماه" : "بازگشایی"}
                      </td>
                      <td>{row.createdByName}</td>
                      <td>{row.detail}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </article>
      )}
      {dialogNode}
    </section>
  );
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- retained temporarily while management reports use the replacement view
function ReportsView({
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
  const productRecords = reportProduct
    ? records.filter((record) => record.productName === reportProduct)
    : records;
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
      minutes: sum.minutes + record.actualMinutes,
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
        current.minutes += record.actualMinutes;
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
    (request) => !["received", "rejected"].includes(request.status),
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
      ["نفر-ساعت ثبت‌شده", (totals.minutes / 60).toFixed(1)],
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
        "نفر-ساعت واقعی",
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
      XLSX.utils.aoa_to_sheet(rows),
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
          <small>{formatNumber(movements.length)} گردش انبار ثبت‌شده</small>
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
          <table>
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
                          {plan.planCode} · {plan.planMonth}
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
                        {currentUser.roleTitle.includes("مدیر تولید") &&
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
          </table>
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
          <table>
            <thead>
              <tr>
                <th>ماژول</th>
                <th>تعداد قابل قبول</th>
                <th>تعداد تعمیری</th>
                <th>تعمیری اصلاح‌شده</th>
                <th>مرجوعی ماژول قبل</th>
                <th>نفر–ساعت واقعی</th>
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
          </table>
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
          <table>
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
                    <td>{normalizeJalaliDate(correction.createdAt)}</td>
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
          </table>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}

type ManagementReportTab =
  | "production"
  | "injection"
  | "quality"
  | "inventory"
  | "performance"
  | "audit";

function ManagementReportsView({
  records,
  plans,
  workflowRecords,
  items,
  movements,
  purchaseRequests,
  warehouses,
  initialTab = "production",
}: {
  records: ModuleRecord[];
  plans: ProductionPlanRecord[];
  workflowRecords: WorkflowRecord[];
  items: InventoryItem[];
  movements: InventoryMovement[];
  purchaseRequests: PurchaseRequest[];
  warehouses: Warehouse[];
  initialTab?: ManagementReportTab;
}) {
  const [tab, setTab] = useState<ManagementReportTab>(initialTab);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [product, setProduct] = useState("");
  const [person, setPerson] = useState("");
  const [injectionRequests, setInjectionRequests] = useState<
    InjectionMaterialRequest[]
  >([]);
  const [inspections, setInspections] = useState<QcInspection[]>([]);
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const tabs: Array<{ id: ManagementReportTab; label: string; hint: string }> =
    [
      {
        id: "production",
        label: "برنامه و تولید",
        hint: "هدف، تولید، مانده و تحقق",
      },
      { id: "injection", label: "تزریق", hint: "دستگاه، قالب و مواد" },
      { id: "quality", label: "کیفیت و NCR", hint: "قبول، رد و عدم انطباق" },
      {
        id: "inventory",
        label: "انبار و خرید",
        hint: "گردش، کسری و درخواست باز",
      },
      {
        id: "performance",
        label: "عملکرد پرسنل",
        hint: "ساعت مفید و بازه استاندارد",
      },
      { id: "audit", label: "تاریخچه ممیزی", hint: "کاربر، زمان و تغییر" },
    ];
  useEffect(() => {
    void (async () => {
      const [injectionResponse, qcResponse, ncrResponse] = await Promise.all([
        fetch("/api/injection-material-requests", { cache: "no-store" }),
        fetch("/api/qc-inspections", { cache: "no-store" }),
        fetch("/api/nonconformities", { cache: "no-store" }),
      ]);
      if (injectionResponse.ok)
        setInjectionRequests(
          (
            (await injectionResponse.json()) as {
              requests?: InjectionMaterialRequest[];
            }
          ).requests ?? [],
        );
      if (qcResponse.ok)
        setInspections(
          ((await qcResponse.json()) as { inspections?: QcInspection[] })
            .inspections ?? [],
        );
      if (ncrResponse.ok)
        setNcrs(
          ((await ncrResponse.json()) as { ncrs?: Nonconformity[] }).ncrs ?? [],
        );
    })();
  }, []);
  useEffect(() => {
    if (tab !== "audit" || auditEvents.length) return;
    void (async () => {
      const response = await fetch("/api/audit-log", { cache: "no-store" });
      if (response.ok)
        setAuditEvents(
          ((await response.json()) as { events?: AuditEvent[] }).events || [],
        );
    })();
  }, [tab, auditEvents.length]);
  const inRange = (value: string) => {
    const date = normalizeJalaliDate(value);
    return (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
  };
  const products = Array.from(
    new Set(
      [
        ...plans.map((row) => row.productName),
        ...workflowRecords.map((row) => row.productName),
        ...records.map((row) => row.productName),
        ...inspections.map((row) => row.productName),
      ].filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b, "fa"));
  const people = Array.from(
    new Set(records.map((row) => row.operatorName).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, "fa"));
  const filteredWorkflow = workflowRecords.filter(
    (row) =>
      inRange(row.workDate || row.createdAt) &&
      (!product || row.productName === product),
  );
  const filteredModules = records.filter(
    (row) =>
      inRange(row.workDate || row.createdAt) &&
      (!product || row.productName === product) &&
      (!person || row.operatorName === person),
  );
  const productionRows = plans
    .filter(
      (row) =>
        row.status === "active" && (!product || row.productName === product),
    )
    .map((plan) => {
      const related = filteredWorkflow.filter(
        (row) => row.planId === plan.id && row.formType === "production",
      );
      const actual = related.reduce(
        (sum, row) =>
          sum + Number(row.acceptedCount) + Number(row.repairedCount),
        0,
      );
      const scrap = related.reduce(
        (sum, row) => sum + Number(row.scrapCount),
        0,
      );
      return {
        plan,
        actual,
        scrap,
        remaining: Math.max(0, Number(plan.targetCount) - actual),
        achievement: Number(plan.targetCount)
          ? Math.round((actual / Number(plan.targetCount)) * 1000) / 10
          : 0,
      };
    });
  const productionTotals = productionRows.reduce(
    (sum, row) => ({
      target: sum.target + Number(row.plan.targetCount),
      actual: sum.actual + row.actual,
      scrap: sum.scrap + row.scrap,
    }),
    { target: 0, actual: 0, scrap: 0 },
  );
  const injectionRows = filteredWorkflow.filter(
    (row) => row.formType === "injection",
  );
  const materialRows = injectionRequests.filter((row) =>
    inRange(row.requestDate || row.createdAt),
  );
  const qualityRows = inspections.filter(
    (row) =>
      inRange(row.productionDate || row.inspectedAt) &&
      (!product || row.productName === product),
  );
  const qualityNcrs = ncrs.filter(
    (row) =>
      inRange(row.createdAt) && (!product || row.productName === product),
  );
  const lowStock = items.filter(
    (row) =>
      Number(row.minQty) > 0 && Number(row.currentQty) <= Number(row.minQty),
  );
  const openPurchases = purchaseRequests.filter(
    (row) => !["received", "rejected"].includes(row.status),
  );
  const performanceRows = filteredModules.map((row) => {
    const hours = Number(row.actualMinutes) / 60;
    const output = Number(row.healthyCount);
    const minimum = hours * Number(row.performanceMinPerHour);
    const maximum = hours * Number(row.performanceMaxPerHour);
    const result =
      !row.performanceMinPerHour || !row.performanceMaxPerHour
        ? "بدون استاندارد"
        : output < minimum
          ? "کمتر از حداقل"
          : output > maximum
            ? "بالاتر از حداکثر"
            : "داخل بازه";
    return { row, hours, output, minimum, maximum, result };
  });
  const exportRows = async () => {
    const XLSX = await loadXlsx();
    const rows: (string | number)[][] =
      tab === "production"
        ? [
            ["برنامه", "محصول", "هدف", "تولید", "مانده", "ضایعات", "تحقق٪"],
            ...productionRows.map((row) => [
              row.plan.planCode,
              row.plan.productName,
              row.plan.targetCount,
              row.actual,
              row.remaining,
              row.scrap,
              row.achievement,
            ]),
          ]
        : tab === "injection"
          ? [
              [
                "تاریخ",
                "دستگاه",
                "قالب",
                "قطعه",
                "ماده",
                "Lot",
                "سالم",
                "ضایعات",
              ],
              ...injectionRows.map((row) => [
                row.workDate,
                row.machineCode,
                row.moldCode,
                row.moduleName || row.productName,
                row.materialName,
                row.materialLot,
                row.acceptedCount,
                row.scrapCount,
              ]),
            ]
          : tab === "quality"
            ? [
                [
                  "شماره",
                  "تاریخ",
                  "محصول",
                  "مرحله",
                  "Lot",
                  "نمونه",
                  "قبول",
                  "رد",
                  "نتیجه",
                ],
                ...qualityRows.map((row) => [
                  row.inspectionNo,
                  row.productionDate,
                  row.productName,
                  row.stage,
                  row.lotNumber,
                  row.sampleSize,
                  row.acceptedQty,
                  row.rejectedQty,
                  row.result,
                ]),
              ]
            : tab === "inventory"
              ? [
                  [
                    "انبار",
                    "کالا",
                    "Lot",
                    "موجودی",
                    "حداقل",
                    "سفارش پیشنهادی",
                    "واحد",
                  ],
                  ...items.map((row) => [
                    warehouses.find(
                      (warehouse) => warehouse.id === row.warehouseId,
                    )?.name || row.warehouseId,
                    row.itemName,
                    row.lotNumber,
                    row.currentQty,
                    row.minQty,
                    row.reorderQty,
                    row.unit,
                  ]),
                ]
              : tab === "performance"
                ? [
                    [
                      "تاریخ",
                      "پرسنل",
                      "محصول",
                      "ماژول",
                      "ساعت مفید",
                      "خروجی",
                      "حداقل",
                      "حداکثر",
                      "نتیجه",
                      "تأیید",
                    ],
                    ...performanceRows.map(
                      ({ row, hours, output, minimum, maximum, result }) => [
                        row.workDate,
                        row.operatorName,
                        row.productName,
                        row.moduleName,
                        hours,
                        output,
                        minimum,
                        maximum,
                        result,
                        row.performanceState,
                      ],
                    ),
                  ]
                : [
                    ["تاریخ و ساعت", "بخش", "عملیات", "شرح", "کاربر", "شناسه"],
                    ...auditEvents
                      .filter((event) => inRange(event.createdAt))
                      .map((event) => [
                        normalizeJalaliDate(event.createdAt),
                        event.area,
                        event.action,
                        event.summary,
                        event.createdByName,
                        event.entityId,
                      ]),
                  ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(rows),
      "گزارش",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-${tab}-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };
  const card = (label: string, value: number | string, hint: string) => (
    <article className="panel">
      <span>{label}</span>
      <strong>{typeof value === "number" ? formatNumber(value) : value}</strong>
      <small>{hint}</small>
    </article>
  );
  return (
    <section className="management-reports">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">شش کارپوشه مدیریتی · داده زنده سامانه</p>
          <h1>گزارش‌های مدیریتی BPA</h1>
          <p className="muted">
            هر گزارش صفحه و خروجی مستقل دارد؛ اعداد فقط از ثبت‌های واقعی تولید،
            تزریق، QC، انبار و پرسنل محاسبه می‌شوند.
          </p>
        </div>
        <div className="row-actions no-print">
          <button className="secondary" type="button" onClick={exportRows}>
            خروجی Excel
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => window.print()}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <div className="report-workspace-tabs no-print" role="tablist">
        {tabs.map((item, index) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => setTab(item.id)}
            key={item.id}
          >
            <b>{formatNumber(index + 1)}</b>
            <span>{item.label}</span>
            <small>{item.hint}</small>
          </button>
        ))}
      </div>
      <CollapsibleFilters
        title="فیلتر گزارش"
        summary={`${fromDate} تا ${toDate}${product ? ` · ${product}` : " · همه محصولات"}`}
      >
        <div className="panel report-global-filters no-print">
          <JalaliDatePicker
            label="از تاریخ"
            value={fromDate}
            onChange={setFromDate}
          />
          <JalaliDatePicker
            label="تا تاریخ"
            value={toDate}
            onChange={setToDate}
          />
          {tab !== "audit" && (
            <label>
              محصول
              <select
                value={product}
                onChange={(event) => setProduct(event.target.value)}
              >
                <option value="">همه محصولات</option>
                {products.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          {tab === "performance" && (
            <label>
              پرسنل
              <select
                value={person}
                onChange={(event) => setPerson(event.target.value)}
              >
                <option value="">همه پرسنل</option>
                {people.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </CollapsibleFilters>
      {tab === "production" && (
        <>
          <div className="report-kpis">
            {card(
              "هدف برنامه",
              productionTotals.target,
              "جمع برنامه‌های انتخاب‌شده",
            )}
            {card(
              "تولید قابل قبول",
              productionTotals.actual,
              `${productionTotals.target ? Math.round((productionTotals.actual / productionTotals.target) * 100) : 0}٪ تحقق`,
            )}
            {card(
              "مانده برنامه",
              Math.max(0, productionTotals.target - productionTotals.actual),
              "تا تکمیل برنامه",
            )}
            {card("ضایعات تولید", productionTotals.scrap, "ثبت فرم تولید")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>برنامه در مقابل عملکرد</h3>
                <p>تولید قابل قبول = سالم + تعمیری اصلاح‌شده.</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>برنامه / محصول</th>
                    <th>هدف</th>
                    <th>تولید</th>
                    <th>مانده</th>
                    <th>ضایعات</th>
                    <th>تحقق</th>
                  </tr>
                </thead>
                <tbody>
                  {productionRows.map((row) => (
                    <tr key={row.plan.id}>
                      <td>
                        <b>{row.plan.productName}</b>
                        <small className="table-subline">
                          {row.plan.planCode} · {row.plan.planMonth}
                        </small>
                      </td>
                      <td>{formatNumber(row.plan.targetCount)}</td>
                      <td>{formatNumber(row.actual)}</td>
                      <td>{formatNumber(row.remaining)}</td>
                      <td>{formatNumber(row.scrap)}</td>
                      <td>
                        <div className="progress">
                          <i
                            style={{
                              width: `${Math.min(100, row.achievement)}%`,
                            }}
                          />
                        </div>
                        <small>
                          {row.achievement.toLocaleString("fa-IR")}٪
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "injection" && (
        <>
          <div className="report-kpis">
            {card("رکورد تزریق", injectionRows.length, "در بازه انتخابی")}
            {card(
              "قطعه سالم",
              injectionRows.reduce(
                (sum, row) => sum + Number(row.acceptedCount),
                0,
              ),
              "پس از ثبت تولید",
            )}
            {card(
              "ضایعات تزریق",
              injectionRows.reduce(
                (sum, row) => sum + Number(row.scrapCount),
                0,
              ),
              "قطعه ثبت‌شده",
            )}
            {card("درخواست مواد", materialRows.length, "تحویل، مصرف و برگشت")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>دستگاه، قالب و خروجی تزریق</h3>
                <p>ردیف‌های روزانه تزریق به تفکیک دستگاه، قالب، ماده و Lot.</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>دستگاه / قالب</th>
                    <th>قطعه</th>
                    <th>ماده / Lot</th>
                    <th>سالم</th>
                    <th>ضایعات</th>
                  </tr>
                </thead>
                <tbody>
                  {injectionRows.map((row) => (
                    <tr key={row.id}>
                      <td>{normalizeJalaliDate(row.workDate)}</td>
                      <td>
                        <b>{row.machineCode || "—"}</b>
                        <small className="table-subline">
                          {row.moldCode || "—"}
                        </small>
                      </td>
                      <td>{row.moduleName || row.productName}</td>
                      <td>
                        {row.materialName || "—"}
                        <small className="table-subline">
                          Lot: {row.materialLot || "—"}
                        </small>
                      </td>
                      <td>{formatNumber(row.acceptedCount)}</td>
                      <td className="red-text">
                        {formatNumber(row.scrapCount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>تحویل، مصرف و برگشت مواد</h3>
                <p>مانده پیشنهادی = تحویل‌شده منهای مصرف‌شده.</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>درخواست / تاریخ</th>
                    <th>دستگاه / قالب</th>
                    <th>ماده / Lot</th>
                    <th>درخواست</th>
                    <th>تحویل</th>
                    <th>مصرف</th>
                    <th>مانده</th>
                  </tr>
                </thead>
                <tbody>
                  {materialRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <b>{row.requestNo}</b>
                        <small className="table-subline">
                          {row.requestDate}
                        </small>
                      </td>
                      <td>
                        {row.machineCode} / {row.moldCode}
                      </td>
                      <td>
                        {row.materialName}
                        <small className="table-subline">
                          {row.materialLot || "—"}
                        </small>
                      </td>
                      <td>{formatNumber(row.requestedKg)}</td>
                      <td>{formatNumber(row.deliveredKg)}</td>
                      <td>{formatNumber(row.consumedKg)}</td>
                      <td>
                        {formatNumber(
                          Math.max(
                            0,
                            Number(row.deliveredKg) - Number(row.consumedKg),
                          ),
                        )}{" "}
                        kg
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "quality" && (
        <>
          <div className="report-kpis">
            {card("بازرسی‌ها", qualityRows.length, "در بازه انتخابی")}
            {card(
              "قبول QC",
              qualityRows.filter((row) => row.result === "pass").length,
              "تعداد بازرسی",
            )}
            {card(
              "رد QC",
              qualityRows.filter((row) => row.result === "fail").length,
              "نیازمند تعیین تکلیف",
            )}
            {card(
              "NCR باز",
              qualityNcrs.filter(
                (row) => !["closed", "scrapped"].includes(row.status),
              ).length,
              "عدم انطباق فعال",
            )}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>نتایج کنترل کیفیت</h3>
                <p>محصول، مرحله، Lot، تعداد نمونه و نتیجه نهایی.</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>شماره / تاریخ</th>
                    <th>محصول / ماژول</th>
                    <th>مرحله / Lot</th>
                    <th>نمونه</th>
                    <th>قبول / رد</th>
                    <th>نتیجه</th>
                  </tr>
                </thead>
                <tbody>
                  {qualityRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <b>{row.inspectionNo}</b>
                        <small className="table-subline">
                          {row.productionDate}
                        </small>
                      </td>
                      <td>
                        {row.productName}
                        <small className="table-subline">
                          {row.moduleName || "—"}
                        </small>
                      </td>
                      <td>
                        {row.stage}
                        <small className="table-subline">
                          {row.lotNumber || "—"}
                        </small>
                      </td>
                      <td>{formatNumber(row.sampleSize)}</td>
                      <td>
                        {formatNumber(row.acceptedQty)} /{" "}
                        <span className="red-text">
                          {formatNumber(row.rejectedQty)}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`status ${row.result === "pass" ? "done" : "pending"}`}
                        >
                          {row.result === "pass" ? "قبول" : "رد"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "inventory" && (
        <>
          <div className="report-kpis">
            {card(
              "اقلام موجود",
              items.filter((row) => Number(row.currentQty) > 0).length,
              "به تفکیک انبار و Lot",
            )}
            {card("زیر نقطه سفارش", lowStock.length, "نیازمند اقدام انبار")}
            {card(
              "گردش ثبت‌شده",
              movements.filter((row) =>
                inRange(row.movementDate || row.createdAt),
              ).length,
              "ورود، خروج و برگشت",
            )}
            {card("خرید باز", openPurchases.length, "تا پیش از تحویل انبار")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>کسری موجودی و پیشنهاد سفارش</h3>
                <p>فقط اقلامی که موجودی آن‌ها به حداقل تعریف‌شده رسیده است.</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>انبار</th>
                    <th>کالا / Lot</th>
                    <th>موجودی</th>
                    <th>حداقل</th>
                    <th>سفارش پیشنهادی</th>
                    <th>واحد</th>
                  </tr>
                </thead>
                <tbody>
                  {lowStock.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {warehouses.find(
                          (warehouse) => warehouse.id === row.warehouseId,
                        )?.name || "—"}
                      </td>
                      <td>
                        <b>{row.itemName}</b>
                        <small className="table-subline">
                          {row.lotNumber || "—"}
                        </small>
                      </td>
                      <td className="red-text">
                        {formatNumber(row.currentQty)}
                      </td>
                      <td>{formatNumber(row.minQty)}</td>
                      <td>{formatNumber(row.reorderQty)}</td>
                      <td>{row.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "performance" && (
        <>
          <div className="report-kpis">
            {card("ثبت‌های عملکرد", performanceRows.length, "در بازه انتخابی")}
            {card(
              "داخل بازه",
              performanceRows.filter((row) => row.result === "داخل بازه")
                .length,
              "حداقل تا حداکثر",
            )}
            {card(
              "کمتر از حداقل",
              performanceRows.filter((row) => row.result === "کمتر از حداقل")
                .length,
              "برای بررسی کسری",
            )}
            {card(
              "بالاتر از حداکثر",
              performanceRows.filter((row) => row.result === "بالاتر از حداکثر")
                .length,
              "برای بررسی پاداش",
            )}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>عملکرد ساعتی اپراتورها</h3>
                <p>
                  ضایعات در محاسبه وارد نمی‌شود؛ نتیجه نهایی پس از تأیید سرپرست
                  معتبر است.
                </p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>پرسنل / محصول</th>
                    <th>ماژول</th>
                    <th>ساعت مفید</th>
                    <th>خروجی</th>
                    <th>بازه مجاز</th>
                    <th>نتیجه</th>
                    <th>تأیید</th>
                  </tr>
                </thead>
                <tbody>
                  {performanceRows.map(
                    ({ row, hours, output, minimum, maximum, result }) => (
                      <tr key={row.id}>
                        <td>{row.workDate}</td>
                        <td>
                          <b>{row.operatorName}</b>
                          <small className="table-subline">
                            {row.productName}
                          </small>
                        </td>
                        <td>{row.moduleName}</td>
                        <td>
                          {hours.toLocaleString("fa-IR", {
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td>{formatNumber(output)}</td>
                        <td>
                          {formatNumber(Math.round(minimum))} تا{" "}
                          {formatNumber(Math.round(maximum))}
                        </td>
                        <td
                          className={
                            result === "داخل بازه" ||
                            result === "بالاتر از حداکثر"
                              ? "green-text"
                              : "red-text"
                          }
                        >
                          {result}
                        </td>
                        <td>
                          {row.performanceState === "approved"
                            ? "تأییدشده"
                            : row.performanceState === "returned"
                              ? "برگشتی"
                              : "در انتظار"}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "audit" && (
        <article className="panel table-panel">
          <div className="panel-head">
            <div>
              <h3>تاریخچه ممیزی سراسری</h3>
              <p>
                تغییرات کاربران، دسترسی‌ها، انبار، محصول، BOM، QC، خرید و حقوق
                با کاربر و زمان نگهداری می‌شوند.
              </p>
            </div>
            <span className="badge blue">
              {formatNumber(
                auditEvents.filter((event) => inRange(event.createdAt)).length,
              )}{" "}
              رویداد
            </span>
          </div>
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>تاریخ و ساعت</th>
                  <th>بخش</th>
                  <th>عملیات</th>
                  <th>شرح</th>
                  <th>کاربر</th>
                  <th>شناسه</th>
                </tr>
              </thead>
              <tbody>
                {auditEvents
                  .filter((event) => inRange(event.createdAt))
                  .map((event) => (
                    <tr key={event.id}>
                      <td>{normalizeJalaliDate(event.createdAt)}</td>
                      <td>{event.area}</td>
                      <td>{event.action}</td>
                      <td>
                        <b>{event.summary}</b>
                      </td>
                      <td>{event.createdByName}</td>
                      <td>{event.entityId || "—"}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </article>
      )}
    </section>
  );
}

function FinanceView() {
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [tab, setTab] = useState("ledger");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [reconcileAccountId, setReconcileAccountId] = useState("");
  const [reconciliation, setReconciliation] = useState<{
    bankCount: number;
    systemCount: number;
    bankTotal: number;
    systemTotal: number;
    unmatchedBank: Array<{ date: string; amount: number; description: string }>;
    unmatchedSystem: FinanceTransaction[];
  } | null>(null);
  const [permissions, setPermissions] = useState({
    canManage: false,
    canRecord: false,
  });
  const load = useCallback(async () => {
    const response = await fetch("/api/finance", { cache: "no-store" });
    const data = (await response.json()) as {
      accounts?: FinanceAccount[];
      transactions?: FinanceTransaction[];
      permissions?: { canManage: boolean; canRecord: boolean };
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "دریافت اطلاعات مالی انجام نشد.");
      return;
    }
    setAccounts(data.accounts || []);
    setTransactions(data.transactions || []);
    setPermissions(data.permissions || { canManage: false, canRecord: false });
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const mutate = async (payload: Record<string, unknown>) => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        accounts?: FinanceAccount[];
        transactions?: FinanceTransaction[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "ثبت اطلاعات مالی انجام نشد.");
      setAccounts(data.accounts || []);
      setTransactions(data.transactions || []);
      setMessage("اطلاعات مالی با سابقه کاربر و زمان ثبت شد.");
      return true;
    } catch (mutationError) {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : "ثبت اطلاعات مالی انجام نشد.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  };
  const saveAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (
      await mutate({
        action: "save-account",
        accountType: form.get("accountType"),
        name: form.get("name"),
        bankName: form.get("bankName"),
        accountNo: form.get("accountNo"),
        cardNo: form.get("cardNo"),
        iban: form.get("iban"),
        openingBalance: form.get("openingBalance"),
      })
    )
      formElement.reset();
  };
  const saveTransaction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (
      await mutate({
        action: "save-transaction",
        accountId: form.get("accountId"),
        transactionDate: form.get("transactionDate"),
        counterparty: form.get("counterparty"),
        description: form.get("description"),
        category: form.get("category"),
        debit: form.get("debit"),
        credit: form.get("credit"),
        referenceNo: form.get("referenceNo"),
        notes: form.get("notes"),
      })
    )
      formElement.reset();
  };
  const balance = (account: FinanceAccount) =>
    Number(account.openingBalance) +
    transactions
      .filter((row) => row.accountId === account.id)
      .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0);
  const reconcileStatement = async (file?: File) => {
    if (!file || !reconcileAccountId) {
      setError("ابتدا حساب را انتخاب کنید.");
      return;
    }
    setError("");
    setReconciliation(null);
    try {
      const XLSX = await loadXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const raw = XLSX.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[workbook.SheetNames[0]],
        { header: 1, raw: false, defval: "" },
      );
      const headerIndex = raw.findIndex(
        (row) =>
          row.some((cell) => /تاریخ|date/i.test(String(cell))) &&
          row.some((cell) =>
            /مبلغ|بدهکار|بستانکار|برداشت|واریز|amount/i.test(String(cell)),
          ),
      );
      if (headerIndex < 0)
        throw new Error("ستون‌های تاریخ و مبلغ در صورت‌حساب پیدا نشد.");
      const headers = raw[headerIndex].map((cell) => String(cell).trim());
      const find = (patterns: RegExp[]) =>
        headers.findIndex((header) =>
          patterns.some((pattern) => pattern.test(header)),
        );
      const dateCol = find([/تاریخ/i, /date/i]);
      const debitCol = find([/بدهکار/i, /برداشت/i, /debit/i]);
      const creditCol = find([/بستانکار/i, /واریز/i, /credit/i]);
      const amountCol = find([/^مبلغ$/i, /amount/i]);
      const descCol = find([/شرح/i, /توضیح/i, /description/i]);
      const numeric = (value: unknown) =>
        Number(
          String(value || "0")
            .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
            .replace(/[,٬\s]/g, ""),
        ) || 0;
      const bankRows = raw
        .slice(headerIndex + 1)
        .map((row) => ({
          date: String(row[dateCol] || "").trim(),
          amount:
            amountCol >= 0
              ? numeric(row[amountCol])
              : numeric(row[creditCol]) - numeric(row[debitCol]),
          description: descCol >= 0 ? String(row[descCol] || "") : "",
        }))
        .filter((row) => row.date && row.amount !== 0);
      const systemRows = transactions.filter(
        (row) => row.accountId === reconcileAccountId,
      );
      const used = new Set<string>();
      const normalizeDate = (value: string) =>
        value
          .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
          .replaceAll("-", "/")
          .trim();
      const unmatchedBank = bankRows.filter((bankRow) => {
        const match = systemRows.find(
          (row) =>
            !used.has(row.id) &&
            normalizeDate(row.transactionDate) ===
              normalizeDate(bankRow.date) &&
            Math.abs(Number(row.debit) - Number(row.credit) - bankRow.amount) <
              1,
        );
        if (match) used.add(match.id);
        return !match;
      });
      setReconciliation({
        bankCount: bankRows.length,
        systemCount: systemRows.length,
        bankTotal: bankRows.reduce((sum, row) => sum + row.amount, 0),
        systemTotal: systemRows.reduce(
          (sum, row) => sum + Number(row.debit) - Number(row.credit),
          0,
        ),
        unmatchedBank,
        unmatchedSystem: systemRows.filter((row) => !used.has(row.id)),
      });
    } catch (reconcileError) {
      setError(
        reconcileError instanceof Error
          ? reconcileError.message
          : "مغایرت‌گیری انجام نشد.",
      );
    }
  };
  const categories = [
    "مصرفی",
    "ارسال",
    "صبحانه",
    "ناهار پرسنل",
    "اداری",
    "تجهیزات",
    "خدمات",
    "متفرقه",
  ];
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">مالی · ثبت ریالی و قابل ممیزی</p>
          <h1>بانک، تنخواه و گردش مالی</h1>
          <p className="muted">
            ساختار دفتر تنخواه خرداد: تاریخ، طرف حساب، شرح، بابت، دسته‌بندی،
            دریافت، پرداخت و مانده.
          </p>
        </div>
      </div>
      <WorkspaceSubnav
        label="بخش مالی"
        items={[
          { id: "ledger", label: "گردش و مانده" },
          { id: "transaction", label: "ثبت دریافت / پرداخت" },
          { id: "accounts", label: "تعریف بانک و تنخواه" },
        ]}
        active={tab}
        onChange={setTab}
      />
      {error && <div className="form-error">{error}</div>}
      {message && <div className="profile-success">{message}</div>}
      {tab === "accounts" && permissions.canManage && (
        <form className="panel" onSubmit={saveAccount}>
          <div className="panel-head">
            <div>
              <h3>تعریف حساب جدید</h3>
              <p>حساب بانکی یا صندوق تنخواه مستقل تعریف کنید.</p>
            </div>
          </div>
          <div className="fields four">
            <label>
              نوع حساب
              <select name="accountType">
                <option value="petty_cash">تنخواه</option>
                <option value="bank">بانک</option>
                <option value="cash">صندوق نقدی</option>
              </select>
            </label>
            <label>
              نام حساب
              <input name="name" placeholder="مثلاً تنخواه پاسارگاد" required />
            </label>
            <label>
              نام بانک
              <input name="bankName" />
            </label>
            <label htmlFor="finance-opening-balance">
              مانده آغازین (ریال)
              <IntegerInput id="finance-opening-balance" name="openingBalance" placeholder="اختیاری" />
            </label>
          </div>
          <div className="fields three">
            <label>
              شماره حساب
              <input name="accountNo" dir="ltr" />
            </label>
            <label>
              شماره کارت
              <input name="cardNo" dir="ltr" />
            </label>
            <label>
              شبا
              <input name="iban" dir="ltr" />
            </label>
          </div>
          <div className="form-actions">
            <button className="primary" disabled={saving}>
              ذخیره حساب
            </button>
          </div>
        </form>
      )}
      {tab === "transaction" && permissions.canRecord && (
        <form className="panel" onSubmit={saveTransaction}>
          <div className="panel-head">
            <div>
              <h3>ثبت گردش مالی</h3>
              <p>برای هر ردیف فقط یکی از دریافت یا پرداخت را وارد کنید.</p>
            </div>
          </div>
          <div className="fields four">
            <label>
              حساب
              <select name="accountId" required>
                <option value="">انتخاب حساب</option>
                {accounts
                  .filter((row) => row.isActive)
                  .map((row) => (
                    <option value={row.id} key={row.id}>
                      {row.name}
                    </option>
                  ))}
              </select>
            </label>
            <JalaliDatePicker label="تاریخ" name="transactionDate" required />
            <label>
              طرف حساب
              <input name="counterparty" placeholder="فروشنده، واریزکننده…" />
            </label>
            <label>
              دسته‌بندی
              <select name="category">
                <option value="">انتخاب</option>
                {categories.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields four">
            <label>
              شرح ردیف
              <input name="description" required />
            </label>
            <label htmlFor="finance-debit">
              دریافت / بدهکار (ریال)
              <IntegerInput id="finance-debit" name="debit" placeholder="اختیاری" />
            </label>
            <label htmlFor="finance-credit">
              پرداخت / بستانکار (ریال)
              <IntegerInput id="finance-credit" name="credit" placeholder="اختیاری" />
            </label>
            <label>
              شماره سند
              <input name="referenceNo" />
            </label>
          </div>
          <label className="full-field">
            توضیحات
            <textarea name="notes" />
          </label>
          <div className="form-actions">
            <button className="primary" disabled={saving}>
              ثبت گردش
            </button>
          </div>
        </form>
      )}
      {tab === "ledger" && (
        <>
          <div className="report-kpis">
            {accounts.map((account) => (
              <article className="panel" key={account.id}>
                <span>
                  {account.accountType === "bank"
                    ? "حساب بانکی"
                    : account.accountType === "petty_cash"
                      ? "تنخواه"
                      : "صندوق"}
                </span>
                <strong>{formatNumber(balance(account))}</strong>
                <small>{account.name} · ریال</small>
              </article>
            ))}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>دفتر گردش حساب</h3>
                <p>دریافت مانده را افزایش و پرداخت مانده را کاهش می‌دهد.</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>حساب</th>
                    <th>طرف حساب</th>
                    <th>شرح / دسته</th>
                    <th>دریافت</th>
                    <th>پرداخت</th>
                    <th>ثبت‌کننده</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.length ? (
                    transactions.map((row) => (
                      <tr key={row.id}>
                        <td>{row.transactionDate}</td>
                        <td>{row.accountName}</td>
                        <td>{row.counterparty || "—"}</td>
                        <td>
                          <b>{row.description}</b>
                          <small className="table-subline">
                            {row.category || row.notes || "—"}
                          </small>
                        </td>
                        <td className="green-text">
                          {row.debit ? formatNumber(row.debit) : "—"}
                        </td>
                        <td className="red-text">
                          {row.credit ? formatNumber(row.credit) : "—"}
                        </td>
                        <td>{row.createdByName}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="empty-cell">
                        هنوز گردش مالی ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      <article className="panel">
        <div className="panel-head">
          <div>
            <h3>مغایرت‌گیری صورت‌حساب بانک</h3>
            <p>
              فایل Excel را با ثبت‌های حساب از نظر تاریخ، تعداد ردیف و مبلغ
              مقایسه کنید.
            </p>
          </div>
        </div>
        <div className="fields two">
          <label>
            حساب سیستم
            <select
              value={reconcileAccountId}
              onChange={(event) => {
                setReconcileAccountId(event.target.value);
                setReconciliation(null);
              }}
            >
              <option value="">انتخاب حساب</option>
              {accounts
                .filter((account) => account.isActive)
                .map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            صورت‌حساب Excel
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(event) =>
                void reconcileStatement(event.target.files?.[0])
              }
            />
          </label>
        </div>
        {reconciliation && (
          <>
            <div className="report-kpis">
              <article className="panel">
                <span>تعداد بانک / سیستم</span>
                <strong>
                  {formatNumber(reconciliation.bankCount)} /{" "}
                  {formatNumber(reconciliation.systemCount)}
                </strong>
              </article>
              <article className="panel">
                <span>جمع خالص بانک / سیستم</span>
                <strong>
                  {formatNumber(reconciliation.bankTotal)} /{" "}
                  {formatNumber(reconciliation.systemTotal)}
                </strong>
              </article>
              <article className="panel">
                <span>ردیف‌های مغایر</span>
                <strong
                  className={
                    reconciliation.unmatchedBank.length ||
                    reconciliation.unmatchedSystem.length
                      ? "red-text"
                      : "green-text"
                  }
                >
                  {formatNumber(
                    reconciliation.unmatchedBank.length +
                      reconciliation.unmatchedSystem.length,
                  )}
                </strong>
              </article>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>منبع</th>
                    <th>تاریخ</th>
                    <th>مبلغ خالص</th>
                    <th>شرح</th>
                  </tr>
                </thead>
                <tbody>
                  {reconciliation.unmatchedBank.map((row, index) => (
                    <tr key={`bank-${index}`}>
                      <td>صورت‌حساب بانک</td>
                      <td>{row.date}</td>
                      <td>{formatNumber(row.amount)}</td>
                      <td>{row.description || "—"}</td>
                    </tr>
                  ))}
                  {reconciliation.unmatchedSystem.map((row) => (
                    <tr key={row.id}>
                      <td>ثبت سیستم</td>
                      <td>{row.transactionDate}</td>
                      <td>
                        {formatNumber(Number(row.debit) - Number(row.credit))}
                      </td>
                      <td>{row.description}</td>
                    </tr>
                  ))}
                  {!reconciliation.unmatchedBank.length &&
                    !reconciliation.unmatchedSystem.length && (
                      <tr>
                        <td colSpan={4} className="empty-cell">
                          صورت‌حساب و ثبت‌های سیستم تطبیق دارند.
                        </td>
                      </tr>
                    )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </article>
    </section>
  );
}

function PayrollView({
  initialTab = "reconciliation",
}: {
  initialTab?: "payroll" | "reconciliation" | "attendance" | "personnel" | "leaves" | "advances" | "shifts";
}) {
  const { openDialog, dialogNode } = useActionDialog();
  useEffect(() => {
    void loadXlsx();
  }, []);
  const { active: activeDefinitions } = useMasterDefinitions();
  const personnelDepartments = useMemo(
    () => activeDefinitions("department").map((row) => row.name),
    [activeDefinitions],
  );
  const personnelJobTitles = useMemo(
    () => activeDefinitions("job_title").map((row) => row.name),
    [activeDefinitions],
  );
  const [tab, setTab] = useState(initialTab);
  const [personnel, setPersonnel] = useState<PersonnelRecord[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<PersonnelLeave[]>([]);
  const [advances, setAdvances] = useState<PayrollAdvance[]>([]);
  const [importBatches, setImportBatches] = useState<PayrollImportBatch[]>([]);
  const [permissions, setPermissions] = useState({
    canManage: false,
    canEditPersonnel: false,
  });
  const [selectedPerson, setSelectedPerson] = useState<PersonnelRecord | null>(
    null,
  );
  const [selectedShift, setSelectedShift] = useState<WorkShift | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<PayrollEntry | null>(null);
  const [periodLabel, setPeriodLabel] = useState(
    toJalaliString(new Date()).slice(0, 7),
  );
  const todayJalali = toJalaliString(new Date());
  const [leaveType, setLeaveType] = useState<"daily" | "hourly">("daily");
  const [leaveStartDate, setLeaveStartDate] = useState(todayJalali);
  const [leaveEndDate, setLeaveEndDate] = useState(todayJalali);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const attachList = (fieldName: string, id: string, values: string[]) => {
      let list = document.getElementById(id) as HTMLDataListElement | null;
      if (!list) {
        list = document.createElement("datalist");
        list.id = id;
        document.body.append(list);
      }
      list.replaceChildren(
        ...values.map((value) => {
          const option = document.createElement("option");
          option.value = value;
          return option;
        }),
      );
      document
        .querySelectorAll<HTMLInputElement>(`input[name="${fieldName}"]`)
        .forEach((field) => field.setAttribute("list", id));
      return list;
    };
    const departments = attachList(
      "department",
      "bpa-personnel-departments",
      personnelDepartments.length
        ? personnelDepartments
        : ["تولید", "تزریق", "مونتاژ", "کنترل کیفیت", "انبار", "بسته‌بندی"],
    );
    const jobs = attachList(
      "jobTitle",
      "bpa-personnel-job-titles",
      personnelJobTitles.length
        ? personnelJobTitles
        : ["اپراتور", "سرپرست", "مسئول کنترل کیفیت", "انباردار", "مدیر"],
    );
    return () => {
      departments.remove();
      jobs.remove();
    };
  }, [tab, selectedPerson, personnelDepartments, personnelJobTitles]);
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/payroll", { cache: "no-store" });
      const data = (await response.json()) as {
        personnel?: PersonnelRecord[];
        shifts?: WorkShift[];
        payrollEntries?: PayrollEntry[];
        attendance?: AttendanceRecord[];
        leaves?: PersonnelLeave[];
        advances?: PayrollAdvance[];
        importBatches?: PayrollImportBatch[];
        permissions?: { canManage: boolean; canEditPersonnel: boolean };
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "دریافت اطلاعات حقوق انجام نشد.");
      setPersonnel(data.personnel || []);
      setShifts(data.shifts || []);
      setEntries(data.payrollEntries || []);
      setAttendance(data.attendance || []);
      setLeaves(data.leaves || []);
      setAdvances(data.advances || []);
      setImportBatches(data.importBatches || []);
      setPermissions(
        data.permissions || { canManage: false, canEditPersonnel: false },
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "دریافت اطلاعات حقوق انجام نشد.",
      );
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const mutate = async (payload: Record<string, unknown>) => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        personnel?: PersonnelRecord[];
        shifts?: WorkShift[];
        payrollEntries?: PayrollEntry[];
        attendance?: AttendanceRecord[];
        leaves?: PersonnelLeave[];
        advances?: PayrollAdvance[];
        importBatches?: PayrollImportBatch[];
        operationSummary?: {
          type?: string;
          totalRows?: number;
          matchedRows?: number;
          unmatchedRows?: number;
          unmatched?: string[];
          durationDays?: number;
          advanceNo?: string;
          installmentAmount?: number;
        };
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
      setPersonnel(data.personnel || []);
      setShifts(data.shifts || []);
      setEntries(data.payrollEntries || []);
      setAttendance(data.attendance || []);
      setLeaves(data.leaves || []);
      setAdvances(data.advances || []);
      setImportBatches(data.importBatches || []);
      setMessage("اطلاعات با سابقه ممیزی ذخیره شد.");
      return data.operationSummary;
    } finally {
      setSaving(false);
    }
  };
  const savePersonnel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "save-personnel",
        id: selectedPerson?.id || "",
        personnelNo: form.get("personnelNo"),
        fullName: form.get("fullName"),
        department: form.get("department"),
        jobTitle: form.get("jobTitle"),
        mobile: form.get("mobile"),
        employmentStartDate: form.get("employmentStartDate"),
        maritalStatus: form.get("maritalStatus"),
        childrenCount: form.get("childrenCount"),
        childrenStatus: form.get("childrenStatus"),
        insuranceHistory: form.get("insuranceHistory"),
        bankName: form.get("bankName"),
        cardNo: form.get("cardNo"),
        iban: form.get("iban"),
        accountHolderName: form.get("accountHolderName"),
        defaultShiftId: form.get("defaultShiftId"),
        serviceRoute: form.get("serviceRoute"),
        isActive: form.get("isActive") === "on",
      });
      setSelectedPerson(null);
      formElement.reset();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "پرونده پرسنلی ذخیره نشد.",
      );
    }
  };
  const changePersonnelArchive = async (person: PersonnelRecord) => {
    const archive = Boolean(person.isActive);
    if (archive) {
      const confirmed = await openDialog({
        title: "بایگانی پرسنل",
        description: `«${person.fullName}» از فهرست فعال خارج می‌شود؛ سوابق حقوق، حضور و غیاب و ممیزی حذف نمی‌شوند.`,
        confirmLabel: "بایگانی پرسنل",
        tone: "danger",
      });
      if (!confirmed) return;
    }
    try {
      await mutate({
        action: archive ? "archive-personnel" : "restore-personnel",
        id: person.id,
      });
      if (selectedPerson?.id === person.id) setSelectedPerson(null);
      setMessage(
        archive
          ? "پرسنل بایگانی شد؛ همه سوابق او محفوظ است."
          : "پرسنل به فهرست فعال بازگشت.",
      );
    } catch (archiveError) {
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : "تغییر وضعیت پرسنل انجام نشد.",
      );
    }
  };
  const saveShift = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "save-shift",
        id: selectedShift?.id || "",
        code: form.get("code"),
        name: form.get("name"),
        startTime: form.get("startTime"),
        endTime: form.get("endTime"),
        breakMinutes: form.get("breakMinutes"),
        isActive: form.get("isActive") === "on",
      });
      setSelectedShift(null);
      formElement.reset();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "شیفت ذخیره نشد.",
      );
    }
  };
  const saveLeave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "save-leave",
        personnelId: form.get("personnelId"),
        leaveType,
        leaveDate: leaveStartDate,
        leaveEndDate: leaveType === "daily" ? leaveEndDate : leaveStartDate,
        startTime: form.get("startTime"),
        endTime: form.get("endTime"),
        notes: form.get("notes"),
      });
      formElement.reset();
      setLeaveType("daily");
      setLeaveStartDate(todayJalali);
      setLeaveEndDate(todayJalali);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "مرخصی ذخیره نشد.",
      );
    }
  };
  const savePayroll = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await mutate({
        action: "save-payroll",
        id: selectedEntry?.id || "",
        periodLabel: form.get("periodLabel"),
        personnelId: form.get("personnelId"),
        workDays: form.get("workDays"),
        reportedLeaveDays: form.get("reportedLeaveDays"),
        reportedLeaveMinutes: form.get("reportedLeaveMinutes"),
        totalLeaveUsedText: form.get("totalLeaveUsedText"),
        baseSalary: form.get("baseSalary"),
        overtimeMinutes: form.get("overtimeMinutes"),
        overtimeAmount: form.get("overtimeAmount"),
        undertimeMinutes: form.get("undertimeMinutes"),
        undertimeAmount: form.get("undertimeAmount"),
        lunchCost: form.get("lunchCost"),
        disciplinaryFine: form.get("disciplinaryFine"),
        performanceFine: form.get("performanceFine"),
        performanceReward: form.get("performanceReward"),
        advanceDeduction: form.get("advanceDeduction"),
        advanceSequence: form.get("advanceSequence"),
        insuranceDeduction: form.get("insuranceDeduction"),
        taxDeduction: form.get("taxDeduction"),
        otherEarnings: form.get("otherEarnings"),
        otherDeductions: form.get("otherDeductions"),
        serviceDriverCost: form.get("serviceDriverCost"),
        notes: form.get("notes"),
      });
      setSelectedEntry(null);
      formElement.reset();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "حقوق ذخیره نشد.",
      );
    }
  };
  const saveAdvance = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const summary = await mutate({
        action: "save-advance",
        personnelId: form.get("personnelId"),
        requestDate: form.get("requestDate"),
        amount: form.get("amount"),
        installmentCount: form.get("installmentCount"),
        firstDeductionPeriod: form.get("firstDeductionPeriod"),
        notes: form.get("notes"),
      });
      formElement.reset();
      setMessage(
        summary?.advanceNo
          ? `مساعده ${summary.advanceNo} ثبت شد؛ مبلغ هر قسط ${formatNumber(summary.installmentAmount || 0)} ریال است.`
          : "مساعده ثبت شد.",
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "مساعده ذخیره نشد.");
    }
  };
  const setAdvanceStatus = async (advance: PayrollAdvance, status: PayrollAdvance["status"]) => {
    if (status !== "active") {
      const confirmed = await openDialog({
        title: status === "settled" ? "تسویه مساعده" : "لغو مساعده",
        description: `وضعیت مساعده «${advance.advanceNo}» برای ${advance.personnelName} تغییر می‌کند و سابقه آن حذف نمی‌شود.`,
        confirmLabel: status === "settled" ? "ثبت تسویه" : "لغو مساعده",
        tone: status === "cancelled" ? "danger" : "default",
      });
      if (!confirmed) return;
    }
    try {
      await mutate({ action: "set-advance-status", id: advance.id, status });
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "وضعیت مساعده تغییر نکرد.");
    }
  };
  const visibleEntries = entries.filter(
    (entry) => !periodLabel || entry.periodLabel === periodLabel,
  );
  const payableWorkDays = (entry: PayrollEntry) =>
    Math.max(
      0,
      Number(entry.workDays) -
        Number(entry.leaveDays || 0) -
        Number(entry.leaveMinutes || 0) / 510,
    );
  const exportPayroll = async () => {
    const XLSX = await loadXlsx();
    const rows = visibleEntries.map((entry) => {
      const person = personnel.find((row) => row.id === entry.personnelId);
      return {
        دوره: entry.periodLabel,
        پرسنل: entry.personnelName,
        تاریخ_شروع_به_کار: person?.employmentStartDate || "",
        سمت: person?.jobTitle || "",
        وضعیت_تاهل: person?.maritalStatus || "",
        تعداد_فرزند: person?.childrenCount || 0,
        وضعیت_فرزندان: person?.childrenStatus || "",
        سوابق_بیمه: person?.insuranceHistory || "",
        بانک: person?.bankName || "",
        شماره_کارت: person?.cardNo || "",
        شماره_شبا: person?.iban || "",
        نام_صاحب_حساب: person?.accountHolderName || "",
        روز_کارکرد_ثبت_شده: entry.workDays,
        مرخصی_روزانه: entry.leaveDays || 0,
        مرخصی_ساعتی_دقیقه: entry.leaveMinutes || 0,
        مرخصی_گزارش_فایل_روز: entry.reportedLeaveDays || 0,
        مرخصی_گزارش_فایل_دقیقه: entry.reportedLeaveMinutes || 0,
        کل_مرخصی_استفاده_شده: entry.totalLeaveUsedText || "",
        کارکرد_قابل_پرداخت: Number(payableWorkDays(entry).toFixed(3)),
        اضافه_کار_دقیقه: entry.overtimeMinutes,
        کسر_کار_دقیقه: entry.undertimeMinutes,
        هزینه_ناهار: entry.lunchCost,
        جریمه_انضباطی: entry.disciplinaryFine,
        جریمه_عملکرد: entry.performanceFine,
        پاداش_عملکرد: entry.performanceReward,
        کسر_مساعده: entry.advanceDeduction,
        نوبت_مساعده_سال: entry.advanceSequence,
        سایر_کسورات: entry.otherDeductions,
        هزینه_سرویس_راننده: entry.serviceDriverCost,
        ناخالص: entry.grossPay,
        کسورات: entry.totalDeductions,
        خالص: entry.netPay,
        توضیحات: entry.notes,
      };
    });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "حقوق و دستمزد",
    );
    const reconciliationExport = reconciliationRows.map((row) => ({
      پرسنل: row.personnelName,
      شناسه_دستگاه: row.deviceCode,
      کارکرد_حقوق_روز: row.payrollWorkDays,
      کارکرد_حضور_روز: row.attendanceDays,
      اضافه_کار_حقوق_دقیقه: row.payrollOvertime,
      اضافه_کار_دستگاه_دقیقه: row.attendanceOvertime,
      کسرکار_حقوق_دقیقه: row.payrollUndertime,
      کسرکار_دستگاه_دقیقه: row.attendanceUndertime,
      مرخصی_حقوق_دقیقه: row.reportedLeaveMinutes,
      مرخصی_دستگاه_دقیقه: row.attendanceLeaveMinutes,
      مرخصی_ثبت_سامانه_دقیقه: row.registeredLeaveMinutes,
      نتیجه: row.status === "matched" ? "تطبیق" : row.status === "attendance-only" ? "فقط در فایل دستگاه" : row.status === "attendance-missing" ? "فایل دستگاه وارد نشده" : `مغایرت: ${row.differences.join("، ")}`,
    }));
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(reconciliationExport),
      "مغایرت گیری",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-Payroll-${periodLabel.replaceAll("/", "-")}.xlsx`,
    );
  };
  const tabs =
    initialTab === "shifts"
      ? [{ id: "shifts", label: "تعریف شیفت" }]
      : [
          { id: "reconciliation", label: "ورود و مغایرت‌گیری" },
          { id: "payroll", label: "محاسبات دوره" },
          { id: "attendance", label: "حضور و غیاب" },
          { id: "leaves", label: "مرخصی" },
          { id: "advances", label: "مساعده" },
          { id: "personnel", label: "فهرست پرسنل" },
        ];
  const normalizeWorkbookText = (value: unknown) =>
    String(value ?? "")
      .trim()
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[\s‌_()（）:：\-/]+/g, "")
      .toLocaleLowerCase("fa-IR");
  const localizedNumber = (value: unknown) => {
    const normalized = String(value ?? "")
      .trim()
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/[٬,،]/g, "")
      .replace(/(\d)\/(\d)/g, "$1.$2")
      .replace(/[^\d.eE+-]/g, "");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const leaveBreakdown = (value: unknown) => {
    const normalized = String(value ?? "")
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .replace(/(\d)\/(\d)/g, "$1.$2");
    const days = localizedNumber(normalized.match(/([\d.]+)\s*روز/)?.[1]);
    const hours = localizedNumber(normalized.match(/([\d.]+)\s*ساعت/)?.[1]);
    return { days, minutes: Math.round(hours * 60) };
  };
  const importPayroll = async (file?: File) => {
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      const spreadsheet = await loadXlsx();
      const workbook = spreadsheet.read(await file.arrayBuffer(), { type: "array" });
      const normalizedFileName = file.name.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
      const sheetMonth = jalaliMonths.findIndex((month) => workbook.SheetNames[0]?.includes(month)) + 1;
      const yearToken = normalizedFileName.match(/(?:^|\D)(1[34]\d{2}|\d{2})(?:\D|$)/)?.[1] || "";
      const detectedYear = yearToken.length === 2 ? 1400 + Number(yearToken) : Number(yearToken);
      const importPeriod = detectedYear >= 1300 && detectedYear <= 1499 && sheetMonth
        ? `${detectedYear}/${String(sheetMonth).padStart(2, "0")}`
        : periodLabel;
      if (importPeriod !== periodLabel) setPeriodLabel(importPeriod);
      const matrix = spreadsheet.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[workbook.SheetNames[0]],
        { header: 1, raw: false, defval: "" },
      );
      const headerIndex = matrix.findIndex((row) =>
        row.some((cell) => normalizeWorkbookText(cell).includes("نامونامخانوادگی")),
      );
      if (headerIndex < 0) throw new Error("ستون «نام و نام خانوادگی» در فایل حقوق پیدا نشد.");
      const headers = matrix[headerIndex].map(normalizeWorkbookText);
      const columnIndex = (...aliases: string[]) => {
        const normalizedAliases = aliases.map(normalizeWorkbookText);
        const exact = headers.findIndex((header) => normalizedAliases.includes(header));
        return exact >= 0
          ? exact
          : headers.findIndex((header) => normalizedAliases.some((alias) => header.startsWith(alias)));
      };
      const indexes = {
        personnelNo: columnIndex("شماره پرسنلی", "کد پرسنلی"),
        personnelName: columnIndex("نام و نام خانوادگی", "نام پرسنل"),
        employmentStartDate: columnIndex("تاریخ شروع به کار", "تاریخ استخدام"),
        jobTitle: columnIndex("سمت"),
        maritalChildren: columnIndex("تاهل/فرزند", "تأهل/فرزند"),
        insuranceHistory: columnIndex("سوابق بیمه"),
        netPay: columnIndex("حقوق دریافتی", "خالص پرداختی"),
        cardNo: columnIndex("شماره کارت"),
        iban: columnIndex("شماره شبا"),
        bankName: columnIndex("بانک"),
        workDays: columnIndex("روزهای کارکرد"),
        overtime: columnIndex("ساعات اضافه کاری", "اضافه کاری"),
        monthlyLeave: columnIndex("مرخصی مرداد", "مرخصی ماه"),
        totalLeave: columnIndex("کل مرخصی استفاده شده"),
        lunchCost: columnIndex("هزینه ناهار"),
        disciplinaryFine: columnIndex("جریمه انضباطی"),
        performanceFine: columnIndex("جریمه عملکرد"),
        performanceReward: columnIndex("پاداش عملکرد"),
        incentiveReward: columnIndex("پاداش تشویقی"),
        supplementaryInsurance: columnIndex("کسر بیمه تکمیلی"),
        advanceDeduction: columnIndex("کسر مساعده"),
        notes: columnIndex("توضیحات"),
      };
      const cell = (row: unknown[], index: number) => (index >= 0 ? row[index] : "");
      const rows = matrix.slice(headerIndex + 1).flatMap((row) => {
        const personnelName = String(cell(row, indexes.personnelName) || "").trim();
        if (!personnelName) return [];
        const maritalChildren = String(cell(row, indexes.maritalChildren) || "").trim().split(/[|/]/);
        const monthlyLeave = leaveBreakdown(cell(row, indexes.monthlyLeave));
        return [{
          personnelNo: String(cell(row, indexes.personnelNo) || "").trim(),
          personnelName,
          employmentStartDate: String(cell(row, indexes.employmentStartDate) || "").trim(),
          jobTitle: String(cell(row, indexes.jobTitle) || "").trim(),
          maritalStatus: maritalChildren[0]?.trim() || "",
          childrenCount: maritalChildren[1] === undefined ? "" : localizedNumber(maritalChildren[1]),
          insuranceHistory: String(cell(row, indexes.insuranceHistory) || "").trim(),
          cardNo: String(cell(row, indexes.cardNo) || "").trim(),
          iban: String(cell(row, indexes.iban) || "").trim(),
          bankName: String(cell(row, indexes.bankName) || "").trim(),
          workDays: localizedNumber(cell(row, indexes.workDays)),
          overtimeMinutes: Math.round(localizedNumber(cell(row, indexes.overtime)) * 60),
          reportedLeaveDays: monthlyLeave.days,
          reportedLeaveMinutes: monthlyLeave.minutes,
          totalLeaveUsedText: String(cell(row, indexes.totalLeave) || "").trim(),
          lunchCost: localizedNumber(cell(row, indexes.lunchCost)),
          disciplinaryFine: localizedNumber(cell(row, indexes.disciplinaryFine)),
          performanceFine: localizedNumber(cell(row, indexes.performanceFine)),
          performanceReward: localizedNumber(cell(row, indexes.performanceReward)),
          otherEarnings: localizedNumber(cell(row, indexes.incentiveReward)),
          insuranceDeduction: localizedNumber(cell(row, indexes.supplementaryInsurance)),
          advanceDeduction: localizedNumber(cell(row, indexes.advanceDeduction)),
          netPay: localizedNumber(cell(row, indexes.netPay)),
          notes: String(cell(row, indexes.notes) || "").trim(),
        }];
      });
      if (!rows.length) throw new Error("ردیف پرسنلی معتبری در فایل حقوق پیدا نشد.");
      const summary = await mutate({ action: "import-payroll", periodLabel: importPeriod, sourceFile: file.name, rows });
      const unmatchedDetail = summary?.unmatched?.length ? ` موارد بی‌تطبیق: ${summary.unmatched.join("، ")}` : "";
      setMessage(
        `${formatNumber(summary?.matchedRows || 0)} نفر از ${formatNumber(summary?.totalRows || rows.length)} ردیف فایل حقوق ثبت شدند؛ ${formatNumber(summary?.unmatchedRows || 0)} ردیف بی‌تطبیق بود.${unmatchedDetail}`,
      );
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "ورود فایل حقوق انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const timeMinutes = (value: unknown) => {
    const match = String(value || "")
      .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
      .match(/(\d+):(\d+)/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
  };
  const importAttendance = async (file?: File) => {
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const raw = XLSX.utils.sheet_to_json<unknown[]>(
        workbook.Sheets[workbook.SheetNames[0]],
        { header: 1, raw: false, defval: "" },
      );
      const rows: Record<string, unknown>[] = [];
      const identityIndexes = raw.flatMap((row, index) => {
        const labels = row.map(normalizeWorkbookText);
        return labels.some((label) => label.includes("کدپرسنلی"))
          && labels.some((label) => label.includes("گزارشفردی"))
          ? [index]
          : [];
      });
      for (const identityIndex of identityIndexes) {
        const { deviceCode, personnelName } = extractAttendanceBlockIdentity(
          raw.slice(Math.max(0, identityIndex - 1), identityIndex + 2),
        );
        const headerRowIndex = raw
          .slice(identityIndex + 1, identityIndex + 6)
          .findIndex((row) => row.some((cell) => normalizeWorkbookText(cell) === "تاریخ"));
        if (headerRowIndex < 0) continue;
        const dataStart = identityIndex + headerRowIndex + 2;
        const nextIdentity = identityIndexes.find((index) => index > identityIndex) ?? raw.length;
        for (let rowIndex = dataStart; rowIndex < Math.min(dataStart + 31, nextIdentity); rowIndex += 1) {
          const row = raw[rowIndex] || [];
          const workDate = String(row[35] || "").replace(/[۰-۹]/g, (digit) =>
            String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)),
          );
          if (!/^\d{4}\/\d{2}\/\d{2}$/.test(workDate)) continue;
          rows.push({
            deviceCode,
            personnelName,
            workDate,
            weekday: row[41],
            status: row[29],
            firstIn: row[27],
            lastOut: row[23],
            workedMinutes: timeMinutes(row[9]),
            overtimeMinutes: timeMinutes(row[2]),
            undertimeMinutes: timeMinutes(row[4]),
            delayMinutes: timeMinutes(row[8]),
            earlyLeaveMinutes: timeMinutes(row[6]),
            hourlyLeaveMinutes: timeMinutes(row[1]),
          });
        }
      }
      if (!rows.length) {
        const headerIndex = raw.findIndex((row) => {
          const headers = row.map(normalizeWorkbookText);
          return headers.some((header) => header.includes("تاریخ"))
            && headers.some((header) => /نام|پرسنل|شناسه/.test(header));
        });
        if (headerIndex >= 0) {
          const headers = raw[headerIndex].map(normalizeWorkbookText);
          const column = (...aliases: string[]) => {
            const expected = aliases.map(normalizeWorkbookText);
            return headers.findIndex((header) => expected.some((alias) => header === alias || header.startsWith(alias)));
          };
          const columns = {
            deviceCode: column("شماره پرسنلی", "کد پرسنلی", "شناسه", "کد"),
            personnelName: column("نام و نام خانوادگی", "نام پرسنل", "نام"),
            workDate: column("تاریخ", "تاریخ کارکرد"),
            weekday: column("روز هفته", "روز"),
            status: column("وضعیت"),
            firstIn: column("اولین ورود", "ورود"),
            lastOut: column("آخرین خروج", "خروج"),
            workedMinutes: column("کارکرد", "مدت کارکرد"),
            overtimeMinutes: column("اضافه کار", "اضافه کاری"),
            undertimeMinutes: column("کسر کار", "کسری کار"),
            delayMinutes: column("تاخیر", "تأخیر"),
            earlyLeaveMinutes: column("تعجیل", "خروج زودهنگام"),
            hourlyLeaveMinutes: column("مرخصی ساعتی"),
          };
          const value = (row: unknown[], index: number) => index >= 0 ? row[index] : "";
          for (const row of raw.slice(headerIndex + 1)) {
            const workDate = String(value(row, columns.workDate) || "")
              .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
              .replaceAll("-", "/")
              .slice(0, 10);
            if (!/^1[34]\d{2}\/\d{2}\/\d{2}$/.test(workDate)) continue;
            rows.push({
              deviceCode: String(value(row, columns.deviceCode) || "").trim(),
              personnelName: String(value(row, columns.personnelName) || "").trim(),
              workDate,
              weekday: value(row, columns.weekday), status: value(row, columns.status),
              firstIn: value(row, columns.firstIn), lastOut: value(row, columns.lastOut),
              workedMinutes: timeMinutes(value(row, columns.workedMinutes)),
              overtimeMinutes: timeMinutes(value(row, columns.overtimeMinutes)),
              undertimeMinutes: timeMinutes(value(row, columns.undertimeMinutes)),
              delayMinutes: timeMinutes(value(row, columns.delayMinutes)),
              earlyLeaveMinutes: timeMinutes(value(row, columns.earlyLeaveMinutes)),
              hourlyLeaveMinutes: timeMinutes(value(row, columns.hourlyLeaveMinutes)),
            });
          }
        }
      }
      if (!rows.length) throw new Error("ساختار فایل حضور‌وغیاب شناخته نشد.");
      const detectedAttendancePeriod = String(rows[0]?.workDate || "").slice(0, 7);
      const attendancePeriod = /^1[34]\d{2}\/\d{2}$/.test(detectedAttendancePeriod)
        ? detectedAttendancePeriod
        : periodLabel;
      if (attendancePeriod !== periodLabel) setPeriodLabel(attendancePeriod);
      const summary = await mutate({
        action: "import-attendance",
        periodLabel: attendancePeriod,
        sourceFile: file.name,
        rows,
      });
      setMessage(
        `${formatNumber(summary?.matchedRows || 0)} ردیف از ${formatNumber(summary?.totalRows || rows.length)} رکورد اثر انگشت به پرونده پرسنلی متصل شد؛ ${formatNumber(summary?.unmatchedRows || 0)} ردیف بی‌تطبیق است.`,
      );
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : "ورود فایل حضور‌وغیاب انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const reconciliationRows = useMemo(() => {
    type AttendanceAggregate = {
      personnelId: string;
      personnelName: string;
      deviceCode: string;
      workDates: Set<string>;
      overtimeMinutes: number;
      undertimeMinutes: number;
      hourlyLeaveMinutes: number;
      attendanceLeaveMinutes: number;
    };
    const attendanceByPerson = new Map<string, AttendanceAggregate>();
    for (const row of attendance.filter((item) => item.workDate.startsWith(`${periodLabel}/`))) {
      const key = row.personnelId || `device:${row.deviceCode || row.personnelName}`;
      const current = attendanceByPerson.get(key) || {
        personnelId: row.personnelId,
        personnelName: row.personnelName,
        deviceCode: row.deviceCode,
        workDates: new Set<string>(),
        overtimeMinutes: 0,
        undertimeMinutes: 0,
        hourlyLeaveMinutes: 0,
        attendanceLeaveMinutes: 0,
      };
      if (row.workedMinutes > 0 || row.firstIn || row.lastOut) current.workDates.add(row.workDate);
      current.overtimeMinutes += Number(row.overtimeMinutes || 0);
      current.undertimeMinutes += Number(row.undertimeMinutes || 0);
      current.hourlyLeaveMinutes += Number(row.hourlyLeaveMinutes || 0);
      current.attendanceLeaveMinutes += Number(row.hourlyLeaveMinutes || 0);
      if (isDailyLeaveStatus(row.status)) current.attendanceLeaveMinutes += 510;
      attendanceByPerson.set(key, current);
    }
    const registeredLeaveMinutes = new Map<string, number>();
    for (const leave of leaves.filter((item) => item.status === "registered")) {
      let minutes = Number(leave.minutes || 0);
      if (leave.leaveType === "daily") {
        let covered: string[] = [];
        try {
          covered = JSON.parse(leave.coveredDates || "[]") as string[];
        } catch {
          covered = [leave.leaveDate];
        }
        if (!covered.length) covered = [leave.leaveDate];
        minutes = covered.filter((date) => date.startsWith(`${periodLabel}/`)).length * 510;
      } else if (!leave.leaveDate.startsWith(`${periodLabel}/`)) {
        minutes = 0;
      }
      registeredLeaveMinutes.set(leave.personnelId, (registeredLeaveMinutes.get(leave.personnelId) || 0) + minutes);
    }
    const payrollByPerson = new Map(
      entries.filter((entry) => entry.periodLabel === periodLabel).map((entry) => [entry.personnelId, entry]),
    );
    const keys = new Set([...payrollByPerson.keys(), ...attendanceByPerson.keys()]);
    return [...keys].map((key) => {
      const payroll = payrollByPerson.get(key);
      const device = attendanceByPerson.get(key);
      const reportedLeaveMinutes = Number(payroll?.reportedLeaveDays || 0) * 510 + Number(payroll?.reportedLeaveMinutes || 0);
      const registeredMinutes = registeredLeaveMinutes.get(key) || 0;
      const differences: string[] = [];
      if (payroll && device) {
        if (Math.abs(Number(payroll.overtimeMinutes || 0) - device.overtimeMinutes) > 1) differences.push("اضافه‌کار");
        if (Math.abs(Number(payroll.undertimeMinutes || 0) - device.undertimeMinutes) > 1) differences.push("کسرکار");
        if (Math.abs(reportedLeaveMinutes - device.attendanceLeaveMinutes) > 1) differences.push("مرخصی");
      }
      const status = !payroll
        ? "attendance-only"
        : !device
          ? "attendance-missing"
          : differences.length
            ? "mismatch"
            : "matched";
      return {
        key,
        personnelName: payroll?.personnelName || device?.personnelName || "بدون نام",
        deviceCode: device?.deviceCode || "—",
        payrollWorkDays: Number(payroll?.workDays || 0),
        attendanceDays: device?.workDates.size || 0,
        payrollOvertime: Number(payroll?.overtimeMinutes || 0),
        attendanceOvertime: device?.overtimeMinutes || 0,
        payrollUndertime: Number(payroll?.undertimeMinutes || 0),
        attendanceUndertime: device?.undertimeMinutes || 0,
        reportedLeaveMinutes,
        registeredLeaveMinutes: registeredMinutes,
        attendanceLeaveMinutes: device?.attendanceLeaveMinutes || 0,
        differences,
        status,
      };
    }).sort((left, right) => {
      const weight = (status: string) => status === "mismatch" ? 0 : status.includes("missing") ? 1 : 2;
      return weight(left.status) - weight(right.status) || left.personnelName.localeCompare(right.personnelName, "fa");
    });
  }, [attendance, entries, leaves, periodLabel]);
  const reconciliationMismatchCount = reconciliationRows.filter((row) =>
    row.status === "mismatch" || row.status === "attendance-missing",
  ).length;
  const attendanceOnlyCount = reconciliationRows.filter(
    (row) => row.status === "attendance-only",
  ).length;
  const activeAdvances = advances.filter((advance) => advance.status === "active");
  return (
    <section className="payroll-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">پرونده پرسنلی، کارکرد و کسورات</p>
          <h1>حقوق و دستمزد</h1>
          <p className="muted">
            پرونده ثابت پرسنل یک‌بار تکمیل می‌شود؛ فایل حقوق و حضور‌وغیاب هر ماه
            وارد و ردیف‌های متفاوت برای بررسی جدا می‌شوند.
          </p>
        </div>
        <div className="row-actions">
          <button type="button" className="secondary" onClick={exportPayroll}>
            خروجی Excel
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => window.print()}
          >
            چاپ / PDF
          </button>
        </div>
      </div>
      <WorkspaceSubnav
        label="بخش‌های حقوق"
        items={tabs}
        active={tab}
        onChange={setTab}
      />
      {(error || message) && (
        <div className={error ? "form-error" : "profile-success"}>
          {error || message}
        </div>
      )}
      {(tab === "payroll" || tab === "reconciliation") && (
        <PayrollPeriodPicker value={periodLabel} onChange={setPeriodLabel} />
      )}
      {initialTab !== "shifts" && (
        <div className="payroll-kpis">
          <article className="panel">
            <span>ردیف حقوق دوره</span>
            <strong>{formatNumber(visibleEntries.length)}</strong>
            <small>{periodLabel}</small>
          </article>
          <article className="panel">
            <span>خالص پرداختی ثبت‌شده</span>
            <strong>{formatNumber(visibleEntries.reduce((sum, entry) => sum + Number(entry.netPay || 0), 0))}</strong>
            <small>ریال</small>
          </article>
          <article className="panel">
            <span>مساعده فعال</span>
            <strong>{formatNumber(activeAdvances.length)}</strong>
            <small>{formatNumber(activeAdvances.reduce((sum, advance) => sum + Number(advance.amount || 0), 0))} ریال</small>
          </article>
          <article className={`panel ${reconciliationMismatchCount ? "warning-card" : "ok-card"}`}>
            <span>نیازمند بررسی</span>
            <strong>{formatNumber(reconciliationMismatchCount)}</strong>
            <small>فقط مغایرت واقعی یا حقوقِ بدون فایل دستگاه</small>
          </article>
        </div>
      )}
      {tab === "reconciliation" && (
        <>
          <div className="payroll-import-grid">
            <article className="panel payroll-import-card">
              <div>
                <span className="payroll-step">۱</span>
                <h3>فایل حقوق ماه</h3>
                <p>
                  قالب فایل «حقوق مرداد ۰۵» شناخته می‌شود. اطلاعات ثابت پرونده
                  فقط در صورت وجود مقدار جدید به‌روزرسانی می‌شوند.
                </p>
              </div>
              <label className="backup-file">
                انتخاب فایل حقوق
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={saving}
                  onChange={(event) => void importPayroll(event.target.files?.[0])}
                />
              </label>
            </article>
            <article className="panel payroll-import-card">
              <div>
                <span className="payroll-step">۲</span>
                <h3>فایل دستگاه اثر انگشت</h3>
                <p>
                  پس از ورود فایل، شناسه دستگاه و نام با پرونده پرسنلی تطبیق و
                  اضافه‌کار، کسرکار و مرخصی با فایل حقوق مقایسه می‌شود.
                </p>
              </div>
              <label className="backup-file">
                انتخاب فایل اثر انگشت
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={saving}
                  onChange={(event) => void importAttendance(event.target.files?.[0])}
                />
              </label>
            </article>
          </div>
          <article className="panel table-panel payroll-reconciliation">
            <div className="panel-head">
              <div>
                <h3>نتیجه مغایرت‌گیری {periodLabel}</h3>
                <p>روز حضور فقط برای مشاهده است؛ مغایرت بر اساس اضافه‌کار، کسرکار و مرخصی تعیین می‌شود. افرادِ فقط در فایل دستگاه، اطلاعاتی هستند و خطا محسوب نمی‌شوند.</p>
              </div>
              <span className={`badge ${reconciliationMismatchCount ? "red" : "green"}`}>
                {formatNumber(reconciliationMismatchCount)} مورد نیازمند بررسی
              </span>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>پرسنل</th>
                    <th>کارکرد حقوق / حضور</th>
                    <th>اضافه‌کار حقوق / دستگاه</th>
                    <th>کسرکار حقوق / دستگاه</th>
                    <th>مرخصی حقوق / دستگاه</th>
                    <th>نتیجه</th>
                  </tr>
                </thead>
                <tbody>
                  {reconciliationRows.length ? reconciliationRows.map((row) => (
                    <tr key={row.key} className={row.status === "mismatch" ? "reconciliation-mismatch" : ""}>
                      <td>
                        <b>{row.personnelName}</b>
                        <small className="table-subline">شناسه دستگاه: {row.deviceCode}</small>
                      </td>
                      <td>{formatNumber(row.payrollWorkDays)} / {formatNumber(row.attendanceDays)} روز</td>
                      <td>{formatNumber(row.payrollOvertime)} / {formatNumber(row.attendanceOvertime)} دقیقه</td>
                      <td>{formatNumber(row.payrollUndertime)} / {formatNumber(row.attendanceUndertime)} دقیقه</td>
                      <td>
                        {formatNumber(row.reportedLeaveMinutes)} / {formatNumber(row.attendanceLeaveMinutes)} دقیقه
                        {row.registeredLeaveMinutes > 0 && <small className="table-subline">ثبت سامانه: {formatNumber(row.registeredLeaveMinutes)} دقیقه</small>}
                      </td>
                      <td>
                        <span className={`reconciliation-status ${row.status}`}>
                          {row.status === "matched" ? "تطبیق" : row.status === "mismatch" ? `مغایرت: ${row.differences.join("، ")}` : row.status === "attendance-only" ? "فقط در فایل دستگاه" : "فایل اثر انگشت وارد نشده"}
                        </span>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={6} className="empty-cell">ابتدا فایل حقوق و سپس فایل اثر انگشت این دوره را وارد کنید.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
          {attendanceOnlyCount > 0 && (
            <p className="payroll-attendance-note">
              {formatNumber(attendanceOnlyCount)} نفر فقط در فایل دستگاه دیده شدند؛ برای این دوره ردیف حقوق ندارند و در شمار مغایرت قرار نگرفته‌اند.
            </p>
          )}
          {importBatches.length > 0 && (
            <article className="panel table-panel payroll-import-history">
              <div className="panel-head"><div><h3>سابقه ورود فایل‌ها</h3><p>هر بار ورود با تعداد ردیف‌های بی‌تطبیق نگهداری می‌شود.</p></div></div>
              <div className="responsive-table">
                <table>
                  <thead><tr><th>نوع</th><th>فایل / دوره</th><th>کل</th><th>تطبیق</th><th>بی‌تطبیق</th><th>ثبت‌کننده / زمان</th></tr></thead>
                  <tbody>{importBatches.map((batch) => (
                    <tr key={batch.id}>
                      <td>{batch.importType === "payroll" ? "حقوق" : "اثر انگشت"}</td>
                      <td><b>{batch.sourceFile}</b><small className="table-subline">{batch.periodLabel || "—"}</small></td>
                      <td>{formatNumber(batch.totalRows)}</td>
                      <td>{formatNumber(batch.matchedRows)}</td>
                      <td>{formatNumber(batch.unmatchedRows)}</td>
                      <td>{batch.createdByName}<small className="table-subline">{formatJalaliDateTime(batch.createdAt)}</small></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </article>
          )}
        </>
      )}
      {tab === "leaves" && (
        <>
          <form className="panel warehouse-form" onSubmit={saveLeave}>
            <div className="panel-head">
              <div>
                <h3>ثبت مرخصی پرسنل</h3>
                <p>
                  مرخصی روزانه می‌تواند یک روز یا یک بازه پیوسته باشد؛ روزهای
                  هر ماه به‌صورت دقیق در محاسبات همان دوره شمرده می‌شوند.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                پرسنل
                <select name="personnelId" required>
                  <option value="">انتخاب پرسنل</option>
                  {personnel
                    .filter((person) => Boolean(person.isActive))
                    .map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.fullName} · {person.personnelNo}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                نوع مرخصی
                <select
                  name="leaveType"
                  value={leaveType}
                  onChange={(event) => setLeaveType(event.target.value as "daily" | "hourly")}
                >
                  <option value="daily">روزانه</option>
                  <option value="hourly">ساعتی</option>
                </select>
              </label>
              <JalaliDatePicker
                label={leaveType === "daily" ? "از تاریخ" : "تاریخ مرخصی"}
                name="leaveDate"
                value={leaveStartDate}
                onChange={(value) => {
                  setLeaveStartDate(value);
                  if (leaveType === "hourly" || leaveEndDate < value) setLeaveEndDate(value);
                }}
              />
              {leaveType === "daily" ? (
                <JalaliDatePicker
                  label="تا تاریخ"
                  name="leaveEndDate"
                  value={leaveEndDate}
                  onChange={setLeaveEndDate}
                />
              ) : (
                <>
                  <label>
                    شروع
                    <input name="startTime" type="time" required />
                  </label>
                  <label>
                    پایان
                    <input name="endTime" type="time" required />
                  </label>
                </>
              )}
              <label>
                توضیحات
                <input name="notes" />
              </label>
            </div>
            {leaveType === "daily" && (
              <div className={`leave-duration-summary ${jalaliDateRange(leaveStartDate, leaveEndDate).length ? "valid" : "invalid"}`}>
                {jalaliDateRange(leaveStartDate, leaveEndDate).length
                  ? `${formatNumber(jalaliDateRange(leaveStartDate, leaveEndDate).length)} روز پیوسته از ${leaveStartDate} تا ${leaveEndDate}`
                  : "تاریخ پایان باید مساوی یا بعد از تاریخ شروع باشد و بازه حداکثر ۳۶۶ روز است."}
              </div>
            )}
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                ثبت مرخصی
              </button>
            </div>
          </form>
          <article className="panel table-panel">
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>بازه</th>
                    <th>پرسنل</th>
                    <th>نوع</th>
                    <th>ساعت</th>
                    <th>مدت</th>
                    <th>توضیحات</th>
                    <th>ثبت‌کننده</th>
                  </tr>
                </thead>
                <tbody>
                  {leaves.length ? (
                    leaves.map((leave) => (
                      <tr key={leave.id}>
                        <td>
                          {leave.leaveDate}
                          {leave.leaveType === "daily" && leave.leaveEndDate !== leave.leaveDate && (
                            <small className="table-subline">تا {leave.leaveEndDate}</small>
                          )}
                        </td>
                        <td>
                          <b>{leave.personnelName}</b>
                        </td>
                        <td>
                          {leave.leaveType === "hourly" ? "ساعتی" : "روزانه"}
                        </td>
                        <td>
                          {leave.leaveType === "hourly"
                            ? `${leave.startTime} تا ${leave.endTime}`
                            : "تمام روز"}
                        </td>
                        <td>
                          {leave.leaveType === "hourly"
                            ? `${formatNumber(leave.minutes)} دقیقه`
                            : `${formatNumber(leave.durationDays || 1)} روز`}
                        </td>
                        <td>{leave.notes || "—"}</td>
                        <td>{leave.createdByName}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="empty-cell">
                        مرخصی ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "advances" && (
        <>
          <form className="panel warehouse-form" onSubmit={saveAdvance}>
            <div className="panel-head">
              <div>
                <h3>ثبت مساعده پرسنل</h3>
                <p>
                  مساعده مستقل از ردیف حقوق ثبت می‌شود؛ مبلغ هر قسط از مبلغ کل
                  و تعداد اقساط محاسبه و سابقه تسویه یا لغو حفظ می‌شود.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                پرسنل
                <select name="personnelId" required>
                  <option value="">انتخاب پرسنل</option>
                  {personnel.filter((person) => Boolean(person.isActive)).map((person) => (
                    <option value={person.id} key={person.id}>{person.fullName} · {person.personnelNo}</option>
                  ))}
                </select>
              </label>
              <JalaliDatePicker label="تاریخ مساعده" name="requestDate" defaultValue={todayJalali} />
              <label>
                مبلغ مساعده (ریال)
                <input name="amount" type="number" min="1" required />
              </label>
              <label>
                تعداد اقساط
                <input name="installmentCount" type="number" min="1" max="36" defaultValue="1" required />
              </label>
              <label>
                اولین دوره کسر
                <input name="firstDeductionPeriod" defaultValue={periodLabel} pattern="1[34][0-9]{2}/(0[1-9]|1[0-2])" placeholder="۱۴۰۵/۰۵" required />
              </label>
              <label className="span-two">
                توضیحات
                <input name="notes" placeholder="علت، توافق یا توضیح تکمیلی" />
              </label>
            </div>
            <div className="form-actions"><button className="primary" disabled={saving}>ثبت مساعده</button></div>
          </form>
          <article className="panel table-panel">
            <div className="panel-head">
              <div><h3>دفتر مساعده‌ها</h3><p>{formatNumber(activeAdvances.length)} مساعده فعال از {formatNumber(advances.length)} سابقه</p></div>
            </div>
            <div className="responsive-table">
              <table>
                <thead><tr><th>شماره / تاریخ</th><th>پرسنل</th><th>مبلغ</th><th>اقساط</th><th>شروع کسر</th><th>وضعیت</th><th>توضیحات</th><th>عملیات</th></tr></thead>
                <tbody>
                  {advances.length ? advances.map((advance) => (
                    <tr key={advance.id}>
                      <td><b>{advance.advanceNo}</b><small className="table-subline">{advance.requestDate}</small></td>
                      <td>{advance.personnelName}</td>
                      <td>{formatNumber(advance.amount)} ریال</td>
                      <td>{formatNumber(advance.installmentCount)} × {formatNumber(advance.installmentAmount)}</td>
                      <td>{advance.firstDeductionPeriod}</td>
                      <td><span className={`status ${advance.status === "active" ? "pending" : advance.status === "settled" ? "done" : "rejected"}`}>{advance.status === "active" ? "فعال" : advance.status === "settled" ? "تسویه‌شده" : "لغوشده"}</span></td>
                      <td>{advance.notes || "—"}</td>
                      <td>
                        <div className="row-actions">
                          {advance.status === "active" ? (
                            <>
                              <button type="button" className="row-edit" onClick={() => void setAdvanceStatus(advance, "settled")}>تسویه</button>
                              <button type="button" className="row-delete" onClick={() => void setAdvanceStatus(advance, "cancelled")}>لغو</button>
                            </>
                          ) : (
                            <button type="button" className="secondary" onClick={() => void setAdvanceStatus(advance, "active")}>بازفعال‌سازی</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )) : <tr><td colSpan={8} className="empty-cell">هنوز مساعده‌ای ثبت نشده است.</td></tr>}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "attendance" && (
        <>
          <article className="panel">
            <div className="panel-head">
              <div>
                <h3>ورود فایل دستگاه حضور‌وغیاب</h3>
                <p>
                  ورود، خروج، کارکرد، تأخیر، تعجیل، اضافه‌کار، کسرکار و وضعیت
                  روزانه خوانده می‌شود. برای اتصال خودکار، شماره پرسنلی را برابر
                  شناسه دستگاه ثبت کنید.
                </p>
              </div>
              <label className="backup-file">
                انتخاب Excel
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(event) =>
                    void importAttendance(event.target.files?.[0])
                  }
                />
              </label>
            </div>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>ریز حضور و غیاب</h3>
                <p>{formatNumber(attendance.length)} رکورد ثبت‌شده</p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>پرسنل / شناسه</th>
                    <th>وضعیت</th>
                    <th>ورود / خروج</th>
                    <th>کارکرد</th>
                    <th>اضافه‌کار</th>
                    <th>کسرکار</th>
                    <th>تأخیر</th>
                  </tr>
                </thead>
                <tbody>
                  {attendance.length ? (
                    attendance.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {row.workDate}
                          <small className="table-subline">{row.weekday}</small>
                        </td>
                        <td>
                          <b>{row.personnelName}</b>
                          <small className="table-subline">
                            {row.deviceCode}
                          </small>
                        </td>
                        <td>{row.status}</td>
                        <td>
                          {row.firstIn || "—"} / {row.lastOut || "—"}
                        </td>
                        <td>{formatNumber(row.workedMinutes)} دقیقه</td>
                        <td>{formatNumber(row.overtimeMinutes)}</td>
                        <td>{formatNumber(row.undertimeMinutes)}</td>
                        <td>{formatNumber(row.delayMinutes)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="empty-cell">
                        هنوز فایل حضور‌وغیاب وارد نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "personnel" && (
        <>
          {permissions.canEditPersonnel ? (
            <form
              key={selectedPerson?.id || "new-person"}
              className="panel warehouse-form"
              onSubmit={savePersonnel}
            >
              <div className="panel-head">
                <div>
                  <h3>
                    {selectedPerson ? "ویرایش پرونده پرسنلی" : "افزودن پرسنل"}
                  </h3>
                  <p>
                    اطلاعات شغلی، بانکی و بیمه‌ای این پرونده مستقیماً در خروجی
                    حقوق مالی استفاده می‌شود.
                  </p>
                </div>
                {selectedPerson && (
                  <button
                    type="button"
                    className="row-delete"
                    onClick={() => setSelectedPerson(null)}
                  >
                    انصراف
                  </button>
                )}
              </div>
              <div className="fields four">
                <label>
                  شماره پرسنلی
                  <input
                    name="personnelNo"
                    defaultValue={selectedPerson?.personnelNo}
                    required
                  />
                </label>
                <label>
                  نام کامل
                  <input
                    name="fullName"
                    defaultValue={selectedPerson?.fullName}
                    required
                  />
                </label>
                <label>
                  واحد
                  <input
                    name="department"
                    defaultValue={selectedPerson?.department || "مونتاژ"}
                    required
                  />
                </label>
                <label>
                  سمت
                  <input
                    name="jobTitle"
                    defaultValue={selectedPerson?.jobTitle || "اپراتور"}
                    required
                  />
                </label>
                <label>
                  موبایل
                  <input name="mobile" defaultValue={selectedPerson?.mobile} />
                </label>
                <JalaliDatePicker
                  label="تاریخ شروع به کار"
                  name="employmentStartDate"
                  defaultValue={selectedPerson?.employmentStartDate || ""}
                />
                <label>
                  وضعیت تأهل
                  <select
                    name="maritalStatus"
                    defaultValue={selectedPerson?.maritalStatus || ""}
                  >
                    <option value="">انتخاب</option>
                    <option value="مجرد">مجرد</option>
                    <option value="متأهل">متأهل</option>
                  </select>
                </label>
                <label>
                  تعداد فرزند
                  <input
                    name="childrenCount"
                    type="number"
                    min="0"
                    defaultValue={selectedPerson?.childrenCount || 0}
                  />
                </label>
                <label>
                  وضعیت فرزندان
                  <input
                    name="childrenStatus"
                    defaultValue={selectedPerson?.childrenStatus}
                    placeholder="سن، محصل یا دانشجو"
                  />
                </label>
                <label>
                  سوابق بیمه
                  <input
                    name="insuranceHistory"
                    defaultValue={selectedPerson?.insuranceHistory}
                    placeholder="مثلاً ۲ سال و ۹ ماه"
                  />
                </label>
                <label>
                  نام بانک
                  <input
                    name="bankName"
                    defaultValue={selectedPerson?.bankName}
                  />
                </label>
                <label>
                  شماره کارت
                  <input
                    name="cardNo"
                    dir="ltr"
                    defaultValue={selectedPerson?.cardNo}
                  />
                </label>
                <label>
                  شماره شبا
                  <input
                    name="iban"
                    dir="ltr"
                    defaultValue={selectedPerson?.iban}
                  />
                </label>
                <label>
                  نام صاحب حساب
                  <input
                    name="accountHolderName"
                    defaultValue={selectedPerson?.accountHolderName}
                  />
                </label>
                <label>
                  شیفت پیش‌فرض
                  <select
                    name="defaultShiftId"
                    defaultValue={selectedPerson?.defaultShiftId || "SHIFT-1"}
                  >
                    {shifts
                      .filter((shift) => Boolean(shift.isActive))
                      .map((shift) => (
                        <option value={shift.id} key={shift.id}>
                          {shift.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  مسیر سرویس
                  <input
                    name="serviceRoute"
                    defaultValue={selectedPerson?.serviceRoute}
                  />
                </label>
                <label className="inline-check">
                  <input
                    name="isActive"
                    type="checkbox"
                    defaultChecked={
                      selectedPerson ? Boolean(selectedPerson.isActive) : true
                    }
                  />{" "}
                  فعال
                </label>
              </div>
              <div className="form-actions">
                <button className="primary" disabled={saving}>
                  ذخیره پرونده
                </button>
              </div>
            </form>
          ) : (
            <div className="notice">
              <span>🔒</span>
              <b>این نقش فقط اجازه مشاهده فهرست پرسنل را دارد.</b>
            </div>
          )}
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>فهرست پرسنل</h3>
                <p>
                  {formatNumber(
                    personnel.filter((person) => Boolean(person.isActive))
                      .length,
                  )}{" "}
                  فعال ·{" "}
                  {formatNumber(
                    personnel.filter((person) => !person.isActive).length,
                  )}{" "}
                  بایگانی‌شده
                </p>
              </div>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>شماره</th>
                    <th>نام</th>
                    <th>واحد / سمت</th>
                    <th>شروع / بیمه</th>
                    <th>بانک / شبا</th>
                    <th>شیفت</th>
                    <th>وضعیت</th>
                    {permissions.canEditPersonnel && <th>عملیات</th>}
                  </tr>
                </thead>
                <tbody>
                  {personnel.map((person) => (
                    <tr key={person.id}>
                      <td>{person.personnelNo}</td>
                      <td>
                        <b>{person.fullName}</b>
                        <small className="table-subline">
                          {person.maritalStatus || "—"} ·{" "}
                          {formatNumber(person.childrenCount || 0)} فرزند
                        </small>
                      </td>
                      <td>
                        {person.department}
                        <small className="table-subline">
                          {person.jobTitle}
                        </small>
                      </td>
                      <td>
                        {person.employmentStartDate || "—"}
                        <small className="table-subline">
                          {person.insuranceHistory || "سابقه بیمه ثبت نشده"}
                        </small>
                      </td>
                      <td>
                        {person.bankName || "—"}
                        <small className="table-subline" dir="ltr">
                          {person.iban || "—"}
                        </small>
                      </td>
                      <td>
                        {shifts.find(
                          (shift) => shift.id === person.defaultShiftId,
                        )?.name || "—"}
                      </td>
                      <td>
                        <span
                          className={`status ${person.isActive ? "done" : "pending"}`}
                        >
                          {person.isActive ? "فعال" : "بایگانی‌شده"}
                        </span>
                      </td>
                      {permissions.canEditPersonnel && (
                        <td>
                          <div className="row-actions">
                            <button
                              className="row-edit"
                              type="button"
                              onClick={() => setSelectedPerson(person)}
                            >
                              ویرایش
                            </button>
                            <button
                              className={
                                person.isActive ? "row-delete" : "secondary"
                              }
                              type="button"
                              disabled={saving}
                              onClick={() =>
                                void changePersonnelArchive(person)
                              }
                            >
                              {person.isActive ? "بایگانی" : "بازگردانی"}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "shifts" && (
        <>
          <form
            key={selectedShift?.id || "new-shift"}
            className="panel warehouse-form"
            onSubmit={saveShift}
          >
            <div className="panel-head">
              <div>
                <h3>{selectedShift ? "ویرایش شیفت" : "تعریف شیفت"}</h3>
                <p>
                  ساعت شروع، پایان و استراحت برای فرم‌های روزانه استفاده می‌شود.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                کد
                <input
                  name="code"
                  defaultValue={selectedShift?.code}
                  required
                />
              </label>
              <label>
                نام
                <input
                  name="name"
                  defaultValue={selectedShift?.name}
                  required
                />
              </label>
              <label>
                شروع
                <input
                  name="startTime"
                  type="time"
                  defaultValue={selectedShift?.startTime || "07:00"}
                  required
                />
              </label>
              <label>
                پایان
                <input
                  name="endTime"
                  type="time"
                  defaultValue={selectedShift?.endTime || "17:00"}
                  required
                />
              </label>
              <label>
                استراحت (دقیقه)
                <input
                  name="breakMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedShift?.breakMinutes ?? 90}
                />
              </label>
              <label className="inline-check">
                <input
                  name="isActive"
                  type="checkbox"
                  defaultChecked={
                    selectedShift ? Boolean(selectedShift.isActive) : true
                  }
                />{" "}
                فعال
              </label>
            </div>
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                ذخیره شیفت
              </button>
            </div>
          </form>
          <article className="panel table-panel">
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>کد</th>
                    <th>نام</th>
                    <th>شروع</th>
                    <th>پایان</th>
                    <th>استراحت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {shifts.map((shift) => (
                    <tr key={shift.id}>
                      <td>{shift.code}</td>
                      <td>{shift.name}</td>
                      <td>{shift.startTime}</td>
                      <td>{shift.endTime}</td>
                      <td>{formatNumber(shift.breakMinutes)} دقیقه</td>
                      <td>
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => setSelectedShift(shift)}
                        >
                          ویرایش
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {tab === "payroll" && (
        <>
          <form
            key={selectedEntry?.id || "new-payroll"}
            className="panel warehouse-form"
            onSubmit={savePayroll}
          >
            <div className="panel-head">
              <div>
                <h3>
                  {selectedEntry
                    ? "ویرایش ردیف حقوق"
                    : "ثبت کارکرد و حقوق ماهانه"}
                </h3>
                <p>
                  مبالغ پایه پس از دریافت لیست حقوقی نهایی تکمیل می‌شوند؛ همه
                  تغییرات در ممیزی می‌مانند.
                </p>
              </div>
            </div>
            <div className="fields four">
              <label>
                دوره
                <input
                  name="periodLabel"
                  value={selectedEntry?.periodLabel || periodLabel}
                  onChange={(event) => setPeriodLabel(event.target.value)}
                  placeholder="۱۴۰۵/۰۵"
                  required
                />
              </label>
              <label>
                پرسنل
                <select
                  name="personnelId"
                  defaultValue={selectedEntry?.personnelId || ""}
                  required
                >
                  <option value="">انتخاب پرسنل</option>
                  {personnel
                    .filter((person) => Boolean(person.isActive))
                    .map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.fullName} · {person.personnelNo}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                روزهای کارکرد
                <input
                  name="workDays"
                  type="number"
                  min="0"
                  step="0.5"
                  defaultValue={selectedEntry?.workDays || 0}
                />
              </label>
              <label>
                مرخصی فایل (روز)
                <input
                  name="reportedLeaveDays"
                  type="number"
                  min="0"
                  step="0.5"
                  defaultValue={selectedEntry?.reportedLeaveDays || 0}
                />
              </label>
              <label>
                مرخصی فایل (دقیقه)
                <input
                  name="reportedLeaveMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.reportedLeaveMinutes || 0}
                />
              </label>
              <label>
                کل مرخصی استفاده‌شده
                <input
                  name="totalLeaveUsedText"
                  defaultValue={selectedEntry?.totalLeaveUsedText || ""}
                  placeholder="مثلاً ۱۴ روز + ۳ ساعت"
                />
              </label>
              <label>
                حقوق پایه
                <input
                  name="baseSalary"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.baseSalary || 0}
                />
              </label>
              <label>
                اضافه‌کار (دقیقه)
                <input
                  name="overtimeMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.overtimeMinutes || 0}
                />
              </label>
              <label>
                مبلغ اضافه‌کار
                <input
                  name="overtimeAmount"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.overtimeAmount || 0}
                />
              </label>
              <label>
                کسرکار (دقیقه)
                <input
                  name="undertimeMinutes"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.undertimeMinutes || 0}
                />
              </label>
              <label>
                مبلغ کسرکار
                <input
                  name="undertimeAmount"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.undertimeAmount || 0}
                />
              </label>
              <label>
                هزینه ناهار
                <input
                  name="lunchCost"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.lunchCost || 0}
                />
              </label>
              <label>
                جریمه انضباطی
                <input
                  name="disciplinaryFine"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.disciplinaryFine || 0}
                />
              </label>
              <label>
                جریمه عملکرد
                <input
                  name="performanceFine"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.performanceFine || 0}
                />
              </label>
              <label>
                پاداش عملکرد
                <input
                  name="performanceReward"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.performanceReward || 0}
                />
              </label>
              <label>
                کسر مساعده
                <input
                  name="advanceDeduction"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.advanceDeduction || 0}
                />
              </label>
              <label>
                چندمین مساعده سال
                <input
                  name="advanceSequence"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.advanceSequence || 0}
                />
              </label>
              <label>
                بیمه
                <input
                  name="insuranceDeduction"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.insuranceDeduction || 0}
                />
              </label>
              <label>
                مالیات
                <input
                  name="taxDeduction"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.taxDeduction || 0}
                />
              </label>
              <label>
                سایر مزایا
                <input
                  name="otherEarnings"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.otherEarnings || 0}
                />
              </label>
              <label>
                سایر کسورات
                <input
                  name="otherDeductions"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.otherDeductions || 0}
                />
              </label>
              <label>
                هزینه سرویس راننده
                <input
                  name="serviceDriverCost"
                  type="number"
                  min="0"
                  defaultValue={selectedEntry?.serviceDriverCost || 0}
                />
              </label>
            </div>
            <label className="full-field">
              توضیحات
              <textarea name="notes" defaultValue={selectedEntry?.notes} />
            </label>
            <div className="form-actions">
              <button className="primary" disabled={saving}>
                ذخیره ردیف حقوق
              </button>
            </div>
          </form>
          <article className="panel table-panel">
            <div className="panel-head">
              <label>
                نمایش دوره
                <input
                  value={periodLabel}
                  onChange={(event) => setPeriodLabel(event.target.value)}
                />
              </label>
              <span className="badge blue">
                {formatNumber(visibleEntries.length)} نفر
              </span>
            </div>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>پرسنل</th>
                    <th>کارکرد قابل پرداخت</th>
                    <th>مرخصی ماه</th>
                    <th>اضافه‌کار</th>
                    <th>کسرکار</th>
                    <th>پاداش</th>
                    <th>مساعده</th>
                    <th>ناخالص</th>
                    <th>کسورات</th>
                    <th>خالص</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.length ? (
                    visibleEntries.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <b>{entry.personnelName}</b>
                          <small className="table-subline">
                            {entry.periodLabel}
                          </small>
                        </td>
                        <td>
                          {payableWorkDays(entry).toLocaleString("fa-IR", {
                            maximumFractionDigits: 2,
                          })}
                          <small className="table-subline">
                            از {entry.workDays.toLocaleString("fa-IR")} روز
                            ثبت‌شده
                          </small>
                        </td>
                        <td>
                          {formatNumber(entry.leaveDays || 0)} روز
                          <small className="table-subline">
                            {formatNumber(entry.leaveMinutes || 0)} دقیقه ساعتی
                          </small>
                        </td>
                        <td>{formatNumber(entry.overtimeMinutes)} دقیقه</td>
                        <td>{formatNumber(entry.undertimeMinutes)} دقیقه</td>
                        <td>{formatNumber(entry.performanceReward)}</td>
                        <td>
                          {formatNumber(entry.advanceDeduction)}
                          <small className="table-subline">
                            نوبت {formatNumber(entry.advanceSequence)}
                          </small>
                        </td>
                        <td>{formatNumber(entry.grossPay)}</td>
                        <td>{formatNumber(entry.totalDeductions)}</td>
                        <td className="green-text">
                          {formatNumber(entry.netPay)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="row-edit"
                            onClick={() => {
                              setSelectedEntry(entry);
                              setPeriodLabel(entry.periodLabel);
                            }}
                          >
                            ویرایش
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={11} className="empty-cell">
                        برای این دوره ردیفی ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
      {dialogNode}
    </section>
  );
}

function BackupRestoreView({ currentUser }: { currentUser: FactoryUser }) {
  const { openDialog, dialogNode } = useActionDialog();
  const [history, setHistory] = useState<BackupHistory[]>([]);
  const [backupFile, setBackupFile] = useState<{
    name: string;
    data: unknown;
  } | null>(null);
  const [resetToken, setResetToken] = useState("");
  const [cleanupCounts, setCleanupCounts] = useState<MaintenanceCount[]>([]);
  const [cleanupToken, setCleanupToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const canCreateBackup = userCan(currentUser, "backup", "record");
  const canRestoreBackup = userCan(currentUser, "backup", "approve");
  const load = useCallback(async (announce = false) => {
    setRefreshing(true);
    setError("");
    if (announce) setMessage("");
    try {
      const response = await fetch(`/api/admin/backups?refresh=${Date.now()}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const data = (await response.json()) as {
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "دریافت تاریخچه انجام نشد.");
      setHistory(data.history || []);
      if (announce)
        setMessage(
          `فهرست به‌روز شد؛ ${formatNumber(data.history?.length || 0)} نسخه پشتیبان نگهداری می‌شود.`,
        );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "دریافت تاریخچه انجام نشد.",
      );
    } finally {
      setRefreshing(false);
    }
  }, []);
  const loadCleanupCounts = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/system-maintenance", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        counts?: MaintenanceCount[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "بررسی داده‌های عملیاتی انجام نشد.");
      setCleanupCounts(data.counts || []);
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "بررسی داده‌های عملیاتی انجام نشد.",
      );
    }
  }, []);
  useEffect(() => {
    void load(false);
    void loadCleanupCounts();
  }, [load, loadCleanupCounts]);
  const download = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/backups?action=export", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        backup?: unknown;
        fileName?: string;
        resetToken?: string;
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "تهیه پشتیبان انجام نشد.");
      const fileName =
        data.fileName ||
        `BPA-ERP-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data.backup, null, 2)], {
          type: "application/json;charset=utf-8",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
      setResetToken(data.resetToken);
      setHistory(data.history || []);
      setMessage("پشتیبان فعلی دانلود شد؛ مجوز بازیابی تا ۳۰ دقیقه فعال است.");
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "تهیه پشتیبان انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const chooseFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setError("");
    setMessage("");
    setBackupFile(null);
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        system?: string;
        format?: string;
      };
      if (parsed.system !== "BPA ERP" || parsed.format !== "bpa-backup-v1")
        throw new Error("این فایل پشتیبان معتبر BPA ERP نیست.");
      setBackupFile({ name: file.name, data: parsed });
      setMessage(
        "فایل معتبر است؛ قبل از بازیابی از وضعیت فعلی پشتیبان بگیرید.",
      );
    } catch (fileError) {
      setError(
        fileError instanceof Error
          ? fileError.message
          : "خواندن فایل انجام نشد.",
      );
    }
  };
  const chooseStoredBackup = async (key: string) => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/admin/backups?action=stored&key=${encodeURIComponent(key)}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        backup?: unknown;
        fileName?: string;
        resetToken?: string;
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "خواندن نسخه خودکار انجام نشد.");
      setBackupFile({ name: data.fileName || key, data: data.backup });
      setResetToken(data.resetToken);
      await load(false);
      setMessage("نسخه ذخیره‌شده انتخاب شد؛ دکمه بازیابی امن را بزنید.");
    } catch (storedError) {
      setError(
        storedError instanceof Error
          ? storedError.message
          : "خواندن نسخه خودکار انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const restore = async () => {
    if (!backupFile) return;
    if (!resetToken) {
      setError("ابتدا دکمه «پشتیبان‌گیری از وضعیت فعلی» را بزنید.");
      return;
    }
    const values = await openDialog({
      title: "بازیابی نسخه پشتیبان",
      description:
        "داده‌های فعلی با محتوای فایل انتخاب‌شده جایگزین می‌شوند. این عملیات با نام کاربر ثبت می‌شود.",
      confirmLabel: "بازیابی قطعی",
      tone: "danger",
      fields: [
        {
          name: "confirmation",
          label: "برای تأیید عبارت «بازیابی BPA» را وارد کنید",
          required: true,
        },
      ],
    });
    if (!values) return;
    const confirmation = values.confirmation.trim();
    if (confirmation !== "بازیابی BPA") {
      setError("عبارت تأیید بازیابی صحیح نیست.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "restore",
          confirmation,
          resetToken,
          fileName: backupFile.name,
          backup: backupFile.data,
        }),
      });
      const data = (await response.json()) as {
        restored?: boolean;
        tableCount?: number;
        recordCount?: number;
        history?: BackupHistory[];
        error?: string;
      };
      if (!response.ok || !data.restored)
        throw new Error(data.error || "بازیابی انجام نشد.");
      setHistory(data.history || []);
      setResetToken("");
      setBackupFile(null);
      setMessage(
        `${formatNumber(data.recordCount || 0)} رکورد از ${formatNumber(data.tableCount || 0)} جدول بازیابی شد.`,
      );
    } catch (restoreError) {
      setError(
        restoreError instanceof Error
          ? restoreError.message
          : "بازیابی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const prepareCleanup = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        "/api/admin/system-maintenance?action=backup",
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        backup?: unknown;
        resetToken?: string;
        counts?: MaintenanceCount[];
        error?: string;
      };
      if (!response.ok || !data.backup || !data.resetToken)
        throw new Error(data.error || "تهیه نسخه ایمنی انجام نشد.");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data.backup, null, 2)], {
          type: "application/json;charset=utf-8",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `BPA-before-operational-clear-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setCleanupToken(data.resetToken);
      setCleanupCounts(data.counts || []);
      setMessage(
        "نسخه ایمنی داده‌های عملیاتی دانلود شد؛ مجوز پاک‌سازی تا ۳۰ دقیقه فعال است.",
      );
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "تهیه نسخه ایمنی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const clearOperationalData = async () => {
    if (!cleanupToken) {
      setError("ابتدا نسخه ایمنی داده‌های عملیاتی را دانلود کنید.");
      return;
    }
    const values = await openDialog({
      title: "پاک‌سازی اطلاعات عملیاتی",
      description:
        "تمام ثبت‌های عملیاتی حذف می‌شوند؛ کاربران، نقش‌ها، انبارها، کالاها، محصولات، BOM و قالب‌های QC باقی می‌مانند.",
      confirmLabel: "پاک‌سازی قطعی",
      tone: "danger",
      fields: [
        {
          name: "confirmation",
          label: "برای تأیید عبارت «شروع واقعی BPA» را وارد کنید",
          required: true,
        },
      ],
    });
    if (!values) return;
    const confirmation = values.confirmation.trim();
    if (confirmation !== "شروع واقعی BPA") {
      setError("عبارت تأیید پاک‌سازی صحیح نیست.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/system-maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation, resetToken: cleanupToken }),
      });
      const data = (await response.json()) as {
        reset?: boolean;
        deleted?: number;
        error?: string;
      };
      if (!response.ok || !data.reset)
        throw new Error(data.error || "پاک‌سازی اطلاعات عملیاتی انجام نشد.");
      setCleanupToken("");
      setBackupFile(null);
      setResetToken("");
      await Promise.all([load(false), loadCleanupCounts()]);
      setMessage(
        `${formatNumber(data.deleted || 0)} رکورد عملیاتی پاک شد؛ کاربران، نقش‌ها، انبارها، کالاها، محصولات، BOM و قالب‌های QC حفظ شدند.`,
      );
    } catch (cleanupError) {
      setError(
        cleanupError instanceof Error
          ? cleanupError.message
          : "پاک‌سازی اطلاعات عملیاتی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="backup-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تنظیمات · نگهداری اطلاعات</p>
          <h1>پشتیبان‌گیری و بازیابی</h1>
          <p className="muted">
            تعاریف و داده‌های عملیاتی در فایل JSON ذخیره می‌شوند؛ حساب کاربران،
            رمزهای ورود و نشست‌های فعال وارد فایل نمی‌شوند.
          </p>
        </div>
        <span className="revision-chip">بازیابی کنترل‌شده</span>
      </div>
      {(error || message) && (
        <div className={error ? "form-error" : "notice"}>
          {!error && <div className="pulse" />}
          <span>{error || message}</span>
        </div>
      )}
      <div className="notice">
        <span>✓</span>
        <b>
          پشتیبان خودکار هر روز ساعت ۰۰:۳۰ به وقت ایران در فضای خصوصی R2 ذخیره
          می‌شود و در مجموع فقط ۷ نسخه آخرِ دستی و خودکار باقی می‌ماند.
        </b>
      </div>
      <div className="backup-actions">
        <article className="panel">
          <span>۱</span>
          <div>
            <h3>پشتیبان‌گیری دستی</h3>
            <p>
              نسخه کامل تعاریف و داده‌های عملیاتی هم دانلود و هم در فضای خصوصی
              ذخیره می‌شود.
            </p>
            <button
              type="button"
              className="primary"
              disabled={saving || !canCreateBackup}
              onClick={() => void download()}
            >
              ⇩ پشتیبان‌گیری از وضعیت فعلی
            </button>
          </div>
        </article>
        <article className="panel">
          <span>۲</span>
          <div>
            <h3>انتخاب فایل بازیابی</h3>
            <p>فقط فایل‌های ساخته‌شده توسط همین بخش پذیرفته می‌شوند.</p>
            <label className="backup-file">
              انتخاب فایل JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={(event) => void chooseFile(event)}
              />
            </label>
            {backupFile && <small>{backupFile.name}</small>}
          </div>
        </article>
        <article className="panel danger">
          <span>۳</span>
          <div>
            <h3>بازیابی امن</h3>
            <p>
              ابتدا پشتیبان فعلی بگیرید؛ سپس فایل با دو تأیید جایگزین می‌شود.
            </p>
            <button
              type="button"
              className="row-delete"
              disabled={saving || !backupFile || !resetToken || !canRestoreBackup}
              onClick={() => void restore()}
            >
              بازیابی فایل انتخاب‌شده
            </button>
          </div>
        </article>
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>۷ نسخه پشتیبان نگهداری‌شده</h3>
            <p>
              این فهرست مستقیماً از فایل‌های موجود در فضای خصوصی ساخته می‌شود؛
              تعداد جدول و رکورد واقعی هر نسخه نیز نمایش داده می‌شود.
            </p>
          </div>
          <button
            type="button"
            className="secondary"
            disabled={refreshing}
            onClick={() => void load(true)}
          >
            {refreshing ? "در حال به‌روزرسانی…" : "↻ به‌روزرسانی"}
          </button>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>زمان</th>
                <th>عملیات</th>
                <th>فایل</th>
                <th>جدول</th>
                <th>رکورد</th>
                <th>کاربر</th>
                <th>شرح</th>
                <th>بازیابی</th>
              </tr>
            </thead>
            <tbody>
              {history.length ? (
                history.map((row) => (
                  <tr key={row.id}>
                    <td>{normalizeJalaliDate(row.createdAt)}</td>
                    <td>
                      <span
                        className={`status ${row.action === "restore" ? "pending" : "done"}`}
                      >
                        {row.action === "restore"
                          ? "بازیابی"
                          : row.action === "auto_export"
                            ? "خودکار روزانه"
                            : "پشتیبان دستی"}
                      </span>
                    </td>
                    <td>{row.fileName || "—"}</td>
                    <td>{formatNumber(row.tableCount)}</td>
                    <td>{formatNumber(row.recordCount)}</td>
                    <td>{row.createdByName}</td>
                    <td>{row.detail}</td>
                    <td>
                      {row.fileName.startsWith("backups/") &&
                      ["auto_export", "export"].includes(row.action) ? (
                        <button
                          type="button"
                          className="row-edit"
                          disabled={saving}
                          onClick={() => void chooseStoredBackup(row.fileName)}
                        >
                          انتخاب
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    هنوز پشتیبان ثبت‌شده‌ای وجود ندارد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <article className="panel danger-zone">
        <div className="panel-head">
          <div>
            <p className="eyebrow">آماده‌سازی بهره‌برداری واقعی</p>
            <h3>پاک‌سازی اطلاعات عملیاتی و خام‌کردن فرم‌ها</h3>
            <p>
              فقط داده‌های واردشده پاک می‌شوند؛ ساختار فرم‌ها، کاربران، نقش‌ها،
              سطح دسترسی، انبارها، کالاها، محصولات، BOM و قالب‌های QC باقی
              می‌مانند.
            </p>
          </div>
          <span className="badge red">فقط مدیر</span>
        </div>
        <div className="report-kpis">
          <div>
            <span>رکورد عملیاتی فعلی</span>
            <b>
              {formatNumber(
                cleanupCounts.reduce((sum, row) => sum + row.total, 0),
              )}
            </b>
          </div>
          <div>
            <span>جدول دارای داده</span>
            <b>
              {formatNumber(
                cleanupCounts.filter((row) => row.total > 0).length,
              )}
            </b>
          </div>
          <div>
            <span>وضعیت مجوز</span>
            <b>{cleanupToken ? "آماده" : "نیازمند نسخه ایمنی"}</b>
          </div>
        </div>
        {cleanupCounts.some((row) => row.total > 0) && (
          <details className="maintenance-counts">
            <summary>مشاهده ریز داده‌های باقی‌مانده</summary>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>بخش</th>
                    <th>تعداد رکورد</th>
                  </tr>
                </thead>
                <tbody>
                  {cleanupCounts
                    .filter((row) => row.total > 0)
                    .sort((first, second) => second.total - first.total)
                    .map((row) => (
                      <tr key={row.table}>
                        <td>{maintenanceTableLabels[row.table] || row.table}</td>
                        <td>{formatNumber(row.total)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        <div className="row-actions">
          <button
            type="button"
            className="secondary"
            disabled={saving || !canCreateBackup}
            onClick={() => void prepareCleanup()}
          >
            ۱. دانلود نسخه ایمنی
          </button>
          <button
            type="button"
            className="row-delete"
            disabled={saving || !cleanupToken || !canRestoreBackup}
            onClick={() => void clearOperationalData()}
          >
            ۲. پاک‌سازی همه اطلاعات ثبت‌شده
          </button>
        </div>
        <div className="notice">
          <span>!</span>
          <b>
            این عملیات قابل بازگشت مستقیم نیست؛ برای همین قبل از فعال‌شدن دکمه
            پاک‌سازی، دانلود نسخه ایمنی و تأیید متنی مدیر الزامی است.
          </b>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}

export default function Home() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [sessionResolved, setSessionResolved] = useState(false);
  const [view, setView] = useState<View>("dashboard");
  const [warehouseSection, setWarehouseSection] = useState("stock");
  const [purchaseSection, setPurchaseSection] = useState("requests");
  const [reportSection, setReportSection] =
    useState<ManagementReportTab>("production");
  const [chatSection, setChatSection] = useState<ChatMode>("direct");
  const [currentUser, setCurrentUser] = useState<FactoryUser | null>(null);
  const [users, setUsers] = useState<FactoryUser[]>([]);
  const [productionExecutors, setProductionExecutors] = useState<FactoryUser[]>(
    [],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [navigationNotice, setNavigationNotice] = useState("");
  const navigationNoticeTimer = useRef<number | null>(null);
  const { hasUnsavedFormChanges, discardUnsavedFormChanges } =
    useUnsavedFormChanges();
  const {
    openDialog: openUnsavedChangesDialog,
    dialogNode: unsavedChangesDialog,
  } = useActionDialog();
  const confirmDiscardUnsavedChanges = useCallback(async () => {
    if (!hasUnsavedFormChanges) return true;
    const confirmed = await openUnsavedChangesDialog({
      title: "تغییرات ثبت نشده دارید",
      description:
        "اطلاعات واردشده در فرم ذخیره نشده است. با خروج از این بخش، این تغییرات از دست می‌روند.",
      confirmLabel: "خروج بدون ذخیره",
      cancelLabel: "ادامه و ذخیره",
      tone: "danger",
    });
    if (!confirmed) return false;
    discardUnsavedFormChanges();
    return true;
  }, [discardUnsavedFormChanges, hasUnsavedFormChanges, openUnsavedChangesDialog]);
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({});
  useResponsiveTableCards(view);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("bpa-sidebar-groups");
      if (saved)
        setCollapsedGroups(JSON.parse(saved) as Record<string, boolean>);
    } catch {
      /* Storage may be disabled; the accordion remains usable. */
    }
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "bpa-sidebar-groups",
        JSON.stringify(collapsedGroups),
      );
    } catch {
      /* optional preference only */
    }
  }, [collapsedGroups]);
  useEffect(() => {
    const applyUrlView = () => {
      const requested = new URLSearchParams(window.location.search).get(
        "view",
      ) as View | null;
      if (requested && navItems.some((item) => item.id === requested))
        setView(requested);
    };
    applyUrlView();
    window.addEventListener("popstate", applyUrlView);
    return () => window.removeEventListener("popstate", applyUrlView);
  }, []);
  useEffect(() => {
    const closeTransientUi = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      setNotificationsOpen(false);
    };
    window.addEventListener("keydown", closeTransientUi);
    return () => window.removeEventListener("keydown", closeTransientUi);
  }, []);
  useEffect(
    () => () => {
      if (navigationNoticeTimer.current)
        window.clearTimeout(navigationNoticeTimer.current);
    },
    [],
  );
  const [records, setRecords] = useState<ModuleRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [plans, setPlans] = useState<ProductionPlanRecord[]>([]);
  const [productionOrders, setProductionOrders] = useState<ProductionOrder[]>(
    [],
  );
  const [cleanroomRequests, setCleanroomRequests] = useState<
    CleanroomMaterialRequest[]
  >([]);
  const [cleanroomRequestHistory, setCleanroomRequestHistory] = useState<
    CleanroomRequestHistory[]
  >([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansLoadError, setPlansLoadError] = useState("");
  const [workflowRecords, setWorkflowRecords] = useState<WorkflowRecord[]>([]);
  const [workflowPersonnel, setWorkflowPersonnel] = useState<ProductionPersonnel[]>([]);
  const [workflowCriteriaTemplates, setWorkflowCriteriaTemplates] = useState<
    ProductionCriteriaTemplate[]
  >([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventoryCatalogItems, setInventoryCatalogItems] = useState<
    InventoryCatalogItem[]
  >([]);
  const [inventoryMovements, setInventoryMovements] = useState<
    InventoryMovement[]
  >([]);
  const [purchaseRequests, setPurchaseRequests] = useState<PurchaseRequest[]>(
    [],
  );
  const [purchaseHistory, setPurchaseHistory] = useState<PurchaseHistory[]>([]);
  const [warehouseTransfers, setWarehouseTransfers] = useState<
    WarehouseTransfer[]
  >([]);
  const [qualityReleases, setQualityReleases] = useState<QualityRelease[]>([]);
  const [packagingSources, setPackagingSources] = useState<PackagingSource[]>(
    [],
  );
  const [packagingBatches, setPackagingBatches] = useState<PackagingBatch[]>(
    [],
  );
  const [sterileDispatchItems, setSterileDispatchItems] = useState<
    InventoryItem[]
  >([]);
  const [sterileDispatches, setSterileDispatches] = useState<SterileDispatch[]>(
    [],
  );
  const [canCreateSterileDispatch, setCanCreateSterileDispatch] =
    useState(false);
  const [userNotifications, setUserNotifications] = useState<
    UserNotification[]
  >([]);
  const [injectionWeeklyPlans, setInjectionWeeklyPlans] = useState<
    InjectionWeeklyPlan[]
  >([]);
  const [warehousePermissions, setWarehousePermissions] =
    useState<WarehousePermissions>({ canManage: false, canMove: false });
  const [warehouseAccesses, setWarehouseAccesses] = useState<WarehouseAccess[]>(
    [],
  );
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);
  const [bomRevisions, setBomRevisions] = useState<BomRevision[]>([]);
  const [bomLines, setBomLines] = useState<BomLine[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogLoadError, setCatalogLoadError] = useState("");
  const [clock, setClock] = useState(() => new Date());
  const today = useMemo(() => {
    const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).formatToParts(clock);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((item) => item.type === type)?.value || "";
    return `${part("weekday")} ${part("day")} ${part("month")} ${part("year")}`;
  }, [clock]);
  const currentTime = useMemo(
    () =>
      new Intl.DateTimeFormat("fa-IR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(clock),
    [clock],
  );

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const sessionResponse = await fetch("/api/auth/me", {
          cache: "no-store",
        });
        if (sessionResponse.ok) {
          const sessionData = (await sessionResponse.json()) as {
            user?: FactoryUser;
          };
          if (sessionData.user) {
            setCurrentUser(sessionData.user);
            const requestedView = new URLSearchParams(
              window.location.search,
            ).get("view") as View | null;
            setView(
              sessionData.user.mustChangePin
                ? "profile"
                : requestedView &&
                    navItems.some((item) => item.id === requestedView)
                  ? requestedView
                  : "dashboard",
            );
            setLoggedIn(true);
          }
        }
      } finally {
        setSessionResolved(true);
      }
    })();
  }, []);

  const refreshUsers = useCallback(async () => {
    const response = await fetch("/api/admin/users", { cache: "no-store" });
    const data = (await response.json()) as { users?: FactoryUser[] };
    if (response.ok) setUsers(data.users ?? []);
  }, []);

  const refreshRecords = useCallback(async () => {
    setRecordsLoading(true);
    try {
      const response = await fetch("/api/module-records", {
        cache: "no-store",
      });
      const data = (await response.json()) as { records?: ModuleRecord[] };
      if (response.ok) setRecords(data.records ?? []);
    } finally {
      setRecordsLoading(false);
    }
  }, []);

  const refreshPlans = useCallback(async () => {
    setPlansLoading(true);
    setPlansLoadError("");
    try {
      const response = await fetch("/api/production-plans", {
        cache: "no-store",
      });
      const data = await readApiJson<{
        plans?: ProductionPlanRecord[];
        error?: string;
      }>(response, "دریافت برنامه‌های تولید انجام نشد");
      if (!response.ok) throw new Error(data.error || "دریافت برنامه‌های تولید انجام نشد.");
      setPlans(data.plans ?? []);
    } catch (error) {
      setPlansLoadError(
        error instanceof Error ? error.message : "دریافت برنامه‌های تولید انجام نشد.",
      );
    } finally {
      setPlansLoading(false);
    }
  }, []);

  const refreshProductionOrders = useCallback(async () => {
    const response = await fetch("/api/production-orders", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      orders?: ProductionOrder[];
      executors?: FactoryUser[];
    };
    if (response.ok) {
      setProductionOrders(data.orders ?? []);
      setProductionExecutors(data.executors ?? []);
    }
  }, []);

  const refreshCleanroomRequests = useCallback(async () => {
    const response = await fetch("/api/cleanroom-material-requests", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      requests?: CleanroomMaterialRequest[];
      history?: CleanroomRequestHistory[];
    };
    if (response.ok) {
      setCleanroomRequests(data.requests ?? []);
      setCleanroomRequestHistory(data.history ?? []);
    }
  }, []);

  const refreshWorkflowRecords = useCallback(async () => {
    const response = await fetch("/api/workflow-records", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      records?: WorkflowRecord[];
      personnel?: ProductionPersonnel[];
      criteriaTemplates?: ProductionCriteriaTemplate[];
    };
    if (response.ok) {
      setWorkflowRecords(data.records ?? []);
      setWorkflowPersonnel(data.personnel ?? []);
      setWorkflowCriteriaTemplates(data.criteriaTemplates ?? []);
    }
  }, []);

  const refreshWarehouses = useCallback(async () => {
    const response = await fetch("/api/warehouses", { cache: "no-store" });
    const data = (await response.json()) as {
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
      permissions?: WarehousePermissions;
    };
    if (response.ok) {
      setWarehouses(data.warehouses ?? []);
      setInventoryItems(data.items ?? []);
      setInventoryCatalogItems(data.catalogItems ?? []);
      setInventoryMovements(data.movements ?? []);
      setWarehousePermissions(
        data.permissions ?? { canManage: false, canMove: false },
      );
      setWarehouseAccesses(data.accesses ?? []);
    }
  }, []);

  const refreshCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogLoadError("");
    try {
      const response = await fetch("/api/catalog", { cache: "no-store" });
      const data = (await response.json()) as {
        products?: CatalogProduct[];
        revisions?: BomRevision[];
        lines?: BomLine[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "دریافت کاتالوگ و BOM انجام نشد.");
      setCatalogProducts(data.products ?? []);
      setBomRevisions(data.revisions ?? []);
      setBomLines(data.lines ?? []);
    } catch (error) {
      setCatalogLoadError(
        error instanceof Error ? error.message : "دریافت کاتالوگ و BOM انجام نشد.",
      );
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const refreshPurchaseRequests = useCallback(async () => {
    const response = await fetch("/api/purchase-requests", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      requests?: PurchaseRequest[];
      history?: PurchaseHistory[];
    };
    if (response.ok) {
      setPurchaseRequests(data.requests ?? []);
      setPurchaseHistory(data.history ?? []);
    }
  }, []);

  const refreshWarehouseTransfers = useCallback(async () => {
    const response = await fetch("/api/warehouse-transfers", {
      cache: "no-store",
    });
    const data = (await response.json()) as { transfers?: WarehouseTransfer[] };
    if (response.ok) setWarehouseTransfers(data.transfers ?? []);
  }, []);

  const refreshQualityReleases = useCallback(async () => {
    const response = await fetch("/api/quality-releases", {
      cache: "no-store",
    });
    const data = (await response.json()) as { releases?: QualityRelease[] };
    if (response.ok) setQualityReleases(data.releases ?? []);
  }, []);

  const refreshPackaging = useCallback(async () => {
    const response = await fetch("/api/packaging-batches", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      sources?: PackagingSource[];
      batches?: PackagingBatch[];
    };
    if (response.ok) {
      setPackagingSources(data.sources ?? []);
      setPackagingBatches(data.batches ?? []);
    }
  }, []);

  const refreshSterileDispatches = useCallback(async () => {
    const response = await fetch("/api/sterile-dispatches", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      items?: InventoryItem[];
      dispatches?: SterileDispatch[];
      permissions?: { canCreate?: boolean };
    };
    if (response.ok) {
      setSterileDispatchItems(data.items ?? []);
      setSterileDispatches(data.dispatches ?? []);
      setCanCreateSterileDispatch(Boolean(data.permissions?.canCreate));
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    const response = await fetch("/api/notifications", { cache: "no-store" });
    const data = (await response.json()) as {
      notifications?: UserNotification[];
    };
    if (response.ok) setUserNotifications(data.notifications ?? []);
  }, []);

  const refreshInjectionWeeklyPlans = useCallback(async () => {
    const response = await fetch("/api/injection-weekly-plans", {
      cache: "no-store",
    });
    const data = (await response.json()) as { plans?: InjectionWeeklyPlan[] };
    if (response.ok) setInjectionWeeklyPlans(data.plans ?? []);
  }, []);

  useEffect(() => {
    if (loggedIn && currentUser && !currentUser.mustChangePin) {
      // ورود فقط داده‌های لازم برای نمای کلی را می‌گیرد؛ داده‌های عملیاتی سنگین هنگام بازشدن همان بخش دریافت می‌شوند.
      void Promise.all([
        refreshPlans(),
        refreshWarehouses(),
        refreshNotifications(),
      ]);
    }
  }, [
    currentUser,
    loggedIn,
    refreshNotifications,
    refreshPlans,
    refreshWarehouses,
  ]);

  useEffect(() => {
    if (!loggedIn || !currentUser || currentUser.mustChangePin) return;
    const deferred = window.setTimeout(() => {
      if (
        [
          "dashboard",
          "ppc",
          "material-needs",
          "plan",
          "work-orders",
          "production-dossier",
          "forms",
          "module",
          "bom",
        ].includes(view)
      ) {
        void Promise.all([
          refreshProductionOrders(),
          refreshCatalog(),
          refreshWorkflowRecords(),
          refreshCleanroomRequests(),
        ]);
      }
      if (
        [
          "warehouse",
          "purchase",
          "transfer",
          "packaging",
          "sterile-dispatch",
        ].includes(view)
      ) {
        void Promise.all([
          refreshPurchaseRequests(),
          refreshWarehouseTransfers(),
          refreshPackaging(),
          refreshSterileDispatches(),
        ]);
      }
      if (view === "injection-plan") void refreshInjectionWeeklyPlans();
      if (
        userVisibleViews(currentUser).has("admin") &&
        ["admin", "warehouse", "payroll"].includes(view)
      )
        void refreshUsers();
    }, 120);
    return () => window.clearTimeout(deferred);
  }, [
    currentUser,
    loggedIn,
    refreshCatalog,
    refreshCleanroomRequests,
    refreshInjectionWeeklyPlans,
    refreshPackaging,
    refreshProductionOrders,
    refreshPurchaseRequests,
    refreshSterileDispatches,
    refreshUsers,
    refreshWarehouseTransfers,
    refreshWorkflowRecords,
    view,
  ]);

  useEffect(() => {
    if (
      loggedIn &&
      (view === "ppc" || view === "material-needs" || view === "bom")
    )
      void refreshWarehouses();
  }, [loggedIn, refreshWarehouses, view]);

  useEffect(() => {
    if (!loggedIn || !currentUser || currentUser.mustChangePin) return;
    const refreshVisibleData = () => {
      if (document.visibilityState !== "visible") return;
      void refreshNotifications();
      if (
        [
          "dashboard",
          "ppc",
          "material-needs",
          "plan",
          "work-orders",
          "production-dossier",
        ].includes(view)
      ) {
        void Promise.all([
          refreshPlans(),
          refreshProductionOrders(),
          refreshWorkflowRecords(),
          refreshWarehouses(),
          refreshCatalog(),
        ]);
      } else if (view === "bom") {
        void Promise.all([refreshCatalog(), refreshWarehouses()]);
      } else if (
        [
          "warehouse",
          "purchase",
          "transfer",
          "packaging",
          "sterile-dispatch",
        ].includes(view)
      ) {
        void Promise.all([
          refreshWarehouses(),
          refreshPurchaseRequests(),
          refreshWarehouseTransfers(),
          refreshPackaging(),
          refreshSterileDispatches(),
        ]);
      }
    };
    const timer = window.setInterval(refreshVisibleData, 30000);
    window.addEventListener("focus", refreshVisibleData);
    document.addEventListener("visibilitychange", refreshVisibleData);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshVisibleData);
      document.removeEventListener("visibilitychange", refreshVisibleData);
    };
  }, [
    currentUser,
    loggedIn,
    refreshCatalog,
    refreshInjectionWeeklyPlans,
    refreshNotifications,
    refreshPackaging,
    refreshPlans,
    refreshProductionOrders,
    refreshPurchaseRequests,
    refreshSterileDispatches,
    refreshWarehouseTransfers,
    refreshWarehouses,
    refreshWorkflowRecords,
    view,
  ]);

  if (!sessionResolved)
    return (
      <main className="session-loading" role="status" aria-live="polite">
        <img src="/persian-arsa-logo.png" alt="BPA" />
        <b>در حال آماده‌سازی سامانه…</b>
      </main>
    );

  if (!loggedIn || !currentUser)
    return (
      <Login
        onLogin={async (identity, pin) => {
          try {
            const response = await fetch("/api/auth/login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ identity, pin }),
            });
            const data = (await response.json()) as {
              user?: FactoryUser;
              error?: string;
            };
            if (!response.ok || !data.user)
              return data.error || "ورود انجام نشد.";
            setCurrentUser(data.user);
            // A fresh login always starts from the overview. The only exception is
            // the mandatory first-login PIN change, which must remain blocking.
            window.history.replaceState({}, "", "/?view=dashboard");
            setView(data.user.mustChangePin ? "profile" : "dashboard");
            setLoggedIn(true);
            return null;
          } catch {
            return "ارتباط با سامانه برقرار نشد.";
          }
        }}
      />
    );

  const isManager = isFullAccessUser(currentUser);
  const configuredForms = allowedWorkflowTypes(currentUser.roleTitle);
  const allowedForms = isManager
    ? (["production", "injection"] as WorkflowRecord["formType"][])
    : configuredForms.length
      ? configuredForms
      : userCan(currentUser, "forms", "record") && !currentUser.roleTitle.includes("QC")
        ? (["production"] as WorkflowRecord["formType"][])
        : [];
  const canReviewPerformance = userCan(currentUser, "performance", "approve");
  const canRecordModule = userCan(currentUser, "module", "record");
  const canUseForms =
    allowedForms.length > 0 && userCan(currentUser, "forms", "record");
  const allowedViews = userVisibleViews(currentUser);
  if (
    warehousePermissions.canManage ||
    warehousePermissions.canMove ||
    warehousePermissions.access?.some(
      (access) => Boolean(access.canView) || Boolean(access.canApprove),
    )
  )
    allowedViews.add("inventory-counts");
  const roleFormLabel =
    allowedForms[0] === "injection"
      ? "فرم روزانه تزریق"
      : allowedForms[0] === "qc"
        ? "فرم‌های کنترل کیفیت"
        : "ثبت تولید روزانه";
  const visibleNavItems = navItems
    .filter(
      (item) =>
        allowedViews.has(item.id) &&
        (item.id !== "module" || canRecordModule) &&
        (item.id !== "forms" || canUseForms) &&
        (item.id !== "performance" || canReviewPerformance),
    )
    .map((item) =>
      item.id === "forms" ? { ...item, label: roleFormLabel } : item,
    );
  const navGroups: NavGroup[] = [
    "داشبورد",
    "گفت‌وگو",
    "برنامه‌ریزی و تولید",
    "تولید",
    "تزریق",
    "کنترل کیفیت",
    "انبار",
    "خرید و تدارکات",
    "مالی",
    "حقوق و دستمزد",
    "تعاریف پایه",
    "گزارش‌ها",
    "تنظیمات",
  ];
  const sidebarGroups = navGroups
    .map((title) => ({
      title,
      items: visibleNavItems.filter((item) => item.group === title),
    }))
    .filter((group) => group.items.length > 0);
  const isGroupCollapsed = (title: string) => collapsedGroups[title] !== false;
  const toggleSidebarGroup = (title: string) =>
    setCollapsedGroups((current) => {
      const opening = current[title] !== false;
      if (!opening) return { ...current, [title]: true };
      return Object.fromEntries(
        navGroups.map((group) => [group, group === title ? false : true]),
      );
    });
  const canOpenView = (target: View) =>
    allowedViews.has(target) &&
    (target !== "forms" || canUseForms) &&
    (target !== "module" || canRecordModule) &&
    (target !== "performance" || canReviewPerformance);
  const activeView: View = currentUser.mustChangePin
    ? "profile"
    : !canOpenView(view)
      ? "dashboard"
      : view;
  const activeNavItem = navItems.find((item) => item.id === activeView);
  const exportCurrentView = async () => {
    const exported = await exportVisibleTablesToExcel(
      activeNavItem?.label || "report",
    );
    setNavigationNotice(
      exported
        ? `${formatNumber(exported)} جدول این صفحه با چیدمان راست‌چین و فونت وزیر دریافت شد.`
        : "در این صفحه جدول قابل خروجی وجود ندارد.",
    );
  };
  const logout = async () => {
    if (!(await confirmDiscardUnsavedChanges())) return;
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.history.replaceState({}, "", "/");
      setView("dashboard");
      setWarehouseSection("stock");
      setPurchaseSection("requests");
      setReportSection("production");
      setChatSection("direct");
      setMenuOpen(false);
      setNotificationsOpen(false);
      setLoggedIn(false);
      setCurrentUser(null);
    }
  };
  const navigateTo = async (target: View, announce = true) => {
    const targetItem = navItems.find((item) => item.id === target);
    if (!canOpenView(target)) {
      setNavigationNotice("دسترسی لازم برای این بخش به نقش شما داده نشده است.");
      setView("dashboard");
      return false;
    }
    if (target !== view && !(await confirmDiscardUnsavedChanges())) return false;
    if (window.location.search !== `?view=${target}`)
      window.history.pushState({}, "", `/?view=${target}`);
    setView(target);
    setMenuOpen(false);
    if (!announce) return true;
    setNavigationNotice(`بخش «${targetItem?.label || "سامانه"}» باز شد.`);
    if (navigationNoticeTimer.current)
      window.clearTimeout(navigationNoticeTimer.current);
    navigationNoticeTimer.current = window.setTimeout(
      () => setNavigationNotice(""),
      2600,
    );
    return true;
  };
  const openPurchaseRequest = async () => {
    // Set the destination tab before the async navigation so the newly mounted
    // PurchaseView cannot lose the user's requested form state during loading.
    setPurchaseSection("new");
    await navigateTo("purchase");
  };
  const unreadNotifications = userNotifications.filter(
    (notification) => !notification.isRead,
  );
  const markNotification = async (notification: UserNotification) => {
    if (!(await navigateTo(notification.targetView, false))) return;
    setNotificationsOpen(false);
    if (!notification.isRead) {
      const response = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read", id: notification.id }),
      });
      const data = (await response.json()) as {
        notifications?: UserNotification[];
      };
      if (response.ok) setUserNotifications(data.notifications ?? []);
    }
  };
  const markAllNotifications = async () => {
    const response = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read-all" }),
    });
    const data = (await response.json()) as {
      notifications?: UserNotification[];
    };
    if (response.ok) setUserNotifications(data.notifications ?? []);
  };
  const warehouseTabs = [
    { id: "stock", label: "همه انبارها" },
    { id: "in", label: "ورود به انبار" },
    { id: "out", label: "خروج و تحویل" },
    { id: "return", label: "برگشت به انبار" },
    { id: "history", label: "گردش و سوابق" },
    { id: "catalog", label: "کالاها و لیبل‌ها" },
    { id: "define", label: "تعریف انبارها" },
    { id: "import", label: "ورود اولیه Excel" },
    { id: "access", label: "دسترسی انبارها" },
  ];
  const purchaseTabs = [
    { id: "requests", label: "درخواست‌ها" },
    { id: "new", label: "درخواست جدید" },
    { id: "history", label: "تاریخچه و آرشیو" },
  ];

  const content = {
    dashboard: (
      <Dashboard
        setView={navigateTo}
        records={records}
        plans={plans}
        inventoryItems={inventoryItems}
        transfers={warehouseTransfers}
        loading={recordsLoading || plansLoading}
        canRecordModule={canRecordModule}
        canReviewPerformance={canReviewPerformance}
      />
    ),
    chat: (
      <Suspense
        fallback={
          <section
            className="panel section-loading"
            role="status"
            aria-live="polite"
          >
            <span className="section-loading-spinner" />
            <span>
              <b>در حال بارگذاری گفت‌وگوها…</b>
              <small>اطلاعات این بخش هنگام نیاز دریافت می‌شود.</small>
            </span>
          </section>
        }
      >
        <LazyChatView
          key={chatSection}
          currentUser={currentUser}
          users={users}
          initialMode={chatSection}
        />
      </Suspense>
    ),
    ppc: (
      <PpcView
        plans={plans}
        orders={productionOrders}
        injectionPlans={injectionWeeklyPlans}
        records={workflowRecords}
        products={catalogProducts}
        revisions={bomRevisions}
        lines={bomLines}
        items={inventoryItems}
        catalogItems={inventoryCatalogItems}
        onNavigate={navigateTo}
      />
    ),
    module: (
      <ModuleForm
        onSaved={refreshRecords}
        records={records}
        currentUser={currentUser}
        products={catalogProducts}
        revisions={bomRevisions}
        bomLines={bomLines}
      />
    ),
    plan: (
      <ProductionPlan
        plans={plans}
        loading={plansLoading}
        loadError={plansLoadError}
        currentUser={currentUser}
        products={catalogProducts}
        revisions={bomRevisions}
        onChanged={refreshPlans}
        onRetry={() => void refreshPlans()}
      />
    ),
    "work-orders": (
      <ProductionOrdersView
        currentUser={currentUser}
        users={productionExecutors.length ? productionExecutors : users}
        plans={plans}
        products={catalogProducts}
        revisions={bomRevisions}
        lines={bomLines}
        orders={productionOrders}
        onChanged={refreshProductionOrders}
      />
    ),
    "production-dossier": (
      <ProductionDossierView
        plans={plans}
        orders={productionOrders}
        records={workflowRecords}
        cleanroomRequests={cleanroomRequests}
        qualityReleases={qualityReleases}
        packagingBatches={packagingBatches}
        sterileDispatches={sterileDispatches}
        products={catalogProducts}
        revisions={bomRevisions}
        onNavigate={navigateTo}
      />
    ),
    progress: <ProgressView plans={plans} records={workflowRecords} />,
    "injection-plan": (
      <InjectionWeeklyView
        currentUser={currentUser}
        notices={injectionWeeklyPlans}
        records={workflowRecords}
        onChanged={refreshInjectionWeeklyPlans}
      />
    ),
    "qc-inspections": (
      <QcInspectionsView
        products={catalogProducts}
        revisions={bomRevisions}
        bomLines={bomLines}
        onChanged={async () => {
          await Promise.all([
            refreshQualityReleases(),
            refreshWarehouses(),
            refreshNotifications(),
          ]);
        }}
      />
    ),
    nonconformities: (
      <NonconformitiesView
        onChanged={async () => {
          await Promise.all([
            refreshQualityReleases(),
            refreshWarehouses(),
            refreshNotifications(),
          ]);
        }}
      />
    ),
    bom: (
      <BomView
        currentUser={currentUser}
        products={catalogProducts}
        revisions={bomRevisions}
        lines={bomLines}
        catalogItems={inventoryCatalogItems}
        onChanged={refreshCatalog}
        loading={catalogLoading}
        loadError={catalogLoadError}
        onRetry={() => void refreshCatalog()}
      />
    ),
    "master-definitions": <MasterDefinitionsView currentUser={currentUser} />,
    "material-needs": (
      <MaterialNeedsView
        plans={plans}
        products={catalogProducts}
        revisions={bomRevisions}
        lines={bomLines}
        items={inventoryItems}
        catalogItems={inventoryCatalogItems}
          canCreatePurchase={
            userCan(currentUser, "purchase", "record")
          }
          onOpenPurchase={() => void openPurchaseRequest()}
      />
    ),
    warehouse: (
      <div className={`warehouse-workspace warehouse-mode-${warehouseSection}`}>
        <WorkspaceSubnav
          label="بخش‌های انبار"
          items={warehouseTabs}
          active={warehouseSection}
          onChange={setWarehouseSection}
        />
        <WarehouseView
          key={warehouseSection}
          initialMovementType={
            warehouseSection === "out"
              ? "out"
              : warehouseSection === "return"
                ? "return"
                : "in"
          }
          currentUser={currentUser}
          users={users}
          warehouses={warehouses}
          items={inventoryItems}
          catalogItems={inventoryCatalogItems}
          movements={inventoryMovements}
          workflowRecords={workflowRecords}
          accesses={warehouseAccesses}
          permissions={warehousePermissions}
          onChanged={(data) => {
            setWarehouses(data.warehouses ?? warehouses);
            setInventoryItems(data.items ?? inventoryItems);
            setInventoryCatalogItems(
              data.catalogItems ?? inventoryCatalogItems,
            );
            setInventoryMovements(data.movements ?? inventoryMovements);
            if (data.accesses) setWarehouseAccesses(data.accesses);
          }}
        />
      </div>
    ),
    "inventory-counts": (
      <InventoryCountsView
        warehouses={warehouses}
        onChanged={async () => {
          await Promise.all([refreshWarehouses(), refreshNotifications()]);
        }}
      />
    ),
    "cleanroom-requests": (
      <CleanroomRequestsView
        currentUser={currentUser}
        orders={productionOrders}
        bomLines={bomLines}
        warehouses={warehouses}
        inventoryItems={inventoryItems}
        requests={cleanroomRequests}
        history={cleanroomRequestHistory}
        onChanged={async () => {
          await Promise.all([
            refreshCleanroomRequests(),
            refreshWarehouses(),
            refreshNotifications(),
          ]);
        }}
      />
    ),
    packaging: (
      <PackagingView
        currentUser={currentUser}
        sources={packagingSources}
        batches={packagingBatches}
        bomLines={bomLines}
        warehouses={warehouses}
        inventoryItems={inventoryItems}
        onChanged={async () => {
          await Promise.all([
            refreshPackaging(),
            refreshWarehouses(),
            refreshQualityReleases(),
            refreshNotifications(),
          ]);
        }}
      />
    ),
    "sterile-dispatch": (
      <SterileDispatchView
        items={sterileDispatchItems}
        dispatches={sterileDispatches}
        canCreate={canCreateSterileDispatch}
        onChanged={async () => {
          await Promise.all([refreshSterileDispatches(), refreshWarehouses()]);
        }}
      />
    ),
    transfer: (
      <TransfersView
        currentUser={currentUser}
        warehouses={warehouses}
        items={inventoryItems}
        transfers={warehouseTransfers}
        releases={qualityReleases}
        onChanged={async () => {
          await Promise.all([
            refreshWarehouseTransfers(),
            refreshQualityReleases(),
            refreshWarehouses(),
            refreshNotifications(),
          ]);
        }}
      />
    ),
    purchase: (
      <div className={`purchase-workspace purchase-mode-${purchaseSection}`}>
        <WorkspaceSubnav
          label="بخش‌های خرید و تدارکات"
          items={purchaseTabs}
          active={purchaseSection}
          onChange={setPurchaseSection}
        />
        <PurchaseView
          key={purchaseSection}
          initialShowForm={purchaseSection === "new"}
          currentUser={currentUser}
          warehouses={warehouses}
          requests={purchaseRequests}
          history={purchaseHistory}
          onChanged={async () => {
            await Promise.all([
              refreshPurchaseRequests(),
              refreshWarehouses(),
              refreshNotifications(),
            ]);
          }}
        />
      </div>
    ),
    finance: <FinanceView />,
    forms: (
      <FormsView
        plans={plans}
        productionOrders={productionOrders}
        cleanroomRequests={cleanroomRequests}
        currentUser={currentUser}
        records={workflowRecords}
        products={catalogProducts}
        revisions={bomRevisions}
        bomLines={bomLines}
        personnel={workflowPersonnel}
        productionCriteriaTemplates={workflowCriteriaTemplates}
        warehouses={warehouses}
        items={inventoryItems}
        onChanged={async () => {
          await Promise.all([
            refreshWorkflowRecords(),
            refreshProductionOrders(),
            refreshCleanroomRequests(),
            refreshQualityReleases(),
            refreshWarehouses(),
            refreshNotifications(),
          ]);
        }}
      />
    ),
    reports: (
      <ManagementReportsView
        key={reportSection}
        initialTab={reportSection}
        records={records}
        plans={plans}
        workflowRecords={workflowRecords}
        items={inventoryItems}
        movements={inventoryMovements}
        purchaseRequests={purchaseRequests}
        warehouses={warehouses}
      />
    ),
    "monthly-closing": (
      <MonthlyClosingView
        onChanged={async () => {
          await Promise.all([
            refreshPlans(),
            refreshWorkflowRecords(),
            refreshWarehouses(),
            refreshNotifications(),
          ]);
        }}
      />
    ),
    "consumption-variance": <ConsumptionVarianceView />,
    "lot-traceability": <LotTraceabilityView />,
    performance: (
      <PerformanceReviewView
        records={records}
        currentUser={currentUser}
        onChanged={refreshRecords}
      />
    ),
    "system-alerts": (
      <SystemAlertsView
        items={inventoryItems}
        products={catalogProducts}
        revisions={bomRevisions}
        lines={bomLines}
        purchases={purchaseRequests}
        releases={qualityReleases}
        orders={productionOrders}
        onNavigate={navigateTo}
      />
    ),
    payroll: <PayrollView />,
    "shift-definitions": <PayrollView initialTab="shifts" />,
    admin: (
      <UserAdminView
        users={users}
        currentUser={currentUser}
        onChanged={setUsers}
        onSessionChanged={setCurrentUser}
      />
    ),
    backup: <BackupRestoreView currentUser={currentUser} />,
    profile: (
      <ProfileView currentUser={currentUser} onChanged={setCurrentUser} />
    ),
  }[activeView];
  return (
    <main
      className={`app-shell ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}
      dir="rtl"
    >
      <GlobalSelectSearch />
      <aside
        className={`${menuOpen ? "sidebar open" : "sidebar"} ${sidebarCollapsed ? "collapsed" : ""}`}
      >
        <div className="sidebar-brand">
          <div className="brand-mark">
            <img src="/persian-arsa-logo.png" alt="لوگوی پرشین ارسا" />
          </div>
          <div>
            <b>BPA ERP</b>
            <small>سامانه یکپارچه کارخانه</small>
          </div>
          <button
            type="button"
            className="sidebar-collapse-toggle"
            onClick={() => setSidebarCollapsed((value) => !value)}
            aria-label={
              sidebarCollapsed ? "باز کردن منوی سمت راست" : "بستن منوی سمت راست"
            }
            title={sidebarCollapsed ? "باز کردن منو" : "بستن منو"}
          >
            {sidebarCollapsed ? "›" : "‹"}
          </button>
        </div>
        <nav aria-label="منوی اصلی سامانه">
          {sidebarGroups.map((group) => {
            const flat = group.title === "داشبورد" || group.title === "گفت‌وگو";
            const collapsed = flat ? false : isGroupCollapsed(group.title);
            const groupIsActive = group.items.some(
              (item) => item.id === activeView,
            );
            return (
              <div
                className={`nav-group ${flat ? "flat" : ""} ${collapsed ? "collapsed" : ""} ${groupIsActive ? "active-group" : ""}`}
                key={group.title}
              >
                {!flat && (
                  <button
                    type="button"
                    className="nav-group-toggle"
                    onClick={() => toggleSidebarGroup(group.title)}
                    aria-expanded={!collapsed}
                    aria-controls={`menu-${group.title}`}
                  >
                    <span>{group.title}</span>
                    <b aria-hidden="true">{collapsed ? "＋" : "−"}</b>
                  </button>
                )}
                {!collapsed && (
                  <div className="nav-section-items" id={`menu-${group.title}`}>
                    {group.items.map((item) => (
                      <a
                        href={`/?view=${item.id}`}
                        key={item.id}
                        className={activeView === item.id ? "active" : ""}
                        aria-current={
                          activeView === item.id ? "page" : undefined
                        }
                        onClick={async (event) => {
                          event.preventDefault();
                          if (!(await navigateTo(item.id))) return;
                          setCollapsedGroups(
                            Object.fromEntries(
                              navGroups.map((title) => [
                                title,
                                title !== group.title,
                              ]),
                            ),
                          );
                        }}
                      >
                        <span>{item.icon}</span>
                        {item.label}
                        {item.id === "forms" && !isManager && <i>فرم من</i>}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="shift-card">
            <span>شیفت فعال</span>
            <b>شیفت ۱</b>
            <small>۰۷:۰۰ — ۱۷:۰۰</small>
            <i>
              <b style={{ width: "63%" }} />
            </i>
          </div>
          <div className="app-version sidebar-version" dir="ltr">
            BPA ERP · v{APP_VERSION}
          </div>
          <button className="logout" onClick={() => void logout()}>
            خروج از حساب <span>←</span>
          </button>
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <button
            className="menu-button"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            ☰
          </button>
          <div className="top-date">
            <b>{today}</b>
            <span>کارخانه تجهیزات پزشکی BPA</span>
            <time dir="ltr">{currentTime}</time>
          </div>
          <div className="top-actions">
            <div className="notification-center">
              <button
                type="button"
                className="notification-button"
                aria-label="اعلان‌ها"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
              >
                <span aria-hidden="true">🔔</span>
                {unreadNotifications.length > 0 && (
                  <b>{formatNumber(unreadNotifications.length)}</b>
                )}
              </button>
              {notificationsOpen && (
                <div className="notification-popover">
                  <div className="notification-head">
                    <div>
                      <strong>اعلان‌های من</strong>
                      <span>
                        {formatNumber(unreadNotifications.length)} خوانده‌نشده
                        از {formatNumber(userNotifications.length)}
                      </span>
                    </div>
                    {unreadNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllNotifications()}
                      >
                        خواندن همه
                      </button>
                    )}
                  </div>
                  {userNotifications.length ? (
                    userNotifications.map((notification) => (
                      <button
                        type="button"
                        className={`notification-item ${notification.isRead ? "read" : "unread"}`}
                        key={notification.id}
                        onClick={() => void markNotification(notification)}
                      >
                        <b>{notification.title}</b>
                        <small>{notification.detail}</small>
                        <i>
                          {notification.isRead ? "خوانده‌شده" : "جدید"} ·{" "}
                          {normalizeJalaliDate(notification.createdAt)}
                        </i>
                      </button>
                    ))
                  ) : (
                    <div className="notification-empty">
                      درخواست جدیدی برای اقدام شما وجود ندارد.
                    </div>
                  )}
                </div>
              )}
            </div>
            {activeView === "reports" && (
              <button
                type="button"
                className="header-report no-print"
                onClick={() => window.print()}
              >
                ذخیره PDF <span>⇩</span>
              </button>
            )}
            <button
              type="button"
              className="header-report no-print"
              onClick={() => void exportCurrentView()}
              title="خروجی جدول‌های همین صفحه به Excel"
            >
              Excel <span>⇩</span>
            </button>
            {allowedViews.has("reports") && (
              <button
                type="button"
                aria-label="بازکردن گزارش‌ها"
                className="header-report"
                onClick={() => navigateTo("reports")}
              >
                گزارش‌ها <span>↗</span>
              </button>
            )}
            <button
              type="button"
              className="user-card user-card-button"
              onClick={() => {
                setNotificationsOpen(false);
                navigateTo("profile");
              }}
              aria-label="بازکردن پروفایل"
            >
              <UserAvatar
                name={currentUser.displayName}
                avatarKey={currentUser.avatarKey}
              />
              <div>
                <b>{currentUser.displayName}</b>
                <small>{currentUser.roleTitle}</small>
              </div>
            </button>
          </div>
        </header>
        <div className="content">
          <PageContext item={activeNavItem} notice={navigationNotice} />
          {content}
        </div>
      </div>
      <nav className="mobile-nav" aria-label="دسترسی سریع موبایل">
        {(!isManager && canUseForms
          ? [
              visibleNavItems.find((item) => item.id === "forms")!,
              ...visibleNavItems.filter((item) => item.id !== "forms"),
            ]
          : visibleNavItems
        )
          .slice(0, 4)
          .map((item) => (
            <a
              href={`/?view=${item.id}`}
              key={item.id}
              className={activeView === item.id ? "active" : ""}
              aria-current={activeView === item.id ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigateTo(item.id);
              }}
            >
              <span>{item.icon}</span>
              {item.label.split(" ")[0]}
            </a>
          ))}
        </nav>
        {unsavedChangesDialog}
      </main>
  );
}
