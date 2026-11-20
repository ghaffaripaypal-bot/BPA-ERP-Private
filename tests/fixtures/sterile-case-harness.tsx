// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic local case; no production credentials or inventory.
import {createRoot} from 'react-dom/client';
import {SterileDispatchView} from '../../app/components/workspaces/SterileDispatchView';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local only');
const required=['exit-form','sterile-request','packing-list','sterile-receipt'];
const row={id:'CASE-LOCAL',dispatchNo:'ST-LOCAL',warehouseId:'WH-LOCAL',itemName:'تروکار ۱۰ دوقلو آزمایشی',quantity:12,unit:'عدد',lotNumber:'LOCAL-LOT',dispatchDate:'1405/08/01',dispatchTime:'10:30',destinationName:'مرکز استریل آزمایشی',recipientName:'تحویل‌گیرندهٔ آزمایشی',driverName:'رانندهٔ آزمایشی',vehiclePlate:'آزمایشی',status:'dispatched_open',createdByName:'قوام‌زادهٔ آزمایشی'};
const detail={...row,documents:[],events:[{id:'EVENT-0',eventType:'dispatched',detailsJson:'{}',createdByName:row.createdByName,createdAt:'2026-10-23 07:00:00'}],missingDocuments:[...required]};
window.fetch=async(input,init={})=>{
 const url=String(input);
 if(url.startsWith('/api/files')&&init.method==='POST')return Response.json({attachment:{data:'r2:attachments/sterile/local-'+crypto.randomUUID()+'.pdf',name:decodeURIComponent(new Headers(init.headers).get('x-file-name')||''),type:'application/pdf',size:25}},{status:201});
 if(init.method==='POST'){
  const payload=JSON.parse(init.body);
  if(payload.action==='add-document'){
   detail.documents.push({id:crypto.randomUUID(),documentType:payload.documentType,fileName:payload.attachment.name,fileKey:payload.attachment.data.slice(3),createdByName:row.createdByName,createdAt:'2026-10-23 07:10:00'});
   detail.missingDocuments=required.filter(type=>!detail.documents.some(d=>d.documentType===type));
   detail.events.push({id:crypto.randomUUID(),eventType:'document_added',detailsJson:JSON.stringify({documentType:payload.documentType}),createdByName:row.createdByName,createdAt:'2026-10-23 07:10:00'});
  }else if(payload.action==='close-case')detail.status='dispatched_closed';
  return Response.json({case:detail},{status:payload.action==='add-document'?201:200,headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'','Idempotency-Status':'committed'}});
 }
 return Response.json({case:detail});
};
createRoot(document.getElementById('root')!).render(<main className="content"><SterileDispatchView currentUser={{id:'LOCAL-USER'}} items={[]} dispatches={[row]} canCreate={!location.search.includes('viewonly')} onChanged={async()=>{}}/></main>);
