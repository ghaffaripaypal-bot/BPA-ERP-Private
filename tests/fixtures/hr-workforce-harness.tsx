// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck
import {createRoot} from 'react-dom/client';
import {JalaliDatePicker} from '../../app/components/workspaces/WorkspaceShared';
import {PersonnelWorkRecords} from '../../app/sections/PersonnelWorkRecords';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/form-review.css';
import '../../app/design-system.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const manager=new URLSearchParams(location.search).has('manager');
const personnel=[{id:'SELF',personnelNo:'23',fullName:'پرسنل خود'},{id:'ASSEMBLY',personnelNo:'132',fullName:'پرسنل مونتاژ'},{id:'INJECTION',personnelNo:'131',fullName:'پرسنل تزریق'}];
const data={personnel,missionPersonnel:manager?personnel:[personnel[0]],rows:[
 {id:'W1',personnelId:'ASSEMBLY',personnelName:'پرسنل مونتاژ',workType:'overtime',workDate:'1405/08/02',startTime:'16:00',endTime:'18:00',minutes:120,notes:'کارکرد مونتاژ ثبت‌شده',createdByName:'ثبت‌کننده اصلی',revision:'revision-1'},
 {id:'W2',personnelId:'INJECTION',personnelName:'پرسنل تزریق',workType:manager?'mission':'overtime',workDate:'1405/08/01',startTime:'16:00',endTime:'17:00',minutes:60,notes:'کارکرد تزریق ثبت‌شده',createdByName:'ثبت‌کننده اصلی',revision:'revision-2'},
],permissions:{canRecord:true,canEdit:manager,canRecordMission:true}};
window.__hrWorkWrites=[];
window.fetch=async(input,init)=>{
 if(String(input)!=='/api/payroll?scope=work')throw Error('Unexpected fixture request: '+input);
 if(init?.method==='POST'){
  const payload=JSON.parse(String(init.body));window.__hrWorkWrites.push(payload);
  if(payload.action==='update-work'){const row=data.rows.find(row=>row.id===payload.id);Object.assign(row,{personnelId:payload.personnelId,personnelName:personnel.find(p=>p.id===payload.personnelId)?.fullName,workType:payload.workType,notes:payload.notes,revision:row.revision+'-updated'});}
 }
 return Response.json(data);
};
createRoot(document.getElementById('root')!).render(<main dir="rtl" className="content"><PersonnelWorkRecords DatePicker={JalaliDatePicker}/></main>);
