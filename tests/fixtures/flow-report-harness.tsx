// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- localhost-only real component fixture; no production writes.
import {createRoot} from 'react-dom/client';
import {ManagementReportsView} from '../../app/components/workspaces/ManagementReportsView';
import {flowFixture} from './flow-report-data.mjs';
import {buildFlowReport} from '../../app/lib/flow-report.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
window.flowCalls=[];window.failNext=false;
window.fetch=async(input,init={})=>{
 const u=new URL(String(input),location.origin);if(init.method&&init.method!=='GET')throw Error('No writes');window.flowCalls.push(u.pathname+u.search);
 await new Promise(r=>setTimeout(r,100));
 if(u.pathname==='/api/flow-report'){if(window.failNext){window.failNext=false;return Response.json({error:'خطای موقت منبع'},{status:500});}return Response.json({report:buildFlowReport(flowFixture(),Object.fromEntries(u.searchParams))});}
 if(u.pathname==='/api/workflow-records')return Response.json({records:[],nextCursor:null});
 throw Error('Unexpected report source '+u.pathname);
};
const id=new URLSearchParams(location.search).get('user')||'usr-milad-zamani';
const user={id,roleTitle:'مدیر کارخانه',permissions:[{viewId:'reports',canView:1},...(['usr-milad-zamani','flow-viewer'].includes(id)?[{viewId:'reports:flow',canView:1,canExport:Number(id==='usr-milad-zamani')}]:[])]};
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1200,margin:'auto',padding:12}}><ManagementReportsView initialTab="flow" currentUser={user} records={[]} plans={[]} workflowRecords={[]} items={[]} movements={[]} purchaseRequests={[]} warehouses={[]}/></main>);
