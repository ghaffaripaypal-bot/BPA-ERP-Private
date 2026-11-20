import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges} from '../../app/page';
import {PayrollView} from '../../app/components/workspaces/PayrollView';
import {PersonnelSummary} from '../../app/sections/PersonnelSummary';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const personnel=[{id:'P1',personnelNo:'TEST-1',fullName:'پرسنل ساختگی',isActive:true,department:'آزمون',jobTitle:'آزمون',agreedSalary:24000000}];
const entry={id:'ROW1',personnelId:'P1',personnelName:'پرسنل ساختگی',periodLabel:'1405/07',baseSalary:24000000,notes:'ردیف انتخابی محفوظ',workDays:23,overtimeMinutes:95,undertimeMinutes:17,lunchCost:1234567,disciplinaryFine:100000,dailyReportFine:2000000,performanceFine:300001,performanceReward:410002,advanceDeduction:510003,advanceSequence:1,otherDeductions:610004,serviceDriverCost:710005,grossPay:24000000,totalDeductions:5999999,netPay:18000001};
const data={personnel,leavePersonnel:[],shifts:[],payrollEntries:[entry],dailyReportPenalties:[{id:'F1',personnelId:'P1',userName:'کاربر ساختگی',personnelName:'پرسنل ساختگی',reportDate:'2026-10-19',periodLabel:'1405/07',ordinal:1,amountRial:2000000,status:'posted'}],attendance:[],leaves:[],advances:[{id:'A1',personnelId:'P1',personnelName:'پرسنل ساختگی',advanceNo:'MS-TEST',status:'active',firstDeductionPeriod:'1405/07',amount:510003,installmentCount:1,installmentAmount:510003,requestDate:'1405/07/01',notes:'داده ساختگی'}],importBatches:[],permissions:{canManage:false,canRecord:true,canEditPersonnel:true,canEditLeaves:false,canExport:true},snapshotComplete:true,pagination:{hasMore:false}};
const fixture=window as any;fixture.__writes=[];fixture.__original=structuredClone(data);
window.addEventListener('bpa:confirm-form-context',(event:any)=>{event.detail.handled=true;event.detail.complete(true);});
window.fetch=async(input,init)=>{
 const path=new URL(String(input),location.origin).pathname;
 if(path==='/api/master-definitions')return Response.json({definitions:[]});
 if(path==='/api/access-operation')return Response.json({ok:true});
 if(path==='/api/personnel-summary'&&!init?.method)return Response.json({person:personnel[0],from:'1405/07/01',to:'1405/07/30',canViewLeaves:false,canEdit:false,advances:{active:510003}});
 if(path==='/api/payroll'){
  if(init?.method==='POST'){
   const payload=JSON.parse(String(init.body));if(payload.action!=='import-payroll')throw Error('Unexpected mutation');fixture.__writes.push(payload);
  }
  return Response.json(structuredClone(data));
 }
 throw Error(`Unexpected fixture request: ${path}`);
};
function FixtureDatePicker({label,value,onChange,required}:any){return <label>{label}<input aria-label={label} value={value} required={required} onChange={event=>onChange(event.target.value)}/></label>;}
function Harness(){useUnsavedFormChanges();if(new URLSearchParams(location.search).has("summary"))return <main className="content" style={{padding:16}}><PersonnelSummary personnel={personnel} DatePicker={FixtureDatePicker}/></main>;return <main className="content" style={{padding:16}}><PayrollView initialTab="payroll"/></main>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
