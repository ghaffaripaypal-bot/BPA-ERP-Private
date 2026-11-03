import {createRoot} from 'react-dom/client';
import {PayrollView} from '../../app/components/workspaces/PayrollView';
import '../../app/globals.css';
import '../../app/release-theme.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mode=new URLSearchParams(location.search).get('mode');
const definitions=[
 {id:'D1',category:'department',name:'مونتاژ',sortOrder:1,isActive:1},
 {id:'D2',category:'department',name:'واحد سفارشی آزمون',sortOrder:2,isActive:1},
 {id:'D3',category:'department',name:'کنترل کیفیت',sortOrder:3,isActive:1},
 {id:'D4',category:'department',name:'واحد غیرفعال آزمون',sortOrder:4,isActive:0},
 {id:'J1',category:'job_title',name:'اپراتور',sortOrder:1,isActive:1},
 {id:'J2',category:'job_title',name:'سمت سفارشی آزمون',sortOrder:2,isActive:1},
 {id:'J3',category:'job_title',name:'مسئول کنترل کیفیت',sortOrder:3,isActive:1},
 {id:'J4',category:'job_title',name:'سمت غیرفعال آزمون',sortOrder:4,isActive:0},
];
const person={id:'PERSON-LOCAL',personnelNo:'LOCAL-ONLY',fullName:'شخص ساختگی قدیمی',department:'واحد قدیمی خارج از تعاریف',jobTitle:'سمت قدیمی خارج از تعاریف',isActive:true};
const data=()=>({personnel:[person],shifts:[],payrollEntries:[],attendance:[],leaves:[],advances:[],importBatches:[],permissions:{canManage:true,canRecord:true,canEditPersonnel:mode!=='readonly'}});
let release:()=>void=()=>{};
const pending=new Promise<void>(resolve=>{release=resolve;});
Object.assign(window,{__personnelWrites:[],__releaseDefinitions:release});
let definitionsReads=0;
window.fetch=async(input,init)=>{
 const url=new URL(String(input),location.origin);
 if(url.pathname==='/api/master-definitions'){
  definitionsReads++;
  if(mode==='loading')await pending;
  if(mode==='error'&&definitionsReads===1)return Response.json({error:'خطای ساختگی دریافت تعاریف'},{status:503});
  return Response.json({definitions:mode==='empty'?[]:definitions});
 }
 if(url.pathname==='/api/payroll'){
  if(init?.method==='POST')(window as any).__personnelWrites.push(JSON.parse(String(init.body)));
  return Response.json(data());
 }
 throw Error('Unexpected local fixture request: '+url.pathname);
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><PayrollView initialTab="personnel"/></main>);
