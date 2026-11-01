import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useUnsavedFormChanges} from '../../app/page';
import {NotificationCenter} from '../../app/components/NotificationCenter';
import '../../app/globals.css';
import '../../app/release-theme.css';
function Shell(){const [open,setOpen]=useState(false);const {hasUnsavedFormChanges}=useUnsavedFormChanges();return <div className="app-shell"><div className="main-area"><header className={`topbar ${open?'notifications-open':''}`}><button className="menu-button" aria-label="منو">☰</button><NotificationCenter open={open} onToggle={()=>setOpen(v=>!v)} onClose={()=>setOpen(false)} notices={[]} onRead={()=>{}} onReadAll={()=>{}}/><div className="top-date"><b>دوشنبه ۴ آبان</b><span>کارخانه تجهیزات پزشکی BPA</span><time>۱۴:۰۰</time></div><div className="top-actions"><button className="user-card user-card-button"><span className="user-avatar">م</span><div>میلاد زمانی</div></button></div></header><main className="content"><p id="dirty-state">{String(hasUnsavedFormChanges)}</p><div id="daily-root"/></main></div></div>};
createRoot(document.getElementById('root')!).render(<Shell/>);
setTimeout(()=>{const target=document.getElementById('daily-root');if(target){target.id='root';document.querySelector('body>div')!.id='shell-root';void import('./daily-work-reports-harness');}},100);