import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ModuleForm} from '../../app/components/workspaces/ModuleForm';
import {FormsView} from '../../app/components/workspaces/FormsView';
import '../../app/globals.css';
const c=(window as any).__physicalContext;
(window as any).__allowContext=false;
(window as any).__contextPrompts=0;
window.addEventListener('bpa:confirm-form-context',(e:any)=>{(window as any).__contextPrompts++;e.detail.handled=true;e.detail.complete((window as any).__allowContext);});
function Harness(){const[kind,setKind]=useState('module');return <main dir="rtl" className="content"><button onClick={()=>setKind('module')}>ماژول آزمایش</button><button onClick={()=>setKind('daily')}>روزانه آزمایش</button>{kind==='module'?<ModuleForm {...c.module} currentUser={c.daily.currentUser} records={[]} canRecord onSaved={async()=>{}}/>:<FormsView {...c.daily} records={[]} onChanged={async()=>{}}/>}</main>}
createRoot(document.getElementById('root')!).render(<Harness/>);
