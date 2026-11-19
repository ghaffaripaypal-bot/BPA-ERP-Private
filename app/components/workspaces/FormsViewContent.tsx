"use client";
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {formatBusinessTime} from '../../lib/locale-format.mjs';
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
import type {InjectionWorkbookReference} from '../../lib/injection-mold-workbook-reference.mjs';
import {injectionEntryDefaults} from '../../lib/injection-entry-defaults.mjs';
import {InjectionColorDescriptions,InjectionStopsEditor,InjectionDailySummary} from "../../components/InjectionDailyFields";
import {InjectionStatsEditor} from '../../sections/InjectionStatsEditor';
import {IndependentProductionStatistics} from '../../sections/IndependentProductionStatistics';
import {RECORD_MODE_STATISTICS,canRecordIndependentStatistics,isStatisticsRecord} from '../../lib/production-record-mode.mjs';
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
import {refreshCommittedRecord,productionExitReview,productionExitSourceGuidance} from "../../lib/form-review.mjs";
import {requestJson} from "../../lib/bounded-json-request.mjs";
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
import type {FactoryUser,WorkShift,Warehouse,InventoryItem,CatalogProduct,BomRevision,BomLine,ProductionCriteriaTemplate,InjectionMaterialRequest,ProductionPlanRecord,ProductionOrder,CleanroomMaterialRequest,WorkflowRecord,ProductionPersonnel,DailyFormTab} from './WorkspaceTypes';
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {emptyProductionInspection,scrapReasonOptions,catalogProductForPlan,qcChecklist,workflowTabs,OperationDetails} from './WorkspacePrivate';


type ProductionOutputSource = {id:string;workDate:string;remainingQty:number;labelHandoff?:unknown};
type ProductionOutputSourceResponse = {active?:boolean;readyRoutes?:string[]|null;sources?:ProductionOutputSource[]};

