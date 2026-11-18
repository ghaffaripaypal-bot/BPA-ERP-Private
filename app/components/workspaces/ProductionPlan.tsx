"use client";
import {usePlanningWorkspace} from '../PlanningWorkspace';
import {usePlanProgress} from '../usePlanProgress';
import {matchesPlanningScope} from '../../lib/planning-workspace.mjs';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState} from "../FormDraft";
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import {PlanningMaterialOverview} from '../PlanningMaterialOverview';
import {ProductionPlanShortage,useProductionPlanShortages} from '../ProductionPlanShortage';
import {planDeadline} from '../../lib/production-plan-deadline.mjs';
import {loadAlertSources} from '../../lib/alert-sources.mjs';
import {chartNumber,signedChartNumber} from '../../lib/report-chart.mjs';
import {ReportSourceLink} from '../../components/ReportSourceLink';
import LeaveEntitlement from '../../components/LeaveEntitlement';
import {VarianceOrderPicker} from '../../components/VarianceOrderPicker';
import type {EntitlementBalance} from '../../lib/leave-entitlement.mjs';
import {createPayrollResponseGate,payrollFormSnapshot} from "../../lib/payroll-response-state.mjs";
import {isDaneshDeferredLine} from '../../lib/assembly-label-handoff.mjs';
import {PHYSICAL_PACKAGING_VERSION,splitPhysicalPackaging} from '../../lib/physical-packaging-policy.mjs';
import {PAYROLL_INPUT_COLUMNS} from "../../lib/payroll-input-template.mjs";
import {ManagerDailyLog} from "../../sections/ManagerDailyLog";
import {loadWarehouseLedgerExport} from '../../lib/warehouse-ledger-export.mjs';
import {PAYROLL_MONEY_POLICY,PAYROLL_MONEY_COLUMNS,assertPayrollInputTemplate,assertPayrollRialHeaders} from "../../lib/payroll-money-unit.mjs";
import {readWarehouseLedgerFilters,writeWarehouseLedgerFilters,type WarehouseLedgerFilters} from '../../lib/warehouse-ledger-filters.mjs';
import {releaseCanReceive} from "../../lib/qc-receipt-policy.mjs";
import {PurchaseCatalogPicker} from "../../components/PurchaseCatalogPicker";
import {NewPasswordConditions} from "../../components/NewPasswordConditions";
import {ActiveSessions} from '../../components/ActiveSessions';
import {PersonnelIban} from "../../components/PersonnelIban";
import {dailyReportPolicy} from '../../lib/daily-report-policy.mjs';
import {flushSync} from "react-dom";
import {readLabelHandoff,packagingHandoffLines,calculateHandoffLabelQuantity} from '../../lib/assembly-label-handoff.mjs';
import {productionDeliveryPresentation} from '../../lib/production-delivery-presentation.mjs';
import {summarizeSupply} from '../../lib/production-supply-summary.mjs';
import {formatStockQuantity} from '../../lib/stock-quantity.mjs';
import {productionEntryAvailability} from "../../lib/production-entry-availability.mjs";
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {canReadFlowReport} from '../../lib/flow-report-policy.mjs';
import {PackagingReceiptPanel, type PackagingPendingReceipt} from '../../components/PackagingReceiptPanel';
import {InjectionMaterialDeliveryDialog} from "../../components/InjectionMaterialDeliveryDialog";
import {withStaplerPackagingRequirements} from "../../lib/stapler-packaging-rules.mjs";
import {calculatePackagingConsumption,packagingMaterialKind} from '../../lib/packaging-consumption.mjs';
import {downloadErpWorkbook} from '../../lib/erp-workbook.mjs';
import {InjectionPlanCards} from "../../components/InjectionPlanCards";
import {injectionProgramWindow} from "../../lib/injection-program-window.mjs";
import "../../injection-workspace.css";
import {WorkspaceHeading,WorkspaceSubnav,ActionButton} from "../../components/Workspace";
import "../../design-system.css";
import "../../reports-uiux.css";
import {CollectionFilterStatus} from '../../components/CollectionFilterStatus';
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {loadReportData,reportSources} from '../../lib/management-report-data.mjs';
import {createDisplayClock,observeDisplayFetch,bindDisplayClockLifecycle,displayClockLabel} from '../../lib/display-clock.mjs';
import type {DisplayClock,ClockReading,DisplayClockSample} from '../../lib/display-clock.mjs';
import {matchesPurchaseList,purchasePersonKey} from '../../lib/purchase-list-filters.mjs';
import {reportRangeError,inReportRange} from '../../lib/management-report-filters.mjs';
import {reportLabel,reportTimestamp} from '../../lib/report-labels.mjs';
import {formatReportInstant} from '../../lib/report-time.mjs';
import {ReportTable} from '../../components/ReportTable';
import {performanceStandards} from '../../lib/production-standards.mjs';
import DetailedAccessEditor from "../../components/DetailedAccessEditor";
import {permissionAllows} from "../../lib/access-policy.mjs";
import {leakTestParts,duplicateProductionOriginal,productionRecordStatus,productionRecordStatusLabels,supportActivities,disassemblyActivity,activityProducts,isSharedTrocar,sharedTrocarName,requestStockLabel} from '../../lib/production-activity.mjs';
import {GramWeightField,InjectionMachineMoldFields} from "../../components/InjectionEntryFields";
import {InjectionConsumptionFields} from '../../components/InjectionConsumptionFields';
import {InjectionColorDescriptions,InjectionStopsEditor,InjectionDailySummary} from "../../components/InjectionDailyFields";
import {InjectionStatsEditor} from '../../sections/InjectionStatsEditor';
import {IndependentProductionStatistics} from '../../sections/IndependentProductionStatistics';
import {RECORD_MODE_STATISTICS,canRecordIndependentStatistics,productionRecordModeForUser,isStatisticsRecord} from '../../lib/production-record-mode.mjs';
import {DuplicateProductionCancel,ProductionRecordEditor,ProductionEditHistory,PersonnelWorkRecords,ProductionConsumptionStatus,type ProductionConsumption} from '../../sections/ProductionEdits';
import {canBackgroundRefresh,installBackgroundRefresh} from "../../lib/background-refresh.mjs";
import {committedPurchase,mergeCommittedPurchases,purchaseSnapshotCaughtUp} from "../../lib/purchase-committed-state.mjs";
import {injectionPlansForTab} from '../../lib/injection-workflow-policy.mjs';
import {injectionOperationFetch,deadlineFetch} from '../../lib/injection-plan-client.mjs';
import {loadInitialSession} from '../../lib/session-startup.mjs';
import {FinanceAmounts,FinanceAmountForm,FinanceAmountSubmit,FinanceTransactionReview} from "../../components/FinanceAmounts";
import {DetailDrawer} from "../../components/DetailDrawer";
import {MonthlyRecordValue} from '../../components/MonthlyRecordValue';
import {CollectionTable} from "../../components/CollectionTable";
import {LazyDetails} from "../../components/LazyDetails";
import {readableError,statusText,traceText,installPersianValidation,tableSearchText} from "../../lib/ui-feedback.mjs";
import {advanceMatchesSearch,summarizePayrollAdvances} from "../../lib/payroll-advance.mjs";
import {moneyEdit,normalizeFinanceSearch} from "../../lib/money-input.mjs";
import {financeLedgerWindow} from "../../lib/finance-ledger-window.mjs";
import {DailyWorkReports,DailyReportReminder} from '../../sections/DailyWorkReports';
import {leaveCategoryLabels} from "../../lib/personnel-summary.mjs";
import {sortPersonnel,leaveBalanceLabel,LEAVE_DAY_MINUTES} from "../../lib/payroll-leave.mjs";
import {purchaseSmsNotice} from "../../lib/purchase-sms-result.mjs";
import {completeSmsTest} from "../../lib/sms-diagnostics.mjs";
import { reconcileFinanceRows } from "../../lib/finance-reconciliation.mjs";
import qcProductionSources from '../../data/qc-production-sources.json';
import {qcProductionChoices} from '../../lib/qc-entry.mjs';
import {Time24Picker} from '../../components/Time24Picker';
import {FormReview,focusReviewTarget,type FormIssue} from "../../components/FormReview";
import {refreshCommittedRecord,productionExitReview} from "../../lib/form-review.mjs";
import {formFingerprint,markFormSaved,requestFormContextChange,changeFormSelect,requestWorkspaceChange} from "../../lib/form-context.mjs";
import {installAppHistory,observeAppLocation,pushAppLocation,replaceAppLocation} from "../../lib/app-history.mjs";
import {purchaseReceiptQuantity,purchaseItemsReview,purchaseQuantity,purchaseProgress,purchaseReceiptDraft,purchaseDelayLabel} from "../../lib/purchase-form.mjs";
import {PurchaseProgress} from "../../components/PurchaseProgress";
import {PurchaseReceiptEditor,PurchaseReceiptReadback,type PurchaseReceiptState,type PurchaseReceiptInput,type PurchaseDelay} from "../../components/purchase-receipt";
import {PurchaseCleanroomCustody} from "../../components/PurchaseCleanroomCustody";
import {warehouseQuantity,warehouseFormReview,clearDeliveredDraft} from "../../lib/warehouse-form.mjs";
import {selectCleanroomRequests} from '../../lib/cleanroom-request-list.mjs';
import {warehouseCatalog} from '../../lib/warehouse-catalog.mjs';
import {qcSection, qcSections} from '../../lib/qc-workspace.mjs';
import {injectionStatusLabels,isInjectionExecutor} from '../../lib/injection-workflow-policy.mjs';
import {ProductionProgressReport} from '../../sections/ProductionProgressReport';
import {NotificationCenter} from "../../components/NotificationCenter";
import {RoleWorkbench,type WorkbenchTask} from "../../sections/RoleWorkbench";
import {workbenchTarget} from "../../lib/workbench-navigation.mjs";
import {AppearanceProvider,AppearanceSettings} from '../../components/Appearance';
import {PushProvider,PushPreferences} from '../../components/PushPreferences';
import {findVisibleWorkbenchTarget} from '../../lib/workbench-focus.mjs';
import {PurchaseAttachment} from "../../components/PurchaseAttachment";
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { isStaplerPilotProduct } from "../../lib/stapler-output.mjs";
import { productionPeriod, periodHasEnded, sameProductionMonth } from "../../lib/production-period.mjs";
import { containDialogFocus } from "../../lib/dialog-focus.mjs";
import { cleanroomMatches, validDelivery, deliveryReview } from "../../lib/cleanroom-matching.mjs";
import { PersonnelPicker } from "../../sections/PersonnelPicker";
import { helperMinutes, moduleLaborMinutes, moduleParticipants, laborSummary } from "../../lib/module-labor.mjs";
import { definitionRequest } from "../../lib/qc-definition-request.mjs";
import { displayDigits, reportFilterSummary } from "../../lib/display-format.mjs";
import {cleanroomProductionQuantity,cleanroomProductionReport,cleanroomReportSheets,cleanroomProductionLot} from '../../lib/cleanroom-production-report.mjs';
import { STAPLER_STAGES } from "../../lib/stapler-pilot.mjs";
import { roleAllowsView } from "../../lib/role-policy.mjs";
import { isQaOwner, QA_ROLE_TITLE } from "../../lib/qa-role.mjs";
import {planCalendarIssue,productionDateKey,OPEN_PURCHASE_STATES,OPEN_CLEANROOM_STATES} from '../../lib/factory-integrity.mjs';
import {canReadScopedKpis} from '../../lib/report-plan-scope-client.mjs';
import {LoginMethods,SmsLogin} from '../../components/LoginMethods';
import {SecondFactorPrompt,SecondFactorSettings} from '../../components/SecondFactor';
import {watchIdleSession} from '../../lib/idle-session.mjs';
import {BomCalculationWarning} from '../../components/BomCalculationWarning';
import {safeBomAmount} from '../../lib/bom-amount.mjs';
import { bomReadiness } from "../../lib/definition-readiness.mjs";
import { parseIntegerInput } from "../../lib/integer-input.mjs";
import { buildModuleContext, moduleReturnParts, moduleWasteParts, modulePartLabel, previousModuleSources, parseReturnDetails, updateDetailRow, qualityYield, belongsToModule as matchesBomModule } from "../../lib/module-context.mjs";
import {SupportWorkFields,emptySupportWork} from '../../components/SupportWorkFields';
import {
  FormEvent,
  Fragment,
  InputHTMLAttributes,
  lazy,
  ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { WorkBook } from "xlsx-js-style";
import {
  authoritativeInjectionMolds,
  isAssemblyPersonnel,
  modulesForProduct,
} from "../../data/factory-source-data";
import {
  commitSelectValue,
  filterSelectOptions,
  nextEnabledOptionIndex,
  normalizeSelectSearch,
  shouldUseSelectSearch,
} from "../../lib/select-search.mjs";
import {
  extractAttendanceBlockIdentity,
  isDailyLeaveStatus,
} from "../../lib/personnel-identity.mjs";
import {
  OFFICIAL_CRITERIA_GAP_MESSAGE,
  applyProductionEditorAction,
  choosePersonnelId,
  createProductionInspection,
  deriveProductionParameterStatus,
  resolveInProcessCriteria,
  validateProductionChildren,
} from "../../lib/production-inspection.mjs";
import type {
  ProductionInspectionRow,
  ProductionWasteRow,
} from "../../lib/production-inspection";
import type {FactoryUser,CatalogProduct,BomRevision,ProductionPlanRecord} from './WorkspaceTypes';
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {OperationFeedback,JalaliMonthPicker} from './WorkspacePrivate';


export function ProductionPlan({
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
  const planning=usePlanningWorkspace();
  const materialShortages=useProductionPlanShortages(plans);
  const canReadProgress=Boolean(planning&&["progress","ppc","reports"].some(view=>permissionAllows(currentUser,view,"view")));
  const planProgress=usePlanProgress(plans,canReadProgress);
  const [showForm, setShowForm] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const [focusedPlanId,setFocusedPlanId]=useState(()=>typeof window==='undefined'?'':new URLSearchParams(window.location.search).get("plan")||'');
  useEffect(()=>observeAppLocation(()=>setFocusedPlanId(new URLSearchParams(location.search).get("plan")||'')),[]);
  const focusedArchive=Boolean(focusedPlanId&&plans.some(plan=>plan.id===focusedPlanId&&plan.status==="closed"));
  useEffect(()=>{if(focusedArchive)setShowArchive(true);},[focusedArchive]);
  const focusedPlans=plans.filter(plan=>focusedPlanId ? plan.id===focusedPlanId : !planning || matchesPlanningScope(plan,planning.scope,planning.months));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedCode, setSavedCode] = useState("");
  const [planLines, setPlanLines] = useDraftState('production-plan', "planLines", [
    { key: "line-1", productId: "", targetCount: "", priority: "normal" },
  ]);
  const planLineSequence = useRef(1);
  const activePlans = focusedPlans.filter((plan) => plan.status !== "closed");
  const archivedPlans = focusedPlans.filter((plan) => plan.status === "closed");
  const latestPlan = activePlans[0];
  const today = new Date();
  const due = new Date(today);
  due.setDate(due.getDate() + 30);
  const activeProducts = products.filter((product) =>
    Boolean(product.isActive),
  );
  const canCreatePlan =
    (currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser) ||
      /برنامه.?ریزی/.test(currentUser.roleTitle)) &&
    userCan(currentUser, "plan", "record");
  const canEditPlan =
    (currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser) ||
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
            productId: line.productId,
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
      markFormCommitted(formElement);formElement.reset();
      setPlanLines([
        {
          key: `line-${++planLineSequence.current}`,
          productId: "",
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

  const correctBatchMonth=async(plan:ProductionPlanRecord)=>{
    const batchCode=plan.planBatchCode||plan.planCode;
    const values=await openDialog({draftId:`production-plan-month:${batchCode}`,title:`اصلاح ماه برنامه ${batchCode}`,description:'ماه همهٔ ردیف‌های همین برنامه اصلاح می‌شود؛ شناسه‌ها، هدف‌ها و سوابق تولید حفظ می‌شوند. ماه بسته‌شده قابل تغییر مستقیم نیست.',confirmLabel:'ثبت اصلاح ماه با سابقه',fields:[{name:'planMonth',label:'ماه و سال درست، مانند مهر 1405',required:true},{name:'reason',label:'علت اصلاح ماه',type:'textarea',required:true}]});
    if(!values)return;setSaving(true);setError('');
    try{const r=await fetch('/api/production-plans',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'correct-batch-month',batchCode,expectedMonth:plan.planMonth,...values})});const result=await r.json();if(!r.ok)throw Error(result.error);markFormCommitted(values);await onChanged();setSavedCode(`ماه برنامه ${batchCode} اصلاح شد؛ سابقهٔ تغییر ثبت شد.`);}catch(e){setError(readableError(e));}finally{setSaving(false);}
  };

  const editPlan = async (plan: ProductionPlanRecord) => {
    const values = await openDialog({
      draftId:`production-plan-edit:${plan.id}`,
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
      markFormCommitted(values);setSavedCode(`اصلاح ${plan.planCode}`);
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
          : planDeadline(plan.dueDate,materialShortages.today).overdue===true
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

  const listSummary = <section className="kpi-grid plan-kpis">
        <article className="kpi-card">
          <span>تعداد برنامه‌های ثبت‌شده</span>
          <strong>{loading ? "در حال دریافت…" : loadError ? "نامشخص" : formatNumber(plans.length)}</strong>
          <small>بدون داده نمایشی</small>
        </article>
        <article className="kpi-card">
          <span>ماه آخرین برنامه</span>
          <strong className="plan-text-value">
            {latestPlan?.planMonth || "—"}
          </strong>
          <small>
            {latestPlan
              ? `شروع ${displayDigits(normalizeJalaliDate(latestPlan.startDate))}`
              : "—"}
          </small>
        </article>
        <article className="kpi-card">
          <span>مهلت پایان</span>
          <strong className="plan-text-value">
            {latestPlan ? displayDigits(normalizeJalaliDate(latestPlan.dueDate)) : "—"}
          </strong>
          <small>{latestPlan ? "در انتظار ساخت دستور تولید" : "—"}</small>
        </article>
      </section>;

  return (
    <section>
      {focusedPlanId&&<p className="notice" role="status">{focusedPlans.length?"برنامه انتخاب‌شده از پیوند منبع":"شناسه برنامه در داده‌های مجاز یافت نشد"} · <bdi>{focusedPlanId}</bdi> <button type="button" className="secondary" onClick={()=>{const url=new URL(location.href);url.searchParams.delete("plan");if(pushAppLocation(window.history.state,"",url.pathname+url.search))setFocusedPlanId('');}}>نمایش همه برنامه‌ها</button></p>}
      <div className="welcome-row compact">
        <div>
          {planning ? <h2>برنامهٔ ماهانه</h2> : <h1>برنامه تولید ماهانه</h1>}
          <details className="planning-guide">
            <summary>مبنای کسری و سررسید</summary>
            <p className="muted">کسری ماهانه بر پایهٔ BOM، موجودی انبارهای فعال و پیش‌تولید مستند است. برنامه در سررسید خودکار بسته نمی‌شود و مهلت آن با ثبت سابقه قابل تمدید است.</p>
          </details>
        </div>
        <div className="page-actions no-print">
          <button
            className="secondary"
            onClick={exportPlans}
            disabled={!plans.length}
          >
            خروجی Excel
          </button>
          <button className="secondary" type="button" onClick={materialShortages.retry} disabled={materialShortages.loading}>تازه‌سازی کسری قطعات</button>
          <button
            className="secondary"
            onClick={() => void authorizedPrint()}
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
        <DraftForm draftId={'production-plan'} className="panel production-plan-form" onSubmit={submit}>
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
                <b>{formatNumber(index + 1)}</b>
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
          {error && <div className="form-error">{readableError(error)}</div>}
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
        </DraftForm>
      )}

      {planning ? <details className="planning-guide">
        <summary>آمار فهرست و آخرین برنامه</summary>
        {listSummary}
      </details> : listSummary}

      {planning ? <PlanningMaterialOverview
        plans={activePlans} summaries={materialShortages.plans} loading={materialShortages.loading}
        error={materialShortages.error} today={materialShortages.today} loadingPlans={loading} planError={loadError}
        onRetry={()=>{onRetry();materialShortages.retry();}}
        onPreview={planning.available.includes('work-orders')?()=>planning.navigate('work-orders'):undefined}
        Table={CollectionTable}
        progress={canReadProgress?plan=>{
          const declared=planProgress.totals.get(plan.id)?.completed;
          const known=!planProgress.loading&&!planProgress.error&&declared!==undefined&&Number.isSafeInteger(declared)&&declared>=0;
          return <details><summary>پیشرفت ثبت‌شده</summary><small className="table-subline">تولید ثبت‌شده: {known?formatNumber(declared):'نامشخص'}</small><small className="table-subline">مانده: {known?formatNumber(Math.max(0,plan.targetCount-declared)):'نامشخص'}</small>{planProgress.error&&<button type="button" className="secondary" onClick={planProgress.retry}>تلاش دوباره برای آمار</button>}</details>;
        }:undefined}
        renderActions={canEditPlan?plan=><details className="row-menu"><summary>اقدامات برنامه</summary><div className="page-actions">
          <button type="button" className="row-edit" onClick={()=>void editPlan(plan)}>{planDeadline(plan.dueDate,materialShortages.today).overdue?'تمدید / اصلاح':'ویرایش با سابقه'}</button>
          {planCalendarIssue(plan)&&<button type="button" className="secondary" disabled={saving} onClick={()=>void correctBatchMonth(plan)}>اصلاح ماه برنامه</button>}
          <button type="button" className="row-delete" onClick={()=>void closePlan(plan)}>بستن برنامه</button>
        </div></details>:undefined}
      /> : <>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>برنامه‌های فعال تولید</h3>

          </div>
          <span className={`badge ${activePlans.length ? "green" : "neutral"}`}>
            {loading
              ? "در حال دریافت…"
              : `${formatNumber(activePlans.length)} ردیف فعال`}
          </span>
        </div>
        <div className="responsive-table">
          {canReadProgress&&planProgress.error&&<p role="status">{planProgress.error} <button type="button" className="secondary" onClick={planProgress.retry}>تلاش دوباره برای آمار</button></p>}
          <CollectionTable label="برنامه‌های تولید" loading={loading} error={loadError}>
            <thead>
              <tr>
                <th>کد برنامه / ردیف</th>
                <th>ماه / محصول</th>
                <th>هدف</th>
                {canReadProgress&&[<th key="completed">تولید ثبت‌شده</th>,<th key="remaining">مانده</th>]}
                <th title="مرتب‌سازی این ستون بر اساس مهلت پایان برنامه است">کسری قطعات / مهلت پایان</th>
                <th>بازه برنامه</th>
                <th>وضعیت</th>
                {canEditPlan && <th>اقدام</th>}
              </tr>
            </thead>
            <tbody>
              {activePlans.length ? (
                activePlans.map((plan) => {
                  const overdue = planDeadline(plan.dueDate,materialShortages.today).overdue===true;
                  const declared = planProgress.totals.get(plan.id)?.completed;
                  const completed = planProgress.loading || planProgress.error || declared===undefined || !Number.isSafeInteger(declared) || declared<0 ? undefined : declared;
                  return (
                    <tr key={plan.id} data-workbench-record={plan.id} tabIndex={-1}>
                      <td>
                        <b><bdi>{plan.planBatchCode || plan.planCode}</bdi></b>
                        <details>
                          <summary>مشخصات برنامه</summary>
                          <small className="table-subline"><bdi>{plan.planCode}</bdi></small>
                          <small className="table-subline">ثبت‌کننده: {plan.createdByName || "ثبت نشده"}</small>
                          <small className="table-subline">{plan.planBatchCode?"ردیف برنامهٔ دوره‌ای":"برنامهٔ تک‌محصولی"}</small>
                        </details>
                      </td>
                      <td>
                        <b>{plan.productName}</b>
                        <small className="table-subline">
                          {displayDigits(plan.planMonth)}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      {canReadProgress&&[
                        <td key="completed">{completed===undefined?"نامشخص":formatNumber(completed)}</td>,
                        <td key="remaining">{completed===undefined?"نامشخص":formatNumber(Math.max(0,plan.targetCount-completed))}</td>,
                      ]}
                      <td data-sort-value={planDeadline(plan.dueDate,materialShortages.today).date}><ProductionPlanShortage dueDate={plan.dueDate} today={materialShortages.today} summary={materialShortages.plans.get(plan.id)} loading={materialShortages.loading} loadingMessage={materialShortages.loadingMessage} error={materialShortages.error}/></td>
                      <td>
                        {displayDigits(normalizeJalaliDate(plan.startDate))}
                        <small className="table-subline">
                          تا {displayDigits(normalizeJalaliDate(plan.dueDate))}
                        </small>
                      </td>
                      <td>
                        <span
                          className={`status ${overdue ? "pending" : "active"}`}
                        >
                          {overdue ? "سررسید گذشته" : "فعال"}
                        </span>
                        {plan.productionOrderCount===0&&<small className="table-subline status pending" role="status" data-plan-order-warning>بدون دستور تولید؛ صدور دستور را بررسی کنید.</small>}
                      </td>
                      {canEditPlan && (
                        <td>
                          <details className="row-menu"><summary>اقدامات برنامه</summary><div className="page-actions">
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => void editPlan(plan)}
                            >
                              {overdue ? "تمدید / اصلاح" : "ویرایش با سابقه"}
                            </button>{planCalendarIssue(plan)&&<button type="button" className="secondary" disabled={saving} onClick={()=>void correctBatchMonth(plan)}>اصلاح ماه برنامه</button>}
                            <button
                              type="button"
                              className="row-delete"
                              onClick={() => void closePlan(plan)}
                            >
                              بستن برنامه
                            </button>
                          </div></details>
                        </td>
                      )}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={(canEditPlan ? 7 : 6)+(canReadProgress?2:0)} className="empty-cell">
                    برنامه فعالی وجود ندارد.
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>
      </>}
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
            <CollectionTable label="برنامه‌های تولید" loading={loading} error={loadError}>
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
                    <tr key={plan.id} data-workbench-record={plan.id} tabIndex={-1}>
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
                          {displayDigits(plan.planMonth)}
                        </small>
                      </td>
                      <td>{formatNumber(plan.targetCount)}</td>
                      <td>
                        {displayDigits(normalizeJalaliDate(plan.startDate))}
                        <small className="table-subline">
                          تا {displayDigits(normalizeJalaliDate(plan.dueDate))}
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
            </CollectionTable>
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
