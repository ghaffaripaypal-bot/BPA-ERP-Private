"use client";
import {purchaseActionStage,purchaseCanEditRequest,purchaseCanSendBuyerNote,purchaseStageAllows} from '../../lib/purchase-stage-access.mjs';
import {purchaseBuyerMayReceiveNote,purchaseBuyerNoteStatuses,purchaseCanAddBuyerNote} from '../../lib/purchase-buyer-notes.mjs';
import {DraftForm,useDraftState,useDraftCommitter} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import {PurchaseCompletionEditor,type PurchasedItemInput} from '../PurchaseCompletionEditor';
import {purchaseActualDraft,purchaseActualSummary} from '../../lib/purchase-actual-ui.mjs';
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
import {matchesPurchaseList,purchasePersonKey,isPurchaseTerminal,PURCHASE_TERMINAL_STATUSES} from '../../lib/purchase-list-filters.mjs';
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
import {purchaseReceiptQuantity,purchaseItemsReview,purchaseQuantity,purchaseProgress,purchaseReceiptDraft,purchaseDelayLabel,purchaseCreateQuantityIssues} from "../../lib/purchase-form.mjs";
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
import type {View,ActionDialogField,ActionDialogOptions,MasterDefinition,ModuleRecord,FactoryUser,RolePermission,ChatMode,BackupHistory,PersonnelRecord,WorkShift,PayrollEntry,AttendanceRecord,PersonnelLeave,PayrollAdvance,PayrollImportBatch,FinanceAccount,FinanceTransaction,ApiToken,AuditEvent,MaintenanceCount,Warehouse,InventoryItem,PackagingStockItem,CleanroomStockItem,InventoryCatalogItem,InventoryMovement,InventoryCardex,TransferPermissions,WarehousePermissions,WarehouseAccess,InventoryCount,InventoryCountLine,InventoryCountHistory,ConsumptionVarianceOrder,ConsumptionVarianceRow,ConsumptionVarianceReport,CatalogProduct,BomRevision,BomLine,FormCorrection,PurchaseRequest as BasePurchaseRequest,SmsRelayRequest,PurchaseHistory,WarehouseTransfer,QualityRelease,QcTemplateItem,QcTemplate,ProductionCriteriaTemplate,QcInspectionResult,QcInspection,NonconformityHistory,Nonconformity,NcrPerson,MonthlyReportRow,MonthlyReport,MonthlyClosing,MonthlyClosingHistory,UserNotification,InjectionWeeklyPlan,InjectionMaterial,InjectionMaterialRequest,ProductionPlanRecord,ProductionOrder,CleanroomRequestLine,CleanroomMaterialRequest,CleanroomRequestHistory,PackagingSource,PackagingConsumption,PackagingBatch,SterileDispatch,LotTraceEvent,LotTrace,WorkflowRecord,ProductionPersonnel,NavGroup,IntegerInputProps,PerformanceStandard,PayrollTab,DailyFormTab,InjectionTab,IssuedMaterialOrder,MaterialNeedsSnapshot,ActionAlert,ManagementReportTab} from './WorkspaceTypes';
type PurchaseRequest=BasePurchaseRequest & {buyerNotes?: {id:string;comment:string;author:string;createdAt:string}[]};
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {QcSourceImport,AuditReport,ManualAttendance,BankReconciliationPanel,FinanceCounterpartyPicker,FinanceCounterpartiesPanel,PhysicalPackagingPanel,SterileCasePanel,AssemblyOpeningStock,ComponentProcessing,FlowReconciliationReport,ReadyProductPackaging,InjectionBatchForm,CatalogIdentityPanel,PersonnelSummary,ProductionKpiScopePanel,OperationFeedback,maintenanceTableLabels,emptyProductionInspection,isOperationalQcTemplate,useMasterDefinitions,moldOptions,injectionMaterials,colorOptions,scrapReasonOptions,partsForModule,catalogProductForPlan,qcChecklist,MAX_ATTACHMENT_BYTES,uploadPrivateAttachment,deliverSignedSmsRelay,workflowTabs,formatJalaliDateTime,jalaliMonthHasEnded,jalaliDateRange,PayrollPeriodPicker,JalaliMonthPicker,OperationDetails,effectiveWorkMinutes,parseBomQuantity,bomLineUnit,normalizeMaterialKey,normalizeMaterialUnit,convertMaterialQuantity,calculateMaterialNeeds,isPackagingBomLine} from './WorkspacePrivate';


type PurchaseItem = {
    freeTextVersion?:number;
    actualPurchaseVersion?:number;purchasedQuantity?:number;purchasedOrderQuantities?:{orderId:string;quantity:number}[];purchasedUnallocatedQuantity?:number;
    minimumSource?:{warehouseId:string;basis:string};purchaseGlobalUncoveredQuantity?:number;
    catalogItemId?: string; itemCode?: string; lineId?: string; snapshotVersion?: number;
    sourceType?: string; orderQuantities?: {orderId:string;quantity:number|string}[]; orderCoverage?: {orderId:string;remainingQuantity:number}[]; workOrderIds?: string[]; expectedShortage?: number; readRevision?: number; orderReferences?: {id:string;orderCode:string}[];
    itemName: string;
    quantity: string;
    unit: string;
    description: string;
    warehouseId: string;
    supplierName: string;
    attachmentUrl: string;
    attachmentName?: string;
    attachmentType?: string;
    attachmentData?: string;
  };
