// Local synthetic projection fixture, never production network.
import {useState} from 'react';import {createRoot} from 'react-dom/client';
import {ProductionPlan} from '../../app/components/workspaces/ProductionPlan';import '../../app/globals.css';import '../../app/release-theme.css';
import type {FactoryUser,ProductionPlanRecord} from '../../app/components/workspaces/WorkspaceTypes';
declare global{interface Window{shortagePlans?:ProductionPlanRecord[]}}
if(location.hostname!=='127.0.0.1')throw Error('Local fixture only');
const currentUser:FactoryUser={id:'usr-milad-zamani',username:'synthetic-owner',email:'',mobile:'',isActive:1,displayName:'مالک آزمایشی',roleTitle:'مدیر تولید',permissions:[{roleTitle:'مدیر تولید',viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:0},{roleTitle:'مدیر تولید',viewId:'material-needs',canView:1,canRecord:0,canEdit:0,canApprove:0}]};
function Harness(){const [plans,setPlans]=useState<ProductionPlanRecord[]>(()=>window.shortagePlans||[]);const refreshPlans=async()=>{const payload:{plans:ProductionPlanRecord[]}=await(await fetch('/api/production-plans')).json();setPlans(payload.plans);};return <main className="content"><button type="button" onClick={()=>setPlans(p=>p.map(row=>({...row})))}>snapshot تازهٔ برنامه آزمایشی</button><ProductionPlan plans={plans} loading={false} loadError="" currentUser={currentUser} products={[]} revisions={[]} onChanged={refreshPlans} onRetry={()=>{}}/></main>;}
const container=document.getElementById('root');if(!container)throw Error('Synthetic fixture root missing');createRoot(container).render(<Harness/>);
