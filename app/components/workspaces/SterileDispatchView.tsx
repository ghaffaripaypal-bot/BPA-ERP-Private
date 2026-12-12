"use client";
import {DraftForm,useDraftState,useDraftActions} from "../FormDraft";
import {markFormCommitted} from "../../lib/form-draft-events.mjs";
import {NumericInput} from '../NumericInput';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {CollectionTable} from "../../components/CollectionTable";
import {readableError} from "../../lib/ui-feedback.mjs";
import {Time24Picker} from '../../components/Time24Picker';
import { operationFetch } from "../../lib/operation-request.mjs";
import { OperationRecovery } from "../../components/OperationRecovery";
import { displayDigits } from "../../lib/display-format.mjs";
import {
  FormEvent,
  useState,
} from "react";










import type {FactoryUser,InventoryItem,SterileDispatch} from './WorkspaceTypes';
import {DataFeedback,formatNumber,toJalaliString,JalaliDatePicker} from "./WorkspaceShared";
import {SterileCasePanel} from './WorkspacePrivate';


export function SterileDispatchView({
  currentUser,
  items,
  dispatches,
  canCreate,
  untraceableCount=0,
  loading = false,
  loadError = "",
  onRetry,
  onChanged,
}: {
  currentUser: FactoryUser;
  items: InventoryItem[];
  dispatches: SterileDispatch[];
  canCreate: boolean;
  untraceableCount?:number;
  loading?: boolean;
  loadError?: string;
  onRetry?: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const dispatchDraftActions=useDraftActions("sterile:dispatch:new");
  const [itemId, setItemId] = useDraftState("sterile:dispatch:new","itemId","");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [caseId,setCaseId]=useState('');
  const isMissingLot = (item: InventoryItem) =>
    ["", "—", "-", "بدون", "نامشخص"].includes((item.lotNumber || "").trim());
  const missingLotItems = items.filter(isMissingLot);
  const orderedItems = [...items].sort((a, b) => Number(isMissingLot(a)) - Number(isMissingLot(b)));
  const selectedItem = items.find((item) => item.id === itemId);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await operationFetch("/api/sterile-dispatches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inventoryItemId: itemId,
          quantity: form.get("quantity"),
          dispatchDate: form.get("dispatchDate"),
          dispatchTime: form.get("dispatchTime"),
          destinationName: form.get("destinationName"),
          waybillNo: form.get("waybillNo"),
          recipientName: form.get("recipientName"),
          driverName: form.get("driverName"),
          vehiclePlate: form.get("vehiclePlate"),
          notes: form.get("notes"),
        }),
      }, currentUser.id);
      const data = (await response.json()) as { error?: string };
      if (!response.ok)
        throw new Error(data.error || "ثبت خروج از کارخانه انجام نشد.");
      markFormCommitted(formElement);formElement.reset();
      setItemId("");
      setMessage(
        "حواله خروج ثبت شد؛ موجودی محصول نهایی کاهش یافت و گردش کارخانه برای این مقدار پایان یافت.",
      );
      await onChanged();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "ثبت خروج از کارخانه انجام نشد.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">آخرین مرحله گردش داخل کارخانه</p>
          <h1>خروج محصول نهایی برای استریل</h1>
          <p className="muted">
            خروج از کارخانه یک بار از موجودی کم می‌شود؛ مدارک و رسید شرکت استریل
            در پروندهٔ همان خروج تکمیل می‌شوند.
          </p>
        </div>
        <span className="revision-chip">پایان گردش کارخانه</span>
      </div>
      <OperationRecovery endpoint="/api/sterile-dispatches" userId={currentUser.id} canCancel={canCreate} onResolved={async(result)=>{
        setError("");if(result.status==="committed"){dispatchDraftActions.commit();setItemId("");}await onChanged();
      }} />
      {!loading && !loadError && missingLotItems.length > 0 && (
        <p className="notice" role="status" style={{ display: "block" }}>
          <strong>{formatNumber(untraceableCount || missingLotItems.length)} ردیف موجودی فاقد شماره لات است.</strong>{" "}
          این هشدار مانع ثبت خروج نیست؛ شماره لات فقط با سند مرجع و تأیید مسئول تکمیل می‌شود.{" "}
          <a href="#sterile-missing-lot-items">مشاهده فهرست اقلام فاقد شماره لات</a>
        </p>
      )}
      {canCreate && (
        <DraftForm draftId="sterile:dispatch:new" className="panel production-plan-form" onSubmit={submit}>
          <fieldset className="module-fields" disabled={saving || loading || Boolean(loadError)}>
          <div className="panel-head">
            <div>
              <h3>حواله خروج جدید</h3>
              <p>
                محصول از موجودی مجاز انبار محصول نهایی انتخاب می‌شود؛ ثبت نشدن
                شماره لات فقط هشدار دارد و مانع ثبت خروج نیست.
              </p>
              <p>اگر خروج همین محموله را در نگهبانی ثبت کرده‌اید، اینجا دوباره موجودی را کم نکنید. اگر هنوز عبور ثبت نشده، شمارهٔ حواله را برای ثبت عبور بدون کسر دوباره به نگهبان بدهید.</p>
            </div>
          </div>
          <div className="fields three">
            <label>
              محصول و شماره لات
              <select
                value={itemId}
                onChange={(event) => setItemId(event.target.value)}
                aria-describedby={selectedItem && isMissingLot(selectedItem) ? "sterile-lot-warning" : undefined}
                required
              >
                <option value="">انتخاب موجودی محصول نهایی</option>
                {orderedItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.itemName} · {isMissingLot(item) ? "فاقد شماره لات — نیازمند تکمیل" : `شماره لات ${item.lotNumber}`} · موجودی{" "}
                    {formatNumber(item.currentQty)} {item.unit}
                  </option>
                ))}
              </select>
              {selectedItem && isMissingLot(selectedItem) && (
                <span id="sterile-lot-warning" className="notice" role="status">
                  شماره لات ثبت نشده؛ این هشدار مانع ثبت نیست. تکمیل شماره لات نیازمند سند مرجع و تأیید مسئول است.
                </span>
              )}
            </label>
            <label>
              تعداد خروج
              <NumericInput
                name="quantity"
                type="number"
                min={selectedItem?.unit === "عدد" ? 1 : 0.001}
                max={selectedItem?.currentQty}
                step={selectedItem?.unit === "عدد" ? 1 : 0.001}
                required
              />
            </label>
            <JalaliDatePicker
              label="تاریخ خروج"
              name="dispatchDate"
              defaultValue={toJalaliString(new Date())}
            />
            <div className="time-field">
              ساعت خروج
              <Time24Picker name="dispatchTime" label="خروج برای استریل"/>
            </div>
            <label>
              مقصد استریل
              <input
                name="destinationName"
                placeholder="نام مرکز استریل"
                required
              />
            </label>
            <label>
              تحویل‌گیرنده
              <input
                name="recipientName"
                placeholder="نام شخص یا شرکت حمل"
                required
              />
            </label>
          </div>
          <div className="fields three">
            <label>
              شماره حواله / بارنامه
              <input name="waybillNo" />
            </label>
            <label>
              نام راننده
              <input name="driverName" />
            </label>
            <label>
              پلاک خودرو
              <input name="vehiclePlate" />
            </label>
          </div>
          <label className="full-field note-field">
            توضیحات
            <textarea
              name="notes"
              placeholder="شرایط تحویل، تعداد کارتن یا توضیح تکمیلی"
            />
          </label>
          {error && <div className="form-error">{readableError(error)}</div>}
          <div className="form-actions">
            <button className="primary" disabled={saving || !selectedItem}>
              {saving ? "در حال ثبت…" : "ثبت خروج و کسر موجودی"}
            </button>
          </div>
          </fieldset>
        </DraftForm>
      )}
      {error && !canCreate && <div className="form-error">{readableError(error)}</div>}
      {message && <div className="profile-success">{message}</div>}
      {!loading && !loadError && missingLotItems.length > 0 && (
        <article id="sterile-missing-lot-items" className="panel">
          <h3>اقلام فاقد شماره لات</h3>
          <ul>
            {missingLotItems.map((item) => (
              <li key={item.id}>{item.itemName} · موجودی {formatNumber(item.currentQty)} {item.unit} · شماره لات ثبت نشده</li>
            ))}
          </ul>
        </article>
      )}
      <DataFeedback loading={loading} error={loadError} label="حواله‌های خروج استریل" onRetry={onRetry} />
      {!loading && !loadError && <article className="panel table-panel">
        <div className="panel-head">
          <div>
            <h3>دفتر حواله‌های خروج برای استریل</h3>
            <p>
              سوابق ثبت‌شده حذف نمی‌شوند و برای دفتر مرکزی قابل گزارش‌گیری
              هستند.
            </p>
          </div>
          <span className="badge blue">
            {loading ? "در حال دریافت…" : loadError ? "نامشخص" : `${formatNumber(dispatches.length)} حواله`}
          </span>
        </div>
        <div className="responsive-table">
          <CollectionTable label="حواله‌های استریل">
            <thead>
              <tr>
                <th>حواله</th>
                <th>تاریخ و ساعت</th>
                <th>محصول / Lot</th>
                <th>مقدار</th>
                <th>مقصد / تحویل‌گیرنده</th>
                <th>حمل</th>
                <th>ثبت‌کننده</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {dispatches.length ? (
                dispatches.map((dispatch) => (
                  <tr key={dispatch.id}>
                    <td>
                      <b>{dispatch.dispatchNo}</b>
                      <small className="table-subline">
                        {dispatch.waybillNo
                          ? `بارنامه ${dispatch.waybillNo}`
                          : "بدون بارنامه"}
                      </small>
                    </td>
                    <td>
                      {displayDigits(dispatch.dispatchDate)}
                      <small className="table-subline">
                        {dispatch.dispatchTime || "ساعت ثبت نشده"}
                      </small>
                    </td>
                    <td>
                      <b>{dispatch.itemName}</b>
                      <small className="table-subline">
                        Lot: {dispatch.lotNumber || "—"}
                      </small>
                    </td>
                    <td>
                      {formatNumber(dispatch.quantity)} {dispatch.unit}
                    </td>
                    <td>
                      {dispatch.destinationName}
                      <small className="table-subline">
                        تحویل: {dispatch.recipientName}
                      </small>
                    </td>
                    <td>
                      {dispatch.driverName || "—"}
                      <small className="table-subline">
                        {dispatch.vehiclePlate || "پلاک ثبت نشده"}
                      </small>
                    </td>
                    <td>{dispatch.createdByName}</td>
                    <td>
                      <span className={'status '+(dispatch.status==='dispatched_open'?'pending':'done')}>
                        {dispatch.status==='dispatched_open'?'مدارک در حال تکمیل':'خارج‌شده؛ پایان کارخانه'}
                      </span>
                      <button type="button" className="secondary" onClick={()=>setCaseId(dispatch.id)}>پرونده و مدارک</button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="empty-cell">
                    هنوز خروجی برای استریل ثبت نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </CollectionTable>
        </div>
      </article>}
      {caseId&&<SterileCasePanel key={caseId} dispatchId={caseId} userId={currentUser.id} canRecord={canCreate} onClose={()=>setCaseId('')} onChanged={onChanged}/>}
    </section>
  );
}
