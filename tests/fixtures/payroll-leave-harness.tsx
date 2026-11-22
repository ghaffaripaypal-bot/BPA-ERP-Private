import {createRoot} from 'react-dom/client';
import {exportVisibleTablesToExcel,useUnsavedFormChanges} from '../../app/page';
import {FormDraftProvider} from '../../app/components/FormDraft';
import {PayrollView} from '../../app/components/workspaces/PayrollView';
import {personnelSummary} from '../../app/lib/personnel-summary.mjs';
import {advanceRevision} from '../../app/lib/payroll-advance.mjs';
import {hoursToMinutes,leaveRevision} from '../../app/lib/payroll-leave.mjs';
import {canManageAllLeaves,canAccessLeavePerson,scopeLeaveResponse,leaveRegistrationAccess} from '../../app/lib/leave-access.mjs';
import '../../app/globals.css';
import '../../app/appearance.css';
import '../../app/release-theme.css';
import '../../app/design-system.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const leaveOnly=new URLSearchParams(location.search).has('leaveOnly');
const leaveRecordOnly=new URLSearchParams(location.search).has('leaveRecordOnly');
const canEdit=!new URLSearchParams(location.search).has('readonly');
const actorMode=new URLSearchParams(location.search).get('actor')||'employee';
const actor={id:actorMode==='manager'?'usr-milad-zamani':actorMode==='rostami'?'usr-0a582200-0':actorMode==='unlinked'?'unlinked':'employee'};
const access={all:canManageAllLeaves(actor),personnelId:actorMode==='employee'?'P1':'',canEdit:canEdit&&actorMode!=='unlinked'};
const writeAccess=leaveRegistrationAccess(access,access.canEdit);
const personnel=[{id:'P10',personnelNo:'10',fullName:'نفر ده',isActive:1},{id:'P2',personnelNo:'2',fullName:'نفر دو',isActive:1},{id:'P1',personnelNo:'1',fullName:'نفر یک',isActive:1}].map(p=>({...p,department:'مونتاژ',jobTitle:'اپراتور',defaultShiftId:'SHIFT-1'}));
if(new URLSearchParams(location.search).has('bankCases'))personnel.forEach(p=>Object.assign(p,{iban:'•••• 1234',agreedSalary:97531}));
if(new URLSearchParams(location.search).has('directoryCases'))personnel.push(...Array.from({length:48},(_,i)=>({...personnel[0],id:`DIR-${i}`,personnelNo:String(100+i),fullName:i===47?'نفر هدف قدیمی':`نفر ساختگی ${i}`})));
let leaves:any[]=[{id:'L1',personnelId:'P1',personnelName:'نفر یک',leaveCategory:'annual',leaveType:'hourly',leaveDate:'1405/07/01',leaveEndDate:'1405/07/01',durationDays:1,coveredDates:'["1405/07/01"]',startTime:'08:00',endTime:'17:00',minutes:540,notes:'ثبت آزمایشی',status:'registered',createdByName:'ثبت‌کننده دیگر',createdAt:'2026-10-05'}];
if(new URLSearchParams(location.search).has('privacyCases'))leaves.push({...leaves[0],id:'L-FOREIGN',personnelId:'P2',personnelName:'نفر دو',notes:'توضیح خصوصی دیگری'});
let advances:any[]=[{id:'A1',advanceNo:'MS-14050701-TEST',personnelId:'P1',personnelName:'نفر یک',requestDate:'1405/07/01',amount:1000000,installmentCount:2,installmentAmount:500000,firstDeductionPeriod:'1405/07',status:'active',notes:'مساعده اولیه',createdByName:'آزمون محلی',createdAt:'2026-10-06',updatedAt:'2026-10-06'}];
if(new URLSearchParams(location.search).has('searchCases')){
 personnel.push({...personnel[0],id:'P-SEARCH',personnelNo:'۱۲۳',fullName:'علی  قوام زاده جدید'});
 advances.push(...Array.from({length:55},(_,i)=>({...advances[0],id:`EXTRA-${i}`,advanceNo:`MS-EXTRA-${i}`,personnelId:'P2',personnelName:'نفر دو',amount:400,notes:'ردیف دیگر'})));
 advances.push({...advances[0],id:'OLD-SEARCH',advanceNo:'MS-14050701-TARGET',personnelId:'P-SEARCH',personnelName:'علی قوام‌زاده',amount:2345678,installmentAmount:1172839,status:'settled',notes:'هزینه ناهار'});
}
if(new URLSearchParams(location.search).has('recorderCases')){
 personnel.push({...personnel[0],id:'P-RECIPIENT',personnelNo:'۱۲۳',fullName:'فاطمه رستمی'});
 advances=Array.from({length:22},(_,i)=>({...advances[0],id:`RECORDER-${i}`,advanceNo:`MS-RECORDER-${i}`,personnelId:i<2?'P-RECIPIENT':'P2',personnelName:i<2?'فاطمه رستمی':'نفر دو',notes:'دادهٔ ساختگی برای آزمون جست‌وجو',createdByName:'فاطمه رستمی'}));
}
let opening:any={asOfDate:'1405/06/01',usedDays:3,usedMinutes:30,notes:'مبنای نمونه'};
let lastPayload:any=null;
const data=()=>({...scopeLeaveResponse({leaveWriteScope:{all:writeAccess.all,personnelIds:writeAccess.personnelIds},personnel,shifts:[],payrollEntries:[],attendance:[],leaves:leaves.map(row=>({...row,revision:leaveRevision(row)})),advances:leaveOnly?[]:advances.map(row=>({...row,revision:advanceRevision(row)})),importBatches:[]},access,leaveOnly),permissions:{canManage:!leaveOnly,canRecord:leaveOnly?access.canEdit:true,canEditPersonnel:!leaveOnly&&canEdit,canEditLeaves:writeAccess.canEdit&&!leaveRecordOnly,canCreateLeaves:writeAccess.canEdit}});
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin),p=init.method==='POST'?JSON.parse(String(init.body)):null;
 if(p){lastPayload=p;document.querySelector('#last-payload')!.textContent=JSON.stringify(lastPayload,null,2);}
 if(url.pathname==='/api/master-definitions')return Response.json({definitions:[]});
 if(url.pathname==='/api/personnel-summary'){
   if(p){if(!access.canEdit||!canAccessLeavePerson(access,p.personnelId))return Response.json({error:'دسترسی ندارید.'},{status:403});opening={asOfDate:p.asOfDate,usedDays:Number(p.usedDays),usedMinutes:hoursToMinutes(p.usedHours),notes:p.notes};return Response.json({ok:true});}
   const id=url.searchParams.get('personnelId')||'',from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';
   if(!canAccessLeavePerson(access,id))return Response.json({person:personnel.find(p=>p.id===id),from,to,advances:{active:123456},canViewLeaves:false,canEdit:false});
   return Response.json({person:personnel.find(p=>p.id===id),...personnelSummary(leaves.filter(row=>row.personnelId===id),[],opening,from,to),openingRevision:JSON.stringify(opening),canViewLeaves:true,canEdit:access.canEdit});
 }
 if(url.pathname==='/api/payroll'){
   if(p){
    if(new URLSearchParams(location.search).has('bankCases')){if(p.action==='reveal-personnel-iban')return Response.json({id:p.id,iban:new URLSearchParams(location.search).has('bankEmpty')?'':'IR123456789012345678901234'});if(p.action==='save-personnel')return Response.json(data());}
    if(['save-leave','update-leave','cancel-leave'].includes(p.action)){
      const before=leaves.find(row=>row.id===p.id);
      if(!writeAccess.canEdit||(before&&!canAccessLeavePerson(writeAccess,before.personnelId))||(p.action!=='cancel-leave'&&!canAccessLeavePerson(writeAccess,p.personnelId)))return Response.json({error:'دسترسی ندارید.'},{status:403});
    }
    if(p.action==='cancel-leave')leaves=leaves.map(row=>row.id===p.id?{...row,status:'cancelled'}:row);
    else if(['save-leave','update-leave'].includes(p.action)){
     const person=personnel.find(person=>person.id===p.personnelId)!;
     const mins=(v:string)=>{const [h,m]=v.split(':').map(Number);return h*60+m;};
     const row={id:p.id||'L2',...p,personnelName:person.fullName,leaveEndDate:p.leaveEndDate||p.leaveDate,durationDays:1,coveredDates:JSON.stringify([p.leaveDate]),minutes:p.leaveType==='hourly'?mins(p.endTime)-mins(p.startTime):0,status:'registered',createdByName:leaves.find(old=>old.id===p.id)?.createdByName||'آزمون محلی',createdAt:'2026-10-05'};
     leaves=[...leaves.filter(old=>old.id!==row.id),row];
    }else if(['save-advance','update-advance'].includes(p.action)){
      const person=personnel.find(person=>person.id===p.personnelId)!;
      const before=advances.find(row=>row.id===p.id);
      const row={...before,...p,id:p.id||'A2',advanceNo:before?.advanceNo||'MS-NEW-TEST',personnelName:person.fullName,amount:Number(p.amount.replace(/,/g,'')),installmentCount:Number(p.installmentCount),installmentAmount:Math.ceil(Number(p.amount.replace(/,/g,''))/Number(p.installmentCount)),status:before?.status||'active',updatedAt:'2026-10-06T12:00:00'};
      advances=[...advances.filter(old=>old.id!==row.id),row];
    }else throw Error('Unsupported local write');
   }
   return Response.json(data());
 }
 throw Error(`Unexpected local URL: ${url.pathname}`);
};
function BankGuardObserver(){const {hasUnsavedFormChanges}=useUnsavedFormChanges();return <output data-testid="bank-unsaved">{String(hasUnsavedFormChanges)}</output>;}
const initialTab=(new URLSearchParams(location.search).get('tab')||'leaves') as Parameters<typeof PayrollView>[0]['initialTab'];
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><>{new URLSearchParams(location.search).has('bankCases')&&<BankGuardObserver/>}<FormDraftProvider userId={actor.id}><PayrollView initialTab={initialTab} leaveOnly={leaveOnly} onTabChange={tab=>history.replaceState({},'',`?tab=${tab}`)}/></FormDraftProvider></><pre id="last-payload" dir="ltr" style={{whiteSpace:'pre-wrap'}}/></main>);

(window as any).__exportPayrollPrivacy=()=>exportVisibleTablesToExcel("آزمون حریم پرسنل");
