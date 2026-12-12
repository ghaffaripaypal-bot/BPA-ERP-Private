"use client";
import {useEffect, useState, type FormEvent} from "react";
import {LazyDetails} from "../LazyDetails";
import {NumericInput} from "../NumericInput";
import {permissionAllows} from "../../lib/access-policy.mjs";
import {isProductionManager} from "../../lib/system-access.mjs";
import {moduleRateError} from "../../lib/module-rate-history.mjs";
import {formatEventTime} from "../../lib/locale-format.mjs";
import {displayDigits} from "../../lib/display-format.mjs";
import {readableError} from "../../lib/ui-feedback.mjs";
import {moduleRateBand} from "./module-rate-format";
import {JalaliDatePicker} from "./WorkspaceShared";
import type {FactoryUser} from "./WorkspaceTypes";
import "./module-rate-panel.css";

type Band = {minPerHour: number; maxPerHour: number};
type DatedRate = Band & {effectiveFrom: string};
type Stage = {
  label: string;
  rateIdentity: string;
  base?: Band;
  history: (DatedRate & {revision: number; actorName: string; createdAt: string})[];
};
const endpoint = "/api/module-records?rateHistory=1";
const band = (rate?: Band) => rate ? moduleRateBand(rate.minPerHour, rate.maxPerHour) : "بدون نرخ";

export function ModuleRatePanel({user}: {user?: FactoryUser}) {
  if (!user || !isProductionManager(user) || !permissionAllows(user, "module")) return null;
  return <LazyDetails className="panel no-print module-rate-panel" summary={<summary>استاندارد ساعتی ماژول</summary>}>
    <RateEditor key={user.id}/>
  </LazyDetails>;
}

