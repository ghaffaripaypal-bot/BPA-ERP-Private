// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- localhost-only synthetic output; forbids every mutation.
import {createRoot} from 'react-dom/client';
import {ConsumptionVarianceView} from '../../app/components/workspaces/ConsumptionVarianceView';
import {tableSearchText} from '../../app/lib/ui-feedback.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const orders=[
 {id:'EMPTY',orderCode:'WO-EMPTY',productName:'محصول بدون تولید',workDate:'1405/08/05',acceptedQty:0,packedQty:0},
 {id:'ACCEPTED',orderCode:'WO-ACCEPTED',productName:'محصول خروجی',workDate:'1405/08/04',acceptedQty:10,packedQty:0},
 {id:'PACKED',orderCode:'WO-PACKED',productName:'محصول بسته',workDate:'1405/08/03',acceptedQty:0,packedQty:7},
].map(o=>({...o,planId:'P',bomRevisionId:'B',bomRevisionNo:1,targetCount:100,responsibleName:'آزمایشی',status:'released',planMonth:'آبان 1405'}));
if(new URLSearchParams(location.search).has('long'))orders.push(...Array.from({length:80},(_,i)=>({...orders[1],id:'LONG-'+i,orderCode:'WO-LONG-'+i,productName:'محصول فهرست بلند '+i})));
window.varianceCalls=[];
const scope=new URLSearchParams(location.search).get('orders');
if(scope==='none')orders.length=0;
if(scope==='without-output')orders.length=1;
window.varianceOrderSearches=[];
// Test-only completion evidence; no response payload, delay or product behavior changes.
window.varianceOrderSearchResponses=[];
let orderSearchFailures=new URLSearchParams(location.search).has('searchErrorOnce')?1:0;
window.fetch=async(input,init={})=>{
 if(init.method&&init.method!=='GET')throw Error('No fixture mutations');
 const url=new URL(String(input),location.origin);if(url.pathname!=='/api/consumption-variance')throw Error('Unexpected API '+url.pathname);
 if(url.searchParams.get('ordersOnly')==='1'){
  const requestIndex=window.varianceOrderSearches.push(url.search);const q=tableSearchText(url.searchParams.get('q')||''),outputOnly=url.searchParams.get('outputOnly')!=='0';
  if(orderSearchFailures-->0){const response=Response.json({error:'خطای آزمایشی جستجوی دستورها'},{status:503});window.varianceOrderSearchResponses.push({requestIndex,ok:response.ok,status:response.status,count:0});return response;}
  const matches=orders.filter(o=>(!outputOnly||o.acceptedQty>0||o.packedQty>0)&&tableSearchText(`${o.orderCode} ${o.productName} ${o.workDate}`).includes(q));
  const start=Number(url.searchParams.get('cursor')||0),page=matches.slice(start,start+50);await new Promise(r=>setTimeout(r,20));const response=Response.json({orders:page,nextCursor:start+50<matches.length?String(start+50):null});window.varianceOrderSearchResponses.push({requestIndex,ok:response.ok,status:response.status,count:page.length});return response;
 }
 const id=url.searchParams.get('orderId')||orders.find(o=>o.acceptedQty>0||o.packedQty>0)?.id||'';window.varianceCalls.push(id);
 await new Promise(resolve=>setTimeout(resolve,id==='PACKED'?140:20));
 if(!id)return Response.json({orders,selectedId:'',report:null});
 const order=orders.find(o=>o.id===id);if(!order)return Response.json({error:'دستور تولید پیدا نشد.'},{status:404});
 const rows=Array.from({length:8},(_,i)=>({bomLineId:'L'+i,stage:'assembly',section:'مونتاژ',itemName:'قطعه '+i,itemCode:'PART-'+i,bomQuantity:'2',unit:'عدد',perUnitQty:2,basisQty:order.acceptedQty,standardQty:2*order.acceptedQty,actualQty:20,varianceQty:0,variancePercent:0,actualItemName:'',status:order.acceptedQty?'balanced':'no_basis'}));
 const sourceDetails=new URLSearchParams(location.search).get('sourceDetails');
 const hasUnknown=Boolean(order.acceptedQty&&sourceDetails);
 if(hasUnknown){
  const requests=sourceDetails==='permitted' ? [
   {kind:'request',quantity:12,unit:'عدد',documentLabel:'REQ-SYNTHETIC',href:'/?view=cleanroom-requests&cleanroom=REQ-SYNTHETIC'},
   {kind:'request',quantity:-2,unit:'عدد'},
  ] : [{kind:'request',quantity:null,unit:'',restricted:true}];
  Object.assign(rows[0],{status:'unknown_actual',standardQty:null,quantityError:'مقدار BOM قابل خواندن نیست.',actualQty:null,varianceQty:null,variancePercent:null,actualUnknownReason:'provenance',actualSources:[
   {kind:'receipt',quantity:100,unit:'عدد'},
   ...requests,
  ]});
 }
 return Response.json({orders:orders.slice(0,50),selectedId:id,report:{order,rows,excludedRows:[],summary:{target:100,processed:order.acceptedQty,accepted:order.acceptedQty,productionScrap:0,packed:order.packedQty,packagingScrap:0,balanced:order.acceptedQty?(hasUnknown?7:8):0,over:0,under:0,unconfigured:0,noBasis:order.acceptedQty?0:8},generatedAt:'2026-10-29T12:00:00Z'}});
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}><ConsumptionVarianceView/></main>);
