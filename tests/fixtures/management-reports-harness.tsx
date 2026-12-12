// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic, localhost-only fixture. Never touches real records.
import {createRoot} from 'react-dom/client';
import {ManagementReportsView} from '../../app/components/workspaces/ManagementReportsView';
import {ProductionPerformanceReviewView} from '../../app/components/workspaces/ProductionPerformanceReviewView';
import {ProductionPlan} from '../../app/components/workspaces/ProductionPlan';
import '../../app/globals.css';import '../../app/release-theme.css';
import {scopeFromLocation} from '../../app/lib/report-plan-scope-client.mjs';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),tab=params.get('report')||'production';
const reviewRecords=[{id:'R1',operatorName:'پرسنل الف',productName:'محصول الف',moduleName:'آزمایشی',workDate:'1405/07/21',actualMinutes:120,healthyCount:10,performanceMinPerHour:3,performanceMaxPerHour:6,performanceState:'pending_supervisor'},{id:'R2',operatorName:'پرسنل ب',productName:'محصول ب',moduleName:'آزمایشی',workDate:'1405/06/20',actualMinutes:120,healthyCount:9,performanceMinPerHour:3,performanceMaxPerHour:6,performanceState:'approved'}];
if(params.has('reviewReported')){
 reviewRecords.push(
  {id:'REVIEW-OPEN',operatorName:'ثبت بدون استاندارد',productName:'محصول الف',moduleName:'مرحله فاقد استاندارد',activityType:'production',workDate:'1405/07/21',actualMinutes:params.has('unknownTime')?null:90,healthyCount:18,performanceMinPerHour:0,performanceMaxPerHour:0,performanceState:'not_applicable'},
  {id:'REVIEW-TEAM',operatorName:'نفر اصلی',productName:'محصول الف',moduleName:'مرحله گروهی',activityType:'production',workDate:'1405/07/21',actualMinutes:60,healthyCount:30,performanceMinPerHour:0,performanceMaxPerHour:0,performanceState:'not_applicable',helpers:[{personnelId:'HELPER',name:'همکار کمکی',actualMinutes:30}]},
  {id:'REVIEW-SUPPORT',operatorName:'همکار خدمات',productName:'',moduleName:'پاکسازی',activityType:'support',workDate:'1405/07/21',actualMinutes:40,healthyCount:0,performanceMinPerHour:0,performanceMaxPerHour:0,performanceState:'not_applicable'}
 );
}
if(params.has('weighted')){
 const base={operatorUserId:'A',operatorPersonnelId:'A',operatorName:'اپراتور آزمایشی',workDate:'1405/09/01',activityType:'production',downtimeMinutes:0,performanceState:'approved',revision:4,laborShiftStart:'07:00',laborShiftEnd:'15:00',laborShiftBreak:0};
 const first={...base,id:'W1',moduleName:'مرحله اول',productName:'محصول الف',startTime:'07:00',endTime:'09:00',actualMinutes:120,healthyCount:220,performanceMinPerHour:100,performanceMaxPerHour:100};
 const second={...base,id:'W2',moduleName:'مرحله دوم',productName:'محصول ب',startTime:'09:00',endTime:'15:00',actualMinutes:360,healthyCount:108,performanceMinPerHour:20,performanceMaxPerHour:20};
 const shift={...first,workDate:'1405/09/02',laborShiftEnd:'17:00',laborShiftBreak:90,actualMinutes:300,healthyCount:425};
 reviewRecords.splice(0,reviewRecords.length,first,
   ...Array.from({length:99},(_,i)=>({...first,id:'OLD'+i,operatorPersonnelId:'B',operatorUserId:'B',workDate:'1405/08/30',performanceState:'pending_supervisor'})),
   second,{...shift,id:'W3',endTime:'12:00',performanceState:'pending_supervisor'},
   {...shift,id:'W4',productName:'محصول ب',startTime:'12:00',endTime:'17:00',performanceMinPerHour:0,performanceMaxPerHour:0,performanceState:'not_applicable'});
}
const rateManager={id:'LOCAL',roleTitle:'معاونت تولید',accessResolved:true,permissions:['admin','admin:system-owner','factory-manager','module','reports','performance'].map(viewId=>({viewId,canView:1}))};
const history=[{effectiveFrom:'1405/08/01',minPerHour:120,maxPerHour:130,actorName:'مدیر نمونه',createdAt:'2026-10-10T12:00:00Z',revision:1}];
if(params.has('rates')){
 const entry={...reviewRecords[0],moduleName:'مرحله مشترک',healthyCount:228,performanceMinPerHour:110,performanceMaxPerHour:120};
 reviewRecords.splice(0,reviewRecords.length,
  {...entry,id:'BEFORE',workDate:'1405/08/30',performanceMinPerHour:120,performanceMaxPerHour:130},
  {...entry,id:'AFTER'},
  {...entry,id:'PENDING',startTime:'09:00',endTime:'11:00',performanceState:'pending_supervisor'},
  {...entry,id:'UNRATED',startTime:'11:00',endTime:'13:00',productName:'محصول ب',performanceState:'not_applicable',performanceMinPerHour:0,performanceMaxPerHour:0});
}
window.reportCalls=[];
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin);window.reportCalls.push(url.pathname+url.search);
 if(params.has('weighted')&&url.pathname==='/api/module-records'){
  if(params.has('rates')&&url.searchParams.has('rateHistory')){
   const products=['محصول الف','محصول ب'];
   if(init.method==='POST'){
    const body=JSON.parse(init.body);
    window.localRate={body,key:new Headers(init.headers).get('Idempotency-Key')};
    if(params.has('stale') && body.expectedRateIdentity!=='replacement')return Response.json({error:'سابقه تغییر کرده است.',code:'MODULE_RATE_STALE'},{status:409});
    history.push({...body,actorName:'مدیر دوم',createdAt:'2026-11-11T12:00:00Z',revision:2});
    return Response.json({ok:true});
   }
   const product=url.searchParams.get('productName');
   return Response.json({products,modules:product?[{label:'مرحله مشترک',rateIdentity:params.has('stale')&&window.localRate?'replacement':'first-stage',history:product===products[0]?history:[]}]:[]});
  }
  if(init.method==='POST'){window.localReview=JSON.parse(init.body);return Response.json({ok:true});}
  const offset=url.searchParams.has('cursor')?100:0;
  return Response.json({records:reviewRecords.slice(offset,offset+100).map(row=>({...row,operatorPersonnelNumber:row.operatorPersonnelId==='A'?'0012':'0023'})),nextCursor:offset?null:'weighted-page2'});
 }
 if(init.method&&init.method!=='GET')throw Error('Fixture forbids mutations');
 await new Promise(r=>setTimeout(r,180));
 if(params.has('error'))return Response.json({error:'دریافت داده آزمایشی رد شد.'},{status:403});
 const plan={id:'P1',planCode:'AP1',productName:'محصول الف',targetCount:50,startDate:'1405/07/01',dueDate:'1405/07/30',status:'active'};
 if(url.pathname==='/api/production-kpis')return Response.json({scope:scopeFromLocation(url.search),as_of_date:'1405/08/05',complete:true,cohort_complete:true,totals_basis:'known_selected_plans',plan_count:1,target:50,produced:22,produced_in_period:22,overdue:{plan_count:0},plans:[{id:'P1',plan_code:'AP1',product_name:'محصول الف',product_id:'PRODUCT',period:scopeFromLocation(url.search).period,target:50,produced:22,produced_in_period:22,today_produced:0,scrap:3,overdue:false}],product_options:[{id:'PRODUCT',name:'محصول الف'}],issues:[],definitions:{target:'هدف برنامه‌های فعال دامنه',produced:'خروج اعلامی تجمعی',produced_in_period:'تولید در ماه دامنه',scrap:'ضایعات تجمعی',today_produced:'امروز تهران'}});
 if(url.pathname==='/api/production-plans')return Response.json({plans:[plan]});
 if(url.pathname==='/api/workflow-records'&&tab==='cleanroom'){
  const all=[...Array.from({length:125},(_,i)=>({id:'C'+i,revision:i===0?2:0,productionOrderId:'ORDER-'+i,workOrderCode:'CODE-'+i,planId:i%2?'P1':'OLD-PLAN',productName:i%2?'تروکار ۱۰':'استپلر',formType:'production',workDate:'1405/07/21',acceptedCount:10,repairedCount:2,operationDetails:JSON.stringify({lotNumber:'LOT-'+i}),result:'pending_qc'})),{id:'VOID',productName:'تروکار ۱۰',formType:'production',workDate:'1405/07/21',acceptedCount:496,result:'cancelled'},{id:'INJ',formType:'injection',workDate:'1405/07/21',acceptedCount:999}];
  const offset=url.searchParams.has('cursor')?100:0;return Response.json({records:all.slice(offset,offset+100),nextCursor:offset?null:'cleanroom-page2'});
 }
 if(url.pathname==='/api/workflow-records')return Response.json({records:[{id:'W1',planId:'P1',productName:'محصول الف',formType:tab==='injection'?'injection':'production',workDate:'1405/07/21',acceptedCount:20,repairedCount:2,scrapCount:3,result:'passed'}],nextCursor:null});
 if(url.pathname==='/api/production-progress')return Response.json({orders:[],totalOrders:0,limit:200,unassigned:[]});
 if(url.pathname==='/api/module-records')return Response.json({records:params.has('identity')?[
  {id:'I1',operatorUserId:'A',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'همنام',productName:'محصول الف',workDate:'1405/07/21',actualMinutes:60,healthyCount:10,helpers:[{personnelId:'B',verifiedPersonnelId:'B',verifiedPersonnelNumber:'0023',name:'همنام',actualMinutes:30}]},
  {id:'I2',operatorUserId:'A',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'نام قبلی',productName:'محصول الف',workDate:'1405/07/21',actualMinutes:120,healthyCount:20,helpers:[]},
  {id:'I3',operatorName:'همنام',productName:'محصول الف',workDate:'1405/07/21',actualMinutes:20,healthyCount:30,helpers:[]}
 ]:params.has('team')?[
  {id:'TEAM',operatorUserId:'A',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'نفر اصلی',productName:'محصول الف',moduleName:'ماژول الف',workDate:'1405/07/21',actualMinutes:600,healthyCount:1250,performanceMinPerHour:3,performanceMaxPerHour:6,performanceState:'pending_supervisor',helpers:[{personnelId:'B',verifiedPersonnelId:'B',verifiedPersonnelNumber:'0023',name:'نفر کمکی',actualMinutes:450}]},
  {id:'OTHER',operatorName:'اپراتور دیگر',productName:'محصول ب',moduleName:'ماژول ب',workDate:'1405/07/21',actualMinutes:60,healthyCount:10,performanceMinPerHour:3,performanceMaxPerHour:6,performanceState:'pending_supervisor'},
  {id:'SUPPORT',operatorUserId:'A',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'نفر اصلی',activityType:'support',activityName:'پاکسازی',productName:'',operationDetails:JSON.stringify({supportWork:{productName:'محصول الف'}}),workDate:'1405/07/21',actualMinutes:1,helpers:[]},
  {id:'SUPPORT-B',operatorUserId:'A',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'نفر اصلی',activityType:'support',activityName:'پاکسازی',productName:'',operationDetails:JSON.stringify({supportWork:{productName:'محصول ب'}}),workDate:'1405/07/21',actualMinutes:120,helpers:[]},
  {id:'SUPPORT-UNKNOWN',operatorUserId:'A',operatorPersonnelId:'A',operatorPersonnelNumber:'0012',operatorName:'نفر اصلی',activityType:'support',activityName:'پاکسازی',productName:'',operationDetails:'{}',workDate:'1405/07/21',actualMinutes:180,helpers:[]}
 ]:Array.from({length:73},(_,i)=>({id:'M'+i,operatorUserId:'U'+i,operatorPersonnelId:'U'+i,operatorName:'پرسنل '+i,productName:i%2?'محصول الف':'محصول ب',workDate:'1405/07/21',actualMinutes:120,healthyCount:10,performanceMinPerHour:3,performanceMaxPerHour:6,performanceState:'pending_supervisor'})),nextCursor:null});
 if(url.pathname==='/api/audit-log')return Response.json({events:Array.from({length:120},(_,i)=>({id:'A'+i,area:'daily-reports',action:'review',summary:'ارزیابی '+i,createdByName:'ممیز',entityId:'TEST-'+i,createdAt:'2026-10-19 09:30:00'})),nextCursor:null});
 if(url.pathname==='/api/warehouses')return Response.json({items:params.has('signed')?[-1,0,2,null].map((currentQty,i)=>({id:'SIGNED-'+i,itemName:['منفی معلوم','صفر معلوم','مثبت معلوم','نامعلوم'][i],lotNumber:'SYN-'+i,currentQty,minQty:3,reorderQty:10,unit:'عدد'})):[{id:'I1',itemName:'قطعه',currentQty:2,minQty:5,reorderQty:10,unit:'عدد'}],warehouses:[],movements:[],total:0});
 if(url.pathname==='/api/purchase-requests')return Response.json({requests:[{id:'PR1',subject:'خرید الف',status:'approved',createdAt:'2026-10-19'}],nextCursor:null});
 if(url.pathname==='/api/injection-material-requests')return Response.json({requests:[{id:'MAT1',requestNo:'MAT-1',requestDate:'1405/07/21',partName:'قطعه مستقل',requestedKg:5,deliveredKg:5,consumedKg:2}],nextCursor:null});
 if(url.pathname==='/api/qc-inspections')return Response.json({inspections:[{id:'QC1',inspectionNo:'QC-LOCAL',stage:'incoming',productName:'محصول الف',moduleName:'ورودی',lotNumber:'LOT-LOCAL',productionDate:'1405/07/21',sampleSize:3,acceptedQty:2,rejectedQty:1,result:'fail'}],nextCursor:null});
 if(url.pathname==='/api/nonconformities')return Response.json({ncrs:params.has('ncr')?[
   'closed_disposed','closed_released','closed','scrapped','reopened','awaiting_reinspection'
  ].map((status,i)=>({id:'NCR-'+i,productName:'محصول الف',createdAt:'1405/07/21',status})):[],nextCursor:null});
 throw Error('Unexpected local API: '+url.pathname);
};
const rawFixtureFetch=window.fetch;
window.fetch=async(...args)=>{const response=await rawFixtureFetch(...args);if(!params.has('empty')&&!params.has('unknown'))return response;const data=await response.json();
 if(params.has('empty')){for(const key of Object.keys(data))if(Array.isArray(data[key]))data[key]=[];if('target'in data){data.plan_count=0;data.target=0;data.produced=0;data.produced_in_period=0;}}
 if(params.has('unknown')){for(const key of ['records','inspections','items','requests'])for(const row of data[key]||[]){for(const field of ['acceptedCount','repairedCount','scrapCount','acceptedQty','rejectedQty','actualMinutes','healthyCount','performanceMinPerHour','performanceMaxPerHour','currentQty','deliveredKg','consumedKg'])if(field in row)row[field]=null;}if('target'in data){data.target=null;for(const p of data.plans||[])p.target=null;}}
 return Response.json(data,{status:response.status});};
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}>{params.get('view')==='plan'?<ProductionPlan currentUser={{id:'usr-milad-zamani',roleTitle:'مدیر کارخانه',accessResolved:true,permissions:[{viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1},{viewId:'plan:monthly',canView:1,canRecord:1,canEdit:1,canApprove:1}]}} plans={[{id:'P1',planCode:'AP1',productName:'محصول الف',targetCount:50,status:'active',startDate:'1405/07/01',dueDate:'1405/07/30'},{id:'OTHER',planCode:'OTHER-CODE',productName:'نباید انتخاب شود',status:'active'}]} products={[]} revisions={[]} loading={false} loadError="" onChanged={async()=>{}} onRetry={()=>{}}/>:params.has('review')?<ProductionPerformanceReviewView records={reviewRecords} currentUser={{id:'LOCAL',permissions:params.has('weighted')?[{viewId:'module',canView:1},{viewId:'performance',canView:1,canApprove:1}]:[],roleTitle:params.has('reviewReported')?'سرپرست تولید':'مشاهده'}} onChanged={async()=>{}} recordsLoadError={params.has('reviewLoadError')?'خطای آزمایشی دریافت ثبت‌ها':''} canLoadRecords={!params.has('reviewDenied')}/>:<ManagementReportsView currentUser={params.has('rateManager')?rateManager:{id:'usr-milad-zamani',roleTitle:'مدیر کارخانه',accessResolved:true,permissions:[{viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1},{viewId:'plan:monthly',canView:1,canRecord:1,canEdit:1,canApprove:1}]}} initialTab={tab} records={[]} plans={[]} workflowRecords={[]} items={[]} movements={[]} purchaseRequests={[]} warehouses={[]}/>}</main>);
