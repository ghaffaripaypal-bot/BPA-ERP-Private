"use client";

import {SterileGateTimes} from '../SterileGateTimes';
import { DiagnosticReference, useDiagnosticError } from '../DiagnosticReference';
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {authorizedPrint,authorizeOutput} from '../../lib/access-output-client.mjs';

import {loadWarehouseLedgerExport} from '../../lib/warehouse-ledger-export.mjs';
import {productionConsumptionMovementLabel,readWarehouseLedgerFilters,writeWarehouseLedgerFilters,type WarehouseLedgerFilters} from '../../lib/warehouse-ledger-filters.mjs';
import {flushSync} from "react-dom";
import {formatStockQuantity} from '../../lib/stock-quantity.mjs';
import {formatBusinessDate,formatEventTime} from '../../lib/locale-format.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import {CollectionFilterStatus} from '../../components/CollectionFilterStatus';
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {permissionAllows} from "../../lib/access-policy.mjs";
import {readableError,statusText} from "../../lib/ui-feedback.mjs";
import {FormReview,focusReviewTarget} from "../../components/FormReview";
import {refreshCommittedRecord} from "../../lib/form-review.mjs";
import {markFormSaved,requestFormContextChange,changeFormSelect} from "../../lib/form-context.mjs";
import {warehouseQuantity,warehouseFormReview} from "../../lib/warehouse-form.mjs";
import {warehouseCatalog,unreceivedWarehouseItems} from '../../lib/warehouse-catalog.mjs';
import { displayDigits } from "../../lib/display-format.mjs";
import {sortOutboundLots,outboundLotSummary} from '../../lib/outbound-lot-metadata.mjs';
import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";


import {
  normalizeSelectSearch,
} from "../../lib/select-search.mjs";






import type {FactoryUser,Warehouse,WarehouseFirstReceipt,InventoryItem,InventoryCatalogItem,InventoryMovement,InventoryCardex,WarehousePermissions,WarehouseAccess,WorkflowRecord} from './WorkspaceTypes';
import {loadXlsx,writeRtlWorkbook,useActionDialog,userCan,formatNumber,toJalaliString,normalizeJalaliDate,JalaliDatePicker} from "./WorkspaceShared";
import {CatalogIdentityPanel,useMasterDefinitions,formatJalaliDateTime} from './WorkspacePrivate';
import {InjectionMaterialRequestsPanel} from './InjectionMaterialRequestsPanel';

type WarehouseSuggestion={
  id:string;sourceId:string;releaseNo:string|null;releaseStatus:string|null;target:string;kind:string;
  workDate:string;itemName:string;lotNumber:string;unit:string;quantity:number;received:number;expected:number;
};

type UnlinkedRow = {
  id:string; referenceNo:string; invoiceNo:string; movementDate:string; createdAt:string|null;
  lotNumber:string; itemName:string; unit:string; signedQuantity:number;
  linkIssue:'missing'|'invalid'; candidateCount:number;
};

