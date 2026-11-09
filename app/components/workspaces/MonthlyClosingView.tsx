"use client";
import {DraftForm,useDraftState,useDraftActions} from '../FormDraft';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {authorizedPrint} from '../../lib/access-output-client.mjs';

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
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {QcSourceImport,AuditReport,ManualAttendance,BankReconciliationPanel,FinanceCounterpartyPicker,FinanceCounterpartiesPanel,PhysicalPackagingPanel,SterileCasePanel,AssemblyOpeningStock,ComponentProcessing,FlowReconciliationReport,ReadyProductPackaging,InjectionBatchForm,CatalogIdentityPanel,PersonnelSummary,ProductionKpiScopePanel,OperationFeedback,maintenanceTableLabels,emptyProductionInspection,isOperationalQcTemplate,useMasterDefinitions,moldOptions,injectionMaterials,colorOptions,scrapReasonOptions,partsForModule,catalogProductForPlan,qcChecklist,MAX_ATTACHMENT_BYTES,uploadPrivateAttachment,deliverSignedSmsRelay,workflowTabs,formatJalaliDateTime,jalaliMonthHasEnded,jalaliDateRange,PayrollPeriodPicker,JalaliMonthPicker,OperationDetails,effectiveWorkMinutes,parseBomQuantity,bomLineUnit,normalizeMaterialKey,normalizeMaterialUnit,convertMaterialQuantity,calculateMaterialNeeds,isPackagingBomLine} from './WorkspacePrivate';


