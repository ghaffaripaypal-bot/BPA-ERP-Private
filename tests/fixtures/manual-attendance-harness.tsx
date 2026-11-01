import {createRoot} from 'react-dom/client';
import ManualAttendance from '../../app/components/ManualAttendance';
import '../../app/globals.css';
import '../../app/design-system.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const reviewer=new URLSearchParams(location.search).has('reviewer'),writes:any[]=[];
(window as any).__manualWrites=writes;
let requests:any[]=reviewer?[{id:'MAT-FIXTURE',kind:'device-correction',personnelId:'SELF',personnelName:'نمونه محلی',workDate:'1405/07/20',firstIn:'07:00',lastOut:'17:00',workedMinutes:600,reason:'device-failure',notes:'نمونه مصنوعی',status:'pending',revision:0,createdByName:'ثبت‌کننده آزمایشی'}]:[];
window.fetch=async(input,init)=>{if(!String(input).startsWith('/api/manual-attendance'))throw Error('Unexpected request '+input);if(init?.method==='POST'){const p=JSON.parse(String(init.body));writes.push(p);if(p.action==='request')requests.push({...p,id:'MAT-NEW',status:'pending',revision:0,personnelName:'نمونه محلی'});else requests=requests.map(r=>r.id===p.id?{...r,status:p.action==='approve'?'approved':'rejected',revision:r.revision+1,reviewedByName:'بازبین محلی'}:r);return Response.json({ok:true});}const q=new URL(String(input),'http://test.invalid').searchParams;return Response.json({personnel:[{id:'SELF',fullName:'نمونه محلی'}],canRequest:true,canApprove:reviewer,monthLockAvailable:false,requests,attendance:reviewer&&q.get('personnelId')&&q.get('workDate')?[{id:'DEV',personnelId:'SELF',workDate:'1405/07/20',firstIn:'08:00',lastOut:'16:00',workedMinutes:480,sourceRevision:'fixture-source-revision'}]:[]});};
function DatePicker({label,value,onChange}:any){return <label>{label}<input aria-label={label} value={value} onChange={e=>onChange(e.target.value)}/></label>;}
createRoot(document.getElementById('root')!).render(<ManualAttendance DatePicker={DatePicker}/>);
