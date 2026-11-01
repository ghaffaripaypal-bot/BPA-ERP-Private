import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import {RoleWorkbench} from '../../app/sections/RoleWorkbench';
import {NotificationCenter} from '../../app/components/NotificationCenter';
const seed=[
 {id:'old',title:'درخواست قدیمی',detail:'خرید',isRead:0,createdAt:'2026-10-19 08:00:00'},
 {id:'new',title:'پاسخ جدید',detail:'گزارش',isRead:1,createdAt:'2026-10-20 13:45:00'},
 {id:'middle',title:'تحویل قطعات',detail:'انبار',isRead:0,createdAt:'2026-10-20T17:00:00+03:30'},
 {id:'invalid',title:'زمان نامشخص',detail:'بدون زمان معتبر',isRead:0,createdAt:'invalid'}
];
window.fetch=async()=>new Response(JSON.stringify({userId:'test',range:{mode:'today',today:'1405/07/28',start:'1405/07/28',end:'1405/07/28'},groups:[],totalTasks:0,metrics:[],page:null,generatedAt:'2026-10-20T13:45:00Z'}),{status:200});
function Demo(){const [open,setOpen]=useState(true),[notices,setNotices]=useState(seed);return <><header style={{display:'flex',justifyContent:'end',padding:16,height:64}}><NotificationCenter open={open} onToggle={()=>setOpen(v=>!v)} onClose={()=>setOpen(false)} notices={notices} onRead={n=>setNotices(rows=>rows.map(r=>r.id===n.id?{...r,isRead:1}:r))} onReadAll={()=>setNotices(rows=>rows.map(r=>({...r,isRead:1})))} formatDate={()=>'۱۴۰۵/۷/۲۸'}/></header><main>فقط دادهٔ ساختگی محلی<RoleWorkbench user={{id:'test',displayName:'کاربر نمونه',roleTitle:'کاربر'}} allowedViews={new Set(['purchase'])} notices={notices.filter(n=>n.id!=='invalid').map(n=>({...n,targetView:'purchase'}))} onNavigate={()=>{}} onTask={()=>{}} onNotice={()=>{}}/></main></>;}
createRoot(document.getElementById('root')!).render(<Demo/>);
