/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {isGoodsKeeper} from './lib/jk4-access-names.mjs';
import {installNotificationPolling,observePersonalSound,resetSound,soundEnabled} from './lib/personal-sound.mjs';
import {FormDraftProvider,DraftForm} from './components/FormDraft';
import {markFormCommitted} from './lib/form-draft-events.mjs';
import {authorizeOutput} from './lib/access-output-client.mjs';
import {mergeOperationalRows,fetchCompleteOperationalSnapshot} from "./lib/operational-pagination.mjs";
import {DeferredManagementReportsView as ManagementReportsView,DeferredPerformanceReviewView as PerformanceReviewView} from './components/workspaces/WorkspaceShared';
import {loadAlertSources} from './lib/alert-sources.mjs';
import {NewPasswordConditions} from "./components/NewPasswordConditions";
import {canReadMonthlyPlan} from './lib/monthly-plan-policy.mjs';
import { type PackagingPendingReceipt} from './components/PackagingReceiptPanel';
import "./injection-workspace.css";
import {WorkspaceSubnav} from "./components/Workspace";
import "./design-system.css";
import "./login.css";
import "./reports-uiux.css";
import './components/collection-filter-status.css';
import "./tasks.css";
import {useTaskNavCounters,TaskNavBadges,UnreadNavDot} from './components/TaskNavBadges';
import {SortableTable} from './components/SortableTable';
import {createDisplayClock,observeDisplayFetch,bindDisplayClockLifecycle,displayClockLabel} from './lib/display-clock.mjs';
import type {DisplayClock,DisplayClockSample} from './lib/display-clock.mjs';
import {isPurchaseTerminal} from './lib/purchase-list-filters.mjs';
import {formatReportInstant} from './lib/report-time.mjs';

import {permissionAllows} from "./lib/access-policy.mjs";
import {canBackgroundRefresh,installBackgroundRefresh} from "./lib/background-refresh.mjs";
import {deadlineFetch} from './lib/injection-plan-client.mjs';
import {loadInitialSession} from './lib/session-startup.mjs';
import {readableError,installPersianValidation} from "./lib/ui-feedback.mjs";
import {DailyReportReminder} from './sections/DailyReportReminder';
// Keep these modules in the initial page graph exactly as before (asserted by client-support-chunks.test).
import './components/Time24Picker';
import './data/factory-source-data';
import {installAppHistory,pushAppLocation,replaceAppLocation} from "./lib/app-history.mjs";
import {qcSection, qcSections} from './lib/qc-workspace.mjs';
import {clearWorkbenchCache} from './lib/workbench-return-cache.mjs';
import {NotificationsInbox} from "./components/NotificationsInbox";
import {requestJson} from "./lib/bounded-json-request.mjs";
import {NotificationCenter} from "./components/NotificationCenter";
import {ManagerOverview,type ManagerOverviewLocation} from "./sections/ManagerOverview";
import {managerOverviewUrl} from "./lib/manager-overview-navigation.mjs";
import {RoleWorkbench,type WorkbenchTask} from "./sections/RoleWorkbench";
import {workbenchTarget} from "./lib/workbench-navigation.mjs";
import {AppearanceProvider} from './components/Appearance';
import {PushProvider} from './components/PushPreferences';
import {nativeNoticeDestination} from './lib/native-notice-kinds';
import {NativeClientUpdate,NativePushRegistration,clearNativePushBinding,acknowledgeNativeNotice} from './components/NativePushPreferences';
import {findVisibleWorkbenchTarget} from './lib/workbench-focus.mjs';
import { containDialogFocus } from "./lib/dialog-focus.mjs";
import { roleAllowsView } from "./lib/role-policy.mjs";
import { isQaOwner } from "./lib/qa-role.mjs";
import {SmsLogin} from './components/LoginMethods';
import {SecondFactorPrompt} from './components/SecondFactor';
import {watchSessionActivity} from './lib/idle-session.mjs';

