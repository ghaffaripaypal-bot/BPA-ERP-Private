'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { deadlineFetch } from '../lib/injection-plan-client.mjs';
import { assistantProviderLabels } from '../lib/erp-assistant-protocol';
import type { AssistantSelection, AssistantSettings } from '../lib/erp-assistant-settings';
import { DraftForm, useDraftActions, useDraftState } from './FormDraft';

const endpoint = '/api/erp-assistant/settings';
const reasoningLabels: Record<string, string> = {
  none: 'خاموش', minimal: 'حداقل', low: 'کم', medium: 'متوسط', high: 'زیاد', max: 'بیشینه',
};
type Provider = AssistantSettings['providers'][number];
type Model = Provider['models'][number];

function defaultChoice(provider: Provider, model: Model): AssistantSelection {
  return { provider: provider.id, model: model.id, reasoning: model.defaultReasoning };
}

function matches(a: AssistantSelection, b: AssistantSelection | null) {
  return a.provider === b?.provider && a.model === b.model && a.reasoning === b.reasoning;
}

function requestError(status: number, saving: boolean) {
  if (status === 401) return 'برای تنظیم دستیار دوباره وارد حساب شوید.';
  if (status === 403) return 'این حساب به تنظیمات دستیار دسترسی ندارد.';
  if (status === 400) return 'ترکیب سرویس، مدل و میزان استدلال را دوباره انتخاب کنید.';
  if (status === 503 && saving) return 'سرویس انتخاب‌شده اکنون در دسترس نیست. تنظیمات را دوباره دریافت کنید.';
  return saving ? 'ذخیرهٔ تنظیمات تأیید نشد. دوباره تلاش کنید.' : 'دریافت تنظیمات دستیار انجام نشد.';
}

async function requestSettings(signal: AbortSignal, selection?: AssistantSelection): Promise<AssistantSettings> {
  const send = deadlineFetch(fetch, 20_000, requestError(500, Boolean(selection)));
  const response = await send(endpoint, {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    ...(selection && {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(selection),
    }),
  }).catch(() => { throw new Error(requestError(500, Boolean(selection))); });
  if (!response.ok) throw new Error(requestError(response.status, Boolean(selection)));
  const result = await response.json().catch(() => null);
  if (!Array.isArray(result?.providers)) throw new Error(requestError(500, Boolean(selection)));
  return result;
}

function SettingsForm() {
  const [settings, setSettings] = useState<AssistantSettings | null>(null);
  const [draft, setDraft] = useDraftState<AssistantSelection | null>('settings:erp-assistant', 'selection', null);
  const { commit } = useDraftActions('settings:erp-assistant');
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void requestSettings(controller.signal).then(result => {
      if (!controller.signal.aborted) setSettings(result);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : requestError(500, false));
    });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => () => pending.current?.abort(), []);

  const selected = settings?.selected ?? null;
  const draftProvider = settings?.providers.find(item => item.id === draft?.provider && item.available);
  const draftModel = draftProvider?.models.find(item => item.id === draft?.model);
  const first = settings?.providers.find(item => item.available && item.models.length);
  const choice = draft && draftModel?.reasoning.some(value => value === draft.reasoning)
    ? draft : selected ?? (first && defaultChoice(first, first.models[0]));
  const provider = settings?.providers.find(item => item.id === choice?.provider);
  const model = provider?.models.find(item => item.id === choice?.model);
  const active = selected && settings?.providers.some(item => item.id === selected.provider && item.available);
  const canSave = Boolean(choice && provider?.available && model?.reasoning.some(item => item === choice.reasoning) && !matches(choice, selected));

  function change(selection: AssistantSelection) {
    setError('');
    setNotice('');
    setDraft(selection);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!choice || !canSave || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await requestSettings(controller.signal, choice);
      if (controller.signal.aborted) return;
      setSettings(result);
      if (!matches(choice, result.selected)) throw new Error(requestError(500, true));
      setDraft(null);
      commit();
      setNotice('تنظیمات ذخیره شد و از پرسش بعدی اعمال می‌شود.');
      window.dispatchEvent(new Event('bpa:erp-assistant-settings-changed'));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : requestError(500, true));
    } finally {
      if (!controller.signal.aborted) setSaving(false);
      pending.current = null;
    }
  }

  return <article className="panel erp-assistant-preferences" dir="rtl">
    {settings ? <>
      <div className="panel-head"><div>
        <h3>مدل پاسخ‌گویی برای همهٔ کاربران</h3>
        <p>{active && selected
          ? <>انتخاب فعال · <bdi>{assistantProviderLabels[selected.provider]}</bdi> · <bdi>{selected.model}</bdi> · استدلال {reasoningLabels[selected.reasoning] ?? selected.reasoning}</>
          : 'سرویس فعالی برای دستیار در دسترس نیست.'}</p>
      </div></div>
      <DraftForm draftId="settings:erp-assistant" onSubmit={save}>
        <fieldset className="assistant-provider-options" disabled={saving || !first}>
          <legend>سرویس هوش مصنوعی</legend>
          <div>{settings.providers.map(item => <label key={item.id}>
            <input type="radio" name="assistant-provider" value={item.id} checked={provider?.id === item.id}
              disabled={!item.available || !item.models.length} onChange={() => {
                if (item.models.length) change(selected?.provider === item.id ? selected : defaultChoice(item, item.models[0]));
              }} />
            <bdi dir="ltr">{assistantProviderLabels[item.id]}</bdi>
            {!item.available && <small>اتصال آماده نیست</small>}
          </label>)}</div>
        </fieldset>
        {provider && <div className="fields two">
          <label>مدل پاسخ‌گویی<select dir="ltr" value={model?.id ?? ''} disabled={saving || !provider.available} onChange={event => {
            const next = provider.models.find(item => item.id === event.target.value);
            if (next) change(choice && next.reasoning.includes(choice.reasoning)
              ? { ...choice, model: next.id } : defaultChoice(provider, next));
          }}>{provider.models.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}</select></label>
          {choice && model && <label>میزان استدلال<select value={choice.reasoning} disabled={saving || !provider.available} onChange={event => {
            const next = model.reasoning.find(value => value === event.target.value);
            if (next) change({ ...choice, reasoning: next });
          }}>{model.reasoning.map(value => <option key={value} value={value}>{reasoningLabels[value] ?? value}</option>)}</select></label>}
        </div>}
        <div className="form-actions"><button type="submit" className="primary" disabled={saving || !canSave}>
          {saving ? 'در حال ذخیره…' : 'ذخیرهٔ تنظیمات دستیار'}
        </button></div>
      </DraftForm>
      <p className="form-hint">برای شناساندن نام رایج یک کالا یا محصول، در پنجرهٔ دستیار «نام‌های مستعار» را باز کنید و کد همان رکورد را ثبت کنید.</p>
    </> : !error && <p role="status">در حال دریافت تنظیمات دستیار…</p>}
    {error && <><p className="form-error" role="alert">{error}</p><button className="secondary" type="button" onClick={() => {
      setError(''); setNotice(''); setSettings(null); setRevision(value => value + 1);
    }}>دریافت دوبارهٔ تنظیمات</button></>}
    {notice && <p className="form-success" role="status">{notice}</p>}
  </article>;
}

export default function ErpAssistantSettings() {
  const [opened, setOpened] = useState(false);
  return <details id="profile-assistant" className="profile-section" onToggle={event => {
    if (event.currentTarget.open) setOpened(true);
  }}>
    <summary>تنظیمات دستیار ERP</summary>
    {opened && <SettingsForm />}
  </details>;
}
