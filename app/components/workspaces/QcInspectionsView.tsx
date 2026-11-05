"use client";
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {NumericInput} from '../NumericInput';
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


export function QcInspectionsView({
  workspaceMode,
  catalogLoading = false,
  catalogError = "",
  onRetryCatalog,
  products,
  revisions,
  bomLines,
  onChanged,
}: {
  workspaceMode?: 'release' | 'definitions';
  catalogLoading?: boolean;
  catalogError?: string;
  onRetryCatalog?: () => Promise<void>;
  products: CatalogProduct[];
  revisions: BomRevision[];
  bomLines: BomLine[];
  onChanged: () => Promise<void>;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const inspectionDraft=useDraftActions('qc-inspection');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [templates, setTemplates] = useState<QcTemplate[]>([]);
  const [releases, setReleases] = useState<QualityRelease[]>([]);
  const [inspections, setInspections] = useState<QcInspection[]>([]);
  const [incomingItems, setIncomingItems] = useState<string[]>([]);
  const [moduleSources, setModuleSources] = useState<Array<{ id: string; productId: string; productName: string; moduleName: string; workDate: string; operatorName: string; totalCount: number; healthyCount: number; repairedCount: number; repairPendingCount: number }>>([]);
  const [sourceModuleRecordId, setSourceModuleRecordId] = useDraftState('qc-inspection', "sourceModuleRecordId", "");
  const [visits, setVisits] = useDraftState('qc-inspection', "visits", [{ id: "first", inspectionDate: toJalaliString(new Date()), inspectionTime: "", sampleSize: 0 }]);
  const [personnel, setPersonnel] = useState<ProductionPersonnel[]>([]);
  const [sourceOperatorPersonnelId, setSourceOperatorPersonnelId] = useDraftState('qc-inspection', "sourceOperatorPersonnelId", "");
  const [sourceOperatorSearch, setSourceOperatorSearch] = useState("");
  const [incomingProductName, setIncomingProductName] = useDraftState('qc-inspection', "incomingProductName", "");
  const [traceLot, setTraceLot] = useDraftState('qc-inspection', "traceLot", "");
  const [permissions, setPermissions] = useState({
    canInspect: false,
    canManage: false,
    canApprove: false,
    requestScope: "",
  });
  const [mode, setMode] = useDraftState<"release" | "incoming" | "independent">('qc-inspection', "mode",
    workspaceMode === 'release' ? 'release' : 'independent',
  );
  const [independentStage, setIndependentStage] = useDraftState<
    "injection" | "in_process" | "final"
  >('qc-inspection', "independentStage", "in_process");
  const [qcProductId, setQcProductId] = useDraftState('qc-inspection', "qcProductId", "");
  const [qcModule, setQcModule] = useDraftState('qc-inspection', "qcModule", "");
  const [qcPart, setQcPart] = useDraftState('qc-inspection', "qcPart", "");
  const [releaseId, setReleaseId] = useDraftState('qc-inspection', "releaseId", "");
  const [templateId, setTemplateId] = useDraftState('qc-inspection', "templateId", "");
  const [templateQuery, setTemplateQuery] = useState("");
  const [templatePage,setTemplatePage] = useState(1);
  const templateLibrary = useRef<HTMLDivElement>(null);
  const [sourceOperationsOnly, setSourceOperationsOnly] = useState(false);
  const [results, setResults] = useDraftState<
    Record<string, { resultValue: string; status: string; notes: string }>
  >('qc-inspection', "results", {});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
    const response = await fetch("/api/qc-inspections", { cache: "no-store" });
    const data = (await response.json()) as {
      templates?: QcTemplate[];
      releases?: QualityRelease[];
      inspections?: QcInspection[];
      incomingItems?: string[];
      moduleSources?: typeof moduleSources;
      personnel?: ProductionPersonnel[];
      permissions?: { canInspect: boolean; canManage: boolean; canApprove: boolean; requestScope: string };
      error?: string;
    };
    if (!response.ok) {
      throw new Error(data.error || "دریافت کنترل‌های کیفیت انجام نشد.");
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    setIncomingItems(data.incomingItems || []);
    setModuleSources(data.moduleSources || []);
    setPersonnel(sortPersonnel(data.personnel || []));
    setPermissions(data.permissions || { canInspect: false, canManage: false, canApprove: false, requestScope: "" });
    } catch (error) {
      setLoadError(readableError(error,"دریافت اطلاعات QC انجام نشد."));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const selectedModuleSource = moduleSources.find(row => row.id === sourceModuleRecordId);
  const selectedRelease = releases.find((release) => release.id === releaseId);
  const visibleSourceOperators = personnel.filter((person) => {
    const query = sourceOperatorSearch.trim().toLocaleLowerCase("fa");
    if (!query) return true;
    return `${person.fullName} ${person.personnelNo} ${person.department} ${person.jobTitle}`
      .toLocaleLowerCase("fa")
      .includes(query);
  });
  const qcProduct = products.find((product) => product.id === qcProductId);
  const qcRevision = revisions
    .filter((revision) => revision.productId === qcProductId)
    .sort(
      (a, b) =>
        (a.status === "active" ? -1 : 0) - (b.status === "active" ? -1 : 0) ||
        b.revisionNo - a.revisionNo,
    )[0];
  const qcProductLines = bomLines.filter(
    (line) => line.bomRevisionId === qcRevision?.id,
  );
  const qcModules = [...new Set([
    ...buildModuleContext(modulesForProduct(qcProduct?.name || ""), qcProductLines).map(row => row.label),
    ...qcProductionChoices(qcProduct ? [qcProduct] : [], [], qcProductionSources).map((row: {moduleName:string}) => row.moduleName),
  ])];
  const qcParts = (() => {
    const fromBom = qcProductLines
      .filter(
        (line) => !qcModule || matchesBomModule(line.section || "", qcModule),
      )
      .map((line) => ({
        id: line.id,
        name: line.itemName,
        code: line.itemCode,
      }));
    const sourceParts = partsForModule(qcModule, qcProduct?.name || "").filter(
      (name) => name !== "سایر",
    );
    return fromBom.length ? fromBom : sourceParts.length
      ? sourceParts.map((name) => ({ id: `source-${name}`, name, code: "" }))
      : fromBom;
  })();
  const releaseStage =
    selectedRelease?.sourceType === "injection"
      ? "injection"
      : (selectedRelease?.sourceType === "packaging" || selectedRelease?.sourceType === "packaging_stapler" || selectedRelease?.sourceType === "module_stapler_packaging")
        ? "final"
        : "in_process";
  const eligibleTemplates = templates
    .filter((template) => {
      if (!template.isActive || !isOperationalQcTemplate(template)) return false;
      if (mode === "incoming")
        return (
          template.stage === "incoming" &&
          (template.productPattern === "*" ||
            incomingProductName.includes(template.productPattern))
        );
      if (mode === "independent")
        return (
          template.stage === independentStage &&
          (independentStage !== "in_process" ||
            (template.productId === qcProduct?.id &&
              template.productFamily === qcProduct?.family)) &&
          (template.productPattern === "*" ||
            (qcProduct?.name || "").includes(template.productPattern)) &&
          (!template.modulePattern ||
            template.modulePattern === "*" ||
            `${qcModule} ${qcPart}`.includes(template.modulePattern))
        );
      if (!selectedRelease || template.stage !== releaseStage) return false;
      return (
        (!template.sourceType ||
          (selectedRelease.sourceType === "module_stapler_packaging" ? "packaging" : selectedRelease.sourceType).startsWith(template.sourceType)) &&
        (template.productPattern === "*" ||
          selectedRelease.itemName.includes(template.productPattern)) &&
        (!template.modulePattern ||
          template.modulePattern === "*" ||
          (selectedRelease.moduleName || "").includes(template.modulePattern))
      );
    })
    .sort((a, b) => {
      const moduleSpecificity =
        Number(b.modulePattern !== "*") - Number(a.modulePattern !== "*");
      if (moduleSpecificity) return moduleSpecificity;
      return b.productPattern.length - a.productPattern.length;
    });
  const selectedTemplate = eligibleTemplates.find(
    (template) => template.id === templateId,
  );
  const qcSelectionReady = mode === "release"
    ? Boolean(selectedRelease)
    : mode === "incoming"
      ? Boolean(incomingProductName)
      : Boolean(qcProductId) && (independentStage !== "in_process" || Boolean(qcModule));
  const restoredInspectionContext=useRef(inspectionDraft.hasDraft?JSON.stringify([qcProductId,qcModule,independentStage,mode]):null);
  useEffect(()=>{if(!inspectionDraft.hydrating)restoredInspectionContext.current=inspectionDraft.hasDraft?JSON.stringify([qcProductId,qcModule,independentStage,mode]):null;},[inspectionDraft.hydrating]);
  useEffect(() => {
    if(inspectionDraft.hydrating)return;
    if(restoredInspectionContext.current===JSON.stringify([qcProductId,qcModule,independentStage,mode]))return;
    restoredInspectionContext.current=null;
    setSourceModuleRecordId("");
    setVisits([{ id: crypto.randomUUID(), inspectionDate: toJalaliString(new Date()), inspectionTime: "", sampleSize: 0 }]);
    setSourceOperatorPersonnelId("");
    setSourceOperatorSearch("");
    setReleaseId("");
  }, [qcProductId, qcModule, independentStage, mode,inspectionDraft.hydrating]);
  useEffect(() => {
    if(loading||inspectionDraft.hydrating)return;
    if(templateId&&inspectionDraft.hasDraft&&restoredInspectionContext.current===JSON.stringify([qcProductId,qcModule,independentStage,mode]))return;
    const next = eligibleTemplates.some(
      (template) => template.id === templateId,
    )
      ? templateId
      : eligibleTemplates[0]?.id || "";
    if (next !== templateId) {
      setTemplateId(next);
      setResults({});
    }
  }, [eligibleTemplates, templateId,loading,inspectionDraft.hydrating]);

  const setResult = (
    id: string,
    patch: Partial<{ resultValue: string; status: string; notes: string }>,
  ) =>
    setResults((current) => ({
      ...current,
      [id]: {
        ...(current[id] || { resultValue: "", status: "", notes: "" }),
        ...patch,
      },
    }));
  const submitInspection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      action:
        mode === "release"
          ? "inspect-release"
          : mode === "incoming"
            ? "inspect-incoming"
            : "inspect-independent",
      sourceReleaseId: releaseId,
      templateId,
      productId: mode === "independent" ? qcProductId : "",
      sourceModuleRecordId: mode === "independent" && independentStage === "in_process" ? sourceModuleRecordId : "",
      stage: independentStage,
      productName:
        mode === "incoming"
          ? incomingProductName
          : mode === "independent"
            ? qcProduct?.name
            : form.get("productName"),
      moduleName: mode === "independent" ? qcModule : form.get("moduleName"),
      partName:
        mode === "incoming"
          ? incomingProductName
          : mode === "independent"
            ? qcPart
            : "",
      traceReference: form.get("traceReference"),
      lotNumber: form.get("lotNumber"),
      supplierName: form.get("supplierName"),
      sourceMachine: form.get("sourceMachine"),
      sourceMaterial: form.get("sourceMaterial"),
      sourceOperatorPersonnelId,
      stopFormNo: form.get("stopFormNo"),
      productionDate: form.get("productionDate"),
      batchCounter: form.get("batchCounter"),
      visits,
      inspectionTime: visits[0]?.inspectionTime,
      receivedQty: form.get("receivedQty"),
      sampleSize: visits.reduce((sum, row) => sum + row.sampleSize, 0),
      rejectedQty: form.get("rejectedQty"),
      notes: form.get("notes"),
      finalizeRelease: form.get("finalizeRelease") === "on",
      results: (selectedTemplate?.items || []).map((item) => ({
        templateItemId: item.id,
        ...(results[item.id] || {}),
      })),
    };
    try {
      const response = await fetch("/api/qc-inspections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as {
        error?: string;
        templates?: QcTemplate[];
        releases?: QualityRelease[];
        inspections?: QcInspection[];
      };
      if (!response.ok)
        throw new Error(data.error || "ثبت کنترل کیفیت انجام نشد.");
      markFormCommitted(formElement);
      setTemplates(data.templates || []);
      setReleases(data.releases || []);
      setInspections(data.inspections || []);
      setResults({});
      setReleaseId("");
      setSourceOperatorPersonnelId("");
      setSourceOperatorSearch("");
      if (mode === "incoming") setIncomingProductName("");
      setVisits([{ id: crypto.randomUUID(), inspectionDate: toJalaliString(new Date()), inspectionTime: "", sampleSize: 0 }]);
      setSourceModuleRecordId("");
      setMessage("نتیجه QC ثبت و وضعیت بچ به‌روزرسانی شد.");
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت کنترل کیفیت انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };

  const createTemplate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setError("");
    setSaving(true);
    try {
    const { response, data } = await definitionRequest({
        action: "create-template",
        productId: form.get("productId"),
        name: form.get("name"),
        stage: form.get("stage"),
        productPattern: form.get("productPattern"),
        modulePattern: form.get("modulePattern"),
        sourceType: form.get("sourceType"),
      }, permissions.requestScope);
    if (!response.ok) {
      setError(data.error || "قالب ساخته نشد.");
      return;
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    markFormCommitted(formElement);formElement.reset();
    setMessage("پیش‌نویس قالب QC ساخته شد؛ مشخصه‌ها و نگاشت دقیق محصول را تکمیل کنید. تأیید رسمی همچنان لازم است.");
    } catch (error) { setError(error instanceof Error ? error.message : "ارتباط برقرار نشد؛ وضعیت ثبت را با تازه‌سازی فهرست بررسی کنید."); }
    finally { setSaving(false); }
  };
  const addCriterion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setError("");
    setSaving(true);
    try {
    const { response, data } = await definitionRequest({
        action: "add-template-item",
        templateId: form.get("templateId"),
        category: form.get("category"),
        criterion: form.get("criterion"),
        specification: form.get("specification"),
        resultType: form.get("resultType"),
        minValue: form.get("minValue"),
        maxValue: form.get("maxValue"),
        unit: form.get("unit"),
        methodTool: form.get("methodTool"),
        checkFrequency: form.get("checkFrequency"),
      }, permissions.requestScope);
    if (!response.ok) {
      setError(data.error || "مشخصه اضافه نشد.");
      return;
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    markFormCommitted(formElement);formElement.reset();
    setMessage("مشخصه کنترلی به قالب اضافه شد.");
    } catch (error) { setError(error instanceof Error ? error.message : "ارتباط برقرار نشد؛ وضعیت ثبت را با تازه‌سازی فهرست بررسی کنید."); }
    finally { setSaving(false); }
  };
  const manageQc = async (
    payload: Record<string, unknown>,
    success: string,
    draft?:Record<string,string>|HTMLFormElement,
  ) => {
    setError("");
    setMessage("");
    setSaving(true);
    try {
    const { response, data } = await definitionRequest(payload, permissions.requestScope);
    if (!response.ok) {
      setError(data.error || "تغییر قالب QC انجام نشد.");
      return;
    }
    setTemplates(data.templates || []);
    setReleases(data.releases || []);
    setInspections(data.inspections || []);
    markFormCommitted(draft);setMessage(success);
    } catch (error) {
      setError(error instanceof Error ? error.message : "ارتباط برقرار نشد؛ فهرست قالب‌ها را تازه‌سازی کنید.");
    } finally { setSaving(false); }
  };
  const cloneTemplate = async (template: QcTemplate) => {
    const values = await openDialog({ draftId:`qc-template-clone:${template.id}`,title: "ساخت نسخه جدید قالب", description: "مشخصه‌ها در یک پیش‌نویس مستقل کپی می‌شوند. نسخه قبلی و سوابق آن محفوظ می‌مانند.", confirmLabel: "ساخت پیش‌نویس",
      fields: [{ name: "name", label: "نام و بازنگری نسخه جدید", value: `${template.name} — نسخه جدید`, required: true }] });
    if (values) await manageQc({ action: "clone-template", templateId: template.id, name: values.name }, "نسخه جدید به‌صورت پیش‌نویس ساخته شد؛ مشخصه‌ها و سند مرجع را بازبینی کنید.",values);
  };
  const approveTemplate = async (template: QcTemplate) => {
    const values = await openDialog({ draftId:`qc-template-approval:${template.id}`,title: "تأیید رسمی نسخه قالب", description: "فقط پس از تطبیق تمام مشخصه‌ها با سند مصوب تأیید کنید. بعد از تأیید، تغییرات به نسخه جدید نیاز دارد.", confirmLabel: "تأیید رسمی طبق سند",
      fields: [{ name: "sourceReference", label: "شماره سند، بازنگری و محل دسترسی به سند مصوب", value: template.sourceReference || "", required: true }] });
    if (values) await manageQc({ action: "approve-template", templateId: template.id, sourceReference: values.sourceReference }, "نسخه قالب طبق سند مرجع تأیید و قفل شد.",values);
  };
  const editTemplate = async (template: QcTemplate) => {
    const values = await openDialog({
      draftId:`qc-template-edit:${template.id}`,
      title: "ویرایش قالب کنترل کیفیت",
      description:
        "محدوده محصول و ماژول تعیین می‌کند این قالب در کدام فرم‌ها قابل انتخاب باشد.",
      confirmLabel: "ذخیره قالب",
      fields: [
        {
          name: "name",
          label: "نام قالب",
          value: template.name,
          required: true,
        },
        {
          name: "productPattern",
          label: "عبارت محصول",
          value: template.productPattern,
          required: true,
          hint: "برای همه محصولات از * استفاده کنید.",
        },
        {
          name: "modulePattern",
          label: "عبارت ماژول",
          value: template.modulePattern,
          required: true,
          hint: "برای همه ماژول‌ها از * استفاده کنید.",
        },
      ],
    });
    if (!values?.name.trim()) return;
    await manageQc(
      {
        action: "update-template",
        templateId: template.id,
        name: values.name.trim(),
        stage: template.stage,
        productPattern: values.productPattern,
        modulePattern: values.modulePattern,
        sourceType: template.sourceType,
      },
      "قالب QC ویرایش شد.",values,
    );
  };
  const toggleTemplate = async (template: QcTemplate) => {
    const active = !template.isActive;
    const confirmed = await openDialog({
      title: `${active ? "فعال‌کردن" : "غیرفعال‌کردن"} قالب QC`,
      description: `قالب «${template.name}» ${active ? "فعال می‌شود؛ استفاده عملیاتی همچنان به تأیید رسمی، نگاشت معتبر و مشخصه‌ها نیاز دارد" : "از انتخاب‌های جدید حذف می‌شود؛ سوابق کنترل قبلی باقی می‌ماند"}.`,
      confirmLabel: active ? "فعال شود" : "غیرفعال شود",
      tone: active ? "default" : "danger",
    });
    if (!confirmed) return;
    await manageQc(
      {
        action: "set-template-active",
        templateId: template.id,
        isActive: active,
      },
      `قالب ${active ? "فعال" : "غیرفعال"} شد.`,
    );
  };
  const deleteTemplate = async (template: QcTemplate) => {
    const confirmed = await openDialog({
      title: "حذف قالب QC",
      description: `قالب «${template.name}» و مشخصه‌های بدون سابقه آن حذف می‌شود. قالب دارای سابقه توسط سرور محافظت می‌شود.`,
      confirmLabel: "حذف قالب",
      tone: "danger",
    });
    if (!confirmed) return;
    await manageQc(
      { action: "delete-template", templateId: template.id },
      "قالب بدون سابقه حذف شد.",
    );
  };
  const editCriterion = async (item: QcTemplateItem) => {
    const values = await openDialog({
      draftId:`qc-criterion-edit:${item.id}`,
      title: "ویرایش مشخصه QC",
      description:
        "متن استاندارد پذیرش و روش کنترل را واضح و قابل ممیزی ثبت کنید.",
      confirmLabel: "ذخیره مشخصه",
      fields: [
        {
          name: "criterion",
          label: "عنوان مشخصه",
          value: item.criterion,
          required: true,
        },
        {
          name: "specification",
          label: "استاندارد پذیرش",
          type: "textarea",
          value: item.specification,
          required: true,
        },
        {
          name: "methodTool",
          label: "روش یا ابزار کنترل",
          value: item.methodTool,
        },
        {
          name: "checkFrequency",
          label: "تناوب کنترل",
          value: item.checkFrequency,
        },
      ],
    });
    if (!values?.criterion.trim()) return;
    await manageQc(
      {
        action: "update-template-item",
        itemId: item.id,
        category: item.category,
        criterion: values.criterion.trim(),
        specification: values.specification,
        resultType: item.resultType,
        minValue: item.minValue,
        maxValue: item.maxValue,
        unit: item.unit,
        methodTool: values.methodTool,
        checkFrequency: values.checkFrequency,
        isRequired: Boolean(item.isRequired),
      },
      "مشخصه QC ویرایش شد.",values,
    );
  };
  const deleteCriterion = async (item: QcTemplateItem) => {
    const confirmed = await openDialog({
      title: "حذف مشخصه QC",
      description: `مشخصه «${item.criterion}» از قالب حذف می‌شود؛ مشخصه دارای سابقه کنترل توسط سرور محافظت می‌شود.`,
      confirmLabel: "حذف مشخصه",
      tone: "danger",
    });
    if (!confirmed) return;
    await manageQc(
      { action: "delete-template-item", itemId: item.id },
      "مشخصه بدون سابقه حذف شد.",
    );
  };
  const templateTokens=tableSearchText(templateQuery).split(" ").filter(Boolean);
  const visibleAdminTemplates = templates.filter(template => (!sourceOperationsOnly || template.id.startsWith("QCT-SRC-")) && templateTokens.every(token => tableSearchText([template.id,template.name,template.productPattern,template.modulePattern,statusText(template.stage)].join(" ")).includes(token)));
  const templatePages=Math.max(1,Math.ceil(visibleAdminTemplates.length / 25));
  const currentTemplatePage=Math.min(templatePage,templatePages);
  const pagedTemplates=visibleAdminTemplates.slice((currentTemplatePage-1)*25,currentTemplatePage*25);
  const changeTemplatePage=(page:number)=>void requestWorkspaceChange(templateLibrary.current,()=>setTemplatePage(page));
  const exportQc = async () => {
    const XLSX = await loadXlsx();
    const rows = inspections.map((inspection) => ({
      شماره: inspection.inspectionNo,
      تاریخ: normalizeJalaliDate(inspection.inspectedAt),
      ساعت: inspection.inspectionTime,
      مرحله: inspection.templateName,
      محصول: inspection.productName,
      ماژول: inspection.moduleName,
      قطعه: inspection.partName,
      Lot: inspection.lotNumber,
      کد_ردیابی: inspection.traceReference,
      تامین_کننده: inspection.supplierName,
      دستگاه: inspection.sourceMachine,
      جنس_مواد: inspection.sourceMaterial,
      اپراتور_منبع: inspection.sourceOperator,
      فرم_توقف_یا_نامنطبق: inspection.stopFormNo,
      دریافت: inspection.receivedQty,
      نمونه: inspection.sampleSize,
      قبول: inspection.acceptedQty,
      رد: inspection.rejectedQty,
      نتیجه: inspection.result === "pass" ? "قبول" : "رد",
      بازرس: inspection.inspectedByName,
      توضیحات: inspection.notes,
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(rows),
      "سوابق QC",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-QC-${toJalaliString(new Date()).replaceAll("/", "-")}.xlsx`,
    );
  };

  const activeTraceLot = selectedRelease?.lotNumber || traceLot;
  return (
    <section className="qc-inspection-page">
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">کنترل محصول‌محور و متصل به Lot</p>
          <h1>{workspaceMode === "definitions" ? "تعریف قالب‌ها و معیارهای کنترل کیفیت" : "کنترل کیفیت و ترخیص بچ"}</h1>
          <p className="muted">{workspaceMode === "definitions" ? "نگاشت محصول، مشخصه‌ها و تأیید قالب‌های رسمی؛ تغییر پیش‌نویس به معنی تأیید معیار نیست." : "تأیید یا رد بچ از روی چک‌لیست مرحله و محصول؛ پس از قبولی، انبار مقصد اجازه دریافت دارد."}</p>
        </div>
        <div className="row-actions no-print">
          <a
            className="secondary"
            href={`/?view=lot-traceability${activeTraceLot ? `&lot=${encodeURIComponent(activeTraceLot)}` : ""}`}
          >
            ⌕ ردیابی Lot / بچ
          </a>
          <button className="secondary" type="button" onClick={exportQc}>
            خروجی Excel
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => void authorizedPrint()}
          >
            چاپ / ذخیره PDF
          </button>
        </div>
      </div>
      {!loading && !loadError && workspaceMode !== "definitions" && <div className="warehouse-kpis">
        <article className="panel">
          <span>در انتظار QC</span>
          <strong>{loading ? "…" : formatNumber(releases.length)}</strong>
          <small>بچ تزریق، مونتاژ یا بسته‌بندی</small>
        </article>
        <article className="panel">
          <span>بازرسی ثبت‌شده</span>
          <strong>{loading ? "…" : formatNumber(inspections.length)}</strong>
          <small>سوابق غیرقابل حذف</small>
        </article>
        <article className="panel">
          <span>ردشده</span>
          <strong>
            {formatNumber(
              inspections.filter((row) => row.result === "fail").length,
            )}
          </strong>
          <small>نیازمند اقدام اصلاحی یا ضایعات</small>
        </article>
      </div>}
      {!loading && !loadError && workspaceMode === "definitions" && <div className="warehouse-kpis">
        <article className="panel"><span>قالب‌های دریافت‌شده</span><strong>{formatNumber(templates.length)}</strong><small>قالب‌های رسمی و پیش‌نویس</small></article>
        <article className="panel"><span>آمادهٔ ثبت بازرسی</span><strong>{formatNumber(templates.filter(isOperationalQcTemplate).length)}</strong><small>طبق محدوده و تأیید فعلی</small></article>
        <article className="panel"><span>نیازمند بررسی قالب</span><strong>{formatNumber(templates.filter(row=>!isOperationalQcTemplate(row)).length)}</strong><small>پیش‌نویس، غیرفعال یا نگاشت ناقص</small></article>
      </div>}
      <DataFeedback loading={loading || catalogLoading} error={loadError || catalogError} label="اطلاعات QC، پرسنل و کاتالوگ" onRetry={() => {void load();void onRetryCatalog?.();}}/>
      {workspaceMode === 'release' && permissions.canInspect && !loading && !loadError && releases.length === 0 &&
        <div className="panel empty-state" role="status">در حال حاضر بچی منتظر تعیین تکلیف QC نیست. بازرسی‌های ثبت‌شده را در سوابق همین صفحه ببینید.</div>}
      {workspaceMode !== 'definitions' && permissions.canInspect && !loading && !loadError && !(workspaceMode === 'release' && releases.length === 0) && (
        <DraftForm draftId={'qc-inspection'}
          key={`${mode}:${independentStage}:${qcProductId}:${qcModule}:${qcPart}:${templateId}`}
          className="panel warehouse-form qc-form"
          onSubmit={submitInspection}
        >
          <div className="panel-head">
            <div>
              <h3>ثبت نتیجه کنترل</h3>
              <p>
                کنترل مستقل برای ثبت روزانه محصول/ماژول/قطعه است؛ کنترل بچ برای
                آزادسازی انبار استفاده می‌شود.
              </p>
            </div>
            {!workspaceMode && <div className="warehouse-switch">
              <button
                type="button"
                className={mode === "independent" ? "active" : ""}
                onClick={() => {
                  setMode("independent");
                  setTemplateId("");
                  setResults({});
                }}
              >
                کنترل مستقل
              </button>
              <button
                type="button"
                className={mode === "release" ? "active" : ""}
                onClick={() => {
                  setMode("release");
                  setTemplateId("");
                  setResults({});
                }}
              >
                تعیین تکلیف بچ
              </button>
              <button
                type="button"
                className={mode === "incoming" ? "active" : ""}
                onClick={() => {
                  setMode("incoming");
                  setTemplateId("");
                  setResults({});
                }}
              >
                اقلام ورودی
              </button>
            </div>}
          </div>
          {mode === "release" ? (
            <div className="fields three">
              <label>
                بچ منتظر کنترل
                <select aria-label="بچ منتظر کنترل"
                  value={releaseId}
                  onChange={(event) => {
                    setReleaseId(event.target.value);
                    setTemplateId("");
                    setResults({});
                  }}
                  required
                >
                  <option value="">انتخاب بچ</option>
                  {releases.map((release) => (
                    <option key={release.id} value={release.id}>
                      {release.releaseNo} · {release.itemName}
                      {release.moduleName ? ` · ${release.moduleName}` : ""} ·
                      Lot {release.lotNumber || "—"} ·{" "}
                      {formatNumber(release.quantity)} {release.unit}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                چک‌لیست کنترل کیفیت
                <select aria-label="چک‌لیست کنترل کیفیت" disabled={!selectedRelease || eligibleTemplates.length===0}
                  value={templateId}
                  onChange={(event) => {
                    setTemplateId(event.target.value);
                    setResults({});
                  }}
                  required
                >
                  <option value="">{!selectedRelease ? "ابتدا بچ را انتخاب کنید" : eligibleTemplates.length ? "انتخاب چک‌لیست تأییدشده" : "چک‌لیست تأییدشده متناسب موجود نیست"}</option>
                  {eligibleTemplates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                کد ردیابی / مرجع
                <input
                  name="traceReference"
                  placeholder="مثلاً شماره فرم یا کد رهگیری"
                />
              </label>
            </div>
          ) : mode === "incoming" ? (
            <>
              <div className="fields four">
                <label>
                  قطعه / قلم ورودی
                  <select
                    value={incomingProductName}
                    onChange={(event) => {
                      setIncomingProductName(event.target.value);
                      setTemplateId("");
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب قطعه</option>
                    {incomingItems.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  <small className="table-subline">
                    هر قطعه قالب کنترل اختصاصی خودش را باز می‌کند.
                  </small>
                </label>
                <label>
                  Lot / پارت
                  <input
                    name="lotNumber"
                    value={traceLot}
                    onChange={(event) => setTraceLot(event.target.value)}
                  />
                </label>
                <label>
                  کد ردیابی / مرجع
                  <input
                    name="traceReference"
                    placeholder="شماره فاکتور، فرم یا ردیابی"
                  />
                </label>
                <label>
                  تأمین‌کننده
                  <input name="supplierName" />
                </label>
              </div>
              <div className="fields four">
                <label>
                  قالب اختصاصی قطعه
                  <select
                    value={templateId}
                    onChange={(event) => {
                      setTemplateId(event.target.value);
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب قالب</option>
                    {eligibleTemplates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  دستگاه / قالب
                  <input name="sourceMachine" />
                </label>
                <label>
                  جنس مواد
                  <input name="sourceMaterial" />
                </label>
                <label>
                  جست‌وجوی اپراتور در فهرست پرسنل
                  <input
                    type="search"
                    value={sourceOperatorSearch}
                    onChange={(event) => setSourceOperatorSearch(event.target.value)}
                    placeholder="نام یا شماره پرسنلی"
                  />
                </label>
                <label>
                  اپراتور تزریق / منبع
                  <select
                    name="sourceOperatorPersonnelId"
                    value={sourceOperatorPersonnelId}
                    onChange={(event) => setSourceOperatorPersonnelId(event.target.value)}
                  >
                    <option value="">انتخاب پرسنل فعال</option>
                    {visibleSourceOperators.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.fullName} · {person.personnelNo}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="fields one">
                <label>
                  شماره فرم توقف / نامنطبق
                  <input name="stopFormNo" />
                </label>
              </div>
            </>
          ) : (
            <>
              <div className="fields four">
                <label>
                  مرحله کنترل
                  <select
                    value={independentStage}
                    onChange={(event) => {
                      setIndependentStage(
                        event.target.value as typeof independentStage,
                      );
                      setQcModule("");
                      setQcPart("");
                      setTemplateId("");
                      setResults({});
                    }}
                  >
                    <option value="injection">قطعات تزریقی</option>
                    <option value="in_process">حین تولید / مونتاژ</option>
                    <option value="final">محصول نهایی</option>
                  </select>
                </label>
                <label>
                  محصول
                  <select
                    value={qcProductId}
                    onChange={(event) => {
                      setQcProductId(event.target.value);
                      setQcModule("");
                      setQcPart("");
                      setTemplateId("");
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب محصول</option>
                    {products
                      .filter((product) => Boolean(product.isActive))
                      .map((product) => (
                        <option value={product.id} key={product.id}>
                          {product.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  ماژول
                  <select
                    value={qcModule}
                    onChange={(event) => {
                      setQcModule(event.target.value);
                      setQcPart("");
                      setTemplateId("");
                      setResults({});
                    }}
                    required={independentStage === "in_process"}
                  >
                    <option value="">
                      {independentStage === "in_process"
                        ? "انتخاب ماژول"
                        : "کل محصول / بدون ماژول"}
                    </option>
                    {qcModules.map((module) => (
                      <option value={module} key={module}>
                        {module}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  قطعه
                  <select
                    value={qcPart}
                    onChange={(event) => {
                      setQcPart(event.target.value);
                      setTemplateId("");
                      setResults({});
                    }}
                  >
                    <option value="">کل ماژول / بدون قطعه</option>
                    {qcParts.map((part) => (
                      <option value={part.name} key={part.id}>
                        {part.name}
                        {part.code ? ` · ${part.code}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="fields four">
                <label>
                  قالب QC
                  <select
                    value={templateId}
                    onChange={(event) => {
                      setTemplateId(event.target.value);
                      setResults({});
                    }}
                    required
                  >
                    <option value="">انتخاب قالب متناسب</option>
                    {eligibleTemplates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Lot / پارت
                  <input
                    name="lotNumber"
                    value={traceLot}
                    onChange={(event) => setTraceLot(event.target.value)}
                  />
                </label>
                <label>
                  کد ردیابی / مرجع
                  <input
                    name="traceReference"
                    placeholder="شماره فرم یا ردیابی"
                    disabled={Boolean(sourceModuleRecordId)}
                  />
                </label>
                {independentStage === "in_process" && <label>رکورد تولید ماژول مرتبط
                  <select value={sourceModuleRecordId} onChange={event => {
                    const id = event.currentTarget.value;
                    setSourceModuleRecordId(id);
                    const source = moduleSources.find(row => row.id === id);
                    setSourceOperatorSearch("");
                    const matches = personnel.filter(person => person.fullName === source?.operatorName);
                    setSourceOperatorPersonnelId(matches.length === 1 ? matches[0].id : "");
                  }}>
                    <option value="">کنترل مستقل بدون اتصال به رکورد ماژول</option>
                    {moduleSources.filter(row => row.productId === qcProductId && row.moduleName === qcModule).map(row => <option key={row.id} value={row.id}>{row.id} · {displayDigits(row.workDate)} · {row.operatorName} · {formatNumber(row.totalCount)}</option>)}
                  </select>
                  <small>{selectedModuleSource && `اپراتور: ${selectedModuleSource.operatorName} · کل: ${formatNumber(selectedModuleSource.totalCount)} · سالم: ${formatNumber(selectedModuleSource.healthyCount)} · تعمیری: ${formatNumber(selectedModuleSource.repairPendingCount)} · اصلاح‌شده: ${formatNumber(selectedModuleSource.repairedCount)} — `}شناسه رکورد همراه نتیجه QC ذخیره می‌شود؛ این ثبت جایگزین آزادسازی بچ نیست.</small>
                </label>}
                <label>
                  دستگاه / قالب
                  <input name="sourceMachine" />
                </label>
              </div>
              <div className="fields two">
                <label>
                  جست‌وجوی پرسنل
                  <input
                    type="search"
                    value={sourceOperatorSearch}
                    onChange={(event) => setSourceOperatorSearch(event.target.value)}
                    placeholder="نام یا شماره پرسنلی"
                  />
                </label>
                <label>
                  اپراتور / منبع
                  <select
                    name="sourceOperatorPersonnelId"
                    value={sourceOperatorPersonnelId}
                    onChange={(event) => setSourceOperatorPersonnelId(event.target.value)}
                    required={independentStage === "in_process"}
                  >
                    <option value="">انتخاب پرسنل فعال</option>
                    {visibleSourceOperators.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.fullName} · {person.personnelNo}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  شماره فرم توقف / نامنطبق
                  <input name="stopFormNo" />
                </label>
              </div>
            </>
          )}
          {selectedTemplate?.id.startsWith("QCT-FR-QC-0") && (
            <div className="qc-source-strip">
              <span>فرم مرجع</span>
              <b>
                {selectedTemplate.id.startsWith("QCT-FR-QC-01")
                  ? "FR-QC-01"
                  : "FR-QC-02"}{" "}
                · بازنگری 02
              </b>
              <span>تناوب</span>
              <b>هر ساعت · نمونه ۱۰ عددی</b>
              <span>
                {mode === "incoming"
                  ? "کالا"
                  : mode === "independent"
                    ? "محصول / ماژول / قطعه"
                    : "ماژول"}
              </span>
              <b>
                {mode === "incoming"
                  ? incomingProductName || "—"
                  : mode === "independent"
                    ? [qcProduct?.name, qcModule, qcPart]
                        .filter(Boolean)
                        .join(" · ") || "—"
                    : selectedRelease?.moduleName || "—"}
              </b>
            </div>
          )}
          <div className="fields four">
            <JalaliDatePicker
              key={`production-date:${mode}:${sourceModuleRecordId}`}
              label="تاریخ تولید / ورود"
              name="productionDate"
              defaultValue={selectedModuleSource?.workDate || toJalaliString(new Date())}
            />
            <label>
              کانتر / شماره بچ
              <input name="batchCounter" />
            </label>

            <label>
              تعداد دریافتی
              <NumericInput
                key={
                  selectedModuleSource?.id || selectedRelease?.id || incomingProductName || "incoming-qty"
                }
                name="receivedQty"
                type="number"
                min="0"
                step="0.001"
                defaultValue={mode === "independent" ? selectedModuleSource?.totalCount ?? "" : mode === "release" ? selectedRelease?.quantity ?? "" : ""}
                required
              />
            </label>
          </div>
          <section className="qc-visits" aria-label="ردیف‌های نمونه‌برداری">
            <h3>ساعت و تعداد نمونه‌برداری</h3>
            <p className="form-hint">برای هر نوبت یک ردیف اضافه کنید. نتیجه مشخصه‌های پایین، جمع‌بندی همین گزارش بازرسی است؛ برای نتیجه متفاوت گزارش جدا ثبت کنید.</p>
            {visits.map((visit, index) => <div className="qc-visit-row" key={visit.id}>
              <JalaliDatePicker label={`تاریخ بازرسی ${index + 1}`} value={visit.inspectionDate} onChange={value => setVisits(rows => rows.map(row => row.id === visit.id ? { ...row, inspectionDate: value } : row))} />
              <label>ساعت بازرسی {formatNumber(index + 1)}<Time24Picker label={`بازرسی ${index+1}`} required value={visit.inspectionTime} onChange={value => setVisits(rows => rows.map(row => row.id === visit.id ? { ...row, inspectionTime: value } : row))} /></label>
              <label>تعداد نمونه {formatNumber(index + 1)}<IntegerInput value={visit.sampleSize} onValueChange={value => setVisits(rows => rows.map(row => row.id === visit.id ? { ...row, sampleSize: value } : row))} /></label>
              <button type="button" disabled={visits.length === 1} aria-label={`حذف ردیف بازرسی ${index + 1}`} onClick={() => setVisits(rows => rows.filter(row => row.id !== visit.id))}>حذف</button>
            </div>)}
            <button type="button" className="add-row" disabled={visits.length >= 100} onClick={() => setVisits(rows => [...rows, { id: crypto.randomUUID(), inspectionDate: toJalaliString(new Date()), inspectionTime: "", sampleSize: 0 }])}>＋ افزودن نوبت بازرسی</button>
            <p>جمع نمونه‌ها: {formatNumber(visits.reduce((sum, row) => sum + row.sampleSize, 0))}</p>
          </section>
          <div className="fields three">
            <label>
              تعداد ردشده
              <NumericInput
                name="rejectedQty"
                type="number"
                min="0"
                step="0.001"
                defaultValue="0"
                required
              />
            </label>
            <label>
              توضیحات کلی
              <input name="notes" />
            </label>
          </div>
          {mode === "release" && (
            <label
              key={selectedRelease?.id || "release-finalize"}
              className="qc-finalize-check"
              htmlFor="qc-finalize-release"
              aria-label="پایان کنترل این بچ و تعیین تکلیف انبار"
            >
              <input id="qc-finalize-release" name="finalizeRelease" type="checkbox" />
              <span>
                <b>پایان کنترل این بچ و تعیین تکلیف انبار</b>
                <small>
                  برای بازدیدهای ساعتی تیک نزنید؛ فقط در آخرین کنترلِ قابل قبول
                  فعال شود.
                </small>
              </span>
            </label>
          )}
          {!qcSelectionReady && !catalogLoading && !catalogError && <p className="form-hint" role="status">ابتدا {mode === "release" ? "بچ منتظر کنترل" : mode === "incoming" ? "قطعهٔ ورودی" : independentStage === "in_process" ? "محصول و ماژول" : "محصول"} را انتخاب کنید تا قالب و معیارهای مرتبط نمایش داده شوند.</p>}
          {qcSelectionReady && eligibleTemplates.length === 0 && !catalogLoading && !catalogError && <p className="form-error" role="status">چک‌لیست تأییدشدهٔ متناسب با محصول و مرحلهٔ این ثبت موجود نیست؛ این گزینه «قالب تزریق» نیست. مسئول QC باید چک‌لیست همان محصول و مرحله را بررسی و تأیید کند. چک‌لیست نهاییِ بسته‌بندی جایگزین کنترل مونتاژ نمی‌شود؛ ثبت QC تا آماده‌شدن چک‌لیست معتبر بسته است.</p>}
          {qcSelectionReady && eligibleTemplates.length === 0 && !loading && !catalogLoading && <details className="qc-readiness"><summary>وضعیت تعریف و تأیید قالب‌ها</summary><p>قالب اولیه، غیرفعال یا فاقد نگاشت دقیق محصول و مرحله، برای ثبت عملیاتی قابل استفاده نیست.</p>{templates.filter(row => row.stage === (mode === "incoming" ? "incoming" : mode === "release" ? releaseStage : independentStage) && (mode!=="release" || !selectedRelease || row.productPattern==="*" || selectedRelease.itemName.includes(row.productPattern))).map(row => <p key={row.id}><b>{row.name}</b> — {!row.isActive ? "غیرفعال" : !isOperationalQcTemplate(row) ? "نیازمند تأیید رسمی و آمادگی ERP" : !eligibleTemplates.some(item => item.id === row.id) ? "نگاشت محصول یا مرحله تطابق ندارد" : "آماده"}</p>)}</details>}
          {selectedTemplate && (
            <div className="responsive-table qc-checklist">
              <SortableTable>
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>مشخصه</th>
                    <th>استاندارد پذیرش</th>
                    <th>روش / تناوب</th>
                    <th>نتیجه</th>
                    <th>یادداشت</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedTemplate.items.map((item) => {
                    const row = results[item.id] || {
                      resultValue: "",
                      status: "",
                      notes: "",
                    };
                    const numeric = Number(row.resultValue);
                    const numericStatus =
                      row.resultValue && Number.isFinite(numeric)
                        ? (item.minValue == null || numeric >= item.minValue) &&
                          (item.maxValue == null || numeric <= item.maxValue)
                          ? "pass"
                          : "fail"
                        : "";
                    return (
                      <tr key={item.id}>
                        <td>{item.category || "—"}</td>
                        <td>
                          <b>{item.criterion}</b>
                        </td>
                        <td>
                          {item.specification}
                          <small className="table-subline">
                            {item.resultType === "number"
                              ? `${item.minValue ?? "—"} تا ${item.maxValue ?? "—"} ${item.unit}`
                              : ""}
                          </small>
                        </td>
                        <td>
                          {item.methodTool || "—"}
                          <small className="table-subline">
                            {item.checkFrequency || "—"}
                          </small>
                        </td>
                        <td>
                          {item.resultType === "number" ? (
                            <div>
                              <NumericInput
                                type="number"
                                step="any"
                                value={row.resultValue}
                                onChange={(event) =>
                                  setResult(item.id, {
                                    resultValue: event.target.value,
                                  })
                                }
                                required
                              />
                              <span
                                className={`status ${numericStatus === "pass" ? "done" : numericStatus === "fail" ? "pending" : "active"}`}
                              >
                                {numericStatus === "pass"
                                  ? "قبول"
                                  : numericStatus === "fail"
                                    ? "رد"
                                    : "اندازه‌گیری"}
                              </span>
                            </div>
                          ) : (
                            <select
                              value={row.status}
                              onChange={(event) =>
                                setResult(item.id, {
                                  status: event.target.value,
                                })
                              }
                              required
                            >
                              <option value="">انتخاب</option>
                              <option value="pass">قبول</option>
                              <option value="fail">رد</option>
                            </select>
                          )}
                        </td>
                        <td>
                          <input
                            value={row.notes}
                            onChange={(event) =>
                              setResult(item.id, { notes: event.target.value })
                            }
                            placeholder="اختیاری"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </SortableTable>
            </div>
          )}
          <div className="form-actions">
            <button className="primary" disabled={saving || !selectedTemplate}>
              {saving ? "در حال ثبت…" : "ثبت نهایی کنترل کیفیت"}
            </button>
          </div>
        </DraftForm>
      )}
      {(error || message) && (
        <div
          data-scope="warehouse-transfer"
          className={error ? "form-error" : "profile-success"}
        >
          {error ? readableError(error) : message}
        </div>
      )}
      {permissions.canManage && workspaceMode === 'definitions' && <QcSourceImport scope={permissions.requestScope} onImported={load}/>}
      {permissions.canManage && (
        <LazyDetails key={workspaceMode} initiallyOpen={workspaceMode==='definitions'} className="panel qc-template-admin no-print" summary={<summary>
            <b>مدیریت قالب‌ها و مشخصه‌های QC</b>
            <span>ساخت، ویرایش، غیرفعال‌سازی و حذف امن</span>
          </summary>}>
          <div className="qc-admin-grid">
            <DraftForm draftId={'qc-template-create'} onSubmit={createTemplate}>
              <h3>پیش‌نویس قالب جدید</h3>
              <p className="form-hint">ساخت یا فعال‌سازی قالب، تأیید رسمی آن نیست.</p>
              <div className="fields two">
                <label>محصول دقیق<select name="productId" disabled={catalogLoading || Boolean(catalogError)}><option value="">هنوز تعیین نشده / قالب عمومی</option>{products.map(product => <option key={product.id} value={product.id}>{product.name} · {product.code}</option>)}</select></label>
                <label>
                  نام قالب
                  <input name="name" required />
                </label>
                <label>
                  مرحله
                  <select name="stage">
                    <option value="incoming">اقلام ورودی</option>
                    <option value="injection">تزریق</option>
                    <option value="in_process">حین تولید</option>
                    <option value="final">محصول نهایی</option>
                  </select>
                </label>
                <label>
                  عبارت محصول
                  <input
                    name="productPattern"
                    placeholder="مثلاً تروکار 10 یا *"
                  />
                </label>
                <label>
                  عبارت ماژول
                  <input name="modulePattern" placeholder="مثلاً ماندرن یا *" />
                </label>
                <label>
                  نوع منبع
                  <select name="sourceType">
                    <option value="">عمومی</option>
                    <option value="injection">تزریق</option>
                    <option value="production">تولید</option>
                    <option value="packaging">بسته‌بندی</option>
                  </select>
                </label>
              </div>
              <button className="secondary" disabled={saving || catalogLoading || Boolean(catalogError)}>{saving ? "در حال ذخیره…" : "ساخت پیش‌نویس"}</button>
            </DraftForm>
            <DraftForm draftId={'qc-template-request'} onSubmit={addCriterion}>
              <h3>افزودن مشخصه</h3>
              <div className="fields two">
                <label>
                  قالب
                  <select name="templateId" required>
                    <option value="">انتخاب</option>
                    {templates.filter(template => !template.isLocked).map((template) => (
                      <option value={template.id} key={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  گروه
                  <input name="category" />
                </label>
                <label>
                  عنوان مشخصه
                  <input name="criterion" required />
                </label>
                <label>
                  استاندارد پذیرش
                  <input name="specification" />
                </label>
                <label>
                  روش / ابزار کنترل
                  <input
                    name="methodTool"
                    placeholder="کولیس، ترازو، تست دستی…"
                  />
                </label>
                <label>
                  تناوب کنترل
                  <input name="checkFrequency" placeholder="هر ساعت، هر بچ…" />
                </label>
                <label>
                  نوع نتیجه
                  <select name="resultType">
                    <option value="pass_fail">قبول / رد</option>
                    <option value="number">عددی</option>
                  </select>
                </label>
                <label>
                  واحد
                  <input name="unit" />
                </label>
                <label>
                  حداقل
                  <NumericInput name="minValue" type="number" step="any" />
                </label>
                <label>
                  حداکثر
                  <NumericInput name="maxValue" type="number" step="any" />
                </label>
              </div>
              <button className="secondary" disabled={saving}>{saving ? "در حال ذخیره…" : "افزودن مشخصه"}</button>
            </DraftForm>
          </div>
          <div className="qc-template-library" ref={templateLibrary}>
            <div className="qc-source-strip">
              <span>عملیات مستقل از اکسل‌های حین تولید: {formatNumber(templates.filter(row => row.id.startsWith('QCT-SRC-')).length)} قالب محصولی</span>
              <span>تأییدشده: {formatNumber(templates.filter(row => row.id.startsWith('QCT-SRC-') && isOperationalQcTemplate(row)).length)}</span>
              <button type="button" className="secondary" onClick={() => void requestWorkspaceChange(templateLibrary.current,()=>{setSourceOperationsOnly(value=>!value);setTemplatePage(1);})}>{sourceOperationsOnly ? 'نمایش همه قالب‌ها' : 'نمایش عملیات جدید'}</button>
            </div>
            <label className="table-search">
              جست‌وجوی قالب
              <input
                value={templateQuery}
                onChange={(event) => {const value=event.currentTarget.value;void requestWorkspaceChange(templateLibrary.current,()=>{setTemplateQuery(value);setTemplatePage(1);});}}
                placeholder="نام محصول، ماژول یا قالب"
              />
            </label>
            <p className="form-hint">{formatNumber(visibleAdminTemplates.length)} قالب مطابق جست‌وجو · صفحه {formatNumber(currentTemplatePage)} از {formatNumber(templatePages)}</p>
            {pagedTemplates.map((template) => (
              <LazyDetails key={template.id} className="qc-template-row" summary={<summary>
                  <span>
                    <b>{template.name}</b>
                    <small>
                      {statusText(template.stage)} · {template.productPattern} ·{" "}
                      {formatNumber(template.items.length)} مشخصه
                    </small>
                  </span>
                  <span
                    className={`status ${template.isActive ? "done" : "pending"}`}
                  >
                    {template.isActive ? "فعال" : "غیرفعال"}
                  </span>
                </summary>}>
                <p className="form-hint">{template.governanceStatus === "Official Controlled Current" ? "قالب رسمی" : "پیش‌نویس / نیازمند تأیید رسمی"} · {template.catalogItemId ? `قطعه: ${template.productPattern}` : `محصول: ${products.find(product => product.id === template.productId)?.name || "نگاشت دقیق تعیین نشده"}`} · {isOperationalQcTemplate(template) && template.items.length ? "آماده استفاده طبق محدوده تعریف‌شده" : "هنوز آماده ثبت عملیاتی نیست"}</p>
                {!template.isLocked && !template.catalogItemId && <DraftForm draftId={`qc-template-mapping:${template.id}`} onSubmit={event => {
                  event.preventDefault();
                  const formElement=event.currentTarget,form = new FormData(formElement);
                  void manageQc({ action: "save-template-mapping", templateId: template.id, productId: form.get("productId"), modulePattern: form.get("modulePattern") }, "نگاشت پیش‌نویس ذخیره شد؛ تأیید رسمی قالب همچنان لازم است.",formElement);
                }}>
                  <div className="fields two">
                    <label>محصول دقیق قالب<select name="productId" defaultValue={template.productId} required disabled={saving || catalogLoading || Boolean(catalogError)}>
                      <option value="">انتخاب محصول</option>{products.map(product => <option key={product.id} value={product.id}>{product.name} · {product.code}</option>)}
                    </select></label>
                    <label>محدوده ماژول<input name="modulePattern" defaultValue={template.modulePattern} placeholder="نام مرحله یا * برای تمام مراحل محصول" required disabled={saving} /></label>
                  </div>
                  <button className="secondary" disabled={saving || catalogLoading || Boolean(catalogError)}>{saving ? "در حال ذخیره…" : "ذخیره نگاشت پیش‌نویس"}</button>
                </DraftForm>}
                {Boolean(template.isLocked) && <p className="form-hint">این نسخه رسمی یا دارای سابقه است؛ برای تغییر مشخصه‌ها «نسخه جدید» بسازید.</p>}
                {template.sourceTemplateId && <p className="form-hint">نسخه مبنا: {templates.find(row => row.id === template.sourceTemplateId)?.name || template.sourceTemplateId}</p>}
                {template.sourceReference && <p className="form-hint">سند تأیید: {template.sourceReference}</p>}
                <div className="row-actions">
                  <button type="button" className="secondary" disabled={saving} onClick={() => void cloneTemplate(template)}>ساخت نسخه جدید</button>
                  {permissions.canApprove && !template.isLocked && template.governanceStatus === "Candidate" && <button type="button" className="secondary" disabled={saving || !template.isActive || !template.items.length || (template.stage === "in_process" && !template.productId)} onClick={() => void approveTemplate(template)}>تأیید طبق سند مرجع</button>}
                  <button
                    type="button"
                    className="row-edit"
                    disabled={saving || Boolean(template.isLocked)}
                    onClick={() => void editTemplate(template)}
                  >
                    ویرایش قالب
                  </button>
                  <button
                    type="button"
                    className="secondary small-action"
                    disabled={saving}
                    onClick={() => void toggleTemplate(template)}
                  >
                    {template.isActive ? "غیرفعال‌سازی" : "فعال‌سازی"}
                  </button>
                  <button
                    type="button"
                    className="row-delete"
                    disabled={saving || Boolean(template.isLocked)}
                    onClick={() => void deleteTemplate(template)}
                  >
                    حذف امن
                  </button>
                </div>
                <div className="responsive-table">
                  <SortableTable>
                    <thead>
                      <tr>
                        <th>مشخصه</th>
                        <th>استاندارد</th>
                        <th>روش / تناوب</th>
                        <th>عملیات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {template.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <b>{item.criterion}</b>
                            <small className="table-subline">
                              {item.category || "—"}
                            </small>
                          </td>
                          <td>{item.specification || "—"}</td>
                          <td>
                            {item.methodTool || "—"}
                            <small className="table-subline">
                              {item.checkFrequency || "—"}
                            </small>
                          </td>
                          <td>
                            <div className="row-actions">
                              <button
                                type="button"
                                className="row-edit"
                                disabled={saving || Boolean(template.isLocked)}
                                onClick={() => void editCriterion(item)}
                              >
                                ویرایش
                              </button>
                              <button
                                type="button"
                                className="row-delete"
                                disabled={saving || Boolean(template.isLocked)}
                                onClick={() => void deleteCriterion(item)}
                              >
                                حذف
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </SortableTable>
                </div>
              </LazyDetails>
            ))}
            {!visibleAdminTemplates.length && <p role="status">قالبی با این جست‌وجو پیدا نشد.</p>}
            {templatePages>1 && <nav className="collection-pages" aria-label="صفحه‌های قالب QC"><button type="button" className="secondary" disabled={currentTemplatePage===1} onClick={()=>changeTemplatePage(currentTemplatePage-1)}>قالب‌های قبلی</button><span>صفحه {formatNumber(currentTemplatePage)} از {formatNumber(templatePages)}</span><button type="button" className="secondary" disabled={currentTemplatePage===templatePages} onClick={()=>changeTemplatePage(currentTemplatePage+1)}>قالب‌های بعدی</button></nav>}
          </div>
        </LazyDetails>
      )}
      {workspaceMode!=='definitions' && <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>سوابق کنترل کیفیت</h3>
            <p>نتیجه، بازرس، Lot و جزئیات هر مشخصه نگهداری می‌شود.</p>
          </div>
          <span className="badge blue">
            {loading ? "در حال دریافت…" : loadError ? "نامشخص" : `${formatNumber(inspections.length)} رکورد`}
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable loading={loading} error={loadError} label="سوابق کنترل کیفیت" initialQuery={typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("lot") || ""}>
            <thead>
              <tr>
                <th>شماره / تاریخ</th>
                <th>قالب / محصول</th>
                <th>Lot</th>
                <th>نمونه</th>
                <th>نوع بازدید</th>
                <th>قبول / رد</th>
                <th>بازرس</th>
                <th>جزئیات</th>
                <th>ردیابی</th>
              </tr>
            </thead>
            <tbody>
              {inspections.length ? (
                inspections.map((inspection) => (
                  <tr key={inspection.id}>
                    <td>
                      <b>{inspection.inspectionNo}</b>
                      <small className="table-subline">
                        {displayDigits(normalizeJalaliDate(inspection.inspectedAt))} ·{" "}
                        {inspection.inspectionTime || "—"}
                      </small>
                    </td>
                    <td>
                      <b>{inspection.productName}</b>
                      <small className="table-subline">
                        {inspection.templateName}
                      </small>
                    </td>
                    <td>{inspection.lotNumber || "—"}</td>
                    <td>{formatNumber(inspection.sampleSize)}{Boolean(inspection.visits?.length) && <details><summary>نوبت‌های بازرسی</summary>{inspection.visits?.map((visit, index) => <p key={index}>{displayDigits(visit.inspectionDate)} · {displayDigits(visit.inspectionTime)} · {formatNumber(visit.sampleSize)} نمونه</p>)}</details>}</td>
                    <td>
                      <span
                        className={`status ${inspection.finalizedRelease ? "done" : "active"}`}
                      >
                        {inspection.finalizedRelease ? "نهایی" : "مرحله‌ای"}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`status ${inspection.result === "pass" ? "done" : "pending"}`}
                      >
                        {inspection.result === "pass" ? "قبول" : "رد"}
                      </span>
                      <small className="table-subline">
                        نمونه سالم: {formatNumber(inspection.acceptedQty)} / مردود: {formatNumber(inspection.rejectedQty)}
                        {inspection.acceptedQty + inspection.rejectedQty !== inspection.sampleSize && <span className="table-subline">سابقه قدیمی؛ شمار نمونه نیازمند بازبینی است.</span>}
                      </small>
                    </td>
                    <td>{inspection.inspectedByName}</td>
                    <td>
                      <details>
                        <summary>مشاهده</summary>
                        <ul className="qc-result-list">
                          {inspection.results.map((result) => (
                            <li
                              key={result.id}
                              className={
                                result.status === "pass"
                                  ? "green-text"
                                  : "red-text"
                              }
                            >
                              {result.criterion}:{" "}
                              {result.resultValue ||
                                (result.status === "pass" ? "قبول" : "رد")}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td>
                      {inspection.lotNumber ? (
                        <a
                          className="row-edit"
                          href={`/?view=lot-traceability&lot=${encodeURIComponent(inspection.lotNumber)}`}
                        >
                          نمایش مسیر
                        </a>
                      ) : (
                        "—"
                      )}
                      {inspection.traceReference && <small className="table-subline">مرجع ثبت: {inspection.traceReference}</small>}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    {loading ? "در حال دریافت سابقه بازرسی…" : loadError ? "اطلاعات بازرسی دریافت نشد؛ تلاش مجدد کنید." : "هنوز بازرسی تخصصی ثبت نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>}
      {workspaceMode!=='definitions' && inspections.some((inspection) => inspection.lotNumber) && (
        <article className="panel qc-trace-actions">
          <div className="panel-head">
            <div>
              <h3>ردیابی سوابق QC</h3>
              <p>
                هر بازرسی دارای Lot مستقیماً به پرونده ردیابی مواد، تولید، انبار
                و بسته‌بندی متصل است.
              </p>
            </div>
          </div>
          <div className="row-actions">
            {inspections
              .filter((inspection) => inspection.lotNumber)
              .slice(0, 12)
              .map((inspection) => (
                <a
                  className="secondary"
                  key={`trace-${inspection.id}`}
                  href={`/?view=lot-traceability&lot=${encodeURIComponent(inspection.lotNumber)}`}
                >
                  {inspection.inspectionNo} · Lot <bdi dir="ltr">{inspection.lotNumber}</bdi>
                </a>
              ))}
          </div>
        </article>
      )}
      {dialogNode}
    </section>
  );
}
