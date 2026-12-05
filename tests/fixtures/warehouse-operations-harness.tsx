import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CleanroomRequestsView} from '../../app/components/workspaces/CleanroomRequestsView';
import {TransfersView} from '../../app/components/workspaces/TransfersView';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),scenario=params.get('scenario')||'transfer';
const modelKey='warehouse-operations-fixture';let mode='lost-after',posts=0;
const rawRequest=scenario==='raw-request',rawDelivery=scenario==='raw-delivery'||scenario==='rework-delivery';
const reworkDelivery=scenario==='rework-delivery';
if(rawRequest||rawDelivery)mode='success';
window.fetch=async(input,options={})=>{
 const target=String(input),model=JSON.parse(sessionStorage.getItem(modelKey)||'{}');
 if(target.startsWith('/api/warehouse-transfers?')){
  const query=new URL(target,location.origin).searchParams;
  if(query.get('rawParts')==='1')return Response.json({items:query.get('sourceCode')==='WH-REWORK'
    ? [{id:'REWORK-PIN-LOT',itemName:'قطعه دمونتاژی آزمایشی',itemCode:'REWORK-TEST',lotNumber:'EXTERNAL-LOT'}]
    : [{id:'RAW-PIN-LOT',itemName:'پین آزمایشی',itemCode:'PIN-TEST',lotNumber:'LOT-TEST-9'}]});
 }
 if(target==='/api/purchase-cleanroom-custody')return Response.json({rows:[]});
 if(target.startsWith('/api/operation-requests')){
  const identity=options.method==='POST'?JSON.parse(String(options.body)):Object.fromEntries(new URL(target,location.origin).searchParams);
  if(options.method==='POST'&&!model[identity.requestKey]){model[identity.requestKey]={status:'cancelled',documentId:''};sessionStorage.setItem(modelKey,JSON.stringify(model));}
  return Response.json({operation:{...identity,...(model[identity.requestKey]||{status:'unknown',documentId:''})}});
 }
 if(options.method==='POST'){
  posts++;document.getElementById('fixture-posts')!.textContent=String(posts);
  const key=new Headers(options.headers).get('Idempotency-Key')!;
  const payload=JSON.parse(String(options.body));document.getElementById('fixture-payload')!.textContent=JSON.stringify(payload,null,2);
  if(mode!=='lost-before'){model[key]={status:'committed',documentId:payload.id||payload.requestId||'LOCAL-DOCUMENT'};sessionStorage.setItem(modelKey,JSON.stringify(model));}
  if(mode!=='success')throw Error('قطع پاسخ شبکه در آزمون محلی');
  return Response.json({documentId:model[key].documentId},{headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
 }
 return Response.json({});
};
const warehouses=[{id:'SRC',code:'WH-CLEAN',name:'کلین‌روم آزمایشی',warehouseType:'cleanroom',isActive:1,keeperUserId:'TEST',keeperName:'آزمایشی'},{id:'DST',code:'WH-ASSEMBLY',name:'مونتاژ آزمایشی',warehouseType:'assembly',isActive:1,keeperUserId:'TEST',keeperName:'آزمایشی'}];
const item={id:'ITEM',warehouseId:'SRC',itemName:'قطعه آزمایشی',unit:'عدد',currentQty:100,minQty:0,reorderQty:0,supplier:'',lotNumber:'TEST-LOT',barcode:'',itemCategory:'',catalogItemId:'',lastMovementAt:'1405/06/21'};
const transfer={id:'TR-LOCAL',transferNo:'HVL-LOCAL',status:'requested',sourceWarehouseId:'SRC',targetWarehouseId:'DST',sourceWarehouseName:'کلین‌روم آزمایشی',targetWarehouseName:'مونتاژ آزمایشی',itemId:'ITEM',itemName:item.itemName,unit:'عدد',quantity:7,lotNumber:'TEST-LOT',requestedByName:'آزمایشی',requestedAt:'1405/06/21',qcStatus:'not_required',qcByName:'',qcComment:'',qcAt:'',supplier:'',notes:'',dispatchedByName:'',receivedByName:'',dispatchedAt:'',receivedAt:''};
const rawTransfer={...transfer,id:'TR-RAW-TEST',transferNo:'HVL-CR-TEST',isRawPartsRequest:true,sourceWarehouseId:'RAW',
 sourceWarehouseName:'انبار مواد اولیه',targetWarehouseId:'CLEAN',targetWarehouseName:'انبار کلین‌روم',
 itemId:'RAW-PIN-LOT',itemName:'پین آزمایشی',lotNumber:'LOT-TEST-9',notes:'توضیح آزمایشی واحدی'};
const reworkTransfer={...rawTransfer,id:'TR-REWORK-TEST',sourceWarehouseId:'REWORK',sourceWarehouseName:'دمونتاژی',
 itemId:'REWORK-PIN-LOT',itemName:'قطعه دمونتاژی آزمایشی',lotNumber:'EXTERNAL-LOT'};
const request={id:'CRQ-LOCAL',requestNo:'CR-LOCAL',productName:'درخواست عمومی',orderCode:'',neededDate:'1405/06/21',productionOrderId:'',bomRevisionId:'',bomRevisionNo:0,cleanroomWarehouseId:'SRC',requestedByUserId:'LOCAL-CREATE',createdAt:'',requestedByName:'درخواست‌کننده آزمایشی',completedByName:'',completedAt:'',notes:'داده محلی',status:'requested',lines:[{id:'LINE',requestId:'CRQ-LOCAL',bomLineId:'ITEM',section:'موجودی کلین‌روم',itemName:item.itemName,itemCode:'',unit:'عدد',perProductQty:0,requestedQty:0,deliveredQty:0,consumedQty:0,inventoryItemId:'',lotNumber:'',updatedAt:''}]};
function Harness(){
 const [network,setNetwork]=useState(mode),[refreshes,setRefreshes]=useState(0);
 const roleTitle=scenario==='request'?'سرپرست تولید':'سرپرست انبارها';
 const user={id:rawRequest?'usr-vahedi':rawDelivery?'usr-ghavamzadeh':'LOCAL-'+scenario,username:'local',displayName:'کاربر آزمایشی',roleTitle,email:'',mobile:'',isActive:1,permissions:['transfer','cleanroom-requests'].map(viewId=>({roleTitle,viewId,canView:1,canRecord:1,canEdit:0,canApprove:1}))};
 return <main style={{maxWidth:1200,margin:'auto',padding:16}}><h1>آزمون محلی انبار — داده ساختگی</h1>
 <label>وضعیت شبکه<select aria-label="وضعیت شبکه" value={network} onChange={e=>{mode=e.target.value;setNetwork(mode);}}><option value="lost-after">قطع پاسخ پس از ثبت</option><option value="lost-before">قطع پیش از ثبت</option><option value="success">پاسخ موفق</option></select></label>
 <p>تعداد ارسال: <b id="fixture-posts">{posts}</b> · تازه‌شدن فهرست: {refreshes}</p>
 {scenario==='transfer'||rawRequest||rawDelivery?<TransfersView {...({currentUser:user,warehouses,items:[item],
  transfers:rawDelivery?[{...(reworkDelivery?reworkTransfer:rawTransfer),status:refreshes?'received':'requested'}]:rawRequest?[]:[transfer],releases:[],
  permissions:{recordWarehouseIds:rawDelivery?['RAW']:rawRequest?[]:['SRC'],approveWarehouseIds:['DST'],canQc:false,
   canRequestRawParts:rawRequest,canDeliverRawParts:rawDelivery,
   rawPartsSources:rawRequest?[{code:'WH-RAW',name:'انبار مواد اولیه'},{code:'WH-REWORK',name:'دمونتاژی'}]:[],
   rawPartsDeliveryWarehouseIds:rawDelivery?[reworkDelivery?'REWORK':'RAW']:[]},
  onChanged:async()=>setRefreshes(n=>n+1)} as Parameters<typeof TransfersView>[0])}/>:<CleanroomRequestsView {...({canDeliver:true,currentUser:user,products:[],revisions:[],bomLines:[],orders:[],cleanroomStock:[item],requests:[request],history:[],onChanged:async()=>setRefreshes(n=>n+1)} as Parameters<typeof CleanroomRequestsView>[0])}/>}
 <details><summary>داده درخواست آزمایشی</summary><pre dir="ltr" id="fixture-payload" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}/></details></main>;
}
createRoot(document.getElementById('root')!).render(params.has('mobile')?<iframe title="نمای موبایل انبار" src={'/tests/fixtures/warehouse-operations.html?scenario='+scenario} style={{width:390,height:950,border:'1px solid #ccc'}}/>:<Harness/>);
