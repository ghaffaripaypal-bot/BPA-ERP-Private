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


export function PpcView({
  plans,
  orders,
  injectionPlans,
  records,
  products,
  revisions,
  lines,
  items,
  catalogItems,
  onNavigate, currentUser,
  loading = false, loadError = "", onRetry,
  injectionLoading = false, injectionError = "", injectionRestricted = false, onRetryInjection,
}: {
  currentUser?: FactoryUser;
  plans: ProductionPlanRecord[];
  orders: ProductionOrder[];
  injectionPlans: InjectionWeeklyPlan[];
  records: WorkflowRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  items: InventoryItem[];
  catalogItems: InventoryCatalogItem[];
  onNavigate: (view: View) => void;
  loading?: boolean; loadError?: string; onRetry?: () => void;
  injectionLoading?: boolean; injectionError?: string; injectionRestricted?: boolean; onRetryInjection?: () => void;
}) {
  const effectiveLoading=loading, effectiveError=loadError;
  const retry=()=>onRetry?.();
  const [tab, setTab] = useState("overview");
  const [mrpPlanFilter, setMrpPlanFilter] = useState("all");
  useEffect(() => {
    const root = document.querySelector(".ppc-page");
    const heading = root?.querySelector("h1");
    if (heading) heading.textContent = "مرکز برنامه‌ریزی تولید";
    root?.querySelectorAll("button").forEach((button) => {
      if (button.textContent?.includes("خردکردن و ابلاغ"))
        button.textContent = "تنظیم و ابلاغ برنامه اجرایی";
    });
  }, [tab]);
  const availableItems = items;
  const availableCatalogItems = catalogItems;
  const activePlans = plans.filter((plan) => plan.status === "active");
  const totalOpenOrders = orders.filter(
    (order) => order.status === "released",
  ).length;
  const [supplyOrders,setSupplyOrders]=useState<any[]|null>(null);
  const [supplyError,setSupplyError]=useState('');
  useEffect(()=>{const c=new AbortController();void(async()=>{try{const r=await fetch('/api/material-needs',{cache:'no-store',signal:c.signal}),d=await r.json();if(!r.ok||!Array.isArray(d.supplyOrders))throw Error(d.error||'محاسبهٔ تأمین دریافت نشد.');setSupplyOrders(d.supplyOrders);setSupplyError('');}catch(e){if(!c.signal.aborted)setSupplyError(e instanceof Error?e.message:'دریافت انجام نشد.');}})();return()=>c.abort();},[orders]);
  const allMaterialNeeds=summarizeSupply(supplyOrders||[]);
  if(!supplyOrders||supplyError)allMaterialNeeds.issues.push({lineId:'',itemName:'تأمین',reason:supplyError||'در حال دریافت نیاز واقعی دستورها…'});
  const materialNeeds=summarizeSupply((supplyOrders||[]).filter(o=>mrpPlanFilter==='all'||o.planId===mrpPlanFilter));
  const materialRows = allMaterialNeeds.filter((row) => row.shortage > 0);
  const plansWithoutBom = activePlans.filter((plan) => {
    const product = catalogProductForPlan(products, plan.productName);
    return !revisions.some(
      (revision) =>
        revision.productId === product?.id &&
        revision.status === "active" &&
        lines.some((line) => line.bomRevisionId === revision.id),
    );
  });
  const tabs = [
    { id: "overview", label: "نمای کلی" },
    { id: "schedule", label: "زمان‌بندی" },
    { id: "capacity", label: "ظرفیت و پیشرفت" },
    { id: "mrp", label: "نیاز مواد MRP" },
  ];
  return (
    <section className="ppc-page">
      {activePlans.some(p=>productionDateKey(p.dueDate)<toJalaliString(new Date()))&&<p className="notice">برنامه‌های فعال سررسیدگذشته در MRP حفظ شده‌اند؛ سررسید گذشته به معنی لغو نیاز مواد نیست. آن‌ها را ببندید یا تاریخ اجرا را با ثبت علت اصلاح کنید.</p>}
      {activePlans.some(p=>planCalendarIssue(p))&&<p className="notice">ماه بعضی برنامه‌ها با بازهٔ اجرا متفاوت است؛ عنوان ماه بازنویسی نشده و انتقال/اشتباه باید توسط برنامه‌ریزی تعیین تکلیف شود.</p>}
      {tab==='capacity' && <ProductionProgressReport/>}
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">برنامه‌ریزی، کنترل ظرفیت و نیاز مواد</p>
          <h1>مرکز برنامه‌ریزی PPC</h1>
          <p className="muted">
            تصمیم‌های ماهانه، اجرای روزانه، برنامه تزریق و کمبودهای BOM در یک
            کارپوشه.
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => onNavigate("material-needs")}
          >
            ریز MRP و پیشنهاد خرید
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => onNavigate("work-orders")}
          >
            خردکردن و ابلاغ تولید
          </button>
        </div>
      </div>
      <WorkspaceSubnav
        label="بخش‌های PPC"
        items={tabs}
        active={tab}
        onChange={setTab}
      />
      <DataFeedback loading={effectiveLoading} error={effectiveError} onRetry={retry} label="اطلاعات برنامه‌ریزی و تولید"/>
      {!effectiveLoading&&!effectiveError&&<BomCalculationWarning productIds={plans.filter(p=>p.status==="active").map(p=>catalogProductForPlan(products,p.productName)?.id||"")} revisions={revisions} lines={lines} catalogItems={availableCatalogItems}/>}
      {!effectiveLoading&&!effectiveError&&<section className="kpi-grid plan-kpis">
        <article className="kpi-card">
          <span>دستور باز (همه ابلاغ‌ها)</span>
          <strong>{formatNumber(totalOpenOrders)}</strong>
          <small>نیازمند پیگیری سرپرست تولید</small>
        </article>
        <article className="kpi-card">
          <span>کسری مواد (دامنه مستقل MRP)</span>
          <strong>{allMaterialNeeds.issues.length?"نامشخص":formatNumber(materialRows.length)}</strong>
          <small>{allMaterialNeeds.issues.length?"BOM نیازمند اصلاح است؛ کسری کامل محاسبه نشده":"از "+formatNumber(allMaterialNeeds.length)+" قلم BOM فعال"}</small>
        </article>
      </section>}
      {plansWithoutBom.length > 0 && (
        <article className="notice">
          <div className="pulse" />
          <div>
            <b>برنامه بدون BOM فعال</b>
            <span>
              {plansWithoutBom
                .map((plan) => `${plan.productName} (${plan.planCode})`)
                .join("، ")}
              ؛ تا تعریف BOM کامل، MRP و ابلاغ تولید برای این ردیف صادر نمی‌شود.
            </span>
          </div>
          <button
            type="button"
            className="row-edit"
            onClick={() => onNavigate("bom")}
          >
            تکمیل BOM
          </button>
        </article>
      )}
      {(tab === "overview" || tab === "capacity") && <ProductionKpiScopePanel currentUser={currentUser} revision={records}/>}
      {tab === "schedule" && (
        <section className="split-grid">
          <article className="panel table-panel">
            <div className="panel-head">
              <h3>دستورهای تولید</h3>
              <button
                type="button"
                className="row-edit"
                onClick={() => onNavigate("work-orders")}
              >
                خردکردن و ابلاغ
              </button>
            </div>
            <ul className="board-list">
              {orders.length ? (
                orders.slice(0, 8).map((order) => (
                  <li key={order.id}>
                    <span>▦</span>
                    <div>
                      <b>{order.productName}</b>
                      <small>
                        {displayDigits(order.workDate)} · {formatNumber(order.targetCount)} عدد
                        · BOM {order.bomRevisionNo}
                      </small>
                    </div>
                  </li>
                ))
              ) : (
                <li>
                  <span>—</span>
                  <div>
                    <b>ابلاغی ثبت نشده است</b>
                    <small>
                      بعد از انتخاب BOM، برنامه ماهانه را برای آقای یزدان به
                      ابلاغ روزانه خرد کنید.
                    </small>
                  </div>
                </li>
              )}
            </ul>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <h3>برنامه تزریق مستقل</h3>
              {!injectionRestricted && <button
                type="button"
                className="row-edit"
                onClick={() => onNavigate("injection-plan")}
              >
                مشاهده همه
              </button>}
            </div>
            {injectionRestricted ? <p className="notice">مشاهدهٔ برنامهٔ تزریق برای این حساب مجاز نیست؛ سایر اطلاعات برنامه‌ریزی و نیاز مواد در دسترس‌اند.</p> : <>
            <DataFeedback loading={injectionLoading} error={injectionError} onRetry={onRetryInjection} label="برنامه‌های تزریق"/>
            {!injectionLoading && !injectionError && <ul className="board-list">
              {injectionPlans.length ? (
                injectionPlans.slice(0, 8).map((row) => (
                  <li key={row.id}>
                    <span>◉</span>
                    <div>
                      <b>{row.partName || row.productName}</b>
                      <small>
                        {row.machineCode} · قالب {row.moldCode || "—"} ·{" "}
                        {formatNumber(row.targetCount)} عدد
                      </small>
                    </div>
                  </li>
                ))
              ) : (
                <li>
                  <span>—</span>
                  <div>
                    <b>برنامه تزریق ثبت نشده است</b>
                    <small>
                      برنامه تزریق مستقل از برنامه ماهانه، براساس قالب و دستگاه
                      ثبت می‌شود.
                    </small>
                  </div>
                </li>
              )}
            </ul>}</>}
          </article>
        </section>
      )}
      {tab === "mrp" && <fieldset disabled={effectiveLoading || Boolean(effectiveError)} style={{border:0,padding:0,margin:0,minWidth:0}} onSubmitCapture={event=>{if(effectiveLoading || effectiveError){event.preventDefault();event.stopPropagation();}}}><ProductionSupplyPanel DatePicker={JalaliDatePicker} refreshToken={orders}/></fieldset>}

    </section>
  );
}
