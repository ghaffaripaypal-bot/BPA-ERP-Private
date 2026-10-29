// @ts-nocheck -- localhost-only synthetic output; forbids every mutation.
import {createRoot} from 'react-dom/client';
import {ConsumptionVarianceView} from '../../app/page';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const orders=[
 {id:'EMPTY',orderCode:'WO-EMPTY',productName:'محصول بدون تولید',workDate:'1405/08/05',acceptedQty:0,packedQty:0},
 {id:'ACCEPTED',orderCode:'WO-ACCEPTED',productName:'محصول خروجی',workDate:'1405/08/04',acceptedQty:10,packedQty:0},
 {id:'PACKED',orderCode:'WO-PACKED',productName:'محصول بسته',workDate:'1405/08/03',acceptedQty:0,packedQty:7},
].map(o=>({...o,planId:'P',bomRevisionId:'B',bomRevisionNo:1,targetCount:100,responsibleName:'آزمایشی',status:'released',planMonth:'آبان 1405'}));
window.varianceCalls=[];
window.fetch=async(input,init={})=>{
 if(init.method&&init.method!=='GET')throw Error('No fixture mutations');
 const url=new URL(String(input),location.origin);if(url.pathname!=='/api/consumption-variance')throw Error('Unexpected API '+url.pathname);
 const id=url.searchParams.get('orderId')||'ACCEPTED';window.varianceCalls.push(id);
 await new Promise(resolve=>setTimeout(resolve,id==='PACKED'?140:20));
 const order=orders.find(o=>o.id===id);if(!order)return Response.json({error:'دستور تولید پیدا نشد.'},{status:404});
 const rows=Array.from({length:8},(_,i)=>({bomLineId:'L'+i,stage:'assembly',section:'مونتاژ',itemName:'قطعه '+i,itemCode:'PART-'+i,bomQuantity:'2',unit:'عدد',perUnitQty:2,basisQty:order.acceptedQty,standardQty:2*order.acceptedQty,actualQty:20,varianceQty:0,variancePercent:0,actualItemName:'',status:order.acceptedQty?'balanced':'no_basis'}));
 return Response.json({orders,selectedId:id,report:{order,rows,excludedRows:[],summary:{target:100,processed:order.acceptedQty,accepted:order.acceptedQty,productionScrap:0,packed:order.packedQty,packagingScrap:0,balanced:order.acceptedQty?8:0,over:0,under:0,unconfigured:0,noBasis:order.acceptedQty?0:8},generatedAt:'2026-10-29T12:00:00Z'}});
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}><ConsumptionVarianceView/></main>);
