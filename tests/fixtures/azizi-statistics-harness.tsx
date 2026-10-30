import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ModuleForm} from '../../app/components/workspaces/ModuleForm';
import {FormsView} from '../../app/components/workspaces/FormsView';
import '../../app/globals.css';
import '../../app/release-theme.css';
const context=(window as any).__aziziStatisticsContext;
window.addEventListener('bpa:confirm-form-context',(event:any)=>{event.detail.handled=true;event.detail.complete(true);});
function Harness(){const [kind,setKind]=useState('daily'),[records,setRecords]=useState<any[]>([]);const refresh=async()=>{const r=await fetch(kind==='module'?'/api/module-records':'/api/workflow-records');setRecords((await r.json()).records||[])};return <main dir="rtl" className="content"><nav><button onClick={()=>{setKind('daily');setRecords([])}}>روزانه آزمایش</button><button onClick={()=>{setKind('module');setRecords([])}}>ماژول آزمایش</button></nav>{kind==='module'?<ModuleForm {...context.module} records={records} canRecord onSaved={refresh}/>:<FormsView {...context.daily} records={records} onChanged={refresh}/>}</main>}
createRoot(document.getElementById('root')!).render(<Harness/>);
