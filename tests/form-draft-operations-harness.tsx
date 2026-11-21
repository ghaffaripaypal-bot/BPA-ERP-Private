// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic localhost-only fixture; never accesses the live ERP.
import {useState} from 'react';
import {PurchaseReceiptEditor} from '../app/components/purchase-receipt';
import {createRoot} from 'react-dom/client';
import {draftStorageKey} from '../app/lib/form-draft-store.mjs';
import {canonicalPayload,payloadHash} from '../app/lib/operation-payload.mjs';
import {FormDraftProvider,DraftForm} from '../app/components/FormDraft';
import {PurchaseView} from '../app/components/workspaces/PurchaseView';
import {WarehouseView} from '../app/components/workspaces/WarehouseView';
import '../app/globals.css';import '../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),domain=params.get('domain')||'purchase',who=params.get('user')||'draft-user';
const roleTitle='ممیز جامع سامانه',user={id:who,displayName:'آزمون محلی',roleTitle,isActive:1,permissions:['purchase','warehouse','warehouse:out'].map(viewId=>({viewId,roleTitle,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const warehouses=[{id:'W',name:'انبار آزمایشی',code:'WH-TEST',warehouseType:'assembly',isActive:1,keeperUserId:who}];
const catalogItems=[{id:'C',code:'TEST',name:'ماده آزمایشی',baseUnit:'کیلوگرم',isActive:1}];
const items=[{id:'I',warehouseId:'W',catalogItemId:'C',itemName:'ماده آزمایشی',lotNumber:'LOCAL-LOT',currentQty:100,unit:'کیلوگرم'}];
window.__draftPosts=[];window.__draftMode='reject';
const recoveryAction=params.get('action')||'mark-purchased',recoveryId='RECOVER-'+recoveryAction,recoveryScope=recoveryAction==='mark-received'?'purchase:receipt:':'purchase:completion:';
if(domain==='recovery'){
 const slot='bpa-operation:'+await payloadHash(canonicalPayload([who,'/api/purchase-requests',recoveryAction]));sessionStorage.setItem(slot,JSON.stringify({key:'RECOVERY-KEY',hash:'RECOVERY-HASH'}));
 for(const id of [recoveryId,'UNRELATED'])localStorage.setItem(draftStorageKey(who,recoveryScope+id),JSON.stringify({version:1,fields:{lines:{'L-1':{quantity:'3',lotNumber:'LOT'}}},native:{},updatedAt:1}));
}
if(domain==='readonly')localStorage.setItem(draftStorageKey(who,'operations:readonly'),JSON.stringify({version:1,fields:{},native:{authority:{value:'STALE-SERVER-VALUE'},notes:{value:'یادداشت بازیابی'}},updatedAt:1}));
window.fetch=async(input,init={})=>{const path=String(input);
 if(domain==='recovery'&&path.startsWith('/api/operation-requests')){const q=new URL(path,location.origin).searchParams;return Response.json({operation:{scope:q.get('scope'),requestKey:q.get('requestKey'),payloadHash:q.get('payloadHash'),documentId:recoveryId,status:params.get('result')||'committed'}});}
 if(domain==='recovery'&&path.startsWith('/api/purchase-requests?requestId=')){const request={id:recoveryId,requestNo:recoveryId,status:'received',priority:'normal',createdAt:'2026-11-05',requestedByName:'آزمون',items:JSON.stringify([{lineId:'L-1',itemName:'قلم',quantity:10,unit:'عدد',warehouseId:'W'}]),receiptTrackingVersion:1,receiptState:{tracking:'tracked',lines:[{lineId:'L-1',orderedQuantity:10,receivedQuantity:10,remainingQuantity:0}],receipts:[{id:'RECEIPT-1',requestId:recoveryId,receiptNo:'LOCAL-RECEIPT',operationKey:params.has('wrongReceipt')?'UNRELATED-KEY':'RECOVERY-KEY',receivedByUserId:who,receivedByName:'آزمون',receivedAt:'2026-11-05T00:00:00Z',movementDate:'1405/08/14',lines:[]}]}};return Response.json({requests:[request]});}
 if(init.method==='POST'){
 if(!['/api/purchase-requests','/api/warehouses'].includes(path))throw Error('Unexpected local mutation');
 const body=JSON.parse(init.body);window.__draftPosts.push(body);const headers={'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'', 'Idempotency-Status':window.__draftMode==='reject'?'rejected':'committed'};
 if(window.__draftMode==='reject')return Response.json({error:'خطای محلی ثبت؛ فرم حفظ شود.'},{status:422,headers});
 return Response.json({documentId:'LOCAL-P',purchaseRequest:{id:'LOCAL-P',requestNo:'LOCAL-P',status:'pending',items:JSON.stringify(body.items||[])},smsStatus:'not_requested',warehouses,items,movements:[]},{headers});
 }if(path.startsWith('/api/purchase-catalog')){const q=new URL(path,location.origin).searchParams.get('q')||'';const found=catalogItems.filter(item=>item.name.includes(q)||item.code.includes(q)).map(item=>({id:item.id,code:item.code,name:item.name,baseUnit:item.baseUnit}));return Response.json({items:found,nextCursor:null});}
 return Response.json({definitions:[],catalog:catalogItems,products:[],links:[],movements:[],total:0,operations:[]});};
function ReceiptFixture(){const [id,setId]=useState('A'),[remaining,setRemaining]=useState(10);const line={lineId:'L-'+id,itemName:'قلم '+id,quantity:10,unit:'عدد',warehouseId:'W'};const request={id,items:JSON.stringify([line]),status:remaining===10?'purchased':'partially_received',...(remaining===10?{}:{receiptState:{tracking:'tracked',receipts:[],lines:[{lineId:line.lineId,orderedQuantity:10,receivedQuantity:10-remaining,remainingQuantity:remaining}]}})};return <><button type="button" onClick={()=>{setId('A');setRemaining(10);}}>درخواست A</button><button type="button" onClick={()=>{setId('B');setRemaining(10);}}>درخواست B</button><button type="button" onClick={()=>setRemaining(8)}>مانده تازه</button><p data-request-id={id}>{id}</p><PurchaseReceiptEditor request={request} warehouses={warehouses} busy={false} onSubmit={async()=>{}} onCancel={()=>{}}/></>}
const content=domain==='readonly'?<DraftForm draftId="operations:readonly"><label>مانده تازه<input name="authority" readOnly value="CURRENT-SERVER-VALUE"/></label><label>توضیح قابل‌ویرایش<textarea name="notes"/></label></DraftForm>:domain==='recovery'?<PurchaseView currentUser={user} warehouses={warehouses} requests={[]} history={[]} onChanged={async()=>{}}/>:domain==='receipt'?<ReceiptFixture/>:domain==='purchase'?<PurchaseView currentUser={user} warehouses={warehouses} requests={[]} history={[]} initialShowForm initialItems={[{catalogItemId:'C',itemCode:'TEST',itemName:'قطعه آزمایشی',unit:'عدد',quantity:'2'},{catalogItemId:'D',itemCode:'WG',itemName:'ماده وزنی',unit:'کیلوگرم',quantity:'0.5'}]} onChanged={async()=>{}}/>:<WarehouseView currentUser={user} users={[user]} warehouses={warehouses} items={items} catalogItems={catalogItems} movements={[]} workflowRecords={[]} accesses={[]} permissions={{canManage:true,canCreate:true,canImport:true,canMove:true,recordWarehouseIds:['W']}} initialMovementType="out" activeSection="out" onSectionChange={()=>{}} onChanged={()=>{}}/>;
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId={who}><main style={{padding:16}}>{content}</main></FormDraftProvider>);
