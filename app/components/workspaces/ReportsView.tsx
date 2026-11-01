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


export function ReportsView({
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
      minutes: sum.minutes + moduleLaborMinutes(record),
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
        current.minutes += moduleLaborMinutes(record);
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
    (request) => OPEN_PURCHASE_STATES.includes(request.status),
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
      Object.assign(XLSX.utils.aoa_to_sheet(rows),{"!bpaHeaderRow":rows.findIndex(row=>row[0]==="ماژول")}),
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
          <small>{formatNumber(movements.length)} گردش اخیرِ دریافت‌شده</small>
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
          <SortableTable>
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
                          {plan.planCode} · {displayDigits(plan.planMonth)}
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
                        {(currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser)) &&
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
          </SortableTable>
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
          <SortableTable>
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
          </SortableTable>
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
          <SortableTable>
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
                    <td>{displayDigits(normalizeJalaliDate(correction.createdAt))}</td>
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
          </SortableTable>
        </div>
      </article>
      {dialogNode}
    </section>
  );
}
