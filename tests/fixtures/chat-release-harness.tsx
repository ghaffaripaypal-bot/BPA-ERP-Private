import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import ChatView from '../../app/sections/chat-view';
import '../../app/globals.css';
import '../../app/release-theme.css';

const me = {id:'SELF',username:'fixture',displayName:'کاربر آزمایشی',roleTitle:'سرپرست تولید',isActive:1};
const users = [me,{...me,id:'A',displayName:'همکار الف'},{...me,id:'B',displayName:'همکار ب'}];
const conversations = ['A','B'].map(id=>({id,type:'direct',title:'',description:'',currentRole:'member',unreadCount:1,members:[{userId:'SELF',displayName:me.displayName},{userId:id,displayName:id==='A'?'همکار الف':'همکار ب'}]}));
type Message = {id:string;conversationId:string;senderUserId:string;senderName:string;body:string;attachmentData:string;createdAt:string};
const messages: Record<string,Message[]> = Object.fromEntries(conversations.map(c=>[c.id,[{id:`MESSAGE-${c.id}`,conversationId:c.id,senderUserId:c.id,senderName:c.members[1].displayName,attachmentData:'',body:`پیام مخصوص ${c.id==='A'?'الف':'ب'}`,createdAt:'2026-09-11 06:00:00'}]]));
let report = (_event: string) => {};
// Isolated browser fixture: all requests terminate here, never at a production API.
window.fetch = async (input, options) => {
  const url = new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,window.location.origin);
  if (url.pathname!=='/api/chat') return Response.json({error:'Fixture endpoint only'},{status:404});
  if(options?.method==='POST') {
    const payload=JSON.parse(String(options.body));
    if(payload.action==='mark-read') { report(`خوانده‌شدن: ${payload.conversationId}`); return Response.json({ok:true}); }
    if(payload.action==='send') {
      report(`ارسال به ${payload.conversationId}: ${payload.body}`);
      messages[payload.conversationId].push({id:crypto.randomUUID(),conversationId:payload.conversationId,senderUserId:me.id,senderName:me.displayName,attachmentData:'',body:payload.body,createdAt:'2026-09-11 06:01:00'});
      return Response.json({messages:messages[payload.conversationId],conversations});
    }
    return Response.json({error:'Unsupported fixture action'},{status:400});
  }
  const id=url.searchParams.get('conversationId');
  if(!id) return Response.json({conversations,users});
  if(id==='A') await new Promise(resolve=>setTimeout(resolve,1500));
  return Response.json({messages:messages[id]||[]});
};
function Harness() {
  const [events,setEvents]=useState<string[]>([]);
  report=event=>setEvents(previous=>previous.at(-1)===event?previous:[...previous,event].slice(-8));
  return <main className="content" style={{padding:20}}><p>محیط آزمایشی گفتگو؛ پاسخ الف ۱٫۵ ثانیه تأخیر دارد. پیام واقعی ارسال نمی‌شود.</p><aside aria-label="رویدادهای آزمون">{events.map((event,index)=><div key={index}>{event}</div>)}</aside><ChatView currentUser={me} users={users} initialMode="direct" /></main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
