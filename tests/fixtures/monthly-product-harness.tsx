// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- local synthetic fixture only.
import{useState} from 'react';import {createRoot} from 'react-dom/client';
import {ProductionPlan} from '../../app/components/workspaces/ProductionPlan';
import {ProgressView} from '../../app/components/workspaces/ProgressView';import '../../app/globals.css';import '../../app/release-theme.css';
if(location.hostname!=='127.0.0.1')throw Error('Local fixture only');
const original=window.fetch.bind(window);window.fetch=(input,init)=>{const u=new URL(String(input),location.origin);if(u.origin!==location.origin)throw Error('Synthetic fixture external request blocked');return original(input,init);};
const currentUser={id:'usr-milad-zamani',displayName:'مالک آزمایشی',roleTitle:'مدیر تولید',accessResolved:true,permissions:[{viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1},{viewId:'plan:monthly',canView:1,canRecord:1,canEdit:1,canApprove:1}]};
function Harness(){const [plans,setPlans]=useState(()=>window.auditPlanWarnings||[]),[revision,setRevision]=useState(0);const changed=async()=>{setPlans((await(await fetch('/api/production-plans')).json()).plans);setRevision(v=>v+1);};return <main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}><ProductionPlan plans={plans} loading={false} loadError="" currentUser={currentUser} products={[{id:'SYN-A',name:'نام مشترک',code:'SYN-A',isActive:1},{id:'SYN-B',name:'نام مشترک',code:'SYN-B',isActive:1}]} revisions={[]} onChanged={changed} onRetry={changed}/><ProgressView key={revision} currentUser={currentUser} plans={plans} records={[]} orders={[]} products={[]} revisions={[]} lines={[]} items={[]} catalogItems={[]} onNavigate={()=>{}}/></main>;}
createRoot(document.getElementById('root')).render(<Harness/>);
