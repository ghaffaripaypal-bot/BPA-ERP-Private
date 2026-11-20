// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- isolated local synthetic transport, never creates a session.
import {createRoot} from 'react-dom/client';
import {ActualDisplayHeader} from 'virtual:display-clock-header';
import {ManagementReportsView} from '../../app/components/workspaces/ManagementReportsView';
import {createDisplayClock} from '../../app/lib/display-clock.mjs';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),nativeDate=Date,epoch=nativeDate.parse('2026-10-26T20:30:00Z'),skew=Number(params.get('skew'))||0;
window.Date=class extends nativeDate{constructor(...args){super(...(args.length?args:[epoch+skew]));}static now(){return epoch+skew;}};
const displayClock=createDisplayClock({wallNow:()=>epoch+skew});
window.clockFixture={clock:displayClock,calls:[],fail:false,serverDate:'Mon, 26 Oct 2026 20:30:00 GMT',nativeDate};
window.fetch=async(input,init={})=>{
 if(init.method&&init.method!=='GET')throw Error('Fixture forbids mutations');
 const url=new URL(String(input),location.origin);window.clockFixture.calls.push(url.pathname+url.search);
 if(url.pathname!=='/api/module-records')throw Error('Unexpected fixture request '+url.pathname);
 await new Promise(resolve=>setTimeout(resolve,25));
 const response=Response.json(window.clockFixture.fail?{error:'خطای منبع آزمایشی'}:{records:[{id:'LOCAL',operatorName:'نمونه',productName:'محصول آزمایشی',workDate:'1405/08/05',actualMinutes:60,healthyCount:1}],nextCursor:null},{status:window.clockFixture.fail?503:200,headers:{Date:window.clockFixture.serverDate,'Cache-Control':'private, no-store'}});
 Object.defineProperty(response,'url',{value:url.href});return response;
};
createRoot(document.getElementById('root')!).render(<><header className="topbar"><ActualDisplayHeader displayClock={displayClock}/></header><main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}><ManagementReportsView displayClock={displayClock} currentUser={{id:'usr-milad-zamani',roleTitle:'مدیر کارخانه'}} initialTab="performance" records={[]} plans={[]} workflowRecords={[]} items={[]} movements={[]} purchaseRequests={[]} warehouses={[]}/></main></>);
