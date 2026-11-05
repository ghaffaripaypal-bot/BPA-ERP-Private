"use client";
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {NumericInput} from '../NumericInput';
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


export function SterileDispatchView({
  currentUser,
  items,
  dispatches,
  canCreate,
  untraceableCount=0,
  loading = false,
  loadError = "",
  onRetry,
  onChanged,
}: {
  currentUser: FactoryUser;
  items: InventoryItem[];
  dispatches: SterileDispatch[];
  canCreate: boolean;
  untraceableCount?:number;
  loading?: boolean;
  loadError?: string;
  onRetry?: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const dispatchDraftActions=useDraftActions("sterile:dispatch:new");
  const [itemId, setItemId] = useDraftState("sterile:dispatch:new","itemId","");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [caseId,setCaseId]=useState('');
  const isMissingLot = (item: InventoryItem) =>
    ["", "—", "-", "بدون", "نامشخص"].includes((item.lotNumber || "").trim());
  const missingLotItems = items.filter(isMissingLot);
  const orderedItems = [...items].sort((a, b) => Number(isMissingLot(a)) - Number(isMissingLot(b)));
  const selectedItem = items.find((item) => item.id === itemId);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await operationFetch("/api/sterile-dispatches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inventoryItemId: itemId,
          quantity: form.get("quantity"),
          dispatchDate: form.get("dispatchDate"),
          dispatchTime: form.get("dispatchTime"),
          destinationName: form.get("destinationName"),
          waybillNo: form.get("waybillNo"),
          recipientName: form.get("recipientName"),
          driverName: form.get("driverName"),
          vehiclePlate: form.get("vehiclePlate"),
          notes: form.get("notes"),
        }),
      }, currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت خروج از کارخانه انجام نشد.");
      markFormCommitted(formElement);formElement.reset();
      setItemId("");
      setMessage(
        "حواله خروج ثبت شد؛ موجودی محصول نهایی کاهش یافت و گردش کارخانه برای این مقدار پایان یافت.",
      );
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت خروج از کارخانه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">آخرین مرحله گردش داخل کارخانه</p>
          <h1>خروج محصول نهایی برای استریل</h1>
          <p className="muted">
            خروج از کارخانه یک بار از موجودی کم می‌شود؛ مدارک و رسید شرکت استریل
            در پروندهٔ همان خروج تکمیل می‌شوند.
          </p>
        </div>
        <span className="revision-chip">پایان گردش کارخانه</span>
      </div>
      <OperationRecovery endpoint="/api/sterile-dispatches" userId={currentUser.id} canCancel={canCreate} onResolved={async(result)=>{
        setError("");if(result.status==="committed"){dispatchDraftActions.commit();setItemId("");}await onChanged();
      }} />
      {!loading && !loadError && missingLotItems.length > 0 && (
        <p className="notice" role="status" style={{ display: "block" }}>
          <strong>{formatNumber(untraceableCount || missingLotItems.length)} ردیف موجودی فاقد شماره لات است.</strong>{" "}
          این هشدار مانع ثبت خروج نیست؛ شماره لات فقط با سند مرجع و تأیید مسئول تکمیل می‌شود.{" "}
          <a href="#sterile-missing-lot-items">مشاهده فهرست اقلام فاقد شماره لات</a>
        </p>
      )}
      {canCreate && (
        <DraftForm draftId="sterile:dispatch:new" className="panel production-plan-form" onSubmit={submit}>
          <fieldset className="module-fields" disabled={saving || loading || Boolean(loadError)}>
          <div className="panel-head">
            <div>
              <h3>حواله خروج جدید</h3>
              <p>
                محصول از موجودی مجاز انبار محصول نهایی انتخاب می‌شود؛ ثبت نشدن
                شماره لات فقط هشدار دارد و مانع ثبت خروج نیست.
              </p>
            </div>
          </div>
          <div className="fields three">
            <label>
              محصول و شماره لات
              <select
                value={itemId}
                onChange={(event) => setItemId(event.target.value)}
                aria-describedby={selectedItem && isMissingLot(selectedItem) ? "sterile-lot-warning" : undefined}
                required
              >
                <option value="">انتخاب موجودی محصول نهایی</option>
                {orderedItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.itemName} · {isMissingLot(item) ? "فاقد شماره لات — نیازمند تکمیل" : `شماره لات ${item.lotNumber}`} · موجودی{" "}
                    {formatNumber(item.currentQty)} {item.unit}
                  </option>
                ))}
              </select>
              {selectedItem && isMissingLot(selectedItem) && (
                <span id="sterile-lot-warning" className="notice" role="status">
                  شماره لات ثبت نشده؛ این هشدار مانع ثبت نیست. تکمیل شماره لات نیازمند سند مرجع و تأیید مسئول است.
                </span>
              )}
            </label>
            <label>
              تعداد خروج
              <NumericInput
                name="quantity"
                type="number"
                min={selectedItem?.unit === "عدد" ? 1 : 0.001}
                max={selectedItem?.currentQty}
                step={selectedItem?.unit === "عدد" ? 1 : 0.001}
                required
              />
            </label>
            <JalaliDatePicker
              label="تاریخ خروج"
              name="dispatchDate"
              defaultValue={toJalaliString(new Date())}
            />
            <div className="time-field">
              ساعت خروج
              <Time24Picker name="dispatchTime" label="خروج برای استریل"/>
            </div>
            <label>
              مقصد استریل
              <input
                name="destinationName"
                placeholder="نام مرکز استریل"
                required
              />
            </label>
            <label>
              تحویل‌گیرنده
              <input
                name="recipientName"
                placeholder="نام شخص یا شرکت حمل"
                required
              />
            </label>
          </div>
          <div className="fields three">
            <label>
              شماره حواله / بارنامه
              <input name="waybillNo" />
            </label>
            <label>
              نام راننده
              <input name="driverName" />
            </label>
            <label>
              پلاک خودرو
              <input name="vehiclePlate" />
            </label>
          </div>
          <label className="full-field note-field">
            توضیحات
            <textarea
              name="notes"
              placeholder="شرایط تحویل، تعداد کارتن یا توضیح تکمیلی"
            />
          </label>
          {error && <div className="form-error">{readableError(error)}</div>}
          <div className="form-actions">
            <button className="primary" disabled={saving || !selectedItem}>
              {saving ? "در حال ثبت…" : "ثبت خروج و کسر موجودی"}
            </button>
          </div>
          </fieldset>
        </DraftForm>
      )}
      {error && !canCreate && <div className="form-error">{readableError(error)}</div>}
      {message && <div className="profile-success">{message}</div>}
      {!loading && !loadError && missingLotItems.length > 0 && (
        <article id="sterile-missing-lot-items" className="panel">
          <h3>اقلام فاقد شماره لات</h3>
          <ul>
            {missingLotItems.map((item) => (
              <li key={item.id}>{item.itemName} · موجودی {formatNumber(item.currentQty)} {item.unit} · شماره لات ثبت نشده</li>
            ))}
          </ul>
        </article>
      )}
      <DataFeedback loading={loading} error={loadError} label="حواله‌های خروج استریل" onRetry={onRetry} />
      {!loading && !loadError && <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>دفتر حواله‌های خروج برای استریل</h3>
            <p>
              سوابق ثبت‌شده حذف نمی‌شوند و برای دفتر مرکزی قابل گزارش‌گیری
              هستند.
            </p>
          </div>
          <span className="badge blue">
            {loading ? "در حال دریافت…" : loadError ? "نامشخص" : `${formatNumber(dispatches.length)} حواله`}
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable label="حواله‌های استریل">
            <thead>
              <tr>
                <th>حواله</th>
                <th>تاریخ و ساعت</th>
                <th>محصول / Lot</th>
                <th>مقدار</th>
                <th>مقصد / تحویل‌گیرنده</th>
                <th>حمل</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {dispatches.length ? (
                dispatches.map((dispatch) => (
                  <tr key={dispatch.id}>
                    <td>
                      <b>{dispatch.dispatchNo}</b>
                      <small className="table-subline">
                        {dispatch.waybillNo
                          ? `بارنامه ${dispatch.waybillNo}`
                          : "بدون بارنامه"}
                      </small>
                    </td>
                    <td>
                      {displayDigits(dispatch.dispatchDate)}
                      <small className="table-subline">
                        {dispatch.dispatchTime || "ساعت ثبت نشده"}
                      </small>
                    </td>
                    <td>
                      <b>{dispatch.itemName}</b>
                      <small className="table-subline">
                        Lot: {dispatch.lotNumber || "—"}
                      </small>
                    </td>
                    <td>
                      {formatNumber(dispatch.quantity)} {dispatch.unit}
                    </td>
                    <td>
                      {dispatch.destinationName}
                      <small className="table-subline">
                        تحویل: {dispatch.recipientName}
                      </small>
                    </td>
                    <td>
                      {dispatch.driverName || "—"}
                      <small className="table-subline">
                        {dispatch.vehiclePlate || "پلاک ثبت نشده"}
                      </small>
                    </td>
                    <td>{dispatch.createdByName}</td>
                    <td>
                      <span className={'status '+(dispatch.status==='dispatched_open'?'pending':'done')}>
                        {dispatch.status==='dispatched_open'?'مدارک در حال تکمیل':'خارج‌شده؛ پایان کارخانه'}
                      </span>
                      <button type="button" className="secondary" onClick={()=>setCaseId(dispatch.id)}>پرونده و مدارک</button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    هنوز خروجی برای استریل ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>}
      {caseId&&<SterileCasePanel key={caseId} dispatchId={caseId} userId={currentUser.id} canRecord={canCreate} onClose={()=>setCaseId('')} onChanged={onChanged}/>}
    </section>
  );
}
