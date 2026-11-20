// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck — synthetic localhost-only UI fixture.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {PurchaseView} from '../../app/components/workspaces/PurchaseView';
import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
window.fetch=async()=>Response.json({definitions:[],requests:[],history:[]});
const params=new URLSearchParams(location.search),role=params.get('role')||'manager';
const id=({manager:'usr-milad-zamani',buyer:'usr-saghian',receiver:'usr-ghavamzadeh',requester:'archive-test-requester'})[role];
const user:any={id,username:role,displayName:'کاربر آزمون',roleTitle:role,email:'',mobile:'',isActive:true,permissions:[{viewId:'purchase',canView:1,canRecord:1,canEdit:role==='manager'?1:0,canApprove:role==='manager'?1:0}]};
const statuses=['pending','purchased','partially_received','received','rejected','cancelled'];
const requests:any[]=statuses.map(status=>({id:status,requestNo:'PR-'+status,subject:'قلم '+status,status,warehouseId:'',supplierName:'',priority:'normal',items:JSON.stringify([{itemName:'قطعه',quantity:2,unit:'عدد'}]),notes:'',approvalComment:'',attachmentUrl:'',attachmentName:'',attachmentType:'',attachmentData:'',requestedByUserId:id,requestedByName:'کاربر آزمون',approvedByName:'',approvedAt:'',buyerName:'',purchasedAt:'',receivedAt:'',createdAt:'2026-11-01 09:00:00'}));
function App(){const[section,setSection]=useState(params.get('section')||'history');return <><nav><button onClick={()=>setSection('requests')}>آزمون باز</button><button onClick={()=>setSection('history')}>آزمون آرشیو</button></nav><PurchaseView currentUser={user} warehouses={[]} requests={requests} history={[]} section={section} onChanged={async()=>{}}/></>;}
createRoot(document.getElementById('root')!).render(<App/>);
