"use client";
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState} from "../FormDraft";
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
import {injectionStatusLabels,injectionWorkflowUiCapabilities} from '../../lib/injection-workflow-policy.mjs';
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
import type {FactoryUser,InjectionWeeklyPlan,WorkflowRecord,InjectionTab} from './WorkspaceTypes';
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,userCan,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {InjectionBatchForm,useMasterDefinitions,moldOptions,injectionMaterials,colorOptions,effectiveWorkMinutes} from './WorkspacePrivate';


export function InjectionWeeklyView({
  currentUser,
  notices: suppliedNotices,
  records,
  onChanged,
  initialTab,
  onTabChange,
  focusRecordId = "",
  loading,
  loadError,
  recordsLoading,
  recordsError,
  canViewRecords,
}: {
  currentUser: FactoryUser;
  notices: InjectionWeeklyPlan[];
  records: WorkflowRecord[];
  onChanged: () => Promise<void>;
  initialTab: InjectionTab;
  onTabChange: (tab: InjectionTab) => void;
  focusRecordId?:string;
  loading: boolean;
  loadError: string;
  recordsLoading: boolean;
  recordsError: string;
  canViewRecords: boolean;
}) {
  const [committedPlans,setCommittedPlans]=useState<InjectionWeeklyPlan[]>([]);
  useEffect(()=>setCommittedPlans([]),[suppliedNotices]);
  const notices=[...new Map([...suppliedNotices,...committedPlans].map(p=>[p.id,p])).values()];
  const { active: activeDefinitions } = useMasterDefinitions();
  const injectionTab = initialTab;
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);
  const [programOrder,setProgramOrder]=useState("date-desc");
  useEffect(() => setVisibleCount(20), [injectionTab, search,programOrder]);
  const [editing, setEditing] = useState<InjectionWeeklyPlan | null>(null);
  const [sourceChoices,setSourceChoices]=useState<{moldCode:string;items:{id:string;name:string;code:string}[]}|null>(null);
  const [dateEditing, setDateEditing] = useState<InjectionWeeklyPlan | null>(null);
  const [machineCode, setMachineCode] = useDraftState(`injection-weekly:${editing?.id||"new"}`, "machineCode", editing?.machineCode||"120-1");
  const [moldCode, setMoldCode] = useDraftState(`injection-weekly:${editing?.id||"new"}`, "moldCode", editing?.moldCode||"");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success,setSuccess]=useState("");
  const capabilities=injectionWorkflowUiCapabilities((scope:string,action:'view'|'record'|'edit'|'approve')=>permissionAllows(currentUser,scope,action));
  const {canManual,canShortage,canEditManual,canEditShortage,canReview,canReviewShortage,canManageOthers,canExecute}=capabilities;
  const canAnnounce=canManual||canShortage,canApprove=canReview||canReviewShortage;
  const linked=(notice:InjectionWeeklyPlan)=>Boolean((notice as InjectionWeeklyPlan&{sourceOrderId?:string}).sourceOrderId);
  const ownOrManaged=(notice:InjectionWeeklyPlan)=>canManageOthers||notice.announcedByUserId===currentUser.id;
  const canSubmitNotice=(notice:InjectionWeeklyPlan)=>(linked(notice)?canShortage:canManual)&&ownOrManaged(notice);
  const canReviewNotice=(notice:InjectionWeeklyPlan)=>linked(notice)?canReviewShortage:canReview;
  const canEditNotice=(notice:InjectionWeeklyPlan)=>
    ownOrManaged(notice)&&['draft','pending_approval','announced','approved','in_progress'].includes(notice.status)&&
    (linked(notice)?canEditShortage&&(canEditManual||['draft','approved','in_progress'].includes(notice.status)):canEditManual);
  const canEditDates=(notice:InjectionWeeklyPlan)=>ownOrManaged(notice)&&['approved','in_progress'].includes(notice.status)&&(linked(notice)?canEditShortage:canEditManual);
  const submitDates=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(!dateEditing||saving)return;
    const formElement=event.currentTarget,form=new FormData(formElement);setSaving(true);setError('');
    try{
      const response=await injectionOperationFetch('/api/injection-weekly-plans',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'update-dates',id:dateEditing.id,startDate:form.get('startDate'),endDate:form.get('endDate'),editComment:form.get('editComment')})},currentUser.id);
      const data=await response.json() as {error?:string;plans?:InjectionWeeklyPlan[]};if(!response.ok)throw Error(data.error||'تغییر تاریخ انجام نشد.');
      if(Array.isArray(data.plans))setCommittedPlans(rows=>[...new Map([...rows,...data.plans!].map(r=>[r.id,r])).values()]);
      markFormCommitted(formElement);markFormSaved(formElement);setDateEditing(null);setSuccess('تاریخ برنامه با سابقه ثبت شد.');void onChanged().catch(()=>setError('تاریخ ثبت شد؛ دریافت دوبارهٔ فهرست انجام نشد.'));
    }catch(e){setError(e instanceof Error?e.message:'تغییر تاریخ انجام نشد.');}finally{setSaving(false);}
  };
  const transition = async (id:string,action:string) => {
    if(saving)return;setSaving(true);setError('');
    try { const response=await injectionOperationFetch('/api/injection-weekly-plans',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,action})},currentUser.id);
      const data=await response.json();if(!response.ok)throw Error(data.error || 'تغییر وضعیت انجام نشد.');if(Array.isArray(data.plans))setCommittedPlans(rows=>[...new Map([...rows,...data.plans].map(r=>[r.id,r])).values()]);setSuccess(action.startsWith('submit')?'برنامه برای تأیید ارسال شد.':'وضعیت برنامه ثبت شد.');void onChanged().catch(()=>setError('وضعیت ثبت شده است؛ دریافت دوبارهٔ فهرست انجام نشد.'));
    } catch(e){setError(e instanceof Error?e.message:'ثبت وضعیت انجام نشد.');} finally{setSaving(false);}
  };
  const machines = activeDefinitions("machine").map((row) => row.name).length
    ? activeDefinitions("machine").map((row) => row.name)
    : ["60 تن", "120-1", "120-2"];
  const activeMolds = activeDefinitions("mold").length
    ? activeDefinitions("mold").map((row) => [row.code, row.name] as const)
    : moldOptions;
  const activeMaterials = activeDefinitions("material").map((row) => row.name)
    .length
    ? activeDefinitions("material").map((row) => row.name)
    : injectionMaterials;
  const activeColors = activeDefinitions("color").map((row) => row.name).length
    ? activeDefinitions("color").map((row) => row.name)
    : colorOptions;
  const today = toJalaliString(new Date());
  const noticesForTab=injectionPlansForTab(notices,injectionTab,today,focusRecordId) as InjectionWeeklyPlan[];
  const pendingCount=new Set(notices.filter(p=>canReviewNotice(p)&&['pending_approval','announced'].includes(p.status)).map(p=>p.batchId||p.id)).size;
  const [reportMachine,setReportMachine]=useState('');
  const [reportFrom,setReportFrom]=useState('');
  const [reportTo,setReportTo]=useState('');
  const needle = normalizeSelectSearch(search);
  const matchingNotices=needle?noticesForTab.filter(notice=>
    [notice.weekLabel,notice.partName,notice.productName,notice.machineCode,notice.moldCode,
      notice.replacementMoldCode,notice.materialName,notice.announcedByName,notice.status]
      .some(value=>normalizeSelectSearch(String(value||'')).includes(needle))):noticesForTab;
  const matchingBatches=new Set(matchingNotices.filter(n=>n.batchId).map(n=>n.batchId));
  const searchedNotices=needle?noticesForTab.filter(n=>matchingNotices.includes(n)||Boolean(n.batchId&&matchingBatches.has(n.batchId))):noticesForTab;
  const batchGroups=new Map<string,InjectionWeeklyPlan[]>();
  for(const row of searchedNotices){const key=row.batchId||row.id;batchGroups.set(key,[...(batchGroups.get(key)||[]),row]);}
  const visibleNotices=[...batchGroups.values()].flatMap(group=>group.sort((a,b)=>(a.batchRowNo||0)-(b.batchRowNo||0)));
  const comparePrograms=(a:InjectionWeeklyPlan[],b:InjectionWeeklyPlan[])=>{
    if(programOrder==='target')return b.reduce((n,r)=>n+r.targetCount,0)-a.reduce((n,r)=>n+r.targetCount,0);
    const value=(rows:InjectionWeeklyPlan[])=>programOrder.startsWith('date')?rows.map(r=>normalizeJalaliDate(r.startDate)).filter(Boolean).sort()[0]||'':programOrder==='machine'?rows[0].machineCode:programOrder==='part'?rows[0].partName||rows[0].productName:programOrder==='material'?rows[0].materialName:programOrder==='author'?rows[0].announcedByName:injectionStatusLabels[rows[0].status as keyof typeof injectionStatusLabels]||rows[0].status;
    return value(a).localeCompare(value(b),'fa',{numeric:true})*(programOrder==='date-desc'?-1:1);
  };
  const programWindow=injectionProgramWindow(visibleNotices,visibleCount,focusRecordId,comparePrograms);
  const shownNotices=programWindow.groups.flat();
  const injectionRecords = records.filter(
    (record) => record.formType === "injection" && (!reportMachine||record.machineCode===reportMachine) && (!reportFrom||normalizeJalaliDate(record.workDate)>=reportFrom) && (!reportTo||normalizeJalaliDate(record.workDate)<=reportTo),
  );
  const injectionDetail = (record: WorkflowRecord) => {
    try {
      return (
        (
          JSON.parse(record.inspectionDetails || "{}") as {
            injection?: Record<string, string | number>;
          }
        ).injection || {}
      );
    } catch {
      return {};
    }
  };
  const machineReports = machines.map((machine) => {
    const rows = injectionRecords.filter(
      (record) => record.machineCode === machine,
    );
    return {
      machine,
      rows,
      total: rows.reduce((sum, row) => sum + Number(row.totalCount), 0),
      accepted: rows.reduce((sum, row) => sum + Number(row.acceptedCount), 0),
      scrap: rows.reduce((sum, row) => sum + Number(row.scrapCount), 0),
      minutes: rows.reduce(
        (sum, row) => sum + effectiveWorkMinutes(row.startTime, row.endTime, 0),
        0,
      ),
    };
  });
  const injectionTabs = [
    { id: "schedule", label: "برنامه تزریق" },
    ...(canApprove?[{id:"approval",label:`منتظر تأیید (${formatNumber(pendingCount)})`}]:[]),
    { id: "archive", label: "آرشیو برنامه‌های قبلی" },
    { id: "report", label: "گزارش تزریق" },
  ];
  const selectedMoldName =
    activeMolds.find(([code]) => code === moldCode)?.[1] || "";

  const startEdit = (notice: InjectionWeeklyPlan) => {
    setDateEditing(null);
    setSourceChoices(null);
    setEditing(notice);
    onTabChange("schedule");
    setError("");
    window.requestAnimationFrame(() =>
      document
        .querySelector(".injection-plan-form")
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };
  const startDateEdit=(notice:InjectionWeeklyPlan)=>{
    setEditing(null);setDateEditing(notice);setError('');onTabChange('schedule');
    window.requestAnimationFrame(()=>document.querySelector('#injection-date-edit')?.scrollIntoView({behavior:'smooth',block:'start'}));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      const response = await injectionOperationFetch("/api/injection-weekly-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: editing ? "update" : "create",
          saveDraft: form.get('saveDraft')==='on',
          id: editing?.id,
          weekLabel: form.get("weekLabel"),
          planId: "",
          productName: editing?.moldCode===moldCode?editing.productName:selectedMoldName,
          targetCount: form.get("targetCount"),
          machineCode,
          replacementMoldCode: form.get("replacementMoldCode"),
          replacementTargetCount: form.get("replacementTargetCount"),
          replacementMaterialName: form.get("replacementMaterialName"),
          replacementColorName: form.get("replacementColorName"),
          moldCode,
          partName: editing?.moldCode===moldCode?editing.partName:selectedMoldName,
          startDate: form.get("startDate"),
          endDate: form.get("endDate"),
          materialName: form.get("materialName"),
          colorName: form.get("colorName"),
          protocolNotes: form.get("protocolNotes"),
          notes: form.get("notes"),
          editComment: form.get("editComment"),
          confirmRemaining: form.get("confirmRemaining") === "on",
          sourceCatalogItemId: sourceChoices?.moldCode===moldCode?form.get('sourceCatalogItemId')||'':'',
          estimatedHours:form.get('estimatedHours')||'',availableHours:form.get('availableHours')||'',
        }),
      },currentUser.id);
      const data = (await response.json()) as { error?: string;plans?:InjectionWeeklyPlan[];sourceChoices?:{id:string;name:string;code:string}[];choiceMoldCode?:string;capacity?:{exceeded:boolean;complete:boolean};remainingCancelled?:boolean };
      if (!response.ok) {
        if(data.sourceChoices?.length&&data.choiceMoldCode)setSourceChoices({moldCode:data.choiceMoldCode,items:data.sourceChoices});
        throw new Error(data.error || "ثبت برنامه تزریق انجام نشد.");
      }
      if(data.plans)setCommittedPlans(rows=>{const next=data.plans![0],successor=editing&&next&&next.id!==editing.id;return [...new Map([...rows,...(successor?[{...editing,status:'superseded',nextProgramId:next.id}]:[]),...data.plans!.map(p=>successor?{...p,previousProgramId:editing.id}:p)].map(r=>[r.id,r])).values()];});
      markFormCommitted(formElement);markFormSaved(formElement);setSuccess(data.remainingCancelled?'برنامه با تعداد تزریق‌شده بسته شد و تعداد باقی‌مانده لغو گردید. در صورت نیاز برنامهٔ جدید را جداگانه ثبت کنید.':data.capacity?.exceeded?'ویرایش ثبت شد؛ زمان برنامه از ظرفیت دستگاه بیشتر است.':data.capacity&&!data.capacity.complete?'ویرایش ثبت شد؛ ظرفیت دستگاه به‌دلیل نامشخص‌بودن زمان کامل نیست.':'ویرایش برنامه با سابقه ثبت شد.');
      void onChanged().catch(()=>setError('ویرایش ثبت شده است؛ دریافت دوبارهٔ فهرست انجام نشد.'));
      formElement.reset();
      setEditing(null);setSourceChoices(null);
      setMoldCode("");
      setMachineCode("120-1");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت برنامه تزریق انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const exportInjection = async () => {
    const XLSX = await loadXlsx();
    const sorted = [...notices].sort(
      (a, b) =>
        b.weekLabel.localeCompare(a.weekLabel, "fa") ||
        a.machineCode.localeCompare(b.machineCode, "fa") ||
        a.moldCode.localeCompare(b.moldCode, "fa"),
    );
    const rows = [
      [
        "ردیف",
        "تاریخ ثبت",
        "شروع",
        "پایان",
        "دستگاه",
        "قالب اصلی",
        "قطعه اصلی",
        "هدف اصلی",
        "ماده اصلی",
        "رنگ اصلی",
        "قالب جایگزین",
        "قطعه جایگزین",
        "هدف جایگزین",
        "ماده جایگزین",
        "رنگ جایگزین",
        "پروتکل",
        "توضیحات",
        "ثبت‌کننده",
        "آخرین ویرایش",
      ],
      ...sorted.map((notice, index) => [
        index + 1,
        notice.weekLabel,
        notice.startDate,
        notice.endDate,
        notice.machineCode,
        notice.moldCode,
        notice.partName || notice.productName,
        notice.targetCount,
        notice.materialName,
        notice.colorName,
        notice.replacementMoldCode,
        activeMolds.find(
          ([code]) => code === notice.replacementMoldCode,
        )?.[1] || "",
        notice.replacementTargetCount || "",
        notice.replacementMaterialName || "",
        notice.replacementColorName || "",
        notice.protocolNotes,
        notice.notes,
        notice.announcedByName,
        notice.updatedByName || "",
      ]),
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(rows),
      "برنامه تزریق",
    );
    await writeRtlWorkbook(
      workbook,
      `BPA-injection-plan-${today.replaceAll("/", "-")}.xlsx`,
    );
  };

  const programSorting=<label className="injection-program-sort">ترتیب برنامه‌ها<select value={programOrder} onChange={event=>setProgramOrder(event.target.value)}><option value="date-desc">شروع برنامه؛ جدیدتر</option><option value="date-asc">شروع برنامه؛ قدیمی‌تر</option><option value="machine">دستگاه</option><option value="part">قطعهٔ اول برنامه</option><option value="target">جمع هدف برنامه؛ بیشتر</option><option value="material">مادهٔ قطعهٔ اول</option><option value="author">ثبت‌کننده</option><option value="status">وضعیت</option></select></label>;
  const programActions=(notice:InjectionWeeklyPlan)=><div className="injection-status-actions">
    {canSubmitNotice(notice) && notice.status==='draft' && (!notice.batchId||notice.batchRowNo===1) && <ActionButton busy={saving} onClick={()=>void transition(notice.id,notice.batchId?'submit-batch':'submit')}>ارسال برای تأیید</ActionButton>}
    {canReviewNotice(notice) && ['pending_approval','announced'].includes(notice.status) && <ActionButton busy={saving} onClick={()=>void transition(notice.id,'approve')}>تأیید همین قالب</ActionButton>}
    {canExecute && notice.status==='approved' && <ActionButton busy={saving} onClick={()=>void transition(notice.id,'start')}>شروع اجرا</ActionButton>}
    {canExecute && notice.status==='in_progress' && <ActionButton busy={saving} onClick={()=>void transition(notice.id,'complete')}>اتمام اجرا</ActionButton>}
  </div>;
  const programEdit=(notice:InjectionWeeklyPlan)=><>
    {canEditNotice(notice)&&<ActionButton tone="secondary" disabled={saving} onClick={()=>startEdit(notice)}>ویرایش با سابقه</ActionButton>}
    {canEditDates(notice)&&<ActionButton tone="secondary" disabled={saving} onClick={()=>startDateEdit(notice)}>ویرایش تاریخ</ActionButton>}
  </>;
  return (
    <section className="injection-plan-page">
      <WorkspaceHeading title="برنامه تزریق" description="هر قالب تاریخ، هدف و تأیید مستقل دارد؛ تأیید یک قالب، وضعیت قالب‌های دیگر را تغییر نمی‌دهد." meta={canAnnounce?'ثبت برنامه':canApprove?'تأیید برنامه‌ها':canExecute?'اجرای برنامه‌های تأییدشده':'فقط مشاهده'}>
        <ActionButton tone="secondary" onClick={exportInjection} disabled={!notices.length}>خروجی Excel</ActionButton>
        <ActionButton tone="secondary" onClick={()=>void authorizedPrint()} disabled={!notices.length}>چاپ / ذخیره PDF</ActionButton>
      </WorkspaceHeading>
      {['update','update-dates','submit','submit-batch','approve','approve-batch','start','complete'].map(action=><OperationRecovery key={action} client={injectionOperationFetch} endpoint="/api/injection-weekly-plans" userId={currentUser.id} action={action} title="نتیجهٔ اقدام قبلی برنامهٔ تزریق" onResolved={()=>{void onChanged().catch(()=>setError('نتیجهٔ اقدام مشخص شد؛ فهرست دوباره دریافت نشد.'));}}/>)}
      <WorkspaceSubnav
        label="کارپوشه تزریق"
        items={injectionTabs}
        active={injectionTab}
        onChange={(id) => onTabChange(id as InjectionTab)}
      />
      {loadError && <div className="form-error" role="alert">{readableError(loadError)}<button type="button" onClick={() => void onChanged()}>تلاش دوباره</button></div>}
      {loading && <p role="status">در حال دریافت همهٔ برنامه‌های تزریق…</p>}
      {injectionTab === "report" && recordsLoading && <p role="status">در حال دریافت سوابق فرم‌های تزریق…</p>}
      {injectionTab === "report" && recordsError && <div className="form-error" role="alert">{readableError(recordsError)}</div>}
      {injectionTab === "report" && !canViewRecords && <div className="notice" role="status">برای دیدن آمار فرم‌های روزانهٔ تزریق، مجوز مشاهدهٔ فرم‌های روزانه لازم است.</div>}
      {canApprove&&pendingCount>0&&injectionTab!=='approval'&&<div className="notice approval-cta"><b>{formatNumber(pendingCount)} برنامه منتظر تأیید شماست؛ برنامه‌های با تاریخ گذشته هم نیازمند تصمیم‌اند.</b><button className="primary" type="button" onClick={()=>onTabChange('approval')}>بررسی و تأیید برنامه‌های تزریق</button></div>}
      {success&&<p className="notice" role="status">{success}</p>}
      {error&&!editing&&<div className="form-error" role="alert">{readableError(error)}</div>}
      {injectionTab==='schedule'&&dateEditing&&canEditDates(dateEditing)&&<section id="injection-date-edit" className="injection-create panel"><h3>ویرایش تاریخ {dateEditing.partName||dateEditing.productName}</h3><DraftForm key={dateEditing.id} draftId={`injection-plan-dates:${dateEditing.id}`} onSubmit={submitDates}>
        <div className="fields two"><JalaliDatePicker label="تاریخ شروع" name="startDate" defaultValue={dateEditing.startDate}/><JalaliDatePicker label="تاریخ پایان" name="endDate" defaultValue={dateEditing.endDate}/></div>
        <label>علت تغییر تاریخ<textarea name="editComment" required /></label><div className="form-actions"><button className="primary" disabled={saving}>ذخیره تاریخ</button><button type="button" disabled={saving} onClick={()=>setDateEditing(null)}>انصراف</button></div>
      </DraftForm></section>}
      {canManual && injectionTab==='schedule' && !editing && !dateEditing && <InjectionBatchForm userId={currentUser.id} machines={machines} molds={activeMolds} materials={activeMaterials} colors={activeColors} busy={saving} setBusy={setSaving} onChanged={onChanged} onSaved={plans=>setCommittedPlans(rows=>[...rows,...plans as InjectionWeeklyPlan[]])} DatePicker={JalaliDatePicker} defaultDate={today}/>}
      {canShortage && !canManual && injectionTab==='schedule' && !editing && <p className="info-note">پیش‌نویس جدید را از <a href="/?view=material-needs">کسری واقعی مواد</a> بسازید؛ سپس آن را اینجا بررسی و برای تأیید ارسال کنید.</p>}
      {injectionTab === "schedule" && editing && canEditNotice(editing) && (
        <details className="injection-create panel" open={Boolean(editing)}><summary>{editing ? "ویرایش برنامهٔ تزریق" : "＋ برنامهٔ جدید تزریق"}</summary><DraftForm draftId={`injection-weekly:${editing?.id||"new"}`}
          key={editing?.id || "new-injection-plan"}
          className="panel production-plan-form injection-plan-form"
          onSubmit={submit}
        >
          <div className="panel-head">
            <div>
              <h3>
                {editing
                  ? `ویرایش ردیف ${editing.partName || editing.productName}`
                  : "ثبت ردیف برنامه تزریق"}
              </h3>
              <p>
                برای هر قطعه و دستگاه یک ردیف ثبت کنید؛ نام قطعه از قالب
                انتخاب‌شده خوانده می‌شود.
              </p>
              {editing && ['approved','in_progress'].includes(editing.status) && <p>اگر مشخصات تولید تغییر کند، برنامهٔ فعلی با تعداد قبلاً تزریق‌شده بسته می‌شود و تعداد باقی‌مانده لغو می‌گردد؛ برای ادامه، برنامه‌ریز در صورت نیاز برنامهٔ جدید را جداگانه ثبت می‌کند. سوابق برنامهٔ قبلی حفظ می‌شود.</p>}
            </div>
            {editing && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setEditing(null);
                }}
              >
                انصراف از ویرایش
              </button>
            )}
          </div>
          <div className="fields three">
            <JalaliDatePicker
              label="تاریخ ثبت برنامه"
              name="weekLabel"
              defaultValue={editing?.weekLabel || today}
            />
            <label>
              دستگاه
              <select
                name="machineCode"
                value={machineCode}
                onChange={(event) => setMachineCode(event.target.value)}
                required
              >
                {machines.map((machine) => (
                  <option key={machine}>{machine}</option>
                ))}
              </select>
            </label>
            <label>
              قالب اصلی / قطعه
              <select
                name="moldCode"
                value={moldCode}
                onChange={(event) => setMoldCode(event.target.value)}
                required
              >
                <option value="">ابتدا قالب را انتخاب کنید</option>
                {activeMolds.map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} — {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields three">
            <label htmlFor="injection-main-target-count">
              تعداد هدف قالب اصلی
              <IntegerInput
                id="injection-main-target-count"
                name="targetCount"
                min={1}
                defaultValue={editing?.targetCount || ""}
                required
              />
            </label>
            <label>
              ماده اولیه قالب اصلی
              <select
                name="materialName"
                defaultValue={editing?.materialName || ""}
              >
                <option value="">— انتخاب کنید —</option>
                {activeMaterials.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              رنگ / مستربچ
              <select name="colorName" defaultValue={editing?.colorName || ""}>
                <option value="">بدون رنگ یا پروتکل</option>
                {activeColors.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields four">
            <label>
              قالب جایگزین
              <select
                name="replacementMoldCode"
                defaultValue={editing?.replacementMoldCode || ""}
              >
                <option value="">بدون قالب جایگزین</option>
                {activeMolds
                  .filter(([code]) => code !== moldCode)
                  .map(([code, name]) => (
                    <option key={code} value={code}>
                      {code} — {name}
                    </option>
                  ))}
              </select>
            </label>
            <label htmlFor="injection-replacement-target-count">
              تعداد هدف قالب جایگزین
              <IntegerInput
                id="injection-replacement-target-count"
                name="replacementTargetCount"
                min={0}
                defaultValue={editing?.replacementTargetCount || ""}
                placeholder="هدف جایگزین"
              />
            </label>
            <label>
              ماده اولیه قالب جایگزین
              <select
                name="replacementMaterialName"
                defaultValue={editing?.replacementMaterialName || ""}
              >
                <option value="">— انتخاب ماده —</option>
                {activeMaterials.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              رنگ قالب جایگزین
              <select
                name="replacementColorName"
                defaultValue={editing?.replacementColorName || ""}
              >
                <option value="">بدون رنگ یا پروتکل</option>
                {activeColors.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
          {selectedMoldName && (
            <div className="notice">
              <span>✓</span>
              <b>قطعه انتخاب‌شده: {selectedMoldName}</b>
              <span>کد قالب: {moldCode}</span>
            </div>
          )}
          {sourceChoices?.moldCode===moldCode&&sourceChoices.items.length>0&&<label>کالای متناظر در دستور تولید<select name="sourceCatalogItemId" defaultValue="" required><option value="">کالا را انتخاب کنید</option>{sourceChoices.items.map(item=><option key={item.id} value={item.id}>{item.code} — {item.name}</option>)}</select></label>}
          {editing && ['approved','in_progress'].includes(editing.status) && <div className="fields two"><label>زمان تخمینی نسخهٔ جدید (ساعت، اختیاری)<input name="estimatedHours" inputMode="decimal" /></label><label>زمان در دسترس دستگاه (ساعت، اختیاری)<input name="availableHours" inputMode="decimal" /></label></div>}
          <div className="fields two">
            <JalaliDatePicker
              label="تاریخ شروع"
              name="startDate"
              defaultValue={editing?.startDate || today}
            />
            <JalaliDatePicker
              label="تاریخ پایان"
              name="endDate"
              defaultValue={editing?.endDate || today}
            />
          </div>
          <div className="fields two">
            <label>
              پروتکل ماده
              <textarea
                name="protocolNotes"
                defaultValue={editing?.protocolNotes || ""}
                placeholder="مثلاً ۳٪ مستربچ آبی"
              />
            </label>
            <label>
              توضیحات اجرایی
              <textarea
                name="notes"
                defaultValue={editing?.notes || ""}
                placeholder="اولویت، نکته قالب یا هماهنگی کلین‌روم"
              />
            </label>
          </div>
          {editing && (
            <label className="full-field">
              علت ویرایش
              <textarea
                name="editComment"
                placeholder="علت تغییر برنامه برای ثبت در تاریخچه"
                required
              />
            </label>
          )}
          {editing && ['approved','in_progress'].includes(editing.status) && <label><input type="checkbox" name="confirmRemaining" /> در صورت تغییر مشخصات تولید، برنامه با تعداد تزریق‌شده بسته می‌شود و تعداد باقی‌مانده لغو می‌گردد.</label>}
          {error && <div className="form-error">{readableError(error)}</div>}
          <div className="form-actions">
            <button className="primary" disabled={saving || !moldCode}>
              {saving
                ? "در حال ذخیره…"
                : editing
                  ? "ذخیره ویرایش با سابقه"
                  : "ثبت و ارسال برای تأیید"}
            </button>
            {!editing && <label><input type="checkbox" name="saveDraft"/>ذخیره به صورت پیش‌نویس</label>}
          </div>
        </DraftForm></details>
      )}
      {injectionTab === "report" && (
        <>
          <div className="panel fields three"><label>دستگاه<select value={reportMachine} onChange={e=>setReportMachine(e.target.value)}><option value="">همه دستگاه‌ها</option>{machines.map(m=><option key={m}>{m}</option>)}</select></label><JalaliDatePicker label="گزارش از تاریخ" value={reportFrom} onChange={setReportFrom}/><JalaliDatePicker label="گزارش تا تاریخ" value={reportTo} onChange={setReportTo}/></div>
          <section className="warehouse-kpis">
            {machineReports.map((report) => (
              <article className="panel" key={report.machine}>
                <span>{report.machine}</span>
                <strong>{formatNumber(report.accepted)}</strong>
                <small>
                  {formatNumber(report.rows.length)} ثبت ·{" "}
                  {formatNumber(report.minutes)} دقیقه · ضایعات{" "}
                  {formatNumber(report.scrap)}
                </small>
              </article>
            ))}
          </section>
          <article className="panel table-panel">
            <div className="panel-head">
              <div>
                <h3>پایش تولید و ضایعات سالن تزریق</h3>
                <p>
                  مطابق فرم FR-PL-07: هر دستگاه، قالب/قطعه، زمان، تعداد تولیدی،
                  ضایعات تعدادی و وزنی و گردش ماده در یک ردیف.
                </p>
              </div>
              <span className="badge blue">
                {formatNumber(injectionRecords.length)} ردیف واقعی
              </span>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>ردیف</th><th>تاریخ</th>
                    <th>دستگاه</th>
                    <th>قالب / قطعه</th>
                    <th>زمان کار</th>
                    <th>تولیدی / سالم</th>
                    <th>ضایعات تعدادی</th>
                    <th>وزن قطعه ضایعاتی</th>
                    <th>وزن راهگاه</th>
                    <th>وزن کلوخه</th>
                    <th>مواد برگشتی</th>
                    <th>پلی‌استایرن مصرفی</th>
                    <th>ماده / Lot</th>
                  </tr>
                </thead>
                <tbody>
                  {injectionRecords.length ? (
                    injectionRecords.map((record,index) => {
                      const detail = injectionDetail(record);
                      return (
                        <tr key={record.id}><td>{formatNumber(index+1)}</td>
                          <td>{displayDigits(normalizeJalaliDate(record.workDate))}</td>
                          <td>
                            <b>{record.machineCode || "—"}</b>
                          </td>
                          <td>
                            {record.moldCode || "—"}
                            <small className="table-subline">
                              {record.moduleName || record.productName}
                            </small>
                          </td>
                          <td>
                            {record.startTime || "—"} تا {record.endTime || "—"}
                            <small className="table-subline">
                              {formatNumber(
                                effectiveWorkMinutes(
                                  record.startTime,
                                  record.endTime,
                                  0,
                                ),
                              )}{" "}
                              دقیقه
                            </small>
                          </td>
                          <td>
                            {formatNumber(record.totalCount)} /{" "}
                            <span className="green-text">
                              {formatNumber(record.acceptedCount)}
                            </span>
                          </td>
                          <td className="red-text">
                            {formatNumber(record.scrapCount)}
                          </td>
                          <td>
                            {formatNumber(
                              Number(detail.scrapPartWeightKg || 0),
                            )}{" "}
                            kg
                          </td>
                          <td>
                            {formatNumber(Number(detail.runnerScrapKg || 0))} kg
                          </td>
                          <td>
                            {formatNumber(Number(detail.clumpKg || 0))} kg
                          </td>
                          <td>
                            {formatNumber(
                              Number(detail.returnedMaterialKg || 0),
                            )}{" "}
                            kg
                          </td>
                          <td>
                            {formatNumber(Number(detail.polystyreneKg || 0))} kg
                          </td>
                          <td>
                            {record.materialName || "—"}
                            <small className="table-subline">
                              Lot {record.materialLot || "—"}
                            </small>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={13} className="empty-cell">
                        هنوز فرم روزانه تزریق ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
          </article>
        </>
      )}
      {injectionTab === "approval" && <article className="panel approval-queue">
        <div className="panel-head"><div><h2>برنامه‌های منتظر تأیید</h2><p>هر قالب را با دکمهٔ همان ردیف تأیید کنید؛ فقط همان قطعه برای اجرای عارف‌نیا آزاد می‌شود. تاریخ گذشته، برنامهٔ بررسی‌نشده را پنهان نمی‌کند.</p></div><span className="badge blue">{formatNumber(pendingCount)} برنامه</span></div>
        <label className="audit-route-search">جست‌وجوی برنامه‌های منتظر تأیید<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="دستگاه، قطعه، قالب یا ثبت‌کننده"/></label>
        {programSorting}
        {programWindow.groups.map(group=>{const key=group[0].batchId||group[0].id;const rows=[...group].sort((a,b)=>(a.batchRowNo||0)-(b.batchRowNo||0)),first=rows[0];return <article className="approval-queue-card" key={key}>
          <div className="panel-head"><div><h3>{first.weekLabel} · {first.machineCode}</h3><p>ثبت‌کننده: {first.announcedByName} · {formatNumber(rows.length)} قالب در انتظار تأیید جداگانه</p></div></div>
          <ul className="approval-parts">{rows.map(row=><li key={row.id} data-workbench-record={row.id} tabIndex={-1}><b>{row.moldCode} · {row.partName||row.productName}</b><span>{formatNumber(row.targetCount)} عدد</span><small>{displayDigits(normalizeJalaliDate(row.startDate))} تا {displayDigits(normalizeJalaliDate(row.endDate))}</small>{row.replacementMoldCode&&<small>جایگزین: {row.replacementMoldCode} · {formatNumber(row.replacementTargetCount||0)} عدد</small>}{programActions(row)}</li>)}</ul>
          <details><summary>جزئیات مواد، رنگ و دستورالعمل</summary>{rows.map(row=><div key={row.id}><b>{row.moldCode}</b><p>ماده: {row.materialName||'ثبت نشده'} · رنگ: {row.colorName||'بدون رنگ'}</p><p>{row.protocolNotes||'دستورالعمل جدا ثبت نشده'}</p>{row.notes&&<p>{row.notes}</p>}</div>)}</details>
        </article>;})}
        {visibleCount<programWindow.total&&<ActionButton tone="secondary" onClick={()=>setVisibleCount(count=>count+20)}>نمایش ۲۰ برنامهٔ بعدی</ActionButton>}
        {!visibleNotices.length&&!loading&&<p className="empty-cell">برنامه‌ای مطابق این فهرست در انتظار تأیید نیست.</p>}
      </article>}
      {injectionTab !== "report" && injectionTab !== "approval" && (
        <article className="panel table-panel">
          {error && <p role="alert" className="form-error">{readableError(error)}</p>}
          <label className="audit-route-search">جست‌وجو در همهٔ برنامه‌های {injectionTab === "archive" ? "آرشیوی" : "جاری"}
            <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="قطعه، قالب، دستگاه، هفته یا ثبت‌کننده" />
          </label>
          <div className="panel-head">
            <div>
              <h3>
                {injectionTab === "archive"
                  ? "آرشیو برنامه‌های تزریق"
                  : "برنامه ثبت‌شده"}
              </h3>
              <p>
                مشخصات قالب اصلی و جایگزین هر دو در جدول نمایش داده می‌شوند.
              </p>
            </div>
            <span className="badge blue">
              {formatNumber(visibleNotices.length)} ردیف
            </span>
          </div>
          {programSorting}
          <InjectionPlanCards groups={programWindow.groups} formatDate={value=>displayDigits(normalizeJalaliDate(value))} statusLabel={value=>injectionStatusLabels[value as keyof typeof injectionStatusLabels]||value} renderActions={programActions} renderEdit={programEdit}/>
          <div className="responsive-table injection-list-table">
            <table className="mobile-card-table">
              <thead>
                <tr>
                  <th>تاریخ / دستگاه</th>
                  <th>قالب / قطعه</th>
                  <th>هدف</th>
                  <th>ماده / رنگ</th>
                  <th>ثبت و ویرایش</th>
                  <th>وضعیت / عملیات</th>
                </tr>
              </thead>
              <tbody>
                {visibleNotices.length ? (
                  shownNotices.map((notice) => (
                    <Fragment key={notice.id}>
                      <tr data-workbench-record={notice.id} tabIndex={-1}>
                        <td>
                          <b>{notice.weekLabel}</b>
                          <small className="table-subline">
                            {notice.machineCode} · {notice.startDate || "—"} تا{" "}
                            {notice.endDate || "—"}
                          </small>
                        </td>
                        <td>
                          <b>
                            {notice.moldCode || "—"} ·{" "}
                            {notice.partName || notice.productName}
                          </b>{(notice.notes||notice.protocolNotes)&&<details className="injection-row-notes"><summary>توضیحات و پروتکل قطعه</summary>{notice.notes&&<p>{notice.notes}</p>}{notice.protocolNotes&&<p>پروتکل: {notice.protocolNotes}</p>}</details>}
                        </td>
                        <td>{formatNumber(notice.targetCount)}</td>
                        <td>
                          {notice.materialName || "—"}
                          <small className="table-subline">
                            {notice.colorName || "بدون رنگ"}
                          </small>
                        </td>
                        <td>
                          {notice.announcedByName}
                          <small className="table-subline">
                            {notice.updatedByName
                              ? `ویرایش: ${notice.updatedByName} · ${normalizeJalaliDate(notice.updatedAt || "")}`
                              : "بدون ویرایش"}
                          </small>
                          {canEditNotice(notice) && (
                              <button
                                type="button"
                                className="row-edit no-print"
                                onClick={() => startEdit(notice)}
                              >
                                ویرایش با سابقه
                              </button>
                            )}
                          {canEditDates(notice) && <button type="button" className="row-edit no-print" disabled={saving} onClick={()=>startDateEdit(notice)}>ویرایش تاریخ</button>}
                        </td>
                        <td>{notice.batchId&&<small className="table-subline">برنامهٔ {formatNumber(notices.filter(n=>n.batchId===notice.batchId).length)} قطعه‌ای · ردیف {formatNumber(notice.batchRowNo||0)}</small>}{injectionStatusLabels[notice.status as keyof typeof injectionStatusLabels] || notice.status}{(notice.previousProgramId||notice.nextProgramId)&&<small className="table-subline">شناسه: <bdi>{notice.id}</bdi>{notice.previousProgramId&&<> · نسخهٔ قبل: <bdi>{notice.previousProgramId}</bdi></>}{notice.nextProgramId&&<> · نسخهٔ بعد: <bdi>{notice.nextProgramId}</bdi></>}</small>}
                          {programActions(notice)}
                        </td>
                      </tr>
                      {notice.replacementMoldCode && (
                        <tr className="sub-row">
                          <td>
                            <span className="badge blue">قالب جایگزین</span>
                            <small className="table-subline">همان دستگاه و بازهٔ ردیف اصلی</small>
                          </td>
                          <td>
                            <b>
                              {notice.replacementMoldCode} ·{" "}
                              {activeMolds.find(
                                ([code]) => code === notice.replacementMoldCode,
                              )?.[1] || "قطعه تعریف‌شده قالب"}
                            </b>
                          </td>
                          <td>
                            {Number(notice.replacementTargetCount || 0) > 0 ? formatNumber(notice.replacementTargetCount || 0) : "ثبت نشده"}
                          </td>
                          <td>
                            {notice.replacementMaterialName || "—"}
                            <small className="table-subline">
                              {notice.replacementColorName || "بدون رنگ"}
                            </small>
                          </td>
                          <td>ثبت همراه ردیف اصلی</td>
                          <td>{injectionStatusLabels[notice.status as keyof typeof injectionStatusLabels] || notice.status}</td>
                        </tr>
                      )}
                    </Fragment>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty-cell">
                      ردیفی در این بخش وجود ندارد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="warehouse-stock-pagination" role="status">
            <span>{formatNumber(programWindow.groups.length)} از {formatNumber(programWindow.total)} برنامه · {formatNumber(visibleNotices.length)} قطعه</span>
            {visibleCount < programWindow.total && <ActionButton tone="secondary" onClick={()=>setVisibleCount(count=>count+20)}>نمایش ۲۰ برنامهٔ بعدی</ActionButton>}
          </div>
        </article>
      )}
      {injectionTab === "schedule" && (
        <section className="machine-schedule">
          {machines.map((machine) => {
            const machineRows = visibleNotices.filter(
              (notice) => notice.machineCode === machine,
            );
            return (
              <article className="panel" key={machine}>
                <div className="panel-head">
                  <div>
                    <p className="eyebrow">کارپوشه دستگاه</p>
                    <h3>{machine}</h3>
                  </div>
                  <span className="badge blue">
                    {formatNumber(machineRows.length)} ردیف
                  </span>
                </div>
                {machineRows.length ? (
                  <ul className="board-list">
                    {machineRows.slice(0, 8).map((notice) => (
                      <li key={notice.id}>
                        <span>▦</span>
                        <div>
                          <b>{notice.partName || notice.productName}</b>
                          <small>
                            {displayDigits(notice.startDate)} تا {displayDigits(notice.endDate)} ·{" "}
                            {formatNumber(notice.targetCount)} عدد · قالب:{" "}
                            {notice.moldCode || "—"} · جایگزین:{" "}
                            {notice.replacementMoldCode || "—"}
                          </small>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="board-empty">
                    برای این دستگاه برنامه‌ای ثبت نشده است.
                  </p>
                )}
              </article>
            );
          })}
        </section>
      )}
    </section>
  );
}
