"use client";
import {AssemblyModuleTraceFields,type AssemblyTraceSource,type AssemblyTracePair} from '../AssemblyModuleTraceFields';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";

import {formatBusinessTime} from '../../lib/locale-format.mjs';
import {NumericInput} from '../NumericInput';
import {formatStockQuantity} from '../../lib/stock-quantity.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {effectiveModuleRate, type ModuleRate} from '../../lib/module-rate-history.mjs';
import {moduleRateBand} from './module-rate-format';
import {leakTestParts,supportActivities,supportWorkRequired,disassemblyActivity,activityProductMatches,activityProducts,commonTrocarAssembly,isSharedTrocar,isSharedTrocarLabelAttachment,sharedTrocarName} from '../../lib/production-activity.mjs';
import {RECORD_MODE_STATISTICS,canRecordIndependentStatistics,productionRecordModeForUser,isStatisticsRecord,requiresOperationalModuleEntry} from '../../lib/production-record-mode.mjs';
import {ModuleCancellationControl,ProductionRecordEditor,ProductionEditHistory,ProductionConsumptionStatus,type ProductionConsumption} from '../../sections/ProductionEdits';
import {readableError} from "../../lib/ui-feedback.mjs";
import {sortPersonnel} from "../../lib/payroll-leave.mjs";
import {Time24Picker} from '../../components/Time24Picker';
import {FormReview,focusReviewTarget,type FormIssue} from "../../components/FormReview";
import {refreshCommittedRecord} from "../../lib/form-review.mjs";
import {markFormSaved,requestFormContextChange,changeFormSelect} from "../../lib/form-context.mjs";
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { PersonnelPicker } from "../../sections/PersonnelPicker";
import { helperMinutes } from "../../lib/module-labor.mjs";
import { displayDigits } from "../../lib/display-format.mjs";
import { STAPLER_STAGES } from "../../lib/stapler-pilot.mjs";
import { isQaOwner } from "../../lib/qa-role.mjs";
import { buildModuleContext, isRetiredNewModuleOption, moduleContextWithPrintParts, moduleReturnParts, moduleWasteParts, modulePartLabel, previousModuleSources, parseReturnDetails, updateDetailRow, qualityYield } from "../../lib/module-context.mjs";
import {readyPackagingStatisticsContext,READY_PACKAGING_STATISTICS_MODULE,isLabelAttachmentModule,isReadyQualityActivity,isQualityStatisticsPersonnel,isReadyPackagingStatisticsManager} from '../../lib/ready-packaging-statistics.mjs';
import {SupportWorkFields,emptySupportWork} from '../../components/SupportWorkFields';
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  isAssemblyPersonnel,
  modulesForProduct,
} from "../../data/factory-source-data";








import type {ModuleRecord,FactoryUser,PersonnelRecord,WorkShift,CatalogProduct,BomRevision,BomLine,FormCorrection} from './WorkspaceTypes';
import {useActionDialog,IntegerInput,userCan,formatNumber,toJalaliString,JalaliDatePicker} from "./WorkspaceShared";
import {AssemblyOpeningStock,ComponentProcessing,OperationFeedback,useMasterDefinitions,scrapReasonOptions,OperationDetails,effectiveWorkMinutes} from './WorkspacePrivate';

type ForcepsStockRow = {id:string;itemName:string;lotNumber:string;sourceReference?:string;availableQty:number;unit:string};
type ForcepsStockLookup = {productName:string;retry:number;sources:ForcepsStockRow[];error:string};
type ModuleIssuePayload = { code?: string; error?: string; issues?: string[] };
type InventoryPreview = {
  inputs: Array<{ name: string; unit?: string; catalogCode?: string; sourceStage?: string; requiredQty: number; availableQty: number; shortage: number; reusable: boolean }>;
  output: string;
  outputQty: number;
  destination: string;
  issues: string[];
  operationalRecipeRevisionId?: string;
};

function moduleIssues(data: ModuleIssuePayload, fallback: string) {
  const issues = Array.isArray(data.issues) ? data.issues.filter(issue => typeof issue === 'string' && issue.trim()) : [];
  return [...new Set((issues.length ? issues : [data.error]).map(issue => readableError(issue, fallback)))];
}

export function ModuleRecordDocument({ recordId }: { recordId: string }) {
  const [record, setRecord] = useState<ModuleRecord | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const fallback = "دریافت سند ثبت ماژول انجام نشد.";
    async function load() {
      try {
        const response = await fetch("/api/module-records?" + new URLSearchParams({ recordId }), {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json() as { records?: ModuleRecord[]; error?: string };
        if (!response.ok) throw new Error(data.error || fallback);
        const [result] = data.records ?? [];
        if (result?.id !== recordId) throw new Error(fallback);
        if (!controller.signal.aborted) setRecord(result);
      } catch (loadError) {
        if (!controller.signal.aborted) setError(readableError(loadError, fallback));
      }
    }
    void load();
    return () => controller.abort();
  }, [recordId]);
  const receipt = record?.consumption;
  return (
    <section>
      <div className="welcome-row compact">
        <h1>سند ثبت ماژول</h1>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!record && !error && <p role="status">در حال دریافت سند ثبت ماژول…</p>}
      {record && (
        <article className="panel">
          <div className="panel-head">
            <div>
              <h2>{record.moduleName}</h2>
              <p>{record.productName} · {displayDigits(record.workDate)} · {record.operatorName}</p>
            </div>
            <bdi>{record.id}</bdi>
          </div>
          <OperationDetails value={record.operationDetails} />
          {receipt && (
            <>
              <p>رسید مصرف <bdi>{receipt.receiptId}</bdi></p>
              <ProductionConsumptionStatus record={record} />
              {!!receipt.allocations?.length && (
                <div className="table-wrap module-readonly-table">
                  <SortableTable className="mobile-card-table">
                    <thead><tr><th>قلم رسید</th><th>مقدار</th><th>لات</th></tr></thead>
                    <tbody>
                      {receipt.allocations.map((line, index) => (
                        <tr key={index}>
                          <td data-label="قلم رسید">{line.itemName || line.name || <bdi>{line.itemId}</bdi>}</td>
                          <td data-label="مقدار">{formatNumber(line.quantity)} {line.unit}</td>
                          <td data-label="لات"><bdi>{line.lot || "—"}</bdi></td>
                        </tr>
                      ))}
                    </tbody>
                  </SortableTable>
                </div>
              )}
            </>
          )}
        </article>
      )}
    </section>
  );
}

