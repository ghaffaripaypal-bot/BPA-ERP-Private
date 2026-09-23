"use client";
import {useCallback,useEffect,useState,type ComponentType,type FormEvent} from 'react';
import {Time24Picker} from '../components/Time24Picker';
import {qcOperators,qcResultStatus,qcSections,resolveQcTemplate,validateQcResults,validateQcScrap} from '../lib/qc-workspace.mjs';
import sources from '../data/qc-source-templates.json';
import {qcCount,resizeQcTotal,qcReferences,qcPartChoices,qcUnmatchedPartSources} from '../lib/qc-entry.mjs';
import {validateQcVisits} from '../lib/qc-visits.mjs';

type Product={id:string;code:string;name:string;family:string};
type Stock={id:string;catalogItemId:string;code:string;name:string;lotNumber:string;warehouseCode:string};
type Module={productId:string;productName:string;productFamily:string;moduleName:string;workKind?:string};
type Part={productId:string;moduleName:string;catalogItemId:string;name:string;code:string};
type Person={id:string;fullName:string;personnelNo:string;jobTitle:string};
type Criterion={id:string;criterion:string;specification:string;resultType:string;minValue:number|null;maxValue:number|null;isRequired:number;unit:string};
type Template={id:string;name:string;stage:string;catalogItemId:string;productId:string;productFamily:string;modulePattern:string;sourceType:string;isActive:number;ready:number;governanceStatus:string;layoutJson:string;items:Criterion[]};
type Result={templateItemId:string;visitNo:number;resultValue:string;status:string;notes:string;criterion?:string};
type Visit={inspectionDate:string;inspectionTime:string;sampleSize:number};
type Inspection={id:string;templateId:string;inspectionNo:string;stage:string;productName:string;moduleName:string;lotNumber:string;batchCounter:string;receivedQty:number;sampleSize:number;acceptedQty:number;rejectedQty:number;repairQty:number;repairCorrectedQty:number;scrapDetails:string;sourceMold:string;results:Result[];visits:Visit[]};
type Data={templates:Template[];personnel:Person[];inspections:Inspection[];moduleSources:Array<{id:string;productId:string;moduleName:string;operatorName:string;workDate:string;totalCount:number}>;permissions:{canInspect:boolean};lookups:{catalog:Array<{id:string;code:string;name:string}>;stock:Stock[];products:Product[];modules:Module[];parts:Part[];definitions:Array<{id:string;category:string;code:string;name:string}>}};
const today=()=>new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>['year','month','day'].includes(p.type)).reduce((o,p)=>({...o,[p.type]:p.value}),{} as Record<string,string>);
const date=()=>{const d=today();return `${d.year}/${d.month}/${d.day}`;};
const firstVisit=()=>({inspectionDate:date(),inspectionTime:'',sampleSize:0});
const n=(value:number)=>value.toLocaleString('fa-IR');

