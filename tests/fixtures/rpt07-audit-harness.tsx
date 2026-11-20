// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic localhost-only records.
import {createRoot} from 'react-dom/client';import {ManagementReportsView} from '../../app/components/workspaces/ManagementReportsView';import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
createRoot(document.getElementById('root')!).render(<main className="content" style={{maxWidth:1160,margin:'auto',padding:16}}><ManagementReportsView currentUser={{id:'LOCAL',roleTitle:'ممیز'}} initialTab="audit" records={[]} plans={[]} workflowRecords={[]} items={[]} movements={[]} purchaseRequests={[]} warehouses={[]}/></main>);
