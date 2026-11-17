"use client";
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {OrderPlanScenario,OrderPlanShortage,useProductionPlanShortages} from '../ProductionPlanShortage';
import {usePlanningWorkspace} from '../PlanningWorkspace';
import {matchesPlanningScope} from '../../lib/planning-workspace.mjs';
import {DraftForm,useDraftState} from "../FormDraft";
import {formatLocalNumber} from '../../lib/locale-format.mjs';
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
import {isFactoryManager} from '../../lib/system-access.mjs';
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
import {installAppHistory,pushAppLocation,replaceAppLocation} from "../../lib/app-history.mjs";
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
import type {FactoryUser,CatalogProduct,BomRevision,BomLine,ProductionPlanRecord,ProductionOrder} from './WorkspaceTypes';
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {OperationFeedback,catalogProductForPlan} from './WorkspacePrivate';


export function ProductionOrdersView({
  loading=false, loadError="", onRetry,
  currentUser,
  users,
  plans,
  products,
  revisions,
  lines,
  orders,
  onChanged,
  onOpenProduction,
}: {
  loading?: boolean; loadError?: string; onRetry?: () => void;
  currentUser: FactoryUser;
  users: FactoryUser[];
  plans: ProductionPlanRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  orders: ProductionOrder[];
  onChanged: () => Promise<void>;
  onOpenProduction?: (orderId: string) => void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const orderFormRef=useRef<HTMLFormElement>(null);
  const planning = usePlanningWorkspace();
  const activePlans = plans.filter((plan) => plan.status === "active");
  const [selectedPlanId, setSelectedPlanId] = useDraftState('production-order', "selectedPlanId", "");
  const [selectedBomRevisionId, setSelectedBomRevisionId] = useDraftState('production-order', "selectedBomRevisionId", "");
  const [saving, setSaving] = useState(false);
  const [previewTargetCount, setPreviewTargetCount] = useState<number|null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedPlan =
    activePlans.find((plan) => plan.id === selectedPlanId);
  const selectedProduct = catalogProductForPlan(
    products,
    selectedPlan?.productName || "",
  );
  const matchingRevisions = revisions
    .filter((revision) => revision.productId === selectedProduct?.id&&['active','available'].includes(revision.status)&&lines.some(line => line.bomRevisionId === revision.id))
    .sort((a, b) => Number(b.status==='active')-Number(a.status==='active')||b.revisionNo - a.revisionNo);
  const selectedBomRevision = matchingRevisions.find(revision => revision.id === selectedBomRevisionId);
  useEffect(() => {
    if (selectedBomRevisionId && !selectedBomRevision) setSelectedBomRevisionId("");
  }, [selectedBomRevisionId, selectedBomRevision]);
  const allocatedCount = orders.filter(order => order.planId === selectedPlan?.id && order.status !== "cancelled").reduce((sum, order) => sum + Number(order.targetCount || 0), 0);
  const remainingCount = Math.max(0, Number(selectedPlan?.targetCount || 0) - allocatedCount);
  const canCreate =
    (/مدیر تولید|برنامه.?ریزی/.test(currentUser.roleTitle) || isQaOwner(currentUser)) &&
    userCan(currentUser, "work-orders", "record");
  const shortageRevision=useMemo(()=>({selectedPlanId,plans,orders}),[selectedPlanId,plans,orders]);
  const hasPlanSection = planning?.available.includes("plan");
  const hasSupplySection = planning?.available.includes("material-needs");
  const shortages=useProductionPlanShortages(shortageRevision,!hasPlanSection&&canCreate&&Boolean(selectedPlan));
  const canClose = userCan(currentUser, "work-orders", "record") &&
    (/مدیر تولید|برنامه.?ریزی|سرپرست تولید|کمک.?سرپرست تولید/.test(
      currentUser.roleTitle,
    ) || isQaOwner(currentUser));
  const canViewAll = canCreate || (isFactoryManager(currentUser) && permissionAllows(currentUser, "work-orders", "view"));
  const authorizedOrders = canViewAll
    ? orders
    : orders.filter(order => order.responsibleName === currentUser.displayName && order.status === "released");
  const visibleOrders = planning
    ? authorizedOrders.filter(order => matchesPlanningScope(order,planning.scope,planning.months))
    : authorizedOrders;
  const planChoices = planning
    ? activePlans.filter(plan => plan.id === selectedPlanId || matchesPlanningScope(plan,planning.scope,planning.months))
    : activePlans;
  const executors = users.filter(
    (person) =>
      Boolean(person.isActive) &&
      /سرپرست تولید|کمک.?سرپرست تولید/.test(person.roleTitle),
  );
  const workOrderSetupIssue = !activePlans.length
    ? "برای ثبت ابلاغ، ابتدا یک برنامه ماهانه فعال ثبت یا فعال کنید."
    : !selectedProduct
      ? "محصول برنامه در فهرست محصول‌ها پیدا نشد؛ ابتدا تعاریف محصول را تکمیل کنید."
      : !matchingRevisions.length
        ? "برای محصول انتخاب‌شده BOM فعال تعریف نشده است؛ ابتدا BOM را تکمیل و فعال کنید."
        : !executors.length
          ? "برای ابلاغ، حداقل یک سرپرست یا کمک‌سرپرست تولیدِ فعال لازم است."
          : "";
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading || loadError || saving) return;
    if (!selectedPlan) { setError("ابتدا برنامه ماهانه را انتخاب کنید."); return; }
    if (!selectedBomRevision) { setError("BOM مصرفی معتبر را از فهرست فعلی انتخاب کنید."); return; }
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await operationFetch("/api/production-orders", {
        method: "POST",
        signal: AbortSignal.timeout(20000),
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
      },currentUser.id);
      const data = (await response.json()) as {
        order?: ProductionOrder;
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "ثبت دستور تولید انجام نشد.");
      setMessage(`دستور ${data.order?.orderCode || "جدید"} ثبت شد.`);
      markFormCommitted(formElement);formElement.reset();
      setSelectedBomRevisionId("");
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
  const changeOrderBom = async (order: ProductionOrder) => {
    if (loading || loadError) return;
    if (!order.canChangeBom || currentUser.id !== "usr-milad-zamani") return;
    const oldRevision = revisions.find(row => row.id === order.bomRevisionId);
    const next = revisions.filter(row => row.productId === oldRevision?.productId && row.status === "active" && row.id !== order.bomRevisionId);
    if (next.length !== 1) {setError("ابتدا نسخهٔ جدید و فعال BOM همین محصول را با علت تأیید مدیر بسازید؛ سپس دستور شروع‌نشده را به آن متصل کنید.");return;}
    const values = await openDialog({draftId:`production-order-bom:${order.id}`,title:"استثنای تغییر BOM دستور شروع‌نشده",description:`${order.orderCode} از نسخه ${order.bomRevisionNo} به ${next[0].bomName || `نسخه ${next[0].revisionNo}`} منتقل می‌شود؛ تعداد، تاریخ و سوابق تولید تغییر نمی‌کنند.`,confirmLabel:"تأیید مدیر و تغییر نسخه",fields:[{name:"changeReason",label:"علت استثنا",required:true,type:"textarea"}]});
    if (!values?.changeReason.trim()) return;
    setError("");setMessage("");
    try {
      const response=await fetch("/api/production-orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"change-bom",id:order.id,bomRevisionId:next[0].id,expectedBomRevisionId:order.bomRevisionId,changeReason:values.changeReason.trim()})});
      const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error || "تغییر نسخه انجام نشد.");
      markFormCommitted(values);setMessage("نسخهٔ دستور با تأیید مدیر و ثبت علت در تاریخچه تغییر کرد.");await onChanged();
    } catch(error){setError(error instanceof Error?error.message:"تغییر نسخه انجام نشد.");}
  };
  const closeOrder = async (id: string) => {
    if (loading || loadError) return;
    const values = await openDialog({
      draftId:`production-order-complete:${id}`,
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
    markFormCommitted(values);setMessage(`انجام ابلاغ با تاریخ ${completedDate} ثبت شد.`);
    await onChanged();
  };
  return (
    <section>
      <DataFeedback loading={loading} error={loadError} onRetry={onRetry} label="برنامه و ابلاغ تولید"/>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">
            تبدیل برنامه ماهانه به ردیف‌های اجرایی توسط PPC
          </p>
          {planning ? <h2>ابلاغ برنامهٔ تولید</h2> : <h1>برنامه اجرایی تولید</h1>}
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
      {canCreate && <OperationRecovery endpoint="/api/production-orders" userId={currentUser.id} title="نتیجهٔ ابلاغ قبلی" onResolved={async (result)=>{
        if(result.status!=='committed')return;
        const form=orderFormRef.current;
        if(form){markFormCommitted(form);form.reset();}
        setSelectedBomRevisionId('');setError('');
        await onChanged();
      }}/>}
      {canCreate && (
        <DraftForm ref={orderFormRef} draftId={'production-order'} className="panel production-plan-form production-order-form" onSubmit={submit}>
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
                onChange={(event) => { setSelectedPlanId(event.target.value); setSelectedBomRevisionId(""); }}
                required
              >
                <option value="">انتخاب برنامه</option>
                {planChoices.map((plan) => (
                  <option value={plan.id} key={plan.id}>
                    {plan.productName} · {displayDigits(plan.planMonth)} · هدف{" "}
                    {formatNumber(plan.targetCount)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              BOM مصرفی
              <select
                name="bomRevisionId"
                value={selectedBomRevision?.id || ""}
                onChange={(event) => setSelectedBomRevisionId(event.target.value)}
                required
                disabled={!matchingRevisions.length}
              >
                <option value="">
                  {matchingRevisions.length ? "انتخاب BOM" : "BOM تعریف نشده"}
                </option>
                {matchingRevisions.map((revision) => (
                  <option value={revision.id} key={revision.id}>
                    {revision.bomName || "BOM"} · {revision.notes?.trim() || "توضیحات ثبت نشده"}
                  </option>
                ))}
              </select>
            </label>
            <JalaliDatePicker
              label="تاریخ برنامه‌ریزی‌شدهٔ اجرا"
              name="workDate"
              defaultValue={toJalaliString(new Date())}
            />
            <p className="form-hint">این تاریخ برنامه است؛ تولید زودتر مجاز است و تاریخ واقعی در آمار تولید ثبت می‌شود.</p>
          </div>
          <div className="fields two">
            <label htmlFor="production-order-target-count">
              تعداد این ابلاغ
              <IntegerInput
                id="production-order-target-count"
                max={remainingCount}
                name="targetCount"
                onParsedValueChange={setPreviewTargetCount}
                min={1}
                placeholder="مثلاً ۲٬۵۰۰"
                required
              />
              <small>ابلاغ‌شده: {formatNumber(allocatedCount)} · مانده قابل ابلاغ: {formatNumber(remainingCount)}</small>
            </label>
            <label>
              مجری تولید
              <select
                name="responsibleName"
                defaultValue={
                  executors.find((person) => person.id === "usr-yazdan")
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
          {selectedPlan && selectedBomRevision && previewTargetCount !== null && previewTargetCount <= remainingCount &&
            <OrderPlanScenario key={JSON.stringify([selectedPlan.id,selectedBomRevision.id,previewTargetCount])} planId={selectedPlan.id} bomRevisionId={selectedBomRevision.id} targetCount={previewTargetCount} revision={shortageRevision}/>}
          {selectedPlan && selectedBomRevision && previewTargetCount !== null && previewTargetCount > remainingCount &&
            <p className="form-hint">تعداد واردشده بیشتر از ماندهٔ قابل ابلاغ است.</p>}
          {selectedPlan && selectedBomRevision && previewTargetCount === null && remainingCount > 0 &&
            <p className="form-hint">برای دیدن کسری همین ابلاغ، تعداد آن را وارد کنید.</p>}
          {selectedPlan && !hasPlanSection && <OrderPlanShortage dueDate={selectedPlan.dueDate} today={shortages.today} summary={shortages.plans.get(selectedPlan.id)} loading={shortages.loading} loadingMessage={shortages.loadingMessage} error={shortages.error} onRefresh={shortages.retry} bomChanged={Boolean(selectedBomRevisionId&&selectedBomRevisionId!==selectedPlan.bomRevisionId)}/>}
          {selectedBomRevision && (
            <section className="panel production-preview" dir="rtl" data-selected-bom-preview aria-label="شرح BOM مصرفی انتخاب‌شده" aria-live="polite">
              <div className="panel-head">
                <h3>ترکیب مصرفی این ابلاغ</h3>
                <span className="revision-chip">نسخه {formatNumber(selectedBomRevision.revisionNo)} · {selectedBomRevision.status === "active" ? "فعال" : "قابل انتخاب"}</span>
              </div>
              <p><b>{selectedBomRevision.bomName || "بدون نام"}</b></p>
              <p className="form-hint">منبع: {selectedBomRevision.sourceName || "در تعریف BOM ثبت نشده"}</p>
              <p className="form-hint">مقادیر زیر عین ردیف‌های این نسخه و به‌ازای مبنای تعریف‌شده در BOM هستند؛ مقدار کل ابلاغ نیستند. همین نسخه با ثبت ابلاغ ثابت می‌شود.</p>
              <div className="production-preview-table-wrap">
                <table className="production-preview-table" aria-label="اقلام ترکیب مصرفی">
                  <thead><tr><th scope="col">قطعه</th><th scope="col">بخش</th><th scope="col">مقدار پایه</th><th scope="col">واحد</th></tr></thead>
                  <tbody>{lines.filter(line => line.bomRevisionId === selectedBomRevision.id).map(line => (
                    <tr key={line.id}>
                      <th scope="row">{line.itemName}{line.itemCode && <small className="table-subline"><bdi dir="ltr">{line.itemCode}</bdi></small>}</th>
                      <td>{line.section || '—'}</td><td><bdi>{displayDigits(line.quantity)}</bdi></td><td>{line.unit || '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          )}
          <label className="full-field note-field">
            توضیحات ابلاغ
            <textarea
              name="notes"
              placeholder="اولویت، شیفت یا توضیح اجرایی PPC"
            />
          </label>
          {workOrderSetupIssue && (
            <p className="form-hint" role="status">
              {workOrderSetupIssue}
            </p>
          )}
          <OperationFeedback error={error} message={message} />
          <div className="form-actions">
            <button
              className="primary"
              disabled={
                saving ||
                loading || Boolean(loadError) ||
                !activePlans.length ||
                !matchingRevisions.length ||
                !executors.length
              }
            >
              {saving ? "در حال ثبت…" : "ثبت و ابلاغ به مجری"}
            </button>
          </div>
        </DraftForm>
      )}
      {!canCreate && <OperationFeedback error={error} message={message} />}
      {canCreate && hasSupplySection && <button type="button" className="secondary" onClick={()=>planning?.navigate("material-needs")}>کسری مواد ابلاغ‌ها و اولویت تأمین</button>}
      {canCreate && !hasSupplySection && <fieldset disabled={loading || Boolean(loadError)} style={{border:0,padding:0,margin:0,minWidth:0}} onSubmitCapture={event=>{if(loading || loadError){event.preventDefault();event.stopPropagation();}}}><ProductionSupplyPanel DatePicker={JalaliDatePicker} refreshToken={orders}/></fieldset>}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>{canViewAll ? "ابلاغ‌های ثبت‌شده" : "ابلاغ‌های اجرایی من"}</h3>
            <p>
              {canViewAll
                ? "هر ابلاغ تا ثبت انجام واقعی باز می‌ماند؛ ابلاغ‌های بسته در آرشیو پرونده تولید هستند."
                : "فقط ابلاغ‌های بازِ خودتان دیده می‌شود؛ ریز BOM فقط برای مشاهده است."}
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(visibleOrders.length)} ابلاغ
          </span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>کد ابلاغ</th>
                <th>برنامه / تولید واقعی</th>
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
                  const orderRevision = revisions.find(revision => revision.id === order.bomRevisionId && revision.revisionNo === order.bomRevisionNo);
                  const timing = !order.completedDate
                    ? ""
                    : order.completedDate === order.workDate
                      ? "طبق برنامه"
                      : order.completedDate < order.workDate
                        ? "زودتر از برنامه"
                        : "دیرتر از برنامه";
                  return (
                    <tr key={order.id} data-workbench-record={order.id} tabIndex={-1}>
                      <td>
                        <b>{<bdi dir="ltr">{order.orderCode}</bdi>}</b>
                        <small className="table-subline">
                          {order.planCode}
                        </small>
                      </td>
                      <td>برنامه: {displayDigits(order.workDate)}<small className="table-subline">{order.actualStartDate?`شروع واقعی: ${displayDigits(order.actualStartDate)} · آخرین تولید: ${displayDigits(order.actualLastDate||order.actualStartDate)}`:'آمار تولید ثبت نشده'}</small></td>
                      <td>{order.productName}</td>
                      <td>
                        <b>{orderRevision?.bomName || "مرجع BOM در فهرست فعلی یافت نشد"}</b>
                        {orderRevision && <small className="table-subline">منبع: {orderRevision.sourceName || "در تعریف BOM ثبت نشده"}</small>}
                        <details>
                          <summary>اقلام مصرفی · نسخه {formatNumber(order.bomRevisionNo)}</summary>
                          <ul className="bom-preview">
                            {lines
                              .filter(
                                (line) =>
                                  line.bomRevisionId === order.bomRevisionId,
                              )
                              .map((line) => (
                                <li key={line.id}>
                                  {line.itemName} · {displayDigits(line.quantity)}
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
                          <div className="row-actions">
                            {order.canChangeBom && currentUser.id === "usr-milad-zamani" && <button type="button" className="secondary" disabled={loading || Boolean(loadError)} onClick={()=>void changeOrderBom(order)}>استثنای تغییر BOM</button>}
                            {onOpenProduction && <button type="button" className="secondary" disabled={loading || Boolean(loadError)} onClick={() => onOpenProduction(order.id)}>بازکردن فرم تولید</button>}
                            {canClose ? (
                              <button
                                type="button"
                                className="row-edit"
                                disabled={loading || Boolean(loadError)}
                                onClick={() => void closeOrder(order.id)}
                              >
                                ✓ ثبت انجام
                              </button>
                            ) : (
                              <span className="status active">در اجرا</span>
                            )}
                          </div>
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
          </SortableTable>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}
