import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';
import {NotificationCenter,type NotificationNotice} from '../../app/components/NotificationCenter';
import {NotificationsInbox} from '../../app/components/NotificationsInbox';
const seed=Array.from({length:65},(_,index)=>({id:'notice-'+String(index).padStart(3,'0'),title:'اعلان '+index,detail:'شرح اعلان ساختگی',targetView:index%2?'chat':'purchase',targetRecordId:'exact-'+index,isRead:0,createdAt:'2026-11-06 12:00:00'})).reverse();
let server=seed.map(row=>({...row}));
window.fetch=async(input)=>{const url=new URL(String(input),location.origin);const p=url.searchParams;let rows=server.filter(row=>(!p.get('type')||row.targetView===p.get('type'))&&(!p.get('unread')||!row.isRead));if(p.get('from')&&p.get('from')!=='2026-11-06')rows=[];const offset=Number(p.get('cursor')||0);return new Response(JSON.stringify({notifications:rows.slice(offset,offset+30),nextCursor:rows.length>offset+30?String(offset+30):null}));};
function Demo(){const [notices,setNotices]=useState<NotificationNotice[]>(seed),[open,setOpen]=useState(true),[inbox,setInbox]=useState(false),[fail,setFail]=useState(false),[target,setTarget]=useState('');
const read=async(notice:NotificationNotice)=>{await new Promise(resolve=>setTimeout(resolve,120));if(fail)throw Error('خطای آزمایشی ثبت');server=server.map(row=>row.id===notice.id?{...row,isRead:1}:row);setNotices([...server]);setTarget(notice.targetRecordId||'');};
const readAll=async()=>{await new Promise(resolve=>setTimeout(resolve,120));if(fail)throw Error('خطای آزمایشی ثبت');server=server.map(row=>({...row,isRead:1}));setNotices([...server]);};
return <><header style={{height:64,padding:16}}><NotificationCenter open={open} onToggle={()=>setOpen(value=>!value)} onClose={()=>setOpen(false)} notices={notices} onRead={read} onReadAll={readAll} onViewAll={()=>setInbox(true)}/></header><main style={{padding:16}}><button type="button" onClick={()=>setFail(value=>!value)}>{fail?'فعال کردن موفقیت':'فعال کردن خطا'}</button><output aria-label="مقصد دقیق">{target}</output><output aria-label="تعداد خوانده‌نشده">{notices.filter(row=>!row.isRead).length}</output>{inbox&&<NotificationsInbox notices={notices} onRead={read} onReadAll={readAll}/>}</main></>;}
createRoot(document.getElementById('root')!).render(<Demo/>);