export function MonthlyClosingView({ onChanged }: { onChanged: () => Promise<void> }) {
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
        reportError?: string;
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
      setError(data.reportError || "");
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
    (row) => sameProductionMonth(row.planMonth, selectedMonth),
  );
  const submitClose = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!report) return;
    setSaving(true);
    setError("");
    setMessage("");
    const formElement=event.currentTarget,form = new FormData(formElement);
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
        reportError?: string;
        closings?: MonthlyClosing[];
        history?: MonthlyClosingHistory[];
        permissions?: { canClose: boolean };
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ماه بسته نشد.");
      markFormCommitted(formElement);
      setReport(data.report || null);
      setError(data.reportError || "");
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
      draftId:`monthly-reopen:${selectedMonth}`,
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
        reportError?: string;
      closings?: MonthlyClosing[];
      history?: MonthlyClosingHistory[];
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "ماه بازگشایی نشد.");
      return;
    }
    setReport(data.report || null);
      setError(data.reportError || "");
    markFormCommitted(values);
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
        report.rows.map((row,index) => ({
          ردیف: index+1,
          محصول: row.productName,
          برنامه: row.target,
          تولید: row.production,
          وضعیت_ثبت_تولید:row.recordCounts?(row.recordCounts.production?'ثبت‌شده':'ثبت نشده'):'پوشش ثبت در گزارش قدیمی مشخص نیست',
          تزریق_سالم: row.injectionAccepted,
          وضعیت_ثبت_تزریق:row.recordCounts?(row.recordCounts.injection?'ثبت‌شده':'ثبت نشده'):'نامشخص در گزارش قدیمی',
          بسته_بندی: row.packed,
          وضعیت_ثبت_بسته_بندی:row.recordCounts?(row.recordCounts.packaging?'ثبت‌شده':'ثبت نشده'):'نامشخص در گزارش قدیمی',
          محصول_نهایی: row.finalReceived,
          وضعیت_ثبت_دریافت_نهایی:row.recordCounts?(row.recordCounts.finalReceived?'ثبت‌شده':'ثبت نشده'):'نامشخص در گزارش قدیمی',
          ردیفهای_مصرف_ثبت_شده:row.recordCounts?.materialEntries??'نامشخص در گزارش قدیمی',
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
          <button className="secondary" onClick={() => void authorizedPrint()}>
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
              <span>خروج ثبت‌شدهٔ تولید</span>
              <strong><MonthlyRecordValue value={report.totals.production} records={report.recordCounts?.production}/></strong>
              <small>
                بسته‌بندی: <MonthlyRecordValue value={report.totals.packed} records={report.recordCounts?.packaging}/>
              </small>
            </article>
            <article className="panel">
              <span>محصول نهایی</span>
              <strong><MonthlyRecordValue value={report.totals.finalReceived} records={report.recordCounts?.finalReceived}/></strong>
              <small>دریافت‌شده در انبار</small>
            </article>
            <article className="panel">
              <span>کل ضایعات</span>
              <strong>{formatNumber(report.totals.scrap || 0)}</strong>
              <small>تزریق، مونتاژ و بسته‌بندی</small>
            </article>
          </div>
          <p className="form-hint">تولید و مصرف بر اساس تاریخ سند همین ماه محاسبه می‌شود؛ خروج اعلام‌شده به معنی تأیید QC نیست. «ثبت نشده» یعنی سندی برای آن مرحله نداریم، نه اینکه مقدار واقعی صفر است. ضایعات قطعات ماژول با ضایعات محصول جمع نمی‌شود.</p>
          {report.evidenceVersion!==1&&<p className="notice">پوشش ثبت مراحل در این تصویر تاریخی ذخیره نشده است؛ اعداد قبلی حفظ شده‌اند و با اطلاعات امروز جایگزین نشده‌اند.</p>}
          <div className="monthly-blockers">
            {[["درخواست تزریق باز",report.blockers.openInjection],["مصرف با منبع نامشخص",report.blockers.unresolvedSources],["خروجی ماژول اعلام‌نشده",report.blockers.pendingOutput]].map(([label,count])=><article className={`panel ${count ? "blocked" : "clear"}`} key={String(label)}><b>{formatNumber(Number(count || 0))}</b><span>{label}</span></article>)}
            <article
              className={`panel ${report.blockers.pendingReceipt ? "blocked" : "clear"}`}
            >
              <b>{report.blockers.pendingReceipt===undefined?"نامشخص":formatNumber(report.blockers.pendingReceipt)}</b>
              <span>بچ دریافت‌نشده در انبار</span>
            </article>
            <article
              className="panel"
            >
              <b>{formatNumber(report.blockers.openNcr)}</b>
              <span>NCR باز (اطلاعاتی؛ مانع بستن ماه نیست)</span>
            </article>
            <article
              className={`panel ${report.blockers.openCleanroom ? "blocked" : "clear"}`}
            >
              <b>{formatNumber(report.blockers.openCleanroom)}</b>
              <span>درخواست کلین‌روم باز در همین ماه</span>
            </article>
            <article className="panel warning">
              <b>{formatNumber(report.warnings.lowStock)}</b>
              <span>هشدار حداقل موجودی</span>
            </article>
            <article className="panel warning">
              <b>{formatNumber(report.warnings.openPurchases)}</b>
              <span>خرید در گردش تا تحویل انبار (همهٔ دوره‌ها)</span>
            </article>
            {!!report.warnings.invalidForcepsDefectReceipts && <article className="panel warning"><b>{formatNumber(report.warnings.invalidForcepsDefectReceipts)}</b><span>رسید فورسپس معیوب نیازمند بررسی</span></article>}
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
              <SortableTable>
                <thead>
                  <tr>
                    <th>ردیف</th>
                    <th>محصول</th>
                    <th>برنامه</th>
                    <th>تولید ثبت‌شده</th>
                    <th>تزریق سالم / ضایعات</th>
                    <th>بسته‌بندی / ضایعات</th>
                    <th>محصول نهایی</th>
                    <th>ثبت مصرف</th>
                    <th>مانده</th>
                    <th>تحقق</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row,index) => (
                    <tr key={row.productName}>
                      <td>{formatNumber(index+1)}</td>
                      <td>
                        <b>{row.productName}</b>
                      </td>
                      <td>{formatNumber(row.target)}</td>
                      <td>
                        <MonthlyRecordValue value={row.production} records={row.recordCounts?.production}/>
                        <small className="table-subline">
                          ضایعات <MonthlyRecordValue value={row.productionScrap} records={row.recordCounts?.production}/>
                        </small>
                        {Number(row.forcepsProductDefects)>0 && <small className="table-subline">فورسپس معیوب در کنترل کیفیت: {formatNumber(row.forcepsProductDefects ?? 0)}</small>}
                      </td>
                      <td>
                        <MonthlyRecordValue value={row.injectionAccepted} records={row.recordCounts?.injection}/> /{" "}
                        <span className="red-text">
                          <MonthlyRecordValue value={row.injectionScrap} records={row.recordCounts?.injection}/>
                        </span>
                      </td>
                      <td>
                        <MonthlyRecordValue value={row.packed} records={row.recordCounts?.packaging}/> /{" "}
                        <span className="red-text">
                          <MonthlyRecordValue value={row.packagingScrap} records={row.recordCounts?.packagingScrap}/>
                        </span>
                      </td>
                      <td><MonthlyRecordValue value={row.finalReceived} records={row.recordCounts?.finalReceived}/></td>
                      <td>{row.recordCounts?(row.recordCounts.materialEntries?`${formatNumber(row.recordCounts.materialEntries)} ردیف مصرف`:'مصرف ثبت نشده'):'نامشخص در گزارش قدیمی'}</td>
                      <td className={row.remaining ? "red-text" : "green-text"}>
                        {formatNumber(row.remaining)}
                      </td>
                      <td>{row.target?`${row.achievement.toLocaleString("fa-IR")}٪`:"بدون هدف برنامه در این ماه"}</td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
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
              <SortableTable>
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
              </SortableTable>
            </div>
          </article>
          {canClose && currentClosing?.status === "closed" ? (
            <article className="panel monthly-close-action">
              <div>
                <h3>ماه بسته است</h3>
                <p>
                  {currentClosing.closedByName} ·{" "}
                  {displayDigits(normalizeJalaliDate(currentClosing.closedAt))}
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
              <DraftForm draftId={`monthly-closing:${selectedMonth}`}
                className="panel monthly-close-form no-print"
                onSubmit={submitClose}
              >
                <div className="panel-head">
                  <div>
                    <h3>تأیید بستن ماه</h3>
                    <p>
                      {report.readyToClose
                        ? "کارهای کنترلی باز وجود ندارد."
                        : "ابتدا دریافت‌های فیزیکی و درخواست‌های باز عملیاتی را تکمیل کنید؛ QC و NCR اطلاعاتی‌اند."}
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
                    disabled={saving || !monthEnded || !report.readyToClose}
                  >
                    {saving ? "در حال بستن…" : "بستن قطعی ماه"}
                  </button>
                </div>
              </DraftForm>
            )
          )}
        </>
      )}
      {!report && canClose && currentClosing?.status === "closed" && (
        <button className="row-delete" onClick={() => void reopen()}>بازگشایی با ثبت علت</button>
      )}
      {(error || message) && (
        <div className={error ? "form-error" : "profile-success"}>
          {error ? readableError(error) : message}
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
                  .filter((row) => row.closingId === currentClosing.id)
                  .map((row) => (
                    <tr key={row.id}>
                      <td>{displayDigits(normalizeJalaliDate(row.createdAt))}</td>
                      <td>
                        {row.action === "closed" ? "بستن ماه" : "بازگشایی"}
                      </td>
                      <td>{row.createdByName}</td>
                      <td>{row.detail}</td>
                    </tr>
                  ))}
              </tbody>
            </SortableTable>
          </div>
        </article>
      )}
      {dialogNode}
    </section>
  );
}
