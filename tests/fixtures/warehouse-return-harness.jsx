import {useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {WarehouseView} from '../../app/components/workspaces/WarehouseView';
import {TransfersView} from '../../app/components/workspaces/TransfersView';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/form-review.css';

if(location.hostname!=='127.0.0.1')throw Error('Local test only');
const params=new URLSearchParams(location.search);
const out=params.has('out'),id=params.get('actor');
const roleTitle='انباردار',user={id,displayName:'آزمون',roleTitle,isActive:1,
 permissions:['warehouse','warehouse:out','transfer'].map(viewId=>({viewId,roleTitle,canView:1,canRecord:1,canApprove:1}))};
function App(){
 const [stock,setStock]=useState(null),[documents,setDocuments]=useState(null);
 async function reload(){
  const data=await (await fetch('/api/warehouses?section=out')).json();
  setStock(data);
  if(!out)setDocuments(await (await fetch('/api/warehouse-transfers?pageSize=100')).json());
 }
 useEffect(()=>{void reload();},[]);
 if(!stock||(!documents&&!out))return null;
 return <main className="content" dir="rtl" style={{padding:12}}>{out?
  <WarehouseView {...stock} currentUser={user} users={[user]} workflowRecords={[]} initialMovementType="out" activeSection="out"
    onSectionChange={()=>{}} onChanged={data=>setStock(prev=>({...prev,...data}))}/>:
  <TransfersView currentUser={user} warehouses={stock.warehouses} items={stock.items} {...documents} releases={[]} onChanged={reload}/>}</main>;
}
createRoot(document.getElementById('root')).render(<App/>);
