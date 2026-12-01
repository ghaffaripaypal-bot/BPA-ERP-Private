/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {formatBusinessDate,formatEventTime,latinDigits} from '../../lib/locale-format.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {InjectionDailySummary} from "../../components/InjectionDailyFields";
import {readableError} from "../../lib/ui-feedback.mjs";
import { productionPeriod, periodHasEnded } from "../../lib/production-period.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import {safeBomAmount} from '../../lib/bom-amount.mjs';
import {
  lazy,
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  authoritativeInjectionMolds,
  modulesForProduct,
} from "../../data/factory-source-data";




import {
  createProductionInspection,
} from "../../lib/production-inspection.mjs";
import type {
  ProductionInspectionRow,
} from "../../lib/production-inspection";
import type {MasterDefinition,InventoryItem,InventoryCatalogItem,CatalogProduct,BomRevision,BomLine,SmsRelayRequest,QcTemplate,ProductionPlanRecord,WorkflowRecord} from './WorkspaceTypes';
import {formatNumber,toJalaliString,findGregorianDate,jalaliMonths,jalaliParts} from './WorkspaceShared';

export const QcSourceImport = lazy(() => import('../../sections/QcSourceImport').then(module => ({default: module.QcSourceImport})));

export {DeferredAuditReport as AuditReport} from './WorkspaceShared';

export const ManualAttendance = lazy(() => import('../../components/ManualAttendance'));

export const BankReconciliationPanel = lazy(() => import('../../components/BankReconciliation').then(module => ({default: module.BankReconciliationPanel})));

export const FinanceCounterpartyPicker = lazy(() => import('../../components/FinanceCounterparties').then(module => ({default: module.FinanceCounterpartyPicker})));

export const FinanceCounterpartiesPanel = lazy(() => import('../../components/FinanceCounterparties').then(module => ({default: module.FinanceCounterpartiesPanel})));

export const PhysicalPackagingPanel = lazy(() => import('../../components/PhysicalPackagingPanel').then(module => ({default: module.PhysicalPackagingPanel})));

export const SterileCasePanel = lazy(() => import('../../components/SterileCasePanel').then(module => ({default: module.SterileCasePanel})));

export const AssemblyOpeningStock = lazy(() => import('../../components/AssemblyOpeningStock').then(module => ({default: module.AssemblyOpeningStock})));

export const ComponentProcessing = lazy(() => import('../../components/ComponentProcessing').then(module => ({default: module.ComponentProcessing})));

export const FlowReconciliationReport = lazy(() => import('../../components/FlowReconciliationReport').then(module => ({default: module.FlowReconciliationReport})));

export const ReadyProductPackaging = lazy(() => import('../../components/ReadyProductPackaging').then(module => ({default: module.ReadyProductPackaging})));

export const InjectionBatchForm = lazy(() => import('../../components/InjectionBatchForm').then(module => ({default: module.InjectionBatchForm})));

export const CatalogIdentityPanel = lazy(() => import('../../sections/CatalogIdentityPanel').then(module => ({default: module.CatalogIdentityPanel})));

export const PersonnelSummary = lazy(() => import('../../sections/PersonnelSummary').then(module => ({default: module.PersonnelSummary})));

export const ProductionKpiScopePanel = lazy(() => import('../../components/ProductionKpiScopePanel').then(module => ({default: module.ProductionKpiScopePanel})));

