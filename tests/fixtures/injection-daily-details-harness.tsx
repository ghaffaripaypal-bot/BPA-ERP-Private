// @ts-nocheck
import React from 'react';
import {createRoot} from 'react-dom/client';
import {FormsView} from '../../app/components/workspaces/FormsView';
import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const request={id:'MAT-1',requestNo:'IM-TEST',status:'delivered',deliveredKg:10,consumedKg:2,machineCode:'دستگاه قدیمی',moldCode:new URLSearchParams(location.search).has('archived')?'ARCHIVED-MOLD':'MOLD-1',partName:'قطعه آزمایشی',materialName:'ماده آزمایشی',materialItemId:'ITEM-1',materialLot:'LOT-1',colorName:'سفید'};
const pooled=new URLSearchParams(location.search).has('pooled-hours');
const pooledRequests=[
 {...request,deliveredKg:25,consumedKg:0,materialWarehouseValid:1,materialCatalogItemId:'PC-CATALOG',materialName:'PC آزمون'},
 {...request,id:'MAT-2',requestNo:'IM-SECOND',deliveredKg:25,consumedKg:0,materialWarehouseValid:1,materialCatalogItemId:'PC-CATALOG',materialName:'PC آزمون',materialLot:'LOT-2'},
 {...request,id:'PENDING',status:'requested',requestedKg:25,deliveredKg:0,consumedKg:0,materialWarehouseValid:1,materialCatalogItemId:'PC-CATALOG',materialName:'PC آزمون'},
];
const payloads:unknown[]=[];(window as any).__injectionPayloads=payloads;
window.fetch=async (input,init)=>{const url=String(input);if(url==='/api/workflow-records'&&init?.method==='POST'){payloads.push(JSON.parse(String(init.body)));const ok=payloads.length===1;return new Response(JSON.stringify(ok?{record:{id:'WF-LOCAL'}}:{error:'خطای آزمایشی؛ داده حفظ شود'}),{status:ok?200:400,headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'','Idempotency-Status':ok?'committed':'rejected'}});}const body=url.includes('master-definitions')?{definitions:[{id:'m1',category:'machine',code:'INJ-2',name:'دستگاه دوم',isActive:1,sortOrder:0},{id:'c1',category:'mold',code:'MOLD-1',name:'قالب اول',isActive:1,sortOrder:0},{id:'c2',category:'mold',code:'MOLD-2',name:'قالب دوم',isActive:1,sortOrder:1}]}:url.includes('injection-material-requests')?{requests:pooled?pooledRequests:[request,{...request,id:"MAT-2",requestNo:"IM-OTHER",moldCode:new URLSearchParams(location.search).has("ops10")?"MOLD-2":request.moldCode,materialName:"ماده دیگر",materialLot:"LOT-2"}]}:url.includes('payroll')?{shifts:[{id:'S1',code:'1',name:'روز',isActive:1}]}:{};return new Response(JSON.stringify(body),{status:200});};
const user={id:'usr-arefnia',username:'arefnia',displayName:'کاربر آزمایشی',roleTitle:'مسئول تزریق',permissions:['forms','warehouse:injection'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:0}))};
createRoot(document.getElementById('root')!).render(<main dir="rtl" className="content"><FormsView {...{initialFormType:'injection',currentUser:user,plans:[],productionOrders:[],cleanroomRequests:[],records:[],products:[],revisions:[],bomLines:[],personnel:[],productionCriteriaTemplates:[],warehouses:[],items:[],onChanged:async()=>{}} as any}/></main>);
