import {createRoot} from 'react-dom/client';
import {AppearanceProvider,AppearanceSettings} from '../../app/components/Appearance';
import '../../app/appearance.css';
import ChatView from '../../app/sections/chat-view';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import './chat-redesign-preview.css';

const me={id:'SELF',displayName:'کاربر آزمایشی',roleTitle:'مدیر کارخانه'};
const users=[me,{id:'A',displayName:'همکار تولید',roleTitle:'سرپرست تولید'},{id:'B',displayName:'همکار بازرگانی',roleTitle:'مسئول خرید'},{id:'C',displayName:'همکار کنترل کیفیت',roleTitle:'کارشناس QC'}];
const member=(id:string)=>({userId:id,...users.find(u=>u.id===id),role:'member',lastSeenAt:'2026-10-02 06:00:00'});
const conversations:any[]=[
 {id:'A',type:'direct',title:'',description:'',currentRole:'member',lastMessage:'برنامهٔ امروز آماده است؛ بعد از تأیید اطلاع می‌دهم.',lastSender:'همکار تولید',unreadCount:2,updatedAt:'2026-10-02 06:40:00',members:[member('SELF'),member('A')]},
 {id:'B',type:'direct',title:'',description:'',currentRole:'member',lastMessage:'فایل مشخصات خرید را فرستادم.',lastSender:'همکار بازرگانی',unreadCount:0,updatedAt:'2026-10-02 06:20:00',members:[member('SELF'),member('B')]},
 {id:'C',type:'direct',title:'',description:'',currentRole:'member',lastMessage:'نتیجهٔ بررسی ثبت شده است.',lastSender:'همکار کنترل کیفیت',unreadCount:1,updatedAt:'2026-10-02 05:30:00',members:[member('SELF'),member('C')]},
 {id:'GROUP',type:'group',title:'هماهنگی تولید',description:'هماهنگی روزانهٔ تیم تولید',currentRole:'owner',lastMessage:'برنامهٔ شیفت فردا را بررسی کنید.',lastSender:'همکار تولید',unreadCount:1,updatedAt:'2026-10-02 05:45:00',members:users.map(u=>member(u.id))},
 {id:'CHANNEL',type:'channel',title:'اطلاعیه‌های کارخانه',description:'خبرهای رسمی و برنامهٔ کار',currentRole:'member',lastMessage:'برنامهٔ هفتهٔ آینده منتشر شد.',lastSender:'همکار تولید',unreadCount:1,updatedAt:'2026-10-02 05:20:00',members:users.map(u=>member(u.id))},
];
const makeMessage=(id:string,room:string,actor:string,body:string,date='2026-10-02 06:00:00',attachment=false)=>({id,conversationId:room,senderUserId:actor,senderName:users.find(u=>u.id===actor)?.displayName||'همکار',body,createdAt:date,editedAt:'',deletedAt:'',attachmentName:attachment?'مشخصات قطعه - نمونه.pdf':'',attachmentType:attachment?'application/pdf':'',attachmentData:attachment?'data:text/plain;charset=utf-8,Demo%20attachment':''});
const messages:Record<string,any[]>={
 A:[makeMessage('A1','A','A','سلام، برنامهٔ تولید امروز را آماده کردیم.','2026-10-01 07:00:00'),makeMessage('A2','A','SELF','ممنون. برای هماهنگی با کنترل کیفیت هم اطلاع بدهید.','2026-10-01 07:10:00'),makeMessage('A3','A','A','حتماً. فهرست قطعات موردنیاز هم پیوست است.','2026-10-02 06:20:00',true),makeMessage('A4','A','SELF','عالی است، بعد از ثبت نتیجهٔ بررسی خبر بدهید.','2026-10-02 06:30:00'),makeMessage('A5','A','A','برنامهٔ امروز آماده است؛ بعد از تأیید اطلاع می‌دهم.','2026-10-02 06:40:00')],
 B:[makeMessage('B1','B','B','فایل مشخصات خرید را فرستادم.','2026-10-02 06:20:00',true)],
 C:[makeMessage('C1','C','C','نتیجهٔ بررسی ثبت شده است.','2026-10-02 05:30:00')],
 GROUP:[makeMessage('G1','GROUP','A','برنامهٔ شیفت فردا را بررسی کنید.'),makeMessage('G2','GROUP','C','نمونه‌ها را برای بررسی دریافت کردیم.'),makeMessage('G3','GROUP','SELF','ممنون از هماهنگی تیم.')],
 CHANNEL:[makeMessage('CH1','CHANNEL','A','برنامهٔ هفتهٔ آینده منتشر شد.\nبرای جزئیات به برنامهٔ اجرایی مراجعه کنید.')],
};
let appearance={theme:'light',backgroundKey:new URLSearchParams(location.search).has('background')?'backgrounds/SELF/fixture.png':''};
// Isolated preview. No request can reach any production endpoint.
window.fetch=async(input,options)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);
 if(url.pathname==='/api/appearance'){if(options?.method==='PATCH'){const changes=JSON.parse(String(options.body));appearance={theme:changes.theme,backgroundKey:changes.removeBackground?'':appearance.backgroundKey};}if(options?.method==='POST')appearance.backgroundKey='backgrounds/SELF/fixture.png';return Response.json({preferences:appearance});}
 if(url.pathname==='/api/files'&&options?.method==='POST')return Response.json({attachment:{name:decodeURIComponent(new Headers(options.headers).get('X-File-Name')||'پیوست'),type:'text/plain',data:'data:text/plain,Preview%20file'}});
 if(url.pathname!=='/api/chat')return Response.json({error:'پیش‌نمایش محلی؛ اتصال واقعی ندارد.'},{status:404});
 if(options?.method==='POST'){
  const body=JSON.parse(String(options.body));const room=body.conversationId;
  if(body.action==='mark-read'){const c=conversations.find(c=>c.id===room);if(c)c.unreadCount=0;return Response.json({ok:true});}
  if(body.action==='send'){messages[room].push({...makeMessage(crypto.randomUUID(),room,'SELF',body.body,new Date().toISOString()),attachmentName:body.attachment?.name||'',attachmentData:body.attachment?.data||'',attachmentType:body.attachment?.type||''});const c=conversations.find(c=>c.id===room);c.lastMessage=body.body||body.attachment?.name;c.lastSender=me.displayName;return Response.json({messages:messages[room],conversations});}
  if(body.action==='edit-message'||body.action==='delete-message'){const m=messages[room].find(m=>m.id===body.messageId);if(body.action==='edit-message'){m.body=body.body;m.editedAt=new Date().toISOString();}else m.deletedAt=new Date().toISOString();return Response.json({messages:messages[room]});}
  if(body.action==='create-direct')return Response.json({conversationId:body.otherUserId,conversations});
  if(body.action==='create-space'){const id=crypto.randomUUID();conversations.push({id,type:body.type,title:body.title,description:body.description,currentRole:'owner',members:[member('SELF'),...body.memberUserIds.map(member)],unreadCount:0,lastMessage:'',updatedAt:new Date().toISOString()});messages[id]=[];return Response.json({conversationId:id,conversations});}
  return Response.json({error:'عملیات پیش‌نمایش شناخته نشد.'},{status:400});
 }
 const id=url.searchParams.get('conversationId');return id?Response.json({messages:messages[id]||[],nextCursor:null}):Response.json({conversations,users});
};
createRoot(document.getElementById('root')!).render(<><header className="preview-topbar topbar" data-chat-topbar><a href="/docs/plans/minimal-redesign/index.html">BPA / طرح بازطراحی</a><span>پیش‌نمایش · دادهٔ نمونه</span></header><main className="preview-content content"><AppearanceProvider userId="SELF"><AppearanceSettings/><ChatView currentUser={me} users={users} initialMode="direct" /></AppearanceProvider></main></>);
