// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- public-code lifecycle fixture; no API/data requests.
import {createRoot} from 'react-dom/client';
import {Suspense,useEffect,useState} from 'react';
import {createPublicCodeComponent} from '../../app/lib/public-code-component';
const probe=window.publicCodeProbe={loads:0,mounts:0,unmounts:0,fallbacks:0};
let deliver;const pending=new Promise(resolve=>{deliver=resolve;});
function Actual(){const [value,setValue]=useState(0);useEffect(()=>{probe.mounts++;return()=>{probe.unmounts++;};},[]);return <button onClick={()=>setValue(value=>value+1)}>Counter {value}</button>;}
const Resource=createPublicCodeComponent(()=>{probe.loads++;return pending;});
probe.preload=Resource.preload();probe.resolve=()=>deliver({default:Actual});
new MutationObserver(()=>{if(document.querySelector('#public-code-loading'))probe.fallbacks++;}).observe(document.getElementById('root'),{childList:true,subtree:true});
function Root(){
 const [visible,setVisible]=useState(!new URLSearchParams(location.search).has('primed')),[tick,setTick]=useState(0);
 useEffect(()=>{const timer=setInterval(()=>setTick(value=>value+1),250);return()=>clearInterval(timer);},[]);
 return <><output id="clock">{tick}</output><button onClick={()=>setVisible(true)}>Show component</button>{visible&&<Suspense fallback={<p id="public-code-loading">Loading public code</p>}><Resource/></Suspense>}</>;
}
createRoot(document.getElementById('root')).render(<Root/>);
