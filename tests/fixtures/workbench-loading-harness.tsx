import {createRoot} from 'react-dom/client';
import {RoleWorkbench} from '../../app/sections/RoleWorkbench';
import '../../app/globals.css';
const calls:string[]=[];(window as any).workbenchCalls=calls;let fail=true;
window.fetch=async(input)=>{
 const url=new URL(String(input),location.origin);calls.push(url.search);
 if(url.searchParams.has('metric'))return Response.json({userId:'SELF',detail:{metric:'sample',rows:[{id:'ROW',date:'1405/08/16',label:'ردیف همین عدد',value:1}],total:1,nextOffset:null}});
 if(url.searchParams.get('part')==='metrics'&&fail){fail=false;return Response.json({error:'خلاصه موقتاً در دسترس نیست'},{status:503});}
 const task=(id:string,createdAt:string,dueDate='')=>({id,groupId:dueDate?'ncr-rework':'purchase-approve',label:id,detail:'کار آزمایشی',status:'pending',createdAt,dueDate,targetView:dueDate?'nonconformities':'purchase',section:'',targetRecordType:''});
 const long=new URLSearchParams(location.search).get('case')==='long';
 const extras=long?Array.from({length:6},(_,index)=>task('MORE'+index,`2026-02-0${index+1} 10:00:00`)):[];
 const metrics=[{id:'sample',label:'ثبت آمار',value:1,unit:'ثبت',detail:'محدودهٔ تست',scope:'حساب فعلی',drilldown:{metric:'sample'}},...(long?[{id:'gap',label:'شاخص ناقص',value:null,unit:'عدد',detail:'محاسبه کامل نیست',scope:'حساب فعلی'}]:[])];
 return Response.json({userId:'SELF',range:{mode:url.searchParams.get('period'),today:'1405/08/16',start:'1405/08/16',end:'1405/08/16'},groups:[{id:'purchase-approve',title:'خرید',view:'purchase',total:1+extras.length,tasks:[task('OLD','2026-01-01 10:00:00'),...extras]},{id:'ncr-rework',title:'اصلاح',view:'nonconformities',total:1,tasks:[task('DEADLINE','2026-11-01 10:00:00','1405/08/01')]}],totalTasks:2+extras.length,metrics,generatedAt:new Date().toISOString(),page:null});
};
createRoot(document.getElementById('root')!).render(<RoleWorkbench user={{id:'SELF',displayName:'کاربر آزمایشی',roleTitle:'نقش آزمایشی'}} allowedViews={new Set(['purchase','nonconformities'])} notices={[]} onNavigate={()=>{}} onTask={()=>{}} onNotice={async()=>{}} onReadAll={async()=>{}} onViewAll={()=>{}}/>);
