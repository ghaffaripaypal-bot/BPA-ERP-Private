// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- localhost-only real component fixture; no production writes.
import {createRoot} from 'react-dom/client';
import {ManagementReportsView} from '../../app/components/workspaces/ManagementReportsView';
import {flowFixture} from './flow-report-data.mjs';
import {buildFlowReport} from '../../app/lib/flow-report.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
function correctedLot(){
 const name='محصول آزمایشی',date='1405/08/30',next='1405/09/01';
 const release={item_name:name,unit:'عدد',lot_number:'L',source_type:'production',target_warehouse_id:'A',source_record_id:'N',created_at:next};
 const check={product_name:name,lot_number:'L'};
 return {
  products:[{id:'P',name}],
  orders:[{id:'O',order_code:'WO',work_date:date,product_name:name,target_count:100,bom_revision_id:'B',bom_revision_no:1}],
  revisions:[{id:'B',revision_no:1}],
  declarations:[{id:'W',work_order_code:'WO',product_name:name,work_date:date,accepted_count:94,repaired_count:0,scrap_count:6}],
  releases:[
   {...release,id:'R',release_no:'QR',source_record_id:'W',quantity:94,status:'qc_rejected',created_at:date},
   {...release,id:'FIX',release_no:'QR-FIX',quantity:3,status:'qc_approved'},
   {...release,id:'S',release_no:'QR-S',source_type:'ncr_disposal',quantity:1,target_warehouse_id:'SCRAP',status:'received',received_at:next}
  ],
  ncrs:[{...check,id:'N',ncr_no:'NC',source_release_id:'R',unit:'عدد',status:'closed_disposed',disposition:'scrap',rejected_qty:1,followup_release_id:'S',created_at:date}],
  checks:[
   {...check,id:'QC',source_release_id:'R',received_qty:94,sample_size:94,accepted_qty:90,rejected_qty:4,result:'fail',inspected_at:date},
   {...check,id:'RECHECK',source_release_id:'FIX',received_qty:3,sample_size:3,accepted_qty:3,rejected_qty:0,result:'pass',finalized_release:1,inspected_at:next}
  ],
  movements:[{id:'MOV',reference_no:'QR-S',item_name:name,unit:'عدد',lot_number:'L',warehouse_id:'SCRAP',quantity:1,movement_type:'in',movement_date:next}]
 };
}
window.flowCalls=[];window.failNext=false;
window.fetch=async(input,init={})=>{
 const u=new URL(String(input),location.origin);if(init.method&&init.method!=='GET')throw Error('No writes');window.flowCalls.push(u.pathname+u.search);
 await new Promise(r=>setTimeout(r,100));
 if(u.pathname==='/api/flow-report'){if(window.failNext){window.failNext=false;return Response.json({error:'خطای موقت منبع'},{status:500});}return Response.json({report:buildFlowReport(new URLSearchParams(location.search).has('ncr')?correctedLot():flowFixture(),Object.fromEntries(u.searchParams))});}
 if(u.pathname==='/api/workflow-records')return Response.json({records:[],nextCursor:null});
 throw Error('Unexpected report source '+u.pathname);
};
const id=new URLSearchParams(location.search).get('user')||'usr-milad-zamani';
const user={id,roleTitle:'مدیر کارخانه',permissions:[{viewId:'reports',canView:1},...(['usr-milad-zamani','flow-viewer'].includes(id)?[{viewId:'reports:flow',canView:1,canExport:Number(id==='usr-milad-zamani')}]:[])]};
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1200,margin:'auto',padding:12}}><ManagementReportsView initialTab="flow" currentUser={user} records={[]} plans={[]} workflowRecords={[]} items={[]} movements={[]} purchaseRequests={[]} warehouses={[]}/></main>);
