import {createRoot} from 'react-dom/client';
import TasksView from '../../app/sections/TasksView';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/tasks.css';
import '../../app/sections/chat-minimal.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
// Fictional people only; never real staff names in fixtures.
const me={id:'U-ME',displayName:'کاربر آزمون'};
const today='2026-11-22';
const users=[{id:'U-ME',name:'کاربر آزمون',roleTitle:'سرپرست تولید',avatarKey:''},{id:'U-A',name:'همکار الف',roleTitle:'اپراتور',avatarKey:''},{id:'U-B',name:'همکار ب',roleTitle:'برنامه‌ریز',avatarKey:''},{id:'U-C',name:'همکار ج',roleTitle:'مدیر تولید',avatarKey:''}];
const positions=[{id:'P-PM',title:'مدیر تولید',department:'تولید',parentId:'',holders:[{userId:'U-C',name:'همکار ج'}]},{id:'P-SUP',title:'سرپرست سالن تزریق',department:'تولید',parentId:'P-PM',holders:[{userId:'U-ME',name:'کاربر آزمون'}]},{id:'P-OP',title:'اپراتور تزریق',department:'تولید',parentId:'P-SUP',holders:[{userId:'U-A',name:'همکار الف'}]}];
const base={projectId:'PRJ-1',projectTitle:'راه‌اندازی خط تزریق ۲',description:'',priority:'normal',assigneeUserId:'U-ME',assigneeName:'کاربر آزمون',assigneePositionId:'',assigneePositionTitle:'',waitingOn:'',origin:'manual',escalationLevel:0,conversationId:'',revision:1,createdByName:'همکار ج',checklistTotal:0,checklistDone:0,progress:-1,unreadMessages:0,messageCount:0,links:[],mine:true};
const tasks:any[]=[
 {...base,id:'T-1',title:'تنظیم قالب درپوش ۲۸ میلی‌متری',status:'doing',dueDate:'2026-11-20',priority:'urgent',escalationLevel:1,conversationId:'CNV-TASK-T-1',unreadMessages:2,messageCount:6,checklistTotal:3,checklistDone:1,links:[{id:'L1',kind:'production-order',refId:'MO-3307',label:'دستور تولید'}]},
 {...base,id:'T-2',title:'تحویل گزارش ضایعات هفته',status:'todo',dueDate:today},
 {...base,id:'T-3',title:'هماهنگی مواد اولیه با انبار',status:'waiting',dueDate:'2026-11-25',waitingOn:'تأمین‌کننده',assigneeUserId:'',assigneeName:'',assigneePositionId:'P-OP',assigneePositionTitle:'اپراتور تزریق',mine:false},
 {...base,id:'T-4',title:'کالیبراسیون ترازو',status:'done',dueDate:'2026-11-18'},
];
const checklist:any[]=[{id:'C1',title:'بازکردن قالب',assigneeUserId:'',assigneeName:'',dueDate:'',isDone:true,doneByName:'همکار الف',doneAt:'2026-11-21 06:30:00'},{id:'C2',title:'پولیش حفره‌ها',assigneeUserId:'',assigneeName:'',dueDate:'',isDone:false,doneByName:'',doneAt:''},{id:'C3',title:'تست ۵۰ عدد',assigneeUserId:'',assigneeName:'',dueDate:'',isDone:false,doneByName:'',doneAt:''}];
const rep=(r:any)=>({attachments:[],editedAt:'',history:[],canEdit:false,replies:[],authorUserId:'',...r});
const reports:any[]=[
 rep({id:'R2',authorUserId:'U-C',authorName:'همکار ج',body:'تست اولیه انجام شد؛ یک حفره هنوز پلیسه دارد و فردا دوباره بررسی می‌شود.',progressPercent:60,addToDaily:false,createdAt:'2026-11-21 13:40:00',
  replies:[rep({id:'R2-1',authorUserId:'U-A',authorName:'همکار الف',body:'فردا ساعت ۸ پولیش می‌کنم.',progressPercent:-1,addToDaily:false,createdAt:'2026-11-21 14:05:00',parentReportId:'R2'})]}),
 rep({id:'R1',authorUserId:'U-ME',authorName:'کاربر آزمون',body:'قالب باز شد؛ دو حفره نیاز به پولیش دارد.',progressPercent:30,addToDaily:true,createdAt:'2026-11-15 06:22:00',canEdit:true,
  attachments:[{id:'F1',name:'عکس-حفره‌ها.jpg',type:'image/jpeg',data:'r2:attachments/task/2026/f1.jpg',size:348160}]}),
];
let chatUnread=3;
const writes:any[]=[];
const dayDiff=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/864e5);
const shaped=()=>tasks.map(t=>{const overdue=t.dueDate&&t.status!=='done'?Math.max(0,dayDiff(t.dueDate,today)):0;return {...t,overdueDays:overdue,isOverdue:overdue>0,dueToday:t.dueDate===today&&t.status!=='done',checklistTotal:t.id==='T-1'?checklist.length:t.checklistTotal,checklistDone:t.id==='T-1'?checklist.filter(c=>c.isDone).length:t.checklistDone};});
const counters=()=>{const s=shaped();return {open:s.filter(t=>t.mine&&t.status!=='done').length,overdue:s.filter(t=>t.mine&&t.isOverdue).length,dueToday:s.filter(t=>t.mine&&t.dueToday).length,waiting:s.filter(t=>t.status==='waiting').length,following:s.filter(t=>!t.mine&&t.status!=='done').length,escalatedToMe:1,unseenMentions:3,openReminders:1,unreadTaskMessages:2};};
const project=()=>{const s=shaped();return {id:'PRJ-1',title:'راه‌اندازی خط تزریق ۲',description:'',ownerUserId:'U-ME',ownerName:'کاربر آزمون',status:'active',dueDate:'2026-12-20',totalTasks:s.length,doneTasks:s.filter(t=>t.status==='done').length,overdueTasks:s.filter(t=>t.isOverdue).length,unreadCount:4,chatUnread,progress:Math.round(s.filter(t=>t.status==='done').length*100/s.length),myRole:'owner',escalation:[{target:'supervisor',afterDays:1},{target:'manager',afterDays:3},{target:'factory-manager',afterDays:5}],members:users.slice(0,3).map((u,i)=>({userId:u.id,role:i?'member':'owner',name:u.name,avatarKey:''}))};};
const chatWrites:any[]=[];
const room='CNV-PROJECT-PRJ-1';
const msg=(id:string,sender:any,body:string,createdAt:string)=>({id,conversationId:room,senderUserId:sender.id,senderName:sender.name,body,attachmentName:'',attachmentType:'',attachmentData:'',editedAt:'',deletedAt:'',createdAt});
const chatMessages:any[]=[msg('M1',users[3],'سلام؛ برنامهٔ تست قالب درپوش برای فردا صبح قطعی شد.','2026-11-21 05:10:00'),msg('M2',users[1],'مواد اولیه آماده است؛ فقط منتظر تأیید QC هستیم.','2026-11-21 06:02:00'),msg('M3',users[0],'@همکار ب لطفاً نتیجهٔ تست را در گزارش وظیفه هم ثبت کن.','2026-11-22 04:45:00'),msg('M4',{id:'system',name:'سامانه'},'کاربر آزمون «همکار ب» را با منشن به پروژه و این گروه افزود.','2026-11-22 04:45:00.0001')];
const chatConversation=()=>({id:room,type:'project',title:'راه‌اندازی خط تزریق ۲',description:'گروه پروژه',currentRole:'owner',lastMessage:chatMessages.at(-1).body,lastSender:chatMessages.at(-1).senderName,unreadCount:0,updatedAt:'2026-11-22 04:45:00',members:users.slice(0,4).map(u=>({conversationId:room,userId:u.id,role:u.id==='U-ME'?'owner':'member',displayName:u.name,roleTitle:u.roleTitle,lastSeenAt:'',avatarKey:''}))});
const uploads:any[]=[];
Object.assign(window,{tasksFixture:{writes,chatWrites,uploads}});
window.fetch=async(input,options)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);
 if(url.pathname==='/api/chat'){
  if(options?.method==='POST'){const body=JSON.parse(String(options.body));chatWrites.push(body);if(body.action==='mark-read')chatUnread=0;if(body.action==='send')chatMessages.push(msg('M'+(chatMessages.length+1),{id:me.id,name:me.displayName},body.body,'2026-11-22 06:00:00'));return Response.json({ok:true,messages:chatMessages,conversations:[chatConversation()],users:[]});}
  if(url.searchParams.get('conversationId'))return Response.json({messages:chatMessages,conversation:{role:'owner',type:'project',title:'راه‌اندازی خط تزریق ۲',isActive:1},nextCursor:null});
  return Response.json({conversations:[chatConversation()],users:users.map(u=>({id:u.id,username:u.id,displayName:u.name,roleTitle:u.roleTitle,avatarKey:''}))});
 }
 if(url.pathname==='/api/files'&&options?.method==='POST'){const name=decodeURIComponent(String((options.headers as any)?.['X-File-Name']||'file'));uploads.push({kind:url.searchParams.get('kind'),taskId:url.searchParams.get('taskId'),name});
  return Response.json({attachment:{name,type:String((options.headers as any)?.['Content-Type']||''),data:'r2:attachments/task/2026/'+uploads.length+'.bin',size:(options.body as Blob)?.size||0}},{status:201});}
 if(url.pathname!=='/api/tasks')return Response.json({error:'Fixture only'},{status:404});
 if(options?.method==='POST'){
  const body=JSON.parse(String(options.body));writes.push(body);
  const task=tasks.find(t=>t.id===body.taskId);
  if(body.action==='move-task'||body.action==='update-task'){if(!task)return Response.json({error:'یافت نشد'},{status:404});if(body.expectedRevision!==undefined&&body.expectedRevision!==task.revision)return Response.json({error:'این وظیفه هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.'},{status:409});
   for(const key of ['status','dueDate','waitingOn'])if(body[key]!==undefined)task[key]=body[key];task.revision++;return Response.json({ok:true,result:{taskId:task.id,changed:true,revision:task.revision}});}
  if(body.action==='create-task'){const id='T-'+(tasks.length+1);const position=positions.find(p=>p.id===body.assigneePositionId);const user=users.find(u=>u.id===body.assigneeUserId);
   tasks.push({...base,id,title:body.title,status:body.status||'todo',dueDate:body.dueDate||'',priority:body.priority,projectId:body.projectId,projectTitle:body.projectId?'راه‌اندازی خط تزریق ۲':'',assigneeUserId:user?.id||'',assigneeName:user?.name||'',assigneePositionId:position?.id||'',assigneePositionTitle:position?.title||'',mine:user?.id==='U-ME',checklistTotal:(body.checklist||[]).length});return Response.json({ok:true,result:id});}
  if(body.action==='toggle-checklist'){const item=checklist.find(c=>c.id===body.itemId)!;item.isDone=body.done;item.doneByName=body.done?me.displayName:'';item.doneAt=body.done?'2026-11-22 09:00:00':'';return Response.json({ok:true,result:true});}
  if(body.action==='add-report'){const row=rep({id:'R'+(writes.length+10),authorUserId:me.id,authorName:me.displayName,body:body.body,progressPercent:body.parentReportId?-1:body.progressPercent??-1,addToDaily:body.parentReportId?false:body.addToDaily,createdAt:'2026-11-22 09:30:00',canEdit:true,attachments:body.attachments||[]});
   if(body.parentReportId)reports.find(r=>r.id===body.parentReportId).replies.push({...row,parentReportId:body.parentReportId});else reports.unshift(row);return Response.json({ok:true,result:row.id});}
  if(body.action==='edit-report'){const row=[...reports,...reports.flatMap(r=>r.replies)].find(r=>r.id===body.reportId);row.history=[...row.history,{previousBody:row.body,editorName:me.displayName,editedAt:'2026-11-22 09:40:00'}];row.body=body.body;row.editedAt='2026-11-22 09:40:00';return Response.json({ok:true,result:row.id});}
  if(body.action==='project-chat')return Response.json({ok:true,result:room});
  return Response.json({ok:true,result:null});
 }
 const scope=url.searchParams.get('scope');
 if(scope==='overview')return Response.json({counters:counters(),projects:[project()],tasks:shaped(),today,canOversee:false});
 if(scope==='counters')return Response.json({counters:counters()});
 if(scope==='directory')return Response.json({users,positions});
 if(scope==='inbox')return Response.json({mentions:[],reminders:[],unseenMentions:0,openReminders:0});
 if(scope==='project')return Response.json({project:project(),tasks:shaped().filter(t=>t.projectId==='PRJ-1')});
 if(scope==='task'){const task=shaped().find(t=>t.id===url.searchParams.get('taskId'));return Response.json({task,access:{edit:true,participate:true,assignee:true},
  followers:[{userId:'U-C',reason:'supervisor',name:'همکار ج',roleTitle:'مدیر تولید'},{userId:'U-B',reason:'manual',name:'همکار ب',roleTitle:'برنامه‌ریز'}],checklist:task?.id==='T-1'?checklist:[],reports:task?.id==='T-1'?reports:[],
  events:[{actorName:'همکار ج',action:'ساخت وظیفه',detail:'',createdAt:'2026-11-15 05:00:00'}],escalation:project().escalation});}
 return Response.json({error:'scope'},{status:400});
};
// ?start=projects opens the projects list (to see unread badges) instead of jumping into the room.
const start=new URLSearchParams(location.search).get('start');
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:16}}><TasksView currentUser={{id:me.id,displayName:me.displayName}} focus={start==='projects'?undefined:{taskId:'',projectId:'PRJ-1',token:1}} onOpenConversation={id=>{(window as any).openedConversation=id;}}/></main>);
