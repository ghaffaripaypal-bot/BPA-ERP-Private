"use client";
import {markFormCommitted} from '../lib/form-draft-events.mjs';
import {DraftForm,useDraftState,useDraftActions} from "../components/FormDraft";
import {NumericInput} from '../components/NumericInput';
import {SortableTable} from '../components/SortableTable';

import {displayDigits} from '../lib/display-format.mjs';
import {readableError} from "../lib/ui-feedback.mjs";
import {useCallback,useEffect,useRef,useState,type ComponentType,type FormEvent} from 'react';
import {Time24Picker} from '../components/Time24Picker';
import {FormReview,focusReviewTarget} from '../components/FormReview';
import {qcFormReview} from '../lib/form-review.mjs';
import {markFormSaved,requestFormContextChange,changeFormSelect} from '../lib/form-context.mjs';
import {qcOperators,qcResultStatus,qcSections,resolveQcTemplate,validateQcResults,validateQcScrap} from '../lib/qc-workspace.mjs';
import sources from '../data/qc-source-templates.json';
import {qcCount,resizeQcTotal,qcReferences,qcPartChoices,qcUnmatchedPartSources,qcAssemblyCriteria} from '../lib/qc-entry.mjs';
import {validateQcVisits} from '../lib/qc-visits.mjs';
import {validateQcStops} from '../lib/qc-stops.mjs';
import {qcReportOperations} from '../lib/qc-product-report.mjs';
import {QcIncomingPolicies,type IncomingPolicy} from './QcIncomingPolicies';
import {QcCriteriaPreview} from './QcCriteriaPreview';

type Product={id:string;code:string;name:string;family:string};
type Stock={id:string;catalogItemId:string;code:string;name:string;lotNumber:string;warehouseCode:string;supplier:string};
type Module={productId:string;productName:string;productFamily:string;moduleName:string;workKind?:string};
type Part={productId:string;moduleName:string;catalogItemId:string;name:string;code:string};
type Person={id:string;fullName:string;personnelNo:string;jobTitle:string};
type Criterion={id:string;category?:string;criterion:string;specification:string;resultType:string;minValue:number|null;maxValue:number|null;isRequired:number;unit:string;methodTool?:string;checkFrequency?:string};
type Template={id:string;name:string;stage:string;catalogItemId:string;productId:string;productFamily:string;modulePattern:string;sourceType:string;isActive:number;ready:number;governanceStatus:string;layoutJson:string;items:Criterion[]};
type Result={templateItemId:string;visitNo:number;resultValue:string;status:string;notes:string;criterion?:string};
type Visit={inspectionDate:string;inspectionTime:string;sampleSize:number};
type Inspection={id:string;templateId:string;inspectionNo:string;invoiceNo?:string;stage:string;productName:string;moduleName:string;lotNumber:string;batchCounter:string;supplierName:string;stopEventsJson:string;traceReference:string;receivedQty:number;sampleSize:number;acceptedQty:number;rejectedQty:number;repairQty:number;repairCorrectedQty:number;scrapDetails:string;sourceMold:string;results:Result[];visits:Visit[]};
type HistoryCursor={inspectedAt:string;id:string};
type Data={templates:Template[];personnel:Person[];inspections:Inspection[];moduleSources:Array<{id:string;productId:string;moduleName:string;operatorName:string;workDate:string;totalCount:number}>;permissions:{canInspect:boolean;canManage?:boolean};lookups:{catalog:Array<{id:string;code:string;name:string}>;stock:Stock[];products:Product[];modules:Module[];parts:Part[];definitions:Array<{id:string;category:string;code:string;name:string}>;sourceCatalogLinks?:Array<{sourceKey:string;catalogItemId:string}>;incomingPolicies?:IncomingPolicy[]}};
type ProductReport={id:string;product_id:string;product_name:string;work_date:string;lot_number:string;status:string;overall_result:string;requiredOperations:string[];created_at:string};
type ReportLink={reportId:string;operationName:string;revision:number;inspectionId:string;inspectionNo:string;result:string};
type ReportCursor={createdAt:string;id:string};
const mergeReports=(current:ProductReport[],incoming:ProductReport[])=>{
  const rows=new Map(current.map(row=>[row.id,row]));
  for(const row of incoming)rows.set(row.id,row);
  return [...rows.values()].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));
};
const mergeLinks=(current:ReportLink[],incoming:ReportLink[])=>{
  const rows=new Map(current.map(row=>[`${row.reportId}:${row.operationName}`,row]));
  for(const row of incoming){const key=`${row.reportId}:${row.operationName}`;if(!rows.has(key)||(rows.get(key)?.revision||0)<=row.revision)rows.set(key,row);}
  return [...rows.values()];
};
const today=()=>new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tehran'}).formatToParts(new Date()).filter(p=>['year','month','day'].includes(p.type)).reduce((o,p)=>({...o,[p.type]:p.value}),{} as Record<string,string>);
const date=()=>{const d=today();return `${d.year}/${d.month}/${d.day}`;};
const firstVisit=()=>({inspectionDate:date(),inspectionTime:'',sampleSize:0});
const n=(value:number)=>value.toLocaleString('fa-IR');

