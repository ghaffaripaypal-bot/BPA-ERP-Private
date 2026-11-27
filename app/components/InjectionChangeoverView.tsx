"use client";

import { useEffect, useState, type FormEvent } from 'react';
import { formatLocalNumber } from '../lib/locale-format.mjs';
import type { InjectionChangeover as Changeover, InjectionChangeoverDefinition as Definition } from '../../db/injection-changeover.mjs';
import { NumericInput } from './NumericInput';

type Snapshot = { rows: Changeover[]; machines: Definition[]; molds: Definition[]; canRecord: boolean };

const endpoint = '/api/injection-changeovers';
const dateFormat = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' });
const displayTime = (timestamp: string) => {
  const date = new Date(timestamp.includes('T') ? timestamp : timestamp.replace(' ', 'T') + 'Z');
  return Number.isNaN(date.valueOf()) ? '—' : dateFormat.format(date);
};

export function InjectionChangeoverView() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [machineId, setMachineId] = useState('');
  const [moldId, setMoldId] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const payload = await response.json();
        if (!response.ok) throw Error(payload.error || 'دریافت زمان‌ها انجام نشد.');
        if (!controller.signal.aborted) {
          setData(payload);
          setMachineId(id => payload.machines.some((definition: Definition) => definition.id === id) ? id : '');
          setMoldId(id => payload.molds.some((definition: Definition) => definition.id === id) ? id : '');
        }
      })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'دریافت زمان‌ها انجام نشد.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reload]);

  const machine = data?.machines.find(definition => definition.id === machineId);
  const mold = data?.molds.find(definition => definition.id === moldId);
  const current = data?.rows.find(row => row.machineId === machineId && row.moldId === moldId);
  const onReload = () => {
    setData(null);
    setError('');
    setNotice('');
    setLoading(true);
    setReload(value => value + 1);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.canRecord || !machine || !mold || saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          machineId, moldId, machineDefinitionCode: machine.code, moldCode: mold.code,
          removeMinutes: form.get('removeMinutes'), setupMinutes: form.get('setupMinutes'),
          expectedRevision: current?.revision ?? 0,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw Error(payload.error || 'ثبت زمان‌ها انجام نشد.');
      const row: Changeover = payload.row;
      setData(latest => latest && {
        ...latest,
        rows: [...latest.rows.filter(value => value.machineId !== row.machineId || value.moldId !== row.moldId), row]
          .sort((left, right) => left.machineName.localeCompare(right.machineName, 'fa', { numeric: true }) || left.moldCode.localeCompare(right.moldCode)),
      });
      setNotice('زمان‌ها ثبت شدند و در پیشنهادهای بعدی استفاده می‌شوند.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ثبت زمان‌ها انجام نشد. فهرست را دوباره دریافت کنید.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="زمان تعویض قالب">
      <article className="panel">
        <div className="panel-head">
          <div>
            <h3>زمان باز کردن و نصب قالب</h3>
            <p>برای تعویض، زمان باز کردن قالب فعلی و زمان نصب و تنظیم قالب بعدی روی همان دستگاه جمع می‌شوند.</p>
          </div>
          <button type="button" className="secondary" onClick={onReload} disabled={loading || saving}>تازه‌سازی</button>
        </div>
        {loading && <p role="status">در حال دریافت زمان‌های تعویض قالب…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        {data?.canRecord && <form onSubmit={submit}>
          <fieldset disabled={saving}>
            <div className="fields two">
              <label>دستگاه
                <select required value={machineId} onChange={event => { setMachineId(event.target.value); setNotice(''); }}>
                  <option value="">دستگاه را انتخاب کنید</option>
                  {data.machines.map(definition => <option key={definition.id} value={definition.id}>{definition.name}</option>)}
                </select>
              </label>
              <label>قالب
                <select required value={moldId} onChange={event => { setMoldId(event.target.value); setNotice(''); }}>
                  <option value="">قالب را انتخاب کنید</option>
                  {data.molds.map(definition => <option key={definition.id} value={definition.id}>{definition.code} · {definition.name}</option>)}
                </select>
              </label>
              {machine && mold && <div key={JSON.stringify([machineId,moldId,current?.revision])} className="fields two full-field">
                <label>زمان باز کردن (دقیقه)<NumericInput name="removeMinutes" min="0" required defaultValue={current?.removeMinutes} /></label>
                <label>زمان نصب و تنظیم (دقیقه)<NumericInput name="setupMinutes" min="0" required defaultValue={current?.setupMinutes} /></label>
              </div>}
            </div>
            <div className="form-actions">
              <button className="primary" disabled={!machine || !mold || saving}>{saving ? 'در حال ذخیره…' : 'ذخیره زمان‌ها'}</button>
            </div>
          </fieldset>
        </form>}
      </article>
      {data && <article className="panel table-panel">
        <div className="panel-head"><h3>زمان‌های ثبت‌شده</h3></div>
        {data.rows.length ? <div className="responsive-table">
          <table className="mobile-card-table">
            <thead><tr><th>دستگاه</th><th>قالب</th><th>باز کردن</th><th>نصب و تنظیم</th><th>آخرین ثبت</th></tr></thead>
            <tbody>{data.rows.map(row => <tr key={JSON.stringify([row.machineId,row.moldId])}>
              <td data-label="دستگاه"><bdi>{row.machineName}</bdi></td>
              <td data-label="قالب"><bdi>{row.moldCode}</bdi> · {row.moldName}</td>
              <td data-label="باز کردن">{formatLocalNumber(row.removeMinutes)} دقیقه</td>
              <td data-label="نصب و تنظیم">{formatLocalNumber(row.setupMinutes)} دقیقه</td>
              <td data-label="آخرین ثبت">{row.updatedByName}<small className="table-subline">{displayTime(row.updatedAt)}</small></td>
            </tr>)}</tbody>
          </table>
        </div> : <p>هنوز زمانی برای ترکیب‌های فعال دستگاه و قالب ثبت نشده است.</p>}
      </article>}
    </section>
  );
}
