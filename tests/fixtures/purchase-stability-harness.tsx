// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic fixture; never sends any production request or SMS.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges} from '../../app/page';
import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('mode')||'failed';let posts=0;
const user={id:'usr-milad-zamani',displayName:'مدیر آزمایشی',roleTitle:'ممیز جامع سامانه',accessResolved:true,permissions:['purchase','purchase:decision','purchase:buy','purchase:receive'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const request={id:'LOCAL-A',requestNo:'DRK-2026-123456',status:'pending',subject:'خرید آزمایشی',items:'[]',priority:'normal',notes:'',requestedByName:'همکار آزمایشی',createdAt:'2026-10-14'};
window.fetch=async(input,init={})=>{
 if(String(input).includes('/api/access-operation'))return Response.json({ok:true});
 if(String(input).startsWith('/api/master-definitions'))return Response.json({definitions:[]});
 if(init.method==='POST'&&String(input).startsWith('/api/purchase-requests')){
  posts++;document.body.dataset.posts=String(posts);const key=new Headers(init.headers).get('Idempotency-Key');
  if(mode==='rejected')return Response.json({error:'تأیید انجام نشد.'},{status:409,headers:{'Idempotency-Key':key,'Idempotency-Status':'rejected'}});
  return Response.json({documentId:request.id,purchaseRequest:{...request,status:'approved'},smsStatus:mode==='relay'?'pending':'failed',relayRequest:mode==='relay'?{url:'/fixture-relay',body:'{}',timestamp:'1',signature:'local'}:null},{headers:{'Idempotency-Key':key,'Idempotency-Status':'committed'}});
 }
 if(String(input)==='/fixture-relay')return new Promise(()=>{});
 if(String(input).startsWith('/api/operation-requests'))return Response.json({operation:{status:'unknown'}});
 throw Error('Unexpected local request');
};
function Fixture(){useUnsavedFormChanges();const [rows,setRows]=useState([request]),[loading,setLoading]=useState(false),[error,setError]=useState('');return <main className="content" style={{padding:16}}><button onClick={()=>{setLoading(true);setTimeout(()=>setLoading(false),500);}}>تازه‌سازی آزمایشی</button><button onClick={()=>setRows([{...request}])}>فهرست قدیمی</button><button onClick={()=>setError('فهرست تازه نشد.')}>قطع فهرست</button><PurchaseView currentUser={user} warehouses={[]} requests={rows} history={[]} loading={loading} loadError={error} onChanged={async()=>{if(mode==='stale')return;throw Error('list offline');}}/></main>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);
