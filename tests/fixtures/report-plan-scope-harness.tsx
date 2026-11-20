// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic local fixture; no remote services or business writes.
import {createRoot} from 'react-dom/client';
import {PpcView} from '../../app/components/workspaces/PpcView';
import {ProgressView} from '../../app/components/workspaces/ProgressView';
import {ManagementReportsView} from '../../app/components/workspaces/ManagementReportsView';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),view=params.get('view')||'reports';
const currentUser=params.has('ordinary')?{id:'usr-danesh',roleTitle:'بسته‌بندی'}:{id:'usr-milad-zamani',roleTitle:'مدیر کارخانه',permissions:[{viewId:'plan',canView:1},{viewId:'plan:monthly',canView:1}]};
const original=window.fetch.bind(window);window.scopeCalls=[];
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin);if(url.origin!==location.origin)throw Error('No external fixture calls');
 if(init.method&&init.method!=='GET')throw Error('No fixture writes');window.scopeCalls.push(url.pathname+url.search);
 if(url.pathname==='/api/production-kpis'){
  if(params.has('error'))return Response.json({error:'خطای آزمایشی دریافت دامنه'},{status:503});
  if(params.has('late'))await new Promise(r=>setTimeout(r,url.searchParams.get('include_overdue')==='true'?30:600));
  const headers=new Headers(init.headers);if(params.has('partial'))headers.set('X-Scope-Fixture','partial');if(params.has('lineage'))headers.set('X-Scope-Lineage','true');if(params.has('surplus'))headers.set('X-Scope-Surplus','true');
  return original(input,{...init,headers});
 }
 if(url.pathname==='/api/material-needs')return Response.json({supplyOrders:[]});
 if(url.pathname==='/api/workflow-records')return Response.json({records:[],nextCursor:null});
 if(url.pathname==='/api/production-progress')return Response.json({orders:[],unassigned:[],totalOrders:0,limit:200});
 throw Error('Unexpected request '+url.pathname);
};
const common={currentUser,plans:[],records:[],orders:[],products:[],revisions:[],lines:[],items:[],catalogItems:[],injectionPlans:[],onNavigate:()=>{}};
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}>{view==='ppc'?<PpcView {...common}/>:view==='progress'?<ProgressView {...common}/>:<ManagementReportsView {...common} workflowRecords={[]} movements={[]} purchaseRequests={[]} warehouses={[]} initialTab="production"/>}</main>);
