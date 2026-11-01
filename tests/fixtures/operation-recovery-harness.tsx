import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OperationRecovery} from '../../app/components/OperationRecovery';
import {createOperationClient} from '../../app/lib/operation-request.mjs';
import '../../app/globals.css';

// Local-only network simulation. The production component and client are real;
// database ordering and ownership are covered separately by API tests.
const endpoint='/api/module-records',modelKey='bpa-recovery-fixture-model';
const client=createOperationClient();
const resolvePending=client.resolvePending;
const fakeServer:typeof fetch=async(input,init={}) => {
  const url=String(input);
  const identity=init.method==='POST'?JSON.parse(String(init.body)):Object.fromEntries(new URL(url,location.origin).searchParams);
  const model=JSON.parse(sessionStorage.getItem(modelKey)||'{}');
  const key=identity.requestKey;
  if(init.method==='POST' && !model[key]){model[key]={status:'cancelled',documentId:''};sessionStorage.setItem(modelKey,JSON.stringify(model));}
  return Response.json({operation:{...identity,...(model[key]||{status:'unknown',documentId:''})}});
};
client.resolvePending=(url,userId,cancel=false)=>resolvePending(url,userId,cancel,fakeServer);
function Harness(){
 const [user,setUser]=useState('LOCAL-A'),[notes,setNotes]=useState(''),[notice,setNotice]=useState(''),[resolved,setResolved]=useState(0);
 const simulate=async(committed:boolean)=>{
  setNotice('');
  try{await client(endpoint,{method:'POST',body:JSON.stringify({notes,quantity:10})},user,async(url,init={})=>{
   if(committed){const key=new Headers(init.headers).get('Idempotency-Key');const model=JSON.parse(sessionStorage.getItem(modelKey)||'{}');model[key!]={status:'committed',documentId:'LOCAL-DOCUMENT-001'};sessionStorage.setItem(modelKey,JSON.stringify(model));}
   throw Error('پاسخ شبکه برای آزمون قطع شد');
  });}catch(error){setNotice((error as Error).message);}
 };
 return <main style={{maxWidth:1000,margin:'24px auto',padding:16}}>
  <h1>آزمون محلی بازیابی ثبت</h1><p>این صفحه سند واقعی ایجاد نمی‌کند.</p>
  <label>کاربر آزمایشی<select aria-label="کاربر آزمایشی" value={user} onChange={e=>setUser(e.target.value)}><option>LOCAL-A</option><option>LOCAL-B</option></select></label>
  <label>شرح ثبت تازه<input aria-label="شرح ثبت تازه" value={notes} onInput={e=>setNotes(e.currentTarget.value)} /></label>
  <div className="operation-recovery-actions"><button onClick={()=>void simulate(true)}>قطع پاسخ پس از ثبت</button><button onClick={()=>void simulate(false)}>قطع ارتباط پیش از ثبت</button></div>
  <p role="status">{notice}</p>
  <OperationRecovery endpoint={endpoint} userId={user} client={client} onResolved={()=>setResolved(n=>n+1)} />
  <p>تعداد نتیجه قطعی در این صفحه: {resolved}</p>
 </main>;
}
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const mobile=new URLSearchParams(location.search).has('mobile');
createRoot(document.getElementById('root')!).render(mobile?<main><h1>نمای ۳۹۰ پیکسلی</h1><iframe title="آزمون موبایل بازیابی" src="/tests/fixtures/operation-recovery.html?embedded=1" style={{width:390,height:900,border:'1px solid #aaa'}} /></main>:<Harness/>);
