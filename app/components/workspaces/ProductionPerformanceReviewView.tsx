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
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {QcSourceImport,AuditReport,ManualAttendance,BankReconciliationPanel,FinanceCounterpartyPicker,FinanceCounterpartiesPanel,PhysicalPackagingPanel,SterileCasePanel,AssemblyOpeningStock,ComponentProcessing,FlowReconciliationReport,ReadyProductPackaging,InjectionBatchForm,CatalogIdentityPanel,PersonnelSummary,ProductionKpiScopePanel,OperationFeedback,maintenanceTableLabels,emptyProductionInspection,isOperationalQcTemplate,useMasterDefinitions,moldOptions,injectionMaterials,colorOptions,scrapReasonOptions,partsForModule,catalogProductForPlan,qcChecklist,MAX_ATTACHMENT_BYTES,uploadPrivateAttachment,deliverSignedSmsRelay,workflowTabs,formatJalaliDateTime,jalaliMonthHasEnded,jalaliDateRange,PayrollPeriodPicker,JalaliMonthPicker,OperationDetails,effectiveWorkMinutes,parseBomQuantity,bomLineUnit,normalizeMaterialKey,normalizeMaterialUnit,convertMaterialQuantity,calculateMaterialNeeds,isPackagingBomLine} from './WorkspacePrivate';


const hasIndividualStandard = (record: ModuleRecord) =>
  record.activityType !== "support" && !record.helpers?.length &&
  Number(record.performanceMaxPerHour) > 0;

const recordedMinutes = (record: ModuleRecord) => [
  chartNumber(record.actualMinutes),
  ...(record.helpers || []).map(helper => chartNumber(helper.actualMinutes)),
];

