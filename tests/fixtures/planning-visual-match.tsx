// Local synthetic data only; no live API, credentials, or business writes.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {PlanningWorkspace} from '../../app/components/PlanningWorkspace';
import {PlanningMaterialOverview} from '../../app/components/PlanningMaterialOverview';
import {ProductionSupplyPanel} from '../../app/components/ProductionSupplyPanel';
import {CollectionTable} from '../../app/components/CollectionTable';
import type {ProductionPlanRecord} from '../../app/components/workspaces/WorkspaceTypes';
import type {PlanShortage} from '../../app/components/ProductionPlanShortage';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/design-system.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const query=new URLSearchParams(location.search),state=query.get('state')||'normal';
const view=query.get('view')==='material-needs'?'material-needs':'plan';
const plans:ProductionPlanRecord[]=Array.from({length:4},(_,index)=>({id:'SYN-PLAN-'+index,planCode:'DEMO-'+(index+1),planBatchCode:'',planMonth:'1405/08',productName:['محصول نمونه الف','محصول نمونه ب','محصول نمونه ج','محصول نمونه د'][index],bomRevisionId:'SYN-REV',bomRevisionNo:2,targetCount:[80,50,200,100][index],startDate:'1405/08/01',dueDate:index===2?'1405/08/25':'1405/08/30',lotNumber:'',priority:'normal',status:'active',notes:'',createdByUserId:'SYN-USER',createdByName:'کاربر نمونه',createdAt:'',productionOrderCount:1}));
const summaries=new Map<string,PlanShortage>(plans.map((plan,index)=>[plan.id,{planId:plan.id,complete:state!=='unknown'&&index!==3,issues:state==='unknown'||index===3?[{reason:'مرجع نسخهٔ ساخت این برنامه کامل نیست.'},{reason:'واحد یک قلم با مرجع ساخت تطبیق ندارد.'}]:[],lines:index===3?[]:[{catalogItemId:'SYN-PART-'+index,itemName:'قطعهٔ نمونه '+(index+1),unit:'عدد',required:plan.targetCount,stock:index===0?100:240,allocated:index===0?50:plan.targetCount,moduleOffset:0,shortage:index===0?30:0}]}]));
const supplyOrders=[{id:'SYN-ORDER',orderCode:'DEMO-ORDER',productName:plans[0].productName,planId:plans[0].id,planMonth:'1405/08',bomRevisionId:'SYN-REV',bomRevisionNo:2,remainingTarget:80,issues:[],lines:[{catalogItemId:'SYN-PART-0',itemCode:'DEMO-PART',itemName:'قطعهٔ مشترک نمونه',unit:'عدد',required:100,moduleOffset:20,rawRequired:80,stock:100,allocated:50,shortage:30,purchaseUncoveredQuantity:20,purchaseEligible:true,lineIds:['SYN-LINE'],openPurchases:[{requestId:'SYN-PURCHASE',requestNo:'DEMO-BUY'}],stockUncertain:state==='unknown'},{catalogItemId:'SYN-PART-1',itemCode:'DEMO-OK',itemName:'قطعهٔ بدون کسری',unit:'عدد',required:10,moduleOffset:0,rawRequired:10,stock:20,allocated:10,shortage:0,purchaseUncoveredQuantity:0,purchaseEligible:false,lineIds:['SYN-LINE-OK']}]}];
window.fetch=async(input,init)=>{
 const method=init?.method||(input instanceof Request?input.method:'GET');
 if(method!=='GET')throw Error('Local fixture blocks writes');
 const url=new URL(input instanceof Request?input.url:String(input),location.href);
 if(url.origin!==location.origin||url.pathname!=='/api/material-needs')throw Error('Local fixture blocks unexpected reads');
 if(state==='loading')return new Promise(()=>{});
 if(state==='error')return Response.json({error:'دریافت محاسبه انجام نشد؛ دوباره تلاش کنید.'},{status:503});
 return Response.json({supplyOrders:state==='empty'?[]:supplyOrders,completeStockScope:true,canEditPriority:false,canCancelOrder:false,canDraftInjection:false,lines:[{id:'SYN-LINE',bomRevisionId:'SYN-REV',section:'مونتاژ نمونه'},{id:'SYN-LINE-OK',bomRevisionId:'SYN-REV',section:'بسته‌بندی نمونه'}]});
};
function Harness(){
 const[scope,setScope]=useState({product:'',month:''}),[notice,setNotice]=useState('');
 const filtered=plans.filter(plan=>(!scope.product||plan.productName===scope.product)&&(!scope.month||plan.planMonth===scope.month));
 return <main style={{padding:'clamp(12px,3vw,28px)',maxWidth:1280,margin:'auto'}}><p className="notice">نمونهٔ محلی برای پذیرش تصویری؛ تمام نام‌ها، کدها و مقدارها ساختگی‌اند. هیچ ثبت واقعی انجام نمی‌شود.</p><PlanningWorkspace view={view} available={['plan','material-needs']} scope={scope} plans={state==='empty'?[]:plans} orders={[]} select={setScope} navigate={next=>{query.set('view',next);location.search=query.toString();}}>
  {view==='plan'?<PlanningMaterialOverview plans={state==='empty'?[]:filtered} summaries={summaries} loading={state==='loading'} error={state==='error'?'دریافت محاسبه انجام نشد؛ دوباره تلاش کنید.':''} today="1405/08/27" Table={CollectionTable} onRetry={()=>location.reload()} renderActions={state==='readonly'?undefined:()=> <button type="button" className="secondary" onClick={()=>setNotice('این نمونه هیچ داده‌ای را تغییر نمی‌دهد.')}>اقدامات برنامه</button>}/>:<ProductionSupplyPanel canCreatePurchase={state!=='readonly'} onOpenPurchase={()=>setNotice('پیش‌نویس محلی انتخاب شد؛ درخواست واقعی ثبت نشده است.')}/>}
 </PlanningWorkspace><p role="status">{notice}</p></main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
