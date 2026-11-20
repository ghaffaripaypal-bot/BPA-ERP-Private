// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- synthetic localhost-only harness (window test hooks, partial users); typing it is tracked as follow-up
// @ts-nocheck -- synthetic localhost fixture; no live records or network writes.
import {createRoot} from 'react-dom/client';
import {useState,useEffect} from 'react';
import {SystemAlertsView} from '../../app/page';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
window.fetch=async()=>{throw Error('This fixture does not allow network calls');};
const params=new URLSearchParams(location.search),epoch=Date.parse('2026-10-26T20:30:00Z');
const source={items:[{id:'NEG',itemName:'منفی',currentQty:-1,minQty:3},{id:'LOW',itemName:'کسری',currentQty:1,minQty:2},{id:'U1',itemName:'بدون حد یک',currentQty:5,minQty:0},{id:'U2',itemName:'بدون حد دو',currentQty:5,minQty:0}],products:[{id:'P',name:'تعریف ناقص',isActive:1}],revisions:[],lines:[],purchases:[{id:'PR',status:'partially_received',subject:'خرید باقیمانده'}],releases:[],orders:[{id:'WO',status:'released',orderCode:'WO-1'}]};
if(params.has('large'))for(let i=0;i<5000;i++){source.products.push({id:'LP'+i,name:'تعریف '+i,isActive:1});source.revisions.push({id:'LR'+i,productId:'LP'+i,status:'active'});source.lines.push({id:'LL'+i,bomRevisionId:'LR'+i,catalogItemId:'LC'+i});}
let now=epoch;
const clock={read:()=>({epochMs:now,status:'fresh',source:'http-date',sampledAtUtc:new Date(epoch).toISOString(),sampleAgeMs:0,uncertaintyMs:500,reason:null})};
window.alertsFixture={failNext:false,refreshes:0,navigations:[],metrics:{start:performance.now()}};
new MutationObserver(()=>{const m=window.alertsFixture.metrics;if(!m.skeletonMs&&document.querySelector('.alert-skeleton'))m.skeletonMs=performance.now()-m.start;if(!m.contentMs&&document.querySelector('[data-all-count]'))m.contentMs=performance.now()-m.start;}).observe(document.getElementById('root'),{childList:true,subtree:true});
function Harness(){
 const [data,setData]=useState(source),[loading,setLoading]=useState(true),[error,setError]=useState('');
 useEffect(()=>{const timer=setTimeout(()=>setLoading(false),180);return()=>clearTimeout(timer);},[]);
 const refresh=()=>{window.alertsFixture.refreshes++;setLoading(true);setError('');setData({...source,items:[]});setTimeout(()=>{if(window.alertsFixture.failNext){window.alertsFixture.failNext=false;setError('خطای منبع آزمایشی');}else{now+=60000;setData({...source,orders:[...source.orders,{id:'WO2',status:'released',orderCode:'WO-2'}]});}setLoading(false);},180);};
 window.alertsFixture.change=()=>{now+=60000;setData({...source,orders:[...source.orders,{id:'WO3',status:'released',orderCode:'WO-3'},{id:'WO4',status:'released',orderCode:'WO-4'}]});};
 return <main className="content" style={{maxWidth:1150,margin:'auto',padding:16}}><SystemAlertsView {...data} loading={loading} loadError={error} onRetry={refresh} displayClock={clock} onNavigate={view=>window.alertsFixture.navigations.push(view)}/></main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
