import {createRoot} from 'react-dom/client';import {UserAdminView} from '../../app/components/workspaces/UserAdminView';import '../../app/globals.css';import '../../app/release-theme.css';
if(location.hostname!=='127.0.0.1')throw Error('Local fixture only');
window.fetch=async(input:any)=>{const url=new URL(String(input),location.origin);if(url.pathname!=='/api/manager-daily-log')return Response.json({error:'Unexpected test request'},{status:500});(window as any).lastLogQuery=url.search;return Response.json({rows:[{id:'event1',source:'audit',area:'warehouse',action:'transfer',reference:'TEST-ONLY',actor:'همکار آزمایشی',status:'recorded',createdAt:'2026-10-27T12:00:00Z'},{id:'event2',source:'sms',area:'daily-reports',action:'daily-reminder',reference:'2026-10-27',actor:'',status:'failed',createdAt:'2026-10-27T14:00:00Z'}],nextCursor:null})};
const canRead=!new URLSearchParams(location.search).has('denied');
const roleTitle='همکار آزمایشی',permissions=[
 {viewId:'admin',canView:1},{viewId:'admin:roles',canView:0},{viewId:'admin:users',canView:0},{viewId:'admin:daily-log',canView:Number(canRead)},
].map(row=>({...row,roleTitle,canRecord:0,canEdit:0,canApprove:0}));
const user={id:'delegated-log-viewer',username:'log-test',displayName:'همکار آزمایشی',roleTitle,email:'',mobile:'',isActive:1,permissions};
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:20}}><UserAdminView currentUser={user} users={[]} onChanged={()=>{}} onSessionChanged={()=>{}}/></main>);