export function ProductionPerformanceReviewView({
  records,
  currentUser,
  onChanged,
  focusRecordId="",
  recordsLoading=false,
  recordsLoadError="",
  canLoadRecords=true,
}: {
  records: ModuleRecord[];
  currentUser: FactoryUser;
  onChanged: () => Promise<void>;
  focusRecordId?:string;
  recordsLoading?:boolean;
  recordsLoadError?:string;
  canLoadRecords?:boolean;
}) {
  const [focusedReview,setFocusedReview]=useState(focusRecordId);
  useEffect(()=>setFocusedReview(focusRecordId),[focusRecordId]);
  const [reviewFrom,setReviewFrom]=useState(''),[reviewTo,setReviewTo]=useState('');
  const [reviewPerson,setReviewPerson]=useState(''),[reviewStatus,setReviewStatus]=useState('');
  const reviewRangeError=reportRangeError(reviewFrom,reviewTo);
  const reviewPeople = [...new Set(records.flatMap(record => [
    record.operatorName, ...(record.helpers || []).map(helper => helper.name),
  ]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fa"));
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const canReview =
    currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser) ||
    currentUser.roleTitle.includes("سرپرست تولید");
  const filteredRecords = records.filter(record =>
    (!focusedReview || record.id === focusedReview) &&
    (!reviewPerson || record.operatorName === reviewPerson || record.helpers?.some(helper => helper.name === reviewPerson)) &&
    (!reviewStatus || (hasIndividualStandard(record) ? record.performanceState : "not_applicable") === reviewStatus) &&
    inReportRange(record.workDate, reviewFrom, reviewTo),
  );
  const performanceRecords = filteredRecords.filter(hasIndividualStandard);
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
    const support = record.activityType === "support";
    const team = Boolean(record.helpers?.length);
    const output = support ? null : chartNumber(record.healthyCount);
    const minutes = recordedMinutes(record);
    const total = minutes.every(value => value !== null) ? minutes.reduce((sum, value) => sum + value, 0) : null;
    const rate = output !== null && total !== null && total > 0 ? output * 60 / total : null;
    const standard = hasIndividualStandard(record);
    const effectiveHours = standard && total !== null && total > 0 ? total / 60 : null;
    const minimum = effectiveHours === null ? null : Number(record.performanceMinPerHour || 0) * effectiveHours;
    const maximum = effectiveHours === null ? null : Number(record.performanceMaxPerHour) * effectiveHours;
    const result = support ? "فعالیت جانبی؛ بدون ارزیابی تولید"
      : team ? "ثبت گروهی؛ بدون ارزیابی فردی"
      : !standard ? "بدون استاندارد"
      : output === null || minimum === null || maximum === null ? "زمان یا خروجی نامشخص"
      : output < minimum ? "کمتر از حداقل"
      : output > maximum ? "بالاتر از حداکثر"
      : "داخل بازه";
    return { output, rate, minutes, minimum, maximum, result };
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
        if (evaluation.minimum === null || evaluation.maximum === null || evaluation.output === null) return map;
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
    <section className="production-performance-report">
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
      {focusedReview&&<div className="panel" role="status">نمایش فقط رکورد ارجاع‌شده از کارهای من؛ جمع‌ها مربوط به همین رکوردند. <button type="button" className="secondary" onClick={()=>setFocusedReview("")}>نمایش همهٔ عملکردها</button></div>}
      {canLoadRecords&&<div className="panel report-review-filters no-print">
        <JalaliDatePicker label="از تاریخ عملکرد" name="reviewFrom" value={reviewFrom} onChange={setReviewFrom}/>
        <JalaliDatePicker label="تا تاریخ عملکرد" name="reviewTo" value={reviewTo} onChange={setReviewTo}/>
        <label>پرسنل<select name="reviewPerson" value={reviewPerson} onChange={e=>setReviewPerson(e.target.value)}><option value="">همه پرسنل</option>{reviewPeople.map(name=><option key={name}>{name}</option>)}</select></label>
        <label>وضعیت بررسی<select name="reviewStatus" value={reviewStatus} onChange={e=>setReviewStatus(e.target.value)}><option value="">همه وضعیت‌ها</option><option value="pending_supervisor">در انتظار سرپرست</option><option value="approved">تأییدشده</option><option value="returned">برگشتی</option><option value="not_applicable">بدون ارزیابی فردی</option></select></label>
        <button type="button" className="secondary" onClick={()=>{setReviewFrom('');setReviewTo('');setReviewPerson('');setReviewStatus('');}}>پاک‌کردن فیلترهای عملکرد</button>
        {reviewRangeError&&<p className="form-error" role="alert">{reviewRangeError}</p>}
      </div>}
      {!canLoadRecords&&<p className="panel" role="status">برای این بخش دسترسی مشاهدهٔ ثبت‌های ماژول لازم است.</p>}
      {canLoadRecords&&recordsLoading&&<p role="status">در حال دریافت ثبت‌های ماژول…</p>}
      {canLoadRecords&&recordsLoadError&&<div className="form-error" role="alert">{readableError(recordsLoadError)}<button type="button" onClick={()=>void onChanged()}>تلاش دوباره</button></div>}
      {canLoadRecords&&!recordsLoading&&!recordsLoadError&&!reviewRangeError&&<>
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
            <h2>ثبت‌های عملکرد و وضعیت بررسی</h2>
            <p>
              خروجی سالم هر ماژول یک‌بار نمایش داده می‌شود. نرخ واقعی ثبت گروهی بر پایهٔ مجموع زمان مفید نفرات است. تأیید برای ثبت فردی دارای استاندارد انجام می‌شود.
            </p>
          </div>
        </div>
        {error && <div className="form-error">{readableError(error)}</div>}
        <div className="responsive-table">
          <ReportTable label="عملکرد پرسنل مونتاژ">
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>پرسنل / ماژول</th>
                <th>ساعت مفید</th>
                <th>استاندارد ساعتی</th>
                <th>خروجی سالم ماژول</th>
                <th>عدد در نفر-ساعت</th>
                <th>بازهٔ استاندارد این ثبت</th>
                <th>نتیجه پیشنهادی</th>
                <th>تأیید سرپرست</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.length ? (
                filteredRecords.map((record) => {
                  const evaluation = resultFor(record);
                  const standard = hasIndividualStandard(record);
                  return (
                    <tr key={record.id} data-workbench-record={record.id} tabIndex={-1}>
                      <td>{displayDigits(record.workDate)}</td>
                      <td>
                        <b>{record.operatorName}</b>
                        <small className="table-subline">
                          {record.moduleName}
                        </small>
                        {record.helpers?.map(helper=><small className="table-subline" key={helper.personnelId}>{helper.name} (کمکی)</small>)}
                      </td>
                      <td>
                        {evaluation.minutes[0] === null ? "نامشخص" : `${formatNumber(evaluation.minutes[0])} دقیقه`}
                        {record.helpers?.map((helper,index)=>{
                          const minutes = evaluation.minutes[index+1];
                          return <small className="table-subline" key={helper.personnelId}>{helper.name} · {minutes === null ? "نامشخص" : `${formatNumber(minutes)} دقیقه`}</small>;
                        })}
                      </td>
                      <td>{standard ? `${formatNumber(record.performanceMinPerHour)} تا ${formatNumber(record.performanceMaxPerHour)}` : "—"}</td>
                      <td className="green-text">{evaluation.output === null ? "—" : formatNumber(evaluation.output)}</td>
                      <td>{evaluation.rate === null ? "—" : evaluation.rate.toLocaleString("fa-IR", { maximumFractionDigits: 1 })}</td>
                      <td>{evaluation.minimum === null || evaluation.maximum === null ? "—" : `${formatNumber(Math.round(evaluation.minimum))} تا ${formatNumber(Math.round(evaluation.maximum))}`}</td>
                      <td
                        className={
                          evaluation.result === "داخل بازه"
                            ? "green-text"
                            : evaluation.result === "کمتر از حداقل" || evaluation.result === "بالاتر از حداکثر" ? "red-text" : "muted"
                        }
                      >
                        {evaluation.result}
                      </td>
                      <td>
                        {standard&&<span
                          className={
                            record.performanceState === "approved"
                              ? "badge green"
                              : record.performanceState === "returned"
                                ? "badge red"
                                : "badge blue"
                          }
                        >
                          {stateLabel(record.performanceState)}
                        </span>}
                        {!standard&&"—"}
                        {standard && record.supervisorReviewName && (
                          <small className="table-subline">
                            {record.supervisorReviewName}
                          </small>
                        )}
                        {standard && canReview &&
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
                  <td colSpan={9} className="empty-cell">
                    ثبت ماژولی در این فیلتر پیدا نشد.
                  </td>
                </tr>
              )}
            </tbody>
          </ReportTable>
        </div>
      </article>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h2>جمع‌بندی پیشنهادی پاداش و کسری</h2>
            <p>
              فقط ثبت‌های تأییدشدهٔ سرپرست وارد این جدول می‌شوند. این گزارش مبلغ
              حقوق محاسبه نمی‌کند.
            </p>
          </div>
          <span className="badge amber">نیازمند تصمیم مدیریت</span>
        </div>
        <div className="responsive-table">
          <ReportTable label="عملکرد پرسنل مونتاژ">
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
          </ReportTable>
        </div>
      </article>
      </>}
    </section>
  );
}
