import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/design-system.css';
import {WorkspaceHeading,WorkspaceCard,WorkspaceSubnav,ActionButton,StatusNotice} from '../../app/components/Workspace';
function Demo(){const [tab,setTab]=useState('entry'),[busy,setBusy]=useState(false),[count,setCount]=useState(0);return <main dir="rtl" style={{padding:24,maxWidth:1000,margin:'auto'}}><WorkspaceHeading title="ثبت تولید" description="ثبت کار روزانه برای دستور انتخاب‌شده" meta="فقط دادهٔ ساختگی"><ActionButton tone="secondary" onClick={()=>{document.documentElement.dataset.bpaTheme=document.documentElement.dataset.bpaTheme==='dark'?'light':'dark';}}>تغییر تم</ActionButton></WorkspaceHeading><WorkspaceSubnav label="بخش‌های فرم" active={tab} onChange={setTab} items={[{id:'entry',label:'ثبت جدید'},{id:'history',label:'سوابق'}]}/><WorkspaceCard title="اطلاعات فعالیت" description="این فرم به سایت اصلی متصل نیست"><label>توضیحات<textarea aria-label="توضیحات"/></label><StatusNotice tone="warning">اطلاعات ناقص را پیش از ثبت بررسی کنید.</StatusNotice><p role="status">بخش فعال: {tab==='entry'?'ثبت جدید':'سوابق'}؛ تعداد ثبت: {count}</p><ActionButton busy={busy} busyLabel="در حال ثبت" onClick={()=>{setCount(n=>n+1);setBusy(true);}}>ثبت فعالیت</ActionButton></WorkspaceCard></main>;}
createRoot(document.getElementById('root')!).render(<Demo/>);
