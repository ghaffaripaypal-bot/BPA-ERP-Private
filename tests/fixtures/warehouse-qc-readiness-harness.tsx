// @ts-nocheck
import {createRoot} from 'react-dom/client';
import {QcInspectionsView,TransfersView} from '../../app/page';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local test only');
const state=new URLSearchParams(location.search).get('state')||'active';
const qcGracePolicy={active:state!=='expired',startsAt:new Date(Date.now()-86400000).toISOString(),expiresAt:new Date(Date.now()+(state==='expired'?-86400000:6*86400000)).toISOString()};
const release={id:'Q1',releaseNo:'TEST-Q1',sourceType:'production',sourceRecordId:'S1',targetWarehouseId:'W',targetWarehouseName:'انبار آزمایشی',itemName:'تروکار آزمایشی',unit:'عدد',quantity:10,lotNumber:'TEST-LOT',status:state==='rejected'?'qc_rejected':state==='received'?'received':'pending_qc',qcStatus:state==='rejected'?'qc_rejected':'pending_qc',qcGracePolicy};
const templates=[{id:'F',name:'نهایی بسته‌بندی آزمایشی',stage:'final',productPattern:'تروکار',sourceType:'packaging',modulePattern:'*',isActive:1,ready:1,governanceStatus:'Official Controlled Current',items:[]},{id:'D',name:'مونتاژ نیازمند تأیید آزمایشی',stage:'in_process',productPattern:'تروکار',sourceType:'production',modulePattern:'*',isActive:1,ready:0,governanceStatus:'Draft',items:[]}];
window.fetch=async(input,options)=>{if(options?.method==='POST'){document.body.dataset.post=String(options.body);return Response.json({ok:true});}return Response.json({templates,releases:[release],inspections:[],incomingItems:[],moduleSources:[],personnel:[],permissions:{canInspect:true,canManage:false,canApprove:false}})};
createRoot(document.getElementById('root')!).render(<main className="content">{new URLSearchParams(location.search).get('mode')==='qc'?<QcInspectionsView workspaceMode="release" products={[]} revisions={[]} bomLines={[]} onChanged={async()=>{}}/>:<TransfersView currentUser={{id:'KEEP',displayName:'انباردار آزمایشی'}} warehouses={[]} items={[]} transfers={[]} permissions={{recordWarehouseIds:[],approveWarehouseIds:['W'],canQc:false}} releases={[release]} onChanged={async()=>{}}/>}</main>);
