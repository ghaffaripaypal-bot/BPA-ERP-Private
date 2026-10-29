// @ts-nocheck
import {createRoot} from 'react-dom/client';import {PersonnelWorkRecords} from '../../app/sections/ProductionEdits';import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const manager=new URLSearchParams(location.search).has('rostami');
const data={personnel:[{id:'SELF',personnelNo:'39',fullName:'پرسنل خود'},{id:'TEAM',personnelNo:'63',fullName:'پرسنل مجاز تیم'}],rows:[{id:'W1',personnelId:'TEAM',personnelName:'پرسنل مجاز تیم',workType:'overtime',workDate:'1405/08/02',startTime:'16:00',endTime:'18:00',minutes:120,notes:'کارکرد ثبت‌شده',createdByName:'ثبت‌کننده اصلی',revision:'revision-1'}],permissions:{canRecord:true,canEdit:manager,canRecordMission:false}};
window.__workWrites=[];window.__rejectEdit=false;
window.fetch=async(input,init)=>{if(init?.method==='POST'){const p=JSON.parse(String(init.body));window.__workWrites.push(p);if(p.action==='update-work'){if(window.__rejectEdit)return Response.json({error:'خطای آزمایشی اصلاح'},{status:409});data.rows[0]={...data.rows[0],notes:p.notes,revision:'revision-2'};}}return Response.json(data);};
const DatePicker=({label,...props})=><label>{label}<input {...props}/></label>;
createRoot(document.getElementById('root')!).render(<main dir="rtl" className="content"><PersonnelWorkRecords DatePicker={DatePicker}/></main>);
