"use client";
import {DraftForm,useDraftState} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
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


function ReleaseReceiptDraft({id,onDate,children}:{id:string;onDate:(id:string,date:string)=>void;children:React.ReactNode}){
 const [date,setDate]=useDraftState(`warehouse:release-receipt:${id}`,"date",()=>toJalaliString(new Date()));
 useEffect(()=>{onDate(id,date);},[id,date,onDate]);
 return <DraftForm draftId={`warehouse:release-receipt:${id}`} onSubmit={event=>event.preventDefault()}><JalaliDatePicker label="تاریخ خروج / ورود انبار" value={date} onChange={setDate}/>{children}</DraftForm>;
}
export function TransfersView({
  currentUser,
  warehouses,
  items,
  transfers,
  permissions,
  releases,
  onChanged,
  loading,
  loadError,
  onRetry,
  focusTransferId,
  focusToken,
  releaseLoading,
  releaseLoadError,
  onRetryReleases,
  focusReleaseId,
  releaseFocusToken,
}: {
  currentUser: FactoryUser;
  warehouses: Warehouse[];
  items: InventoryItem[];
  transfers: WarehouseTransfer[];
  permissions: TransferPermissions;
  releases: QualityRelease[];
  onChanged: () => Promise<void>;
  loading?: boolean;
  loadError?: string;
  onRetry?: () => Promise<void>;
  focusTransferId?: string;
  focusToken?: number;
  releaseLoading?: boolean;
  releaseLoadError?: string;
  onRetryReleases?: () => Promise<void>;
  focusReleaseId?: string;
  releaseFocusToken?: number;
}) {
  const formRef=useRef<HTMLFormElement>(null);
  const [receiptDates,setReceiptDates]=useState<Record<string,string>>({});
  const onReceiptDate=useCallback((id:string,date:string)=>setReceiptDates(all=>all[id]===date?all:{...all,[id]:date}),[]);
  const operationBusy=useRef(false);
  const [message,setMessage]=useState("");
  const [itemId,setItemId]=useDraftState("warehouse:transfer:new","itemId","");
  const [quantity,setQuantity]=useDraftState("warehouse:transfer:new","quantity","");
  const [sourceWarehouseId, setSourceWarehouseId] = useDraftState("warehouse:transfer:new","sourceWarehouseId","");
  const [targetWarehouseId, setTargetWarehouseId] = useDraftState("warehouse:transfer:new","targetWarehouseId","");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [transferQuery, setTransferQuery] = useState("");
  const [focusedOnlyId, setFocusedOnlyId] = useState("");
  const [transferPageSize, setTransferPageSize] = useState(20);
  const [transferVisibleCount, setTransferVisibleCount] = useState(20);
  const [releaseQuery,setReleaseQuery] = useState("");
  const [focusedReleaseOnlyId,setFocusedReleaseOnlyId] = useState("");
  const [releaseVisibleCount,setReleaseVisibleCount] = useState(20);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setTransferPageSize(media.matches ? 20 : 100);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => setTransferVisibleCount(transferPageSize), [transferQuery,transferPageSize]);
  useEffect(() => setReleaseVisibleCount(transferPageSize), [releaseQuery,transferPageSize]);
  const transferNeedle = normalizeSelectSearch(transferQuery);
  const filteredTransfers = transfers.filter(row => focusedOnlyId ? row.id === focusedOnlyId : !transferNeedle || normalizeSelectSearch(
    [row.transferNo,row.sourceWarehouseName,row.targetWarehouseName,row.itemName,row.lotNumber,
      row.requestedByName,row.status,row.qcStatus,row.requestedAt].join(" "),
  ).includes(transferNeedle));
  const displayedTransfers = filteredTransfers.slice(0,transferVisibleCount);
  useEffect(() => {
    if (!focusTransferId || loading) return;
    const row = transfers.find(item => item.id === focusTransferId);
    if (!row) return;
    setFocusedOnlyId(row.id);
    setTransferQuery(row.transferNo);
  }, [focusTransferId, focusToken, loading, transfers]);
  useEffect(() => { if (!focusTransferId) setFocusedOnlyId(""); }, [focusTransferId]);
  useEffect(() => {
    if (!focusTransferId || loading) return;
    const row = document.getElementById(`transfer-${focusTransferId}`);
    if (!row) return;
    row.scrollIntoView({block:"center",behavior:"smooth"});
    row.focus({preventScroll:true});
  }, [focusTransferId, focusToken, focusedOnlyId, loading, transferVisibleCount, transfers]);
  const releaseNeedle=normalizeSelectSearch(releaseQuery);
  const filteredReleases=releases.filter(row=>focusedReleaseOnlyId?row.id===focusedReleaseOnlyId:!releaseNeedle||normalizeSelectSearch(
    `${row.releaseNo} ${row.itemName} ${row.lotNumber} ${row.targetWarehouseName} ${row.status} ${row.createdByName} ${row.createdAt}`,
  ).includes(releaseNeedle));
  useEffect(() => {
    if (!focusReleaseId || releaseLoading) return;
    const row=releases.find(item=>item.id===focusReleaseId);
    if (!row) return;
    setFocusedReleaseOnlyId(row.id);setReleaseQuery(row.releaseNo);
  }, [focusReleaseId,releaseFocusToken,releaseLoading,releases]);
  useEffect(() => {if(!focusReleaseId)setFocusedReleaseOnlyId("");},[focusReleaseId]);
  useEffect(() => {
    if(!focusReleaseId||releaseLoading)return;
    const row=document.getElementById(`release-${focusReleaseId}`);
    if(!row)return;
    row.scrollIntoView({block:"center",behavior:"smooth"});row.focus({preventScroll:true});
  },[focusReleaseId,releaseFocusToken,focusedReleaseOnlyId,releaseLoading,releaseVisibleCount,releases]);
  const activeWarehouses = warehouses.filter((warehouse) => warehouse.isActive);
  const sourceItems = items.filter(
    (item) =>
      item.warehouseId === sourceWarehouseId && Number(item.currentQty) > 0,
  );
  const recordWarehouses = activeWarehouses.filter(w => permissions.recordWarehouseIds.includes(w.id));
  const selectedItem=sourceItems.find(item=>item.id===itemId);
  const issues=warehouseFormReview({warehouses:recordWarehouses,targets:activeWarehouses,sourceId:sourceWarehouseId,targetId:targetWarehouseId,items:sourceItems,itemId,quantity,stock:true,transfer:true});
  const clearForm=()=>{setItemId("");setQuantity("");};
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(operationBusy.current)return;
    if(issues.length){focusReviewTarget(formRef.current,issues[0].target);return;}
    operationBusy.current=true;setMessage("");
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    const form = new FormData(formElement);
    try {
      const response = await operationFetch("/api/warehouse-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          sourceWarehouseId,
          targetWarehouseId,
          itemId: form.get("itemId"),
          quantity: warehouseQuantity(quantity),
          movementDate: form.get("movementDate"),
          notes: form.get("notes"),
        }),
      }, currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت حواله انجام نشد.");
      markFormCommitted(formElement);formElement.reset();
      clearForm();setTargetWarehouseId("");markFormSaved(formElement);
      setMessage("حواله ثبت شد؛ ارسال مبدا و دریافت مقصد مراحل جداگانه‌اند.");
      const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت حواله انجام نشد.");
    } finally {
      operationBusy.current=false;setSaving(false);
    }
  };
  const act = async (
    transfer: WarehouseTransfer,
    action: "dispatch" | "receive",
  ) => {
    if(operationBusy.current)return;operationBusy.current=true;
    setError("");setMessage("");setSaving(true);
    try {
    const response = await operationFetch("/api/warehouse-transfers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        id: transfer.id,
        movementDate: toJalaliString(new Date()),
      }),
    }, currentUser.id);
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "عملیات حواله انجام نشد.");
      return;
    }
    setMessage(action==="dispatch"?"ارسال حواله ثبت شد؛ مرحلهٔ دریافت مقصد باقی است.":action==="receive"?"دریافت حواله و ورود مقصد ثبت شد.":"نتیجهٔ بررسی QC حواله ثبت شد.");
    const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
    } catch(error) {setError(error instanceof Error?error.message:"عملیات حواله انجام نشد.");}
    finally {operationBusy.current=false;setSaving(false);}
  };
  const receiveRelease = async (release: QualityRelease,submittedForm:HTMLFormElement|null) => {
    if(operationBusy.current)return;operationBusy.current=true;
    setError("");setMessage("");setSaving(true);
    try {
    const response = await fetch("/api/quality-releases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "receive",
        receiptDate:receiptDates[release.id]||toJalaliString(new Date()),
        id: release.id,
        comment: "دریافت فیزیکی؛ QC صرفاً اطلاعاتی است",
      }),
    });
    const data = (await response.json()) as { error?: string; reinspectionOnly?: boolean };
    if (!response.ok) {
      setError(data.error || "ثبت ورود بچ انجام نشد.");
      return;
    }
    markFormCommitted(submittedForm);
    setMessage(data.reinspectionOnly ? "پیگیری دریافت‌شده ثبت شد؛ موجودی دوباره افزایش نیافت و نتیجهٔ QC تغییر نکرد." : "دریافت بچ و ورود به انبار ثبت شد.");
    const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
    }catch(error){setError(error instanceof Error?error.message:"ثبت ورود بچ انجام نشد.");}
    finally{operationBusy.current=false;setSaving(false);}
  };
  const statusLabel: Record<WarehouseTransfer["status"], string> = {
    requested: "در انتظار ارسال مبدا",
    dispatched: "ارسال شد - منتظر تایید مقصد",
    received: "دریافت و تکمیل شد",
  };
  const quickRoutes = [
    ["WH-CLEAN", "WH-PACK", "کلین‌روم → بسته‌بندی"],
    ["WH-PACK", "WH-FP", "بسته‌بندی → محصول نهایی"],
    ["WH-RAW", "WH-CLEAN", "مواد اولیه → کلین‌روم"],
    ["WH-CLEAN", "WH-SCRAP", "کلین‌روم → ضایعات"],
    ["WH-SCRAP", "WH-MILL", "ضایعات پلیمری → آسیاب"],
  ] as const;
  return (
    <section>
      <ComponentProcessing />
      {["usr-ghavamzadeh","usr-vahedi"].includes(currentUser.id)&&<PurchaseCleanroomCustody currentUser={currentUser} DatePicker={JalaliDatePicker} onChanged={onChanged}/>}
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">حواله، QC و تأیید دریافت مقصد</p>
          <h1>انتقال بین انبارها</h1>
          <p className="muted">
            ورود مقصد با ثبت دریافت فیزیکی انجام می‌شود؛ QC صرفاً اطلاعاتی است و هیچ وضعیت QC مانع گردش نیست. Lot و کنترل موجودی حفظ می‌شوند.
          </p>
        </div>
        <span className="revision-chip">چرخه کنترل‌شده</span>
      </div>
      {error && <div role="alert" className="form-error">{readableError(error)}</div>}
      {message && <div role="status" className="profile-success">{message}</div>}
      {([
        ["create","نتیجه ایجاد حواله قبلی",recordWarehouses.length>0],
        ["dispatch","نتیجه ارسال قبلی حواله",permissions.recordWarehouseIds.length>0],
        ["receive","نتیجه دریافت قبلی حواله",permissions.approveWarehouseIds.length>0],
        ["qc-approve","نتیجه تأیید قبلی QC حواله",permissions.canQc],
        ["qc-reject","نتیجه رد قبلی QC حواله",permissions.canQc],
      ] as const).map(([action,title,canCancel])=><OperationRecovery key={action} endpoint="/api/warehouse-transfers" userId={currentUser.id} action={action} title={title} canCancel={canCancel} onResolved={async(result)=>{
        setError("");if(result.status==="committed"){if(action==="create")markFormCommitted(formRef.current);setMessage("عملیات قبلی حواله ثبت شده است؛ دوباره ثبت نکنید.");}
        const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
      }} />)}
      {recordWarehouses.length > 0 && <DraftForm draftId="warehouse:transfer:new" ref={formRef} className="panel transfer-form" onSubmit={submit}>
        <fieldset className="warehouse-field-lock" disabled={saving}>
        <div className="panel-head">
          <div>
            <h3>ثبت حواله انتقال</h3>
            <p>
              برای تحویل قطعه به کلین‌روم، انتقال به بسته‌بندی، محصول نهایی و
              ضایعات از مسیر آماده استفاده کنید.
            </p>
          </div>
        </div>
        <div className="quick-routes">
          <b>مسیر آماده:</b>
          {quickRoutes.filter(([source,target])=>recordWarehouses.some(w=>w.code===source)&&activeWarehouses.some(w=>w.code===target)).map(([sourceCode, targetCode, label]) => (
            <button
              type="button"
              key={label}
              onClick={() => {
                void requestFormContextChange(formRef.current,()=>{clearForm();
                setSourceWarehouseId(
                  activeWarehouses.find(
                    (warehouse) => warehouse.code === sourceCode,
                  )?.id || "",
                );
                setTargetWarehouseId(
                  activeWarehouses.find(
                    (warehouse) => warehouse.code === targetCode,
                  )?.id || "",
                );
                });
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="fields four">
          <label>
            انبار مبدا
            <select data-form-context="true" data-review-target="source"
              value={sourceWarehouseId}
              onChange={event=>void changeFormSelect(event,sourceWarehouseId,value=>{clearForm();setSourceWarehouseId(value);if(value===targetWarehouseId)setTargetWarehouseId("");})}
              required
            >
              <option value="">انتخاب مبدا</option>
              {recordWarehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            انبار مقصد
            <select data-form-context="true" data-review-target="target"
              value={targetWarehouseId}
              onChange={event=>void changeFormSelect(event,targetWarehouseId,value=>{clearForm();setTargetWarehouseId(value);})}
              required
            >
              <option value="">انتخاب مقصد</option>
              {activeWarehouses
                .filter((warehouse) => warehouse.id !== sourceWarehouseId)
                .map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            کالا / Lot مبدا
            <select name="itemId" data-review-target="item" data-form-context="true" data-searchable-select="true" value={itemId} onChange={event=>void changeFormSelect(event,itemId,value=>{setItemId(value);setQuantity("");})} required disabled={!sourceWarehouseId}>
              <option value="">انتخاب کالا</option>
              {sourceItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.itemName} · Lot {item.lotNumber || "—"} · مانده{" "}
                  {formatNumber(item.currentQty)} {item.unit}
                </option>
              ))}
            </select>
          </label>
          <label>
            مقدار
            <input
              name="quantity"
              type="text" inputMode="decimal" data-review-target="quantity"
              value={quantity} onChange={event=>setQuantity(event.target.value)}
              required
            />
          </label>
        </div>
        {selectedItem && <p className="context-strip">ماندهٔ مبدا: {formatNumber(selectedItem.currentQty)} {selectedItem.unit} · Lot: {selectedItem.lotNumber || "—"} · واحد و Lot هنگام انتقال حفظ می‌شوند.</p>}
        <div className="fields two">
          <JalaliDatePicker
            label="تاریخ حواله"
            name="movementDate"
            defaultValue={toJalaliString(new Date())}
          />
          <label>
            توضیحات
            <textarea
              name="notes"
              placeholder="مثلاً تحویل قطعه تزریق‌شده به کلین‌روم"
            />
          </label>
        </div>
        <FormReview issues={issues} formRef={formRef} busy={saving}/>
        <div className="form-actions">
          <button className="primary" disabled={saving || issues.length>0}>
            {saving ? "در حال ثبت…" : "ثبت حواله"}
          </button>
        </div>
        </fieldset>
      </DraftForm>}
      <article className="panel table-panel quality-release-table">
        {releaseLoadError && <div className="form-error" role="alert">{readableError(releaseLoadError)}{onRetryReleases&&<button type="button" onClick={()=>void onRetryReleases()}>تلاش دوباره</button>}</div>}
        {releaseLoading && <p role="status">در حال دریافت بچ‌های مجاز…</p>}
        {focusReleaseId && !releaseLoading && !releaseLoadError && !releases.some(row=>row.id===focusReleaseId) && <p className="notice" role="status">بچ مرتبط با اعلان در فهرست مجاز پیدا نشد؛ ممکن است وضعیت یا دسترسی آن تغییر کرده باشد.</p>}
        <label className="audit-route-search">جست‌وجوی بچ‌های خروجی
          <input type="search" value={releaseQuery} onChange={event=>{setFocusedReleaseOnlyId("");setReleaseQuery(event.target.value);}} placeholder="شماره بچ، کالا، Lot یا انبار" />
        </label>
        {focusedReleaseOnlyId && <p className="form-hint" role="status">بچ مرتبط با اعلان نمایش داده شد. برای دیدن همه، جست‌وجو را پاک کنید.</p>}
        <div className="panel-head">
          <div>
            <h3>بچ‌های خروجی تولید و QC</h3>
            <p>
              تعیین نتیجه فقط در منوی «کنترل کیفیت تخصصی» انجام می‌شود؛ اینجا
              انبار مقصد مستقل از نتیجه QC دریافت می‌کند؛ دریافت فیزیکی به معنی تأیید کیفیت نیست.
            </p>
          </div>
          <span className="badge amber">
            {formatNumber(
              releases.filter((release) => release.status !== "received" && release.status !== "voided")
                .length,
            )}{" "}
            باز
          </span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>بچ</th>
                <th>مبدأ / مقصد</th>
                <th>کالا و Lot</th>
                <th>تعداد</th>
                <th>وضعیت</th>
                <th>توضیح QC</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {filteredReleases.length ? (
                filteredReleases.slice(0,releaseVisibleCount).map((release) => {
                  const canReceiveRelease =
                    permissions.approveWarehouseIds.includes(release.targetWarehouseId);
                  return (
                    <tr key={release.id} id={`release-${release.id}`} tabIndex={-1} className={release.id===focusReleaseId?"notification-target-row":undefined}>
                      <td>
                        <b>{release.releaseNo}</b>
                        <small className="table-subline">
                          {displayDigits(normalizeJalaliDate(release.createdAt))}
                        </small>
                      </td>
                      <td>
                        {release.sourceType === "injection"
                          ? "تزریق"
                          : release.sourceType === "packaging"
                            ? "بسته‌بندی"
                            : "مونتاژ"}{" "}
                        → {release.targetWarehouseName}
                      </td>
                      <td>
                        <b>{release.itemName}</b>
                        <small className="table-subline">
                          Lot: {release.lotNumber || "—"}
                        </small>
                      </td>
                      <td>
                        {formatNumber(release.quantity)} {release.unit}
                      </td>
                      <td>
                        <span
                          className={`status ${release.status === "received" ? "done" : release.status === "qc_rejected" ? "pending" : "active"}`}
                        >
                          {release.status === "pending_qc"
                            ? "نتیجه QC ثبت نشده"
                            : release.status === "qc_approved"
                              ? "نتیجه QC: قبول"
                              : release.status === "qc_rejected"
                                ? "نتیجه QC: رد"
                                : release.status === "voided" || release.status === "cancelled" ? "باطل‌شده؛ سابقه محفوظ" : release.status !== "received" ? `وضعیت QC: ${release.qcStatus || release.status} (اطلاعاتی)` : (!release.qcStatus || ["pending_qc","unknown"].includes(release.qcStatus)) ? "وارد انبار؛ نتیجه QC ثبت نشده" : release.qcStatus === "qc_rejected" ? "وارد انبار؛ نتیجه QC: رد (اطلاعاتی)" : "وارد انبار شد"}
                        </span>
                      </td>
                      <td>
                        {release.qcComment ||
                          (release.status === "pending_qc"
                            ? "از فرم تخصصی ثبت شود"
                            : "—")}
                      </td>
                      <td>
                        <div className="row-actions">
                          {(release.canReceive === undefined ? releaseCanReceive(release.status) : Boolean(release.canReceive)) &&
                            canReceiveRelease && (
                              <ReleaseReceiptDraft id={release.id} onDate={onReceiptDate}><button
                                type="button"
                                className="row-edit"
                                disabled={saving} onClick={event => void receiveRelease(release,event.currentTarget.form)}
                              >
                                ثبت ورود انبار
                              </button></ReleaseReceiptDraft>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    {releaseLoading ? "در حال دریافت بچ‌ها…" : releaseLoadError ? "دریافت بچ‌ها کامل نشد؛ دوباره تلاش کنید." : releaseNeedle ? "بچی با این عبارت پیدا نشد." : "هنوز خروجی تولیدی برای کنترل و تحویل ثبت نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        <div className="warehouse-stock-pagination" role="status"><span>{formatNumber(Math.min(releaseVisibleCount,filteredReleases.length))} از {formatNumber(filteredReleases.length)} بچ</span>
          {releaseVisibleCount<filteredReleases.length&&<button type="button" className="secondary" onClick={()=>setReleaseVisibleCount(count=>count+transferPageSize)}>نمایش {formatNumber(transferPageSize)} بچ بعدی</button>}
        </div>
      </article>
      <article className="panel table-panel transfer-table">
        {focusTransferId && !loading && !loadError && !transfers.some(row => row.id === focusTransferId) && <p className="notice" role="status">حوالهٔ مرتبط با اعلان در فهرست مجاز شما پیدا نشد؛ ممکن است حذف شده یا دسترسی‌اش تغییر کرده باشد.</p>}
        {loadError && <div className="form-error" role="alert">{readableError(loadError)}{onRetry && <button type="button" onClick={() => void onRetry()}>تلاش دوباره</button>}</div>}
        {loading && <p role="status">در حال دریافت همهٔ حواله‌های مجاز…</p>}
        <label className="audit-route-search">جست‌وجو در همهٔ حواله‌های مجاز
          <input type="search" value={transferQuery} onChange={event => {setFocusedOnlyId("");setTransferQuery(event.target.value);}} placeholder="شماره حواله، کالا، Lot، انبار یا ثبت‌کننده" />
        </label>
        {focusedOnlyId && <p className="form-hint" role="status">حوالهٔ مرتبط با اعلان نمایش داده شد. برای دیدن همهٔ حواله‌ها، جست‌وجو را پاک کنید.</p>}
        <div className="panel-head">
          <div>
            <h3>کارپوشه حواله‌های انبار</h3>
            <p>
              پس از ارسال مبدا، مسئول مقصد دریافت را مستقل از نتیجه QC ثبت می‌کند.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(filteredTransfers.length)} حواله
          </span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>حواله</th>
                <th>مسیر</th>
                <th>کالا / Lot</th>
                <th>مقدار</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت / QC</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {filteredTransfers.length ? (
                displayedTransfers.map((transfer) => {
                  const source = warehouses.find(
                    (warehouse) => warehouse.id === transfer.sourceWarehouseId,
                  );
                  const target = warehouses.find(
                    (warehouse) => warehouse.id === transfer.targetWarehouseId,
                  );
                  const canDispatch =
                    permissions.recordWarehouseIds.includes(transfer.sourceWarehouseId);
                  const canReceive =
                    permissions.approveWarehouseIds.includes(transfer.targetWarehouseId);
                  return (
                    <tr key={transfer.id} id={`transfer-${transfer.id}`} tabIndex={-1} className={transfer.id === focusTransferId ? "notification-target-row" : undefined}>
                      <td>
                        <b>{transfer.transferNo}</b>
                        <small className="table-subline">
                          {displayDigits(normalizeJalaliDate(transfer.requestedAt))}
                        </small>
                      </td>
                      <td>
                        {transfer.sourceWarehouseName} →{" "}
                        {transfer.targetWarehouseName}
                      </td>
                      <td>
                        <b>{transfer.itemName}</b>
                        <small className="table-subline">
                          Lot: {transfer.lotNumber || "—"}
                        </small>
                      </td>
                      <td>
                        {formatNumber(transfer.quantity)} {transfer.unit}
                      </td>
                      <td>{transfer.requestedByName}</td>
                      <td>
                        <span
                          className={`status ${transfer.status === "received" ? "done" : "active"}`}
                        >
                          {statusLabel[transfer.status]}
                        </span>
                        {transfer.qcStatus !== "not_required" && (
                          <small className="table-subline">
                            سابقه QC (اطلاعاتی):{" "}
                            {transfer.qcStatus === "pending"
                              ? "نتیجه ثبت نشده"
                              : transfer.qcStatus === "approved"
                                ? `تأیید ${transfer.qcByName}`
                                : `رد ${transfer.qcByName}`}
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          {transfer.isPurchaseCleanroom&&<small>دریافت شمارش‌شده از بخش «تحویل خرید به کلین‌روم» بالای صفحه</small>}
                          {transfer.status === "requested" && canDispatch && !transfer.isPurchaseCleanroom && (
                            <button
                              type="button"
                              className="row-edit"
                              disabled={saving} onClick={() => void act(transfer, "dispatch")}
                            >
                              ارسال از مبدا
                            </button>
                          )}
                          {transfer.status === "dispatched" && canReceive && !transfer.isPurchaseCleanroom && (
                            <button
                              type="button"
                              className="row-edit"
                              disabled={saving} onClick={() => void act(transfer, "receive")}
                            >
                              تأیید دریافت
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    {loading ? "در حال دریافت حواله‌ها…" : loadError ? "دریافت حواله‌ها کامل نشد؛ دوباره تلاش کنید." : transferNeedle ? "حواله‌ای با این عبارت پیدا نشد." : "هنوز حواله انتقالی ثبت نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        <div className="warehouse-stock-pagination" role="status">
          <span>{formatNumber(Math.min(transferVisibleCount,filteredTransfers.length))} از {formatNumber(filteredTransfers.length)} حواله</span>
          {transferVisibleCount < filteredTransfers.length && <button type="button" className="secondary" onClick={() => setTransferVisibleCount(count => count + transferPageSize)}>نمایش {formatNumber(transferPageSize)} حوالهٔ بعدی</button>}
        </div>
      </article>
    </section>
  );
}
