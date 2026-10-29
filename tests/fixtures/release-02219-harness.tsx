import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {QcWorkspace} from '../../app/sections/QcWorkspace';
import {QcTraceForm} from '../../app/sections/QcTraceForm';
import '../../app/globals.css';
import '../../app/release-theme.css';
const catalog=[{id:'A',code:'LOCAL-A',name:'قطعه مرجع محلی'},{id:'B',code:'LOCAL-B',name:'فرش اداری محلی'},{id:'C',code:'LOCAL-C',name:'قطعه تعیین‌نشده محلی'}];
const data={templates:[{id:'T',name:'قالب محلی',stage:'incoming',sourceType:'',catalogItemId:'A',isActive:1,ready:1,governanceStatus:'Official Controlled Current',layoutJson:'{}',items:[{id:'I',criterion:'پارامتر ساختگی',specification:'صرفاً برای آزمون نرم‌افزار',resultType:'pass_fail',isRequired:1}]}],inspections:[],personnel:[{id:'O',fullName:'پرسنل محلی',personnelNo:'LOCAL',jobTitle:'مونتاژ'}],moduleSources:[],permissions:{canInspect:true,canManage:!location.search.includes('readonly')},lookups:{catalog,stock:[],products:[],modules:[],parts:[],definitions:[],incomingPolicies:[] as object[]}};
let posts=0;
window.fetch=async(input,init)=>{
 const url=String(input);
 if(init?.method==='POST'){
  posts++;document.getElementById('posts')!.textContent=String(posts);
  if(!url.includes('qc-incoming-policies'))throw Error('Unexpected mutation in local fixture');
  if(location.search.includes('conflict'))return Response.json({error:'این تصمیم قبلاً تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
  const body=JSON.parse(String(init.body));const result={...body,revision:body.expectedRevision+1,createdByName:'مسئول محلی'};
  data.lookups.incomingPolicies=[result];return Response.json(result,{status:201});
 }
 if(url.includes('qc-trace-forms'))return Response.json({products:[{id:'P1',code:'HMC-M',name:'محصول با قالب'},{id:'P2',code:'BPO-12',name:'اپتیک بدون نگاشت'}],forms:[],canRecord:!location.search.includes('readonly')});
 return Response.json(url.includes('history=1')?{inspections:[]}:data);
};
const DatePicker=({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void})=><label>{label}<input value={value} onChange={e=>onChange(e.currentTarget.value)}/></label>;
function Harness(){const [trace,setTrace]=useState(false);return <main dir="rtl" style={{maxWidth:1200,margin:'auto',padding:16}}><h2>آزمون محلی — هیچ دادهٔ واقعی ندارد</h2><button onClick={()=>setTrace(value=>!value)}>تغییر مسیر ردیابی</button>{trace?<QcTraceForm/>:<QcWorkspace section="incoming" DatePicker={DatePicker} onChanged={async()=>{}}/>}<output id="posts">0</output></main>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