import {
  FormEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
// tests/production-inspection.test.mjs asserts this source text; keep until that test is rewritten.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import {OFFICIAL_CRITERIA_GAP_MESSAGE} from "./lib/production-inspection.mjs";
import {
  commitSelectValue,
  filterSelectOptions,
  nextEnabledOptionIndex,
  shouldUseSelectSearch,
} from "./lib/select-search.mjs";
import {
  formatBomQuantity,
} from "./lib/bom-quantity.mjs";


import {PlanningWorkspace} from './components/PlanningWorkspace';
import {planningEntry, planningScopeFromUrl, planningViews, withPlanningScope, type PlanningScope, type PlanningView} from './lib/planning-workspace.mjs';
import {injectionWorkflowUiCapabilities} from './lib/injection-workflow-policy.mjs';
import {canReadScopedKpis} from './lib/report-plan-scope-client.mjs';
import type {View,ModuleRecord,FactoryUser,ChatMode,Warehouse,InventoryItem,PackagingStockItem,CleanroomStockItem,InventoryCatalogItem,InventoryMovement,TransferPermissions,WarehousePermissions,WarehouseAccess,CatalogProduct,BomRevision,BomLine,PurchaseRequest,PurchaseHistory,WarehouseTransfer,QualityRelease,ProductionCriteriaTemplate,UserNotification,InjectionWeeklyPlan,ProductionPlanRecord,ProductionOrder,CleanroomMaterialRequest,CleanroomRequestHistory,PackagingSource,PackagingBatch,SterileDispatch,WorkflowRecord,ProductionPersonnel,NavGroup,PayrollTab,DailyFormTab,InjectionTab,ActionAlert,ManagementReportTab} from './components/workspaces/WorkspaceTypes';
import type {BomTab} from './components/workspaces/BomView';
import type {WarehouseFirstReceipt} from './components/workspaces/WorkspaceTypes';
import {ProductionSupplyPanel,loadXlsx,writeRtlWorkbook,useActionDialog,DataFeedback,readApiJson,navItems,userVisibleViews,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,normalizeJalaliDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./components/workspaces/WorkspaceShared";
export {JalaliDatePicker,AuditRouteDirectory} from './components/workspaces/WorkspaceShared';


const APP_VERSION = "0.90.51"
const DailyWorkReports = lazy(() => import('./sections/DailyWorkReports').then(module => ({default: module.DailyWorkReports})));
const MiladDashboard = lazy(() => import('./sections/MiladDashboard').then(module => ({default: module.MiladDashboard})));
const LazyChatView = lazy(() => import("./sections/chat-view"));
const LazyTasksView = lazy(() => import("./sections/TasksView"));
const QcWorkspace = lazy(() => import('./sections/QcWorkspace').then(module => ({default: module.QcWorkspace})));
const QcTraceForm = lazy(() => import('./sections/QcTraceForm').then(module => ({default: module.QcTraceForm})));

// These panels are rendered inside the existing workspace Suspense boundary.
// Keep their editing/import/export code off the authenticated alerts bootstrap.


export async function exportVisibleTablesToExcel(viewLabel: string) {
  await authorizeOutput('export');
  const tables = Array.from(
    document.querySelectorAll<HTMLTableElement>(".content table"),
  ).filter((table) => table.getClientRects().length > 0);
  if (!tables.length) return 0;
  const preparations:Promise<void>[]=[];
  document.dispatchEvent(new CustomEvent('bpa:prepare-workbook',{detail:preparations}));
  await Promise.all(preparations);
  const XLSX = await loadXlsx();
  const workbook = XLSX.utils.book_new();
  const models=new Map<HTMLTableElement,{headings:string[];rows:unknown[][]}>();
  document.dispatchEvent(new CustomEvent('bpa:collect-workbook',{detail:models}));
  tables.forEach((table, index) => {
    const model=models.get(table);
    const sheet = model?XLSX.utils.aoa_to_sheet([model.headings,...model.rows]):XLSX.utils.table_to_sheet(table, { raw: true });
    XLSX.utils.book_append_sheet(workbook, sheet, `جدول ${index + 1}`);
  });
  const safeLabel = viewLabel.replace(/[\\/:*?"<>|]/g, "-").trim() || "report";
  await writeRtlWorkbook(workbook, `BPA-${safeLabel}.xlsx`);
  return tables.length;
}


export function useResponsiveTableCards(viewKey: string) {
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
        .querySelectorAll<HTMLTableElement>(".responsive-table table, .table-wrap table")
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
                if (cell.colSpan <= 1 && labels[index] && !cell.dataset.label)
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
    // The authenticated .content node may mount after this effect. Observe the
    // document until then so tables loaded with the session still get labels.
    const root = document.querySelector(".content") || document.body;
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [viewKey]);
}


export function useUnsavedFormChanges() {
  const stateNotification = useRef<number | null>(null);
  type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const baselines = useRef(new WeakMap<Field,string>());
  const edited = useRef(new WeakMap<HTMLFormElement,Set<Field>>());
  const explicit = useRef(new WeakSet<HTMLFormElement>());
  const dirtyForms = useRef(new Set<HTMLFormElement>());
  const [hasUnsavedFormChanges, setHasUnsavedFormChanges] = useState(false);
  const isTrackedForm = (form: HTMLFormElement) => Boolean(form.closest(".content")) &&
    !form.closest('[role="search"],.action-dialog,[data-no-unsaved-guard]');


  const syncDirtyState = () => {
    for (const form of dirtyForms.current) if (!form.isConnected) dirtyForms.current.delete(form);
    // Browsers may run microtasks between capture and React bubbling listeners.
    // Defer the parent commit to the next task so the first typed character survives.
    if(stateNotification.current)window.clearTimeout(stateNotification.current);
    stateNotification.current = window.setTimeout(() => {stateNotification.current=null;setHasUnsavedFormChanges(dirtyForms.current.size > 0);}, 0);
  };

  useEffect(() => {
    const editableField = (target: EventTarget | null): target is Field =>
      (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) &&
      !target.disabled && !target.closest('[role="search"],[data-form-context],[data-no-unsaved-guard],[data-form-controlled-dirty]') &&
      !['search','button','reset','submit','hidden'].includes(target.type);
    const fingerprint = (field: Field) => JSON.stringify(field instanceof HTMLSelectElement && field.multiple
      ? Array.from(field.selectedOptions, option=>option.value)
      : field instanceof HTMLInputElement && ['checkbox','radio'].includes(field.type) ? field.checked : field.value);
    const formFor = (event: Event) => {
      const target = event.target;
      return target instanceof Element ? target.closest<HTMLFormElement>("form") : null;
    };
    const beforeEdit = (event: Event) => {
      const field=event.target, form=formFor(event);
      if (!form || !isTrackedForm(form) || !editableField(field) || edited.current.get(form)?.has(field)) return;
      baselines.current.set(field, fingerprint(field));
    };
    const setFieldDirty = (form: HTMLFormElement,field: Field,dirty: boolean) => {
      const fields=edited.current.get(form) ?? new Set<Field>();
      edited.current.set(form,fields);
      if (dirty) fields.add(field); else fields.delete(field);
      if (fields.size || explicit.current.has(form)) dirtyForms.current.add(form);
      else dirtyForms.current.delete(form);
      form.dataset.bpaUnsaved=dirtyForms.current.has(form)?"true":"false";
      syncDirtyState();
    };
    const updateDirtyState = (event: Event) => {
      const field=event.target,form=formFor(event);
      if (!form || !isTrackedForm(form) || !editableField(field)) return;
      setFieldDirty(form,field,baselines.current.get(field)!==fingerprint(field));
    };
    const updateControlledField = (event: Event) => {
      const field=event.target,form=formFor(event);
      if (!form || !isTrackedForm(form) || !(field instanceof HTMLInputElement ||
          field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) ||
          !field.hasAttribute("data-form-controlled-dirty") || !(event instanceof CustomEvent) ||
          typeof event.detail!=="boolean") return;
      setFieldDirty(form,field,event.detail);
    };
    const resetForm = (event: Event) => {
      const form = formFor(event);
      if (!form || !isTrackedForm(form)) return;
      window.setTimeout(() => {
        edited.current.delete(form); explicit.current.delete(form);
        dirtyForms.current.delete(form);form.dataset.bpaUnsaved="false";
        syncDirtyState();
      });
    };
    const markSaved = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !isTrackedForm(form)) return;
      edited.current.delete(form); explicit.current.delete(form);
      dirtyForms.current.delete(form);form.dataset.bpaUnsaved="false";
      syncDirtyState();
    };
    const markUnsaved = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !isTrackedForm(form)) return;
      explicit.current.add(form); dirtyForms.current.add(form);form.dataset.bpaUnsaved="true";
      syncDirtyState();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      for (const form of dirtyForms.current) if (!form.isConnected) dirtyForms.current.delete(form);
      if (!dirtyForms.current.size) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const beforeEvents = ["focusin","pointerdown","keydown","beforeinput"] as const;
    for (const name of beforeEvents) document.addEventListener(name,beforeEdit,true);
    document.addEventListener("input", updateDirtyState, true);
    document.addEventListener("change", updateDirtyState, true);
    document.addEventListener("bpa:field-dirty", updateControlledField, true);
    document.addEventListener("reset", resetForm, true);
    document.addEventListener("bpa:form-saved", markSaved, true);
    document.addEventListener("bpa:form-committed", markSaved, true);
    document.addEventListener("bpa:form-unsaved", markUnsaved, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      if(stateNotification.current)window.clearTimeout(stateNotification.current);
      for (const name of beforeEvents) document.removeEventListener(name,beforeEdit,true);
      document.removeEventListener("input", updateDirtyState, true);
      document.removeEventListener("change", updateDirtyState, true);
      document.removeEventListener("bpa:field-dirty", updateControlledField, true);
      document.removeEventListener("reset", resetForm, true);
      document.removeEventListener("bpa:form-saved", markSaved, true);
      document.removeEventListener("bpa:form-committed", markSaved, true);
      document.removeEventListener("bpa:form-unsaved", markUnsaved, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  const discardUnsavedFormChanges = useCallback(() => {
    for(const form of document.querySelectorAll<HTMLFormElement>('.content form[data-bpa-unsaved="true"]')) {
      form.dispatchEvent(new Event("bpa:discard-draft"));
      edited.current.delete(form); explicit.current.delete(form); form.dataset.bpaUnsaved="false";
    }
    dirtyForms.current.clear();
    if(stateNotification.current)window.clearTimeout(stateNotification.current);
    setHasUnsavedFormChanges(false);
  }, []);

  return { hasUnsavedFormChanges, discardUnsavedFormChanges };
}


/**
 * API routes normally return JSON.  A Worker/intermediary error page is HTML;
 * parsing it directly hid the real problem behind "Unexpected token '<'".
 */


function GlobalSelectSearch() {
  const [target, setTarget] = useState<HTMLSelectElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLElement>(null);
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
    const releaseFocus = containDialogFocus(dialogRef.current);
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
      releaseFocus();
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
      <section ref={dialogRef} className="select-search-dialog" role="dialog" aria-modal="true" aria-label={fieldLabel}>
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


function PageContext({
  item,groupTarget,
  notice,
  onNavigate,
}: {
  item?: { id: View; label: string; group: NavGroup };
  groupTarget?: View;
  notice: string;
  onNavigate: (view: View) => void;
}) {
  return (
    <>
      <nav className="page-context no-print" aria-label="مسیر فعلی صفحه">
        <button type="button" className="page-context-link" onClick={() => onNavigate("dashboard")}>سامانه BPA</button>
        <i>‹</i>
        {groupTarget ? (
          <button type="button" className="page-context-link" onClick={() => onNavigate(groupTarget)}>{item?.group}</button>
        ) : <span>نمای کلی</span>}
        <i>‹</i>
        {item ? <button type="button" className="page-context-link current" onClick={() => onNavigate(item.id)}>{item.label}</button> : <strong>کارهای من</strong>}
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


const MasterDefinitionsView = lazy(() => import('./components/workspaces/MasterDefinitionsView').then(module => ({default: module.MasterDefinitionsView})));


export function Login({
  onLogin, onSmsLogin, sessionExpired=false,
}: {
  onSmsLogin?: (user: FactoryUser) => void; sessionExpired?: boolean;
  onLogin: (identity: string, pin: string) => Promise<string | null | {secondFactorRequired:true;method:string;message?:string}>;
}) {
  const [identity, setIdentity] = useState("");
  const [pin, setPin] = useState("");
  const [loginMethod,setLoginMethod]=useState<'password'|'sms'>('password');
  const [secondFactor,setSecondFactor]=useState<{method:string;message?:string}|null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPin, setShowPin] = useState(false);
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
  const [recoveryError, setRecoveryError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!identity.trim()) return;
    setSubmitting(true);
    setError("");
    const loginError = await onLogin(identity, pin);
    if (typeof loginError==='string') setError(loginError);
    else if(loginError?.secondFactorRequired){setSecondFactor(loginError);setPin('');}
    setSubmitting(false);
  };
  const requestRecovery = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setRecoveryMessage("");
    setRecoveryError("");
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
    } catch (err) {
      setRecoveryError(
        err instanceof Error
          ? err.message
          : "ارتباط با سامانه برقرار نشد.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const forgotButton = (
    <button
      type="button"
      className={secondFactor || loginMethod !== "password" ? "lg-link lg-link-block" : "lg-link"}
      onClick={() => {
        setRecoveryOpen((open) => !open);
        setRecoveryStep("request");
        setRecoveryMessage("");
        setRecoveryError("");
      }}
    >
      رمز ورود را فراموش کرده‌ام
    </button>
  );
  const passwordLoginVisible = !secondFactor && loginMethod === "password";

  return (
    <div className="lg" dir="rtl">
      <a className="lg-skip" href="#login-form">پرش به فرم ورود</a>
      <main className="lg-auth" id="main" aria-label="ورود امن کارکنان BPA">
        <div className="lg-main">
          <div className="login-card lg-card">
            <h1 className="lg-title">خوش آمدید</h1>
            {!secondFactor && (
              <p className="lg-lede">
                {loginMethod === "password"
                  ? "شناسهٔ حساب و رمز ورود خود را وارد کنید."
                  : "برای ورود، کد یک‌بارمصرف به شمارهٔ تأییدشدهٔ حساب شما پیامک می‌شود."}
              </p>
            )}
            {sessionExpired&&<p className="lg-notice" role="status">نشست ورود پایان یافته یا بسته شده است؛ دوباره وارد شوید.</p>}
            {!secondFactor&&onSmsLogin&&<div className="lg-tabs" role="group" aria-label="روش ورود"><button type="button" className="lg-tab" aria-pressed={loginMethod==='password'} disabled={submitting} onClick={()=>{setLoginMethod('password');setError('');}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M17 6l2 2M14 9l2 2"/></svg>ورود با رمز</button><button type="button" className="lg-tab" aria-pressed={loginMethod==='sms'} disabled={submitting} onClick={()=>{setLoginMethod('sms');setError('');setPin('');}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>ورود پیامکی</button></div>}
            {!secondFactor&&<form id="login-form" className="lg-form" onSubmit={event=>{if(loginMethod==='password')void submit(event);else event.preventDefault();}}>
              <div className="lg-field">
                <label htmlFor="login-identity">نام کاربری، شماره موبایل یا ایمیل</label>
                <input
                  id="login-identity"
                  name="username"
                  dir="auto"
                  value={identity}
                  onChange={(event) => setIdentity(event.target.value)}
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  placeholder="نام کاربری یا شماره موبایل ثبت‌شده"
                  required
                />
              </div>
              {loginMethod==='password'&&<div className="lg-field">
                <div className="lg-field-row">
                  <label htmlFor="login-password">رمز ورود</label>
                  {forgotButton}
                </div>
                <div className="lg-control">
                  <input
                    id="login-password"
                    name="password"
                    type={showPin ? "text" : "password"}
                    dir="ltr"
                    autoComplete="current-password"
                    value={pin}
                    onChange={(event) => setPin(event.target.value)}
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    className="lg-reveal"
                    aria-label={showPin ? "پنهان کردن رمز" : "نمایش رمز"}
                    aria-pressed={showPin}
                    onClick={() => setShowPin((value) => !value)}
                  >
                    {showPin
                      ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9.9 5.2A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.7 17.7 0 0 1-3.2 4.1M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.5 4.8-1.3"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>
                      : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>}
                  </button>
                </div>
              </div>}
              {error && <div className="lg-form-error" role="alert">{readableError(error)}</div>}
              {loginMethod==='password'&&<button
                className="lg-btn"
                type="submit"
                disabled={!identity.trim() || pin.length < 6 || submitting}
              >
                {submitting ? "در حال ورود…" : "ورود به سامانه"}
              </button>}
            </form>}
            {!secondFactor&&loginMethod==='sms'&&onSmsLogin&&<SmsLogin identity={identity} onAuthenticated={onSmsLogin}/>}
            {secondFactor&&onSmsLogin&&<SecondFactorPrompt method={secondFactor.method} message={secondFactor.message} onAuthenticated={onSmsLogin} onBack={()=>{setSecondFactor(null);setPin('');setError('');}}/>}
            {!passwordLoginVisible&&forgotButton}
          {!recoveryOpen && recoveryMessage && (
            <div className="profile-success" role="status">{recoveryMessage}</div>
          )}
          {recoveryOpen &&
            (recoveryStep === "request" ? (
              <form className="login-recovery lg-recovery" onSubmit={requestRecovery}>
                <p>
                  نام کاربری و شماره موبایل ثبت‌شده را وارد کنید تا کد بازیابی
                  برای همان شماره پیامک شود.
                </p>
                <label>
                  نام کاربری، شماره موبایل یا ایمیل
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
                  <div className="profile-success" role="status">{recoveryMessage}</div>
                )}
                {recoveryError && (
                  <div className="lg-form-error" role="alert">{readableError(recoveryError)}</div>
                )}
              </form>
            ) : (
              <form
                className="login-recovery lg-recovery"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setRecoveryMessage("");
                  setRecoveryError("");
                  if (recoveryNewPin !== recoveryConfirmPin) {
                    setRecoveryError("تکرار رمز ورود یکسان نیست.");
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
                    setRecoveryError("");
                    setRecoveryOpen(false);
                    setRecoveryStep("request");
                    setPin("");
                  } catch (resetError) {
                    setRecoveryError(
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
                style={{ textAlign: "right" }}
                    autoComplete="new-password"
                    minLength={6}
                    required
                  />
                </label>
                <NewPasswordConditions password={recoveryNewPin} username={recoveryIdentity} mobile={recoveryContact} />
                <label>
                  تکرار رمز ورود جدید
                  <input
                    value={recoveryConfirmPin}
                    onChange={(event) =>
                      setRecoveryConfirmPin(event.target.value)
                    }
                    type="password"
                style={{ textAlign: "right" }}
                    autoComplete="new-password"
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
                  onClick={() => {
                    setRecoveryStep("request");
                    setRecoveryMessage("");
                    setRecoveryError("");
                  }}
                >
                  ارسال دوباره کد
                </button>
                {recoveryMessage && (
                  <div className="profile-success" role="status">{recoveryMessage}</div>
                )}
                {recoveryError && (
                  <div className="lg-form-error" role="alert">{readableError(recoveryError)}</div>
                )}
              </form>
            ))}
          <p className="lg-note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z"/><path d="M12 8v5M12 16h.01"/></svg>
            <span>پس از پنج تلاش ناموفق، ورود برای ۱۵ دقیقه موقتاً قفل می‌شود. برای خروج از دستگاه‌های مشترک از دکمهٔ «خروج از حساب» استفاده کنید.</span>
          </p>
          </div>
        </div>
        <footer className="lg-foot">
          <span>© ۱۴۰۵ کارخانه پرشین ارسا</span>
          <div
            className="app-version login-version"
            dir="ltr"
            title="نسخه نرم‌افزار BPA ERP"
          >
            v{APP_VERSION}
          </div>
        </footer>
      </main>
      <aside className="lg-brand" aria-label="درباره سامانه">
        <div className="lg-brand-top">
          <img className="lg-logo" src="/login/persian-arsa-logo.webp" alt="لوگوی پرشین ارسا" width={350} height={192} />
          <div className="lg-hero">
            <p className="lg-company">کارخانه پرشین ارسا</p>
            <h2 className="lg-wordmark">
              <img src="/login/evotec-logo-white.webp" alt="EVOTEC" width={1072} height={196} />
            </h2>
          </div>
        </div>
      </aside>
    </div>
  );
}


const auditSection = (view: View, section?: string) => {
  if (view === "qc-inspections") return qcSection(section);
  const tabs = view === "warehouse" ? auditWarehouseTabs : view === "finance" ? auditFinanceTabs : view === "payroll" ? auditPayrollTabs : view === "forms" ? auditDailyFormTabs : view === "injection-plan" ? auditInjectionTabs : null;
  return tabs?.find(([id]) => id === section)?.[0] || tabs?.[0]?.[0] || "";
};


function Dashboard({user,allowedViews,onNavigate,onTask,onNotice,onReadAll,onViewAll,notices,onOpenManagerReports,onOpenTask,onOpenAssistant}: {
  user: FactoryUser; allowedViews:Set<View>;
  onNavigate:(view:View,section?:string)=>void;
  onTask:(task:WorkbenchTask)=>void;
  onNotice:(notice:UserNotification)=>Promise<void>;
  onReadAll:()=>Promise<void>;
  onViewAll:()=>void;
  notices:UserNotification[];
  onOpenManagerReports:(location:ManagerOverviewLocation)=>void;
  onOpenTask?:(taskId:string)=>void; onOpenAssistant?:()=>void;
}) {
  const managerial=allowedViews.has("reports")&&canReadScopedKpis(user);
  const personal=user.id==='usr-milad-zamani';
  const [showMoreWork,setShowMoreWork]=useState(false);
  const workbench=<RoleWorkbench key={user.id} managerial={managerial} user={user} allowedViews={allowedViews} onOpenTask={onOpenTask} onOpenAssistant={onOpenAssistant}
    notices={notices} onNavigate={(target,section)=>onNavigate(target as View,section)} onTask={onTask}
    onNotice={notice=>{const original=notices.find(row=>row.id===notice.id);return original?onNotice(original):Promise.reject(new Error('اعلان در دسترس نیست.'));}} onReadAll={onReadAll} onViewAll={onViewAll}
    directory={isQaOwner(user)?<AuditRouteDirectory allowedViews={allowedViews} onNavigate={onNavigate}/>:undefined}/>;
  return <div className="role-workbench">
    {personal?
      <Suspense fallback={<section className="panel section-loading" role="status">در حال دریافت داشبورد…</section>}>
        <MiladDashboard key={user.id} user={user} allowedViews={allowedViews}/>
      </Suspense>
      :managerial&&<ManagerOverview user={user} allowedViews={allowedViews} home onOpenReports={onOpenManagerReports}/>}
    <DailyReportReminder userId={user.id} onOpen={()=>onNavigate('daily-reports')}/>
    {personal?<details className="panel milad-more-work" onToggle={event=>setShowMoreWork(event.currentTarget.open)}>
      <summary>سایر مسیرهای کارپوشه</summary>
      {showMoreWork&&workbench}
    </details>:workbench}
  </div>;
}


export const ModuleForm = lazy(() => import('./components/workspaces/ModuleForm').then(module => ({default: module.ModuleForm})));
const ModuleRecordDocument = lazy(() => import('./components/workspaces/ModuleForm').then(module => ({default: module.ModuleRecordDocument})));

export const ProductionPlan = lazy(() => import('./components/workspaces/ProductionPlan').then(module => ({default: module.ProductionPlan})));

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

export const ProductionOrdersView = lazy(() => import('./components/workspaces/ProductionOrdersView').then(module => ({default: module.ProductionOrdersView})));


function isAssemblyBomLine(line: BomLine) {
  const value = `${line.section} ${line.itemName}`;
  return !/مواد اولیه|تزریق|پلیمر|گرانول|مستربچ|پیگمنت|مصرفی|بسته.?بندی|لیبل|جعبه|کارتن|تایوک|Tyvek/i.test(
    value,
  );
}

export const CleanroomRequestsView = lazy(() => import('./components/workspaces/CleanroomRequestsView').then(module => ({default: module.CleanroomRequestsView})));


export const PackagingView = lazy(() => import('./components/workspaces/PackagingView').then(module => ({default: module.PackagingView})));

export const SterileDispatchView = lazy(() => import('./components/workspaces/SterileDispatchView').then(module => ({default: module.SterileDispatchView})));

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
      option.textContent = `${revision.bomName || "BOM"} · نسخه ${formatNumber(revision.revisionNo)}${revision.status === "active" ? " (فعال)" : ""}`;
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
      markFormCommitted(formElement);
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
      markFormCommitted(formElement);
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
                  {<bdi dir="ltr">{product.code}</bdi>} · {product.variant} ·{" "}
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
            <SortableTable>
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
                        <BomQuantityValue line={row} />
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
            </SortableTable>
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
          <DraftForm draftId="legacy-bom:product" className="panel warehouse-form" onSubmit={addProduct}>
            <div className="panel-head">
              <div>
                <h3>تعریف محصول</h3>
                <p>این بخش برای افزودن محصول جدید فعال است.</p>
              </div>
            </div>
            <div className="fields two">
              <label>
                کد محصول
                <input name="code" placeholder="کد رسمی محصول" required />
              </label>
              <label>
                نام محصول
                <input
                  name="name"
                  placeholder="نام رسمی محصول"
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
          </DraftForm>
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
              <DraftForm draftId={`legacy-bom:line:${activeRevision.id}`} className="fields four" onSubmit={addLine}>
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
              </DraftForm>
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
export const BomView = lazy(() => import('./components/workspaces/BomView').then(module => ({default: module.BomView})));
const BomWorkspace = lazy(() => import('./components/workspaces/BomView').then(result => ({default:result.BomWorkspace})));
const bomHref=(tab:BomTab,productId:string)=>{
  const params=new URLSearchParams({view:'bom'});
  if(tab==='tree')params.set('tab','tree');
  if(productId)params.set('productId',productId);
  return '/?'+params;
};

function BomQuantityValue({line}: {line: BomLine}) {
  const formatted = formatBomQuantity(line.quantity, line.unit);
  return formatted.ok
    ? <>{formatted.display}</>
    : <span className="status danger" title={formatted.error}>خطای مقدار BOM</span>;
}

export const InjectionMaterialRequestsPanel = lazy(() => import('./components/workspaces/InjectionMaterialRequestsPanel').then(module => ({default: module.InjectionMaterialRequestsPanel})));

export const FormsView = lazy(() => import('./components/workspaces/FormsView').then(module => ({default: module.FormsView})));

lazy(() => import('./components/workspaces/FormsViewContent').then(module => ({default: module.FormsViewContent})));


export function MaterialNeedsWorkspace({canCreatePurchase,onOpenPurchase}:{canCreatePurchase:boolean;onOpenPurchase:(items:any[])=>void}){return <ProductionSupplyPanel DatePicker={JalaliDatePicker} canCreatePurchase={canCreatePurchase} onOpenPurchase={onOpenPurchase}/>;}

export const MaterialNeedsView = lazy(() => import('./components/workspaces/MaterialNeedsView').then(module => ({default: module.MaterialNeedsView})));


export function SystemAlertsView({
  loading=false, loadError="", onRetry, displayClock,
  items,
  products,
  revisions,
  lines,
  purchases,
  releases,
  orders,
  onNavigate,
}: {
  loading?: boolean; loadError?: string; onRetry?: () => void; displayClock?: DisplayClock;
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
    // Preserve the existing first-active-revision rule without rescanning all
    // revisions and lines for every product on a large catalog.
    const firstActiveRevision = new Map<string, BomRevision>();
    for (const revision of revisions) if (revision.status === "active" && !firstActiveRevision.has(revision.productId)) firstActiveRevision.set(revision.productId, revision);
    const revisionLineState = new Map<string, {count: number; unlinked: boolean}>();
    for (const line of lines) {
      const state = revisionLineState.get(line.bomRevisionId) || {count: 0, unlinked: false};
      state.count++;state.unlinked ||= !line.catalogItemId;revisionLineState.set(line.bomRevisionId, state);
    }
    const incompleteBom = products.filter(
      (product) =>
        Boolean(product.isActive) &&
        (() => {
          const revision = firstActiveRevision.get(product.id);
          if (!revision) return true;
          const state = revisionLineState.get(revision.id);
          return !state?.count || state.unlinked;
        })(),
    );
    const pendingApproval = purchases.filter((request) => request.status === "pending" || request.status === "under_review");
    const awaitingPurchase = purchases.filter((request) => request.status === "approved" || ["purchasing","awaiting_confirmation"].includes(request.status));
    const awaitingReceipt = purchases.filter((request) => request.status === "purchased" || request.status === "partially_received");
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
  // A failed or partial source refresh must never replace the last complete
  // snapshot. Its clock quality and timestamp are captured once with its counts.
  const completeSnapshot = useMemo(() => {
    if (loading || loadError) return null;
    const clock = displayClock?.read();
    // eslint-disable-next-line react-hooks/purity -- per-render timestamp snapshot is intentional here
    return {alerts, epochMs: clock?.epochMs ?? Date.now(), clock: clock ? {...clock} : null};
  }, [alerts, loading, loadError, displayClock]);
  const [previousSnapshot, setPreviousSnapshot] = useState(completeSnapshot);
  useEffect(() => { if (completeSnapshot) setPreviousSnapshot(completeSnapshot); }, [completeSnapshot]);
  const snapshot = completeSnapshot || previousSnapshot;
  // Error status is intentionally not inferred from localized text. Any source
  // error (including denied access) hides cached counts and actions from the DOM.
  if (!snapshot || loading || loadError) return <section className="action-alerts" aria-busy={loading}><h1>نیازمند اقدام</h1>
    {snapshot && <div className="alert-snapshot-time">آخرین بازحساب کامل: <bdi dir="ltr">{formatReportInstant(new Date(snapshot.epochMs))}</bdi><small data-clock-status={snapshot.clock?.status || "device"} data-clock-source={snapshot.clock?.source || "device"}>{snapshot.clock ? displayClockLabel(snapshot.clock) : "ساعت دستگاه؛ مرجع سرور هنوز دریافت نشده است"}</small></div>}
    <p className="alert-snapshot-state" role="status">شمارش‌ها و اقدام‌ها تا دریافت موفقِ کامل همه منابع پنهان‌اند.{snapshot ? " زمان آخرین تصویر کامل حفظ شده است." : ""}</p>
    {loading ? <div className="alert-skeleton" role="status" aria-label="در حال دریافت هشدارها"><p>در حال دریافت همه منابع هشدارها…</p><div className="alert-skeleton-summary" aria-hidden="true"><i/><i/><i/></div><div className="alert-skeleton-card" aria-hidden="true"/></div> : <DataFeedback error={loadError} onRetry={onRetry} label="تمام منابع هشدارهای مدیریتی"/>}
    <p className="muted">تا دریافت کامل موجودی، BOM، خرید، QC و دستورهای تولید، جمع هشدارها نمایش داده نمی‌شود.</p>
  </section>;
  const operational = snapshot.alerts.filter(alert => !["minimum", "bom"].includes(alert.id));
  const setup = snapshot.alerts.filter(alert => ["minimum", "bom"].includes(alert.id));
  const count = (rows: ActionAlert[]) => rows.reduce((sum, alert) => sum + alert.count, 0);
  const operationalCount = count(operational), setupCount = count(setup), allCount = count(snapshot.alerts);
  const severity = {critical: "فوری", warning: "امروز", info: "برنامه‌ریزی"};
  const alertCard = (alert: ActionAlert, configuration = false) => <article className={`panel action-alert ${alert.level}`} key={alert.id} data-alert-id={alert.id}>
    <span className="badge">{configuration ? "تنظیمات" : severity[alert.level]} · {formatNumber(alert.count)} مورد</span>
    <h3>{alert.title}</h3><p>{alert.detail}</p>
    {alert.examples.length > 0 && <small className="action-examples">نمونه: {alert.examples.join("، ")}</small>}
    <dl><div><dt>مسئول پیگیری</dt><dd>{alert.owner}</dd></div><div><dt>اقدام بعدی</dt><dd>{alert.nextStep}</dd></div></dl>
    <button type="button" className="row-edit" onClick={() => onNavigate(alert.target)}>{alert.buttonLabel}</button>
  </article>;
  return <section className="action-alerts" aria-busy={loading} data-operational-count={operationalCount} data-setup-count={setupCount} data-all-count={allCount}>
    <div className="welcome-row compact"><div><p className="eyebrow">کنترل مدیریتی روزانه</p><h1>نیازمند اقدام</h1>
      <p className="muted">اقدام‌های عملیاتی از چک‌لیست تکمیل تنظیمات جدا هستند؛ هر کارت مسیر پیگیری همان بخش را نشان می‌دهد.</p>
    </div><span className="revision-chip">{`${formatNumber(operationalCount)} مورد عملیاتی باز`}</span></div>
    <div className="alert-snapshot-head"><div className="alert-snapshot-time">آخرین بازحساب کامل: <bdi dir="ltr">{formatReportInstant(new Date(snapshot.epochMs))}</bdi>
      <small data-clock-status={snapshot.clock?.status || "device"} data-clock-source={snapshot.clock?.source || "device"}>{snapshot.clock ? displayClockLabel(snapshot.clock) : "ساعت دستگاه؛ مرجع سرور هنوز دریافت نشده است"}</small>
    </div><button type="button" className="secondary" disabled={loading || !onRetry} onClick={onRetry}>تازه‌سازی هشدارها</button></div>
    <p className="alert-snapshot-state" role="status">تصویر کامل از آخرین داده‌های دریافت‌شده؛ بازحساب پس از تغییر منابع و تازه‌سازی دوره‌ای انجام می‌شود.</p>
    <div className="action-summary" aria-label="خلاصه موارد نیازمند اقدام">{(["critical", "warning", "info"] as const).map(level => <article className={`panel ${level}`} key={level}><span>{severity[level]}</span><strong>{formatNumber(count(operational.filter(alert => alert.level === level)))}</strong><small>مورد باز</small></article>)}</div>
    <div className="action-alert-grid">{operational.length ? operational.map(alert => alertCard(alert)) : <article className="panel action-alert-empty"><b>{setup.length ? "✓ هیچ مورد عملیاتی بازی نیازمند اقدام نیست." : "✓ هیچ مورد بازی نیازمند اقدام نیست."}</b><p>منابع دریافت‌شده از نظر هشدارهای عملیاتی بررسی شدند؛ تکمیل تعاریف در بخش تنظیمات جداست.</p></article>}</div>
    <article className="panel alert-guidance"><h3>منطق این صفحه</h3><p>هشدارهای عملیاتی به ترتیب فوری، امروز و برنامه‌ریزی آمده‌اند. یک قلم ممکن است در بیش از یک کارت مرتبط شمرده شود؛ جمع بالا تعداد یافته‌هاست، نه تعداد اقلام یکتا.</p>
      <p className="alert-count-reconciliation">جمع تصویر: {formatNumber(operationalCount)} عملیاتی + {formatNumber(setupCount)} تنظیمات = {formatNumber(allCount)} مورد</p>
    </article>
    <details className="alert-setup-checklist"><summary>چک‌لیست تکمیل تنظیمات <span className="badge">{formatNumber(setupCount)} مورد تنظیمات</span></summary>
      <p className="muted">نبود حد سفارش و اتصال ناقص BOM، تکمیل داده‌های پایه هستند و در جمع اقدامات عملیاتی بالا حساب نمی‌شوند.</p>
      <div className="action-alert-grid">{setup.length ? setup.map(alert => alertCard(alert, true)) : <p>مورد بازی در چک‌لیست تنظیمات این تصویر وجود ندارد.</p>}</div>
    </details>
  </section>;
}

export const WarehouseView = lazy(() => import('./components/workspaces/WarehouseView').then(module => ({default: module.WarehouseView})));

export const QcInspectionsView = lazy(() => import('./components/workspaces/QcInspectionsView').then(module => ({default: module.QcInspectionsView})));

export const NonconformitiesView = lazy(() => import('./components/workspaces/NonconformitiesView').then(module => ({default: module.NonconformitiesView})));

export const TransfersView = lazy(() => import('./components/workspaces/TransfersView').then(module => ({default: module.TransfersView})));

const GoodsRequestsView = lazy(() => import('./components/workspaces/GoodsRequestsView'));
const ExitPermitsView = lazy(() => import('./components/workspaces/ExitPermitsView'));
export const PurchaseView = lazy(() => import('./components/workspaces/PurchaseView').then(module => ({default: module.PurchaseView})));


export const UserAdminView = lazy(() => import('./components/workspaces/UserAdminView').then(module => ({default: module.UserAdminView})));

export const ProfileView = lazy(() => import('./components/workspaces/ProfileView').then(module => ({default: module.ProfileView})));

export const InjectionWeeklyView = lazy(() => import('./components/workspaces/InjectionWeeklyView').then(module => ({default: module.InjectionWeeklyView})));
const InjectionWeeklySuggestion = lazy(() => import('./components/InjectionWeeklySuggestion').then(module => ({default: module.InjectionWeeklySuggestion})));
const ErpAssistantEntry = lazy(() => import('./components/ErpAssistantEntry'));
const SHOW_ERP_ASSISTANT = true;

export const PpcView = lazy(() => import('./components/workspaces/PpcView').then(module => ({default: module.PpcView})));

export const ProgressView = lazy(() => import('./components/workspaces/ProgressView').then(module => ({default: module.ProgressView})));

const ProductionDossierView = lazy(() => import('./components/workspaces/ProductionDossierView').then(module => ({default: module.ProductionDossierView})));

export {DeferredPerformanceReviewView as PerformanceReviewView} from './components/workspaces/WorkspaceShared';

export const ProductionPerformanceReviewView = lazy(() => import('./components/workspaces/ProductionPerformanceReviewView').then(module => ({default: module.ProductionPerformanceReviewView})));

export const LotTraceabilityView = lazy(() => import('./components/workspaces/LotTraceabilityView').then(module => ({default: module.LotTraceabilityView})));

export const InventoryAdjustmentsView = lazy(() => import('./components/workspaces/InventoryAdjustmentsView').then(module => ({default: module.InventoryAdjustmentsView})));
export const InventoryCountsView = lazy(() => import('./components/workspaces/InventoryCountsView').then(module => ({default: module.InventoryCountsView})));

export const ConsumptionVarianceView = lazy(() => import('./components/workspaces/ConsumptionVarianceView').then(module => ({default: module.ConsumptionVarianceView})));

export const MonthlyClosingView = lazy(() => import('./components/workspaces/MonthlyClosingView').then(module => ({default: module.MonthlyClosingView})));

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- retained temporarily while management reports use the replacement view
const ReportsView = lazy(() => import('./components/workspaces/ReportsView').then(module => ({default: module.ReportsView})));


export {DeferredManagementReportsView as ManagementReportsView} from './components/workspaces/WorkspaceShared';

export const FinanceView = lazy(() => import('./components/workspaces/FinanceView').then(module => ({default: module.FinanceView})));

const PersonalRequestArchive = lazy(() => import("./components/PersonalRequestArchive").then(module => ({default: module.PersonalRequestArchive})));
export const PayrollView = lazy(() => import('./components/workspaces/PayrollView').then(module => ({default: module.PayrollView})));
export const OrgChartView = lazy(() => import('./components/workspaces/OrgChartView').then(module => ({default: module.OrgChartView})));

export const BackupRestoreView = lazy(() => import('./components/workspaces/BackupRestoreView').then(module => ({default: module.BackupRestoreView})));

export default function Home() {
  useEffect(() => installPersianValidation(document), []);
  const [loggedIn, setLoggedIn] = useState(false);
  const [sessionResolved, setSessionResolved] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [view, setView] = useState<View>("dashboard");
  const [bomLocation,setBomLocation]=useState<{tab:BomTab;productId:string}>({tab:'bom',productId:''});
  const [planningScope, setPlanningScope] = useState<PlanningScope>({product:"",month:""});
  const [planningInjectionSuggestion, setPlanningInjectionSuggestion] = useState(false);
  const [workbenchFocus,setWorkbenchFocus]=useState<{view:string;id:string;token:number;digestDate?:string}>({view:"",id:"",token:0});
  const [workbenchFocusState,setWorkbenchFocusState]=useState<"waiting"|"found"|"missing">("waiting");
  const [warehouseSection, setWarehouseSection] = useState("stock");
  const [warehouseFirstReceipt, setWarehouseFirstReceipt] = useState<WarehouseFirstReceipt | null>(null);
  const [financeSection, setFinanceSection] = useState("ledger");
  const [payrollSection, setPayrollSection] = useState<PayrollTab>("reconciliation");
  const [dailyFormSection, setDailyFormSection] = useState<DailyFormTab>("production");
  const [productionOrderFocusId, setProductionOrderFocusId] = useState("");
  const [injectionSection, setInjectionSection] = useState<InjectionTab>("schedule");
  const [purchaseSection, setPurchaseSection] = useState("requests");
  const [purchaseShortageDraft,setPurchaseShortageDraft]=useState<any[]>([]);
  const [purchaseDraftToken,setPurchaseDraftToken]=useState(0);
  useEffect(()=>{if(view!=="purchase")setPurchaseShortageDraft([]);},[view]);
  const [purchaseFocusId, setPurchaseFocusId] = useState("");
  const [purchaseFocusAttempt, setPurchaseFocusAttempt] = useState(0);
  const [transferFocusId, setTransferFocusId] = useState("");
  const [transferFocusAttempt, setTransferFocusAttempt] = useState(0);
  const [releaseFocusId, setReleaseFocusId] = useState("");
  const [releaseFocusAttempt, setReleaseFocusAttempt] = useState(0);
  const [cleanroomFocusId, setCleanroomFocusId] = useState("");
  const [cleanroomFocusAttempt, setCleanroomFocusAttempt] = useState(0);
  const [moduleRecordFocusId,setModuleRecordFocusId] = useState("");
  const [focusedPurchase, setFocusedPurchase] = useState<{ owner:string;request: PurchaseRequest; history: PurchaseHistory[] } | null>(null);
  const [reportSection, setReportSection] =
    useState<ManagementReportTab>("cleanroom");
  const [managerReport,setManagerReport]=useState(false);
  const [chatSection, setChatSection] = useState<ChatMode>("direct");
  const [leaveFocusSection,setLeaveFocusSection]=useState<'leaves'|'work'>('leaves');
  const [chatNotificationFocus,setChatNotificationFocus]=useState<{id:string;token:number;messageId?:string}>({id:'',token:0});
  const [taskFocus,setTaskFocus]=useState<{taskId:string;reportId?:string;projectId?:string;token:number}>({taskId:'',token:0});
  const [currentUser, setCurrentUser] = useState<FactoryUser | null>(null);
  useEffect(()=>{
    if(currentUser && purchaseSection==="new" && (!isGoodsKeeper(currentUser)||!userCan(currentUser,"purchase","record"))){
      setPurchaseSection("requests");
      if(new URLSearchParams(window.location.search).get("view")==="purchase")replaceAppLocation({},"","/?view=purchase&purchase=requests");
    }
  },[currentUser,purchaseSection]);
  const currentAccountId=currentUser?.id;
  const [chartJob,setChartJob]=useState<{account:string;titles:string[]}|null>(null);
  const organizationalTitle=chartJob&&chartJob.account===currentAccountId?chartJob.titles.join('، '):'';
  useEffect(()=>{
    if(!currentAccountId)return;
    let active=true,serial=0;
    const refresh=async()=>{
      const request=++serial;
      try{
        const response=await fetch('/api/payroll?scope=my-chart-titles',{cache:'no-store'});
        if(!response.ok)return;
        const data=await response.json();
        if(active&&request===serial&&Array.isArray(data.titles))setChartJob({account:currentAccountId,titles:data.titles});
      }catch{/* The account title remains available if the directory is offline. */}
    };
    void refresh();window.addEventListener('bpa-org-chart-updated',refresh);
    return ()=>{active=false;window.removeEventListener('bpa-org-chart-updated',refresh);};
  },[currentAccountId]);
  const [users, setUsers] = useState<FactoryUser[]>([]);
  const [productionExecutors, setProductionExecutors] = useState<FactoryUser[]>(
    [],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [inboxOpen,setInboxOpen]=useState(false);
  const inboxDialog=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!inboxOpen)return;
    const previous=document.activeElement as HTMLElement|null;
    const release=containDialogFocus(inboxDialog.current);
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setInboxOpen(false);};
    document.addEventListener('keydown',escape);
    return()=>{release();document.removeEventListener('keydown',escape);previous?.focus();};
  },[inboxOpen]);
  const [navigationNotice, setNavigationNotice] = useState("");
  const [nativeNotice, setNativeNotice] = useState('');
  const applyNativeUrlView = useRef<(() => void) | null>(null);
  const [hasExportableTable, setHasExportableTable] = useState(false);
  const navigationNoticeTimer = useRef<number | null>(null);
  const { discardUnsavedFormChanges } =
    useUnsavedFormChanges();


  const {
    openDialog: openUnsavedChangesDialog,
    dialogNode: unsavedChangesDialog,
  } = useActionDialog();
  const confirmDiscardUnsavedChanges = useCallback(async () => {
    if (!document.querySelector('.content form[data-bpa-unsaved="true"]')) return true;
    const confirmed = await openUnsavedChangesDialog({
      title: "تغییرات ثبت نشده دارید",
      description:
        "اطلاعات واردشده در فرم ذخیره نشده است. با خروج از این بخش، این تغییرات از دست می‌روند.",
      confirmLabel: "خروج بدون ذخیره",
      cancelLabel: "ماندن در فرم",
      tone: "danger",
    });
    if (!confirmed) return false;
    discardUnsavedFormChanges();
    return true;
  }, [discardUnsavedFormChanges, openUnsavedChangesDialog]);
  const historyConfirm=useRef(confirmDiscardUnsavedChanges);
  historyConfirm.current=confirmDiscardUnsavedChanges;
  const historyPermission=useRef<(target:View)=>boolean>(()=>true);
  historyPermission.current=()=>true;
  const contextDialogBusy=useRef(false);
  useEffect(()=>{
    const confirmContext=(event:Event)=>{
      const detail=(event as CustomEvent).detail;
      if(!detail?.form||typeof detail.complete!=="function")return;
      detail.handled=true;
      if(contextDialogBusy.current){detail.complete(false);return;}
      contextDialogBusy.current=true;
      void (async()=>{try{
        const accepted=await openUnsavedChangesDialog({title:"اطلاعات این فرم هنوز ثبت نشده",description:"با تغییر انتخاب یا مرجع فرم، بخشی از اطلاعات واردشده پاک یا جایگزین می‌شود. برای حفظ آن‌ها در فرم بمانید و ابتدا ثبت یا ذخیرهٔ پیش‌نویس را انجام دهید.",confirmLabel:"تغییر انتخاب بدون ذخیره",cancelLabel:"ماندن در فرم",tone:"danger"});
        detail.complete(Boolean(accepted));
      }catch{detail.complete(false);}finally{contextDialogBusy.current=false;}})();
    };
    window.addEventListener("bpa:confirm-form-context",confirmContext);
    return()=>window.removeEventListener("bpa:confirm-form-context",confirmContext);
  },[openUnsavedChangesDialog]);
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({});
  const [qcTab,setQcTab]=useState('in_process');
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
    if (!currentUser || !/برنامه.?ریزی/.test(currentUser.roleTitle)) return;
    setCollapsedGroups((current) =>
      current["برنامه‌ریزی و تولید"] === false
        ? current
        : { ...current, "برنامه‌ریزی و تولید": false },
    );
  }, [currentUser?.id, currentUser?.roleTitle]);
  useEffect(() => {
    if (!loggedIn || !currentUser) return;
    const group = view === "cleanroom-requests" && currentUser.roleTitle.includes("انبار")
      ? "انبار"
      : navItems.find((item) => item.id === view)?.group;
    if (!group) return;
    const next = Object.fromEntries(
      [...new Set(navItems.map((item) => item.group))].map((title) => [title, title !== group]),
    );
    setCollapsedGroups((current) =>
      Object.keys(current).length === Object.keys(next).length &&
      Object.keys(next).every((title) => current[title] === next[title])
        ? current
        : next,
    );
  }, [loggedIn, currentUser?.id, currentUser?.roleTitle, view, qcTab]);
  useEffect(() => {
    const applyUrlView = () => {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get("view") as View | null;
      setManagerReport(params.get("overview")==="production"||params.get("overview")==="obstacles");
      if(requested==='bom')setBomLocation({tab:params.get('tab')==='tree'?'tree':'bom',productId:params.get('productId')||''});
      setWorkbenchFocus(previous=>({view:requested||"",id:params.get("task")||"",digestDate:requested==='daily-reports'?params.get('dailyReportDate')||undefined:undefined,token:previous.token+1}));
      if(requested==='tasks')setTaskFocus(previous=>({taskId:params.get('taskId')||'',reportId:params.get('reportId')||undefined,token:previous.token+1}));
      if(requested==='chat')setChatNotificationFocus(previous=>({id:params.get('conversationId')||'',messageId:params.get('messageId')||undefined,token:previous.token+1}));
      if(requested==='leave')setLeaveFocusSection(params.get('section')==='work'?'work':'leaves');
      if (planningViews.some(section=>section===requested)) setPlanningScope(planningScopeFromUrl(window.location.search));
      setPlanningInjectionSuggestion(requested==='material-needs' && params.get('planning')==='suggestion');
      setQcTab(qcSection(params.get('qc')));
      setPurchaseSection(["requests","new","history"].includes(params.get("purchase")||"")?params.get("purchase")!:"requests");
      const requestedWarehouseSection = auditSection("warehouse", params.get("section") || undefined);
      setWarehouseSection(requestedWarehouseSection);
      const receiptWarehouses = params.getAll("receiptWarehouse");
      const receiptCatalogItems = params.getAll("receiptCatalog");
      setWarehouseFirstReceipt(requested === "warehouse" && requestedWarehouseSection === "in" && (receiptWarehouses.length || receiptCatalogItems.length)
        ? {
          warehouseId: receiptWarehouses.length === 1 ? receiptWarehouses[0].trim() : "",
          catalogItemId: receiptCatalogItems.length === 1 ? receiptCatalogItems[0].trim() : "",
        }
        : null);
      setFinanceSection(auditSection("finance", params.get("finance") || undefined));
      setPayrollSection(auditSection("payroll", params.get("payroll") || undefined) as PayrollTab);
      setDailyFormSection(auditSection("forms", params.get("form") || undefined) as DailyFormTab);
      setProductionOrderFocusId(requested === "forms" ? params.get("order") || "" : "");
      setInjectionSection(auditSection("injection-plan", params.get("injection") || undefined) as InjectionTab);
      setPurchaseFocusId(requested === "purchase" ? new URLSearchParams(window.location.search).get("request") || "" : "");
      setTransferFocusId(requested === "transfer" ? params.get("transfer") || "" : "");
      setReleaseFocusId(requested === "transfer" ? params.get("release") || "" : "");
      setCleanroomFocusId(requested === "cleanroom-requests" ? params.get("cleanroom") || "" : "");
      setModuleRecordFocusId(requested === "module" ? params.get("moduleRecord") || "" : "");
      setView(requested&&navItems.some(item=>item.id===requested)?requested:"dashboard");
      setMenuOpen(false);setNotificationsOpen(false);
    };
    const dispose=installAppHistory({browser:window,hasChanges:()=>Boolean(document.querySelector('.content form[data-bpa-unsaved="true"]')),confirmLeave:()=>historyConfirm.current(),apply:applyUrlView,canNavigate:(url:string)=>{const target=new URL(url,window.location.origin).searchParams.get("view")||"dashboard";return navItems.some(item=>item.id===target)&&historyPermission.current(target as View);},onDenied:()=>setNavigationNotice("دسترسی لازم برای این مسیر ندارید؛ فرم فعلی حفظ شد.")});
    applyNativeUrlView.current = applyUrlView;
    applyUrlView();
    return () => { applyNativeUrlView.current = null; dispose(); };
  }, []);
  useEffect(() => {
    const accept = (id: unknown) => {
      if (typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) setNativeNotice(id);
    };
    const receive = (event: Event) => accept((event as CustomEvent<{eventId?: unknown}>).detail?.eventId);
    accept(new URLSearchParams(window.location.search).get('nativeNotice'));
    window.addEventListener('bpa:native-notice', receive);
    return () => window.removeEventListener('bpa:native-notice', receive);
  }, []);
  useEffect(() => {
    if (!loggedIn || !currentUser || !nativeNotice) return;
    const controller = new AbortController();
    function clearEntryMarker() {
      const current = new URL(window.location.href);
      if (current.searchParams.get('nativeNotice') !== nativeNotice) return;
      current.searchParams.delete('nativeNotice');
      replaceAppLocation({}, '', current.pathname + current.search + current.hash);
    }
    async function resolve() {
      let keepForLogin = false;
      try {
        const response = await fetch('/api/native-push/destination?' + new URLSearchParams({ eventId: nativeNotice }),
          { cache: 'no-store', signal: controller.signal });
        if (response.status === 401) { keepForLogin = true; return; }
        if (!response.ok) {
          if (!controller.signal.aborted) {
            setNavigationNotice('این اعلان دیگر در دسترس نیست.');
            if (response.status === 404 || response.status === 403) {
              acknowledgeNativeNotice(nativeNotice);
              clearEntryMarker();
            }
          }
          return;
        }
        const { target } = await response.json();
        const destination = nativeNoticeDestination(target, window.location.origin);
        if (!destination || !historyPermission.current(destination.view)) {
          if (!controller.signal.aborted) {
            setNavigationNotice('این اعلان دیگر در دسترس نیست.');
            acknowledgeNativeNotice(nativeNotice);
            clearEntryMarker();
          }
          return;
        }        const dirty = Boolean(document.querySelector('.content form[data-bpa-unsaved="true"]'));
        const accepted = !dirty || await historyConfirm.current();
        if (controller.signal.aborted) return;
        clearEntryMarker();
        if (!accepted) { acknowledgeNativeNotice(nativeNotice); return; }
        if (pushAppLocation({}, '', destination.path)) {
          applyNativeUrlView.current?.();
          acknowledgeNativeNotice(nativeNotice);
        }
      } catch {
        if (!controller.signal.aborted) setNavigationNotice('باز کردن اعلان انجام نشد. دوباره تلاش کنید.');
      } finally {
        if (!keepForLogin && !controller.signal.aborted) setNativeNotice(value => value === nativeNotice ? '' : value);
      }
    }
    void resolve();
    return () => controller.abort();
  }, [loggedIn, currentUser?.id, nativeNotice]);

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
  const [recordsLoadingMore, setRecordsLoadingMore] = useState(false);
  const [recordsHasMore, setRecordsHasMore] = useState(false);
  const recordsCursorRef = useRef<string | null>(null);
  const [recordsLoadError, setRecordsLoadError] = useState("");
  const [plans, setPlans] = useState<ProductionPlanRecord[]>([]);
  const [productionOrders, setProductionOrders] = useState<ProductionOrder[]>(
    [],
  );
  const [cleanroomCanDeliver,setCleanroomCanDeliver] = useState(false);
  const [cleanroomRequests, setCleanroomRequests] = useState<
    CleanroomMaterialRequest[]
  >([]);
  const [cleanroomRequestHistory, setCleanroomRequestHistory] = useState<
    CleanroomRequestHistory[]
  >([]);
  const [cleanroomLoading, setCleanroomLoading] = useState(true);
  const [cleanroomLoadError, setCleanroomLoadError] = useState("");
  const [cleanroomLoadedAt, setCleanroomLoadedAt] = useState("");
  const cleanroomRefreshGeneration = useRef(0);
  const [cleanroomStock, setCleanroomStock] = useState<CleanroomStockItem[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansLoadError, setPlansLoadError] = useState("");
  const [workflowRecords, setWorkflowRecords] = useState<WorkflowRecord[]>([]);
  const [workflowRecordsLoading, setWorkflowRecordsLoading] = useState(true);
  const [workflowRecordsError, setWorkflowRecordsError] = useState("");
  const workflowRefreshGeneration = useRef(0);
  const [workflowPersonnel, setWorkflowPersonnel] = useState<ProductionPersonnel[]>([]);
  const [workflowCriteriaTemplates, setWorkflowCriteriaTemplates] = useState<
    ProductionCriteriaTemplate[]
  >([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseLoadError, setWarehouseLoadError] = useState("");
  const [warehouseLoading, setWarehouseLoading] = useState(true);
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
  const [purchaseDestinations, setPurchaseDestinations] = useState<Warehouse[]>([]);
  const [, setPurchaseHistory] = useState<PurchaseHistory[]>([]);
  const [purchaseLoading, setPurchaseLoading] = useState(true);
  const [purchaseLoadError, setPurchaseLoadError] = useState("");
  const [transferPermissions, setTransferPermissions] = useState<TransferPermissions>({ recordWarehouseIds: [], approveWarehouseIds: [], canQc: false });
  const [warehouseTransfers, setWarehouseTransfers] = useState<
    WarehouseTransfer[]
  >([]);
  const [transferLoading, setTransferLoading] = useState(true);
  const [transferLoadError, setTransferLoadError] = useState("");
  const transferRefreshGeneration = useRef(0);
  const [qualityReleases, setQualityReleases] = useState<QualityRelease[]>([]);
  const [releaseLoading, setReleaseLoading] = useState(true);
  const [releaseLoadError, setReleaseLoadError] = useState("");
  const releaseRefreshGeneration = useRef(0);
  const [packagingPendingReceipts,setPackagingPendingReceipts]=useState<PackagingPendingReceipt[]>([]);
  const [packagingStockItems,setPackagingStockItems]=useState<PackagingStockItem[]>([]);
  const [packagingSources, setPackagingSources] = useState<PackagingSource[]>(
    [],
  );
  const [packagingRecorderId, setPackagingRecorderId] = useState<string | null>(null);
  const [packagingBatches, setPackagingBatches] = useState<PackagingBatch[]>(
    [],
  );
  const [packagingAuthenticityBatches, setPackagingAuthenticityBatches] = useState<PackagingBatch[]>([]);
  const [sterileUntraceableCount,setSterileUntraceableCount]=useState(0);
  const [sterileDispatchItems, setSterileDispatchItems] = useState<
    InventoryItem[]
  >([]);
  const [sterileDispatches, setSterileDispatches] = useState<SterileDispatch[]>(
    [],
  );
  const [sterileLoading, setSterileLoading] = useState(true);
  const [sterileError, setSterileError] = useState("");
  const sterileRequest = useRef(0);
  const sterileDeniedAccount = useRef("");
  const [canCreateSterileDispatch, setCanCreateSterileDispatch] =
    useState(false);
  const [userNotifications, setUserNotifications] = useState<
    UserNotification[]
  >([]);
  const [newNotification,setNewNotification]=useState<UserNotification|null>(null);
  const notificationSeen=useRef<Set<string>|null>(null);
  const notificationUser=useRef('');
  notificationUser.current=currentUser?.id||'';
  useEffect(()=>{clearWorkbenchCache();++notificationGeneration.current;notificationSeen.current=null;setUserNotifications([]);setNewNotification(null);setInboxOpen(false);},[currentUser?.id]);
  useEffect(()=>{if(!newNotification)return;const timer=window.setTimeout(()=>setNewNotification(null),8000);return()=>window.clearTimeout(timer);},[newNotification]);
  const [injectionWeeklyPlans, setInjectionWeeklyPlans] = useState<
    InjectionWeeklyPlan[]
  >([]);
  const [injectionPlansLoading, setInjectionPlansLoading] = useState(false);
  const [injectionPlansError, setInjectionPlansError] = useState("");
  const [injectionPlansRestricted, setInjectionPlansRestricted] = useState(false);
  const injectionRefreshGeneration = useRef(0);
  useEffect(() => {
    ++injectionRefreshGeneration.current;
    setInjectionWeeklyPlans([]);
    setInjectionPlansError("");
    setInjectionPlansRestricted(false);
    setInjectionPlansLoading(false);
  }, [currentUser?.id]);
  const [warehousePermissions, setWarehousePermissions] =
    useState<WarehousePermissions>({ canManage: false, canMove: false });
  const [warehouseAccesses, setWarehouseAccesses] = useState<WarehouseAccess[]>(
    [],
  );
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);
  const [bomRevisions, setBomRevisions] = useState<BomRevision[]>([]);
  const [bomLines, setBomLines] = useState<BomLine[]>([]);
  const [ordersLoading,setOrdersLoading]=useState(true),[ordersLoadError,setOrdersLoadError]=useState("");
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogLoadError, setCatalogLoadError] = useState("");
  const [displayClock]=useState(()=>createDisplayClock());
  const displayClockOwner=useRef(currentUser?.id||'');
  if(displayClockOwner.current!==(currentUser?.id||'')){
    displayClockOwner.current=currentUser?.id||'';
    displayClock.reset();
  }
  const [clockReading,setClockReading]=useState(()=>displayClock.read());
  const [clock, setClock] = useState(() => new Date(clockReading.epochMs));
  const today = useMemo(() => {
    const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
      timeZone: "Asia/Tehran",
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
        hourCycle: "h23",
        timeZone: "Asia/Tehran",
      }).format(clock),
    [clock],
  );

  const [sessionExpired,setSessionExpired]=useState(false);
  useEffect(()=>{
    if(!loggedIn||!currentUser)return;
    return watchSessionActivity({userId:currentUser.id,fetcher:deadlineFetch(fetch,20000),onExpired:()=>{
      setSessionExpired(true);setLoggedIn(false);setCurrentUser(null);
    }});
  },[loggedIn,currentUser?.id]);
  useEffect(() => {
    // Register before notification visibility listeners so their ordinary GET uses the new epoch.
    const unbind=bindDisplayClockLifecycle(displayClock,{window,document});
    const tick=()=>{const reading=displayClock.read();setClockReading(reading);setClock(new Date(reading.epochMs));};
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {window.clearInterval(timer);unbind();displayClock.reset();};
  }, [displayClock]);

  useEffect(() => {
    let active = true;
    setSessionError("");
    void (async () => {
      try {
        const sessionUser = await loadInitialSession(observeDisplayFetch(fetch,displayClock,{origin:window.location.origin,allowPath:path=>path==='/api/auth/me',allowUnauthorized:true})) as FactoryUser | null;
        if (!active) return;
        if (sessionUser) {
          const sessionData = {user: sessionUser};
          if (sessionData.user) {
            setCurrentUser(sessionData.user);
            const params = new URLSearchParams(window.location.search);
            const requestedView = params.get("view") as View | null;
            setPurchaseFocusId(requestedView === "purchase" ? new URLSearchParams(window.location.search).get("request") || "" : "");
            setTransferFocusId(requestedView === "transfer" ? new URLSearchParams(window.location.search).get("transfer") || "" : "");
            setReleaseFocusId(requestedView === "transfer" ? new URLSearchParams(window.location.search).get("release") || "" : "");
            setCleanroomFocusId(requestedView === "cleanroom-requests" ? new URLSearchParams(window.location.search).get("cleanroom") || "" : "");
            setModuleRecordFocusId(requestedView === "module" ? params.get("moduleRecord") || "" : "");
            setView(
              requestedView &&
                    navItems.some((item) => item.id === requestedView)
                  ? requestedView
                  : "dashboard",
            );
            setLoggedIn(true);
          }
        }
      } catch (error) {
        if (active) setSessionError(error instanceof Error ? error.message : "ارتباط بررسی ورود برقرار نشد. دوباره تلاش کنید.");
      } finally {
        if (active) setSessionResolved(true);
      }
    })();
    return () => { active = false; };
  }, [sessionAttempt]);

  const refreshUsers = useCallback(async () => {
    const response = await fetch("/api/admin/users", { cache: "no-store" });
    const data = (await response.json()) as { users?: FactoryUser[] };
    if (response.ok) setUsers(data.users ?? []);
  }, []);

  const refreshRecords = useCallback(async (background = false, options: {append?: boolean; complete?: boolean} = {}) => {
    const append=Boolean(options.append), complete=Boolean(options.complete);
    if(append && !recordsCursorRef.current && !complete)return;
    if(!background && !append)setRecordsLoading(true);
    if(append)setRecordsLoadingMore(true);
    if(!append)setRecordsLoadError("");
    try {
      if(complete){
        const allRecords: ModuleRecord[] = [];
        let cursor: string | null = null;
        const seenCursors = new Set<string>();
        do {
          const response = await fetch(`/api/module-records?performance=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store" });
          const data = await response.json() as { records?: ModuleRecord[]; nextCursor?: string | null; error?: string };
          if (!response.ok) throw new Error(data.error || "دریافت آمار ماژول انجام نشد.");
          allRecords.push(...(data.records || []));
          cursor = data.nextCursor || null;
          if (cursor && seenCursors.has(cursor)) throw new Error("بارگذاری تمام سوابق کامل نشد؛ دوباره تلاش کنید.");
          if (cursor) seenCursors.add(cursor);
        } while (cursor);
        recordsCursorRef.current=null;
        setRecordsHasMore(false);
        setRecords(allRecords);
        return;
      }
      const cursor=append?recordsCursorRef.current:null;
      const response = await fetch(`/api/module-records${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store" });
      const data = await response.json() as { records?: ModuleRecord[]; nextCursor?: string | null; error?: string };
      if (!response.ok) throw new Error(data.error || "دریافت آمار ماژول انجام نشد.");
      const page=data.records || [];
      recordsCursorRef.current=data.nextCursor || null;
      setRecordsHasMore(Boolean(data.nextCursor));
      setRecords(previous=>append?mergeOperationalRows(previous,page):page);
    } catch (error) { setRecordsLoadError(error instanceof Error ? error.message : "دریافت آمار ماژول انجام نشد."); } finally {
      if(!background && !append)setRecordsLoading(false);
      if(append)setRecordsLoadingMore(false);
    }
  }, []);

  const refreshPlans = useCallback(async (background = false) => {
    if (currentUser && (!canReadMonthlyPlan(currentUser) || !roleAllowsView(currentUser.roleTitle, "plan"))) { setPlans([]); setPlansLoadError(""); if(!background)setPlansLoading(false); return; }
    if(!background)setPlansLoading(true);
    setPlansLoadError("");
    try {
      const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")("/api/production-plans", {
        cache: "no-store",
      });
      const data = await readApiJson<{
        plans?: ProductionPlanRecord[];
        error?: string;
      }>(response, "دریافت برنامه‌های تولید انجام نشد");
      if (!response.ok) throw new Error(data.error || "دریافت برنامه‌های تولید انجام نشد.");
      if(background && !canBackgroundRefresh(document))return;
      setPlans(data.plans ?? []);
    } catch (error) {
      setPlansLoadError(
        error instanceof Error ? error.message : "دریافت برنامه‌های تولید انجام نشد.",
      );
    } finally {
      if(!background)setPlansLoading(false);
    }
  }, [currentUser]);

  const refreshProductionOrders = useCallback(async (background = false) => {
    if(!background)setOrdersLoading(true);setOrdersLoadError("");
    try {
    const orderParams=new URLSearchParams(window.location.search);
    const focusOrderId=orderParams.get("view")==="work-orders"?orderParams.get("task"):orderParams.get("view")==="forms"&&(orderParams.get("form")||"production")==="production"?orderParams.get("order"):null;
    const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")(`/api/production-orders${focusOrderId?"?focus="+encodeURIComponent(focusOrderId):""}`, {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      orders?: ProductionOrder[];
      executors?: FactoryUser[]; error?: string;
    };
    if(!response.ok)throw Error(data.error||"دریافت ابلاغ‌های تولید انجام نشد.");
    if (response.ok) {
      if(background && !canBackgroundRefresh(document))return;
      setProductionOrders(data.orders ?? []);
      setProductionExecutors(data.executors ?? []);
    }
    }catch(error){setOrdersLoadError(readableError(error));}finally{if(!background)setOrdersLoading(false);}
  }, []);

  const refreshCleanroomRequests = useCallback(async (background = false) => {
    const generation = ++cleanroomRefreshGeneration.current;
    if(!background)setCleanroomLoading(true);
    setCleanroomLoadError("");
    try {
      const allRequests: CleanroomMaterialRequest[] = [];
      const allHistory: CleanroomRequestHistory[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      let historyCursor: string | null = null;
      let stock: CleanroomStockItem[] = [];
      let canDeliver = false;
      do {
        const params = new URLSearchParams({pageSize:"100"});
        if (cursor) params.set("cursor",cursor);
        const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")(`/api/cleanroom-material-requests?${params}`, {cache:"no-store"});
        const data = await response.json() as {requests?:CleanroomMaterialRequest[];history?:CleanroomRequestHistory[];stock?:CleanroomStockItem[];canDeliver?:boolean;nextCursor?:string|null;historyNextCursor?:string|null;error?:string};
        if (!response.ok) throw new Error(data.error || "دریافت درخواست‌های کلین‌روم انجام نشد.");
        canDeliver = data.canDeliver === true;
        allRequests.push(...(data.requests || []));
        if (!allHistory.length && !cursor) {allHistory.push(...(data.history || []));historyCursor=data.historyNextCursor || null;stock=data.stock || [];}
        cursor = data.nextCursor || null;
        if (cursor && seen.has(`request:${cursor}`)) throw new Error("بارگیری درخواست‌ها کامل نشد؛ دوباره تلاش کنید.");
        if (cursor) seen.add(`request:${cursor}`);
      } while (cursor);
      while (historyCursor) {
        const params = new URLSearchParams({pageType:"history",pageSize:"100",cursor:historyCursor});
        const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")(`/api/cleanroom-material-requests?${params}`, {cache:"no-store"});
        const data = await response.json() as {history?:CleanroomRequestHistory[];historyNextCursor?:string|null;error?:string};
        if (!response.ok) throw new Error(data.error || "دریافت تاریخچهٔ کلین‌روم انجام نشد.");
        allHistory.push(...(data.history || []));
        historyCursor = data.historyNextCursor || null;
        if (historyCursor && seen.has(`history:${historyCursor}`)) throw new Error("بارگیری تاریخچه کامل نشد؛ دوباره تلاش کنید.");
        if (historyCursor) seen.add(`history:${historyCursor}`);
      }
      if(background && !canBackgroundRefresh(document))return;
      if (generation === cleanroomRefreshGeneration.current) {
        setCleanroomCanDeliver(canDeliver);setCleanroomRequests(allRequests);setCleanroomRequestHistory(allHistory);setCleanroomStock(stock);
        setCleanroomLoadedAt(formatReportInstant(new Date(displayClock.read().epochMs)));setCleanroomLoadError("");
      }
    } catch (error) { if (generation === cleanroomRefreshGeneration.current) setCleanroomLoadError(error instanceof Error ? error.message : "ارتباط با سرور برقرار نشد؛ فهرست ممکن است قدیمی باشد."); }
    finally { if (generation === cleanroomRefreshGeneration.current) if(!background)setCleanroomLoading(false); }
  }, [displayClock]);

  const refreshWorkflowRecords = useCallback(async (background = false) => {
    const generation = ++workflowRefreshGeneration.current;
    if(!background)setWorkflowRecordsLoading(true);
    setWorkflowRecordsError("");
    try {
      const allRecords: WorkflowRecord[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      let personnel: ProductionPersonnel[] = [];
      let criteriaTemplates: ProductionCriteriaTemplate[] = [];
      do {
        const params = new URLSearchParams({ pageSize: "100" });
        if (cursor) params.set("cursor", cursor);
        const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")(`/api/workflow-records?${params}`, { cache: "no-store" });
        const data = await response.json() as { records?: WorkflowRecord[]; personnel?: ProductionPersonnel[];
          criteriaTemplates?: ProductionCriteriaTemplate[]; nextCursor?: string | null; error?: string };
        if (!response.ok) throw new Error(data.error || "دریافت سوابق فرم‌های روزانه انجام نشد.");
        allRecords.push(...(data.records || []));
        if (!cursor) { personnel = data.personnel || []; criteriaTemplates = data.criteriaTemplates || []; }
        cursor = data.nextCursor || null;
        if (cursor && seen.has(cursor)) throw new Error("بارگذاری سوابق فرم‌های روزانه کامل نشد؛ دوباره تلاش کنید.");
        if (cursor) seen.add(cursor);
      } while (cursor);
      if(background && !canBackgroundRefresh(document))return;
      if (generation === workflowRefreshGeneration.current) {
        setWorkflowRecords(allRecords);
        setWorkflowPersonnel(personnel);
        setWorkflowCriteriaTemplates(criteriaTemplates);
      }
    } catch (error) {
      if (generation === workflowRefreshGeneration.current) setWorkflowRecordsError(error instanceof Error ? error.message : "دریافت سوابق فرم‌های روزانه انجام نشد.");
    } finally {
      if (generation === workflowRefreshGeneration.current) if(!background)setWorkflowRecordsLoading(false);
    }
  }, []);

  const refreshWarehouses = useCallback(async (background = false) => {
    if(!background)setWarehouseLoading(true);
    setWarehouseLoadError("");
    try {
    const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")("/api/warehouses", { cache: "no-store" });
    const data = (await response.json()) as {
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
      permissions?: WarehousePermissions;
      error?: string;
    };
    if (!response.ok) throw new Error(data.error || "دریافت اطلاعات انبار انجام نشد.");
    if(background && !canBackgroundRefresh(document))return;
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
    } catch (error) { setWarehouseLoadError(error instanceof Error ? error.message : "ارتباط با انبار برقرار نشد."); }
    finally { if(!background)setWarehouseLoading(false); }
  }, []);

  const refreshCatalog = useCallback(async (background = false) => {
    if(!background)setCatalogLoading(true);
    setCatalogLoadError("");
    try {
      const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")("/api/catalog", { cache: "no-store" });
      const data = (await response.json()) as {
        products?: CatalogProduct[];
        revisions?: BomRevision[];
        lines?: BomLine[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "دریافت کاتالوگ و BOM انجام نشد.");
      if(background && !canBackgroundRefresh(document))return;
      setCatalogProducts(data.products ?? []);
      setBomRevisions(data.revisions ?? []);
      setBomLines(data.lines ?? []);
    } catch (error) {
      setCatalogLoadError(
        error instanceof Error ? error.message : "دریافت کاتالوگ و BOM انجام نشد.",
      );
    } finally {
      if(!background)setCatalogLoading(false);
    }
  }, []);

  const [purchaseListOwner,setPurchaseListOwner]=useState("");
  const [purchaseListRequests,setPurchaseListRequests]=useState<PurchaseRequest[]>([]);
  const [purchaseListHistory,setPurchaseListHistory]=useState<PurchaseHistory[]>([]);
  const [purchaseListPage,setPurchaseListPage]=useState(1);
  const [purchaseListHasMore,setPurchaseListHasMore]=useState(false);
  const purchaseReadRequest=useRef<AbortController|null>(null);
  const purchaseRefreshGeneration=useRef(0);
  useEffect(()=>()=>{purchaseRefreshGeneration.current++;purchaseReadRequest.current?.abort();},[view,purchaseSection,currentUser?.id]);
  const refreshPurchaseRequests = useCallback(async (background = false,page = 1,complete = false) => {
    const generation=++purchaseRefreshGeneration.current;
    purchaseReadRequest.current?.abort();const controller=new AbortController();purchaseReadRequest.current=controller;
    if(!background)setPurchaseLoading(true);
    setPurchaseLoadError("");
    try {
    const listQuery=new URLSearchParams({detailPage: "1",pageSize:"100",page:String(page),section:purchaseSection});
    const response = complete&&view === "purchase"
      ? await fetchCompleteOperationalSnapshot((url:string,init:RequestInit)=>fetch(url,{...init,signal:controller.signal}),`/api/purchase-requests?${listQuery}`,["requests","history"])
      : await fetch(view === "purchase"?`/api/purchase-requests?${listQuery}`:"/api/purchase-requests", {cache:"no-store",signal:controller.signal});
    const data = (await response.json()) as {
      pagination?:{page:number;hasMore:boolean};
      requests?: PurchaseRequest[];
      history?: PurchaseHistory[];
      destinations?: Warehouse[];
      error?: string;
    };
    if (!response.ok) throw new Error(data.error || "دریافت درخواست‌های خرید انجام نشد.");
      if(background && !canBackgroundRefresh(document))return;
      if(generation!==purchaseRefreshGeneration.current)return;
      if(view === "purchase"){
        setPurchaseListOwner(currentUser?.id||"");
        setPurchaseListRequests(previous=>page>1?mergeOperationalRows(previous,data.requests??[]):data.requests??[]);
        setPurchaseListHistory(previous=>page>1?mergeOperationalRows(previous,data.history??[]):data.history??[]);
        setPurchaseListPage(page);setPurchaseListHasMore(Boolean(data.pagination?.hasMore));
      }else{
        setPurchaseRequests(data.requests ?? []);
        setPurchaseHistory(data.history ?? []);
      }
      setPurchaseDestinations(data.destinations ?? []);
    } catch (error) {
      if(generation===purchaseRefreshGeneration.current)setPurchaseLoadError(error instanceof Error ? error.message : "دریافت درخواست‌های خرید انجام نشد.");
    } finally {
      if(!background&&generation===purchaseRefreshGeneration.current)setPurchaseLoading(false);
    }
  }, [view,purchaseSection,currentUser?.id]);

  useEffect(() => {
    if (!loggedIn || view !== "purchase" || !purchaseFocusId) return;
    const controller = new AbortController();
    setFocusedPurchase(null);
    void (async () => {
      try {
        const response = await fetch(`/api/purchase-requests?requestId=${encodeURIComponent(purchaseFocusId)}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json() as { requests?: PurchaseRequest[]; history?: PurchaseHistory[]; error?: string };
        if (!response.ok) throw new Error(data.error || "دریافت درخواست مرتبط انجام نشد.");
        if (controller.signal.aborted) return;
        const request = data.requests?.[0];
        if (!request) throw new Error("درخواست مرتبط در دسترسی شما پیدا نشد.");
        setFocusedPurchase({ owner:currentUser?.id||"",request, history: data.history ?? [] });
        setPurchaseSection(isPurchaseTerminal(request.status) ? "history" : "requests");
        setNavigationNotice("");
      } catch (error) {
        if (!controller.signal.aborted) setNavigationNotice(error instanceof Error ? error.message : "دریافت درخواست مرتبط انجام نشد.");
      }
    })();
    return () => controller.abort();
  }, [loggedIn, view, purchaseFocusId, purchaseFocusAttempt,currentUser?.id]);

  const refreshWarehouseTransfers = useCallback(async (background = false) => {
    const generation = ++transferRefreshGeneration.current;
    if(!background)setTransferLoading(true);
    setTransferLoadError("");
    try {
      const allTransfers: WarehouseTransfer[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      let permissions: TransferPermissions = {recordWarehouseIds:[],approveWarehouseIds:[],canQc:false};
      do {
        const params = new URLSearchParams({pageSize:"100"});
        if (cursor) params.set("cursor",cursor);
        const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")(`/api/warehouse-transfers?${params}`, {cache:"no-store"});
        const data = await response.json() as {transfers?:WarehouseTransfer[];permissions?:TransferPermissions;nextCursor?:string|null;error?:string};
        if (!response.ok) throw new Error(data.error || "دریافت حواله‌های انتقال انجام نشد.");
        allTransfers.push(...(data.transfers || []));
        if (!cursor) permissions = data.permissions || permissions;
        cursor = data.nextCursor || null;
        if (cursor && seen.has(cursor)) throw new Error("بارگذاری حواله‌ها کامل نشد؛ دوباره تلاش کنید.");
        if (cursor) seen.add(cursor);
      } while (cursor);
      if(background && !canBackgroundRefresh(document))return;
      if (generation === transferRefreshGeneration.current) {
        setWarehouseTransfers(allTransfers);
        setTransferPermissions(permissions);
      }
    } catch (error) {
      if (generation === transferRefreshGeneration.current) setTransferLoadError(error instanceof Error ? error.message : "دریافت حواله‌های انتقال انجام نشد.");
    } finally {
      if (generation === transferRefreshGeneration.current) if(!background)setTransferLoading(false);
    }
  }, []);

  const refreshQualityReleases = useCallback(async (background = false) => {
    const generation = ++releaseRefreshGeneration.current;
    if(!background)setReleaseLoading(true);setReleaseLoadError("");
    try {
      const all: QualityRelease[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        const params = new URLSearchParams({pageSize:"100"});
        if (cursor) params.set("cursor",cursor);
        const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")(`/api/quality-releases?${params}`, {cache:"no-store"});
        const data = await response.json() as {releases?:QualityRelease[];nextCursor?:string|null;qcGracePolicy?:QualityRelease["qcGracePolicy"];error?:string};
        if (!response.ok) throw new Error(data.error || "دریافت بچ‌های خروجی انجام نشد.");
        all.push(...(data.releases || []).map(row=>({...row,qcGracePolicy:data.qcGracePolicy})));cursor=data.nextCursor || null;
        if (cursor && seen.has(cursor)) throw new Error("بارگیری بچ‌ها کامل نشد؛ دوباره تلاش کنید.");
        if (cursor) seen.add(cursor);
      } while (cursor);
      if(background && !canBackgroundRefresh(document))return;
      if (generation===releaseRefreshGeneration.current) setQualityReleases(all);
    } catch (error) { if (generation===releaseRefreshGeneration.current) setReleaseLoadError(error instanceof Error?error.message:"دریافت بچ‌های خروجی انجام نشد."); }
    finally { if (generation===releaseRefreshGeneration.current) if(!background)setReleaseLoading(false); }
  }, []);

  const refreshPackaging = useCallback(async (background = false) => {
    const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")("/api/packaging-batches", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      sources?: PackagingSource[];
      pendingReceipts?:PackagingPendingReceipt[];
      canRecord?:boolean;
      packagingItems?: PackagingStockItem[];
      batches?: PackagingBatch[];
      authenticityBatches?: PackagingBatch[];
    };
    if(background && !canBackgroundRefresh(document))return;
      if (response.ok) {
      setPackagingPendingReceipts(data.pendingReceipts ?? []);
      setPackagingRecorderId(data.canRecord === true ? currentUser?.id ?? null : null);
      setPackagingStockItems(data.packagingItems ?? []);
      setPackagingSources(data.sources ?? []);
      setPackagingBatches(data.batches ?? []);
      setPackagingAuthenticityBatches(data.authenticityBatches ?? data.batches ?? []);
    } else {
      setPackagingRecorderId(null);
    }
  }, [currentUser?.id]);

  const refreshSterileDispatches = useCallback(async (force = false, background = false) => {
    if(!currentUser || (!force && sterileDeniedAccount.current === currentUser.id))return;
    const request = ++sterileRequest.current;
    if(!background)setSterileLoading(true);setSterileError("");
    try {
      const response = await deadlineFetch(fetch,20000,"دریافت اطلاعات بیش از حد طول کشید؛ اطلاعات قبلی حفظ شد. دوباره تلاش کنید.")("/api/sterile-dispatches", {cache: "no-store"});
      const data = await response.json() as {untraceableCount?:number;items?: InventoryItem[];dispatches?: SterileDispatch[];permissions?: {canCreate?: boolean};error?: string};
      if(request !== sterileRequest.current || (background && !canBackgroundRefresh(document)))return;
      if(response.status === 403){sterileDeniedAccount.current = currentUser.id;setCanCreateSterileDispatch(false);}
      if(!response.ok)throw new Error(data.error || (response.status === 403 ? "مجوز مشاهدهٔ خروج استریل برای این حساب فعال نیست." : "دریافت حواله‌های خروج استریل انجام نشد."));
      setSterileUntraceableCount(data.untraceableCount||0);setSterileDispatchItems(data.items ?? []);setSterileDispatches(data.dispatches ?? []);
      setCanCreateSterileDispatch(Boolean(data.permissions?.canCreate));
    } catch(error) {
      if(request === sterileRequest.current){setSterileError(readableError(error));}
    } finally {if(request === sterileRequest.current)if(!background)setSterileLoading(false);}
  }, [currentUser?.id]);

  const notificationGeneration=useRef(0);
  const notificationMutation=useRef(false);
  const refreshNotifications = useCallback(async () => {
    const owner=notificationUser.current;if(!owner||notificationMutation.current)return;
    const generation=++notificationGeneration.current;
    let clockSample:DisplayClockSample|null=null;
    try {
    const notificationFetch=observeDisplayFetch(fetch,displayClock,{origin:window.location.origin,allowPath:path=>path==='/api/notifications',onSample:sample=>{clockSample=sample;}});
    const response = await notificationFetch(soundEnabled(owner)?"/api/notifications?sound=1":"/api/notifications", { cache: "no-store" });
    const data = (await response.json()) as {
      notifications?: UserNotification[];
      sound?: {serverTime:number;events:{id:string;at:number}[]}|null;
    };
    if (response.ok&&notificationUser.current===owner&&generation===notificationGeneration.current&&!notificationMutation.current&&Array.isArray(data.notifications)) {
      if(data.sound)void observePersonalSound(owner,data.sound,()=>notificationUser.current===owner);
      else if(data.sound===null)resetSound(owner);
      const notices=data.notifications??[];
      const incoming=notificationSeen.current?notices.find(notice=>!notice.isRead&&!notificationSeen.current!.has(notice.id)):null;
      if(incoming)setNewNotification(incoming);
      notificationSeen.current=new Set(notices.map(notice=>notice.id));
      setUserNotifications(notices);
      if(generation===notificationGeneration.current&&document.visibilityState==='visible'&&clockSample)displayClock.observe(clockSample);
    }
    }catch{if(notificationUser.current===owner)resetSound(owner);/* Keep the last successful inbox while offline. */}
  }, [displayClock]);
  useEffect(()=>{
    const owner=notificationUser.current;
    if(!loggedIn||!owner)return;
    return installNotificationPolling(owner,refreshNotifications);
  },[loggedIn,currentUser?.id,refreshNotifications]);

  const refreshInjectionWeeklyPlans = useCallback(async () => {
    const generation = ++injectionRefreshGeneration.current;
    setInjectionPlansLoading(true);
    setInjectionPlansError("");
    try {
      const allPlans: InjectionWeeklyPlan[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        const params = new URLSearchParams({pageSize:"100"});
        if (cursor) params.set("cursor",cursor);
        const response = await deadlineFetch(fetch,20000,"دریافت برنامه‌های تزریق در ۲۰ ثانیه کامل نشد؛ دوباره تلاش کنید.")(`/api/injection-weekly-plans?${params}`, {cache:"no-store"});
        const data = await response.json() as {plans?:InjectionWeeklyPlan[];nextCursor?:string|null;error?:string};
        if (response.status === 403 && generation === injectionRefreshGeneration.current) {
          setInjectionWeeklyPlans([]);
          setInjectionPlansRestricted(true);
        }
        if (!response.ok) throw new Error(data.error || "دریافت برنامه‌های تزریق انجام نشد.");
        allPlans.push(...(data.plans || []));
        cursor = data.nextCursor || null;
        if (cursor && seen.has(cursor)) throw new Error("بارگذاری برنامه‌های تزریق کامل نشد؛ دوباره تلاش کنید.");
        if (cursor) seen.add(cursor);
      } while (cursor);
      if (generation === injectionRefreshGeneration.current) {setInjectionWeeklyPlans(allPlans);setInjectionPlansRestricted(false);}
    } catch (error) {
      if (generation === injectionRefreshGeneration.current) setInjectionPlansError(error instanceof Error ? error.message : "دریافت برنامه‌های تزریق انجام نشد.");
    } finally {
      if (generation === injectionRefreshGeneration.current) setInjectionPlansLoading(false);
    }
  }, []);

  const retryPlanning = () => {void refreshPlans();void refreshWarehouses();void refreshCatalog();void refreshProductionOrders();void refreshWorkflowRecords();void refreshInjectionWeeklyPlans();};
  const isManualPlanningView = ["plan", "ppc", "work-orders", "production-dossier"].includes(view);
  const planningLoading = plansLoading || warehouseLoading || catalogLoading || ordersLoading || workflowRecordsLoading || injectionPlansLoading;
  // Identity is checked during render, before effects can clear old state. A new
  // session object (including a same-id permission change) owns a new snapshot.
  const alertOwnerRef=useRef<{user:typeof currentUser;view:View;key:number}|null>(null);
  if(!alertOwnerRef.current || alertOwnerRef.current.user!==currentUser || alertOwnerRef.current.view!==view)
    alertOwnerRef.current={user:currentUser,view,key:(alertOwnerRef.current?.key||0)+1};
  const alertOwner=alertOwnerRef.current;
  type AlertData={items:InventoryItem[];products:CatalogProduct[];revisions:BomRevision[];lines:BomLine[];purchases:PurchaseRequest[];orders:ProductionOrder[];releases:QualityRelease[]};
  const [alertState,setAlertState]=useState<{owner:typeof alertOwner;data:AlertData|null;loading:boolean;error:string}>({owner:alertOwner,data:null,loading:true,error:""});
  const ownsAlertState=alertState.owner===alertOwner;
  const alertData=ownsAlertState?alertState.data:null,alertLoading=ownsAlertState?alertState.loading:true,alertError=ownsAlertState?alertState.error:"";
  const alertGeneration=useRef(0),alertController=useRef<AbortController|null>(null);
  const refreshAlerts=useCallback(async()=>{
    const generation=++alertGeneration.current;alertController.current?.abort();const controller=new AbortController();alertController.current=controller;
    const current=()=>generation===alertGeneration.current&&alertOwnerRef.current===alertOwner;
    setAlertState(previous=>({owner:alertOwner,data:previous.owner===alertOwner?previous.data:null,loading:true,error:""}));
    try{const data=await loadAlertSources(deadlineFetch(fetch,20000,"دریافت منابع هشدار بیش از حد طول کشید."),controller.signal);if(current())setAlertState({owner:alertOwner,data,loading:false,error:""});}
    catch(error){if(current())setAlertState(previous=>({owner:alertOwner,data:previous.owner===alertOwner?previous.data:null,loading:false,error:readableError(error)}));}
  },[alertOwner]);
  useEffect(()=>()=>{++alertGeneration.current;alertController.current?.abort();},[alertOwner]);
  const retryAlerts = () => {void refreshAlerts();};
  const isAlertsView=view==='system-alerts';
  const isReportView=view==='reports';
  const isMaterialNeedsView=view==='material-needs';
  const isMasterDefinitionsView=view==='master-definitions';
  const personalDashboard = view === "dashboard" && currentUser?.id === "usr-milad-zamani";
  const needsSharedWarehouse = !personalDashboard && !isAlertsView && !isReportView && !isMaterialNeedsView && !isMasterDefinitionsView;
  useEffect(() => {
    if (loggedIn && currentUser && needsSharedWarehouse) void refreshWarehouses();
  }, [loggedIn, currentUser, needsSharedWarehouse, refreshWarehouses]);
  useEffect(() => {
    if (loggedIn && currentUser) {
      if(isAlertsView)return;
      if(isReportView||isMaterialNeedsView||isMasterDefinitionsView){void refreshNotifications();return;}
      // ورود فقط داده‌های لازم برای نمای کلی را می‌گیرد؛ داده‌های عملیاتی سنگین هنگام بازشدن همان بخش دریافت می‌شوند.
      void Promise.all([
        refreshPlans(),
        refreshNotifications(),
      ]);
    }
  }, [
    currentUser,
    loggedIn,
    refreshNotifications,
    refreshPlans,
    isReportView,
    isMaterialNeedsView,
    isMasterDefinitionsView,
    isAlertsView,
  ]);
  useEffect(()=>{if(loggedIn&&currentUser&&isAlertsView){void refreshAlerts();void refreshNotifications();}},[loggedIn,currentUser,isAlertsView,refreshAlerts,refreshNotifications]);

  useEffect(() => {
    if (!loggedIn || !currentUser) return;
    const deferred = window.setTimeout(() => {
      if (view === "material-needs") return; // The scoped workspace owns all MRP inputs.
      if (view === "qc-inspections") void refreshCatalog();
      if (view === "module" && !moduleRecordFocusId && userVisibleViews(currentUser).has("module")) void refreshRecords();
      if (view === "performance" && userVisibleViews(currentUser).has("module")) void refreshRecords(false,{complete:true});
      if (view === "module" && !moduleRecordFocusId) void refreshCatalog();
      if (
        [
          "ppc",
          "plan",
          "work-orders",
          "production-dossier",
          "forms",
          "bom",
          "cleanroom-requests",
        ].includes(view) && (view!=='bom'||userVisibleViews(currentUser).has('bom'))
      ) {
        void Promise.all([
          refreshProductionOrders(),
          refreshCatalog(),
          refreshWorkflowRecords(),
          refreshCleanroomRequests(),
        ]);
      }
      if (view === "purchase") void refreshPurchaseRequests();
      if (view === "transfer") void refreshWarehouseTransfers();
      if (view === "packaging") void refreshPackaging();
      if (view === "sterile-dispatch") void refreshSterileDispatches();
      if (view === "warehouse") {
        void Promise.all([
          refreshWarehouseTransfers(),
          refreshQualityReleases(),
          refreshPackaging(),
          refreshSterileDispatches(),
        ]);
      }
      if (view === "progress" && userVisibleViews(currentUser).has("progress")) {
        void refreshWorkflowRecords();
        if (userVisibleViews(currentUser).has("work-orders")) void refreshProductionOrders();
      }
      // Alerts own an isolated, complete five-source projection refresh.
      if (view === "ppc") void refreshInjectionWeeklyPlans();
      if (view === "injection-plan") {
        void refreshInjectionWeeklyPlans();
        if (injectionSection === "report" && userVisibleViews(currentUser).has("forms")) void refreshWorkflowRecords();
      }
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
    refreshRecords,
    refreshCatalog,
    refreshCleanroomRequests,
    refreshInjectionWeeklyPlans,
    refreshPackaging,
    refreshProductionOrders,
    refreshPurchaseRequests,
    refreshQualityReleases,
    refreshSterileDispatches,
    refreshUsers,
    refreshWarehouseTransfers,
    refreshWorkflowRecords,
    injectionSection,
    moduleRecordFocusId,
    view,
  ]);

  useEffect(() => {
    if (
      loggedIn &&
      (view === "ppc" || view === "bom")
    )
      void refreshWarehouses();
  }, [loggedIn, refreshWarehouses, view]);

  useEffect(() => {
    if (!loggedIn || !currentUser || isManualPlanningView) return;
    const refreshVisibleData = async () => {
      if (document.visibilityState !== "visible") return;
      if (view === "material-needs") return; // Scoped MRP refresh runs inside its workspace.
      if (view === "system-alerts") {
        // The common visibility/focus/30-second scheduler awaits every source.
        // Foreground loader flags keep partial refreshes out of the snapshot.
        await refreshAlerts();
      } else if (view === "cleanroom-requests") {
        await refreshCleanroomRequests(true);
      } else if (view === "qc-inspections") {
        await refreshCatalog(true);
      } else if (view === "bom" && userVisibleViews(currentUser).has('bom')) {
        await Promise.allSettled([refreshCatalog(true), refreshWarehouses(true)]);
      } else if (
        [
          "warehouse",
          "purchase",
          "transfer",
          "packaging",
          "sterile-dispatch",
        ].includes(view)
      ) {
        await Promise.allSettled([
          refreshWarehouses(true),
          refreshPurchaseRequests(true),
          refreshWarehouseTransfers(true),
          refreshQualityReleases(true),
          refreshPackaging(true),
          refreshSterileDispatches(false,true),
        ]);
      }
    };
    return installBackgroundRefresh({browser:window,document,refresh:refreshVisibleData});
  }, [
    refreshAlerts,
    currentUser,
    loggedIn,
    isManualPlanningView,
    refreshCleanroomRequests,
    refreshCatalog,
    refreshInjectionWeeklyPlans,
    refreshNotifications,
    refreshPackaging,
    refreshPlans,
    refreshProductionOrders,
    refreshPurchaseRequests,
    refreshQualityReleases,
    refreshSterileDispatches,
    refreshWarehouseTransfers,
    refreshWarehouses,
    refreshWorkflowRecords,
    view,
  ]);

  useEffect(() => {
    if (!loggedIn) {
      setHasExportableTable(false);
      return;
    }
    const refreshExportAvailability = () => {
      const hasTable = Array.from(
        document.querySelectorAll<HTMLTableElement>(".content table"),
      ).some((table) => table.getClientRects().length > 0);
      setHasExportableTable(hasTable);
    };
    const refreshTimer = window.setTimeout(refreshExportAvailability, 0);
    const contentNode = document.querySelector(".content");
    if (!contentNode) return () => window.clearTimeout(refreshTimer);
    const observer = new MutationObserver(refreshExportAvailability);
    observer.observe(contentNode, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    return () => {
      window.clearTimeout(refreshTimer);
      observer.disconnect();
    };
  }, [loggedIn, view]);

  useEffect(()=>{
    if(!loggedIn||!workbenchFocus.id||workbenchFocus.view!==view)return;
    setWorkbenchFocusState("waiting");
    let completed=false;
    const container=document.querySelector(".content");
    const find=()=>{
      const row=findVisibleWorkbenchTarget(container,workbenchFocus.id);
      if(!row||completed)return;
      completed=true;row.classList.add("notification-target-row");
      row.scrollIntoView({block:"center",behavior:"auto"});row.focus({preventScroll:true});setWorkbenchFocusState("found");
    };
    const observer=new MutationObserver(find);if(container)observer.observe(container,{childList:true,subtree:true});
    find();const timer=window.setTimeout(()=>{if(!completed)setWorkbenchFocusState("missing");},12000);
    return()=>{observer.disconnect();window.clearTimeout(timer);container?.querySelectorAll("[data-workbench-record].notification-target-row").forEach(row=>row.classList.remove("notification-target-row"));};
  },[loggedIn,view,workbenchFocus.id,workbenchFocus.view,workbenchFocus.token]);
  // Sidebar badges (green open / red overdue). Declared before the early returns below.
  const navUnread = useTaskNavCounters(loggedIn ? currentUser?.id||"" : "",Boolean(currentUser&&permissionAllows(currentUser,"dashboard:tasks")),Boolean(currentUser&&permissionAllows(currentUser,"chat")),view);
  const taskNavCounters=navUnread.tasks;
  const unreadLabel=(id:string)=>id==="chat"&&navUnread.chat?"پیام خوانده‌نشده در گفت‌وگو":id==="tasks"&&taskNavCounters?.messages?"مورد خوانده‌نشده در کارتابل":"";

  if (sessionError)
    return (
      <main className="session-loading" aria-labelledby="session-error-title" style={{padding:24,textAlign:"center"}}>
        <h1 id="session-error-title" style={{fontSize:22}}>ارتباط شروع سامانه کامل نشد</h1>
        <p role="alert" style={{maxWidth:560}}>{sessionError}</p>
        <button type="button" className="primary" onClick={() => {setSessionError("");setSessionResolved(false);setSessionAttempt(value=>value+1);}}>تلاش دوباره برای اتصال</button>
        <a href="/connection-check.html" style={{marginTop:16}}>بررسی اتصال و فایل‌های سامانه</a>
      </main>
    );

  if (!sessionResolved)
    return (
      <main className="session-loading" role="status" aria-live="polite">
        <img src="/persian-arsa-logo.png" alt="BPA" />
        <b>در حال آماده‌سازی سامانه…</b>
        <div className="startup-alert-placeholder" data-startup-alert="pending-auth" suppressHydrationWarning>
          <p>در حال بررسی نشست برای هشدارهای مدیریتی؛ داده‌ها هنوز دریافت نشده‌اند.</p>
          <div aria-hidden="true"><i/><i/><i/></div>
        </div>
      </main>
    );

  if (!loggedIn || !currentUser)
    return (
      <Login sessionExpired={sessionExpired}
        onSmsLogin={user=>{setSessionExpired(false);setCurrentUser(user);replaceAppLocation({},"","/?view=dashboard");setView("dashboard");setPlanningScope({product:"",month:""});setLoggedIn(true);}}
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
              secondFactorRequired?:true;method?:string;message?:string;
            };
            if(response.ok&&data.secondFactorRequired)return {secondFactorRequired:true,method:data.method||'totp',message:data.message};
            if (!response.ok || !data.user)
              return data.error || "ورود انجام نشد.";
            setSessionExpired(false);
            setCurrentUser(data.user);
            // A fresh login starts from the overview; owner removed the password-change gate.
            replaceAppLocation({}, "", "/?view=dashboard");
            setView("dashboard");
            setPlanningScope({product:"",month:""});
            setLoggedIn(true);
            return null;
          } catch {
            return "ارتباط با سامانه برقرار نشد.";
          }
        }}
      />
    );

  const isManager = userCan(currentUser, "admin", "edit");
  const allowedForms = allowedWorkflowTypes(currentUser);
  const canReviewPerformance = userCan(currentUser, "performance", "approve");
  const canRecordModule = userCan(currentUser, "module", "record");
  const canUseForms =
    allowedForms.length > 0 && userCan(currentUser, "forms", "record");
  const allowedViews = userVisibleViews(currentUser);
  const canViewBom=allowedViews.has('bom');
  const canViewProductTree=allowedViews.has('master-definitions');
  const activeBomTab=canViewProductTree&&(bomLocation.tab==='tree'||!canViewBom)?'tree':'bom';
  const hasView=(target:View)=>allowedViews.has(target)||(target==='bom'&&canViewProductTree);
  const roleFormLabel =
    isQaOwner(currentUser)
      ? dailyFormSection === "injection" ? "ثبت تزریق روزانه" : "ثبت تولید روزانه"
      : allowedForms[0] === "injection"
      ? "فرم روزانه تزریق"
      : allowedForms[0] === "qc"
        ? "فرم‌های کنترل کیفیت"
        : "ثبت تولید روزانه";
  const permittedNavItems = navItems
    .filter(
      (item) =>
        hasView(item.id) &&
        (item.id !== "forms" || canUseForms) &&
        (item.id !== "performance" || canReviewPerformance),
    )
    .map((item) =>
      item.id === "forms" ? { ...item, label: roleFormLabel } : item.id === "cleanroom-requests" && currentUser.roleTitle.includes("انبار") ? {...item, group: "انبار" as NavGroup, label: "درخواست‌ها و تحویل به مونتاژ"} : item,
    ).flatMap(item=>item.id==='qc-inspections'?qcSections.map(([section,label])=>({...item,label,qcSection:section})):[{...item,qcSection:''}]);
  const availablePlanningViews = planningViews.filter(section => allowedViews.has(section));
  const planningNavEntry = planningEntry(section => allowedViews.has(section));
  const visibleNavItems = permittedNavItems.flatMap(item => {
    if (!planningViews.some(section=>section===item.id)) return [item];
    return item.id === planningNavEntry
      ? [{...item, label:"برنامه‌ریزی تولید", group:"برنامه‌ریزی و تولید" as NavGroup}]
      : [];
  });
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
  const settingsBom = currentUser?.id==="usr-milad-zamani" && userCan(currentUser,"bom","edit")
    ? visibleNavItems.find(item=>item.id==="bom") : undefined;
  const sidebarGroups = navGroups
    .map((title) => ({
      title,
      items: [
        ...visibleNavItems.filter((item) => item.group === title),
        ...(title==="تنظیمات"&&settingsBom?[{...settingsBom,label:"ویرایش BOM محصولات"}]:[]),
      ],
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
    hasView(target) &&
    (target !== "forms" || canUseForms) &&
    (target !== "performance" || canReviewPerformance);
  historyPermission.current=canOpenView;
  const activeView: View = !canOpenView(view)
      ? "dashboard"
      : view;
  const activePlanningView = planningViews.find(section => section === activeView);
  const canSuggestInjection = allowedViews.has('material-needs') && allowedViews.has('injection-plan')
    && injectionWorkflowUiCapabilities((scope:string,action:'view'|'record'|'edit'|'approve')=>permissionAllows(currentUser,scope,action)).canShortage;
  const activeInjectionSuggestion = activePlanningView==='material-needs' && planningInjectionSuggestion && canSuggestInjection;
  const isActiveNavItem = (id:View, section?:string) =>
    (id === activeView || (Boolean(activePlanningView) && id === planningNavEntry)) && (!section || section === qcTab);
  const activeNavItem = visibleNavItems.find(item => isActiveNavItem(item.id, item.qcSection));
  const accessNotice = !canOpenView(view)
    ? "این بخش برای نقش شما مجاز نیست؛ به نمای کلی هدایت شدید."
    : navigationNotice;
  const exportCurrentView = async () => {
    try{
    const exported = await exportVisibleTablesToExcel(
      activeNavItem?.label || "report",
    );
    setNavigationNotice(
      exported
        ? `${formatNumber(exported)} جدول این صفحه با چیدمان راست‌چین و فونت وزیر دریافت شد.`
        : "در این صفحه جدول قابل خروجی وجود ندارد.",
    );
    }catch(error){setNavigationNotice(readableError(error));}
  };
  const logout = async () => {
    if (!(await confirmDiscardUnsavedChanges())) return;
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
      if (!response.ok) throw new Error("خروج از سامانه تأیید نشد؛ نشست هنوز فعال است.");
    } catch (error) {
      setNavigationNotice(error instanceof Error ? error.message : "خروج از سامانه تأیید نشد؛ نشست هنوز فعال است.");
      return;
    }
    clearNativePushBinding(currentUser?.id);
    setNativeNotice('');
    replaceAppLocation({}, "", "/");
    setView("dashboard");
    setBomLocation({tab:'bom',productId:''});
    setPlanningScope({product:"",month:""});
    setPlanningInjectionSuggestion(false);
    setWarehouseSection("stock");
    setWarehouseFirstReceipt(null);
    setFinanceSection("ledger");
    setPayrollSection("reconciliation");
    setDailyFormSection("production");
    setProductionOrderFocusId("");
    setInjectionSection("schedule");
    setPurchaseSection("requests");
    setPurchaseFocusId("");
    setTransferFocusId("");
    setReleaseFocusId("");
    setCleanroomFocusId("");
    setModuleRecordFocusId("");
    setFocusedPurchase(null);
    setReportSection("cleanroom");
    setManagerReport(false);
    setChatSection("direct");
    setMenuOpen(false);
    setNotificationsOpen(false);
    setLoggedIn(false);
    setCurrentUser(null);
  };
  const navigateTo = async (target: View, announce = true, requestedSection?:string, firstReceipt?:WarehouseFirstReceipt) => {
    const openingInjectionSuggestion = target==='material-needs' && requestedSection==='suggestion';
    if(target==='warehouse') {
      const requested=auditSection(target,requestedSection);
      requestedSection=permissionAllows(currentUser,'warehouse:'+requested)?requested:auditWarehouseTabs.find(([section])=>permissionAllows(currentUser,'warehouse:'+section))?.[0];
    }
    if (!canOpenView(target) || openingInjectionSuggestion && !canSuggestInjection ||
      firstReceipt && (target !== "warehouse" || requestedSection !== "in" || !permissionAllows(currentUser, "warehouse:in", "record"))) {
      setNavigationNotice("دسترسی لازم برای این بخش به نقش شما داده نشده است.");
      return false;
    }
    const sectionChanged = target === "qc-inspections" ? auditSection(target, requestedSection) !== qcTab
      : target === "warehouse" ? auditSection(target, requestedSection) !== warehouseSection ||
        warehouseFirstReceipt?.warehouseId !== firstReceipt?.warehouseId || warehouseFirstReceipt?.catalogItemId !== firstReceipt?.catalogItemId
      : target === "finance" ? auditSection(target, requestedSection) !== financeSection
      : target === "payroll" ? auditSection(target, requestedSection) !== payrollSection
      : target === "forms" ? auditSection(target, requestedSection) !== dailyFormSection
      : target === "injection-plan" ? auditSection(target, requestedSection) !== injectionSection
      : target === "material-needs" ? openingInjectionSuggestion !== activeInjectionSuggestion
      : target === "bom" ? activeBomTab==='tree'&&canViewBom : false;
    if ((target !== view || sectionChanged) && !(await confirmDiscardUnsavedChanges())) return false;
    let nextQuery=`?view=${target}${target==='qc-inspections'?`&qc=${auditSection(target, requestedSection)}`:target==='warehouse'&&requestedSection?`&section=${auditSection(target, requestedSection)}`:target==='finance'&&requestedSection?`&finance=${auditSection(target, requestedSection)}`:target==='payroll'&&requestedSection?`&payroll=${auditSection(target, requestedSection)}`:target==='forms'&&requestedSection?`&form=${auditSection(target, requestedSection)}`:target==='injection-plan'&&requestedSection?`&injection=${auditSection(target,requestedSection)}`:''}`;
    const bomTarget=canViewBom?'bom':'tree';
    const bomProduct=target===view?bomLocation.productId:'';
    if(target==='bom')nextQuery=target===view&&!sectionChanged?window.location.search:bomHref(bomTarget,bomProduct).slice(1);
    if (planningViews.some(section=>section===target)) nextQuery=withPlanningScope(nextQuery, planningScope);
    if (openingInjectionSuggestion) nextQuery+='&planning=suggestion';
    if (firstReceipt) nextQuery += "&" + new URLSearchParams({receiptWarehouse:firstReceipt.warehouseId, receiptCatalog:firstReceipt.catalogItemId}).toString();
    if (window.location.search !== nextQuery && !pushAppLocation({}, "", `/${nextQuery}`))return false;
    if(target==='bom')setBomLocation({tab:bomTarget,productId:bomProduct});
    if(target==='qc-inspections')setQcTab(auditSection(target, requestedSection));
    if(target==='warehouse')setWarehouseSection(auditSection(target, requestedSection));
    setWarehouseFirstReceipt(firstReceipt ?? null);
    if(target==='finance')setFinanceSection(auditSection(target, requestedSection));
    if(target==='payroll')setPayrollSection(auditSection(target, requestedSection) as PayrollTab);
    if(target==='forms')setDailyFormSection(auditSection(target, requestedSection) as DailyFormTab);
    if(target==='injection-plan')setInjectionSection(auditSection(target, requestedSection) as InjectionTab);
    setPlanningInjectionSuggestion(openingInjectionSuggestion);
    if(target!=='purchase'||announce){setPurchaseFocusId("");setFocusedPurchase(null);}
    if(target!=='transfer'||announce){setTransferFocusId("");setReleaseFocusId("");}
    if(target!=='cleanroom-requests'||announce)setCleanroomFocusId("");
    setModuleRecordFocusId("");
    setWorkbenchFocus(previous=>({...previous,view:"",id:""}));
    if(target==='reports')setManagerReport(false);
    setView(target);
    setMenuOpen(false);
    if (!announce) return true;
    setNavigationNotice("");
    if (navigationNoticeTimer.current)
      window.clearTimeout(navigationNoticeTimer.current);
    navigationNoticeTimer.current = window.setTimeout(
      () => setNavigationNotice(""),
      2600,
    );
    return true;
  };
  const selectBomTab=async(tab:BomTab,productId=bomLocation.productId)=>{
    if((tab==='bom'&&!canViewBom)||(tab==='tree'&&!canViewProductTree))return false;
    if(tab===activeBomTab&&productId===bomLocation.productId)return true;
    const previousLocation=window.location.href;
    if(!(await confirmDiscardUnsavedChanges())||previousLocation!==window.location.href)return false;
    if(!pushAppLocation({},'',bomHref(tab,productId)))return false;
    setBomLocation({tab,productId});
    return true;
  };
  const selectBomProduct=(productId:string)=>{
    if(productId===bomLocation.productId)return;
    if(replaceAppLocation({},'',bomHref(activeBomTab,productId)))setBomLocation({tab:activeBomTab,productId});
  };
  const selectPlanningScope = async (next: PlanningScope) => {
    if (next.product === planningScope.product && next.month === planningScope.month) return;
    const previousLocation = window.location.href;
    if (!(await confirmDiscardUnsavedChanges()) || previousLocation !== window.location.href) return;
    const params=new URLSearchParams(window.location.search);
    const focusedPlan=params.get("view")==="plan"&&params.has("plan");
    if(focusedPlan)params.delete("plan");
    const nextQuery=withPlanningScope(params.toString(),next);
    if(pushAppLocation(window.history.state,"",window.location.pathname+nextQuery+window.location.hash)){
      setPlanningScope(next);
      if(focusedPlan)window.dispatchEvent(new Event("bpa:location-applied"));
    }
  };
  const openProductionFormForOrder = async (orderId: string) => {
    if(view==="forms"&&!(await confirmDiscardUnsavedChanges()))return;
    const opened = await navigateTo("forms", true, "production");
    if(opened){setProductionOrderFocusId(orderId);setDailyFormSection("production");replaceAppLocation({}, "", `/?view=forms&form=production&order=${encodeURIComponent(orderId)}`);}
  };
  const openPurchaseRequest = async (items:any[] = []) => {
    if(!isGoodsKeeper(currentUser)||!currentUser||!userCan(currentUser,"purchase","record"))return;
    if(view==="purchase"&&!(await confirmDiscardUnsavedChanges()))return;
    // Set the destination tab before the async navigation so the newly mounted
    // PurchaseView cannot lose the user's requested form state during loading.
    setPurchaseSection("new");
    setPurchaseFocusId("");
    setFocusedPurchase(null);
    const opened=await navigateTo("purchase");
    if(opened){setPurchaseShortageDraft(items);setPurchaseDraftToken(token=>token+1);}
  };
  const openWorkbenchTask=async(task:WorkbenchTask)=>{
    if(!(await navigateTo(task.targetView as View,false,task.section)))return;
    const id=task.id;
    if(task.targetView==="purchase") {setPurchaseSection("requests");setPurchaseFocusId(id);setFocusedPurchase(null);setPurchaseFocusAttempt(attempt=>attempt+1);}
    else if(task.targetView==="cleanroom-requests"){setCleanroomFocusId(id);setCleanroomFocusAttempt(attempt=>attempt+1);}
    else if(task.targetView==="transfer"){
      if(task.targetRecordType==="quality-release"){setTransferFocusId("");setReleaseFocusId(id);setReleaseFocusAttempt(attempt=>attempt+1);}
      else{setReleaseFocusId("");setTransferFocusId(id);setTransferFocusAttempt(attempt=>attempt+1);}
    } else setWorkbenchFocus(previous=>({view:task.targetView,id,token:previous.token+1}));
    replaceAppLocation({},"",workbenchTarget(task));
    setNotificationsOpen(false);
  };
  
  const mutateNotifications=async(action:'read'|'read-all',id?:string)=>{
    const owner=notificationUser.current;
    if(!owner)throw new Error('نشست تغییر کرده است؛ دوباره وارد شوید.');
    if(notificationMutation.current)throw new Error('ثبت اعلان قبلی هنوز در حال انجام است.');
    notificationMutation.current=true;const ticket=++notificationGeneration.current;
    try{
      const data=await requestJson<{notifications?:UserNotification[]}>("/api/notifications",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,id}),
      });
      if(!Array.isArray(data.notifications))throw new Error('پاسخ اعلان‌ها معتبر نیست؛ دوباره تلاش کنید.');
      if(notificationUser.current!==owner||ticket!==notificationGeneration.current)throw new Error('نشست تغییر کرده است؛ دوباره وارد شوید.');
      setUserNotifications(data.notifications);
      window.dispatchEvent(new Event("bpa:tasks-changed"));
    }finally{++notificationGeneration.current;notificationMutation.current=false;}
  };
  const markNotification = async (notification: UserNotification) => {
    if(!notification.isRead)await mutateNotifications('read',notification.id);
    if (notification.targetView === "purchase" && view === "purchase" && !(await confirmDiscardUnsavedChanges())) return;
    if (!(await navigateTo(notification.targetView, false))) return;
    setNewNotification(null);setInboxOpen(false);
    if(notification.targetView==='goods-requests'&&notification.targetRecordId)setWorkbenchFocus(current=>({view:'goods-requests',id:notification.targetRecordId!,token:current.token+1}));
    if(notification.targetView==='plan'&&notification.targetRecordId)setWorkbenchFocus(current=>({view:'plan',id:notification.targetRecordId!,token:current.token+1}));
    if(notification.targetView==='chat'&&notification.targetRecordId)setChatNotificationFocus(current=>({id:notification.targetRecordId!,token:current.token+1}));
    if(notification.targetView==='tasks'&&notification.targetRecordId)setTaskFocus(current=>({taskId:notification.targetRecordId!,token:current.token+1}));
    if(notification.targetView==='daily-reports'&&notification.targetRecordId)setWorkbenchFocus(current=>({view:'daily-reports',id:notification.targetRecordId!,token:current.token+1}));
    if(notification.targetView==='leave'&&notification.targetRecordId&&
      (notification.targetRecordType==='work'||notification.targetRecordType==='leaves')) {
      const id=notification.targetRecordId, section=notification.targetRecordType;
      setLeaveFocusSection(section);
      setWorkbenchFocus(current=>({view:'leave',id,token:current.token+1}));
      replaceAppLocation({},'', '/?'+new URLSearchParams({view:'leave',task:id,section}));
    }
    if(notification.targetView==='injection-plan')setInjectionSection(String(notification.dedupeKey||notification.requestKey||'').startsWith('injection:submit:')?'approval':'schedule');
    if(notification.targetView==='warehouse'&&String(notification.dedupeKey||notification.requestKey||'').includes('injection-material:'))setWarehouseSection('injection');
    if (notification.targetView === "purchase") {
      const requestId = notification.targetRecordId?.trim() || "";
      setPurchaseSection("requests");
      setPurchaseFocusId(requestId);
      setFocusedPurchase(null);
      setPurchaseFocusAttempt(attempt => attempt + 1);
      if (requestId) setNavigationNotice("در حال باز کردن درخواست مرتبط…");
      if (requestId) replaceAppLocation({}, "", `/?view=purchase&request=${encodeURIComponent(requestId)}`);
    }
    if (notification.targetView === "transfer") {
      const recordId = notification.targetRecordId?.trim() || "";
      if (notification.targetRecordType === "quality-release") {
        setTransferFocusId("");setReleaseFocusId(recordId);
        setReleaseFocusAttempt(attempt => attempt + 1);
        if (recordId) replaceAppLocation({}, "", `/?view=transfer&release=${encodeURIComponent(recordId)}`);
      } else {
        setReleaseFocusId("");setTransferFocusId(recordId);
        setTransferFocusAttempt(attempt => attempt + 1);
        if (recordId) replaceAppLocation({}, "", `/?view=transfer&transfer=${encodeURIComponent(recordId)}`);
      }
    }
    if (notification.targetView === "cleanroom-requests") {
      const requestId = notification.targetRecordId?.trim() || "";
      setCleanroomFocusId(requestId);
      setCleanroomFocusAttempt(attempt => attempt + 1);
      if (requestId) replaceAppLocation({}, "", `/?view=cleanroom-requests&cleanroom=${encodeURIComponent(requestId)}`);
    }
    setNotificationsOpen(false);
  };
  const markAllNotifications = async () => {await mutateNotifications('read-all');};

  const warehouseTabs = auditWarehouseTabs.map(([id, label]) => ({ id, label })).filter(tab=>permissionAllows(currentUser,"warehouse:"+tab.id)).filter(tab => ["in", "out", "return"].includes(tab.id) ? warehousePermissions.canMove
    : tab.id === "import" ? warehousePermissions.canImport
    : tab.id === "access" ? warehousePermissions.canManage
    : ["define", "catalog"].includes(tab.id) ? warehousePermissions.canManage || warehousePermissions.canCreate : true);
  const purchaseTabs = [
    { id: "requests", label: "درخواست‌ها" },
    ...(isGoodsKeeper(currentUser) && userCan(currentUser,"purchase","record") ? [{ id: "new", label: "درخواست جدید" }] : []),
    { id: "history", label: "تاریخچه و آرشیو" },
  ];

  const ownedPurchaseListRequests=purchaseListOwner===currentUser.id?purchaseListRequests:[];
  const ownedPurchaseListHistory=purchaseListOwner===currentUser.id?purchaseListHistory:[];
  const ownedFocusedPurchase=focusedPurchase?.owner===currentUser.id?focusedPurchase:null;
  const purchaseRequestsForView = ownedFocusedPurchase
    ? [ownedFocusedPurchase.request, ...ownedPurchaseListRequests.filter(request => request.id !== ownedFocusedPurchase.request.id)]
    : ownedPurchaseListRequests;
  const purchaseHistoryForView = ownedFocusedPurchase
    ? [...ownedPurchaseListHistory, ...ownedFocusedPurchase.history.filter(entry => !ownedPurchaseListHistory.some(saved => saved.id === entry.id))]
    : ownedPurchaseListHistory;
  const planningRefreshButton = <button type="button" className="secondary" aria-label="تازه‌سازی اطلاعات برنامه‌ریزی" onClick={retryPlanning} disabled={planningLoading}>{planningLoading ? "در حال دریافت اطلاعات…" : "تازه‌سازی اطلاعات برنامه‌ریزی"}</button>;
  const sectionLoading = <div className="data-feedback loading" role="status" aria-live="polite"><span className="section-loading-spinner"/>در حال دریافت بخش…</div>;
  const content = {
    dashboard: (
      <Dashboard user={currentUser} allowedViews={allowedViews} notices={userNotifications}
        onOpenManagerReports={async next=>{if(await navigateTo("reports",false)){replaceAppLocation({},"",managerOverviewUrl(next));setManagerReport(true);}}}
        onNavigate={(target,section)=>{void navigateTo(target,true,section);}}
        onTask={task=>{void openWorkbenchTask(task);}}
        onNotice={markNotification} onReadAll={markAllNotifications} onViewAll={()=>setInboxOpen(true)}
        onOpenTask={taskId=>{setTaskFocus(current=>({taskId,token:current.token+1}));void navigateTo("tasks");}}
        onOpenAssistant={()=>{setChatNotificationFocus(current=>({id:"assistant",token:current.token+1}));void navigateTo("chat");}} />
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
          initialConversationId={chatNotificationFocus.id}
          initialMessageId={chatNotificationFocus.messageId}
          focusToken={chatNotificationFocus.token}
          tasksEnabled={allowedViews.has("tasks")}
          onOpenProject={projectId=>{setTaskFocus(current=>({taskId:"",projectId,token:current.token+1}));void navigateTo("tasks");}}
          onOpenTask={(taskId,reportId)=>{setTaskFocus(current=>({taskId,reportId,token:current.token+1}));void navigateTo("tasks");}}
          onOpenTasks={()=>void navigateTo("tasks")}
        />
      </Suspense>
    ),
    tasks: (
      <Suspense fallback={sectionLoading}>
        <LazyTasksView currentUser={currentUser} focus={taskFocus.taskId||taskFocus.projectId?taskFocus:undefined}
          onOpenConversation={conversationId=>{setChatNotificationFocus(current=>({id:conversationId,token:current.token+1}));void navigateTo("chat");}} />
      </Suspense>
    ),
    ppc: (
      <PpcView
        currentUser={currentUser}
        loading={plansLoading||catalogLoading||warehouseLoading||ordersLoading||workflowRecordsLoading}
        loadError={plansLoadError||catalogLoadError||warehouseLoadError||ordersLoadError||workflowRecordsError}
        onRetry={retryPlanning}
        plans={plans}
        orders={productionOrders}
        injectionPlans={injectionWeeklyPlans}
        injectionLoading={injectionPlansLoading}
        injectionError={injectionPlansError}
        injectionRestricted={injectionPlansRestricted}
        onRetryInjection={() => void refreshInjectionWeeklyPlans()}
        records={workflowRecords}
        products={catalogProducts}
        revisions={bomRevisions}
        lines={bomLines}
        items={inventoryItems}
        catalogItems={inventoryCatalogItems}
        onNavigate={navigateTo}
      />
    ),
    module: moduleRecordFocusId ? (
      <ModuleRecordDocument key={moduleRecordFocusId} recordId={moduleRecordFocusId}/>
    ) : (
      <>
      {recordsLoadError && <div className="form-error" role="alert">{readableError(recordsLoadError)}<button type="button" onClick={() => void refreshRecords()}>تلاش دوباره</button></div>}
      {recordsLoading && <p role="status">در حال دریافت سوابق ماژول…</p>}
      <ModuleForm
        onSaved={refreshRecords}
        historyLoading={recordsLoading}
        historyError={recordsLoadError}
        records={records}
        hasMore={recordsHasMore}
        loadingMore={recordsLoadingMore}
        onLoadMore={() => void refreshRecords(false,{append:true})}
        currentUser={currentUser}
        products={catalogProducts}
        revisions={bomRevisions}
        bomLines={bomLines}
        canRecord={canRecordModule}
      />
      </>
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
        loading={plansLoading||catalogLoading||ordersLoading} loadError={plansLoadError||catalogLoadError||ordersLoadError} onRetry={retryPlanning}
        currentUser={currentUser}
        users={productionExecutors.length ? productionExecutors : users}
        plans={plans}
        products={catalogProducts}
        revisions={bomRevisions}
        lines={bomLines}
        orders={productionOrders}
        onChanged={refreshProductionOrders}
        onOpenProduction={(orderId) => { void openProductionFormForOrder(orderId); }}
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
    progress: <ProgressView currentUser={currentUser} onRetry={()=>{void refreshPlans();void refreshWorkflowRecords();if(allowedViews.has("work-orders"))void refreshProductionOrders();}} plans={plans} records={workflowRecords} orders={allowedViews.has("work-orders")?productionOrders:undefined} loading={plansLoading || workflowRecordsLoading || (allowedViews.has("work-orders")&&ordersLoading)} loadError={plansLoadError || workflowRecordsError || (allowedViews.has("work-orders")?ordersLoadError:"")}/>,
    "injection-materials": <InjectionMaterialRequestsPanel currentUser={currentUser}/>,
    "injection-plan": (
      <InjectionWeeklyView
        focusRecordId={workbenchFocus.view==="injection-plan"?workbenchFocus.id:""}
        currentUser={currentUser}
        notices={injectionWeeklyPlans}
        records={workflowRecords}
        onChanged={refreshInjectionWeeklyPlans}
        initialTab={injectionSection}
        onTabChange={section => {
          setInjectionSection(section);
          pushAppLocation({}, "", `/?view=injection-plan&injection=${section}`);
        }}
        loading={injectionPlansLoading}
        loadError={injectionPlansError}
        recordsLoading={workflowRecordsLoading}
        recordsError={workflowRecordsError}
        canViewRecords={userVisibleViews(currentUser).has("forms")}
      />
    ),
    "qc-inspections": (
      qcTab==='trace_form' ? <QcTraceForm key={qcTab}/> : qcTab!=='definitions' && qcTab!=='release' ? <QcWorkspace key={qcTab} section={qcTab} DatePicker={JalaliDatePicker} onChanged={refreshNotifications}/> :
      <QcInspectionsView
        key={qcTab}
        workspaceMode={qcTab as 'release'|'definitions'}
        catalogLoading={catalogLoading}
        catalogError={catalogLoadError}
        onRetryCatalog={refreshCatalog}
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
        focus={workbenchFocus.view==="nonconformities"&&workbenchFocus.id?workbenchFocus:undefined}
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
      <BomWorkspace
        key={currentUser.id}
        tab={activeBomTab}
        productId={bomLocation.productId}
        canViewBom={canViewBom}
        canViewTree={canViewProductTree}
        onTabChange={selectBomTab}
        onProductSelection={selectBomProduct}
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
      <MaterialNeedsWorkspace canCreatePurchase={isGoodsKeeper(currentUser) && userCan(currentUser,"purchase","record")} onOpenPurchase={items=>void openPurchaseRequest(items)}/>
    ),
    warehouse: (
      <div className={`warehouse-workspace warehouse-mode-${warehouseSection}`}>
        <DataFeedback loading={warehouseLoading} error={warehouseLoadError} label="اطلاعات انبار" onRetry={() => void refreshWarehouses()} />
        <WorkspaceSubnav
          label="بخش‌های انبار"
          items={warehouseTabs}
          active={warehouseSection}
          onChange={async section=>{
            if(section===warehouseSection||!(await confirmDiscardUnsavedChanges()))return;
            setWarehouseSection(section);
            setWarehouseFirstReceipt(null);
            pushAppLocation({}, "", `/?view=warehouse&section=${section}`);
          }}
        />
        {!permissionAllows(currentUser,"warehouse:"+warehouseSection) ? <div className="panel"><p role="alert">دسترسی این بخش برای شما فعال نیست. از بخش‌های مجاز بالا انتخاب کنید.</p></div> : (warehouses.length > 0 || (!warehouseLoading && !warehouseLoadError)) && <WarehouseView
          key={JSON.stringify([warehouseSection, warehouseFirstReceipt?.warehouseId, warehouseFirstReceipt?.catalogItemId])}
          activeSection={warehouseSection}
          firstReceipt={warehouseFirstReceipt}
          onSectionChange={section=>void navigateTo("warehouse",true,section)}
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
          permissions={{...warehousePermissions,
            canMove:warehousePermissions.canMove&&permissionAllows(currentUser,"warehouse:"+warehouseSection,"record"),
            canCreate:warehousePermissions.canCreate&&permissionAllows(currentUser,"warehouse:"+warehouseSection,"record"),
            canManage:warehousePermissions.canManage&&permissionAllows(currentUser,"warehouse:"+warehouseSection,"edit"),
            canImport:warehousePermissions.canImport&&permissionAllows(currentUser,"warehouse:import","record")}}
          onChanged={(data) => {
            setWarehouses(data.warehouses ?? warehouses);
            setInventoryItems(data.items ?? inventoryItems);
            setInventoryCatalogItems(
              data.catalogItems ?? inventoryCatalogItems,
            );
            setInventoryMovements(data.movements ?? inventoryMovements);
            if (data.accesses) setWarehouseAccesses(data.accesses);
          }}
        />}
      </div>
    ),
    "inventory-adjustments": <InventoryAdjustmentsView key={currentUser.id} userId={currentUser.id} onFirstReceipt={target=>void navigateTo("warehouse",true,"in",target)}/>,
    "inventory-counts": (
      <InventoryCountsView
        currentUser={currentUser}
        warehouses={warehouses}
        onChanged={async () => {
          await Promise.all([refreshWarehouses(), refreshNotifications()]);
        }}
      />
    ),
    "cleanroom-requests": (
      <><DataFeedback loading={cleanroomLoading && !cleanroomLoadedAt} error={cleanroomLoadError} onRetry={() => void refreshCleanroomRequests()} label="درخواست‌های کلین‌روم" /><CleanroomRequestsView
        currentUser={currentUser}
        products={catalogProducts}
        revisions={bomRevisions}
        bomLines={bomLines}
        orders={productionOrders}
        cleanroomStock={cleanroomStock}
        requests={cleanroomRequests}
        history={cleanroomRequestHistory}
        loading={cleanroomLoading}
        loadError={cleanroomLoadError}
        loadedAt={cleanroomLoadedAt}
        canDeliver={cleanroomCanDeliver}
        focusRequestId={cleanroomFocusId}
        focusToken={cleanroomFocusAttempt}
        onChanged={async () => {
          await Promise.all([
            refreshCleanroomRequests(),
            refreshWarehouses(),
            refreshNotifications(),
          ]);
        }}
      /></>
    ),
    packaging: (
      <PackagingView
        currentUser={currentUser}
        sources={packagingSources}
        packagingStockItems={packagingStockItems}
        pendingReceipts={packagingPendingReceipts}
        canRecordInWarehouse={packagingRecorderId === currentUser.id}
        batches={packagingBatches}
        authenticityBatches={packagingAuthenticityBatches}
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
        currentUser={currentUser}
        items={sterileDispatchItems}
        untraceableCount={sterileUntraceableCount}
        loading={sterileLoading}
        loadError={sterileError}
        onRetry={() => refreshSterileDispatches(true)}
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
        permissions={transferPermissions}
        releases={qualityReleases}
        releaseLoading={releaseLoading}
        releaseLoadError={releaseLoadError}
        onRetryReleases={refreshQualityReleases}
        focusReleaseId={releaseFocusId}
        releaseFocusToken={releaseFocusAttempt}
        loading={transferLoading}
        loadError={transferLoadError}
        onRetry={refreshWarehouseTransfers}
        focusTransferId={transferFocusId}
        focusToken={transferFocusAttempt}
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
    "exit-permits": <ExitPermitsView key={currentUser.id} currentUser={currentUser} onStockChanged={() => void refreshWarehouses()} />,
    "goods-requests": <GoodsRequestsView key={currentUser.id} focus={workbenchFocus.view==="goods-requests"?workbenchFocus:undefined} canPurchase={userCan(currentUser,"purchase","record")} />,
    purchase: (
      <div className={`purchase-workspace purchase-mode-${purchaseSection}`}>
        <WorkspaceSubnav
          label="بخش‌های خرید و تدارکات"
          items={purchaseTabs}
          active={purchaseSection}
          onChange={async section=>{
            if(section===purchaseSection||!(await confirmDiscardUnsavedChanges()))return;
            setPurchaseSection(section);
            setPurchaseShortageDraft([]);
            setPurchaseFocusId("");
            setFocusedPurchase(null);
            pushAppLocation({}, "", `/?view=purchase&purchase=${section}`);
          }}
        />
        <PurchaseView
          key={`${currentUser.id}:${purchaseSection}:${purchaseFocusAttempt}:${purchaseDraftToken}`}
          section={purchaseSection}
          focusRequestId={purchaseFocusId}
          focusToken={purchaseFocusId ? `${purchaseFocusId}:${purchaseFocusAttempt}` : ""}
          loading={purchaseLoading||purchaseListOwner!==currentUser.id}
          page={purchaseListOwner===currentUser.id?purchaseListPage:1}
          hasMore={purchaseListOwner===currentUser.id&&purchaseListHasMore}
          onLoadMore={()=>void refreshPurchaseRequests(false,purchaseListPage+1)}
          onLoadAll={()=>void refreshPurchaseRequests(false,1,true)}
          loadError={purchaseLoadError}
          onRetry={() => void refreshPurchaseRequests()}
          initialItems={purchaseSection === "new"?purchaseShortageDraft:[]}
          initialShowForm={purchaseSection === "new"}
          onOpenNewRequest={() => setPurchaseSection("new")}
          currentUser={currentUser}
          warehouses={purchaseDestinations}
          requests={purchaseRequestsForView}
          history={purchaseHistoryForView}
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
    finance: <FinanceView initialTab={financeSection} onTabChange={section => {
      setFinanceSection(section);
      pushAppLocation({}, "", `/?view=finance&finance=${section}`);
    }} />,
    "tehran-payments": <FinanceView key="tehran-payments" tehranOnly />,
    forms: (
      <>
      {workflowRecordsError && <div className="form-error" role="alert">{readableError(workflowRecordsError)}<button type="button" onClick={() => void refreshWorkflowRecords()}>تلاش دوباره</button></div>}
      {workflowRecordsLoading && <p role="status">در حال دریافت تمام سوابق فرم‌های روزانه…</p>}
      <FormsView
        initialFormType={dailyFormSection}
        initialOrderId={productionOrderFocusId}
        onFormTypeChange={section => {
          setDailyFormSection(section);
          pushAppLocation({}, "", `/?view=forms&form=${section}`);
        }}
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
      </>
    ),
    reports: (
      managerReport&&canReadScopedKpis(currentUser)?<ManagerOverview user={currentUser} allowedViews={allowedViews} onLegacyReports={()=>{replaceAppLocation({},"","/?view=reports");setManagerReport(false);}}/>:<>{canReadScopedKpis(currentUser)&&<div className="manager-report-entry"><span>برنامه، خروج اعلامی، کسری مواد و کارهای باز را یکجا بررسی کنید.</span><button type="button" onClick={()=>{if(pushAppLocation({},"","/?view=reports&overview=production"))setManagerReport(true);}}>تولید و پیگیری‌ها ←</button></div>}<ManagementReportsView
        key={reportSection}
        displayClock={displayClock}
        initialTab={reportSection}
        currentUser={currentUser}
        records={records}
        plans={plans}
        workflowRecords={workflowRecords}
        items={inventoryItems}
        movements={inventoryMovements}
        purchaseRequests={purchaseRequests}
        warehouses={warehouses}
      /></>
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
        focusRecordId={workbenchFocus.view==="performance"?workbenchFocus.id:""}
        records={records}
        recordsLoading={recordsLoading}
        recordsLoadError={recordsLoadError}
        canLoadRecords={userVisibleViews(currentUser).has("module")}
        currentUser={currentUser}
        onChanged={() => refreshRecords(false,{complete:true})}
      />
    ),
    "system-alerts": (
      <SystemAlertsView
        key={alertOwner.key}
        displayClock={displayClock}
        loading={alertLoading}
        loadError={alertError}
        onRetry={retryAlerts}
        items={alertData?.items||[]}
        products={alertData?.products||[]}
        revisions={alertData?.revisions||[]}
        lines={alertData?.lines||[]}
        purchases={alertData?.purchases||[]}
        releases={alertData?.releases||[]}
        orders={alertData?.orders||[]}
        onNavigate={navigateTo}
      />
    ),
    "payroll-requests": <PersonalRequestArchive key={currentUser.id} />,
    payroll: <PayrollView canViewOrgChart={allowedViews.has("org-chart")} initialTab={payrollSection} onTabChange={section => {
      setPayrollSection(section);
      pushAppLocation({}, "", `/?view=payroll&payroll=${section}`);
    }} />,
    leave: <PayrollView canViewOrgChart={allowedViews.has("org-chart")} initialTab="leaves" leaveOnly focus={workbenchFocus.view==="leave"&&workbenchFocus.id?{id:workbenchFocus.id,section:leaveFocusSection,token:workbenchFocus.token}:undefined} />,
    "org-chart": <OrgChartView key={currentUser.id} />,
    'daily-reports': <DailyWorkReports DatePicker={JalaliDatePicker} user={currentUser} focus={workbenchFocus.view==='daily-reports'?workbenchFocus:undefined} />,
    "shift-definitions": <PayrollView key="shift-definitions" initialTab="shifts" />,
    admin: (
      <UserAdminView
        users={users}
        currentUser={currentUser}
        onChanged={setUsers}
        onSessionChanged={setCurrentUser}
        onOpenOrgChart={() => { void navigateTo("org-chart", true); }}
      />
    ),
    backup: <BackupRestoreView currentUser={currentUser} />,
    profile: (
      <ProfileView currentUser={currentUser} organizationalTitle={organizationalTitle} showErpAssistant={SHOW_ERP_ASSISTANT} onChanged={setCurrentUser} onNavigate={(target, section) => { void navigateTo(target, true, section); }} />
    ),
  }[activeView];
  return (
    <FormDraftProvider key={currentUser.id} userId={currentUser.id}><AppearanceProvider userId={currentUser.id}><PushProvider userId={currentUser.id} onOpenSettings={()=>navigateTo("profile")}><NativePushRegistration userId={currentUser.id}/><main
      className={`app-shell ${activeView==="dashboard"||activeView==="reports"?"manager-suite":""} ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}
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
            <b>کارخانه پرشین ارسا</b>
            <small dir="ltr">EVOTEC</small>
          </div>
          <button
            type="button"
            className="sidebar-collapse-toggle"
            onClick={() => {
              if (window.matchMedia("(max-width: 760px)").matches) {
                setMenuOpen(false);
                return;
              }
              setSidebarCollapsed((value) => !value);
            }}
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
            const compactDesktop = sidebarCollapsed && !window.matchMedia("(max-width: 760px)").matches;
            const collapsed = compactDesktop || flat ? false : isGroupCollapsed(group.title);
            const groupIsActive = group.items.some(
              (item) => item.id === activeView,
            );
            return (
              <div
                className={`nav-group ${flat ? "flat" : ""} ${collapsed ? "collapsed" : ""} ${groupIsActive ? "active-group" : ""}`}
                key={group.title}
              >
                {!flat && compactDesktop && <div className="compact-group-title" title={group.title}>{group.title}</div>}
                {!flat && !compactDesktop && (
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
                        href={`/?view=${item.id}${item.qcSection?`&qc=${item.qcSection}`:''}`}
                        key={`${item.id}:${item.qcSection}`}
                        aria-label={[item.label,unreadLabel(item.id)].filter(Boolean).join("، ")}
                        title={sidebarCollapsed ? item.label : undefined}
                        className={isActiveNavItem(item.id,item.qcSection) ? "active" : ""}
                        aria-current={
                          isActiveNavItem(item.id,item.qcSection) ? "page" : undefined
                        }
                        onClick={async (event) => {
                          event.preventDefault();
                          if (!(await navigateTo(item.id,true,item.qcSection))) return;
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
                        <span aria-hidden="true">{item.icon}</span>
                        {!compactDesktop && item.label}
                        {unreadLabel(item.id)&&<UnreadNavDot label={unreadLabel(item.id)}/>}
                        {item.id === "forms" && !isManager && <i>فرم من</i>}
                        {item.id === "tasks" && !compactDesktop && <TaskNavBadges counters={taskNavCounters} />}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <button className="logout" onClick={() => void logout()}>
            خروج از حساب <span aria-hidden="true">→</span>
          </button>
          <div className="app-version sidebar-version" dir="ltr">
            BPA ERP · v{APP_VERSION}
          </div>
        </div>
      </aside>
      {menuOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="بستن منوی اصلی"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <div className="main-area">
        <header className={`topbar ${notificationsOpen ? "notifications-open" : ""}`}>
          <button
            className="menu-button"
            aria-label="باز و بسته کردن منوی اصلی"
            aria-expanded={menuOpen}
            onClick={() => {
              setNotificationsOpen(false);
              setMenuOpen((open) => !open);
            }}
          >
            ☰
          {!menuOpen&&(navUnread.chat||taskNavCounters?.messages)?<UnreadNavDot label="گفت‌وگو یا کارتابل خوانده‌نشده"/>:null}
          </button>
          <NotificationCenter open={notificationsOpen} onToggle={()=>{setMenuOpen(false);setNotificationsOpen(value=>!value);}} onClose={()=>setNotificationsOpen(false)} notices={userNotifications}
            onRead={notice=>{const original=userNotifications.find(row=>row.id===notice.id);return original?markNotification(original):Promise.reject(new Error("اعلان در دسترس نیست."));}}
            onReadAll={markAllNotifications} onViewAll={()=>{setNotificationsOpen(false);setInboxOpen(true);}} formatDate={normalizeJalaliDate}/>
          <div className="top-date">
            <b>{today}</b>
            <span>کارخانه پرشین ارسا <small dir="ltr">EVOTEC</small></span>
            <time dir="ltr">{currentTime}</time>
            <small style={{display:clockReading.status==='fresh'?'none':'block',fontSize:9,lineHeight:1.3}} data-clock-status={clockReading.status}>{clockReading.status==='fresh'?'':displayClockLabel(clockReading)}</small>
          </div>
          <div className="top-actions">
            {hasExportableTable && permissionAllows(currentUser,activeView==='warehouse'?'warehouse:'+warehouseSection:activeView,'export') && activeView !== "reports" && (
              <button
                type="button"
                className="header-report no-print"
                onClick={() => void exportCurrentView()}
                title="خروجی جدول‌های همین صفحه به Excel"
              >
                Excel <span>⇩</span>
              </button>
            )}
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
                <small>{organizationalTitle||currentUser.roleTitle}</small>
              </div>
            </button>
          </div>
        </header>
        <div className="content" data-access-scope-root={activeView==='warehouse'?'warehouse:'+warehouseSection:activeView==='bom'&&activeBomTab==='tree'?'master-definitions':activeView}>
          {workbenchFocus.id&&workbenchFocus.view===view&&<div className="workbench-target-context" role="status"><span>{workbenchFocusState==="found"?"سند مرتبط با کارپوشه مشخص شده است.":workbenchFocusState==="missing"?"سند مرتبط در فهرست دریافت‌شده پیدا نشد؛ ممکن است وضعیت یا دسترسی آن تغییر کرده باشد.":"در حال یافتن سند مرتبط با کارپوشه…"}</span><button type="button" className="secondary" onClick={()=>void navigateTo("dashboard")}>بازگشت به کارهای من</button></div>}
          <NativeClientUpdate version={APP_VERSION} />
          <span className="navigation-announcer" role="status" aria-live="polite">{activeNavItem?.label}</span>
          {!activePlanningView && <PageContext item={activeNavItem} groupTarget={visibleNavItems.find(item=>item.group===activeNavItem?.group)?.id} notice={accessNotice} onNavigate={(view) => { void navigateTo(view, true); }} />}
          {!activePlanningView && isManualPlanningView && <div className="form-actions">{planningRefreshButton}</div>}
          {activePlanningView
            ? <PlanningWorkspace key={currentUser.id} view={activePlanningView} available={availablePlanningViews}
                plans={canOpenView("plan")?plans:[]} orders={canOpenView("work-orders")?productionOrders:[]}
                scope={planningScope} select={next=>void selectPlanningScope(next)} navigate={(next:PlanningView)=>void navigateTo(next)}
                notice={accessNotice} actions={isManualPlanningView?planningRefreshButton:undefined}
                suggestion={canSuggestInjection ? {
                  active:activeInjectionSuggestion,
                  open:()=>void navigateTo('material-needs',true,'suggestion'),
                  content:<Suspense fallback={sectionLoading}><InjectionWeeklySuggestion scope={planningScope}
                    userId={currentUser.id} confirmDiscard={confirmDiscardUnsavedChanges}/></Suspense>,
                } : undefined}>
                <Suspense fallback={sectionLoading}>{content}</Suspense>
              </PlanningWorkspace>
            : <Suspense fallback={sectionLoading}>{content}</Suspense>}
        </div>
        {inboxOpen&&<div className="notifications-inbox-overlay"><section ref={inboxDialog} className="panel notifications-inbox-dialog" role="dialog" aria-modal="true" aria-label="همهٔ اعلان‌ها"><button type="button" className="secondary" onClick={()=>setInboxOpen(false)}>بستن اعلان‌ها</button><NotificationsInbox key={currentUser.id} notices={userNotifications} onRead={notice=>markNotification(notice as UserNotification)} onReadAll={markAllNotifications} DatePicker={JalaliDatePicker}/></section></div>}
        {newNotification&&<aside className="in-app-notification" aria-live="polite"><button type="button" onClick={()=>{void markNotification(newNotification).catch(reason=>setNavigationNotice(reason instanceof Error?reason.message:"خواندن اعلان انجام نشد."));}}><b>{newNotification.title}</b><span>{newNotification.detail}</span><small>بازکردن مورد مرتبط</small></button><button type="button" aria-label="بستن اعلان تازه" onClick={()=>setNewNotification(null)}>×</button></aside>}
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
              className={isActiveNavItem(item.id,item.qcSection) ? "active" : ""}
              aria-current={isActiveNavItem(item.id,item.qcSection) ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigateTo(item.id);
              }}
            >
              <span>{item.icon}</span>
              <span className="mobile-nav-label">{item.label}</span>
              {unreadLabel(item.id)&&<UnreadNavDot label={unreadLabel(item.id)}/>}
              {item.id === "tasks" && <TaskNavBadges counters={taskNavCounters} compact />}
            </a>
          ))}
        </nav>
        {SHOW_ERP_ASSISTANT && <Suspense fallback={null}><ErpAssistantEntry /></Suspense>}
        {unsavedChangesDialog}
      </main></PushProvider></AppearanceProvider></FormDraftProvider>
  );
}
