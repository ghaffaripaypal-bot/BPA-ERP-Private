import {useState,type ComponentProps} from 'react';
import {createRoot} from 'react-dom/client';
import {ModuleForm} from '../../app/components/workspaces/ModuleForm';
import {IndependentProductionStatistics} from '../../app/sections/IndependentProductionStatistics';
import '../../app/globals.css';
import '../../app/release-theme.css';
type ModuleProps=ComponentProps<typeof ModuleForm>;
const context=(window as unknown as {__productionOpsContext:Omit<ModuleProps,'onSaved'|'records'|'canRecord'>}).__productionOpsContext;
window.addEventListener('bpa:confirm-form-context',event=>{const detail=(event as CustomEvent<{handled:boolean;complete:(accepted:boolean)=>void}>).detail;detail.handled=true;detail.complete(true);});
const DatePicker=({label,...props}:ComponentProps<'input'>&{label:string})=><label>{label}<input {...props}/></label>;
function Harness(){
 const [kind,setKind]=useState('module'),[records,setRecords]=useState<ModuleProps['records']>([]);
 const refresh=async()=>{if(kind==='module'){const r=await fetch('/api/module-records');setRecords((await r.json()).records||[]);}};
 return <main dir="rtl" className="content"><nav><button onClick={()=>setKind('module')}>ماژول آزمایش</button><button onClick={()=>setKind('daily')}>روزانه آزمایش</button></nav>{kind==='module'?<ModuleForm {...context} records={records} canRecord onSaved={refresh}/>:<IndependentProductionStatistics products={context.products} userId={context.currentUser.id} onSaved={refresh} DatePicker={DatePicker} today="1405/08/04"/>}</main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
