// @ts-nocheck -- local synthetic data; real production component.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BomView} from '../../app/components/workspaces/BomView';
import '../../app/globals.css';
import '../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local fixture only');
function Fixture(){const [data,setData]=useState(window.__bomUnitData);return <main className="content" style={{padding:16}}><BomView {...data} loading={false} loadError="" onRetry={()=>{}} onChanged={async()=>setData(await (await fetch('/api/catalog')).json())}/></main>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);
