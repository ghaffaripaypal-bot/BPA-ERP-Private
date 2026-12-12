// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- local synthetic transport; no database, SMS or production call.
import {useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges} from '../../app/page';
import {FormDraftProvider} from '../../app/components/FormDraft';
import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import {operationFetch} from '../../app/lib/operation-request.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('mode')||'receive';
const mixed=mode==='consumables';
const user={id:'usr-ghavamzadeh',displayName:'قوام‌زاده آزمایشی',roleTitle:'انباردار',accessResolved:true,permissions:[{viewId:'purchase',canView:1,canRecord:1,canEdit:1,canApprove:1},{viewId:'purchase:receive',canView:1}]};
const items=[{lineId:'LINE-A',itemName:'قطعه الف',quantity:.3,unit:'عدد',...(mixed?{}:{warehouseId:'W'}),supplierName:'تأمین‌کننده آزمایشی'},{itemName:'قطعه ب',quantity:2,unit:'عدد',warehouseId:'W'}];
const original={id:'LOCAL-P',requestNo:'DRK-LOCAL-PUR05',status:'purchased',subject:'دو قلم آزمایشی',items:JSON.stringify(items),warehouseId:mixed?'CONS':'W',receiptTrackingVersion:1,priority:'normal',notes:'اصل درخواست محفوظ',requestedByName:'درخواست‌کننده آزمایشی',requestedByUserId:'OTHER',buyerUserId:'usr-saghian',createdAt:'2026-10-27'};
const makeReceipt=(n,key,lines)=>({id:`R${n}`,requestId:original.id,receiptNo:`RCPT-LOCAL-${n}`,operationKey:key,receivedByUserId:user.id,receivedByName:user.displayName,receivedAt:'2026-10-27 08:00:00',movementDate:'1405/08/05',lines:lines.filter(l=>l.quantity>0).map((l,i)=>({id:`RL-${n}-${i}`,requestLineId:l.lineId,catalogItemId:'',itemCode:'',itemName:l.lineId==='LINE-A'?'قطعه الف':'قطعه ب',unit:'عدد',warehouseId:'W',supplierName:'',lotNumber:l.lotNumber,quantity:l.quantity,quantityText:String(l.quantity),inventoryItemId:`PHYS-${n}-${i}`,movementId:`MOV-${n}-${i}`}))});
const r1=makeReceipt(1,'recovery-key',[{lineId:'LINE-A',quantity:.1,lotNumber:'LOT-FIRST'}]);
const r2=makeReceipt(2,'later-key',[{lineId:'LINE-A',quantity:.2,lotNumber:'LOT-SECOND'},{lineId:'legacy:1',quantity:2,lotNumber:'LOT-B'}]);
const fixtureReceipts=mode==='trace'?[{...r1,invoiceNo:'00127-A'},{...r2,invoiceNo:'۰۰۲۳/ب'}]:[r1,r2];
const state=(receipts)=>({tracking:'tracked',receipts,lines:[{lineId:'LINE-A',orderedQuantity:.3,receivedQuantity:receipts.length===2?.3:receipts.length?.1:0,remainingQuantity:receipts.length===2?0:receipts.length?.2:.3},{lineId:'legacy:1',orderedQuantity:2,receivedQuantity:receipts.length===2?2:0,remainingQuantity:receipts.length===2?0:2}]});
const noteMode=mode==='discrepancy'||mode==='discrepancy-other';
const viewer=noteMode?{...user,id:mode==='discrepancy'?'usr-saghian':'other-buyer',displayName:'مسئول خرید آزمایشی',
 permissions:[{viewId:'purchase',canView:1,canRecord:1},{viewId:'purchase:buy',canView:1}]}:user;