export function QcWorkspace({section,DatePicker,onChanged}:{section:string;DatePicker:ComponentType<{label:string;value:string;onChange:(v:string)=>void}>;onChanged:()=>Promise<void>}) {
  const inspectionDraft=useDraftActions(`qc-workspace:${section}`);
  const reportDraft=useDraftActions(`qc-product-report:${section}`);
  const formRef=useRef<HTMLFormElement>(null);
  const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState('');
  const [identity,setIdentity]=useDraftState(`qc-workspace:${section}`, "identity", ''),[operator,setOperator]=useDraftState(`qc-workspace:${section}`, "operator", ''),[allPersonnel,setAllPersonnel]=useState(false);
  const [source,setSource]=useDraftState(`qc-workspace:${section}`, "source", ''),[visits,setVisits]=useDraftState<Visit[]>(`qc-workspace:${section}`, "visits", [firstVisit()]);
  const [stops,setStops]=useDraftState<Array<{start:string;end:string;reason:string}>>(`qc-workspace:${section}`, "stops", []),[supplier,setSupplier]=useDraftState(`qc-workspace:${section}`, "supplier", '');
  const [selectedProduct,setSelectedProduct]=useDraftState(`qc-workspace:${section}`, "selectedProduct", ''),[workKind,setWorkKind]=useDraftState(`qc-workspace:${section}`, "workKind", 'all'),[stockId,setStockId]=useDraftState(`qc-workspace:${section}`, "stockId", ''),[sampleTotal,setSampleTotal]=useDraftState(`qc-workspace:${section}`, "sampleTotal", ''),[healthy,setHealthy]=useDraftState(`qc-workspace:${section}`, "healthy", '');
  const [productionDate,setProductionDate]=useDraftState(`qc-workspace:${section}`, "productionDate", date());
  const [results,setResults]=useDraftState<Record<string,Result>>(`qc-workspace:${section}`, "results", {}),[total,setTotal]=useDraftState(`qc-workspace:${section}`, "total", ''),[rejected,setRejected]=useDraftState(`qc-workspace:${section}`, "rejected", '0');
  const [scrap,setScrap]=useDraftState<Array<{label:string;catalogItemId:string;quantity:number}>>(`qc-workspace:${section}`, "scrap", []);
  const [saving,setSaving]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [reports,setReports]=useState<ProductReport[]>([]),[reportLinks,setReportLinks]=useState<ReportLink[]>([]),[reportId,setReportId]=useDraftState(`qc-workspace:${section}`, "reportId", '');
  const [reportCursor,setReportCursor]=useState<ReportCursor|null>(null),[reportLoading,setReportLoading]=useState(false),[reportError,setReportError]=useState('');
  const reportRequest=useRef(0);
  const [historyRows,setHistoryRows]=useState<Inspection[]>([]),[historyCursor,setHistoryCursor]=useState<HistoryCursor|null>(null),[historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState('');
  const historyRequest=useRef(0);
  const [reportDate,setReportDate]=useDraftState(`qc-product-report:${section}`, "reportDate", date()),[reportLot,setReportLot]=useDraftState(`qc-product-report:${section}`, "reportLot", '');
  const restoredContext=useRef(inspectionDraft.hasDraft?JSON.stringify([identity,section,reportId]):null);
  const createRequestId=useRef(''),inspectionRequestId=useRef('');
  const refreshReports=useCallback(async()=>{
    if(section!=='in_process')return;
    const response=await fetch('/api/qc-product-reports',{cache:'no-store'});const result=await response.json();
    if(!response.ok)throw Error(result.error||'دریافت فرم‌های محصول انجام نشد.');
    setReports(current=>mergeReports(current,result.reports||[]));setReportLinks(current=>mergeLinks(current,result.links||[]));
  },[section]);
  const refreshReportById=useCallback(async(id:string)=>{
    if(!id)return;
    const response=await fetch(`/api/qc-product-reports?reportId=${encodeURIComponent(id)}`,{cache:'no-store'});
    const result=await response.json();
    if(!response.ok||!result.reports?.length)throw Error(result.error||'دریافت فرم انتخاب‌شده انجام نشد.');
    setReports(current=>mergeReports(current,result.reports));
    setReportLinks(current=>mergeLinks(current,result.links||[]));
  },[]);
  const loadProductReports=useCallback(async(productId:string,cursor:ReportCursor|null=null)=>{
    const request=++reportRequest.current;
    if(!productId){setReportCursor(null);setReportError('');setReportLoading(false);return;}
    setReportLoading(true);setReportError('');
    try{
      const query=new URLSearchParams({productId});
      if(cursor){query.set('cursorAt',cursor.createdAt);query.set('cursorId',cursor.id);}
      const response=await fetch(`/api/qc-product-reports?${query}`,{cache:'no-store'});
      const page=await response.json() as {reports?:ProductReport[];links?:ReportLink[];nextCursor?:ReportCursor|null;error?:string};
      if(!response.ok)throw Error(page.error||'دریافت فرم‌های محصول انجام نشد.');
      if(request!==reportRequest.current)return;
      setReports(current=>mergeReports(current,page.reports||[]));
      setReportLinks(current=>mergeLinks(current,page.links||[]));
      setReportCursor(page.nextCursor||null);
    }catch(e){if(request===reportRequest.current)setReportError(e instanceof Error?e.message:'دریافت فرم‌های محصول انجام نشد.');}
    finally{if(request===reportRequest.current)setReportLoading(false);}
  },[]);
  const load=useCallback(async()=>{setLoading(true);setLoadError('');try{
    const response=await fetch('/api/qc-inspections?workspace=1',{cache:'no-store'});const next=await response.json();
    if(!response.ok)throw new Error(next.error || 'دریافت اطلاعات QC انجام نشد.');setData(next);
    await refreshReports();
  }catch(e){setLoadError(e instanceof Error?e.message:'دریافت اطلاعات انجام نشد.');}finally{setLoading(false);}},[refreshReports]);
  const loadHistory=useCallback(async(cursor:HistoryCursor|null=null)=>{
    const request=++historyRequest.current;
    setHistoryLoading(true);setHistoryError('');
    try{
      const query=new URLSearchParams({history:'1',stage:section});
      if(cursor){query.set('cursorAt',cursor.inspectedAt);query.set('cursorId',cursor.id);}
      const response=await fetch(`/api/qc-inspections?${query}`,{cache:'no-store'});
      const page=await response.json() as {inspections?:Inspection[];nextCursor?:HistoryCursor|null;error?:string};
      if(!response.ok)throw Error(page.error||'دریافت سوابق QC انجام نشد.');
      if(request!==historyRequest.current)return;
      setHistoryRows(current=>cursor?[...current,...(page.inspections||[])]:page.inspections||[]);
      setHistoryCursor(page.nextCursor||null);
    }catch(e){if(request===historyRequest.current)setHistoryError(e instanceof Error?e.message:'دریافت سوابق QC انجام نشد.');}
    finally{if(request===historyRequest.current)setHistoryLoading(false);}
  },[section]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{setReportCursor(null);void loadProductReports(section==='in_process'?selectedProduct:'');return()=>{reportRequest.current++;};},[section,selectedProduct,loadProductReports]);
  useEffect(()=>{setHistoryRows([]);setHistoryCursor(null);void loadHistory();return()=>{historyRequest.current++;};},[loadHistory]);
  useEffect(()=>{if(inspectionDraft.hydrating)return;restoredContext.current=inspectionDraft.hasDraft?JSON.stringify([identity,section,reportId]):null;if(inspectionDraft.hasDraft)return;setIdentity('');setSelectedProduct('');setWorkKind('all');setReportId('');},[section,inspectionDraft.hydrating]);
  const partsStage=['incoming','imported','injection'].includes(section);
  const selectedStock=data?.lookups.stock.find(row=>row.id===stockId);
  const selectedModule=data?.lookups.modules.find(row=>`${row.productId}|${row.moduleName}`===identity);
  const product=data?.lookups.products.find(row=>row.id===(section==='in_process'?selectedModule?.productId:identity));
  const catalog=data?.lookups.catalog || data?.lookups.stock.map(r=>({id:r.catalogItemId,code:r.code,name:r.name})) || [];
  const part=catalog.find(r=>r.id===identity);
  const sourceKey=identity.startsWith('source:')?identity.slice(7):'';
  const sourcePart=sources.find(row=>row.key===sourceKey&&row.stage===section);
  const entity=partsStage?{stage:section,catalogItemId:part?.id,sourceKey}:{stage:section,productId:product?.id,productFamily:product?.family,moduleName:selectedModule?.moduleName};
  const resolved=resolveQcTemplate(data?.templates || [],entity);
  const template=resolved.template as Template|null;
  const layout=JSON.parse(template?.layoutJson || '{}') as {scrapFields?:Array<{label:string}>;catalogChecklist?:'simple'|'source'};
  const relatedParts=data?.lookups.parts.filter(p=>p.productId===product?.id && (selectedModule?.moduleName.startsWith('QC ·') || p.moduleName===selectedModule?.moduleName)) || [];
  const operators=qcOperators(data?.personnel || [],section,allPersonnel) as Person[];
  const availableParts=qcPartChoices(catalog,data?.templates || [],sources,section,data?.lookups.incomingPolicies||[],data?.lookups.sourceCatalogLinks||[]) as Array<{id:string;code:string;name:string}>;
  const unmatchedParts=qcUnmatchedPartSources(catalog,sources,section) as Array<{key:string;entityCode:string;label:string}>;
  const supplierCatalogId=part?.id||data?.lookups.sourceCatalogLinks?.find((row:{sourceKey:string;catalogItemId:string})=>row.sourceKey===sourceKey)?.catalogItemId||'';
  const supplierStock=section==='imported'?(data?.lookups.stock||[]).filter(row=>row.supplier?.trim()):[];
  const linkedSupplierStock=supplierStock.filter(row=>!supplierCatalogId||row.catalogItemId===supplierCatalogId);
  const allowRegisteredSupplier=Boolean(layout.catalogChecklist&&supplierCatalogId&&!linkedSupplierStock.length);
  const suppliers=[...new Set((allowRegisteredSupplier?supplierStock:linkedSupplierStock).map(row=>row.supplier.trim()))].sort((a,b)=>a.localeCompare(b,'fa'));
  const availableStock=(data?.lookups.stock || []).filter(r=>r.catalogItemId===identity && (section!=='injection'||r.warehouseCode==='WH-CLEAN'));
  const references=sourcePart?[sourcePart]:qcReferences(sources,section,part,product,selectedModule?.moduleName);
  const reference=(references.length===1?references[0]:null) as typeof sources[number]|null;
  const sampleSum=visits.reduce((sum,r)=>sum+Number(r.sampleSize||0),0);
  const changeTotal=(value:string)=>{setSampleTotal(value);setVisits(resizeQcTotal(visits,value));};
  const changeVisit=(index:number,value:string)=>{const count=qcCount(value);if(value!==''&&count==null)return;const rows=visits.map((r,i)=>i===index?{...r,sampleSize:count||0}:r);setVisits(rows);setSampleTotal(String(rows.reduce((s,r)=>s+r.sampleSize,0)));};
  const removeVisit=(index:number)=>{const rows=visits.filter((_,i)=>i!==index);setVisits(rows);setSampleTotal(String(rows.reduce((s,r)=>s+r.sampleSize,0)));setResults(previous=>Object.fromEntries(Object.entries(previous).filter(([,r])=>r.visitNo!==index).map(([,r])=>[`${r.visitNo>index?r.visitNo-1:r.visitNo}:${r.templateItemId}`,{...r,visitNo:r.visitNo>index?r.visitNo-1:r.visitNo}])));};
  const sourceRecord=data?.moduleSources.find(row=>row.id===source);
  const productActivities=(data?.lookups.modules || []).filter(row=>row.productId===selectedProduct);
  const reportProduct=data?.lookups.products.find(row=>row.id===selectedProduct);
  const requiredActivityNames=reportProduct?qcReportOperations(reportProduct,sources,data?.templates||[]):[];
  const selectedReport=reports.find(row=>row.id===reportId);
  const visibleReportActivities=selectedReport?.requiredOperations||requiredActivityNames;
  const currentLinks=reportLinks.filter(row=>row.reportId===reportId);
  const missingOperations=(selectedReport?.requiredOperations||[]).filter(name=>!currentLinks.some(link=>link.operationName===name));
  const reviewIssues=qcFormReview({section,identity,template,templateMessage:resolved.message,reportStatus:selectedReport?.status,operator,supplier,suppliers,received:sourceRecord?.totalCount??total,sampleTotal,healthy,rejected,visits,results:Object.values(results),stops,scrap,scrapFields:layout.scrapFields||[],parts:relatedParts});
  const partOutOfScope=partsStage&&Boolean(identity)&&!availableParts.some(row=>row.id===identity);
  const sectionTitle=section==='incoming'?'اقلام ورودی':qcSections.find(([key])=>key===section)?.[1];
  if(partOutOfScope)reviewIssues.unshift({target:'qc-identity',message:section==='incoming'
    ? 'کالای انتخاب‌شده دیگر در دامنه QC ورودی نیست؛ انتخاب را تغییر دهید.'
    : 'این مرجع دیگر در فهرست ثبت این فرم نیست. قطعه را دوباره از فهرست انتخاب کنید.'});
  const createReport=async()=>{
    if(!selectedProduct||saving)return;setSaving(true);setError('');setMessage('');
    createRequestId.current||=crypto.randomUUID();
    try{
      const response=await fetch('/api/qc-product-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',requestId:createRequestId.current,productId:selectedProduct,workDate:reportDate,lotNumber:reportLot})});
      const result=await response.json();if(!response.ok)throw Error(result.error||'ایجاد فرم انجام نشد.');
      setReports(current=>mergeReports(current,result.reports||[]));setReportLinks(current=>mergeLinks(current,result.links||[]));setReportId(result.reportId);setProductionDate(reportDate);formRef.current?.reset();
      reportDraft.commit();markFormSaved(formRef.current);setTimeout(()=>markFormSaved(formRef.current),0);
      setMessage(result.replayed?'پیش‌نویس قبلاً ساخته شده بود و بازیابی شد.':'پیش‌نویس فرم محصول ساخته شد.');createRequestId.current='';
      if(!(result.reports||[]).some((row:ProductReport)=>row.id===result.reportId))
        try{await refreshReportById(result.reportId);}catch{setMessage('پیش‌نویس ذخیره شد، اما فهرست تازه نشد. دوباره ثبت نکنید؛ صفحه را تازه‌سازی کنید.');}
    }catch(e){setError(e instanceof Error?e.message:'ایجاد فرم انجام نشد.');}finally{setSaving(false);}
  };
  const finalizeReport=async()=>{
    if(!selectedReport||saving||missingOperations.length)return;setSaving(true);setError('');setMessage('');
    try{
      const response=await fetch('/api/qc-product-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'finalize',reportId})});
      const result=await response.json();if(!response.ok)throw Error(result.error||'نهایی‌سازی انجام نشد.');
      setReports(current=>mergeReports(current,result.reports||[]).map(row=>row.id===reportId?{...row,status:'final'}:row));setReportLinks(current=>mergeLinks(current,result.links||[]));setIdentity('');markFormCommitted(formRef.current);markFormSaved(formRef.current);setTimeout(()=>markFormSaved(formRef.current),0);setMessage('فرم QC محصول نهایی شد.');
      try{await refreshReportById(reportId);}catch{setMessage('فرم نهایی شد، اما نتیجهٔ تازه در فهرست بارگذاری نشد. دوباره نهایی نکنید؛ صفحه را تازه‌سازی کنید.');}
    }catch(e){setError(e instanceof Error?e.message:'نهایی‌سازی انجام نشد.');}finally{setSaving(false);}
  };
  useEffect(()=>{if(inspectionDraft.hydrating)return;if(restoredContext.current===JSON.stringify([identity,section,reportId]))return;restoredContext.current=null;setResults({});setVisits([firstVisit()]);setStops([]);setSupplier('');setSource('');setOperator('');setAllPersonnel(false);setTotal('');setRejected('0');setHealthy('');setSampleTotal('');setStockId('');setError('');inspectionRequestId.current='';},[identity,section,reportId,inspectionDraft.hydrating]);
  useEffect(()=>{if(inspectionDraft.hydrating)return;if(restoredContext.current===JSON.stringify([identity,section,reportId]))return;const parsed=JSON.parse(template?.layoutJson || '{}');setScrap((parsed.scrapFields || []).map((f:{label:string})=>({label:f.label,catalogItemId:'',quantity:0})));setProductionDate(selectedReport?.work_date||date());},[identity,template?.id,template?.layoutJson,reportId,inspectionDraft.hydrating]);
  const updateResult=(visitNo:number,item:Criterion,patch:Partial<Result>)=>setResults(previous=>{
    const key=`${visitNo}:${item.id}`,row=previous[key] || {visitNo,templateItemId:item.id,resultValue:'',status:'',notes:''};return {...previous,[key]:{...row,...patch}};
  });
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(saving)return;setError('');setMessage('');
    if(reviewIssues.length){setError(reviewIssues[0].message);focusReviewTarget(formRef.current,reviewIssues[0].target);return;}
    if(!template||!identity)return;
    if(section==='in_process'&&(!selectedReport||selectedReport.status!=='draft')){setError('ابتدا فرم پیش‌نویس محصول را انتخاب کنید.');return;}
    const form=new FormData(event.currentTarget);
    inspectionRequestId.current||=crypto.randomUUID();
    const payload={...Object.fromEntries(form),action:'inspect-entity',stage:section,reportId:section==='in_process'?reportId:'',requestId:section==='in_process'?inspectionRequestId.current:'',inventoryItemId:selectedStock?.id || '',catalogItemId:part?.id || '',sourceKey,supplierName:supplier,stopEvents:stops,sampleSize:qcCount(sampleTotal),acceptedQty:qcCount(healthy),productId:product?.id || '',moduleName:selectedModule?.moduleName || '',
      sourceModuleRecordId:source,sourceOperatorPersonnelId:operator,receivedQty:sourceRecord?.totalCount ?? qcCount(total),rejectedQty:qcCount(rejected),visits,results:Object.values(results),scrapDetails:scrap};
    try{
      if(section!=='imported'&&!operator)throw new Error('اپراتور را انتخاب کنید.');
      if(qcCount(sampleTotal)!==sampleSum || sampleSum<1)throw new Error('تعداد کل نمونه باید با جمع نمونه نوبت‌ها برابر باشد.');
      if(qcCount(healthy)==null || qcCount(rejected)==null || (qcCount(healthy) ?? -1)+(qcCount(rejected) ?? -1)!==sampleSum)throw new Error('جمع تعداد سالم و مردود باید برابر کل نمونه باشد.');
      validateQcVisits(visits,Number(payload.receivedQty),Number(payload.rejectedQty));
      if(section==='injection')validateQcStops(stops);
      if(section==='imported'&&!supplier)throw new Error('تأمین‌کننده را انتخاب کنید.');
      const checked=validateQcResults(template.items,payload.results,visits.length);
      if(checked.some(row=>row.status==='fail') && Number(payload.rejectedQty)<=0)throw new Error('برای نتیجه مردود، تعداد نمونه مردود را وارد کنید.');
      if(section==='in_process')validateQcScrap(layout.scrapFields || [],scrap,relatedParts);
      setSaving(true);
      const headers=new Headers({'Content-Type':'application/json'});
      if(section==='imported'||section==='injection')headers.set('Idempotency-Key',inspectionRequestId.current);
      const response=await fetch('/api/qc-inspections',{method:'POST',headers,body:JSON.stringify(payload)});
      const next=await response.json();
      if(!response.ok){
        if(response.headers.get('Idempotency-Status')==='rejected')inspectionRequestId.current='';
        throw new Error(next.error || 'ثبت بازرسی انجام نشد.');
      }
      setData(current=>current?{...current,inspections:next.inspections,templates:next.templates}:current);
      void loadHistory();
      markFormCommitted(formRef.current);markFormSaved(formRef.current);
      inspectionRequestId.current='';
      setResults({});setVisits([firstVisit()]);setSampleTotal('');setHealthy('');setRejected('0');setStops([]);setScrap(rows=>rows.map(row=>({...row,catalogItemId:'',quantity:0})));formRef.current?.reset();setMessage('بازرسی و نتایج هر نوبت ذخیره شد.');
      try{await Promise.all([refreshReports(),refreshReportById(reportId)]);}catch{setMessage('بازرسی ذخیره شد؛ وضعیت فرم به‌روزرسانی نشد. دوباره ثبت نکنید و صفحه را تازه‌سازی کنید.');}
      setTimeout(()=>markFormSaved(formRef.current),0);
      try{await onChanged();}catch{setMessage('بازرسی ذخیره شد؛ تازه‌سازی اطلاعات سایر بخش‌ها انجام نشد. دوباره ثبت نکنید و صفحه را تازه‌سازی کنید.');}
    }catch(e){setError(e instanceof Error?e.message:'ثبت انجام نشد.');}finally{setSaving(false);}
  };
  return <section className="qc-inspection-page qc-entity-workspace">
    <div className="welcome-row compact"><div><p className="eyebrow">کنترل کیفیت</p><h1>{sectionTitle}</h1><p className="muted">انتخاب از داده مرجع؛ نتایج مستقل برای هر نوبت بازرسی.</p></div></div>
    {loading && <p role="status">در حال دریافت اقلام، پرسنل و پارامترهای QC…</p>}
    {loadError && <p role="alert" className="form-error">{readableError(loadError)}<button type="button" onClick={()=>void load()}>تلاش مجدد</button></p>}
    {data && !loading && !loadError && <>
      {!data.permissions.canInspect && <article className="panel qc-read-only-browser" aria-label="مشاهدهٔ فرم و پارامترهای QC">
        <h2>مشاهدهٔ فرم و پارامترها</h2>
        <p className="form-hint">دسترسی شما «مشاهده» است؛ قطعه یا محصول را برای دیدن معیارها انتخاب کنید. سوابق و جزئیات بازرسی پایین همین صفحه‌اند. ثبت یا تغییر نتیجه و تعیین دامنهٔ QC مجوز جداگانه می‌خواهد.</p>
        <div className="fields three">
          {section==='in_process'&&<><label>محصول<select aria-label="محصول" value={selectedProduct} onChange={e=>{setSelectedProduct(e.currentTarget.value);setWorkKind('all');setIdentity('');setReportId('');}}><option value="">انتخاب محصول</option>{data.lookups.products.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>)}</select></label><label>نمایش مراحل<select value={workKind} onChange={e=>{setWorkKind(e.currentTarget.value);setIdentity('');}}><option value="all">همهٔ مراحل</option><option value="module">ماژول‌های تولید</option><option value="operation">کنترل QC و عملیات مستقل</option></select></label></>}
          <label>{partsStage?'قطعه':section==='in_process'?'مرحله / ماژول':'محصول'}<select aria-label={partsStage?'قطعه':section==='in_process'?'مرحله / ماژول':'محصول'} data-searchable-select="true" value={identity} onChange={e=>setIdentity(e.currentTarget.value)}><option value="">انتخاب کنید</option>
            {partsStage?availableParts.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>):section==='in_process'?data.lookups.modules.filter(row=>row.productId===selectedProduct&&(workKind==='all'||(row.workKind||'module')===workKind)).map(row=><option key={`${row.productId}|${row.moduleName}`} value={`${row.productId}|${row.moduleName}`}>{row.workKind==='operation'?'QC / عملیات · ':'ماژول تولید · '}{row.moduleName}</option>):data.lookups.products.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>)}
          </select></label>
        </div>
        {identity?<QcCriteriaPreview template={template} references={references} message={resolved.message}/>:<p className="muted">با انتخاب {partsStage?'قطعه':section==='in_process'?'محصول و مرحله':'محصول'}، پارامترهای همان انتخاب نمایش داده می‌شوند.</p>}
      </article>}
      {section==='incoming'&&<QcIncomingPolicies catalog={catalog} templates={data.templates} sources={sources} policies={data.lookups.incomingPolicies||[]} canManage={Boolean(data.permissions.canManage)} onSaved={policy=>setData(current=>current?{...current,lookups:{...current.lookups,incomingPolicies:[...(current.lookups.incomingPolicies||[]).filter(row=>row.catalogItemId!==policy.catalogItemId),policy]}}:current)}/>}
      {section==='in_process' && selectedProduct && <DraftForm draftId={`qc-product-report:${section}`} className="panel qc-product-activities" dir="rtl" onSubmit={e=>{e.preventDefault();}}>
        <h2>فرم کنترل محصول · {data.lookups.products.find(row=>row.id===selectedProduct)?.name}</h2>
        <p className="form-hint">{n(visibleReportActivities.length)} مرحلهٔ لازم این محصول از فرم‌های مرجع QC مشخص شده است. {data.permissions.canInspect?'هر مرحله را در پیش‌نویس همین محصول ذخیره کنید؛ وقتی همه ثبت شدند، فرم را نهایی کنید.':'برای دیدن پارامترها روی مرحله بزنید؛ برای مشاهدهٔ وضعیت ثبت‌ها، یکی از فرم‌های محصول را انتخاب کنید.'}</p>
        <div className="fields three">
          <label>{data.permissions.canInspect?'ادامهٔ فرم محصول':'مشاهدهٔ فرم محصول'}<select disabled={saving} data-form-context="true" value={reportId} onChange={e=>void changeFormSelect(e,reportId,id=>{setMessage('');setReportId(id);setIdentity('');inspectionRequestId.current='';const row=reports.find(item=>item.id===id);if(row)setProductionDate(row.work_date);},formRef.current)}><option value="">انتخاب پیش‌نویس یا فرم نهایی</option>{reports.filter(row=>row.product_id===selectedProduct).map(row=><option key={row.id} value={row.id}>{row.work_date} · Lot {row.lot_number||'—'} · {row.status==='final'?'نهایی':'پیش‌نویس'} · {row.id.slice(-8)}</option>)}</select></label>
          {data.permissions.canInspect && <>
          <DatePicker label="تاریخ فرم جدید" value={reportDate} onChange={value=>{setReportDate(value);createRequestId.current='';}}/>
          <label>Lot فرم جدید<input value={reportLot} onChange={e=>{setReportLot(e.currentTarget.value);createRequestId.current='';}} placeholder="اگر هنوز تعیین نشده، خالی بگذارید"/></label>
          <button type="button" className="secondary" disabled={saving} onClick={()=>void requestFormContextChange(formRef.current,()=>void createReport(),false)}>شروع فرم جدید این محصول</button>
          </>}
        </div>
        {reportLoading&&<p role="status">در حال دریافت فرم‌های این محصول…</p>}
        {reportError&&<p role="alert" className="form-error">{readableError(reportError)}<button type="button" className="secondary" onClick={()=>void loadProductReports(selectedProduct,reportCursor)}>تلاش مجدد</button></p>}
        {reportCursor&&<button type="button" className="secondary" disabled={reportLoading||saving} onClick={()=>void loadProductReports(selectedProduct,reportCursor)}>بارگذاری فرم‌های قدیمی‌تر این محصول</button>}
        {selectedReport&&<div className="qc-report-status"><b>وضعیت: {selectedReport.status==='final'?'نهایی':'پیش‌نویس'}</b><span>{n(currentLinks.length)} از {n(selectedReport.requiredOperations.length)} عملیات ثبت شده</span><span>باقی‌مانده: {n(missingOperations.length)}</span>{selectedReport.status==='draft'&&data.permissions.canInspect&&<button type="button" className="primary" disabled={saving||missingOperations.length>0} onClick={()=>void requestFormContextChange(formRef.current,()=>void finalizeReport(),false)}>نهایی‌سازی فرم محصول</button>}</div>}
        <div className="qc-activity-grid">{productActivities.filter(row=>visibleReportActivities.includes(row.moduleName)).map(row=>{
          const match=resolveQcTemplate(data.templates,{stage:'in_process',productId:row.productId,productFamily:row.productFamily,moduleName:row.moduleName});
          const saved=currentLinks.find(link=>link.operationName===row.moduleName);
          return <button key={`${row.productId}|${row.moduleName}`} type="button" className={`secondary qc-activity-card${identity===`${row.productId}|${row.moduleName}`?' selected':''}`} disabled={saving} onClick={()=>{const next=`${row.productId}|${row.moduleName}`;if(next!==identity)void requestFormContextChange(formRef.current,()=>{setMessage('');setIdentity(next);});}}>
            <b>{row.moduleName}</b><small>{row.workKind==='operation'?'عملیات مستقل':'ماژول'} · {match.template?'قالب رسمی':'در انتظار تأیید قالب'} · {saved?`ثبت‌شده، بازنگری ${n(saved.revision)}`:'ثبت‌نشده'}</small>
          </button>;
        })}</div>
        {productActivities.some(row=>!visibleReportActivities.includes(row.moduleName))&&<details className="form-hint"><summary>سایر ماژول‌ها و عملیات این محصول</summary><p>این مراحل در فهرست تولید ثبت شده‌اند، اما در فرم مرجع QC این محصول مرحلهٔ الزامی ندارند. ثبت QC برای آن‌ها فقط پس از تعریف و تأیید قالب دقیق فعال می‌شود.</p><ul>{productActivities.filter(row=>!visibleReportActivities.includes(row.moduleName)).map(row=><li key={`${row.productId}|${row.moduleName}`}>{row.workKind==='operation'?'عملیات':'ماژول'} · {row.moduleName}</li>)}</ul></details>}
      </DraftForm>}
      {data.permissions.canInspect && <DraftForm draftId={`qc-workspace:${section}`} ref={formRef} key={`${section}:${identity}`} className="panel warehouse-form" onSubmit={submit}>
        {error&&<p role="alert" className="form-error">{readableError(error)}</p>}{message&&<p role="status" className="form-success">{message}</p>}
        <FormReview issues={reviewIssues} formRef={formRef} busy={saving}/>
        <fieldset disabled={saving} className="qc-fieldset"><div className="fields three" data-review-target="qc-identity" tabIndex={-1}>
          {section==='in_process'&&<><label>محصول<select data-form-context="true" value={selectedProduct} onChange={e=>void changeFormSelect(e,selectedProduct,value=>{setMessage('');setSelectedProduct(value);setWorkKind('all');setReportCursor(null);setReportError('');setIdentity('');setReportId('');createRequestId.current='';inspectionRequestId.current='';})}><option value="">انتخاب محصول</option>{data.lookups.products.map(p=><option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}</select></label><label>نمایش مراحل<select data-form-context="true" value={workKind} onChange={e=>void changeFormSelect(e,workKind,value=>{setMessage('');setWorkKind(value);setIdentity('');})}><option value="all">همهٔ مراحل</option><option value="module">ماژول‌های تولید</option><option value="operation">کنترل QC و عملیات مستقل</option></select></label></>}
          <label>{partsStage?'قطعه':section==='in_process'?'مرحله / ماژول':'محصول'}<select aria-label={partsStage?'قطعه':section==='in_process'?'مرحله / ماژول':'محصول'} required data-searchable-select="true" data-form-context="true" value={identity} onChange={e=>void changeFormSelect(e,identity,value=>{setMessage('');setIdentity(value);})}><option value="">انتخاب کنید</option>
            {partsStage?availableParts.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>):section==='in_process'?data.lookups.modules.filter(r=>r.productId===selectedProduct&&(workKind==='all'||(r.workKind||'module')===workKind)).map(row=><option key={`${row.productId}|${row.moduleName}`} value={`${row.productId}|${row.moduleName}`}>{row.workKind==='operation'?'QC / عملیات · ':'ماژول تولید · '}{row.moduleName}</option>):data.lookups.products.map(row=><option key={row.id} value={row.id}>{row.code} - {row.name}</option>)}
          </select></label>
          {section==='imported'&&<label>تأمین‌کننده<select required value={supplier} onChange={e=>setSupplier(e.currentTarget.value)}><option value="">{allowRegisteredSupplier?'انتخاب تأمین‌کننده ثبت‌شده':'انتخاب از انبار'}</option>{suppliers.map(name=><option key={name} value={name}>{name}</option>)}</select></label>}
          {section==='incoming'&&<label>بچ موجودی / Lot<select value={stockId} onChange={e=>setStockId(e.target.value)}><option value="">بازرسی قبل از ثبت موجودی</option>{availableStock.map(r=><option key={r.id} value={r.id}>{r.warehouseCode} · Lot {r.lotNumber || 'ثبت نشده'}</option>)}</select></label>}
          {section==='incoming'&&!stockId&&<label>Lot قطعه<input name="lotNumber"/></label>}
          {section!=='imported'&&<><label>اپراتور<select required value={operator} onChange={e=>setOperator(e.currentTarget.value)}><option value="">انتخاب پرسنل</option>{operators.map(p=><option key={p.id} value={p.id}>{p.fullName} · {p.personnelNo}</option>)}</select></label>
          <label className="qc-finalize-check"><input type="checkbox" checked={allPersonnel} onChange={e=>{setAllPersonnel(e.currentTarget.checked);setOperator('');}}/>انتخاب از همه پرسنل</label></>}
          {section==='injection' && ['machine','mold','material'].map((category,index)=><label key={category}>{['دستگاه تزریق','قالب','جنس / نوع مواد اولیه'][index]}<select required data-searchable-select="true" name={['sourceMachine','sourceMold','sourceMaterial'][index]} defaultValue=""><option value="">انتخاب کنید</option>{data.lookups.definitions.filter(d=>d.category===category).map(d=><option key={d.id} value={d.code}>{d.code} - {d.name}</option>)}</select></label>)}
          {section==='in_process' && <label>اتصال به سابقه واقعی تولید این ماژول<select value={source} onChange={e=>{const id=e.currentTarget.value;setSource(id);const row=data.moduleSources.find(r=>r.id===id);if(row)setTotal(String(row.totalCount));}}><option value="">بازرسی مستقل؛ بدون ارتباط به سابقه تولید</option>{data.moduleSources.filter(r=>r.productId===product?.id && r.moduleName===selectedModule?.moduleName && (!selectedReport || r.workDate===selectedReport.work_date)).map(r=><option key={r.id} value={r.id}>{displayDigits(r.workDate)} · {r.operatorName} · {r.id}</option>)}</select><small>فقط سابقه‌های همان روز فرم نمایش داده می‌شوند؛ تاریخ و تعداد از تولید خوانده می‌شود.</small></label>}
          {sourceRecord?<label>تاریخ تولید<input readOnly value={sourceRecord.workDate}/></label>:section==='in_process'&&selectedReport?<label>تاریخ فرم محصول<input readOnly value={selectedReport.work_date}/></label>:<DatePicker label="تاریخ تولید / ورود" value={productionDate} onChange={setProductionDate}/>}
          <input type="hidden" name="productionDate" value={sourceRecord?.workDate || selectedReport?.work_date || productionDate}/>
          <label>شماره فاکتور/قبض<input type="text" name="invoiceNo" placeholder="اختیاری" dir="auto" autoComplete="off"/></label>
          <label>{partsStage && section!=='injection'?'تعداد کل ورودی':'تعداد کل تولید'}<input data-review-target="qc-received" type="text" inputMode="numeric" required value={sourceRecord?.totalCount ?? total} readOnly={Boolean(sourceRecord)} onChange={e=>setTotal(e.currentTarget.value)}/></label>
          <label>تعداد کل نمونه<input type="text" inputMode="numeric" required data-review-target="qc-sample" aria-label="تعداد کل نمونه" value={sampleTotal} onChange={e=>changeTotal(e.target.value)}/><small>تغییر کل، نمونه آخرین نوبت را تنظیم می‌کند؛ تعداد نوبت‌های قبلی حفظ می‌شود.</small></label>
          <label>دفعات بازرسی<output>{n(visits.length)}</output></label>
          {section==='in_process' && <><label>تعداد تعمیری<NumericInput name="repairQty" type="number" required min="0" max={sourceRecord?.totalCount ?? qcCount(total) ?? 0} step="1" defaultValue="0"/></label><label>تعداد تعمیری اصلاحی<NumericInput name="repairCorrectedQty" type="number" required min="0" max={sourceRecord?.totalCount ?? qcCount(total) ?? 0} step="1" defaultValue="0"/></label></>}
          {section==='final' && <><label>شمارنده محصول<input name="batchCounter" placeholder="شناسه شمارنده طبق سند تولید"/></label><label>Lot محصول<input name="lotNumber"/></label></>}
        </div>
        {partsStage&&unmatchedParts.length>0&&<details className="form-hint"><summary>{n(unmatchedParts.length)} ردیف فایل مرجع هنوز کد متناظر در کاتالوگ انبار ندارند</summary><ul>{unmatchedParts.map(row=><li key={row.key}>{row.entityCode || 'بدون کد'} · {row.label}</li>)}</ul><p>برای ردیف بی‌کد، ثبت مستقل پس از تأیید قالب رسمی QC ممکن است و گردش انباری ایجاد نمی‌کند؛ اتصال بعدی به کاتالوگ مسیر جداگانه دارد.</p></details>}
        {sourcePart&&<p className="form-hint">مرجع مستقل QC: {sourcePart.label} · {sourcePart.key.slice(0,8)}. این بازرسی موجودی را تغییر نمی‌دهد.{sourcePart.importIssues?.some(issue=>!issue.includes('کد مشترک'))?' مرحلهٔ مرجع نیازمند بررسی QC است.':''}</p>}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- intentional full navigation to a root query view; the app history layer does not use Next router links */}
        {identity && !template && <div role="status" className="form-hint"><p>{resolved.message}</p><a href="/?view=qc-inspections&qc=definitions">بررسی نگاشت و نسخهٔ قالب در تعریف و تأیید قالب‌ها</a><p>تغییر محصول، جایگزین تأیید قالب رسمی نیست. معیار یا کد قطعه خودکار ساخته نمی‌شود.</p></div>}
        {section==='imported'&&template&&layout.catalogChecklist!=='simple'&&<section className="qc-visit-panel"><h3>معیارهای مرتبط با مونتاژ</h3><p className="form-hint">این فهرست از متن معیارهای مرجع جدا شده است؛ نتیجهٔ هر معیار را در جدول نوبت بازرسی ثبت کنید. سایر معیارهای اکسل نیز همچنان الزامی‌اند.</p>{qcAssemblyCriteria(template.items).length?<ul>{qcAssemblyCriteria(template.items).map((item:{id:string;criterion:string;specification?:string})=><li key={item.id}>{item.criterion} · {item.specification}</li>)}</ul>:<p>برای این قطعه، معیار مونتاژیِ مشخص در متن مرجع یافت نشد.</p>}</section>}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- intentional full navigation to a root query view; the app history layer does not use Next router links */}
        {identity&&!template&&reference&&<section className="form-hint"><h3>پارامترهای مرجع — نیازمند تأیید QC</h3><p>{reference.label} · {reference.source.form} · {reference.source.sheet}</p><ul>{reference.parameters.map((p,i)=><li key={i}>{p.criterion}: {p.specification}</li>)}</ul><p>این مرجع هنوز قالب رسمی قابل ثبت نیست؛ نگاشت و تأیید آن در <a href="/?view=qc-inspections&qc=definitions">تعریف و تأیید قالب‌ها</a> انجام می‌شود.</p></section>}
        {identity && <>
          <p className="form-hint">مرجع خودکار: {template?.name || 'هنوز تأیید نشده'}</p>
          {sampleTotal!==''&&qcCount(sampleTotal)!==sampleSum&&<p role="alert">جمع نمونه نوبت‌ها ({n(sampleSum)}) با کل واردشده برابر نیست. تعداد هر نوبت را اصلاح کنید.</p>}
          {visits.map((visit,index)=><section key={index} className="qc-visit-panel" data-review-target={index===0?"qc-visits":undefined} tabIndex={-1}><h3>نوبت بازرسی {n(index+1)}</h3><div className="fields three" data-review-target={`qc-visit-${index}`} tabIndex={-1}>
            <DatePicker label="تاریخ بازرسی" value={visit.inspectionDate} onChange={v=>setVisits(rows=>rows.map((r,i)=>i===index?{...r,inspectionDate:v}:r))}/>
            <div className="time-field">ساعت بازرسی<Time24Picker required label={`بازرسی ${index+1}`} value={visit.inspectionTime} onChange={v=>setVisits(rows=>rows.map((r,i)=>i===index?{...r,inspectionTime:v}:r))}/></div>
            <label>تعداد نمونه<input aria-label={`تعداد نمونه نوبت ${index+1}`} type="text" inputMode="numeric" required value={visit.sampleSize || ''} onChange={e=>changeVisit(index,e.currentTarget.value)}/></label>
          </div>{template?<div className="responsive-table qc-criteria-table" data-review-target={index===0?"qc-results":undefined} tabIndex={-1}><SortableTable><thead><tr><th>مشخصه</th><th>محدوده / معیار پذیرش</th><th>نتیجه</th><th>وضعیت</th><th>یادداشت</th></tr></thead><tbody>{(template?.items || []).map(item=>{
            const row=results[`${index}:${item.id}`];const status=qcResultStatus(item,row?.resultValue,row?.status);return <tr key={item.id} data-review-target={`qc-result-${index}-${item.id}`} tabIndex={-1}>
              <td data-label="مشخصه">{item.criterion}</td><td data-label="محدوده / معیار پذیرش">{item.specification}</td><td data-label="نتیجه">{item.resultType==='number'||item.resultType==='text'?<input aria-label={`${item.criterion} نوبت ${index+1}`} required={Boolean(item.isRequired)} type={item.resultType==='number'?'number':'text'} step="any" value={row?.resultValue || ''} onChange={e=>updateResult(index,item,{resultValue:e.currentTarget.value})}/>:<select aria-label={`${item.criterion} نوبت ${index+1}`} required={Boolean(item.isRequired)} value={row?.status || ''} onChange={e=>updateResult(index,item,{status:e.currentTarget.value})}><option value="">نتیجه</option><option value="pass">قبول</option><option value="fail">مردود</option></select>}</td>
              <td data-label="وضعیت">{item.resultType==='text'||(item.resultType==='number' && item.minValue==null && item.maxValue==null)?<select aria-label={`وضعیت ${item.criterion} نوبت ${index+1}`} required={Boolean(item.isRequired)} value={row?.status || ''} onChange={e=>updateResult(index,item,{status:e.currentTarget.value})}><option value="">نتیجه</option><option value="pass">قبول</option><option value="fail">مردود</option></select>:status?<span className={`qc-result-badge ${status}`}>{status==='pass'?'قبول':'مردود'}</span>:'—'}</td>
              <td data-label="یادداشت"><input aria-label={`یادداشت ${item.criterion} نوبت ${index+1}`} value={row?.notes || ''} onChange={e=>updateResult(index,item,{notes:e.currentTarget.value})}/></td></tr>;
          })}</tbody></SortableTable></div>:<p className="muted">پس از تأیید قالب، پارامترهای همین انتخاب در هر نوبت نمایش داده می‌شوند.</p>}{visits.length>1 && <button type="button" onClick={()=>removeVisit(index)}>حذف نوبت {n(index+1)}</button>}</section>)}
          <button type="button" className="secondary" disabled={visits.length>=100} onClick={()=>setVisits(rows=>[...rows,firstVisit()])}>افزودن نوبت بازرسی</button>
          {section==='injection'&&<section className="qc-visit-panel" data-review-target="qc-stops" tabIndex={-1}><h3>توقف‌های خط تزریق</h3>{stops.map((row,index)=><div className="fields four" key={index}><div className="time-field">شروع توقف <Time24Picker label={`شروع توقف ${index+1}`} value={row.start} onChange={value=>setStops(rows=>rows.map((r,i)=>i===index?{...r,start:value}:r))}/></div><div className="time-field">پایان توقف <Time24Picker label={`پایان توقف ${index+1}`} value={row.end} onChange={value=>setStops(rows=>rows.map((r,i)=>i===index?{...r,end:value}:r))}/></div><label>علت توقف<input value={row.reason} maxLength={500} onChange={e=>setStops(rows=>rows.map((r,i)=>i===index?{...r,reason:e.currentTarget.value}:r))}/></label><button type="button" aria-label={`حذف توقف ${index+1}`} onClick={()=>setStops(rows=>rows.filter((_,i)=>i!==index))}>حذف توقف</button></div>)}<button type="button" className="secondary" disabled={stops.length>=30} onClick={()=>setStops(rows=>[...rows,{start:'',end:'',reason:''}])}>افزودن توقف</button>{stops.length>0&&<p>جمع توقف: {stops.reduce((sum,row)=>{try{return sum+validateQcStops([row])[0].duration;}catch{return sum;}},0)} دقیقه</p>}</section>}
          {section==='in_process' && scrap.length>0 && <section data-review-target="qc-scrap" tabIndex={-1}><h3>ضایعات به تفکیک قطعه</h3>{scrap.map((row,index)=><div className="fields three" key={row.label}><label>{row.label}<select required={row.quantity>0} data-searchable-select="true" value={row.catalogItemId} onChange={e=>{const value=e.currentTarget.value;setScrap(rows=>rows.map((r,i)=>i===index?{...r,catalogItemId:value}:r));}}><option value="">تطبیق قطعه با BOM</option>{relatedParts.map(part=><option key={part.catalogItemId} value={part.catalogItemId}>{part.code} - {part.name}</option>)}</select></label><label>تعداد<NumericInput type="number" required min="0" step="1" value={row.quantity} onChange={e=>{const quantity=Number(e.currentTarget.value);setScrap(rows=>rows.map((r,i)=>i===index?{...r,quantity}:r));}}/></label></div>)}<p>جمع ضایعات قطعات: {n(scrap.reduce((sum,row)=>sum+row.quantity,0))}؛ درصد ضایعات بدون مخرج مصرف واقعی محاسبه نمی‌شود.</p></section>}
        </>}
        <div className="fields three"><label>تعداد نمونه سالم<input data-review-target="qc-balance" type="text" inputMode="numeric" required value={healthy} onChange={e=>setHealthy(e.target.value)}/></label><label>تعداد نمونه مردود<input type="text" inputMode="numeric" required value={rejected} onChange={e=>setRejected(e.currentTarget.value)}/></label><label>توضیحات<input name="notes"/></label></div>
        {identity&&sampleSum>0&&qcCount(healthy)!=null&&qcCount(rejected)!=null&&Number(qcCount(healthy))+Number(qcCount(rejected))!==sampleSum&&<p role="alert" className="form-hint">جمع سالم و مردود باید برابر {n(sampleSum)} نمونه باشد؛ هر دو عدد را جداگانه وارد کنید.</p>}
        {section==='in_process'&&selectedReport?.status==='final'&&<p className="form-hint">این فرم نهایی شده است و ثبت جدید نمی‌پذیرد.</p>}
        <div className="qc-form-actions"><p>{reviewIssues.length?`${n(reviewIssues.length)} مورد در راهنمای بالای فرم نیازمند بررسی است.`:"کنترل‌های اولیه کامل است؛ مشخصات را بازبینی و ثبت کنید."}</p><button className="primary" disabled={!template || !identity || partOutOfScope || saving || section==='in_process'&&selectedReport?.status!=='draft'}>{saving?'در حال ذخیره…':section==='in_process'?'ذخیرهٔ این عملیات در پیش‌نویس':'ثبت بازرسی'}</button></div>
        </fieldset>
      </DraftForm>}
      {!data.permissions.canInspect&&<>{error&&<p role="alert" className="form-error">{readableError(error)}</p>}{message&&<p role="status" className="form-success">{message}</p>}</>}
      <article className="panel"><h3>سوابق بازرسی</h3><p className="form-hint">سوابق این بخش به ترتیب تاریخ نمایش داده می‌شوند. برای دیدن موارد قدیمی‌تر «بارگذاری بیشتر» را بزنید.</p>
        {historyRows.map(row=><details key={row.id}><summary>{row.inspectionNo} · {row.productName} · {row.moduleName} · Lot {row.lotNumber || 'ثبت نشده'}</summary>
          {row.invoiceNo&&<p>شماره فاکتور/قبض <bdi>{row.invoiceNo}</bdi></p>}
          <p>کل: {n(row.receivedQty)} · نمونه: {n(row.sampleSize)} · سالم: {n(row.acceptedQty || 0)} · مردود: {n(row.rejectedQty || 0)} · تعمیری: {n(row.repairQty || 0)} · تعمیری اصلاحی: {n(row.repairCorrectedQty || 0)} · شمارنده: {row.batchCounter || '—'}{row.supplierName?` · تأمین‌کننده: ${row.supplierName}`:''}{row.traceReference?.startsWith('qc-source:')?` · مرجع مستقل: ${row.traceReference.slice(10,18)}`:''}</p>
          {row.stopEventsJson && JSON.parse(row.stopEventsJson).map((stop:{start:string;end:string;reason:string;duration:number},i:number)=><p key={i}>توقف {n(i+1)}: {stop.start} تا {stop.end} · {n(stop.duration)} دقیقه · {stop.reason}</p>)}
          <p>نوبت‌های بازرسی: {(row.visits || []).map((v,i)=>`${i+1}: ${v.inspectionDate} ${v.inspectionTime} — ${v.sampleSize} نمونه`).join(" | ")}</p>
          <div className="responsive-table"><SortableTable><thead><tr><th>نوبت</th><th>مشخصه</th><th>نتیجه</th><th>وضعیت</th></tr></thead><tbody>{row.results.map((result,i)=><tr key={i}><td>{result.visitNo==null?'جمع‌بندی قدیمی':n(result.visitNo+1)}</td><td>{result.criterion||result.templateItemId}</td><td>{result.resultValue || '—'}</td><td>{result.status}</td></tr>)}</tbody></SortableTable></div>
          {JSON.parse(row.scrapDetails || '[]').map((s:{catalogItemId:string;partName:string;quantity:number;label:string},i:number)=><p key={i}>{s.label} · {s.partName} · {n(s.quantity)}</p>)}
        </details>)}
        {historyLoading&&<p role="status">در حال دریافت سوابق…</p>}
        {historyError&&<p role="alert" className="form-error">{readableError(historyError)}<button type="button" className="secondary" onClick={()=>void loadHistory(historyCursor)}>تلاش مجدد</button></p>}
        {!historyLoading&&!historyError&&historyRows.length===0&&<p className="form-hint">بازرسی ثبت‌شده‌ای در این بخش پیدا نشد.</p>}
        {historyCursor&&<button type="button" className="secondary" disabled={historyLoading} onClick={()=>void loadHistory(historyCursor)}>بارگذاری بیشتر</button>}
      </article>
    </>}
  </section>;
}
