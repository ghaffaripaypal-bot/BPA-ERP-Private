import React,{useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {FormDraftProvider} from '../../app/components/FormDraft';
import {InjectionBatchForm} from '../../app/components/InjectionBatchForm';
import {QcWorkspace} from '../../app/sections/QcWorkspace';
import {DailyWorkReports} from '../../app/sections/DailyWorkReports';
import {QcIncomingPolicies} from '../../app/sections/QcIncomingPolicies';
import {DailyReportApproval} from '../../app/sections/DailyReportApproval';
import {DailyReportDiscussion} from '../../app/sections/DailyReportDiscussion';
const user={id:'SYN-DRAFT-USER',displayName:'آزمون نرم‌افزار',roleTitle:'اپراتور آزمایشی'};
const products=[{id:'SYN-P1',code:'SYN-P1',name:'محصول آزمایشی',family:'تروکار'}];
const data={templates:[{id:'SYN-Q1',name:'قالب آزمایشی',stage:'final',productId:'SYN-P1',productFamily:'تروکار',isActive:1,ready:1,governanceStatus:'Official Controlled Current',layoutJson:'{}',items:[{id:'SYN-R1',criterion:'پارامتر آزمون',specification:'فقط آزمون نرم‌افزار',resultType:'pass_fail',isRequired:1}]}],inspections:[],moduleSources:[],personnel:[{id:'SYN-O1',fullName:'اپراتور آزمایشی',personnelNo:'SYN-O1',jobTitle:'مونتاژ'}],permissions:{canInspect:true},lookups:{catalog:[],stock:[],products,modules:[],parts:[],definitions:[]}};
window.fetch=async(input,init)=>{
 const url=new URL(String(input),location.origin),path=url.pathname;
 if(init?.method==='POST')return (window as any).__allowProductionSave&&path==='/api/injection-weekly-plans'?Response.json({plans:[],documentId:'SYN-SAVED'},{headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'','Idempotency-Status':'committed'}}):Response.json({error:'خطای سرور آزمایشی'},{status:500});
 if(path==='/api/daily-reports')return Response.json(url.searchParams.has('discussion')?{approved:true,messages:[],nextCursor:null}:{userId:user.id,isManager:false,date:'2026-11-05',today:'2026-11-05',mine:null,dutyStatus:'required',reports:[],nextOffset:null,users:[],roster:[]});
 return Response.json(data);
};
const DatePicker=({label,name,value,onChange,defaultValue,required}:{label:string;name?:string;value?:string;onChange?:(v:string)=>void;defaultValue?:string;required?:boolean})=><label>{label}<input name={name} value={value} defaultValue={value===undefined?defaultValue:undefined} required={required} onChange={e=>onChange?.(e.currentTarget.value)}/></label>;
const idle=()=>{};
function Harness(){const[busy,setBusy]=useState(false),discussionForm=useRef<HTMLFormElement>(null);return <main dir="rtl"><InjectionBatchForm userId={user.id} machines={['SYN-M1']} molds={[['SYN-MOLD','قالب آزمایشی']]} materials={['ماده آزمایشی']} colors={[]} DatePicker={DatePicker} defaultDate="1405/08/14" busy={busy} setBusy={setBusy} onChanged={async()=>{}}/><QcWorkspace section="final" DatePicker={DatePicker} onChanged={async()=>{}}/><DailyWorkReports user={user} DatePicker={DatePicker}/><QcIncomingPolicies catalog={[{id:'SYN-C1',code:'SYN-C1',name:'قطعه آزمون الف'},{id:'SYN-C2',code:'SYN-C2',name:'قطعه آزمون ب'}]} templates={[]} sources={[]} policies={[]} canManage onSaved={()=>{}}/><DailyReportApproval report={{id:'SYN-RPT',status:'submitted',reviewApproved:false}} manager/><DailyReportDiscussion reportId="SYN-RPT" approved userId={user.id} formRef={discussionForm} onBusy={idle}/></main>;}
createRoot(document.getElementById('root')!).render(<FormDraftProvider userId={user.id}><Harness/></FormDraftProvider>);
