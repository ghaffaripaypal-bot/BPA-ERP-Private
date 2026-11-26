import {createRoot} from 'react-dom/client';
import ChatView from '../../app/sections/chat-view';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
// Fictional people only.
const me={id:'U-ME',displayName:'کاربر آزمون',roleTitle:'سرپرست تولید'};
const lateUser={id:'U-LATE',displayName:'میلاد نمونه',roleTitle:'نقش آزمایشی'};
const users=[me,{id:'U-A',displayName:'همکار الف',roleTitle:'اپراتور'},{id:'U-B',displayName:'همکار ب',roleTitle:'برنامه‌ریز'},
 ...Array.from({length:10},(_,i)=>({id:'U-TEST-'+i,displayName:'آزمایشی '+i,roleTitle:'عضو'})),lateUser];
const member=(u:any)=>({userId:u.id,displayName:u.displayName,roleTitle:u.roleTitle,role:'member',lastSeenAt:''});
const messages:Record<string,any[]>={
 'CHAT-G':[{id:'G1',conversationId:'CHAT-G',senderUserId:'U-A',senderName:'همکار الف',body:'پیام نمونه',attachmentName:'',attachmentType:'',attachmentData:'',editedAt:'',deletedAt:'',createdAt:'2026-11-21 08:00:00'}],
 'CNV-TASK-T-1':Array.from({length:30},(_,i)=>({id:`M${i+1}`,conversationId:'CNV-TASK-T-1',senderUserId:i%2?'U-A':'U-B',senderName:i%2?'همکار الف':'همکار ب',body:i===4?'@سرپرست تولید قالب آماده است، لطفاً تأیید کنید':`پیام شمارهٔ ${i+1}`,attachmentName:'',attachmentType:'',attachmentData:'',editedAt:'',deletedAt:'',createdAt:`2026-11-21 0${Math.floor(i/10)}:${String(i%10*5).padStart(2,'0')}:00`})),
 'CHAT-D1':[{id:'D1',conversationId:'CHAT-D1',senderUserId:'U-A',senderName:'همکار الف',body:'سلام',attachmentName:'',attachmentType:'',attachmentData:'',editedAt:'',deletedAt:'',createdAt:'2026-11-21 08:00:00'}],
};
const conversations=()=>[
 {id:'CHAT-G',type:'group',title:'گروه آزمایشی',description:'',currentRole:'member',lastMessage:'',lastSender:'',unreadCount:0,updatedAt:'2026-11-21 08:00:00',members:users.filter(u=>u.id!=='U-B').map(member)},
 {id:'CHAT-D1',type:'direct',title:'',description:'',currentRole:'owner',lastMessage:'سلام',lastSender:'همکار الف',unreadCount:0,updatedAt:'2026-11-21 08:00:00',members:[member(me),member(users[1])]},
 {id:'CNV-TASK-T-1',type:'task',title:'تنظیم قالب درپوش ۲۸ میلی‌متری',description:'گفت‌وگوی وظیفه',currentRole:'member',lastMessage:'پیام شمارهٔ ۳۰',lastSender:'همکار الف',unreadCount:2,updatedAt:'2026-11-21 02:45:00',members:users.slice(0,3).map(member)},
];
const inbox={mentions:[{id:'MN-1',source:'chat',actorUserId:'U-B',actorName:'همکار ب',conversationId:'CNV-TASK-T-1',messageId:'M5',taskId:'T-1',reportId:'',viaPositionId:'P-SUP',viaPositionTitle:'سرپرست تولید',excerpt:'@سرپرست تولید قالب آماده است، لطفاً تأیید کنید',seen:false,createdAt:'2026-11-21 00:20:00',conversationTitle:'تنظیم قالب درپوش ۲۸ میلی‌متری',conversationType:'task',taskTitle:'تنظیم قالب درپوش ۲۸ میلی‌متری'},
 {id:'MN-2',source:'task-report',actorUserId:'U-A',actorName:'همکار الف',conversationId:'',messageId:'',taskId:'T-1',reportId:'R-9',viaPositionId:'',viaPositionTitle:'',excerpt:'گزارش: پولیش انجام شد',seen:true,createdAt:'2026-11-20 10:00:00',conversationTitle:'',conversationType:'',taskTitle:'تنظیم قالب درپوش ۲۸ میلی‌متری'}],
 reminders:[{id:'RM-1',taskId:'T-1',kind:'overdue',level:0,detail:'۱ روز از مهلت گذشته',status:'open',createdAt:'2026-11-22 05:00:00',taskTitle:'تنظیم قالب درپوش ۲۸ میلی‌متری',dueDate:'2026-11-21'}],unseenMentions:1,openReminders:1};
const directory={users:users.map(u=>({id:u.id,name:u.displayName,roleTitle:u.roleTitle,positionTitles:u.id==='U-LATE'?['معاونت تولید']:[]})),positions:[{id:'P-PM',title:'مدیر تولید',holders:[{userId:'U-LATE',name:lateUser.displayName}]},{id:'P-SUP',title:'سرپرست تولید',holders:[{userId:'U-ME',name:'کاربر آزمون'},{userId:'U-A',name:'همکار الف'}]}]};
const writes:any[]=[];const opened:any[]=[];
Object.assign(window,{tasksChatFixture:{writes,opened}});
window.fetch=async(input,options)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);
 const body=options?.method==='POST'?JSON.parse(String(options.body)):null;
 if(body)writes.push({path:url.pathname,...body});
 if(url.pathname==='/api/tasks'){
  if(body?.action==='mentions-seen'){for(const m of inbox.mentions)if(body.mentionIds.includes(m.id))m.seen=true;inbox.unseenMentions=inbox.mentions.filter(m=>!m.seen).length;return Response.json({ok:true});}
  if(body?.action==='reminder-act'){inbox.reminders=inbox.reminders.filter(r=>r.id!==body.reminderId);inbox.openReminders=inbox.reminders.length;return Response.json({ok:true,result:body.choice});}
  const scope=url.searchParams.get('scope');
  if(scope==='inbox')return Response.json(inbox);
  if(scope==='directory')return new URLSearchParams(location.search).has('people-only') ? Response.json({},{status:503}) : Response.json(directory);
  return Response.json({error:'scope'},{status:400});
 }
 if(url.pathname!=='/api/chat')return Response.json({error:'Fixture only'},{status:404});
 if(body){
  if(body.action==='mark-read')return Response.json({ok:true});
  if(body.action==='send'){const list=messages[body.conversationId];list.push({...list[0],id:'NEW-'+list.length,senderUserId:me.id,senderName:me.displayName,body:body.body,createdAt:'2026-11-22 06:00:00'});return Response.json({messages:list.slice(-50),conversations:conversations(),users,mentioned:(body.mentions||[]).length,mentionWarning:''});}
  return Response.json({ok:true});
 }
 const id=url.searchParams.get('conversationId');
 if(id){const list=messages[id];const before=url.searchParams.get('beforeId');const end=before?list.findIndex(m=>m.id===before):list.length;const page=list.slice(Math.max(0,end-20),end);
  return Response.json({messages:page,nextCursor:end-20>0?{createdAt:page[0].createdAt,id:page[0].id}:null});}
 return Response.json({conversations:conversations(),users});
};
createRoot(document.getElementById('root')!).render(<><header data-chat-topbar style={{height:56}}>محیط آزمون محلی</header><main className="content" style={{padding:12}}>
 <ChatView currentUser={me} users={users} initialMode="direct" tasksEnabled onOpenTask={(taskId,reportId)=>opened.push({taskId,reportId})} onOpenTasks={()=>opened.push({tasks:true})}/></main></>);
