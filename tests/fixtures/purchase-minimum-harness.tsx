// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck — synthetic localhost fixture; no live writes.
import{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {MinimumPurchasePanel} from '../../app/components/MinimumPurchasePanel';
import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local only');
window.__minimumWrites=[];
const row={known:true,catalogItemId:'C',itemCode:'EC1',itemName:'قطعه مرجع',unit:'عدد',warehouseId:'W',warehouseName:'انبار یک',minimumQuantity:10,availableQuantity:2,openPurchaseQuantity:2,quantity:6,eligible:true,reason:'',minimumSource:{warehouseId:'W',basis:'LOCAL-SNAPSHOT'}};
window.fetch=async(input,init)=>{
 if(init?.method==='POST'){
  if(String(input)!=='/api/purchase-requests')throw Error('Unexpected mutation');
  const body=JSON.parse(init.body);window.__minimumWrites.push(body);
  return Response.json({purchaseRequest:{id:'P',requestNo:'TEST',status:'pending',items:JSON.stringify(body.items)},smsStatus:'not_requested'},{status:201,headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key'),'Idempotency-Status':'committed'}});
 }
 if(String(input)==='/api/purchase-minimum')return Response.json({rows:[row,{...row,warehouseId:'W2',warehouseName:'انبار دو',minimumSource:{...row.minimumSource,warehouseId:'W2'}}]});
 return Response.json({definitions:[],movements:[]});
};
const roleTitle='انباردار کل',user={id:'usr-ghavamzadeh',displayName:'آزمون',roleTitle,isActive:1,permissions:[{viewId:'purchase',roleTitle,canView:1,canRecord:1,canEdit:1}]};
function App(){const [draft,setDraft]=useState(null);return <main style={{padding:16,maxWidth:'100%'}}>{draft?<PurchaseView currentUser={user} warehouses={[{id:'W',name:'انبار یک',isActive:1}]} requests={[]} history={[]} initialShowForm initialItems={draft} onChanged={async()=>{}}/>:<MinimumPurchasePanel onOpenPurchase={setDraft}/>}</main>}
createRoot(document.getElementById('root')).render(<App/>);
