import {createRoot} from 'react-dom/client';
import {FormDraftProvider} from '../../app/components/FormDraft';
import {PayrollView} from '../../app/components/workspaces/PayrollView';
import {leaveRevision} from '../../app/lib/payroll-leave.mjs';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/form-review.css';
import '../../app/design-system.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('actor')||'supervisor';
const all=['manager','rostami'].includes(mode),canEdit=mode!=='unlinked'&&mode!=='readonly',canCreate=canEdit&&mode!=='editonly';
const people=[{id:'SELF',personnelNo:'00123',fullName:'شخص خود',isActive:1},{id:'TEAM',personnelNo:'00234',fullName:'عضو تیم',isActive:1},{id:'INACTIVE',personnelNo:'00345',fullName:'شخص بایگانی',isActive:0}];
const leaves=[{id:'L-SELF',personnelId:'SELF',personnelName:'شخص خود',leaveCategory:'annual',leaveType:'daily',leaveDate:'1405/07/01',leaveEndDate:'1405/07/01',durationDays:1,coveredDates:'["1405/07/01"]',startTime:'',endTime:'',minutes:0,notes:'خود',status:'registered',createdByName:'آزمون محلی',createdAt:'2026-10-05'},
 {id:'L-TEAM',personnelId:'TEAM',personnelName:'عضو تیم',leaveCategory:'annual',leaveType:'daily',leaveDate:'1405/07/01',leaveEndDate:'1405/07/01',durationDays:1,coveredDates:'["1405/07/01"]',startTime:'',endTime:'',minutes:0,notes:'سابقه قابل مشاهده تیم',status:'registered',createdByName:'آزمون محلی',createdAt:'2026-10-05'},
 {id:'L-INACTIVE',personnelId:'INACTIVE',personnelName:'شخص بایگانی',leaveCategory:'annual',leaveType:'daily',leaveDate:'1405/07/01',leaveEndDate:'1405/07/01',durationDays:1,coveredDates:'["1405/07/01"]',startTime:'',endTime:'',minutes:0,notes:'تاریخی',status:'registered',createdByName:'آزمون محلی',createdAt:'2026-10-05'}];
if(mode==='reviewer')Object.assign(leaves[1],{leaveType:'hourly',startTime:'16:00',endTime:'18:00',minutes:120,status:'pending_manager',canReview:true,canAdjustTime:true});
const visible=all?people:['supervisor','reviewer'].includes(mode)?people.slice(0,2):mode==='unlinked'?[]:people.slice(0,1);
const data=()=>({personnel:visible.filter(person=>person.isActive),leavePersonnel:visible.filter(person=>person.isActive),leaveWriteScope:{all,personnelIds:all||mode==='unlinked'?[]:['SELF']},shifts:[],payrollEntries:[],attendance:[],leaves:leaves.filter(row=>visible.some(person=>person.id===row.personnelId)).map(row=>({...row,revision:leaveRevision(row)})),advances:[],importBatches:[],permissions:{canManage:false,canRecord:canEdit,canEditPersonnel:false,canEditLeaves:canEdit,canCreateLeaves:canCreate}});
(window as any).__leaveWrites=[];
window.fetch=async(input,init)=>{
 const path=new URL(String(input),location.origin).pathname;
 if(path==='/api/master-definitions')return Response.json({definitions:[]});
 if(path==='/api/payroll'){
  if(init?.method==='POST'){
   const payload=JSON.parse(String(init.body));(window as any).__leaveWrites.push(payload);
   if(mode==='reviewer'&&payload.action==='adjust-leave-time'){
    Object.assign(leaves[1],{startTime:payload.startTime,endTime:payload.endTime});return Response.json(data());
   }
   if(mode==='reviewer'&&payload.action==='approve-leave'){
    Object.assign(leaves[1],{status:'registered',canReview:false,canAdjustTime:false,reviewClosed:true});return Response.json(data());
   }
   if(!canEdit||(payload.action==='save-leave'&&!canCreate)||(!all&&payload.personnelId!=='SELF'))return Response.json({error:'دسترسی ندارید.'},{status:403});
   if(payload.action==='save-leave')leaves.push({...leaves[0],...payload,id:'L-NEW',personnelName:people.find(person=>person.id===payload.personnelId)?.fullName});
  }
  return Response.json(data());
 }
 throw Error('Unexpected fixture request '+path);
};
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId="usr-local"><main className="content" style={{padding:16}}><PayrollView leaveOnly/></main></FormDraftProvider>);