export function OperationFeedback({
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
          <small>{readableError(error)}</small>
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

export const maintenanceTableLabels: Record<string, string> = {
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

export function emptyProductionInspection(): ProductionInspectionRow {
  return createProductionInspection();
}

export function isOperationalQcTemplate(template: QcTemplate) {
  return template.governanceStatus === "Official Controlled Current" && Boolean(template.ready);
}

export function useMasterDefinitions() {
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

export const moldOptions = authoritativeInjectionMolds.map(
  ({ code, name }) => [code, name] as const,
);

export const injectionMaterials = [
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
  "PPA2",
];

export const colorOptions = [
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
  "مستربچ طوسی",
];

export const scrapReasonOptions = [
  "پلیسه",
  "جوش ناقص",
  "شکستگی",
  "آلودگی ظاهری",
  "عدم انطباق ابعادی",
  "تغییر رنگ",
  "نشتی",
  "سایر",
];

export function partsForModule(
  moduleName: string,
  productName: string,
  bomParts: string[] = [],
) {
  const source = modulesForProduct(productName).find(
    (module) => module.label === moduleName,
  );
  const parts = bomParts.length ? bomParts.filter(Boolean) : source?.parts || [];
  return Array.from(new Set([...parts, "سایر"]));
}

export function catalogProductForPlan(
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

export const qcChecklist = {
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

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

export async function uploadPrivateAttachment(
  file: File,
  kind: "chat" | "purchase",
  conversationId = "",
  requestId = "",
) {
  if (file.size > MAX_ATTACHMENT_BYTES)
    throw new Error("حجم پیوست حداکثر ۵۰ مگابایت است.");
  const params = new URLSearchParams({ kind });
  if (conversationId) params.set("conversationId", conversationId);
  if (kind==="purchase" && requestId) params.set("requestId", requestId);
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

export async function deliverSignedSmsRelay(relayRequest?: SmsRelayRequest | null) {
  if (!relayRequest) return false;
  const response = await fetch(relayRequest.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-BPA-Timestamp": relayRequest.timestamp,
      "X-BPA-Signature": relayRequest.signature,
    },
    body: relayRequest.body,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  const responseText = await response.text();
  if (response.status === 429)
    throw Object.assign(new Error("محدودیت موقت IPPanel فعال شده است."), {smsOutcome:"failed"});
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
    throw Object.assign(new Error(`پاسخ رله ایران (${response.status}): ${detail}`),{smsOutcome:response.status>=400&&response.status<500&&response.status!==408?"failed":"unknown"});
  }
  let acknowledgement: { ok?: boolean } | null = null;
  try {
    acknowledgement = JSON.parse(responseText) as { ok?: boolean };
  } catch {
    acknowledgement = null;
  }
  if (acknowledgement?.ok !== true) {
    throw Object.assign(new Error(`ارسال از رله ایران تأیید نشد (${response.status})`),{smsOutcome:acknowledgement?.ok===false?"failed":"unknown"});
  }
  return acknowledgement;
}

export const workflowTabs: {
  id: WorkflowRecord["formType"];
  label: string;
  step: string;
}[] = [
  { id: "production", label: "ثبت تولید روزانه", step: "۱" },
  { id: "injection", label: "ثبت تزریق روزانه", step: "۲" },
];

export function formatJalaliDateTime(value:string){const text=latinDigits(value);return /^(?:13|14)\d{2}[/-]/.test(text)||/^\d{4}-\d{2}-\d{2}$/.test(text)?formatBusinessDate(text):formatEventTime(value);}

export function jalaliMonthHasEnded(planMonth: string) { try { return periodHasEnded(productionPeriod(planMonth)); } catch { return false; } }

export function jalaliDateRange(startValue: string, endValue: string) {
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

export function PayrollPeriodPicker({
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

export function JalaliMonthPicker({ name = "planMonth" }: { name?: string }) {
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

export function OperationDetails({ value }: { value?: string }) {
  let details: Record<string, any> = {};
  try { details = JSON.parse(value || "{}"); } catch { return null; }
  const labels: Record<string,string> = { counter: "شمارنده", productSize: "سایز / مدل", productionConditions: "شرایط تولید", exitDate: "تاریخ خروج", lotNumber: "لات نامبر", needleType: "نوع سوزن", jawCondition:"وضعیت فک فلزی",disassemblySize:"سایز دمونتاژ", workInstruction: "دستورالعمل کار" };
  if(details.operationalHolder){const h=details.operationalHolder;labels.holderSource='منبع هولدر برگشتی';details.holderSource=(h.sourceCountId?'شمارش مصوب '+h.sourceCountId:'رسید دمونتاژ '+h.sourceReceiptId)+' · '+formatNumber(h.quantity)+' عدد';}
  if(details.fireQcReference?.recordId){labels.fireQcSource='مرجع QC فایر سالم';details.fireQcSource=details.fireQcReference.recordId+' · '+details.fireQcReference.workDate+' · سالم '+formatNumber(details.fireQcReference.healthyCount);}
  if(details.printedPart?.name){labels.printedPartName='قطعه چاپ';details.printedPartName=`${details.printedPart.name} · ${details.printedPart.code}`;}
  if(details.supportWork){const work=details.supportWork;labels.supportWork='قطعهٔ فعالیت جانبی';details.supportWork=`${work.partName} · ${formatNumber(work.quantity)} عدد · سایز ${displayDigits(work.size)}${work.productName?' · '+work.productName:''}`;}
  return <><InjectionDailySummary value={details.injection}/>{Object.entries(labels).filter(([key]) => typeof details?.[key] === "string" && details[key]).map(([key,label]) => <small className="table-subline" key={key}>{label}: {key === "needleType" ? details[key] === "fire" ? "فایر" : "محصول نهایی" : key==="jawCondition"?details[key]==="new"?"نو":"دمونتاژی":details[key]}</small>)}{Array.isArray(details.leakTests)&&details.leakTests.map((row:any)=><small key={row.part} className="table-subline">{row.part==="canula"?"کانولا":"اولتراسونیک"}: کل {formatNumber(row.totalCount)} · نشتی {formatNumber(row.leakCount)}</small>)}{Array.isArray(details.defectRows)&&details.defectRows.map((row:any)=><small key={row.reason} className="table-subline">{row.reason}: {formatNumber(row.count)}</small>)}</>;
}

export function effectiveWorkMinutes(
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

export function parseBomQuantity(value: string) {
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

export function bomLineUnit(line: BomLine, catalogItems: InventoryCatalogItem[] = []) {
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

export function normalizeMaterialKey(value: string) {
  return value
    .toLowerCase()
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replaceAll("‌", " ")
    .replace(/تیکه/g, "تکه")
    .replace(/پلی\s*کربنات|polycarbonate/g, "pc")
    .replace(/[^a-z0-9آ-ی]+/g, "");
}

export function normalizeMaterialUnit(value: string) {
  const unit = value.toLowerCase().replaceAll("‌", " ").trim();
  if (/کیلو|kg/.test(unit)) return "kg";
  if (/گرم|\bg\b/.test(unit)) return "g";
  if (/سی\s*سی|\bcc\b/.test(unit)) return "cc";
  if (/رول/.test(unit)) return "roll";
  if (/بسته/.test(unit)) return "pack";
  return "count";
}

export function convertMaterialQuantity(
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

export function calculateMaterialNeeds(
  plans: ProductionPlanRecord[],
  products: CatalogProduct[],
  revisions: BomRevision[],
  lines: BomLine[],
  items: InventoryItem[],
  catalogItems: InventoryCatalogItem[] = [],
) {
  const issues:Array<{lineId:string;itemName:string;reason:string}>=[];
  const invalidCatalogIds=new Set<string>();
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
      .filter((item) => item.productId === product?.id &&
        (plan.bomRevisionId ? item.id === plan.bomRevisionId : item.status === "active") &&
        lines.some(line => line.bomRevisionId === item.id))
      .sort((a, b) => b.revisionNo - a.revisionNo)[0];
    if (!revision) {
      issues.push({lineId: "plan:" + plan.id, itemName: plan.productName,
        reason: "BOM فعال و دارای ردیف برای برنامه، یا نسخهٔ دقیق ابلاغ‌شده، مشخص نیست."});
      continue;
    }
    for (const line of lines.filter(
      (item) => item.bomRevisionId === revision.id,
    )) {
      const checked = safeBomAmount({...line,productName:plan.productName}, catalogItems);
      if (!checked.valid){if(line.catalogItemId)invalidCatalogIds.add(line.catalogItemId);issues.push({lineId:line.id,itemName:line.itemName,reason:checked.reason});continue;}
      if(!checked.amount)continue;
      const perUnit = checked.amount;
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
  return Object.assign(Array.from(grouped.values())
    .filter(need=>!need.catalogItemIds.some(id=>invalidCatalogIds.has(id)))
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
    ),{issues});
}

export function isPackagingBomLine(line: BomLine) {
  return /بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek|پاکت/i.test(
    `${line.section} ${line.itemName}`,
  );
}
