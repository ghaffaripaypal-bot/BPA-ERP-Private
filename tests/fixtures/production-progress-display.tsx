// Synthetic localhost fixture, no operational data or external requests.
import {useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
import {ProductionKpiScopePanel} from '../../app/components/ProductionKpiScopePanel';
import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
declare global {interface Window {
 __progressCalls:number;__changedProduction:number;__holdNextProgress?:boolean;__releaseProgress?:()=>void;
 __failProgress?:boolean;__nextTarget?:number;__sameProgress?:()=>void;__changeProgress?:()=>void;
}}
const plan=(id:string,target:number|null,produced:number)=>({id,plan_code:id,product_name:id,product_id:'P',period:'1405/08',overdue:false,target,produced,produced_in_period:produced,scrap:0,today_produced:0,declaration_ids:[]});
window.__progressCalls=0;window.__changedProduction=0;
window.fetch=async(input,init)=>{const url=new URL(String(input),location.origin);if(url.pathname!=='/api/production-kpis'||init?.method&&init.method!=='GET')throw Error('Unexpected request');window.__progressCalls++;
 if(window.__holdNextProgress){window.__holdNextProgress=false;await new Promise<void>(resolve=>{window.__releaseProgress=()=>resolve();});}
 if(window.__failProgress)return Response.json({error:'خطای آزمایشی'},{status:503});
 const scope={period:'1405/08',include_overdue:url.searchParams.get('include_overdue')==='true',product_id:url.searchParams.get('product_id')||''};
 return Response.json({scope,as_of_date:'1405/08/12',complete:false,cohort_complete:true,totals_basis:'same scope',plan_count:5,target:null,produced:700+window.__changedProduction,produced_in_period:700+window.__changedProduction,overdue:{plan_count:0},plans:[plan('SMALL',window.__nextTarget||100,50+window.__changedProduction),plan('LARGE',1000,500),plan('OVER',100,140),plan('UNKNOWN',null,10),plan('ZERO',0,0)],product_options:[{id:'P',name:'محصول'}],issues:[{plan_id:'UNKNOWN',reason:'invalid_target_quantity'}],definitions:{target:'هدف برنامه',produced:'خروج ثبت‌شده',produced_in_period:'تولید ماه'}});
};
function App(){const[records,setRecords]=useState([{id:'W',acceptedCount:50}]);
 useEffect(()=>{const same=()=>setRecords(old=>old.map(r=>({...r}))),change=()=>{window.__changedProduction=25;setRecords([{id:'W',acceptedCount:75}]);};
  window.__sameProgress=same;window.__changeProgress=change;
  return()=>{if(window.__sameProgress===same)delete window.__sameProgress;if(window.__changeProgress===change)delete window.__changeProgress;};
 },[]);
 const currentUser={id:'usr-milad-zamani',roleTitle:'مدیر کارخانه',accessResolved:true,permissions:[{viewId:'plan',canView:1,canRecord:1,canEdit:1,canApprove:1},{viewId:'plan:monthly',canView:1,canRecord:1,canEdit:1,canApprove:1}]};
 return <main style={{padding:16}}><ProductionKpiScopePanel currentUser={currentUser} revision={records}/></main>}
const root=document.getElementById('root');if(!root)throw Error('Fixture root missing');createRoot(root).render(<App/>);
