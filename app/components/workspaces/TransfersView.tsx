"use client";

import { DiagnosticReference, useDiagnosticError } from '../DiagnosticReference';
import {DraftForm,useDraftCommitter,useDraftState} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {releaseCanReceive} from "../../lib/qc-receipt-policy.mjs";
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {readableError} from "../../lib/ui-feedback.mjs";
import {FormReview,focusReviewTarget} from "../../components/FormReview";
import {refreshCommittedRecord} from "../../lib/form-review.mjs";
import {markFormSaved,requestFormContextChange,changeFormSelect} from "../../lib/form-context.mjs";
import {PurchaseCleanroomCustody} from "../../components/PurchaseCleanroomCustody";
import {warehouseQuantity,warehouseFormReview} from "../../lib/warehouse-form.mjs";
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";


import {
  normalizeSelectSearch,
} from "../../lib/select-search.mjs";






import type {FactoryUser,Warehouse,InventoryItem,TransferPermissions,WarehouseTransfer,QualityRelease} from './WorkspaceTypes';
import {useActionDialog,formatNumber,toJalaliString,normalizeJalaliDate,JalaliDatePicker} from "./WorkspaceShared";
import {ComponentProcessing,formatJalaliDateTime} from './WorkspacePrivate';


function InjectionReceiptVariances({reload}:{reload:number}) {
  const [open,setOpen]=useState(false);
  const [status,setStatus]=useState("open");
  const [page,setPage]=useState<{rows:QualityRelease[];next:string|null;canClose:boolean}>({rows:[],next:null,canClose:false});
  const [cursor,setCursor]=useState<string|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [saving,setSaving]=useState(false);
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    setLoading(true);setError("");
    const params=new URLSearchParams({scope:"injection-receipt-variances",status,pageSize:"40"});
    if(cursor)params.set("cursor",cursor);
    void fetch("/api/quality-releases?"+params,{cache:"no-store",signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error("دریافت دفتر مغایرت انجام نشد.");
      const data=await response.json() as {releases:QualityRelease[];nextCursor:string|null;canCloseVariance:boolean};
      if(!controller.signal.aborted)setPage(previous=>({
        rows:cursor?[...new Map([...previous.rows,...data.releases].map(row=>[row.id,row])).values()]:data.releases,
        next:data.nextCursor,canClose:data.canCloseVariance
      }));
    }).catch(e=>{if(!controller.signal.aborted)setError(readableError(e));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[open,status,cursor,refresh,reload]);
  async function closeVariance(event:FormEvent<HTMLFormElement>,id:string) {
    event.preventDefault();
    if(saving)return;
    const form=event.currentTarget;
    setSaving(true);setError("");
    try {
      const response=await fetch("/api/quality-releases",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"close-injection-receipt-variance",id,reason:new FormData(form).get("reason")})});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||"بستن مغایرت انجام نشد.");
      markFormCommitted(form);
      setCursor(null);setRefresh(n=>n+1);
    }catch(e){setError(e instanceof Error?e.message:"بستن مغایرت انجام نشد.");}
    finally{setSaving(false);}
  }
  return <article className="panel table-panel">
    <button type="button" className="secondary" aria-expanded={open} onClick={()=>{setCursor(null);setOpen(!open);}}>دفتر مغایرت تحویل تزریق به کلین‌روم</button>
    {open&&<>
      <label>وضعیت مغایرت<select value={status} onChange={e=>{setPage({rows:[],next:null,canClose:false});setCursor(null);setStatus(e.target.value);}}><option value="open">باز</option><option value="closed">بسته‌شده</option></select></label>
      <div aria-live="polite">{loading&&"در حال دریافت…"}{error&&<><span role="alert">{error}</span> <button type="button" onClick={()=>setRefresh(n=>n+1)}>تلاش دوباره</button></>}{!loading&&!error&&!page.rows.length&&"مغایرتی با این وضعیت ثبت نشده است."}</div>
      {page.rows.length>0&&<div className="responsive-table"><table><thead><tr>{["سند و بچ","کالا و Lot","اعلام تزریق","پس از عملیات","تحویل واقعی","اختلاف","علت","ثبت‌کننده","زمان ثبت","تعیین تکلیف"].map(label=><th key={label}>{label}</th>)}</tr></thead>
        <tbody>{page.rows.map(row=><tr key={row.id}><td>{row.releaseNo}<small className="table-subline">{row.sourceRecordId}</small></td><td>{row.itemName}<small className="table-subline">{row.lotNumber||"—"}</small></td>
          <td>{formatNumber(row.declaredQuantity??0)}</td><td>{formatNumber(row.expectedQuantity??0)}</td><td>{formatNumber(row.countedQuantity??0)}</td><td dir="ltr">{formatNumber((row.countedQuantity??0)-(row.expectedQuantity??0))}</td>
          <td>{row.varianceReason}</td><td>{row.varianceActor}</td><td>{formatJalaliDateTime(row.varianceAt||"")}</td>
          <td>{row.varianceStatus==="closed"?<>{row.resolution}<small className="table-subline">{row.closedByName} · {formatJalaliDateTime(row.closedAt||"")}</small></>:
            page.canClose?<DraftForm draftId={`warehouse:injection-variance:${row.id}`} onSubmit={event=>void closeVariance(event,row.id)}>
              <label>توضیح نهایی<textarea name="reason" maxLength={1000} required/></label><button className="secondary" type="submit" disabled={saving}>بستن مغایرت</button>
            </DraftForm>:"باز"}</td></tr>)}</tbody></table></div>}
      {page.next&&<button type="button" className="secondary" disabled={loading} onClick={()=>setCursor(page.next)}>مشاهدهٔ بیشتر</button>}
    </>}
  </article>;
}
function ReleaseReceiptDraft({id,onDate,countable,withInvoice,children}:{id:string;onDate:(id:string,date:string)=>void;countable:boolean;withInvoice:boolean;children:React.ReactNode}){
 const draftId = `warehouse:release-receipt:${id}`;
 const [date,setDate]=useDraftState(draftId,"date",()=>toJalaliString(new Date()));
 const [quantity,setQuantity]=useDraftState(draftId,"countedQuantity","");
 const [reason,setReason]=useDraftState(draftId,"varianceReason","");
 useEffect(()=>{onDate(id,date);},[id,date,onDate]);
 return <DraftForm draftId={draftId} onSubmit={event=>event.preventDefault()}>
   <JalaliDatePicker label="تاریخ خروج / ورود انبار" value={date} onChange={setDate}/>
   {withInvoice&&<label>شماره فاکتور/قبض<input name="invoiceNo" placeholder="اختیاری" dir="auto" autoComplete="off"/></label>}
   {countable && <>
     <label>تعداد واقعی تحویل به کلین‌روم<input type="text" inputMode="numeric" name="countedQuantity" value={quantity} onChange={event=>setQuantity(event.target.value)}/></label>
     <label>علت مغایرت تعداد<textarea name="varianceReason" maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)}/></label>
   </>}
   {children}
 </DraftForm>;
}
type RawPartOption = {id:string;itemName:string;itemCode:string;lotNumber:string};
const rawPartsDraftId="warehouse:transfer:raw-parts";

