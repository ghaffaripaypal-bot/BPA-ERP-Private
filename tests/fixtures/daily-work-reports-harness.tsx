import {createRoot} from 'react-dom/client';
import {DailyWorkReports} from '../../app/sections/DailyWorkReports';
import {tehranDay,reportDeadline,reportDutyStatus} from '../../app/lib/daily-work-report.mjs';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),manager=params.has('manager'),copyRecipient=params.has('abdoli');
const user={id:manager?'usr-milad-zamani':copyRecipient?'usr-abdoli':'test-azizi',displayName:manager?'میلاد زمانی':copyRecipient?'آقای عبدلی':'خانم عزیزی',roleTitle:manager?'مدیر کارخانه':'کمک‌سرپرست تولید'};
const date=tehranDay();
const threadMessages:Record<string,any[]>={};
let mine:any={id:`DWR-${user.id}-${date}`,userId:user.id,reportDate:date,authorName:user.displayName,authorRole:user.roleTitle,title:'پیگیری مونتاژ و آماده‌سازی خط',body:'امروز آماده‌سازی خط مونتاژ و هماهنگی تقسیم کار پرسنل انجام شد.\nوضعیت ماژول‌ها بررسی و قطعات موردنیاز از کلین‌روم درخواست شد.\nتأمین قطعهٔ کسری نیاز به پیگیری دارد.',attachments:[],status:'draft',submittedAt:'',seenAt:'',revision:1};
const staff=['خانم عزیزی','خانم کریمی','خانم قوام‌زاده','آقای یزدان'].map((displayName,i)=>({id:'test-'+i,displayName,roleTitle:i===1?'کنترل کیفیت':'تولید',isRequired:1,dutyStatus:i===3?'due':'on-time',submittedAt:i===3?'':new Date().toISOString()}));
const reports=staff.slice(0,3).map((u,i)=>({...mine,id:`DWR-${u.id}-${date}`,userId:u.id,authorName:u.displayName,authorRole:u.roleTitle,title:['پیگیری مونتاژ و آماده‌سازی خط','جمع‌بندی بازرسی‌های حین تولید','تحویل قطعات و پیگیری خریدها'][i],status:'submitted',submittedAt:u.submittedAt,seenAt:'',attachments:i===0?[{name:'گزارش مونتاژ.xlsx',type:'application/vnd.ms-excel',data:'r2:attachments/daily-report/local/file',size:240000}]:[]}));
if(params.has('longlist')){
 const first=reports[0];for(let i=3;i<30;i++)reports.push({...first,id:'long-report-'+i,authorName:'همکار شماره '+i,title:'گزارش محلی '+i});
 for(const r of reports.slice(0,2)){Object.assign(r,{reviewApproved:1,reviewScore:80});threadMessages[r.id]=[{id:'unread-'+r.id,senderUserId:r.userId,senderName:r.authorName,isManager:false,body:'پاسخ تازهٔ '+r.authorName,createdAt:new Date().toISOString()}];}
}
(window as any).addHiddenReply=()=>{const r=reports[0];(threadMessages[r.id]??=[]).push({id:'hidden-new',senderUserId:r.userId,senderName:r.authorName,isManager:false,body:'پاسخ هنگام بسته بودن گفتگو',createdAt:new Date().toISOString()});};
if(params.has('tallmessage'))threadMessages[reports[0].id][0].body='سطر بلند پیام\n'.repeat(300);
const readIds=new Set<string>(JSON.parse(sessionStorage.getItem('daily-read-ids')||'[]'));
const unread=(r:any)=>(threadMessages[r.id]||[]).filter(m=>m.senderUserId!==user.id&&!readIds.has(m.id)).length;
if(params.has('legacy'))Object.assign(reports[0],{reviewScore:0,reviewRevision:1,reviewApproved:0});
if(params.has('reviewed')){mine={...mine,status:'submitted',submittedAt:new Date().toISOString(),reviewApproved:1,reviewScore:80};threadMessages[mine.id]=[{id:'initial',senderUserId:'usr-milad-zamani',senderName:'مدیر',isManager:true,body:'لطفاً نتیجهٔ پیگیری را بفرستید.',createdAt:new Date().toISOString()}];}
(window as any).addThreadMessages=(count:number)=>{const id=mine.id;for(let i=0;i<count;i++)(threadMessages[id]??=[]).push({id:'extra-'+i,senderUserId:'usr-milad-zamani',senderName:'مدیر',isManager:true,body:'پاسخ میانی '+i,createdAt:new Date(Date.now()+i+1000).toISOString()});};
const data=(selectedDate=date,mode='mine')=>({userId:user.id,isManager:manager,canApprove:manager&&!params.has('noApprove'),date:selectedDate,today:date,mine,dutyStatus:reportDutyStatus({isRequired:1,deadlineAt:reportDeadline(selectedDate)},mine),reports:(manager?reports:copyRecipient&&mode==='inbox'?reports.slice(0,1):[mine]).map(r=>({...r,discussionUnreadCount:unread(r)})),focused:params.has('focus')?structuredClone(reports[0]):null,nextOffset:params.has('more')?3:null,users:staff,roster:staff});
window.fetch=async(input,options={})=>{const url=new URL(String(input),location.origin);
 if(url.pathname==='/api/files'&&options.method==='POST')return Response.json({attachment:{name:'پیوست محلی.txt',type:'text/plain',size:100,data:'r2:attachments/daily-report/local/'+crypto.randomUUID()}});
 if(url.pathname==='/api/daily-reports'){
  if(options.method==='POST'){const payload=JSON.parse(String(options.body));(window as any).lastPayload=payload;
   if(payload.action==='read-discussion'){for(const id of payload.messageIds)readIds.add(id);sessionStorage.setItem('daily-read-ids',JSON.stringify([...readIds]));return Response.json({ok:true,discussionUnreadCount:unread(reports.find(r=>r.id===payload.id)||mine)});}
   if(['draft','submit'].includes(payload.action))mine={...mine,...payload,attachments:payload.attachments,revision:mine.revision+1,status:payload.action==='submit'?'submitted':'draft',submittedAt:payload.action==='submit'?new Date().toISOString():''};
   const selected=reports.find(r=>r.id===payload.id)||mine;
   if(payload.action==='approve'){Object.assign(selected,{reviewApproved:1});if(payload.reply)(threadMessages[selected.id]??=[]).push({id:crypto.randomUUID(),senderUserId:user.id,senderName:'مدیر',isManager:true,body:payload.reply,createdAt:new Date().toISOString()});return Response.json({ok:true,report:selected});}
   if(payload.action==='reply'){(threadMessages[payload.id]??=[]).push({id:crypto.randomUUID(),senderUserId:user.id,senderName:user.displayName,isManager:manager,body:payload.body,createdAt:new Date().toISOString()});}
   return Response.json({ok:true,report:mine});
  }if(url.searchParams.get('unread')==='1')return Response.json({userId:user.id,unread:reports.map(r=>({reportId:r.id,count:unread(r)}))});if(url.searchParams.has('discussion')){const id=url.searchParams.get('discussion')||'',r=reports.find(r=>r.id===id)||mine;return Response.json({approved:!!r.reviewApproved,messages:(threadMessages[id]||[]).slice(Math.max(0,Number(url.searchParams.get('before')||threadMessages[id]?.length||0)-50),Number(url.searchParams.get('before')||threadMessages[id]?.length||0)),nextCursor:Number(url.searchParams.get('before')||threadMessages[id]?.length||0)>50?String(Number(url.searchParams.get('before')||threadMessages[id]?.length||0)-50):null});}return Response.json(data(url.searchParams.get('date')||date,url.searchParams.get('mode')||'mine'));
 }throw Error('Unexpected URL '+url.pathname);
};
createRoot(document.getElementById('root')!).render(<main className="content" style={{padding:24}}><DailyWorkReports user={user} focus={params.has('focus')?{id:reports[0].id,token:1}:undefined}/></main>);
