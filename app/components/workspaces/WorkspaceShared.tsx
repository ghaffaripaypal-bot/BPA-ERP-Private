"use client";
import {DraftForm,useDraftActions,useDraftState} from '../FormDraft';
import {registerDraftCommit} from '../../lib/form-draft-events.mjs';
import {createPublicCodeComponent} from '../../lib/public-code-component';
import {requestedWorkspaceCode} from '../../lib/workspace-code-intent.mjs';
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {downloadErpWorkbook} from '../../lib/erp-workbook.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {reportRangeError} from '../../lib/management-report-filters.mjs';
import {permissionAllows} from "../../lib/access-policy.mjs";
import {tehranPaymentsExportScope} from '../../lib/access-operations.mjs';
import {readableError} from "../../lib/ui-feedback.mjs";
import { qcSections} from '../../lib/qc-workspace.mjs';
import { containDialogFocus } from "../../lib/dialog-focus.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import { roleAllowsView } from "../../lib/role-policy.mjs";
import {formatLocalNumber,latinDigits} from '../../lib/locale-format.mjs';
import { parseIntegerInput } from "../../lib/integer-input.mjs";
import {
  FormEvent,
  lazy,
  ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { WorkBook } from "xlsx-js-style";


import {
  normalizeSelectSearch,
} from "../../lib/select-search.mjs";






import type {View,ActionDialogOptions,FactoryUser,WorkflowRecord,NavGroup,IntegerInputProps} from './WorkspaceTypes';















export const ProductionSupplyPanel = lazy(() => import('../../components/ProductionSupplyPanel').then(module => ({default: module.ProductionSupplyPanel})));



















export let XLSX: typeof import("xlsx-js-style");

export const loadXlsx = async () => XLSX || (XLSX = await import("xlsx-js-style"));

export async function writeRtlWorkbook(workbook: WorkBook, fileName: string, scope?:string, accountId?:string) {
  await downloadErpWorkbook(await loadXlsx(),workbook,fileName,scope,accountId);
}

export function ActionDialog({
  options,
  onCancel,
  onConfirm,
}: {
  options: ActionDialogOptions;
  onCancel: () => void;
  onConfirm: (values: Record<string, string>) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const identity=JSON.stringify([options.title,options.description,(options.fields||[]).map(field=>[field.name,field.value])]);
  let digest=2166136261;for(let index=0;index<identity.length;index++)digest=Math.imul(digest^identity.charCodeAt(index),16777619);
  const draftId=options.draftId||`dialog:${options.title}:${(digest>>>0).toString(16)}`;
  const draft=useDraftActions(draftId);
  const fieldId = useId();
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((options.fields || []).map(field => [field.name, String(field.value ?? "")])),
  );
  const validateFields = (values: Record<string, string>) => Object.fromEntries(
    (options.fields || []).filter(field => field.validate).map(field => [field.name, field.validate!(values[field.name] || "", values)]),
  );
  const fieldErrors = validateFields(fieldValues);
  const hasFieldErrors = Object.values(fieldErrors).some(Boolean);
  useEffect(() => {
    const releaseFocus = containDialogFocus(formRef.current);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => {
      const form = formRef.current;
      if (form && !form.contains(document.activeElement))
        form.querySelector<HTMLElement>("input, textarea, button")?.focus();
    }, 40);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      releaseFocus();
    };
  }, [onCancel]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(form.entries()) as Record<string, string>;
    setFieldValues(values);
    if(Object.values(validateFields(values)).some(Boolean))return;
    registerDraftCommit(values,draft.commit);
    onConfirm(values);
  };
  return (
    <div className="action-dialog-backdrop" role="presentation">
      <DraftForm draftId={draftId}
        ref={formRef}
        className={`action-dialog ${options.tone === "danger" ? "danger" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="action-dialog-title"
        onSubmit={submit}
        onChange={options.fields?.some(field => field.validate) ? event => setFieldValues(Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string, string>) : undefined}
      >
        <div className="action-dialog-head">
          <div>
            <span>{options.tone === "danger" ? "!" : "✓"}</span>
            <div>
              <h2 id="action-dialog-title">{options.title}</h2>
              {options.description && <p>{options.description}</p>}
              {options.details}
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
              <label key={field.name} data-no-draft={field.name==='confirmation'||undefined}>
                {field.label}
                {field.type === "select" ? (
                  <select
                    name={field.name}
                    defaultValue={field.value}
                    required={field.required}
                    aria-invalid={field.validate ? Boolean(fieldErrors[field.name]) : undefined}
                    aria-describedby={fieldErrors[field.name] ? `${fieldId}-${field.name}-error` : undefined}
                  >
                    <option value="">انتخاب کنید</option>
                    {field.options?.map(value => <option key={value} value={value}>{value}</option>)}
                  </select>
                ) : field.type === "textarea" ? (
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
                    aria-invalid={field.validate ? Boolean(fieldErrors[field.name]) : undefined}
                    aria-describedby={fieldErrors[field.name] ? `${fieldId}-${field.name}-error` : undefined}
                    defaultValue={field.value}
                    placeholder={field.placeholder}
                    required={field.required}
                    min={field.min}
                    step={field.step}
                  />
                )}
                {field.hint && <small>{field.hint}</small>}
                {fieldErrors[field.name] && <small id={`${fieldId}-${field.name}-error`} className="integer-field-error" role="alert">{fieldErrors[field.name]}</small>}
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
            disabled={hasFieldErrors}
            className={
              options.tone === "danger" ? "dialog-danger-action" : "primary"
            }
          >
            {options.confirmLabel || "تأیید و ادامه"}
          </button>
        </div>
      </DraftForm>
    </div>
  );
}



export function useActionDialog() {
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

export function DataFeedback({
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
        <small>{readableError(error)}</small>
      </div>
      {onRetry && (
        <button type="button" className="secondary" onClick={onRetry}>
          تلاش دوباره
        </button>
      )}
    </div>
  );
}



export async function readApiJson<T extends { error?: string }>(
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





export const navItems: { id: View; label: string; icon: string; group: NavGroup }[] = [
  {
    id: "dashboard",
    label: "نمای کلی و کارهای من",
    icon: "⌂",
    group: "داشبورد",
  },
  { id: "tasks", label: "وظایف و پروژه‌ها", icon: "☑", group: "داشبورد" },
  { id: "chat", label: "گفت‌وگوی سازمانی", icon: "◌", group: "گفت‌وگو" },
  { id: "daily-reports", label: "گزارش کار روزانه", icon: "▤", group: "داشبورد" },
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
    group: "تولید",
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
    group: "برنامه‌ریزی و تولید",
  },
  { id: "injection-plan", label: "برنامه تزریق", icon: "◫", group: "تزریق" },
  { id: "injection-materials", label: "درخواست روزانه مواد تزریق", icon: "▣", group: "تزریق" },
  { id: "module", label: "ثبت آمار ماژول", icon: "＋", group: "تولید" },
  { id: "forms", label: "ثبت روزانه واحد", icon: "□", group: "تولید" },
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
  { id: "inventory-adjustments", label: "اصلاح دستی موجودی", icon: "±", group: "تنظیمات" },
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
  { id: "exit-permits", label: "مجوز خروج کالا", icon: "↗", group: "انبار" },
  { id: "goods-requests", label: "درخواست کالا", icon: "▤", group: "خرید و تدارکات" },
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
  { id: "tehran-payments", label: "پرداخت از تهران", icon: "¤", group: "مالی" },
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
  { id: "lot-traceability", label: "جست‌وجوی ردیابی Lot", icon: "⌕", group: "کنترل کیفیت" },
  { id: "performance", label: "عملکرد پرسنل", icon: "◷", group: "گزارش‌ها" },
  { id: "system-alerts", label: "نیازمند اقدام", icon: "!", group: "گزارش‌ها" },
  {
    id: "payroll",
    label: "پرسنل، حضور و حقوق",
    icon: "◷",
    group: "حقوق و دستمزد",
  },
  {id:"leave",label:"مرخصی، اضافه‌کاری و مأموریت",icon:"◷",group:"حقوق و دستمزد"},
  {id:"payroll-requests",label:"آرشیو مرخصی و اضافه‌کاری من",icon:"◷",group:"حقوق و دستمزد"},
  {id:"org-chart",label:"چارت سازمانی و سِمت‌ها",icon:"◷",group:"تعاریف پایه"},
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

export function roleVisibleViews(roleTitle: string): Set<View> {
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
      "exit-permits",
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

export function userVisibleViews(user: FactoryUser): Set<View> {
  if (Array.isArray(user.permissions) && (user.permissions.length || user.accessResolved)) {
    const views = new Set(
      user.permissions
        .filter((permission) => Boolean(permission.canView) && roleAllowsView(user.roleTitle, permission.viewId) && (permission.viewId!=="plan" || canReadMonthlyPlan(user)))
        .map((permission) => permission.viewId as View),
    );
    views.add("dashboard");
    views.add("profile");
    if(user.id){
      views.add("goods-requests");
      views.add("payroll-requests");
    }
    if(permissionAllows(user,"dashboard:tasks"))views.add("tasks");
    if(views.has("inventory-counts") && permissionAllows(user,"inventory-counts","approve"))views.add("inventory-adjustments");
    if(permissionAllows(user,"warehouse:injection"))views.add("injection-materials");
    if(!views.has("finance")&&permissionAllows(user,tehranPaymentsExportScope,'export'))views.add("tehran-payments");
    return views;
  }
  // Missing permission data must fail closed. Dashboard and profile are the
  // only shell pages that remain available while the session is refreshed.
  return roleVisibleViews("__permission_data_missing__");
}

export function IntegerInput({
  name,
  value,
  defaultValue,
  min = 0,
  readOnly = false,
  required = false,
  placeholder,
  className,
  onValueChange,
  onParsedValueChange,
  ...rest
}: IntegerInputProps) {
  const controlled = value !== undefined;
  const numericIdentity=useId();
  const [internal, setInternal] = useDraftState('', `integer:${name||placeholder||numericIdentity}:internal`, String(defaultValue ?? ""));
  const [editing, setEditing] = useDraftState<string | null>('', `integer:${name||placeholder||numericIdentity}:editing`, null);
  const [focused, setFocused] = useState(false);
  const raw = editing ?? (controlled ? String(value ?? "") : internal);
  const parsed = parseIntegerInput(raw, min);
  const validValue = parsed.valid && !parsed.empty ? parsed.value : null;
  useEffect(() => { onParsedValueChange?.(validValue); }, [onParsedValueChange, validValue]);
  const invalid = !parsed.valid;
  const display = focused || invalid ? raw : parsed.empty ? "" : formatLocalNumber(Number(parsed.value));
  return (
    <>
      <input
        {...rest}
        className={className}
        type="text"
        inputMode="numeric"
        value={display}
        aria-invalid={invalid || undefined}
        readOnly={readOnly}
        required={required}
        placeholder={placeholder}
        onFocus={(event) => {
          setFocused(true);
          if (parsed.valid) setEditing(display);
          event.currentTarget.select();
        }}
        onBlur={() => { setFocused(false); if (parsed.valid) setEditing(null); }}
        onChange={(event) => {
          const next = parseIntegerInput(event.target.value, min);
          setEditing(event.target.value);
          event.target.setCustomValidity(next.valid ? "" : "عدد صحیح معتبر وارد کنید؛ اعشار و حروف پذیرفته نیست.");
          if (!controlled) setInternal(event.target.value);
          if (next.valid) onValueChange?.(Number(next.value));
        }}
      />
      {invalid && <small className="integer-field-error" role="alert">عدد صحیح معتبر وارد کنید؛ اعشار و حروف پذیرفته نیست.</small>}
      {name && <input type="hidden" name={name} value={parsed.valid && !parsed.empty ? Number(parsed.value) : ""} />}
    </>
  );
}

export function userCan(user:FactoryUser,viewId:View,action:'record'|'edit'|'approve'|'delete'|'export'|'print') {
  if(viewId==='plan'&&!canReadMonthlyPlan(user))return false;
  if(viewId==='injection-materials')return permissionAllows(user,viewId,action);
  const permission=user.permissions?.find(row=>row.viewId===viewId);
  if (!permission) return false;
  return permissionAllows(user,viewId,action);
}

















export const formatNumber = (value: number) =>
  formatLocalNumber(value || 0);







export function UserAvatar({
  name,
  avatarKey,
  large = false,
}: {
  name: string;
  avatarKey?: string;
  large?: boolean;
}) {
  const [failedKey,setFailedKey] = useState("");
  return (
    <span className={`user-avatar ${large ? "large" : ""}`}>
      {avatarKey && avatarKey !== failedKey ? (
        <img
          src={`/api/files?key=${encodeURIComponent(avatarKey)}&size=avatar`}
          alt={`عکس ${name}`}
          onError={() => setFailedKey(avatarKey)}
        />
      ) : (
        name.slice(0, 1)
      )}
    </span>
  );
}



export function allowedWorkflowTypes(user: FactoryUser): WorkflowRecord["formType"][] {
  if (!userVisibleViews(user).has("forms")) return [];
  const roleTitle = user.roleTitle;
  if (user.id === "usr-milad-zamani") return ["production", "injection"];
  if (roleTitle.includes("تزریق")) return ["injection"];
  // QC فقط از فرم تخصصی «فرم‌ها و بازرسی QC» ثبت می‌شود؛ فرم عمومی
  // روزانه، محصول/ماژول/قطعه را دقیق تشخیص نمی‌داد.
  if (roleTitle.includes("QC")) return [];
  return ["production"];
}

export const persianDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Tehran",
});

export const jalaliMonths = [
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

export const jalaliWeekdays = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export const jalaliDateCache = new Map<string, number>();

export function jalaliParts(date: Date) {
  const parts = persianDateFormatter.formatToParts(date);
  const numberPart = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value || 0);
  return {
    year: numberPart("year"),
    month: numberPart("month"),
    day: numberPart("day"),
  };
}

export function toJalaliString(date: Date) {
  const parts = jalaliParts(date);
  return `${parts.year}/${String(parts.month).padStart(2, "0")}/${String(parts.day).padStart(2, "0")}`;
}

export function normalizeJalaliDate(value: string) {
  value=String(value||"").replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if(!value)return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(value) && Number(value.slice(0, 4)) > 1500) {
    return toJalaliString(
      new Date(value.length === 10 ? `${value}T00:00:00Z` : !/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? `${value.replace(" ","T")}Z` : value),
    );
  }
  return value.replaceAll("-", "/");
}





export function findGregorianDate(year: number, month: number, day: number) {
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



export function JalaliDatePicker({
  label,
  required = false,
  allowTextInput = required,
  showTomorrow = false,
  name = "",
  defaultValue = "",
  value: controlledValue,
  onChange,
}: {
  label: string;
  required?: boolean;
  allowTextInput?: boolean;
  showTomorrow?: boolean;
  name?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const fieldIdentity=useId();
  const dateInput = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const field=dateInput.current,form=field?.form;
    if(!form || !name)return;
    const canonicalize=(event:FormDataEvent)=>{if(event.formData.has(name))event.formData.set(name,latinDigits(field?.value || ""));};
    form.addEventListener("formdata",canonicalize);return ()=>form.removeEventListener("formdata",canonicalize);
  },[name]);
  const normalizedDefault = normalizeJalaliDate(
    controlledValue ?? defaultValue,
  );
  const todayValue = toJalaliString(new Date());
  const initial = (normalizedDefault&&!reportRangeError(normalizedDefault,"")?normalizedDefault:todayValue).split("/").map(Number);
  const [internalValue, setInternalValue] = useDraftState<string|null>('', `date:${name||label}`, null);
  const value = controlledValue ?? internalValue ?? (normalizedDefault || todayValue);
  const setValue = (nextValue: string) => {
    setInternalValue(nextValue);
    onChange?.(nextValue);
  };
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) setOpen(false);
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      // Close the calendar first, without also closing its parent edit dialog.
      event.stopPropagation();
      setOpen(false);
      picker.current?.querySelector<HTMLButtonElement>(".calendar-trigger")?.focus();
    };
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("focusin", dismissOutside, true);
    document.addEventListener("keydown", dismissEscape, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside, true);
      document.removeEventListener("keydown", dismissEscape, true);
    };
  }, [open]);
  const [viewYear, setViewYear] = useState(
    initial[0] || Number(todayValue.slice(0, 4)),
  );
  const [viewMonth, setViewMonth] = useState(
    initial[1] || Number(todayValue.slice(5, 7)),
  );
  useEffect(()=>{
    if(!normalizedDefault||reportRangeError(normalizedDefault,""))return;
    const [year,month]=normalizedDefault.split("/").map(Number);
    if(year&&month){setViewYear(year);setViewMonth(month);}
  },[normalizedDefault]);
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

  const chooseDate = (next:string) => {
    if(next===value)return;
    dateInput.current?.form?.dispatchEvent(new Event("bpa:form-unsaved",{bubbles:true}));
    setValue(next);
  };
  const selectDate = (day: number) => {
    chooseDate(
      `${viewYear}/${String(viewMonth).padStart(2, "0")}/${String(day).padStart(2, "0")}`,
    );
    setOpen(false);
  };

  const chooseShortcut = (date: string) => {
    const [year, month] = date.split("/").map(Number);
    setViewYear(year);
    setViewMonth(month);
    chooseDate(date);
    setOpen(false);
  };

  return (
    <label className="jalali-field">
      <span>{label}{required&&<span className="field-required" aria-hidden="true"> *</span>}</span>
      <div className="jalali-picker" ref={picker}>
        <input
          ref={dateInput}
          id={fieldIdentity}
          name={name}
          value={displayDigits(value)}
          required={required}
          aria-required={required}
          readOnly={!allowTextInput}
          onChange={(event) => { if (allowTextInput) setValue(event.target.value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))); }}
          pattern={allowTextInput ? "[0-9۰-۹]{4}/(0[1-9]|1[0-2]|۰[۱-۹]|۱[۰-۲])/(0[1-9]|[12][0-9]|3[01]|۰[۱-۹]|[۱۲][۰-۹]|۳[۰۱])" : undefined}
          placeholder={required?displayDigits(todayValue):"انتخاب تاریخ"}
          onClick={() => {
            if(!open){const date=normalizeJalaliDate(value||todayValue);const [year,month]=(reportRangeError(date,"")?todayValue:date).split("/").map(Number);setViewYear(year);setViewMonth(month);}
            setOpen(!open);
          }}
          aria-label={`${label} شمسی`}
        />
        <button
          type="button"
          className="calendar-trigger"
          aria-label={`باز کردن تقویم ${label}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          ▦
        </button>
        {open && (
          <div className="calendar-popover" role="dialog" aria-label={`تقویم ${label}`}>
            <div className={showTomorrow ? "calendar-head calendar-head-labeled" : "calendar-head"}>
              <button type="button" aria-label="ماه بعد" onClick={(event) => { event.preventDefault(); changeMonth(1); }}>
                {showTomorrow ? "ماه بعد" : "‹"}
              </button>
              <b>
                {jalaliMonths[viewMonth - 1]}{" "}
                {viewYear.toLocaleString("fa-IR", { useGrouping: false })}
              </b>
              <button type="button" aria-label="ماه قبل" onClick={(event) => { event.preventDefault(); changeMonth(-1); }}>
                {showTomorrow ? "ماه قبل" : "›"}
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
                      onClick={(event) => { event.preventDefault(); selectDate(day); }}
                    >
                      {formatNumber(day)}
                    </button>
                  );
                },
              )}
            </div>
            <div className={showTomorrow ? "calendar-shortcuts" : undefined}>
              <button type="button" className="calendar-today" onClick={(event) => { event.preventDefault(); chooseShortcut(todayValue); }}>
                امروز · {displayDigits(todayValue)}
              </button>
              {showTomorrow && <button type="button" className="calendar-today" onClick={(event) => { event.preventDefault(); chooseShortcut(toJalaliString(new Date(Date.now() + 86_400_000))); }}>
                فردا
              </button>}
            </div>
          </div>
        )}
      </div>
    </label>
  );
}