export function FormsViewContent({
  initialFormType = "production",
  initialOrderId = "",
  onFormTypeChange,
  plans,
  productionOrders,
  currentUser,
  records,
  products,
  revisions,
  bomLines,
  personnel,
  productionCriteriaTemplates,
  warehouses,
  onChanged,
}: {
  initialFormType?: DailyFormTab;
  initialOrderId?: string;
  onFormTypeChange?: (formType: DailyFormTab) => void;
  plans: ProductionPlanRecord[];
  productionOrders: ProductionOrder[];
  cleanroomRequests: CleanroomMaterialRequest[];
  currentUser: FactoryUser;
  records: WorkflowRecord[];
  products: CatalogProduct[];
  revisions: BomRevision[];
  bomLines: BomLine[];
  personnel: ProductionPersonnel[];
  productionCriteriaTemplates: ProductionCriteriaTemplate[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const formTypeDraft=useDraftActions('production-workflow-context');
  const canChoosePhysicalMode=canRecordIndependentStatistics(currentUser);
  const statisticsDraft=useDraftActions('production-statistics');
  const [savedPhysicalMode,setPhysicalMode]=useDraftState<boolean|null>('production-workflow-context','physicalMode',null);
  const physicalMode=typeof savedPhysicalMode==='boolean'?savedPhysicalMode:!statisticsDraft.hasDraft;
  const modeHydrating=canChoosePhysicalMode&&(formTypeDraft.hydrating||statisticsDraft.hydrating);
  useEffect(()=>{
    if(canChoosePhysicalMode&&!modeHydrating&&savedPhysicalMode===null&&statisticsDraft.hasDraft)setPhysicalMode(false);
  },[canChoosePhysicalMode,modeHydrating,savedPhysicalMode,statisticsDraft.hasDraft,setPhysicalMode]);
  const statisticsOnly=canChoosePhysicalMode&&!physicalMode;
  const entryAvailability = productionEntryAvailability(products, productionOrders);
  const exitForm=useRef<HTMLFormElement>(null);
  const [workspacePane,setWorkspacePane]=useState("entry");
  const [contextRevision,setContextRevision]=useState(0);
  const [refreshWarning,setRefreshWarning]=useState("");
  const allowedFormTypes = allowedWorkflowTypes(currentUser);
  const roleDefault: WorkflowRecord["formType"] =
    allowedFormTypes.includes(initialFormType) ? initialFormType : allowedFormTypes[0] || "production";
  const [formType, setFormType] =
    useDraftState<WorkflowRecord["formType"]>('production-workflow-context', "formType", roleDefault);
  const workflowDraft=useDraftActions(`production-workflow:${formType}`);
  const draftHydrating=workflowDraft.hydrating||formTypeDraft.hydrating;
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyProduct,setHistoryProduct]=useState("");
  useEffect(()=>setHistoryProduct(""),[formType]);
  const [historyKind,setHistoryKind]=useState("current");
  const [historyFrom,setHistoryFrom]=useState("");
  const [historyTo,setHistoryTo]=useState("");
  const [historyPageSize, setHistoryPageSize] = useState(20);
  const [historyVisibleCount, setHistoryVisibleCount] = useState(20);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setHistoryPageSize(media.matches ? 20 : 100);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => { setHistoryVisibleCount(historyPageSize); }, [historyQuery, historyPageSize,historyProduct,historyKind,historyFrom,historyTo,formType]);
  const [selectedPlanId, setSelectedPlanId] = useDraftState(`production-workflow:${formType}`, "selectedPlanId", "");
  const [selectedOrderId, setSelectedOrderId] = useDraftState(`production-workflow:${formType}`, "selectedOrderId",
    productionOrders.find((order) => order.id===initialOrderId&&order.status === "released")?.id || "",
  );
  const previousOrder=useRef(selectedOrderId),previousFormType=useRef(formType);
  const sourceContext=useRef(JSON.stringify([formType,selectedOrderId]));
  const [operatorPersonnelId, setOperatorPersonnelId] = useDraftState(`production-workflow:${formType}`, "operatorPersonnelId", "");
  const [personnelSearch, setPersonnelSearch] = useState("");
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [shiftCode, setShiftCode] = useDraftState(`production-workflow:${formType}`, "shiftCode", "");
  const [wasteRows, setWasteRows] = useDraftState<ProductionWasteRow[]>(`production-workflow:${formType}`, "wasteRows", []);
  const [inspectionRows, setInspectionRows] = useDraftState<ProductionInspectionRow[]>(`production-workflow:${formType}`, "inspectionRows", [
    emptyProductionInspection(),
  ]);
  const [total, setTotal] = useDraftState(`production-workflow:${formType}`, "total", 0);
  const [accepted, setAccepted] = useDraftState(`production-workflow:${formType}`, "accepted", 0);
  const [repaired, setRepaired] = useDraftState(`production-workflow:${formType}`, "repaired", 0);
  const [scrap, setScrap] = useDraftState(`production-workflow:${formType}`, "scrap", 0);
  const [rejected, setRejected] = useDraftState(`production-workflow:${formType}`, "rejected", 0);
  const [qcStage, setQcStage] = useDraftState<"incoming" | "in-process" | "final">(`production-workflow:${formType}`, "qcStage",
    "in-process",
  );
  const [qcChecks, setQcChecks] = useDraftState<Record<string, string>>(`production-workflow:${formType}`, "qcChecks", {});
  const [qcDefects, setQcDefects] = useDraftState(`production-workflow:${formType}`, "qcDefects", [
    { part: "سایر", count: 0, reason: "سایر" },
  ]);
  const [selectedBomRevisionId, setSelectedBomRevisionId] = useDraftState(`production-workflow:${formType}`, "selectedBomRevisionId", "");
  const [injectionMaterialRequestId, setInjectionMaterialRequestId] =
    useDraftState(`production-workflow:${formType}`, "injectionMaterialRequestId", "");
  const [injectionProgramId,setInjectionProgramId]=useDraftState(`production-workflow:${formType}`,"injectionProgramId","");
  const [injectionPrograms,setInjectionPrograms]=useState<{id:string;machineCode:string;moldCode:string;partName:string;materialCatalogId?:string;outputCatalogId?:string;outputName?:string}[]>([]);
  const [injectionMaterialPool, setInjectionMaterialPool] = useState("");
  const [injectionMaterialRefresh,setInjectionMaterialRefresh]=useState(0);
  const [injectionMaterialRequests, setInjectionMaterialRequests] = useState<
    InjectionMaterialRequest[]
  >([]);
  const [injectionRequestSearch,setInjectionRequestSearch]=useState("");
  const [injectionOutputItemName, setInjectionOutputItemName] = useDraftState(`production-workflow:${formType}`, "injectionOutputItemName", "");
  const [injectionOutputChoice,setInjectionOutputChoice]=useDraftState(`production-workflow:${formType}`, "injectionOutputChoice", {requestId:'',moldCode:'',id:''});
  const [injectionOutputOptions,setInjectionOutputOptions]=useState<Record<string,{id:string;code:string;name:string;workbookReference?:InjectionWorkbookReference|null}[]>>({});
  const [injectionMultiMolds,setInjectionMultiMolds]=useState<string[]>([]);
  const [injectionWeightReset, setInjectionWeightReset] = useState(0);
  const [injectionMoldChoice,setInjectionMoldChoice]=useDraftState(`production-workflow:${formType}`, "injectionMoldChoice", {requestId:'',value:''});
  const [injectionCycleDraft,setInjectionCycleDraft]=useDraftState<{context:string;value:string}|null>(`production-workflow:${formType}`, "injectionCycleDraft", null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const selectedOrder =
    productionOrders.find(
      (order) => order.id === selectedOrderId && order.status === "released",
    );
  const [sourceModuleId, setSourceModuleId] = useDraftState(`production-workflow:${formType}`, "sourceModuleId", "");
  const [sourceRefresh, setSourceRefresh] = useState(0);
  const [sourceLookup,setSourceLookup]=useState<{
    key:string; active:boolean; error:string; readyRoutes:string[]|null;
    sources:ProductionOutputSource[];
  }|null>(null);
  const sourceRequest=formType==="production"&&!statisticsOnly&&!draftHydrating&&!modeHydrating&&selectedOrder?.productName
    ? new URLSearchParams({action:"module-output-sources",productName:selectedOrder.productName,workOrder:selectedOrder.orderCode}).toString():"";
  const sourceKey=sourceRequest?JSON.stringify([currentUser.id,selectedOrder?.id,sourceRequest,sourceRefresh,contextRevision]):"";
  const currentSourceLookup=sourceKey&&sourceLookup?.key===sourceKey?sourceLookup:null;
  const sourceLoading=Boolean(sourceKey&&!currentSourceLookup);
  const sourceError=currentSourceLookup?.error||"";
  const readyRoutes=currentSourceLookup?.readyRoutes||null;
  const outputSources=currentSourceLookup?.sources||[];
  const staplerOutput = formType === "production" && (isStaplerPilotProduct(selectedOrder?.productName || "")||Boolean(currentSourceLookup?.active));
  const [outputWarehouses, setOutputWarehouses] = useState<Array<Pick<Warehouse, "id" | "code" | "name">>>([]);
  const [destinationError, setDestinationError] = useState("");
  useEffect(() => {
    if(draftHydrating)return;
    if (initialOrderId && productionOrders.some((order) => order.id === initialOrderId && order.status === "released")) {
      setSelectedOrderId(initialOrderId);
    }
  }, [initialOrderId, productionOrders,draftHydrating]);

  useEffect(() => {
    let cancelled = false;
    setOutputWarehouses([]); setDestinationError("");
    void fetch("/api/workflow-records?action=output-warehouses", {cache: "no-store"}).then(async response => {
      const data = await response.json() as {warehouses?: Array<Pick<Warehouse, "id" | "code" | "name">>; error?: string};
      if (!response.ok) throw new Error(data.error || "دریافت مقصد تحویل انجام نشد.");
      if (!cancelled) setOutputWarehouses(data.warehouses || []);
    }).catch(error => { if (!cancelled) setDestinationError(error instanceof Error ? error.message : "دریافت مقصد تحویل انجام نشد."); });
    return () => { cancelled = true; };
  }, [currentUser.id]);
  useEffect(()=>{if(draftHydrating)return;previousOrder.current=selectedOrderId;previousFormType.current=formType;sourceContext.current=JSON.stringify([formType,selectedOrderId]);},[draftHydrating,formType]);
  useEffect(() => {
    if(draftHydrating)return;
    const context=JSON.stringify([formType,selectedOrderId]);
    if(sourceContext.current!==context)setSourceModuleId("");
    sourceContext.current=context;
  },[formType,selectedOrderId,draftHydrating,setSourceModuleId]);
  useEffect(() => {
    setSourceLookup(null);
    if(!sourceKey)return;
    const controller=new AbortController();
    requestJson(`/api/workflow-records?${sourceRequest}`,{cache:"no-store",signal:controller.signal}).then(result=>{
      const data=result as ProductionOutputSourceResponse|null;
      if(!Array.isArray(data?.sources)
        || !data.sources.every(row=>row&&typeof row.id==="string"&&typeof row.workDate==="string"&&Number.isFinite(row.remainingQty))
        || (data.active!==undefined&&typeof data.active!=="boolean")
        || (data.readyRoutes!=null&&(!Array.isArray(data.readyRoutes)||!data.readyRoutes.every(route=>typeof route==="string")))){
        throw Error("پاسخ دریافت خروجی ماژول معتبر نیست.");
      }
      if(!controller.signal.aborted)setSourceLookup({key:sourceKey,active:data.active===true,error:"",sources:data.sources,readyRoutes:data.readyRoutes??null});
    }).catch(error=>{
      if(!controller.signal.aborted)setSourceLookup({key:sourceKey,active:false,error:readableError(error instanceof Error?error.message:String(error)),sources:[],readyRoutes:null});
    });
    return ()=>controller.abort();
  },[sourceKey,sourceRequest]);
  const selectedOutputSource=outputSources.find(row=>row.id===sourceModuleId);
  const selectedPlan =
    formType === "production"
      ? selectedOrder && { id: selectedOrder.planId, planCode: selectedOrder.planCode, productName: selectedOrder.productName, lotNumber: selectedOrder.lotNumber }
      : plans.find((plan) => plan.id === selectedPlanId && plan.status === "active");
  const selectedProduct = catalogProductForPlan(
    products,
    selectedPlan?.productName || "",
  );
  const productRevisions = revisions
    .filter((revision) => revision.productId === selectedProduct?.id)
    .sort((a, b) => b.revisionNo - a.revisionNo);
  const selectedBomRevision =
    formType === "production" && selectedOrder
      ? productRevisions.find(
          (revision) => revision.id === selectedOrder.bomRevisionId,
        )
      : productRevisions.find(
          (revision) => revision.id === selectedBomRevisionId,
        ) ||
        productRevisions.find((revision) => revision.status === "active") ||
        productRevisions[0];
  const wasteItemOptions = Array.from(
    new Set(
      bomLines
        .filter((line) => line.bomRevisionId === selectedBomRevision?.id)
        .map((line) => line.itemName.trim())
        .filter(Boolean),
    ),
  );
  const activeShifts = useMemo(
    () => shifts.filter((shift) => Boolean(shift.isActive)),
    [shifts],
  );
  const selectedOperator = personnel.find(
    (person) => person.id === operatorPersonnelId,
  );
  const visiblePersonnel = personnel.filter((person) => {
    const query = personnelSearch.trim().toLocaleLowerCase("fa");
    if (!query) return true;
    return `${person.fullName} ${person.personnelNo} ${person.department} ${person.jobTitle}`
      .toLocaleLowerCase("fa")
      .includes(query);
  });
  const currentBomRevision = productRevisions.find((revision) => revision.status === "active");
  const criteriaResolution = useMemo(
    () => resolveInProcessCriteria(
      selectedProduct &&
        selectedBomRevision?.status === "active" &&
        selectedBomRevision.id === currentBomRevision?.id
        ? { id: selectedProduct.id, family: selectedProduct.family }
        : null,
      productionCriteriaTemplates,
    ),
    [
      currentBomRevision?.id,
      productionCriteriaTemplates,
      selectedBomRevision?.id,
      selectedBomRevision?.status,
      selectedProduct,
    ],
  );
  const packingWarehouse = outputWarehouses.find(
    (warehouse) => warehouse.code === (isStaplerPilotProduct(selectedOrder?.productName||"")&&!readLabelHandoff(selectedOutputSource?.labelHandoff) ? "WH-FP" : currentUser.id==='usr-azizi' ? "PACKING" : "WH-PACK"),
  );
  const deliveryPresentation=productionDeliveryPresentation({stapler:isStaplerPilotProduct(selectedOrder?.productName||''),requiresSource:staplerOutput,source:selectedOutputSource,warehouseName:packingWarehouse?.name});
  const usableInjectionRequests = injectionMaterialRequests.filter(
    (row) =>
      ["delivered", "in_use"].includes(row.status) &&
      row.materialWarehouseValid===1 &&
      Number(row.deliveredKg) > Number(row.consumedKg),
  );
  const materialPoolKey=(row:InjectionMaterialRequest)=>row.returnOriginId?`return:${row.returnOriginId}`:
    row.materialCatalogItemId?`catalog:${row.materialCatalogItemId}`:`request:${row.id}`;
  const selectedInjectionRequest = injectionMaterialRequests.find(
    (row) => row.id === injectionMaterialRequestId,
  );
  const selectedPoolKey=injectionMaterialPool||(selectedInjectionRequest?materialPoolKey(selectedInjectionRequest):'');
  const injectionPools=new Map<string,InjectionMaterialRequest[]>();
  for(const row of usableInjectionRequests){const key=materialPoolKey(row);injectionPools.set(key,[...(injectionPools.get(key)||[]),row]);}
  const injectionRequestNeedle=normalizeSelectSearch(injectionRequestSearch);
  const searchedInjectionPools=[...injectionPools].filter(([key,rows])=>key===selectedPoolKey||!injectionRequestNeedle||rows.some(row=>normalizeSelectSearch([row.requestNo,row.materialName,row.materialLot,row.machineCode,row.moldCode,row.partName].join(' ')).includes(injectionRequestNeedle)));
  const injectionProgramChoices=injectionMaterialRequests.filter(row=>row.materialWarehouseValid===1&&['delivered','in_use','consumed'].includes(row.status)&&materialPoolKey(row)===selectedPoolKey);
  const materialDeliverySummary=(rows:InjectionMaterialRequest[])=>rows.reduce((sum,row)=>({
    delivered:sum.delivered+Number(row.deliveryOriginalKg??row.deliveredKg),
    remaining:sum.remaining+Number(row.deliveredKg)-Number(row.consumedKg),
  }),{delivered:0,remaining:0});
  const selectedPool=materialDeliverySummary(injectionPools.get(selectedPoolKey)||[]);
  const selectedPoolBalance=selectedPool.remaining;
  const matchingPrograms=injectionPrograms.filter(p=>Boolean(selectedInjectionRequest?.materialCatalogItemId)&&p.materialCatalogId===selectedInjectionRequest?.materialCatalogItemId);
  const selectedInjectionProgram=matchingPrograms.find(p=>p.id===injectionProgramId);
  const needsContinuation=selectedInjectionRequest?.programStatus==='superseded';
  const selectedInjectionMold=selectedInjectionProgram?.moldCode||(injectionMoldChoice.requestId===injectionMaterialRequestId?injectionMoldChoice.value:selectedInjectionRequest?.moldCode||'');
  const needsOutputChoice=Boolean(selectedInjectionRequest&&(selectedInjectionProgram?!selectedInjectionProgram.outputCatalogId:!selectedInjectionRequest.programRowId)&&injectionMultiMolds.includes(selectedInjectionMold));
  const currentOutputChoice=injectionOutputChoice.requestId===injectionMaterialRequestId&&injectionOutputChoice.moldCode===selectedInjectionMold?injectionOutputChoice.id:'';
  const outputChoices=injectionOutputOptions[selectedInjectionMold]||[];
  const singleOutput=selectedInjectionRequest&&(selectedInjectionProgram?!selectedInjectionProgram.outputCatalogId:!selectedInjectionRequest.programRowId)&&!injectionMultiMolds.includes(selectedInjectionMold)&&outputChoices.length===1?outputChoices[0]:null;
  const effectiveInjectionOutputName=selectedInjectionProgram?.outputName||singleOutput?.name||injectionOutputItemName;
  const exactInjectionOutputId=selectedInjectionProgram?.outputCatalogId||(needsOutputChoice?currentOutputChoice:singleOutput?.id)||'';
  const exactInjectionOutput=outputChoices.find(option=>option.id===exactInjectionOutputId);
  const injectionWorkbookReference=exactInjectionOutput?.workbookReference??null;
  const singleExactOutput=outputChoices.length===1&&exactInjectionOutput&&!injectionMultiMolds.includes(selectedInjectionMold);
  const workbookCavitySuggestion=singleExactOutput?injectionWorkbookReference?.cavities??'':'';
  const draftIdentity=[injectionMaterialRequestId,selectedInjectionProgram?.id||'',selectedInjectionProgram?.partName||selectedInjectionRequest?.partName||'',selectedInjectionMold];
  // Keep the historical draft key only when the mold has a single exact output.
  const injectionContext=JSON.stringify(singleExactOutput?draftIdentity:[...draftIdentity,exactInjectionOutputId]);
  const uniqueOutputName=exactInjectionOutput&&outputChoices.filter(option=>option.name===exactInjectionOutput.name).length===1?exactInjectionOutput.name:'';
  const injectionDefaults=injectionEntryDefaults(records,{partName:uniqueOutputName,moldCode:selectedInjectionMold});
  const injectionCycleValue=injectionCycleDraft?.context===injectionContext?injectionCycleDraft.value:String(injectionDefaults.cycleSeconds??'');
  const workOrderCode =
    formType === "production"
      ? selectedOrder?.orderCode || "—"
      : formType === "injection"
        ? selectedInjectionRequest?.requestNo || "درخواست مواد"
        : selectedPlan
          ? `WO-${selectedPlan.planCode}`
          : "—";
  const labels = {
    production: "اعلام تولید محصول",
    injection: "تزریق",
    qc: "کنترل کیفیت",
  };
  const activeQcChecks = qcChecklist[qcStage];
  const qcReady =
    formType !== "qc" ||
    activeQcChecks.every(([key]) => Boolean(qcChecks[key]));
  const qcDefectTotal = qcDefects.reduce(
    (sum, row) => sum + Number(row.count || 0),
    0,
  );
  const qcDefectsReady =
    formType !== "qc" || rejected === 0 || qcDefectTotal === rejected;
  const qcDefectPartOptions = Array.from(
    new Set(
      modulesForProduct(selectedPlan?.productName || "").flatMap(
        (module) => module.parts,
      ),
    ),
  );
  if (!qcDefectPartOptions.includes("سایر")) qcDefectPartOptions.push("سایر");
  const isManager = currentUser.roleTitle.includes("مدیر تولید") || isQaOwner(currentUser);
  const historyFormTypes=currentUser.id==='usr-yazdan'?[...new Set([...allowedFormTypes,'injection' as const])]:allowedFormTypes;
  const visibleRecords = records.filter((record) => historyFormTypes.includes(record.formType));
  const [historyStatus,setHistoryStatus]=useState('active');
  const historyCandidates=visibleRecords.filter(r=>(historyStatus==='all'||(historyStatus==='active'?r.result!=='cancelled':productionRecordStatus(r)===historyStatus))&&(historyKind==='all'||r.formType===(historyKind==='current'?formType:historyKind)) && (!historyFrom||normalizeJalaliDate(r.workDate)>=historyFrom) && (!historyTo||normalizeJalaliDate(r.workDate)<=historyTo));
  const historyProductName=(r:WorkflowRecord)=>r.formType==='injection'?(r.moduleName||r.moldCode||r.productName):r.productName;
  const historyProducts=[...new Set(historyCandidates.map(historyProductName).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fa'));
  const productHistory=historyProduct?historyCandidates.filter(r=>historyProductName(r)===historyProduct):historyCandidates;
  const normalizedHistoryQuery = normalizeSelectSearch(historyQuery);
  const filteredHistoryRecords = normalizedHistoryQuery ? productHistory.filter(record =>
    [record.workDate, record.workOrderCode, record.productName, record.moduleName,
      record.machineCode, record.createdByName, record.planCode, record.materialLot,record.notes,record.operationDetails,String(record.totalCount),String(record.acceptedCount),record.id]
      .some(value => normalizeSelectSearch(String(value || "")).includes(normalizedHistoryQuery))) : productHistory;
  const shownHistoryRecords = filteredHistoryRecords;
  useEffect(()=>{let gone=false;if(formType==='injection'&&permissionAllows(currentUser,'warehouse:injection'))void fetch('/api/injection-material-requests',{cache:'no-store',headers:{'X-BPA-Injection-Workbook':'entry'}}).then(async r=>{if(!r.ok)throw Error('دریافت درخواست‌های تحویل‌شده انجام نشد.');const d=await r.json();if(!gone){setInjectionMaterialRequests(d.requests||[]);setInjectionPrograms(d.programOptions||[]);setInjectionOutputOptions(d.outputCatalogByMold||{});setInjectionMultiMolds(d.outputMoldsRequiringChoice||[]);}}).catch(e=>{if(!gone)setError(e.message);});return()=>{gone=true;};},[formType,currentUser.id,injectionMaterialRefresh]);
  const requestCorrection = async (record: WorkflowRecord) => {
    const values = await openDialog({
      draftId:`production-correction:workflow:${record.id}`,
      title: "ثبت اصلاحیه فرم قفل‌شده",
      description:
        "فرم اصلی تغییر نمی‌کند؛ اصلاحیه با تاریخ، ساعت و نام کاربر در سابقه می‌ماند.",
      confirmLabel: "ثبت اصلاحیه",
      fields: [
        { name: "reason", label: "علت اصلاحیه", required: true },
        {
          name: "details",
          label: "شرح مقدار یا اطلاعات صحیح",
          type: "textarea",
          placeholder: "اختیاری",
        },
      ],
    });
    if (!values?.reason.trim()) return;
    const response = await fetch("/api/form-corrections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceType: "workflow",
        sourceId: record.id,
        reason: values.reason,
        correctionData: { details: values.details || "" },
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "ثبت اصلاحیه انجام نشد.");
      return;
    }
    markFormCommitted(values);setSavedId("اصلاحیه با سابقه ثبت شد");
    window.setTimeout(() => setSavedId(""), 4000);
  };

  useEffect(() => {
    void fetch("/api/payroll", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json().catch(() => ({}))) as {
          shifts?: WorkShift[];
        };
        setShifts(data.shifts || []);
      })
      .catch(() => {
        // A transient payroll read must not surface an unhandled rejection in forms.
      });
  }, []);

  useEffect(() => {
    if(draftHydrating)return;
    if (shiftCode&&(!activeShifts.length||activeShifts.some((shift) => shift.code === shiftCode))) return;
    setShiftCode(activeShifts[0]?.code || "");
  }, [activeShifts, shiftCode,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if (!selectedOperator) return;
    const defaultShift = activeShifts.find(
      (shift) => shift.id === selectedOperator.defaultShiftId,
    );
    if (defaultShift&&!workflowDraft.hasDraft) setShiftCode(defaultShift.code);
  }, [activeShifts, selectedOperator,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if(workflowDraft.hasDraft&&selectedPlanId)return;
    if (selectedPlanId && !plans.some(plan => plan.id === selectedPlanId && plan.status === "active"))
      setSelectedPlanId("");
  }, [plans, selectedPlanId,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if(workflowDraft.hasDraft&&selectedOrderId)return;
    if (
      !productionOrders.some(
        (order) => order.id === selectedOrderId && order.status === "released",
      )
    )
      setSelectedOrderId("");
  }, [productionOrders, selectedOrderId,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if(workflowDraft.hasDraft&&selectedBomRevisionId)return;
    if (
      !productRevisions.some(
        (revision) => revision.id === selectedBomRevisionId,
      )
    ) {
      setSelectedBomRevisionId(
        productRevisions.find((revision) => revision.status === "active")?.id ||
          productRevisions[0]?.id ||
          "",
      );
    }
  }, [productRevisions, selectedBomRevisionId,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if (!allowedFormTypes.includes(formType) && allowedFormTypes[0])
      setFormType(allowedFormTypes[0]);
  }, [allowedFormTypes, formType,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if (!formTypeDraft.hasDraft&&allowedFormTypes.includes(initialFormType)) setFormType(initialFormType);
  }, [initialFormType, currentUser.id,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    previousOrder.current=selectedOrderId;previousFormType.current=formType;
    if(workflowDraft.hasDraft)return;
    setTotal(0);
    setAccepted(0);
    setRepaired(0);
    setScrap(0);
    setRejected(0);
    setQcDefects([{ part: "سایر", count: 0, reason: "سایر" }]);
    setOperatorPersonnelId("");
    setPersonnelSearch("");
    setWasteRows([]);
    setInspectionRows([emptyProductionInspection()]);
    setError("");
  }, [formType,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if(previousOrder.current===selectedOrderId&&previousFormType.current===formType)return;
    previousOrder.current=selectedOrderId;
    setWasteRows([]);
    setInspectionRows([emptyProductionInspection()]);
  }, [selectedOrderId,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if(!criteriaResolution.ready)return;
    setInspectionRows((all) => all.map((row) => {
      const official = createProductionInspection(criteriaResolution, row.inspectionTime);
      return {
        ...row,
        criteriaTemplateId: official.criteriaTemplateId,
        criteriaTemplateNameSnapshot: official.criteriaTemplateNameSnapshot,
        parameterResults: (official.parameterResults||[]).map(parameter=>{const saved=row.parameterResults?.find(result=>result.criterionId===parameter.criterionId);return saved?{...parameter,resultValue:saved.resultValue,status:saved.status,notes:saved.notes}:parameter;}),
      };
    }));
  }, [criteriaResolution,draftHydrating]);

  useEffect(() => {
    if(draftHydrating)return;
    if(workflowDraft.hasDraft&&injectionMaterialRequestId)return;
    if (
      injectionMaterialRequestId &&
      !injectionProgramChoices.some(
        (row) => row.id === injectionMaterialRequestId,
      )
    )
      setInjectionMaterialRequestId("");
  }, [injectionMaterialRequestId, injectionProgramChoices,draftHydrating]);

  // Product output is linked to the selected order, not to a material request.
  const balanced =
    formType === "production"
      ? total > 0
      : formType === "injection"
        ? accepted + scrap === total
        : accepted + rejected === total;
  const clearExitEntry=()=>{setTotal(0);setAccepted(0);setRepaired(0);setScrap(0);setRejected(0);setWasteRows([]);setInspectionRows([emptyProductionInspection()]);setSavedId("");setError("");setContextRevision(value=>value+1);};
  const exitIssues=formType==="production"?productionExitReview({order:selectedOrder,bom:selectedBomRevision,total,shift:"derived",destination:packingWarehouse,stapler:staplerOutput,sourceLoading,sourceError,sources:outputSources,sourceId:sourceModuleId}):[];
  const contextReady = formType === "injection" || (formType === "production" ? Boolean(selectedOrder && selectedPlan && selectedBomRevision) : Boolean(selectedPlan));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(saving)return;
    if(!contextReady){setError("ابتدا محصول از دستور تولید یا برنامه فعال را انتخاب کنید.");return;}
    if(exitIssues.length){setError(exitIssues[0].message);focusReviewTarget(exitForm.current,exitIssues[0].target);return;}
    const form = new FormData(event.currentTarget);
    if (
      !allowedFormTypes.includes(formType) ||
      (formType !== "injection" && !selectedPlan) ||
      !balanced ||
      total <= 0 ||
      !qcReady ||
      !qcDefectsReady ||
      (formType === "production" && (!selectedBomRevision || !selectedOrder))
    )
      return;
    if(!event.currentTarget.reportValidity() || !Number.isSafeInteger(total) || total<=0){setError('تعداد خروج باید عدد صحیح مثبت باشد.');return;}
    if (
      formType === "injection" &&
      (!injectionMaterialRequestId || (needsContinuation&&!selectedInjectionProgram) || (injectionProgramId&&!selectedInjectionProgram) ||
        !effectiveInjectionOutputName.trim() || (needsOutputChoice&&!outputChoices.some(item=>item.id===currentOutputChoice&&item.name===injectionOutputItemName)))
    ) {
      setError(
        "ابتدا سند تحویل مواد از انبار را از فهرست انتخاب کنید؛ سپس نام قطعه خروجی را کامل کنید.",
      );
      return;
    }
    if (formType === "production" && !packingWarehouse) {
      setError(destinationError || "مقصد تحویل فعال دریافت نشده است؛ صفحه را تازه‌سازی کنید یا تعریف مقصد انبار را بررسی کنید.");
      return;
    }
    if (
      formType === "production" &&
      (!selectedOrder?.productName ||
        !String(form.get("outputLotNumber")??"").trim())
    ) {
      setError("محصول و Lot باید در برنامه اجرایی مشخص شده باشند.");
      return;
    }
    if (staplerOutput && (!selectedOutputSource || sourceLoading || total > Number(selectedOutputSource.remainingQty))) { setError("خروجی ماژول را انتخاب کنید و تعداد خروج را تا سقف مانده آن وارد کنید."); return; }
    setSaving(true);
    setError("");setRefreshWarning("");setSavedId("");
    try {
      const response = await operationFetch("/api/workflow-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formType,
          planId: formType === "injection" ? "" : selectedPlan?.id || "",
          planCode:
            formType === "injection" ? "" : selectedPlan?.planCode || "",
          workOrderCode,
          productName:
            formType === "injection"
              ? selectedInjectionProgram?.partName || selectedInjectionRequest?.partName || effectiveInjectionOutputName
              : selectedPlan?.productName || "",
          bomRevisionId:
            formType === "production" ? selectedBomRevision?.id : "",
          bomRevisionNo:
            formType === "production" ? selectedBomRevision?.revisionNo : 0,
          productionOrderId: formType === "production" ? selectedOrder?.id : "",
          operatorPersonnelId: "",
          wasteRows: [],
          inspections: [],
          sourceModuleId: staplerOutput ? sourceModuleId : "",
          cleanroomRequestId: "",
          workDate: form.get("workDate"),
          shift: formType==="production"?"":shiftCode,
          moduleName:
            formType === "injection"
              ? form.get("outputItemName")
              : form.get("moduleName"),
          machineCode: form.get("machineCode"),
          moldCode: form.get("moldCode"),
          injectionMaterialRequestId,
          injectionProgramId:selectedInjectionProgram?.id||'',
          materialName:
            selectedInjectionRequest?.materialName || form.get("materialName"),
          colorName:form.get("colorName"),
          masterbatchName:form.get("masterbatchName"),
          machineStops:formType==='injection'?JSON.parse(String(form.get('machineStops')||'[]')):undefined,
          injectionConsumption:formType==='injection'?JSON.parse(String(form.get('injectionConsumption')||'null')):undefined,
          returnedMaterialKg:formType==='injection'?form.get('returnedMaterialKg'):undefined,
          polystyreneKg:formType==='injection'?form.get('polystyreneKg'):undefined,
          materialLot:
            selectedInjectionRequest?.materialLot || form.get("materialLot"),
          counter: form.get("counter"),
          productionConditions:form.get("productionConditions"),
          productSize: form.get("productSize"),
          exitDate: form.get("exitDate"),
          qcStage: formType === "production" ? "" : qcStage,
          plannedCount:
            formType === "production" ? 0 : form.get("plannedCount"),
          totalCount: total,
          acceptedCount: formType === "production" ? total : accepted,
          repairedCount: formType === "production" ? 0 : repaired,
          scrapCount: formType === "production" ? 0 : scrap,
          rejectedCount: rejected,
          cycleSeconds: form.get("cycleSeconds"),
          materialKg: form.get("materialKg"),
          materialItemId: selectedInjectionRequest?.materialItemId || "",
          outputWarehouseId:
            formType === "production" ? packingWarehouse?.id : "",
          outputItemName:
            formType === "production"
              ? selectedOrder?.productName
              : form.get("outputItemName"),
          outputCatalogId:formType==='injection'?(selectedInjectionProgram?.outputCatalogId|| (needsOutputChoice?currentOutputChoice:singleOutput?.id||'')):'',
          outputLotNumber: form.get("outputLotNumber"),
          startTime: form.get("startTime"),
          endTime: form.get("endTime"),
          result: form.get("result"),
          inspectionDetails: formType === "production" ? "[]" : JSON.stringify({
            checks: activeQcChecks.map(([key, item, requirement]) => ({
              key,
              item,
              requirement,
              status: qcChecks[key] || "",
            })),
            defects:
              formType === "qc"
                ? qcDefects.filter((row) => Number(row.count) > 0)
                : [],
            injection:
              formType === "injection"
                ? {
                    scrapPartWeightKg: form.get("scrapPartWeightKg"),
                    runnerScrapKg: form.get("runnerScrapKg"),
                    clumpKg: form.get("clumpKg"),
                    returnedMaterialKg: form.get("returnedMaterialKg"),
                    polystyreneKg: form.get("polystyreneKg"),
                  }
                : undefined,
          }),
          notes: form.get("notes"),
          createdByUserId: currentUser.id,
          createdByName: currentUser.displayName,
        }),
      }, currentUser.id);
      const data = (await response.json()) as {
        record?: WorkflowRecord;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "ثبت فرم انجام نشد.");
      setSavedId(data.record?.id || "ثبت جدید");
      if(formType === "injection") {setInjectionWeightReset(value=>value+1);setInjectionCycleDraft(null);setInjectionMaterialRefresh(value=>value+1);}
      if (staplerOutput) setSourceRefresh(v=>v+1);
      setTotal(0);
      setAccepted(0);
      setRepaired(0);
      setScrap(0);
      setRejected(0);
      setWasteRows([]);
      setInspectionRows([emptyProductionInspection()]);
      markFormCommitted(exitForm.current);markFormSaved(exitForm.current);
      setRefreshWarning(await refreshCommittedRecord(onChanged));
      window.setTimeout(()=>markFormSaved(exitForm.current),0);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت فرم انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (!allowedFormTypes.length)
    return (
      <section className="notice">
        <div className="pulse" />
        <b>ثبت QC از فرم تخصصی انجام می‌شود</b>
        <span>
          برای انتخاب محصول، ماژول، قطعه، قالب و ردیابی Lot به «فرم‌ها و بازرسی
          QC» بروید.
        </span>
      </section>
    );

  return (
    <section>
      <WorkspaceHeading title={statisticsOnly&&formType==="production"?"فرم روزانه آمار تولید محصول":isManager?"فرم‌های تولید و تزریق":`فرم روزانه ${labels[roleDefault]}`} description={statisticsOnly&&formType==="production"?"آمار تولید محصول را با تاریخ واقعی و شماره لات ثبت کنید.":"ثبت هر فعالیت به دستور تولید و دسترسی نقش شما متصل است."} meta={`دسترسی نقش: ${currentUser.roleTitle}`}/>
      {!(statisticsOnly&&formType==="production")&&<OperationRecovery endpoint="/api/workflow-records" userId={currentUser.id} canCancel={userCan(currentUser,"forms","record")} onResolved={async(result)=>{
        setError("");
        if(result.status==="committed"){
          setSourceRefresh(v=>v+1);setTotal(0);setAccepted(0);setRepaired(0);setScrap(0);setRejected(0);setWasteRows([]);setInspectionRows([emptyProductionInspection()]);
        }
        if(result.status==="committed"){setSavedId("ثبت بازیابی‌شده");markFormCommitted(exitForm.current);markFormSaved(exitForm.current);setRefreshWarning(await refreshCommittedRecord(onChanged));}
        else await onChanged();
      }} />}
      <div className="workflow-tabs">
        {workflowTabs
          .filter((tab) => allowedFormTypes.includes(tab.id))
          .map((tab, index, tabs) => (
            <Fragment key={tab.id}>
              <button
                className={formType === tab.id ? "active" : ""}
                disabled={saving} onClick={()=>{if(tab.id===formType)return;void requestFormContextChange(exitForm.current,()=>{clearExitEntry();setFormType(tab.id);if(tab.id==="production"||tab.id==="injection")onFormTypeChange?.(tab.id);});}}
              >
                <b>{tab.step}</b>
                <span>{tab.label}</span>
              </button>
              {index < tabs.length - 1 && <i>←</i>}
            </Fragment>
          ))}
      </div>
      {canChoosePhysicalMode&&!modeHydrating&&formType==="production"&&userCan(currentUser,"forms","record")&&workspacePane==="entry"&&<div role="group" aria-label="نوع ثبت جدید" className="panel">
        <p>نوع ثبت جدید</p>
        <button type="button" className="secondary" aria-pressed={!physicalMode} disabled={saving} onClick={()=>{if(physicalMode)void requestFormContextChange(exitForm.current,()=>{clearExitEntry();setPhysicalMode(false);});}}>ثبت آمار</button>{" "}
        <button type="button" className="secondary" aria-pressed={physicalMode} disabled={saving} onClick={()=>{if(!physicalMode)void requestFormContextChange(exitForm.current,()=>{clearExitEntry();setPhysicalMode(true);});}}>ثبت با گردش انبار</button>
        <p className="form-hint">ثبت با گردش انبار به دستور تولید باز و منبع واقعی محصول کامل نیاز دارد و حوالهٔ تحویل به بسته‌بندی می‌سازد. آمارهای قبلی را دوباره ثبت نکنید.</p>
      </div>}
      <WorkspaceSubnav label="ثبت و سوابق تولید" items={[{id:"entry",label:"ثبت جدید"},{id:"history",label:`سوابق ثبت‌ها (${formatNumber(filteredHistoryRecords.length)})`}]} active={workspacePane} onChange={pane=>{if(!saving)setWorkspacePane(pane);}}/>
      <div className="bpa-pane" hidden={workspacePane!=="entry"} role="tabpanel" aria-label="ثبت جدید">
      {formType === "injection" && <p className="notice"><a href="/?view=injection-materials">درخواست روزانه مواد، پیگیری تأیید و تحویل انبار ←</a></p>}

      {!userCan(currentUser, "forms", "record") ? <p className="notice">دسترسی شما به این فرم فقط مشاهده است. ثبت جدید برای این نقش فعال نیست.</p> : formType === "production" && modeHydrating ? <p role="status">در حال بررسی پیش‌نویس تولید…</p> : formType === "production" && statisticsOnly ? <IndependentProductionStatistics formRef={exitForm} onSavingChange={setSaving} products={products} userId={currentUser.id} onSaved={onChanged} DatePicker={JalaliDatePicker} today={toJalaliString(new Date())}/> : formType === "production" &&
      !productionOrders.some((order) => order.status === "released") ? (
        <div className="notice">
          <div className="pulse" />
          <b>ابتدا دستور تولید روزانه ثبت کنید</b>
          <span>
            فرم تولید فقط از روی دستور بازِ دارای محصول، تعداد و BOM قابل ثبت
            است.
          </span>
        </div>
      ) : formType === "qc" && !plans.length ? (
        <div className="notice">
          <div className="pulse" />
          <b>ابتدا برنامه تولید ثبت کنید</b>
          <span>بدون برنامه فعال، فرم‌های تولید و QC قابل ثبت نیستند.</span>
        </div>
      ) : (
        <DraftForm draftId={`production-workflow:${formType}`} ref={exitForm} key={`${formType}:${contextRevision}`} className="panel workflow-form" onSubmit={submit}>
          {savedId&&<div role="status" className="module-save-receipt"><strong>فرم ثبت شد · {savedId}</strong>{refreshWarning&&<p>{refreshWarning}</p>}</div>}
          {error&&<div className="form-error" role="alert">{readableError(error)}</div>}
          {formType==="production"&&<><p className="form-hint">این فرم اعلام تولید محصول و ثبت حوالهٔ تحویل است. دریافت فیزیکی و تأیید کیفیت در مراحل جداگانه ثبت می‌شوند. آمار اپراتور و ضایعات در فرم ماژول و بازرسی در بخش QC ثبت می‌شوند.</p><FormReview issues={exitIssues} formRef={exitForm} busy={saving}/></>}
          <fieldset disabled={saving} className="module-fields">
          <div className="panel-head">
            <div>
              <h3>فرم روزانه {labels[formType]}</h3>
              <p>
                ثبت‌کننده: {currentUser.displayName} · {currentUser.roleTitle}
              </p>
            </div>
            <span className="badge blue">{workOrderCode}</span>
          </div>
          <div className="workflow-link-strip">
            <div>
              <span>
                {formType === "injection" ? "درخواست مواد" : "برنامه تولید"}
              </span>
              <b>
                {formType === "injection"
                  ? selectedInjectionRequest?.requestNo || "انتخاب نشده"
                  : selectedPlan?.planCode}
              </b>
            </div>
            <div>
              <span>{formType === "injection" ? "قطعه تزریقی" : "محصول"}</span>
              <b>
                {formType === "injection"
                  ? selectedInjectionProgram?.partName || selectedInjectionRequest?.partName || "—"
                  : selectedPlan?.productName}
              </b>
            </div>
            <div>
              <span>
                {formType === "injection" ? "مرجع روزانه" : "دستور تولید"}
              </span>
              <b>{workOrderCode}</b>
            </div>
            {formType === "production" && (
              <div>
                <span>BOM مصرف‌شده امروز</span>
                <b>
                  {selectedBomRevision
                    ? `BOM ${selectedBomRevision.revisionNo}`
                    : "تعریف نشده"}
                </b>
              </div>
            )}
          </div>
          <div className="fields three">
            {formType === "production" ? (
              <label>
                محصول از دستور تولید باز
                <select
                  data-form-context="true" data-review-target="exit-order" value={selectedOrder?.id || ""}
                  onChange={event=>void changeFormSelect(event,selectedOrder?.id||"",value=>{clearExitEntry();setSelectedOrderId(value);})}
                >
                  <option value="">{entryAvailability.availableOrders.length ? "انتخاب دستور تولید" : "دستور تولید ابلاغ‌شده‌ای در دسترس نیست"}</option>
                  {entryAvailability.availableOrders
                    .map((order: ProductionOrder) => (
                      <option value={order.id} key={order.id}>
                        {order.orderCode} · {order.productName} · Lot{" "}
                        {order.lotNumber || "—"}
                      </option>
                    ))}
                </select>
                <small className="form-hint">
                  فقط دستورهای «ابلاغ‌شده» برای ثبت عملیاتی نمایش داده می‌شوند؛
                  تعریف محصول در Product Master به‌تنهایی مجوز ثبت تولید نیست.
                </small>
                {entryAvailability.unavailableProducts.length > 0 && (
                  <details className="form-hint" data-production-unavailable="true">
                    <summary>محصولات بدون دستور تولید باز ({formatNumber(entryAvailability.unavailableProducts.length)})</summary>
                    <p>این محصولات در کاتالوگ فعال‌اند؛ برای ثبت تولید، عبدلی باید دستور تولید را صادر و ابلاغ کند.</p>
                    <ul>{entryAvailability.unavailableProducts.map((product: CatalogProduct) => (
                      <li key={product.id}>{product.name} · <bdi dir="ltr">{product.code}</bdi> — دستور تولید باز ندارد</li>
                    ))}</ul>
                  </details>
                )}
              </label>
            ) : formType === "injection" ? null : (
              <label>
                محصول / ردیف برنامه
                <select
                  value={selectedPlanId}
                  onChange={(event) => {
                    setSelectedPlanId(event.target.value);
                    setSelectedBomRevisionId("");
                  }}
                >
                  <option value="">انتخاب برنامه</option>
                  {plans
                    .filter((plan) => plan.status === "active")
                    .map((plan) => (
                      <option value={plan.id} key={plan.id}>
                        {plan.productName} · هدف:{" "}
                        {formatNumber(plan.targetCount)} · {displayDigits(plan.planMonth)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <JalaliDatePicker
              label={formType === "production" ? "تاریخ تولید" : "تاریخ"}
              name="workDate"
              defaultValue={
                toJalaliString(new Date())
              }
            />
            {formType!=="production"&&<label>
              شیفت کاری
              <select
                data-review-target="exit-shift" name="shift"
                value={shiftCode}
                onChange={(event) => setShiftCode(event.target.value)}
                required
                disabled={!activeShifts.length}
              >
                <option value="">
                  {activeShifts.length ? "انتخاب شیفت" : "شیفت فعال تعریف نشده"}
                </option>
                {activeShifts.map((shift) => (
                  <option value={shift.code} key={shift.id}>
                    {shift.name} · {formatBusinessTime(shift.startTime)} تا {formatBusinessTime(shift.endTime)}
                  </option>
                ))}
              </select>
            </label>}
          </div>
          {formType === "production" && (
            <>
              <div className="fields two">
                <label>
                  نسخه BOM برنامه اجرایی
                  <input
                    value={
                      selectedBomRevision
                        ? `${selectedBomRevision.bomName || `BOM ${selectedBomRevision.revisionNo}`} · نسخه ${selectedBomRevision.revisionNo}`
                        : "تعریف نشده"
                    }
                    disabled
                  />
                </label>
                <p className="form-hint">
                  نسخه BOM در ابلاغ اجرایی ثابت است. مسئول اجرا:{" "}
                  {selectedOrder?.responsibleName || "—"}
                </p>
              </div>
              {staplerOutput ? <div className="fields two">
                <label>منبع تولید آمادهٔ تحویل<select aria-label="منبع تولید آمادهٔ تحویل" data-review-target="exit-source" value={sourceModuleId} onChange={event=>setSourceModuleId(event.target.value)} required disabled={sourceLoading}>
                  <option value="">{sourceLoading ? "در حال دریافت…" : "انتخاب منبع خروج"}</option>
                  {outputSources.map(row=><option key={row.id} value={row.id}>{displayDigits(row.workDate)} · {row.id} · مانده {formatNumber(row.remainingQty)} عدد</option>)}
                </select></label>
                <p className="form-hint">قطعات در ثبت ماژول مصرف شده‌اند؛ این فرم فقط تعداد تولید همان منبع را اعلام می‌کند و قطعات دوباره مصرف نمی‌شوند.</p>
                {sourceError && <p role="alert">{readableError(sourceError)}</p>}
                {!sourceLoading && !sourceError && !outputSources.length && <p className="notice">{productionExitSourceGuidance(readyRoutes)}</p>}
                <button type="button" className="secondary" disabled={sourceLoading} onClick={()=>setSourceRefresh(v=>v+1)}>تازه‌سازی منابع خروج</button>
              </div> : (sourceLoading||sourceError)&&<div data-review-target="exit-source" tabIndex={-1}>
                {sourceLoading?<p role="status">در حال دریافت منبع تولید آمادهٔ تحویل…</p>:<><p role="alert">{sourceError}</p><button type="button" className="secondary" onClick={()=>setSourceRefresh(v=>v+1)}>تازه‌سازی منابع خروج</button></>}
              </div>}
              <div className="fields three" key={`output-details-${selectedOrder?.id}`}>
                <p className="form-hint">مشخصات محصول: {selectedOrder?.productName} · {selectedProduct?.variant}</p>
                <label>شمارنده<input name="counter" maxLength={120} placeholder="شناسه تعریف‌شده در کارخانه" /></label>
                <label>شرایط تولید<input name="productionConditions" maxLength={500}/></label>

              </div>
              <div className="fields three">
                <label>
                  Lot تحویل مونتاژ
                  <input
                    name="outputLotNumber"
                    key={selectedOrder?.id}
                    defaultValue={selectedOrder?.lotNumber || ""}
                    required
                  />
                </label>
                <label>
                  مسیر تحویل
                  <input
                    value={deliveryPresentation.route}
                    disabled
                  />
                </label>
              </div>
              <p className="form-hint">
                {deliveryPresentation.note}
              </p>
              <p className="notice">این فرم فقط اعلام تولید محصول است. اپراتور و ضایعات در آمار ماژول ثبت می‌شوند؛ نمونه‌برداری و نتیجه بازرسی را مسئول QC ثبت می‌کند.</p>
            </>
          )}
          {formType === "injection" && (
            <>
              <section className="notice" aria-label="راهنمای فرم تزریق"><h3>راهنمای ثبت فرم تزریق</h3><ol><li>سند مواد تحویل‌گرفته‌شده از انبار را با شماره، نام ماده یا Lot پیدا و انتخاب کنید.</li><li>دستگاه و قالب را بررسی کنید؛ برای پیدا کردن قالب، نام یا کد آن را جست‌وجو کنید.</li><li>وزن یک قطعه، کویتهٔ فعال و تعداد ضرب را وارد کنید تا مصرف مواد محاسبه شود؛ وزن راهگاه و دورریز اضافه را جدا بنویسید.</li><li>تعداد سالم و ضایعات، شیفت و در صورت وجود توقف‌ها را کامل و فرم را ثبت کنید.</li></ol></section>
              <p className="form-hint">ماندهٔ تحویل‌های یک ماده یکجا نمایش داده می‌شود و مصرف از قدیمی‌ترین تحویل شروع می‌شود. برنامه و سند مربوط به قطعه را جداگانه انتخاب کنید؛ سابقهٔ هر تحویل حفظ می‌شود.</p>
              <label>جست‌وجوی مواد تحویل‌گرفته‌شده<input type="search" aria-label="جست‌وجوی مواد تحویل‌گرفته‌شده" value={injectionRequestSearch} onChange={event=>setInjectionRequestSearch(event.target.value)} placeholder="نام ماده، Lot، شماره حواله، دستگاه یا قالب"/></label>
              <div className="fields three">
                <label>
                  مواد تحویل‌گرفته‌شده از انبار
                  <select aria-label="مواد تحویل‌گرفته‌شده از انبار"
                    value={selectedPoolKey}
                    onChange={(event) => {
                      const pool=event.target.value;
                      setInjectionMaterialPool(pool);
                      setInjectionMaterialRequestId('');
                      setInjectionMoldChoice({requestId:'',value:''});
                      setInjectionCycleDraft(null);
                      setInjectionOutputItemName('');
                    }}
                    required
                  >
                    <option value="">انتخاب ماده تحویل‌شده</option>
                    {searchedInjectionPools.map(([key,rows]) => {
                      const {delivered,remaining}=materialDeliverySummary(rows);
                      return <option key={key} value={key}>
                        {rows[0].materialName}{rows[0].returnOriginId?` · برگشتی بدون Lot · مرجع ${rows[0].returnOriginId.replace(/^INJECTION-REPORT-RETURN-/,'')}`:''} · مجموع تحویل {formatNumber(delivered)} · مانده {formatNumber(remaining)} کیلوگرم
                      </option>;
                    })}
                  </select>
                </label>
                <label>برنامه و سند مرتبط
                  <select aria-label="برنامه و سند مرتبط" value={injectionMaterialRequestId} required onChange={event=>{
                    const id=event.target.value;const row=injectionProgramChoices.find(item=>item.id===id);
                    setInjectionMaterialRequestId(id);setInjectionProgramId('');setInjectionMoldChoice({requestId:id,value:row?.moldCode||''});setInjectionCycleDraft(null);
                    setInjectionOutputItemName(row?.expectedOutputName||row?.partName||'');
                  }}>
                    <option value="">انتخاب برنامه و سند</option>
                    {injectionProgramChoices.map(row=><option key={row.id} value={row.id}>{row.requestNo} · {row.machineCode} · {row.moldCode} · {row.partName} · تحویل {formatNumber(Number(row.deliveryOriginalKg??row.deliveredKg))} کیلوگرم</option>)}
                  </select>
                </label>
                {(needsContinuation||matchingPrograms.length>0)&&<label>برنامهٔ تزریق <select aria-label="برنامهٔ تزریق" required={needsContinuation} value={selectedInjectionProgram?.id||''} onChange={event=>{setInjectionProgramId(event.target.value);setInjectionOutputChoice({requestId:'',moldCode:'',id:''});setInjectionCycleDraft(null);}}><option value="">{needsContinuation?'انتخاب برنامه با مادهٔ یکسان':'برنامهٔ سند مواد'}</option>{matchingPrograms.map(p=><option key={p.id} value={p.id}>{p.machineCode} · {p.moldCode} · {p.partName}</option>)}</select>{needsContinuation&&!matchingPrograms.length&&<small className="form-hint">برنامهٔ فعال با شناسنامهٔ یکتای همین ماده پیدا نشد.</small>}</label>}
                <InjectionMachineMoldFields key={`${injectionMaterialRequestId}-${selectedInjectionProgram?.id||''}`} requestId={`${injectionMaterialRequestId}-${selectedInjectionProgram?.id||''}`} machineCode={selectedInjectionProgram?.machineCode||selectedInjectionRequest?.machineCode || ""} moldCode={selectedInjectionProgram?.moldCode||selectedInjectionRequest?.moldCode || ""} onMoldChange={value=>{setInjectionMoldChoice({requestId:injectionMaterialRequestId,value});setInjectionCycleDraft(null);}}/>
              </div>
              <div className="form-actions">
                {selectedPoolKey&&injectionPools.has(selectedPoolKey)&&<output aria-label="مجموع و مانده تحویل ماده">
                  مجموع تحویل {formatNumber(selectedPool.delivered)} کیلوگرم · مانده {formatNumber(selectedPool.remaining)} کیلوگرم
                </output>}
                <button type="button" className="secondary" onClick={()=>setInjectionMaterialRefresh(value=>value+1)} disabled={saving}>تازه‌سازی مانده مواد</button>
              </div>
              <div className="fields two" key={`injection-work-time-${injectionWeightReset}`}>
                <div className="time-field">شروع تولید <Time24Picker name="startTime" label="شروع تولید"/></div>
                <div className="time-field">پایان تولید <Time24Picker name="endTime" label="پایان تولید"/></div>
              </div>
              <div className="fields four">
                <label>
                  ماده مصرفی
                  <input
                    value={
                      selectedInjectionRequest
                        ? selectedInjectionRequest.materialName
                        : "ابتدا سند تحویل مواد از انبار را در فهرست بالا انتخاب کنید."
                    }
                    readOnly
                  />
                </label>
                <label>
                  سیکل تزریق (ثانیه)
                  <NumericInput name="cycleSeconds" type="number" min="0" step="0.1" value={injectionCycleValue} onChange={event=>setInjectionCycleDraft({context:injectionContext,value:event.target.value})}/>
                </label>
              </div>
              <InjectionConsumptionFields draftScope={injectionContext} key={`material-${injectionContext}-${injectionWeightReset}`} totalCount={total} acceptedCount={accepted} scrapCount={scrap} onTotal={setTotal} initial={{version:1,pieceWeightGrams:injectionDefaults.pieceWeightGrams??injectionWorkbookReference?.gramsPerPiece??'',cavities:workbookCavitySuggestion,shots:'',runnerScrapKg:injectionDefaults.runnerScrapKg??0,clumpKg:0}} workbookReference={injectionWorkbookReference} syncUntouchedInitial maxKg={selectedInjectionRequest ? selectedPoolBalance : undefined}/>
              <InjectionColorDescriptions key={`descriptions-${injectionMaterialRequestId}-${injectionWeightReset}`} colorName={selectedInjectionRequest?.colorName||''} masterbatchName={selectedInjectionRequest?.deliveredColorName||''}/>
              <InjectionStopsEditor key={`stops-${injectionWeightReset}`}/>
              <div className="fields three">
                <div><GramWeightField key={`returned-${injectionWeightReset}`} name="returnedMaterialKg" label="مواد برگشتی"/><small className="form-hint">اعلام برگشت پس از تأیید انباردار از ماندهٔ تزریق کم می‌شود.</small></div>
                <GramWeightField key={`ps-${injectionWeightReset}`} name="polystyreneKg" label="پلی‌استایرن"/>
                <label>
                  هدف تزریق
                  <NumericInput
                    name="plannedCount"
                    type="number"
                    min="0"
                    placeholder="تعداد برنامه امروز"
                  />
                </label>
              </div>
              <div className="fields two">
                <label>
                  قطعه خروجی
                  {needsOutputChoice ? <><select aria-label="قطعه خروجی" required value={currentOutputChoice} onChange={event=>{const item=outputChoices.find(row=>row.id===event.target.value);setInjectionOutputChoice({requestId:injectionMaterialRequestId,moldCode:selectedInjectionMold,id:item?.id||''});setInjectionOutputItemName(item?.name||'');}}><option value="">قطعهٔ واقعی خروجی را انتخاب کنید</option>{outputChoices.map(item=><option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}</select><input type="hidden" name="outputItemName" value={injectionOutputItemName}/>{!outputChoices.length&&<small className="form-hint">برای این قالب شناسنامهٔ شمارشی فعال پیدا نشد.</small>}</> : <input
                    name="outputItemName"
                    value={effectiveInjectionOutputName}
                    readOnly={Boolean(singleOutput)}
                    onChange={(event) =>
                      setInjectionOutputItemName(event.target.value)
                    }
                    placeholder="مثلاً کانولای 10D"
                    required
                  />}
                </label>
              </div>
              <p className="form-hint">
                ماده هنگام تحویل انبار از موجودی کم شده است؛ این فرم فقط مصرف
                واقعی را از ماندهٔ تحویل‌های همان ماده کم می‌کند. برگشت پس از تأیید انباردار به انبار مواد اولیه ثبت می‌شود.
              </p>
            </>
          )}
          {formType === "qc" && (
            <>
              <div className="fields three">
                <label>
                  مرحله کنترل
                  <select
                    value={qcStage}
                    onChange={(event) => {
                      setQcStage(
                        event.target.value as
                          | "incoming"
                          | "in-process"
                          | "final",
                      );
                      setQcChecks({});
                    }}
                  >
                    <option value="in-process">کنترل حین تولید</option>
                    <option value="incoming">کنترل اقلام ورودی</option>
                    <option value="final">کنترل محصول نهایی</option>
                  </select>
                </label>
                <label>
                  نتیجه نهایی
                  <select name="result">
                    <option value="pass">تأیید</option>
                    <option value="conditional">تأیید مشروط</option>
                    <option value="fail">عدم تأیید</option>
                  </select>
                </label>
                <label>
                  شماره Lot
                  <input
                    name="materialLot"
                    defaultValue={selectedPlan?.lotNumber}
                  />
                </label>
              </div>
              <div className="qc-checklist">
                <div className="qc-checklist-head">
                  <b>
                    چک‌لیست{" "}
                    {qcStage === "final"
                      ? `محصول نهایی ${selectedOrder?.productName || selectedPlan?.productName || "انتخاب‌شده"}`
                      : qcStage === "incoming"
                        ? "اقلام ورودی"
                        : `حین تولید ${selectedOrder?.productName || selectedPlan?.productName || "انتخاب‌شده"}`}
                  </b>
                  <small>وضعیت همه موارد را قبل از ثبت مشخص کنید.</small>
                </div>
                {activeQcChecks.map(([key, item, requirement]) => (
                  <div className="qc-check-row" key={key}>
                    <div>
                      <b>{item}</b>
                      <small>{requirement}</small>
                    </div>
                    <select
                      aria-label={`وضعیت ${item}`}
                      value={qcChecks[key] || ""}
                      onChange={(event) =>
                        setQcChecks((current) => ({
                          ...current,
                          [key]: event.target.value,
                        }))
                      }
                    >
                      <option value="">وضعیت</option>
                      <option value="ok">تأیید</option>
                      <option value="ng">عدم تأیید</option>
                      <option value="na">نامرتبط</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="form-section-head separated">
                <span>ض</span>
                <div>
                  <h3>علت ردیف‌های ردشده</h3>
                  <p>
                    اگر نمونه رد شده دارید، جمع این ردیف‌ها باید با تعداد رد
                    برابر باشد.
                  </p>
                </div>
              </div>
              {qcDefects.map((row, index) => (
                <div className="defect-row" key={index}>
                  <select
                    value={row.part}
                    onChange={(event) =>
                      setQcDefects((all) =>
                        all.map((item, i) =>
                          i === index
                            ? { ...item, part: event.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    {qcDefectPartOptions.map((part) => (
                      <option key={part}>{part}</option>
                    ))}
                  </select>
                  <NumericInput
                    type="number"
                    min="0"
                    value={row.count}
                    onChange={(event) =>
                      setQcDefects((all) =>
                        all.map((item, i) =>
                          i === index
                            ? { ...item, count: Number(event.target.value) }
                            : item,
                        ),
                      )
                    }
                    aria-label={`تعداد رد QC ${index + 1}`}
                  />
                  <select
                    value={row.reason}
                    onChange={(event) =>
                      setQcDefects((all) =>
                        all.map((item, i) =>
                          i === index
                            ? { ...item, reason: event.target.value }
                            : item,
                        ),
                      )
                    }
                  >
                    {scrapReasonOptions.map((reason) => (
                      <option key={reason}>{reason}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setQcDefects((all) =>
                        all.length > 1
                          ? all.filter((_, i) => i !== index)
                          : all,
                      )
                    }
                    aria-label="حذف ردیف"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div
                className={`form-hint ${qcDefectsReady ? "" : "form-error"}`}
              >
                جمع علل رد: {formatNumber(qcDefectTotal)} از{" "}
                {formatNumber(rejected)}
              </div>
              <button
                type="button"
                className="add-row"
                onClick={() =>
                  setQcDefects((all) => [
                    ...all,
                    { part: "سایر", count: 0, reason: "سایر" },
                  ])
                }
              >
                ＋ افزودن علت رد
              </button>
            </>
          )}
          <div
            className={`fields ${formType === "production" ? "three" : "three"} numeric-fields workflow-counts`}
          >
            <label htmlFor="workflow-total-count">
              {formType === "production" ? "تعداد تولید محصول" : formType === "qc" ? "تعداد نمونه" : "تعداد کل"}
              <IntegerInput data-review-target="exit-count" id="workflow-total-count" value={total} onValueChange={setTotal} />
            </label>
            {formType !== "production" && (<label className="healthy" htmlFor="workflow-accepted-count">
              {formType === "qc" ? "تعداد قبول" : "تعداد سالم"}
              <IntegerInput id="workflow-accepted-count" value={accepted} onValueChange={setAccepted} />
            </label>)}
            {formType === "qc" ? (
              <label className="scrap" htmlFor="workflow-rejected-count">
                تعداد رد
                <IntegerInput id="workflow-rejected-count" value={rejected} onValueChange={setRejected} />
              </label>
            ) : formType === "injection" ? (
              <label className="scrap" htmlFor="workflow-scrap-count">
                ضایعات
                <IntegerInput id="workflow-scrap-count" value={scrap} onValueChange={setScrap} />
              </label>
            ) : null}
          </div>
          {formType !== "production" && (
          <div
            className={`balance-check ${balanced && total > 0 ? "ok" : "bad"}`}
          >
            <span>{balanced && total > 0 ? "✓" : "!"}</span>
            <div>
              <b>
                {balanced && total > 0
                  ? "تراز تعداد صحیح است"
                  : "جمع مقادیر با تعداد کل برابر نیست"}
              </b>
              <small>
                {formType === "injection"
                    ? "سالم + ضایعات"
                    : "قبول + رد"}{" "}
                ={" "}
                {formatNumber(
                  formType === "injection"
                      ? accepted + scrap
                      : accepted + rejected,
                )}
              </small>
            </div>
          </div>
) }
          <label className="full-field note-field">
            توضیحات
            <textarea
              name="notes"
              placeholder="توقف، مغایرت، اقدام اصلاحی یا توضیح تکمیلی…"
            />
          </label>
          {formType === "qc" && !qcReady && (
            <div className="form-hint">
              برای ثبت فرم QC، وضعیت همه ردیف‌های چک‌لیست را مشخص کنید.
            </div>
          )}
          {formType === "qc" && !qcDefectsReady && (
            <div className="form-hint form-error">
              جمع علت‌های رد باید با تعداد رد QC برابر باشد.
            </div>
          )}
          </fieldset>
          {formType==="production"&&<p className="form-hint">{exitIssues.length?`${formatNumber(exitIssues.length)} مورد در راهنمای بالای فرم نیازمند بررسی است.`:"مرجع و مقدار خروج آماده‌اند؛ تاریخ، Lot و مشخصات محصول را بازبینی کنید."}</p>}
          <div className="form-actions">
            <ActionButton type="submit" busy={saving} busyLabel="در حال ذخیره…" disabled={!balanced || total <= 0 || !qcReady || !qcDefectsReady}>
              {formType==="production"?"ثبت تولید برای بررسی QC":`ثبت نهایی فرم ${labels[formType]}`}
            </ActionButton>
          </div>
        </DraftForm>
      )}
      </div>
      <article id="workflow-history" role="tabpanel" aria-label="سوابق ثبت‌ها" hidden={workspacePane!=="history"} className="panel table-panel workflow-history bpa-pane">
        <div className="panel-head">
          <div>
            <h3>سوابق فرم‌های قابل مشاهده</h3>
            <p>
              سابقهٔ هر ثبت حفظ می‌شود؛ عارف‌نیا می‌تواند آمار تزریق خودش را تا ۲۴ ساعت پس از ثبت اولیه با علت و تاریخچه اصلاح کند. آمار تزریق تأیید یزدان نمی‌خواهد.
            </p>
          </div>
          <span className="badge green">{formatNumber(filteredHistoryRecords.length)} ثبت{historyQuery ? ` از ${formatNumber(visibleRecords.length)}` : ""}</span>
        </div>
        <div className="fields four history-filters"><label>وضعیت ثبت<select aria-label="وضعیت ثبت" value={historyStatus} onChange={e=>setHistoryStatus(e.target.value)}><option value="active">ثبت‌های فعال</option><option value="all">همه، همراه حذف‌شده‌ها</option>{Object.entries(productionRecordStatusLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><button className="secondary" type="button" onClick={()=>{setHistoryKind('current');setHistoryProduct('');setHistoryFrom('');setHistoryTo('');setHistoryQuery('');setHistoryStatus('active');}}>پاک‌کردن فیلترها</button>
          <label>نوع سوابق<select aria-label="نوع سوابق" value={historyKind} onChange={e=>{setHistoryKind(e.target.value);setHistoryProduct('');}}><option value="current">فرم انتخاب‌شده</option><option value="all">همه فرم‌های مجاز</option>{historyFormTypes.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>
          <label>محصول / قالب<select aria-label="محصول / قالب" value={historyProduct} onChange={e=>setHistoryProduct(e.target.value)}><option value="">همه محصولات / قالب‌ها</option>{historyProducts.map(name=><option key={name}>{name}</option>)}</select></label>
          <JalaliDatePicker label="سوابق از تاریخ" value={historyFrom} onChange={setHistoryFrom}/>
          <JalaliDatePicker label="سوابق تا تاریخ" value={historyTo} onChange={setHistoryTo}/>
        </div>
        <label className="workflow-history-search">جست‌وجو در سوابق انتخاب‌شده
          <input type="search" value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} placeholder="تاریخ، محصول، دستور یا ثبت‌کننده" />
        </label>
        <div className="responsive-table">
          <SortableTable rowLimit={historyVisibleCount}>
            <thead>
              <tr>
                <th>ردیف</th><th>محصول / قالب</th>
                <th>تاریخ</th>
                <th>دستور تولید</th>
                <th>شرح</th>
                <th>کل/نمونه</th>
                <th>خروج اعلام‌شده / قبول QC</th>
                <th>ضایعات/رد</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th><th>ویرایش / حذف / سابقه</th>
              </tr>
            </thead>
            <tbody>
              {shownHistoryRecords.length ? (
                shownHistoryRecords.map((record,index) => (
                  <tr key={record.id} data-workflow-record={record.id}>
                    <td>{formatNumber(index+1)}</td><td><b>{historyProductName(record)||"—"}</b><small className="table-subline">{labels[record.formType]}</small>{record.machineCode&&<small className="table-subline">{record.machineCode}</small>}</td>
                    <td>{displayDigits(normalizeJalaliDate(record.workDate))}</td>
                    <td>
                      <b>{record.workOrderCode||"—"}</b>{record.formType==="production"&&record.bomRevisionNo>0&&<small className="table-subline">BOM {formatNumber(record.bomRevisionNo)}</small>}
                    </td>
                    <td>
                      {record.moduleName ||
                        record.machineCode ||
                        ({
                          "in-process": "کنترل حین تولید",
                          incoming: "کنترل ورودی",
                          final: "کنترل نهایی",
                        }[record.qcStage] ??
                          record.qcStage)}
                      <OperationDetails value={record.operationDetails} /><ProductionEditHistory record={record}/>
                    </td>
                    <td>{formatNumber(record.totalCount)}</td>
                    <td className={record.formType === "production" ? "" : "green-text"}>
                      {formatNumber(
                        record.acceptedCount + record.repairedCount,
                      )}
                    </td>
                    <td className="red-text">
                      {formatNumber(record.scrapCount + record.rejectedCount)}
                    </td>
                    <td>{record.createdByName}</td><td>{isStatisticsRecord(record)?<>{record.result==='cancelled'&&<span className="badge blue">ابطال‌شده</span>}<ProductionConsumptionStatus record={record}/></>:<span className="badge blue">{productionRecordStatusLabels[productionRecordStatus(record)]||productionRecordStatus(record)}</span>}</td>
                    <td>
                      {record.result==='cancelled'?<ProductionEditHistory record={record}/>:record.formType==='injection'?<InjectionStatsEditor record={record} userId={currentUser.id} canEdit={userCan(currentUser,'forms','edit')} onSaved={onChanged} DatePicker={JalaliDatePicker}/>:record.formType==='production'&&userCan(currentUser,'forms','edit')?<ProductionRecordEditor record={record} type="workflow" userId={currentUser.id} onSaved={onChanged} DatePicker={JalaliDatePicker}/>:isManager||record.createdByName===currentUser.displayName?<button type="button" className="row-edit" onClick={()=>void requestCorrection(record)}>ثبت اصلاحیه</button>:"—"}
                      {userCan(currentUser,'forms','edit')&&duplicateProductionOriginal(record,visibleRecords.filter(row=>isStatisticsRecord(row)===isStatisticsRecord(record)))&&<DuplicateProductionCancel record={record} original={duplicateProductionOriginal(record,visibleRecords.filter(row=>isStatisticsRecord(row)===isStatisticsRecord(record)))} userId={currentUser.id} onSaved={onChanged}/>}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={11} className="empty-cell">
                    {historyQuery ? "فرمی مطابق جست‌وجو پیدا نشد." : "هنوز فرمی برای این واحد ثبت نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        {filteredHistoryRecords.length > 0 && <div className="warehouse-stock-pagination">
          <span role="status">نمایش {formatNumber(Math.min(historyVisibleCount, filteredHistoryRecords.length))} از {formatNumber(filteredHistoryRecords.length)} ثبت مجاز</span>
          {historyVisibleCount < filteredHistoryRecords.length && <button className="secondary" type="button" onClick={() => setHistoryVisibleCount(count => count + historyPageSize)}>{formatNumber(historyPageSize)} ثبت بعدی</button>}
        </div>}
      </article>
      {savedId && (
        <div className="toast">
          <span>✓</span>
          <div>
            <b>
              {savedId.includes("اصلاحیه")
                ? "اصلاحیه در سابقه فرم ثبت شد"
                : formType==='injection'?'آمار تزریق ثبت شد؛ تأیید یزدان لازم نیست':"فرم به دستور تولید متصل و ذخیره شد"}
            </b>
            <small>{savedId}</small>
          </div>
        </div>
      )}
      {dialogNode}
    </section>
  );
}