export function QcWorkspace({section,DatePicker,onChanged}:{section:string;DatePicker:ComponentType<{label:string;value:string;onChange:(v:string)=>void}>;onChanged:()=>Promise<void>}) {
  const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState('');
  const [identity,setIdentity]=useState(''),[operator,setOperator]=useState(''),[allPersonnel,setAllPersonnel]=useState(false);
  const [source,setSource]=useState(''),[visits,setVisits]=useState<Visit[]>([firstVisit()]);
  const [selectedProduct,setSelectedProduct]=useState(''),[workKind,setWorkKind]=useState('module'),[stockId,setStockId]=useState(''),[sampleTotal,setSampleTotal]=useState(''),[healthy,setHealthy]=useState('');
  const [productionDate,setProductionDate]=useState(date());
  const [results,setResults]=useState<Record<string,Result>>({}),[total,setTotal]=useState(''),[rejected,setRejected]=useState('0');
  const [scrap,setScrap]=useState<Array<{label:string;catalogItemId:string;quantity:number}>>([]);
  const [saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const load=useCallback(async()=>{setLoading(true);setLoadError('');try{
    const response=await fetch('/api/qc-inspections?workspace=1',{cache:'no-store'});const next=await response.json();
    if(!response.ok)throw new Error(next.error || 'دریافت اطلاعات QC انجام نشد.');setData(next);
  }catch(e){setLoadError(e instanceof Error?e.message:'دریافت اطلاعات انجام نشد.');}finally{setLoading(false);}},[]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{setIdentity('');setSelectedProduct('');setWorkKind('module');},[section]);
  const partsStage=['incoming','imported','injection'].includes(section);
  const selectedStock=data?.lookups.stock.find(row=>row.id===stockId);
  const selectedModule=data?.lookups.modules.find(row=>`${row.productId}|${row.moduleName}`===identity);
  const product=data?.lookups.products.find(row=>row.id===(section==='in_process'?selectedModule?.productId:identity));
  const catalog=data?.lookups.catalog || data?.lookups.stock.map(r=>({id:r.catalogItemId,code:r.code,name:r.name})) || [];
  const part=catalog.find(r=>r.id===identity);
  const entity=partsStage?{stage:section,catalogItemId:part?.id}:{stage:section,productId:product?.id,productFamily:product?.family,moduleName:selectedModule?.moduleName};
  const resolved=resolveQcTemplate(data?.templates || [],entity);
  const template=resolved.template as Template|null;
  const layout=JSON.parse(template?.layoutJson || '{}') as {scrapFields?:Array<{label:string}>};
  const relatedParts=data?.lookups.parts.filter(p=>p.productId===product?.id && (selectedModule?.moduleName.startsWith('QC ·') || p.moduleName===selectedModule?.moduleName)) || [];
  const operators=qcOperators(data?.personnel || [],section,allPersonnel) as Person[];
  const availableParts=qcPartChoices(catalog,data?.templates || [],sources,section) as Array<{id:string;code:string;name:string}>;
  const unmatchedParts=qcUnmatchedPartSources(catalog,sources,section) as Array<{key:string;entityCode:string;label:string}>;
  const availableStock=(data?.lookups.stock || []).filter(r=>r.catalogItemId===identity && (section!=='injection'||r.warehouseCode==='WH-CLEAN'));
  const references=qcReferences(sources,section,part,product,selectedModule?.moduleName);
  const reference=(references.length===1?references[0]:null) as typeof sources[number]|null;
  const sampleSum=visits.reduce((sum,r)=>sum+Number(r.sampleSize||0),0);
  const changeTotal=(value:string)=>{setSampleTotal(value);setVisits(resizeQcTotal(visits,value));};
  const changeVisit=(index:number,value:string)=>{const count=qcCount(value);if(value!==''&&count==null)return;const rows=visits.map((r,i)=>i===index?{...r,sampleSize:count||0}:r);setVisits(rows);setSampleTotal(String(rows.reduce((s,r)=>s+r.sampleSize,0)));};
  const sourceRecord=data?.moduleSources.find(row=>row.id===source);
  const productActivities=(data?.lookups.modules || []).filter(row=>row.productId===selectedProduct);
  useEffect(()=>{setResults({});setVisits([firstVisit()]);setSource('');setOperator('');setAllPersonnel(false);setTotal('');setRejected('0');setHealthy('');setSampleTotal('');setStockId('');setError('');setMessage('');},[identity,section]);
  useEffect(()=>{const parsed=JSON.parse(template?.layoutJson || '{}');setScrap((parsed.scrapFields || []).map((f:{label:string})=>({label:f.label,catalogItemId:'',quantity:0})));setProductionDate(date());},[identity,template?.id,template?.layoutJson]);
  const updateResult=(visitNo:number,item:Criterion,patch:Partial<Result>)=>setResults(previous=>{
    const key=`${visitNo}:${item.id}`,row=previous[key] || {visitNo,templateItemId:item.id,resultValue:'',status:'',notes:''};return {...previous,[key]:{...row,...patch}};
  });
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(!template || !identity || saving)return;setError('');setMessage('');
    const form=new FormData(event.currentTarget);
    const payload={...Object.fromEntries(form),action:'inspect-entity',stage:section,inventoryItemId:selectedStock?.id || '',catalogItemId:part?.id || '',sampleSize:qcCount(sampleTotal),acceptedQty:qcCount(healthy),productId:product?.id || '',moduleName:selectedModule?.moduleName || '',
      sourceModuleRecordId:source,sourceOperatorPersonnelId:operator,receivedQty:sourceRecord?.totalCount ?? Number(total),rejectedQty:Number(rejected),visits,results:Object.values(results),scrapDetails:scrap};
    try{
      if(section!=='imported'&&!operator)throw new Error('اپراتور را انتخاب کنید.');
      if(qcCount(sampleTotal)!==sampleSum || sampleSum<1)throw new Error('تعداد کل نمونه باید با جمع نمونه نوبت‌ها برابر باشد.');
      if(qcCount(healthy)==null || (qcCount(healthy) ?? -1)+Number(rejected)!==sampleSum)throw new Error('جمع تعداد سالم و مردود باید برابر کل نمونه باشد.');
      validateQcVisits(visits,Number(payload.receivedQty),Number(rejected));
      const checked=validateQcResults(template.items,payload.results,visits.length);
      if(checked.some(row=>row.status==='fail') && Number(rejected)<=0)throw new Error('برای نتیجه مردود، تعداد نمونه مردود را وارد کنید.');
      if(section==='in_process')validateQcScrap(layout.scrapFields || [],scrap,relatedParts);
      setSaving(true);
      const response=await fetch('/api/qc-inspections',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const next=await response.json();if(!response.ok)throw new Error(next.error || 'ثبت بازرسی انجام نشد.');
      setData(current=>current?{...current,inspections:next.inspections,templates:next.templates}:current);
      setResults({});setVisits([firstVisit()]);setSampleTotal('');setHealthy('');setRejected('0');setMessage('بازرسی و نتایج هر نوبت ذخیره شد.');
      try{await onChanged();}catch{setMessage('بازرسی ذخیره شد؛ تازه‌سازی اطلاعات سایر بخش‌ها انجام نشد. دوباره ثبت نکنید و صفحه را تازه‌سازی کنید.');}
    }catch(e){setError(e instanceof Error?e.message:'ثبت انجام نشد.');}finally{setSaving(false);}
  };
  return <section className="qc-inspection-page qc-entity-workspace">
    <div className="welcome-row compact"><div><p className="eyebrow">کنترل کیفیت</p><h1>{qcSections.find(([key])=>key===section)?.[1]}</h1><p className="muted">انتخاب از داده مرجع؛ نتایج مستقل برای هر نوبت بازرسی.</p></div></div>
    {loading && <p role="status">در حال دریافت اقلام، پرسنل و پارامترهای QC…</p>}
    {loadError && <p role="alert" className="form-error">{loadError}<button type="button" onClick={()=>void load()}>تلاش مجدد</button></p>}
    {data && !loading && !loadError && <>
      {!data.permissions.canInspect && <p>دسترسی شما به سوابق این بخش محدود است؛ ثبت نتیجه نیازمند مجوز QC است.</p>}
      {section==='in_process' && selectedProduct && <article className="panel qc-product-activities" dir="rtl">
        <h2>فرم کنترل محصول · {data.lookups.products.find(row=>row.id===selectedProduct)?.name}</h2>
        <p className="form-hint">همهٔ ماژول‌ها و عملیات مستقل این محصول در همین صفحه‌اند. هر بازرسی پس از ثبت در سوابق پایین صفحه می‌ماند.</p>
        <div className="qc-activity-grid">{productActivities.map(row=>{
          const match=resolveQcTemplate(data.templates,{stage:'in_process',productId:row.productId,productFamily:row.productFamily,moduleName:row.moduleName});
          const recorded=data.inspections.filter(item=>item.stage==='in_process'&&item.productName===row.productName&&item.moduleName===row.moduleName).length;
          return <button key={`${row.productId}|${row.moduleName}`} type="button" className={`secondary qc-activity-card${identity===`${row.productId}|${row.moduleName}`?' selected':''}`} onClick={()=>{setWorkKind(row.workKind||'module');setIdentity(`${row.productId}|${row.moduleName}`);}}>
            <b>{row.moduleName}</b><small>{row.workKind==='operation'?'عملیات مستقل':'ماژول'} · {match.template?'قالب رسمی':'در انتظار تأیید قالب'} · {n(recorded)} ثبت</small>
          </button>;
        })}</div>
      </article>}
      {data.permissions.canInspect && <form key={`${section}:${identity}`} className="panel warehouse-form" onSubmit={submit}>
        <fieldset disabled={saving} className="qc-fieldset"><div className="fields three">
          {section==='in_process'&&<><label>محصول<select value={selectedProduct} onChange={e=>{setSelectedProduct(e.target.value);setIdentity('');}}><option value="">انتخاب محصول</option>{data.lookups.products.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></label><label>نوع فعالیت<select value={workKind} onChange={e=>{setWorkKind(e.target.value);setIdentity('');}}><option value="module">ماژول‌ها</option><option value="operation">عملیات تولید و کنترل</option></select></label></>}
          <label>{partsStage?'قطعه':section==='in_process'?(workKind==='module'?'ماژول':'عملیات تولید'):'محصول'}<select required data-searchable-select="true" value={identity} onChange={e=>setIdentity(e.currentTarget.value)}><option value="">انتخاب کنید</option>
            {partsStage?availableParts.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>):section==='in_process'?data.lookups.modules.filter(r=>r.productId===selectedProduct&&(r.workKind||'module')===workKind).map(row=><option key={`${row.productId}|${row.moduleName}`} value={`${row.productId}|${row.moduleName}`}>{row.moduleName}</option>):data.lookups.products.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>)}
          </select></label>
          {section==='incoming'&&<label>بچ موجودی / Lot<select value={stockId} onChange={e=>setStockId(e.target.value)}><option value="">بازرسی قبل از ثبت موجودی</option>{availableStock.map(r=><option key={r.id} value={r.id}>{r.warehouseCode} · Lot {r.lotNumber || 'ثبت نشده'}</option>)}</select></label>}
          {section==='incoming'&&!stockId&&<label>Lot قطعه<input name="lotNumber"/></label>}
          {section!=='imported'&&<><label>اپراتور<select required value={operator} onChange={e=>setOperator(e.currentTarget.value)}><option value="">انتخاب پرسنل</option>{operators.map(p=><option key={p.id} value={p.id}>{p.fullName} · {p.personnelNo}</option>)}</select></label>
          <label className="qc-finalize-check"><input type="checkbox" checked={allPersonnel} onChange={e=>{setAllPersonnel(e.currentTarget.checked);setOperator('');}}/>انتخاب از همه پرسنل</label></>}
          {section==='injection' && ['machine','mold','material'].map((category,index)=><label key={category}>{['دستگاه تزریق','قالب','جنس / نوع مواد اولیه'][index]}<select required data-searchable-select="true" name={['sourceMachine','sourceMold','sourceMaterial'][index]} defaultValue=""><option value="">انتخاب کنید</option>{data.lookups.definitions.filter(d=>d.category===category).map(d=><option key={d.id} value={d.code}>{d.code} - {d.name}</option>)}</select></label>)}
          {section==='in_process' && <label>اتصال به سابقه واقعی تولید این ماژول<select value={source} onChange={e=>{const id=e.currentTarget.value;setSource(id);const row=data.moduleSources.find(r=>r.id===id);if(row)setTotal(String(row.totalCount));}}><option value="">بازرسی مستقل؛ بدون ارتباط به سابقه تولید</option>{data.moduleSources.filter(r=>r.productId===product?.id && r.moduleName===selectedModule?.moduleName).map(r=><option key={r.id} value={r.id}>{r.workDate} · {r.operatorName} · {r.id}</option>)}</select><small>با انتخاب سابقه، تاریخ و تعداد از تولید خوانده می‌شود. Lot ساختگی ایجاد نمی‌شود.</small></label>}
          {sourceRecord?<label>تاریخ تولید<input readOnly value={sourceRecord.workDate}/></label>:<DatePicker label="تاریخ تولید / ورود" value={productionDate} onChange={setProductionDate}/>}
          <input type="hidden" name="productionDate" value={sourceRecord?.workDate || productionDate}/>
          <label>{partsStage && section!=='injection'?'تعداد کل ورودی':'تعداد کل تولید'}<input type="number" required min="1" step="1" value={sourceRecord?.totalCount ?? total} readOnly={Boolean(sourceRecord)} onChange={e=>setTotal(e.currentTarget.value)}/></label>
          <label>تعداد کل نمونه<input type="text" inputMode="numeric" required aria-label="تعداد کل نمونه" value={sampleTotal} onChange={e=>changeTotal(e.target.value)}/><small>تغییر کل، نمونه آخرین نوبت را تنظیم می‌کند؛ تعداد نوبت‌های قبلی حفظ می‌شود.</small></label>
          <label>دفعات بازرسی<output>{n(visits.length)}</output></label>
          {section==='in_process' && <><label>تعداد تعمیری<input name="repairQty" type="number" required min="0" max={sourceRecord?.totalCount ?? Number(total)} step="1" defaultValue="0"/></label><label>تعداد تعمیری اصلاحی<input name="repairCorrectedQty" type="number" required min="0" max={sourceRecord?.totalCount ?? Number(total)} step="1" defaultValue="0"/></label></>}
          {section==='final' && <><label>شمارنده محصول<input name="batchCounter" placeholder="شناسه شمارنده طبق سند تولید"/></label><label>Lot محصول<input name="lotNumber"/></label></>}
        </div>
        {partsStage&&unmatchedParts.length>0&&<details className="form-hint"><summary>{n(unmatchedParts.length)} ردیف فایل مرجع هنوز کد متناظر در کاتالوگ انبار ندارند</summary><ul>{unmatchedParts.map(row=><li key={row.key}>{row.entityCode || 'بدون کد'} · {row.label}</li>)}</ul><p>این ردیف‌ها پس از تطبیق کد قطعه با کاتالوگ و تأیید قالب QC قابل انتخاب و ثبت می‌شوند.</p></details>}
        {identity && !template && <p role="status" className="form-hint">{resolved.message}</p>}
        {identity&&!template&&reference&&<section className="form-hint"><h3>پارامترهای مرجع — نیازمند تأیید QC</h3><p>{reference.label} · {reference.source.form} · {reference.source.sheet}</p><ul>{reference.parameters.map((p,i)=><li key={i}>{p.criterion}: {p.specification}</li>)}</ul><p>این مرجع هنوز قالب رسمی قابل ثبت نیست؛ نگاشت و تأیید آن در «تعریف و تأیید قالب‌ها» انجام می‌شود.</p></section>}
        {identity && <>
          <p className="form-hint">مرجع خودکار: {template?.name || 'هنوز تأیید نشده'}</p>
          {sampleTotal!==''&&qcCount(sampleTotal)!==sampleSum&&<p role="alert">جمع نمونه نوبت‌ها ({n(sampleSum)}) با کل واردشده برابر نیست. تعداد هر نوبت را اصلاح کنید.</p>}
          {visits.map((visit,index)=><section key={index} className="qc-visit-panel"><h3>نوبت بازرسی {n(index+1)}</h3><div className="fields three">
            <DatePicker label="تاریخ بازرسی" value={visit.inspectionDate} onChange={v=>setVisits(rows=>rows.map((r,i)=>i===index?{...r,inspectionDate:v}:r))}/>
            <div className="time-field">ساعت بازرسی<Time24Picker required label={`بازرسی ${index+1}`} value={visit.inspectionTime} onChange={v=>setVisits(rows=>rows.map((r,i)=>i===index?{...r,inspectionTime:v}:r))}/></div>
            <label>تعداد نمونه<input aria-label={`تعداد نمونه نوبت ${index+1}`} type="text" inputMode="numeric" required value={visit.sampleSize || ''} onChange={e=>changeVisit(index,e.currentTarget.value)}/></label>
          </div>{template?<div className="responsive-table"><table><thead><tr><th>مشخصه</th><th>محدوده / معیار پذیرش</th><th>نتیجه</th><th>وضعیت</th><th>یادداشت</th></tr></thead><tbody>{(template?.items || []).map(item=>{
            const row=results[`${index}:${item.id}`];const status=qcResultStatus(item,row?.resultValue,row?.status);return <tr key={item.id}>
              <td>{item.criterion}</td><td>{item.specification}</td><td>{item.resultType==='number'||item.resultType==='text'?<input aria-label={`${item.criterion} نوبت ${index+1}`} required={Boolean(item.isRequired)} type={item.resultType==='number'?'number':'text'} step="any" value={row?.resultValue || ''} onChange={e=>updateResult(index,item,{resultValue:e.currentTarget.value})}/>:<select aria-label={`${item.criterion} نوبت ${index+1}`} required={Boolean(item.isRequired)} value={row?.status || ''} onChange={e=>updateResult(index,item,{status:e.currentTarget.value})}><option value="">نتیجه</option><option value="pass">OK</option><option value="fail">Not OK</option></select>}</td>
              <td>{item.resultType==='text'||(item.resultType==='number' && item.minValue==null && item.maxValue==null)?<select aria-label={`وضعیت ${item.criterion}`} required={Boolean(item.isRequired)} value={row?.status || ''} onChange={e=>updateResult(index,item,{status:e.currentTarget.value})}><option value="">نتیجه</option><option value="pass">OK</option><option value="fail">Not OK</option></select>:status==='pass'?'OK':status==='fail'?'Not OK':'—'}</td>
              <td><input aria-label={`یادداشت ${item.criterion}`} value={row?.notes || ''} onChange={e=>updateResult(index,item,{notes:e.currentTarget.value})}/></td></tr>;
          })}</tbody></table></div>:<p className="muted">پس از تأیید قالب، پارامترهای همین انتخاب در هر نوبت نمایش داده می‌شوند.</p>}{index===visits.length-1 && index>0 && <button type="button" onClick={()=>{setVisits(rows=>rows.slice(0,-1));const sum=visits.slice(0,-1).reduce((s,r)=>s+r.sampleSize,0);setSampleTotal(String(sum));setResults(previous=>Object.fromEntries(Object.entries(previous).filter(([,r])=>r.visitNo!==index)));}}>حذف آخرین نوبت</button>}</section>)}
          <button type="button" className="secondary" disabled={visits.length>=100} onClick={()=>setVisits(rows=>[...rows,firstVisit()])}>افزودن نوبت بازرسی</button>
          {section==='in_process' && scrap.length>0 && <section><h3>ضایعات به تفکیک قطعه</h3>{scrap.map((row,index)=><div className="fields three" key={row.label}><label>{row.label}<select required={row.quantity>0} data-searchable-select="true" value={row.catalogItemId} onChange={e=>{const value=e.currentTarget.value;setScrap(rows=>rows.map((r,i)=>i===index?{...r,catalogItemId:value}:r));}}><option value="">تطبیق قطعه با BOM</option>{relatedParts.map(part=><option key={part.catalogItemId} value={part.catalogItemId}>{part.code} - {part.name}</option>)}</select></label><label>تعداد<input type="number" required min="0" step="1" value={row.quantity} onChange={e=>{const quantity=Number(e.currentTarget.value);setScrap(rows=>rows.map((r,i)=>i===index?{...r,quantity}:r));}}/></label></div>)}<p>جمع ضایعات قطعات: {n(scrap.reduce((sum,row)=>sum+row.quantity,0))}؛ درصد ضایعات بدون مخرج مصرف واقعی محاسبه نمی‌شود.</p></section>}
        </>}
        <div className="fields three"><label>تعداد نمونه سالم<input type="text" inputMode="numeric" required value={healthy} onChange={e=>setHealthy(e.target.value)}/></label><label>تعداد نمونه مردود<input type="number" required min="0" max={sampleSum} step="1" value={rejected} onChange={e=>setRejected(e.currentTarget.value)}/></label><label>توضیحات<input name="notes"/></label></div>
        {identity&&sampleSum>0&&qcCount(healthy)!=null&&qcCount(rejected)!=null&&Number(qcCount(healthy))+Number(qcCount(rejected))!==sampleSum&&<p role="alert" className="form-hint">جمع سالم و مردود باید برابر {n(sampleSum)} نمونه باشد؛ هر دو عدد را جداگانه وارد کنید.</p>}
        <button className="primary" disabled={!template || !identity || saving}>{saving?'در حال ذخیره…':'ثبت بازرسی'}</button>
        </fieldset>
      </form>}
      {error && <p role="alert" className="form-error">{error}</p>}{message && <p role="status" className="form-success">{message}</p>}
      <article className="panel"><h3>سوابق بازرسی</h3><p className="form-hint">از ۳۰۰ بازرسی اخیر؛ سوابق تاریخی بدون تفکیک نوبت با همان ساختار قبلی نمایش داده می‌شوند.</p>
        {data.inspections.filter(row=>row.stage===(section==='imported'?'incoming':section) && (section!=='imported'||data.templates.some(t=>t.id===row.templateId&&t.sourceType==='imported'))).map(row=><details key={row.id}><summary>{row.inspectionNo} · {row.productName} · {row.moduleName} · Lot {row.lotNumber || 'ثبت نشده'}</summary>
          <p>کل: {n(row.receivedQty)} · نمونه: {n(row.sampleSize)} · سالم: {n(row.acceptedQty || 0)} · مردود: {n(row.rejectedQty || 0)} · تعمیری: {n(row.repairQty || 0)} · تعمیری اصلاحی: {n(row.repairCorrectedQty || 0)} · شمارنده: {row.batchCounter || '—'}</p>
          <p>نوبت‌های بازرسی: {(row.visits || []).map((v,i)=>`${i+1}: ${v.inspectionDate} ${v.inspectionTime} — ${v.sampleSize} نمونه`).join(" | ")}</p>
          <div className="responsive-table"><table><thead><tr><th>نوبت</th><th>مشخصه</th><th>نتیجه</th><th>وضعیت</th></tr></thead><tbody>{row.results.map((result,i)=><tr key={i}><td>{result.visitNo==null?'جمع‌بندی قدیمی':n(result.visitNo+1)}</td><td>{result.criterion||result.templateItemId}</td><td>{result.resultValue || '—'}</td><td>{result.status}</td></tr>)}</tbody></table></div>
          {JSON.parse(row.scrapDetails || '[]').map((s:{catalogItemId:string;partName:string;quantity:number;label:string},i:number)=><p key={i}>{s.label} · {s.partName} · {n(s.quantity)}</p>)}
        </details>)}
      </article>
    </>}
  </section>;
}
