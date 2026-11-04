"use client";
import {authorizedPrint} from '../../lib/access-output-client.mjs';
import {TehranMonthlyCardex} from '../../sections/TehranMonthlyCardex';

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


export function ManagementReportsView({
  initialTab = "cleanroom",
  currentUser,
  displayClock: suppliedDisplayClock,
}: {
  records: ModuleRecord[];
  plans: ProductionPlanRecord[];
  workflowRecords: WorkflowRecord[];
  items: InventoryItem[];
  movements: InventoryMovement[];
  purchaseRequests: PurchaseRequest[];
  warehouses: Warehouse[];
  initialTab?: ManagementReportTab;
  currentUser?: FactoryUser;
  displayClock?: DisplayClock;
}) {
  const [localDisplayClock]=useState(()=>createDisplayClock());
  const displayClock=suppliedDisplayClock||localDisplayClock;
  const boot=typeof window==='undefined'?new URLSearchParams():new URLSearchParams(window.location.search);
  const [tab, setTab] = useState<ManagementReportTab>(()=>{const requested=boot.get("report")||initialTab;if(requested==="production"&&!canReadScopedKpis(currentUser))return "cleanroom";return requested==="flow"?canReadFlowReport(currentUser)?"flow":"cleanroom":["cleanroom","tehran","production","injection","quality","inventory","performance","labor","audit"].includes(requested)?requested as ManagementReportTab:"cleanroom";});
  const [fromDate, setFromDate] = useState(reportRangeError(boot.get('from'),boot.get('to'))?'':boot.get('from')||'');
  const [toDate, setToDate] = useState(reportRangeError(boot.get("from"),boot.get("to"))?"":boot.get("to")||"");
  const [draftFrom,setDraftFrom]=useState(fromDate),[draftTo,setDraftTo]=useState(toDate);
  const [product, setProduct] = useState(boot.get("product")||"");
  const [materialPart,setMaterialPart]=useState(boot.get("part")||"");
  const [person, setPerson] = useState(boot.get("person")||"");
  const [injectionRequests, setInjectionRequests] = useState<
    InjectionMaterialRequest[]
  >([]);
  const [inspections, setInspections] = useState<QcInspection[]>([]);
  const [ncrs, setNcrs] = useState<Nonconformity[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [records,setRecords]=useState<ModuleRecord[]>([]);
  const [plans,setPlans]=useState<ProductionPlanRecord[]>([]);
  const [workflowRecords,setWorkflowRecords]=useState<WorkflowRecord[]>([]);
  const [items,setItems]=useState<InventoryItem[]>([]);
  const [movements,setMovements]=useState<InventoryMovement[]>([]);
  const [purchaseRequests,setPurchaseRequests]=useState<PurchaseRequest[]>([]);
  const [warehouses,setWarehouses]=useState<Warehouse[]>([]);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState('');
  const [loadedKey,setLoadedKey]=useState('');
  const requestKey=tab==='audit'?`${tab}:${fromDate}:${toDate}`:tab;
  const pending=loading||(!loadError&&loadedKey!==requestKey);
  const [loadedAt,setLoadedAt]=useState(''),[reload,setReload]=useState(0);
  const [loadedInstant,setLoadedInstant]=useState<Date|null>(null);
  const [loadedClock,setLoadedClock]=useState<ClockReading|null>(null);

  const tabs: Array<{ id: ManagementReportTab; label: string; hint: string }> =
    [
      ...(canReadFlowReport(currentUser)?[{id:"flow" as ManagementReportTab,label:"تطبیق کل جریان",hint:"منبع، مراحل و مغایرت"}]:[]),
      {id:"cleanroom",label:"تولید کلین‌روم",hint:"تعداد واقعی هر محصول در بازه"},
      {id:"tehran",label:"کاردکس تهران",hint:"بسته‌بندی، وزن فرمولی و ضایعات"},
      ...(canReadScopedKpis(currentUser)?[{id:"production" as ManagementReportTab,label:"برنامه و تولید",hint:"هدف، تولید، مانده و تحقق"}]:[]),
      { id: "injection", label: "تزریق", hint: "دستگاه، قالب و مواد" },
      { id: "quality", label: "کیفیت و NCR", hint: "قبول، رد و عدم انطباق" },
      {
        id: "inventory",
        label: "انبار و خرید",
        hint: "گردش، کسری و درخواست باز",
      },
      {
        id: "performance",
        label: "عملکرد پرسنل",
        hint: "ساعت مفید و بازه استاندارد",
      },
      {
        id: "labor",
        label: "نفر-ساعت محصول",
        hint: "محصول و فعالیت، بدون نام افراد",
      },
      { id: "audit", label: "تاریخچه ممیزی", hint: "کاربر، زمان و تغییر" },
    ];
  useEffect(() => {
    if(tab==="flow"||tab==="tehran")return;
    if(tab==="production"||tab==="audit"){setLoading(false);setLoadError('');setLoadedKey(requestKey);return;}
    const controller=new AbortController();setLoading(true);setLoadError('');
    const reportPaths=new Set(reportSources(tab).map((source:{path:string})=>source.path));
    const reportFetch=observeDisplayFetch(fetch,displayClock,{origin:window.location.origin,allowPath:path=>reportPaths.has(path)});
    void loadReportData(deadlineFetch(reportFetch,20000,'دریافت گزارش بیش از حد طول کشید؛ دوباره تلاش کنید.'),tab,{signal:controller.signal}).then(raw=>{
      if(controller.signal.aborted)return;
      const data=raw as {records?:ModuleRecord[];plans?:ProductionPlanRecord[];workflowRecords?:WorkflowRecord[];items?:InventoryItem[];movements?:InventoryMovement[];purchaseRequests?:PurchaseRequest[];warehouses?:Warehouse[];injectionRequests?:InjectionMaterialRequest[];inspections?:QcInspection[];ncrs?:Nonconformity[];auditEvents?:AuditEvent[]};
      if(data.records)setRecords(data.records);if(data.plans)setPlans(data.plans);
      if(data.workflowRecords)setWorkflowRecords(data.workflowRecords);
      if(data.items)setItems(data.items);if(data.movements)setMovements(data.movements);
      if(data.purchaseRequests)setPurchaseRequests(data.purchaseRequests);if(data.warehouses)setWarehouses(data.warehouses);
      if(data.injectionRequests)setInjectionRequests(data.injectionRequests);
      if(data.inspections)setInspections(data.inspections);if(data.ncrs)setNcrs(data.ncrs);if(data.auditEvents)setAuditEvents(data.auditEvents);
      setLoadedKey(requestKey);
      const receivedAtDevice = new Date();
      setLoadedAt(receivedAtDevice.toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}));
      const receivedClock=displayClock.read();
      setLoadedInstant(new Date(receivedClock.epochMs));
      setLoadedClock(receivedClock);
    }).catch(error=>{if(!controller.signal.aborted)setLoadError(readableError(error));})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[tab,reload,tab==='audit'?fromDate:'',tab==='audit'?toDate:'',displayClock]);
  const inRange = (value: string) => inReportRange(value,fromDate,toDate);
  const rangeError=reportRangeError(draftFrom,draftTo);
  const updateLocation=(nextTab:ManagementReportTab,from=fromDate,to=toDate,nextProduct=product,nextPerson=person,nextPart=materialPart)=>{
    const url=new URL(window.location.href);url.searchParams.set('view','reports');url.searchParams.set('report',nextTab);
    for(const [key,value] of Object.entries({from,to,part:nextTab==='injection'?nextPart:'',product:nextTab==='inventory'?'':nextProduct,person:nextTab==='performance'?nextPerson:''})){if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);}
    pushAppLocation(window.history.state,'',url.pathname+url.search);
  };
  const chooseTab=(value:ManagementReportTab)=>{setTab(value);updateLocation(value);};
  useEffect(()=>{const restore=()=>{const q=new URLSearchParams(location.search);const next=q.get('report') as ManagementReportTab;setTab(tabs.some(t=>t.id===next)?next:'cleanroom');if(!reportRangeError(q.get('from'),q.get('to'))){setFromDate(q.get('from')||'');setToDate(q.get('to')||'');setDraftFrom(q.get('from')||'');setDraftTo(q.get('to')||'');}setProduct(q.get('product')||'');setPerson(q.get('person')||'');setMaterialPart(q.get('part')||'');};window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[]);
  const products = Array.from(
    new Set(
      [
        ...plans.map((row) => row.productName),
        ...workflowRecords.map((row) => row.productName),
        ...records.map((row) => row.productName),
        ...inspections.map((row) => row.productName),
      ].filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b, "fa"));
  const people = Array.from(
    new Set(records.map((row) => row.operatorName).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, "fa"));
  const cleanroomReport=cleanroomProductionReport(workflowRecords,{from:fromDate,to:toDate,product});
  const filteredWorkflow = workflowRecords.filter(
    (row) =>
      row.result !== "cancelled" && inRange(row.workDate || row.createdAt) &&
      (!product || row.productName === product),
  );
  const filteredModules = records.filter(
    (row) =>
      inRange(row.workDate || row.createdAt) &&
      (row.activityType || "production") === "production" &&
      (!product || row.productName === product) &&
      (!person || row.operatorName === person),
  );
  const injectionRows = filteredWorkflow.filter(
    (row) => row.formType === "injection",
  );
  const materialRows = injectionRequests.filter((row) =>
    inRange(row.requestDate || row.createdAt) && (!materialPart || row.partName === materialPart),
  );
  const qualityRows = inspections.filter(
    (row) =>
      inRange(row.productionDate || row.inspectedAt) &&
      (!product || row.productName === product),
  );
  const qualityNcrs = ncrs.filter(
    (row) =>
      inRange(row.createdAt) && (!product || row.productName === product),
  );
  const lowStock = items.filter(
    (row) =>
      Number(row.minQty) > 0 && Number(row.currentQty) <= Number(row.minQty),
  );
  const openPurchases = purchaseRequests.filter(
    (row) => OPEN_PURCHASE_STATES.includes(row.status),
  );
  const laborRows = laborSummary(records.filter(row => inRange(row.workDate || row.createdAt)));
  const reportNumber=(value:unknown,signed=false)=>{const n=signed?signedChartNumber(value):chartNumber(value);return n===null?'نامشخص':formatNumber(n);};
  const reportValue=(value:unknown,signed=false)=>(signed?signedChartNumber(value):chartNumber(value))??'نامشخص';
  const reportTotal=(values:unknown[])=>{const known=values.map(chartNumber);return known.some(n=>n===null)?null:known.reduce<number>((sum,n)=>sum+(n??0),0);};
  const materialRemaining=(row:InjectionMaterialRequest)=>{const delivered=chartNumber(row.deliveredKg),consumed=chartNumber(row.consumedKg);return delivered===null||consumed===null?null:Math.max(0,delivered-consumed);};
  const performanceRows = filteredModules.map((row) => {
    const minutes=chartNumber(row.actualMinutes);
    const hours = minutes===null?null:minutes / 60;
    const output = chartNumber(row.healthyCount);
    const minimum = hours===null||!row.performanceMinPerHour?null:hours * Number(row.performanceMinPerHour);
    const maximum = hours===null||!row.performanceMaxPerHour?null:hours * Number(row.performanceMaxPerHour);
    const result =
      output===null||minimum===null||maximum===null
        ? "بدون استاندارد"
        : output < minimum
          ? "کمتر از حداقل"
          : output > maximum
            ? "بالاتر از حداکثر"
            : "داخل بازه";
    return { row, hours, output, minimum, maximum, result };
  });
  const exportRows = async () => {
    const XLSX = await loadXlsx();
    if(tab==='cleanroom'){
      const book=XLSX.utils.book_new();
      for(const sheet of cleanroomReportSheets(cleanroomReport,{from:fromDate,to:toDate,product})){
        const worksheet=XLSX.utils.aoa_to_sheet(sheet.rows);
        for(const key of Object.keys(worksheet))if(!key.startsWith('!')&&worksheet[key].t==='n')worksheet[key].z='#,##0';
        XLSX.utils.book_append_sheet(book,worksheet,sheet.name);
      }
      await writeRtlWorkbook(book,`BPA-cleanroom-${toJalaliString(new Date()).replaceAll('/','-')}.xlsx`);
      return;
    }
    const rows: (string | number)[][] =
      tab === "injection"
          ? [
              [
                "تاریخ",
                "دستگاه",
                "قالب",
                "قطعه",
                "ماده",
                "Lot",
                "سالم",
                "ضایعات",
              ],
              ...injectionRows.map((row) => [
                row.workDate,
                row.machineCode,
                row.moldCode,
                row.moduleName || row.productName,
                row.materialName,
                row.materialLot,
                reportValue(row.acceptedCount),
                reportValue(row.scrapCount),
              ]),
            ]
          : tab === "quality"
            ? [
                [
                  "شماره",
                  "تاریخ",
                  "محصول",
                  "مرحله",
                  "Lot",
                  "نمونه",
                  "قبول",
                  "رد",
                  "نتیجه",
                ],
                ...qualityRows.map((row) => [
                  row.inspectionNo,
                  row.productionDate,
                  row.productName,
                  reportLabel(row.stage),
                  row.lotNumber,
                  reportValue(row.sampleSize),
                  reportValue(row.acceptedQty),
                  reportValue(row.rejectedQty),
                  row.result,
                ]),
              ]
            : tab === "inventory"
              ? [
                  [
                    "انبار",
                    "کالا",
                    "Lot",
                    "موجودی",
                    "حداقل",
                    "سفارش پیشنهادی",
                    "واحد",
                  ],
                  ...lowStock.map((row) => [
                    warehouses.find(
                      (warehouse) => warehouse.id === row.warehouseId,
                    )?.name || row.warehouseId,
                    row.itemName,
                    row.lotNumber,
                    reportValue(row.currentQty,true),
                    reportValue(row.minQty),
                    reportValue(row.reorderQty),
                    row.unit,
                  ]),
                ]
              : tab === "labor"
                ? [
                    ["محصول / فعالیت", "دسته", "نفر یکتا", "نفر-ساعت", "تعداد ثبت"],
                    ...laborRows.map((row) => [row.name, row.kind, row.uniquePeople, row.hours??"نامشخص", row.records]),
                  ]
                : tab === "performance"
                ? [
                    [
                      "تاریخ",
                      "پرسنل",
                      "محصول",
                      "ماژول",
                      "ساعت مفید",
                      "خروجی",
                      "حداقل",
                      "حداکثر",
                      "نتیجه",
                      "تأیید",
                    ],
                    ...performanceRows.map(
                      ({ row, hours, output, minimum, maximum, result }) => [
                        row.workDate,
                        row.operatorName,
                        row.productName,
                        row.moduleName,
                        hours??"نامشخص",
                        output??"نامشخص",
                        minimum??"نامشخص",
                        maximum??"نامشخص",
                        result,
                        row.performanceState,
                      ],
                    ),
                  ]
                : [
                    ["تاریخ و ساعت", "بخش", "عملیات", "شرح", "کاربر", "شناسه"],
                    ...auditEvents
                      .filter((event) => inRange(event.createdAt))
                      .map((event) => [
                        reportTimestamp(event.createdAt),
                        reportLabel(event.area),
                        reportLabel(event.action),
                        event.summary,
                        event.createdByName,
                        event.entityId,
                      ]),
                  ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(rows),
      "گزارش",
    );
    if(tab==='injection')XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
      ['شماره درخواست','تاریخ','دستگاه','قالب','قطعه','مواد','Lot','درخواست (کیلوگرم)','تحویل (کیلوگرم)','مصرف (کیلوگرم)','مانده (کیلوگرم)'],
      ...materialRows.map(r=>[r.requestNo,r.requestDate,r.machineCode,r.moldCode,r.partName,r.materialName,r.materialLot,reportValue(r.requestedKg),reportValue(r.deliveredKg),reportValue(r.consumedKg),materialRemaining(r)??"نامشخص"])
    ]),'درخواست مواد');
    if(tab==='inventory'){
      XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['شماره','شرح','وضعیت','تاریخ درخواست'],...openPurchases.map(r=>[r.requestNo,r.subject,reportLabel(r.status),reportTimestamp(r.createdAt)])]),'خرید باز لحظه‌ای');
      XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['تاریخ','انبار','کالا','Lot','نوع','مقدار','واحد'],...movements.filter(r=>inRange(r.movementDate||r.createdAt)).map(r=>[r.movementDate,r.warehouseId,r.itemName,r.lotNumber,r.movementType,r.quantity,r.unit])]),'گردش بازه');
    }
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['دامنه','مقدار'],['گزارش',tabs.find(t=>t.id===tab)?.label||tab],['از تاریخ',fromDate||'همه'],['تا تاریخ',toDate||'همه'],['محصول',tab==='inventory'?'شاخص‌های لحظه‌ای انبار':product||'همه'],['قطعهٔ مواد (مستقل از محصول)',tab==='injection'?materialPart||'همه':'—'],['زمان دریافت',formatReportInstant(loadedInstant)]]),'دامنه گزارش');
    await writeRtlWorkbook(
      workbook,
      `BPA-${tab}-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };
  const card = (label: string, value: number | string | null, hint: string) => (
    <article className="panel">
      <span>{label}</span>
      <strong>{typeof value === "number" ? reportNumber(value) : value??"نامشخص"}</strong>
      <small>{hint}</small>
    </article>
  );
  return (
    <section className="management-reports" data-report={tab}>
      {boot.get("report")==="production"&&!canReadScopedKpis(currentUser)&&<p className="notice">برنامه ماهانه برای این حساب فعال نیست؛ گزارش مستقل کلین‌روم نمایش داده می‌شود.</p>}
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">گزارش‌های مدیریتی · داده زنده سامانه</p>
          <h1>گزارش‌های مدیریتی BPA</h1>
          <p className="muted">
            هر گزارش صفحه و خروجی مستقل دارد؛ اعداد فقط از ثبت‌های واقعی تولید،
            تزریق، QC، انبار و پرسنل محاسبه می‌شوند.
          </p>
        </div>
        {tab!=="flow"&&tab!=="tehran"&&tab!=="production"&&tab!=="audit"&&<div className="row-actions no-print">
          <button className="secondary" type="button" disabled={pending||!!loadError||!!rangeError} onClick={exportRows}>
            اکسل کل بازه
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => void authorizedPrint()}
          >
            چاپ / ذخیره PDF
          </button>
        </div>}
      </div>
      <label className="report-mobile-choice no-print" htmlFor="report-mobile-choice">نوع گزارش<select id="report-mobile-choice" value={tab} onChange={e=>chooseTab(e.target.value as ManagementReportTab)}>{tabs.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <div className="report-workspace-tabs no-print" role="tablist">
        {tabs.map((item, index) => (
          <button
            type="button"
            role="tab"
            id={`report-tab-${item.id}`}
            aria-controls={`report-panel-${item.id}`}
            tabIndex={tab===item.id?0:-1}
            aria-selected={tab === item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => chooseTab(item.id)}
            onKeyDown={event=>{const delta=event.key==='ArrowLeft'?1:event.key==='ArrowRight'?-1:0;if(delta||event.key==='Home'||event.key==='End'){event.preventDefault();const index=event.key==='Home'?0:event.key==='End'?tabs.length-1:(tabs.findIndex(t=>t.id===tab)+delta+tabs.length)%tabs.length;chooseTab(tabs[index].id);requestAnimationFrame(()=>document.getElementById(`report-tab-${tabs[index].id}`)?.focus());}}}
            key={item.id}
          >
            <b>{reportNumber(index + 1)}</b>
            <span>{item.label}</span>
            <small>{item.hint}</small>
          </button>
        ))}
      </div>
      {tab==="tehran"?<TehranMonthlyCardex user={currentUser}/>:tab==="flow"?<FlowReconciliationReport user={currentUser} DatePicker={JalaliDatePicker}/>:<>
      {tab!=="production"&&<>{tab!=="audit"&&<p className="report-updated" role="status">{pending?"در حال دریافت اطلاعات گزارش…":loadError?"دریافت ناموفق؛ اعداد نمایش داده نمی‌شوند.":<span style={{minWidth:0}}>آخرین دریافت موفق: <bdi dir="ltr" style={{whiteSpace:'nowrap'}}>{formatReportInstant(loadedInstant)}</bdi> {loadedClock&&<small style={{display:'block'}} data-clock-status={loadedClock.status} data-clock-source={loadedClock.source} data-clock-sampled-at={loadedClock.sampledAtUtc||undefined} data-clock-age-ms={loadedClock.sampleAgeMs??undefined} data-clock-uncertainty-ms={loadedClock.uncertaintyMs??undefined}>{loadedClock.status==='fresh'?'پایان دریافت گزارش':`${displayClockLabel(loadedClock)}؛ پایان دریافت گزارش`}</small>}</span>} <button type="button" className="secondary no-print" disabled={pending} onClick={()=>setReload(n=>n+1)}>تازه‌سازی گزارش</button></p>}
      <div className={`report-filter-panel ${filtersOpen?"is-open":""}`}
        aria-label="فیلتر گزارش"
      >
        <button type="button" className="report-filter-toggle secondary no-print" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(open=>!open)}>فیلترهای گزارش</button>
        <div className="panel report-global-filters no-print">
          <JalaliDatePicker
            label={tab==='cleanroom'?'شروع بازه':'از تاریخ'}
            name="reportFrom"
            value={draftFrom}
            onChange={setDraftFrom}
          />
          <JalaliDatePicker
            label={tab==='cleanroom'?'پایان بازه':'تا تاریخ'}
            name="reportTo"
            value={draftTo}
            onChange={setDraftTo}
          />
          {tab !== "audit" && tab !== "labor" && tab !== "inventory" && (
            <label>
              محصول
              <select
                name="reportProduct" id="report-product" value={product}
                onChange={(event) => {setProduct(event.target.value);updateLocation(tab,fromDate,toDate,event.target.value);}}
              >
                <option value="">همه محصولات</option>
                {(tab==='cleanroom'?Array.from(new Set(workflowRecords.filter(row=>row.formType==='production'&&row.result!=='cancelled').map(row=>row.productName).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'fa')):products).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          {tab === "performance" && (
            <label>
              پرسنل
              <select
                name="reportPerson" id="report-person" value={person}
                onChange={(event) => {setPerson(event.target.value);updateLocation(tab,fromDate,toDate,product,event.target.value);}}
              >
                <option value="">همه پرسنل</option>
                {people.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      {tab==='injection'&&<label>قطعهٔ درخواست مواد (مستقل از محصول آمار)<select name="reportMaterialPart" value={materialPart} onChange={e=>{setMaterialPart(e.target.value);updateLocation(tab,fromDate,toDate,product,person,e.target.value);}}><option value="">همه قطعات</option>{Array.from(new Set(injectionRequests.map(r=>r.partName).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'fa')).map(name=><option key={name}>{name}</option>)}</select></label>}
      <p className="report-scope">{reportFilterSummary(fromDate,toDate,tab==='inventory'?'':product,tab)}{tab==='injection'?' · محصول فقط آمار تولید را محدود می‌کند؛ مواد با فیلتر مستقل قطعه و همین بازه نمایش داده می‌شوند.':''}{tab==='inventory'?' · تاریخ فقط برای گردش است؛ موجودی و خرید باز، وضعیت لحظه‌ای‌اند.':''}</p>
      <div className="row-actions no-print"><button type="button" disabled={!!rangeError} onClick={()=>{setFromDate(draftFrom);setToDate(draftTo);updateLocation(tab,draftFrom,draftTo);}}>اعمال بازه</button><button type="button" className="secondary" onClick={()=>{setFromDate('');setToDate('');setDraftFrom('');setDraftTo('');setProduct('');setPerson('');setMaterialPart('');updateLocation(tab,'','','','','');}}>پاک‌کردن فیلترها</button><button type="button" className="secondary" onClick={()=>{const today=toJalaliString(new Date());setFromDate(today);setToDate(today);setDraftFrom(today);setDraftTo(today);updateLocation(tab,today,today);}}>امروز</button><button type="button" className="secondary" onClick={()=>{const today=toJalaliString(new Date());setFromDate(today.slice(0,7)+'/01');setToDate(today);setDraftFrom(today.slice(0,7)+'/01');setDraftTo(today);updateLocation(tab,today.slice(0,7)+'/01',today);}}>این ماه</button></div>
      {rangeError&&<p className="form-error" role="alert">{rangeError}</p>}
      </div></>}
      {loadError&&<p className="form-error" role="alert">{loadError}</p>}
      {pending&&<div className="panel report-loading" role="status">در حال دریافت تمام داده‌های گزارش؛ لطفاً صبر کنید…</div>}
      {!pending&&!loadError&&<div role="tabpanel" id={`report-panel-${tab}`} aria-labelledby={`report-tab-${tab}`} tabIndex={0}>
      {tab==='cleanroom'&&<>
        <div className="report-kpis">
          {card('تولید کلین‌روم',cleanroomReport.quantity,'تعداد محصول در بازه انتخاب‌شده')}
          {card('محصول تولیدشده',cleanroomReport.groups.length,'تعداد انواع محصول')}
          {card('تعداد روزهای بسته‌بندی',cleanroomReport.packagingDays,'روزهای متفاوت در بازه؛ چند ثبت در یک روز، یک روز')}
        </div>
        <p className="report-scope">مبنای گزارش، تاریخ تولید و تعداد اعلام‌شده در ثبت روزانه محصول است؛ تأیید QC و ورود انبار وضعیت جداگانه دارند. آمار مراحل ماژول در این جمع تکرار نمی‌شود. برنامه و تولید، گروه برنامه‌های یک ماه و خروج تجمعی متصل به همان برنامه‌ها را نشان می‌دهد؛ یکسان نبودن این دو دامنه الزاماً مغایرت نیست. {canReadScopedKpis(currentUser)&&<a href="?view=reports&report=production">مقایسه با گزارش برنامه و تولید</a>}</p>
        <article className="panel table-panel"><div className="panel-head"><h2>جمع تولید هر محصول</h2></div>
          <div className="responsive-table"><ReportTable label="جمع تولید هر محصول" chart={{title:"تولید محصولات در بازه",series:["تولید"],rows:Object.fromEntries(cleanroomReport.groups.map(row=>[row.productName,{label:row.productName,unit:"عدد",values:[row.quantity]}]))}}><thead><tr><th>محصول</th><th>تعداد تولید</th><th>تعداد روزهای بسته‌بندی</th></tr></thead><tbody>
            {cleanroomReport.groups.map(row=><tr key={row.productName} data-chart-key={row.productName}><td><b>{row.productName}</b></td><td><strong>{row.quantity===null?"نامشخص":reportNumber(row.quantity)}</strong></td><td>{reportNumber(row.packagingDays)}</td></tr>)}
          </tbody></ReportTable></div>
        </article>
        <article className="panel table-panel"><div className="panel-head"><h2>ریز ثبت‌های تولید کلین‌روم</h2><p>مرتب‌شده از جدیدترین تاریخ تولید؛ همه ردیف‌های بازه در اکسل می‌آیند.</p></div>
          <div className="responsive-table"><ReportTable label="ریز ثبت‌های تولید کلین‌روم"><thead><tr><th>تاریخ تولید</th><th>محصول</th><th>تعداد تولید</th><th>شماره لات</th><th>دستور تولید</th></tr></thead><tbody>
            {cleanroomReport.records.map((row:WorkflowRecord)=><tr key={row.id}><td>{displayDigits(normalizeJalaliDate(row.workDate))}</td><td>{row.productName||'نامشخص'}{Number(row.revision)>0&&<small className="table-subline">ویرایش‌شده ({reportNumber(Number(row.revision))})</small>}</td><td>{cleanroomProductionQuantity(row)===null?"نامشخص":reportNumber(cleanroomProductionQuantity(row)!)}</td><td><ReportSourceLink kind="lot" id={cleanroomProductionLot(row)}>{cleanroomProductionLot(row)||'—'}</ReportSourceLink></td><td><ReportSourceLink kind="order" id={row.productionOrderId}>{row.workOrderCode||'—'}</ReportSourceLink></td></tr>)}
          </tbody></ReportTable></div>
        </article>
      </>}
      {tab === "production" && <ProductionKpiScopePanel currentUser={currentUser} revision={reload}/>}
      {tab === "labor" && (
        <>
          <div className="report-kpis">
            {card("محصول / فعالیت", laborRows.length, "در بازه انتخابی")}
            {card("نفر-ساعت", laborRows.some(row=>row.hours===null)?null:Math.round(laborRows.reduce((sum, row) => sum + (row.hours??0), 0) * 10) / 10, "جمع زمان اپراتور اصلی و نفرات کمکی")}
            {card("تولید مستقیم", laborRows.filter((row) => row.kind === "تولید مستقیم").length, "محصول دارای ثبت")}
            {card("فعالیت جانبی", laborRows.filter((row) => row.kind === "کار جانبی").length, "نظافت، پلیسه‌گیری و تزریق")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head"><div><h2>نفر-ساعت به تفکیک محصول و فعالیت</h2><p>نفر یکتا تعداد افراد متفاوت در بازه است؛ نام هیچ فردی در این گزارش نمایش داده نمی‌شود. زمان اپراتور اصلی و نفرات کمکی با هم جمع می‌شود؛ تعداد تولید تکرار نمی‌شود. تزریق فقط نفر-ساعت دارد و خروجی و ضایعات آن از فرم تخصصی تزریق خوانده می‌شود.</p></div></div>
            <div className="responsive-table"><ReportTable label="نتایج گزارش" chart={{title:"نفر-ساعت محصول و فعالیت",series:["نفر-ساعت"],rows:Object.fromEntries(laborRows.map(row=>[`${row.kind}-${row.name}`,{label:row.name,unit:"نفر-ساعت",values:[row.hours]}]))}}><thead><tr><th>محصول / فعالیت</th><th>دسته</th><th>نفر یکتا</th><th>نفر-ساعت</th><th>تعداد ثبت</th></tr></thead><tbody>
              {laborRows.length ? laborRows.map((row) => <tr key={`${row.kind}-${row.name}`} data-chart-key={`${row.kind}-${row.name}`}><td><b>{row.name}</b></td><td>{row.kind}</td><td>{reportNumber(row.uniquePeople)}</td><td>{row.hours===null?"نامشخص":row.hours.toLocaleString("fa-IR")}</td><td>{reportNumber(row.records)}</td></tr>) : <tr><td colSpan={5} className="empty-cell">در بازه انتخابی هنوز ثبت ماژول یا فعالیتی وجود ندارد.</td></tr>}
            </tbody></ReportTable></div>
          </article>
        </>
      )}
      {tab === "injection" && (
        <>
          <div className="report-kpis">
            {card("رکورد تزریق", injectionRows.length, "در بازه انتخابی")}
            {card(
              "قطعه سالم",
              reportTotal(injectionRows.map(row=>row.acceptedCount)),
              "پس از ثبت تولید",
            )}
            {card(
              "ضایعات تزریق",
              reportTotal(injectionRows.map(row=>row.scrapCount)),
              "قطعه ثبت‌شده",
            )}
            {card("درخواست مواد", materialRows.length, "تحویل، مصرف و برگشت")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>دستگاه، قالب و خروجی تزریق</h2>
                <p>ردیف‌های روزانه تزریق به تفکیک دستگاه، قالب، ماده و Lot.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"تولید سالم و ضایعات تزریق",series:["سالم", "ضایعات"],rows:Object.fromEntries(injectionRows.map(row=>[row.id,{label:`${row.workDate} · ${row.moduleName||row.productName}`,unit:"عدد",values:[row.acceptedCount,row.scrapCount]}]))}}>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>دستگاه / قالب</th>
                    <th>قطعه</th>
                    <th>ماده / Lot</th>
                    <th>سالم</th>
                    <th>ضایعات</th>
                  </tr>
                </thead>
                <tbody>
                  {injectionRows.map((row) => (
                    <tr key={row.id} data-chart-key={row.id}>
                      <td>{displayDigits(normalizeJalaliDate(row.workDate))}</td>
                      <td>
                        <b>{row.machineCode || "—"}</b>
                        <small className="table-subline">
                          {row.moldCode || "—"}
                        </small>
                      </td>
                      <td>{row.moduleName || row.productName}</td>
                      <td>
                        {row.materialName || "—"}
                        <small className="table-subline">
                          Lot: <ReportSourceLink kind="lot" id={row.materialLot}>{row.materialLot || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td>{reportNumber(row.acceptedCount)}</td>
                      <td className="red-text">
                        {reportNumber(row.scrapCount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>تحویل، مصرف و برگشت مواد</h2>
                <p>مانده پیشنهادی = تحویل‌شده منهای مصرف‌شده.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش">
                <thead>
                  <tr>
                    <th>درخواست / تاریخ</th>
                    <th>دستگاه / قالب</th>
                    <th>ماده / Lot</th>
                    <th>درخواست</th>
                    <th>تحویل</th>
                    <th>مصرف</th>
                    <th>مانده</th>
                  </tr>
                </thead>
                <tbody>
                  {materialRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <b>{<bdi dir="ltr">{row.requestNo}</bdi>}</b>
                        <small className="table-subline">
                          {displayDigits(row.requestDate)}
                        </small>
                      </td>
                      <td>
                        {row.machineCode} / {row.moldCode}<small className="table-subline">{row.partName}</small>
                      </td>
                      <td>
                        {row.materialName}
                        <small className="table-subline">
                          <ReportSourceLink kind="lot" id={row.materialLot}>{row.materialLot || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td>{reportNumber(row.requestedKg)}</td>
                      <td>{reportNumber(row.deliveredKg)}</td>
                      <td>{reportNumber(row.consumedKg)}</td>
                      <td>
                        {reportNumber(
                          materialRemaining(row),
                        )}{" "}
                        kg
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === "quality" && (
        <>
          <div className="report-kpis">
            {card("بازرسی‌ها", qualityRows.length, "در بازه انتخابی")}
            {card(
              "قبول QC",
              qualityRows.filter((row) => row.result === "pass").length,
              "تعداد بازرسی",
            )}
            {card(
              "رد QC",
              qualityRows.filter((row) => row.result === "fail").length,
              "نیازمند تعیین تکلیف",
            )}
            {card(
              "NCR باز",
              qualityNcrs.filter(
                (row) => !["closed", "scrapped"].includes(row.status),
              ).length,
              "عدم انطباق فعال",
            )}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>نتایج کنترل کیفیت</h2>
                <p>محصول، مرحله، Lot، تعداد نمونه و نتیجه نهایی.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"قبول و رد نمونه‌های کنترل کیفیت",series:["قبول", "رد"],rows:Object.fromEntries(qualityRows.map(row=>[row.id,{label:`${row.productName} · ${row.inspectionNo}`,unit:"عدد",values:[row.acceptedQty,row.rejectedQty]}]))}}>
                <thead>
                  <tr>
                    <th>شماره / تاریخ</th>
                    <th>محصول / ماژول</th>
                    <th>مرحله / Lot</th>
                    <th>نمونه</th>
                    <th>قبول</th><th>رد</th>
                    <th>نتیجه</th>
                  </tr>
                </thead>
                <tbody>
                  {qualityRows.map((row) => (
                    <tr key={row.id} data-chart-key={row.id}>
                      <td>
                        <b>{row.inspectionNo}</b>
                        <small className="table-subline">
                          {displayDigits(row.productionDate)}
                        </small>
                      </td>
                      <td>
                        {row.productName}
                        <small className="table-subline">
                          {row.moduleName || "—"}
                        </small>
                      </td>
                      <td>
                        {reportLabel(row.stage)}
                        <small className="table-subline">
                          <ReportSourceLink kind="lot" id={row.lotNumber}>{row.lotNumber || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td>{reportNumber(row.sampleSize)}</td>
                      <td>{reportNumber(row.acceptedQty)}</td><td className="red-text">{reportNumber(row.rejectedQty)}</td>
                      <td>
                        <span
                          className={`status ${row.result === "pass" ? "done" : "pending"}`}
                        >
                          {row.result === "pass" ? "قبول" : "رد"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === "inventory" && (
        <>
          <div className="report-kpis">
            {card(
              "اقلام موجود",
              items.filter((row) => Number(row.currentQty) > 0).length,
              "وضعیت لحظه‌ای؛ به تفکیک انبار و Lot",
            )}
            {card("زیر نقطه سفارش", lowStock.length, "نیازمند اقدام انبار")}
            {card(
              "گردش در بازه انتخابی",
              movements.filter((row) =>
                inRange(row.movementDate || row.createdAt),
              ).length,
              "ورود، خروج و برگشت",
            )}
            {card("خرید باز", openPurchases.length, "وضعیت لحظه‌ای تا تحویل انبار")}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>کسری موجودی و پیشنهاد سفارش</h2>
                <p>فقط اقلامی که موجودی آن‌ها به حداقل تعریف‌شده رسیده است.</p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"موجودی و نقطه سفارش؛ وضعیت لحظه‌ای",series:["موجودی", "حداقل"],rows:Object.fromEntries(lowStock.map(row=>[row.id,{label:`${row.itemName} · ${row.lotNumber||""}`,unit:row.unit,values:[row.currentQty,row.minQty],signed:[true,false]}]))}}>
                <thead>
                  <tr>
                    <th>انبار</th>
                    <th>کالا / Lot</th>
                    <th>موجودی</th>
                    <th>حداقل</th>
                    <th>سفارش پیشنهادی</th>
                    <th>واحد</th>
                  </tr>
                </thead>
                <tbody>
                  {lowStock.map((row) => (
                    <tr key={row.id} data-chart-key={row.id}>
                      <td>
                        {warehouses.find(
                          (warehouse) => warehouse.id === row.warehouseId,
                        )?.name || "—"}
                      </td>
                      <td>
                        <b>{row.itemName}</b>
                        <small className="table-subline">
                          <ReportSourceLink kind="lot" id={row.lotNumber}>{row.lotNumber || "—"}</ReportSourceLink>
                        </small>
                      </td>
                      <td className="red-text">
                        {reportNumber(row.currentQty,true)}
                      </td>
                      <td>{reportNumber(row.minQty)}</td>
                      <td>{reportNumber(row.reorderQty)}</td>
                      <td>{row.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === "performance" && (
        <>
          <div className="report-kpis">
            {card("ثبت‌های عملکرد", performanceRows.length, "در بازه انتخابی")}
            {card(
              "داخل بازه",
              performanceRows.filter((row) => row.result === "داخل بازه")
                .length,
              "حداقل تا حداکثر",
            )}
            {card(
              "کمتر از حداقل",
              performanceRows.filter((row) => row.result === "کمتر از حداقل")
                .length,
              "برای بررسی کسری",
            )}
            {card(
              "بالاتر از حداکثر",
              performanceRows.filter((row) => row.result === "بالاتر از حداکثر")
                .length,
              "برای بررسی پاداش",
            )}
          </div>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h2>عملکرد ساعتی اپراتورها</h2>
                <p>
                  ضایعات در محاسبه وارد نمی‌شود؛ نتیجه نهایی پس از تأیید سرپرست
                  معتبر است.
                </p>
              </div>
            </div>
            <div className="responsive-table">
              <ReportTable label="نتایج گزارش" chart={{title:"خروجی و بازه استاندارد عملکرد",series:["خروجی", "حداقل", "حداکثر"],rows:Object.fromEntries(performanceRows.map(row=>[row.row.id,{label:`${row.row.operatorName} · ${row.row.productName} · ${row.row.workDate}`,unit:"عدد",values:[row.row.healthyCount,row.row.performanceMinPerHour?row.minimum:null,row.row.performanceMaxPerHour?row.maximum:null]}]))}}>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>پرسنل / محصول</th>
                    <th>ماژول</th>
                    <th>ساعت مفید</th>
                    <th>خروجی</th>
                    <th>بازهٔ استاندارد</th>
                    <th>نتیجه</th>
                    <th>تأیید</th>
                  </tr>
                </thead>
                <tbody>
                  {performanceRows.map(
                    ({ row, hours, output, minimum, maximum, result }) => (
                      <tr key={row.id} data-chart-key={row.id}>
                        <td>{displayDigits(row.workDate)}</td>
                        <td>
                          <b>{row.operatorName}</b>
                          <small className="table-subline">
                            {row.productName}
                          </small>
                        </td>
                        <td>{row.moduleName}</td>
                        <td>
                          {hours===null?"نامشخص":hours.toLocaleString("fa-IR", {
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td>{reportNumber(output)}</td>
                        <td>
                          {reportNumber(minimum===null?null:Math.round(minimum))} تا{" "}
                          {reportNumber(maximum===null?null:Math.round(maximum))}
                        </td>
                        <td
                          className={
                            result === "داخل بازه" ||
                            result === "بالاتر از حداکثر"
                              ? "green-text"
                              : "red-text"
                          }
                        >
                          {result}
                        </td>
                        <td>
                          {row.performanceState === "approved"
                            ? "تأییدشده"
                            : row.performanceState === "returned"
                              ? "برگشتی"
                              : "در انتظار"}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </ReportTable>
            </div>
          </article>
        </>
      )}
      {tab === 'audit' && <AuditReport from={fromDate} to={toDate} displayClock={displayClock}/>}
      {tab==='production'&&<LazyDetails className="report-progress-details" summary={<summary>جزئیات تأمین و پیشرفت دستورهای اجرایی</summary>}><ProductionProgressReport product={product} from={fromDate} to={toDate}/></LazyDetails>}
      </div>}
      </>}
    </section>
  );
}