function RawPartsRequestForm({userId,sources,onSaved}:{userId:string;sources:NonNullable<TransferPermissions['rawPartsSources']>;onSaved:(source:string)=>Promise<void>}) {
  const [open,setOpen]=useState(false);
  const [selectedSource,setSelectedSource]=useDraftState(rawPartsDraftId,"sourceCode","");
  const [itemId,setItemId]=useDraftState(rawPartsDraftId,"itemId","");
  const source=sources.find(row=>row.code===selectedSource)??sources[0];
  const sourceCode=source?.code??"";
  const [catalog,setCatalog]=useState<{code:string;items:RawPartOption[]}|null>(null);
  const items=catalog?.code===sourceCode?catalog.items:[];
  const [loading,setLoading]=useState(false);
  const [loadError,setLoadError]=useState("");
  const [attempt,setAttempt]=useState(0);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const busy=useRef(false);
  useEffect(()=>{
    if(!open||!sourceCode)return;
    const controller=new AbortController();
    setLoading(true);
    setLoadError("");
    async function load() {
      try {
        const query = new URLSearchParams({rawParts:"1",sourceCode});
        const response=await fetch(`/api/warehouse-transfers?${query}`,{cache:"no-store",signal:controller.signal});
        const data=await response.json() as {items?:RawPartOption[];error?:string};
        if(!response.ok)throw Error(data.error||"دریافت قطعات انبار مبدأ انجام نشد.");
        if(!controller.signal.aborted)setCatalog({code:sourceCode,items:data.items??[]});
      } catch(error) {
        if(!controller.signal.aborted)setLoadError(readableError(error));
      } finally {
        if(!controller.signal.aborted)setLoading(false);
      }
    }
    void load();
    return ()=>controller.abort();
  },[open,attempt,userId,sourceCode]);

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy.current||!source||!items.some(item=>item.id===itemId))return;
    busy.current=true;
    setSaving(true);
    setError("");
    const form=event.currentTarget, values=new FormData(form);
    try {
      const response=await operationFetch("/api/warehouse-transfers",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"request-raw-parts",sourceCode,itemId,quantity:values.get("quantity"),
          movementDate:values.get("movementDate"),notes:values.get("notes")}),
      },userId);
      const data=await response.json() as {error?:string};
      if(!response.ok)throw Error(data.error||"ثبت درخواست قطعه انجام نشد.");
      markFormCommitted(form);
      form.reset();
      markFormSaved(form);
      setOpen(false);
      await onSaved(source.name);
    } catch(error) {
      setError(readableError(error));
    } finally {
      busy.current=false;
      setSaving(false);
    }
  }
  return <article className="panel transfer-form">
    <button type="button" className="secondary" aria-expanded={open} aria-controls="raw-parts-request" disabled={saving}
      onClick={()=>setOpen(!open)}>درخواست قطعه برای کلین‌روم</button>
    <div id="raw-parts-request" hidden={!open}>
      {open&&<>
        {loading&&<p role="status">در حال دریافت قطعات و سری ساخت…</p>}
        {loadError&&<div role="alert" className="form-error">{loadError} <button type="button" onClick={()=>setAttempt(value=>value+1)}>تلاش دوباره</button></div>}
        {!loading&&!loadError&&catalog?.code===sourceCode&&items.length===0&&<p role="status">قطعهٔ شمارشی در انبار انتخاب‌شده پیدا نشد.</p>}
        {error&&<div role="alert" className="form-error">{error}</div>}
        <DraftForm draftId={rawPartsDraftId} onSubmit={submit}>
          <label>انبار مبدأ
            <select name="sourceCode" data-no-draft data-form-context="true" value={sourceCode} disabled={saving}
              onChange={event=>void changeFormSelect(event,sourceCode,value=>{setSelectedSource(value);setItemId("");setCatalog(null);setError("");setLoadError("");})}>
              {sources.map(row=><option key={row.code} value={row.code}>{row.name}</option>)}
            </select>
          </label>
          <fieldset className="warehouse-field-lock" disabled={saving||loading||Boolean(loadError)||!items.length}>
            <div className="fields two">
              <label>قطعه و سری ساخت
                <select name="itemId" data-no-draft required data-searchable-select="true"
                  value={items.some(item=>item.id===itemId)?itemId:""} onChange={event=>setItemId(event.currentTarget.value)}>
                  <option value="">انتخاب قطعه</option>
                  {items.map(item=><option key={item.id} value={item.id}>{item.itemName} · {item.itemCode} · {item.lotNumber.trim()||"سری ساخت ثبت نشده"}</option>)}
                </select>
              </label>
              <label>تعداد قطعه<input type="text" name="quantity" inputMode="numeric" required/></label>
              <JalaliDatePicker label="تاریخ درخواست" name="movementDate" defaultValue={toJalaliString(new Date())}/>
              <label>توضیحات<textarea name="notes" maxLength={1000}/></label>
            </div>
            <div className="form-actions"><button type="submit" className="primary">{saving?"در حال ثبت…":"ثبت درخواست قطعه"}</button></div>
          </fieldset>
        </DraftForm>
      </>}
    </div>
  </article>;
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
  const commitDraft=useDraftCommitter();
  const [rawFormRevision,setRawFormRevision]=useState(0);
  const [message,setMessage]=useState("");
  const [itemId,setItemId]=useDraftState("warehouse:transfer:new","itemId","");
  const [quantity,setQuantity]=useDraftState("warehouse:transfer:new","quantity","");
  const [sourceWarehouseId, setSourceWarehouseId] = useDraftState("warehouse:transfer:new","sourceWarehouseId","");
  const [targetWarehouseId, setTargetWarehouseId] = useDraftState("warehouse:transfer:new","targetWarehouseId","");
  const [error, setError, diagnosticReference] = useDiagnosticError();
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
  const statusLabel: Record<WarehouseTransfer["status"], string> = {
    requested: "در انتظار ارسال مبدا",
    dispatched: "ارسال شد - منتظر تایید مقصد",
    returning: "در حال برگشت به مبدأ",
    returned: "برگشت در مبدأ تحویل شد",
    received: "دریافت و تکمیل شد",
  };
  const {openDialog,dialogNode}=useActionDialog();
  const transferNeedle = normalizeSelectSearch(transferQuery);
  const filteredTransfers = transfers.filter(row => focusedOnlyId ? row.id === focusedOnlyId : !transferNeedle || normalizeSelectSearch(
    [row.transferNo,row.sourceWarehouseName,row.targetWarehouseName,row.itemName,row.lotNumber,
      row.requestedByName,row.status,statusLabel[row.status],row.returnReason,row.rejectedByName,row.returnedByName,row.qcStatus,row.requestedAt].join(" "),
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
    action: "dispatch" | "receive" | "deliver-raw-parts" | "reject-delivery" | "confirm-return",
    submittedForm?: HTMLFormElement,
  ) => {
    if(operationBusy.current)return;operationBusy.current=true;
    setError("");setMessage("");setSaving(true);
    try {
    const rejecting=action==="reject-delivery";
    let decision:Record<string,string>|null=null;
    if(rejecting||action==="confirm-return"){
      decision=await openDialog({
        title:rejecting?"رد کل حواله در مقصد":"تأیید وصول فیزیکی در مبدأ",
        description:rejecting?"دریافت مقصد بسته می‌شود. تا وصول در مبدأ، کالا در هیچ‌یک از دو انبار قابل برداشت نیست.":"فقط پس از تحویل گرفتن تمام کالا تأیید کنید. کل مقدار به همان ردیف مبدأ برمی‌گردد.",
        details:<p>{transfer.transferNo} · {transfer.itemName} · {formatNumber(transfer.quantity)} {transfer.unit} · سری <bdi>{transfer.lotNumber||"ثبت نشده"}</bdi></p>,
        confirmLabel:rejecting?"ثبت رد و برگشت":"کل کالا را تحویل گرفتم",
        ...(rejecting?{draftId:`warehouse:reject-delivery:${transfer.id}`,tone:"danger",fields:[{
          type:"textarea",name:"reason",label:"علت رد حواله",required:true,
          validate:(value:string)=>!value.trim()?"علت رد را بنویسید.":value.trim().length>500?"حداکثر ۵۰۰ نویسه مجاز است.":"",
        }]}:{}),
      });
      if(!decision)return;
    }
    const invoiceNo=submittedForm?String(new FormData(submittedForm).get("invoiceNo")??"").trim():"";
    const response = await operationFetch("/api/warehouse-transfers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        id: transfer.id,
        ...(rejecting?{reason:decision?.reason.trim()}:{}),
        movementDate: toJalaliString(new Date()),
        ...(invoiceNo?{invoiceNo}:{}),
      }),
    }, currentUser.id);
    const data = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(data.error || "عملیات حواله انجام نشد.", response);
      if(response.status===409&&(rejecting||action==="confirm-return"||action==="receive"))await refreshCommittedRecord(onChanged);
      return;
    }
    if(submittedForm){markFormCommitted(submittedForm);submittedForm.reset();markFormSaved(submittedForm);}
    if(decision&&rejecting)markFormCommitted(decision);
    setMessage(rejecting?"رد مقصد ثبت شد. کالا در حال برگشت به مبدأ است.":action==="confirm-return"?"وصول در مبدأ ثبت شد و موجودی همان سری به‌روز شد.":action==="dispatch"?"ارسال حواله ثبت شد؛ مرحلهٔ دریافت مقصد باقی است.":action==="receive"?"دریافت حواله و ورود مقصد ثبت شد.":"تحویل ثبت شد؛ موجودی مواد اولیه و کلین‌روم به‌روز شد.");
    const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
    } catch(error) {setError(error instanceof Error?error.message:"عملیات حواله انجام نشد.");}
    finally {operationBusy.current=false;setSaving(false);}
  };
  const [varianceReload,setVarianceReload]=useState(0);
  const receiveRelease = async (release: QualityRelease,submittedForm:HTMLFormElement|null) => {
    if(operationBusy.current)return;operationBusy.current=true;
    setError("");setMessage("");setSaving(true);
    try {
    const form = submittedForm && new FormData(submittedForm);
    const counting = form?.has("countedQuantity");
    const invoiceNo=String(form?.get("invoiceNo")??"").trim();
    const response = await fetch("/api/quality-releases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "receive",
        receiptDate:receiptDates[release.id]||toJalaliString(new Date()),
        id: release.id,
        ...(counting ? {countedQuantity:form!.get("countedQuantity"),varianceReason:form!.get("varianceReason")} : {}),
        ...(invoiceNo?{invoiceNo}:{}),
        comment: "دریافت فیزیکی؛ QC صرفاً اطلاعاتی است",
      }),
    });
    const data = (await response.json()) as { error?: string; reinspectionOnly?: boolean };
    if (!response.ok) {
      setError(data.error || "ثبت ورود بچ انجام نشد.");
      return;
    }
    markFormCommitted(submittedForm);
    setVarianceReload(value=>value+1);
    setMessage(data.reinspectionOnly ? "پیگیری دریافت‌شده ثبت شد؛ موجودی دوباره افزایش نیافت و نتیجهٔ QC تغییر نکرد." : "دریافت بچ و ورود به انبار ثبت شد.");
    const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
    }catch(error){setError(error instanceof Error?error.message:"ثبت ورود بچ انجام نشد.");}
    finally{operationBusy.current=false;setSaving(false);}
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
      {dialogNode}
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
      {error && <div role="alert" className="form-error">{readableError(error)}<DiagnosticReference key={diagnosticReference} reference={diagnosticReference} /></div>}
      {message && <div role="status" className="profile-success">{message}</div>}
      {([
        ["create","نتیجه ایجاد حواله قبلی",recordWarehouses.length>0],
        ["dispatch","نتیجه ارسال قبلی حواله",permissions.recordWarehouseIds.length>0],
        ["reject-delivery","نتیجهٔ رد قبلی حواله",Boolean(permissions.returnWarehouseIds?.length)],
        ["confirm-return","نتیجهٔ وصول قبلی برگشت",Boolean(permissions.returnWarehouseIds?.length)],
        ["receive","نتیجه دریافت قبلی حواله",permissions.approveWarehouseIds.length>0],
        ["request-raw-parts","نتیجهٔ درخواست قبلی قطعه",Boolean(permissions.canRequestRawParts)],
        ["deliver-raw-parts","نتیجهٔ تحویل قبلی قطعه",Boolean(permissions.canDeliverRawParts)],
        ["qc-approve","نتیجه تأیید قبلی QC حواله",permissions.canQc],
        ["qc-reject","نتیجه رد قبلی QC حواله",permissions.canQc],
      ] as const).map(([action,title,canCancel])=><OperationRecovery key={action} endpoint="/api/warehouse-transfers" userId={currentUser.id} action={action} title={title} canCancel={canCancel} onResolved={async(result)=>{
        setError("");if(result.status==="committed"){
          if(action==="create")markFormCommitted(formRef.current);
          if(action==="request-raw-parts"){commitDraft(rawPartsDraftId);setRawFormRevision(value=>value+1);}
          setMessage("عملیات قبلی حواله ثبت شده است؛ دوباره ثبت نکنید.");
        }
        const warning=await refreshCommittedRecord(onChanged);if(warning)setMessage(previous=>`${previous} ${warning}`);
      }} />)}
      {permissions.canRequestRawParts&&Boolean(permissions.rawPartsSources?.length)&&<RawPartsRequestForm key={`${currentUser.id}:${rawFormRevision}`} userId={currentUser.id} sources={permissions.rawPartsSources??[]} onSaved={async source=>{
        setMessage(`درخواست قطعه برای مسئول ${source} ثبت شد.`);
        const warning=await refreshCommittedRecord(onChanged);
        if(warning)setMessage(previous=>`${previous} ${warning}`);
      }}/>}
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
      <InjectionReceiptVariances reload={varianceReload}/>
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
                        {release.varianceReason&&<small className="table-subline">{release.varianceStatus==="closed"?"مغایرت بسته‌شده":"مغایرت باز"} · تعداد مورد انتظار {formatNumber(release.expectedQuantity??0)} · {release.varianceReason}</small>}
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
                              <ReleaseReceiptDraft id={release.id} onDate={onReceiptDate} countable={Boolean(release.countableInjection && currentUser.id==="usr-vahedi")} withInvoice={Boolean(release.targetIsFinished&&!release.reinspectionOnly)}><button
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
              مسئول مقصد می‌تواند حواله را دریافت یا با ثبت علت رد کند. پس از رد، مسئول مبدأ وصول فیزیکی کالا را تأیید می‌کند.
            </p>
          </div>
          <span className="badge blue">
            {formatNumber(filteredTransfers.length)} حواله
          </span>
        </div>
        <div className="responsive-table">
          <SortableTable className="mobile-card-table">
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
                  
                  
                  const canDispatch =
                    permissions.recordWarehouseIds.includes(transfer.sourceWarehouseId);
                  const canReceive =
                    permissions.approveWarehouseIds.includes(transfer.targetWarehouseId);
                  return (
                    <tr key={transfer.id} id={`transfer-${transfer.id}`} tabIndex={-1} className={transfer.id === focusTransferId ? "notification-target-row" : undefined}>
                      <td data-label="حواله">
                        <b>{transfer.transferNo}</b>
                        <small className="table-subline">
                          {displayDigits(normalizeJalaliDate(transfer.requestedAt))}
                        </small>
                      </td>
                      <td data-label="مسیر">
                        {transfer.sourceWarehouseName} →{" "}
                        {transfer.targetWarehouseName}
                      </td>
                      <td data-label="کالا / Lot">
                        <b>{transfer.itemName}</b>
                        <small className="table-subline">
                          Lot: {transfer.lotNumber?.trim() || (transfer.isRawPartsRequest?"سری ساخت ثبت نشده":"—")}
                        </small>
                      </td>
                      <td data-label="مقدار">
                        {formatNumber(transfer.quantity)} {transfer.unit}
                      </td>
                      <td data-label="ثبت‌کننده">{transfer.requestedByName}
                        {transfer.isRawPartsRequest&&transfer.notes&&<small className="table-subline">{transfer.notes}</small>}
                      </td>
                      <td data-label="وضعیت / QC">
                        <div style={{whiteSpace:"normal",overflowWrap:"anywhere"}}>
                          <span
                            className={`status ${(transfer.status === "received" || transfer.status === "returned") ? "done" : "active"}`}
                          >
                            {transfer.isRawPartsRequest
                              ? transfer.status==="received"?"تحویل به کلین‌روم ثبت شد":"منتظر تحویل از مواد اولیه"
                              : statusLabel[transfer.status]}
                          </span>
                          {transfer.rejectedAt&&<small className="table-subline">
                            رد مقصد · {transfer.rejectedByName} · {formatJalaliDateTime(transfer.rejectedAt)}<br/>{transfer.returnReason}
                          </small>}
                          {transfer.returnedAt&&<small className="table-subline">وصول مبدأ · {transfer.returnedByName} · {formatJalaliDateTime(transfer.returnedAt)}</small>}
                          {transfer.isRawPartsRequest&&transfer.receivedByName&&<small className="table-subline">
                            {transfer.receivedByName} · {displayDigits(normalizeJalaliDate(transfer.receivedAt))}
                          </small>}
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
                        </div>
                      </td>
                      <td data-label="عملیات">
                        <div className="row-actions">
                          {transfer.isPurchaseCleanroom&&<small>دریافت شمارش‌شده از بخش «تحویل خرید به کلین‌روم» بالای صفحه</small>}
                          {transfer.isRawPartsRequest&&transfer.status==="requested"&&permissions.rawPartsDeliveryWarehouseIds?.includes(transfer.sourceWarehouseId)&&(
                            <button type="button" className="row-edit" disabled={saving} onClick={()=>void act(transfer,"deliver-raw-parts")}>ثبت تحویل به کلین‌روم</button>
                          )}
                          {transfer.status === "requested" && canDispatch && !transfer.isPurchaseCleanroom && !transfer.isRawPartsRequest && (
                            <button
                              type="button"
                              className="row-edit"
                              disabled={saving} onClick={() => void act(transfer, "dispatch")}
                            >
                              ارسال از مبدا
                            </button>
                          )}
                          {transfer.status==="returning"&&permissions.returnWarehouseIds?.includes(transfer.sourceWarehouseId)&&(
                            <button type="button" className="row-edit" disabled={saving} onClick={()=>void act(transfer,"confirm-return")}>تأیید وصول برگشت</button>
                          )}
                          {transfer.status==="dispatched"&&!transfer.isPurchaseCleanroom&&!transfer.isRawPartsRequest&&permissions.returnWarehouseIds?.includes(transfer.targetWarehouseId)&&(
                            <button type="button" className="secondary" disabled={saving} onClick={()=>void act(transfer,"reject-delivery")}>رد در مقصد</button>
                          )}
                          {transfer.status === "dispatched" && canReceive && !transfer.isPurchaseCleanroom && !transfer.isRawPartsRequest && (
                            transfer.targetIsFinished ? (
                              <DraftForm draftId={`warehouse:transfer-receipt:${transfer.id}`} onSubmit={event=>{event.preventDefault();void act(transfer,"receive",event.currentTarget);}}>
                                <label>شماره فاکتور/قبض<input name="invoiceNo" placeholder="اختیاری" dir="auto" autoComplete="off" disabled={saving}/></label>
                                <button type="submit" className="row-edit" disabled={saving}>تأیید دریافت</button>
                              </DraftForm>
                            ) : (
                            <button
                              type="button"
                              className="row-edit"
                              disabled={saving} onClick={() => void act(transfer, "receive")}
                            >
                              تأیید دریافت
                            </button>
                            )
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
