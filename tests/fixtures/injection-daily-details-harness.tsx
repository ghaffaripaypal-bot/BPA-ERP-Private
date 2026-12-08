// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck
import {createRoot} from 'react-dom/client';
import {FormsView} from '../../app/components/workspaces/FormsView';
import {FormDraftProvider} from '../../app/components/FormDraft';
import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const request={id:'MAT-1',requestNo:'IM-TEST',status:'delivered',materialWarehouseValid:1,deliveredKg:10,consumedKg:2,machineCode:'دستگاه قدیمی',moldCode:new URLSearchParams(location.search).has('archived')?'ARCHIVED-MOLD':'MOLD-1',partName:'قطعه آزمایشی',materialName:'ماده آزمایشی',materialItemId:'ITEM-1',materialLot:'LOT-1',colorName:'سفید'};
const mode=new URLSearchParams(location.search).get('workbook'), multi=mode==='multi';
const first={id:'OUTPUT-A',code:'TEST-A',name:'قطعهٔ آزمون الف',workbookReference:{partCode:'TEST-A',moldCode:'MOLD-1',sourceRow:11,gramsPerPiece:12,runnerPerCavityGrams:1,cavities:2,runnerGramsPerShot:2,gramsPerShot:26}};
const second={id:'OUTPUT-B',code:'TEST-B',name:'قطعهٔ آزمون ب',workbookReference:{...first.workbookReference,partCode:'TEST-B',sourceRow:12,gramsPerPiece:21}};
const workbook={outputCatalogByMold:{'MOLD-1':multi?[first,second]:[first]},outputMoldsRequiringChoice:multi?['MOLD-1']:[]};
const pooled=new URLSearchParams(location.search).has('pooled-hours');
const pooledRequests=[
 {...request,status:'in_use',deliveredKg:25,consumedKg:5,materialWarehouseValid:1,materialCatalogItemId:'PC-CATALOG',materialName:'PC آزمون',partName:'کانولا',machineCode:'دستگاه تزریق ۱',colorName:'آبی'},
 {...request,id:'MAT-2',requestNo:'IM-SECOND',deliveredKg:25,consumedKg:0,materialWarehouseValid:1,materialCatalogItemId:'PC-CATALOG',materialName:'PC آزمون',materialLot:'LOT-2',partName:'شیر',machineCode:'دستگاه تزریق ۲',colorName:'آبی'},
 {...request,id:'PENDING',status:'requested',requestedKg:25,deliveredKg:0,consumedKg:0,materialWarehouseValid:1,materialCatalogItemId:'PC-CATALOG',materialName:'PC آزمون'},
];
const payloads:unknown[]=[];(window as any).__injectionPayloads=payloads;
window.fetch=async (input,init)=>{const url=String(input);if(url==='/api/workflow-records'&&init?.method==='POST'){payloads.push(JSON.parse(String(init.body)));const ok=payloads.length===1;return new Response(JSON.stringify(ok?{record:{id:'WF-LOCAL'}}:{error:'خطای آزمایشی؛ داده حفظ شود'}),{status:ok?200:400,headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'','Idempotency-Status':ok?'committed':'rejected'}});}const body=url.includes('master-definitions')?{definitions:[{id:'m1',category:'machine',code:'INJ-2',name:'دستگاه دوم',isActive:1,sortOrder:0},{id:'c1',category:'mold',code:'MOLD-1',name:'قالب اول',isActive:1,sortOrder:0},{id:'c2',category:'mold',code:'MOLD-2',name:'قالب دوم',isActive:1,sortOrder:1}]}:url.includes('injection-material-requests')?{...(mode?workbook:{}),requests:pooled?pooledRequests:[request,{...request,id:"MAT-2",requestNo:"IM-OTHER",moldCode:new URLSearchParams(location.search).has("ops10")?"MOLD-2":request.moldCode,materialName:"ماده دیگر",materialLot:"LOT-2"}]}:url.includes('payroll')?{shifts:[{id:'S1',code:'1',name:'روز',isActive:1}]}:{};return new Response(JSON.stringify(body),{status:200});};
const user={id:'usr-arefnia',username:'arefnia',displayName:'کاربر آزمایشی',roleTitle:'مسئول تزریق',permissions:['forms','warehouse:injection'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:0}))};
const form=<main dir="rtl" className="content"><FormsView {...{initialFormType:'injection',currentUser:user,plans:[],productionOrders:[],cleanroomRequests:[],records:[],products:[],revisions:[],bomLines:[],personnel:[],productionCriteriaTemplates:[],warehouses:[],items:[],onChanged:async()=>{}} as any}/></main>;
createRoot(document.getElementById('root')!).render(mode?<FormDraftProvider userId={user.id}>{form}</FormDraftProvider>:form);
