'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {readableError} from '../../lib/ui-feedback.mjs';

type Account = {id:string; name:string; personnelId:string|null};
type Person = {id:string; fullName:string; personnelNo:string; accountId:string|null; isActive:boolean};
type Directory = {accounts:Account[]; people:Person[]; reserved:{accountId:string; personnelId:string}};
const endpoint = '/api/org-chart/personnel-links';
const personLabel = (person:Person) => [person.fullName,person.personnelNo].filter(Boolean).join(' · ');
type Props = {onSaved:(accountId:string,personnelId:string)=>void};

function LinkEditor({onSaved}:Props) {
  const [directory,setDirectory] = useState<Directory|null>(null);
  const [accountId,setAccountId] = useState('');
  const [personnelId,setPersonnelId] = useState('');
  const [refresh,setRefresh] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const submitting = useRef(false);

  useEffect(()=>{
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint,{cache:'no-store',signal:controller.signal});
        const data = await response.json();
        if (!response.ok) throw Error(data.error||'فهرست اتصال‌ها دریافت نشد.');
        if (!controller.signal.aborted) setDirectory(data);
      } catch (err) {
        if (!controller.signal.aborted) setError(readableError(err,'فهرست اتصال‌ها دریافت نشد.'));
      }
    }
    void load();
    return ()=>controller.abort();
  },[refresh]);

  const account = directory?.accounts.find(row=>row.id===accountId);
  const currentPerson = account?.personnelId ? directory?.people.find(row=>row.id===account.personnelId) : null;
  const reservedAccount = account && account.id===directory?.reserved.accountId;
  const locked = reservedAccount && account.personnelId===directory?.reserved.personnelId;
  const available = directory?.people.filter(person=>person.isActive && !person.accountId &&
    (reservedAccount ? person.id===directory.reserved.personnelId : person.id!==directory.reserved.personnelId)) ?? [];
  const selectedPerson = available.find(person=>person.id===personnelId);
  function reload() {
    setDirectory(null);
    setPersonnelId('');
    setRefresh(n=>n+1);
  }
  async function save(event:FormEvent) {
    event.preventDefault();
    if (!account || !selectedPerson || locked || submitting.current) return;
    submitting.current=true;
    setBusy(true);setError('');setMessage('');
    try {
      const response = await fetch(endpoint,{method:'PUT',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({accountId:account.id,personnelId:selectedPerson.id,expectedPersonnelId:account.personnelId})});
      if (!response.ok) {
        const body = await response.json();
        throw Error(body.error||'اتصال ثبت نشد. اطلاعات فعلی را بررسی کنید.');
      }
      onSaved(account.id,selectedPerson.id);
      setMessage('حساب '+account.name+' به پروندهٔ '+personLabel(selectedPerson)+' وصل شد.');
    } catch (err) {
      setError(readableError(err,'نتیجهٔ ثبت مشخص نیست. اتصال فعلی را بررسی کنید.'));
    } finally {
      submitting.current=false;
      setBusy(false);
      reload();
    }
  }

  return <div className="personnel-link-editor">
    {error&&<p role="alert">{error}</p>}
    {message&&<p role="status">{message}</p>}
    {!directory ? error ? <button type="button" className="secondary" onClick={()=>{setError('');reload();}}>تازه‌سازی فهرست</button> : <p role="status">در حال دریافت حساب‌ها و پرونده‌ها…</p> :
      <form onSubmit={save} aria-label="مدیریت اتصال حساب و پرونده">
        <p className="sub">سامانه از این اتصال برای نمایش آرشیو شخصی، شناسایی فرد در درخواست‌های پرسنلی و انتساب جریمهٔ گزارش روزانه استفاده می‌کند.</p>
        <div className="chart-fields">
          <label>حساب کاربری
            <select aria-label="حساب کاربری" data-searchable-select="true" value={accountId} disabled={busy} onChange={event=>{
              setAccountId(event.target.value);setPersonnelId('');setMessage('');setError('');
            }}>
              <option value="">انتخاب حساب</option>
              {[false,true].map(linked=><optgroup key={String(linked)} label={linked?'متصل':'بدون اتصال'}>
                {directory.accounts.filter(row=>Boolean(row.personnelId)===linked).map(row=>
                  <option key={row.id} value={row.id}>{row.name} · {row.id}</option>)}
              </optgroup>)}
            </select>
          </label>
          {account&&!locked&&<label>پروندهٔ پرسنلی
            <select aria-label="پروندهٔ پرسنلی" data-searchable-select="true" value={personnelId} disabled={busy||!available.length} onChange={event=>setPersonnelId(event.target.value)}>
              <option value="">{available.length?'انتخاب پرونده':'پروندهٔ آزاد موجود نیست'}</option>
              {available.map(person=><option key={person.id} value={person.id}>{personLabel(person)}</option>)}
            </select>
          </label>}
        </div>
        {account&&<p>اتصال فعلی · {account.personnelId ? currentPerson ? personLabel(currentPerson) : account.personnelId : 'بدون اتصال'}
          {locked&&' (اتصال ثابت مدیر کارخانه)'}</p>}
        {account&&!locked&&<button type="submit" className="primary" disabled={busy||!selectedPerson}>
          {busy?'در حال ثبت…':account.personnelId?'ثبت تغییر اتصال':'ثبت اتصال'}
        </button>}
      </form>}
  </div>;
}

export function OrgChartPersonnelLinks({onSaved}:Props) {
  const [open,setOpen]=useState(false);
  return <details className="panel personnel-link-panel" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>اتصال حساب به پروندهٔ پرسنلی</summary>
    {open&&<LinkEditor onSaved={onSaved}/>}
  </details>;
}
