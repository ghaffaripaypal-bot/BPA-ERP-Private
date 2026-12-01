'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { assistantMessages } from '../lib/erp-assistant-protocol';
import ErpAssistantIcon from './ErpAssistantIcon';

const kinds = {
  products: 'محصول',
  'inventory-catalog': 'کالای انبار',
  'master-definitions': 'دستگاه، قالب یا تعریف پایه',
  'payroll-people': 'پرسنل حقوق و دستمزد',
  'leave-people': 'پرسنل مرخصی',
  'finance-accounts': 'حساب مالی',
} as const;
type Kind = keyof typeof kinds;
type Draft = { alias: string; kind: Kind; code: string };
type Alias = Draft & { name: string; builtIn: boolean };
type Change = { action: 'save'; draft: Draft } | { action: 'remove'; alias: string };

const aliasErrors: Record<string, string> = {
  AUTH_REQUIRED: assistantMessages.AUTH_REQUIRED,
  ACCESS_DENIED: assistantMessages.ACCESS_DENIED,
  INVALID_ARGUMENTS: 'نام مستعار و کد را بررسی کنید.',
  ALIAS_BODY_TOO_LARGE: 'نام مستعار یا کد بیش از اندازه بلند است.',
  ALIAS_TARGET_NOT_FOUND: 'رکوردی با این کد در نوع انتخاب‌شده پیدا نشد یا قابل مشاهده نیست.',
  ALIAS_CONFLICT: 'این نام مستعار قبلاً استفاده شده است.',
  ALIAS_LIMIT: 'ظرفیت نام‌های مستعار این حساب پر شده است.',
};

async function aliasRequest(endpoint: string, signal: AbortSignal, change?: Change) {
  const response = await fetch(endpoint + '/aliases', {
    method: change ? change.action === 'save' ? 'POST' : 'DELETE' : 'GET',
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    ...(change && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(change.action === 'save' ? change.draft : { alias: change.alias }), confirmed: true }),
    }),
  });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = payload?.error?.code;
    throw new Error(typeof code === 'string' && Object.hasOwn(aliasErrors, code) ? aliasErrors[code] : 'نام‌های مستعار در دسترس نیستند.');
  }
  return payload;
}

function AliasEditor({ endpoint }: { endpoint: string }) {
  const [aliases, setAliases] = useState<Alias[] | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [draft, setDraft] = useState<Draft>({ alias: '', kind: 'products', code: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void aliasRequest(endpoint, controller.signal).then(payload => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(payload?.aliases)) throw new Error('نام‌های مستعار در دسترس نیستند.');
      setAliases(payload.aliases);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'خواندن نام‌های مستعار انجام نشد.');
    });
    return () => controller.abort();
  }, [endpoint, refresh]);

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (change) confirmation.current?.focus();
    else firstField.current?.focus();
  }, [change]);

  function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const alias = draft.alias.trim();
    const code = draft.code.trim();
    setNotice('');
    if (alias.length < 2 || !code) {
      setError('نام مستعار و کد دقیق رکورد را وارد کنید.');
      firstField.current?.focus();
      return;
    }
    setError('');
    setChange({ action: 'save', draft: { ...draft, alias, code } });
  }

  async function confirm() {
    if (!change || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError('');
    try {
      const result = await aliasRequest(endpoint, controller.signal, change);
      if (controller.signal.aborted) return;
      if (change.action === 'save') {
        const saved = result?.alias as Alias | undefined;
        if (!saved || typeof saved.alias !== 'string') throw new Error('وضعیت ثبت نام مستعار مشخص نیست.');
        setAliases(rows => [...(rows ?? []).filter(row => row.alias !== saved.alias), saved]);
        setDraft(current => ({ ...current, alias: '', code: '' }));
        setNotice('نام مستعار ثبت شد.');
      } else {
        setAliases(rows => (rows ?? []).filter(row => row.alias !== change.alias));
        setNotice('نام مستعار حذف شد.');
      }
      setChange(null);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'تغییر نام مستعار انجام نشد.');
        setChange(null);
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return <>
    <h3>نام‌های مستعار</h3>
    <p className="erp-assistant-meta">یک نام کوتاه برای رکوردی که از ERP می‌خوانید ثبت کنید.</p>
    {aliases === null && (error
      ? <button type="button" className="bpa-button bpa-button-secondary" onClick={() => { setError(''); setRefresh(value => value + 1); }}>بارگذاری دوباره</button>
      : <p role="status">در حال خواندن نام‌های مستعار…</p>)}
    {aliases && aliases.length > 0 && <ul className="erp-assistant-alias-list">
      {aliases.map(item => <li key={item.alias}>
        <div><bdi>{item.alias}</bdi><small>{item.name} <bdi>{item.code}</bdi></small></div>
        {item.builtIn ? <small>پیش‌فرض</small> : <button type="button" aria-label={'حذف نام مستعار ' + item.alias}
          className="bpa-button erp-assistant-icon-button" disabled={Boolean(change)} onClick={() => {
            setError(''); setNotice(''); setChange({ action: 'remove', alias: item.alias });
          }}><ErpAssistantIcon name="close" /></button>}
      </li>)}
    </ul>}
    {aliases && <form className="erp-assistant-form erp-assistant-alias-form" onSubmit={propose} noValidate>
      <label>نام مستعار
        <input ref={firstField} value={draft.alias} maxLength={64} dir="auto" disabled={Boolean(change)}
          onChange={event => setDraft({ ...draft, alias: event.target.value })} />
      </label>
      <label>نوع رکورد
        <select value={draft.kind} disabled={Boolean(change)} onChange={event => setDraft({ ...draft, kind: event.target.value as Kind })}>
          {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>کد دقیق رکورد
        <input value={draft.code} maxLength={120} dir="auto" disabled={Boolean(change)}
          onChange={event => setDraft({ ...draft, code: event.target.value })} />
      </label>
      {!change && <button type="submit" className="bpa-button bpa-button-secondary">بازبینی ثبت</button>}
    </form>}
    {change && <div className="erp-assistant-alias-confirm">
      <p>{change.action === 'save'
        ? <>نام <bdi>{change.draft.alias}</bdi> برای {kinds[change.draft.kind]} با کد <bdi>{change.draft.code}</bdi> ثبت شود؟</>
        : <>نام مستعار <bdi>{change.alias}</bdi> حذف شود؟</>}</p>
      <button type="button" disabled={saving} className="bpa-button bpa-button-secondary" onClick={() => setChange(null)}>انصراف</button>
      <button ref={confirmation} type="button" disabled={saving} className="bpa-button bpa-button-primary" onClick={() => void confirm()}>
        {change.action === 'save' ? 'تأیید ثبت' : 'تأیید حذف'}
      </button>
    </div>}
    {error && <p role="alert" className="erp-assistant-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </>;
}

export default function ErpAssistantAliases({ endpoint }: { endpoint: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);

  function handleEscape(event: KeyboardEvent<HTMLDivElement>) {
    if (!open || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    setOpen(false);
    toggle.current?.focus();
  }

  return <div role="presentation" onKeyDown={handleEscape}>
    <button ref={toggle} type="button" className="bpa-button erp-assistant-icon-button" aria-label="نام‌های مستعار" title="نام‌های مستعار"
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}>
      <ErpAssistantIcon name="tag" />
    </button>
    {open && <section id={id} className="erp-assistant-aliases" aria-label="مدیریت نام‌های مستعار">
      <AliasEditor endpoint={endpoint} />
    </section>}
  </div>;
}
