"use client";
import {DraftForm,useDraftState} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {NumericInput} from '../NumericInput';
import {formatBusinessDate,formatLocalNumber,inputNumber} from '../../lib/locale-format.mjs';
import {exactQuantityDifference} from '../../lib/purchase-receipts.mjs';
import {injectionRequestColor,migrateInjectionColorDraft} from '../../lib/injection-request-color.mjs';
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
import type {FactoryUser,InjectionMaterial,InjectionMaterialRequest} from './WorkspaceTypes';
import {ProductionSupplyPanel,XLSX,loadXlsx,writeRtlWorkbook,ActionDialog,useActionDialog,DataFeedback,readApiJson,navItems,roleVisibleViews,userVisibleViews,IntegerInput,formatNumber,UserAvatar,allowedWorkflowTypes,persianDateFormatter,jalaliMonths,jalaliWeekdays,jalaliDateCache,jalaliParts,toJalaliString,normalizeJalaliDate,findGregorianDate,JalaliDatePicker,auditWarehouseTabs,auditFinanceTabs,auditPayrollTabs,auditDailyFormTabs,auditInjectionTabs,AuditRouteDirectory} from "./WorkspaceShared";
import {useMasterDefinitions,moldOptions,colorOptions} from './WorkspacePrivate';


type InjectionMaterialRequestsProps = {
  currentUser: FactoryUser;
  compact?: boolean;
  onUpdated?: (requests: InjectionMaterialRequest[]) => void;
};

export function InjectionMaterialRequestsPanel(props: InjectionMaterialRequestsProps) {
  return <InjectionMaterialRequestsForUser key={props.currentUser.id} {...props} />;
}

type InjectionReturnDeclaration={id:string;workDate:string;materialName:string;reportedBy:string;catalogItemId:string|null;kg:number;requiresUnknownLot?:boolean};

function InjectionReturnForm({row,requests,saving,onSubmit}:{
  row:InjectionReturnDeclaration;
  requests:InjectionMaterialRequest[];
  saving:boolean;
  onSubmit:(event:FormEvent<HTMLFormElement>,row:InjectionReturnDeclaration)=>void;
}){
  const weightId=useId();
  const [actualKg,setActualKg]=useDraftState(`injection:return:${row.id}`,"actualKg",row.kg);
  const [chooseUnknownLot,setChooseUnknownLot]=useDraftState(`injection:return:${row.id}`,"unknownLot",false);
  const unknownLot=Boolean(row.requiresUnknownLot||chooseUnknownLot);
  const [verified,setVerified]=useState(false);
  const validWeight=Number.isFinite(actualKg)&&actualKg>0&&actualKg<=1e9;
  const correction=validWeight&&actualKg!==row.kg;
  const candidates=validWeight&&!unknownLot?requests.flatMap(source=>{
    if(source.returnOriginId||!row.catalogItemId||source.materialCatalogItemId!==row.catalogItemId||source.materialWarehouseValid!==1||
      source.deliveryOriginalKg==null||!['delivered','in_use'].includes(source.status)||
      !Number.isFinite(source.deliveredKg)||!Number.isFinite(source.consumedKg))return [];
    const remainingKg=Number(exactQuantityDifference(source.deliveredKg,source.consumedKg));
    return remainingKg>=actualKg?[{source,remainingKg}]:[];
  }):[];
  const canVerify=validWeight&&(unknownLot?Boolean(row.catalogItemId):candidates.length>0);
  return <DraftForm draftId={`injection:return:${row.id}`} className="warehouse-form" onSubmit={event=>onSubmit(event,row)}>
    <p>{row.materialName} · گزارش {normalizeJalaliDate(row.workDate)} · {row.reportedBy}</p>
    <p>وزن اعلام‌شده: {formatLocalNumber(row.kg)} کیلوگرم</p>
    <fieldset disabled={saving}>
      <label htmlFor={weightId}>وزن واقعی برگشت (کیلوگرم)
        <NumericInput id={weightId} name="returnedKg" value={actualKg} required step="any" min={0} max={1e9}
          onChange={event=>{setActualKg(inputNumber(event.currentTarget.value));setVerified(false);}}/>
      </label>
      {row.requiresUnknownLot?<p className="form-hint">تحویل این گزارش از برگشتی بدون Lot بوده است.</p>:
        <label><input type="checkbox" name="unknownLot" checked={unknownLot} onChange={event=>{setChooseUnknownLot(event.currentTarget.checked);setVerified(false);}}/> برگشت تجمیعی با Lot نامشخص</label>}
      {unknownLot&&<p className="form-hint">مواد با Lot نامشخص به موجودی مواد اولیه اضافه می‌شوند. کسر از تحویل‌های پیشین صرفاً تسویهٔ دفتری است.</p>}
      {correction&&<label>علت اختلاف وزن<textarea name="correctionReason" required maxLength={1000}/></label>}
      {candidates.length>0&&
        <label>اصل سند تحویل و Lot<select name="materialRequestId" required defaultValue="" onChange={()=>setVerified(false)}>
          <option value="">سند و Lot واقعی را انتخاب کنید</option>
          {candidates.map(({source,remainingKg})=><option key={source.id} value={source.id}>{source.requestNo} · {source.materialLot||'Lot ثبت نشده'} · مانده {formatLocalNumber(remainingKg)} کیلوگرم</option>)}
        </select></label>}
      {canVerify&&<>
        <label><input type="checkbox" name="verified" data-no-draft required checked={verified} onChange={event=>setVerified(event.currentTarget.checked)}/> {unknownLot?'وزن و مادهٔ برگشتی را بررسی کردم؛ Lot نامشخص است.':'وزن برگشتی و سند تحویل را بررسی کردم.'}</label>
        <button className="primary" type="submit">تأیید برگشت به مواد اولیه</button>
      </>}
      {!validWeight&&<p className="form-hint">وزن واقعی مثبت وارد کنید.</p>}
      {validWeight&&!canVerify&&<p className="form-hint">{unknownLot?'شناسنامهٔ فعال ماده برای برگشت پیدا نشد.':'سند تحویل دارای مانده و هویت معتبر برای این وزن پیدا نشد.'}</p>}
    </fieldset>
  </DraftForm>;
}

