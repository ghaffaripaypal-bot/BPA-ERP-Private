import {parsePlanScope} from '../../app/lib/report-plan-scope.mjs';

// Synthetic fixtures only. The host never connects to an operational service.
export let managerSuiteScenario=new URLSearchParams(window.location.search).get('fixtureScenario')||'normal';
export function setManagerSuiteScenario(value:string){managerSuiteScenario=value;}
export function managerSuiteResponse(url:URL,userId:string):Response|undefined{
 const scenario=managerSuiteScenario;
 if(!['/api/production-kpis','/api/material-needs','/api/manager-overview','/api/workbench'].includes(url.pathname))return;
 if(url.pathname==='/api/workbench'&&url.searchParams.get('part')!=='tasks')return;
 if(scenario==='loading')return;
 const response=(data:unknown,status=200)=>Response.json(data,{status});
 if(scenario==='error')return response({error:'خطای نمونهٔ دریافت؛ داده واقعی خوانده نمی‌شود.'},503);
 const period=url.searchParams.get('period')||'1405/08',productId=url.searchParams.get('product_id')||'';
 const allPlans=[
  {id:'SAMPLE-PLAN-A',plan_code:'SAMPLE-1405-001',product_name:'محصول نمونهٔ الف',product_id:'SAMPLE-PRODUCT-A',target:1200,produced:760,produced_in_period:640},
  {id:'SAMPLE-PLAN-B',plan_code:'SAMPLE-1405-002',product_name:'محصول نمونهٔ ب',product_id:'SAMPLE-PRODUCT-B',target:800,produced:480,produced_in_period:480},
  {id:'SAMPLE-PLAN-C',plan_code:'SAMPLE-1405-003',product_name:'محصول نمونهٔ پ',product_id:'SAMPLE-PRODUCT-C',target:400,produced:160,produced_in_period:160},
 ].map(plan=>({...plan,period,product_lineage:{consistent:true},scrap:0,today_produced:0,declaration_ids:[plan.id+'-RECORD-PERIOD',...(plan.produced>plan.produced_in_period?[plan.id+'-RECORD-PRIOR']:[])]}));
 const plans=scenario==='empty'?[]:allPlans.filter(plan=>!productId||plan.product_id===productId);
 const sum=(key:'target'|'produced'|'produced_in_period')=>plans.reduce((total,plan)=>total+plan[key],0);
 if(url.pathname==='/api/production-kpis')return response({scope:parsePlanScope(new URLSearchParams({period,include_overdue:'false',product_id:productId})),plans,plan_count:plans.length,target:sum('target'),produced:sum('produced'),produced_in_period:sum('produced_in_period'),overdue:{plan_count:0},product_options:allPlans.map(p=>({id:p.product_id,name:p.product_name})),complete:true,cohort_complete:true,definitions:{produced:'خروج اعلامی سالم و ترمیمی مرتبط با برنامه؛ دادهٔ ساختگی'},as_of_date:'1405/08/28',issues:[]});
 if(url.pathname==='/api/material-needs')return response({actorId:userId,parentPlanVisible:true,supplyIssues:[],supplyOrders:scenario==='empty'?[]:allPlans.map((plan,index)=>({id:'SAMPLE-ORDER-'+index,orderCode:'SAMPLE-ORDER-00'+index,planId:plan.id,productName:plan.product_name,issues:[],lines:[{catalogItemId:'SAMPLE-ITEM-'+index,itemName:['قطعهٔ نمونهٔ مونتاژ','فیلم نمونهٔ بسته‌بندی','مادهٔ نمونهٔ تزریق'][index],itemCode:'SAMPLE-ITEM-00'+index,unit:['عدد','رول','kg'][index],required:[200,0.01001,10][index],allocated:[160,0.01,6][index],shortage:scenario==='partial'&&index===2?null:[40,0.00001,4][index],rawRequired:[200,0.01001,10][index],moduleOffset:0,stock:0,reserved:0,stockUncertain:scenario==='partial'&&index===2}]}))});
 if(url.pathname==='/api/manager-overview'){
  const plan=allPlans.find(p=>p.id===url.searchParams.get('plan_id'));if(!plan)return response({error:'برنامه نمونه پیدا نشد'},404);
  const [year,month]=period.split('/').map(Number);
  const priorPeriod=`${month===1?year-1:year}/${String(month===1?12:month-1).padStart(2,'0')}`;
  // The monthly figure and lifetime figure have different source cohorts. Keep
  // every declaration linked, including the prior-month contribution for A.
  const records=[{id:plan.declaration_ids[0],workDate:period+'/10',accepted:plan.produced_in_period,repaired:0,produced:plan.produced_in_period,scrap:0},
   ...(plan.declaration_ids.length>1?[{id:plan.declaration_ids[1],workDate:priorPeriod+'/10',accepted:plan.produced-plan.produced_in_period,repaired:0,produced:plan.produced-plan.produced_in_period,scrap:0}]:[])];
  return response({scope:parsePlanScope(new URLSearchParams({period,include_overdue:'false',product_id:productId})),planId:plan.id,rowSnapshot:{id:plan.id,productId:plan.product_id,period,target:plan.target,produced:plan.produced,producedInPeriod:plan.produced_in_period,declarationIds:plan.declaration_ids},records,complete:true,issues:[]});
 }
 const groups=scenario==='empty'?[]:[{id:'production-execute',title:'دستورهای اجرایی من',view:'work-orders',section:'',recordType:'order',total:1,tasks:[{id:'SAMPLE-ORDER-0',groupId:'production-execute',label:'بررسی دستور اجرایی نمونه',detail:'این کار و همهٔ عددها نمونه‌اند.',status:'released',createdAt:'2026-11-17T08:00:00Z',dueDate:'1405/08/20',targetView:'work-orders',section:'',targetRecordType:'order'}]},{id:'ncr-rework',title:'پیگیری اصلاح نمونه',view:'nonconformities',section:'',recordType:'ncr',total:1,tasks:[{id:'SAMPLE-NCR-0',groupId:'ncr-rework',label:'پیگیری اصلاح نمونه',detail:'مهلت این کار نمونه، رسمی و گذشته است.',status:'rework_assigned',createdAt:'2026-11-16T08:00:00Z',dueDate:'1405/08/27',targetView:'nonconformities',section:'',targetRecordType:'ncr'}]}];
 return response({userId,groups,totalTasks:groups.reduce((total,g)=>total+g.total,0),generatedAt:'2026-11-19T08:00:00Z',range:{mode:url.searchParams.get('period')||'today',today:'1405/08/28',start:'1405/08/01',end:'1405/08/28'},filter:'all',metrics:[],page:null});
}