function RateEditor() {
  const [products, setProducts] = useState<string[]>([]);
  const [modules, setModules] = useState<Stage[]>([]);
  const [productName, setProduct] = useState("");
  const [moduleName, setModule] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [effectiveFrom, setDate] = useState("");
  const [preview, setPreview] = useState<(DatedRate & {key: string; expectedRateIdentity: string; expectedRevision: number}) | null>(null);
  const selected = modules.find(stage => stage.label === moduleName);
  const last = selected?.history.at(-1);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const query = productName ? "&productName=" + encodeURIComponent(productName) : "";
        const response = await fetch(endpoint + query, {cache: "no-store", signal: controller.signal});
        const data = await response.json();
        if (!response.ok) throw Error(data.error || "دریافت استانداردها انجام نشد.");
        if (controller.signal.aborted) return;
        setProducts(data.products);
        setModules(data.modules ?? []);
      } catch (reason) {
        if (!controller.signal.aborted) setLoadError(readableError(reason));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    return () => controller.abort();
  }, [productName, refresh]);

  function reset() {
    setDate("");
    setMessage("");
    setError("");
    setPreview(null);
  }
  function reload() {
    reset();
    setLoading(true);
    setLoadError("");
    setModules([]);
    setRefresh(n => n + 1);
  }
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || saving) return;
    if (!selected.rateIdentity) {
      reload();
      return setError("شناسهٔ محصول و مرحله دریافت نشد. پس از تازه شدن فهرست، دوباره پیش‌نمایش بگیرید.");
    }
    const fields = new FormData(event.currentTarget);
    const minPerHour = Number(fields.get("minPerHour")), maxPerHour = Number(fields.get("maxPerHour"));
    const validationError = moduleRateError(minPerHour, maxPerHour, effectiveFrom);
    if (validationError) return setError(validationError);
    if (last && effectiveFrom <= last.effectiveFrom) return setError("تاریخ اجرا باید پس از " + displayDigits(last.effectiveFrom) + " باشد.");
    setError("");
    setPreview({effectiveFrom, minPerHour, maxPerHour, key: crypto.randomUUID(),
      expectedRateIdentity: selected.rateIdentity, expectedRevision: last?.revision ?? 0});
  }
  async function save() {
    if (!selected || !preview || saving) return;
    setSaving(true);
    setError("");
    try {
      const {key, ...rate} = preview;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {"Content-Type": "application/json", "Idempotency-Key": key},
        body: JSON.stringify({action: "set-module-rate", productName, moduleName, ...rate}),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) reload();
        throw Error(data.error || "ثبت نرخ انجام نشد.");
      }
      reload();
      setMessage("استاندارد ساعتی ثبت شد. نرخ اسناد قبلی تغییری نکرد.");
    } catch (reason) {
      setError(readableError(reason));
    } finally {
      setSaving(false);
    }
  }

  return <div className="module-rate-editor">
    <p>مبنای نرخ، تعداد سالم در یک ساعت مفید و تاریخ کار است. هر نرخ تا پیش از تاریخ اجرای نرخ بعدی اعتبار دارد.</p>
    <div className="rate-fields">
      <label>محصول
        <select name="rateProduct" value={productName} disabled={loading || saving} onChange={event => {
          setProduct(event.target.value);
          setModule("");
          reload();
        }}>
          <option value="">انتخاب محصول</option>
          {products.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>مرحله
        <select name="rateModule" value={moduleName} disabled={loading || saving || !modules.length} onChange={event => {
          setModule(event.target.value);
          reset();
        }}>
          <option value="">انتخاب مرحله</option>
          {modules.map(stage => <option key={stage.label}>{stage.label}</option>)}
        </select>
      </label>
    </div>
    {loading && <p role="status">در حال دریافت استانداردها…</p>}
    {loadError && <p className="form-error" role="alert">{loadError} <button type="button" className="secondary" onClick={reload}>تلاش دوباره</button></p>}
    {!loading && !loadError && !products.length && <p>محصولی برای تعریف نرخ وجود ندارد.</p>}
    {!loading && !loadError && productName && !modules.length && <p>برای این محصول مرحلهٔ مجاز پیدا نشد.</p>}
    {message && <p role="status">{message}</p>}
    {selected && <>
      <div>
        <h3>سابقهٔ نرخ ساعتی</h3>
        <p className="form-hint">{selected.base ? "نرخ پایه پیش از نخستین تاریخ اجرا، " + band(selected.base) + " عدد سالم در ساعت است." : "این مرحله پیش از نخستین تاریخ اجرا نرخ پایه ندارد."}</p>
        {!last ? <p>هنوز نرخی با تاریخ اجرا ثبت نشده است.</p> :
          <ol className="rate-history">
            {selected.history.slice().reverse().map(entry => <li key={entry.revision}>
              <span>از <bdi dir="ltr">{displayDigits(entry.effectiveFrom)}</bdi></span>
              <span>{band(entry)} عدد سالم</span>
              <span>{entry.actorName}</span>
              <span>ثبت در <bdi dir="ltr">{formatEventTime(entry.createdAt)}</bdi></span>
            </li>)}
          </ol>}
      </div>
      <form key={moduleName} onSubmit={prepare} onInput={() => {setPreview(null); setError(""); setMessage("");}}>
        <fieldset className="rate-fields" disabled={saving}>
          <legend>نرخ جدید به تعداد سالم در ساعت</legend>
          <JalaliDatePicker name="effectiveFrom" label="تاریخ اجرا" required value={effectiveFrom}
            onChange={value => {setDate(value); setPreview(null); setError(""); setMessage("");}}/>
          <label>حداقل<NumericInput name="minPerHour" step="any" required/></label>
          <label>حداکثر<NumericInput name="maxPerHour" step="any" required/></label>
        </fieldset>
        {!preview && <button type="submit" className="primary">پیش‌نمایش نرخ</button>}
      </form>
      {preview && <div className="rate-preview">
        <p role="status">{productName} · {moduleName} · از <bdi dir="ltr">{displayDigits(preview.effectiveFrom)}</bdi>، نرخ از «{band(last ?? selected.base)}» به «{band(preview)}» عدد سالم در ساعت تغییر می‌کند. نرخ اسناد قبلی خودکار تغییر نمی‌کند.</p>
        <button type="button" className="primary" disabled={saving} onClick={() => void save()}>{saving ? "در حال ثبت…" : "تأیید و ثبت نرخ"}</button>
      </div>}
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
