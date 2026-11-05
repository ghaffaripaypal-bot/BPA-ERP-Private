"use client";

import {DraftForm,useDraftState,useDraftActions} from './FormDraft';
import {formatEventTime} from '../lib/locale-format.mjs';
import { useEffect, useState, useSyncExternalStore } from "react";
import { API_KEY_STATUS_LABELS, API_SCOPE_OPTIONS } from "../lib/api-key-contract";
import { createApiKeyController, type ApiKeyController, type ApiKeyPanelState } from "../lib/api-key-controller";
import endpoints from "../lib/api-v1-endpoints.generated.json";

const dateLabel = (value:string)=>value?formatEventTime(value):'ثبت نشده';

export function ApiKeyPanelView({ state, controller, apiBase = "/api/v1" }: { state: ApiKeyPanelState; controller: ApiKeyController; apiBase?: string }) {
  if (!state.canManage) return null;
  const locked = state.busy || state.loading || Boolean(state.secret);
  return <article className="panel api-panel api-key-panel" dir="rtl" aria-labelledby="api-key-panel-title">
    <div className="panel-head"><div><h3 id="api-key-panel-title">مدیریت کلیدهای API</h3><p>برای هر اتصال، بخش‌های مجاز و زمان پایان دسترسی را مشخص کنید.</p></div><span className="badge blue">v1</span></div>
    {state.error && <div className="form-error" role="alert">{state.error}</div>}
    {state.message && <p className="profile-success" role="status">{state.message}</p>}
    {state.secret && <section className="api-secret" aria-label="کلید جدید">
      <b>این کلید فقط همین یک‌بار نمایش داده می‌شود.</b><span>پیش از بستن این کادر یا خروج از صفحه، آن را کپی و در محل امن نگهداری کنید.</span>
      <code dir="ltr">{state.secret}</code><div className="api-key-actions"><button type="button" className="row-edit" onClick={() => void controller.copy()}>کپی کلید</button><button type="button" className="secondary" onClick={() => controller.acknowledge()}>ذخیره کردم؛ پنهان کن</button></div>
    </section>}
    <ApiKeyDraftForm key={state.editingId||'new'} state={state} controller={controller} locked={locked}/>
    <section aria-labelledby="api-key-list-title"><div className="api-key-list-head"><h4 id="api-key-list-title">فهرست کلیدها</h4><button type="button" className="row-edit" disabled={locked || state.loading} onClick={() => void controller.refresh()}>{state.loading ? "در حال دریافت…" : "تازه‌سازی فهرست"}</button></div>
      <div className="token-list">{state.keys.length ? state.keys.map((key) => <div key={key.id}><div><b>{key.label} <span className={`badge ${key.status === "active" ? "blue" : ""}`}>{API_KEY_STATUS_LABELS[key.status]}</span></b><code dir="ltr">{key.prefix}…</code><small>انقضا: {dateLabel(key.expiresAt)} · ایجاد: {dateLabel(key.createdAt)}</small><small>{key.scopes.length ? key.scopes.map((scope) => API_SCOPE_OPTIONS.find((option) => option.value === scope)?.label).join("، ") : "کلید قدیمی؛ برای API بخش‌ها دامنه انتخاب کنید."}</small></div><div className="api-key-actions"><button type="button" className="row-edit" disabled={locked || key.status === "revoked"} onClick={() => controller.startEdit(key.id)}>ویرایش</button><button type="button" className="row-delete" disabled={locked || key.status === "revoked"} onClick={() => void controller.revoke(key.id)}>لغو کلید</button></div></div>) : <p className="muted">{state.loading ? "فهرست در حال دریافت است." : "هنوز کلیدی برای این حساب ثبت نشده است."}</p>}</div>
    </section>
    <details className="api-docs"><summary>مستندات API</summary><p>درخواست‌های داده فقط GET هستند. سقف مشترک هر کلید ۶۰ درخواست در دقیقه است؛ خطای ۴۲۹ زمان انتظار را در Retry-After اعلام می‌کند.</p>
      <p>کلید را فقط در هدر Authorization بفرستید؛ آن را در آدرس، پیام یا فایل عمومی قرار ندهید.</p><code dir="ltr">Authorization: Bearer YOUR_API_KEY</code>
      <a href="/api-v1.openapi.json" download>دریافت مستندات OpenAPI</a>
      {API_SCOPE_OPTIONS.map((option) => <section className="api-key-doc-group" key={option.value}><h4>{option.label}</h4>{endpoints.filter((endpoint) => endpoint.scopes[0] === option.value).map((endpoint) => <div key={endpoint.path}><code dir="ltr">GET {apiBase}{endpoint.path.slice("/api/v1".length)}</code><small>دامنه‌های لازم: <bdi>{endpoint.scopes.join(" + ")}</bdi>{endpoint.requiredQueries.length > 0 ? `؛ پارامتر لازم: ${endpoint.requiredQueries.join("، ")}` : ""}{endpoint.detail ? "؛ جزئیات با /{id}" : ""}</small></div>)}</section>)}
      <small>کلید لغوشده یا منقضی: ۴۰۱؛ دامنه یا نقش ناکافی: ۴۰۳؛ پارامتر نامعتبر: ۴۰۰؛ رکورد ناموجود یا غیرقابل مشاهده: ۴۰۴. سلامت سرویس مسیر جداگانهٔ <bdi>{apiBase}/health</bdi> را دارد.</small>
    </details>
  </article>;
}

