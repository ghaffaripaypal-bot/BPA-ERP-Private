// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic local fixture; never sends a production request or SMS.
import {createRoot} from 'react-dom/client';
import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('mode')||'create';
const warehouse={id:'LOCAL-W',name:'انبار مواد اولیه',code:'LOCAL',isActive:1,warehouseType:'raw'};
const requesters=[{id:'usr-sara',name:'سارا احمدی'},{id:'usr-reza',name:'رضا کریمی'}];
const items=[
 {catalogItemId:'C',itemCode:'EC1',lineId:'LINE-1',itemName:'گرانول پلیمری',unit:'کیلوگرم',quantity:12,description:'',warehouseId:warehouse.id,supplierName:'',requesterUserId:'usr-sara',requesterName:'سارا احمدی'},
 {catalogItemId:'D',itemCode:'EC2',lineId:'LINE-2',itemName:'بوش برنجی',unit:'عدد',quantity:40,description:'',warehouseId:warehouse.id,supplierName:'',requesterUserId:'usr-reza',requesterName:'رضا کریمی'},
 // A historical line without requester stays empty and readable.
 {freeTextVersion:1,lineId:'LINE-3',itemName:'قطعهٔ قدیمی',unit:'عدد',quantity:5,description:'',warehouseId:warehouse.id,supplierName:''},
];
const purchase={id:'PR-LOCAL-1',requestNo:'DRK-2026-000001',status:'purchased',subject:'خرید سه قلم آزمون',warehouseId:warehouse.id,supplierName:'',priority:'normal',items:JSON.stringify(items),notes:'',approvalComment:'',attachmentUrl:'',attachmentName:'',attachmentType:'',attachmentData:'',requestedByUserId:'usr-milad-zamani',requestedByName:'سرپرست خرید',approvedByName:'مدیر کارخانه',approvedAt:'2026-11-01',buyerUserId:'usr-saghian',buyerName:'مسئول خرید',purchasedAt:'2026-11-02',receivedAt:'',receiptTrackingVersion:1,createdAt:'2026-11-01'};
window.__requesterPosts=[];
window.fetch=async(input,init={})=>{
 const url=String(input);
 if(url.startsWith('/api/purchase-requests?requesters=1'))return Response.json({requesters});
 if(url.startsWith('/api/master-definitions'))return Response.json({definitions:[{id:'UNIT',category:'unit',name:'عدد',isActive:1,sortOrder:0},{id:'UNIT2',category:'unit',name:'کیلوگرم',isActive:1,sortOrder:1}]});
 if(url.startsWith('/api/operation-requests'))return Response.json({operation:{status:'unknown'}});
 if(url.startsWith('/api/purchase-requests')&&init.method==='POST'){
  const body=JSON.parse(String(init.body));window.__requesterPosts.push(body);
  return Response.json({documentId:purchase.id,purchaseRequest:{...purchase,items:JSON.stringify(body.items)},smsStatus:'not_requested'},{headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'LOCAL','Idempotency-Status':'committed'}});
 }
 if(url.startsWith('/api/purchase-requests'))return Response.json({requesters,requests:[]});
 return Response.json({definitions:[]});
};
const user={id:'usr-ghavamzadeh',displayName:'انباردار آزمایشی',roleTitle:'انباردار کل',isActive:1,accessResolved:true,permissions:[
 {viewId:'purchase',canView:1,canRecord:1,canEdit:1,canApprove:0},
 {viewId:'purchase:receive',canView:1},
]};
const initialItems=[
 {catalogItemId:'C',itemCode:'EC1',itemName:'گرانول پلیمری',unit:'کیلوگرم',quantity:12},
 {catalogItemId:'D',itemCode:'EC2',itemName:'بوش برنجی',unit:'عدد',quantity:40,requesterUserId:'usr-sara',requesterName:'سارا احمدی'},
];
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}>
 <PurchaseView currentUser={user} warehouses={[warehouse]} requests={mode==='create'?[]:[purchase]} history={[]}
  focusRequestId={mode==='create'?'':purchase.id} focusToken={mode==='create'?'':'local-focus'}
  initialShowForm={mode==='create'} initialItems={mode==='create'?initialItems:[]} onChanged={async()=>{}}/>
</main>);
