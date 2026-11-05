import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ModuleForm} from '../../app/components/workspaces/ModuleForm';
import {userCan} from '../../app/components/workspaces/WorkspaceShared';
import type {CatalogProduct,BomRevision,BomLine,ModuleRecord,FactoryUser} from '../../app/components/workspaces/WorkspaceTypes';
import '../../app/globals.css';
import '../../app/release-theme.css';
const actor=(window as unknown as {__moduleBootstrapActor:FactoryUser}).__moduleBootstrapActor;
window.addEventListener('bpa:confirm-form-context',event=>{const detail=(event as CustomEvent<{handled:boolean;complete:(accepted:boolean)=>void}>).detail;detail.handled=true;detail.complete(true);});
function Harness(){
 const [catalog,setCatalog]=useState<{products:CatalogProduct[];revisions:BomRevision[];lines:BomLine[]}|null>(null),[records,setRecords]=useState<ModuleRecord[]>([]),[error,setError]=useState('');
 useEffect(()=>{fetch('/api/catalog',{cache:'no-store'}).then(async response=>{const dto=await response.json();if(!response.ok)throw Error(dto.error||'دریافت کاتالوگ انجام نشد');setCatalog(dto);}).catch(e=>setError(e.message));},[]);
 const refresh=async()=>{const r=await fetch('/api/module-records');setRecords((await r.json()).records||[]);};
 if(error)return <p role="alert">{error}</p>;if(!catalog)return <p role="status">دریافت کاتالوگ</p>;
 return <main dir="rtl" className="content"><ModuleForm currentUser={actor} products={catalog.products} revisions={catalog.revisions} bomLines={catalog.lines} records={records} canRecord={userCan(actor,'module','record')} onSaved={refresh}/></main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
