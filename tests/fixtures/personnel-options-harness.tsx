import {createRoot} from 'react-dom/client';
import {PayrollView} from '../../app/components/workspaces/PayrollView';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('mode');
const definitions=[
 {id:'D1',category:'department',name:'مونتاژ',sortOrder:1,isActive:1},
 {id:'D2',category:'department',name:'واحد سفارشی آزمون',sortOrder:2,isActive:1},
 {id:'D3',category:'department',name:'کنترل کیفیت',sortOrder:3,isActive:1},
 {id:'D4',category:'department',name:'واحد غیرفعال آزمون',sortOrder:4,isActive:0},
 {id:'J1',category:'job_title',name:'اپراتور',sortOrder:1,isActive:1},
 {id:'J2',category:'job_title',name:'سمت سفارشی آزمون',sortOrder:2,isActive:1},
 {id:'J3',category:'job_title',name:'مسئول کنترل کیفیت',sortOrder:3,isActive:1},
 {id:'J4',category:'job_title',name:'سمت غیرفعال آزمون',sortOrder:4,isActive:0},
];
const person={id:'PERSON-LOCAL',personnelNo:'LOCAL-ONLY',fullName:'شخص ساختگی قدیمی',department:'واحد قدیمی خارج از تعاریف',jobTitle:'سمت قدیمی خارج از تعاریف',isActive:true};
const data=()=>({personnel:[person],shifts:[],payrollEntries:[],attendance:[],leaves:[],advances:[],importBatches:[],permissions:{canManage:true,canRecord:true,canEditPersonnel:mode!=='readonly'}});
const teamOnly=mode==='team'||mode==='team-none'||mode==='team-stale';
const subtreeMember={id:'TEAM-A',personnelNo:'LAB-A',fullName:'اپراتور زیرشاخهٔ آزمون',department:'کنترل کیفیت',jobTitle:'بازرس'};
let supervision={personnelId:person.id,directSupervisorUserId:'',actingSupervisorUserId:'',effectiveSupervisorName:'سرپرست چارت آزمون',revision:0};
const supervisionAccounts=[{id:'DIRECT-LAB',name:'مدیر مستقیم آزمون'},{id:'ACTING-LAB',name:'سرپرست موقت آزمون'}];
let release:()=>void=()=>{};
const pending=new Promise<void>(resolve=>{release=resolve;});
const supervisionWrites:unknown[]=[];
Object.assign(window,{__personnelWrites:[],__supervisionWrites:supervisionWrites,__releaseDefinitions:release});
let definitionsReads=0;
window.fetch=async(input,init)=>{
 const url=new URL(String(input),location.origin);
 if(url.pathname==='/api/master-definitions'){
  definitionsReads++;
  if(mode==='loading')await pending;
  if(mode==='error'&&definitionsReads===1)return Response.json({error:'خطای ساختگی دریافت تعاریف'},{status:503});
  return Response.json({definitions:mode==='empty'?[]:definitions});
 }
 if(url.pathname==='/api/payroll'){
  if(url.searchParams.get('scope')==='personnel-supervision'){
   if(mode==='supervision-denied')return Response.json({error:'دسترسی آزمون رد شد.'},{status:403});
   if(init?.method==='POST'){
    const body=JSON.parse(String(init.body));supervisionWrites.push(body);
    if(body.expectedRevision!==supervision.revision)return Response.json({error:'انتساب هم‌زمان عوض شد.'},{status:409});
    supervision={...supervision,directSupervisorUserId:body.directSupervisorUserId,actingSupervisorUserId:body.actingSupervisorUserId,
      effectiveSupervisorName:supervisionAccounts.find(account=>account.id===(body.actingSupervisorUserId||body.directSupervisorUserId))?.name||'سرپرست چارت آزمون',revision:supervision.revision+1};
   }
   return Response.json({supervision,accounts:supervisionAccounts,permissions:{canEdit:true}});
  }
  if(teamOnly&&url.searchParams.get('scope')==='leaves'){
   const teamPersonnel=mode==='team-none'?[]:[subtreeMember];
   const leaves=teamPersonnel.map(member=>({id:'TEAM-LEAVE',personnelId:member.id,personnelName:member.fullName,leaveType:'daily',
     leaveCategory:'annual',leaveDate:'1405/09/10',leaveEndDate:'1405/09/10',status:'registered',revision:'leave-revision',durationDays:1}));
   return Response.json({...data(),teamPersonnel,leaves,leavePersonnel:teamPersonnel.map(member=>({...member,isActive:true})),
     leaveWriteScope:{all:false,personnelIds:teamPersonnel.map(member=>member.id)},...(mode==='team-stale'?{}:{leaveEditScope:{all:false,personnelIds:[]}}),
     permissions:{canCreateLeaves:true,canEditLeaves:true,canEditPersonnel:false}});
  }
  if(init?.method==='POST')(window as any).__personnelWrites.push(JSON.parse(String(init.body)));
  return Response.json(data());
 }
 throw Error('Unexpected local fixture request: '+url.pathname);
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><PayrollView initialTab="personnel" leaveOnly={teamOnly} canViewOrgChart={mode==='supervision'||mode==='supervision-denied'}/></main>);