export function ModuleForm({
  historyLoading = false,
  historyError = "",
  onSaved,
  records,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  currentUser,
  products,
  revisions,
  bomLines,
  canRecord,
}: {
  historyLoading?: boolean;
  historyError?: string;
  onSaved: () => Promise<void>;
  records: ModuleRecord[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  bomLines: BomLine[];
  canRecord: boolean;
}) {
  const loadMoreButton=hasMore&&onLoadMore?(<div className="form-actions"><button type="button" className="secondary" disabled={loadingMore||historyLoading} onClick={onLoadMore}>{loadingMore?"در حال دریافت صفحهٔ بعد…":"دریافت صفحهٔ بعد"}</button></div>):null;
  const { openDialog, dialogNode } = useActionDialog();
  const { active: activeDefinitions } = useMasterDefinitions();
  const returnReasonOptions = activeDefinitions("scrap_reason").map(
    (row) => row.name,
  );
  const canChoosePhysicalMode=canRecordIndependentStatistics(currentUser)&&!requiresOperationalModuleEntry(currentUser);
  const operationalOnly=!canChoosePhysicalMode;
  const moduleDraftId=operationalOnly?'production-module-operational':'production-module';
  const moduleDraft=useDraftActions(moduleDraftId);
  const previousModuleDraft=useDraftActions(operationalOnly?'production-module':'');
  const previousModuleDraftKey=`bpa-module-draft-${currentUser.id}`;
  const moduleDraftKey=operationalOnly?`bpa-module-draft-operational-${currentUser.id}`:previousModuleDraftKey;
  const defaultPhysicalMode=operationalOnly||productionRecordModeForUser(currentUser)==='operational';
  const [physicalMode,setPhysicalMode]=useDraftState(moduleDraftId, "physicalMode", defaultPhysicalMode);
  useEffect(()=>{if(!moduleDraft.hydrating&&!moduleDraft.hasDraft)setPhysicalMode(defaultPhysicalMode);},[currentUser.id,defaultPhysicalMode,moduleDraft.hydrating]);
  const outdatedStatisticsDraft=operationalOnly&&!physicalMode;
  const [workDate, setWorkDate] = useDraftState(moduleDraftId, "date:workDate", () => toJalaliString(new Date()));
  const [productName, setProductName] = useDraftState(moduleDraftId, "productName", "");
  const [activityType, setActivityType] = useDraftState<"production" | "support">(moduleDraftId, "activityType", "production");
  const statisticsOnly=canChoosePhysicalMode&&!physicalMode;
  const selectedRecordMode=statisticsOnly?RECORD_MODE_STATISTICS:'operational';
  const moduleProducts = activityProducts(products,{recordMode:selectedRecordMode,includeReadyObservations:activityType==='production'});
  const productSelection=sharedTrocarName(productName)||productName;
  const commonActivity=commonTrocarAssembly(productName);
  const productChoices=moduleProducts.filter(product=>product.shared||!sharedTrocarName(product.name));
  const packagingProducts=isSharedTrocar(productSelection)&&!commonActivity
    ? moduleProducts.filter(product=>!product.shared&&!isSharedTrocar(product.name)&&sharedTrocarName(product.name)===productSelection)
    : [];
  const packagingProduct=packagingProducts.some(product=>product.name===productName)?productName:"";
  const [leakCounts,setLeakCounts]=useDraftState(moduleDraftId, "leakCounts", {canula:0,ultrasonic:0});
  const [leakTotals,setLeakTotals]=useDraftState(moduleDraftId, "leakTotals", {canula:0,ultrasonic:0});
  const [disassemblySize,setDisassemblySize]=useDraftState(moduleDraftId, "disassemblySize", "");
  const [module, setModule] = useDraftState(moduleDraftId, "module", "");
  const [activityName, setActivityName] = useDraftState(moduleDraftId, "activityName", "");
  const [supportWork,setSupportWork]=useDraftState(moduleDraftId, "supportWork", emptySupportWork);
  const [workInstruction, setWorkInstruction] = useDraftState(moduleDraftId, "workInstruction", "");
  const [printedPartCode,setPrintedPartCode]=useDraftState(moduleDraftId, "printedPartCode", "");

  const isSupportActivity = activityType === "support";
  const [personnel, setPersonnel] = useState<PersonnelRecord[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [operatorName, setOperatorName] = useDraftState(moduleDraftId, "operatorName", "");
  const [operatorPersonnelId, setOperatorPersonnelId] = useDraftState(moduleDraftId, "operatorPersonnelId", "");
  const [helpers, setHelpers] = useDraftState<Array<{ id: string; personnelId: string; startTime: string; endTime: string; downtimeMinutes: number | null }>>(moduleDraftId, "helpers", []);

  const [personnelLoadError, setPersonnelLoadError] = useState("");
  const [personnelLoading, setPersonnelLoading] = useState(true);
  const [total, setTotal] = useDraftState(moduleDraftId, "total", 0);
  const [healthy, setHealthy] = useDraftState(moduleDraftId, "healthy", 0);
  const [defectiveCount, setDefectiveCount] = useDraftState(moduleDraftId, "forcepsDefectiveCount", 0);
  const [defectiveSourceId, setDefectiveSourceId] = useDraftState(moduleDraftId, "forcepsDefectiveSourceId", "");
  const [defectiveStock, setDefectiveStock] = useState<ForcepsStockLookup | null>(null);
  const [defectiveStockRetry, setDefectiveStockRetry] = useState(0);
  const [repairRequired, setRepairRequired] = useDraftState(moduleDraftId, "repairRequired", 0);
  const [repairedCorrected, setRepairedCorrected] = useDraftState(moduleDraftId, "repairedCorrected", 0);
  const [washing, setWashing] = useDraftState(moduleDraftId, "washing", 0);
  const [previousModuleReturn, setPreviousModuleReturn] = useDraftState(moduleDraftId, "previousModuleReturn", 0);
  const [startTime, setStartTime] = useDraftState(moduleDraftId, "startTime", "07:00");
  const [endTime, setEndTime] = useDraftState(moduleDraftId, "endTime", "17:00");
  const [downtimeMinutes, setDowntimeMinutes] = useDraftState(moduleDraftId, "downtimeMinutes", 0);
  const [returnRows, setReturnRows] = useDraftState(moduleDraftId, "returnRows", [
    { part: "سایر", count: 0, reason: "سایر", detail: "" },
  ]);
  const [wasteRows, setWasteRows] = useDraftState<Array<{ part: string; count: number; reason: string; detail: string }>>(moduleDraftId, "wasteRows", []);
  const [savedId, setSavedId] = useState("");
  const [formCorrections,setFormCorrections]=useState<FormCorrection[]>([]);
  const [savedConsumption,setSavedConsumption]=useState<ProductionConsumption|null|undefined>(undefined);
  const [refreshWarning,setRefreshWarning]=useState("");
  const [draftNotice, setDraftNotice] = useState("");
  const [draftRevision, setDraftRevision] = useState(0);
  const draftForm = useRef<HTMLFormElement>(null);
  const autoRestoredContext=useRef(moduleDraft.hasDraft?{product:productName,module}:null);
  const restoringContext = useRef<{ product: string; module: string } | null>(null);
  const pendingDraftFields=useRef<{product:string;module:string;values:Record<string,unknown>}|null>(null);
  const [draftAvailable, setDraftAvailable] = useState(false);
  const [previousManualDraft,setPreviousManualDraft]=useState(false);
  useEffect(() => { try {
    setDraftAvailable(Boolean(localStorage.getItem(moduleDraftKey)));
    setPreviousManualDraft(operationalOnly&&Boolean(localStorage.getItem(previousModuleDraftKey)));
  } catch { /* best-effort: failure is intentionally ignored */ } }, [moduleDraftKey,operationalOnly,previousModuleDraftKey]);
  const [inventoryPreview, setInventoryPreview] = useState<{
    key: string; requestBody: string; result: InventoryPreview | null; issues: string[]; revisionId?: string;
  } | null>(null);
  const [previewRefresh, setPreviewRefresh] = useState(0);

  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [reviewAttempted, setReviewAttempted] = useState(false);
  const setError = (message: string) => setErrors(message ? [readableError(message)] : []);
  useEffect(()=>{if(!moduleDraft.hydrating&&module==='تست نشتی'&&!isSupportActivity){const parts=leakTestParts(productName),all=parts.reduce((n,p)=>n+leakTotals[p],0),leaks=parts.reduce((n,p)=>n+leakCounts[p],0);setTotal(all);setHealthy(Math.max(0,all-leaks));setRepairRequired(leaks);}},[module,isSupportActivity,leakTotals,leakCounts,productName,moduleDraft.hydrating]);
  const forcepsQC=module==='کنترل کیفیت'&&['PA-BF-18','PA-BF-23'].includes(products.find(p=>p.name===productName)?.code||'');
  const accountedTotal = healthy + repairRequired + (forcepsQC?defectiveCount:0);
  const countsBalanced = accountedTotal === total;
  const correctedCountValid = repairedCorrected <= healthy;
  const needsDefectiveStock = !isSupportActivity && forcepsQC && defectiveCount > 0;
  useEffect(() => {
    if (!needsDefectiveStock) return;
    const request = new AbortController();
    const load = async () => {
      let sources: ForcepsStockRow[] = [];
      let error = "";
      try {
        const response = await fetch('/api/module-records?forcepsDefectiveSources=' + encodeURIComponent(productName), {cache:'no-store', signal:request.signal});
        if (response.status === 403) {
          error = "مجوز ثبت کنترل کیفیت ماژول فورسپس را ندارید.";
        } else {
          const data = await response.json() as {sources?:ForcepsStockRow[];error?:string};
          if (!response.ok) throw new Error(data.error || "موجودی فورسپس دریافت نشد.");
          sources = data.sources || [];
        }
      } catch (reason) {
        error = readableError(reason, "موجودی فورسپس دریافت نشد.");
      }
      if (!request.signal.aborted) setDefectiveStock({productName, retry:defectiveStockRetry, sources, error});
    };
    void load();
    return () => request.abort();
  }, [needsDefectiveStock, productName, defectiveStockRetry]);
  const stockLookup = defectiveStock?.productName === productName && defectiveStock.retry === defectiveStockRetry ? defectiveStock : null;
  const hasSufficientStockRow = Boolean(stockLookup?.sources.some(row => row.availableQty >= defectiveCount));
  let defectiveStockIssue = "";
  if (needsDefectiveStock) {
    if (!stockLookup) defectiveStockIssue = "در حال بررسی موجودی فورسپس در انبار مونتاژ…";
    else if (stockLookup.error) defectiveStockIssue = stockLookup.error;
    else if (!stockLookup.sources.length) defectiveStockIssue = "برای این سایز فورسپس، موجودی آزاد قابل انتخاب در انبار مونتاژ نیست.";
    else if (!hasSufficientStockRow) defectiveStockIssue = `موجودی آزاد هیچ ردیف انبار مونتاژ برای ${formatNumber(defectiveCount)} عدد معیوب کافی نیست.`;
    else if (!stockLookup.sources.some(row => row.id === defectiveSourceId && row.availableQty >= defectiveCount)) defectiveStockIssue = "ردیف موجودی انبار مونتاژ را برای کسر تعداد معیوب انتخاب کنید.";
  }
  const yieldRate = qualityYield(healthy, total);
  const previousModuleReturnDetailTotal = returnRows.reduce(
    (sum, row) => sum + Number(row.count || 0),
    0,
  );
  const activeRevision = revisions
    .filter(
      (revision) =>
        revision.productId ===
        products.find((product) => product.name === productName)?.id,
    )
    .sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        b.revisionNo - a.revisionNo,
    )[0];
  const productModuleLines = useMemo(() => {
    if(!isSharedTrocar(productName))return bomLines.filter(line=>line.bomRevisionId===activeRevision?.id);
    const ids=new Set(products.filter(p=>activityProductMatches(p.name,productName)).map(p=>p.id));
    const revisionIds=new Set([...ids].map(id=>revisions.filter(r=>r.productId===id).sort((a,b)=>Number(b.status==='active')-Number(a.status==='active')||b.revisionNo-a.revisionNo)[0]?.id));
    return bomLines.filter(line=>revisionIds.has(line.bomRevisionId));
  }, [bomLines, activeRevision?.id,productName,products,revisions]);
  const readyStatisticsContext=useMemo(()=>{
    const context=readyPackagingStatisticsContext(products.find(product=>product.name===productName),selectedRecordMode);
    return context&&isReadyPackagingStatisticsManager(currentUser)?{...context,routes:context.routes.filter(route=>route.label===READY_PACKAGING_STATISTICS_MODULE)}:context;
  },[products,productName,selectedRecordMode,currentUser]);
  const readyPackagingStatistics=Boolean(readyStatisticsContext?.routes.length);
  const readyStatisticsHint=!module||module===READY_PACKAGING_STATISTICS_MODULE
    ? 'این ثبت فقط آمار بسته‌بندی است؛ عملیات و مصرف واقعی در بخش بسته‌بندی انجام می‌شود.'
    : forcepsQC&&defectiveCount>0?'فورسپس معیوب از ردیف منتخب انبار مونتاژ کسر می‌شود.':'این ثبت فقط آمار فعالیت و کارکرد است و گردش انبار ندارد.';
  const [flowOptions,setFlowOptions]=useState<{rateHistory?:ModuleRate[];productName:string;recordMode:string;active:boolean;fireQcSources?:Array<{id:string;healthyCount:number;workDate:string}>;strictModules?:boolean;definitionRevisionId?:string;schemaReady?:boolean;trace?:{sources:AssemblyTraceSource[];pairs:AssemblyTracePair[]};reusableSources?:Array<{itemId:string;receiptId?:string;sourceCountId?:string;moduleName:string;available:number;label:string}>;referenceOptions?:Array<{id:string;recordId?:string;itemId?:string;name:string;quantity:number;label:string}>;routes:Array<{label:string;rateIdentity?:string;title:string;group:string;parts:string[];wasteParts?:string[];definitionId?:string;kind?:string;observationOnly?:boolean;operationalInformationOnly?:boolean;requiresOperationalHolder?:boolean;references?:string[];reusePredecessor?:string;printingParts?:Array<{code:string;name:string}>}>}>({productName:'',recordMode:'',active:false,routes:[]});
  const [flowRefresh,setFlowRefresh]=useState(0);
  const [loadedFlowRefresh,setLoadedFlowRefresh]=useState(0);
  const [flowError,setFlowError]=useState('');
  useEffect(()=>{let cancelled=false;setFlowError('');setFlowOptions(current=>current.productName===productName&&current.recordMode===selectedRecordMode?current:{productName,recordMode:selectedRecordMode,active:false,routes:[]});if(!productName||isSupportActivity)return;setLoadedFlowRefresh(-1);fetch('/api/module-records?optionsFor='+encodeURIComponent(productName)+(statisticsOnly?'&recordMode='+RECORD_MODE_STATISTICS:''),{cache:'no-store'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'دریافت مسیر ماژول انجام نشد.');if(!cancelled){setFlowOptions({...d,productName,recordMode:selectedRecordMode});setLoadedFlowRefresh(flowRefresh);}}).catch(e=>{if(!cancelled)setFlowError(e.message);});return()=>{cancelled=true;};},[productName,isSupportActivity,selectedRecordMode,statisticsOnly,flowRefresh]);
  // Old-product routes must never drive selection during the new product's render.
  const productFlowOptions=flowOptions.productName===productName&&flowOptions.recordMode===selectedRecordMode?flowOptions:null;
  const selectedRoute=productFlowOptions?.routes.find(r=>r.label===module);
  // A legacy draft has no identity (null) and needs review. Only a fresh selection
  // made before the server responded ("") may pick up the first returned identity.
  const [previewIdentity,setPreviewIdentity]=useDraftState<string|null>(moduleDraftId,"rateIdentity",null);
  const routeIdentity=selectedRoute?.rateIdentity;
  useEffect(()=>{
    if(!moduleDraft.hydrating && previewIdentity==="" && routeIdentity && loadedFlowRefresh===flowRefresh)
      setPreviewIdentity(routeIdentity);
  },[moduleDraft.hydrating,previewIdentity,routeIdentity,loadedFlowRefresh,flowRefresh,setPreviewIdentity]);
  const refreshFlow=()=>{
    setInventoryPreview(null);
    setFlowRefresh(n=>n+1);
  };
  const reviewingRoute=!isSupportActivity && !!module && (
    loadedFlowRefresh!==flowRefresh || !routeIdentity || previewIdentity!==routeIdentity
  );
  const selectedDefinition=selectedRoute?.definitionId?selectedRoute:undefined;
  const assemblyObservation=statisticsOnly&&Boolean(selectedRoute?.observationOnly);
  const operationalObservation=!statisticsOnly&&Boolean(selectedRoute?.operationalInformationOnly&&(selectedRoute.observationOnly||module==='چاپ قطعات'));
  const capturePrintedPart=!isSupportActivity&&module==='چاپ قطعات'&&(statisticsOnly||operationalObservation);
  useEffect(()=>{
    const pending=pendingDraftFields.current;
    if(!pending||pending.product!==productName||pending.module!==module||!productFlowOptions?.active)return;
    for(const [name,value] of Object.entries(pending.values)){
      const field=draftForm.current?.elements.namedItem(name);
      if(field instanceof HTMLSelectElement){const values=Array.isArray(value)?value.map(String):[String(value??'')];for(const option of field.options)option.selected=values.includes(option.value);field.dispatchEvent(new Event('change',{bubbles:true}));}
      else if(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement){field.value=String(value??'');field.dispatchEvent(new Event('input',{bubbles:true}));}
    }
    pendingDraftFields.current=null;
  },[productFlowOptions,productName,module,repairRequired]);
  const availableModules = useMemo(() => moduleContextWithPrintParts(!statisticsOnly?productFlowOptions?.routes||[]:readyStatisticsContext?readyStatisticsContext.routes:productFlowOptions?.active?productFlowOptions.routes:buildModuleContext(modulesForProduct(productName), productModuleLines),productFlowOptions?.routes).filter(row=>!isRetiredNewModuleOption(productName,row.label)&&(!isSharedTrocar(productName)||!/بسته.?بندی/.test(row.label))&&!isSharedTrocarLabelAttachment(productName,row.label)), [statisticsOnly,productName, productModuleLines,productFlowOptions,readyStatisticsContext]);
  // Keep all route metadata for return/stock lookup. Only the fresh picker is scoped.
  const selectableModules=useMemo(()=>packagingProduct
    ? availableModules.filter(row=>/بسته.?بندی/.test(row.label)||isLabelAttachmentModule(row.label)||row.label===module)
    : availableModules,[availableModules,packagingProduct,module]);
  const moduleOptions = useMemo(() => selectableModules.map(row => row.label), [selectableModules]);
  const previewEnabled = canRecord && !!productName && !!module && moduleOptions.includes(module) && !moduleDraft.hydrating && !outdatedStatisticsDraft &&
    !isSupportActivity && !assemblyObservation && !operationalObservation && (!statisticsOnly || !!selectedDefinition) &&
    loadedFlowRefresh === flowRefresh && (productFlowOptions?.active || STAPLER_STAGES.some(stage => stage.name === module));
  const initialPreview = !Number.isSafeInteger(total) || total <= 0;
  const previewTotal = initialPreview ? 1 : total;
  const previewHealthy = initialPreview ? 1 : Math.max(0, Math.min(healthy, previewTotal));
  const previewKey = JSON.stringify([productName,module,selectedRecordMode,productFlowOptions?.definitionRevisionId,previewTotal,previewHealthy,wasteRows,previewRefresh,draftRevision,flowRefresh]);
  const previewBody = useCallback((values: FormData) => JSON.stringify({
    action: 'preview-inventory', productName, moduleName: module, totalCount: previewTotal, healthyCount: previewHealthy, wasteRows,
    recordMode: selectedRecordMode, definitionRevisionId: productFlowOptions?.definitionRevisionId,
    referenceSources: (selectedDefinition?.references || []).map(name => {
      const option = productFlowOptions?.referenceOptions?.find(ref => ref.id === values.get('moduleReference:'+name));
      return {name, recordId: option?.recordId, itemId: option?.itemId};
    }),
    ...(selectedRoute?.requiresOperationalHolder ? {operationalHolderItemId: values.get('operationalHolderItemId')} : {}),
    reusableHolderItemId: values.get('reusableHolderItemId'), tracePairIds: values.getAll('tracePairIds'), traceRepairPairIds: values.getAll('traceRepairPairIds'),
  }), [productName,module,previewTotal,previewHealthy,wasteRows,selectedRecordMode,productFlowOptions,selectedDefinition,selectedRoute]);
  useEffect(() => {
    if (!previewEnabled) return;
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      if (!draftForm.current) return;
      const requestBody = previewBody(new FormData(draftForm.current));
      try {
        const response = await fetch('/api/module-records', {
          method: 'POST', headers: {'Content-Type':'application/json'}, body: requestBody, signal: request.signal,
        });
        const data = await response.json() as ModuleIssuePayload & {preview?: InventoryPreview};
        if (request.signal.aborted) return;
        const result = data.preview ?? null;
        const reportedIssues = result?.issues ?? [];
        const issues = response.ok && result ? reportedIssues : [...reportedIssues, ...moduleIssues(data, 'پیش‌نمایش دریافت نشد.')];
        setInventoryPreview({key:previewKey,requestBody,result,issues,revisionId:response.ok ? result?.operationalRecipeRevisionId : undefined});
      } catch (reason) {
        if (!request.signal.aborted) setInventoryPreview({key:previewKey,requestBody,result:null,issues:[readableError(reason, 'پیش‌نمایش دریافت نشد.')]});
      }
    }, initialPreview ? 0 : 180);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [previewEnabled,previewKey,previewBody,initialPreview]);
  const currentPreview = previewEnabled && inventoryPreview?.key === previewKey ? inventoryPreview : null;
  const previewLoading = previewEnabled && !currentPreview;
  const visiblePreviewIssues = [...new Set(currentPreview?.issues ?? [])].filter(issue => !errors.includes(issue));
  const refreshPreviewSources = (event: FormEvent<HTMLFormElement>) => {
    const field = event.target;
    if (field instanceof HTMLSelectElement && (field.name.startsWith('moduleReference:') || ['operationalHolderItemId','reusableHolderItemId','tracePairIds','traceRepairPairIds'].includes(field.name))) {
      setErrors([]);
      setPreviewRefresh(value => value + 1);
    }
  };
  const previousSources = useMemo(() => previousModuleSources(module, availableModules, productModuleLines), [module, availableModules, productModuleLines]);
  const previousParts = useMemo(() => moduleReturnParts(module, availableModules, productModuleLines), [module, availableModules, productModuleLines]);
  const ownParts = moduleWasteParts(productName,module,availableModules);
  const observationWaste=Boolean(availableModules.find(row=>row.label===module)?.wasteParts?.length);
  const printingParts=availableModules.find(row=>row.label===module)?.printingParts||[];
  const actualMinutes = effectiveWorkMinutes(
    startTime,
    endTime,
    downtimeMinutes,
  );
  const performanceStandard = effectiveModuleRate(productFlowOptions?.rateHistory, productName, availableModules.find(row => row.label === module), workDate);
  const performanceOutput = healthy;
  const effectiveHours = actualMinutes / 60;
  const expectedMinimum = performanceStandard
    ? performanceStandard.minPerHour * effectiveHours
    : 0;
  const expectedMaximum = performanceStandard
    ? performanceStandard.maxPerHour * effectiveHours
    : 0;
  const performanceResult =
    helpers.length > 0
      ? "نیازمند استاندارد تیمی"
      : !performanceStandard
      ? "استاندارد تعریف نشده"
      : !actualMinutes
      ? "ثبت ساعت مفید لازم است"
      : performanceOutput < expectedMinimum
        ? "کمتر از حداقل"
        : performanceOutput > expectedMaximum
          ? "بالاتر از حداکثر"
          : "داخل بازه";

  const reviewIssues:FormIssue[]=[];
  if(outdatedStatisticsDraft)reviewIssues.push({target:'module-work',message:'این پیش‌نویس مربوط به ثبت آمار است و به گردش انبار تبدیل نمی‌شود. پس از بررسی، پیش‌نویس را پاک کنید و ثبت عملیاتی تازه انجام دهید.'});
  if(operationalOnly&&!isSupportActivity&&productName&&(!productFlowOptions||!moduleOptions.includes(module)))reviewIssues.push({target:'module-work',message:'مسیر عملیاتی مصوب همین محصول را انتخاب کنید.'});
  if(selectedDefinition&&productFlowOptions?.schemaReady===false)reviewIssues.push({target:'module-work',message:'ساختار ثبت مصرف مستقیم هنوز نصب نشده است؛ ثبت متوقف است.'});
  if(productFlowOptions?.strictModules&&module&&!moduleOptions.includes(module))reviewIssues.push({target:'module-work',message:'تعریف ماژول تغییر کرده؛ انتخاب ماژول را بازبینی کنید. اطلاعات فرم حفظ شده است.'});
  if(flowError&&!isSupportActivity&&!readyPackagingStatistics)reviewIssues.push({target:'module-work',message:flowError});
  if(personnelLoading)reviewIssues.push({target:"module-work",message:"منتظر دریافت فهرست پرسنل و شیفت‌ها بمانید."});
  if(personnelLoadError)reviewIssues.push({target:"module-work",message:personnelLoadError});
  if(!operatorName)reviewIssues.push({target:"module-work",message:"پرسنل اصلی را انتخاب کنید."});
  if(isSupportActivity?!activityName:!productName||!module)reviewIssues.push({target:"module-work",message:isSupportActivity?"فعالیت جانبی را انتخاب کنید.":"محصول و ماژول همان محصول را انتخاب کنید."});
  if(actualMinutes<=0)reviewIssues.push({target:"module-time",message:"ساعت شروع، پایان و توقف باید کارکرد مفید بیشتر از صفر ایجاد کنند."});
  for(const [index,row] of helpers.entries()){
    if(!row.personnelId){reviewIssues.push({target:"module-work",message:`پرسنل نفر کمکی ${index+1} را انتخاب کنید یا ردیف خالی را حذف کنید.`});continue;}
    try{helperMinutes({...row,startTime:row.startTime||startTime,endTime:row.endTime||endTime,downtimeMinutes:row.downtimeMinutes??downtimeMinutes},{startTime,endTime});}catch(reason){reviewIssues.push({target:"module-work",message:`نفر کمکی ${index+1}: ${reason instanceof Error?reason.message:"بازه کار معتبر نیست."}`});}
  }
  if(isSupportActivity&&disassemblyActivity(activityName)&&!disassemblySize)reviewIssues.push({target:"module-work",message:"سایز قطعهٔ دمونتاژ را انتخاب کنید."});
  const hasSupportWork=Boolean(supportWork.partName||supportWork.quantity||supportWork.size||supportWork.productName);
  if(isSupportActivity&&(supportWorkRequired(activityName)||hasSupportWork)&&(!supportWork.partName.trim()||!supportWork.size.trim()||!Number.isSafeInteger(supportWork.quantity)||supportWork.quantity<=0))reviewIssues.push({target:'module-work',message:'نام قطعه، تعداد صحیح مثبت و سایز فعالیت جانبی را تکمیل کنید.'});
  if(capturePrintedPart&&!printingParts.some(p=>p.code===printedPartCode))reviewIssues.push({target:'module-counts',message:'قطعهٔ آمار چاپ را از فهرست مصوب انتخاب کنید.'});
  if(!isSupportActivity&&module==='تست نشتی')for(const part of leakTestParts(productName))if(leakCounts[part]>leakTotals[part])reviewIssues.push({target:'module-counts',message:`نشتی ${part==='canula'?'کانولا':'اولتراسونیک'} بیشتر از تعداد کل همان قطعه است.`});
  if(!isSupportActivity){
    if(!countsBalanced)reviewIssues.push({target:"module-counts",message:forcepsQC?"جمع سالم، تعمیری و معیوب باید برابر تعداد کل باشد.":"جمع سالم و تعمیری باید برابر تعداد کل باشد."});
    if(defectiveStockIssue)reviewIssues.push({target:'module-defective-stock',message:defectiveStockIssue});
    if(!correctedCountValid)reviewIssues.push({target:"module-counts",message:"تعمیری اصلاح‌شده زیرمجموعه سالم است و نباید بیشتر از آن باشد."});
    if(previousModuleReturnDetailTotal!==previousModuleReturn||returnRows.some(row=>row.count>0&&!previousParts.includes(row.part)))reviewIssues.push({target:"module-returns",message:"جمع و قطعات مرجوعی را با تعداد مرجوعی و مرحله قبل تطبیق دهید."});
    if(wasteRows.some(row=>!ownParts.includes(row.part)||!Number.isSafeInteger(row.count)||row.count<=0))reviewIssues.push({target:"module-waste",message:"هر ردیف ضایعات باید قطعه همین ماژول و تعداد صحیح مثبت داشته باشد."});
  }

  const loadModulePersonnel = useCallback(async () => {
    setPersonnelLoading(true);
    setPersonnelLoadError("");
    try {
      const response = await fetch("/api/payroll", { cache: "no-store" });
      const data = await response.json() as { personnel?: PersonnelRecord[]; shifts?: WorkShift[]; error?: string };
      if (!response.ok) throw new Error(data.error || "فهرست پرسنل دریافت نشد.");
      setPersonnel(sortPersonnel(data.personnel || []));
      setShifts(data.shifts || []);
    } catch (error) { setPersonnelLoadError(error instanceof Error ? error.message : "فهرست پرسنل دریافت نشد."); }
    finally { setPersonnelLoading(false); }
  }, []);
  useEffect(() => { void loadModulePersonnel(); }, [loadModulePersonnel]);

  const assemblyOperators = personnel.filter(isAssemblyPersonnel);
  const readyQualityStatistics=isReadyQualityActivity(module)&&(operationalObservation||Boolean(readyStatisticsContext?.routes.some(route=>route.label===module)));
  const qualityPersonnel=personnel.filter(person=>isQualityStatisticsPersonnel(person)&&!isAssemblyPersonnel(person));
  const moduleOperators=readyQualityStatistics?[...assemblyOperators,...qualityPersonnel]:assemblyOperators;
  const clearQualityOperator=!moduleDraft.hydrating&&!readyQualityStatistics&&qualityPersonnel.some(person=>person.id===operatorPersonnelId);
  useEffect(()=>{
    if(clearQualityOperator){setOperatorPersonnelId('');setOperatorName('');}
  },[clearQualityOperator,setOperatorPersonnelId,setOperatorName]);

  useEffect(()=>{if(!moduleDraft.hydrating)autoRestoredContext.current=moduleDraft.hasDraft?{product:productName,module}:null;},[moduleDraft.hydrating]);
  useEffect(() => {
    if(moduleDraft.hydrating)return;
    if(autoRestoredContext.current?.product===productName)return;
    setProductName(current => !current || moduleProducts.some(product => product.name === current) ? current : "");
  }, [moduleProducts, productName,moduleDraft.hydrating]);

  useEffect(() => {
    if(moduleDraft.hydrating)return;
    if(autoRestoredContext.current?.product===productName&&autoRestoredContext.current?.module===module)return;
    // A queued route refresh may run after a user's selection; validate the latest value.
    if(pendingDraftFields.current?.product===productName&&!productFlowOptions?.active)return;
    if(!productFlowOptions?.strictModules)setModule(current => moduleOptions.includes(current) ? current : "");
  }, [module, moduleOptions,productFlowOptions?.strictModules,productFlowOptions?.active,productName,moduleDraft.hydrating]);


  useEffect(() => {
    if(moduleDraft.hydrating)return;
    if(autoRestoredContext.current?.product===productName&&autoRestoredContext.current?.module===module)return;
    autoRestoredContext.current=null;
    if (restoringContext.current?.product === productName && restoringContext.current?.module === module) { restoringContext.current = null; return; }
    restoringContext.current = null;
    setReturnRows([
      { part: "", count: 0, reason: "سایر", detail: "" },
    ]);
    setPreviousModuleReturn(0);
    setWasteRows([]);setLeakCounts({canula:0,ultrasonic:0});setLeakTotals({canula:0,ultrasonic:0});
  }, [productName, module,moduleDraft.hydrating]);

  const saveDraft = (form: HTMLFormElement) => {
    const values:Record<string,FormDataEntryValue|FormDataEntryValue[]> = Object.fromEntries(new FormData(form).entries());
    for(const select of form.querySelectorAll<HTMLSelectElement>('select[multiple][name]'))values[select.name]=Array.from(select.selectedOptions,option=>option.value);
    try { localStorage.setItem(
      moduleDraftKey,
      JSON.stringify({
        version: 8, workDate, rateIdentity:previewIdentity || null, printedPartCode, recordMode: statisticsOnly ? RECORD_MODE_STATISTICS : 'operational', supportWork, leakCounts, leakTotals, disassemblySize, operatorName, operatorPersonnelId, helpers, startTime, endTime, activityType, activityName, workInstruction,
        values,
        productName,
        module,
        total,
        healthy,
        repairRequired,
        repairedCorrected,
        washing,
        previousModuleReturn,
        actualMinutes,
        downtimeMinutes,
        returnRows,
        wasteRows,
      }),
    );
    setDraftAvailable(true);
    } catch { setError("ذخیره پیش‌نویس روی این دستگاه ممکن نشد؛ فرم را نبندید."); return; }
    form.dispatchEvent(new Event("bpa:form-saved", { bubbles: true }));
    setDraftNotice("پیش‌نویس روی همین دستگاه ذخیره شد؛ هنوز به سوابق تولید اضافه نشده است.");
  };

  const deleteDraft = async () => {
    const confirmed = await openDialog({
      title: "حذف پیش‌نویس این دستگاه",
      description: "پیش‌نویس ذخیره‌شده و اطلاعات واردشدهٔ همین فرم پاک می‌شوند. برای ادامه ابتدا اطلاعات لازم را ثبت یا کپی کنید.",
      confirmLabel: "حذف پیش‌نویس",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      localStorage.removeItem(moduleDraftKey);
      moduleDraft.clear();
      setDraftAvailable(false);
      draftForm.current?.dispatchEvent(new Event("bpa:form-unsaved", { bubbles: true }));
      setDraftNotice("پیش‌نویس و اطلاعات فرم پاک شدند.");
    } catch { setError("حذف پیش‌نویس روی این دستگاه ممکن نشد؛ دوباره تلاش کنید."); }
  };

  const applyDraft = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(moduleDraftKey) || "null");
      if(operationalOnly&&saved?.recordMode!=='operational')throw new Error('این پیش‌نویس مربوط به ثبت آمار است و به گردش انبار تبدیل نمی‌شود. ثبت عملیاتی تازه را جداگانه انجام دهید.');
      const savedMode=operationalOnly?'operational':productionRecordModeForUser(currentUser,saved?.recordMode);
      if (!saved || typeof saved !== "object" || !activityProducts(products,{recordMode:savedMode}).some(product => product.name === saved.productName)) throw new Error("محصول پیش‌نویس در فهرست جاری نیست؛ ابتدا تعاریف را بررسی کنید.");
      if(canChoosePhysicalMode)setPhysicalMode(savedMode==='operational');
      restoringContext.current = { product: saved.productName, module: String(saved.module || "") };
      pendingDraftFields.current={product:saved.productName,module:String(saved.module||''),values:Object.fromEntries(Object.entries(saved.values||{}).filter(([name])=>name.startsWith('trace')||name.startsWith('moduleReference:')||name==='reusableHolderItemId'))};
      setProductName(saved.productName); setModule(String(saved.module || ""));
      setPreviewIdentity(typeof saved.rateIdentity==="string" && saved.rateIdentity || null);
      if(typeof saved.workDate==="string")setWorkDate(saved.workDate);
      setPrintedPartCode(typeof saved.printedPartCode==='string'?saved.printedPartCode:"");
      const count = (value: unknown) => Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
      setTotal(count(saved.total)); setHealthy(count(saved.healthy)); setRepairRequired(count(saved.repairRequired)); setRepairedCorrected(count(saved.repairedCorrected));
      setWashing(count(saved.washing)); setPreviousModuleReturn(count(saved.previousModuleReturn)); setDowntimeMinutes(count(saved.downtimeMinutes));
      setOperatorName(String(saved.operatorName || "")); setOperatorPersonnelId(String(saved.operatorPersonnelId || ""));
      setHelpers(Array.isArray(saved.helpers) ? saved.helpers : []);
      setStartTime(String(saved.startTime || "07:00")); setEndTime(String(saved.endTime || "17:00"));
      setActivityType(saved.activityType === "support" ? "support" : "production"); setActivityName(String(saved.activityName || ""));
      setWorkInstruction(String(saved.workInstruction || ""));
      setLeakCounts({canula:count(saved.leakCounts?.canula),ultrasonic:count(saved.leakCounts?.ultrasonic)});
      setLeakTotals({canula:count(saved.leakTotals?.canula),ultrasonic:count(saved.leakTotals?.ultrasonic)});setDisassemblySize(String(saved.disassemblySize||""));
      setSupportWork(saved.supportWork||emptySupportWork());
      setReturnRows(Array.isArray(saved.returnRows) ? saved.returnRows : []); setWasteRows(Array.isArray(saved.wasteRows) ? saved.wasteRows : []);
      setInventoryPreview(null);
      window.requestAnimationFrame(() => {
        for (const [name, value] of Object.entries(saved.values || {})) {
          if(name==='printedPartCode')continue; // Controlled state survives metadata arriving after draft restore.
          const field = draftForm.current?.elements.namedItem(name);
          if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) || field.type === "hidden") continue;
          if(field instanceof HTMLSelectElement&&field.multiple&&Array.isArray(value)){for(const option of field.options)option.selected=value.includes(option.value);field.dispatchEvent(new Event('change',{bubbles:true}));continue;}
          const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, String(value ?? ""));
          field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new Event("change", { bubbles: true }));
        }
        draftForm.current?.dispatchEvent(new Event("bpa:form-saved", { bubbles: true }));
      });
      setDraftRevision(value => value + 1);
      setDraftNotice("پیش‌نویس بازیابی شد؛ پرسنل، شیفت و موجودی را پیش از ثبت بررسی کنید.");
    } catch (error) { setError(error instanceof Error ? error.message : "پیش‌نویس خوانده نشد."); }
  };

  useEffect(()=>{const form=draftForm.current;if(!form)return;const clearLegacy=()=>{try{localStorage.removeItem(moduleDraftKey);setDraftAvailable(false);}catch{/* The automatic store still reports storage errors. */}};form.addEventListener('bpa:form-draft-cleared',clearLegacy);return()=>form.removeEventListener('bpa:form-draft-cleared',clearLegacy);},[moduleDraftKey,draftRevision]);
  const restoreDraft=()=>void requestFormContextChange(draftForm.current,applyDraft);

  const clearModuleEntry=()=>{setPreviewIdentity("");setPrintedPartCode("");setLeakCounts({canula:0,ultrasonic:0});setLeakTotals({canula:0,ultrasonic:0});setTotal(0);setHealthy(0);setDefectiveCount(0);setDefectiveSourceId("");setDefectiveStock(null);setRepairRequired(0);setRepairedCorrected(0);setWashing(0);setPreviousModuleReturn(0);setReturnRows([]);setWasteRows([]);setHelpers([]);setSupportWork(emptySupportWork());setWorkInstruction("");setInventoryPreview(null);setSavedId("");setError("");setReviewAttempted(false);setDraftRevision(value=>value+1);};
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(saving||reviewingRoute)return;
    setError("");
    if(reviewIssues.length){setReviewAttempted(true);focusReviewTarget(draftForm.current,reviewIssues[0].target);return;}
    setReviewAttempted(false);
    setSaving(true);
    setSavedId("");setSavedConsumption(undefined);setRefreshWarning("");
    const form = new FormData(event.currentTarget);
    const operationalRecipeRevisionId = !statisticsOnly && !initialPreview && previewHealthy === healthy &&
      currentPreview?.requestBody === previewBody(form) ? currentPreview.revisionId : undefined;
    try {
      const response = await operationFetch("/api/module-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(statisticsOnly?{recordMode:RECORD_MODE_STATISTICS,inventoryPolicy:'if_available'}:{recordMode:'operational'}),
          ...(capturePrintedPart?{printedPart:{code:printedPartCode}}:{}),
          ...(operationalObservation&&module==='QC قفل'?{fireQcRecordId:form.get('fireQcRecordId')}:{}),
          definitionRevisionId:productFlowOptions?.definitionRevisionId,
          ...(operationalRecipeRevisionId !== undefined ? {operationalRecipeRevisionId} : {}),
          ...(selectedRoute?.requiresOperationalHolder?{operationalHolderItemId:form.get('operationalHolderItemId')}:{}),
          reusableHolderItemId:form.get('reusableHolderItemId'),
          tracePairIds:form.getAll('tracePairIds'),traceRepairPairIds:form.getAll('traceRepairPairIds'),
          traceBrandText:form.get('traceBrandText'),traceHolderSourceId:form.get('traceHolderSourceId'),traceAnvilSourceId:form.get('traceAnvilSourceId'),tracePairRows:form.get('tracePairRows'),traceReason:form.get('traceReason'),traceReplacePairIds:form.getAll('traceReplacePairIds'),
          referenceSources:(selectedDefinition?.references||[]).map(name=>{const option=productFlowOptions?.referenceOptions?.find(r=>r.id===form.get('moduleReference:'+name));return {name,recordId:option?.recordId,itemId:option?.itemId};}),
          workDate: form.get("workDate"),
          operatorUserId: operatorPersonnelId,
          operatorPersonnelId,
          helpers: helpers.map(row => ({ personnelId: row.personnelId, startTime: row.startTime || startTime, endTime: row.endTime || endTime, downtimeMinutes: row.downtimeMinutes ?? downtimeMinutes })),
          operatorName,
          shift: form.get("shift"),
          activityType,
          activityName,
          moduleName: isSupportActivity ? activityName : module,
          productName: isSupportActivity ? "" : productName,
          // This form has no work-order selection; do not invent an order ID.
          workOrder: "",
          totalCount: isSupportActivity ? 0 : total,
          healthyCount: isSupportActivity ? 0 : healthy,
          repairedCount: isSupportActivity ? 0 : repairedCorrected,
          repairPendingCount: isSupportActivity ? 0 : repairRequired,
          defectiveCount: forcepsQC?defectiveCount:0,
          defectiveSourceId: forcepsQC&&defectiveCount>0?defectiveSourceId:'',
          washingCount: isSupportActivity ? 0 : washing,
          returnedCount: isSupportActivity ? 0 : previousModuleReturn,
          startTime,
          endTime,
          actualMinutes,
          downtimeMinutes,
          downtimeReason: form.get("downtimeReason"),
          previousModuleReturnDetails: isSupportActivity ? [] : returnRows.filter(
            (row) => Number(row.count) > 0,
          ),
          wasteRows: isSupportActivity ? [] : wasteRows,
          needleType: !isSupportActivity && ["ربات سوزن","QC سوزن"].includes(module) ? form.get("needleType") : "",
          expectedRateIdentity: isSupportActivity ? undefined : previewIdentity,
          expectedRateDate: isSupportActivity || helpers.length ? undefined : performanceStandard?.effectiveFrom || "",
          performanceMinPerHour: isSupportActivity || helpers.length ? 0 : performanceStandard?.minPerHour || 0,
          performanceMaxPerHour: isSupportActivity || helpers.length ? 0 : performanceStandard?.maxPerHour || 0,
          notes: form.get("notes"),
          workInstruction,supportWork:isSupportActivity&&hasSupportWork?supportWork:undefined,jawCondition:!isSupportActivity&&["مونتاژ فک فلزی","QC مرحلهٔ نهایی"].includes(module)?form.get("jawCondition"):undefined,disassemblySize:isSupportActivity?disassemblySize:undefined,
          leakTests:!isSupportActivity&&module==='تست نشتی'?leakTestParts(productName).map(part=>({part,totalCount:leakTotals[part],leakCount:leakCounts[part]})):undefined,
          defectRows: module==='تست نشتی'?leakTestParts(productName).map(part=>({reason:part==='canula'?'نشتی کانولا':'نشتی اولتراسونیک',count:leakCounts[part]})).filter(row=>row.count>0):[],
        }),
      }, currentUser.id);
      const data = (await response.json()) as ModuleIssuePayload & {
        record?: { id?: string;consumption?:ProductionConsumption|null };
      };
      if (!response.ok) {
        if (data.code === "MODULE_RATE_STALE") refreshFlow();
        setErrors(moduleIssues(data, 'ثبت فرم انجام نشد.'));
        return;
      }
      try { localStorage.removeItem(moduleDraftKey); setDraftAvailable(false); } catch { /* best-effort: failure is intentionally ignored */ }
      markFormCommitted(draftForm.current);markFormSaved(draftForm.current);
      setSavedId(data.record?.id || "ثبت جدید");
      setSavedConsumption(data.record?.consumption);
      setPreviewRefresh(value => value + 1);
      setRefreshWarning(await refreshCommittedRecord(onSaved));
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

  useEffect(()=>{let gone=false;void fetch("/api/form-corrections",{cache:"no-store"}).then(async r=>{if(!r.ok)return;const data=await r.json() as {corrections?:FormCorrection[]};if(!gone)setFormCorrections(data.corrections||[]);}).catch(()=>{});return()=>{gone=true;};},[savedId]);
  const requestModuleCorrection = async (record: ModuleRecord) => {
    const values = await openDialog({
      draftId:`production-correction:module:${record.id}`,
      title: "ثبت اصلاحیه فرم ماژول",
      description:
        "فرم اصلی قفل می‌ماند و اصلاحیه با تاریخ، ساعت و نام کاربر ذخیره می‌شود.",
      confirmLabel: "ثبت اصلاحیه",
      fields: [
        {
          name: "reason",
          label: "علت اصلاحیه",
          type: "textarea",
          required: true,
        },
        {
          name: "details",
          label: "شرح مقدار یا اطلاعات صحیح",
          type: "textarea",
        },
      ],
    });
    if (!values?.reason.trim()) return;
    const response = await fetch("/api/form-corrections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceType: "module",
        sourceId: record.id,
        reason: values.reason,
        correctionData: { details: values.details },
      }),
    });
    const data = (await response.json()) as { error?: string; corrections?: FormCorrection[] };
    if (!response.ok) {
      setError(data.error || "ثبت اصلاحیه انجام نشد.");
      return;
    }
    if(data.corrections)setFormCorrections(data.corrections);markFormCommitted(values);setSavedId("اصلاحیه با سابقه ثبت شد");
    window.setTimeout(() => setSavedId(""), 4000);
  };

  if (!canRecord) return (
    <section className="form-page module-readonly">
      <AssemblyOpeningStock />
      <ComponentProcessing />
      <OperationRecovery endpoint="/api/module-records" userId={currentUser.id} canCancel={false} onResolved={onSaved} />
      <div className="welcome-row compact"><div><p className="eyebrow">{userCan(currentUser,'module','edit')?'گزارش و ویرایش سوابق ماژول':'ثبت آمار ماژول · فقط مشاهده'}</p><h1>گزارش آمار ماژول</h1><p className="muted">{userCan(currentUser,'module','edit')?'ویرایش سوابق با حفظ تاریخچه فعال است؛ ثبت تازه برای این نقش غیرفعال است.':'نقش شما فقط اجازهٔ مشاهده دارد؛ ثبت و ویرایش برای این نقش غیرفعال است.'}</p></div><span className="draft-chip">{userCan(currentUser,'module','edit')?'● ویرایش با مجوز':'● فقط مشاهده'}</span></div>
      <div className="notice"><div className="pulse" /><span>ثبت تازه برای این نقش بسته است؛ ویرایش سوابق فقط با مجوز ویرایش همین بخش فعال است.</span></div>
      <article className="panel table-panel"><div className="panel-head"><div><h3>آخرین ثبت‌های ماژول</h3><p>تاریخچهٔ قابل مشاهده برای این نقش</p></div><span className="badge blue">{historyLoading ? "در حال دریافت…" : historyError ? "دریافت ناموفق" : `${formatNumber(records.length)} ردیف`}</span></div><div className="table-wrap module-readonly-table"><SortableTable className="mobile-card-table"><thead><tr><th>تاریخ</th><th>محصول / ماژول</th><th>اپراتور</th><th>تعداد کل</th><th>سالم</th><th>شیفت</th><th>مرجوعی / ضایعات قطعات</th>{userCan(currentUser,'module','edit')&&<th>ویرایش / سابقه</th>}</tr></thead><tbody>{records.length ? records.map((record) => <tr key={record.id}><td data-label="تاریخ">{displayDigits(record.workDate)}</td><td data-label="محصول / ماژول">{record.productName} · {record.moduleName}<ModuleCancellationControl record={record} userId={currentUser.id} onSaved={onSaved}/>{isStatisticsRecord(record)&&<ProductionConsumptionStatus record={record}/>}<OperationDetails value={record.operationDetails} /></td><td data-label="اپراتور">{record.operatorName}{record.helpers?.map(helper => <small className="table-subline" key={helper.personnelId}>کمکی: {helper.name} · {formatBusinessTime(helper.startTime)} تا {formatBusinessTime(helper.endTime)} · {formatNumber(helper.actualMinutes)} دقیقه</small>)}</td><td data-label="تعداد کل">{formatNumber(record.totalCount)}</td><td data-label="سالم">{formatNumber(record.healthyCount)}</td><td data-label="شیفت">{record.shift}</td><td data-label="مرجوعی / ضایعات قطعات"><details><summary>مشاهده جزئیات</summary>{parseReturnDetails(record.previousModuleReturnDetails).map((row, i) => <p key={`return-${i}`}>مرجوعی: {row.part} · {formatNumber(row.count)} · {row.reason} {row.detail}</p>)}{(record.wasteRows || []).map((row, i) => <p key={`waste-${i}`}>ضایعات: {row.part} · {formatNumber(row.count)} · {row.reason} {row.detail}</p>)}</details></td>{userCan(currentUser,'module','edit')&&<td data-label="ویرایش / سابقه">{!record.cancellation&&<ProductionRecordEditor record={record} type="module" userId={currentUser.id} onSaved={onSaved} DatePicker={JalaliDatePicker} catalog={{products,revisions,bomLines,personnel:assemblyOperators,qualityPersonnel,shifts}}/>}<ProductionEditHistory record={record}/></td>}</tr>) : <tr><td colSpan={userCan(currentUser,'module','edit')?8:7} className="empty-cell">{historyLoading ? "در حال دریافت سوابق…" : historyError ? "دریافت سوابق ناموفق بود؛ از دکمه تلاش دوباره استفاده کنید." : "هنوز رکوردی برای نمایش وجود ندارد."}</td></tr>}</tbody></SortableTable></div>{loadMoreButton}</article>
      {dialogNode}
    </section>
  );
  return (
    <section className="form-page">
      <AssemblyOpeningStock />
      <ComponentProcessing />
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">فرم روزانه اپراتور</p>
          <h1>{operationalOnly?'ثبت عملیاتی ماژول':'ثبت آمار ماژول'}</h1>
          <p className="muted">
            برای هر کار، پرسنل اصلی و در صورت نیاز نفرات کمکی را مشخص کنید.
          </p>
        </div>
        <span className="draft-chip">پیش‌نویس روی این دستگاه</span>
      </div>
      {canChoosePhysicalMode&&<div role="group" aria-label="نوع ثبت جدید" className="panel">
        <p>نوع ثبت جدید</p>
        <button type="button" className="secondary" aria-pressed={!physicalMode} disabled={saving} onClick={()=>{if(physicalMode)void requestFormContextChange(draftForm.current,()=>{clearModuleEntry();setPhysicalMode(false);});}}>ثبت آمار</button>{" "}
        <button type="button" className="secondary" aria-pressed={physicalMode} disabled={saving} onClick={()=>{if(!physicalMode)void requestFormContextChange(draftForm.current,()=>{clearModuleEntry();setPhysicalMode(true);});}}>ثبت با گردش انبار</button>
        <p className="form-hint">ثبت با گردش انبار فقط برای کار جدید با موجودی واقعی و مسیر مصوب است؛ مواد مصرف و خروجی ساخته می‌شود. آمارهای قبلی را دوباره ثبت نکنید.</p>
      </div>}
      {operationalOnly&&(previousModuleDraft.hasDraft||previousManualDraft)&&<p className="notice" role="status">پیش‌نویس قبلی روی این دستگاه محفوظ است. برای جلوگیری از مصرف ناخواسته، اطلاعات آن به فرم عملیاتی منتقل نمی‌شود. ثبت تازه را در همین فرم انجام دهید.</p>}
      <div className="module-layout">
        <DraftForm draftId={moduleDraftId} key={draftRevision} ref={draftForm} className="panel module-form" onSubmit={submit} onChangeCapture={refreshPreviewSources}>
      {currentUser.id==='usr-azizi'&&<OperationRecovery endpoint="/api/module-records" userId={currentUser.id} action="cancel-own-registration" canCancel={canRecord} onResolved={onSaved}/> }
          <OperationRecovery endpoint="/api/module-records" userId={currentUser.id} onResolved={async(result)=>{
            setError("");
            if(result.status==="committed"){
              try { localStorage.removeItem(moduleDraftKey);setDraftAvailable(false); } catch { /* best-effort: failure is intentionally ignored */ }
              setTotal(0);setHealthy(0);setRepairRequired(0);setRepairedCorrected(0);setWashing(0);setPreviousModuleReturn(0);setReturnRows([]);setWasteRows([]);
            }
            if(result.status==="committed"){markFormCommitted(draftForm.current);setSavedId("ثبت بازیابی‌شده");setSavedConsumption(undefined);try{const response=await fetch("/api/module-records"),data=await response.json();if(response.ok)setSavedConsumption(data.records?.find((record:ModuleRecord)=>record.id===result.documentId)?.consumption);}catch{ /* best-effort: failure is intentionally ignored */ }setRefreshWarning(await refreshCommittedRecord(onSaved));}
            else await onSaved();
          }} />
          {savedId&&<div className="module-save-receipt" role="status"><strong>فرم ثبت شد · {savedId}</strong>{statisticsOnly&&(savedConsumption!==undefined?<ProductionConsumptionStatus record={{consumption:savedConsumption}}/>:<p>وضعیت مصرف را از رسید موجود در سوابق بررسی کنید.</p>)}{refreshWarning&&<p>{refreshWarning}</p>}</div>}
          {!forcepsQC && errors.length > 0 && <div className="form-error" role="alert"><ul>{errors.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
          <div role={reviewAttempted && reviewIssues.length > 0 ? 'alert' : undefined}><FormReview issues={reviewIssues} formRef={draftForm} busy={saving}/></div>
          {!statisticsOnly&&<p className="form-hint">{forcepsQC&&defectiveCount>0?'فورسپس معیوب از ردیف منتخب انبار مونتاژ کسر می‌شود.':isSupportActivity?'فعالیت جانبی و نفرـساعت ثبت می‌شود؛ گردش موجودی ندارد.':operationalObservation?'این فعالیت اطلاعاتی تعداد و کارکرد را ثبت می‌کند و گردش انبار ندارد.':selectedRoute?.operationalInformationOnly?'این عملیات اطلاعاتی خروجی انبار ندارد؛ کارکرد و نتیجه ثبت می‌شود.':'در مسیرهای دارای گردش انبار، مصرف، خروجی سالم و کارکرد ثبت می‌شود. کمبود موجودی ثبت را متوقف می‌کند.'}</p>}
          {statisticsOnly&&<p className="form-hint">{forcepsQC&&defectiveCount>0?'فورسپس معیوب از ردیف منتخب انبار مونتاژ کسر می‌شود و کمبود موجودی ثبت را متوقف می‌کند.':readyPackagingStatistics?readyStatisticsHint:assemblyObservation?'فقط آمار مرحله ثبت می‌شود و گردش انبار ندارد.':selectedDefinition?selectedDefinition.kind==='qc'?'این آزمون کنترل کیفیت فقط نتیجه و مرجع را ثبت می‌کند و مصرف یا خروجی موجودی ندارد.':'ورودی‌های مستقیم همین ماژول مصرف و خروجی نیمه‌ساخته ثبت می‌شود؛ کمبود موجودی ثبت را متوقف می‌کند و مقدار کسری نمایش داده می‌شود.':'اگر مواد کافی باشد، مصرف واقعی هم ثبت می‌شود؛ در صورت کمبود فقط آمار ذخیره می‌شود.'}</p>}
          <fieldset disabled={saving} className="module-fields">
          {draftNotice && <div className="notice" role="status">{draftNotice}</div>}
          {draftAvailable && <div className="notice module-draft-actions"><span>پیش‌نویس ذخیره‌شده دارید.</span> <button type="button" className="secondary" onClick={restoreDraft}>بازیابی پیش‌نویس</button> <button type="button" className="secondary red-text" onClick={() => void deleteDraft()}>حذف پیش‌نویس</button></div>}
          {personnelLoading && <p role="status">در حال دریافت پرسنل و شیفت‌ها…</p>}
          <div className="form-section-head" data-review-target="module-work" tabIndex={-1}>
            <span>۱</span>
            <div>
              <h3>مشخصات کار</h3>
              <p>ماژول انجام‌شده را انتخاب کنید.</p>
            </div>
          </div>
          <div className="fields four">
            <JalaliDatePicker
              label="تاریخ"
              name="workDate"
              value={workDate}
              onChange={setWorkDate}
            />
            <label>
              نوع ثبت
              <select
                data-form-context="true" name="activityType"
                value={activityType}
                onChange={(event) => {
                  const next = event.target.value as "production" | "support";
                  void changeFormSelect(event,activityType,()=>{clearModuleEntry();setActivityType(next);if(next==="production")setActivityName("");});
                }}
              >
                <option value="production">تولید مستقیم محصول</option>
                <option value="support">فعالیت جانبی / پشتیبان</option>
              </select>
            </label>
            {productFlowOptions?.strictModules&&productFlowOptions.definitionRevisionId&&<><button type="button" className="secondary" onClick={refreshFlow}>تازه‌سازی تعریف و مراجع ماژول</button><p className="form-hint">ورودی‌های مستقیم همین ماژول مصرف و خروجی نیمه‌ساخته ثبت می‌شود. کسری موجودی ثبت را متوقف می‌کند؛ مواد مراحل قبل دوباره مصرف نمی‌شوند.</p></>}
            {operationalObservation&&module==='QC قفل'&&<label>مرجع QC فایر سالم<select name="fireQcRecordId" required defaultValue=""><option value="">انتخاب ثبت فایر</option>{productFlowOptions?.fireQcSources?.map(source=><option key={source.id} value={source.id}>{source.id} · {source.workDate} · سالم {formatNumber(source.healthyCount)}</option>)}</select></label>}
            {(selectedDefinition?.references||[]).map(name=><label key={name}>مرجع {name}<select name={'moduleReference:'+name} required defaultValue=""><option value="">انتخاب مرجع واقعی</option>{productFlowOptions?.referenceOptions?.filter(r=>r.name===name).map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label>)}
            {(selectedRoute?.requiresOperationalHolder||selectedDefinition?.reusePredecessor)&&<label>هولدر برگشتی · ۱ عدد برای هر واحد<select name={selectedRoute?.requiresOperationalHolder?'operationalHolderItemId':'reusableHolderItemId'} defaultValue="" required><option value="">انتخاب شمارش مصوب یا رسید دمونتاژ</option>{productFlowOptions?.reusableSources?.filter(r=>r.sourceCountId||r.receiptId&&r.moduleName===(selectedDefinition?.reusePredecessor||'دمونتاژ کارتریج')).map(r=><option key={r.itemId} value={r.itemId}>{r.label}</option>)}</select><small>ضریب هولدر ماده خام در فرمول صفر می‌ماند؛ هولدر برگشتی یک‌بار به این مونتاژ منتقل می‌شود.</small></label>}
            {productFlowOptions?.trace&&module&&!isSupportActivity&&<AssemblyModuleTraceFields moduleName={module} totalCount={total} repairPendingCount={repairRequired} sources={productFlowOptions.trace.sources} pairs={productFlowOptions.trace.pairs} enabled={!saving}/>}
            {isSupportActivity ? (
              <label>
                فعالیت جانبی
                <select data-form-context="true" value={activityName} onChange={event=>void changeFormSelect(event,activityName,value=>{clearModuleEntry();setActivityName(value);})} required>
                  <option value="">انتخاب فعالیت</option>
                  {supportActivities.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
            ) : (
              <>
                <label>
                  محصول
                  <select
                    aria-label="محصول" value={productSelection}
                    data-form-context="true"
                    onChange={event=>void changeFormSelect(event,productSelection,value=>{clearModuleEntry();setProductName(value);setModule("");})}
                    required
                  >
                    <option value="">انتخاب محصول</option>
                    {productChoices.map(product=><option key={product.id} value={product.name}>{product.code==="BPO-12"?"تروکار اپتیک":commonTrocarAssembly(product.name)?'مشترک '+displayDigits(product.name):product.name}</option>)}
                  </select>
                </label>
                {!!packagingProducts.length&&<label>
                  محصول بسته‌بندی
                  <select aria-label="محصول بسته‌بندی" value={packagingProduct} data-form-context="true"
                    onChange={event=>void changeFormSelect(event,packagingProduct,value=>{clearModuleEntry();setProductName(value||productSelection);setModule("");})}>
                    <option value="">ثبت ماژول مشترک</option>
                    {packagingProducts.map(product=><option key={product.id} value={product.name}>{product.name}</option>)}
                  </select>
                </label>}
              </>
            )}
            <PersonnelPicker label={readyQualityStatistics?'نفر کنترل کیفیت':'پرسنل'} value={operatorPersonnelId} people={moduleOperators}
              disabled={saving || personnelLoading || Boolean(personnelLoadError)}
              unavailable={helpers.map(row => row.personnelId)}
              onChange={id => { setOperatorPersonnelId(id); setOperatorName(moduleOperators.find(person => person.id === id)?.fullName || ""); }} />
            <small className="form-hint">{readyQualityStatistics?'نفر انجام‌دهندهٔ کنترل را از فهرست پرسنل فعال انتخاب کنید.':`${formatNumber(assemblyOperators.length)} نفر فعال در مونتاژ، بسته‌بندی و سرپرستی تولید؛ نام و کد پرسنلی قابل جست‌وجو است.`}</small>
            <label>
              شیفت
              <select name="shift" defaultValue={shifts.find((shift) => Boolean(shift.isActive))?.code || "1"}>
                {shifts.filter((shift) => Boolean(shift.isActive)).map((shift) => <option value={shift.code} key={shift.id}>{shift.name} · {formatBusinessTime(shift.startTime)} تا {formatBusinessTime(shift.endTime)}</option>)}
              </select>
            </label>
          </div>
          <section className="module-helpers" aria-label="نفرات کمکی">
            <div className="panel-head"><div><h3>نفر کمکی</h3><p>اگر این کار را با هم انجام داده‌اید، نفر کمکی را اضافه کنید. تعداد تولید یک‌بار و زمان هر نفر جدا حساب می‌شود.</p></div>
              <button type="button" className="secondary" disabled={saving || personnelLoading || Boolean(personnelLoadError) || helpers.length >= 20} onClick={() => setHelpers(rows => [...rows, { id: crypto.randomUUID(), personnelId: "", startTime: "", endTime: "", downtimeMinutes: null }])}>+ افزودن نفر کمکی</button>
            </div>
            {helpers.map((helper, index) => {
              const start = helper.startTime || startTime, end = helper.endTime || endTime, stop = helper.downtimeMinutes ?? downtimeMinutes;
              let minutes = 0, warning = "";
              try { minutes = helperMinutes({ startTime: start, endTime: end, downtimeMinutes: stop }, { startTime, endTime }); } catch (error) { warning = error instanceof Error ? error.message : "زمان را بررسی کنید."; }
              const update = (patch: Partial<typeof helper>) => setHelpers(rows => rows.map(row => row.id === helper.id ? { ...row, ...patch } : row));
              return <div className="module-helper-card" key={helper.id}>
                <div className="panel-head"><b>نفر کمکی {formatNumber(index + 1)}</b><button type="button" className="row-delete" aria-label={`حذف نفر کمکی ${index + 1}`} disabled={saving} onClick={() => setHelpers(rows => rows.filter(row => row.id !== helper.id))}>حذف نفر کمکی</button></div>
                <div className="fields two">
                  <PersonnelPicker label="انتخاب نفر کمکی" value={helper.personnelId} people={moduleOperators} disabled={saving}
                    unavailable={[operatorPersonnelId, ...helpers.filter(row => row.id !== helper.id).map(row => row.personnelId)]}
                    onChange={id => update({ personnelId: id })} />
                  <label>توقف نفر کمکی (دقیقه)<NumericInput type="number" min="0" step="1" value={stop || ""} disabled={saving} onChange={event => update({ downtimeMinutes: Number(event.target.value) })} /></label>
                  <div className="time-field">شروع کمک<Time24Picker label="شروع کمک" required value={start} disabled={saving} onChange={value => update({ startTime: value })} /></div>
                  <div className="time-field">پایان کمک<Time24Picker label="پایان کمک" required value={end} disabled={saving} onChange={value => update({ endTime: value })} /></div>
                </div>
                <p className={warning ? "form-error" : "form-hint"}>{warning || `کارکرد مفید نفر کمکی: ${formatNumber(minutes)} دقیقه`}</p>
              </div>;
            })}
            {helpers.length > 0 && <p className="form-hint">زمان‌های اولیه از بازه کار اصلی گرفته می‌شوند؛ اگر نفر کمکی بخشی از زمان حضور داشته، ساعت و توقف او را اصلاح کنید.</p>}
          </section>
          {!isSupportActivity && <>
            <label className="full-field">
              نام ماژول
              <select name="moduleName" value={module} data-form-context="true" onChange={event=>void changeFormSelect(event,module,value=>{clearModuleEntry();setModule(value);})} required disabled={!productName || !moduleOptions.length}>
                <option value="">{productName ? moduleOptions.length ? "انتخاب ماژول" : "برای این محصول هنوز ماژول تعریف نشده" : "ابتدا محصول را انتخاب کنید"}</option>
                {['main','packaging'].map(group=><optgroup key={group} label={group==='packaging'?'ماژول‌های بسته‌بندی':'ماژول‌های اصلی'}>{selectableModules.filter(item=>item.group===group).map(row=><option key={row.label} value={row.label}>{row.title||row.label}</option>)}</optgroup>)}
              </select>
            </label>
            {previewEnabled && <section className="inventory-preview" aria-label="پیش‌نمایش اثر ثبت" aria-busy={previewLoading}>
              <div className="panel-head">
                <h3>بررسی مصرف و موجودی</h3>
                <button type="button" className="secondary" disabled={previewLoading} onClick={() => setPreviewRefresh(value => value + 1)}>بررسی مصرف و موجودی پیش از ثبت</button>
              </div>
              <p role="status" className="form-hint">مبنای محاسبه: {formatNumber(previewTotal)} عدد{initialPreview ? ' · پیش‌نمایش اولیه' : ''}{previewLoading ? ' · در حال محاسبه…' : ''}</p>
              {visiblePreviewIssues.length > 0 && <ul role="alert" className="form-error">{visiblePreviewIssues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
              {currentPreview?.result && <>
                {currentPreview.result.inputs.length > 0 && <div className="table-wrap"><SortableTable>
                  <thead><tr><th>قلم</th><th>نیاز</th><th>قابل مصرف</th><th>کسری</th></tr></thead>
                  <tbody>{currentPreview.result.inputs.map((row,index) => <tr key={index}>
                    <td>{row.name}<small className="table-subline">
                      {row.catalogCode && <><bdi>{row.catalogCode}</bdi> · </>}
                      {row.sourceStage && <>مرحلهٔ تأمین {row.sourceStage} · </>}
                      {row.unit || 'عدد'}
                    </small></td>
                    <td>{row.reusable && row.requiredQty === 0 ? 'صفر؛ فقط ضایعات' : formatStockQuantity(row.requiredQty)}</td>
                    <td>{row.reusable && row.requiredQty === 0 ? 'ابزار گردشی' : formatStockQuantity(row.availableQty)}</td>
                    <td className={row.shortage > 0 ? 'red-text' : undefined}>{formatStockQuantity(row.shortage)}</td>
                  </tr>)}</tbody>
                </SortableTable></div>}
                {currentPreview.result.output && <p>خروجی: {currentPreview.result.output} · {formatNumber(currentPreview.result.outputQty)} عدد · {currentPreview.result.destination}</p>}
              </>}
            </section>}
            {capturePrintedPart&&<label>قطعهٔ آمار چاپ<select aria-label="قطعهٔ آمار چاپ" name="printedPartCode" value={printedPartCode} required onChange={event=>setPrintedPartCode(event.target.value)} disabled={!printingParts.length}><option value="">انتخاب قطعهٔ نیازمند چاپ</option>{printingParts.map(part=><option key={part.code} value={part.code}>{part.name} · {part.code}</option>)}</select>{!printingParts.length&&<small>فهرست قطعات مصوب هنوز آماده نیست؛ پس از دریافت آن قطعه را انتخاب کنید.</small>}</label>}
            {["ربات سوزن","QC سوزن"].includes(module) && <label>نوع سوزن<select name="needleType" required defaultValue=""><option value="" disabled>انتخاب نوع سوزن</option><option value="fire">فایر</option><option value="final">محصول نهایی</option></select></label>}
            {["مونتاژ فک فلزی","QC مرحلهٔ نهایی"].includes(module)&&<label>وضعیت فک فلزی<select name="jawCondition" required defaultValue=""><option value="">انتخاب وضعیت</option><option value="new">نو</option><option value="disassembled">دمونتاژی</option></select></label>}
            <div className="context-strip">
              <span>محصول مرتبط</span><b>{productName || "انتخاب نشده"}</b>
              <span>ماژول‌های قابل انتخاب</span><b>{formatNumber(moduleOptions.length)} مورد</b>
            </div>
          </>}
          {isSupportActivity && <div className="context-strip"><span>ثبت ساعت فعالیت</span><b>{activityName || "انتخاب نشده"}</b><span>خروجی و ضایعات تزریق</span><b>فقط در فرم تخصصی تزریق</b></div>}

          {!isSupportActivity&&commonActivity&&<p className="form-hint">تعداد را یک بار وارد کنید. خروجی این ماژول در موجودی مشترک همین محصول‌ها ثبت می‌شود.</p>}
          {!isSupportActivity&&isSharedTrocar(productName)&&!commonActivity&&<p className="form-hint">برای بسته‌بندی، محصول مشخص را از فهرست «محصول بسته‌بندی» انتخاب کنید.</p>}
          {isSupportActivity&&disassemblyActivity(activityName)&&<label>سایز قطعهٔ دمونتاژ<select name="disassemblySize" required value={disassemblySize} onChange={e=>setDisassemblySize(e.target.value)}><option value="">انتخاب سایز</option>{['5','10','12'].map(size=><option value={size} key={size}>{displayDigits(size)}</option>)}</select></label>}
          {isSupportActivity&&!disassemblyActivity(activityName)&&<SupportWorkFields value={supportWork} onChange={setSupportWork} products={moduleProducts} partNames={bomLines.map(line=>line.itemName)} activityName={activityName} required={supportWorkRequired(activityName)}/>}
          {!statisticsOnly&&!isSupportActivity&&<p className="form-hint">پیش‌تولید ماژول به برنامه یا دستور ابلاغ‌شده وابسته نیست؛ مواد از موجودی آزاد مونتاژ مصرف می‌شوند. اعلام تولید محصول نهایی همچنان از دستور تولید انجام می‌شود.</p>}
          {!isSupportActivity && module==='تست نشتی' && <section className="panel"><h3>آمار مستقل تست نشتی</h3>{leakTestParts(productName).map(part=><div className="fields three" key={part}><label>تعداد کل {part==='canula'?'کانولا':'اولتراسونیک'}<IntegerInput value={leakTotals[part]} onValueChange={value=>setLeakTotals(c=>({...c,[part]:value}))}/></label><label>نشتی {part==='canula'?'کانولا':'اولتراسونیک'}<IntegerInput value={leakCounts[part]} onValueChange={value=>setLeakCounts(c=>({...c,[part]:value}))}/></label><p>سالم: {formatNumber(Math.max(0,leakTotals[part]-leakCounts[part]))}</p></div>)}<p className="form-hint">هر ایراد با تعداد کل همان قطعه کنترل می‌شود؛ آمار پایین جمع آزمون‌هاست و موجودی جدید ایجاد نمی‌کند.</p></section>}
          {!isSupportActivity && selectedDefinition?.kind==='qc' && <p className="form-hint">این آزمون، تعداد سالم و تعمیری و نفرـساعت را ثبت می‌کند و هیچ مصرف یا خروجی موجودی ندارد.</p>}
          {!isSupportActivity && !selectedDefinition && STAPLER_STAGES.find(stage => stage.name === module)?.qualityOnly && <p className="form-hint">این عملیات، تعداد انجام‌شده و نفرـساعت را ثبت می‌کند؛ تعداد ثبت‌شده دوباره به موجودی محصول یا ماژول اضافه نمی‌شود.</p>}
          {selectedDefinition?.kind==='disassembly'&&<p className="form-hint">دمونتاژ جداگانه: هولدر مونتاژشده مصرف و هولدر فلزی قابل استفاده بازگردانده می‌شود. نصب قطعات نو در ماژول مونتاژ بعدی ثبت می‌شود.</p>}
          {!isSupportActivity && <>
          <div className="form-section-head separated">
            <span>۲</span>
            <div>
              <h3>آمار تولید</h3>
              <p>تعداد قطعات این بازه کاری را وارد کنید.</p>
            </div>
          </div>
          <div className="fields four numeric-fields">
            <label htmlFor="module-total-count">
              تعداد کل
              <IntegerInput id="module-total-count" disabled={module==='تست نشتی'} data-review-target="module-counts" value={total} onValueChange={value => {setError('');setTotal(value);}} />
            </label>
            <label className="healthy" htmlFor="module-healthy-count">
              تعداد سالم
              <IntegerInput id="module-healthy-count" disabled={module==='تست نشتی'} value={healthy} onValueChange={value => {setError('');setHealthy(value);}} />
            </label>
            <label htmlFor="module-repair-count">
              تعداد تعمیری
              <IntegerInput
                id="module-repair-count" disabled={module==='تست نشتی'}
                value={repairRequired}
                onValueChange={setRepairRequired}
              />
            </label>
            {forcepsQC&&<label htmlFor="module-defective-count">تعداد فورسپس معیوب<IntegerInput id="module-defective-count" value={defectiveCount} onValueChange={setDefectiveCount}/></label>}
            <label className="healthy" htmlFor="module-repaired-corrected-count">
              تعمیری اصلاح‌شده
              <IntegerInput
                id="module-repaired-corrected-count"
                value={repairedCorrected}
                onValueChange={setRepairedCorrected}
              />
              <small className="table-subline">زیرمجموعه تعداد سالم</small>
            </label>
            {(!operationalObservation||previousModuleReturn>0)&&<label htmlFor="module-previous-return-count">
              مرجوعی ماژول قبل
              <IntegerInput
                id="module-previous-return-count"
                value={previousModuleReturn}
                onValueChange={setPreviousModuleReturn}
              />
            </label>}
            <label htmlFor="module-washing-count">
              تعداد شست‌وشو
              <IntegerInput id="module-washing-count" value={washing} onValueChange={setWashing} />
            </label>
          </div>
          {needsDefectiveStock&&<section data-review-target="module-defective-stock" tabIndex={-1} aria-label="منبع خروج فورسپس معیوب">
            <label htmlFor="module-defective-source">ردیف موجودی انبار مونتاژ
              <select id="module-defective-source" value={defectiveSourceId} disabled={!hasSufficientStockRow} aria-describedby="module-defective-stock-status" onChange={event=>{setDefectiveSourceId(event.target.value);setError("");}}>
                <option value="">انتخاب ردیف موجودی</option>
                {stockLookup?.sources.map(source=><option key={source.id} value={source.id} disabled={source.availableQty<defectiveCount}>
                  {source.itemName} · {source.lotNumber ? `لات ${source.lotNumber}` : 'بدون لات'} · {source.sourceReference ? `حواله ${source.sourceReference}` : `ردیف ${source.id}`} · موجودی آزاد {formatNumber(source.availableQty)} {source.unit}
                </option>)}
              </select>
            </label>
            <p id="module-defective-stock-status" className="form-hint" role="status">{defectiveStockIssue}</p>
            {stockLookup&&!hasSufficientStockRow&&<button type="button" className="secondary" onClick={()=>{setError("");setDefectiveStockRetry(value=>value+1);}}>بررسی دوبارهٔ موجودی</button>}
          </section>}
          <div
            className={`balance-check ${countsBalanced && correctedCountValid ? "ok" : "bad"}`}
          >
            <span>{countsBalanced && correctedCountValid ? "✓" : "!"}</span>
            <div>
              <b>
                {countsBalanced && correctedCountValid
                  ? "تراز تعداد صحیح است"
                  : !countsBalanced
                    ? (forcepsQC?"تعداد کل باید برابر سالم + تعمیری + معیوب باشد":"تعداد کل باید برابر سالم + تعمیری باشد")
                    : "تعمیری اصلاح‌شده نمی‌تواند از تعداد سالم بیشتر باشد"}
              </b>
              <small>
                {forcepsQC&&!countsBalanced&&<>{`جمع سالم، تعمیری و معیوب ${formatNumber(accountedTotal)} و تعداد کل ${formatNumber(total)} است.`}<br/></>}
                تعمیری اصلاح‌شده داخل تعداد سالم است و دوباره به تعداد کل اضافه
                نمی‌شود. مرجوعی ماژول قبل نیز آمار مرحله قبلی است.
              </small>
            </div>
            <strong>نسبت سالم به کل {yieldRate === null ? "—" : `${yieldRate.toLocaleString("fa-IR")}٪`}</strong>
          </div>

          </>}
          <div className="form-section-head separated" data-review-target="module-time" tabIndex={-1}>
            <span>{isSupportActivity ? "۲" : "۳"}</span>
            <div>
              <h3>زمان و توقف</h3>
              <p>زمان خالص کارکرد از زمان حضور جدا ثبت می‌شود.</p>
            </div>
          </div>
          <div className="fields three">
            <div className="time-field">
              ساعت شروع
              <Time24Picker name="startTime" label="شروع کار" value={startTime} onChange={setStartTime} required/>
            </div>
            <div className="time-field">
              ساعت پایان
              <Time24Picker name="endTime" label="پایان کار" value={endTime} onChange={setEndTime} required/>
            </div>
            <label>
              کارکرد مفید (دقیقه)
              <NumericInput
                name="actualMinutes"
                type="number"
                value={actualMinutes}
                readOnly
                aria-readonly="true"
              />
              <small className="table-subline">پایان − شروع − توقف</small>
            </label>
          </div>
          <div className="fields two">
            <label>
              مدت توقف (دقیقه)
              <NumericInput
                name="downtimeMinutes"
                type="number"
                min="0"
                value={downtimeMinutes || ""}
                onChange={(event) =>
                  setDowntimeMinutes(Math.max(0, Number(event.target.value)))
                }
              />
            </label>
            <label>
              علت توقف
              <select name="downtimeReason" defaultValue="">
                <option value="">بدون توقف</option>
                <option>تنظیم دستگاه</option>
                <option>کمبود قطعه</option>
                <option>انتظار QC</option>
                <option>استراحت</option>
                <option>سایر</option>
              </select>
            </label>
          </div>
          {!isSupportActivity && <div
            className={`balance-check ${performanceResult === "داخل بازه" ? "ok" : ["کمتر از حداقل", "بالاتر از حداکثر"].includes(performanceResult) ? "bad" : ""}`}
          >
            <span>◷</span>
            <div>
              <b>ارزیابی عملکرد با ساعت مفید</b>
              <small>
                ساعت مفید: {formatNumber(actualMinutes)} دقیقه (شروع تا پایان، منهای توقف).
                {helpers.length > 0
                  ? " برای ثبت چندنفره، استاندارد تیمی یا نفرـساعت باید تأیید شود؛ ارزیابی فردی اعمال نمی‌شود. ثبت آمار و زمان نفرات مجاز است."
                  : performanceStandard
                    ? ` استاندارد: ${moduleRateBand(performanceStandard.minPerHour, performanceStandard.maxPerHour)} عدد سالم در ساعت${performanceStandard.effectiveFrom ? " از " + displayDigits(performanceStandard.effectiveFrom) : ""} · خروجی سالم: ${formatNumber(performanceOutput)} · بازهٔ اولیه پیش از سرشکن کردن استراحت روزانه: ${formatNumber(expectedMinimum)} تا ${formatNumber(expectedMaximum)}`
                    : " برای این ماژول حداقل و حداکثر تعداد سالم در یک ساعت باید تعریف شود؛ برای هر ساعت تعریف جدا لازم نیست. ثبت آمار مجاز است و بدون استاندارد قضاوت عملکرد انجام نمی‌شود."}
              </small>
            </div>
            <strong>{performanceResult}</strong>
          </div>}
          {personnelLoadError && <div className="form-error" role="alert">{readableError(personnelLoadError)} <button type="button" onClick={() => void loadModulePersonnel()}>دریافت دوباره فهرست پرسنل</button></div>}

          {!isSupportActivity && (!operationalObservation||previousModuleReturn>0||returnRows.some(row=>row.part||row.count>0||row.detail)) && <>
          <div className="form-section-head separated" data-review-target="module-returns" tabIndex={-1}>
            <span>۴</span>
            <div>
              <h3>مرجوعی ماژول قبل به تفکیک قطعه</h3>
              <p>
                قطعه معیوبی که از مرحله قبل تحویل شده است اینجا ثبت می‌شود تا
                به عملکرد ماژول فعلی نسبت داده نشود.
              </p>
            </div>
          </div>
          <p className="form-hint">{previousSources.length ? `منبع طبق BOM: ${previousSources.map(row => row.label).join("، ")}` : "قطعات ورودی همین ماژول قابل انتخاب‌اند؛ فقط قطعه معیوب تحویل‌گرفته‌شده از مرحله قبل را ثبت کنید. ترتیب مراحل از روی شماره حدس زده نمی‌شود."}</p>
          {returnRows.length ? returnRows.map((row, index) => (
            <div className="defect-row detailed" key={index}>
              <select
                value={row.part}
                aria-label={`قطعه مرجوعی ${index + 1}`}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setReturnRows(all => updateDetailRow(all, index, "part", value));
                }}
              >
                <option value="">انتخاب قطعه مرحله قبل</option>
                {previousParts.map((part) => (
                  <option key={part}>{part}</option>
                ))}
              </select>
              <IntegerInput
                value={row.count}
                onValueChange={(count) =>
                  setReturnRows((all) =>
                    all.map((item, i) =>
                      i === index ? { ...item, count } : item,
                    ),
                  )
                }
                aria-label={`تعداد مرجوعی ماژول قبل ${index + 1}`}
              />
              <select
                value={row.reason}
                aria-label={`علت مرجوعی ${index + 1}`}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setReturnRows(all => updateDetailRow(all, index, "reason", value));
                }}
              >
                {(returnReasonOptions.length
                  ? returnReasonOptions
                  : scrapReasonOptions
                ).map((reason) => (
                  <option key={reason}>{reason}</option>
                ))}
              </select>
              <input
                value={row.detail}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setReturnRows(all => updateDetailRow(all, index, "detail", value));
                }}
                placeholder="شرح دقیق عیب / محل خرابی"
              />
              <button
                type="button"
                onClick={() =>
                  setReturnRows((all) =>
                    all.filter((_, i) => i !== index),
                  )
                }
                aria-label="حذف ردیف"
              >
                ×
              </button>
            </div>
          )) : (
            <div className="form-hint">هنوز ردیف مرجوعی ثبت نشده است؛ برای افزودن ردیف روی دکمه زیر بزنید.</div>
          )}
          <div
            className={`form-hint ${previousModuleReturn === previousModuleReturnDetailTotal ? "" : "form-error"}`}
          >
            جمع جزئیات مرجوعی ماژول قبل: {formatNumber(previousModuleReturnDetailTotal)} از{" "}
            {formatNumber(previousModuleReturn)}
          </div>
          <button
            type="button"
            className="add-row"
            onClick={() =>
              setReturnRows((all) => [
                ...all,
                {
                  part: "",
                  count: 0,
                  reason: "سایر",
                  detail: "",
                },
              ])
            }
          >
            ＋ افزودن ردیف مرجوعی
          </button>
          </>}
          {!isSupportActivity && !assemblyObservation && (!operationalObservation||observationWaste||wasteRows.length>0) && <section aria-label="ضایعات قطعات ماژول" data-review-target="module-waste" tabIndex={-1}>
            <h3>ضایعات به تفکیک قطعه</h3>
            {!statisticsOnly && STAPLER_STAGES.find(stage => stage.name === module)?.inputs.filter(input => input.kind === "reusable").map(input => <p className="form-hint" key={input.name}>{input.name}: ابزار گردشی خط است؛ مصرف استاندارد صفر و کسر موجودی فقط بابت ضایعات ثبت‌شده انجام می‌شود.</p>)}
            <p className="form-hint">{observationWaste?'تعداد ضایعات تایوک و بلیستر ثبت می‌شود. گردش موجودی در فرم بسته‌بندی ثبت می‌شود.':readyPackagingStatistics?readyStatisticsHint:statisticsOnly?'ضایعات همراه آمار ثبت می‌شوند؛ مصرف واقعی فقط با مسیر معتبر و موجودی کامل، یک‌باره ثبت می‌شود.':/کلیپس/.test(productName)?'ضایعات ورودی مرحله و بلیستر، تایوک و گریدپیپر همین سایز قابل ثبت است؛ مقدار ضایعات از موجودی واقعی مونتاژ کسر می‌شود.':'هر ردیف، تعداد قطعه ضایع‌شده همین ماژول است؛ با تعداد ماژول‌های تولیدشده جمع نمی‌شود و مرجوعی مرحله قبل نیست.'}</p>
            {wasteRows.map((row, index) => <div className="defect-row detailed" key={index}>
              <select aria-label={`قطعه ضایعات ${index + 1}`} value={row.part} required onChange={event => { const value = event.currentTarget.value; setWasteRows(all => updateDetailRow(all, index, "part", value)); }}>
                <option value="">انتخاب قطعهٔ ضایعات</option>{ownParts.map(part => <option key={part} value={part}>{modulePartLabel(part,productName)}</option>)}
              </select>
              <IntegerInput aria-label={`تعداد ضایعات ${index + 1}`} value={row.count} onValueChange={value => setWasteRows(all => updateDetailRow(all, index, "count", value))} />
              <input aria-label={`علت ضایعات ${index + 1}`} placeholder="علت ضایعات" value={row.reason} onChange={event => { const value = event.currentTarget.value; setWasteRows(all => updateDetailRow(all, index, "reason", value)); }} />
              <input aria-label={`شرح ضایعات ${index + 1}`} placeholder="شرح" value={row.detail} onChange={event => { const value = event.currentTarget.value; setWasteRows(all => updateDetailRow(all, index, "detail", value)); }} />
              <button type="button" aria-label={`حذف ضایعات ${index + 1}`} onClick={() => setWasteRows(all => all.filter((_, i) => i !== index))}>×</button>
            </div>)}
            <button type="button" className="add-row" onClick={() => setWasteRows(all => [...all, { part: "", count: 0, reason: "", detail: "" }])}>افزودن ردیف ضایعات</button>
          </section>}
          <label className="full-field note-field">
            دستورالعمل کار / روش انجام
            <textarea
              name="workInstruction"
              value={workInstruction}
              onChange={(event) => setWorkInstruction(event.target.value)}
              placeholder="دستورالعمل یا شرح کار را همراه با زمان شروع و پایان ثبت کنید…"
            />
            <small className="form-hint">زمان این دستورالعمل از ساعت شروع، پایان و توقف همین فرم ثبت می‌شود.</small>
          </label>
          <label className="full-field note-field">
            توضیحات اپراتور
            <textarea
              name="notes"
              placeholder="در صورت نیاز توضیح تکمیلی بنویسید…"
            />
          </label>
          </fieldset>
          <p className="form-hint">{reviewIssues.length?`${formatNumber(reviewIssues.length)} مورد در راهنمای بالای فرم نیازمند بررسی است.`:"کنترل‌های اولیه کامل است؛ تاریخ و شیفت را بازبینی کنید."}</p>
          {reviewingRoute && <div className="form-error" role="alert">
            {flowError ? <>{flowError} <button type="button" className="secondary" onClick={refreshFlow}>تلاش دوباره</button></>
              : loadedFlowRefresh!==flowRefresh ? "در حال دریافت محصول و مرحله…"
              : !routeIdentity ? <>محصول یا مرحله در دسترس نیست. انتخاب را بازبینی کنید. <button type="button" className="secondary" onClick={refreshFlow}>تازه‌سازی</button></>
              : <>{previewIdentity?"شناسهٔ محصول یا مرحله تغییر کرده است.":"پیش‌نویس شناسهٔ معتبر ندارد."} پیش از ثبت، {productName}، {module} و نرخ روز کار را بررسی کنید.{" "}
                <button type="button" className="secondary" onClick={()=>{setPreviewIdentity(routeIdentity);setErrors([]);}}>محصول و مرحله را بررسی کردم</button></>}
          </div>}
          {forcepsQC && errors.length > 0 && <div className="form-error" role="alert"><ul>{errors.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
          <div className="form-actions">
            <button
              type="button"
              className="secondary module-draft-save"
              disabled={saving}
              onClick={(event) => saveDraft(event.currentTarget.form!)}
            >
              ذخیره پیش‌نویس
            </button>
            <button
              className="primary"
              type="submit"
              disabled={
                saving || reviewingRoute ||
                (!isSupportActivity && (!countsBalanced || !correctedCountValid || previousModuleReturnDetailTotal !== previousModuleReturn))
              }
            >
              {saving ? "در حال ذخیره…" : statisticsOnly ? "ثبت آمار" : "ثبت نهایی فرم"}
            </button>
          </div>
        </DraftForm>
        <aside className="side-summary">
          <article className="panel summary-card">
            <p className="eyebrow">خلاصه ثبت</p>
            <h3>{module}</h3>
            <dl>
              <div>
                <dt>کل تولید</dt>
                <dd>{formatNumber(total)}</dd>
              </div>
              <div>
                <dt>خروجی سالم</dt>
                <dd className="green-text">{formatNumber(healthy)}</dd>
              </div>
              <div>
                <dt>تعداد تعمیری</dt>
                <dd>{formatNumber(repairRequired)}</dd>
              </div>
              <div>
                <dt>تعمیری اصلاح‌شده</dt>
                <dd className="green-text">
                  {formatNumber(repairedCorrected)}
                </dd>
              </div>
              <div>
                <dt>مرجوعی ماژول قبل</dt>
                <dd className="red-text">
                  {formatNumber(previousModuleReturn)}
                </dd>
              </div>
              <div>
                <dt>نسبت سالم به کل</dt>
                <dd>{yieldRate === null ? "—" : `${yieldRate.toLocaleString("fa-IR")}٪`}</dd>
              </div>
            </dl>
          </article>
          <article className="panel help-card">
            <span>i</span>
            <div>
              <b>قاعده ثبت فرم</b>
              <p>
                اگر اپراتور در یک روز روی دو ماژول کار کرد، برای هر ماژول یک ثبت
                جدا ایجاد می‌کند.
              </p>
            </div>
          </article>
        </aside>
      </div>
      <article className="panel table-panel recent-records">
        <div className="panel-head">
          <div>
            <h3>سوابق ثبت‌شده</h3>
            <p>ویرایش مجاز همراه با سابقه قبل و بعد، نام کاربر و زمان تغییر ثبت می‌شود.</p>
          </div>
          <span className="badge blue">{historyLoading ? "در حال دریافت…" : historyError ? "دریافت ناموفق" : `${formatNumber(records.length)} ثبت`}</span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>ماژول</th>
                <th>اپراتور</th>
                <th>کل</th>
                <th>سالم</th>
                <th>تعمیری</th>
                <th>تعمیری اصلاح‌شده</th>
                <th>مرجوعی ماژول قبل</th>
                <th>ضایعات قطعات</th>
                <th>کارکرد واقعی</th>
                <th>ویرایش / سابقه</th>
              </tr>
            </thead>
            <tbody>
              {records.length ? (
                records.map((record) => (
                  <tr key={record.id}>
                    <td>{displayDigits(record.workDate)}</td>
                    <td>
                      <b>{record.moduleName}</b>{commonTrocarAssembly(record.productName)&&<small className="table-subline">مشترک {displayDigits(record.productName)}</small>}{isStatisticsRecord(record)&&<ProductionConsumptionStatus record={record}/>}<OperationDetails value={record.operationDetails} /><ProductionEditHistory record={record} corrections={formCorrections} sourceType="module"/>
                    </td>
                    <td>{record.operatorName}{record.helpers?.map(helper => <small className="table-subline" key={helper.personnelId}>کمکی: {helper.name} · {formatBusinessTime(helper.startTime)} تا {formatBusinessTime(helper.endTime)} · {formatNumber(helper.actualMinutes)} دقیقه</small>)}</td>
                    <td>{formatNumber(record.totalCount)}</td>
                    <td className="green-text">
                      {formatNumber(record.healthyCount)}
                    </td>
                    <td>{formatNumber(record.repairPendingCount)}</td>
                    <td>{formatNumber(record.repairedCount)}</td>
                    <td className="red-text">
                      {formatNumber(record.returnedCount)}
                      {parseReturnDetails(record.previousModuleReturnDetails).map((row, index) => <small className="table-subline" key={index}>{row.part} · {formatNumber(row.count)} · {row.reason} {row.detail}</small>)}
                    </td>
                    <td>{(record.wasteRows || []).length ? record.wasteRows!.map((row, index) => <small className="table-subline" key={index}>{row.part} · {formatNumber(row.count)} · {row.reason} {row.detail}</small>) : "—"}</td>
                    <td>{formatNumber(record.actualMinutes)} دقیقه</td>
                    <td>
                      <ModuleCancellationControl record={record} userId={currentUser.id} onSaved={onSaved}/>
                      {!record.cancellation&&(userCan(currentUser,'module','edit')?<ProductionRecordEditor record={record} type="module" userId={currentUser.id} onSaved={onSaved} DatePicker={JalaliDatePicker} catalog={{products,revisions,bomLines,personnel:assemblyOperators,qualityPersonnel,shifts}}/>:currentUser.roleTitle.includes("مدیر تولید")||isQaOwner(currentUser)||record.operatorUserId===currentUser.id?<button type="button" className="row-edit" onClick={()=>void requestModuleCorrection(record)}>ثبت اصلاحیه</button>:"—")}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={11} className="empty-cell">
                    {historyLoading ? "در حال دریافت سوابق…" : historyError ? "دریافت سوابق ناموفق بود؛ از دکمه تلاش دوباره استفاده کنید." : "هنوز فرمی ثبت نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        {loadMoreButton}
      </article>
      <OperationFeedback
        message={savedId ? "فرم با موفقیت ثبت شد" : ""}
        documentNo={savedId}
      />
      {dialogNode}
    </section>
  );
}
