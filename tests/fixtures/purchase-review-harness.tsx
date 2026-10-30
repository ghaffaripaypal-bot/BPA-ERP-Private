// @ts-nocheck -- synthetic local fixture; never sends a production request or SMS.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges} from '../../app/page';
import {PurchaseView} from '../../app/components/workspaces/WorkspaceViews';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const actor=new URLSearchParams(location.search).get('actor')||'usr-milad-zamani';
const warehouse={id:'LOCAL-W',name:'انبار آزمایشی',code:'LOCAL',isActive:1,warehouseType:'raw'};
const initial={id:'REVIEW-LOCAL',requestNo:'DRK-2026-123456',status:actor==='usr-milad-zamani'?'pending':'under_review',subject:'قطعه آزمایشی',warehouseId:warehouse.id,items:JSON.stringify([{itemName:'قطعه آزمایشی',quantity:4,unit:'عدد',warehouseId:warehouse.id}]),priority:'normal',notes:'یادداشت اولیه',requestedByUserId:actor==='usr-milad-zamani'?'REQUESTER':actor,requestedByName:'همکار آزمایشی',createdAt:'2026-10-24',approvedByName:'',approvedAt:''};
let current={...initial};window.__purchaseWrites=[];window.__stalePurchaseReads=false;
window.fetch=async(input,init={})=>{
 const url=String(input);
 if(url.startsWith('/api/master-definitions'))return Response.json({definitions:[{id:'UNIT',category:'unit',name:'عدد',isActive:1,sortOrder:0}]});
 if(url.startsWith('/api/operation-requests'))return Response.json({operation:{status:'unknown'}});
 if(url==='/api/purchase-requests'&&init.method==='POST'){
  const body=JSON.parse(String(init.body));window.__purchaseWrites.push(body);const key=new Headers(init.headers).get('Idempotency-Key');
  if(!key)throw Error('Missing operation identity');
  if(body.action==='edit-request')current={...current,items:JSON.stringify(body.items),notes:body.notes};
  else current={...current,status:body.action==='under-review'?'under_review':body.action==='approve'?'approved':'rejected'};
  return Response.json({documentId:current.id,purchaseRequest:current,smsStatus:'not_requested'},{headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
 }
 throw Error('Unexpected local request: '+url);
};
function Fixture(){
 useUnsavedFormChanges();const [rows,setRows]=useState([{...initial}]);
 const user={id:actor,displayName:'کاربر آزمایشی',roleTitle:actor==='usr-milad-zamani'?'ممیز جامع سامانه':'نقش آزمایشی',permissions:[{viewId:'purchase',canView:1,canRecord:1,canEdit:1,canApprove:1}]};
 return <main className="content" style={{padding:16}}><button onClick={()=>setRows([{...initial}])}>فهرست قدیمی</button><PurchaseView currentUser={user} warehouses={[warehouse]} requests={rows} history={[]} onChanged={async()=>setRows([{...(window.__stalePurchaseReads?initial:current)}])}/></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
