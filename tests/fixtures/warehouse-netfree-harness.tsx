// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic localhost fixture, no business writes.
import{useState}from'react';import{createRoot}from'react-dom/client';import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import'../../app/globals.css';import'../../app/release-theme.css';import'../../app/appearance.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const roleTitle='ممیز جامع سامانه',user={id:'test-user',displayName:'آزمون',roleTitle,isActive:1,permissions:['warehouse','warehouse:out'].map(viewId=>({viewId,roleTitle,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const warehouses=[{id:'A',code:'WH-ASSEMBLY',name:'انبار آزمایشی',isActive:1,warehouseType:'assembly',keeperUserId:user.id},{id:'B',code:'TEST-B',name:'انبار دوم',isActive:1,warehouseType:'raw',keeperUserId:user.id}];
const catalogItems=[{id:'C',code:'TEST',name:'ماده آزمایشی',baseUnit:'کیلوگرم',isActive:1,category:'آزمایشی'}];
const items=[['I1','LOT-A',5.5],['I2','LOT-B',2.25]].map(([id,lotNumber,currentQty])=>({id,lotNumber,currentQty,warehouseId:'A',catalogItemId:'C',itemName:'ماده آزمایشی',unit:'کیلوگرم',minQty:0,reorderQty:0}));
window.fetch=async(input,init)=>{if(init?.method&&init.method!=='GET')throw Error('Fixture forbids business writes');return Response.json(String(input).startsWith('/api/catalog-identities')?{catalog:catalogItems,products:[],links:[],canEdit:false}:{definitions:[],movements:[],total:0});};
const project=(free=2,unknown=false)=>[...items.map((i,n)=>({...i,currentQty:n?7:3,outboundAvailability:{status:unknown?'unknown':'known',reason:unknown?'واحد مرجع نامشخص است.':'',physicalQty:n?7:3,pooledOnHandQty:10,pooledReservedQty:10-free,pooledAvailableQty:free,maxOutboundQty:Math.min(n?7:3,free)}})),{...items[0],id:'I3',warehouseId:'B',lotNumber:'LOT-C',currentQty:9,outboundAvailability:{status:'known',reason:'',physicalQty:9,pooledOnHandQty:9,pooledReservedQty:0,pooledAvailableQty:9,maxOutboundQty:9}}];
let postCount=0;
const originalFetch=window.fetch;
window.fetch=async(input,init)=>{
 if(init?.method==='POST'){
  window.__posts=++postCount;
  return Response.json(window.__movementConflict||{error:'رزرو تازه؛ موجودی آزاد کافی نیست.'},{status:409,headers:window.__movementConflict?{'X-BPA-Diagnostic-Id':'bf73771f-1799-4e4e-ac69-88179ca92db0'}:undefined});
 }
 if(window.__movementConflict&&String(input)==='/api/warehouses?section=out'){
  window.__stockReads=(window.__stockReads||0)+1;
  return Response.json({items:project(0.25)});
 }
 return originalFetch(input,init);
};
function Harness(){const [rows,setRows]=useState(project());return <><button id="refresh-fixture" onClick={()=>setRows(project(1))}>دریافت دوباره داده</button><button id="unknown-fixture" onClick={()=>setRows(project(2,true))}>واحد نامشخص</button><main style={{padding:16}}><WarehouseView currentUser={user} users={[user]} warehouses={warehouses} items={rows} catalogItems={catalogItems} movements={[]} workflowRecords={[]} accesses={[]} permissions={{canManage:true,canCreate:true,canImport:true,canMove:true,recordWarehouseIds:['A','B']}} initialMovementType="out" activeSection="out" onSectionChange={()=>{}} onChanged={data=>{if(data.items)setRows(data.items);}}/></main></>}
createRoot(document.getElementById('root')!).render(<Harness/>);
