// Synthetic localhost fixture; all network reads are handled here; no business writes.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ProductionSupplyPanel} from '../../app/components/ProductionSupplyPanel';
import {PlanningWorkspace} from '../../app/components/PlanningWorkspace';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const unknown=new URLSearchParams(location.search).has('unknown');
const legacy=new URLSearchParams(location.search).has('legacy');
const orders=[{id:'SYN-ORDER',orderCode:'DT-TEST',productName:'محصول آزمایشی الف',bomRevisionId:'R-TEST',bomRevisionNo:2,remainingTarget:80,planId:'SYN-PLAN',issues:[],lines:[
 {catalogItemId:'SYN-PART',itemCode:'PART-TEST',itemName:'قطعهٔ آزمایشی مشترک',unit:'عدد',required:100,moduleOffset:20,rawRequired:80,stock:100,allocated:50,shortage:30,purchaseUncoveredQuantity:legacy?null:20,purchaseEligible:!legacy,purchaseCoverageUncertain:legacy,purchaseCoverageLegacyBlocked:legacy,lineIds:['L-TEST'],openPurchases:[{requestId:'SYN-PURCHASE',requestNo:'BUY-TEST'}],stockUncertain:unknown},
 {catalogItemId:'SYN-OK',itemCode:'OK-TEST',itemName:'قطعهٔ بدون کسری',unit:'عدد',required:10,moduleOffset:0,rawRequired:10,stock:20,allocated:10,shortage:0,purchaseUncoveredQuantity:0,purchaseEligible:false,lineIds:['L-OK']},
]}];
window.fetch=async(input,init)=>{
 if(init?.method&&init.method!=='GET')throw Error('Fixture blocks writes');
 if(String(input)!=='/api/material-needs')throw Error('Unexpected fixture read');
 return Response.json({supplyOrders:orders,completeStockScope:true,canEditPriority:false,canCancelOrder:false,lines:[{id:'L-TEST',bomRevisionId:'R-TEST',section:'مونتاژ آزمایشی'},{id:'L-OK',bomRevisionId:'R-TEST',section:'بسته‌بندی آزمایشی'}]});
};
function Harness(){
 const[scope,setScope]=useState({product:'',month:''}),[draft,setDraft]=useState<unknown[]>([]);
 return <main style={{padding:16,maxWidth:1280,margin:'auto'}}><p>نمونهٔ آزمایشی رابط؛ همهٔ نام‌ها و مقدارها ساختگی‌اند.</p><PlanningWorkspace view="material-needs" available={['material-needs']} scope={scope} plans={[]} orders={[]} navigate={()=>{}} select={setScope}><ProductionSupplyPanel canCreatePurchase onOpenPurchase={setDraft}/></PlanningWorkspace><output aria-label="پیش‌نویس خرید آزمایشی">{draft.length>0?JSON.stringify(draft):''}</output></main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