export const auditWarehouseTabs = [
  ["stock", "همه انبارها"], ["in", "ورود به انبار"], ["out", "خروج و تحویل"],
  ["return", "برگشت به انبار"],
  ["history", "گردش و سوابق"], ["suggestions", "پیشنهادهای تولید و QC"],
  ["catalog", "کالاها و لیبل‌ها"], ["define", "تعریف انبارها"],
  ["import", "ورود اولیه Excel"], ["access", "دسترسی انبارها"],
] as const;

export const auditFinanceTabs = [
  ["ledger", "گردش و مانده"], ["transaction", "ثبت دریافت / پرداخت"],
  ["tehran", "پرداخت از تهران"], ["official-invoices", "فاکتور رسمی"],
  ["expenses", "گزارش هزینه و دریافت"], ["accounts", "تعریف بانک و تنخواه"],
  ["reconciliation", "مغایرت‌گیری"], ["categories", "دسته‌بندی‌های مالی"],
] as const;

export const auditPayrollTabs = [
  ["reconciliation", "ورود و مغایرت‌گیری"], ["payroll", "محاسبات دوره"],
  ["attendance", "حضور و غیاب"], ["manual-attendance", "تردد دستی و اصلاح"], ["leaves", "مرخصی"],
  ["absences", "ثبت غیبت"], ["summary", "گزارش پرسنل و مبنای مرخصی"],
  ["advances", "مساعده"], ["personnel", "فهرست پرسنل"],
] as const;

