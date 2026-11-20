// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- localhost-only time contract fixture, never a production session.
import {createRoot} from 'react-dom/client';
import {ActualDisplayHeader} from 'virtual:display-clock-header';
import {ManagementReportsView} from '../../app/components/workspaces/ManagementReportsView';
import {FlowReconciliationReport} from '../../app/components/FlowReconciliationReport';
import {AuditReport} from '../../app/components/AuditReport';
import {DailyWorkReports} from '../../app/sections/DailyWorkReports';
import {createDisplayClock} from '../../app/lib/display-clock.mjs';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const epoch=Date.parse('2026-10-29T09:00:07Z'),NativeDate=Date;
const skew=Number(new URLSearchParams(location.search).get('skew'))||0;
window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[epoch+skew]));}static now(){return epoch+skew;}};
const displayClock=createDisplayClock({wallNow:()=>epoch+skew});
window.clockParity={displayClock,epoch,skew};
const user={id:'usr-milad-zamani',displayName:'مدیر ساختگی',roleTitle:'مدیر کارخانه',accessResolved:true,permissions:[{viewId:'reports',canView:1,canExport:1},{viewId:'reports:flow',canView:1,canExport:1}]};
const Picker=({label,value,onChange})=><label>{label}<input value={value} onChange={e=>onChange(e.target.value)}/></label>;
createRoot(document.getElementById('root')!).render(<>
 <header className="topbar"><ActualDisplayHeader displayClock={displayClock}/></header>
 <main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}>
  <section data-clock-pane="management"><ManagementReportsView displayClock={displayClock} currentUser={user} initialTab="performance" records={[]} plans={[]} workflowRecords={[]} items={[]} movements={[]} purchaseRequests={[]} warehouses={[]}/></section>
  <section data-clock-pane="flow"><FlowReconciliationReport user={user} DatePicker={Picker}/></section>
  <section data-clock-pane="audit"><AuditReport from="" to="" displayClock={displayClock}/></section>
  <section data-clock-pane="daily"><DailyWorkReports user={user}/></section>
 </main>
</>);
