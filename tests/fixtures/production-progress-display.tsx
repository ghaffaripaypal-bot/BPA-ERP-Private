// @ts-nocheck — synthetic localhost fixture, no operational data or external requests.
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {ProductionKpiScopePanel} from '../../app/components/ProductionKpiScopePanel';
import '../../app/globals.css';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('Local only');
const plan=(id,target,produced)=>({id,plan_code:id,product_name:id,product_id:'P',period:'1405/08',overdue:false,target,produced,produced_in_period:produced,scrap:0,today_produced:0,declaration_ids:[]});
window.__progressCalls=0;window.__changedProduction=0;
window.fetch=async(input,init)=>{const url=new URL(String(input),location.origin);if(url.pathname!=='/api/production-kpis'||init?.method&&init.method!=='GET')throw Error('Unexpected request');window.__progressCalls++;
 if(window.__holdNextProgress){window.__holdNextProgress=false;await new Promise(resolve=>{window.__releaseProgress=resolve;});}
 if(window.__failProgress)return Response.json({error:'خطای آزمایشی'},{status:503});
 const scope={period:'1405/08',include_overdue:url.searchParams.get('include_overdue')==='true',product_id:url.searchParams.get('product_id')||''};
 return Response.json({scope,as_of_date:'1405/08/12',complete:false,cohort_complete:true,totals_basis:'same scope',plan_count:5,target:null,produced:700+window.__changedProduction,produced_in_period:700+window.__changedProduction,overdue:{plan_count:0},plans:[plan('SMALL',window.__nextTarget||100,50+window.__changedProduction),plan('LARGE',1000,500),plan('OVER',100,140),plan('UNKNOWN',null,10),plan('ZERO',0,0)],product_options:[{id:'P',name:'محصول'}],issues:[{plan_id:'UNKNOWN',reason:'invalid_target_quantity'}],definitions:{target:'هدف برنامه',produced:'خروج ثبت‌شده',produced_in_period:'تولید ماه'}});
};
function App(){const[records,setRecords]=useState([{id:'W',acceptedCount:50}]);window.__sameProgress=()=>setRecords(old=>old.map(r=>({...r})));window.__changeProgress=()=>{window.__changedProduction=25;setRecords([{id:'W',acceptedCount:75}]);};return <main style={{padding:16}}><ProductionKpiScopePanel currentUser={{id:'usr-milad-zamani',roleTitle:'مدیر کارخانه'}} revision={records}/></main>}
createRoot(document.getElementById('root')).render(<App/>);