function InjectionMaterialRequestsForUser({currentUser,compact=false,onUpdated}: InjectionMaterialRequestsProps) {
  const { openDialog, dialogNode } = useActionDialog();
  const { active: activeDefinitions } = useMasterDefinitions();
  const machineDefinitions = activeDefinitions("machine");
  const moldDefinitions = activeDefinitions("mold");
  const colorDefinitions = activeDefinitions("color");
  const [requests, setRequests] = useState<InjectionMaterialRequest[]>([]);
  const [returnDeclarations,setReturnDeclarations]=useState<InjectionReturnDeclaration[]>([]);
  const [returnNotice,setReturnNotice]=useState('');
  const [materials, setMaterials] = useState<InjectionMaterial[]>([]);
  const [programOptions,setProgramOptions]=useState<any[]>([]);
  const [authority,setAuthority]=useState<{userId:string;canCreate:boolean;canApprove:boolean;canReturn:boolean}|null>(null);
  const [deliveryRow,setDeliveryRow]=useState<InjectionMaterialRequest|null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [colorWeights, setColorWeights] = useState({requestedKg:'', colorWeightGrams:''});
  const colorPercent = injectionRequestColor(colorWeights.requestedKg, colorWeights.colorWeightGrams)?.colorPercent;
  const canCreate=authority?.userId===currentUser.id&&authority.canCreate;
  const canWarehouse=authority?.userId===currentUser.id&&authority.canApprove;
  const canReturn=authority?.userId===currentUser.id&&authority.canReturn;
  const load = useCallback(async () => {
    const response = await fetch("/api/injection-material-requests", {
      cache: "no-store",
    });
    const data = (await response.json()) as {
      requests?: InjectionMaterialRequest[];
      capabilities?: {canCreate:boolean;canApprove:boolean;canReturn:boolean};
      programOptions?:any[];
      materials?: InjectionMaterial[];
      returnDeclarations?:InjectionReturnDeclaration[];
      error?: string;
    };
    if (!response.ok) {
      setError(data.error || "دریافت درخواست مواد انجام نشد.");
      return;
    }
    setRequests(data.requests || []);
    setReturnDeclarations(data.returnDeclarations||[]);
    setAuthority(data.capabilities?{...data.capabilities,userId:currentUser.id}:null);
    setMaterials(data.materials || []);
    setProgramOptions(data.programOptions||[]);
    onUpdated?.(data.requests || []);
  }, [currentUser.id,onUpdated]);
  useEffect(() => {
    void load();
  }, [load]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/injection-material-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          programRowId:form.get("programRowId"),
          requestDate: form.get("requestDate"),
          machineCode: form.get("machineCode"),
          moldCode: form.get("moldCode"),
          materialItemId: form.get("materialItemId"),
          requestedKg: form.get("requestedKg"),
          colorType: form.get("colorType"),
          colorName: form.get("colorName"),
          colorCode: form.get("colorCode"),
          colorWeightGrams: form.get("colorWeightGrams"),
          softenerWeightGrams: form.get("softenerWeightGrams"),
          dryingTemperature: form.get("dryingTemperature"),
          dryingDurationHours: form.get("dryingDurationHours"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت درخواست مواد انجام نشد.");
      markFormCommitted(formElement);formElement.reset();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "ثبت درخواست مواد انجام نشد.");
    } finally {
      setSaving(false);
    }
  };
  const act = async (
    row: InjectionMaterialRequest,
    action: "approve" | "deliver" | "return-remainder",
  ) => {
    if(action==="deliver"){setDeliveryRow(row);return;}
    const suggested =
      action === "approve" ? row.requestedKg : row.deliveredKg - row.consumedKg;
    let entered = suggested;
    let dialogValues:Record<string,string>|null=null;
    if (action !== "return-remainder") {
      const values = await openDialog({
        draftId:`injection:material-request:${action}:${row.id}`,
        title:
          action === "approve"
            ? "تأیید وزن درخواست مواد"
            : "ثبت وزن تحویلی به تزریق",
        description: `${row.materialName} · Lot ${row.materialLot || "—"}`,
        confirmLabel: action === "approve" ? "تأیید وزن" : "ثبت تحویل",
        fields: [
          {
            name: "weight",
            label: "وزن (کیلوگرم)",
            type: "number",
            min: 0.001,
            step: 0.001,
            value: suggested,
            required: true,
          },
        ],
      });
      if (!values) return;
      dialogValues=values;entered = Number(values.weight);
      if (!Number.isFinite(entered) || entered <= 0) {
        setError("وزن باید عددی بزرگ‌تر از صفر باشد.");
        return;
      }
    }
    setError("");
    const response = await fetch("/api/injection-material-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        id: row.id,
        approvedKg: entered,
        deliveredKg: entered,
      }),
    });
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "عملیات درخواست مواد انجام نشد.");
      return;
    }
    markFormCommitted(dialogValues);await load();
  };
  const confirmReturn=async(event:FormEvent<HTMLFormElement>,row:InjectionReturnDeclaration)=>{
    event.preventDefault();
    if(saving||!canWarehouse)return;
    const formElement=event.currentTarget;
    const form=new FormData(formElement);
    const unknownLot=row.requiresUnknownLot||form.has('unknownLot');
    const materialRequestId=String(form.get('materialRequestId')||'');
    const returnedKg=inputNumber(form.get('returnedKg'));
    const correctionReason=String(form.get('correctionReason')||'').trim();
    if((!unknownLot&&!materialRequestId)||!form.has('verified')||!Number.isFinite(returnedKg)||returnedKg<=0)return;
    if(returnedKg!==row.kg&&!correctionReason){setError('علت اختلاف وزن را وارد کنید.');return;}
    setSaving(true);setError('');setReturnNotice('');
    try{
      const response=await operationFetch('/api/injection-material-requests',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'confirm-report-return',reportId:row.id,...(unknownLot?{returnMode:'unknown-lot'}:{materialRequestId}),returnedKg,...(correctionReason?{correctionReason}:{})}),
      },currentUser.id);
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'ثبت برگشت انجام نشد.');
      markFormCommitted(formElement);
      setReturnNotice('برگشت تأیید شد و به انبار مواد اولیه ثبت شد.');
      setReturnDeclarations(list=>list.filter(item=>item.id!==row.id));
      try{await load();}catch{setError('برگشت ثبت شد؛ فهرست را تازه کنید.');}
    }catch(error){setError(error instanceof Error?error.message:'ثبت برگشت انجام نشد.');}
    finally{setSaving(false);}
  };
  const statusLabel: Record<string, string> = {
    requested: "در انتظار تأیید انبار",
    approved: "تأییدشده",
    delivered: "تحویل تزریق",
    in_use: "در حال مصرف",
    consumed: "مصرف کامل",
    closed: "بسته / مانده برگشت",
  };
  return (
    <article
      className={`panel table-panel injection-material-panel ${compact ? "compact" : ""}`}
    >
      <div className="panel-head">
        <div>
          <h3>درخواست روزانه مواد تزریق</h3>
          <p>
            درخواست سرپرست تزریق، تأیید و تحویل انبار مواد اولیه، مصرف واقعی و
            برگشت مانده در یک زنجیره ثبت می‌شود.
          </p>
        </div>
        <span className="badge blue">
          {formatNumber(requests.length)} درخواست
        </span>
      </div>
      {deliveryRow&&<InjectionMaterialDeliveryDialog key={deliveryRow.id} row={deliveryRow} materials={materials} userId={currentUser.id} onClose={()=>setDeliveryRow(null)} onCommitted={load}/>}
      {canWarehouse&&<OperationRecovery endpoint="/api/injection-material-requests" action="confirm-report-return" userId={currentUser.id}
        title="نتیجهٔ تأیید قبلی برگشت مواد" onResolved={async result=>{if(result.status==='committed')setReturnNotice('برگشت قبلی ثبت شده است.');await load();}}/>}
      {returnNotice&&<p role="status" className="notice">{returnNotice}</p>}
      {canWarehouse&&returnDeclarations.length>0&&<section className="panel" aria-label="اعلام‌های برگشت مواد">
        <h4>اعلام‌های برگشت مواد منتظر تأیید انباردار</h4>
        {returnDeclarations.map(row=><InjectionReturnForm key={row.id} row={row} requests={requests} saving={saving} onSubmit={confirmReturn}/>)}
      </section>}
      {canCreate && (
        <DraftForm draftId="injection:material-request:new" migrateNativeDraft={migrateInjectionColorDraft} className="warehouse-form" onSubmit={submit}
          onReset={()=>setColorWeights({requestedKg:'', colorWeightGrams:''})}
          onInput={event=>{
            const field = event.target;
            if (!(field instanceof HTMLInputElement)) return;
            if (field.name !== 'requestedKg' && field.name !== 'colorWeightGrams') return;
            const {name, value} = field;
            setColorWeights(previous=>({...previous, [name]:value}));
          }}>
          <label>ردیف برنامهٔ تأییدشدهٔ تزریق<select name="programRowId" onChange={e=>{const p=programOptions.find(p=>p.id===e.target.value),f=e.currentTarget.form;if(p&&f){const machine=f.elements.namedItem("machineCode") as HTMLSelectElement|null,mold=f.elements.namedItem("moldCode") as HTMLSelectElement|null;if(machine)machine.value=p.machineCode;if(mold)mold.value=p.moldCode;}}}><option value="">انتخاب برنامه؛ درخواست قدیمیِ مستقل فقط بدون برنامهٔ متصل مجاز است</option>{programOptions.map(p=><option key={p.id} value={p.id}>{p.machineCode} · {p.partName} · {formatBusinessDate(p.startDate)} تا {formatBusinessDate(p.endDate)}</option>)}</select></label>
          <div className="fields four">
            <JalaliDatePicker
              label="تاریخ درخواست"
              name="requestDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              دستگاه
              <select name="machineCode">
                {(machineDefinitions.length
                  ? machineDefinitions.map((row) => row.name)
                  : ["60 تن", "120-1", "120-2"]
                ).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              قالب
              <select name="moldCode" required>
                <option value="">انتخاب قالب</option>
                {(moldDefinitions.length
                  ? moldDefinitions.map((row) => [row.code, row.name] as const)
                  : moldOptions
                ).map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} — {name}
                  </option>
                ))}
              </select>
            </label>
            <label>زمان خشک‌کن (ساعت)<NumericInput name="dryingDurationHours" type="number" min="0" step="0.1" placeholder="مثلاً ۳٫۵" /></label>
          </div>
          <div className="fields four">
            <label>
              ماده و Lot
              <select name="materialItemId" required>
                <option value="">انتخاب از موجودی مواد اولیه</option>
                {materials
                  .filter((item) => Number(item.currentQty) > 0)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.itemName} · {item.returnOriginId?`برگشتی بدون Lot · مرجع ${item.returnOriginId.replace(/^INJECTION-REPORT-RETURN-/,'')}`:`Lot ${item.lotNumber || "—"}`} ·{" "}
                      {formatNumber(item.currentQty)} {item.unit}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              وزن درخواستی kg
              <NumericInput
                name="requestedKg"
                type="number"
                min="0.001"
                step="0.001"
                required
              />
            </label>
            <label>
              نوع رنگ
              <select name="colorType">
                <option value="">بدون رنگ</option>
                <option>پیگمنت</option>
                <option>مستربچ</option>
                <option>نرم‌کننده</option>
              </select>
            </label>
            <label>
              رنگ
              <select name="colorName">
                <option value="">—</option>
                {(colorDefinitions.length
                  ? colorDefinitions.map((row) => row.name)
                  : colorOptions
                ).map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields four">
            <label>
              کد رنگ
              <input name="colorCode" />
            </label>
            <label>
              وزن رنگ (گرم)
              <NumericInput name="colorWeightGrams" type="number" min="0" step="any" />
            </label>
            <label htmlFor="injection-request-softener-grams">
              وزن نرم‌کننده (گرم)
              <NumericInput id="injection-request-softener-grams" name="softenerWeightGrams" type="number" min="0" step="any" />
            </label>
            <label>
              درصد نسبت به وزن مادهٔ درخواستی
              <output aria-label="درصد نسبت به وزن مادهٔ درخواستی">{colorPercent===undefined?'—':`${formatLocalNumber(colorPercent)}٪`}</output>
            </label>
            <label>
              دمای خشک‌کن °C
              <NumericInput name="dryingTemperature" type="number" min="0" step="1" />
            </label>
          </div>
          <label className="full-field">
            توضیحات
            <textarea name="notes" />
          </label>
          <div className="form-actions">
            <button className="primary" disabled={saving}>
              {saving ? "در حال ثبت…" : "ارسال درخواست به انبار"}
            </button>
          </div>
        </DraftForm>
      )}
      {error && <div className="form-error">{readableError(error)}</div>}
      <div className="responsive-table">
        <SortableTable>
          <thead>
            <tr>
              <th>ردیف</th><th>شماره / تاریخ</th>
              <th>دستگاه / قالب</th>
              <th>خشک‌کن</th>
              <th>ماده / Lot</th>
              <th>درخواست / تحویل / مصرف</th>
              <th>رنگ</th>
              <th>وضعیت</th>
              <th>عملیات</th>
            </tr>
          </thead>
          <tbody>
            {requests.length ? (
              requests.map((row,index) => (
                <tr key={row.id} data-workbench-record={row.id} tabIndex={-1}>
                  <td>{formatNumber(index+1)}</td>
                  <td>
                    <b>{<bdi dir="ltr">{row.requestNo}</bdi>}</b>
                    <small className="table-subline">
                      {displayDigits(normalizeJalaliDate(row.requestDate))}
                    </small>
                  </td>
                  <td>
                    {row.machineCode}
                    <small className="table-subline">{row.moldCode} · {moldDefinitions.find(m=>m.code===row.moldCode)?.name||row.partName}{row.programRowId?" · متصل به برنامهٔ تزریق":""}</small>
                  </td>
                  <td>{row.dryingDurationMinutes?`${formatNumber(row.dryingDurationMinutes/60)} ساعت`:"ثبت نشده"}<small className="table-subline">{formatNumber(row.dryingTemperature)} °C</small></td>
                  <td>
                    <b>{row.materialName}</b>
                    <small className="table-subline">
                      Lot {row.materialLot || "—"}
                    </small>
                  </td>
                  <td>
                    {formatNumber(row.requestedKg)} /{" "}
                    {formatNumber(row.deliveredKg)} /{" "}
                    {formatNumber(row.consumedKg)} kg
                  </td>
                  <td>
                    {row.colorType || "—"} {row.colorName || ""}
                    {row.softenerWeightGrams!=null&&<small className="table-subline">نرم‌کننده درخواستی: {formatNumber(row.softenerWeightGrams)} گرم</small>}
                    <small className="table-subline">رنگ تحویلی: {row.deliveredColorGrams==null?"نامشخص":`${formatNumber(row.deliveredColorGrams)} گرم`}</small>
                    {row.deliveredColorItemId&&<small className="table-subline">{row.deliveredColorName} · Lot {row.deliveredColorLot||"—"}</small>}
                    <small className="table-subline">
                      {row.colorPercent ? `${formatLocalNumber(row.colorPercent)}٪` : ""}
                    </small>
                  </td>
                  <td>
                    <span
                      className={`status ${["consumed", "closed"].includes(row.status) ? "done" : "active"}`}
                    >
                      {statusLabel[row.status] || row.status}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      {canWarehouse && row.status === "requested" && (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void act(row, "approve")}
                        >
                          تأیید وزن
                        </button>
                      )}
                      {canWarehouse && row.status === "approved" && (
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => void act(row, "deliver")}
                        >
                          ثبت تحویل
                        </button>
                      )}
                      {canReturn &&
                        row.status === "delivered" &&
                        row.deliveredKg > row.consumedKg && (
                          <button
                            type="button"
                            className="secondary small-action"
                            onClick={() => void act(row, "return-remainder")}
                          >
                            برگشت مانده
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={9} className="empty-cell">
                  هنوز درخواست مواد تزریق ثبت نشده است.
                </td>
              </tr>
            )}
          </tbody>
        </SortableTable>
      </div>
      {dialogNode}
    </article>
  );
}
