'use client';

import {Fragment,useEffect,useMemo,useState,type FormEvent} from 'react';
import {DraftForm,useDraftActions,useDraftState} from './FormDraft';

type Mold={code:string;name:string};
type Part={code:string;name:string;molds:Mold[]};
type Material={id:string;code:string;name:string;unit:string};
type Standard={partCode:string;materialId:string;materialName?:string;moldCode:string;gramsPerPiece:number;effectiveDate:string;revision:number;note?:string};
type Observation={partCode:string;moldCode:string|null;materialId:string|null;gramsPerPiece:number|null;workDate:string;varied:boolean;conflictingReadings?:Array<{moldCode:string;gramsPerPiece:number}>;moldObservations?:Observation[]};
type WorkbookWeight={partCode:string;moldCode:string;sourceRow:number;gramsPerPiece:number};
type Options={parts:Part[];materials:Material[];standards:Standard[];observations?:Observation[];workbookReferences?:WorkbookWeight[]};
type WeightInput={mode:'manual';action:'preview'|'apply';operationId:string;partCode:string;moldCode:string;materialId:string;materialName:string;gramsPerPiece:number;effectiveDate:string;reason:string;note:string;previewHash?:string;acknowledgeNotes?:boolean};
type Preview={previewHash:string;rows:Array<{partCode:string;partName:string;materialName:string;moldCode:string;gramsPerPiece:number;revision:number}>;warnings:Array<{message:string}>};

const endpoint='/api/injection-weight-standards';
const draftId='injection-weight-manual';
const weightSources={standard:'مرجع ثبت‌شده',production:'آخرین ثبت تولید',workbook:'فایل وزن قطعات'};
const latin=(value:string)=>value.replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replaceAll('٫','.');
function today(){
 const fields=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 return fields.year+'/'+fields.month+'/'+fields.day;
}
function weightEvidence(moldCode:string|undefined,standard:Standard|undefined,observation:Observation|undefined,workbookWeights:WorkbookWeight[]){
 const reference=standard?.moldCode===moldCode?standard:undefined;
 const actual=observation?.moldObservations?.find(row=>row.moldCode===moldCode)||
  (observation?.moldCode===moldCode?observation:undefined);
 const productionWeights=actual?.gramsPerPiece==null
  ?actual?.conflictingReadings?.filter(row=>row.moldCode===moldCode).map(row=>row.gramsPerPiece)||[]
  :[actual.gramsPerPiece];
 const workbook=workbookWeights.find(row=>row.moldCode===moldCode);
 const disagreement=new Set([reference?.gramsPerPiece,...productionWeights,workbook?.gramsPerPiece].filter(value=>value!==undefined)).size>1;
 const current=reference?{grams:reference.gramsPerPiece,source:weightSources.standard}
  :actual?.gramsPerPiece!=null?{grams:actual.gramsPerPiece,source:weightSources.production}
  :!actual&&workbook?{grams:workbook.gramsPerPiece,source:weightSources.workbook}:undefined;
 return {reference,actual,productionWeights,workbook,current,disagreement};
}

