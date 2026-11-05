"use client";
import {DraftForm,useDraftState,useDraftActions} from "./FormDraft";
import {NumericInput} from './NumericInput';
import {useEffect,useState} from 'react';
import {DetailDrawer} from './DetailDrawer';
import {todayInTehran} from '../lib/factory-integrity.mjs';
type Row={item_key:string;family:string;name:string;raw_quantity:number;opening_quantity:number;current_quantity:number;version:number;cutoff:string;source_file:string;source_cell:string};
const familyNames:Record<string,string>={trocar:'تروکار',stapler:'استپلر',clips:'کلیپس'};
const number=(n:number)=>new Intl.NumberFormat('fa-IR',{maximumFractionDigits:6}).format(n);
export function AssemblyOpeningStock(){
 const [operationallyLinked,setOperationallyLinked]=useState(false);
 const [open,setOpen]=useState(false),[rows,setRows]=useState<Row[]>([]),[canCount,setCanCount]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0);
 const [search,setSearch]=useState(''),[family,setFamily]=useState(''),[limit,setLimit]=useState(20),[editing,setEditing]=useState<Row|null>(null),[quantity,setQuantity]=useDraftState(`assembly:opening-count:${editing?.item_key || "none"}`,"quantity",()=>String(editing?.current_quantity??'')),[reason,setReason]=useDraftState(`assembly:opening-count:${editing?.item_key || "none"}`,"reason",''),[requestId,setRequestId]=useDraftState(`assembly:opening-count:${editing?.item_key || "none"}`,"requestId",()=>crypto.randomUUID()),[saving,setSaving]=useState(false);
 const [history,setHistory]=useState<Array<{id:string;before_quantity:number;after_quantity:number;actor_name:string;reason:string;work_date:string}>>([]),[historyLoading,setHistoryLoading]=useState(false);
 useEffect(()=>{setHistory([]);if(!editing)return;const controller=new AbortController();setHistoryLoading(true);
  void(async()=>{try{const r=await fetch('/api/assembly-opening?'+new URLSearchParams({itemKey:editing.item_key}),{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}),data=await r.json();if(!r.ok)throw Error(data.error);if(!controller.signal.aborted)setHistory(data.history);}
  catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'سابقه دریافت نشد.');}finally{if(!controller.signal.aborted)setHistoryLoading(false);}})();return()=>controller.abort();
 },[editing]);
 useEffect(()=>{if(!open)return;const controller=new AbortController();setLoading(true);setError('');
  void(async()=>{try{const r=await fetch('/api/assembly-opening',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}),data=await r.json();if(!r.ok)throw Error(data.error);if(!controller.signal.aborted){setRows(data.rows);setCanCount(data.canCount===true);setOperationallyLinked(Boolean(data.operationallyLinked));}}
   catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'دریافت مبنا انجام نشد.');}finally{if(!controller.signal.aborted)setLoading(false);}})();return()=>controller.abort();
 },[open,reload]);
 const draftActions=useDraftActions(`assembly:opening-count:${editing?.item_key || "none"}`);
 useEffect(()=>{if(editing&&!draftActions.hasDraft)setRequestId(crypto.randomUUID());},[editing?.item_key]);
 const filtered=rows.filter(r=>(!family||r.family===family)&&(!search||`${r.name} ${r.source_file}`.includes(search)));
 async function save(event:React.FormEvent){event.preventDefault();if(!editing||saving)return;setRequestId(requestId);setSaving(true);setError('');
  try{const r=await fetch('/api/assembly-opening',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'count',id:requestId,itemKey:editing.item_key,expectedVersion:editing.version,quantity:Number(quantity),reason,workDate:todayInTehran()}),signal:AbortSignal.timeout(20000)}),data=await r.json();if(!r.ok)throw Error(data.error);draftActions.commit();setEditing(null);setNotice('شمارش با حفظ مبنا و سابقهٔ اصلاح ثبت شد.');setReload(n=>n+1);}
  catch(e){setError(e instanceof Error?e.message:'ثبت شمارش تأیید نشد؛ با همان اطلاعات دوباره تلاش کنید.');}finally{setSaving(false);}
 }
 return <article className="panel assembly-opening-panel" dir="rtl">
  <div className="panel-head"><div><h3>مبنای موجودی مونتاژ و انبارگردانی</h3><p>ماندهٔ موقت پایان ۲۹ مهر ۱۴۰۵ از فایل‌های مدیر</p></div><button type="button" className="secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'بستن مبنا':'مشاهدهٔ موجودی مبنا'}</button></div>
  {open&&<>
   {operationallyLinked&&<p className="info-note">این دفتر، مرجع پایان ۲۹ مهر است. موجودی جاری و شمارش اصلاحی را در انبار مونتاژ ببینید؛ مصرف‌های جدید این اعداد مرجع را بازنویسی نمی‌کنند.</p>}
   <p className="notice">این دفتر، مبنای موقت و اصلاح‌های شمارش است؛ هنوز به مصرف و خروجی ثبت ماژول متصل نیست. آن را موجودی لحظه‌ای قابل مصرف تلقی نکنید. ثبت‌های عملیاتی قبلی تغییر نمی‌کنند.</p>
   <div className="fields two"><label>خانواده<select value={family} onChange={e=>{setFamily(e.target.value);setLimit(20);}}><option value="">همه</option>{Object.entries(familyNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label>جست‌وجوی قطعه یا ماژول<input value={search} onChange={e=>{setSearch(e.target.value);setLimit(20);}} /></label></div>
   <button type="button" className="secondary" disabled={loading} onClick={()=>setReload(n=>n+1)}>تازه‌سازی مبنا</button>
   {loading&&<p role="status">در حال دریافت موجودی مبنا…</p>}{notice&&<p role="status">{notice}</p>}
   {!loading&&!error&&<><p>{number(filtered.length)} ردیف؛ واحد هر قلم هنگام اتصال به کاتالوگ تعیین می‌شود.</p><div className="table-wrap"><table className="mobile-card-table"><thead><tr><th>قطعه / ماژول</th><th>خانواده</th><th>عدد اصلی فایل</th><th>مبنای موقت</th><th>پس از اصلاح شمارش</th><th>مرجع</th>{canCount&&<th>اقدام</th>}</tr></thead><tbody>{filtered.slice(0,limit).map(row=><tr key={row.item_key}><td data-label="قطعه / ماژول">{row.name}</td><td data-label="خانواده">{familyNames[row.family]}</td><td data-label="عدد اصلی فایل">{number(row.raw_quantity)}{row.raw_quantity<0&&<small> · موقتاً صفر شده</small>}</td><td data-label="مبنای موقت">{number(row.opening_quantity)}</td><td data-label="پس از اصلاح شمارش">{number(row.current_quantity)}{row.version>0&&<small> · اصلاح‌شده</small>}</td><td data-label="مرجع">{row.source_file} · <bdi>{row.source_cell}</bdi></td>{canCount&&<td data-label="اقدام"><button type="button" className="secondary" onClick={()=>{setEditing(row);setError('');}}>ثبت شمارش</button></td>}</tr>)}</tbody></table></div>{filtered.length===0&&<p>ردیفی یافت نشد؛ ممکن است مبنا هنوز بارگذاری نشده باشد.</p>}{filtered.length>limit&&<button type="button" className="secondary" onClick={()=>setLimit(n=>n+20)}>نمایش بیشتر</button>}</>}
  </>}
  {error&&!editing&&<p role="alert">{error}</p>}
  {editing&&<DetailDrawer title={`شمارش: ${editing.name}`} onClose={()=>setEditing(null)} busy={saving}><DraftForm draftId={`assembly:opening-count:${editing.item_key}`} onSubmit={save}><p>این اصلاح فقط در دفتر مبنا ثبت می‌شود و سابقهٔ اولیه باقی می‌ماند.</p><label>تعداد شمارش‌شده<NumericInput type="number" min="0" step="any" required value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={saving}/></label><label>علت اصلاح<textarea required minLength={5} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} disabled={saving}/></label>{error&&<p role="alert">{error}</p>}<button className="primary" disabled={saving}>{saving?'در حال ثبت…':'ثبت شمارش با سابقه'}</button></DraftForm><h3>سابقهٔ اصلاح شمارش</h3>{historyLoading?<p>در حال دریافت سابقه…</p>:history.length?<ol>{history.map(event=><li key={event.id}>{event.work_date} · {event.actor_name} · از {number(event.before_quantity)} به {number(event.after_quantity)} · {event.reason}</li>)}</ol>:<p>هنوز اصلاح شمارشی ثبت نشده است.</p>}</DetailDrawer>}
 </article>;
}
