import {createRoot} from 'react-dom/client';
import {PayrollView} from '../../app/components/workspaces/WorkspaceViews';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const attendance=Array.from({length:1519},(_,index)=>({
  id:`ATT-${index+1}`,personnelId:'PERSON-1',personnelName:index===1518?'کاربر قدیمی قابل جست‌وجو':`کاربر آزمایشی ${index+1}`,
  deviceCode:`D-${index+1}`,workDate:'1405/07/03',weekday:'جمعه',status:'حاضر',firstIn:'07:00',lastOut:'17:00',
  workedMinutes:600,overtimeMinutes:0,undertimeMinutes:0,delayMinutes:0,earlyLeaveMinutes:0,hourlyLeaveMinutes:0,
  sourceFile:'fixture.xlsx',createdAt:'2026-09-25',
}));
const manualMode=new URLSearchParams(location.search).has('manual');
const manualRows=[{...attendance[0],attendanceSource:'manual',calculationPending:true,overtimeMinutes:null,undertimeMinutes:null,delayMinutes:null,earlyLeaveMinutes:null,hourlyLeaveMinutes:null}];
window.fetch=async(input,init)=>{
  if(init?.method==='POST')throw Error('Fixture must not save payroll data');
  const path=new URL(String(input),location.origin).pathname;
  if(path==='/api/master-definitions')return Response.json({definitions:[]});
  if(path==='/api/payroll')return Response.json({personnel:[],shifts:[],payrollEntries:manualMode?[{id:'PAY-MANUAL',personnelId:'PERSON-1',personnelName:'تردد دستی آزمون',periodLabel:'1405/07',workDays:1,overtimeMinutes:0,undertimeMinutes:0}]:[],attendance:manualMode?manualRows:attendance,leaves:[],advances:[],importBatches:[],permissions:{canManage:true,canRecord:true,canEditPersonnel:true}});
  throw Error(`Unexpected fixture request: ${path}`);
};
const initialTab=(new URLSearchParams(location.search).get('tab')||'attendance') as Parameters<typeof PayrollView>[0]['initialTab'];
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><PayrollView initialTab={initialTab} onTabChange={tab=>history.replaceState({},'',`?tab=${tab}`)}/></main>);
