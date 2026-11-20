// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- actual editor, isolated copy API supplied by browser test.
import{useEffect,useState}from'react';import{createRoot}from'react-dom/client';import {BomView} from '../../app/components/workspaces/BomView';import'../../app/globals.css';import'../../app/release-theme.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const user={id:'usr-milad-zamani',displayName:'مدیر',roleTitle:'مدیر تولید',permissions:[{viewId:'bom',canView:1,canRecord:1,canEdit:1,canApprove:1}]};
function Editor(){const[data,setData]=useState(null);const reload=async()=>{const r=await fetch('/api/catalog'),d=await r.json(),products=d.products.filter(p=>['HPB-L','PA-BF-18','PA-BF-23'].includes(p.code));setData({...d,products});};useEffect(()=>{void reload()},[]);return data?<main className="content" style={{padding:16}}><BomView currentUser={user} products={data.products} revisions={data.revisions} lines={data.lines} catalogItems={[]} loading={false} loadError="" onRetry={reload} onChanged={reload}/></main>:<p>در حال دریافت ویرایشگر…</p>;}
createRoot(document.getElementById('root')!).render(<Editor/>);
