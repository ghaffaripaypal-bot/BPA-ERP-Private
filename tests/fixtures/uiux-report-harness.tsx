// @ts-nocheck -- isolated synthetic records; no production API is called.
import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {LotTraceabilityView,NonconformitiesView,SterileDispatchView,QcInspectionsView,PurchaseView,useUnsavedFormChanges,JalaliDatePicker,PpcView} from '../../app/page';
import {CollectionTable} from '../../app/components/CollectionTable';
import {FinanceAmounts} from '../../app/components/FinanceAmounts';
import {installPersianValidation} from '../../app/lib/ui-feedback.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const scenario=new URLSearchParams(location.search).get('scenario')||'lot';
let calls=0,posts=0;
const user={id:'usr-milad-zamani',roleTitle:'ممیز جامع سامانه',displayName:'ممیز آزمایشی',permissions:[{roleTitle:'ممیز جامع سامانه',viewId:'purchase',canView:1,canRecord:1,canEdit:1,canApprove:1}]};
const templates=Array.from({length:110},(_,i)=>({id:`QCT-${i}`,name:`قالب آزمایشی ${i+1}`,stage:'incoming',productPattern:'قطعه آزمایشی',modulePattern:'',sourceType:'',governanceStatus:'Official Controlled Current',ready:1,productId:'',productFamily:'',isActive:1,isLocked:1,items:Array.from({length:10},(_,j)=>({id:`CRI-${i}-${j}`,templateId:`QCT-${i}`,sortOrder:j,category:'مونتاژ',criterion:`مشخصه ${j+1}`,specification:'طبق اکسل رسمی',resultType:'pass_fail',minValue:null,maxValue:null,unit:'',isRequired:1}))}));
const trace=(lot)=>({requestedLot:lot,relatedLots:[lot],productName:'محصول آزمایشی',events:lot==='NEW'?[{id:'order-local',stage:'برنامه اجرایی',date:'1405/07/21',title:'دستور آزمایشی',detail:'وضعیت pending',quantity:10,unit:'عدد',user:'آزمایشی',lot}]:[],totals:{packed:0,finishedStock:0,dispatched:0},inputs:{injectionMaterials:[],assemblyParts:[],packagingMaterials:[]}});
const ncr={id:'NCR-LOCAL',ncrNo:'NCR-LOCAL',productName:'محصول آزمایشی',lotNumber:'LOT-LOCAL',createdAt:'1405/07/21',sourceType:'assembly',unit:'عدد',rejectedQty:3,status:'awaiting_disposition',reason:'آزمایشی',history:[]};
const purchase={id:'PR-LOCAL',requestNo:'DRK-LOCAL',subject:'خرید آزمایشی',status:'pending',priority:'normal',items:JSON.stringify([{itemName:'قطعه محلی',quantity:4,unit:'عدد',warehouseId:'WH-LOCAL'}]),notes:'',requestedByName:'ثبت‌کننده آزمایشی',createdAt:'1405/07/21'};
window.fetch=async(input,init={})=>{
  const url=String(input);if(!url.startsWith('/api/'))throw Error('External requests forbidden');
  if(init.method==='POST'){posts++;document.body.dataset.posts=String(posts);return new Response(JSON.stringify({error:'Tests never commit records'}),{status:409});}
  if(url.startsWith('/api/production-progress')){await new Promise(resolve=>setTimeout(resolve,650));return scenario==='ppc-error'?Response.json({error:'آمار تولید دریافت نشد.'},{status:503}):Response.json({planTotals:[{planId:'PPC-LOCAL',completed:150,scrap:0,todayCompleted:150}]});}
  if(url.startsWith('/api/lot-traceability')){
    const lot=new URL(url,location.origin).searchParams.get('lot')||'';calls++;await new Promise(resolve=>setTimeout(resolve,lot==='OLD'?550:lot==='NEW'?30:450));
    return Response.json({recentLots:[{lot:'OLD',lastDate:'1405/07/20'},{lot:'NEW',lastDate:'1405/07/21'}],trace:lot?trace(lot):null});
  }
  if(url.startsWith('/api/nonconformities')){await new Promise(resolve=>setTimeout(resolve,800));return Response.json({ncrs:[ncr],people:[],permissions:{canDisposition:false,currentUserId:user.id,canCompleteAny:false}});}
  if(url.startsWith('/api/qc-inspections'))return Response.json({lookups:{catalog:[],products:[],modules:[]},templates,releases:[],inspections:[],personnel:[],permissions:{canInspect:false,canManage:true,canApprove:false,requestScope:''}});
  if(url.startsWith('/api/master-definitions'))return Response.json({definitions:[]});
  if(url.startsWith('/api/admin/roles'))return Response.json({roles:[]});
  return Response.json({items:[],catalog:[],templates:[],history:[]});
};
function Harness(){
  useUnsavedFormChanges();useEffect(()=>installPersianValidation(document),[]);
  const [value,setValue]=useState('');
  const [stockLoading,setStockLoading]=useState(false);
  return <main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}>
    <header><p className="eyebrow">آزمون محلی با دادهٔ ساختگی</p><h1>بازآزمایی گزارش رابط</h1></header>
    {scenario==='lot'&&<LotTraceabilityView/>}
    {scenario.startsWith('ppc')&&<PpcView plans={[{id:'PPC-LOCAL',planCode:'AP-LOCAL',planMonth:'مهر 1405',productName:'تروکار آزمایشی',targetCount:144,startDate:'1405/07/01',dueDate:'1405/07/25',status:'active'}]} orders={[]} injectionPlans={[]} records={[]} products={[]} revisions={[]} lines={[]} items={[]} catalogItems={[]} onNavigate={()=>{}}/>}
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
