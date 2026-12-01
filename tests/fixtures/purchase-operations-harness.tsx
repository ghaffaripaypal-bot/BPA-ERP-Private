import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import {InventoryCountsView} from '../../app/components/workspaces/InventoryCountsView';
import {NotificationCenter} from '../../app/components/NotificationCenter';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),scenario=params.get('scenario')||'purchase';
const modelKey='purchase-operations-fixture';let posts=0,downloads=0,network='lost-after';
const warehouse={id:'WH-LOCAL',name:'انبار آزمایشی',code:'WH-LOCAL',warehouseType:'raw',isActive:1,keeperUserId:'LOCAL-TEST',keeperName:'آزمایشی'};
const request={id:'PR-LOCAL',requestNo:'DRK-LOCAL',subject:'خرید آزمایشی با پیوست',status:'pending',warehouseId:warehouse.id,supplierName:'',priority:'normal',items:JSON.stringify([{itemName:'قطعه آزمایشی',quantity:4,unit:'عدد',warehouseId:warehouse.id,attachmentData:'r2:attachments/purchase/test',attachmentName:'مشخصات خرید.txt',description:''}]),notes:'',attachmentUrl:'',attachmentData:'',attachmentName:'',attachmentType:'',requestedByUserId:'LOCAL-TEST',requestedByName:'درخواست‌کننده آزمایشی',approvedByName:'',approvedByUserId:'',approvedAt:'',approvalComment:'',buyerUserId:'',buyerName:'',purchasedAt:'',receivedAt:'',createdAt:'1405/06/21'};
const count={id:'IC-LOCAL',countNo:'IC-LOCAL',warehouseId:warehouse.id,warehouseName:warehouse.name,countDate:'1405/06/21',status:'draft',notes:''};
const line={id:'ICL-LOCAL',countId:count.id,inventoryItemId:'ITEM-LOCAL',itemName:'قطعه آزمایشی',barcode:'',lotNumber:'LOT-LOCAL',unit:'عدد',systemQty:100,actualQty:null,varianceQty:0,notes:''};
const countData=()=>({counts:[count],lines:[line],history:[],permissions:{recordWarehouseIds:[warehouse.id],approveWarehouseIds:[warehouse.id]}});
window.fetch=async(input,init={})=>{
 const url=String(input);
 if(url.startsWith('/api/files')){downloads++;document.querySelector('#fixture-downloads')!.textContent=String(downloads);return new Response('BPA test attachment',{headers:{'Content-Type':'text/plain'}});}
 if(url.startsWith('/api/operation-requests')){
   const identity=init.method==='POST'?JSON.parse(String(init.body)):Object.fromEntries(new URL(url,location.origin).searchParams);
   const model=JSON.parse(sessionStorage.getItem(modelKey)||'{}');
   if(init.method==='POST'&&!model[identity.requestKey]){model[identity.requestKey]={status:'cancelled',documentId:''};sessionStorage.setItem(modelKey,JSON.stringify(model));}
   return Response.json({operation:{...identity,...(model[identity.requestKey]||{status:'unknown',documentId:''})}});
 }
 if(init.method==='POST'){
   posts++;document.querySelector('#fixture-posts')!.textContent=String(posts);
   const body=JSON.parse(String(init.body)),key=new Headers(init.headers).get('Idempotency-Key')||'',model=JSON.parse(sessionStorage.getItem(modelKey)||'{}');
   const documentId=url.includes('inventory-counts')?'IC-LOCAL':'PR-LOCAL';
   if(network!=='lost-before'){model[key]={status:'committed',documentId};sessionStorage.setItem(modelKey,JSON.stringify(model));}
   document.querySelector('#fixture-payload')!.textContent=JSON.stringify(body,null,2);
   if(network!=='success')throw Error('پاسخ آزمایشی دریافت نشد.');
   return Response.json({...countData(),documentId},{headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
 }
 if(url.includes('inventory-counts'))return Response.json(countData());
 return Response.json({definitions:[{id:'UNIT',category:'unit',name:'عدد',isActive:1,sortOrder:0}]});
};
function Harness(){
 const [open,setOpen]=useState(false),[section,setSection]=useState('requests'),[mode,setMode]=useState(network),[menu,setMenu]=useState(false);
 const auditRole=scenario==='audit-role',receiverRole=scenario==='receiver-role';
 const roleTitle=section==='new'?'انباردار کل':auditRole?'ممیز جامع سامانه':receiverRole?'انباردار کلین‌روم':'مدیر آزمایشی',user={id:section==='new'?'usr-ghavamzadeh':auditRole?'usr-milad-zamani':receiverRole?'usr-ghavamzadeh':'LOCAL-TEST',username:'local',email:'',mobile:'',isActive:1,displayName:'مدیر آزمایشی',roleTitle,accessResolved:receiverRole,permissions:['purchase','inventory-counts',...(receiverRole?['purchase:receive']:[])].map(viewId=>({roleTitle,viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
 const fixtureRequests=(auditRole||receiverRole)?[request,{...request,id:'PR-PURCHASED',requestNo:'DRK-PURCHASED',subject:'خرید منتظر تحویل آزمایشی',status:'purchased'},{...request,id:'PR-REJECTED',requestNo:'DRK-REJECTED',subject:'درخواست ردشده آزمایشی',status:'rejected'}]:[request];
 return <div><header className={`topbar ${open?'notifications-open':''}`}><button type="button" aria-label="منو" onClick={()=>{setOpen(false);setMenu(!menu);}}>☰</button><b>آزمون محلی</b><NotificationCenter open={open} onClose={()=>setOpen(false)} onToggle={()=>{setMenu(false);setOpen(!open);}} notices={Array.from({length:16},(_,i)=>({id:String(i),title:'تأیید درخواست خرید',detail:'درخواست آزمایشی خرید با توضیحات طولانی و چند قلم کالا',createdAt:'1405/06/21',isRead:i!==0}))} onRead={()=>setOpen(false)} onReadAll={()=>{}} formatDate={value=>value}/></header>
 {menu&&<p role="status">منو باز است</p>}
 <div style={{padding:12}}><label>وضعیت شبکه<select value={mode} onChange={e=>{network=e.target.value;setMode(network);}}><option value="lost-after">قطع پاسخ پس از ثبت</option><option value="lost-before">قطع قبل از ثبت</option><option value="success">پاسخ موفق</option></select></label><p>ارسال: <b id="fixture-posts">{posts}</b> · دریافت پیوست: <b id="fixture-downloads">{downloads}</b></p></div>
 <nav className="workspace-subnav"><button onClick={()=>setSection('requests')}>درخواست‌ها</button><button onClick={()=>setSection('new')}>درخواست جدید</button><button onClick={()=>setSection('history')}>تاریخچه و آرشیو</button></nav>
 <main style={{padding:16}}>{scenario==='count'?<InventoryCountsView {...({currentUser:user,warehouses:[warehouse],onChanged:async()=>{}} as Parameters<typeof InventoryCountsView>[0])}/>:<PurchaseView {...({currentUser:user,warehouses:[warehouse],requests:fixtureRequests,history:[],section,initialShowForm:section==='new',onChanged:async()=>{}} as Parameters<typeof PurchaseView>[0])}/>}<pre id="fixture-payload" dir="ltr" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}/></main>
 </div>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