const noteKey='purchase-fixture-discrepancies';
const savedNotes=noteMode?JSON.parse(sessionStorage.getItem(noteKey)||'{}'):{};
const noteReceipts=()=>[r1,makeReceipt(2,'later-key',[{lineId:'LINE-A',quantity:.3,lotNumber:'LOT-SECOND'},{lineId:'legacy:1',quantity:2,lotNumber:'LOT-B'}])].map((receipt,index)=>({
 ...receipt,discrepancies:[{lineId:'LINE-A',itemName:'قطعه الف',unit:'عدد',purchasedQuantityText:'0.3',
  receiptQuantityText:index?'0.3':'0.1',receivedQuantityText:index?'0.4':'0.1',differenceText:index?'0.1':'-0.2',note:savedNotes[receipt.id]??null}],
}));
const noteState=()=>({...state(noteReceipts()),lines:[{lineId:'LINE-A',orderedQuantity:.3,receivedQuantity:.4,remainingQuantity:0},{lineId:'legacy:1',orderedQuantity:2,receivedQuantity:2,remainingQuantity:0}]});
let latest=noteMode?{...original,status:'received',receiptState:noteState()}:['recovery','trace'].includes(mode)?{...original,status:'received',receiptState:state(fixtureReceipts)}:mode==='invalid'?{...original,items:'{}',receiptTrackingVersion:0}:mode==='legacy'?{...original,status:'received',receiptTrackingVersion:0,receiptState:{...state([]),tracking:'legacy_unlinked'}}:{...original,receiptState:state([])};
if(mode==='draft-changed')latest={...original,status:'partially_received',receiptState:state([r1])};
if(mode==='balance'){
 const rows=items.map((item,i)=>({...item,lineId:i?'LINE-B':'LINE-A',itemName:'قطعه الف',catalogItemId:i?'D':'C',itemCode:i?'EC2':'EC1',
  requesterName:i?'انبار آزمایشی':'تولید آزمایشی',quantity:i?2:90,actualPurchaseVersion:1,purchasedQuantity:i?0:100,purchasedOrderQuantities:[],purchasedUnallocatedQuantity:0}));
 const receipts=[40,35].map((quantity,i)=>{
  const receipt=makeReceipt(i+1,'balance-'+i,[{lineId:'LINE-A',quantity,lotNumber:i?'LOT-B':'LOT-A'}]);
  receipt.lines[0].catalogItemId='C';receipt.lines[0].itemCode='EC1';
  return {...receipt,invoiceNo:i?'00128-B':'00127-A'};
 });
 latest={...original,items:JSON.stringify(rows),status:'partially_received',receiptState:{tracking:'tracked',receipts,
  lines:rows.map((row,i)=>({lineId:row.lineId,orderedQuantity:row.quantity,purchasedQuantity:row.purchasedQuantity,receivedQuantity:i?0:75,remainingQuantity:i?0:25}))}};
}
let posts=0;document.body.dataset.posts='0';window.__payloads=[];
window.fetch=async(input,init={})=>{
 const url=String(input);
 if(url.startsWith('/api/master-definitions'))return Response.json({definitions:[]});
 if(url.startsWith('/api/operation-requests')){const q=new URL(url,location.origin).searchParams;return Response.json({operation:{status:'committed',scope:q.get('scope'),requestKey:q.get('requestKey'),payloadHash:q.get('payloadHash'),documentId:original.id}});}
 if(url.startsWith('/api/purchase-requests')&&init.method==='POST'){
  const payload=JSON.parse(init.body),key=new Headers(init.headers).get('Idempotency-Key');
  if(payload.action==='receipt-discrepancy-note'&&mode==='discrepancy'){
   window.__payloads.push(payload);
   savedNotes[payload.receiptId]={comment:payload.comment,revision:payload.revision+1,author:viewer.displayName,createdAt:'2026-10-27 08:15:00'};
   sessionStorage.setItem(noteKey,JSON.stringify(savedNotes));
   latest={...latest,receiptState:noteState()};
   return Response.json({documentId:original.id,purchaseRequest:latest},{headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
  }
  if(payload.action==='report-receipt-discrepancy'){
   window.__lastReported=payload;
   return Response.json({documentId:original.id},{headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
  }
  if(mode==='recovery'){r1.operationKey=key;throw Error('پاسخ محلی قطع شد');}
  if(!payload.receiptLines)throw Error('Expected exact receiptLines DTO');
  posts++;document.body.dataset.posts=String(posts);window.__payloads.push(payload);
  if(mode==='guard-failure')return Response.json({error:'دریافت آزمایشی رد شد؛ پیش‌نویس محفوظ است.'},{status:400,headers:{'Idempotency-Key':key,'Idempotency-Status':'rejected'}});
  const receipt={...makeReceipt(posts,key,payload.receiptLines),invoiceNo:payload.invoiceNo},receipts=[...latest.receiptState.receipts,receipt];
  latest={...latest,status:posts===1?'partially_received':'received',receiptState:state(receipts)};
  return Response.json({documentId:original.id,purchaseRequest:latest,receipt,receiptId:receipt.id,smsStatus:'not_requested',relayRequest:null},{headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
 }
 if(url.startsWith('/api/purchase-requests'))return Response.json({requests:[latest],history:[]});
 throw Error('Unexpected local request '+url);
};

window.__confirmations=[];window.__savedReceipts=[];
function Fixture(){useUnsavedFormChanges();useEffect(()=>{
 const confirm=event=>{const detail=event.detail;if(!detail?.form||typeof detail.complete!=='function')return;detail.handled=true;window.__confirmations.push({quantity:detail.form.querySelector('[name=receiptQuantity_0]')?.value,lot:detail.form.querySelector('[name=receiptLot_0]')?.value});detail.complete(window.confirm('اطلاعات فرم ثبت نشده؛ پیش‌نویس دریافت دور ریخته شود؟'));};
 const saved=event=>{if(event.target?.matches('.purchase-receipt-editor'))window.__savedReceipts.push({dirty:event.target.dataset.bpaUnsaved});};
 window.addEventListener('bpa:confirm-form-context',confirm);document.addEventListener('bpa:form-saved',saved);return()=>{window.removeEventListener('bpa:confirm-form-context',confirm);document.removeEventListener('bpa:form-saved',saved);};
 },[]);const [rows,setRows]=useState([latest]);return <main className="content" style={{padding:16}}><button onClick={()=>setRows([{...original,receiptState:state([])}])}>فهرست قدیمی</button><PurchaseView currentUser={viewer} warehouses={[{id:'W',code:'WH-RAW',name:'انبار آزمایشی',isActive:1},...(mixed?[{id:'CONS',code:'WH-CONS',name:'انبار مصرفی',isActive:1}]:[])]} requests={rows} history={[]} focusRequestId={mode==='trace'||mode==='balance'||noteMode?original.id:''} focusToken={mode==='trace'||mode==='balance'||noteMode?'exact-trace':''} section={['legacy','recovery','trace'].includes(mode)||noteMode?'history':'requests'} onChanged={async()=>{if(noteMode)setRows([latest]);else throw Error('stale list');}}/></main>;}
async function boot(){if(mode==='recovery')await operationFetch('/api/purchase-requests',{method:'POST',body:JSON.stringify({action:'mark-received',id:original.id,receiptLines:[{lineId:'LINE-A',quantity:.1,lotNumber:'LOT-FIRST'}]})},user.id).catch(()=>{});
createRoot(document.getElementById('root')!).render(mode.startsWith('draft-')?<FormDraftProvider userId={viewer.id}><Fixture/></FormDraftProvider>:<Fixture/>);}
void boot();
