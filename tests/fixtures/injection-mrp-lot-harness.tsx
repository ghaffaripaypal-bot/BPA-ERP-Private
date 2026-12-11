import {createRoot} from 'react-dom/client';
import {MaterialNeedsWorkspace} from '../../app/page';
import {InjectionMaterialRequestsPanel} from '../../app/components/workspaces/InjectionMaterialRequestsPanel';
import {FormDraftProvider} from '../../app/components/FormDraft';
import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const query=new URL(location.href).searchParams;
const mode=query.get('mode')||'injection';
const catalogScenario=query.has('catalog');
const correctionScenario=query.has('correction');
const settlementScenario=query.has('settlement');
const demoNotes=query.has('notes-demo');
const notesScenario=query.has('notes')||demoNotes;
const assignedMaterials=catalogScenario?[{id:'PPA2',code:'EW061',itemName:'PPA2',unit:'کیلوگرم'}]:[];
const capabilities={canCreate:mode==='request',canApprove:['injection','return'].includes(mode),canReturn:settlementScenario&&mode==='injection'};
const user={id:'usr-ghavamzadeh',username:'local',displayName:'قوام‌زاده آزمایشی',roleTitle:'انبار مواد اولیه',isActive:1,permissions:['warehouse','warehouse:injection','warehouse:out','material-needs'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:0,canApprove:1}))};
const warehouses=[{id:'raw',code:'WH-RAW',name:'انبار آزمون',warehouseType:'raw',isActive:1,keeperUserId:user.id,keeperName:user.displayName}];
const items=[{id:'stock-a',warehouseId:'raw',catalogItemId:'cat',itemName:'قطعه آزمون',unit:'عدد',lotNumber:'LOT-A',currentQty:10,minQty:0,reorderQty:0},{id:'stock-b',warehouseId:'raw',catalogItemId:'cat',itemName:'قطعه آزمون',unit:'عدد',lotNumber:'LOT-B',currentQty:25,minQty:0,reorderQty:0}];
const catalogItems=[{id:'cat',code:'REAL-CODE',name:'قطعه آزمون',baseUnit:'عدد',isActive:1,onHandQty:35,reservedQty:0,availableQty:35}];
const request={id:'req',requestNo:'MR-TEST',requestDate:'1405/07/30',machineCode:'M',moldCode:'MOLD',partName:'قطعه',materialItemId:'material',materialName:'مواد آزمون',materialLot:'MAT-LOT',requestedKg:5,approvedKg:5,deliveredKg:0,consumedKg:0,colorName:'رنگ درخواستی',colorWeightKg:0.8,colorPercent:0,dryingTemperature:0,dryingDurationMinutes:0,status:'approved'};
if(catalogScenario&&mode==='injection')Object.assign(request,{materialItemId:'',requestedMaterialCatalogId:'PPA2',materialName:'PPA2',materialLot:''});
const partial={...request,id:'partial',requestNo:'MR-60',programRowId:'PLAN',requestedKg:60,approvedKg:60,
 deliveredKg:20,consumedKg:0,status:'delivered',undeliveredKg:40,undeliveredSettled:false};
const history={...request,id:'old',requestNo:'MR-OLD',status:'delivered',deliveredKg:3,deliveredColorGrams:null};
const editable={...request,requestNo:'MR-DEMO-OWN',moldCode:'',machineCode:'60 تن',colorWeightKg:.1255,colorPercent:2.51,status:'requested',canCorrect:true,requestRevision:'initial'};
const pendingForeign={...editable,id:'foreign',requestNo:'MR-DEMO-FOREIGN',canCorrect:false};
const legacy={...history,id:'legacy',requestNo:'MR-DEMO-LEGACY',colorWeightKg:0,colorPercent:3};
const sampleNotes=demoNotes?'مواد این بچ را جدا تحویل دهید.\nلطفاً Lot روی کیسه را بررسی کنید.':
  'نمونهٔ توضیح برای انبار\n<b>بستهٔ جداگانه</b>\n'+'شناسه'.repeat(35);
