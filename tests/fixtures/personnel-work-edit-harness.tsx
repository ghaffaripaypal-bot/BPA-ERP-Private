// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck
import {createRoot} from 'react-dom/client';import {PersonnelWorkRecords} from '../../app/sections/ProductionEdits';import '../../app/globals.css';
import {JalaliDatePicker} from '../../app/components/workspaces/WorkspaceShared';
import {FormDraftProvider} from '../../app/components/FormDraft';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const manager=new URLSearchParams(location.search).has('rostami');
const data={personnel:[{id:'SELF',personnelNo:'39',fullName:'پرسنل خود'},{id:'TEAM',personnelNo:'63',fullName:'پرسنل مجاز تیم'}],rows:[{id:'W1',personnelId:'TEAM',personnelName:'پرسنل مجاز تیم',workType:'overtime',workDate:'1405/08/02',startTime:'16:00',endTime:'18:00',minutes:120,notes:'کارکرد ثبت‌شده',createdByName:'ثبت‌کننده اصلی',revision:'revision-1'}],permissions:{canRecord:true,canEdit:manager,canRecordMission:false}};
if(new URLSearchParams(location.search).has('finalReview')){
 Object.assign(data.rows[0],{canReview:true,canAdjustTime:true,status:'pending_manager'});
}
window.__workWrites=[];window.__rejectEdit=false;
const retry=new URLSearchParams(location.search).has('retry');
window.fetch=async(input,init)=>{if(init?.method==='POST'){const p=JSON.parse(String(init.body));window.__workWrites.push(p);if(p.action==='adjust-work-time')Object.assign(data.rows[0],{startTime:p.startTime,endTime:p.endTime,revision:'revised-time'});
 if(p.action==='approve-work')Object.assign(data.rows[0],{canReview:false,canAdjustTime:false,status:'registered',reviewClosed:true});
 if(p.action==='update-work'){if(window.__rejectEdit)return Response.json({error:'خطای آزمایشی اصلاح'},{status:409});data.rows[0]={...data.rows[0],notes:p.notes,revision:'revision-2'};}if(retry&&p.action==='save-work-group'){
 if(window.__holdGroup400){
  await new Promise(resolve=>{window.__releaseGroup400=resolve;});
  return Response.json({error:'رد آزمایشی نخستین درخواست'},{status:400});
 }
 const keys=JSON.parse(sessionStorage.getItem('fixture-committed-work')||'[]');
 if(!keys.includes(p.requestKey))sessionStorage.setItem('fixture-committed-work',JSON.stringify([...keys,p.requestKey]));
 if(!sessionStorage.getItem('fixture-lost-response')){sessionStorage.setItem('fixture-lost-response','yes');throw Error('پاسخ آزمایشی پس از ثبت قطع شد');}
 }if(p.action==='save-work-group')return Response.json({...data,groupReceipt:{status:'committed',count:p.personnelIds.length}});}
 const lookup=new URL(String(input),location.origin).searchParams.get('groupRequestKey');
 if(lookup){
  const keys=JSON.parse(sessionStorage.getItem('fixture-committed-work')||'[]');
  return keys.includes(lookup)?Response.json({groupReceipt:{status:'committed',count:1}}):Response.json({error:'missing'},{status:404});
 }return Response.json(data);};
const form=<main dir="rtl" className="content"><PersonnelWorkRecords DatePicker={JalaliDatePicker}/></main>;
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId="fixture-rostami">{form}</FormDraftProvider>);
