// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck
import {createRoot} from 'react-dom/client';
import {QcInspectionsView} from '../../app/components/workspaces/QcInspectionsView';
import {TransfersView} from '../../app/components/workspaces/TransfersView';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local test only');
const state=new URLSearchParams(location.search).get('state')||'active';
const qcGracePolicy={active:state!=='expired',startsAt:new Date(Date.now()-86400000).toISOString(),expiresAt:new Date(Date.now()+(state==='expired'?-86400000:6*86400000)).toISOString()};
const release={id:'Q1',releaseNo:'TEST-Q1',sourceType:'production',sourceRecordId:'S1',targetWarehouseId:'W',targetWarehouseName:'انبار آزمایشی',itemName:'تروکار آزمایشی',unit:'عدد',quantity:10,lotNumber:'TEST-LOT',status:state==='rejected'?'qc_rejected':state==='received'?'received':'pending_qc',qcStatus:state==='rejected'?'qc_rejected':'pending_qc',qcGracePolicy};
const varianceMode=new URLSearchParams(location.search).get('mode')==='variance';
if(varianceMode)Object.assign(release,{sourceType:'injection',countableInjection:true});
const transfer={id:'T1',transferNo:'TEST-T1',sourceWarehouseId:'S',sourceWarehouseName:'مبدأ',targetWarehouseId:'W',targetWarehouseName:'مقصد',itemName:'قطعه آزمون',unit:'عدد',quantity:10,lotNumber:'TEST-LOT',status:state==='received'?'received':'dispatched',qcStatus:state==='rejected'?'rejected':'pending',requestedAt:'1405/07/30'};
if(new URLSearchParams(location.search).has('finished')){
 Object.assign(release,{targetIsFinished:true,reinspectionOnly:state==='reinspection'});
 Object.assign(transfer,{targetIsFinished:true});
}
const templates=[{id:'F',name:'نهایی بسته‌بندی آزمایشی',stage:'final',productPattern:'تروکار',sourceType:'packaging',modulePattern:'*',isActive:1,ready:1,governanceStatus:'Official Controlled Current',items:[]},{id:'D',name:'مونتاژ نیازمند تأیید آزمایشی',stage:'in_process',productPattern:'تروکار',sourceType:'production',modulePattern:'*',isActive:1,ready:0,governanceStatus:'Draft',items:[]}];
window.fetch=async(input,options)=>{if(options?.method==='POST'){document.body.dataset.post=String(options.body);return Response.json({ok:true,documentId:JSON.parse(String(options.body)).id},{headers:{'Idempotency-Key':new Headers(options.headers).get('Idempotency-Key')||'','Idempotency-Status':'committed'}});}return Response.json({templates,releases:[release],inspections:[],incomingItems:[],moduleSources:[],personnel:[],permissions:{canInspect:true,canManage:false,canApprove:false}})};
if(new URLSearchParams(location.search).has('receiptReference')){
 release.sourceType='packaging';
 let inspections=[];
 window.fetch=async(_input,options)=>{
  if(options?.method==='POST'){
   const payload=JSON.parse(String(options.body));
   document.body.dataset.post=JSON.stringify(payload);
   inspections=[{...payload,id:'QC-RELEASE-1',inspectionNo:'QC-RELEASE-1',inspectedAt:'1405/09/19',productName:release.itemName,lotNumber:release.lotNumber,result:'pass',acceptedQty:payload.sampleSize,rejectedQty:0}];
  }
  return Response.json({templates,releases:[release],inspections,permissions:{canInspect:true,canManage:false,canApprove:false}});
 };
}
if(varianceMode){
 let counted=null,closed=false;
 window.fetch=async(url,init={})=>{
  if(String(url).includes('/api/purchase-cleanroom-custody'))return Response.json({rows:[],canReceive:false,canDispatch:false});
  const body=init.body?JSON.parse(init.body):{};
  if(body.action==='receive'){counted=Number(body.countedQuantity);document.body.dataset.post=init.body;return Response.json({release});}
  if(body.action==='close-injection-receipt-variance'){closed=true;document.body.dataset.resolution=body.reason;return Response.json({status:'closed'});}
  const show=Boolean(counted!==null&&(String(url).includes('status=closed')===closed));
  return Response.json({canCloseVariance:true,releases:show?[{...release,declaredQuantity:10,expectedQuantity:10,countedQuantity:counted,varianceReason:'شمارش مجدد تحویل',varianceStatus:closed?'closed':'open',resolution:document.body.dataset.resolution}]:[],nextCursor:null});
 };
}
createRoot(document.getElementById('root')!).render(<main className="content">{new URLSearchParams(location.search).get('mode')==='qc'?<QcInspectionsView workspaceMode="release" products={[]} revisions={[]} bomLines={[]} onChanged={async()=>{}}/>:<TransfersView currentUser={{id:varianceMode?'usr-vahedi':'KEEP',displayName:'انباردار آزمایشی'}} warehouses={[]} items={[]} transfers={new URLSearchParams(location.search).get('mode')==='transfer'?[transfer]:[]} permissions={{recordWarehouseIds:[],approveWarehouseIds:['W'],canQc:true}} releases={[release]} onChanged={async()=>{}}/>}</main>);
