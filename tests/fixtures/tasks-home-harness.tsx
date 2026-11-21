import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import HomeTasks from '../../app/sections/HomeTasks';
import {TaskDailyFeed} from '../../app/sections/TaskDailyFeed';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/workbench.css';
import '../../app/daily-work-reports.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
// Fictional people only; never real staff names in fixtures.
const today='2026-11-22';
const base={projectId:'PRJ-1',projectTitle:'راه‌اندازی خط تزریق ۲',description:'',priority:'normal',assigneeUserId:'U-ME',assigneeName:'کاربر آزمون',assigneePositionId:'',assigneePositionTitle:'',waitingOn:'',origin:'manual',escalationLevel:0,conversationId:'',revision:1,createdByName:'همکار ج',checklistTotal:0,checklistDone:0,progress:-1,unreadMessages:0,messageCount:0,links:[],mine:true,isOverdue:false,dueToday:false};
const tasks:any[]=[
 {...base,id:'T-1',title:'تنظیم قالب درپوش ۲۸ میلی‌متری',status:'doing',dueDate:'2026-11-20',isOverdue:true,escalationLevel:1},
 {...base,id:'T-2',title:'تحویل گزارش ضایعات هفته',status:'todo',dueDate:today,dueToday:true},
];
const writes:any[]=[],opened:string[]=[];let assistant=0;
Object.assign(window,{homeFixture:{writes,opened,assistant:()=>assistant}});
window.fetch=async(input,options)=>{
 const url=new URL(String(input),location.href);
 if(options?.method==='POST'){const body=JSON.parse(String(options.body));writes.push(body);const task=tasks.find(t=>t.id===body.taskId);task.status=body.status;task.revision++;return Response.json({ok:true,result:{taskId:task.id,revision:task.revision}});}
 if(url.searchParams.get('scope')==='home'){const open=tasks.filter(t=>t.status!=='done');return Response.json({today,totalOpen:open.length,tasks:open,counters:{open:open.length,overdue:open.filter(t=>t.isOverdue).length,dueToday:open.filter(t=>t.dueToday).length,waiting:0,following:3,escalatedToMe:1,unseenMentions:2,openReminders:1,unreadTaskMessages:0}});}
 if(url.searchParams.get('scope')==='daily')return Response.json({items:[{id:'R-1',taskId:'T-1',taskTitle:'تنظیم قالب درپوش ۲۸ میلی‌متری',body:'قالب نصب و تست اولیه شد.',progressPercent:60,createdAt:'2026-11-22T07:10:00Z'}]});
 return Response.json({error:'unexpected'},{status:404});
};
function App(){
 const [body,setBody]=useState('');
 return <main dir="rtl" style={{padding:16,display:'grid',gap:16,maxWidth:960,margin:'0 auto'}}>
  <section className="panel role-home-tasks"><h2>کارهای باز</h2><HomeTasks onOpenTask={id=>opened.push(id)} onOpenTasks={()=>opened.push('all')} onOpenAssistant={()=>{assistant++;}}/></section>
  <section className="dr-card"><label className="dr-label">شرح گزارش<textarea aria-label="شرح گزارش" value={body} onChange={e=>setBody(e.target.value)}/></label><TaskDailyFeed date={today} onInsert={text=>setBody(current=>current?`${current}\n${text}`:text)}/></section>
 </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
