import {createRoot} from 'react-dom/client';
import ChatView from '../../app/sections/chat-view';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
const me={id:'SELF',displayName:'آزمون محلی',roleTitle:'مدیر کارخانه'};
const users=[me,...Array.from({length:35},(_,i)=>({id:`U${i}`,displayName:`همکار ${i+1}`,roleTitle:'تولید'}))];
const messages=Object.fromEntries(users.slice(1).map(u=>[u.id,[{id:`${u.id}-1`,conversationId:u.id,senderUserId:u.id,senderName:u.displayName,body:`متن گفتگو با ${u.displayName}`,createdAt:'2026-10-20 06:00:00',attachmentData:''}]]));
const unread=Object.fromEntries(users.slice(1).map(u=>[u.id,u.id==='U34'?3:u.id==='U0'?2:0]));
const conversations=()=>users.slice(1).map(u=>({id:u.id,type:'direct',title:'',description:'',currentRole:'member',lastMessage:messages[u.id].at(-1)?.body,lastSender:u.displayName,unreadCount:unread[u.id],updatedAt:'2026-10-20 06:00:00',members:[{userId:'SELF',displayName:me.displayName},{userId:u.id,displayName:u.displayName}]}));
const marks:string[]=[];
Object.assign(window,{chatUnreadFixture:{marks,add:(id:string)=>{messages[id].push({...messages[id][0],id:`${id}-${messages[id].length+1}`,body:`پیام جدید ${id}`});unread[id]++;}}});
window.fetch=async(input,options)=>{
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);
 if(url.pathname!=='/api/chat')return Response.json({error:'Fixture only'},{status:404});
 if(options?.method==='POST'){
  const body=JSON.parse(String(options.body));
  if(body.action!=='mark-read')throw Error('Unexpected fixture write');
  marks.push(body.conversationId);unread[body.conversationId]=0;return Response.json({ok:true});
 }
 const id=url.searchParams.get('conversationId');
 return id?Response.json({messages:messages[id],nextCursor:null}):Response.json({conversations:conversations(),users});
};
createRoot(document.getElementById('root')!).render(<><header data-chat-topbar style={{height:56}}>محیط آزمون محلی</header><main className="content" style={{padding:12}}><ChatView currentUser={me} users={users} initialMode="direct"/></main></>);
