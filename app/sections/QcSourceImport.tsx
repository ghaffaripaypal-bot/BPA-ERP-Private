"use client";
import {useEffect,useState} from 'react';
import sources from '../data/qc-source-templates.json';
import {definitionRequest} from '../lib/qc-definition-request.mjs';
export function QcSourceImport({scope,onImported}:{scope:string;onImported:()=>Promise<void>}) {
  const [key,setKey]=useState(''),[productId,setProductId]=useState(''),[moduleName,setModuleName]=useState('');
  const [data,setData]=useState<{catalog:Array<{id:string;code:string;name:string}>;products:Array<{id:string;code:string;name:string}>;modules:Array<{productId:string;moduleName:string}>}|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{let current=true;fetch('/api/qc-inspections?workspace=1',{cache:'no-store'}).then(async response=>{const result=await response.json();if(!response.ok)throw new Error(result.error);if(current)setData(result.lookups);}).catch(e=>{if(current)setError(String(e.message));});return()=>{current=false;};},[]);
  const source=sources.find(row=>row.key===key);
  const part=source && ['injection','incoming','imported'].includes(source.stage);
  const matches=data?.catalog.filter(row=>row.code===source?.entityCode) || [];
  return <article className="panel"><h3>ورود قالب از اکسل‌های مرجع</h3><p>فقط تعریف مشخصه‌ها وارد می‌شود؛ نمونه‌های پرشده رکورد عملیاتی نمی‌سازند. قالب جدید پیش‌نویس است و به تأیید رسمی نیاز دارد.</p>
    <form onSubmit={async e=>{e.preventDefault();if(!source || source.importIssues?.length || busy)return;setBusy(true);setError('');try{
      const {response,data:result}=await definitionRequest({action:'import-source-template',sourceKey:key,productId,moduleName,catalogItemId:matches.length===1?matches[0].id:''},scope);
      if(!response.ok)throw new Error(result.error || 'ورود قالب انجام نشد.');setKey('');await onImported();
    }catch(e){setError(e instanceof Error?e.message:'ورود قالب انجام نشد.');}finally{setBusy(false);}}}>
      <fieldset disabled={busy} className="qc-fieldset"><div className="fields three"><label>فرم مرجع<select required data-searchable-select="true" value={key} onChange={e=>{setKey(e.currentTarget.value);setProductId('');setModuleName('');}}><option value="">انتخاب از اکسل</option>{sources.map(row=><option key={row.key} value={row.key}>{row.source.form} · {row.entityCode} · {row.label} · {row.source.sheet}</option>)}</select></label>
      {source && !part && <label>محصول متناظر در سیستم<select required data-searchable-select="true" value={productId} onChange={e=>{setProductId(e.currentTarget.value);setModuleName('');}}><option value="">تطبیق دقیق محصول</option>{data?.products.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>)}</select></label>}
      {source?.stage==='in_process' && <label>ماژول متناظر در سیستم<select required value={moduleName} onChange={e=>setModuleName(e.currentTarget.value)}><option value="">تطبیق عنوان فعالیت، نه فقط شماره</option>{data?.modules.filter(row=>row.productId===productId).map(row=><option key={row.moduleName}>{row.moduleName}</option>)}</select></label>}
      </div>{source && <>{source.importIssues?.length>0&&<p role="alert" className="form-error">{source.importIssues.join("؛ ")}</p>}<p>کد مرجع: {source.entityCode} · عنوان ماژول مرجع: {source.moduleLabel || '—'}</p>{part && <p>{matches.length===1?`قلم متناظر: ${matches[0].code} - ${matches[0].name}`:'کد دقیق این قلم در کاتالوگ فعال پیدا نشد یا یکتا نیست؛ ورود قالب بسته است.'}</p>}<details><summary>مشخصه‌های استخراج‌شده ({source.parameters.length})</summary>{source.parameters.map((row,i)=><p key={i}>{row.criterion}: {row.specification} — {row.sourceCell}</p>)}</details></>}
      <button className="primary" disabled={!source || Boolean(source.importIssues?.length) || !data || (part && matches.length!==1) || busy}>ساخت پیش‌نویس از مرجع</button></fieldset>
    </form>{error && <p className="form-error" role="alert">{error}</p>}
  </article>;
}
