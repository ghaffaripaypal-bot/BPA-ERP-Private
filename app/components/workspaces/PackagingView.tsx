"use client";
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {NumericInput} from '../NumericInput';
import {authorizedPrint} from '../../lib/access-output-client.mjs';

import {isDaneshDeferredLine} from '../../lib/assembly-label-handoff.mjs';
import {PHYSICAL_PACKAGING_VERSION,splitPhysicalPackaging} from '../../lib/physical-packaging-policy.mjs';
import {readLabelHandoff,calculateHandoffLabelQuantity} from '../../lib/assembly-label-handoff.mjs';
import {PackagingReceiptPanel, type PackagingPendingReceipt} from '../../components/PackagingReceiptPanel';
import {calculatePackagingConsumption,packagingMaterialKind} from '../../lib/packaging-consumption.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {permissionAllows} from "../../lib/access-policy.mjs";
import {readableError} from "../../lib/ui-feedback.mjs";
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useState,
} from "react";










import type {FactoryUser,Warehouse,InventoryItem,PackagingStockItem,BomLine,PackagingSource,PackagingBatch} from './WorkspaceTypes';
import {userCan,formatNumber,toJalaliString,JalaliDatePicker} from "./WorkspaceShared";
import {PhysicalPackagingPanel,ReadyProductPackaging,parseBomQuantity,isPackagingBomLine} from './WorkspacePrivate';