export const auditDailyFormTabs = [
  ["production", "ثبت تولید روزانه"],
  ["injection", "ثبت تزریق روزانه"],
] as const;

export const auditInjectionTabs = [
  ["schedule", "برنامه تزریق"],
  ["approval", "منتظر تأیید برنامه"],
  ["archive", "آرشیو برنامه‌های تزریق"],
  ["report", "گزارش تزریق"],
  ["changeover", "زمان تعویض قالب"],
] as const;

export function AuditRouteDirectory({
  allowedViews,
  onNavigate,
}: {
  allowedViews: Set<View>;
  onNavigate: (view: View, section?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const groups = [...new Set(navItems.filter(item => allowedViews.has(item.id)).map(item => item.group))].map(group => ({
    group,
    routes: navItems.filter(item => item.group === group && allowedViews.has(item.id)).flatMap(item =>
      item.id === "qc-inspections"
        ? qcSections.map(([section, label]) => ({ id: item.id, label, section }))
        : item.id === "warehouse" || item.id === "finance" || item.id === "payroll" || item.id === "forms" || item.id === "injection-plan"
          ? (item.id === "warehouse" ? auditWarehouseTabs : item.id === "finance" ? auditFinanceTabs : item.id === "payroll" ? auditPayrollTabs : item.id === "forms" ? auditDailyFormTabs : auditInjectionTabs).map(([section, label]) => ({ id: item.id, label, section }))
        : [{ id: item.id, label: item.label, section: "" }],
    ),
  }));
  const count = groups.reduce((total, group) => total + group.routes.length, 0);
  const needle = normalizeSelectSearch(query);
  const filtered = needle
    ? groups.map(({ group, routes }) => ({
        group,
        routes: normalizeSelectSearch(group).includes(needle)
          ? routes
          : routes.filter(route => normalizeSelectSearch(route.label).includes(needle)),
      })).filter(({ routes }) => routes.length > 0)
    : groups;
  return <section className="panel audit-route-panel" aria-labelledby="audit-route-title">
    <div className="panel-head">
      <div>
        <p className="eyebrow">ممیز جامع سامانه</p>
        <h2 id="audit-route-title">همهٔ فرم‌ها و مسیرهای قابل بررسی</h2>
        <p className="form-hint">از اینجا مستقیم وارد هر بخش شوید. فرم‌های کنترل کیفیت جداگانه فهرست شده‌اند.</p>
      </div>
      <span className="badge blue">{formatNumber(count)} مسیر</span>
    </div>
    <label className="audit-route-search">جست‌وجو در همهٔ فرم‌ها و مسیرها
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="مثلاً قطعات تزریقی، خرید یا انبار" />
    </label>
    <div className="audit-route-groups">
      {filtered.map(({group,routes}) => <details key={group} open={Boolean(needle) || group === "کنترل کیفیت"}>
        <summary>{group}<span>{formatNumber(routes.length)}</span></summary>
        <div className="audit-route-links">
          {routes.map(route => <button type="button" key={`${route.id}:${route.section}`} onClick={() => onNavigate(route.id,route.section)}>
            {route.label}<span aria-hidden="true">←</span>
          </button>)}
        </div>
      </details>)}
    </div>
    {needle && !filtered.length && <p role="status">فرم یا مسیری با این عبارت پیدا نشد.</p>}
  </section>;
}

// Public code resources live in this already-initial shared module to avoid a
// new bootstrap request. Authentication still gates every report render/fetch.
export const DeferredManagementReportsView=createPublicCodeComponent(()=>import('./ManagementReportsView').then(module=>({default:module.ManagementReportsView})));
export const DeferredPerformanceReviewView=createPublicCodeComponent(()=>import('./PerformanceReviewView').then(module=>({default:module.PerformanceReviewView})));
export const DeferredAuditReport=createPublicCodeComponent(()=>import('../AuditReport').then(module=>({default:module.AuditReport})));
if(typeof window!=='undefined'){
 const resources={reports:DeferredManagementReportsView,performance:DeferredPerformanceReviewView,audit:DeferredAuditReport};
 for(const name of requestedWorkspaceCode(window.location.search))void resources[name as keyof typeof resources].preload().catch(()=>{});
}
