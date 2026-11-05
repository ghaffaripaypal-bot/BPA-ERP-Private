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


export function LotTraceabilityView() {
  const [query, setQuery] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("lot") || "",
  );
  const [recentLots, setRecentLots] = useState<
    Array<{ lot: string; lastDate: string }>
  >([]);
  const [trace, setTrace] = useState<LotTrace | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [chronological,setChronological] = useState(true);
  const requestGeneration = useRef(0);
  const load = useCallback(async (lot = "") => {
    const generation = ++requestGeneration.current;
    setLoading(true);
    setError("");
    setTrace(null);
    try {
      const response = await fetch(
        `/api/lot-traceability${lot ? `?lot=${encodeURIComponent(lot)}` : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        recentLots?: Array<{ lot: string; lastDate: string }>;
        trace?: LotTrace | null;
        error?: string;
      };
      if(generation !== requestGeneration.current)return;
      if (!response.ok) throw new Error(data.error || "گزارش Lot دریافت نشد.");
      setRecentLots(data.recentLots ?? []);
      setTrace(data.trace ?? null);
    } catch (loadError) {
      if(generation === requestGeneration.current)setError(readableError(loadError,"گزارش Lot دریافت نشد."));
    } finally {
      if(generation === requestGeneration.current)setLoading(false);
    }
  }, []);
  useEffect(() => {
    const lot = new URLSearchParams(window.location.search).get("lot") || "";
    void load(lot);
  }, [load]);
  const search = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!query.trim()){setError("شماره Lot را وارد کنید.");return;}
    await load(query.trim());
  };
  const events = useMemo(() => {
    if(!trace)return [];
    if(!chronological)return trace.events;
    return trace.events.map((event,index)=>{
      const formatted=tableSearchText(formatJalaliDateTime(event.date));
      const key=`${formatted.match(/\d{4}\/\d{2}\/\d{2}/)?.[0] || "9999/99/99"} ${formatted.match(/\d{2}:\d{2}(?::\d{2})?/)?.[0] || "00:00:00"}`;
      return {event,index,key};
    }).sort((a,b)=>a.key.localeCompare(b.key)||a.index-b.index).map(row=>row.event);
  },[trace,chronological]);
  const exportExcel = async () => {
    if (!trace) return;
    const XLSX = await loadXlsx();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        events.map((event) => ({
          مرحله: event.stage,
          تاریخ: event.date,
          شرح: event.title,
          جزئیات: traceText(event.detail),
          کاربر: event.user,
          تعداد: event.quantity,
          واحد: event.unit,
          Lot: event.lot,
        })),
      ),
      "مسیر Lot",
    );
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet([
        ...trace.inputs.injectionMaterials.map((row) => ({
          گروه: "مواد تزریق",
          قلم: row.itemName,
          Lot: row.lotNumber,
          مقدار: "",
          واحد: "",
        })),
        ...trace.inputs.assemblyParts.map((row) => ({
          گروه: "قطعات مونتاژ",
          قلم: row.itemName,
          Lot: row.lotNumber,
          مقدار: row.quantity,
          واحد: row.unit,
        })),
        ...trace.inputs.packagingMaterials.map((row) => ({
          گروه: "اقلام بسته‌بندی",
          قلم: row.itemName,
          Lot: row.lotNumber,
          مقدار: row.quantity,
          واحد: row.unit,
        })),
      ]),
      "مواد و قطعات",
    );
    await writeRtlWorkbook(workbook, `BPA-Lot-${trace.requestedLot}.xlsx`);
  };
  const inputRows = trace
    ? [
        ...trace.inputs.injectionMaterials.map((row) => ({
          group: "مواد تزریق",
          ...row,
          quantity: 0,
          unit: "",
        })),
        ...trace.inputs.assemblyParts.map((row) => ({
          group: "قطعات مونتاژ",
          ...row,
        })),
        ...trace.inputs.packagingMaterials.map((row) => ({
          group: "اقلام بسته‌بندی",
          ...row,
        })),
      ]
    : [];
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">شناسنامه کامل ساخت تا خروج</p>
          <h1>ردیابی یکپارچه Lot</h1>
          <p className="muted">
            Lot محصول را جستجو کنید تا برنامه، تزریق، مونتاژ، QC، بسته‌بندی،
            موجودی نهایی و خروج از کارخانه یکجا نمایش داده شود.
          </p>
          <p className="form-hint">این صفحه برای جست‌وجوی سوابق Lot است. برای ثبت دستی شناسنامهٔ ردیابی، <a href="/?view=qc-inspections&qc=trace_form">فرم شناسایی ردیابی محصول</a> را باز کنید.</p>
        </div>

        {trace && trace.events.length > 0 && (
          <button type="button" className="secondary" onClick={exportExcel}>
            خروجی Excel
          </button>
        )}
      </div>
      <form data-no-unsaved-guard="true" className="panel report-product-filter lot-search-form" noValidate onSubmit={search}>
        <label>
          شماره Lot
          <input
            dir="ltr" aria-label="شماره Lot"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            list="recent-lots"
            placeholder="Lot محصول یا بچ مونتاژ"
            required
          />
          <datalist id="recent-lots">
            {recentLots.map((row) => (
              <option key={row.lot} value={row.lot} />
            ))}
          </datalist>
        </label>
        <button className="primary" disabled={loading}>
          {loading ? "در حال ردیابی…" : "جستجوی Lot"}
        </button>
        <div className="lot-recent" aria-label="Lotهای اخیر">
          <b>Lotهای اخیر</b>
          {recentLots.slice(0,6).map(row => <button key={row.lot} type="button" className="secondary" dir="ltr" onClick={() => {setQuery(row.lot);void load(row.lot);}}><bdi dir="ltr">{row.lot}</bdi></button>)}
          {!recentLots.length && !loading && !error && <span>هنوز Lot ثبت نشده است.</span>}
        </div>
        <DataFeedback loading={loading} error={error} label="مسیر Lot" onRetry={() => load(query.trim())} />
        {!loading && !error && trace && trace.events.length === 0 && <p className="lot-empty" role="status">برای Lot «{trace.requestedLot}» رویدادی پیدا نشد. این نتیجه به معنی کامل‌بودن مسیر تولید نیست.</p>}
      </form>
      {trace && trace.events.length > 0 && (
        <>
          {Boolean(trace.evidenceGaps?.length) && <article className="panel" aria-label="کاستی‌های اسناد ردیابی">
            <h3>کاستی‌های اسناد این LOT</h3>
            <ul>{trace.evidenceGaps?.map(gap => <li key={gap}>{gap}</li>)}</ul>
          </article>}
          <div className="report-kpis">
            <article className="panel">
              <span>محصول</span>
              <strong>{trace.productName}</strong>
              <small>
                {trace.relatedLots.length > 1
                  ? `Lotهای متصل: ${trace.relatedLots.join(" ← ")}`
                  : `Lot: ${trace.requestedLot}`}
              </small>
            </article>
            <article className="panel">
              <span>بسته‌بندی‌شده</span>
              <strong>{formatNumber(trace.totals.packed)}</strong>
              <small>عدد ثبت‌شده برای Lot</small>
            </article>
            <article className="panel">
              <span>موجودی محصول نهایی</span>
              <strong>{formatNumber(trace.totals.finishedStock)}</strong>
              <small>موجودی فعلی همین Lot</small>
            </article>
            <article className="panel">
              <span>خارج‌شده از کارخانه</span>
              <strong>{formatNumber(trace.totals.dispatched)}</strong>
              <small>ارسال برای استریل</small>
            </article>
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>مسیر گردش Lot</h3>
                <p>{chronological ? "رویدادها بر اساس تاریخ سند مرتب‌اند؛ ساعت فقط در اسناد دارای ساعت وجود دارد." : "رویدادها بر اساس مراحل کارخانه مرتب شده‌اند."}</p>
              </div>
              <span className="badge blue">
                {formatNumber(trace.events.length)} رویداد
              </span>
            </div>
            <label className="inline-check no-print"><input type="checkbox" checked={chronological} onChange={event=>setChronological(event.target.checked)}/>مرتب‌سازی بر اساس تاریخ (به‌جای مراحل کارخانه)</label>
            <ol className="lot-timeline" aria-label="رویدادهای گردش Lot">
              {events.map((event,index)=><li key={event.id}>
                <span className="lot-event-index">{formatNumber(index+1)}</span>
                <div><span className="status active">{statusText(event.stage)}</span><time>{displayDigits(normalizeJalaliDate(event.date))}</time>
                <h4>{traceText(event.title)}</h4><p>{traceText(event.detail)}</p>
                <p className="muted">{formatNumber(event.quantity)} {event.unit} · Lot: <b dir="ltr">{event.lot||"—"}</b> · {event.user||"نامشخص"}</p>
                {event.id.startsWith("qc-")&&<a className="text-button" href={`/?view=transfer&release=${encodeURIComponent(event.id.slice(3))}`}>بازکردن بچ مرتبط ←</a>}
                {event.id.startsWith("order-")&&<a className="text-button" href={`/?view=production-orders&task=${encodeURIComponent(event.id.slice(6))}`}>بازکردن برنامهٔ اجرایی مرتبط ←</a>}
                {event.id.startsWith("inspection-")&&<a className="text-button" href={`/?view=qc-inspections&qc=release&lot=${encodeURIComponent(event.lot)}`}>سوابق QC این Lot ←</a>}
                </div>
              </li>)}
            </ol>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>مواد و قطعات مصرف‌شده</h3>
                <p>
                  ردیابی رو به عقب مواد تزریق، قطعات مونتاژ و اقلام بسته‌بندی.
                </p>
              </div>
              <span className="badge amber">
                {formatNumber(inputRows.length)} قلم
              </span>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>قلم</th>
                    <th>Lot ورودی</th>
                    <th>مقدار مصرف</th>
                  </tr>
                </thead>
                <tbody>
                  {inputRows.length ? (
                    inputRows.map((row, index) => (
                      <tr
                        key={`${row.group}-${row.itemName}-${row.lotNumber}-${index}`}
                      >
                        <td>{row.group}</td>
                        <td>
                          <b>{row.itemName || "—"}</b>
                        </td>
                        <td>{row.lotNumber || "ثبت نشده"}</td>
                        <td>
                          {row.quantity
                            ? `${formatNumber(row.quantity)} ${row.unit}`
                            : "—"}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="empty-cell">
                        برای این Lot هنوز جزئیات مصرف متصل ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
          </article>
        </>
      )}
    </section>
  );
}
