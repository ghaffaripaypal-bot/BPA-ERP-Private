// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- real component with local-copy API supplied by the browser test.
import{createRoot}from'react-dom/client';import {BackupRestoreView} from '../../app/components/workspaces/BackupRestoreView';import'../../app/globals.css';import'../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local copy only');
const currentUser={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر',permissions:[{viewId:'backup',canView:1,canRecord:new URLSearchParams(location.search).get('can-record')==='1'?1:0,canEdit:0,canApprove:0}]};
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><BackupRestoreView currentUser={currentUser}/></main>);
