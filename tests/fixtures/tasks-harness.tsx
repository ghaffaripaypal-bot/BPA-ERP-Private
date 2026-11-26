import {createRoot} from 'react-dom/client';
import TasksView from '../../app/sections/TasksView';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/tasks.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
// Fictional people only; never real staff names in fixtures.
const me={id:'U-ME',displayName:'کاربر آزمون'};
const today='2026-11-22';
const users=[{id:'U-ME',name:'کاربر آزمون',roleTitle:'سرپرست تولید',positionTitles:['سرپرست سالن تزریق'],avatarKey:''},{id:'U-A',name:'همکار الف',roleTitle:'اپراتور',positionTitles:['اپراتور تزریق'],avatarKey:''},{id:'U-B',name:'همکار ب',roleTitle:'برنامه‌ریز',positionTitles:[],avatarKey:''},{id:'U-C',name:'همکار ج',roleTitle:'سرپرست تأسیسات',positionTitles:['سرپرست نت','مسئول نگهداری'],avatarKey:''}];
const positions=[{id:'P-EMPTY',title:'بازرس اقلام ورودی',department:'کنترل کیفیت',parentId:'',holders:[]},{id:'P-PM',title:'مدیر تولید',department:'تولید',parentId:'',holders:[{userId:'U-C',name:'همکار ج'}]},{id:'P-SUP',title:'سرپرست سالن تزریق',department:'تولید',parentId:'P-PM',holders:[{userId:'U-ME',name:'کاربر آزمون'}]},{id:'P-OP',title:'اپراتور تزریق',department:'تولید',parentId:'P-SUP',holders:[{userId:'U-A',name:'همکار الف'}]}];
const base={projectId:'PRJ-1',projectTitle:'راه‌اندازی خط تزریق ۲',description:'',priority:'normal',assigneeUserId:'U-ME',assigneeName:'کاربر آزمون',assigneePositionId:'',assigneePositionTitle:'',waitingOn:'',origin:'manual',escalationLevel:0,conversationId:'',revision:1,createdByName:'همکار ج',checklistTotal:0,checklistDone:0,progress:-1,unreadMessages:0,messageCount:0,links:[],mine:true};
const tasks:any[]=[
 {...base,id:'T-1',title:'تنظیم قالب درپوش ۲۸ میلی‌متری',status:'doing',dueDate:'2026-11-20',priority:'urgent',escalationLevel:1,conversationId:'CNV-TASK-T-1',unreadMessages:2,messageCount:6,checklistTotal:3,checklistDone:1,links:[{id:'L1',kind:'production-order',refId:'MO-3307',label:'دستور تولید'}]},
 {...base,id:'T-2',title:'تحویل گزارش ضایعات هفته',status:'todo',dueDate:today},
 {...base,id:'T-3',title:'هماهنگی مواد اولیه با انبار',status:'waiting',dueDate:'2026-11-25',waitingOn:'تأمین‌کننده',assigneeUserId:'',assigneeName:'',assigneePositionId:'P-OP',assigneePositionTitle:'اپراتور تزریق',mine:false},
 {...base,id:'T-4',title:'کالیبراسیون ترازو',status:'done',dueDate:'2026-11-18'},
];
const checklist:any[]=[{id:'C1',title:'بازکردن قالب',assigneeUserId:'',assigneeName:'',dueDate:'',isDone:true,doneByName:'همکار الف',doneAt:'2026-11-21 06:30:00'},{id:'C2',title:'پولیش حفره‌ها',assigneeUserId:'',assigneeName:'',dueDate:'',isDone:false,doneByName:'',doneAt:''},{id:'C3',title:'تست ۵۰ عدد',assigneeUserId:'',assigneeName:'',dueDate:'',isDone:false,doneByName:'',doneAt:''}];
const reports:any[]=[{id:'R1',authorName:'همکار الف',body:'قالب باز شد؛ دو حفره نیاز به پولیش دارد.',progressPercent:30,addToDaily:true,createdAt:'2026-11-21 07:10:00'}];
const writes:any[]=[];
const dayDiff=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/864e5);
const shaped=()=>tasks.map(t=>{const overdue=t.dueDate&&t.status!=='done'?Math.max(0,dayDiff(t.dueDate,today)):0;return {...t,overdueDays:overdue,isOverdue:overdue>0,dueToday:t.dueDate===today&&t.status!=='done',checklistTotal:t.id==='T-1'?checklist.length:t.checklistTotal,checklistDone:t.id==='T-1'?checklist.filter(c=>c.isDone).length:t.checklistDone};});
const counters=()=>{const s=shaped();return {open:s.filter(t=>t.mine&&t.status!=='done').length,overdue:s.filter(t=>t.mine&&t.isOverdue).length,dueToday:s.filter(t=>t.mine&&t.dueToday).length,waiting:s.filter(t=>t.status==='waiting').length,following:s.filter(t=>!t.mine&&t.status!=='done').length,escalatedToMe:1,unseenMentions:3,openReminders:1,unreadTaskMessages:2};};
const project=()=>{const s=shaped();return {id:'PRJ-1',title:'راه‌اندازی خط تزریق ۲',description:'',ownerUserId:'U-ME',ownerName:'کاربر آزمون',status:'active',dueDate:'2026-12-20',totalTasks:s.length,doneTasks:s.filter(t=>t.status==='done').length,overdueTasks:s.filter(t=>t.isOverdue).length,unreadCount:4,progress:Math.round(s.filter(t=>t.status==='done').length*100/s.length),myRole:'owner',escalation:[{target:'supervisor',afterDays:1},{target:'manager',afterDays:3},{target:'factory-manager',afterDays:5}],members:users.slice(0,3).map((u,i)=>({userId:u.id,role:i?'member':'owner',name:u.name,avatarKey:''}))};};
Object.assign(window,{tasksFixture:{writes}});
window.fetch=async(input,options)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);
 if(url.pathname!=='/api/tasks')return Response.json({error:'Fixture only'},{status:404});
 if(options?.method==='POST'){
  const body=JSON.parse(String(options.body));writes.push(body);
  const task=tasks.find(t=>t.id===body.taskId);
  if(body.action==='move-task'||body.action==='update-task'){if(!task)return Response.json({error:'یافت نشد'},{status:404});if(body.expectedRevision!==undefined&&body.expectedRevision!==task.revision)return Response.json({error:'این وظیفه هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.'},{status:409});
   for(const key of ['status','dueDate','waitingOn'])if(body[key]!==undefined)task[key]=body[key];task.revision++;return Response.json({ok:true,result:{taskId:task.id,changed:true,revision:task.revision}});}
  if(body.action==='create-task'){const id='T-'+(tasks.length+1);const position=positions.find(p=>p.id===body.assigneePositionId);const user=users.find(u=>u.id===body.assigneeUserId);
   tasks.push({...base,id,title:body.title,status:body.status||'todo',dueDate:body.dueDate||'',priority:body.priority,projectId:body.projectId,projectTitle:body.projectId?'راه‌اندازی خط تزریق ۲':'',assigneeUserId:user?.id||'',assigneeName:user?.name||'',assigneePositionId:position?.id||'',assigneePositionTitle:position?.title||'',mine:user?.id==='U-ME',checklistTotal:(body.checklist||[]).length});return Response.json({ok:true,result:id});}
  if(body.action==='toggle-checklist'){const item=checklist.find(c=>c.id===body.itemId)!;item.isDone=body.done;item.doneByName=body.done?me.displayName:'';item.doneAt=body.done?'2026-11-22 09:00:00':'';return Response.json({ok:true,result:true});}
  if(body.action==='add-report'){reports.unshift({id:'R'+(reports.length+1),authorName:me.displayName,body:body.body,progressPercent:body.progressPercent??-1,addToDaily:body.addToDaily,createdAt:'2026-11-22 09:30:00'});return Response.json({ok:true,result:'R'});}
  return Response.json({ok:true,result:null});
 }
 const scope=url.searchParams.get('scope');
 if(scope==='overview')return Response.json({counters:counters(),projects:[project()],tasks:shaped(),today,canOversee:false});
 if(scope==='counters')return Response.json({counters:counters()});
 if(scope==='directory')return Response.json({users,positions});
 if(scope==='project')return Response.json({project:project(),tasks:shaped().filter(t=>t.projectId==='PRJ-1')});
 if(scope==='task'){const task=shaped().find(t=>t.id===url.searchParams.get('taskId'));return Response.json({task,access:{edit:true,participate:true,assignee:true},
  followers:[{userId:'U-C',reason:'supervisor',name:'همکار ج',roleTitle:'مدیر تولید'},{userId:'U-B',reason:'manual',name:'همکار ب',roleTitle:'برنامه‌ریز'}],checklist:task?.id==='T-1'?checklist:[],reports:task?.id==='T-1'?reports:[],
  events:[{actorName:'همکار ج',action:'ساخت وظیفه',detail:'',createdAt:'2026-11-15 05:00:00'}],escalation:project().escalation});}
 return Response.json({error:'scope'},{status:400});
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><TasksView currentUser={{id:me.id,displayName:me.displayName}} onOpenConversation={id=>{(window as any).openedConversation=id;}}/></main>);
