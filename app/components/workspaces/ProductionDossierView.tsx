"use client";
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


export function ProductionDossierView({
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
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (
      selectedOrderId &&
      !visibleOrders.some((order) => order.id === selectedOrderId)
    )
      setSelectedOrderId("");
  }, [visibleOrders, selectedOrderId]);
  const filteredOrders = visibleOrders.filter((order) =>
    `${order.orderCode} ${order.planCode} ${order.productName} ${order.responsibleName}`.includes(
      query.trim(),
    ),
  );
  const order = visibleOrders.find((item) => item.id === selectedOrderId);
  const orderChooser = (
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
          جاری ({formatLocalNumber(activeOrders.length)})
        </button>
        <button
          type="button"
          className={showArchive ? "row-edit" : "secondary"}
          onClick={() => setShowArchive(true)}
        >
          آرشیو ({formatLocalNumber(archivedOrders.length)})
        </button>
      </div>
      <label className="full-field">
        دستور تولید
        <select
          value={selectedOrderId}
          onChange={(event) => setSelectedOrderId(event.target.value)}
        >
          <option value="">انتخاب دستور تولید</option>
          {visibleOrders.map((item) => (
            <option key={item.id} value={item.id}>
              {item.productName} · {item.orderCode} · {displayDigits(item.workDate)}
            </option>
          ))}
        </select>
      </label>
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
          className={item.id === selectedOrderId ? "active" : ""}
          onClick={() => setSelectedOrderId(item.id)}
        >
          <b>{item.productName}</b>
          <span>{<bdi dir="ltr">{item.orderCode}</bdi>}</span>
          <small>
            {displayDigits(item.workDate)} · {item.responsibleName}
          </small>
        </button>
      ))}
    </aside>
  );
  if (!order)
    return (
      <section className="production-dossier-page">
        <div className="welcome-row compact">
          <div>
            <p className="eyebrow">زنجیره یکپارچه برنامه تا خروج کارخانه</p>
            <h1>{showArchive ? "آرشیو پرونده تولید" : "پرونده تولید"}</h1>
            <p className="muted">
              {visibleOrders.length
                ? "برای مشاهده پرونده و ورود به عملیات مرتبط، یک دستور تولید را صریحاً انتخاب کنید."
                : showArchive
                  ? "پرونده بسته یا لغوشده‌ای در آرشیو نیست."
                  : "برای تشکیل پرونده، ابتدا از برنامه ماهانه یک ابلاغ اجرایی فعال صادر کنید."}
            </p>
          </div>
          <span className="revision-chip">{visibleOrders.length ? "انتخاب نشده" : "بدون پرونده"}</span>
        </div>
        <div className="dossier-layout">
          {orderChooser}
          <article className="panel empty-state">
            <h3>
              {visibleOrders.length
                ? "دستور تولید را انتخاب کنید"
                : showArchive ? "آرشیو خالی است" : "دستور اجرایی فعالی وجود ندارد"}
            </h3>
            <p>
              پرونده تولید محل ورود اطلاعات نیست؛ اطلاعات آن با کد ابلاغ از
              فرم‌های تولید، QC، انبار، بسته‌بندی و خروج کارخانه جمع می‌شود.
            </p>
          </article>
        </div>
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
        ? `${revision.bomName || "BOM"} · نسخه ${formatNumber(revision.revisionNo)}`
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
            {<bdi dir="ltr">{order.orderCode}</bdi>}
          </h1>
          <p className="muted">
            تمام ثبت‌های مرتبط با این دستور بدون ورود دوباره اطلاعات در یک نمای
            مدیریتی جمع شده‌اند.
          </p>
        </div>
        <span className="revision-chip">
          {formatNumber(completedStages)} از {formatNumber(stages.length)} مرحله
        </span>
      </div>
      <div className="dossier-layout">
        {orderChooser}
        <div className="dossier-main">
          <div className="warehouse-kpis">
            <article className="panel">
              <span>هدف دستور</span>
              <strong>{formatNumber(order.targetCount)}</strong>
              <small>{displayDigits(plan?.planMonth || "ماه نامشخص")}</small>
            </article>
            <article className="panel">
              <span>خروج اعلام‌شده تولید</span>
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
              <small>{order.workDate > toJalaliString(new Date()) ? "برنامه‌ریزی‌شده: " : "تاریخ برنامه: "}{displayDigits(order.workDate)}</small>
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
                  <i>{stage.done ? "✓" : formatNumber(index + 1)}</i>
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
              <SortableTable>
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
                        <td>{displayDigits(normalizeJalaliDate(event.date))}</td>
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
              </SortableTable>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
