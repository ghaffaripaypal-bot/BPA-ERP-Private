import {createRoot} from 'react-dom/client';
import DetailedAccessEditor from '../../app/components/DetailedAccessEditor';
import {resolveAccess} from '../../app/lib/access-policy.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local copy only');
let rows=[{viewId:'payroll',canView:1,canRecord:1,canEdit:1,canApprove:0,canDelete:0,canExport:0,canPrint:0}],revision=1;
const userMode=new URLSearchParams(location.search).has('stockOnly');
const protectedMode=new URLSearchParams(location.search).has('protected');
const roleTitle=userMode?'کمک‌سرپرست تولید':'نقش آزمون';
const baseline=userMode?resolveAccess(roleTitle,[{viewId:'forms',canView:1,canRecord:1,canEdit:1,canApprove:0}]):[];
if(userMode)rows=[];
if(protectedMode&&!userMode)rows.push(
 {viewId:'factory-manager',canView:1,canRecord:0,canEdit:0,canApprove:0,canDelete:0,canExport:0,canPrint:0},
 {viewId:'warehouse',canView:1,canRecord:1,canEdit:1,canApprove:0,canDelete:0,canExport:0,canPrint:0},
 {viewId:'warehouse:manage-settings',canView:1,canRecord:1,canEdit:1,canApprove:0,canDelete:0,canExport:0,canPrint:0});
(window as any).base14Saves=[];
window.fetch=async(_url,init)=>{
 if(init?.method==='POST'){const body=JSON.parse(String(init.body));(window as any).base14Saves.push(body);rows=body.rows;revision++;}
 return Response.json({rows,baseline,effective:resolveAccess(roleTitle,userMode?baseline:rows,userMode?rows:[]),revision,displayName:userMode?'کاربر آزمون':'نقش آزمون',roleTitle,canManageProtectedGrants:protectedMode});
};
const items=[{id:'dashboard',label:'داشبورد',group:'عمومی'},{id:'payroll',label:'حقوق',group:'عمومی'},{id:'warehouse',label:'انبار',group:'عمومی'},{id:'backup',label:'پشتیبان',group:'عمومی'}];
createRoot(document.getElementById('root')!).render(<main style={{padding:16}}><DetailedAccessEditor kind={userMode?'user':'role'} id={userMode?'usr-fixture':'نقش آزمون'} items={items} canEdit/></main>);
