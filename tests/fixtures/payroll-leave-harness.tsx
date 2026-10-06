import {createRoot} from 'react-dom/client';
import {PayrollView} from '../../app/page';
import {personnelSummary} from '../../app/lib/personnel-summary.mjs';
import {hoursToMinutes,leaveRevision} from '../../app/lib/payroll-leave.mjs';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const leaveOnly=new URLSearchParams(location.search).has('leaveOnly');
const canEdit=!new URLSearchParams(location.search).has('readonly');
const personnel=[{id:'P10',personnelNo:'10',fullName:'نفر ده',isActive:1},{id:'P2',personnelNo:'2',fullName:'نفر دو',isActive:1},{id:'P1',personnelNo:'1',fullName:'نفر یک',isActive:1}].map(p=>({...p,department:'مونتاژ',jobTitle:'اپراتور',defaultShiftId:'SHIFT-1'}));
let leaves:any[]=[{id:'L1',personnelId:'P1',personnelName:'نفر یک',leaveCategory:'annual',leaveType:'hourly',leaveDate:'1405/07/01',leaveEndDate:'1405/07/01',durationDays:1,coveredDates:'["1405/07/01"]',startTime:'08:00',endTime:'17:00',minutes:540,notes:'ثبت آزمایشی',status:'registered',createdByName:'آزمون محلی',createdAt:'2026-10-05'}];
let opening:any={asOfDate:'1405/06/01',usedDays:3,usedMinutes:30,notes:'مبنای نمونه'};
let lastPayload:any=null;
const data=()=>({personnel,shifts:[],payrollEntries:[],attendance:[],leaves:leaves.map(row=>({...row,revision:leaveRevision(row)})),advances:[],importBatches:[],permissions:{canManage:!leaveOnly,canRecord:true,canEditPersonnel:!leaveOnly&&canEdit,canEditLeaves:canEdit}});
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin),p=init.method==='POST'?JSON.parse(String(init.body)):null;
 if(p){lastPayload=p;document.querySelector('#last-payload')!.textContent=JSON.stringify(lastPayload,null,2);}
 if(url.pathname==='/api/master-definitions')return Response.json({definitions:[]});
 if(url.pathname==='/api/personnel-summary'){
   if(p){opening={asOfDate:p.asOfDate,usedDays:Number(p.usedDays),usedMinutes:hoursToMinutes(p.usedHours),notes:p.notes};return Response.json({ok:true});}
   const id=url.searchParams.get('personnelId')||'',from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';
   return Response.json({person:personnel.find(p=>p.id===id),...personnelSummary(leaves.filter(row=>row.personnelId===id),[],opening,from,to),openingRevision:JSON.stringify(opening),canEdit});
 }
 if(url.pathname==='/api/payroll'){
   if(p){
    if(p.action==='cancel-leave')leaves=leaves.map(row=>row.id===p.id?{...row,status:'cancelled'}:row);
    else if(['save-leave','update-leave'].includes(p.action)){
     const person=personnel.find(person=>person.id===p.personnelId)!;
     const mins=(v:string)=>{const [h,m]=v.split(':').map(Number);return h*60+m;};
     const row={id:p.id||'L2',...p,personnelName:person.fullName,leaveEndDate:p.leaveEndDate||p.leaveDate,durationDays:1,coveredDates:JSON.stringify([p.leaveDate]),minutes:p.leaveType==='hourly'?mins(p.endTime)-mins(p.startTime):0,status:'registered',createdByName:'آزمون محلی',createdAt:'2026-10-05'};
     leaves=[...leaves.filter(old=>old.id!==row.id),row];
    }else throw Error('Unsupported local write');
   }
   return Response.json(data());
 }
 throw Error(`Unexpected local URL: ${url.pathname}`);
};
const initialTab=(new URLSearchParams(location.search).get('tab')||'leaves') as Parameters<typeof PayrollView>[0]['initialTab'];
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><PayrollView initialTab={initialTab} leaveOnly={leaveOnly} onTabChange={tab=>history.replaceState({},'',`?tab=${tab}`)}/><pre id="last-payload" dir="ltr" style={{whiteSpace:'pre-wrap'}}/></main>);
