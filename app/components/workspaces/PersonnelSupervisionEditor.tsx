"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

type Supervision = {
  personnelId: string;
  directSupervisorUserId: string;
  actingSupervisorUserId: string;
  effectiveSupervisorName?: string;
  revision: number;
};

type SupervisionData = {
  supervision: Supervision;
  accounts: { id: string; name: string }[];
  permissions: { canEdit: boolean };
};

const endpoint = "/api/payroll?scope=personnel-supervision";

async function readSupervision(response: Response, personnelId: string): Promise<SupervisionData> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "دریافت اطلاعات سرپرستی انجام نشد.");
  if (data.supervision?.personnelId !== personnelId || !Number.isInteger(data.supervision.revision)
    || !Array.isArray(data.accounts)) throw new Error("اطلاعات سرپرستی این پرونده کامل نیست.");
  return data;
}

export function PersonnelSupervisionEditor({ personnelId }: { personnelId: string }) {
  const fieldLabel = useId();
  const [data, setData] = useState<SupervisionData | null>(null);
  const [direct, setDirect] = useState("");
  const [acting, setActing] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const pendingSave = useRef<AbortController | null>(null);
  const receive = (next: SupervisionData) => {
    setData(next);
    setDirect(next.supervision.directSupervisorUserId || "");
    setActing(next.supervision.actingSupervisorUserId || "");
  };

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setError("");
    setMessage("");
    void (async () => {
      try {
        const response = await fetch(endpoint + "&personnelId=" + encodeURIComponent(personnelId), {
          cache: "no-store", signal: request.signal,
        });
        if (response.status === 401 || response.status === 403) return;
        const next = await readSupervision(response, personnelId);
        if (!request.signal.aborted) receive(next);
      } catch (failure) {
        if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : "دریافت اطلاعات سرپرستی انجام نشد.");
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    })();
    return () => { request.abort(); pendingSave.current?.abort(); };
  }, [personnelId, attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.permissions.canEdit || pendingSave.current) return;
    const request = new AbortController();
    pendingSave.current = request;
    setLoading(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
        body: JSON.stringify({ action: "save-personnel-supervision", personnelId,
          directSupervisorUserId: direct, actingSupervisorUserId: acting, expectedRevision: data.supervision.revision }),
      });
      if (response.status === 401 || response.status === 403) setData(null);
      const next = await readSupervision(response, personnelId);
      if (!request.signal.aborted) {
        receive(next);
        setMessage("سرپرستی این پرونده ذخیره شد.");
      }
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : "ذخیرهٔ سرپرستی انجام نشد.");
    } finally {
      if (!request.signal.aborted) setLoading(false);
      pendingSave.current = null;
    }
  }

  if (!data?.permissions.canEdit && !error) return null;
  const changed = direct !== (data?.supervision.directSupervisorUserId || "")
    || acting !== (data?.supervision.actingSupervisorUserId || "");

  return <section className="panel warehouse-form" aria-label="سرپرستی پرونده">
    <h3>سرپرستی و تأیید درخواست‌ها</h3>
    {data?.supervision.effectiveSupervisorName && <p className="form-hint">بررسی‌کنندهٔ فعلی مرحلهٔ اول {data.supervision.effectiveSupervisorName} است.</p>}
    {error && <div className="notice" role="alert">{error} <button type="button" className="secondary" disabled={loading} onClick={() => {
      setData(null); setAttempt(value => value + 1);
    }}>بازخوانی سرپرستی</button></div>}
    {message && <p role="status">{message}</p>}
    {data?.permissions.canEdit && <form onSubmit={save}>
      <div className="fields two">
        <label><span id={`${fieldLabel}-direct`}>مدیر مستقیم</span>
          <select aria-labelledby={`${fieldLabel}-direct`} value={direct} onChange={event => setDirect(event.target.value)} disabled={loading} data-searchable-select="true">
            <option value="">طبق چارت سازمانی</option>
            {direct && !data.accounts.some(account => account.id === direct) && <option value={direct}>مدیر تعیین‌شدهٔ قبلی</option>}
            {data.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
        <label><span id={`${fieldLabel}-acting`}>سرپرست موقت</span>
          <select aria-labelledby={`${fieldLabel}-acting`} value={acting} onChange={event => setActing(event.target.value)} disabled={loading} data-searchable-select="true">
            <option value="">بدون سرپرست موقت</option>
            {acting && !data.accounts.some(account => account.id === acting) && <option value={acting}>سرپرست موقت تعیین‌شدهٔ قبلی</option>}
            {data.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
      </div>
      <div className="form-actions"><button type="submit" className="primary" disabled={loading || !changed}>ذخیرهٔ سرپرستی</button></div>
    </form>}
  </section>;
}
