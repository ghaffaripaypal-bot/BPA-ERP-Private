import{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {InjectionWeeklyView} from '../../app/components/workspaces/InjectionWeeklyView';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';import '../../app/design-system.css';import '../../app/injection-workspace.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture required');
type Props=Parameters<typeof InjectionWeeklyView>[0];
const searchParams=new URLSearchParams(location.search);
const role=searchParams.get('role')||'yazdan';
const reportScenario=searchParams.get('tab')==='report';
const roles={yazdan:{id:'usr-yazdan',name:'یزدان',roleTitle:'سرپرست تولید',record:0,approve:1},vahedi:{id:'usr-vahedi',name:'واحدی',roleTitle:'برنامه‌ریزی',record:1,approve:0},arefnia:{id:'usr-arefnia',name:'عارف‌نیا',roleTitle:'مسئول تزریق',record:1,approve:0}};
const actor=roles[role as keyof typeof roles]||roles.yazdan;
const grants=role==='vahedi'?['manual','shortage']:role==='arefnia'?['execute']:['review','review-shortage'];
const rows=Array.from({length:23},(_,i)=>({id:`P${i}`,batchId:i===0?'B0':'',batchRowNo:1,weekLabel:`برنامه ${i}`,machineCode:i%2?'M2':'M1',moldCode:`TEST-${i}`,partName:`قطعه ${i}`,productName:'آزمون',targetCount:100+i,startDate:'1405/07/27',endDate:'1490/01/01',materialName:'ABS',colorName:'سفید',replacementMoldCode:'',status:role==='arefnia'?'approved':'pending_approval',protocolNotes:'کنترل دستورالعمل',notes:'توضیح قطعه',announcedByUserId:'usr-vahedi',announcedByName:'واحدی',planId:'',createdAt:'2026-10-19'}));
rows.splice(1,0,{...rows[0],id:'P0-2',batchRowNo:2,moldCode:'TEST-SECOND',partName:'قطعه دوم',startDate:'1405/07/29',endDate:'1490/01/02'});
const posts:unknown[]=[];(window as unknown as {testPosts:unknown[]}).testPosts=posts;
window.fetch=async(input,init)=>{const url=new URL(String(input),location.href);if(init?.method==='POST'){const payload=JSON.parse(String(init.body));posts.push(payload);await new Promise(r=>setTimeout(r,150));const changed=rows.filter(x=>x.id===payload.id||['approve-batch','submit-batch'].includes(payload.action)&&rows.find(n=>n.id===payload.id)?.batchId&&x.batchId===rows.find(n=>n.id===payload.id)?.batchId).map(x=>({...x,status:payload.action==='start'?'in_progress':payload.action==='complete'?'completed':'approved'}));return Response.json({plans:changed},{headers:{"Idempotency-Key":new Headers(init.headers).get("Idempotency-Key")||"","Idempotency-Status":"committed"}});}if(url.pathname==='/api/master-definitions')return Response.json({definitions:[]});return Response.json({operations:[],plans:[],records:[],history:[]});};
const reportRows = [
  { id:'first', machineCode:'M1', workDate:'1405/09/02', part:'A', totalCount:100, acceptedCount:92, scrapCount:8 },
  { id:'second', machineCode:'M2', workDate:'1405/09/03', part:'A', totalCount:50, acceptedCount:45, scrapCount:5 },
  { id:'earlier', machineCode:'M1', workDate:'1405/09/01', part:'A', totalCount:20, acceptedCount:20, scrapCount:0 },
  { id:'other', machineCode:'M1', workDate:'1405/09/04', part:'B', totalCount:30, acceptedCount:30, scrapCount:0 },
].map(row=>({
  ...row, formType:'injection', result:'accepted', moldCode:'SHARED-MOLD',
  injectionOutputPart:JSON.stringify({id:row.part,code:'PART-'+row.part}),
  operationDetails:JSON.stringify({outputItemName:row.part==='A'?'قطعه مشترک':'قطعه دیگر'}),
  startTime:'07:00',endTime:'08:00',
})) as unknown as Props['records'];
function Fixture(){const [tab,setTab]=useState<Props['initialTab']>(reportScenario?'report':'schedule');return <main className="content" dir="rtl"><InjectionWeeklyView notices={rows as unknown as Props['notices']} currentUser={{id:actor.id,username:role,displayName:actor.name,roleTitle:actor.roleTitle,isActive:1,permissions:[{roleTitle:actor.roleTitle,viewId:'injection-plan',canView:1,canRecord:actor.record,canEdit:0,canApprove:actor.approve},...grants.map(stage=>({viewId:'injection-plan:'+stage,canView:1}))]} as Props['currentUser']} records={reportScenario?reportRows:[]} onChanged={async()=>{}} initialTab={tab} onTabChange={setTab} loading={false} loadError="" recordsLoading={false} recordsError="" canViewRecords={reportScenario}/></main>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);
