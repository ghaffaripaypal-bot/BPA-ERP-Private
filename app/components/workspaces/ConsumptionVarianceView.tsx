"use client";
import {formatLocalNumber} from '../../lib/locale-format.mjs';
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


export function ConsumptionVarianceView() {
  const [orders, setOrders] = useState<ConsumptionVarianceOrder[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [report, setReport] = useState<ConsumptionVarianceReport | null>(null);
  const [stage, setStage] = useState<"all" | "assembly" | "packaging">("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [outputOnly,setOutputOnly]=useState(true);
  const loadSequence=useRef(0);
  const load = useCallback(async (orderId = "") => {
    const sequence=++loadSequence.current;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/consumption-variance${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        orders?: ConsumptionVarianceOrder[];
        selectedId?: string;
        report?: ConsumptionVarianceReport | null;
        error?: string;
      };
      if (!response.ok)
        throw new Error(data.error || "گزارش انحراف مصرف دریافت نشد.");
      if(sequence!==loadSequence.current)return;
      const receivedOrders=data.orders||[];
      const selected=data.report?{...data.report.order,acceptedQty:data.report.summary.accepted,packedQty:data.report.summary.packed}:null;
      setOrders(selected&&!receivedOrders.some(o=>o.id===selected.id)?[selected,...receivedOrders]:receivedOrders);
      setSelectedId(data.selectedId || "");
      setReport(data.report || null);
      if(orderId&&selected&&selected.acceptedQty<=0&&selected.packedQty<=0)setOutputOnly(false);
      if(!orderId&&data.selectedId){const url=new URL(window.location.href);url.searchParams.set('wo',data.selectedId);replaceAppLocation(window.history.state,'',url.pathname+url.search);}
    } catch (loadError) {
      if(sequence!==loadSequence.current)return;
      setReport(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "گزارش انحراف مصرف دریافت نشد.",
      );
    } finally {
      if(sequence===loadSequence.current)setLoading(false);
    }
  }, []);
  useEffect(() => {
    const restore=()=>void load(new URLSearchParams(window.location.search).get('wo')||'');
    restore();window.addEventListener('popstate',restore);
    return()=>{loadSequence.current++;window.removeEventListener('popstate',restore);};
  }, [load]);
  const selectOrder=(id:string)=>{const url=new URL(window.location.href);url.searchParams.set('wo',id);if(pushAppLocation(window.history.state,'',url.pathname+url.search)){setSelectedId(id);void load(id);}};
  const hasOutput=!!report&&(report.summary.accepted>0||report.summary.packed>0);
  const statusLabel: Record<ConsumptionVarianceRow["status"], string> = {
    balanced: "مطابق استاندارد",
    over: "اضافه‌مصرف",
    under: "کمتر از استاندارد",
    missing_actual: "مصرف ثبت نشده",
    unconfigured: "استاندارد ناقص",
    no_basis: "هنوز خروجی ندارد",
  };
  const stageLabel = (value: ConsumptionVarianceRow["stage"]) =>
    value === "assembly" ? "مونتاژ" : "بسته‌بندی";
  const visibleRows = (report?.rows || []).filter(
    (row) =>
      (stage === "all" || row.stage === stage) &&
      (statusFilter === "all" || row.status === statusFilter) &&
      (!query.trim() ||
        `${row.itemName} ${row.itemCode} ${row.section}`
          .toLocaleLowerCase("fa-IR")
          .includes(query.trim().toLocaleLowerCase("fa-IR"))),
  );
  const exportExcel = async () => {
    if (!report) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        report.rows.map((row) => ({
          دستور: report.order.orderCode,
          محصول: report.order.productName,
          BOM: report.order.bomRevisionNo,
          مرحله: stageLabel(row.stage),
          گروه: row.section,
          قلم: row.itemName,
          کد: row.itemCode,
          مصرف_هر_محصول_BOM: row.perUnitQty,
          مبنای_تولید: row.basisQty,
          مصرف_استاندارد: row.standardQty,
          مصرف_واقعی: row.actualQty,
          مغایرت: row.varianceQty,
          درصد_انحراف: row.variancePercent === null ? "" : row.variancePercent,
          واحد: row.unit,
          وضعیت: statusLabel[row.status],
        })),
      ),
      "انحراف مصرف",
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        report.excludedRows.map((row) => ({
          گروه: row.section,
          قلم: row.itemName,
          مقدار_BOM: row.quantity,
          واحد: row.unit,
          علت_عدم_محاسبه: row.reason,
        })),
      ),
      "موارد خارج گزارش",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-BOM-Variance-${report.order.orderCode}.xlsx`,
    );
  };
  return (
    <section className="consumption-variance-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">مصرف استاندارد BOM در برابر مصرف ثبت‌شده</p>
          <h1>انحراف مصرف دستور تولید</h1>
          <p className="muted">
            استاندارد مونتاژ بر مبنای محصول سالم و تعمیری و استاندارد بسته‌بندی
            بر مبنای تعداد بسته‌بندی‌شده محاسبه می‌شود؛ مصرف مربوط به ضایعات
            به‌صورت اضافه‌مصرف دیده خواهد شد.
          </p>
        </div>
        <div className="row-actions no-print">
          <button
            className="secondary"
            onClick={exportExcel}
            disabled={!report||loading||!hasOutput}
          >
            خروجی Excel
          </button>
          <button
            className="secondary"
            onClick={() => void authorizedPrint()}
            disabled={!report||loading||!hasOutput}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      <article className="panel variance-filter">
        <label className="variance-output-only"><input type="checkbox" checked={outputOnly} onChange={e=>setOutputOnly(e.target.checked)}/>فقط دستورهای دارای خروجی</label>
        <VarianceOrderPicker orders={orders} value={selectedId} outputOnly={outputOnly} onSelect={selectOrder}/>
        <label>
          مرحله
          <select
            value={stage}
            onChange={(event) => setStage(event.target.value as typeof stage)}
          >
            <option value="all">همه مراحل</option>
            <option value="assembly">مونتاژ</option>
            <option value="packaging">بسته‌بندی</option>
          </select>
        </label>
        <label>
          وضعیت
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">همه وضعیت‌ها</option>
            <option value="over">اضافه‌مصرف</option>
            <option value="under">کمتر از استاندارد</option>
            <option value="missing_actual">مصرف ثبت نشده</option>
            <option value="balanced">مطابق</option>
            <option value="unconfigured">استاندارد ناقص</option>
            <option value="no_basis">بدون خروجی</option>
          </select>
        </label>
        <label>
          جستجوی قلم
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="نام یا کد قطعه"
          />
        </label>
      </article>
      {loading && (
        <div className="panel">در حال محاسبه مصرف استاندارد و واقعی…</div>
      )}
      {error && <div className="form-error">{readableError(error)}</div>}
      {!report&&!loading&&!error&&<p className="panel variance-no-output">هیچ دستوری با خروجی قابل قبول یا بسته‌بندی در فهرست نیست. برای بررسی دستورهای بدون خروجی، فیلتر «فقط دستورهای دارای خروجی» را بردارید. <a href="?view=forms&form=production">باز کردن فرم ثبت تولید</a></p>}
      {report && !loading && !error && (
        <>
          <article className="panel variance-order">
            <div>
              <span>دستور / محصول</span>
              <b>
                {<bdi dir="ltr">{report.order.orderCode}</bdi>} · {report.order.productName}
              </b>
              <small>
                {report.order.planMonth || "—"} · مسئول:{" "}
                {report.order.responsibleName} · BOM{" "}
                {report.order.bomRevisionNo}
              </small>
            </div>
            <div>
              <span>روش محاسبه</span>
              <b>واقعی منهای استاندارد</b>
              <small>
                عدد مثبت = اضافه‌مصرف · عدد منفی = کمتر از استاندارد
              </small>
            </div>
          </article>
          <div className="report-kpis">
            <article className="panel">
              <span>هدف دستور</span>
              <strong>{formatNumber(report.summary.target)}</strong>
              <small>
                پردازش‌شده: {formatNumber(report.summary.processed)}
              </small>
            </article>
            <article className="panel">
              <span>خروجی قابل قبول</span>
              <strong>{formatNumber(report.summary.accepted)}</strong>
              <small>
                ضایعات تولید: {formatNumber(report.summary.productionScrap)}
              </small>
            </article>
            <article className="panel">
              <span>بسته‌بندی‌شده</span>
              <strong>{formatNumber(report.summary.packed)}</strong>
              <small>
                ضایعات بسته‌بندی: {formatNumber(report.summary.packagingScrap)}
              </small>
            </article>
            <article className="panel">
              <span>اقلام دارای انحراف</span>
              <strong
                className={
                  report.summary.over || report.summary.under
                    ? "red-text"
                    : "green-text"
                }
              >
                {formatNumber(report.summary.over + report.summary.under)}
              </strong>
              <small>
                {formatNumber(report.summary.over)} اضافه ·{" "}
                {formatNumber(report.summary.under)} کسری
              </small>
            </article>
          </div>
          {!hasOutput&&<article className="panel variance-no-output"><h2>این دستور هنوز خروجی ندارد</h2><p>خروجی قابل قبول یا بسته‌بندی برای این دستور ثبت نشده است؛ مبنای عددی مقایسه مصرف وجود ندارد.</p><a href={'?'+new URLSearchParams({view:'forms',form:'production',order:report.order.id})}>باز کردن فرم ثبت تولید</a></article>}
          {hasOutput&&<><p className="report-empty-help no-print">اگر جست‌وجو نتیجه ندارد، نام یا کد قلم را پاک کنید تا همهٔ اقلام دستور انتخاب‌شده دیده شوند. {query&&<button type="button" className="secondary" onClick={()=>setQuery('')}>پاک‌کردن جست‌وجوی قلم</button>}</p>
      <article className="panel table-panel variance-detail">
            <div className="panel-head">
              <div>
                <h2>ریز انحراف مواد و قطعات</h2>
                <p>
                  مقادیر مستقیماً از BOM انتخاب‌شده همان دستور و مصرف‌های متصل
                  به آن خوانده می‌شوند.
                </p>
              </div>
              <span
                className={`badge ${report.summary.over || report.summary.under ? "amber" : "green"}`}
              >
                {formatNumber(visibleRows.length)} ردیف
              </span>
            </div>
            <div className="responsive-table">
              <ReportTable label="انحراف مصرف">
                <thead>
                  <tr>
                    <th>مرحله / گروه</th>
                    <th>قلم BOM</th>
                    <th>استاندارد هر محصول</th>
                    <th>مبنای محاسبه</th>
                    <th>مصرف استاندارد</th>
                    <th>مصرف واقعی</th>
                    <th>مغایرت</th>
                    <th>درصد</th>
                    <th>وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.length ? (
                    visibleRows.map((row) => (
                      <tr key={row.bomLineId}>
                        <td>
                          <b>{stageLabel(row.stage)}</b>
                          <small className="table-subline">
                            {row.section || "—"}
                          </small>
                        </td>
                        <td>
                          <b>{row.itemName}</b>
                          <small className="table-subline">
                            {row.itemCode || "بدون کد"}
                            {row.actualItemName &&
                            row.actualItemName !== row.itemName
                              ? ` · ثبت‌شده: ${row.actualItemName}`
                              : ""}
                          </small>
                        </td>
                        <td>
                          {row.perUnitQty
                            ? `${formatNumber(row.perUnitQty)} ${row.unit}`
                            : row.bomQuantity || "تعریف نشده"}
                        </td>
                        <td>{formatNumber(row.basisQty)} عدد</td>
                        <td>
                          {row.status === "unconfigured" ||
                          row.status === "no_basis"
                            ? "—"
                            : `${formatNumber(row.standardQty)} ${row.unit}`}
                        </td>
                        <td>
                          {formatNumber(row.actualQty)} {row.unit}
                        </td>
                        <td
                          className={
                            row.varianceQty > 0
                              ? "red-text"
                              : row.varianceQty < 0
                                ? "green-text"
                                : ""
                          }
                        >
                          {row.status === "no_basis"
                            ? "—"
                            : formatNumber(row.varianceQty)}
                        </td>
                        <td>
                          {row.variancePercent === null
                            ? "—"
                            : `${row.variancePercent.toLocaleString("fa-IR")}٪`}
                        </td>
                        <td>
                          <span
                            className={`status ${row.status === "balanced" ? "done" : row.status === "over" || row.status === "missing_actual" ? "danger" : "pending"}`}
                          >
                            {statusLabel[row.status]}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={9} className="empty-cell">
                        ردیفی با فیلتر انتخاب‌شده وجود ندارد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </ReportTable>
            </div>
          </article>
          {(report.summary.unconfigured > 0 || report.summary.noBasis > 0) && (
            <div className="form-hint">
              {report.summary.unconfigured > 0
                ? `${formatNumber(report.summary.unconfigured)} ردیف BOM مقدار عددی استاندارد ندارد. `
                : ""}
              {report.summary.noBasis > 0
                ? `${formatNumber(report.summary.noBasis)} ردیف هنوز خروجی تولید یا بسته‌بندی برای محاسبه ندارد.`
                : ""}
            </div>
          )}
          {report.excludedRows.length > 0 && (
            <details className="panel variance-excluded">
              <summary>
                مواد تزریق و اقلام خارج از محاسبه این دستور (
                {formatNumber(report.excludedRows.length)} ردیف)
              </summary>
              <p>
                برنامه تزریق مستقل از دستور مونتاژ ثبت می‌شود؛ تا وقتی استاندارد
                وزن ماده برای هر قطعه و اتصال آن به برنامه تزریق کامل نشود، این
                ردیف‌ها عمداً وارد مقایسه نمی‌شوند.
              </p>
              <ul>
                {report.excludedRows.map((row, index) => (
                  <li key={`${row.itemName}-${index}`}>
                    <b>{row.itemName}</b>
                    <span>
                      {displayDigits(row.quantity)} {row.unit} · {row.section || "بدون گروه"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          </>}
        </>
      )}
    </section>
  );
}