function UnlinkedReview({row,warehouseId,filters,filterError,children}:{
  row:NonNullable<InventoryCardex['reconciliation']>[number]; warehouseId:string;
  filters:WarehouseLedgerFilters; filterError:string; children:React.ReactNode;
}) {
  const [page,setPage]=useState<number|null>(null);
  const [result,setResult]=useState<{movements:UnlinkedRow[];total:number}|null>(null);
  const [error,setError]=useState('');
  const pageSize=10;
  const blocked=filterError || (filters.warehouseId && filters.warehouseId!==warehouseId
    ? 'انبار فیلتر گردش با انبار کاردکس متفاوت است.' : '');
  function show(next:number|null) {
    setResult(null);
    setError('');
    setPage(next);
  }
  useEffect(()=>{
    if(page===null || blocked)return;
    const controller=new AbortController();
    const params=writeWarehouseLedgerFilters(new URLSearchParams({
      action:'unlinked-movements',reviewItemId:row.id,page:String(page),pageSize:String(pageSize),
    }),{...filters,warehouseId});
    async function read() {
      try {
        const response=await fetch('/api/warehouses?'+params,{cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!response.ok || !Array.isArray(data.movements))throw Error(data.error||'دریافت گردش‌ها انجام نشد.');
        if(!controller.signal.aborted)setResult(data);
      } catch(e) {
        if(!controller.signal.aborted)setError(readableError(e));
      }
    }
    void read();
    return ()=>controller.abort();
  },[page,blocked,filters,row.id,warehouseId]);
  return <div className="cardex-review">
    <div className="notice">
      <span>سری <bdi dir="ltr">{row.lotNumber||'ثبت نشده'}</bdi> · اختلاف اسناد {formatNumber(row.difference)} {row.unit}</span>
      <button type="button" className="secondary" aria-expanded={page!==null}
        onClick={()=>show(page===null?0:null)}>{page===null?'بررسی گردش‌های بدون پیوند':'بستن بررسی'}</button>
      {children}
    </div>
    {page!==null && <section aria-label="گردش‌های بدون پیوند" className="unlinked-review">
      <strong>گردش‌های بدون پیوند قطعی {result && !blocked && <span className="badge">{formatNumber(result.total)} گردش</span>}</strong>
      <p>این گردش‌ها با ردیف انتخابی هم‌نام و هم‌سری هستند. به این کالا نسبت داده نشده‌اند و در ماندهٔ کاردکس محاسبه نمی‌شوند.</p>
      {blocked||error ? <p role="alert" className="form-error">{blocked||error}</p> :
        !result ? <p role="status">در حال بررسی اسناد…</p> : <>
          <small>فیلترهای گردش اعمال شده‌اند · {filters.from||filters.to ? <>از {filters.from?formatBusinessDate(filters.from):'ابتدا'} تا {filters.to?formatBusinessDate(filters.to):'انتها'}</> : 'همهٔ تاریخ‌ها'}</small>
          {!result.movements.length && <p role="status">در این محدوده گردش بدون پیوندی پیدا نشد.</p>}
          {result.movements.map(m=><div className="unlinked-record" key={m.id}>
            <div><strong>{m.referenceNo?"سند":m.invoiceNo?"فاکتور":"بدون شمارهٔ سند · شناسهٔ گردش"} <bdi dir="ltr">{m.referenceNo||m.invoiceNo||m.id}</bdi></strong>
              <span>{m.itemName} · سری <bdi dir="ltr">{m.lotNumber||'ثبت نشده'}</bdi></span></div>
            <div><span>تاریخ گردش {formatBusinessDate(m.movementDate)}</span>
              <span>ثبت <time dateTime={m.createdAt||undefined}>{formatEventTime(m.createdAt)}</time></span></div>
            <div><strong><bdi dir="ltr">{m.signedQuantity>0?'+':m.signedQuantity<0?'−':''}{formatNumber(Math.abs(m.signedQuantity))}</bdi> {m.unit}</strong>
              <span>{m.linkIssue==='missing'?'شناسهٔ ردیف ثبت نشده':'شناسهٔ ردیف نامعتبر است'}{m.candidateCount>1 && ' · '+formatNumber(m.candidateCount)+' ردیف مشابه'}</span></div>
          </div>)}
          {(result.total>pageSize||page>0) && <div className="unlinked-pages">
            <button type="button" className="secondary" disabled={!page} onClick={()=>show(page-1)}>صفحهٔ قبل</button>
            <span aria-live="polite">صفحهٔ {formatNumber(page+1)} از {formatNumber(Math.ceil(result.total/pageSize))}</span>
            <button type="button" className="secondary" disabled={(page+1)*pageSize>=result.total} onClick={()=>show(page+1)}>صفحهٔ بعد</button>
          </div>}
        </>}
    </section>}
  </div>;
}

export function WarehouseView({
  currentUser,
  users,
  warehouses,
  items,
  catalogItems,
  movements,
  workflowRecords,
  accesses,
  permissions,
  onChanged,
  initialMovementType = "in",
  activeSection = "stock",
  firstReceipt = null,
  onSectionChange,
}: {
  currentUser: FactoryUser;
  users: FactoryUser[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  movements: InventoryMovement[];
  workflowRecords: WorkflowRecord[];
  catalogItems: InventoryCatalogItem[];
  accesses: WarehouseAccess[];
  permissions: WarehousePermissions;
  onChanged: (data: {
    warehouses?: Warehouse[];
    items?: InventoryItem[];
    catalogItems?: InventoryCatalogItem[];
    movements?: InventoryMovement[];
    accesses?: WarehouseAccess[];
  }) => void;
  initialMovementType?: "in" | "out" | "return";
  activeSection?: string;
  firstReceipt?: WarehouseFirstReceipt | null;
  onSectionChange?: (section:string)=>void;
}) {
  const { openDialog, dialogNode } = useActionDialog();
  const { active: activeDefinitions } = useMasterDefinitions();
  const unitDefinitions = activeDefinitions("unit");
  const movementDraftId = firstReceipt
    ? `warehouse:first-receipt:${encodeURIComponent(firstReceipt.warehouseId)}:${encodeURIComponent(firstReceipt.catalogItemId)}`
    : "warehouse:movement";
  const [draftMovementType, setMovementType] = useDraftState<"in" | "out" | "return">(movementDraftId,"type",
    initialMovementType,
  );
  const movementType = firstReceipt ? "in" : draftMovementType;
  const movementFormRef=useRef<HTMLFormElement>(null);
  const movementBusy=useRef(false);
  const [movementItemId,setMovementItemId]=useDraftState(movementDraftId,"itemId","");
  const [movementQuantity,setMovementQuantity]=useDraftState(movementDraftId,"quantity","");
  const [draftWarehouseId, setSelectedWarehouseId] = useDraftState(movementDraftId,"warehouseId","");
  const selectedWarehouseId = firstReceipt ? firstReceipt.warehouseId : draftWarehouseId;
  const [centralItemPickerOpen, setCentralItemPickerOpen] = useState(false);
  const [centralItemPickerQuery, setCentralItemPickerQuery] = useState("");
  const [draftCentralItemId, setSelectedCentralItemId] = useDraftState(movementDraftId,"centralItemId","");
  const selectedCentralItemId = firstReceipt ? firstReceipt.catalogItemId : draftCentralItemId;
  const [includeNewDraft,setIncludeNewWarehouseItem]=useDraftState(movementDraftId,"includeNew",false);
  const includeNewWarehouseItem = !firstReceipt && includeNewDraft;
  const [warehouseIdForImport, setWarehouseIdForImport] = useDraftState("warehouse:import","warehouseId","");
  const [movementError, setMovementError, movementReference] = useDiagnosticError();
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [fileHeaders, setFileHeaders] = useDraftState<string[]>("warehouse:import","headers",[]);
  const [fileRows, setFileRows] = useDraftState<string[][]>("warehouse:import","rows",[]);
  const [importMap, setImportMap] = useDraftState<Record<string, number>>("warehouse:import","mapping",{});
  const importDraftActions=useDraftActions("warehouse:import");
  const [importing, setImporting] = useState(false);
  const [stockFilters, setStockFilters] = useState({query: "", warehouseId: "all"});
  const stockQuery = stockFilters.query;
  const stockWarehouseId = warehouses.some(w => w.isActive && w.id === stockFilters.warehouseId) ? stockFilters.warehouseId : "all";
  const filterAccountRef = useRef(currentUser.id);
  const filterScopeKey = JSON.stringify(warehouses.filter(w => w.isActive).map(w => w.id).sort());
  const writeStockFilters = (next: typeof stockFilters, replace = false) => {
    const url = new URL(window.location.href);
    if (next.warehouseId !== "all") url.searchParams.set("stockWarehouse", next.warehouseId);
    else url.searchParams.delete("stockWarehouse");
    if (next.query) url.searchParams.set("stockQuery", next.query);
    else url.searchParams.delete("stockQuery");
    if (url.href !== window.location.href) window.history[replace ? "replaceState" : "pushState"](window.history.state, "", url);
    setStockFilters(next);
  };
  const setStockQuery = (query: string) => writeStockFilters({query: query.slice(0, 200), warehouseId: stockWarehouseId});
  const setStockWarehouseId = (warehouseId: string) => writeStockFilters({query: stockQuery,
    warehouseId: warehouses.some(w => w.isActive && w.id === warehouseId) ? warehouseId : "all"});
  const clearStockFilters = () => writeStockFilters({query: "", warehouseId: "all"});
  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      const warehouseId = params.get("stockWarehouse") || "all";
      const changedAccount = filterAccountRef.current !== currentUser.id;
      filterAccountRef.current = currentUser.id;
      writeStockFilters({query: changedAccount ? "" : (params.get("stockQuery") || "").slice(0, 200),
        warehouseId: !changedAccount && warehouses.some(w => w.isActive && w.id === warehouseId) ? warehouseId : "all"}, true);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
    // URL restoration depends on the authorized account/scope, never on the edited filter values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.id, filterScopeKey]);
  const [printingStock, setPrintingStock] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrintingStock(true));
    const after = () => setPrintingStock(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); };
  }, []);
  const [showReorder,setShowReorder]=useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [historyFilters,setHistoryFilters] = useState<WarehouseLedgerFilters>(()=>readWarehouseLedgerFilters(new URLSearchParams()).filters);
  const [historyReady,setHistoryReady] = useState(false);
  const [historyUrlError,setHistoryUrlError] = useState("");
  const historyAccountRef=useRef(currentUser.id);
  const historyScopeKey=JSON.stringify(warehouses.map(w=>w.id).sort());
  const historyCatalogIds=new Set(items.map(i=>i.catalogItemId));
  const historyCatalogOptions=catalogItems.filter(c=>historyCatalogIds.has(c.id));
  const historyQuery=historyFilters.q;
  const parsedHistory=readWarehouseLedgerFilters(writeWarehouseLedgerFilters(new URLSearchParams(),historyFilters));
  const historyFilterError=historyUrlError || parsedHistory.error || (historyFilters.warehouseId&&!warehouses.some(w=>w.id===historyFilters.warehouseId)
    ? 'شناسهٔ انبار انتخاب‌شده معتبر نیست یا دسترسی آن تغییر کرده است.' : historyFilters.catalogItemId&&!historyCatalogOptions.some(c=>c.id===historyFilters.catalogItemId)
    ? 'شناسهٔ کالای مرکزی معتبر نیست یا در انبارهای مجاز نگاشت قطعی ندارد.' : '');
  const historyHasFilters=Boolean(historyFilters.type!=='all'||historyFilters.warehouseId||historyFilters.catalogItemId||historyFilters.from||historyFilters.to||historyQuery);
  const writeHistoryFilters=(next:WarehouseLedgerFilters,replace=false)=>{
    const url=new URL(window.location.href);
    url.search=writeWarehouseLedgerFilters(url.searchParams,next,'ledger').toString();
    if(url.href!==window.location.href)window.history[replace?'replaceState':'pushState'](window.history.state,'',url);
    // eslint-disable-next-line react-hooks/immutability -- false positive: handler runs after render and only touches a later-declared setter/DOM node, no render-time mutation
    setHistoryUrlError("");setHistoryPage(0);setHistoryFilters(next);
  };
  const updateHistoryFilters=(patch:Partial<WarehouseLedgerFilters>)=>writeHistoryFilters({...historyFilters,...patch});
  const setHistoryQuery=(q:string)=>updateHistoryFilters({q:q.slice(0,100)});
  useEffect(()=>{
    const restore=()=>{
      const changed=historyAccountRef.current!==currentUser.id;historyAccountRef.current=currentUser.id;
      const restored=readWarehouseLedgerFilters(changed?new URLSearchParams():new URLSearchParams(window.location.search),changed?'':'ledger');
      // Keep unknown IDs and invalid ranges visible; never silently widen to all.
      setHistoryUrlError(restored.error);setHistoryPage(0);setHistoryFilters(restored.filters);setHistoryReady(true);
      if(changed){const url=new URL(window.location.href);url.search=writeWarehouseLedgerFilters(url.searchParams,restored.filters,'ledger').toString();window.history.replaceState(window.history.state,'',url);}
    };
    restore();window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);
  },[currentUser.id,historyScopeKey]);
  const [warehousePageSize, setWarehousePageSize] = useState(20);
  const [stockVisibleCount, setStockVisibleCount] = useState(20);
  const [catalogVisibleCount, setCatalogVisibleCount] = useState(20);
  const [historyPage, setHistoryPage] = useState(0);
  const [historyRecords, setHistoryRecords] = useState<(InventoryMovement & {ledgerType?:string})[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyRetry, setHistoryRetry] = useState(0);
  const [historyExporting,setHistoryExporting]=useState(false);
  const [historyDetail,setHistoryDetail]=useState<InventoryMovement|null>(null);
  const historySizeChosen=useRef(false);
  const historyDetailButton=useRef<HTMLButtonElement|null>(null);
  const historyExportRows=useRef<InventoryMovement[]>([]);
  // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
  const historyExportKey=useRef('');historyExportKey.current=JSON.stringify([currentUser.id,historyFilters]);
  useEffect(()=>{if(!historyDetail)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){setHistoryDetail(null);historyDetailButton.current?.focus();}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[historyDetail]);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => {if(!historySizeChosen.current)setWarehousePageSize(media.matches ? 20 : 100);};
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => { setStockVisibleCount(warehousePageSize); }, [stockQuery, stockWarehouseId, warehousePageSize]);
  useEffect(() => { setCatalogVisibleCount(warehousePageSize); }, [catalogQuery, warehousePageSize]);
  const [stockSort, setStockSort] = useState<
    | "warehouse"
    | "item"
    | "lot"
    | "quantity"
    | "minimum"
    | "reorder"
    | "unit"
    | "supplier"
    | "date"
  >("item");
  const [stockSortDirection, setStockSortDirection] = useState<"asc" | "desc">(
    "asc",
  );
  const movementSort=historyFilters.sort;
  const movementSortDirection=historyFilters.direction;
  useEffect(() => { setHistoryPage(0); }, [warehousePageSize]);
  useEffect(() => {
    if (activeSection !== "history" || !historyReady) return;
    const controller = new AbortController();
    setHistoryRecords([]);
    setHistoryTotal(0);
    setHistoryError("");
    if(historyFilterError){setHistoryLoading(false);return;}
    setHistoryLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = writeWarehouseLedgerFilters(new URLSearchParams({action:"movement-history",page:String(historyPage),pageSize:String(warehousePageSize)}),historyFilters);
        const response = await fetch(`/api/warehouses?${params}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json() as { movements?: (InventoryMovement & {ledgerType?:string})[]; total?: number; error?: string };
        if (!response.ok) throw new Error(data.error || "دریافت سوابق انبار انجام نشد.");
        if (!controller.signal.aborted) {
          setHistoryRecords(data.movements || []);
          setHistoryTotal(Number(data.total || 0));
        }
      } catch (error) {
        if (!controller.signal.aborted) setHistoryError(error instanceof Error ? error.message : "دریافت سوابق انبار انجام نشد.");
      } finally {
        if (!controller.signal.aborted) setHistoryLoading(false);
      }
    }, historyQuery ? 250 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [activeSection, historyReady, historyPage, warehousePageSize, historyFilters, historyFilterError, currentUser.id, historyScopeKey, historyRetry, movements[0]?.id]);
  const [cardex, setCardex] = useState<InventoryCardex | null>(null);
  const [cardexLoading, setCardexLoading] = useState(false);
  const [editingWarehouseId, setEditingWarehouseId] = useState("");
  const activeWarehouses = warehouses.filter((warehouse) =>
    Boolean(warehouse.isActive),
  );
  const recordWarehouses = activeWarehouses.filter(w => permissions.recordWarehouseIds?.includes(w.id)
    || ((movementType==='in'||movementType==='out'||movementType==='return') &&
      (permissions.packingMovementWarehouseIds?.includes(w.id)||permissions.assemblyMovementWarehouseIds?.includes(w.id))));
  const canManageWarehouse = (id: string) => permissions.canManage && (permissions.settingsIds?.includes(id) ?? true);
  const canManageCatalog = (id: string) => permissions.canManage && (permissions.catalogIds?.includes(id) ?? true);
  const accessWarehouses = permissions.canReadAccess ? activeWarehouses : activeWarehouses.filter(w => canManageWarehouse(w.id) && (!permissions.settingsIds || w.keeperUserId===currentUser.id));
  useEffect(()=>{if(!firstReceipt)setIncludeNewWarehouseItem(false);},[selectedWarehouseId,firstReceipt,setIncludeNewWarehouseItem]);
  const editingWarehouse =
    warehouses.find((warehouse) => warehouse.id === editingWarehouseId) || null;
  const editingDisplayNameOnly=Boolean(editingWarehouse && !canManageWarehouse(editingWarehouse.id) &&
    permissions.displayNameIds?.includes(editingWarehouse.id));
  const latestMovementId=movements[0]?.id;
  const latestWorkflowId=workflowRecords?.[0]?.id;
  const [suggestions,setSuggestions]=useState<WarehouseSuggestion[]|null>(null);
  const [suggestionsError,setSuggestionsError]=useState('');
  const [suggestionsRetry,setSuggestionsRetry]=useState(0);
  const [suggestionsLimit,setSuggestionsLimit]=useState(30);
  useEffect(()=>{
    if(activeSection!=='suggestions')return;
    const controller=new AbortController();
    setSuggestions(null);setSuggestionsError('');setSuggestionsLimit(30);
    async function load(){
      try{
        const response=await fetch('/api/warehouses?section=suggestions&batches=1',{cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!response.ok||!Array.isArray(data.suggestions))throw Error(data.error||'دریافت پیشنهادهای انبار انجام نشد.');
        if(!controller.signal.aborted)setSuggestions(data.suggestions);
      }catch(error){
        if(!controller.signal.aborted)setSuggestionsError(readableError(error instanceof Error?error.message:'دریافت پیشنهادهای انبار انجام نشد.'));
      }
    }
    void load();
    return ()=>controller.abort();
  },[activeSection,currentUser.id,historyScopeKey,latestMovementId,latestWorkflowId,suggestionsRetry]);
  const stockForMovement = items.filter(
    (item) =>
      item.warehouseId === selectedWarehouseId && Number(item.currentQty) > 0,
  );
  const catalogById = useMemo(() => new Map(catalogItems.map(item => [item.id, item])), [catalogItems]);
  const catalogNeedle = normalizeSelectSearch(catalogQuery);
  const scopedWarehouseCatalog = warehouseCatalog(catalogItems,items,stockWarehouseId);
  const filteredCatalogItems = scopedWarehouseCatalog.filter(item => !catalogNeedle || normalizeSelectSearch(
    `${item.code} ${item.name} ${item.category} ${item.baseUnit} ${item.barcode || ""}`,
  ).includes(catalogNeedle));
  const displayedCatalogItems = filteredCatalogItems.slice(0, catalogVisibleCount);
  const activeCentralItems = useMemo(() => warehouseCatalog(catalogItems.filter((item) => Boolean(item.isActive)),items,selectedWarehouseId,{includeNew:includeNewWarehouseItem}), [catalogItems,items,selectedWarehouseId,includeNewWarehouseItem]);
  const visibleCentralItems = activeCentralItems.filter((item) => {
    const needle = normalizeSelectSearch(centralItemPickerQuery);
    return !needle || normalizeSelectSearch(
      `${item.code} ${item.name} ${item.category} ${item.baseUnit}`,
    ).includes(needle);
  });
  const selectedCentralItem = activeCentralItems.find(
    (item) => item.id === selectedCentralItemId,
  );
  const firstReceiptAvailable = Boolean(firstReceipt && activeSection === "in" && permissions.canMove &&
    recordWarehouses.some(warehouse => warehouse.id === firstReceipt.warehouseId && warehouse.code === "WH-RAW") &&
    selectedCentralItem?.code.trim() && selectedCentralItem.assignedWarehouseIds?.includes(firstReceipt.warehouseId) &&
    !items.some(item => item.warehouseId === firstReceipt.warehouseId && item.catalogItemId === firstReceipt.catalogItemId));
  useEffect(() => {
    if (firstReceiptAvailable) movementFormRef.current?.querySelector<HTMLInputElement>('input[name="lotNumber"]')?.focus();
  }, [firstReceiptAvailable]);
  const reorderAlerts = items.filter(
    (item) =>
      (stockWarehouseId==='all'||item.warehouseId===stockWarehouseId)&&Number(item.minQty) > 0 && Number(item.currentQty) <= Number(item.minQty),
  );
  const movementLabel = firstReceipt
    ? "اولین موجودی"
    : movementType === "in"
      ? "ورود کالا"
      : movementType === "out"
        ? "خروج / تحویل کالا"
        : "برگشت به انبار";
  const movementLabels: Partial<Record<InventoryMovement["movementType"], string>> = {
    in: "ورود",
    out: "خروج",
    return: "برگشت",
    initial_import: "موجودی اولیه",
    ledger_baseline_in:"سند مبنای افزایشی کاردکس — بدون تغییر موجودی",
    ledger_baseline_out:"سند مبنای کاهشی کاردکس — بدون تغییر موجودی",
    count_adjustment_in: "اصلاح افزایشی انبارگردانی",
    count_adjustment_out: "اصلاح کاهشی انبارگردانی",
  };
  const historyMovementLabel = (movement: Pick<InventoryMovement,'movementType'|'quantity'>) => movement.movementType === 'production_consume'
    ? productionConsumptionMovementLabel(movement.quantity)
    : movementLabels[movement.movementType];
  const [accessWarehouseId, setAccessWarehouseId] = useDraftState("warehouse:access","warehouseId","");
  const canManageAccess = permissionAllows(currentUser,'warehouse:access','edit') &&
    (permissions.accessManageIds?.includes(accessWarehouseId) ??
      (canManageWarehouse(accessWarehouseId) && (!permissions.settingsIds || accessWarehouses.find(w=>w.id===accessWarehouseId)?.keeperUserId===currentUser.id)));
  const canRevokeAccess = permissionAllows(currentUser,'warehouse:access','delete');
  const [accessUserId, setAccessUserId] = useDraftState("warehouse:access","userId","");
  const [accessLevel, setAccessLevel] = useDraftState("warehouse:access","level","view");

  useEffect(() => {

    if (warehouseIdForImport && !activeWarehouses.some(warehouse => warehouse.id === warehouseIdForImport))
      setWarehouseIdForImport("");
    if (accessWarehouseId && !activeWarehouses.some(warehouse => warehouse.id === accessWarehouseId))
      setAccessWarehouseId("");
  }, [
    accessWarehouseId,
    activeWarehouses,
    selectedWarehouseId,
    warehouseIdForImport,
  ]);
  useEffect(() => {
    const input = document.querySelector<HTMLInputElement>(
      '.warehouse-movement-form input[name="itemName"]',
    );
    if (input) input.setAttribute("list", "warehouse-catalog-options");
  }, [movementType, selectedWarehouseId]);

  const selectedAccessWarehouse =
    activeWarehouses.find((warehouse) => warehouse.id === accessWarehouseId) ||
    null;
  const accessRowsForWarehouse = accessWarehouseId
    ? accesses.filter((access) => access.warehouseId === accessWarehouseId)
    : [];
  const accessUserIds = new Set(
    accessRowsForWarehouse.map((access) => access.userId),
  );
  const accessMemberCount =
    accessRowsForWarehouse.length +
    (selectedAccessWarehouse?.keeperUserId &&
    !accessUserIds.has(selectedAccessWarehouse.keeperUserId)
      ? 1
      : 0);
  const selectableAccessUsers = users.filter(
    (person) =>
      Boolean(person.isActive) &&
      (!permissions.accessManageIds || (person.id!==currentUser.id && person.id!==selectedAccessWarehouse?.keeperUserId)) &&
      (person.id === accessUserId || !accessUserIds.has(person.id)),
  );
  const accessLevelLabel = (access: WarehouseAccess) =>
    access.canApprove
      ? "ثبت و تأیید"
      : access.canEdit
        ? "ثبت و ویرایش"
        : access.canRecord
          ? "ثبت گردش"
          : "مشاهده";
  const applyResponse = (data: {
    warehouses?: Warehouse[];
    items?: InventoryItem[];
    catalogItems?: InventoryCatalogItem[];
    movements?: InventoryMovement[];
    accesses?: WarehouseAccess[];
  }) => onChanged(data);

  const saveCatalogItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setMovementError("");
    setMessage("");
    const form = new FormData(formElement);
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create-catalog-item",
        code: form.get("code"),
        name: form.get("name"),
        category: form.get("category"),
        baseUnit: form.get("baseUnit"),
        barcode: form.get("barcode"),
        description: form.get("description"),
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "ثبت شناسنامه کالا انجام نشد.");
      return;
    }
    applyResponse(data);
    markFormCommitted(formElement);formElement.reset();
    setMessage("شناسنامه مرکزی کالا ثبت شد.");
  };
  const assignmentWarehouses = activeWarehouses.filter(w => canManageWarehouse(w.id) && permissionAllows(currentUser,'warehouse:catalog','edit'));
  const assignCatalogItem = async (item: InventoryCatalogItem) => {
    const targets = assignmentWarehouses.filter(w => !item.assignedWarehouseIds?.includes(w.id));
    const label = (w: Warehouse) => `${w.name} (${w.code})`;
    const answer = await openDialog({
      title: "تخصیص شناسنامه به انبار",
      description: `${item.code} · ${item.name}؛ فقط ارتباط با انبار ثبت می‌شود. موجودی و گردش تغییر نمی‌کند.`,
      confirmLabel: "ثبت تخصیص",
      fields: [{name:"warehouse", label:"انبار مقصد", type:"select", required:true, options:targets.map(label)}],
    });
    const target = targets.find(w => label(w)===answer?.warehouse);
    if (!target) return;
    setMovementError(""); setMessage("");
    try {
      const response = await fetch("/api/warehouses",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"assign-catalog-item",warehouseId:target.id,catalogItemId:item.id})});
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "تخصیص کالا ثبت نشد.");
      applyResponse(data);
      setMessage(`${item.name} در فهرست ${target.name} قرار گرفت.`);
    } catch (error) { setMovementError(readableError(error)); }
  };

  const editCatalogItem = async (item: InventoryCatalogItem) => {
    const values = await openDialog({
      draftId: `warehouse:catalog:edit:${item.id}`,title: "ویرایش شناسنامه کالا",
      description:
        "کد یکتا در BOM، موجودی و کاردکس استفاده می‌شود؛ فقط در صورت اطمینان آن را تغییر دهید.",
      confirmLabel: "ذخیره شناسنامه",
      fields: [
        { name: "name", label: "نام کالا", value: item.name, required: true },
        {
          name: "code",
          label: "کد یکتای کالا",
          value: item.code,
          required: true,
        },
        { name: "category", label: "گروه کالا", value: item.category },
        {
          name: "baseUnit",
          label: "واحد پایه",
          value: item.baseUnit,
          required: true,
          type: "select",
          options: [...new Set([...unitDefinitions.map(row => row.name), item.baseUnit].filter(Boolean))],
        },
      ],
    });
    if (!values?.name.trim() || !values.code.trim()) return;
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update-catalog-item",
        id: item.id,
        code: values.code.trim(),
        name: values.name.trim(),
        category: values.category,
        baseUnit: values.baseUnit,
        barcode: item.barcode,
        description: item.description,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "ویرایش شناسنامه انجام نشد.");
      return;
    }
    markFormCommitted(values);applyResponse(data);
    setMessage("شناسنامه کالا و موجودی‌های مرتبط به‌روزرسانی شد.");
  };
  const toggleCatalogItem = async (item: InventoryCatalogItem) => {
    const active = !item.isActive;
    const confirmed = await openDialog({
      title: `${active ? "فعال‌کردن" : "غیرفعال‌کردن"} کالا`,
      description: `کالای «${item.name}» ${active ? "دوباره در فرم‌های جدید قابل انتخاب می‌شود" : "از انتخاب‌های جدید کنار گذاشته می‌شود؛ کاردکس و سوابق آن باقی می‌ماند"}.`,
      confirmLabel: active ? "فعال شود" : "غیرفعال شود",
      tone: active ? "default" : "danger",
    });
    if (!confirmed) return;
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-catalog-item-active",
        id: item.id,
        isActive: active,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      catalogItems?: InventoryCatalogItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "تغییر وضعیت کالا انجام نشد.");
      return;
    }
    applyResponse(data);
    setMessage(`کالا ${active ? "فعال" : "غیرفعال"} شد.`);
  };

  const submitWarehouse = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMovementError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: editingWarehouse ? "update-warehouse" : "create-warehouse",
        id: editingWarehouse?.id || "",
        code: form.get("code"),
        name: form.get("name"),
        warehouseType: editingDisplayNameOnly?editingWarehouse?.warehouseType:form.get("warehouseType"),
        keeperUserId: editingDisplayNameOnly?editingWarehouse?.keeperUserId:form.get("keeperUserId"),
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "تعریف انبار انجام نشد.");
      return;
    }
    applyResponse(data);
    setEditingWarehouseId("");
    markFormCommitted(formElement);formElement.reset();
    setMessage(
      editingWarehouse ? "مشخصات انبار ویرایش شد." : "انبار جدید تعریف شد.",
    );
  };
  const archiveWarehouse = async (target: Warehouse) => {
    const confirmed = await openDialog({
      title: "بایگانی انبار",
      description: `انبار «${target.name}» فقط در صورت نداشتن موجودی بایگانی می‌شود. تمام گردش‌ها و کاردکس آن محفوظ می‌ماند.`,
      confirmLabel: "بایگانی انبار",
      tone: "danger",
    });
    if (!confirmed) return;
    setMovementError("");
    setMessage("");
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "archive-warehouse", id: target.id }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
    };
    if (!response.ok) {
      setMovementError(data.error || "بایگانی انبار انجام نشد.");
      return;
    }
    applyResponse(data);
    if (editingWarehouseId === target.id) setEditingWarehouseId("");
    setMessage(
      `انبار «${target.name}» بایگانی شد؛ سوابق گردش و کاردکس آن باقی است.`,
    );
  };
  const saveAccess = async (event: FormEvent<HTMLFormElement>) => {
    const submittedForm=event.currentTarget;
    event.preventDefault();
    setMovementError("");
    if (!accessWarehouseId || !accessUserId) {
      setMovementError("انبار و کاربر را انتخاب کنید.");
      return;
    }
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-access",
        warehouseId: accessWarehouseId,
        userId: accessUserId,
        canView: true,
        canRecord: accessLevel !== "view",
        canEdit: accessLevel === "edit",
        canApprove: accessLevel === "approve",
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
    };
    if (!response.ok) {
      setMovementError(data.error || "ذخیره دسترسی انجام نشد.");
      return;
    }
    applyResponse(data);
    markFormCommitted(submittedForm);setAccessUserId("");
    setAccessLevel("view");
    setMessage("سطح دسترسی انبار ذخیره شد.");
  };
  const editAccess = (access: WarehouseAccess) => {
    setAccessWarehouseId(access.warehouseId);
    setAccessUserId(access.userId);
    setAccessLevel(
      access.canApprove
        ? "approve"
        : access.canEdit
          ? "edit"
          : access.canRecord
            ? "record"
            : "view",
    );
  };
  const removeAccess = async (access: WarehouseAccess) => {
    const person = users.find((item) => item.id === access.userId);
    const warehouse = warehouses.find((item) => item.id === access.warehouseId);
    const confirmed = await openDialog({
      title: "لغو دسترسی انبار",
      description: `دسترسی «${person?.displayName || "کاربر"}» از «${warehouse?.name || "انبار"}» حذف می‌شود. سوابق گردش او حذف نخواهد شد.`,
      confirmLabel: "لغو دسترسی",
      tone: "danger",
    });
    if (!confirmed) return;
    setMovementError("");
    setMessage("");
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "remove-access",
        warehouseId: access.warehouseId,
        userId: access.userId,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
    };
    if (!response.ok) {
      setMovementError(data.error || "لغو دسترسی انجام نشد.");
      return;
    }
    applyResponse(data);
    if (accessUserId === access.userId) setAccessUserId("");
    setMessage("دسترسی اختصاصی کاربر از انبار لغو شد.");
  };
  const setReorder = async (item: InventoryItem) => {
    const values = await openDialog({
      draftId: `warehouse:reorder:${item.id}`,title: "نقطه سفارش و حداقل موجودی",
      description: `تنظیم هشدار خرید برای «${item.itemName}» با واحد ${item.unit}`,
      confirmLabel: "ذخیره حدود",
      fields: [
        {
          name: "minQty",
          label: "حداقل موجودی هشدار",
          type: "number",
          value: item.minQty || 0,
          min: 0,
          step: item.unit === "عدد" ? 1 : 0.001,
          required: true,
          hint: "وقتی موجودی به این عدد برسد هشدار فعال می‌شود.",
        },
        {
          name: "reorderQty",
          label: "حداقل مقدار سفارش پیشنهادی",
          type: "number",
          value: item.reorderQty || 0,
          min: 0,
          step: item.unit === "عدد" ? 1 : 0.001,
          required: true,
          hint: "مقداری که در پیشنهاد خرید نمایش داده می‌شود.",
        },
      ],
    });
    if (!values) return;
    const response = await fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set-reorder",
        itemId: item.id,
        warehouseId: item.warehouseId,
        catalogItemId: item.catalogItemId,
        minQty: values.minQty,
        reorderQty: values.reorderQty,
      }),
    });
    const data = (await response.json()) as {
      error?: string;
      warehouses?: Warehouse[];
      items?: InventoryItem[];
      movements?: InventoryMovement[];
      accesses?: WarehouseAccess[];
    };
    if (!response.ok) {
      setMovementError(data.error || "تنظیم حداقل سفارش انجام نشد.");
      return;
    }
    markFormCommitted(values);applyResponse(data);
    setMessage("حداقل موجودی و سفارش پیشنهادی ذخیره شد.");
  };

  const setStockLocation = async (item: InventoryItem, warehouseName: string) => {
    const values = await openDialog({
      title: "محل قرارگیری کالا",
      description: `«${item.itemName}» در «${warehouseName}»`,
      confirmLabel: "ذخیره محل",
      fields: [{
        name: "storageLocation", label: "محل قرارگیری", value: item.storageLocation || "",
        placeholder: "مثلاً A3", hint: "برای پاک‌کردن محل، مقدار را خالی بگذارید.",
        validate: value => value.trim().length > 80 ? "محل قرارگیری حداکثر ۸۰ نویسه است." : "",
      }],
    });
    if (!values) return;
    setMovementError("");
    setMessage("");
    try {
      const response = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set-stock-location", warehouseId: item.warehouseId, catalogItemId: item.catalogItemId,
          storageLocation: values.storageLocation, expectedLocation: item.storageLocation || "",
        }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "ثبت محل کالا انجام نشد.");
      applyResponse(data);
      setMessage("محل قرارگیری کالا ذخیره شد.");
    } catch (error) {
      setMovementError(readableError(error));
    }
  };

  const hideInboundLot = movementType === "in" && recordWarehouses.some(warehouse=>warehouse.id===selectedWarehouseId&&warehouse.code==="WH-CONS");
  const selectedMovementItem=stockForMovement.find(item=>item.id===movementItemId);
  const outboundLotItems=sortOutboundLots(stockForMovement.filter(item=>selectedMovementItem
    && (selectedMovementItem.catalogItemId ? item.catalogItemId===selectedMovementItem.catalogItemId : item.id===selectedMovementItem.id)
    && item.unit===selectedMovementItem.unit));
  const outboundAvailability=selectedMovementItem?.outboundAvailability;
  const outboundMax=outboundAvailability?.status==='known' && typeof outboundAvailability.maxOutboundQty==='number' ? Math.min(selectedMovementItem?.currentQty??0,outboundAvailability.maxOutboundQty) : selectedMovementItem?.currentQty;
  const movementIssues=warehouseFormReview({warehouses:recordWarehouses,sourceId:selectedWarehouseId,items:movementType==="out"?stockForMovement:activeCentralItems,itemId:movementType==="out"?selectedMovementItem?.id:selectedCentralItemId,quantity:movementQuantity,stock:movementType==="out",outbound:movementType==="out"});
  if(movementType==='out'&&selectedMovementItem?.outboundLot?.blocked)movementIssues.push({target:'item',message:selectedMovementItem.outboundLot.reason});
  const movementQuantityError=movementQuantity.trim()?movementIssues.find(issue=>issue.target==="quantity")?.message:undefined;
  const clearMovement=()=>{setMovementItemId("");setMovementQuantity("");setSelectedCentralItemId("");setCentralItemPickerOpen(false);setCentralItemPickerQuery("");};
  const changeMovementType=(value:"in"|"out"|"return")=>{if(value!==movementType)void requestFormContextChange(movementFormRef.current,()=>{clearMovement();setMovementType(value);});};
  const submitMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if(movementBusy.current || (firstReceipt && !firstReceiptAvailable))return;
    if(movementIssues.length){focusReviewTarget(movementFormRef.current,movementIssues[0].target);return;}
    movementBusy.current=true;
    const formElement = event.currentTarget;
    setMovementError("");
    setMessage("");
    setSaving(true);
    try {
      const form = new FormData(formElement);
      const response = await fetch("/api/warehouses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record-movement",
          movementType,
          ...(firstReceipt ? {firstReceipt:true} : {}),
          warehouseId: firstReceipt?.warehouseId ?? form.get("warehouseId"),
          itemId: movementType==="out"?selectedMovementItem?.id:form.get("itemId"),
          catalogItemId: firstReceipt?.catalogItemId ?? form.get("catalogItemId"),
          itemName: form.get("itemName"),
          itemCategory: form.get("itemCategory"),
          quantity: warehouseQuantity(movementQuantity),
          unit: form.get("unit"),
          supplier: movementType === "out" ? "" : form.get("supplier"),
          lotNumber: movementType==="out"?selectedMovementItem?.lotNumber:form.get("lotNumber"),
          movementDate: form.get("movementDate"),
          requesterName: form.get("requesterName"),
          delivererName: form.get("delivererName"),
          referenceNo: form.get("referenceNo"),
          notes: form.get("notes"),
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        code?: string;
        warehouses?: Warehouse[];
        items?: InventoryItem[];
        movements?: InventoryMovement[];
      };
      if (movementType === "out" && response.status === 409 && data.code === "STOCK_TRANSACTION_CONFLICT") {
        try {
          const fresh = await fetch("/api/warehouses?section=out", { cache: "no-store" });
          const stock: Parameters<typeof applyResponse>[0] = await fresh.json();
          if (!fresh.ok || !Array.isArray(stock.items)) throw new Error("OUTBOUND_REFRESH_FAILED");
          const currentItem = stock.items.find(item => item.id === selectedMovementItem?.id && Number(item.currentQty) > 0);
          applyResponse(stock);
          if (!currentItem) {
            setMovementItemId(current => current === selectedMovementItem?.id ? "" : current);
          }
          setMovementError(currentItem
            ? "موجودی انبار تازه شد. مانده و سقف خروج همین ردیف را بررسی کنید، سپس مقدار را تأیید و دوباره ثبت کنید."
            : "موجودی انبار تازه شد. ردیف قبلی دیگر برای خروج در دسترس نیست. ردیف دیگری را انتخاب کنید.", response);
        } catch {
          setMovementError("دریافت ماندهٔ تازه انجام نشد. صفحه را تازه کنید و ماندهٔ ردیف را پیش از ثبت دوباره بررسی کنید.", response);
        }
        return;
      }
      if (!response.ok) { setMovementError(data.error || "ثبت گردش انجام نشد.", response); return; }
      markFormCommitted(formElement);formElement.reset();clearMovement();markFormSaved(formElement);
      setMessage(
        `${movementLabel} با نام درخواست‌کننده، تحویل‌دهنده و انباردار ثبت شد.`,
      );
      const warning=await refreshCommittedRecord(async()=>applyResponse(data));if(warning)setMessage(previous=>`${previous} ${warning}`);
    } catch (error) {
      setMovementError(
        error instanceof Error ? error.message : "ثبت گردش انجام نشد.",
      );
    } finally {
      movementBusy.current=false;setSaving(false);
    }
  };

  const columnIndex = (headers: string[], words: string[]) =>
    headers.findIndex((header) =>
      words.some((word) =>
        header.replaceAll("‌", " ").toLowerCase().includes(word),
      ),
    );
  const parseFile = async (file: File) => {
    setMovementError("");
    setMessage("");
    try {
      const XLSX = await loadXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
        raw: false,
      }) as unknown[][];
      const headers = (data[0] ?? []).map((value, index) =>
        String(value || `ستون ${index + 1}`).trim(),
      );
      const rows = data
        .slice(1)
        .map((row) =>
          headers.map((_, index) => String(row[index] ?? "").trim()),
        )
        .filter((row) => row.some(Boolean));
      if (!headers.length || !rows.length)
        throw new Error("فایل Excel دارای سطر عنوان و داده قابل خواندن نیست.");
      setFileHeaders(headers);
      setFileRows(rows);
      setImportMap({
        itemName: columnIndex(headers, [
          "نام کالا",
          "کالا",
          "شرح",
          "قطعه",
          "item",
        ]),
        itemCode: columnIndex(headers, ["کد کالا", "item code", "کد انبار"]),
        barcode: columnIndex(headers, ["بارکد", "barcode"]),
        quantity: columnIndex(headers, [
          "موجودی",
          "مقدار",
          "تعداد",
          "وزن",
          "qty",
        ]),
        unit: columnIndex(headers, ["واحد", "unit"]),
        lotNumber: columnIndex(headers, ["لات", "lot"]),
        supplier: columnIndex(headers, ["تامین", "تأمین", "supplier"]),
      });
    } catch (error) {
      setFileHeaders([]);
      setFileRows([]);
      setMovementError(
        error instanceof Error ? error.message : "خواندن فایل Excel انجام نشد.",
      );
    }
  };

  const normalizeNumber = (value: string) =>
    Number(
      value
        .replace(/[۰-۹]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit).toString())
        .replaceAll(",", "")
        .replaceAll("٫", "."),
    );
  const parsedImportRows = fileRows.map((row) => {
    const quantityText =
      importMap.quantity >= 0 ? row[importMap.quantity].trim() : "";
    return {
      itemName: importMap.itemName >= 0 ? row[importMap.itemName] : "",
      itemCode: importMap.itemCode >= 0 ? row[importMap.itemCode] : "",
      quantityText,
      quantity: quantityText ? normalizeNumber(quantityText) : Number.NaN,
      barcode: importMap.barcode >= 0 ? row[importMap.barcode] : "",
      unit: importMap.unit >= 0 ? row[importMap.unit] : "عدد",
      lotNumber: importMap.lotNumber >= 0 ? row[importMap.lotNumber] : "",
      supplier: importMap.supplier >= 0 ? row[importMap.supplier] : "",
    };
  });
  const invalidImportRows = parsedImportRows.filter(
    (row) =>
      row.itemName &&
      (!row.quantityText || !Number.isFinite(row.quantity) || row.quantity < 0),
  );
  const normalizedImportRows = parsedImportRows
    .filter(
      (row) =>
        row.itemName &&
        row.quantityText &&
        Number.isFinite(row.quantity) &&
        row.quantity >= 0,
    )
    .map((sourceRow) => {
      const { quantityText, ...row } = sourceRow;
      void quantityText;
      return row;
    });
  const normalizedStockQuery = normalizeSelectSearch(stockQuery);
  const stockGroupCatalogId = (item: InventoryItem) => item.rivetDisplayCatalogItemId || item.assemblyDisplayCatalogItemId || item.catalogItemId;
  const stockGroupItemName = (item: InventoryItem) => {
    const catalog = catalogById.get(stockGroupCatalogId(item));
    return catalog?.code === "ES018" || catalog?.code === "WIP-STP-SIDE-RIVET" ? catalog.name : item.itemName;
  };
  const stockGroupKey = (item: InventoryItem) => {
    const catalogId = stockGroupCatalogId(item);
    return JSON.stringify([item.warehouseId, catalogId || null, catalogId ? '' : item.itemName, item.unit]);
  };
  const stockDisplayItems = activeSection === "stock" ? [...items,...unreceivedWarehouseItems(catalogItems,items)] : [];
  const stockSearchContext = /^(کد|code|بارکد|barcode|ردیف|row)\s*:\s*(.+)$/.exec(normalizedStockQuery);
  const scopedStockItems = stockDisplayItems.filter(item => {
    if (stockWarehouseId !== "all" && item.warehouseId !== stockWarehouseId) return false;
    if (!stockSearchContext) return true;
    const [,qualifier,key] = stockSearchContext;
    if (qualifier === "کد" || qualifier === "code")
      return normalizeSelectSearch(catalogById.get(stockGroupCatalogId(item))?.code) === key;
    if (qualifier === "بارکد" || qualifier === "barcode")
      return Boolean(item.id) && normalizeSelectSearch(item.barcode) === key;
    return Boolean(item.id) && normalizeSelectSearch(item.id) === key;
  });
  const matchesStockQuery = (value: string | undefined) =>
    normalizeSelectSearch(value).includes(normalizedStockQuery);
  const matchingStockGroups = new Set<string>();
  if (normalizedStockQuery) {
    for (const item of scopedStockItems) {
      const catalog = catalogById.get(stockGroupCatalogId(item));
      if ([item.itemName, stockGroupItemName(item), catalog?.name, catalog?.code, item.storageLocation].some(matchesStockQuery)) {
        matchingStockGroups.add(stockGroupKey(item));
      }
    }
  }
  // Names and locations identify the whole stock group; lot, barcode and supplier identify physical rows.
  const visibleStockItems = normalizedStockQuery && !stockSearchContext
    ? scopedStockItems.filter(item => matchingStockGroups.has(stockGroupKey(item)) ||
      [item.barcode, item.lotNumber, item.supplier].some(matchesStockQuery))
    : scopedStockItems;
  const stockSummaryRows = Array.from(
    visibleStockItems
      .reduce((groups, item) => {
        const key = stockGroupKey(item);
        const current = groups.get(key) || {
          ...item,
          currentQty: 0,
          actionItem: item.assemblyDisplayCatalogItemId ? undefined : item,
          stageQty: { raw: 0, side: 0, other: 0 },
          suppliers: new Map<string, number>(),
          lots: new Set<string>(),
        };
        current.currentQty += Number(item.currentQty || 0);
        if (!current.actionItem && !item.assemblyDisplayCatalogItemId) {
          current.actionItem = item;
          current.storageLocation ||= item.storageLocation;
        }
        current.stageQty[item.rivetStockStage || "other"] += Number(item.currentQty || 0);
        current.minQty = Math.max(
          Number(current.minQty || 0),
          Number(item.minQty || 0),
        );
        current.reorderQty = Math.max(
          Number(current.reorderQty || 0),
          Number(item.reorderQty || 0),
        );
        if (item.supplier?.trim())
          current.suppliers.set(
            item.supplier.trim(),
            Number(current.suppliers.get(item.supplier.trim()) || 0) +
              Number(item.currentQty || 0),
          );
        if (item.lotNumber?.trim()) current.lots.add(item.lotNumber.trim());
        if (
          String(item.lastMovementAt || "") >
          String(current.lastMovementAt || "")
        )
          current.lastMovementAt = item.lastMovementAt;
        groups.set(key, current);
        return groups;
      }, new Map<string, InventoryItem & { actionItem?: InventoryItem; stageQty: Record<"raw" | "side" | "other", number>; suppliers: Map<string, number>; lots: Set<string> }>())
      .values(),
  );
  const toggleStockSort = (key: typeof stockSort) => {
    if (stockSort === key)
      setStockSortDirection((direction) =>
        direction === "asc" ? "desc" : "asc",
      );
    else {
      setStockSort(key);
      setStockSortDirection("asc");
    }
  };
  const toggleMovementSort = (key: typeof movementSort) => {
    updateHistoryFilters({sort:key,direction:movementSort===key?(movementSortDirection==='asc'?'desc':'asc'):key==='date'?'desc':'asc'});
  };
  const sortedStockItems = [...stockSummaryRows].sort((left, right) => {
    const leftCatalog = catalogById.get(stockGroupCatalogId(left));
    const rightCatalog = catalogById.get(stockGroupCatalogId(right));
    const value = (
      item: InventoryItem & {
        suppliers: Map<string, number>;
        lots: Set<string>;
      },
      catalog: InventoryCatalogItem | undefined,
    ) =>
      stockSort === "warehouse"
        ? warehouses.find((warehouse) => warehouse.id === item.warehouseId)
            ?.name || ""
        : stockSort === "item"
          ? `${catalog?.code || ""} ${stockGroupItemName(item)}`
          : stockSort === "lot"
            ? Array.from(item.lots).join(" ")
            : stockSort === "quantity"
              ? Number(item.currentQty)
              : stockSort === "minimum"
                ? Number(item.minQty)
                : stockSort === "reorder"
                  ? Number(item.reorderQty)
                  : stockSort === "unit"
                    ? item.unit
                    : stockSort === "supplier"
                      ? Array.from(item.suppliers.keys()).join(" ")
                      : item.lastMovementAt;
    const a = value(left, leftCatalog);
    const b = value(right, rightCatalog);
    const result =
      typeof a === "number" && typeof b === "number"
        ? a - b
        : String(a).localeCompare(String(b), "fa");
    return stockSortDirection === "asc" ? result : -result;
  });
  const displayedStockItems = printingStock ? sortedStockItems : sortedStockItems.slice(0, stockVisibleCount);
  const stockHeader = (label: string, key: typeof stockSort) => (
    <th>
      <button
        type="button"
        className="table-sort"
        onClick={() => toggleStockSort(key)}
      >
        {label}
        <i>
          {stockSort === key
            ? stockSortDirection === "asc"
              ? "↑"
              : "↓"
            : "↕"}
        </i>
      </button>
    </th>
  );
  const movementHeader = (label: string, key: typeof movementSort) => (
    <th>
      <button
        type="button"
        className="table-sort"
        onClick={() => toggleMovementSort(key)}
      >
        {label}
        <i>
          {movementSort === key
            ? movementSortDirection === "asc"
              ? "↑"
              : "↓"
            : "↕"}
        </i>
      </button>
    </th>
  );
  const exportStock = async () => {
    try{await authorizeOutput('export','warehouse:stock');
    const XLSX = await loadXlsx();
    const rows = visibleStockItems.map((item) => ({
      انبار:
        warehouses.find((warehouse) => warehouse.id === item.warehouseId)
          ?.name || "—",
      "کد کالا": catalogById.get(stockGroupCatalogId(item))?.code || "",
      کالا: stockGroupItemName(item),
      "محل قرارگیری": item.storageLocation || "",
      بارکد: item.barcode,
      Lot: item.lotNumber,
      موجودی: item.currentQty,
      حداقل_موجودی: item.minQty,
      حداقل_سفارش: item.reorderQty,
      واحد: item.unit,
      تامین_کننده: item.supplier,
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(rows),
      "موجودی",
    );
    await writeRtlWorkbook(book, "BPA-inventory.xlsx",'warehouse:stock');
    }catch(error){setMovementError(readableError(error));}
  };
  const cardexSubject = cardex?.stockItem || cardex?.catalogItem;
  const cardexReference = cardex?.stockItem?.id || cardex?.catalogItem?.code;
  const hasCardex = (item?: InventoryItem) => Boolean(item && (item.catalogItemId || item.outputCardex));
  const openCardex = async (item: InventoryItem) => {
    setCardexLoading(true);
    setMovementError("");
    try {
      const groupCatalogId = stockGroupCatalogId(item);
      const response = await fetch(
        `/api/warehouses?${groupCatalogId?'catalogItemId':'stockItemId'}=${encodeURIComponent(groupCatalogId || item.id)}&warehouseId=${encodeURIComponent(item.warehouseId)}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as {
        cardex?: InventoryCardex;
        error?: string;
      };
      if (!response.ok || !data.cardex)
        throw new Error(data.error || "دریافت کاردکس انجام نشد.");
      setCardex(data.cardex);
      window.requestAnimationFrame(() =>
        document
          .querySelector(".inventory-cardex-panel")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (loadError) {
      setMovementError(
        loadError instanceof Error
          ? loadError.message
          : "دریافت کاردکس انجام نشد.",
      );
    } finally {
      setCardexLoading(false);
    }
  };
  const reconcileCardexItem=async(row:NonNullable<InventoryCardex['reconciliation']>[number])=>{
    const answer=await openDialog({draftId:`warehouse:cardex-baseline:${row.id}`,title:'ثبت سند مبنای کاردکس',description:`${row.itemName} · Lot ${row.lotNumber||'ثبت نشده'}: موجودی ${formatNumber(row.currentQty)}، ماندهٔ اسناد ${formatNumber(row.ledgerBalance)} و اختلاف ${formatNumber(row.difference)} ${row.unit}. سند با تاریخ امروز ساخته می‌شود؛ موجودی فیزیکی تغییر نمی‌کند و ورود تاریخی ساختگی نیست.`,confirmLabel:'ثبت سند مبنا با حفظ موجودی',fields:[{name:'reason',label:'علت و مرجع بررسی مانده',type:'textarea',required:true}]});
    if(!answer)return;
    try{const response=await fetch('/api/warehouses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'record-ledger-baseline',itemId:row.id,expectedQty:row.currentQty,expectedLedger:row.ledgerBalance,reason:answer.reason})});const result=await response.json();if(!response.ok)throw Error(result.error);setCardex(null);markFormCommitted(answer);setMessage(`سند ${result.referenceNo} ثبت شد؛ موجودی تغییر نکرد. کاردکس را دوباره باز کنید.`);applyResponse(result);}catch(e){setMovementError(readableError(e));}
  };
  const exportCardex = async () => {
    try{await authorizeOutput('export','warehouse:history');
    const XLSX = await loadXlsx();
    if (!cardex) return;
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(
        cardex.entries.map((row) => ({
          تاریخ: row.movementDate,
          "زمان ثبت": formatEventTime(row.createdAt),
          انبار: row.warehouseName,
          نوع: historyMovementLabel(row),
          سند: row.referenceNo,
          "شماره فاکتور/قبض": row.invoiceNo,
          Lot: row.lotNumber,
          ورود: row.incomingQty,
          خروج: row.outgoingQty,
          مانده: row.runningBalance,
          "ساعت حوالهٔ استریل": row.dispatchTime || "",
          "عبور واقعی": row.actualExitAt || "",
          "مجوز خروج": row.gatePermitNo || "",
          "مسئول عبور": row.gateActorName || "",
          درخواست_کننده: row.requesterName,
          تحویل_دهنده: row.delivererName,
          ثبت_کننده: row.createdByName,
          توضیحات: row.notes,
        })),
      ),
      "کاردکس",
    );
    await writeRtlWorkbook(book, `BPA-cardex-${cardexReference}.xlsx`,'warehouse:history');
    }catch(error){setMovementError(readableError(error));}
  };

  const ledgerHeadings=['نوع','تاریخ','انبار','کالا','مقدار','واحد','Lot','درخواست‌کننده','تحویل‌دهنده','انباردار','سند','توضیحات'];
  const ledgerCells=(r:InventoryMovement)=>[r.ledgerType==='transfer'?`انتقال — ${historyMovementLabel(r)||r.movementType}`:historyMovementLabel(r)||r.movementType,r.movementDate,r.warehouseName,r.itemName,r.quantity,r.unit,r.lotNumber,r.requesterName,r.delivererName,r.keeperName,r.referenceNo,r.notes];
  const readCompleteHistory=async(purpose:'export'|'print'='export')=>{
    await authorizeOutput(purpose,'warehouse:history');
    if(historyFilterError)throw Error(historyFilterError);
    const key=historyExportKey.current;
    const rows=await loadWarehouseLedgerExport<InventoryMovement>(writeWarehouseLedgerFilters(new URLSearchParams(),historyFilters),async params=>{
      const response=await fetch('/api/warehouses?'+new URLSearchParams([...params.entries(),['purpose',purpose]]),{cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'دریافت خروجی کامل انجام نشد.');return data;
    });
    if(key!==historyExportKey.current)throw Error('فیلتر یا حساب کاربری هنگام ساخت خروجی تغییر کرد؛ دوباره تلاش کنید.');
    historyExportRows.current=rows;return rows;
  };
  const exportCompleteHistory=async()=>{setHistoryExporting(true);setHistoryError('');try{const rows=await readCompleteHistory(),xlsx=await loadXlsx(),book=xlsx.utils.book_new();xlsx.utils.book_append_sheet(book,xlsx.utils.aoa_to_sheet([ledgerHeadings,...rows.map(ledgerCells)]),'گردش انبار');await writeRtlWorkbook(book,'BPA-warehouse-ledger.xlsx','warehouse:history');}catch(e){setHistoryError(readableError(e));}finally{setHistoryExporting(false);}};
  const printCompleteHistory=async()=>{
    const preview=window.open('','_blank');if(!preview){setHistoryError('اجازه بازشدن پنجره چاپ را در مرورگر فعال کنید.');return;}
    setHistoryExporting(true);setHistoryError('');try{
      const rows=await readCompleteHistory('print'),doc=preview.document;doc.documentElement.lang='fa';doc.documentElement.dir='rtl';doc.title='گردش انبار';
      const style=doc.createElement('style');style.textContent=`@font-face{font-family:Vazir;src:url(${new URL('/fonts/Vazir.ttf',location.origin).href})}body{font-family:Vazir,sans-serif;direction:rtl;padding:16px}table{border-collapse:collapse;width:100%;font-size:10px}td,th{border:1px solid #999;padding:5px;text-align:right}thead{display:table-header-group}@page{size:A4 landscape;margin:10mm}`;doc.head.append(style);
      const title=doc.createElement('h1');title.textContent='گردش انبار';doc.body.append(title);const scope=doc.createElement('p');scope.textContent=`انبار: ${warehouses.find(w=>w.id===historyFilters.warehouseId)?.name||'همه انبارهای مجاز'}؛ از ${historyFilters.from||'ابتدای سوابق'} تا ${historyFilters.to||'آخرین سوابق'}؛ ${rows.length} گردش`;doc.body.append(scope);
      const table=doc.createElement('table'),head=doc.createElement('thead'),header=doc.createElement('tr');for(const label of ledgerHeadings){const th=doc.createElement('th');th.textContent=label;header.append(th);}head.append(header);table.append(head);const body=doc.createElement('tbody');for(const row of rows){const tr=doc.createElement('tr');for(const value of ledgerCells(row)){const td=doc.createElement('td');td.textContent=String(value??'');tr.append(td);}body.append(tr);}table.append(body);doc.body.append(table);await doc.fonts.ready;preview.addEventListener('afterprint',()=>preview.close(),{once:true});await authorizeOutput('print','warehouse:history');preview.focus();preview.print();
    }catch(e){preview.close();setHistoryError(readableError(e));}finally{setHistoryExporting(false);}
  };
  useEffect(()=>{
    if(activeSection!=='history')return;
    const prepare=(e:Event)=>{const jobs=(e as CustomEvent<Promise<void>[]>).detail;jobs.push(readCompleteHistory().then(()=>{}));};
    const collect=(e:Event)=>{const table=document.querySelector<HTMLTableElement>('.warehouse-history table');if(table)(e as CustomEvent<Map<HTMLTableElement,{headings:string[];rows:unknown[][]}>>).detail.set(table,{headings:ledgerHeadings,rows:historyExportRows.current.map(ledgerCells)});};
    document.addEventListener('bpa:prepare-workbook',prepare);document.addEventListener('bpa:collect-workbook',collect);return()=>{document.removeEventListener('bpa:prepare-workbook',prepare);document.removeEventListener('bpa:collect-workbook',collect);};
  },[activeSection,currentUser.id,historyFilters,historyFilterError]);

  const importInitial = async () => {
    setMovementError("");
    setMessage("");
    if (invalidImportRows.length) {
      setMovementError(
        `${formatNumber(invalidImportRows.length)} ردیف دارای مقدار خالی، نامعتبر یا منفی است. مقدار هر ردیف را در Excel اصلاح کنید.`,
      );
      return;
    }
    if (!warehouseIdForImport) {
      setMovementError("ابتدا انبار ثبت موجودی اولیه را انتخاب کنید.");
      return;
    }
    if (!normalizedImportRows.length) {
      setMovementError(
        "ستون نام کالا و مقدار را انتخاب کنید تا حداقل یک ردیف معتبر پیدا شود.",
      );
      return;
    }
    const selectedImportWarehouse = activeWarehouses.find(
      (warehouse) => warehouse.id === warehouseIdForImport,
    );
    const payload = {
      action: "import-initial",
      warehouseId: warehouseIdForImport,
      movementDate: toJalaliString(new Date()),
      rows: normalizedImportRows,
    };
    const sendImport = (mode: "preview" | "apply", reviewHash?:string) => fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, mode, reviewHash }),
    });
    setImporting(true);
    try {
      const preview = await sendImport("preview");
      const checked = await preview.json() as {accepted?:number;reviewHash?:string;error?:string};
      if (!preview.ok) throw new Error(checked.error || "بررسی فایل Excel انجام نشد.");
      const confirmed = await openDialog({
        title: "ثبت موجودی اولیه",
        description: `${formatNumber(checked.accepted ?? 0)} ردیف بررسی‌شده در «${selectedImportWarehouse?.name || "انبار انتخاب‌شده"}» ثبت می‌شود. این عملیات برای هر انبار فقط یک بار مجاز است.`,
        confirmLabel: "ثبت موجودی اولیه",
      });
      if (!confirmed) return;
      const response = await sendImport("apply",checked.reviewHash);
      const data = (await response.json()) as {
        error?: string;
        imported?: number;
        warehouses?: Warehouse[];
        items?: InventoryItem[];
        movements?: InventoryMovement[];
      };
      if (!response.ok)
        throw new Error(data.error || "ورود موجودی اولیه انجام نشد.");
      importDraftActions.commit();applyResponse(data);
      setMessage(
        `${formatNumber(data.imported || 0)} ردیف موجودی اولیه از Excel ثبت شد.`,
      );
      setFileHeaders([]);
      setFileRows([]);
      setImportMap({});
    } catch (error) {
      setMovementError(
        error instanceof Error ? error.message : "ورود موجودی اولیه انجام نشد.",
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">انبار، موجودی و گردش قابل پیگیری</p>
          <h1>انبارهای BPA</h1>
          <p className="muted">
            هر گردش به انبار، کالا، Lot، درخواست‌کننده، تحویل‌دهنده و انباردار
            متصل می‌شود. موجودی اولیه هر انبار یک‌بار از Excel وارد می‌شود.
          </p>
        </div>
        <span className="revision-chip">
          {formatNumber(items.length)} ردیف موجودی (کالا / Lot / انبار)
        </span>
      </div>
      {activeSection==='stock'&&onSectionChange&&<div className="row-actions warehouse-primary-actions no-print">{[['in','ثبت ورود کالا'],['out','ثبت خروج کالا'],['history','کاردکس و سوابق']].filter(([id])=>permissionAllows(currentUser,'warehouse:'+id,id==='history'?'view':'record')).map(([id,label])=><button key={id} type="button" className="secondary" onClick={()=>onSectionChange(id)}>{label}</button>)}</div>}
      {activeSection === "injection" && <InjectionMaterialRequestsPanel currentUser={currentUser} />}
      {activeSection === "stock" && <div className="warehouse-kpis">
        <article className="panel">
          <span>انبارهای فعال</span>
          <strong>{formatNumber(activeWarehouses.length)}</strong>
          <small>قابل تعریف و ویرایش توسط سرپرست انبارها</small>
        </article>
        <article className="panel">
          <span>موجودی ثبت‌شده</span>
          <strong>
            {formatNumber(
              items.filter((item) => Number(item.currentQty) > 0).length,
            )}
          </strong>
          <small>قلم / Lot با مانده بیشتر از صفر</small>
        </article>
        <article className="panel">
          <span>آخرین گردش‌ها</span>
          <strong>{formatNumber(movements.length)}</strong>
          <small>خلاصهٔ گردش‌های اخیر؛ تاریخچهٔ کامل در تب «گردش و سوابق»</small>
        </article>
      </div>}
      {(["define", "import"].includes(activeSection) && (permissions.canManage || permissions.canCreate || permissions.canImport)) && (
        <div className="warehouse-admin-grid">
          {activeSection === "define" && <article className="panel warehouse-form">
            <div className="panel-head">
              <div>
                <h3>مدیریت انبارها</h3>
                <p>
                  ابتدا انبار را از فهرست انتخاب کنید؛ سپس ویرایش یا بایگانی
                  انجام دهید.
                </p>
              </div>
              <button
                type="button"
                className="secondary"
                onClick={() => setEditingWarehouseId("")}
                disabled={!permissions.canCreate}
              >
                + انبار جدید
              </button>
            </div>
            <div className="responsive-table">
              <SortableTable>
                <thead>
                  <tr>
                    <th>کد</th>
                    <th>نام انبار</th>
                    <th>نوع</th>
                    <th>مسئول</th>
                    <th>موجودی غیرصفر</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {warehouses.map((warehouse) => {
                    const nonZeroItems = items.filter(
                      (item) =>
                        item.warehouseId === warehouse.id &&
                        Number(item.currentQty) !== 0,
                    ).length;
                    return (
                      <tr
                        key={warehouse.id}
                        className={
                          editingWarehouseId === warehouse.id
                            ? "selected-row"
                            : ""
                        }
                      >
                        <td>
                          <b>{<bdi dir="ltr">{warehouse.code}</bdi>}</b>
                        </td>
                        <td>
                          {warehouse.name}
                          <small className="table-subline">
                            {warehouse.isActive ? "فعال" : "بایگانی‌شده"}
                          </small>
                        </td>
                        <td>{statusText(warehouse.warehouseType) || "عمومی"}</td>
                        <td>{warehouse.keeperName || "—"}</td>
                        <td
                          className={nonZeroItems ? "amber-text" : "green-text"}
                        >
                          {formatNumber(nonZeroItems)} قلم
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="row-edit"
                              disabled={!canManageWarehouse(warehouse.id)&&!permissions.displayNameIds?.includes(warehouse.id)}
                              onClick={() =>
                                setEditingWarehouseId(warehouse.id)
                              }
                            >
                              انتخاب / ویرایش
                            </button>
                            {canManageWarehouse(warehouse.id) && permissionAllows(currentUser,'warehouse:define','delete') &&
                              (!permissions.settingsIds || warehouse.keeperUserId===currentUser.id) && Boolean(warehouse.isActive) && (
                              <button
                                type="button"
                                className="row-delete"
                                disabled={Boolean(nonZeroItems)}
                                title={
                                  nonZeroItems
                                    ? "ابتدا موجودی این انبار را انتقال یا صفر کنید"
                                    : "بایگانی انبار"
                                }
                                onClick={() => void archiveWarehouse(warehouse)}
                              >
                                بایگانی
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </SortableTable>
            </div>
          </article>}
          {activeSection === "define" && (editingWarehouse ? canManageWarehouse(editingWarehouse.id)||editingDisplayNameOnly : permissions.canCreate) && <DraftForm draftId={`warehouse:definition:${editingWarehouse?.id || "new"}`}
            key={editingWarehouse?.id || "new-warehouse"}
            className="panel warehouse-form"
            onSubmit={submitWarehouse}
          >
            <div className="panel-head">
              <div>
                <h3>
                  {editingWarehouse
                    ? `ویرایش انبار ${editingWarehouse.name}`
                    : "تعریف انبار جدید"}
                </h3>
                <p>
                  {editingWarehouse
                    ? editingDisplayNameOnly?"فقط نام نمایشی این انبار قابل ویرایش است.":"کد، نام، نوع و انباردار مسئول را ویرایش کنید."
                    : "این بخش برای خانم قوام‌زاده و مدیر تولید فعال است."}
                </p>
              </div>
              {editingWarehouse && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEditingWarehouseId("")}
                >
                  انصراف
                </button>
              )}
            </div>
            <div className="fields two">
              <label>
                کد انبار
                <input
                  name="code"
                  readOnly={editingDisplayNameOnly}
                  defaultValue={editingWarehouse?.code || ""}
                  placeholder="مثلاً WH-QC"
                  required
                />
              </label>
              <label>
                نام انبار
                <input
                  name="name"
                  defaultValue={editingWarehouse?.name || ""}
                  placeholder="مثلاً انبار قرنطینه QC"
                  required
                />
              </label>
              <label>
                نوع انبار
                <select
                  name="warehouseType"
                  disabled={editingDisplayNameOnly}
                  defaultValue={editingWarehouse?.warehouseType || "general"}
                >
                  <option value="general">عمومی</option>
                  <option value="raw">مواد اولیه</option>
                  <option value="cleanroom">کلین‌روم</option>
                  <option value="packaging">بسته‌بندی</option>
                  <option value="finished">محصول نهایی</option>
                  <option value="assembly">مونتاژ</option>
                  <option value="consumable">مصرفی</option>
                  <option value="label">لیبل</option>
                  <option value="scrap">ضایعات</option>
                </select>
              </label>
              <label>
                انباردار مسئول
                <select
                  name="keeperUserId"
                  disabled={editingDisplayNameOnly}
                  defaultValue={editingWarehouse?.keeperUserId || ""}
                >
                  <option value="">انتخاب بعداً</option>
                  {users.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.displayName} — {person.roleTitle}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-actions">
              <button className="secondary" type="submit">
                {editingWarehouse ? "ذخیره ویرایش انبار" : "تعریف انبار"}
              </button>
            </div>
          </DraftForm>}
          {activeSection === "import" && permissions.canImport && <DraftForm draftId="warehouse:import" onSubmit={event=>event.preventDefault()} className="panel import-panel">
            <div className="panel-head">
              <div>
                <h3>ورود اولیه از Excel</h3>
                <p>
                  کد کالا باید همان کد یکتای انبار آنلاین باشد؛ سیستم برای کالا
                  کد تصادفی نمی‌سازد.
                </p>
              </div>
              <span className="badge blue">فقط یک‌بار</span>
            </div>
            <div className="fields two">
              <label>
                انبار مقصد
                <select
                  value={warehouseIdForImport}
                  onChange={(event) =>
                    setWarehouseIdForImport(event.target.value)
                  }
                >
                  <option value="">انتخاب انبار</option>
                {activeWarehouses.filter(w => permissions.importWarehouseIds?.includes(w.id) ?? true).map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                فایل موجودی (.xlsx / .xls / .csv)
                <input
                  type="file" name="warehouseImport"
                  accept=".xlsx,.xls,.csv"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void parseFile(file);
                  }}
                />
              </label>
            </div>
            {fileHeaders.length > 0 && (
              <>
                <div className="import-mapping">
                  <b>ستون‌های فایل</b>
                  {(
                    [
                      ["itemName", "نام کالا"],
                      ["itemCode", "کد کالا (انبار آنلاین)"],
                      ["barcode", "بارکد"],
                      ["quantity", "مقدار / موجودی"],
                      ["unit", "واحد"],
                      ["lotNumber", "Lot"],
                      ["supplier", "تأمین‌کننده"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <select
                        value={importMap[key] ?? -1}
                        onChange={(event) =>
                          setImportMap((current) => ({
                            ...current,
                            [key]: Number(event.target.value),
                          }))
                        }
                      >
                        <option value={-1}>— ندارد —</option>
                        {fileHeaders.map((header, index) => (
                          <option key={`${header}-${index}`} value={index}>
                            {header}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <div className="import-preview">
                  <b>
                    پیش‌نمایش ستون‌ها: {formatNumber(normalizedImportRows.length)} ردیف
                    قابل بررسی از {formatNumber(fileRows.length)} ردیف
                  </b>
                  {invalidImportRows.length > 0 && (
                    <small className="red-text">
                      {formatNumber(invalidImportRows.length)} ردیف مقدار خالی،
                      نامعتبر یا منفی دارد و ثبت نمی‌شود.
                    </small>
                  )}
                  <div className="responsive-table">
                    <SortableTable>
                      <thead>
                        <tr>
                          <th>کد کالا</th>
                          <th>کالا</th>
                          <th>بارکد</th>
                          <th>مقدار</th>
                          <th>واحد</th>
                          <th>Lot</th>
                          <th>تأمین‌کننده</th>
                        </tr>
                      </thead>
                      <tbody>
                        {normalizedImportRows.slice(0, 5).map((row, index) => (
                          <tr key={`${row.itemName}-${index}`}>
                            <td>{row.itemCode || "—"}</td>
                            <td>{row.itemName}</td>
                            <td>{row.barcode || "—"}</td>
                            <td>{formatNumber(row.quantity)}</td>
                            <td>{row.unit}</td>
                            <td>{row.lotNumber || "—"}</td>
                            <td>{row.supplier || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </SortableTable>
                  </div>
                </div>
                <div className="form-actions">
                  <button
                    className="primary"
                    type="button"
                    onClick={() => void importInitial()}
                    disabled={
                      importing ||
                      !warehouseIdForImport ||
                      !normalizedImportRows.length ||
                      Boolean(invalidImportRows.length)
                    }
                  >
                    {importing
                      ? "در حال بررسی یا ثبت موجودی…"
                      : "بررسی و ثبت موجودی اولیه از Excel"}
                  </button>
                </div>
              </>
            )}
          </DraftForm>}
        </div>
      )}
      {activeSection === "access" && (permissions.canReadAccess || permissions.canManage) && (
        <article className="panel warehouse-form warehouse-history warehouse-access-card">
          <div className="panel-head">
            <div>
              <h3>کاربران دارای دسترسی به انبار</h3>
              <p>
                برای هر انبار می‌توانید چند نفر با سطح دسترسی مستقل داشته باشید.
                مسئول اصلی انبار جداگانه در «مدیریت انبارها» تعیین می‌شود.
              </p>
            </div>
            <span className="badge blue">
              {formatNumber(accessMemberCount)} کاربر
            </span>
          </div>
          <div className="fields two warehouse-access-picker">
            <label>
              انبار
              <select
                value={accessWarehouseId}
                onChange={(event) => {
                  setAccessWarehouseId(event.target.value);
                  setAccessUserId("");
                  setAccessLevel("view");
                }}
              >
                <option value="">انتخاب انبار</option>
                {accessWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name} · {warehouse.code}
                  </option>
                ))}
              </select>
            </label>
            <div className="warehouse-access-summary">
              <b>
                مسئول اصلی:{" "}
                {selectedAccessWarehouse?.keeperName || "هنوز تعیین نشده"}
              </b>
              <small>
                کاربران اضافه فقط در همین انبار اجازه مشاهده، ثبت، ویرایش یا
                تأیید می‌گیرند.
              </small>
            </div>
          </div>
          {canManageAccess && <DraftForm draftId="warehouse:access" className="fields four" onSubmit={saveAccess}>
            <label>
              افزودن کاربر
              <select
                value={accessUserId}
                onChange={(event) => setAccessUserId(event.target.value)}
                disabled={!accessWarehouseId}
              >
                <option value="">انتخاب کاربر</option>
                {selectableAccessUsers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.displayName} — {person.roleTitle}
                  </option>
                ))}
              </select>
            </label>
            <label>
              سطح دسترسی
              <select
                value={accessLevel}
                onChange={(event) => setAccessLevel(event.target.value)}
              >
                <option value="view">فقط مشاهده</option>
                <option value="record">ثبت گردش</option>
                <option value="edit">ثبت و ویرایش</option>
                <option value="approve">ثبت و تأیید</option>
              </select>
            </label>
            <div className="form-hint">
              برای تغییر سطح یک کاربر، روی «ویرایش» همان ردیف بزنید؛ سپس سطح
              جدید را ذخیره کنید.
            </div>
            <div className="form-actions">
              <button
                className="primary"
                type="submit"
                disabled={!accessWarehouseId || !accessUserId}
              >
                {accessUserId ? "ذخیره تغییر سطح" : "افزودن دسترسی"}
              </button>
            </div>
          </DraftForm>}
          <div className="responsive-table">
            <SortableTable>
              <thead>
                <tr>
                  <th>کاربر / نقش</th>
                  <th>نوع دسترسی</th>
                  <th>آخرین تغییر</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {selectedAccessWarehouse?.keeperUserId && (
                  <tr className="warehouse-keeper-row">
                    <td>
                      <b>
                        {selectedAccessWarehouse.keeperName || "مسئول اصلی"}
                      </b>
                      <small className="table-subline">مسئول اصلی انبار</small>
                    </td>
                    <td>
                      <span className="badge green">دامنه انبار؛ تابع مجوز نقش</span>
                    </td>
                    <td>از فرم مدیریت انبار</td>
                    <td>{canManageAccess?'برای تغییر، انبار را ویرایش کنید':'فقط مشاهده'}</td>
                  </tr>
                )}
                {accessRowsForWarehouse
                  .filter(
                    (access) =>
                      access.userId !== selectedAccessWarehouse?.keeperUserId,
                  )
                  .map((access) => {
                    const person = users.find(
                      (item) => item.id === access.userId,
                    );
                    return (
                      <tr key={`${access.warehouseId}-${access.userId}`}>
                        <td>
                          <b>{person?.displayName || "کاربر حذف‌شده"}</b>
                          <small className="table-subline">
                            {person?.roleTitle || "—"}
                          </small>
                        </td>
                        <td>
                          <span className="badge blue">
                            {accessLevelLabel(access)}
                          </span>
                        </td>
                        <td>{displayDigits(formatJalaliDateTime(access.updatedAt || ""))}</td>
                        <td>
                          {canManageAccess && (!permissions.accessManageIds || access.userId!==currentUser.id) ? <div className="row-actions">
                            <button
                              type="button"
                              className="row-edit"
                              onClick={() => editAccess(access)}
                            >
                              ویرایش
                            </button>
                            {canRevokeAccess && <button
                              type="button"
                              className="row-delete"
                              onClick={() => void removeAccess(access)}
                            >
                              لغو دسترسی
                            </button>}
                          </div> : 'فقط مشاهده'}
                        </td>
                      </tr>
                    );
                  })}
                {!selectedAccessWarehouse?.keeperUserId &&
                  !accessRowsForWarehouse.length && (
                    <tr>
                      <td colSpan={4} className="empty-cell">
                        ابتدا انبار را انتخاب کنید یا برای آن کاربر اضافه کنید.
                      </td>
                    </tr>
                  )}
              </tbody>
            </SortableTable>
          </div>
        </article>
      )}
      {activeSection === "catalog" && (permissions.canManage || permissions.canCreate) && (
        <>
        {permissionAllows(currentUser,'warehouse:catalog','view')&&(permissions.canManage||currentUser.id==='usr-milad-zamani'||/مدیر تولید|مدیر کل|ادمین سیستم|سرپرست انبارها/.test(currentUser.roleTitle))&&<CatalogIdentityPanel onClassified={(id,category)=>onChanged({catalogItems:catalogItems.map(item=>item.id===id?{...item,category}:item),items:items.map(item=>item.catalogItemId===id?{...item,itemCategory:category}:item)})}/>}
        <article className="panel warehouse-catalog-panel">
          <div className="panel-head">
            <div>
              <h3>شناسنامه مرکزی کالا</h3>
              <p>
                هر کالا یک کد و واحد پایه دارد؛ موجودی همه Lotها، رزرو
                درخواست‌های مونتاژ و مقدار آزاد یکجا محاسبه می‌شود.
              </p>
            </div>
            <span className="badge blue">
              {formatNumber(catalogItems.length)} کالا
            </span>
          </div>
          {permissions.canCreate && <details className="catalog-create"><summary>＋ تعریف کالای جدید در شناسنامه</summary><DraftForm draftId="warehouse:catalog:new" className="fields four" onSubmit={saveCatalogItem}>
            <label>
              کد یکتا
              <input name="code" placeholder="مثلاً PART-UPPER-10" required />
            </label>
            <label>
              نام کالا
              <input name="name" required />
            </label>
            <label>
              گروه
              <input name="category" placeholder="تزریقی، مونتاژ، بسته‌بندی…" />
            </label>
            <label>
              واحد پایه
              <select name="baseUnit">
                <option>عدد</option>
                <option>گرم</option>
                <option>کیلوگرم</option>
                <option>رول</option>
                <option>بسته</option>
              </select>
            </label>
            <label>
              بارکد
              <input name="barcode" />
            </label>
            <label className="full-field">
              توضیحات
              <input name="description" />
            </label>
            <div className="form-actions">
              <button className="primary">افزودن کالا</button>
            </div>
          </DraftForm></details>}
          <label className="table-search">جست‌وجو در شناسنامهٔ همهٔ کالاها
            <label>انبار فهرست کالا<select aria-label="انبار فهرست کالا" value={stockWarehouseId} onChange={e=>setStockWarehouseId(e.target.value)}><option value="all">تجمیع همهٔ انبارهای مجاز</option>{activeWarehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
            <input type="search" value={catalogQuery} onChange={event => setCatalogQuery(event.target.value)} placeholder="نام، کد، گروه، واحد یا بارکد" />
          </label>

          <div className="responsive-table">
            <SortableTable>
              <thead>
                <tr>
                  <th>کد / کالا</th>
                  <th>گروه</th>
                  <th>موجودی کل</th>
                  <th>رزروشده</th>
                  <th>قابل مصرف آزاد</th>
                  <th>واحد</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {displayedCatalogItems.length ? (
                  displayedCatalogItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <b>{item.name}</b>
                        <small className="table-subline">{<bdi dir="ltr">{item.code}</bdi>}</small>
                      </td>
                      <td>{item.category || "—"}</td>
                      <td>{formatNumber(item.onHandQty)}</td>
                      <td
                        className={Number(item.reservedQty) ? "amber-text" : ""}
                      >
                        {formatNumber(item.reservedQty)}
                      </td>
                      <td
                        className={
                          Number(item.availableQty) <= 0 &&
                          Number(item.onHandQty) > 0
                            ? "red-text"
                            : "green-text"
                        }
                      >
                        {formatNumber(item.availableQty)}
                      </td>
                      <td>{item.baseUnit}</td>
                      <td>
                        <span
                          className={`status ${item.isActive ? "done" : "pending"}`}
                        >
                          {item.isActive ? "فعال" : "غیرفعال"}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {Boolean(item.isActive) && assignmentWarehouses.some(w=>!item.assignedWarehouseIds?.includes(w.id)) &&
                            <button type="button" className="row-edit" onClick={()=>void assignCatalogItem(item)}>تخصیص به انبار</button>}
                          <button
                            type="button"
                            className="row-edit"
                            disabled={!canManageCatalog(item.id)}
                            onClick={() => void editCatalogItem(item)}
                          >
                            ویرایش
                          </button>
                          <button
                            type="button"
                            className={
                              item.isActive
                                ? "row-delete"
                                : "secondary small-action"
                            }
                            disabled={!canManageCatalog(item.id) || (Boolean(item.isActive)&&!permissionAllows(currentUser,'warehouse:catalog','delete'))}
                            onClick={() => void toggleCatalogItem(item)}
                          >
                            {item.isActive ? "غیرفعال" : "فعال"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={8} className="empty-cell">
                      {catalogItems.length ? "کالایی مطابق جست‌وجو پیدا نشد." : "با ثبت یا ورود موجودی، شناسنامه کالا به‌صورت خودکار ساخته می‌شود."}
                    </td>
                  </tr>
                )}
              </tbody>
            </SortableTable>
          </div>
          {filteredCatalogItems.length > 0 && <div className="warehouse-stock-pagination">
            <span role="status">نمایش {formatNumber(displayedCatalogItems.length)} از {formatNumber(filteredCatalogItems.length)} کالا؛ جست‌وجو روی همهٔ شناسنامه‌ها انجام می‌شود.</span>
            {displayedCatalogItems.length < filteredCatalogItems.length && <button type="button" className="secondary" onClick={() => setCatalogVisibleCount(count => count + warehousePageSize)}>نمایش {formatNumber(warehousePageSize)} کالای دیگر</button>}
          </div>}
        </article>
        </>
      )}
      {firstReceipt && !firstReceiptAvailable && !message && (
        <p className="panel" role="status">ثبت اولین موجودی برای این کالا و انبار در دسترس نیست. موجودی و دسترسی انبار را در بخش اصلاح دستی بررسی کنید.</p>
      )}
      {["in", "out", "return"].includes(activeSection) && permissions.canMove && (!firstReceipt || firstReceiptAvailable) && (
        <DraftForm draftId={movementDraftId}
          ref={movementFormRef}
          className="panel warehouse-form warehouse-movement-form"
          onSubmit={submitMovement}
        >
          <fieldset className="warehouse-field-lock" disabled={saving}>
          <datalist id="warehouse-people">
            {users.map((person) => (
              <option value={person.displayName} key={person.id} />
            ))}
          </datalist>
          <div className="panel-head">
            <div>
              <h3>{firstReceipt ? "ثبت اولین موجودی" : movementLabel}</h3>
              <p>
                {firstReceipt
                  ? "Lot واقعی، مقدار و دلیل ثبت اولین موجودی را وارد کنید."
                  : "کالا با کد مرکزی انتخاب می‌شود؛ در خروج، Lot از موجودی همان انبار خوانده می‌شود."}
              </p>
            </div>
            {!["in","out","return"].includes(activeSection) && <div className="warehouse-switch">
              <button
                type="button"
                className={movementType === "in" ? "active" : ""}
                onClick={() => changeMovementType("in")}
              >
                ورود
              </button>
              <button
                type="button"
                className={movementType === "out" ? "active" : ""}
                onClick={() => changeMovementType("out")}
              >
                خروج
              </button>
              <button
                type="button"
                className={movementType === "return" ? "active" : ""}
                onClick={() => changeMovementType("return")}
              >
                برگشت
              </button>
            </div>}
          </div>
          <div className="fields four">
            <label>
              انبار
              <select
                name="warehouseId" data-form-context="true" data-review-target="source"
                value={selectedWarehouseId}
                disabled={Boolean(firstReceipt)}
                required
                onChange={event=>void changeFormSelect(event,selectedWarehouseId,value=>{clearMovement();setSelectedWarehouseId(value);})}
              >
                <option value="">انتخاب انبار مجاز</option>
                {recordWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name} · {warehouse.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {movementType === "out" ? "کالا / Lot موجود" : "کالای مرکزی"}
              {movementType === "out" ? (
                <select name="itemId" required data-review-target="item" data-form-context="true" data-searchable-select="true" value={movementItemId} onChange={event=>void changeFormSelect(event,movementItemId,value=>{setMovementItemId(value);setMovementQuantity("");})}>
                  <option value="">انتخاب کالا</option>
                  {sortOutboundLots(stockForMovement).map((item) => (
                    <option key={item.id} value={item.id} disabled={Boolean(item.outboundLot?.blocked)}>
                      {catalogItems.find((row) => row.id === item.catalogItemId)
                        ?.code || "—"}{" "}
                      · {item.itemName} · Lot: {item.lotNumber || "—"} · مانده:{" "}
                      {formatStockQuantity(item.currentQty)} {item.unit} · {outboundLotSummary(item.outboundLot)}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="central-item-picker" data-review-target="item">
                  <input
                    type="hidden"
                    name="catalogItemId"
                    value={selectedCentralItemId}
                    required
                  />
                  <button
                    type="button"
                    className="central-item-picker-toggle"
                    aria-expanded={centralItemPickerOpen}
                    aria-label="انتخاب کالای مرکزی انبار"
                    disabled={Boolean(firstReceipt)}
                    onClick={() => setCentralItemPickerOpen((open) => !open)}
                  >
                    <span>
                      <b>{selectedCentralItem ? `${selectedCentralItem.code} · ${selectedCentralItem.name}` : "انتخاب کد / کالا"}</b>
                      {selectedCentralItem && <small>{selectedCentralItem.baseUnit}{selectedCentralItem.category ? ` · ${selectedCentralItem.category}` : ""}</small>}
                    </span>
                    <i aria-hidden="true">{centralItemPickerOpen ? "⌃" : "⌄"}</i>
                  </button>
                  {centralItemPickerOpen && (
                    <div className="central-item-picker-menu">
                      <input
                        autoComplete="off"
                        aria-label="جست‌وجوی کالای مرکزی انبار"
                        data-form-context="true"
                        placeholder="جست‌وجوی کد یا نام کالا…"
                        value={centralItemPickerQuery}
                        onChange={(event) => setCentralItemPickerQuery(event.target.value)}
                      />
                      <small>{includeNewWarehouseItem?'کاتالوگ مرکزی برای اولین ورود کالا به این انبار':'کالاهای تخصیص‌یافته یا دارای سابقه در انبار انتخاب‌شده'}؛ حداکثر ۶۰ نتیجه</small>
                      <button type="button" className="secondary" onClick={()=>void requestFormContextChange(movementFormRef.current,()=>{clearMovement();setIncludeNewWarehouseItem(v=>!v);})}>{includeNewWarehouseItem?'بازگشت به کالاهای همین انبار':'افزودن کالای جدید از کاتالوگ مرکزی'}</button>
                      <div className="central-item-picker-results" role="listbox">
                        {visibleCentralItems.length ? visibleCentralItems.slice(0, 60).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            aria-selected={item.id === selectedCentralItemId}
                            className={item.id === selectedCentralItemId ? "selected" : ""}
                            onClick={() => {
                              if(item.id===selectedCentralItemId){setCentralItemPickerOpen(false);return;}
                              void requestFormContextChange(movementFormRef.current,()=>{clearMovement();setSelectedCentralItemId(item.id);});
                            }}
                          >
                            <b>{<bdi dir="ltr">{item.code}</bdi>} · {item.name}</b>
                            <small>{item.baseUnit}{item.category ? ` · ${item.category}` : ""}</small>
                          </button>
                        )) : <p>کالایی با این عبارت پیدا نشد.</p>}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </label>
            <label>
              مقدار
              <input
                name="quantity"
                type="text" inputMode="decimal" data-review-target="quantity"
                value={movementQuantity} onChange={event=>setMovementQuantity(event.target.value)}
                max={movementType==="out"?outboundMax:undefined}
                aria-invalid={Boolean(movementQuantityError)}
                aria-describedby={`movement-quantity-help${movementQuantityError?" movement-quantity-error":""}`}
                required
              />
              <small id="movement-quantity-help" aria-live="polite" style={{display:"block"}}>{movementType==="out" ? selectedMovementItem ? `ماندهٔ فیزیکی همین Lot: ${formatStockQuantity(selectedMovementItem.currentQty)} ${selectedMovementItem.unit} · Lot: ${selectedMovementItem.lotNumber || "ثبت نشده"} · ${outboundAvailability?.status==="known" ? `رزرو کل همین کالا در انبار: ${formatStockQuantity(outboundAvailability.pooledReservedQty??0)} ${selectedMovementItem.unit} · ماندهٔ آزاد کل همین کالا در انبار: ${formatStockQuantity(outboundAvailability.pooledAvailableQty??0)} ${selectedMovementItem.unit} · حداکثر قابل خروج: ${formatStockQuantity(outboundMax??0)} ${selectedMovementItem.unit}` : `ماندهٔ آزاد پس از رزرو: نامشخص؛ ${outboundAvailability?.reason || "اطلاعات کامل رزرو در دسترس نیست."} · سقف فیزیکی همین Lot: ${formatStockQuantity(selectedMovementItem.currentQty)} ${selectedMovementItem.unit}`}` : "برای نمایش حداکثر قابل خروج، کالا / Lot را انتخاب کنید." : "مقدار مثبت وارد کنید؛ عدد فارسی و اعشاری پذیرفته می‌شود."}</small>
              {movementQuantityError && <small id="movement-quantity-error" className="form-error" role="alert" style={{display:"block"}}>{movementQuantityError}</small>}
            </label>
            <label>
              واحد
              <input
                value={
                  movementType === "out"
                    ? selectedMovementItem?.unit || "ابتدا کالا را انتخاب کنید"
                    : selectedCentralItem?.baseUnit || "ابتدا کالا را انتخاب کنید"
                }
                disabled
              />
            </label>
          </div>
          <div className="fields four">
            {!hideInboundLot && <label>
              Lot
              {movementType === "out" ? <>
                <select name="outboundLotItemId" data-searchable-select="true" required
                  value={selectedMovementItem?.id || ""} disabled={!selectedMovementItem}
                  aria-invalid={Boolean(selectedMovementItem?.outboundLot?.blocked)} aria-describedby="outbound-lot-status"
                  onChange={event=>{setMovementItemId(event.target.value);setMovementError("");}}>
                  <option value="">ابتدا کالا را انتخاب کنید</option>
                  {outboundLotItems.map(item=><option key={item.id} value={item.id} disabled={Boolean(item.outboundLot?.blocked)}>
                    {item.lotNumber || "Lot ثبت نشده"} · مانده: {formatStockQuantity(item.currentQty)} {item.unit} · {item.id} · {outboundLotSummary(item.outboundLot)}
                  </option>)}
                </select>
                <input type="hidden" name="lotNumber" value={selectedMovementItem?.lotNumber || ""} />
                <small id="outbound-lot-status" role={selectedMovementItem?.outboundLot?.blocked?'alert':undefined} style={{display:'block'}}>{outboundLotSummary(selectedMovementItem?.outboundLot)} {selectedMovementItem?.outboundLot?.reason}</small>
              </> : <input name="lotNumber" key={movementType} required={Boolean(firstReceipt)} placeholder={firstReceipt ? "Lot واقعی کالا" : "Lot (در صورت وجود)"} />}
            </label>}
            {movementType !== "out" && (
              <label>
                تأمین‌کننده
                <input name="supplier" placeholder="برای ورود کالا" />
              </label>
            )}
            <label>
              درخواست‌کننده
              <input
                name="requesterName"
                list="warehouse-people"
                defaultValue={currentUser.displayName}
                placeholder="نام را انتخاب یا تایپ کنید"
              />
            </label>
            <label>
              تحویل‌دهنده
              <input
                name="delivererName"
                list="warehouse-people"
                defaultValue={currentUser.displayName}
                placeholder="نام را انتخاب یا تایپ کنید"
              />
            </label>
          </div>
          <div className="fields three">
            <JalaliDatePicker
              label="تاریخ ثبت ورود / خروج"
              name="movementDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              {movementType === "in" ? "شماره فاکتور/قبض" : "شماره فاکتور"}
              <input name="referenceNo" placeholder="اختیاری" dir={movementType === "in" ? "auto" : undefined} />
            </label>
            <label>
              {firstReceipt ? "دلیل ثبت" : "توضیحات"}
              <textarea name="notes" required={Boolean(firstReceipt)} placeholder={firstReceipt ? "دلیل ثبت اولین موجودی" : "علت، مقصد یا توضیح تکمیلی"} />
            </label>
          </div>
          {movementType==="out" && selectedMovementItem && <p className="context-strip">ماندهٔ این کالا / Lot: {formatStockQuantity(selectedMovementItem.currentQty)} {selectedMovementItem.unit}</p>}
          <FormReview issues={movementIssues} formRef={movementFormRef} busy={saving}/>
          <p className="form-hint">
            تاریخ ثبت، همان تاریخ واقعی گردش ورود، خروج یا برگشت کالا است.
          </p>
          <div className="context-strip">
            <span>ثبت‌کننده</span>
            <b>{currentUser.displayName}</b>
            <span>انباردار ثبت‌شده</span>
            <b>
              {activeWarehouses.find(
                (warehouse) => warehouse.id === selectedWarehouseId,
              )?.keeperName || currentUser.displayName}
            </b>
          </div>
          <div className="form-actions">
            <button className="primary" type="submit" disabled={saving || movementIssues.length>0}>
              {saving ? "در حال ثبت…" : `ثبت ${movementLabel}`}
            </button>
          </div>
          </fieldset>
        </DraftForm>
      )}
      <datalist id="warehouse-catalog-options">
        {catalogItems
          .filter((item) => Boolean(item.isActive))
          .map((item) => (
            <option value={item.name} key={item.id}>
              {item.code} · {item.baseUnit}
            </option>
          ))}
      </datalist>
      {(movementError || message) && (
        <div role={movementError ? "alert" : "status"} className={movementError ? "form-error" : "profile-success"}>
          {movementError ? readableError(movementError) : message}
          {movementError && <DiagnosticReference key={movementReference} reference={movementReference} />}
        </div>
      )}
      {activeSection === "stock" && reorderAlerts.length > 0 && (
        <details className="panel alert-board warehouse-reorder" open={showReorder} onToggle={event=>setShowReorder(event.currentTarget.open)}>
          <summary>هشدار نقطه سفارش <span className="badge red">{formatNumber(reorderAlerts.length)} قلم</span></summary>
          <p className="muted">همه انبارهای مجاز؛ هشدار بر اساس حداقل موجودی است و به‌خودی‌خود سفارش یا گردش ایجاد نمی‌کند.</p>
          {showReorder&&<>          <div className="responsive-table">
            <SortableTable>
              <thead>
                <tr>
                  <th>انبار</th>
                  <th>کالا / Lot</th>
                  <th>موجودی</th>
                  <th>نقطه سفارش</th>
                  <th>مقدار سفارش پیشنهادی</th>
                </tr>
              </thead>
              <tbody>
                {reorderAlerts.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {warehouses.find(
                        (warehouse) => warehouse.id === item.warehouseId,
                      )?.name || "—"}
                    </td>
                    <td>
                      <b>{item.itemName}</b>
                      <small className="table-subline">
                        {item.lotNumber || "بدون Lot"}
                      </small>
                    </td>
                    <td className="red-text">
                      {formatNumber(item.currentQty)} {item.unit}
                    </td>
                    <td>{formatNumber(item.minQty)}</td>
                    <td>
                      {formatNumber(item.reorderQty)} {item.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
</>}
        </details>
      )}
      {activeSection === "stock" && <article className="panel">
        <div className="panel-head">
          <div>
            <h3>نمای موجودی تعدادی</h3>
            <p>
              برای مشاهده تفکیکی، یک انبار را انتخاب کنید؛ خروجی بر اساس همین
              فیلتر ساخته می‌شود.
            </p>
          </div>
          <div className="form-actions">
            <button type="button" className="secondary" onClick={exportStock}>
              خروجی Excel موجودی
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => void authorizedPrint('warehouse:stock')}
            >
              PDF / چاپ
            </button>
          </div>
        </div>
        <div className="fields two">
          <label>
            انبار
            <select
              value={stockWarehouseId}
              onChange={(event) => setStockWarehouseId(event.target.value)}
            >
              <option value="all">همه انبارها</option>
              {activeWarehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span id="warehouse-stock-search-label">جست‌وجوی موجودی</span>
            <input
              value={stockQuery}
              onChange={(event) => setStockQuery(event.target.value)}
              placeholder="نام کالا، محل قرارگیری، بارکد، Lot یا تأمین‌کننده"
              aria-labelledby="warehouse-stock-search-label"
              aria-describedby="warehouse-stock-search-help"
            />
            <small id="warehouse-stock-search-help">برای جست‌وجوی دقیق از «کد:»، «بارکد:» یا «ردیف:» و مقدار آن استفاده کنید.</small>
          </label>
        </div>
        <div className="collection-filter-status" aria-label="فیلترهای موجودی">
          <p role="status">دامنهٔ نتایج: {stockWarehouseId === "all" ? "همهٔ انبارهای مجاز" : activeWarehouses.find(w => w.id === stockWarehouseId)?.name}؛ {formatNumber(sortedStockItems.length)} کالا در انبار</p>
          {stockWarehouseId !== "all" && <button type="button" className="secondary" aria-label="حذف فیلتر انبار" onClick={() => setStockWarehouseId("all")}>انبار: {activeWarehouses.find(w => w.id === stockWarehouseId)?.name} ×</button>}
          {!!stockQuery && <button type="button" className="secondary" aria-label="حذف فیلتر جست‌وجوی موجودی" onClick={() => setStockQuery("")}>جست‌وجو: {stockQuery} ×</button>}
          {(!!stockQuery || stockWarehouseId !== "all") && <button type="button" className="secondary" onClick={clearStockFilters}>نمایش همه انبارهای مجاز</button>}
        </div>
        <CollectionFilterStatus resultCount={sortedStockItems.length} loadedCount={new Set(stockDisplayItems.map(stockGroupKey)).size} recordLabel="کالا در انبار" active={!!stockQuery||stockWarehouseId!=="all"} onClear={clearStockFilters}/>
      </article>}
      {activeSection === "suggestions" && <article className="panel table-panel warehouse-history">
        <div className="panel-head">
          <div>
            <h3>پیشنهادهای انبار از تولید و QC</h3>
            <p>
              ماندهٔ هر بچ از رسیدهای همان سند محاسبه می‌شود. ثبت دریافت از مسیر دریافت فیزیکی بچ انجام می‌شود.
            </p>
          </div>
          {suggestions&&<span className="badge amber">{formatNumber(suggestions.length)} پیشنهاد</span>}
        </div>
        {suggestionsError?<p role="alert">{suggestionsError} <button type="button" onClick={()=>setSuggestionsRetry(n=>n+1)}>تلاش دوباره</button></p>:
         !suggestions?<p role="status">در حال بررسی اسناد بچ و رسیدهای انبار…</p>:<>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>کالا / قطعه</th>
                <th>ماندهٔ دریافت</th>
                <th>مقصد پیشنهادی</th>
                <th>سند بچ / آمار</th>
                <th>Lot خروجی</th>
              </tr>
            </thead>
            <tbody>
              {suggestions.length ? (
                suggestions.slice(0,suggestionsLimit).map((suggestion) => (
                  <tr key={suggestion.id}>
                    <td>{displayDigits(normalizeJalaliDate(suggestion.workDate))}</td>
                    <td>
                      <b>{suggestion.itemName}</b>
                      <div>{suggestion.kind==="injection"?"قطعه سالم تزریق":"ضایعات تزریق"}</div>
                    </td>
                    <td>
                      {formatNumber(suggestion.quantity)} {suggestion.unit}
                      {suggestion.received>0&&<div>دریافت مستند {formatNumber(suggestion.received)} از {formatNumber(suggestion.expected)}</div>}
                    </td>
                    <td>{suggestion.target}</td>
                    <td><bdi>{suggestion.releaseNo||suggestion.sourceId}</bdi>
                      {!suggestion.releaseNo&&<div>سند بچ پیدا نشد. ابتدا آمار و دریافت قبلی را تطبیق دهید.</div>}
                      {suggestion.releaseStatus==='received'&&<div>بچ بسته است. مغایرت را با سند انبار تطبیق دهید.</div>}
                    </td>
                    <td>{suggestion.lotNumber || "—"}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    در انبارهای مجاز شما بچ تزریق با ماندهٔ دریافت پیدا نشد.
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        {suggestions.length>suggestionsLimit&&<button type="button" className="secondary" onClick={()=>setSuggestionsLimit(n=>n+30)}>نمایش پیشنهادهای بیشتر</button>}
        </>}
      </article>}
      {activeSection === "stock" && <article className="panel table-panel warehouse-stock-table" data-output-scope="warehouse:stock">
        <div className="panel-head">
          <div>
            <h3>موجودی فعلی به تفکیک انبار و کالا</h3>
            <p>
              هر ردیف، موجودی تجمیعی یک کالا در یک انبار است؛ تأمین‌کننده و
              مقدار موجود از هرکدام در همان ردیف نمایش داده می‌شود. Lotها و تمام
              اسناد در کاردکس باقی می‌مانند.
            </p>
          </div>

        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                {stockHeader("انبار", "warehouse")}
                {stockHeader("کد کالا", "item")}
                {stockHeader("کالا", "item")}
                <th scope="col">محل قرارگیری</th>
                {stockHeader("موجودی", "quantity")}
                {stockHeader("واحد", "unit")}
                {stockHeader("تأمین‌کننده", "supplier")}
                {stockHeader("حداقل سفارش", "reorder")}
                {stockHeader("حداقل موجودی", "minimum")}
                {stockHeader("آخرین گردش", "date")}
                <th>کاردکس</th>
                {permissions.canManage && <th>ویرایش</th>}
              </tr>
            </thead>
            <tbody>
              {sortedStockItems.length ? (
                displayedStockItems.map((item) => {
                  const low =
                    Number(item.minQty) > 0 &&
                    Number(item.currentQty) <= Number(item.minQty);
                  const catalog = catalogItems.find(
                    (row) => row.id === stockGroupCatalogId(item),
                  );
                  const actionItem = item.actionItem;
                  const suppliers = Array.from(item.suppliers.entries());
                  const warehouseName = warehouses.find(warehouse => warehouse.id === item.warehouseId)?.name || "—";
                  return (
                    <tr
                      key={stockGroupKey(item)}
                    >
                      <td>
                        <b>
                          {warehouseName}
                        </b>
                      </td>
                      <td>
                        <b>{catalog?.code || "بدون کد مرکزی"}</b>
                      </td>
                      <td>
                        <button type="button" className="row-edit" disabled={cardexLoading||!hasCardex(item)} onClick={()=>void openCardex(item)}>{stockGroupItemName(item)}</button>
                        <small className="table-subline">
                          {item.lots.size
                            ? `${formatNumber(item.lots.size)} Lot`
                            : item.id ? "بدون Lot" : "تخصیص‌یافته؛ بدون ردیف موجودی"}
                        </small>
                      </td>
                      <td style={{ maxWidth:"12rem", overflowWrap:"anywhere" }}>
                        <bdi>{item.storageLocation || "—"}</bdi>
                        {actionItem?.id && actionItem.catalogItemId && !item.rivetDisplayCatalogItemId && permissions.stockLocationWarehouseIds?.includes(item.warehouseId) &&
                          <small className="table-subline">
                            <button type="button" className="row-edit" style={{ whiteSpace: "nowrap" }}
                              aria-label={`ویرایش محل ${item.itemName} در ${warehouseName}`}
                              onClick={() => void setStockLocation(actionItem,warehouseName)}>
                              {item.storageLocation ? "تغییر" : "تعیین"}
                            </button>
                          </small>}
                      </td>
                      <td
                        className={
                          low || Number(item.currentQty) < 0
                            ? "red-text"
                            : "green-text"
                        }
                      >
                        {formatNumber(item.currentQty)}
                        {low && " ⚠"}
                        {catalog?.code === "ES018" && item.unit === "عدد" && warehouses.some(w => w.id === item.warehouseId && w.code === "WH-ASSEMBLY") && (
                          <small className="table-subline">
                            پین خام {formatNumber(item.stageQty.raw)}
                            {item.stageQty.side !== 0 && <> · خروجی پرچ بغل {formatNumber(item.stageQty.side)}</>}
                            {item.stageQty.other !== 0 && <> · سایر یا تعیین‌نشده {formatNumber(item.stageQty.other)}</>}
                          </small>
                        )}
                      </td>
                      <td>{item.unit}</td>
                      <td>
                        {suppliers.length
                          ? suppliers.map(([name, quantity]) => (
                              <small className="table-subline" key={name}>
                                {name}: {formatNumber(quantity)}
                              </small>
                            ))
                          : "—"}
                      </td>
                      <td>
                        {Number(item.reorderQty)
                          ? formatNumber(item.reorderQty)
                          : "—"}
                      </td>
                      <td>
                        {Number(item.minQty) ? formatNumber(item.minQty) : "—"}
                      </td>
                      <td>{normalizeJalaliDate(item.lastMovementAt) || "—"}</td>
                      <td>
                        <button
                          type="button"
                          className="row-edit"
                          disabled={cardexLoading || !hasCardex(item)}
                          onClick={() => void openCardex(item)}
                        >
                          مشاهده
                        </button>
                      </td>
                      {permissions.canManage && (
                        <td>
                          <button
                            type="button"
                            className="row-edit"
                            disabled={!actionItem?.id || Boolean(item.rivetDisplayCatalogItemId) || (!canManageWarehouse(item.warehouseId)&&!permissions.reorderIds?.includes(item.warehouseId))}
                            onClick={() => actionItem && void setReorder({...actionItem,minQty:item.minQty,reorderQty:item.reorderQty})}
                          >
                            تنظیم
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={permissions.canManage ? 12 : 11}
                    className="empty-cell"
                  >
                    {items.length
                      ? "موردی مطابق جست‌وجو پیدا نشد."
                      : "موجودی قابل مشاهده‌ای برای این حساب دریافت نشده است؛ محدوده دسترسی انبار را بررسی کنید."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        {sortedStockItems.length > 0 && <div className="warehouse-stock-pagination">
          <span role="status">نمایش {formatNumber(displayedStockItems.length)} از {formatNumber(sortedStockItems.length)} قلم مطابق فیلتر؛ جست‌وجو در همهٔ اقلام انجام می‌شود.</span>
          {displayedStockItems.length < sortedStockItems.length && <button type="button" className="secondary" onClick={() => setStockVisibleCount(count => count + warehousePageSize)}>نمایش {formatNumber(warehousePageSize)} قلم دیگر</button>}
        </div>}
      </article>}
      {(activeSection === "stock" || activeSection === "history") && cardex && cardexSubject && (
        <article className="panel table-panel inventory-cardex-panel" data-output-scope="warehouse:history">
          {(cardex.reconciliation||[]).map(row=><UnlinkedReview
            key={JSON.stringify([currentUser.id,historyScopeKey,historyFilters,historyFilterError,row.id,row.difference])}
            row={row} warehouseId={cardex.warehouseId} filters={historyFilters} filterError={historyFilterError}>
            {cardex.catalogItem&&permissions.canManage&&userCan(currentUser,'warehouse','approve')&&
              <button type="button" className="secondary" onClick={()=>void reconcileCardexItem(row)}>بررسی و ثبت سند مبنا</button>}
          </UnlinkedReview>)}

          {Boolean(cardex.reconciliationDifference)&&<p className="form-error" role="alert">ماندهٔ اسناد ({formatNumber(cardex.ledgerBalance||0)}) با موجودی فعلی ({formatNumber(cardex.balance)}) برابر نیست؛ اختلاف {formatNumber(cardex.reconciliationDifference||0)} {cardexSubject.baseUnit}. سند موجودی اول دوره یا اصلاحی نیازمند بررسی مسئول است؛ هیچ سند تاریخی حدسی ساخته نشده است.</p>}
          <div className="panel-head">
            <div>
              <p className="eyebrow">کاردکس تعدادی</p>
              <h3>
                {cardexSubject.name} · {<bdi dir="ltr">{cardexReference}</bdi>}
              </h3>
              <p>
                {warehouses.find(
                  (warehouse) => warehouse.id === cardex.warehouseId,
                )?.name || "همه انبارها"}
              </p>
            </div>
            <div className="row-actions no-print">
              <button
                type="button"
                className="secondary"
                onClick={exportCardex}
              >
                خروجی Excel
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => void authorizedPrint('warehouse:history')}
              >
                PDF / چاپ
              </button>
              <button
                type="button"
                className="row-delete"
                onClick={() => setCardex(null)}
              >
                بستن
              </button>
            </div>
          </div>
          <div className="report-kpis">
            <article className="panel">
              <span>جمع ورود</span>
              <strong className="green-text">
                {formatNumber(cardex.totalIn)}
              </strong>
              <small>{cardexSubject.baseUnit}</small>
            </article>
            <article className="panel">
              <span>جمع خروج</span>
              <strong className="red-text">
                {formatNumber(cardex.totalOut)}
              </strong>
              <small>{cardexSubject.baseUnit}</small>
            </article>
            <article className="panel">
              <span>مانده فعلی</span>
              <strong>{formatNumber(cardex.balance)}</strong>
              <small>{cardexSubject.baseUnit}</small>
            </article>
          </div>
          <div className="responsive-table">
            <SortableTable>
              <thead>
                <tr>
                  <th>تاریخ / سند</th>
                  <th>شماره فاکتور/قبض</th>
                  <th>زمان ثبت</th>
                  <th>نوع گردش</th>
                  <th>Lot</th>
                  <th>ورود</th>
                  <th>خروج</th>
                  <th>مانده</th>
                  <th>درخواست‌کننده / تحویل‌دهنده</th>
                  <th>ثبت‌کننده</th>
                  <th>توضیحات</th>
                </tr>
              </thead>
              <tbody>
                {cardex.entries.length ? (
                  cardex.entries.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <b>{displayDigits(normalizeJalaliDate(row.movementDate))}</b>
                        {row.referenceNo && row.referenceNo !== row.invoiceNo ? (
                          <small className="table-subline">{row.referenceNo}</small>
                        ) : null}
                      </td>
                      <td><bdi dir="ltr">{row.invoiceNo || "—"}</bdi></td>
                      <td>
                        <time dateTime={row.createdAt || undefined}>{formatEventTime(row.createdAt)}</time>
                        <SterileGateTimes row={row} className="table-subline" />
                      </td>
                      <td>{historyMovementLabel(row)}</td>
                      <td>{row.lotNumber || "—"}</td>
                      <td className="green-text">
                        {row.incomingQty ? formatNumber(row.incomingQty) : "—"}
                      </td>
                      <td className="red-text">
                        {row.outgoingQty ? formatNumber(row.outgoingQty) : "—"}
                      </td>
                      <td>
                        <b>{formatNumber(row.runningBalance)}</b>
                      </td>
                      <td>
                        {row.requesterName || "—"}
                        <small className="table-subline">
                          تحویل: {row.delivererName || "—"}
                        </small>
                      </td>
                      <td>{row.createdByName}</td>
                      <td>{row.notes || "—"}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={11} className="empty-cell">
                      برای این کالا در این انبار گردش ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </SortableTable>
          </div>
        </article>
      )}
      {activeSection === "history" && <article className="panel table-panel warehouse-history" data-output-scope="warehouse:history">
        <div className="panel-head">
          <div>
            <h3>گردش‌های ورود و خروج</h3>
            <p>
              برای مرتب‌سازی، روی عنوان ستون بزنید. این سوابق حذف نمی‌شوند تا
              ردگیری انبار حفظ شود.
            </p>
          </div>
          <label className="table-search">جست‌وجو در تمام گردش‌های مجاز
            <input type="search" value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} placeholder="کالا، Lot، تاریخ، انبار یا نام فرد" />
          </label>
          <span className="badge blue">
            {formatNumber(historyTotal)} گردش
          </span>
          <button type="button" className="secondary" disabled={historyExporting||!!historyFilterError||!historyTotal} onClick={()=>void exportCompleteHistory()}>اکسل همه نتایج</button>
          <button type="button" className="secondary" disabled={historyExporting||!!historyFilterError||!historyTotal} onClick={()=>void printCompleteHistory()}>چاپ همه نتایج</button>
        </div>
        <div className="fields four warehouse-ledger-filters">
          <label>نوع گردش<select aria-label="نوع گردش" value={historyFilters.type} onChange={e=>updateHistoryFilters({type:e.target.value})}>
            <option value="all">همهٔ انواع</option><option value="in">ورود</option><option value="out">خروج</option><option value="transfer">انتقال با سند قطعی</option><option value="other">سایر گردش‌ها</option>
            {!['all','in','out','transfer','other'].includes(historyFilters.type)&&<option value={historyFilters.type}>نوع نامعتبر</option>}
          </select></label>
          <label>انبار گردش<select aria-label="انبار گردش" value={historyFilters.warehouseId} onChange={e=>updateHistoryFilters({warehouseId:e.target.value})}>
            <option value="">همهٔ انبارهای مجاز</option>{warehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
            {historyFilters.warehouseId&&!warehouses.some(w=>w.id===historyFilters.warehouseId)&&<option value={historyFilters.warehouseId}>شناسهٔ انبار نامعتبر یا خارج از دسترسی</option>}
          </select></label>
          <label>کالای مرکزی گردش<select aria-label="کالای مرکزی گردش" value={historyFilters.catalogItemId} onChange={e=>updateHistoryFilters({catalogItemId:e.target.value})}>
            <option value="">همهٔ کالاها، همراه نگاشت نامشخص</option>{historyCatalogOptions.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
            {historyFilters.catalogItemId&&!historyCatalogOptions.some(c=>c.id===historyFilters.catalogItemId)&&<option value={historyFilters.catalogItemId}>شناسهٔ کالا نامعتبر یا نگاشت نامشخص</option>}
          </select></label>
          <div className="fields two" style={{gridColumn:'1 / -1'}}>
            <JalaliDatePicker label="گردش از تاریخ" value={historyFilters.from} onChange={from=>updateHistoryFilters({from})} allowTextInput/>
            <JalaliDatePicker label="گردش تا تاریخ" value={historyFilters.to} onChange={to=>updateHistoryFilters({to})} allowTextInput/>
          </div>
          <button type="button" className="secondary" onClick={()=>writeHistoryFilters(readWarehouseLedgerFilters(new URLSearchParams()).filters)}>پاک‌کردن فیلتر گردش</button>
        </div>
        <p className="form-hint">ابتدا و انتهای بازه شامل همان روزند. کالا با شناسهٔ مرکزی در همهٔ Lotها فیلتر می‌شود؛ نگاشت تاریخی نامشخص حدس زده نمی‌شود. انتقال فقط با سند قطعی جدا می‌شود و جهت ورود/خروج آن محفوظ است.</p>
        {historyFilterError&&<p className="form-error" role="alert">{historyFilterError}</p>}
        {historyError && <p className="form-error" role="alert">{readableError(historyError)} <button type="button" className="secondary" onClick={() => setHistoryRetry(value => value + 1)}>تلاش دوباره</button></p>}
        {historyLoading && <p role="status">در حال دریافت گردش‌های انبار…</p>}
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                {movementHeader("نوع", "type")}
                {movementHeader("تاریخ", "date")}
                {movementHeader("انبار", "warehouse")}
                {movementHeader("کالا", "item")}
                {movementHeader("مقدار", "quantity")}
                {movementHeader("Lot", "lot")}
                {movementHeader("درخواست‌کننده", "requester")}
                {movementHeader("تحویل‌دهنده", "deliverer")}
                {movementHeader("انباردار", "keeper")}
              </tr>
            </thead>
            <tbody>
              {historyRecords.length ? (
                historyRecords.map((movement) => (
                  <tr key={movement.id} data-movement-id={movement.id}>
                    <td>
                      <span
                        className={`status ${movement.movementType === "out" ? "pending" : "done"}`}
                      >
                        {movement.ledgerType==='transfer'?`انتقال — ${historyMovementLabel(movement)}`:historyMovementLabel(movement)||'نوع نامشخص'}
                      </span>
                    </td>
                    <td>{displayDigits(normalizeJalaliDate(movement.movementDate))}</td>
                    <td>{movement.warehouseName}</td>
                    <td>
                      {hasCardex(items.find(i=>i.id===movement.itemId&&i.warehouseId===movement.warehouseId))
                        ? <button type="button" className="row-edit" disabled={cardexLoading} onClick={()=>void openCardex(items.find(i=>i.id===movement.itemId&&i.warehouseId===movement.warehouseId)!)}>{movement.itemName}</button>
                        : <b>{movement.itemName}</b>}
                      <button type="button" className="secondary" aria-label={`جزئیات سند ${movement.referenceNo||movement.id}`} onClick={e=>{historyDetailButton.current=e.currentTarget;setHistoryDetail(movement);}}>جزئیات سند</button>
                    </td>
                    <td>
                      {formatNumber(movement.quantity)} {movement.unit}
                    </td>
                    <td>{movement.lotNumber || "—"}</td>
                    <td>{movement.requesterName || "—"}</td>
                    <td>{movement.delivererName || "—"}</td>
                    <td>{movement.keeperName || "—"}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="empty-cell">
                    {historyLoading ? "در حال دریافت…" : historyTotal ? "گردشی در این صفحه پیدا نشد." : historyHasFilters ? "گردشی مطابق فیلترهای انتخاب‌شده پیدا نشد." : "هنوز گردش انباری ثبت نشده است."}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
        {!historyLoading && !historyError && historyTotal > 0 && <div className="warehouse-stock-pagination">
          <label>تعداد در صفحه<select aria-label="تعداد گردش در صفحه" value={warehousePageSize} onChange={e=>{historySizeChosen.current=true;setWarehousePageSize(Number(e.target.value));}}>{[20,50,100].map(n=><option key={n} value={n}>{formatNumber(n)}</option>)}</select></label>
          <span role="status">نمایش {formatNumber(historyPage * warehousePageSize + 1)} تا {formatNumber(Math.min((historyPage + 1) * warehousePageSize, historyTotal))} از {formatNumber(historyTotal)} گردش مجاز</span>
          <div className="row-actions">
            <button type="button" className="secondary" disabled={historyPage===0} onClick={()=>setHistoryPage(0)}>صفحه اول</button>
            {historyPage > 0 && <button type="button" className="secondary" onClick={() => setHistoryPage(page => page - 1)}>صفحهٔ قبل</button>}
            {(historyPage + 1) * warehousePageSize < historyTotal && <button type="button" className="secondary" onClick={() => setHistoryPage(page => page + 1)}>صفحهٔ بعد</button>}
            <label>صفحه<select aria-label="شماره صفحه گردش" value={historyPage} onChange={e=>setHistoryPage(Number(e.target.value))}>{Array.from({length:Math.ceil(historyTotal/warehousePageSize)},(_,i)=><option key={i} value={i}>{formatNumber(i+1)}</option>)}</select></label>
            <button type="button" className="secondary" disabled={(historyPage+1)*warehousePageSize>=historyTotal} onClick={()=>setHistoryPage(Math.max(0,Math.ceil(historyTotal/warehousePageSize)-1))}>صفحه آخر</button>
          </div>
        </div>}
        {historyDetail&&<section className="panel" aria-label="جزئیات گردش">
          <h3>جزئیات سند {historyDetail.referenceNo||historyDetail.id}</h3>
          <dl>{[['شناسه گردش',historyDetail.id],['انبار',historyDetail.warehouseName],['کالا',historyDetail.itemName],['مقدار',`${formatNumber(historyDetail.quantity)} ${historyDetail.unit}`],['تاریخ',historyDetail.movementDate],['Lot',historyDetail.lotNumber||'ثبت نشده'],['ثبت‌کننده',historyDetail.createdByName],['توضیحات',historyDetail.notes||'—']].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
            {historyDetail.invoiceNo&&<div><dt>شماره فاکتور/قبض</dt><dd><bdi dir="ltr">{historyDetail.invoiceNo}</bdi></dd></div>}
          </dl>
          {(historyDetail.movementParts?.length||0)>1&&<details open><summary>گردش‌های منبع این سند</summary><ul>{historyDetail.movementParts!.map(part=><li key={part.id}><bdi dir="ltr">{part.id}</bdi> · {formatNumber(part.quantity)} {historyDetail.unit} · Lot {part.lotNumber||'ثبت نشده'}</li>)}</ul></details>}
          <button type="button" onClick={()=>{setHistoryDetail(null);historyDetailButton.current?.focus();}}>بستن جزئیات سند</button>
        </section>}
      </article>}
      {dialogNode}
    </section>
  );
}
