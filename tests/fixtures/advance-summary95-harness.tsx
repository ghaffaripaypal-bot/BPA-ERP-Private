import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges} from '../../app/page';
import {PayrollView} from '../../app/components/workspaces/WorkspaceViews';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),role=params.get('role')||'all';
const personnel=['P1','P2','P3','P4'].map((id,index)=>({id,personnelNo:String(index+1),fullName:`پرسنل آزمایشی ${index+1}`,isActive:id!=='P4',department:'آزمون',jobTitle:'آزمون'}));
const advances=[['B','P1','1405/07',200],['A','P1','1405/06',100],['F','P2','1405/09',400],['Z','P3','1405/07',300],['I','P4','1405/07',500],['S','P2','1405/07',800]].map(([id,personnelId,firstDeductionPeriod,amount])=>({id,personnelId,personnelName:personnel.find(person=>person.id===personnelId)?.fullName,advanceNo:`MS-${id}`,status:id==='S'?'settled':'active',firstDeductionPeriod,amount,installmentCount:1,installmentAmount:amount,requestDate:'1405/07/01',notes:'داده مصنوعی',revision:`revision-${id}`}));
const data={personnel,leavePersonnel:[],shifts:[],payrollEntries:[{id:'ROW-Z',personnelId:'P3',personnelName:'پرسنل آزمایشی 3',periodLabel:'1405/07',advanceDeduction:0,workDays:0}],attendance:[],leaves:[],advances,importBatches:[],permissions:{canManage:false,canRecord:['all','record'].includes(role),canEditPersonnel:['all','edit'].includes(role),canEditLeaves:false}};
const fixture=window as any;
fixture.__writes=[];fixture.__guardRequests=0;fixture.__allowGuard=false;
window.addEventListener('bpa:confirm-form-context',(event:any)=>{event.detail.handled=true;fixture.__guardRequests++;if(fixture.__holdGuard)fixture.__pendingGuard=event.detail.complete;else event.detail.complete(fixture.__allowGuard);});
window.fetch=async(input,init)=>{
 const path=new URL(String(input),location.origin).pathname;
 if(path==='/api/master-definitions')return Response.json({definitions:[]});
 if(path==='/api/payroll'){
  if(init?.method==='POST'){
   const payload=JSON.parse(String(init.body));fixture.__writes.push(payload);
   if(payload.action==='update-advance'){
    const row=data.advances.find(row=>row.id===payload.id)!;
    row.firstDeductionPeriod=payload.firstDeductionPeriod;
    if(fixture.__includePayrollRowOnAdvanceSave)data.payrollEntries.push({id:'RACE-ROW-P1',personnelId:'P1',personnelName:'پرسنل آزمایشی 1',periodLabel:'1405/07',advanceDeduction:0,workDays:0});
   }else if(payload.action==='save-payroll'){
    data.payrollEntries.push({...payload,id:'NEW-ROW',advanceDeduction:Number(payload.advanceDeduction)});
   }else if(payload.action==='import-payroll'){
    data.payrollEntries.push({id:'IMPORT-P1',personnelId:'P1',personnelName:'پرسنل آزمایشی 1',periodLabel:'1405/07',advanceDeduction:0,workDays:0});
   }else throw Error(`Unexpected mutation ${payload.action}`);
  }
  return Response.json(structuredClone(data));
 }
 throw Error(`Unexpected fixture request: ${path}`);
};
function Harness(){useUnsavedFormChanges();return <main className="content" style={{padding:16}}><PayrollView initialTab={(params.get('tab')||'advances') as any} leaveOnly={params.get('leaveOnly')==='1'}/></main>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