export function PackagingView({
  pendingReceipts = [],
  canRecordInWarehouse = false,
  packagingStockItems,
  currentUser,
  sources,
  batches,
  authenticityBatches,
  bomLines,
  warehouses,
  inventoryItems,
  onChanged,
}: {
  currentUser: FactoryUser;
  sources: PackagingSource[];
  pendingReceipts?:PackagingPendingReceipt[];
  canRecordInWarehouse?: boolean;
  packagingStockItems?: PackagingStockItem[];
  batches: PackagingBatch[];
  authenticityBatches?: PackagingBatch[];
  bomLines: BomLine[];
  warehouses: Warehouse[];
  inventoryItems: InventoryItem[];
  onChanged: () => Promise<void>;
}) {
  const availableSources = sources.filter(
    (source) =>
      Number(source.remainingReleaseQty) > 0 && Number(source.currentQty) > 0,
  );
  const batchDraftActions=useDraftActions("packaging:batch:new");
  const [sourceId, setSourceId] = useDraftState("packaging:batch:new","sourceId","");
  const [packedQty, setPackedQty] = useDraftState("packaging:batch:new","packedQty",0);
  const [returnedToAssemblyQty, setReturnedToAssemblyQty] = useDraftState("packaging:batch:new","returnedToAssemblyQty",0);
  const [draft, setDraft] = useDraftState<
    Record<string, { inventoryItemId: string; quantity: string }>
  >("packaging:batch:new","materials",{});
  const [authenticityBatchId, setAuthenticityBatchId] = useState("");
  const [authenticityQuery, setAuthenticityQuery] = useState("");
  const authenticityOptions = (authenticityBatches ?? batches).filter((batch) => {
    const query = authenticityQuery.trim();
    if (!query) return true;
    return [batch.batchNo, batch.productName, batch.finalLot].some((value) => String(value || "").includes(query));
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedSource = availableSources.find(
    (source) => source.id === sourceId,
  );
  const packagingRequirements=(()=>{try{return {lines:splitPhysicalPackaging(bomLines.filter(line=>line.bomRevisionId===selectedSource?.bomRevisionId).filter(isDaneshDeferredLine)).product.map(line=>({...line,ruleSource:undefined as string | undefined,allowedCatalogIds:undefined as string[] | undefined})),error:''};}catch(e){return {lines:[],error:e instanceof Error?e.message:'ضریب بسته‌بندی معتبر نیست.'};}})();
  const packagingLines=packagingRequirements.lines.map(line=>({...line,bomRevisionId:selectedSource?.bomRevisionId||'',notes:'notes' in line?String(line.notes||''):''})).filter(isPackagingBomLine);
  const automaticConsumption=(()=>{try{if(packagingRequirements.error)throw new Error(packagingRequirements.error);const result=calculatePackagingConsumption(packagingLines,packedQty);
 if(packedQty>0)for(const line of packagingLines)if(!packagingMaterialKind(line))result.quantities[line.id]=calculateHandoffLabelQuantity(line,packedQty,(packagingStockItems||[]).map(i=>({id:i.catalogItemId,code:i.catalogCode||'',baseUnit:i.unit})),selectedSource?.productName).quantity;
 return {...result,error:''};}catch(e){return {quantities:{} as Record<string,number>,boxConsumedQty:0,cartonConsumedQty:0,error:e instanceof Error?e.message:'ضریب مصرف معتبر نیست.'};}})();
  const packagingWarehouse = warehouses.find(
    (warehouse) => warehouse.code === "WH-PACK",
  );
  const packagingItems = (packagingStockItems ?? inventoryItems.filter(item=>item.warehouseId===packagingWarehouse?.id)).filter(
    (item) =>
      item.id !== selectedSource?.sourceInventoryItemId &&
      Number(item.currentQty) > 0,
  );
  const canCreate =
    canRecordInWarehouse && userCan(currentUser, "packaging", "record") && permissionAllows(currentUser,"packaging:batches","record");
  const authenticityBatch = (authenticityBatches ?? batches).find(
    (batch) => batch.id === authenticityBatchId,
  );
  const printAuthenticityRequest = () => {
    if (authenticityBatch) window.setTimeout(() => void authorizedPrint(), 50);
  };

  const chooseSource = (id: string) => {
    setSourceId(id);
    setPackedQty(0);
    setReturnedToAssemblyQty(0);
    setDraft({});
    setError("");
  };
  const updatePackedQty = (value: number) => {
    const safeValue = Math.max(0, value);
    setPackedQty(safeValue);
    setDraft((current) =>
      Object.fromEntries(
        packagingLines.map((line) => [
          line.id,
          {
            inventoryItemId: current[line.id]?.inventoryItemId || "",
            quantity: String(
              Math.round(parseBomQuantity(line.quantity) * safeValue * 1000) /
                1000,
            ),
          },
        ]),
      ),
    );
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      if(automaticConsumption.error)throw Error(automaticConsumption.error);
      const response = await operationFetch("/api/packaging-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          flowVersion: PHYSICAL_PACKAGING_VERSION,
          sourceReleaseId: sourceId,
          packagingDate: form.get("packagingDate"),
          finalLot: form.get("finalLot"),
          packagingCounter: form.get("packagingCounter"),
          deliveredQty: form.get("deliveredQty"),
          boxConsumedQty: form.get("boxConsumedQty"),
          boxScrapQty: form.get("boxScrapQty"),
          cartonConsumedQty: form.get("cartonConsumedQty"),
          cartonScrapQty: form.get("cartonScrapQty"),
          packedQty,
          returnedToAssemblyQty,
          notes: form.get("notes"),
          consumptions: packagingLines.map((line) => ({
            bomLineId: line.id,
            inventoryItemId: draft[line.id]?.inventoryItemId || "",
            quantity: draft[line.id]?.quantity || "",
          })),
        }),
      }, currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت بسته‌بندی انجام نشد.");
      markFormCommitted(formElement);setMessage("لیبل و جعبه ثبت شد؛ بچ آماده دریافت شمارش‌شده قوام‌زاده است.");
      setSourceId("");
      setPackedQty(0);
      setReturnedToAssemblyQty(0);
      setDraft({});
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت بسته‌بندی انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  const statusLabel: Record<string, string> = {
    ready_carton: "آماده تحویل به قوام‌زاده",
    pending_carton: "منتظر دریافت و تکمیل کارتن",
    pending_qc: "در انتظار دریافت",
    qc_approved: "آماده دریافت انبار نهایی",
    qc_rejected: "رد QC",
    received: "وارد محصول نهایی شد",
    voided: "باطل‌شده پس از اصلاح آمار",
    pending_final_qc: "در انتظار QC نهایی",
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">تکمیل محصول و ردیابی Lot</p>
          <h1>ثبت بسته‌بندی محصول</h1>
          <p className="muted">
            محصول از دریافت واقعی انبار بسته‌بندی انتخاب می‌شود؛ لیبل محصول و جعبه طبق BOM مصرف و سپس برای دریافت شمارش‌شده و تکمیل کارتن به قوام‌زاده تحویل می‌شود.
          </p>
        </div>
        <span className="revision-chip">
          {canCreate ? "ثبت بسته‌بندی" : "مشاهده مدیریتی"}
        </span>
      </div>
      <PackagingReceiptPanel canRecord={canCreate} currentUser={currentUser} receipts={pendingReceipts} history={sources} onChanged={onChanged}/>
      {selectedSource && selectedSource.receivedQty == null && <p className="notice warning">این بچ سابقه دریافت شمارش‌شده در بسته‌بندی ندارد؛ ابتدا دریافت واقعی و مغایرت با تولید تعیین تکلیف شود. سوابق قبلی حفظ شده‌اند.</p>}
      {readLabelHandoff(selectedSource?.labelHandoff)&&<p className="notice">این بچ بدون لیبل از مونتاژ رسیده است؛ فقط لیبل محصول و جعبه در این مرحله مصرف می‌شوند؛ کارتن و لیبل کارتن با قوام‌زاده است. اقلامی که قبلاً در مونتاژ مصرف شده‌اند دوباره کم نمی‌شوند.</p>}
      <ReadyProductPackaging currentUser={currentUser} DatePicker={JalaliDatePicker} onChanged={onChanged}/>
      <PhysicalPackagingPanel currentUser={currentUser} refreshSignal={batches} DatePicker={JalaliDatePicker} onChanged={onChanged}/>
      <OperationRecovery endpoint="/api/packaging-batches" userId={currentUser.id} canCancel={canCreate} onResolved={async(result)=>{
        setError("");
        if(result.status==="committed"){batchDraftActions.commit();setSourceId("");setPackedQty(0);setReturnedToAssemblyQty(0);setDraft({});}
        await onChanged();
      }} />
      {canCreate && (
        <DraftForm draftId="packaging:batch:new" className="panel production-plan-form" onSubmit={submit}>
          <div className="panel-head">
            <div>
              <h3>بچ بسته‌بندی جدید</h3>
              <p>
                محصول و Lot مونتاژشده‌ای را انتخاب کنید که واقعاً تحویل انبار بسته‌بندی شده است. QC مانع عملیات نیست؛ دریافت و شمارش واقعی الزامی است.
              </p>
            </div>
          </div>
          <div className="fields four">
            <label>
              محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی
              <select aria-label="محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی"
                value={sourceId}
                onChange={(event) => chooseSource(event.target.value)}
                required
              >
                <option value="">انتخاب محصول و Lot دریافت‌شده</option>
                {availableSources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.releaseNo} · {source.productName} · Lot{" "}
                    {source.lotNumber} · مانده{" "}
                    {formatNumber(
                      Math.min(source.remainingReleaseQty, source.currentQty),
                    )}
                  </option>
                ))}
              </select>
            </label>
            <JalaliDatePicker
              label="تاریخ بسته‌بندی"
              name="packagingDate"
              defaultValue={toJalaliString(new Date())}
            />
            <label>
              شماره شمارنده بسته‌بندی (اختیاری)
              <input name="packagingCounter" />
              <small>اگر شمارنده دستگاه ندارید، خالی بگذارید؛ تعداد محصول در فیلد تعداد بسته‌بندی‌شده وارد می‌شود.</small>
            </label>
            <label>
              Lot محصول نهایی
              <input
                key={selectedSource?.id || "no-source"}
                name="finalLot"
                value={selectedSource?.lotNumber || ""}
                readOnly
                required
              />
            </label>
          </div>
          <div className="fields four">
            <label>
              تعداد تحویلی از مونتاژ
              <NumericInput
                name="deliveredQty"
                type="number"
                min="1"
                defaultValue={selectedSource?.remainingReleaseQty || ""}
                required
              />
            </label>
            <label>
              تعداد بسته‌بندی‌شده
              <NumericInput
                type="number"
                min="1"
                max={
                  selectedSource
                    ? Math.min(
                        selectedSource.remainingReleaseQty,
                        selectedSource.currentQty,
                      )
                    : undefined
                }
                value={packedQty || ""}
                onChange={(event) =>
                  updatePackedQty(Number(event.target.value))
                }
                required
              />
            </label>
            <label>
              مرجوعی بسته‌بندی به مونتاژ
              <NumericInput name="returnedToAssemblyQty"
                type="number"
                min="0"
                value={returnedToAssemblyQty || ""}
                onChange={(event) =>
                  setReturnedToAssemblyQty(Math.max(0, Number(event.target.value)))
                }
              />
            </label>
            <label>
              نسخه BOM
              <input
                value={
                  selectedSource ? `BOM ${selectedSource.bomRevisionNo}` : "—"
                }
                disabled
              />
            </label>
          </div>
          <div className="fields four">
            <label>
              جعبه مصرفی
              <NumericInput name="boxConsumedQty" type="number" min="0" value={automaticConsumption.boxConsumedQty} readOnly />
            </label>
            <label>
              ضایعات جعبه
              <NumericInput name="boxScrapQty" type="number" min="0" />
            </label>
            <p className="notice">کارتن و لیبل کارتن در مرحله قوام‌زاده و از موجودی انبار خودش مصرف می‌شود.</p>
          </div>

          {automaticConsumption.error && <p className="form-error" role="alert">{automaticConsumption.error}</p>}
          {selectedSource && ['box'].some(kind=>!packagingLines.some(line=>packagingMaterialKind(line)===kind)) && <p className="form-hint" role="status">ضریب {['box'].filter(kind=>!packagingLines.some(line=>packagingMaterialKind(line)===kind)).map(kind=>kind==='box'?'جعبه':'کارتن').join(' و ')} در BOM این محصول تعریف نشده است؛ صفر نمایش‌داده‌شده به معنی بی‌نیازی محصول نیست و ضریب حدس زده نمی‌شود.</p>}
          {selectedSource && (
            <div className="responsive-table">
              <SortableTable className="mobile-card-table">
                <thead>
                  <tr>
                    <th>گروه</th>
                    <th>قلم BOM</th>
                    <th>مصرف استاندارد</th>
                    <th>قلم واقعی انبار بسته‌بندی</th>
                    <th>مصرف واقعی</th>
                  </tr>
                </thead>
                <tbody>
                  {packagingLines.length ? (
                    packagingLines.map((line) => {
                      const row = draft[line.id] || {
                        inventoryItemId: "",
                        quantity: "",
                      };
                      return (
                        <tr key={line.id}>
                          <td data-label="گروه">{line.section}</td>
                          <td data-label="قلم بسته‌بندی">
                            <b>{line.itemName}</b>
                            <small className="table-subline">
                              {line.ruleSource ? "نوع واقعی را از موجودی انتخاب کنید" : line.itemCode || "بدون کد"}
                            </small>
                          </td>
                          <td data-label="مصرف استاندارد">
                            {displayDigits(line.quantity)} {line.unit}
                          </td>
                          <td data-label="نوع و موجودی واقعی">
                            <select
                              value={row.inventoryItemId}
                              onChange={(event) =>
                                setDraft((all) => ({
                                  ...all,
                                  [line.id]: {
                                    ...row,
                                    inventoryItemId: event.target.value,
                                  },
                                }))
                              }
                              required
                            >
                              <option value="">انتخاب موجودی</option>
                              {packagingItems.filter(item=>!line.allowedCatalogIds || line.allowedCatalogIds.includes(item.catalogItemId)).map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.itemName} · Lot {item.lotNumber || "—"}{" "}
                                  · مانده {formatNumber(item.currentQty)}{" "}
                                  {item.unit}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td data-label="مصرف واقعی">
                            <NumericInput
                              className="table-input"
                              type="number"
                              min="0.001"
                              step="0.001"
                              value={automaticConsumption.quantities[line.id] ?? row.quantity}
                              readOnly
                              onChange={(event) =>
                                setDraft((all) => ({
                                  ...all,
                                  [line.id]: {
                                    ...row,
                                    quantity: event.target.value,
                                  },
                                }))
                              }
                              required
                            />
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={5} className="empty-cell">
                        در BOM این محصول اقلام بسته‌بندی تعریف نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
          )}
          {selectedSource?.receivedQty!=null&&<p className="notice full-field">اعلام تولید: {formatNumber(selectedSource.declaredQty??selectedSource.quantity)}؛ دریافت شمارش‌شده: {formatNumber(selectedSource.receivedQty)}؛ تحویل‌گیرنده: {selectedSource.receivedByName||"—"}{selectedSource.discrepancyReason?`؛ علت مغایرت: ${selectedSource.discrepancyReason}`:""}</p>}
          <label className="full-field note-field">
            توضیحات
            <textarea
              name="notes"
              placeholder="مغایرت چاپ، لیبل، جعبه یا توضیحات بچ"
            />
          </label>
          {error && <div className="form-error">{readableError(error)}</div>}
          <div className="form-actions">
            <button
              className="primary"
              disabled={
                saving ||
                !selectedSource ||
                !packedQty ||
                !packagingLines.length ||
                selectedSource.receivedQty == null
              }
            >
              {saving ? "در حال ثبت…" : "ثبت لیبل و جعبه؛ آماده تحویل به قوام‌زاده"}
            </button>
          </div>
        </DraftForm>
      )}
      {error && !canCreate && <div className="form-error">{readableError(error)}</div>}
      {message && <div className="profile-success">{message}</div>}
      {permissionAllows(currentUser,"packaging:authenticity") && <article className="panel authenticity-action no-print">
        <div className="panel-head">
          <div>
            <h3>درخواست و چاپ اصالت</h3>
            <p>
              پس از ثبت بچ بسته‌بندی، بچ و Lot را انتخاب و درخواست برچسب اصالت
              را چاپ کنید.
            </p>
          </div>
        </div>
        <div className="fields three">
          <label>
            جستجوی بچ یا Lot
            <input
              type="search"
              value={authenticityQuery}
              onChange={(event) => setAuthenticityQuery(event.target.value)}
              placeholder="شماره بچ، محصول یا Lot"
              aria-label="جستجوی بچ یا Lot برای چاپ اصالت"
            />
          </label>
          <label>
            بچ بسته‌بندی
            <select
              value={authenticityBatchId}
              onChange={(event) => setAuthenticityBatchId(event.target.value)}
            >
              <option value="">انتخاب محصول و Lot دریافت‌شده</option>
              {authenticityOptions.map((batch) => (
                <option value={batch.id} key={batch.id}>
                  {batch.batchNo} · {batch.productName} · Lot {batch.finalLot}
                </option>
              ))}
            </select>
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="primary"
              disabled={!authenticityBatch}
              onClick={printAuthenticityRequest}
            >
              چاپ درخواست اصالت
            </button>
          </div>
        </div>
      </article>}
      {permissionAllows(currentUser,"packaging:authenticity") && authenticityBatch && (
        <article className="authenticity-print">
          <h1>درخواست چاپ برچسب اصالت کالا</h1>
          <dl>
            <div>
              <dt>محصول</dt>
              <dd>{authenticityBatch.productName}</dd>
            </div>
            <div>
              <dt>بچ بسته‌بندی</dt>
              <dd>{authenticityBatch.batchNo}</dd>
            </div>
            <div>
              <dt>Lot محصول نهایی</dt>
              <dd>{authenticityBatch.finalLot}</dd>
            </div>
            <div>
              <dt>تعداد</dt>
              <dd>{formatNumber(authenticityBatch.packedQty)} عدد</dd>
            </div>
            <div>
              <dt>تاریخ بسته‌بندی</dt>
              <dd>{displayDigits(authenticityBatch.packagingDate)}</dd>
            </div>
            <div>
              <dt>درخواست‌کننده</dt>
              <dd>{currentUser.displayName}</dd>
            </div>
          </dl>
          <p>امضای درخواست‌کننده: ....................</p>
          <p>تأیید و تحویل لیبل: ....................</p>
        </article>
      )}
      <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>سوابق بچ‌های بسته‌بندی</h3>
            <p>
              مصرف اقلام، Lot اولیه و نهایی و وضعیت QC غیرقابل حذف نگهداری
              می‌شود.
            </p>
          </div>
          <span className="badge blue">{formatNumber(batches.length)} بچ</span>
        </div>
        <div className="responsive-table">
          <SortableTable>
            <thead>
              <tr>
                <th>بچ</th>
                <th>محصول / BOM</th>
                <th>Lot اولیه → نهایی</th>
                <th>بسته‌بندی / مرجوعی</th>
                <th>اقلام مصرفی</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {batches.length ? (
                batches.map((batch) => (
                  <tr key={batch.id}>
                    <td>
                      <b>{batch.batchNo}</b>
                      <small className="table-subline">
                        {displayDigits(batch.packagingDate)}
                      </small>
                    </td>
                    <td>
                      {batch.productName}
                      <small className="table-subline">
                        BOM {batch.bomRevisionNo}
                      </small>
                    </td>
                    <td>
                      {batch.sourceLot} → <b>{batch.finalLot}</b>
                    </td>
                    <td className="green-text">
                      {formatNumber(batch.packedQty)}
                      <small className="table-subline red-text">
                        مرجوعی مونتاژ: {formatNumber(batch.returnedToAssemblyQty || 0)}
                        {batch.scrapQty>0 && ` · ضایعات قدیمی: ${formatNumber(batch.scrapQty)}`}
                      </small>
                    </td>
                    <td>
                      {batch.consumptions
                        .map(
                          (item) =>
                            `${item.itemName}: ${formatNumber(item.quantity)} ${item.unit}`,
                        )
                        .join("، ")}
                    </td>
                    <td>{batch.createdByName}</td>
                    <td>
                      <span
                        className={`status ${batch.status === "received" ? "done" : batch.status === "qc_rejected" ? "pending" : "active"}`}
                      >
                        {statusLabel[batch.status] || batch.status}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    هنوز بچ بسته‌بندی ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
      </article>
    </section>
  );
}
