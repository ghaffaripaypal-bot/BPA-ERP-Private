import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ModuleForm} from '../../app/components/workspaces/ModuleForm';
import {FormDraftProvider} from '../../app/components/FormDraft';
import '../../app/globals.css';
import '../../app/release-theme.css';

// Existing factory identities; all responses and records below are localhost-only.
const products=[
  {id:'P-STP',code:'STP-60P',name:'استپلر 60P',family:'استپلر',variant:'60P',isActive:1,bomStatus:'ready'},
  {id:'P-TROCAR5',code:'BPD-5',name:'تروکار 5',family:'تروکار',variant:'دوقلو',isActive:1,bomStatus:'ready'},
];
const user={id:'usr-yazdan',username:'local-test',displayName:'کاربر آزمایشی',roleTitle:'سرپرست تولید',isActive:1,accessResolved:true,
  permissions:[{roleTitle:'سرپرست تولید',viewId:'module',canView:1,canRecord:1,canEdit:0,canApprove:0}]};
const personnel=[{id:'PERSON-1',fullName:'اپراتور آزمایشی',personnelNo:'TEST-1',department:'مونتاژ',jobTitle:'اپراتور مونتاژ',isActive:1}];
const shifts=[{id:'SHIFT-1',name:'شیفت آزمایشی',code:'1',startTime:'07:00',endTime:'17:00',isActive:1}];
type Pending={product:string;resolve:()=>void};
const state={held:new Set<string>(),pending:[] as Pending[],requests:[] as string[],posts:[] as any[],records:[] as any[],
  release(product:string){const waiting=this.pending.filter(p=>p.product===product);this.pending=this.pending.filter(p=>p.product!==product);this.held.delete(product);waiting.forEach(p=>p.resolve())}};
(window as any).__moduleTransition=state;
window.addEventListener('bpa:confirm-form-context',(event:any)=>{event.detail.handled=true;event.detail.complete(true)});
window.fetch=async(input,init)=>{
  const url=new URL(String(input),location.origin),path=url.pathname;
  if(path==='/api/module-records'&&url.searchParams.has('optionsFor')){
    const product=url.searchParams.get('optionsFor')!;state.requests.push(product);
    if(state.held.has(product))await new Promise<void>(resolve=>state.pending.push({product,resolve}));
    const labels=product==='استپلر 60P'?['QC مرحلهٔ نهایی','ربات سوزن']:['پیش تولید ماژول 1 سایز 5','تست نشتی'];
    return Response.json({active:true,versionId:'LOCAL-TEST',routes:labels.map(label=>({label,rateIdentity:'route-'+label,title:label,group:'main',parts:[]}))});
  }
  if(path==='/api/payroll')return Response.json({personnel,shifts});
  if(path==='/api/master-definitions')return Response.json({definitions:[]});
  if(path==='/api/module-records'&&init?.method==='POST'){
    const payload=JSON.parse(String(init.body));
    if(payload.action==='preview-inventory'){
      return Response.json({preview:{inputs:[],issues:[],output:'',outputQty:0,destination:''}});
    }
    state.posts.push(payload);
    const record={...payload,id:'MOD-LOCAL-'+state.posts.length,consumption:{status:'skipped',reason:'canonical_stock_unavailable',message:'فقط آمار ثبت شد'}};
    state.records=[record,...state.records];
    return Response.json({record},{status:201,headers:{'Idempotency-Key':new Headers(init.headers).get('Idempotency-Key')||'','Idempotency-Status':'committed'}});
  }
  if(path==='/api/module-records')return Response.json({records:state.records});
  return Response.json({records:[],batches:[],items:[],products:[],warehouses:[],events:[],policy:{}});
};
function Harness(){const[records,setRecords]=useState<any[]>([]);return <FormDraftProvider userId={user.id}><main dir="rtl" className="content"><ModuleForm currentUser={user as any} products={products as any} revisions={[]} bomLines={[]} records={records} canRecord onSaved={async()=>setRecords((await(await fetch('/api/module-records')).json()).records)}/></main></FormDraftProvider>}
createRoot(document.getElementById('root')!).render(<Harness/>);
