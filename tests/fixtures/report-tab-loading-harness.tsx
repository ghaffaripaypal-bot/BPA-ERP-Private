import {createRoot} from 'react-dom/client';import {useState} from 'react';import {DailyWorkReports} from '../../app/sections/DailyWorkReports';import '../../app/globals.css';
import {installAppHistory} from '../../app/lib/app-history.mjs';
import {PerformanceReviewView} from '../../app/components/workspaces/PerformanceReviewView';
const calls:string[]=[];(window as any).reportCalls=calls;const q=new URLSearchParams(location.search);let failed=false;
if(q.has('guard'))installAppHistory({browser:window,hasChanges:()=>(window as any).guardDirty,confirmLeave:()=>new Promise(resolve=>{(window as any).resolveGuard=resolve;}),apply:()=>{}});
window.fetch=async(input)=>{const url=new URL(String(input),location.origin);calls.push(url.search);
 if(q.has('hang')&&!failed){failed=true;return new Promise(()=>{});}
 if(q.has('prefetchHang')&&url.searchParams.get('performance')==='1')return new Promise(()=>{});
 const id=(window as any).fixtureUser||'usr-milad-zamani',manager=id==='usr-milad-zamani';
 return Response.json({userId:id,isManager:manager,date:'2026-11-07',today:'2026-11-07',mine:null,dutyStatus:'not-required',reports:[],nextOffset:null,users:[],roster:[],authors:[],performance:null});
};
function Harness(){const [user,setUser]=useState({id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر'});return <><button onClick={()=>{(window as any).fixtureUser='self';setUser({id:'self',displayName:'کاربر',roleTitle:'کاربر'});}}>تغییر کاربر</button>{q.has('top')?<PerformanceReviewView currentUser={user as any} records={[]} onChanged={async()=>{}}/>:<DailyWorkReports user={user}/>}</>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
