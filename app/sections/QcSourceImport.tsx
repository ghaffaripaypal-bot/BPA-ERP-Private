"use client";
import {DraftForm,useDraftState,useDraftActions} from "../components/FormDraft";
import {formatLocalNumber} from '../lib/locale-format.mjs';
import {readableError} from "../lib/ui-feedback.mjs";
import {useEffect,useState} from 'react';
import sources from '../data/qc-source-templates.json';
import {qcPartCode} from '../lib/qc-workspace.mjs';
import {definitionRequest} from '../lib/qc-definition-request.mjs';
export function QcSourceImport({scope,onImported}:{scope:string;onImported:()=>Promise<void>}) {
  const [key,setKey]=useDraftState('qc-source-import', "key", ''),[productId,setProductId]=useDraftState('qc-source-import', "productId", ''),[moduleName,setModuleName]=useDraftState('qc-source-import', "moduleName", '');
  const [data,setData]=useState<{catalog:Array<{id:string;code:string;name:string}>;products:Array<{id:string;code:string;name:string}>;modules:Array<{productId:string;moduleName:string}>;templates:Array<{id:string;layoutJson:string}>}|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const refresh=async()=>{const response=await fetch('/api/qc-inspections?workspace=1',{cache:'no-store'});const result=await response.json();if(!response.ok)throw new Error(result.error);setData({...result.lookups,templates:result.templates});};
  useEffect(()=>{void refresh().catch(e=>setError(String(e.message)));},[]);
  const draftActions=useDraftActions('qc-source-import');
  const source=sources.find(row=>row.key===key);
  const part=source && ['injection','incoming','imported'].includes(source.stage);
  const matches=data?.catalog.filter(row=>qcPartCode(row.code)===qcPartCode(source?.entityCode)) || [];
  const independent=Boolean(source&&['injection','imported'].includes(source.stage)&&(!matches.length||Boolean(source.importIssues?.length))&&(!source.importIssues?.length||source.importIssues.every(issue=>issue.includes('کد مشترک'))));
  const existing=data?.templates.find(row=>JSON.parse(row.layoutJson||'{}').sourceKey===key);
  const [linkItem,setLinkItem]=useDraftState('qc-source-import', "linkItem", '');
  return <article className="panel"><h3>ورود قالب از اکسل‌های مرجع</h3><p>فقط تعریف مشخصه‌ها وارد می‌شود؛ نمونه‌های پرشده رکورد عملیاتی نمی‌سازند. قالب جدید پیش‌نویس است و به تأیید رسمی نیاز دارد.</p>
    <DraftForm draftId={'qc-source-import'} onSubmit={async e=>{e.preventDefault();if(!source || (source.importIssues?.length&&!independent) || busy)return;setBusy(true);setError('');try{
      const {response,data:result}=await definitionRequest({action:'import-source-template',sourceKey:key,productId,moduleName,catalogItemId:independent?'':matches.length===1?matches[0].id:''},scope);
      if(!response.ok)throw new Error(result.error || 'ورود قالب انجام نشد.');draftActions.commit();await refresh();await onImported();
    }catch(e){setError(e instanceof Error?e.message:'ورود قالب انجام نشد.');}finally{setBusy(false);}}}>
      <fieldset disabled={busy} className="qc-fieldset"><div className="fields three"><label>فرم مرجع<select required data-searchable-select="true" value={key} onChange={e=>{setKey(e.currentTarget.value);setProductId('');setModuleName('');}}><option value="">انتخاب از اکسل</option>{sources.map(row=><option key={row.key} value={row.key}>{row.source.form} · {row.entityCode} · {row.label} · {row.source.sheet}</option>)}</select></label>
      {source && !part && <label>محصول متناظر در سیستم<select required data-searchable-select="true" value={productId} onChange={e=>{setProductId(e.currentTarget.value);setModuleName('');}}><option value="">تطبیق دقیق محصول</option>{data?.products.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>)}</select></label>}
      {source?.stage==='in_process' && <label>ماژول متناظر در سیستم<select required value={moduleName} onChange={e=>setModuleName(e.currentTarget.value)}><option value="">تطبیق عنوان فعالیت، نه فقط شماره</option>{data?.modules.filter(row=>row.productId===productId).map(row=><option key={row.moduleName}>{row.moduleName}</option>)}</select></label>}
      </div>{source && <>{source.importIssues?.length>0&&<p role="alert" className="form-error">{source.importIssues.join("؛ ")}</p>}<p>کد مرجع: {source.entityCode || 'بی‌کد'} · عنوان ماژول مرجع: {source.moduleLabel || '—'}</p>{part && <p>{independent?'قالب مستقل QC بر اساس شناسهٔ همین مرجع ساخته می‌شود؛ کد تکراری به کالا نسبت داده نمی‌شود.':matches.length===1?`قلم متناظر: ${matches[0].code} - ${matches[0].name}`:'کد دقیق این قلم در کاتالوگ فعال پیدا نشد یا یکتا نیست؛ ورود قالب بسته است.'}</p>}<details><summary>مشخصه‌های استخراج‌شده ({formatLocalNumber(source.parameters.length)})</summary>{source.parameters.map((row,i)=><p key={i}>{row.criterion}: {row.specification} — {row.sourceCell}</p>)}</details></>}
      <button className="primary" disabled={!source || Boolean(source.importIssues?.length&&!independent) || !data || (part&&!independent&&matches.length!==1) || busy || Boolean(existing)}>ساخت پیش‌نویس از مرجع</button></fieldset>
    </DraftForm>{error && <p className="form-error" role="alert">{readableError(error)}</p>}
    {existing&&<div className="fields two"><label>اتصال بعدی مرجع به کالای انبار<select value={linkItem} onChange={e=>setLinkItem(e.currentTarget.value)}><option value="">انتخاب کالای دقیق</option>{data?.catalog.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>)}</select></label><button type="button" className="secondary" disabled={!linkItem||busy} onClick={async()=>{setBusy(true);setError('');try{const {response,data:result}=await definitionRequest({action:'link-source-catalog',templateId:existing.id,catalogItemId:linkItem},scope);if(!response.ok)throw Error(result.error||'اتصال انجام نشد.');draftActions.commit();await onImported();}catch(e){setError(e instanceof Error?e.message:'اتصال انجام نشد.');}finally{setBusy(false);}}}>ثبت اتصال با سابقهٔ ممیزی</button></div>}
  </article>;
}