export function InjectionWeightEntry(){
 const [options,setOptions]=useState<Options|null>(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const draft=useDraftActions(draftId);
 const [partCode,setPartCode]=useDraftState(draftId,'partCode','');
 const [moldCode,setMoldCode]=useDraftState(draftId,'moldCode','');
 const [materialId,setMaterialId]=useDraftState(draftId,'materialId','');
 const [weight,setWeight]=useDraftState(draftId,'weight','');
 const [date,setDate]=useDraftState(draftId,'date',today);
 const [reason,setReason]=useDraftState(draftId,'reason','');
 const [note,setNote]=useDraftState(draftId,'note','');
 const [operationId,setOperationId]=useDraftState(draftId,'operationId','');
 const [ack,setAck]=useState(false),[preview,setPreview]=useState<{response:Preview;input:WeightInput}|null>(null);
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
 const selected=options?.parts.find(part=>part.code===partCode);
 const standards=useMemo(()=>new Map(options?.standards.map(row=>[row.partCode,row])),[options]);
 const observations=useMemo(()=>new Map(options?.observations?.map(row=>[row.partCode,row])),[options]);
 const workbookByPart=useMemo(()=>{
  const rows=new Map<string,WorkbookWeight[]>();
  for(const row of options?.workbookReferences||[]){
   const list=rows.get(row.partCode);
   if(list)list.push(row);else rows.set(row.partCode,[row]);
  }
  return rows;
 },[options]);
 const materials=useMemo(()=>new Map(options?.materials.map(row=>[row.id,row])),[options]);

 const invalidate=()=>{
  setPreview(null);setAck(false);setOperationId('');setMessage('');setError('');
 };
 async function load(signal?:AbortSignal){
  const response=await fetch(endpoint,{cache:'no-store',signal});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'دریافت مرجع وزن انجام نشد.');
  setOptions(data as Options);
 }
 useEffect(()=>{
  const controller=new AbortController();
  void load(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'دریافت اطلاعات انجام نشد.');});
  return()=>controller.abort();
 },[]);

 function fillMold(code:string,evidence:ReturnType<typeof weightEvidence>){
  setMoldCode(code);
  setMaterialId(evidence.reference?.materialId||evidence.actual?.materialId||'');
  setWeight(String(evidence.current?.grams??''));
  setNote(evidence.reference?.note||'');
 }
 function startEdit(part:Part,code:string,evidence:ReturnType<typeof weightEvidence>){
  invalidate();
  setPartCode(part.code);
  fillMold(code,evidence);
  setDate(today());
  setReason('');
  if(evidence.disagreement)setExpanded(previous=>new Set(previous).add(part.code));
 }
 async function finishSave(replayed:boolean){
  draft.commit();
  setPreview(null);setAck(false);
  setMessage(replayed?'این اطلاعات قبلاً ثبت شده است.':'مرجع وزن ثبت شد.');
  try{await load();}catch{setError('ثبت انجام شده است. برای دریافت جدول تازه، صفحه را بازخوانی کنید.');}
 }
 async function inspect(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setPreview(null);setAck(false);setMessage('');setError('');
  const material=materials.get(materialId),numberText=latin(weight).trim(),gramsPerPiece=Number(numberText);
  if(!selected||!selected.molds.some(mold=>mold.code===moldCode)||!material||!/^\d+(?:\.\d+)?$/.test(numberText)||!Number.isFinite(gramsPerPiece)||gramsPerPiece<=0){
   setError('قطعه، قالب و ماده معتبر و وزن بیشتر از صفر را وارد کنید.');return;
  }
  const id=operationId||'IWM-'+crypto.randomUUID();
  if(!operationId)setOperationId(id);
  const input:WeightInput={mode:'manual',action:'preview',operationId:id,partCode,moldCode,materialId,materialName:material.name,gramsPerPiece,effectiveDate:latin(date).trim(),reason:reason.trim(),note:note.trim()};
  setBusy(true);
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'بررسی اطلاعات انجام نشد.');
   if(data.replayed){await finishSave(true);return;}
   if(!data.previewHash||!Array.isArray(data.rows)||!Array.isArray(data.warnings))throw Error('پاسخ بررسی کامل نیست.');
   setPreview({response:data as Preview,input});
  }catch(e){setError(e instanceof Error?e.message:'بررسی اطلاعات انجام نشد.');}
  finally{setBusy(false);}
 }
 async function save(){
  if(!preview)return;
  setBusy(true);setError('');
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...preview.input,action:'apply',previewHash:preview.response.previewHash,acknowledgeNotes:ack})});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'ثبت مرجع وزن انجام نشد.');
   await finishSave(data.replayed===true);
  }catch(e){setError(e instanceof Error?e.message:'ثبت مرجع وزن انجام نشد.');}
  finally{setBusy(false);}
 }

 if(!options)return <div className="panel">{error?<p role="alert">{error}</p>:<p role="status">در حال دریافت قطعات و مواد…</p>}</div>;
 return <section className="panel" aria-label="مرجع وزن قطعات تزریقی">
  <div className="panel-head">
   <div><h3>وزن و مادهٔ قطعات تزریقی</h3><p className="muted">برای اصلاح نام قطعه از کاتالوگ کالا استفاده کنید. هر ثبت مرجع وزن یک نسخهٔ تازه می‌سازد.</p></div>
  </div>
  <DraftForm draftId={draftId} onSubmit={inspect} className="warehouse-form">
   <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
    <div className="responsive-table">
     <table aria-label="وزن قطعات تزریقی" style={{minWidth:'44rem'}}>
      <thead><tr><th scope="col">قطعه</th><th scope="col">قالب</th><th scope="col">مادهٔ اصلی</th><th scope="col">وزن فعلی (گرم)</th><th scope="col">عملیات</th></tr></thead>
      <tbody>
       {options.parts.map((part,index)=>{
        const current=standards.get(part.code);
        const observation=observations.get(part.code);
        const workbookWeights=workbookByPart.get(part.code)||[];
        const onlyWorkbook=workbookWeights.length===1?workbookWeights[0]:undefined;
        const sourcedMold=current?.moldCode||observation?.moldCode||onlyWorkbook?.moldCode;
        const knownMold=sourcedMold?part.molds.find(mold=>mold.code===sourcedMold):part.molds.length===1?part.molds[0]:undefined;
        const editing=part.code===selected?.code;
        const rowMoldCode=editing?moldCode:current?.moldCode||knownMold?.code||'';
        const evidence=weightEvidence(rowMoldCode,current,observation,workbookWeights);
        const {reference,actual,productionWeights,workbook,disagreement}=evidence;
        const material=materials.get(reference?.materialId||actual?.materialId||'');
        const detailsId='injection-weight-detail-'+index;
        const showDifference=disagreement&&expanded.has(part.code);
        return <Fragment key={part.code}>
         <tr>
          <th scope="row">{part.name}<small className="table-subline"><bdi>{part.code}</bdi></small></th>
          <td>{editing?<select aria-label="قالب" value={moldCode} required onChange={e=>{
           const code=e.target.value;
           invalidate();
           fillMold(code,weightEvidence(code,current,observation,workbookWeights));
          }}>
           <option value=""></option>
           {moldCode&&!part.molds.some(mold=>mold.code===moldCode)&&<option value={moldCode} disabled>{moldCode} · غیرفعال</option>}
           {part.molds.map(mold=><option key={mold.code} value={mold.code}>{mold.name} · {mold.code}</option>)}
          </select>:knownMold?<>{knownMold.name}<small className="table-subline"><bdi>{knownMold.code}</bdi></small></>:current?<bdi>{current.moldCode}</bdi>:null}</td>
          <td>{editing?<select aria-label="ماده اصلی" value={materialId} required onChange={e=>{invalidate();setMaterialId(e.target.value);}}>
           <option value=""></option>
           {materialId&&!materials.has(materialId)&&<option value={materialId} disabled>{current?.materialName||'مادهٔ ثبت‌شده'} · غیرفعال</option>}
           {options.materials.map(item=><option key={item.id} value={item.id}>{item.name} · {item.code} · {item.unit}</option>)}
          </select>:material?<>{material.name}<small className="table-subline"><bdi>{material.code}</bdi></small></>:reference?.materialName||null}</td>
          <td>{editing
           ?<input aria-label="وزن یک قطعه (گرم)" inputMode="decimal" dir="ltr" style={{width:'8ch'}} value={weight} required onChange={e=>{invalidate();setWeight(e.target.value);}} />
           :evidence.current&&<><bdi>{evidence.current.grams}</bdi><small className="table-subline">{evidence.current.source}</small></>}
           {!editing&&!evidence.current&&actual?.gramsPerPiece===null&&<small className="table-subline">وزن تولید نامشخص</small>}
           {disagreement&&<button type="button" className="secondary" aria-expanded={showDifference} aria-controls={detailsId} onClick={()=>setExpanded(previous=>{
            const next=new Set(previous);
            if(next.has(part.code))next.delete(part.code);else next.add(part.code);
            return next;
           })}>اختلاف وزن</button>}
          </td>
          <td>{editing
           ?<button type="button" className="secondary" onClick={()=>{draft.clear();invalidate();}}>لغو ویرایش</button>
           :part.molds.length
            ?<button type="button" className="secondary" disabled={Boolean(selected)||draft.hydrating} onClick={()=>startEdit(part,rowMoldCode,evidence)}>{current?'ویرایش':'تکمیل'}</button>
            :<small className="muted">قالب معتبر لازم است</small>}</td>
         </tr>
         {disagreement&&<tr hidden={!showDifference}><td colSpan={5} id={detailsId}>
          <div className="fields three">
           <div><strong>{weightSources.standard}</strong><small className="table-subline">{reference?<><bdi>{reference.gramsPerPiece}</bdi> گرم · <bdi>{reference.effectiveDate}</bdi> · نسخهٔ {reference.revision}</>:'ثبت نشده'}</small>{reference?.note&&<small className="table-subline">{reference.note}</small>}</div>
           <div><strong>{weightSources.production}</strong><small className="table-subline">{productionWeights.length?<><bdi>{productionWeights.join(' / ')}</bdi> گرم · <bdi>{actual?.workDate}</bdi></>:'ثبت نشده'}</small>{productionWeights.length>1&&<small className="table-subline">ثبت‌های هم‌زمان با وزن متفاوت</small>}</div>
           <div><strong>{weightSources.workbook}</strong><small className="table-subline">{workbook?<><bdi>{workbook.gramsPerPiece}</bdi> گرم · ردیف {workbook.sourceRow}</>:'در فایل موجود نیست'}</small></div>
          </div>
         </td></tr>}
         {editing&&<tr><td colSpan={5}>
          <div className="fields three">
           <label>تاریخ مؤثر<input aria-label="تاریخ مؤثر" dir="ltr" value={date} required onChange={e=>{invalidate();setDate(e.target.value);}} /></label>
           <label>دلیل ثبت یا تغییر<input aria-label="دلیل ثبت یا تغییر" value={reason} minLength={5} maxLength={500} required onChange={e=>{invalidate();setReason(e.target.value);}} /></label>
           <label>توضیحات (اختیاری)<input value={note} maxLength={500} onChange={e=>{invalidate();setNote(e.target.value);}} /></label>
          </div>
          <div className="form-actions"><button type="submit" className="secondary">{busy?'در حال بررسی…':'بررسی اطلاعات'}</button></div>
          {preview&&<div className="panel" aria-label="پیش‌نمایش مرجع وزن">
           <h4>پیش‌نمایش مرجع وزن</h4>
           {preview.response.rows.map(row=><p key={row.partCode}><strong>{row.partName} · {row.partCode}</strong> — {row.gramsPerPiece} گرم، {row.materialName}، قالب {row.moldCode}، نسخه {row.revision}</p>)}
           {preview.response.warnings.length>0&&<label><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)} /> توضیحات را خواندم و تأیید می‌کنم.</label>}
           <div className="form-actions"><button type="button" className="primary" disabled={preview.response.warnings.length>0&&!ack} onClick={()=>void save()}>ثبت مرجع وزن</button></div>
          </div>}
         </td></tr>}
        </Fragment>;
       })}
       {!options.parts.length&&<tr><td colSpan={5}>قطعهٔ تزریقی قابل ثبت یافت نشد.</td></tr>}
      </tbody>
     </table>
    </div>
   </fieldset>
  </DraftForm>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 </section>;
}