const warehousePending={...pendingForeign,id:'pending-warehouse',requestNo:'MR-DEMO-PENDING',colorType:'',colorName:'',colorWeightKg:0,colorPercent:0,notes:sampleNotes};
const correctionList=()=>mode==='request'?[editable,pendingForeign,history]:[request,legacy,...(notesScenario?[warehousePending]:[])];
if(notesScenario)Object.assign(request,{notes:sampleNotes});
if(correctionScenario&&mode==='injection') Object.assign(request,{colorWeightKg:.1255,colorPercent:2.51});
const returnSource={...history,deliveredKg:query.has('low-stock')?.21:history.deliveredKg,deliveryOriginalKg:3,materialCatalogItemId:'SYN-CAT',materialWarehouseValid:1};
let returnDeclarations=[{id:'SYN-REPORT',workDate:'1405/08/17',materialName:'مواد آزمون',reportedBy:'اپراتور آزمون',catalogItemId:'SYN-CAT',kg:.25,requiresUnknownLot:query.has('marked')}];
const receivedMaterial=query.has('with-lot')?[{id:'received-real-lot',catalogItemId:'PPA2',code:'EW061',catalogUnit:'کیلوگرم',itemName:'PPA2',lotNumber:'LOT-PPA2-TEST',unit:'کیلوگرم',currentQty:12}]:[];
const materials=[...receivedMaterial,{id:'material',itemName:'مواد آزمون',lotNumber:'MAT-LOT',unit:'کیلوگرم',currentQty:50},{id:'color',itemName:'رنگ واقعی',lotNumber:'COLOR-LOT',unit:'گرم',currentQty:500},{id:'softener',itemName:'نرم‌کننده آزمون',lotNumber:'S1',unit:'کیلوگرم',currentQty:2,isSoftener:1},...(query.has('request-retry')?[{id:'counted-item',itemName:'قلم شمارشی آزمون',lotNumber:'COUNTED-LOT',unit:'عدد',currentQty:12}]:[])];
const calls:{url:string;method:string;payload?:any;key?:string}[]=[];(window as any).__warehouseCalls=calls;
let deliveryCount=0,mrpCount=0,savedRequestKey='';
window.fetch=async(input,init)=>{const url=String(input),method=init?.method||'GET',payload=init?.body?JSON.parse(String(init.body)):undefined,key=new Headers(init?.headers).get('Idempotency-Key')||'';calls.push({url,method,payload,key});
 if(url==='/api/injection-material-requests'&&settlementScenario){
  if(method==='POST'&&payload.action==='settle-undelivered'){
   Object.assign(partial,{undeliveredKg:0,undeliveredSettled:true});
   return Response.json({requests:[partial],materials,capabilities},{status:201});
  }
  if(method==='POST'&&payload.action==='return-remainder'){
   Object.assign(partial,{status:'closed',deliveredKg:0});
   return Response.json({requests:[partial],materials,capabilities},
    {status:201,headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
  }
  return Response.json({requests:[partial],materials,capabilities});
 }
 if(url==='/api/injection-material-requests'&&method==='POST'&&payload.action==='confirm-report-return'){
  returnDeclarations=[];
  return Response.json({returnDeclarations},{status:201,headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
 }
 if(url==='/api/injection-material-requests'&&mode==='return')return Response.json({requests:[returnSource],materials,capabilities,returnDeclarations});
 if(url.includes('master-definitions'))return Response.json({definitions:[]});
 if(url==='/api/injection-material-requests'&&method==='POST'&&payload.action==='create'){
  const replayed=Boolean(key&&key===savedRequestKey);
  if(query.has('request-retry')&&!savedRequestKey){savedRequestKey=key;throw Error('پاسخ آزمایشی پس از ثبت نرسید.');}
  return Response.json({requests:[request,history],materials},{status:replayed?200:201,headers:{'Idempotency-Key':key,'Idempotency-Status':replayed?'replayed':'committed'}});
 }
 if(url==='/api/injection-material-requests'&&method==='POST'&&correctionScenario){
  if(payload.action==='edit-request') Object.assign(editable,{requestedKg:Number(payload.requestedKg),colorWeightKg:Number(payload.colorWeightGrams)/1000,notes:payload.notes,requestRevision:'second'});
  if(payload.action==='cancel-request') Object.assign(editable,{status:'cancelled',canCorrect:false});
  return Response.json({requests:correctionList(),materials,assignedMaterials,capabilities},{status:201});
 }
 if(url==='/api/injection-material-requests'&&method==='POST'){deliveryCount++;Object.assign(request,{status:'delivered',...(payload.materialItemId?{materialItemId:payload.materialItemId,materialLot:'LOT-PPA2-TEST'}:{}),deliveredKg:Number(payload.deliveredKg),deliveredColorGrams:Number(payload.deliveredColorGrams),deliveredColorItemId:payload.colorItemId,deliveredColorName:'رنگ واقعی',deliveredColorLot:'COLOR-LOT',deliveredSoftenerGrams:Number(payload.deliveredSoftenerGrams),deliveredSoftenerItemId:payload.softenerItemId,deliveredSoftenerName:'نرم‌کننده آزمون',deliveredSoftenerLot:'S1',deliveredAt:'1405/07/30'});if(deliveryCount===1)throw Error('قطع ارتباط آزمایشی پس از ثبت؛ دوباره تلاش کنید.');return Response.json({requests:[request,history],materials},{status:200,headers:{'Idempotency-Key':key,'Idempotency-Status':'replayed'}});}
 if(url==='/api/injection-material-requests')return Response.json({requests:correctionScenario?correctionList():[request,history],materials,assignedMaterials,capabilities});
 if(url==='/api/material-needs'){mrpCount++;if(mrpCount===1)return Response.json({error:'دریافت آزمایشی ناموفق؛ تلاش مجدد کنید.'},{status:503});return Response.json({canReserve:false,completeStockScope:false,actorId:user.id,supplyOrders:[{id:'O',orderCode:'DT-TEST',productName:'محصول آزمون',bomRevisionId:'rev',bomRevisionNo:1,remainingTarget:100,lines:[{catalogItemId:'cat',itemCode:'REAL-CODE',itemName:'قطعه آزمون',unit:'عدد',required:200,moduleOffset:0,rawRequired:200,allocated:35,stock:35,reserved:0,shortage:165}],issues:[]}],plans:[{id:'plan',planCode:'PLAN-TEST',productName:'محصول آزمون',targetCount:100,status:'active'}],products:[{id:'prod',code:'PROD-TEST',name:'محصول آزمون',isActive:1}],revisions:[{id:'rev',productId:'prod',revisionNo:1,status:'active'}],lines:[{id:'line',bomRevisionId:'rev',section:'بخش',itemName:'قطعه آزمون',itemCode:'REAL-CODE',catalogItemId:'cat',quantity:'2',unit:'عدد'}],items,catalogItems,stockScope:'permitted-active-warehouses'});}
 if(url==='/api/warehouses'&&method==='POST')return Response.json({warehouses,items,catalogItems,movements:[]});
 return Response.json({error:'مسیر خارج از دامنهٔ آزمون: '+url},{status:403});
};
const operator={...user,id:'injection-operator-fixture',roleTitle:'اپراتور تزریق',permissions:[...user.permissions,{viewId:'forms',canView:1,canRecord:1,canEdit:0,canApprove:0}]};
createRoot(document.getElementById('root')!).render(<main dir="rtl" className="content">{mode==='request'?<FormDraftProvider userId={operator.id}><InjectionMaterialRequestsPanel {...{currentUser:operator} as any}/></FormDraftProvider>:mode==='return'?<FormDraftProvider userId={user.id}><InjectionMaterialRequestsPanel {...{currentUser:user} as any}/></FormDraftProvider>:mode==='injection'?<InjectionMaterialRequestsPanel {...{currentUser:user} as any}/>:mode==='mrp'?<MaterialNeedsWorkspace canCreatePurchase={false} onOpenPurchase={()=>{}}/>:<WarehouseView {...{currentUser:user,users:[user],warehouses,items,catalogItems,movements:[],workflowRecords:[],accesses:[],permissions:{canManage:false,canMove:true,recordWarehouseIds:['raw']},initialMovementType:'out',activeSection:'out',onChanged:()=>{}} as any}/>}</main>);
