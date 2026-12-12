// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- isolated synthetic records; no production API is called.
import {Suspense,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges,JalaliDatePicker} from '../../app/page';
import {LotTraceabilityView} from '../../app/components/workspaces/LotTraceabilityView';
import {NonconformitiesView} from '../../app/components/workspaces/NonconformitiesView';
import {SterileDispatchView} from '../../app/components/workspaces/SterileDispatchView';
import {QcInspectionsView} from '../../app/components/workspaces/QcInspectionsView';
import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import {PpcView} from '../../app/components/workspaces/PpcView';
import {InjectionWeeklyView} from '../../app/components/workspaces/InjectionWeeklyView';
import {CollectionTable} from '../../app/components/CollectionTable';
import {InjectionBatchForm} from '../../app/components/InjectionBatchForm';
import {FinanceAmounts} from '../../app/components/FinanceAmounts';
import {installPersianValidation} from '../../app/lib/ui-feedback.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
import {scopeFromLocation} from '../../app/lib/report-plan-scope-client.mjs';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const scenario=new URLSearchParams(location.search).get('scenario')||'lot';
let posts=0;
const user={id:'usr-milad-zamani',roleTitle:'ممیز جامع سامانه',displayName:'ممیز آزمایشی',accessResolved:true,permissions:[{roleTitle:'ممیز جامع سامانه',viewId:'purchase',canView:1,canRecord:1,canEdit:1,canApprove:1},{roleTitle:'ممیز جامع سامانه',viewId:'purchase:decision',canView:1,canRecord:1,canEdit:1,canApprove:1},{roleTitle:'ممیز جامع سامانه',viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1},{roleTitle:'ممیز جامع سامانه',viewId:'plan:monthly',canView:1,canRecord:1,canEdit:1,canApprove:1}]};
const templates=Array.from({length:110},(_,i)=>({id:`QCT-${i}`,name:`قالب آزمایشی ${i+1}`,stage:'incoming',productPattern:'قطعه آزمایشی',modulePattern:'',sourceType:'',governanceStatus:'Official Controlled Current',ready:1,productId:'',productFamily:'',isActive:1,isLocked:1,items:Array.from({length:10},(_,j)=>({id:`CRI-${i}-${j}`,templateId:`QCT-${i}`,sortOrder:j,category:'مونتاژ',criterion:`مشخصه ${j+1}`,specification:'طبق اکسل رسمی',resultType:'pass_fail',minValue:null,maxValue:null,unit:'',isRequired:1}))}));
const injectionBatchPlans=[2,1].map(n=>({id:'INJ-'+n,batchId:'BATCH-LOCAL',batchRowNo:n,weekLabel:'هفته آزمون',partName:'قطعه '+n,productName:'قطعه '+n,targetCount:100,machineCode:'TEST-M1',moldCode:'TEST-'+n,replacementMoldCode:'',materialName:'ABS',colorName:'',startDate:'1405/07/21',endDate:'1405/07/27',status:'pending_approval',announcedByName:'آزمایشی',createdAt:'1405/07/21'}));
const trace=(lot)=>({requestedLot:lot,relatedLots:[lot],productName:'محصول آزمایشی',events:lot==='NEW'?[{id:'order-local',stage:'برنامه اجرایی',date:'1405/07/21',title:'دستور آزمایشی',detail:'وضعیت pending',quantity:10,unit:'عدد',user:'آزمایشی',lot}]:[],totals:{packed:0,finishedStock:0,dispatched:0},inputs:{injectionMaterials:[],assemblyParts:[],packagingMaterials:[]}});
const ncr={id:'NCR-LOCAL',ncrNo:'NCR-LOCAL',productName:'محصول آزمایشی',lotNumber:'LOT-LOCAL',createdAt:'1405/07/21',sourceType:'assembly',unit:'عدد',rejectedQty:3,status:'awaiting_disposition',reason:'آزمایشی',history:[]};
const purchase={id:'PR-LOCAL',requestNo:'DRK-LOCAL',subject:'خرید آزمایشی',status:'pending',priority:'normal',items:JSON.stringify([{itemName:'قطعه محلی',quantity:4,unit:'عدد',warehouseId:'WH-LOCAL'}]),notes:'',requestedByName:'ثبت‌کننده آزمایشی',createdAt:'1405/07/21'};
window.fetch=async(input,init={})=>{
  const url=new URL(String(input),location.origin).pathname+new URL(String(input),location.origin).search;if(!url.startsWith('/api/'))throw Error('External requests forbidden');
  if(url.startsWith('/api/injection-weekly-plans')&&init.method==='POST'){
   const body=JSON.parse(init.body);document.body.dataset.batchPayload=JSON.stringify(body);posts++;document.body.dataset.posts=String(posts);
   const key=new Headers(init.headers).get('Idempotency-Key');if(scenario==='injection-failure')return Response.json({error:'بازهٔ تاریخ معتبر نیست.'},{status:400,headers:{'Idempotency-Key':key,'Idempotency-Status':'rejected'}});
   return Response.json({ok:true,batchId:'LOCAL-BATCH',documentId:'LOCAL-ROW',plans:body.action==='approve'?injectionBatchPlans.filter(p=>p.id===body.id).map(p=>({...p,status:'approved'})):body.lines,capacity:{exceeded:false}},{status:201,headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
  }

  if(init.method==='POST'){posts++;document.body.dataset.posts=String(posts);return new Response(JSON.stringify({error:'Tests never commit records'}),{status:409});}
  if(url.startsWith('/api/production-progress')){await new Promise(resolve=>setTimeout(resolve,650));return scenario==='ppc-error'?Response.json({error:'آمار تولید دریافت نشد.'},{status:503}):Response.json({planTotals:[{planId:'PPC-LOCAL',completed:150,scrap:0,todayCompleted:150}]});}
  if(url.startsWith('/api/production-kpis')){await new Promise(resolve=>setTimeout(resolve,650));if(scenario==='ppc-error')return Response.json({error:'آمار تولید دریافت نشد.'},{status:503});const scope=scopeFromLocation(new URL(url,location.origin).search);return Response.json({scope,as_of_date:'1405/08/05',complete:true,cohort_complete:true,totals_basis:'known_selected_plans',plan_count:1,target:144,produced:150,produced_in_period:150,overdue:{plan_count:0},plans:[{id:'PPC-LOCAL',plan_code:'PPC-LOCAL',product_name:'محصول آزمایشی',product_id:'LOCAL',period:scope.period,overdue:false,target:144,produced:150,produced_in_period:150,today_produced:150,scrap:0}],product_options:[{id:'LOCAL',name:'محصول آزمایشی'}],issues:[],definitions:{target:'هدف برنامه',produced:'خروج اعلامی تجمعی',produced_in_period:'تولید ماه',today_produced:'تولید امروز',scrap:'ضایعات'}});}
  if(url.startsWith('/api/lot-traceability')){
    const lot=new URL(url,location.origin).searchParams.get('lot')||'';await new Promise(resolve=>setTimeout(resolve,lot==='OLD'?550:lot==='NEW'?30:450));
    return Response.json({recentLots:[{lot:'OLD',lastDate:'1405/07/20'},{lot:'NEW',lastDate:'1405/07/21'}],trace:lot?trace(lot):null});
  }
  if(url.startsWith('/api/nonconformities?register=history'))return Response.json({history:ncr.history,nextCursor:null});
  if(url.startsWith('/api/nonconformities')){await new Promise(resolve=>setTimeout(resolve,800));return Response.json({ncrs:new URLSearchParams(location.search).has('legacy')?
   ['closed_disposed','closed_released','closed','scrapped','reopened','awaiting_reinspection'].map((status,i)=>({...ncr,status,id:'NCR-'+i,ncrNo:'NCR-'+i})):[ncr],people:[],permissions:{canDisposition:false,currentUserId:user.id,canCompleteAny:false}});}
  if(url.startsWith('/api/qc-inspections'))return Response.json({lookups:{catalog:[],products:[],modules:[]},templates,releases:[],inspections:[],personnel:[],permissions:{canInspect:false,canManage:true,canApprove:false,requestScope:''}});
  if(url.startsWith('/api/master-definitions'))return Response.json({definitions:[]});
  if(url.startsWith('/api/admin/roles'))return Response.json({roles:[]});
  return Response.json({items:[],catalog:[],templates:[],history:[]});
};
function Harness(){
  useUnsavedFormChanges();useEffect(()=>installPersianValidation(document),[]);
  const [value,setValue]=useState('');
  const [stockLoading,setStockLoading]=useState(false);const [batchBusy,setBatchBusy]=useState(false);
  return <main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}>
    <header><p className="eyebrow">آزمون محلی با دادهٔ ساختگی</p><h1>بازآزمایی گزارش رابط</h1></header>
    {scenario==='lot'&&<LotTraceabilityView/>}
    {scenario==='injection-approval'&&<InjectionWeeklyView currentUser={{id:'usr-yazdan',displayName:'یزدان آزمایشی',roleTitle:'سرپرست تولید',permissions:[{viewId:'injection-plan',canView:1,canRecord:0,canEdit:0,canApprove:1},{viewId:'injection-plan:review',canView:1,canRecord:0,canEdit:0,canApprove:0}]}} notices={injectionBatchPlans} records={[]} initialTab="schedule" onTabChange={()=>{}} onChanged={()=>new Promise(()=>{})} loading={false} loadError="" recordsLoading={false} recordsError="" canViewRecords={false} focusRecordId="INJ-1"/>}

    {['injection','injection-failure'].includes(scenario)&&<InjectionBatchForm userId="LOCAL-INJECTION" machines={['TEST-M1','TEST-M2']} molds={[['TEST-A','قطعه الف'],['TEST-B','قطعه ب'],['TEST-C','قطعه ج']]} materials={['ABS','PC']} colors={['آبی','قرمز']} busy={batchBusy} setBusy={setBatchBusy} onChanged={()=>new Promise(()=>{})} DatePicker={JalaliDatePicker} defaultDate="1405/07/21"/>}

    {scenario.startsWith('ppc')&&<Suspense fallback={null}><PpcView currentUser={user} plans={[{id:'PPC-LOCAL',planCode:'AP-LOCAL',planMonth:'مهر 1405',productName:'تروکار آزمایشی',targetCount:144,startDate:'1405/07/01',dueDate:'1405/07/25',status:'active'}]} orders={[]} injectionPlans={[]} records={[]} products={[]} revisions={[]} lines={[]} items={[]} catalogItems={[]} onNavigate={()=>{}}/></Suspense>}
    {scenario==='input'&&<form><label>ورودی کنترل‌شده<input aria-label="ورودی کنترل‌شده" value={value} onChange={e=>setValue(e.currentTarget.value)}/></label></form>}
    {scenario==='ncr'&&<NonconformitiesView onChanged={async()=>{}}/>}
    {scenario==='sterile-draft'&&<><button id="refresh-stock" type="button" onClick={()=>{setStockLoading(true);setTimeout(()=>setStockLoading(false),250);}}>تازه‌سازی موجودی محلی</button><SterileDispatchView currentUser={user} items={[{id:'ITEM-LOCAL',itemName:'محصول آزمایشی',currentQty:10,unit:'عدد',lotNumber:'LOT-LOCAL'}]} dispatches={[]} canCreate={true} loading={stockLoading} onChanged={async()=>{}}/></>}
    {scenario==='sterile'&&<SterileDispatchView currentUser={user} items={[]} dispatches={[]} canCreate={false} loading={false} loadError="مجوز مشاهدهٔ خروج استریل برای این حساب فعال نیست." onRetry={async()=>{}} onChanged={async()=>{}}/>}
    {scenario==='table'&&<div className="responsive-table"><CollectionTable label="قطعات آزمایشی"><thead><tr><th>ردیف</th><th>قطعه</th><th>تعداد</th></tr></thead><tbody>{Array.from({length:89},(_,i)=><tr key={i}><td>{(i+1).toLocaleString('fa-IR')}</td><td>{i===88?'قطعه خاص کریمی':'قطعه آزمایشی'}</td><td>{(i+1).toLocaleString('fa-IR')}</td></tr>)}</tbody></CollectionTable></div>}
    {scenario==='qc'&&<QcInspectionsView workspaceMode="definitions" products={[]} revisions={[]} bomLines={[]} onChanged={async()=>{}}/>}
    {scenario==='purchase'&&<PurchaseView currentUser={user} warehouses={[{id:'WH-LOCAL',name:'انبار محلی',isActive:1}]} requests={[purchase,{...purchase,id:'PR-A',requestNo:'DRK-A',requestedByName:'آیدا آزمایشی'},{...purchase,id:'PR-Z',requestNo:'DRK-Z',requestedByName:'زهرا آزمایشی'}]} history={[]} section="requests" onChanged={async()=>{}}/>}
    {scenario==='date'&&<form id="date-form" onSubmit={e=>{e.preventDefault();document.body.dataset.datePayload=JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));}}><JalaliDatePicker label="تاریخ آزمایشی" name="date" required defaultValue="1405/07/21"/><button type="submit">کنترل تاریخ</button></form>}
    {scenario==='finance'&&<form id="amount-form"><FinanceAmounts/><button type="submit">ثبت محلی</button></form>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