function ApiKeyDraftForm({state,controller,locked}:{state:ApiKeyPanelState;controller:ApiKeyController;locked:boolean}) {
 const draftId=`settings-api-connection:${state.editingId||'new'}`,{commit}=useDraftActions(draftId);
 const [draft,setDraft]=useDraftState(draftId,'connection',state.draft);
 useEffect(()=>{if(!state.busy&&!state.secret)controller.setDraft(draft);},[draft,controller]);
 const change=(patch:Partial<typeof draft>)=>{setDraft(value=>({...value,...patch}));controller.setDraft(patch);};
 const save=async()=>{const editingId=state.editingId;await controller.save();const result=controller.getSnapshot();if(!result.error&&!result.busy&&(editingId?result.editingId===null:Boolean(result.secret))){commit();setDraft(result.draft);}};
 return <DraftForm draftId={draftId} onSubmit={event=>{event.preventDefault();void save();}}>
      <fieldset disabled={locked} className="api-key-form"><legend>{state.editingId ? "ویرایش دامنه و انقضای کلید" : "ساخت کلید جدید"}</legend>
        <div className="fields two"><label htmlFor="api-key-label">نام اتصال<input id="api-key-label" value={draft.label} maxLength={120} required autoComplete="off" onChange={(event) => change({ label: event.target.value })} /></label>
          <label htmlFor="api-key-expiry">انقضا به وقت تهران<input id="api-key-expiry" type="datetime-local" required value={draft.expiresLocal} onChange={(event) => change({ expiresLocal: event.target.value })} /><small>تاریخ میلادی، ساعت تهران</small></label></div>
        <fieldset className="api-key-scopes"><legend>بخش‌های مجاز</legend>{API_SCOPE_OPTIONS.map((option) => <label key={option.value}><input type="checkbox" value={option.value} checked={draft.scopes.includes(option.value)} onChange={() => change({scopes:draft.scopes.includes(option.value)?draft.scopes.filter(scope=>scope!==option.value):[...draft.scopes,option.value]})} /><span>{option.label}<small dir="ltr">{option.value}</small></span></label>)}</fieldset>
        <p className="muted">برای گزارش‌ها، دامنهٔ بخش‌های منبع را نیز انتخاب کنید؛ جزئیات در مستندات API آمده است.</p>
        <div className="api-key-actions"><button type="submit" className="secondary" disabled={locked || !draft.scopes.length}>{state.busy ? "در حال ذخیره…" : state.editingId ? "ذخیره تغییرات کلید" : "ساخت کلید"}</button>{state.editingId && <button type="button" className="row-edit" onClick={() => controller.cancelEdit()}>انصراف از ویرایش</button>}</div>
      </fieldset>
    </DraftForm>;
}

function ManagedApiKeyPanel({ confirmRevoke }: { confirmRevoke: (label: string) => Promise<boolean> }) {
  const [controller] = useState(() => createApiKeyController({ canManage: true, confirmRevoke, copyText: async (value) => { if (!navigator.clipboard) throw new Error("NO_CLIPBOARD"); await navigator.clipboard.writeText(value); } }));
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { void controller.refresh(); return () => controller.forget(); }, [controller]);
  return <ApiKeyPanelView state={state} controller={controller} apiBase={typeof window === "undefined" ? "/api/v1" : `${window.location.origin}/api/v1`} />;
}
export function ApiKeyPanel({ canManage, confirmRevoke }: { canManage: boolean; confirmRevoke: (label: string) => Promise<boolean> }) {
  return canManage ? <ManagedApiKeyPanel confirmRevoke={confirmRevoke} /> : null;
}