// Persist editable purchase values, while keeping source revisions and stock snapshots in memory.
function usePurchaseDraftRows(draftId:string,initial:PurchaseItem[]):[PurchaseItem[],React.Dispatch<React.SetStateAction<PurchaseItem[]>>]{
 const [values,setValues]=useDraftState<PurchaseItem[]|null>(draftId,"rows",null);
 const initialKey=JSON.stringify(initial);
 const source=useRef<{scope:string;initialKey:string;rows:PurchaseItem[]}>({scope:draftId,initialKey,rows:initial});
 if(source.current.scope!==draftId||source.current.initialKey!==initialKey)source.current={scope:draftId,initialKey,rows:initial};
 const authorityKeys=["readRevision","expectedShortage","minimumSource","orderCoverage","orderReferences","purchaseGlobalUncoveredQuantity"] as const;
 const rows=useMemo(()=>(values||initial).map((row,index)=>{const base=source.current.rows.find(candidate=>row.lineId&&candidate.lineId===row.lineId)||initial.find(candidate=>row.lineId&&candidate.lineId===row.lineId)||initial[index];return {...base,...row,...Object.fromEntries(authorityKeys.filter(key=>base&&key in base).map(key=>[key,base[key]]))};}),[values,initialKey,draftId]);
 const setRows:React.Dispatch<React.SetStateAction<PurchaseItem[]>>=update=>{const next=typeof update==='function'?update(rows):update;source.current={scope:draftId,initialKey,rows:next};setValues(next.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>!(authorityKeys as readonly string[]).includes(key))) as PurchaseItem));};
 return [rows,setRows];
}
export function PurchaseView({
  currentUser,
  warehouses,
  requests: suppliedRequests,
  history,
  onChanged,
  onOpenNewRequest,
  initialShowForm = false,
  initialItems = [],
  focusRequestId = "",
  focusToken = "",
  section = "requests",
  loading = false,
  loadError = "",
  onRetry,
  page = 1,hasMore = false,onLoadMore,onLoadAll,
}: {
  currentUser: FactoryUser;
  warehouses: Warehouse[];
  requests: PurchaseRequest[];
  history: PurchaseHistory[];
  onChanged: () => Promise<void>;
  onOpenNewRequest?: () => void;
  initialShowForm?: boolean;
  initialItems?: any[];
  focusRequestId?: string;
  focusToken?: string;
  section?: string;
  loading?: boolean;
  loadError?: string;
  onRetry?: () => void;
  page?:number;hasMore?:boolean;onLoadMore?:()=>void;onLoadAll?:()=>void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const commitDraft=useDraftCommitter();
  const [purchaseCompletion,setPurchaseCompletion]=useState<PurchaseRequest|null>(null);
  const [confirmedRequests,setConfirmedRequests]=useState<Record<string,PurchaseRequest>>({});
  const allRequests=mergeCommittedPurchases(suppliedRequests,confirmedRequests) as PurchaseRequest[];
  useEffect(()=>{setConfirmedRequests(previous=>{
    const next={...previous};let changed=false;
    for(const row of suppliedRequests)if(next[row.id]&&purchaseSnapshotCaughtUp(row,next[row.id])){delete next[row.id];changed=true;}
    return changed?next:previous;
  });},[suppliedRequests]);
  const decisionLock=useRef(false);
  const acceptCommitted=(row:PurchaseRequest)=>{setConfirmedRequests(previous=>({...previous,[row.id]:row}));setDetailRequest(current=>current?.id===row.id?row:current);};
  const workspaceRef=useRef<HTMLElement>(null),createFormRef=useRef<HTMLFormElement>(null),editFormRef=useRef<HTMLFormElement>(null);
  const { active: activeDefinitions } = useMasterDefinitions();
  const purchaseUnits = activeDefinitions("unit").map((row) => row.name);
  const emptyItem: PurchaseItem = {
    itemName: "",
    quantity: "",
    unit: "عدد",
    description: "",
    warehouseId: "",
    supplierName: "",
    attachmentUrl: "",
    attachmentName: "",
    attachmentType: "",
    attachmentData: "",
  };
  const [showForm, setShowForm] = useState(initialShowForm);
  const revealNewRequestForm = useCallback(() => {
    const form = createFormRef.current;
    if (!form) return;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    const field = Array.from(form.querySelectorAll<HTMLElement>("input, select, textarea, button"))
      .find(element => !element.matches(":disabled") && element.getClientRects().length > 0);
    field?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!showForm) return;
    revealNewRequestForm();
  }, [showForm, revealNewRequestForm]);
  const purchaseUrlValue=(key:string,fallback="")=>typeof window==="undefined"?fallback:new URLSearchParams(window.location.search).get(key)||fallback;
  const [requestQuery, setRequestQuery] = useState(()=>purchaseUrlValue("purchaseQ"));
  const [requestDelay,setRequestDelay]=useState(()=>purchaseUrlValue('purchaseDelay','all'));
  const [requestStatusFilter, setRequestStatusFilter] = useState(()=>purchaseUrlValue("purchaseStatus","all"));
  const [requestPerson,setRequestPerson]=useState(()=>purchaseUrlValue("purchasePerson"));
  const [requestFrom,setRequestFrom]=useState(()=>purchaseUrlValue("purchaseFrom"));
  const [requestTo,setRequestTo]=useState(()=>purchaseUrlValue("purchaseTo"));
  useEffect(()=>{
    const url=new URL(window.location.href);if(url.searchParams.get("view")!=="purchase")return;
    for(const [key,value] of Object.entries({purchaseDelay:requestDelay==='all'?'':requestDelay,purchaseQ:requestQuery,purchaseStatus:requestStatusFilter==="all"?"":requestStatusFilter,purchasePerson:requestPerson,purchaseFrom:requestFrom,purchaseTo:requestTo}))value?url.searchParams.set(key,value):url.searchParams.delete(key);
    replaceAppLocation(window.history.state,"",url.pathname+url.search+url.hash);
  },[requestQuery,requestStatusFilter,requestPerson,requestFrom,requestTo,requestDelay]);
  const requestDateError=reportRangeError(requestFrom,requestTo);
  const [purchaseFiltersOpen,setPurchaseFiltersOpen]=useState(false);
  const [rows, setRows] = usePurchaseDraftRows("purchase:request:new",initialItems.length?initialItems.map(row=>({...emptyItem,...row,quantity:String(row.quantity),warehouseId:row.minimumSource?row.warehouseId:""})):[{ ...emptyItem }]);
  const [createQuantityServerErrors,setCreateQuantityServerErrors]=useState<Record<string,string>>({});
  const createQuantityIssues=purchaseCreateQuantityIssues(rows);
  const createReviewIssues=[...purchaseItemsReview(rows,warehouses),...createQuantityIssues];
  useEffect(()=>setCreateQuantityServerErrors({}),[rows]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading,setUploading]=useState(0);
  useEffect(()=>{
    if(saving)return;
    const first=Object.keys(createQuantityServerErrors)[0]?.match(/^items\[(\d+)\]\.quantity$/);
    if(first)focusReviewTarget(createFormRef.current,`purchase-quantity-${first[1]}`);
  },[createQuantityServerErrors,saving]);
  const [sourceRefreshing,setSourceRefreshing]=useState(false);
  const sourceRefreshLock=useRef(false);
  const [smsTesting, setSmsTesting] = useState(false);
  const [smsChecking, setSmsChecking] = useState(false);
  const [editingRequest, setEditingRequest] = useState<PurchaseRequest | null>(
    null,
  );
  const initialEditRows:PurchaseItem[]=(()=>{try{return editingRequest?JSON.parse(editingRequest.items).map((row:PurchaseItem)=>({...emptyItem,...row,warehouseId:row.warehouseId||editingRequest.warehouseId,supplierName:row.supplierName||editingRequest.supplierName,attachmentUrl:row.attachmentUrl||editingRequest.attachmentUrl})):[{...emptyItem}];}catch{return [{...emptyItem}];}})();
  const [editRows, setEditRows] = usePurchaseDraftRows(`purchase:request:edit:${editingRequest?.id||"none"}`,initialEditRows);
  const editingRequestIdRef=useRef<string|null>(null);
  editingRequestIdRef.current=editingRequest?.id||null;
  useEffect(()=>()=>{editingRequestIdRef.current=null;},[]);
  const [detailRequest, setDetailRequest] = useState<PurchaseRequest | null>(
    null,
  );
  const [receiptEditing,setReceiptEditing]=useState(false);
  const [selectedReceiptId,setSelectedReceiptId]=useState("");
  const closeReceiptContext=(closeDetail:boolean)=>{
    const form=workspaceRef.current?.querySelector<HTMLFormElement>("form.purchase-receipt-editor");
    void requestFormContextChange(form,()=>{setReceiptEditing(false);if(closeDetail)setDetailRequest(null);});
  };
  const openedFocusToken = useRef("");
  useEffect(() => {
    if (!focusRequestId || !focusToken || openedFocusToken.current === focusToken) return;
    const target = allRequests.find(request => request.id === focusRequestId);
    if (!target) return;
    openedFocusToken.current = focusToken;
    setDetailRequest(target);setReceiptEditing(false);
    const traceQuery=new URLSearchParams(window.location.search),receiptId=traceQuery.get("purchaseReceiptId"),movementId=traceQuery.get("purchaseMovementId");
    const receipt=target.receiptState?.receipts.find(row=>receiptId?row.id===receiptId:movementId?row.lines.some(line=>line.movementId===movementId):false);
    setSelectedReceiptId(receipt?.id||"");
  }, [suppliedRequests, confirmedRequests, focusRequestId, focusToken]);
  useEffect(()=>{if(!loading)setDetailRequest(current=>current?allRequests.find(row=>row.id===current.id)||null:null);},[suppliedRequests,confirmedRequests,loading]);
  useEffect(() => {
    if (initialShowForm) setShowForm(true);
  }, [initialShowForm]);
  const canApprovePurchase = purchaseStageAllows(currentUser,'decision');
  const canEditPurchase = purchaseCanEditRequest(currentUser);
  const canSendBuyerNote = purchaseCanSendBuyerNote(currentUser);
  const isManager = canApprovePurchase || canEditPurchase;
  const canRecordPurchase = userCan(currentUser, "purchase", "record");
  const isRequester = canRecordPurchase;
  const isAuditOwner = isQaOwner(currentUser);
  const isBuyer = purchaseStageAllows(currentUser,'buy');
  const isWarehouseReceiver = purchaseStageAllows(currentUser,'receive');
  const ownsPurchaseAction=(request:PurchaseRequest)=>isBuyer&&(!request.buyerUserId||request.buyerUserId===currentUser.id);
  // The API already applies the actor's private row scope. Archive membership
  // depends only on lifecycle state, never on the viewer or request owner.
  const activeRequests = allRequests.filter(request=>!isPurchaseTerminal(request.status));
  const archivedRequests = allRequests.filter(request=>isPurchaseTerminal(request.status));
  const requests = activeRequests;
  const labels: Record<PurchaseRequest["status"], string> = {
    pending: "در انتظار تأیید",
    under_review: "در حال بررسی",
    approved: "درخواست",
    purchasing: "در حال خرید",
    awaiting_confirmation: "منتظر تأیید",
    rejected: "ردشده",
    purchased: "خرید انجام شد",
    received: "تحویل انبار",
    partially_received: "دریافت بخشی",
    cancelled: "لغوشده",
  };
  const normalizedRequestQuery = normalizeSelectSearch(requestQuery);
  const matchesRequestFilters = (request: PurchaseRequest) =>
    matchesPurchaseList(request,{status:requestStatusFilter,person:requestPerson,from:requestFrom,to:requestTo,delay:requestDelay}) &&
    (!normalizedRequestQuery || normalizeSelectSearch([
      request.requestNo,
      request.subject,
      request.requestedByName,
      request.supplierName,
      request.notes,
      request.items,
      normalizeJalaliDate(request.createdAt),
      labels[request.status],
    ].join(" ")).includes(normalizedRequestQuery));
  const visibleRequests = requests.filter(matchesRequestFilters);
  const visibleArchivedRequests = archivedRequests.filter(matchesRequestFilters);
  const filterableStatuses = new Set(section === "history" ? PURCHASE_TERMINAL_STATUSES : requests.map(request => request.status));
  const currentActionGuide = isAuditOwner
    ? "درخواست‌های باز تا دریافت کامل در کارپوشه‌اند؛ موارد تحویل‌شده، ردشده و لغوشده در آرشیو قرار می‌گیرند."
    : isBuyer
    ? "درخواست جدید خودتان را هم می‌توانید ثبت کنید؛ خرید دیگر درخواست‌ها فقط پس از تأیید مدیر با «شروع خرید» و سپس «خرید انجام شد» ادامه می‌یابد."
    : isWarehouseReceiver
      ? "درخواست‌های خودتان و خریدهای منتظر تحویل را می‌بینید؛ برای درخواست جدید از دکمهٔ بالا استفاده کنید. هنگام تحویل، Lot هر قلم را ثبت کنید."
      : canApprovePurchase
        ? "درخواست‌های در انتظار را تأیید، رد یا در حال بررسی کنید؛ درخواست در حال بررسی برای ویرایش و تصمیم بعدی در کارپوشه می‌ماند."
        : isManager
          ? "درخواست‌های قابل مشاهده را بررسی کنید؛ تأیید یا رد فقط با مدیر است."
        : isRequester
          ? "درخواست جدید ثبت کنید و وضعیت آن را تا تحویل انبار پیگیری کنید."
          : "در این بخش فقط درخواست‌های مجاز برای نقش شما نمایش داده می‌شود.";
  const openNewRequest = () => {
    if(saving||uploading)return;
    if(showForm&&!editingRequest){revealNewRequestForm();return;}
    void requestWorkspaceChange(workspaceRef.current,()=>{
    setEditingRequest(null);
    setError("");
    setMessage("");
    setDetailRequest(null);
    if(!showForm&&onOpenNewRequest)onOpenNewRequest();
    setShowForm(true);
    });
  };
  const uploadLineAttachment = async (
    file: File | undefined,
    index: number,
    update: (fn: (all: PurchaseItem[]) => PurchaseItem[]) => void,
  ) => {
    if (!file) return;
    setUploading(n=>n+1);
    try {
      const attachment = await uploadPrivateAttachment(file, "purchase");
      update((all) =>
        all.map((item, rowIndex) =>
          rowIndex === index
            ? {
                ...item,
                attachmentUrl: "",
                attachmentName: attachment.name,
                attachmentType: attachment.type,
                attachmentData: attachment.data,
              }
            : item,
        ),
      );
      const form=update===setRows?createFormRef.current:editFormRef.current;
      form?.dispatchEvent(new Event("bpa:form-unsaved",{bubbles:true}));
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "بارگذاری پیوست انجام نشد.",
      );
    } finally {setUploading(n=>n-1);}
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(saving)return;
    if(uploading){setError("تا پایان بارگذاری پیوست صبر کنید.");return;}
    const submittedForm=event.currentTarget;
    const issues=createReviewIssues;
    setCreateQuantityServerErrors({});
    if(issues.length){setError(issues[0].message);focusReviewTarget(submittedForm,issues[0].target);return;}
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const items=rows.map(row=>({...row,itemName:row.itemName.trim(),quantity:purchaseQuantity(row.quantity),orderQuantities:row.orderQuantities?.map(a=>({...a,quantity:purchaseReceiptQuantity(a.quantity)}))}));
    try {
      const response = await operationFetch("/api/purchase-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          sourceType: rows.some(row=>row.sourceType==="production_shortage")?"production_shortage":undefined,
          priority: form.get("priority"),
          notes: form.get("notes"),
          items,
        }),
      }, currentUser.id);
      const data = (await response.json()) as {
        error?: string; fieldErrors?:Record<string,string>;
        relayRequest?: SmsRelayRequest | null;
        smsStatus?: string; purchaseRequest?: {requestNo?:string};
      };
      if (!response.ok) {
        if(response.status===422&&data.fieldErrors&&typeof data.fieldErrors==='object'){
          const fields=Object.fromEntries(Object.entries(data.fieldErrors).filter(([path,message])=>/^items\[\d+\]\.quantity$/.test(path)&&typeof message==='string'));
          setCreateQuantityServerErrors(fields);
        }
        throw new Error(data.error || "ثبت درخواست انجام نشد.");
      }
      setMessage(`درخواست ${data.purchaseRequest?.requestNo || ""} با موفقیت ثبت شد.`);
      markFormCommitted(submittedForm);markFormSaved(submittedForm);setShowForm(false);
      setRows([{ ...emptyItem }]);
      try { await onChanged(); } catch { setMessage(previous=>previous+" فهرست تازه نشد؛ صفحه را تازه کنید، درخواست را دوباره ثبت نکنید."); }
      setSaving(false);
      void purchaseSmsNotice(data,deliverSignedSmsRelay).then(smsNotice=>{
        if(smsNotice)setMessage(previous=>previous+" "+smsNotice);
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت درخواست انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const changeStatus = async (
    request: PurchaseRequest,
    action: "under-review" | "approve" | "reject" | "start-purchase" | "mark-purchased" | "mark-received" | "await-confirmation" | "buyer-note",
    purchasedItems?:PurchasedItemInput[],
  ) => {
    if(saving||uploading||decisionLock.current)return;
    if(action==='mark-purchased'&&!purchasedItems){try{purchaseActualDraft(request.items);setPurchaseCompletion(request);}catch(cause){setError(cause instanceof Error?cause.message:'اقلام خرید قابل خواندن نیستند.');}return;}
    decisionLock.current=true;
    try {
    setError("");setMessage("");
    const payload: {
      action: string;
      id: string;
      lots?: Record<string, string>;
      approvalComment?: string;
      comment?: string;
      purchasedItems?:PurchasedItemInput[];
    } = { action, id: request.id,...(purchasedItems?{purchasedItems}:{}) };
    let dialogValues:Record<string,string>|null=null;
    if (action === "approve" || action === "reject" || action === "under-review") {
      const decision = await openDialog({draftId:`purchase:decision:${action}:${request.id}`,title: action === "reject" ? "رد درخواست خرید" : action === "under-review" ? "بررسی درخواست خرید" : "تأیید درخواست خرید",
        description: `درخواست ${request.requestNo} · ${request.subject}`,tone: action === "reject" ? "danger" : "default",
        confirmLabel: action === "reject" ? "ثبت رد درخواست" : action === "under-review" ? "ثبت در حال بررسی" : "تأیید و ارسال به خرید",
        fields: [{name:"reason",label:action === "reject" ? "علت رد درخواست" : action === "under-review" ? canSendBuyerNote?"توضیح مسئول خرید پس از تأیید (اختیاری)":"توضیح بررسی (اختیاری)" : "توضیح تأیید (اختیاری)",type:"textarea",required:action === "reject"}]
      });
      if(!decision)return;
      dialogValues=decision;payload.approvalComment=decision.reason?.trim() || "";
    }
    if(action==='buyer-note'){
      const note=await openDialog({draftId:`purchase:decision:${action}:${request.id}`,title:'توضیح برای مسئول خرید',
        description: `درخواست ${request.requestNo} · ${request.subject}`,
        confirmLabel:'ثبت توضیح',fields:[{name:'comment',label:'متن توضیح',type:'textarea',required:true,validate:value=>value.trim().length>2000?'توضیح حداکثر ۲۰۰۰ نویسه است.':''}]});
      if(!note)return;
      dialogValues=note;payload.comment=note.comment?.trim();
    }
    if (action === "mark-received") {
      try {purchaseReceiptDraft(request);}catch(cause){setError(cause instanceof Error?cause.message:"اقلام این درخواست قابل خواندن نیستند؛ مرجع درخواست را بررسی کنید.");return;}
      setDetailRequest(request);setReceiptEditing(true);setSelectedReceiptId("");return;
    }
    setSaving(true);
    try {
    const response = await operationFetch("/api/purchase-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }, currentUser.id);
    const data = (await response.json()) as {
      error?: string;
      relayRequest?: SmsRelayRequest | null;
      smsStatus?: string;
      purchaseRequest?: PurchaseRequest;
    };
    if (!response.ok) {
      setError(data.error || "عملیات انجام نشد.");
      throw Error(data.error || "عملیات انجام نشد.");
    }
    markFormCommitted(dialogValues);acceptCommitted(committedPurchase(request,action,data) as PurchaseRequest);
    const committedMessage=action==='buyer-note'?'توضیح در همین درخواست ثبت شد.':`تغییر وضعیت درخواست ${request.requestNo} با موفقیت ثبت شد.`;
    setMessage(committedMessage);
    void onChanged().catch(()=>setMessage(previous=>previous+" فهرست تازه نشد؛ وضعیت ثبت‌شده حفظ شد."));
    void purchaseSmsNotice(data,deliverSignedSmsRelay).then(smsNotice=>{
      if(smsNotice)setMessage(previous=>previous.includes(request.requestNo)?`${previous} ${smsNotice}`:previous);
    });
    return true;

    } catch(cause){setError(cause instanceof Error?cause.message:"عملیات انجام نشد.");if(purchasedItems)throw cause;return false;} finally{setSaving(false);}
    } finally {decisionLock.current=false;}
  };
  const submitReceipt = async (request:PurchaseRequest,receiptLines:PurchaseReceiptInput[],submittedForm:HTMLFormElement,stagingWarehouseId?:string) => {
    if(saving||decisionLock.current)return;decisionLock.current=true;setSaving(true);setError("");setMessage("");
    try {
      const response=await operationFetch("/api/purchase-requests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"mark-received",id:request.id,receiptLines,...(stagingWarehouseId?{stagingWarehouseId}:{})})},currentUser.id);
      const data=await response.json() as {error?:string;purchaseRequest?:PurchaseRequest;receiptId?:string};
      if(!response.ok)throw Error(data.error||"ثبت دریافت انجام نشد.");
      if(!data.purchaseRequest?.receiptState||!data.receiptId||!data.purchaseRequest.receiptState.receipts.some(receipt=>receipt.id===data.receiptId))throw Error("پاسخ رسید کامل نیست؛ نتیجهٔ ثبت قبلی را بررسی کنید و دوباره ثبت نکنید.");
      markFormCommitted(submittedForm);markFormSaved(submittedForm);acceptCommitted(committedPurchase(request,"mark-received",data) as PurchaseRequest);setSelectedReceiptId(data.receiptId);setReceiptEditing(false);
      setMessage("این دریافت ثبت شد؛ اصل درخواست محفوظ است. رسید و گردش‌های دقیق در پایین نمایش داده می‌شوند.");
      void onChanged().catch(()=>setMessage(previous=>previous+" فهرست تازه نشد؛ رسید ثبت‌شده حفظ شد."));
    } catch(cause){setError(cause instanceof Error?cause.message:"ثبت دریافت انجام نشد.");}
    finally {setSaving(false);decisionLock.current=false;}
  };
  const recoverReceipt = async (result:{documentId:string;requestKey?:string}) => {
    const response=await fetch(`/api/purchase-requests?requestId=${encodeURIComponent(result.documentId)}`,{cache:"no-store"});
    const data=await response.json() as {requests?:PurchaseRequest[];error?:string};
    if(!response.ok)throw Error(data.error||"دریافت رسید عملیات انجام نشد.");
    const request=data.requests?.find(row=>row.id===result.documentId),receipt=request?.receiptState?.receipts.find(row=>row.operationKey===result.requestKey&&row.receivedByUserId===currentUser.id);
    if(!request||!receipt)throw Error("رسید دقیق این عملیات در دسترس نیست؛ دوباره ثبت نکنید و مرجع عملیات را بررسی کنید.");
    commitDraft(`purchase:receipt:${request.id}`);acceptCommitted(request);setDetailRequest(request);setReceiptEditing(false);setSelectedReceiptId(receipt.id);
  };
  const reportUndelivered = async (request:PurchaseRequest) => {
    if(saving||decisionLock.current)return;
    decisionLock.current=true;setSaving(true);setError("");setMessage("");
    try{
      const response=await operationFetch("/api/purchase-requests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"report-receipt-discrepancy",id:request.id})},currentUser.id);
      const data=await response.json() as {error?:string;documentId?:string};
      if(!response.ok||data.documentId!==request.id)throw Error(data.error||"اعلام قلم تحویل‌نشده انجام نشد.");
      setMessage("ماندهٔ تحویل‌نشده در اعلان‌های سقاییان ثبت شد.");
    }catch(cause){setError(cause instanceof Error?cause.message:"اعلام قلم تحویل‌نشده انجام نشد.");}
    finally{decisionLock.current=false;setSaving(false);}
  };
  const refreshMinimumEdit=async()=>{
    if(!editingRequest||sourceRefreshing)return;
    const requestId=editingRequest.id;
    setSourceRefreshing(true);setError('');
    try{
      const response=await fetch('/api/purchase-minimum?requestId='+encodeURIComponent(requestId),{cache:'no-store'}),data=await response.json();
      if(!response.ok||!Array.isArray(data.rows))throw Error(data.error||'تازه‌سازی مبنا انجام نشد.');
      if(editingRequestIdRef.current!==requestId)return;
      const updated=editRows.map(row=>{
        if(!row.minimumSource)return row;
        const current=data.rows.find((candidate:any)=>candidate.catalogItemId===row.catalogItemId&&candidate.unit===row.unit&&candidate.warehouseId===row.warehouseId);
        if(!current?.eligible)throw Error('کسری این قلم دیگر قابل درخواست نیست؛ مبنا را بررسی کنید.');
        return {...row,minimumSource:current.minimumSource};
      });
      setEditRows(current=>editingRequestIdRef.current!==requestId?current:current.map(row=>{const fresh=updated.find(item=>item.lineId===row.lineId&&item.catalogItemId===row.catalogItemId&&item.unit===row.unit&&item.warehouseId===row.warehouseId);return fresh?{...row,minimumSource:fresh.minimumSource}:row}));setMessage('مبنای حداقل موجودی تازه شد؛ مقدارهای واردشده حفظ شدند.');
    }catch(error){if(editingRequestIdRef.current===requestId)setError(error instanceof Error?error.message:'تازه‌سازی مبنا انجام نشد.');}finally{setSourceRefreshing(false);}
  };
  const startEdit = (request: PurchaseRequest) => {
    let parsed: PurchaseItem[] = [];
    if(saving||uploading)return;
    try {
      parsed = JSON.parse(request.items);
      if(!Array.isArray(parsed)||!parsed.length||parsed.some(row=>!row||typeof row!=="object"))throw Error();
    } catch {setError("اقلام درخواست قابل خواندن نیستند؛ فرم باز شما حفظ شد.");return;}
    void requestWorkspaceChange(workspaceRef.current,()=>{setShowForm(false);
    setEditingRequest(request);
    // The record-scoped hook restores editable values over this freshly read request.
    setError("");setMessage("");
    requestAnimationFrame(()=>editFormRef.current?.scrollIntoView({behavior:"smooth",block:"start"}));
    });
  };
  const refreshEditSource = async () => {
    if(saving||uploading||sourceRefreshLock.current||!editingRequest||!canEditPurchase)return;
    const requestId=editingRequest.id;
    sourceRefreshLock.current=true;setSourceRefreshing(true);setSaving(true);setError("");setMessage("");
    try {
      const response=await fetch(`/api/purchase-requests?requestId=${encodeURIComponent(requestId)}&refreshSource=1&lineIds=${encodeURIComponent(JSON.stringify(editRows.map(row=>row.lineId)))}`,{cache:"no-store",signal:AbortSignal.timeout(20000)});
      const data=await response.json() as {error?:string;sourceDraft?:{requestId:string;sourceType:string;items:PurchaseItem[]}};
      if(editingRequestIdRef.current!==requestId)return;
      if(!response.ok)throw Error(data.error||"تازه‌سازی مبنای کسری انجام نشد؛ دستور، BOM، واحد و دسترسی منبع را بررسی کنید.");
      const draft=data.sourceDraft;
      if(!draft||draft.requestId!==requestId||draft.sourceType!=="production_shortage"||!Array.isArray(draft.items))throw Error("پاسخ مبنای کسری کامل نیست؛ فرم شما حفظ شد. دوباره تلاش کنید.");
      const orderKey=(ids?:string[])=>JSON.stringify([...(ids||[])].sort());
      const refreshed=editRows.map(row=>{
        const matches=draft.items.filter(fresh=>fresh.lineId===row.lineId&&fresh.catalogItemId===row.catalogItemId&&fresh.unit===row.unit&&orderKey(fresh.workOrderIds)===orderKey(row.workOrderIds));
        const fresh=matches[0];
        if(!row.lineId||matches.length!==1||fresh.sourceType!=="production_shortage"||!Number.isSafeInteger(fresh.readRevision)||!Number.isFinite(fresh.expectedShortage)||Number(fresh.expectedShortage)<=0)throw Error("هویت یا کسری منبع تغییر کرده است؛ دستور، BOM و واحد را بررسی کنید. مقادیر فرم حفظ شدند.");
        return {...row,sourceType:fresh.sourceType,workOrderIds:fresh.workOrderIds,expectedShortage:fresh.expectedShortage,readRevision:fresh.readRevision,orderReferences:fresh.orderReferences,orderCoverage:fresh.orderCoverage,purchaseGlobalUncoveredQuantity:fresh.purchaseGlobalUncoveredQuantity};
      });
      setEditRows(current=>editingRequestIdRef.current!==requestId?current:current.map(row=>{
        const fresh=refreshed.find(candidate=>candidate.lineId===row.lineId&&candidate.catalogItemId===row.catalogItemId&&candidate.unit===row.unit&&orderKey(candidate.workOrderIds)===orderKey(row.workOrderIds));
        return fresh?{...row,sourceType:fresh.sourceType,workOrderIds:fresh.workOrderIds,expectedShortage:fresh.expectedShortage,readRevision:fresh.readRevision,orderReferences:fresh.orderReferences,orderCoverage:fresh.orderCoverage,purchaseGlobalUncoveredQuantity:fresh.purchaseGlobalUncoveredQuantity}:row;
      }));
      setMessage(`مبنای کسری تازه شد؛ کسری و نسخهٔ تازهٔ هر قلم را بررسی کنید و سپس ذخیره کنید. نسخه: ${[...new Set(refreshed.map(row=>row.readRevision))].join("، ")}`);
      editFormRef.current?.dispatchEvent(new Event("bpa:form-unsaved",{bubbles:true}));
    }catch(cause){if(editingRequestIdRef.current===requestId)setError(cause instanceof Error?cause.message:"تازه‌سازی مبنای کسری انجام نشد؛ دوباره تلاش کنید. مقادیر فرم حفظ شدند.");}
    finally{sourceRefreshLock.current=false;setSourceRefreshing(false);setSaving(false);}
  };
  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(uploading){setError("تا پایان بارگذاری پیوست صبر کنید.");return;}
    if(saving)return;
    if (!editingRequest) return;
    const submittedForm=event.currentTarget;
    const issues=purchaseItemsReview(editRows,warehouses,JSON.parse(editingRequest.items));
    if(issues.length){setError(issues[0].message);focusReviewTarget(submittedForm,issues[0].target);return;}
    setSaving(true);
    setError("");setMessage("");
    const form = new FormData(event.currentTarget);
    if(!String(form.get("editComment")||"").trim()){setError("علت ویرایش درخواست را وارد کنید.");submittedForm.querySelector<HTMLTextAreaElement>('[name="editComment"]')?.focus();setSaving(false);return;}
    const items=editRows.map(row=>({...row,itemName:row.itemName.trim(),quantity:purchaseQuantity(row.quantity),orderQuantities:row.orderQuantities?.map(a=>({...a,quantity:purchaseReceiptQuantity(a.quantity)}))}));
    try {
      const response = await operationFetch("/api/purchase-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit-request",
          sourceType: editingRequest.sourceType||editingRequest.source_type||(editRows.some(row=>row.sourceType==="production_shortage")?"production_shortage":undefined),
          id: editingRequest.id,
          priority: form.get("priority"),
          notes: form.get("notes"),
          editComment: form.get("editComment"),
          items,
        }),
      }, currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ویرایش درخواست انجام نشد.");
      markFormCommitted(submittedForm);markFormSaved(submittedForm);
      setMessage(`ویرایش درخواست ${editingRequest.requestNo} ثبت شد.`);
      setEditingRequest(null);
      try{await onChanged();}catch{setMessage(previous=>previous+" فهرست تازه نشد؛ ویرایش را دوباره ثبت نکنید.");}
    } catch (e) {
      setError(e instanceof Error ? e.message : "ویرایش درخواست انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const checkPurchaseSms = async () => {
    if(smsTesting||smsChecking)return;
    setSmsChecking(true);setError("");setMessage("");
    try {
      const response=await fetch('/api/purchase-requests?smsDiagnostics=1',{signal:AbortSignal.timeout(12000)});
      const data=await response.json() as {error?:string;host?:string;message?:string;ready?:boolean};
      if(!response.ok)throw Error(data.error||'بررسی اتصال پیامک انجام نشد.');
      const result=`بررسی اتصال پیامک: ${data.host?`رلهٔ فعال ${data.host} — `:''}${data.message||''}`;
      if(data.ready)setMessage(result);else setError(result);
    }catch(e){setError(e instanceof Error?e.message:'بررسی اتصال پیامک انجام نشد؛ پیامکی ارسال نشد.');}
    finally{setSmsChecking(false);}
  };
  const testPurchaseSms = async (recipient: "manager" | "buyer") => {
    if(smsTesting||smsChecking)return;
    setSmsTesting(true);
    setError("");
    setMessage("");
    try {
      const action = recipient === "manager" ? "test-manager-sms" : "test-buyer-sms";
      const response = await fetch("/api/purchase-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json()) as {
        sent?: boolean;
        relayRequest?: SmsRelayRequest | null;
        provider?: string;
        reason?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || data.reason || "آزمون پیامک انجام نشد.");
      await completeSmsTest(data,deliverSignedSmsRelay);
      setMessage(`پیامک آزمایشی ${recipient === "manager" ? "مدیر" : "سقاییان"} به سرویس ارسال تحویل شد. دریافت روی گوشی باید جداگانه بررسی شود.`);
    } catch (smsError) {
      setError(smsError instanceof Error ? smsError.message : "آزمون پیامک انجام نشد.");
    } finally {
      setSmsTesting(false);
    }
  };
  const historyLabels: Record<string, string> = {
    create: "ثبت درخواست",
    edit: "ویرایش درخواست",
    "under-review": "در حال بررسی",
    approve: "تأیید درخواست",
    reject: "رد درخواست",
    sms_manager: "اطلاع به مدیر",
    sms_buyer: "اطلاع به مسئول خرید",
    "start-purchase": "شروع خرید",
    "await-confirmation": "منتظر تأیید · پیگیری مسئول خرید",
    "mark-purchased": "ثبت انجام خرید",
    "mark-received": "تحویل به انبار",
  };
  const readableHistory = (entry: PurchaseHistory) =>
    historyLabels[entry.action] || "ثبت گردش";
  const historyDetail = (entry: PurchaseHistory) =>
    ["edit","under-review"].includes(entry.action) && entry.comment ? entry.comment : "—";
  // Older requests can predate purchase_request_history. Preserve their
  // already-recorded lifecycle fields in the visible timeline so the archive
  // remains useful after an upgrade.
  const legacyHistory = allRequests.flatMap((request) => {
        const entries: PurchaseHistory[] = [
          {
            id: `legacy-${request.id}-create`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: "create",
            comment: "ثبت درخواست خرید",
            beforeData: "{}",
            afterData: "{}",
            createdByName: request.requestedByName,
            createdAt: request.createdAt,
          },
        ];
        if (request.approvedAt) {
          entries.push({
            id: `legacy-${request.id}-approve`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: request.status === "rejected" ? "reject" : "approve",
            comment: request.approvalComment || "",
            beforeData: "{}",
            afterData: "{}",
            createdByName: request.approvedByName || "مدیر تولید",
            createdAt: request.approvedAt,
          });
        }
        if (request.purchasedAt) {
          entries.push({
            id: `legacy-${request.id}-purchased`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: "mark-purchased",
            comment: "ثبت انجام خرید",
            beforeData: "{}",
            afterData: "{}",
            createdByName: request.buyerName || "مسئول خرید",
            createdAt: request.purchasedAt,
          });
        }
        if (request.receivedAt) {
          entries.push({
            id: `legacy-${request.id}-received`,
            purchaseRequestId: request.id,
            requestNo: request.requestNo,
            action: "mark-received",
            comment: "تحویل به انبار",
            beforeData: "{}",
            afterData: "{}",
            createdByName: "انباردار",
            createdAt: request.receivedAt,
          });
        }
        return entries;
      });
  const displayedHistory = [...history, ...legacyHistory.filter(entry => !history.some(saved => saved.purchaseRequestId === entry.purchaseRequestId && saved.action === entry.action))];
  const requestById = new Map(allRequests.map(request => [request.id, request]));
  const visibleHistory = displayedHistory.filter(entry => {
    const request = requestById.get(entry.purchaseRequestId);
    if (request ? !matchesPurchaseList(request,{status:requestStatusFilter,person:requestPerson,from:requestFrom,to:requestTo,delay:requestDelay}) : (requestStatusFilter!=="all"||requestPerson||requestFrom||requestTo)) return false;
    if (!normalizedRequestQuery) return true;
    return normalizeSelectSearch([
      entry.requestNo,
      entry.comment,
      entry.createdByName,
      normalizeJalaliDate(entry.createdAt),
      request?.subject,
      request?.requestedByName,
      request?.items,
    ].join(" ")).includes(normalizedRequestQuery);
  });
  const historyPanel = (
    <>
      <article className="panel table-panel archive-panel purchase-archive">
        <div className="panel-head">
          <div>
            <h3>
              {isAuditOwner
                ? "آرشیو درخواست‌های خرید"
                : isBuyer
                ? "آرشیو اقدام‌های خرید"
                : isWarehouseReceiver
                  ? "آرشیو دریافت‌های انبار"
                  : "آرشیو درخواست‌های خرید"}
            </h3>
            <p>
              درخواست‌های تحویل‌شده، ردشده و لغوشده در آرشیو هستند؛ خرید انجام‌شده و دریافت بخشی تا دریافت کامل در کارپوشه می‌مانند.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(visibleArchivedRequests.length)} از {formatNumber(archivedRequests.length)} مورد
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable label="سوابق خرید" searchable={false} compactMobile>
            <thead>
              <tr>
                <th>شماره</th><th>تاریخ ثبت</th>
                <th>اقلام</th>
                <th>درخواست‌کننده</th>
                <th>وضعیت فعلی</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {visibleArchivedRequests.length ? (
                visibleArchivedRequests.map((request) => (
                  <tr key={request.id}>
                    <td>
                      <b>{<bdi dir="ltr">{request.requestNo}</bdi>}</b>
                    </td>
                    <td data-sort-value={request.createdAt}>{displayDigits(normalizeJalaliDate(request.createdAt))}</td>
                    <td>{request.subject}</td>
                    <td data-sort-value={request.requestedByName}>{request.requestedByName}</td>
                    <td>
                      <span className="status done">
                        {labels[request.status]}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary small-action"
                        onClick={() => {setDetailRequest(request);setReceiptEditing(false);setSelectedReceiptId("");}}
                      >
                        مشاهده جزئیات
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    {archivedRequests.length ? "درخواستی با این فیلتر پیدا نشد." : "هنوز موردی به این آرشیو منتقل نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>
      <article className="panel table-panel purchase-history">
        <div className="panel-head">
          <div>
            <h3>تاریخچه غیرقابل حذف خرید</h3>
            <p>
              روال درخواست به‌صورت روشن ثبت می‌شود: ثبت درخواست، تأیید مدیر،
              اطلاع مسئول خرید، ثبت خرید و تحویل انبار.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(visibleHistory.length)} از {formatNumber(displayedHistory.length)} رویداد
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable label="سوابق خرید" searchable={false} compactMobile>
            <thead>
              <tr>
                <th>زمان</th>
                <th>درخواست</th>
                <th>مرحله</th>
                <th>توضیح</th>
                <th>کاربر</th>
              </tr>
            </thead>
            <tbody>
              {visibleHistory.length ? (
                [...visibleHistory]
                  .sort(
                    (left, right) =>
                      left.createdAt.localeCompare(right.createdAt) ||
                      left.id.localeCompare(right.id),
                  )
                  .map((entry) => {
                    const request = allRequests.find(
                      (item) => item.id === entry.purchaseRequestId,
                    );
                    return (
                      <tr key={entry.id}>
                        <td>{displayDigits(formatJalaliDateTime(entry.createdAt))}</td>
                        <td>
                          {request ? (
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => {setDetailRequest(request);setReceiptEditing(false);setSelectedReceiptId("");}}
                            >
                              {<bdi dir="ltr">{entry.requestNo}</bdi>}
                            </button>
                          ) : (
                            <b>{<bdi dir="ltr">{entry.requestNo}</bdi>}</b>
                          )}
                        </td>
                        <td>{readableHistory(entry)}</td>
                        <td>{historyDetail(entry)}</td>
                        <td>{entry.createdByName}</td>
                      </tr>
                    );
                  })
              ) : (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    {displayedHistory.length ? "رویدادی با این فیلتر پیدا نشد." : "تاریخچه درخواست‌های جدید از این نسخه ثبت می‌شود."}
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>
    </>
  );
  const purchaseLineEditor=(row:PurchaseItem,index:number,update:(fn:(all:PurchaseItem[])=>PurchaseItem[])=>void,allRows:PurchaseItem[],creating=false)=>{
    const freeEditable=!row.catalogItemId&&(creating||row.freeTextVersion===1);
    const canChooseCatalog=!row.minimumSource&&row.sourceType!=="production_shortage";
    const inlineName=creating&&canChooseCatalog&&freeEditable;
    const quantityError=creating?(createQuantityIssues.find(issue=>issue.path===`items[${index}].quantity`)?.message||createQuantityServerErrors[`items[${index}].quantity`]||''):'';
    const setField=(field:keyof PurchaseItem,value:string)=>update(all=>all.map((item,i)=>i===index?{...item,[field]:value}:item));
    const catalogPicker=<PurchaseCatalogPicker freeName={inlineName?{value:row.itemName,onChange:name=>setField('itemName',name)}:undefined}
      onSelect={selected=>update(all=>all.map((item,i)=>i===index?{...item,catalogItemId:selected.id,itemCode:selected.code,itemName:selected.name,unit:selected.baseUnit}:item))}/>;
    return <fieldset className="purchase-line-editor" data-review-target={`purchase-line-${index}`} tabIndex={-1} disabled={saving||uploading>0} key={index}>
      <legend>قلم {(index+1).toLocaleString('fa-IR')}</legend>
      {Number.isFinite(row.purchaseGlobalUncoveredQuantity)&&<p className="info-note">سقف خرید سراسری پس از پوشش خریدهای باز: {formatStockQuantity(row.purchaseGlobalUncoveredQuantity||0)} {row.unit}؛ سهم هر دستور جداگانه حفظ شده است.</p>}
      {row.minimumSource&&<p className="info-note">از کسری حداقل موجودی · پس از رزرو و پوشش خریدهای باز · کالا و انبار مرجع ثابت است.</p>}
      {row.sourceType==="production_shortage"&&<p className="info-note">از کسری تولید · {row.orderReferences?.map(order=>order.orderCode).join('، ')||'دستورهای مرتبط'} · کسری مبنا {formatStockQuantity(row.expectedShortage||0)} {row.unit} · نسخه {row.readRevision}</p>}
      {row.sourceType==="production_shortage"&&(row.workOrderIds?.length||0)>1&&row.workOrderIds?.map(orderId=><label key={orderId}>مقدار خرید دستور {row.orderReferences?.find(r=>r.id===orderId)?.orderCode||orderId} · مانده مجاز {row.orderCoverage?.find(r=>r.orderId===orderId)?.remainingQuantity??'نیازمند تازه‌سازی'}<input inputMode="decimal" value={row.orderQuantities?.find(r=>r.orderId===orderId)?.quantity??''} onChange={event=>{const quantity=event.currentTarget.value;update(all=>all.map((r,i)=>i===index?{...r,orderQuantities:(r.workOrderIds||[]).map(id=>({orderId:id,quantity:id===orderId?quantity:r.orderQuantities?.find(a=>a.orderId===id)?.quantity??''}))}:r));}} required/></label>)}
      {!creating&&canChooseCatalog&&catalogPicker}
      <small style={{gridColumn:'1 / -1'}}>{row.catalogItemId?`${row.itemCode} · ${row.itemName} · ${row.unit}`:freeEditable?'نام و واحد کالا را وارد کنید؛ پس از رسید انبار، خودکار در تعاریف پایه ثبت می‌شود.':'ردیف متنی قدیمی؛ نام و واحد محفوظ است و خودکار به تعریف پایه متصل نمی‌شود.'}</small>
      {inlineName?catalogPicker:<label><span>نام کالا <span className="field-required" aria-hidden="true">*</span></span><input className="purchase-item-name" readOnly={!freeEditable} value={row.itemName} onChange={event=>setField('itemName',event.currentTarget.value)} placeholder="نام کالا" required/></label>}
      <label><span>مقدار <span className="field-required" aria-hidden="true">*</span></span><input value={row.quantity} onChange={event=>setField('quantity',event.currentTarget.value)} type="text" inputMode="decimal" dir="ltr" aria-label={`مقدار قلم ${index+1}`} data-review-target={creating?`purchase-quantity-${index}`:undefined} aria-invalid={quantityError?true:undefined} aria-describedby={quantityError?`purchase-create-quantity-error-${index}`:undefined} placeholder="مثلاً ۱۰۰ یا ۰٫۵" required/>{quantityError&&<small id={`purchase-create-quantity-error-${index}`} className="feedback error" role="alert">{quantityError}</small>}</label>
      {creating&&row.catalogItemId&&canChooseCatalog&&<button type="button" className="secondary small-action" onClick={()=>update(all=>all.map((item,i)=>i===index?{...item,catalogItemId:'',itemCode:'',snapshotVersion:undefined,freeTextVersion:1}:item))}>کالای تعریف‌نشده</button>}
      <label><span>واحد <span className="field-required" aria-hidden="true">*</span></span>{row.catalogItemId?<select disabled value={row.unit}>{[row.unit].map(unit=><option key={unit}>{unit}</option>)}</select>:<><input className="purchase-item-unit" aria-label={`واحد قلم ${index+1}`} list={`purchase-units-${creating?'new':'edit'}-${index}`} readOnly={!freeEditable} value={row.unit} onChange={event=>setField('unit',event.currentTarget.value)} required placeholder="واحد کالا"/><datalist id={`purchase-units-${creating?'new':'edit'}-${index}`}>{purchaseUnits.map(unit=><option key={unit} value={unit}/>)}</datalist></>}</label>
      <label><span>انبار مقصد <span className="field-required" aria-hidden="true">*</span></span><select disabled={Boolean(row.minimumSource)} value={row.warehouseId} onChange={event=>setField('warehouseId',event.currentTarget.value)} required><option value="">انتخاب انبار مقصد</option>{warehouses.filter(warehouse=>warehouse.isActive&&(row.sourceType!=="production_shortage"||warehouse.shortageAuthorized===true)).map(warehouse=><option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select></label>
      <label>تأمین‌کننده <small>(اختیاری)</small><input value={row.supplierName} onChange={event=>setField('supplierName',event.currentTarget.value)} placeholder="نام تأمین‌کننده"/></label>
      <label className="purchase-file-field">{uploading?"در حال بارگذاری…":row.attachmentData||row.attachmentUrl?"تغییر پیوست":"بارگذاری پیوست"}<input type="file" name={`purchaseAttachment_${index}`} disabled={saving||uploading>0} onChange={event=>void uploadLineAttachment(event.currentTarget.files?.[0],index,update)}/></label>
      {(row.attachmentData||row.attachmentUrl||row.attachmentName)&&<div className="purchase-line-attachment"><PurchaseAttachment data={row.attachmentData} url={row.attachmentUrl} name={row.attachmentName}/><button type="button" className="secondary small-action" onClick={event=>{update(all=>all.map((item,i)=>i===index?{...item,attachmentData:'',attachmentName:'',attachmentType:'',attachmentUrl:''}:item));event.currentTarget.form?.dispatchEvent(new Event('bpa:form-unsaved',{bubbles:true}));}}>برداشتن پیوست این قلم</button></div>}
      <label className="purchase-line-description">توضیحات کالا <small>(اختیاری)</small><input value={row.description} onChange={event=>setField('description',event.currentTarget.value)} placeholder="مدل، مشخصات یا توضیحات لازم برای خرید"/></label>
      {allRows.length>1&&<button type="button" className="row-delete" aria-label={`حذف قلم ${index+1}`} onClick={event=>{update(all=>all.filter((_,i)=>i!==index));event.currentTarget.form?.dispatchEvent(new Event('bpa:form-unsaved',{bubbles:true}));}}>حذف قلم</button>}
    </fieldset>;
  };
  const detailLines = detailRequest
    ? (() => {
        try {
          const parsed=JSON.parse(detailRequest.items);return Array.isArray(parsed)?parsed as PurchaseItem[]:[];
        } catch {
          return [];
        }
      })()
    : [];
  return (
    <section ref={workspaceRef} aria-busy={saving||uploading>0}>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">درخواست، تأیید، خرید و رسید انبار</p>
          <h1>خرید و تدارکات</h1>
          <p className="muted">
            مشخصات هر کالا مستقل ثبت می‌شود؛ موضوع مشترک حذف شده است.
          </p>
        </div>
        <div className="row-actions">
          {currentUser.id==='usr-milad-zamani'&&userCan(currentUser,'purchase','approve') && (
            <details className="purchase-diagnostics no-print">
              <summary>ابزارهای بررسی پیامک</summary>
              <button type="button" className="secondary" disabled={smsTesting||smsChecking} onClick={()=>void checkPurchaseSms()}>
                {smsChecking?'در حال بررسی…':'بررسی اتصال بدون ارسال پیامک'}
              </button>
              <p>بررسی اتصال پیامکی نمی‌فرستد. دو دکمهٔ «تست پیامک» زیر، پیامک واقعی ارسال می‌کنند.</p>
              <button
                type="button"
                className="secondary"
                disabled={smsTesting||smsChecking}
                onClick={() => void testPurchaseSms("manager")}
              >
                {smsTesting ? "در حال ارسال…" : "تست پیامک مدیر"}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={smsTesting||smsChecking}
                onClick={() => void testPurchaseSms("buyer")}
              >
                {smsTesting ? "در حال ارسال…" : "تست پیامک سقاییان"}
              </button>
            </details>
          )}
          {isRequester && (
            <button type="button" className="primary" onClick={openNewRequest}>
              ＋ درخواست خرید جدید
            </button>
          )}
        </div>
      </div>
      <div className="role-action-guide" role="status">
        <span>راهنمای اقدام شما</span>
        <b>{currentActionGuide}</b>
      </div>
      <OperationFeedback error={error} message={message} />
      <DataFeedback loading={loading} error={loadError} label="درخواست‌های خرید" onRetry={onRetry} />
      <p className="notice" role="status" aria-live="polite">{loading?"در حال دریافت درخواست‌های خرید؛ لطفاً منتظر بمانید…":`صفحهٔ ${formatNumber(page)}؛ ${formatNumber(allRequests.length)} درخواست دریافت‌شده. جست‌وجو، فیلتر و شمارش روی درخواست‌های دریافت‌شده است.`}
        {hasMore&&<><button type="button" className="secondary" disabled={loading} onClick={onLoadMore}>دریافت صفحهٔ بعد</button><button type="button" className="secondary" disabled={loading} onClick={onLoadAll}>دریافت کامل برای جست‌وجوی همهٔ سوابق</button></>}
      </p>
      {(!loading || allRequests.length>0) && (!loadError || allRequests.length>0) && (section === "requests" || section === "history") && (
        <div className={`panel purchase-filter-bar ${purchaseFiltersOpen?'is-open':''}`} role="search" aria-label="یافتن درخواست خرید">
          <button type="button" className="secondary purchase-filter-toggle" aria-expanded={purchaseFiltersOpen} onClick={()=>setPurchaseFiltersOpen(open=>!open)}>جست‌وجو و فیلتر درخواست‌ها</button>
          <div className="purchase-filter-fields">
          <label>
            جست‌وجوی درخواست
            <input type="search" value={requestQuery} onChange={event => setRequestQuery(event.currentTarget.value)} placeholder="شماره، قلم، درخواست‌کننده یا تاریخ" />
          </label>
          <label>
            وضعیت
            <select value={requestStatusFilter} onChange={event => setRequestStatusFilter(event.currentTarget.value)}>
              <option value="all">همه وضعیت‌ها</option>
              {Object.entries(labels).filter(([value]) => filterableStatuses.has(value as PurchaseRequest["status"])).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>زمان پیگیری<select value={requestDelay} onChange={event=>setRequestDelay(event.currentTarget.value)}><option value="all">همه</option><option value="overdue">موعد پیگیری رسیده</option><option value="unknown">زمان نامشخص</option></select></label>
          <label>درخواست‌کننده<select value={requestPerson} onChange={event=>setRequestPerson(event.target.value)}><option value="">همه افراد</option>{Array.from(new Map((section==='requests'?requests:archivedRequests).map(row=>[purchasePersonKey(row),row.requestedByName])).entries()).sort((a,b)=>String(a[1]).localeCompare(String(b[1]),'fa')).map(([id,name])=><option key={id} value={id}>{name||'نامشخص'}</option>)}</select></label>
          <JalaliDatePicker label="ثبت از تاریخ" value={requestFrom} onChange={setRequestFrom}/>
          <JalaliDatePicker label="ثبت تا تاریخ" value={requestTo} onChange={setRequestTo}/>
          {requestDateError&&<p className="feedback error" role="alert">{requestDateError}</p>}
          </div>
          <CollectionFilterStatus resultCount={section==='requests'?visibleRequests.length:visibleArchivedRequests.length} loadedCount={section==='requests'?requests.length:archivedRequests.length} recordLabel={section==='requests'?'درخواست':'درخواست آرشیوی'} active={requestDelay!=='all'||!!requestQuery.trim()||requestStatusFilter!=='all'||!!requestPerson||!!requestFrom||!!requestTo} onClear={()=>{setRequestDelay('all');setRequestQuery('');setRequestStatusFilter('all');setRequestPerson('');setRequestFrom('');setRequestTo('');}}/>
        </div>
      )}
      {(!loading || allRequests.length>0) && (!loadError || allRequests.length>0) && section === "requests" && <article className="panel table-panel purchase-table">
        <div className="panel-head">
          <div>
            <h3>کارپوشه درخواست‌های خرید</h3>
            <p>برای دیدن هر قلم و وضعیت آن، جزئیات را باز کنید.</p>
          </div>
        </div>
        <div className="responsive-table">
          <CollectionTable label="درخواست‌های خرید" searchable={false} compactMobile>
            <thead>
              <tr>
                <th>شماره</th>
                <th>تاریخ ثبت</th>
                <th>اقلام</th>
                <th>درخواست‌کننده</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {visibleRequests.map((request) => (
                <tr key={request.id}>
                  <td data-sort-value={request.requestNo}>
                    {<bdi dir="ltr">{request.requestNo}</bdi>}
                  </td>
                  <td data-sort-value={request.createdAt}>{displayDigits(normalizeJalaliDate(request.createdAt))}</td>
                  <td>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {setDetailRequest(request);setReceiptEditing(false);setSelectedReceiptId("");}}
                    >
                      {request.subject}
                    </button>
                  </td>
                  <td data-sort-value={request.requestedByName}>{request.requestedByName}</td>
                  <td data-sort-value={labels[request.status]}><b>{labels[request.status]}</b><small className="table-subline">{purchaseProgress(request.status).next}</small><small className={request.delay?.overdue?'table-subline red-text':'table-subline'}>{purchaseDelayLabel(request.delay)}</small></td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="secondary small-action"
                        onClick={() => {setDetailRequest(request);setReceiptEditing(false);setSelectedReceiptId("");}}
                      >
                        جزئیات
                      </button>
                      {ownsPurchaseAction(request) && canRecordPurchase && (request.status === "approved" || request.status === "purchasing" || request.status === "awaiting_confirmation") && (
                        <button
                          type="button"
                          className="row-edit"
                          disabled={saving || uploading > 0}
                          onClick={() =>
                            void changeStatus(request, request.status === "approved" ? "start-purchase" : "mark-purchased")
                          }
                        >
                          {request.status === "approved" ? "شروع خرید" : "خرید انجام شد"}
                        </button>
                      )}
                      {ownsPurchaseAction(request) && canRecordPurchase && ['approved','purchasing'].includes(request.status) && <button type="button" className="secondary small-action" disabled={saving||uploading>0} onClick={()=>void changeStatus(request,'await-confirmation')}>منتظر تأیید</button>}
                      {ownsPurchaseAction(request) && canRecordPurchase && request.status==='awaiting_confirmation' && <button type="button" className="secondary small-action" disabled={saving||uploading>0} onClick={()=>void changeStatus(request,'start-purchase')}>ادامهٔ خرید</button>}
                      {isWarehouseReceiver && canRecordPurchase &&
                        ["purchased","partially_received"].includes(request.status) && (
                          <button
                            type="button"
                            className="row-edit"
                            disabled={saving || uploading > 0}
                            onClick={() =>
                              void changeStatus(request, "mark-received")
                            }
                          >
                            {request.status==="partially_received"?"دریافت مانده":"تحویل انبار"}
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
              {!visibleRequests.length && <tr><td colSpan={6} className="empty-cell">{requests.length ? "درخواستی با این فیلتر پیدا نشد." : "درخواست فعالی وجود ندارد."}</td></tr>}
            </tbody>
          </CollectionTable>
        </div>
      </article>
      }
      {showForm && isRequester && (
        <DraftForm draftId="purchase:request:new"
          ref={createFormRef} noValidate id="purchase-new-request"
          className={`panel purchase-form${showForm ? " purchase-form-open" : ""}`}
          onSubmit={submit}
        >
          <div className="panel-head">
            <div>
              <h3>درخواست خرید جدید</h3>
              <p>
                هر قلم نام، مقدار، واحد و انبار مقصد مستقل دارد؛ تأمین‌کننده و فایل اختیاری‌اند.
              </p>
            </div>
            <span className="badge blue">
              ثبت‌کننده: {currentUser.displayName}
            </span>
          </div>
          <FormReview issues={createReviewIssues} formRef={createFormRef} busy={saving||uploading>0}/>
          <fieldset disabled={saving||uploading>0} className="module-fields">
          <label>
            فوریت
            <select name="priority" defaultValue="normal">
              <option value="normal">عادی</option>
              <option value="high">بالا</option>
              <option value="urgent">فوری</option>
            </select>
          </label>
          <div className="purchase-items">
            <b>اقلام درخواست</b>
            {rows.map((row, index) =>
              purchaseLineEditor(row, index, setRows, rows, true),
            )}
            <button
              type="button"
              className="add-row" disabled={saving || uploading > 0 || rows.some(row=>row.sourceType==="production_shortage")}
              onClick={() => setRows((all) => [...all, { ...emptyItem,freeTextVersion:1 }])}
            >
              ＋ افزودن قلم
            </button>
          </div>
          <label className="full-field note-field">
            توضیحات کلی درخواست
            <textarea name="notes" />
          </label>
          </fieldset>
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              disabled={saving||uploading>0} onClick={event=>void requestFormContextChange(event.currentTarget.form,()=>setShowForm(false))}
            >
              انصراف
            </button>
            <button className="primary" disabled={saving || uploading > 0}>
              {saving ? "در حال ثبت…" : "ارسال برای تأیید"}
            </button>
          </div>
        </DraftForm>
      )}
      {editingRequest && (
        <DraftForm draftId={`purchase:request:edit:${editingRequest.id}`}
          key={editingRequest.id} ref={editFormRef} noValidate className="panel purchase-form purchase-edit-form"
          onSubmit={saveEdit}
        >
          <div className="panel-head">
            <div>
              <h3>ویرایش درخواست {<bdi dir="ltr">{editingRequest.requestNo}</bdi>}</h3>
              <p>ویرایش ردیف‌ها با سابقه ثبت می‌شود.</p>
              {canEditPurchase&&(editingRequest.sourceType==="production_shortage"||editingRequest.source_type==="production_shortage")&&["pending","under_review"].includes(editingRequest.status)&&<button type="button" className="secondary" disabled={saving||uploading>0} onClick={()=>void refreshEditSource()}>{sourceRefreshing?"در حال تازه‌سازی مبنای کسری…":"تازه‌سازی مبنای کسری"}</button>}
            </div>
          </div>
          {editRows.some(row=>row.minimumSource)&&<button type="button" className="secondary" disabled={saving||sourceRefreshing} onClick={()=>void refreshMinimumEdit()}>تازه‌سازی مبنای حداقل موجودی</button>}
          <FormReview issues={purchaseItemsReview(editRows,warehouses,JSON.parse(editingRequest.items))} formRef={editFormRef} busy={saving||uploading>0}/>
          <fieldset disabled={saving||uploading>0} className="module-fields">
          <label>
            فوریت
            <select name="priority" defaultValue={editingRequest.priority}>
              <option value="normal">عادی</option>
              <option value="high">بالا</option>
              <option value="urgent">فوری</option>
            </select>
          </label>
          <div className="purchase-items">
            <b>اقلام درخواست</b>
            {editRows.map((row, index) =>
              purchaseLineEditor(row, index, setEditRows, editRows),
            )}
            <button
              type="button"
              className="add-row" disabled={saving || uploading > 0 || editRows.some(row=>row.sourceType==="production_shortage")}
              onClick={() => setEditRows((all) => [...all, { ...emptyItem,freeTextVersion:1 }])}
            >
              ＋ افزودن قلم
            </button>
          </div>
          <div className="fields two">
            <label>
              توضیحات درخواست
              <textarea name="notes" defaultValue={editingRequest.notes} />
            </label>
            <label>
              علت ویرایش
              <textarea name="editComment" required />
            </label>
          </div>
          </fieldset>
          <div className="form-actions">
            <button
              type="button"
              className="secondary"
              disabled={saving||uploading>0} onClick={event=>void requestFormContextChange(event.currentTarget.form,()=>setEditingRequest(null))}
            >
              انصراف
            </button>
            <button className="primary" disabled={saving || uploading > 0}>
              {sourceRefreshing?"در حال تازه‌سازی مبنای کسری…":saving ? "در حال ذخیره…" : "ذخیره تغییرات"}
            </button>
          </div>
        </DraftForm>
      )}
      {detailRequest && (
        <DetailDrawer title={`درخواست خرید ${detailRequest.requestNo}`} busy={saving || uploading > 0} onClose={()=>closeReceiptContext(true)}><article className="panel purchase-detail">
          <div className="panel-head">
            <div>
              <h3>جزئیات {<bdi dir="ltr">{detailRequest.requestNo}</bdi>}</h3>
              <p>ثبت: {displayDigits(formatJalaliDateTime(detailRequest.createdAt))}</p>
            </div>
            <div className="row-actions no-print">
              <button type="button" className="primary" onClick={() => void authorizedPrint()}>
                چاپ درخواست خرید
              </button>

            </div>
          </div>
          <div className="purchase-decision-actions no-print" aria-label="تصمیم دربارهٔ این درخواست">
                      {(canApprovePurchase || canEditPurchase) && ["pending","under_review"].includes(detailRequest.status) && (
                        <>
                          {canEditPurchase && (detailRequest.status === "pending" || canApprovePurchase) && <button
                            type="button"
                            className="secondary small-action" disabled={saving||uploading>0}
                            onClick={() => {setDetailRequest(null);startEdit(detailRequest);}}
                          >
                            ویرایش
                          </button>}
                          {canApprovePurchase && <button
                            type="button"
                            className="row-edit"
                            disabled={saving || uploading > 0}
                            onClick={() =>
                              void changeStatus(detailRequest, "approve")
                            }
                          >
                            تأیید
                          </button>}
                          {canApprovePurchase && <button
                            type="button"
                            className="secondary"
                            disabled={saving || uploading > 0 || detailRequest.status === "under_review"}
                            onClick={() => void changeStatus(detailRequest, "under-review")}
                          >
                            در حال بررسی
                          </button>}
                          {canApprovePurchase && <button
                            type="button"
                            className="row-delete" disabled={saving || uploading > 0}
                            onClick={() => void changeStatus(detailRequest, "reject")}
                          >
                            رد
                          </button>}
                        </>
                      )}
            {canApprovePurchase && !["pending","under_review"].includes(detailRequest.status) && <button type="button" className="secondary" disabled>{detailRequest.status==="rejected"?"درخواست رد شده":"درخواست تأیید شده"}</button>}
            {canSendBuyerNote&&purchaseCanAddBuyerNote(detailRequest.status)&&<button type="button" className="secondary" disabled={saving||uploading>0} onClick={()=>void changeStatus(detailRequest,'buyer-note')}>توضیح برای مسئول خرید</button>}
          </div>
          <OperationFeedback error={error} message={message}/>
          <PurchaseProgress status={detailRequest.status}/>
          {isWarehouseReceiver&&canRecordPurchase&&["purchased","partially_received"].includes(detailRequest.status)&&!receiptEditing&&<button type="button" className="primary no-print" disabled={saving||uploading>0} onClick={()=>void changeStatus(detailRequest,"mark-received")}>{detailRequest.status==="partially_received"?"دریافت مانده":"تحویل انبار"}</button>}
          {isWarehouseReceiver&&canRecordPurchase&&detailRequest.buyerUserId==='usr-saghian'&&["purchased","partially_received"].includes(detailRequest.status)&&!receiptEditing&&detailRequest.receiptState?.lines.some(line=>line.remainingQuantity>0)&&<button type="button" className="secondary no-print" disabled={saving||uploading>0} onClick={()=>void reportUndelivered(detailRequest)}>اعلام تحویل‌نشدن مانده</button>}
          {receiptEditing&&["purchased","partially_received"].includes(detailRequest.status)&&<PurchaseReceiptEditor key={`${detailRequest.id}:${detailRequest.receiptState?.receipts.map(row=>row.id).join(",")||"new"}`} request={detailRequest} warehouses={warehouses} busy={saving} onSubmit={(lines,form,stagingWarehouseId)=>submitReceipt(detailRequest,lines,form,stagingWarehouseId)} onCancel={()=>closeReceiptContext(false)}/>}
          <PurchaseReceiptReadback request={detailRequest} warehouses={warehouses} selectedReceiptId={selectedReceiptId} onSelect={setSelectedReceiptId} formatReceivedAt={value=>displayDigits(formatJalaliDateTime(value))}/>

          <div className="report-kpis">
            <article><span>درخواست‌کننده</span><strong>{detailRequest.requestedByName}</strong></article>
            <article><span>وضعیت</span><strong>{labels[detailRequest.status]}</strong></article>
            <article><span>تأییدکننده</span><strong>{detailRequest.approvedByName || "—"}</strong></article>
            <article><span>مسئول خرید</span><strong>{detailRequest.buyerName || "—"}</strong></article>
          </div>
          {(detailRequest.attachmentData || detailRequest.attachmentUrl) && <p><b>پیوست درخواست: </b><PurchaseAttachment data={detailRequest.attachmentData} url={detailRequest.attachmentUrl} name={detailRequest.attachmentName}/></p>}
          {detailLines.some(line=>line.sourceType==="production_shortage")&&<p className="info-note">منبع: کسری تولید · {[...new Set(detailLines.flatMap(line=>line.orderReferences?.map(order=>order.orderCode)||[]))].join("، ")}</p>}
          {detailRequest.notes && <p className="purchase-print-notes"><b>توضیحات درخواست:</b> {detailRequest.notes}</p>}
          {(canSendBuyerNote||isBuyer&&purchaseBuyerMayReceiveNote(detailRequest,currentUser.id))&&(
            (detailRequest.approvalComment&&purchaseBuyerNoteStatuses.includes(detailRequest.status)||Boolean(detailRequest.buyerNotes?.length))&&
            <section className="purchase-history-list no-print" aria-label="توضیحات مسئول خرید">
              <h4>توضیحات برای مسئول خرید</h4>
              {detailRequest.approvalComment&&purchaseBuyerNoteStatuses.includes(detailRequest.status)&&<div>
                <b>{detailRequest.approvedByName}</b><span>{detailRequest.approvalComment}</span>
                {detailRequest.approvedAt&&<time>{displayDigits(formatJalaliDateTime(detailRequest.approvedAt))}</time>}
              </div>}
              {detailRequest.buyerNotes?.map(note=><div key={note.id}>
                <b>{note.author}</b><span>{note.comment}</span><time>{displayDigits(formatJalaliDateTime(note.createdAt))}</time>
              </div>)}
            </section>
          )}
          {detailLines.some(line => line.attachmentData || line.attachmentUrl || line.attachmentName) && (
            <section className="purchase-attachments no-print" aria-label="پیوست‌های اقلام درخواست">
              <h4>پیوست‌های درخواست</h4>
              <div>{detailLines.map((line,index) => (line.attachmentData || line.attachmentUrl || line.attachmentName) ? (
                <div className="purchase-attachment-item" key={index}>
                  <span>{line.itemName}</span>
                  <PurchaseAttachment data={line.attachmentData} url={line.attachmentUrl} name={line.attachmentName}/>
                </div>
              ) : null)}</div>
            </section>
          )}
          <div className="responsive-table purchase-screen-table">
            <SortableTable>
              <thead>
                <tr>
                  <th>کالا</th>
                  <th>مقدار</th>
                  <th>واحد</th>
                  <th>انبار مقصد</th>
                  <th>تأمین‌کننده</th>
                  <th>پیوست</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {detailLines.map((line, index) => (
                  <tr key={index}>
                    <td>{line.itemCode&&<b>{line.itemCode} · </b>}{line.itemName}{!line.catalogItemId&&<small> · بدون پیوند</small>}</td>
                    <td>{formatNumber(Number(line.quantity))}{line.actualPurchaseVersion===1&&<><small className="table-subline">خرید واقعی: {formatNumber(Number(line.purchasedQuantity))}</small><small className="table-subline">کسری خرید: {formatNumber(purchaseActualSummary(line).shortage??0)} · مازاد: {formatNumber(purchaseActualSummary(line).extra??0)}</small></>}</td>
                    <td>{line.unit}</td>
                    <td>
                      {warehouses.find(
                        (warehouse) => warehouse.id === line.warehouseId,
                      )?.name || "—"}
                    </td>
                    <td>{line.supplierName || "—"}</td>
                    <td>
                      <PurchaseAttachment data={line.attachmentData} url={line.attachmentUrl} name={line.attachmentName}/>
                    </td>
                    <td>{line.description || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
          <div className="purchase-print-table" aria-hidden="true">
            <SortableTable aria-label="اقلام درخواست خرید برای چاپ">
              <colgroup>
                <col className="purchase-print-item-column" />
                <col className="purchase-print-quantity-column" />
                <col className="purchase-print-description-column" />
              </colgroup>
              <thead>
                <tr>
                  <th>کالا</th>
                  <th>مقدار / تعداد</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {detailLines.map((line, index) => {
                  const warehouseName = warehouses.find(
                    (warehouse) => warehouse.id === line.warehouseId,
                  )?.name;
                  const attachmentName = line.attachmentData
                    ? line.attachmentName || "پیوست ذخیره‌شده"
                    : line.attachmentUrl
                      ? "پیوست اینترنتی"
                      : "";
                  return (
                    <tr key={`print-${index}`}>
                      <td><b>{line.itemCode?`${line.itemCode} · `:""}{line.itemName}</b></td>
                      <td>
                        <b>{formatNumber(Number(line.quantity))}</b>{line.actualPurchaseVersion===1&&<small>خرید واقعی: {formatNumber(Number(line.purchasedQuantity))} · کسری خرید: {formatNumber(purchaseActualSummary(line).shortage??0)}</small>}
                        <small>{line.unit}</small>
                      </td>
                      <td>
                        <div className="purchase-print-description">
                          {line.description && <span>{line.description}</span>}
                          {warehouseName && <span><b>انبار مقصد:</b> {warehouseName}</span>}
                          {line.supplierName && <span><b>تأمین‌کننده:</b> {line.supplierName}</span>}
                          {attachmentName && <span><b>پیوست:</b> {attachmentName}</span>}
                          {!line.description && !warehouseName && !line.supplierName && !attachmentName && <span>—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </SortableTable>
          </div>
          <div className="purchase-history-list">
            <h4>تاریخچه کامل درخواست</h4>
            {displayedHistory
              .filter((entry) => entry.purchaseRequestId === detailRequest.id)
              .map((entry) => (
                <div key={entry.id}>
                  <b>{entry.createdByName}</b>
                  <span>{readableHistory(entry)}</span>
                  <time>{displayDigits(formatJalaliDateTime(entry.createdAt))}</time>
                </div>
              ))}
          </div>
        </article>{dialogNode}</DetailDrawer>
      )}
      {(!loading || allRequests.length>0) && (!loadError || allRequests.length>0) && section === "history" && historyPanel}
      {['create','edit-request','under-review','approve','reject','start-purchase','await-confirmation','mark-purchased','mark-received','report-receipt-discrepancy','buyer-note'].map(action=><OperationRecovery key={action} endpoint="/api/purchase-requests" userId={currentUser.id} action={action}
        title={{create:'نتیجه ثبت قبلی خرید','edit-request':'نتیجه ویرایش قبلی خرید','under-review':'نتیجه بررسی قبلی خرید',approve:'نتیجه تأیید قبلی خرید',reject:'نتیجه رد قبلی خرید','start-purchase':'نتیجه شروع خرید','await-confirmation':'نتیجه وضعیت منتظر تأیید','mark-purchased':'نتیجه ثبت انجام خرید','mark-received':'نتیجه تحویل قبلی خرید','report-receipt-discrepancy':'نتیجه اعلام قلم تحویل‌نشده','buyer-note':'نتیجه ثبت توضیح خرید'}[action]}
        canCancel={purchaseActionStage(action)?purchaseStageAllows(currentUser,purchaseActionStage(action)):action==='edit-request'?canEditPurchase:action==='buyer-note'?canSendBuyerNote:canRecordPurchase}
        onResolved={async(result)=>{
          setError('');if(result.status!=='committed')return;
          if(action==='mark-received'){
            try{await recoverReceipt(result as {documentId:string;requestKey?:string});}
            catch(cause){setError(cause instanceof Error?cause.message:'رسید عملیات قابل خواندن نیست؛ دوباره ثبت نکنید.');}
          }
          if(action==='mark-purchased'){
            commitDraft(`purchase:completion:${result.documentId}`);
            if(purchaseCompletion?.id===result.documentId)setPurchaseCompletion(null);
          }
          if(action==='create'){
            commitDraft('purchase:request:new');markFormSaved(createFormRef.current);setShowForm(false);
          }
          if(action==='edit-request'){
            commitDraft(`purchase:request:edit:${result.documentId}`);
            if(editingRequest?.id===result.documentId){markFormSaved(editFormRef.current);setEditingRequest(null);}
          }
          if(['under-review','approve','reject','buyer-note'].includes(action))commitDraft(`purchase:decision:${action}:${result.documentId}`);
          setMessage(action==='report-receipt-discrepancy'?'ماندهٔ تحویل‌نشده در اعلان‌های سقاییان ثبت شد.':'رسید عملیات خرید تأیید شد؛ دوباره ثبت نکنید.');
          const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>previous+' '+warning);
        }}/>) }
      {purchaseCompletion&&<PurchaseCompletionEditor key={purchaseCompletion.id} request={purchaseCompletion} busy={saving} onCancel={()=>setPurchaseCompletion(null)} onSubmit={items=>changeStatus(purchaseCompletion,'mark-purchased',items)}/>}
      {!detailRequest && dialogNode}
    </section>
  );
}
