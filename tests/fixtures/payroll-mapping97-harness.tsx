import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges} from '../../app/page';
import {PayrollView} from '../../app/components/workspaces/WorkspaceViews';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const personnel=[{id:'MAP97',personnelNo:'MAP97',fullName:'شخص ساختگی',isActive:true,department:'آزمون',jobTitle:'آزمون',agreedSalary:30000000}];
const entry={id:'ROW97',personnelId:'MAP97',personnelName:'شخص ساختگی',periodLabel:'1405/07',baseSalary:30000000,overtimeAmount:1000000,undertimeAmount:100000,insuranceDeduction:200000,taxDeduction:300000,otherEarnings:400000,notes:'ردیف منتخب محفوظ',workDays:30,overtimeMinutes:95,undertimeMinutes:17,lunchCost:10000,disciplinaryFine:20000,dailyReportFine:2000000,performanceFine:30000,performanceReward:500000,advanceDeduction:40000,otherDeductions:50000,grossPay:31900000,totalDeductions:2750000,netPay:29150000};
const data={personnel,leavePersonnel:[],shifts:[],payrollEntries:[entry],dailyReportPenalties:[],attendance:[],leaves:[],advances:[],importBatches:[],permissions:{canManage:false,canRecord:true,canEditPersonnel:true,canEditLeaves:false}};
const fixture=window as any;fixture.__writes=[];
window.addEventListener('bpa:confirm-form-context',(event:any)=>{event.detail.handled=true;event.detail.complete(true);});
window.fetch=async(input,init)=>{
 const path=new URL(String(input),location.origin).pathname;
 if(path==='/api/master-definitions')return Response.json({definitions:[]});
 if(path==='/api/payroll'){
  if(init?.method==='POST'){const payload=JSON.parse(String(init.body));if(payload.action!=='import-payroll')throw Error('Unexpected mutation');fixture.__writes.push(payload);}
  return Response.json(structuredClone(data));
 }
 throw Error(`Unexpected fixture request: ${path}`);
};
function Harness(){useUnsavedFormChanges();return <main className="content" style={{padding:16}}><PayrollView initialTab="payroll"/></main>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
