"use client";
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
import type {View,ActionDialogField,ActionDialogOptions,MasterDefinition,ModuleRecord,FactoryUser,RolePermission,ChatMode,BackupHistory,PersonnelRecord,WorkShift,PayrollEntry,AttendanceRecord,PersonnelLeave,PayrollAdvance,PayrollImportBatch,FinanceAccount,FinanceTransaction,ApiToken,AuditEvent,MaintenanceCount,Warehouse,InventoryItem,PackagingStockItem,CleanroomStockItem,InventoryCatalogItem,InventoryMovement,InventoryCardex,TransferPermissions,WarehousePermissions,WarehouseAccess,InventoryCount,InventoryCountLine,InventoryCountHistory,ConsumptionVarianceOrder,ConsumptionVarianceRow,ConsumptionVarianceReport,CatalogProduct,BomRevision,BomLine,FormCorrection,PurchaseRequest,SmsRelayRequest,PurchaseHistory,WarehouseTransfer,QualityRelease,QcTemplateItem,QcTemplate,ProductionCriteriaTemplate,QcInspectionResult,QcInspection,NonconformityHistory,Nonconformity,NcrPerson,MonthlyReportRow,MonthlyReport,MonthlyClosing,MonthlyClosingHistory,UserNotification,InjectionWeeklyPlan,InjectionMaterial,InjectionMaterialRequest,ProductionPlanRecord,ProductionOrder,CleanroomRequestLine,CleanroomMaterialRequest,CleanroomRequestHistory,PackagingSource,PackagingConsumption,PackagingBatch,SterileDispatch,LotTraceEvent,LotTrace,WorkflowRecord,ProductionPersonnel,NavGroup,IntegerInputProps,PerformanceStandard,PayrollTab,DailyFormTab,InjectionTab,IssuedMaterialOrder,MaterialNeedsSnapshot,ActionAlert,ManagementReportTab} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,formatNumber,navItems,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory,useActionDialog,userCan,ProductionSupplyPanel,JalaliDatePicker,DataFeedback,readApiJson,userVisibleViews,allowedWorkflowTypes,normalizeJalaliDate,UserAvatar,XLSX,ActionDialog,toJalaliString,findGregorianDate,jalaliMonths,jalaliWeekdays,roleVisibleViews,IntegerInput,jalaliParts,jalaliDateCache,persianDateFormatter} from './WorkspaceShared';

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
    signal: AbortSignal.timeout(30000),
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

export const workflowTabs: {
  id: WorkflowRecord["formType"];
  label: string;
  step: string;
}[] = [
  { id: "production", label: "ثبت تولید روزانه", step: "۱" },
  { id: "injection", label: "ثبت تزریق روزانه", step: "۲" },
];

export function formatJalaliDateTime(value: string) {
  if (!value) return "—";
  if (/^(?:13|14)\d{2}[/-]\d{2}[/-]\d{2}/.test(value))return displayDigits(value.replaceAll("-", "/"));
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
      const checked = safeBomAmount(line, catalogItems);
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
