"use client";
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {formatEventTime} from '../../lib/locale-format.mjs';
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import {CleanroomRequestEditor} from '../CleanroomRequestEditor';
import {AssemblyPartReturn} from '../AssemblyPartReturn';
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


type DeliveryValues=Record<string,{inventoryItemId:string;quantity:string;removed?:boolean}>;
type CancellationValues=Record<string,{reason:string;confirmation:string}>;
function RequestDraftValues({request,onDelivery,onReasons,onCancellation,children}:{request:CleanroomMaterialRequest;onDelivery:React.Dispatch<React.SetStateAction<DeliveryValues>>;onReasons:React.Dispatch<React.SetStateAction<Record<string,string>>>;onCancellation:React.Dispatch<React.SetStateAction<CancellationValues>>;children:(values:{deliveryDraft:DeliveryValues;setDeliveryDraft:React.Dispatch<React.SetStateAction<DeliveryValues>>;closedOrderReasons:Record<string,string>;setClosedOrderReasons:React.Dispatch<React.SetStateAction<Record<string,string>>>;cancelDrafts:CancellationValues;setCancelDrafts:React.Dispatch<React.SetStateAction<CancellationValues>>})=>React.ReactNode}){
 const [deliveryDraft,setDeliveryDraft]=useDraftState<DeliveryValues>(`cleanroom:delivery:${request.id}`,"lines",{});
 const [closedOrderReasons,setClosedOrderReasons]=useDraftState<Record<string,string>>(`cleanroom:delivery:${request.id}`,"closedOrderReasons",{});
 const [cancelDrafts,setCancelDrafts]=useDraftState<CancellationValues>(`cleanroom:cancel:${request.id}`,"values",{});
 useEffect(()=>{onDelivery(all=>{const next={...all};for(const line of request.lines)delete next[line.id];return {...next,...deliveryDraft};});},[deliveryDraft,request.id,onDelivery]);
 useEffect(()=>{onReasons(all=>({...all,[request.id]:closedOrderReasons[request.id]||""}));},[closedOrderReasons,request.id,onReasons]);
 useEffect(()=>{onCancellation(all=>({...all,[request.id]:cancelDrafts[request.id]||{reason:"",confirmation:""}}));},[cancelDrafts,request.id,onCancellation]);
 return children({deliveryDraft,setDeliveryDraft,closedOrderReasons,setClosedOrderReasons,cancelDrafts,setCancelDrafts});
}
export function CleanroomRequestsView({
  currentUser,
  products,
  revisions,
  bomLines,
  orders,
  cleanroomStock,
  requests,
  history,
  loading = false,
  loadError = "",
  loadedAt = "",
  onChanged,
  focusRequestId,
  focusToken,
  canDeliver: deliveryAllowed = false,
}: {
  canDeliver?: boolean;
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  bomLines: BomLine[];
  orders: ProductionOrder[];
  cleanroomStock: CleanroomStockItem[];
  requests: CleanroomMaterialRequest[];
  history: CleanroomRequestHistory[];
  loading?: boolean;
  loadError?: string;
  loadedAt?: string;
  onChanged: () => Promise<void>;
  focusRequestId?: string;
  focusToken?: number;
}) {
  const cancelForms=useRef<Record<string,HTMLFormElement|null>>({});
  const [requestRows, setRequestRows] = useDraftState("cleanroom:request:new","rows",[
    { id: "row-1", inventoryItemId: "" },
  ]);
  const requestDraftActions=useDraftActions("cleanroom:request:new");
  const [nextRowNumber, setNextRowNumber] = useDraftState("cleanroom:request:new","nextRowNumber",2);
  const [deliveryDraft, setDeliveryDraft] = useState<
    Record<string, { inventoryItemId: string; quantity: string; removed?: boolean }>
  >({});
  const [closedOrderReasons,setClosedOrderReasons]=useState<Record<string,string>>({});
  const [cancelDrafts,setCancelDrafts]=useState<Record<string,{reason:string;confirmation:string}>>({});
  const [requestSearch, setRequestSearch] = useState("");
  const [requestStatus, setRequestStatus] = useState("all");
  const [requestSort, setRequestSort] = useState("created-desc");
  const [focusedOnlyId, setFocusedOnlyId] = useState("");
  const [requestPageSize, setRequestPageSize] = useState(20);
  const [visibleRequestCount, setVisibleRequestCount] = useState(20);
  const [historySearch, setHistorySearch] = useState("");
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(20);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setRequestPageSize(media.matches ? 20 : 100);
    update();media.addEventListener("change",update);
    return () => media.removeEventListener("change",update);
  }, []);
  useEffect(() => setVisibleRequestCount(requestPageSize), [requestSearch,requestStatus,requestSort,requestPageSize]);
  useEffect(() => setVisibleHistoryCount(requestPageSize), [historySearch,requestPageSize]);
  // Focus a notification target once; polling must not overwrite the user's filters.
  const appliedRequestFocus=useRef("");
  const openedRequestFocus=useRef("");
  const requestFocusKey=focusRequestId?JSON.stringify([focusRequestId,focusToken]):"";
  useEffect(() => {
    if (!requestFocusKey) {
      appliedRequestFocus.current="";openedRequestFocus.current="";setFocusedOnlyId("");
      return;
    }
    if (loading || appliedRequestFocus.current===requestFocusKey) return;
    const request = requests.find(row => row.id === focusRequestId);
    if (!request) return;
    appliedRequestFocus.current=requestFocusKey;
    setFocusedOnlyId(request.id);setRequestStatus("all");setRequestSearch(request.requestNo);
  }, [focusRequestId,requestFocusKey,loading,requests]);
  useEffect(() => {
    if (!requestFocusKey || loading || openedRequestFocus.current===requestFocusKey) return;
    const card = document.getElementById(`cleanroom-request-${focusRequestId}`);
    if (!(card instanceof HTMLDetailsElement)) return;
    openedRequestFocus.current=requestFocusKey;
    card.open = true;
    card.scrollIntoView({block:"center",behavior:"smooth"});
    card.querySelector("summary")?.focus({preventScroll:true});
  }, [focusRequestId,requestFocusKey,focusedOnlyId,loading,visibleRequestCount,requests]);
  const requestFormRef=useRef<HTMLFormElement>(null);
  const deliveryForms=useRef<Record<string,HTMLFormElement|null>>({});
  const operationBusy=useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [productId, setProductId] = useDraftState("cleanroom:request:new","productId","");
  const [selectedModule, setSelectedModule] = useDraftState("cleanroom:request:new","module","");
  const [printRequest, setPrintRequest] = useState<CleanroomMaterialRequest | null>(null);
  // Cleanroom requests are intentionally inventory-first: the requester chooses
  // from the complete live Cleanroom stock list. Product/module filtering belongs
  // to production planning and must not hide valid warehouse items here.
  const selectableStock = cleanroomStock;
  const changeRequestContext = () => {
    setRequestRows([{ id: "row-1", inventoryItemId: "" }]);
    setNextRowNumber(2);
  };
  const cleanroomItems = cleanroomStock;
  const hasCompleteRequestRows =
    requestRows.length > 0 &&
    requestRows.every((row) => cleanroomStock.some(item=>item.id===row.inventoryItemId&&item.currentQty>0)) &&
    new Set(requestRows.map((row) => row.inventoryItemId)).size === requestRows.length;
  const updateRequestRow = (id: string, value: string) =>
    setRequestRows((rows) =>
      rows.map((row) => (row.id === id ? { ...row, inventoryItemId: value } : row)),
    );
  const addRequestRow = () => {
    setRequestRows((rows) => [
      ...rows,
      { id: `row-${nextRowNumber}`, inventoryItemId: "" },
    ]);
    setNextRowNumber((value) => value + 1);
  };
  const removeRequestRow = (id: string) =>
    setRequestRows((rows) => rows.length > 1 ? rows.filter((row) => row.id !== id) : rows);
  const canCreate = userCan(currentUser,"cleanroom-requests","record") && (/سرپرست تولید|کمک.?سرپرست تولید/.test(
    currentUser.roleTitle,
  ) || isQaOwner(currentUser));
  const canDeliver = deliveryAllowed && userCan(currentUser,"cleanroom-requests","approve");
  const canCancel=userCan(currentUser,'cleanroom-requests','approve')&&(isQaOwner(currentUser)||/مدیر تولید|مدیر کل|ادمین سیستم/.test(currentUser.roleTitle));
  const cancelRemainder=async(request:CleanroomMaterialRequest)=>{
    if(operationBusy.current)return;
    operationBusy.current=true;setSaving(true);setError('');setMessage('');
    try{
      const response=await operationFetch('/api/cleanroom-material-requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel',requestId:request.id,reason:cancelDrafts[request.id]?.reason||'',confirmation:cancelDrafts[request.id]?.confirmation||'',expectedStatus:request.status,expectedLines:request.lines.map(line=>({id:line.id,deliveredQty:line.deliveredQty}))})},currentUser.id);
      const result=await response.json();if(!response.ok)throw Error(result.error||'لغو مانده انجام نشد.');
      setDeliveryDraft(all=>clearDeliveredDraft(all,request.lines) as typeof all);markFormCommitted(deliveryForms.current[request.id]);markFormSaved(deliveryForms.current[request.id]);
      markFormCommitted(cancelForms.current[request.id]);setMessage('فقط مانده درخواست لغو شد؛ تحویل‌های قبلی و موجودی تغییر نکردند.');
      const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
    }catch(e){setError(e instanceof Error?e.message:'لغو مانده انجام نشد.');}finally{operationBusy.current=false;setSaving(false);}
  };

  const createRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(operationBusy.current || !hasCompleteRequestRows)return;
    operationBusy.current=true;
    const formElement=event.currentTarget;
    setSaving(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await operationFetch("/api/cleanroom-material-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          productionOrderId: "",
          productId,
          neededDate: form.get("neededDate"),
          notes: form.get("notes"),
          lines: requestRows.map((row) => ({ inventoryItemId: row.inventoryItemId })),
        }),
      }, currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت درخواست انجام نشد.");
      setMessage("درخواست قطعات کلین‌روم ثبت و برای مسئول انبار ارسال شد.");
      setRequestRows([{ id: "row-1", inventoryItemId: "" }]);
      setNextRowNumber(2);
      markFormCommitted(formElement);formElement.reset();markFormSaved(formElement);
      const warning=await refreshCommittedRecord(onChanged);
      if(warning)setMessage(previous=>`${previous} ${warning}`);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "ثبت درخواست انجام نشد.",
      );
    } finally {
      operationBusy.current=false;setSaving(false);
    }
  };

  const deliver = async (request: CleanroomMaterialRequest) => {
    if(operationBusy.current)return;
    if (!validDelivery(request, cleanroomItems, deliveryDraft)) { setError("قلم موجودی و تعداد مثبت در محدوده موجودی را مشخص کنید."); return; }
    operationBusy.current=true;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const fulfillments = request.lines.filter(line=>!deliveryDraft[line.id]?.removed && !line.omitted && Number(line.deliveredQty)===0).map((line) => ({
        lineId: line.id,
        inventoryItemId: deliveryDraft[line.id]?.inventoryItemId || cleanroomItems.find(item => cleanroomMatches(line,item))?.id || "",
        quantity: deliveryDraft[line.id]?.quantity?.trim() ? warehouseQuantity(deliveryDraft[line.id].quantity) : "",
      }));
      const response = await operationFetch("/api/cleanroom-material-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deliver",
          requestId: request.id,
          deliveryDate: toJalaliString(new Date()),
          fulfillments,
          omittedLineIds: request.lines.filter(line=>deliveryDraft[line.id]?.removed).map(line=>line.id),
          comment: "تحویل دستی قطعات به مونتاژ",
          closedOrderReason:closedOrderReasons[request.id]||'',
        }),
      }, currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "ثبت تحویل انجام نشد.");
      setMessage(fulfillments.some(row=>row.quantity !== "") ? "تحویل ثبت شد؛ از کلین‌روم کسر و به موجودی مونتاژ اضافه شد." : "کنارگذاشتن اقلام پیش از تحویل ثبت شد.");
      setDeliveryDraft(all=>clearDeliveredDraft(all,request.lines) as typeof all);
      markFormCommitted(deliveryForms.current[request.id]);markFormSaved(deliveryForms.current[request.id]);
      setTimeout(()=>markFormSaved(deliveryForms.current[request.id]),0);
      const warning=await refreshCommittedRecord(onChanged);
      if(warning)setMessage(previous=>`${previous} ${warning}`);
    } catch (deliveryError) {
      setError(
        deliveryError instanceof Error
          ? deliveryError.message
          : "ثبت تحویل انجام نشد.",
      );
    } finally {
      operationBusy.current=false;setSaving(false);
    }
  };

  const hasDeliveryDraft=(request:CleanroomMaterialRequest)=>request.lines.some(line=>Boolean(deliveryDraft[line.id]?.quantity?.trim() || deliveryDraft[line.id]?.removed));
  const filteredRequests = selectCleanroomRequests(requests, {status:requestStatus,search:requestSearch,sort:requestSort,
    focusId:focusedOnlyId,pinnedIds:requests.filter(hasDeliveryDraft).map(request=>request.id)});
  const openRequestCount=requests.filter(row=>OPEN_CLEANROOM_STATES.includes(row.status)).length;
  const closedRequestCount=requests.filter(row=>['delivered','cancelled'].includes(row.status)).length;
  const historyNeedle = normalizeSelectSearch(historySearch);
  const filteredHistory = history.filter(entry => !historyNeedle || normalizeSelectSearch(
    `${entry.createdAt} ${requests.find(request => request.id === entry.requestId)?.requestNo || ""} ${entry.action} ${entry.detail} ${entry.createdByName}`,
  ).includes(historyNeedle));
  const statusLabel: Record<string, string> = {
    requested: "در انتظار تحویل",
    partially_delivered: "تحویل ناقص",
    delivered: "تحویل کامل",
    cancelled: "لغو شده",
  };
  return (
    <section className="cleanroom-requests-view">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">درخواست قطعه و تحویل به مونتاژ</p>
          <h1>درخواست قطعات از انبار کلین‌روم</h1>
          <p className="muted">
            همهٔ اقلام موجود انبار کلین‌روم در فهرست دیده می‌شوند. درخواست‌کننده تعداد وارد نمی‌کند؛ مسئول انبار مقدار واقعی تحویل را ثبت می‌کند.
          </p>
        </div>
        <span className="revision-chip">
          {canCreate
            ? "ثبت درخواست"
            : canDeliver
              ? "کارپوشه تحویل"
              : "مشاهده مدیریتی"}
        </span>
      </div>
      <OperationRecovery endpoint="/api/cleanroom-material-requests" userId={currentUser.id} canCancel={canCreate} title="نتیجه درخواست قبلی کلین‌روم" onResolved={async(result)=>{
        setError("");if(result.status==="committed"){requestDraftActions.commit();setRequestRows([{id:"row-1",inventoryItemId:""}]);setMessage("درخواست قبلی ثبت شده است؛ دوباره ثبت نکنید.");}
        const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
      }} />
      <OperationRecovery endpoint="/api/cleanroom-material-requests" userId={currentUser.id} action="deliver" canCancel={canDeliver} title="نتیجه تحویل قبلی کلین‌روم" onResolved={async(result)=>{
        setError("");if(result.status==="committed"){
          const request=requests.find(row=>row.id===result.documentId);
          if(request){setDeliveryDraft(all=>clearDeliveredDraft(all,request.lines) as typeof all);markFormCommitted(deliveryForms.current[request.id]);markFormSaved(deliveryForms.current[request.id]);}
          setMessage("تحویل قبلی ثبت شده است؛ دوباره ثبت نکنید.");
        }const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
      }} />
      <OperationRecovery endpoint="/api/cleanroom-material-requests" userId={currentUser.id} action="cancel" canCancel={canCancel} title="نتیجه لغو ماندهٔ قبلی کلین‌روم" onResolved={async(result)=>{
        setError("");if(result.status==="committed"){markFormCommitted(cancelForms.current[result.documentId]);markFormCommitted(deliveryForms.current[result.documentId]);setMessage("لغو مانده قبلاً ثبت شده است؛ دوباره ثبت نکنید.");}
        const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
      }} />
      {canCreate && (
        <DraftForm draftId="cleanroom:request:new" ref={requestFormRef} className="panel production-plan-form" onSubmit={createRequest}>
          <fieldset className="warehouse-field-lock" disabled={saving}>
          <div className="panel-head">
            <div>
              <h3>درخواست جدید مونتاژ</h3>
              <p>
                هر تعداد ردیف بسازید، کالای هر ردیف را از فهرست قابل جست‌وجوی موجودی انتخاب و همه را یک‌جا ثبت کنید.
              </p>
            </div>
          </div>
          <JalaliDatePicker
            label="تاریخ نیاز"
            name="neededDate"
            defaultValue={toJalaliString(new Date())}
          />
          <p className="form-hint">
            جست‌وجو با کد، نام قطعه و Lot در دسترس است؛ فهرست کامل موجودی کلین‌روم نمایش داده می‌شود و درخواست به محصول یا ماژول محدود نمی‌شود.
          </p>
          <div className="cleanroom-request-rows">
            {requestRows.map((row, index) => (
              <div className="fields cleanroom-request-row" key={row.id}>
                <label>
                  کالا · ردیف {formatNumber(index + 1)}
                  <select
                    data-searchable-select="true"
                    value={row.inventoryItemId}
                    onChange={(event) =>
                      updateRequestRow(row.id, event.target.value)
                    }
                    aria-label={`انتخاب کالای ردیف ${index + 1}`}
                  >
                    <option value="">انتخاب قلم درخواست</option>
                    {selectableStock.map((item) => (
                      <option
                        key={item.id}
                        value={item.id}
                        disabled={item.currentQty<=0||requestRows.some(
                          (other) =>
                            other.id !== row.id && other.inventoryItemId === item.id,
                        )}
                      >
                        {item.catalogCode || "بدون کد"} - {requestStockLabel(item)}{!["usr-vahedi","usr-yazdan"].includes(currentUser.id)?` · Lot ${item.lotNumber || "—"}`:""} · موجودی {formatNumber(item.currentQty)} {item.unit}{item.currentQty<=0?' · ناموجود؛ قابل تحویل نیست':''}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="form-actions cleanroom-row-actions">
                  {requestRows.length > 1 && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => removeRequestRow(row.id)}
                    >
                      حذف ردیف
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="form-actions">
            <button type="button" className="secondary" onClick={addRequestRow}>
              ＋ افزودن ردیف قطعه
            </button>
          </div>
          <label className="full-field note-field">
            توضیحات درخواست
            <textarea name="notes" placeholder="اولویت یا توضیح مونتاژ" />
          </label>
          <div className="form-actions">
            <button
              className="primary"
              disabled={saving || !hasCompleteRequestRows}
            >
              {saving ? "در حال ثبت…" : "ارسال درخواست به کلین‌روم"}
            </button>
          </div>
          </fieldset>
        </DraftForm>
      )}
      {error && <div role="alert" className="form-error">{readableError(error)}</div>}
      {message && <div role="status" className="profile-success">{message}</div>}
      {canDeliver&&<AssemblyPartReturn userId={currentUser.id} onSaved={onChanged} DatePicker={JalaliDatePicker}/>}
      {printRequest && <section className="panel cleanroom-request-print" dir="rtl">
        <div className="no-print form-actions"><button type="button" onClick={() => void authorizedPrint()}>چاپ این درخواست</button><button type="button" onClick={() => setPrintRequest(null)}>بستن پیش‌نمایش</button></div>
        <h2>درخواست قطعات از انبار کلین‌روم</h2>
        <p>{<bdi dir="ltr">{printRequest.requestNo}</bdi>} · {printRequest.productName} · {<bdi dir="ltr">{printRequest.orderCode}</bdi>}</p>
        <p>تاریخ نیاز: {displayDigits(printRequest.neededDate)} · درخواست‌کننده: {printRequest.requestedByName}</p>
        <SortableTable><thead><tr><th>قطعه</th><th>درخواستی</th><th>تحویل‌شده</th><th>برگشت به انبار</th><th>واحد</th></tr></thead><tbody>
          {printRequest.lines.map(line => <tr key={line.id}><td>{line.itemName}</td><td>{line.requestedQty > 0 ? formatNumber(line.requestedQty) : "تعیین تعداد هنگام تحویل"}</td><td>{formatNumber(line.deliveredQty)}</td><td>{formatStockQuantity(line.returnedQty || 0)}</td><td>{line.unit}</td></tr>)}
        </tbody></SortableTable>
        <p>تکمیل‌کننده تحویل: {printRequest.completedByName || "هنوز تکمیل نشده"} · {formatEventTime(printRequest.completedAt)}</p>
        <p>{printRequest.notes}</p>
      </section>}
      <div className="panel cleanroom-filters">
        <label>جست‌وجوی درخواست<input type="search" value={requestSearch} onChange={event=>{setFocusedOnlyId("");setRequestSearch(event.target.value);}} placeholder="شماره، کد قطعه، درخواست‌کننده یا دستور…" /></label>
        <label>وضعیت<select aria-label="وضعیت درخواست‌ها" value={requestStatus} onChange={event=>{setFocusedOnlyId("");setRequestStatus(event.target.value);}}><option value="all">همه درخواست‌ها ({formatNumber(requests.length)})</option><option value="open">در انتظار / تحویل ناقص ({formatNumber(openRequestCount)})</option><option value="closed">تکمیل‌شده / لغوشده ({formatNumber(closedRequestCount)})</option></select></label>
        <label>ترتیب<select aria-label="ترتیب درخواست‌ها" value={requestSort} onChange={event=>setRequestSort(event.target.value)}><option value="created-desc">جدیدترین ثبت</option><option value="created-asc">قدیمی‌ترین ثبت</option><option value="needed-asc">نزدیک‌ترین تاریخ نیاز</option><option value="needed-desc">دورترین تاریخ نیاز</option></select></label>
        <p>{formatNumber(filteredRequests.length)} درخواست مطابق فیلتر از {formatNumber(requests.length)} · باز: {formatNumber(openRequestCount)} · تکمیل‌شده / لغوشده: {formatNumber(closedRequestCount)} · برای مشاهده اقلام، روی درخواست بزنید.</p>
        {(requestSearch || requestStatus!=='all' || focusedOnlyId) && <button type="button" className="secondary" onClick={()=>{setRequestSearch('');setRequestStatus('all');setFocusedOnlyId('');}}>نمایش همه درخواست‌ها</button>}
        {focusedOnlyId && <p className="form-hint" role="status">درخواست مرتبط باز شد. برای دیدن فهرست کامل، جست‌وجو را پاک کنید.</p>}
        {loadedAt && <p className="form-hint">آخرین دریافت موفق: <bdi dir="ltr">{loadedAt}</bdi>{loadError ? " · اطلاعات ممکن است قدیمی باشد" : loading ? " · در حال تازه‌سازی…" : ""}</p>}
      </div>
      {focusRequestId && !loading && !loadError && !requests.some(row=>row.id===focusRequestId) && <p className="panel notice" role="status">درخواست مرتبط در فهرست مجاز پیدا نشد؛ ممکن است حذف شده یا دسترسی آن تغییر کرده باشد.</p>}
      {!filteredRequests.length && <p role="status" className="panel">{loading && !loadedAt ? "در حال دریافت درخواست‌های کلین‌روم…" : loadError ? "دریافت درخواست‌ها ناموفق بود؛ فهرست فعلی قابل اتکا نیست. از «تلاش دوباره» استفاده کنید." : "درخواستی با این وضعیت و جست‌وجو پیدا نشد."}</p>}
      {requests.some(hasDeliveryDraft) && <p className="form-hint" role="status">درخواست‌های دارای مقدارِ تحویل ثبت‌نشده هنگام جست‌وجو و تغییر فیلتر هم دیده می‌شوند تا پیش‌نویس از دست نرود.</p>}
      <div className="request-board">
        {filteredRequests.filter((request,index)=>index<visibleRequestCount || hasDeliveryDraft(request)).map((request) => (
          <RequestDraftValues key={request.id} request={request} onDelivery={setDeliveryDraft} onReasons={setClosedOrderReasons} onCancellation={setCancelDrafts}>{({deliveryDraft,setDeliveryDraft,closedOrderReasons,setClosedOrderReasons,cancelDrafts,setCancelDrafts})=>(<details className={`panel table-panel cleanroom-request-card${request.id===focusRequestId?" notification-target-row":""}`} key={request.id} id={`cleanroom-request-${request.id}`}>
            <summary className="panel-head" tabIndex={0}>
              <div>
                <h3>
                  {<bdi dir="ltr">{request.requestNo}</bdi>} · {request.productName}
                </h3>
                <span className="form-hint">{formatNumber(request.lines.length)} قلم · مشاهده جزئیات و تحویل ▾</span>
                <p>
                  {<bdi dir="ltr">{request.orderCode}</bdi>} · نیاز: {displayDigits(request.neededDate)} ·
                  درخواست‌کننده: {request.requestedByName}
                </p>
                <p className="form-hint">ثبت: {request.createdAt ? displayDigits(formatJalaliDateTime(request.createdAt)) : 'نامشخص'}</p>
              </div>
              <span
                className={`status ${request.status === "delivered" ? "done" : "active"}`}
              >
                {statusLabel[request.status]}
              </span>
            </summary>
            <button type="button" className="secondary no-print" onClick={() => setPrintRequest(request)}>پیش‌نمایش چاپ درخواست</button>
            {userCan(currentUser,'cleanroom-requests','edit')&&request.status!=='cancelled'&&(request.requestedByUserId===currentUser.id||isQaOwner(currentUser)||/مدیر تولید|مدیر کل|ادمین سیستم/.test(currentUser.roleTitle))&&<CleanroomRequestEditor request={request} userId={currentUser.id} stock={cleanroomStock} bomLines={bomLines} onSaved={onChanged} DatePicker={JalaliDatePicker}/>}
            {['closed','cancelled'].includes(request.productionOrderStatus||'')&&['requested','partially_delivered'].includes(request.status)&&<p className="notice" role="status">دستور مرتبط <bdi dir="ltr">{request.orderCode}</bdi> بسته یا لغو شده، اما این درخواست باز است. واقعیت تحویل باید بررسی شود؛ بدون تحویل واقعی آن را تحویل‌شده نکنید. مدیر مجاز می‌تواند فقط مانده را با ثبت علت لغو کند.</p>}
            <DraftForm draftId={`cleanroom:delivery:${request.id}`} ref={node=>{deliveryForms.current[request.id]=node;}} onSubmit={event=>{event.preventDefault();void deliver(request);}} aria-label={`تحویل ${request.requestNo}`}>
            <div className="responsive-table" data-review-target="delivery-start">
              <SortableTable>
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>قطعه</th>
                    <th>درخواست</th>
                    <th>تحویل‌شده</th>
                    <th>مصرف مونتاژ</th>
                    {canDeliver && ["requested", "partially_delivered"].includes(request.status) && (
                      <>
                        <th>قلم موجودی کلین‌روم</th>
                        <th>تحویل جدید</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {request.lines.map((line) => {
                    const usable = Math.max(
                      0,
                      line.remainingQty ?? (Number(line.deliveredQty) - Number(line.consumedQty || 0) - Number(line.returnedQty || 0)),
                    );
                    const automaticItem = cleanroomItems.find(
                      (item) =>
                        cleanroomMatches(line,item),
                    );
                    const draft = deliveryDraft[line.id] || {
                      inventoryItemId: automaticItem?.id || "",
                      quantity: "",
                    };
                    const immutable = Boolean(line.omitted) || Number(line.deliveredQty)>0;
                    const removed = Boolean(draft.removed);
                    return (
                      <tr key={line.id}>
                        <td data-label="گروه">{line.section || "—"}</td>
                        <td data-label="قطعه">
                          <b>{line.itemName}</b>
                          <small className="table-subline">
                            {line.itemCode || "بدون کد"}
                          </small>
                          {line.omitted ? <small className="table-subline">پیش از تحویل کنار گذاشته شد</small> : removed ? <small className="table-subline">از این تحویل حذف می‌شود؛ پس از ثبت در سابقه می‌ماند</small> : null}
                        </td>
                        <td data-label="درخواست">
                          {line.requestedQty > 0 ? formatNumber(line.requestedQty) : "تعیین تعداد هنگام تحویل"} {line.unit}
                        </td>
                        <td data-label="تحویل‌شده">
                          {formatNumber(line.deliveredQty)}
                          <small className="table-subline">
                            {line.omitted ? "کنارگذاشته‌شده پیش از تحویل" : line.deliveredQty > 0 ? "تحویل این قلم ثبت شد" : "در انتظار تعیین تعداد توسط انبار"}
                          </small>
                        </td>
                        <td data-label="مصرف مونتاژ">
                          {formatNumber(line.consumedQty || 0)}<small className="table-subline">برگشت به انبار: {formatStockQuantity(line.returnedQty || 0)} {line.unit}</small>
                          <small className="table-subline">
                            قابل مصرف: {formatStockQuantity(usable)}
                          </small>
                        </td>
                        {canDeliver && ["requested", "partially_delivered"].includes(request.status) && (
                          <>
                            <td data-label="قلم موجودی کلین‌روم">
                              <select
                                aria-label={`قلم تحویلی ${line.itemName}`}
                                disabled={saving || immutable || removed || !cleanroomItems.some(item=>cleanroomMatches(line,item))}
                                value={draft.inventoryItemId}
                                data-searchable-select="true"
                                onChange={event=>{
                                  const field=event.currentTarget,next=field.value;field.value=draft.inventoryItemId;
                                  void requestFormContextChange(field.form,()=>{setDeliveryDraft(all=>({...all,[line.id]:{inventoryItemId:next,quantity:""}}));},false);
                                }}
                              >
                                <option value="">انتخاب قلم واقعی</option>
                                {cleanroomItems.filter(item => cleanroomMatches(line,item)).map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.itemName} · موجودی{" "}
                                    {formatNumber(item.currentQty)} {item.unit}{" "}
                                    {!["usr-vahedi","usr-yazdan"].includes(currentUser.id)?` · Lot ${item.lotNumber || "—"}`:""}
                                  </option>
                                ))}
                              </select>
                              {!cleanroomItems.some(item=>cleanroomMatches(line,item)) && <p className="cleanroom-stock-notice">موجودی قابل تحویل برای این قلم پیدا نشد. مسئول کاتالوگ باید تطبیق نام، کد و واحد کالا با موجودی کلین‌روم را بررسی کند.</p>}
                            </td>
                            <td data-label="تعداد واقعی تحویل" data-review-target={`delivery-${line.id}`}>
                              <input
                                className="table-input"
                                type="text" inputMode="decimal"
                                name={`quantity-${line.id}`}
                                disabled={saving || immutable || removed || !draft.inventoryItemId}
                                aria-label={`تعداد واقعی تحویل ${line.itemName}`}
                                value={draft.quantity}
                                onChange={(event) =>
                                  setDeliveryDraft((all) => ({
                                    ...all,
                                    [line.id]: {
                                      ...draft,
                                      quantity: event.target.value,
                                    },
                                  }))
                                }
                                placeholder="تعداد"
                              />
                              <small className="table-subline">ماندهٔ این Lot: {formatNumber(cleanroomItems.find(item=>item.id===draft.inventoryItemId)?.currentQty || 0)} {line.unit}</small>
                              {!immutable && <><input type="hidden" name={`omitted-${line.id}`} value={removed ? "1" : "0"} /><button type="button" className="secondary" disabled={saving} onClick={()=>setDeliveryDraft(all=>({...all,[line.id]:{...draft,removed:!removed}}))}>{removed ? "بازگرداندن ردیف" : "حذف ردیف از تحویل"}</button></>}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </SortableTable>
            </div>
            {canDeliver && ["requested", "partially_delivered"].includes(request.status) && (
              <>
              {['closed','cancelled'].includes(request.productionOrderStatus||'')&&<label>علت ثبت تحویل واقعی برای دستور بسته<textarea required minLength={5} value={closedOrderReasons[request.id]||''} onChange={event=>setClosedOrderReasons(all=>({...all,[request.id]:event.currentTarget.value}))}/></label>}
              <FormReview issues={deliveryReview(request,cleanroomItems,deliveryDraft)} formRef={{current:deliveryForms.current[request.id]||null}} busy={saving}/>
              <div className="form-actions">
                <button
                  type="submit"
                  className="primary"
                  disabled={saving || !validDelivery(request, cleanroomItems, deliveryDraft)||['closed','cancelled'].includes(request.productionOrderStatus||'')&&(closedOrderReasons[request.id]||'').trim().length<5}
                >
                  {saving ? "در حال ثبت…" : "ثبت تحویل به مونتاژ"}
                </button>
              </div>
              </>
            )}
            </DraftForm>
            {canCancel&&['requested','partially_delivered'].includes(request.status)&&<details className="panel no-print"><summary>لغو فقط مانده درخواست</summary><DraftForm draftId={`cleanroom:cancel:${request.id}`} ref={node=>{cancelForms.current[request.id]=node;}} onSubmit={event=>event.preventDefault()}><p>تحویل‌های ثبت‌شده، مصرف و موجودی تغییر نمی‌کنند. شماره درخواست را برای تأیید وارد کنید: <bdi dir="ltr">{request.requestNo}</bdi></p><label>علت لغو مانده<textarea maxLength={1000} value={cancelDrafts[request.id]?.reason||''} onChange={event=>{const value=event.currentTarget.value;setCancelDrafts(all=>({...all,[request.id]:{confirmation:all[request.id]?.confirmation||'',reason:value}}));}}/></label><label>شماره درخواست برای تأیید<input dir="ltr" value={cancelDrafts[request.id]?.confirmation||''} onChange={event=>{const value=event.currentTarget.value;setCancelDrafts(all=>({...all,[request.id]:{reason:all[request.id]?.reason||'',confirmation:value}}));}}/></label><button type="button" className="danger" disabled={saving||(cancelDrafts[request.id]?.reason||'').trim().length<5||cancelDrafts[request.id]?.confirmation!==request.requestNo} onClick={()=>void requestFormContextChange(deliveryForms.current[request.id],()=>void cancelRemainder(request),false)}>لغو مانده با ثبت سابقه</button></DraftForm></details>}
          </details>)}</RequestDraftValues>
        ))}
      </div>
      <div className="warehouse-stock-pagination" role="status"><span>{formatNumber(filteredRequests.filter((request,index)=>index<visibleRequestCount || hasDeliveryDraft(request)).length)} از {formatNumber(filteredRequests.length)} درخواست</span>
        {visibleRequestCount<filteredRequests.length && <button type="button" className="secondary" onClick={()=>setVisibleRequestCount(count=>count+requestPageSize)}>نمایش {formatNumber(requestPageSize)} درخواست بعدی</button>}
      </div>
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>تاریخچه درخواست و تحویل</h3>
            <p>هر ثبت و تحویل با کاربر و زمان نگهداری می‌شود.</p>
          </div>
          <span className="badge blue">
            {formatNumber(filteredHistory.length)} رویداد
          </span>
        </div>
        <label className="audit-route-search">جست‌وجوی تاریخچهٔ درخواست و تحویل
          <input type="search" value={historySearch} onChange={event=>setHistorySearch(event.target.value)} placeholder="شماره درخواست، تاریخ، عملیات یا کاربر" />
        </label>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>زمان</th>
                <th>درخواست</th>
                <th>عملیات</th>
                <th>شرح</th>
                <th>کاربر</th>
              </tr>
            </thead>
            <tbody>
              {filteredHistory.length ? (
                filteredHistory.slice(0, visibleHistoryCount).map((entry) => (
                  <tr key={entry.id}>
                    <td>{displayDigits(normalizeJalaliDate(entry.createdAt))}</td>
                    <td>
                      {requests.find(
                        (request) => request.id === entry.requestId,
                      )?.requestNo || "—"}
                    </td>
                    <td>
                      {entry.action === "created"
                        ? "ثبت درخواست"
                        : entry.action === "delivered"
                          ? "تحویل کامل"
                          : entry.action === "edited" ? "ویرایش درخواست" : entry.action === "part_return" ? "برگشت قطعه به انبار" : entry.action === "cancel_remaining"
                            ? "لغو مانده"
                          : "تحویل ناقص"}
                    </td>
                    <td>{entry.detail}</td>
                    <td>{entry.createdByName}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    {historyNeedle ? "رویدادی با این عبارت پیدا نشد." : "هنوز رویدادی ثبت نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        <div className="warehouse-stock-pagination" role="status"><span>{formatNumber(Math.min(visibleHistoryCount,filteredHistory.length))} از {formatNumber(filteredHistory.length)} رویداد</span>
          {visibleHistoryCount<filteredHistory.length && <button type="button" className="secondary" onClick={()=>setVisibleHistoryCount(count=>count+requestPageSize)}>نمایش {formatNumber(requestPageSize)} رویداد بعدی</button>}
        </div>
      </article>
    </section>
  );
}
