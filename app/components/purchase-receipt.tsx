/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
"use client";
import {DraftForm,useDraftActions,useDraftState} from "./FormDraft";
import {useState} from 'react';
import {purchaseReceiptDraft,purchaseReceiptAllocations,purchaseReceiptQuantity,purchaseReceiptOverage,purchaseReceiptReview,purchaseDelayLabel} from '../lib/purchase-form.mjs';
import {PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE} from '../lib/purchase-receipts.mjs';

export type PurchaseReceiptDiscrepancy = {
  lineId:string; itemName:string; unit:string;
  purchasedQuantityText:string; receiptQuantityText:string; receivedQuantityText:string; differenceText:string;
  note:{revision:number;comment:string;author:string;createdAt:string}|null;
};
export type PurchaseReceipt = {id:string;requestId:string;receiptNo:string;invoiceNo?:string;operationKey:string;receivedByUserId:string;receivedByName:string;receivedAt:string;movementDate:string;discrepancies?:PurchaseReceiptDiscrepancy[];lines:{id:string;requestLineId:string;catalogItemId:string;itemCode:string;itemName:string;unit:string;warehouseId:string;supplierName:string;lotNumber:string;quantity:number;quantityText:string;overageQuantityText?:string;inventoryItemId:string;movementId:string;custody?:{sourceWarehouseId:string;targetWarehouseId:string}}[]};
export type PurchaseReceiptState = {tracking:'tracked'|'legacy_unlinked';lines:{lineId:string;orderedQuantity:number;purchasedQuantity?:number;purchasedQuantityText?:string;receivedQuantity:number;remainingQuantity:number;orderedQuantityText?:string;receivedQuantityText?:string;remainingQuantityText?:string;overageQuantityText?:string}[];receipts:PurchaseReceipt[]};
export type PurchaseReceiptInput = {lineId:string;quantity:number;lotNumber:string;expectedRemainingQuantityText?:string;unit?:string;unallocatedQuantity?:number;orderQuantities?:{orderId:string;quantity:number}[]};
export type PurchaseDelay = {known:boolean;statusAge?:{known:boolean;calendarDays?:number;changedAt?:string;asOf?:string};stage?:string;workingDays?:number;thresholdDays?:number;overdue?:boolean;overdueDays?:number;reason?:string;asOf?:string};
type Request = {id:string;items:string;status:string;warehouseId?:string;receiptTrackingVersion?:number;receiptState?:PurchaseReceiptState;delay?:PurchaseDelay};
type Warehouse = {id:string;name:string;code?:string;keeperUserId?:string};
type ReceiptDraftLine = {requesterName?:string;purchasedQuantity?:number;receiptUnallocatedRemainingQuantity?:number;receiptUnallocatedQuantity?:string;receiptAllocationSlots?:{orderId:string;remainingQuantity:number;orderCode?:string}[];workOrderIds?:string[];orderReferences?:{id:string;orderCode:string}[];orderCoverage?:{orderId:string;remainingQuantity:number}[];receiptOrderQuantities?:{orderId:string;quantity:string}[];lineId:string;itemName:string;unit:string;warehouseId?:string;quantity:string;lotNumber:string;orderedQuantity:number;receivedQuantity:number;remainingQuantity:number;orderedQuantityText:string;receivedQuantityText:string;remainingQuantityText:string};
const number=(value:number|string)=>String(value).replace(/\d/g,digit=>'۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);

// All receipt fields are controlled. Never replay a position-based native snapshot over line IDs.
const controlledReceiptFields=()=>({});
const movementTarget=(id:string)=>`purchase-movement-${encodeURIComponent(id)}`;

export function PurchaseReceiptEditor({request,warehouses,busy,onSubmit,onCancel}:{request:Request;warehouses:Warehouse[];busy:boolean;onSubmit:(lines:PurchaseReceiptInput[],form:HTMLFormElement,stagingWarehouseId?:string,invoiceNo?:string)=>Promise<void>;onCancel:()=>void}){
  type Edit={quantity:string;lotNumber:string;receiptUnallocatedQuantity?:string;receiptOrderQuantities?:{orderId:string;quantity:string}[]};
  const draftId=`purchase:receipt:${request.id}`;
  const {hasDraft,hydrating}=useDraftActions(draftId);
  const [draftBasis,setDraftBasis]=useDraftState(draftId,"balanceBasis",'');
  const [edits,setEdits]=useDraftState<Record<string,Edit>>(draftId,"lines",{});
  const baseRows:ReceiptDraftLine[]=purchaseReceiptDraft(request).map((row:any)=>row.receiptAllocationSlots?.length?{...row,workOrderIds:row.receiptAllocationSlots.map((slot:any)=>slot.orderId),orderReferences:row.receiptAllocationSlots.map((slot:any)=>({id:slot.orderId,orderCode:slot.orderCode})),orderCoverage:row.receiptAllocationSlots}:row);
  const basis=JSON.stringify(baseRows.map(row=>[row.lineId,row.unit,row.remainingQuantityText]));
  const staleDraft=hasDraft&&draftBasis!==basis;
  const rows=baseRows.map(row=>{
    const edit=edits[row.lineId],destination=warehouses.find(w=>w.id===(row.warehouseId||request.warehouseId));
    return {...row,destination,lotRequired:destination?.code!==PURCHASE_RECEIPT_OPTIONAL_LOT_WAREHOUSE_CODE,
      quantity:edit?.quantity??row.quantity,lotNumber:edit?.lotNumber??row.lotNumber,
      receiptUnallocatedQuantity:edit?.receiptUnallocatedQuantity??row.receiptUnallocatedQuantity,receiptOrderQuantities:edit?.receiptOrderQuantities??row.receiptOrderQuantities};
  });
  const setRows=(update:(rows:ReceiptDraftLine[])=>ReceiptDraftLine[])=>setEdits(Object.fromEntries(update(rows).map(row=>[row.lineId,{quantity:row.quantity,lotNumber:row.lotNumber,receiptUnallocatedQuantity:row.receiptUnallocatedQuantity,receiptOrderQuantities:row.receiptOrderQuantities}])));
  const [error,setError]=useState(''),[stagingWarehouseId,setStagingWarehouseId]=useDraftState(draftId,"stagingWarehouseId",'');
  const [invoiceNo,setInvoiceNo]=useDraftState(draftId,"invoiceNo",'');
  const needsStaging=rows.some(row=>purchaseReceiptQuantity(row.quantity)>0&&row.destination?.code==='WH-CLEAN');
  return <DraftForm draftId={draftId} migrateNativeDraft={controlledReceiptFields}
    onChangeCapture={()=>{if(!hasDraft)setDraftBasis(basis);}} className="purchase-receipt-editor no-print" noValidate onSubmit={async event=>{
    event.preventDefault();if(busy||hydrating||staleDraft)return;const submittedForm=event.currentTarget;
    const issues=purchaseReceiptReview(rows);if(issues.length){setError(issues[0].message);document.getElementById(issues[0].target)?.querySelector('input')?.focus();return;}
    if(needsStaging&&!stagingWarehouseId){setError('انبار دریافت اولیه نزد قوام‌زاده را انتخاب کنید.');return;}
    setError('');await onSubmit(rows.map(row=>{
      const quantity=purchaseReceiptQuantity(row.quantity);
      return {lineId:row.lineId,quantity,lotNumber:row.lotRequired&&quantity>0?row.lotNumber.trim():'',
        ...(quantity>0?{expectedRemainingQuantityText:row.remainingQuantityText,unit:row.unit}:{}),
        orderQuantities:purchaseReceiptAllocations(row),
        ...(row.receiptAllocationSlots?.length?{unallocatedQuantity:purchaseReceiptQuantity(row.receiptUnallocatedQuantity??0)}:{})};
    }),submittedForm,needsStaging?stagingWarehouseId:undefined,invoiceNo.trim()||undefined);
  }}>
    <h4>ثبت دریافت خرید به انبار</h4>
    {staleDraft&&<p role="alert" className="notice">ماندهٔ پیش‌نویس با اطلاعات فعلی تطبیق ندارد. جزئیات را بررسی کنید و برای ثبت با ماندهٔ تازه، «پاک کردن پیش‌نویس» را بزنید.</p>}
    <p>مقدار واقعی تحویل را وارد کنید. برای قلم تحویل‌نشده صفر بگذارید. مقدار بیشتر از مانده به‌عنوان مازاد رسید ثبت می‌شود و اصل درخواست حفظ می‌شود.{rows.some(row=>row.lotRequired)&&' برای قلمی که فیلد Lot / پارت دارد، مقدار مثبت به Lot نیاز دارد.'}</p>
    <label>شماره فاکتور/قبض<input name="invoiceNo" placeholder="اختیاری" dir="auto" autoComplete="off" disabled={busy||staleDraft||hydrating} value={invoiceNo} onChange={event=>setInvoiceNo(event.currentTarget.value)}/></label>
    {needsStaging&&<label>انبار دریافت اولیه نزد قوام‌زاده<select name="stagingWarehouseId" required disabled={busy||staleDraft||hydrating} value={stagingWarehouseId} onChange={event=>setStagingWarehouseId(event.target.value)}><option value="">انتخاب انبار دریافت اولیه</option>{warehouses.filter(w=>w.keeperUserId==='usr-ghavamzadeh'&&w.code!=='WH-CLEAN').map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select><small>ورود کلین‌روم پس از تحویل قوام‌زاده و شمارش واحدی ثبت می‌شود.</small></label>}
    {rows.map((row,index)=>{const overage=purchaseReceiptOverage(row);return <fieldset id={`purchase-receipt-${index}`} key={row.lineId} disabled={busy||staleDraft||hydrating||row.remainingQuantity===0}>
      <legend>{row.itemName} · {row.unit}</legend>
      <p>درخواست: {number(row.orderedQuantityText)}{row.purchasedQuantity!==undefined&&<> · خرید واقعی: <b>{number(row.purchasedQuantity)}</b></>} · دریافت‌شده: {number(row.receivedQuantityText)} · مانده: <b>{number(row.remainingQuantityText)}</b></p>
      <small>درخواست‌کننده: <b>{row.requesterName||'—'}</b> · شناسهٔ ردیف: <bdi dir="ltr">{row.lineId}</bdi> · {row.destination?.name||'انبار مقصد درخواست'}</small>
      {((row.workOrderIds?.length||0)>1||(row.receiptUnallocatedRemainingQuantity||0)>0)&&row.workOrderIds?.map(orderId=><label key={orderId}>دریافت برای دستور {row.orderReferences?.find(r=>r.id===orderId)?.orderCode||orderId} · مانده {row.orderCoverage?.find(r=>r.orderId===orderId)?.remainingQuantity??'نامشخص'}<input inputMode="decimal" value={row.receiptOrderQuantities?.find(r=>r.orderId===orderId)?.quantity??''} onChange={event=>{const quantity=event.currentTarget.value;setRows(all=>all.map((r,i)=>i===index?{...r,receiptOrderQuantities:(r.workOrderIds||[]).map(id=>({orderId:id,quantity:id===orderId?quantity:r.receiptOrderQuantities?.find(a=>a.orderId===id)?.quantity??''}))}:r));}}/></label>)}
      {(row.receiptUnallocatedRemainingQuantity||0)>0&&<label>مقدار این دریافت برای موجودی عمومی (بدون تخصیص به دستور) · مانده {number(row.receiptUnallocatedRemainingQuantity??0)}<input inputMode="decimal" aria-label={`دریافت بدون تخصیص ${row.itemName}`} value={row.receiptUnallocatedQuantity??'0'} onChange={event=>{const value=event.currentTarget.value;setRows(all=>all.map((r,i)=>i===index?{...r,receiptUnallocatedQuantity:value}:r));}}/></label>}
      <div className="purchase-receipt-inputs">
        <label>مقدار این دریافت<input name={`receiptQuantity_${index}`} inputMode="decimal" autoComplete="off" value={row.quantity} onChange={event=>{const value=event.currentTarget.value;setRows(all=>all.map((r,i)=>i===index?{...r,quantity:value}:r));}}/></label>
        {row.lotRequired&&<label>Lot / پارت دریافتی<input name={`receiptLot_${index}`} autoComplete="off" value={row.lotNumber} disabled={busy||purchaseReceiptQuantity(row.quantity)===0||row.remainingQuantity===0} onChange={event=>{const value=event.currentTarget.value;setRows(all=>all.map((r,i)=>i===index?{...r,lotNumber:value}:r));}}/></label>}
      </div>
      {overage!=='0'&&row.remainingQuantity>0&&<p className="notice">مازاد این دریافت: <b>{number(overage)} {row.unit}</b></p>}
    </fieldset>})}
    {error&&<p role="alert" className="form-error">{error}</p>}
    <div className="row-actions"><button type="submit" className="primary" disabled={busy||staleDraft||hydrating}>{busy?'در حال ثبت…':'ثبت این دریافت'}</button><button type="button" className="secondary" disabled={busy} onClick={onCancel}>انصراف از دریافت</button></div>
  </DraftForm>;
}

export function PurchaseReceiptReadback({request,warehouses,selectedReceiptId='',onSelect,formatReceivedAt,onEditDiscrepancy,busy=false}:{request:Request;warehouses:Warehouse[];selectedReceiptId?:string;onSelect?:(id:string)=>void;formatReceivedAt:(value:string)=>string;onEditDiscrepancy?:(receipt:PurchaseReceipt,discrepancy:PurchaseReceiptDiscrepancy)=>void;busy?:boolean}){
  const state=request.receiptState,legacy=request.status==='received'&&request.receiptTrackingVersion!==1&&(!state||state.tracking==='legacy_unlinked');
  const closed=request.status==='cancelled'||request.status==='rejected';
  let originals:{lineId:string;itemCode?:string;itemName:string;unit:string;quantity:number;requesterName?:string;actualPurchaseVersion?:number;purchasedQuantity?:number}[]=[];
  try{const items=JSON.parse(request.items);if(Array.isArray(items))originals=items.map((row,index)=>({...row,lineId:row.lineId||`legacy:${index}`}));}catch{/* Original malformed data stays unknown. */}
  return <section className="purchase-receipt-readback" aria-label="دریافت‌ها و ماندهٔ خرید">
    <h4>دریافت‌ها و ماندهٔ درخواست</h4>
    {legacy?<p className="notice">تحویل تاریخی فاقد پیوند به دفتر رسید است؛ مقدار دریافت‌شده و ماندهٔ قابل استناد نامشخص است. رسید یا گردش انبار برای آن ساخته نشده است.</p>:!state&&['partially_received','received'].includes(request.status)?<p role="alert">دفتر رسید قابل خواندن نیست؛ دریافت و مانده نامشخص است.</p>:null}
    <div className="purchase-receipt-balances">{originals.map(row=>{
      const line=state?.lines.find(line=>line.lineId===row.lineId);
      const receivedKnown=!legacy&&Boolean(line),complete=receivedKnown&&line?.remainingQuantity===0;
      const purchased=!legacy&&row.actualPurchaseVersion===1&&Number.isFinite(row.purchasedQuantity)?row.purchasedQuantity:undefined;
      const status=closed?`درخواست ${request.status==='cancelled'?'لغو شده':'رد شده'} و تحویل باز ندارد`:!receivedKnown?'وضعیت دریافت نامشخص است':purchased===0?'خرید نشده':complete?'دریافت کامل':line!.receivedQuantity>0?'دریافت بخشی':'هنوز دریافت نشده';
      return <article key={row.lineId} style={{overflowWrap:'anywhere'}}>
        <b>{row.itemCode&&<><bdi dir="ltr">{row.itemCode}</bdi> · </>}{row.itemName}</b>
        <p>{status}</p>
        {!closed&&!complete&&<small>{purchaseDelayLabel(request.delay)}</small>}
        <small>درخواست‌کننده: {row.requesterName||'—'}</small>
        <small>شناسهٔ ردیف: <bdi dir="ltr">{row.lineId}</bdi></small>
        <dl>
          <div><dt>اصل درخواست</dt><dd>{Number.isFinite(Number(row.quantity))?number(line?.orderedQuantityText??row.quantity):'نامشخص'} {row.unit}</dd></div>
          {purchased!==undefined&&<div><dt>خرید واقعی</dt><dd>{number(line?.purchasedQuantityText??purchased)} {row.unit}</dd></div>}
          <div><dt>دریافت‌شده</dt><dd>{legacy||!line?'نامشخص':number(line.receivedQuantityText??line.receivedQuantity)}</dd></div>
          <div><dt>ماندهٔ باز</dt><dd>{closed?'۰':legacy||!line?'نامشخص':number(line.remainingQuantityText??line.remainingQuantity)}</dd></div>
          {receivedKnown&&line?.overageQuantityText&&line.overageQuantityText!=='0'&&<div><dt>مازاد نسبت به خرید</dt><dd>{number(line.overageQuantityText)} {row.unit}</dd></div>}
        </dl>
        {receivedKnown&&state?.receipts.map(receipt=>{
          const entry=receipt.lines.find(item=>item.requestLineId===row.lineId);
          if(!entry)return null;
          const target=movementTarget(entry.movementId);
          return <button key={receipt.id} className="text-button no-print" type="button" aria-controls={target}
            style={{display:'block',width:'100%',whiteSpace:'normal',overflowWrap:'anywhere',textAlign:'start'}}
            onClick={()=>{
              onSelect?.(receipt.id);
              const movement=document.getElementById(target);
              movement?.focus({preventScroll:true});
              movement?.scrollIntoView({block:'center'});
            }}>
            مشاهدهٔ گردش · {number(entry.quantityText??entry.quantity)} {entry.unit}
            {entry.lotNumber&&<> · سری <bdi dir="ltr">{entry.lotNumber}</bdi></>}
            <small>{receipt.invoiceNo?<>فاکتور/قبض <bdi>{receipt.invoiceNo}</bdi></>:<>رسید <bdi dir="ltr">{receipt.receiptNo}</bdi></>}</small>
          </button>;
        })}
      </article>;
    })}</div>
    <div className="purchase-receipt-trace">{state?.receipts.map(receipt=><article key={receipt.id} data-receipt-id={receipt.id} data-selected={selectedReceiptId===receipt.id?'true':'false'}>
      <header><h5>رسید <bdi dir="ltr">{receipt.receiptNo}</bdi></h5>{onSelect&&<button type="button" className="secondary no-print" onClick={()=>onSelect(receipt.id)}>{selectedReceiptId===receipt.id?'رسید انتخاب‌شده':'انتخاب این رسید'}</button>}</header>
      {selectedReceiptId===receipt.id&&<strong className="purchase-receipt-selected">رسید این عملیات</strong>}
      <p>ثبت‌کننده: {receipt.receivedByName} · زمان ثبت (تهران): <bdi>{formatReceivedAt(receipt.receivedAt)}</bdi> · تاریخ ورود: <bdi>{number(receipt.movementDate)}</bdi></p>
      {receipt.invoiceNo&&<p>شماره فاکتور/قبض <bdi>{receipt.invoiceNo}</bdi></p>}
      <p>شناسهٔ رسید: <a href={`?view=purchase&request=${encodeURIComponent(request.id)}&purchaseReceiptId=${encodeURIComponent(receipt.id)}`}><bdi dir="ltr">{receipt.id}</bdi></a></p>
      {receipt.lines.map(line=><div className="purchase-receipt-line-trace" key={line.id} id={movementTarget(line.movementId)} tabIndex={-1}><b>{line.itemCode?`${line.itemCode} · `:''}{line.itemName}</b><span>{number(line.quantity)} {line.unit} · Lot: <bdi dir="ltr">{line.lotNumber}</bdi> · {warehouses.find(w=>w.id===line.warehouseId)?.name||line.warehouseId}{line.supplierName?` · ${line.supplierName}`:''}</span><small>درخواست‌کننده: {originals.find(original=>original.lineId===line.requestLineId)?.requesterName||'—'}</small>{line.custody&&<small>دریافت اولیه نزد قوام‌زاده: {warehouses.find(w=>w.id===line.custody?.sourceWarehouseId)?.name||line.custody.sourceWarehouseId}؛ ورود کلین‌روم پس از شمارش واحدی</small>}<small>ردیف اصل: <bdi dir="ltr">{line.requestLineId}</bdi></small><small>گردش انبار: <a href={`?view=purchase&request=${encodeURIComponent(request.id)}&purchaseMovementId=${encodeURIComponent(line.movementId)}`}><bdi dir="ltr">{line.movementId}</bdi></a></small><small>هویت موجودی: <bdi dir="ltr">{line.inventoryItemId}</bdi></small></div>)}
      {onEditDiscrepancy&&receipt.discrepancies?.map(discrepancy=>{
        const {lineId,itemName,unit,purchasedQuantityText,receiptQuantityText,receivedQuantityText,differenceText,note}=discrepancy;
        const shortage=differenceText.startsWith('-');
        return <section className="purchase-receipt-line-trace no-print" key={lineId} aria-label={`مغایرت ${itemName}`} data-discrepancy-line={lineId}>
          <span>مغایرت تحویل {itemName}</span>
          <span>خرید: {number(purchasedQuantityText)} {unit} · این رسید: {number(receiptQuantityText)} {unit} · جمع دریافت تا این رسید: {number(receivedQuantityText)} {unit}</span>
          <span>{shortage?'کم‌دریافتی':'بیش‌دریافتی'}: {number(shortage?differenceText.slice(1):differenceText)} {unit}</span>
          {note&&<><span className="purchase-discrepancy-comment" dir="auto">{note.comment}</span><small>{note.author} · <time>{formatReceivedAt(note.createdAt)}</time></small></>}
          <div className="row-actions">
            <button type="button" className="secondary" disabled={busy} onClick={()=>onEditDiscrepancy(receipt,discrepancy)}>{note?'ویرایش توضیحات':'افزودن توضیحات'}</button>
          </div>
        </section>;
      })}
    </article>)}</div>
    {!legacy&&!state?.receipts.length&&<p className="muted">هنوز رسید دریافتی ثبت نشده است.</p>}
  </section>;
}
