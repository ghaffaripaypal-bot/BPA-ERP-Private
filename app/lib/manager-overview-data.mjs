import {parsePlanScope} from './report-plan-scope.mjs';
import {validScopedKpiResponse,scopeRemaining,scopeAchievement} from './report-plan-scope-client.mjs';
import {summarizeSupply} from './production-supply-summary.mjs';
import {workbenchTaskTiming} from './workbench-navigation.mjs';

const malformed='اطلاعات منبع کامل یا معتبر نیست؛ دوباره تازه‌سازی کنید.';
const safeCount=value=>Number.isSafeInteger(value)&&value>=0;
const nonnegative=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const amount=value=>nonnegative(value)?value:null;
const sum=(rows,key)=>rows.some(row=>row[key]===null)?null:rows.reduce((n,row)=>n+row[key],0);
const statusMessage=(error,fallback)=>error instanceof Error?error.message:fallback;
const scopeFor=options=>parsePlanScope(new URLSearchParams({period:options.period,include_overdue:'false',product_id:options.productId||''}));
function sectionFailure(error,allowed){return {status:!allowed||error?.status===403?'denied':'error',message:!allowed?'دسترسی این بخش فعال نیست.':statusMessage(error,'دریافت اطلاعات انجام نشد؛ دوباره تلاش کنید.')};}
function validatePlans(report,scope){
 if(!validScopedKpiResponse(report,scope))throw Error(malformed);
 if(report.product_options.some(p=>!p||typeof p.id!=='string'||!p.id||typeof p.name!=='string')||Object.values(report.definitions).some(value=>typeof value!=='string'))throw Error(malformed);
 if(report.plans.some(p=>p.period!==scope.period||(scope.product_id&&p.product_id!==scope.product_id)||!Array.isArray(p.declaration_ids)||p.declaration_ids.some(id=>typeof id!=='string'||!id)||new Set(p.declaration_ids).size!==p.declaration_ids.length))throw Error(malformed);
 for(const key of ['target','produced'])if(sum(report.plans,key)!==report[key]&&!(report[key]===null&&!report.cohort_complete))throw Error(malformed);
}

/** Parse source lexemes without turning missing, fractional or rounded values into a count. */
export function managerSourceQuantity(value){
 if(typeof value==='number')return safeCount(value)?value:null;
 if(typeof value!=='string'||!/^\+?\d+(?:\.0+)?$/.test(value.trim()))return null;
 const n=BigInt(value.trim().replace(/^\+/,'').split('.')[0]);
 return n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null;
}

/** One projection is shared by home cards, report tables and drill-down rows. */
export function projectManagerOverview(sources,options){
 const scope=scopeFor(options),report=sources.production;
 const result={scope:{period:scope.period,productId:scope.product_id},userId:options.userId,generatedAt:new Date().toISOString(),
  production:{...sectionFailure(sources.productionError,options.capabilities.production),rows:[],products:[],stats:{planCount:null,target:null,produced:null,remaining:null,achievement:null},definitions:{},issues:[]},
  materials:{...sectionFailure(sources.materialsError,options.capabilities.materials),rows:[],stats:{shortageRows:null,unknownRows:null}},
  tasks:{...sectionFailure(sources.tasksError,options.capabilities.tasks),rows:[],stats:{open:null,overdue:null,noDeadline:null},today:''}};
 if(report&&options.capabilities.production){
  validatePlans(report,scope);
  const complete=report.issues.length===0&&report.cohort_complete;
  result.production={status:complete?'ready':'partial',message:complete?'خروج اعلامی تولید؛ نه تأیید QC یا رسید محصول نهایی.':'اطلاعات منبع ناقص است؛ جمع‌ها فقط سوابق با عضویت مشخص را پوشش می‌دهند.',
   rows:report.plans.map(p=>({id:p.id,code:p.plan_code||p.id,productName:p.product_name,productId:p.product_id,period:p.period,target:p.target,produced:p.produced,producedInPeriod:p.produced_in_period,
    remaining:scopeRemaining(p.target,p.produced),achievement:scopeAchievement(p.target,p.produced),declarationIds:p.declaration_ids,issues:report.issues.filter(i=>i.plan_id===p.id)})),
   products:report.product_options,stats:{planCount:report.cohort_complete?report.plan_count:null,target:report.cohort_complete?report.target:null,produced:report.cohort_complete?report.produced:null,
    remaining:scopeRemaining(report.target,report.produced,report.cohort_complete),achievement:scopeAchievement(report.target,report.produced,report.cohort_complete)},unlinkedPeriodProduction:report.unlinked_period_production||null,definitions:report.definitions,issues:report.issues};
 }
 if(sources.materials&&options.capabilities.materials){
  const data=sources.materials;
  if(data.actorId!==options.userId||!Array.isArray(data.supplyOrders)||!Array.isArray(data.supplyIssues)||typeof data.parentPlanVisible!=='boolean')throw Error(malformed);
  // Material month/product membership comes from the exact KPI plan IDs. Names,
  // latest BOMs and order work dates cannot manufacture an alternate cohort.
  if(!report||!data.parentPlanVisible){
   result.materials={...result.materials,status:'partial',message:'دامنه برنامه ماهانه قابل تعیین نیست؛ کسری این دوره نامشخص است.'};
  }else{
   const ids=new Set(report.plans.map(p=>p.id));
   const orders=data.supplyOrders.filter(o=>ids.has(o.planId));
   if(orders.some(o=>typeof o.id!=='string'||!Array.isArray(o.lines)||o.lines.some(l=>!l||typeof l.catalogItemId!=='string'||typeof l.unit!=='string')))throw Error(malformed);
   const identified=line=>line.catalogItemId.trim()!==''&&line.unit.trim()!=='';
   const unresolved=orders.flatMap(order=>order.lines.flatMap((line,index)=>identified(line)?[]:[{id:JSON.stringify(['unresolved',order.id,index]),catalogItemId:line.catalogItemId,code:line.itemCode||'',name:line.itemName||'نام قلم ثبت نشده',unit:line.unit,
    required:null,allocated:null,shortage:null,unknown:true,orderIds:[order.id],orderCodes:[order.orderCode],products:[order.productName],reason:null,responsible:null,dueDate:null}]));
   const normalized=orders.map(order=>({...order,lines:order.lines.filter(identified).map(line=>{
    const unknown=line.stockUncertain||order.unresolvedPreproduction||!nonnegative(line.required)||!nonnegative(line.allocated)||!nonnegative(line.shortage);
    return {...line,stockUncertain:Boolean(unknown)};
   })}));
   const rows=[...summarizeSupply(normalized).map(row=>({id:JSON.stringify([row.catalogItemId,row.unit]),catalogItemId:row.catalogItemId,code:row.itemCode||'',name:row.itemName||'نام قلم ثبت نشده',unit:row.unit,
    required:amount(row.required),allocated:amount(row.allocated),shortage:amount(row.shortage),unknown:Boolean(row.stockUncertain)||amount(row.shortage)===null,
    orderIds:row.orderIds,orderCodes:row.plans,products:row.products,reason:null,responsible:null,dueDate:null})),...unresolved].filter(row=>row.unknown||row.shortage>0);
   const hasIssues=orders.some(o=>(o.issues||[]).length)||data.supplyIssues.some(i=>!i.orderId||orders.some(o=>o.id===i.orderId));
   const partial=!report.cohort_complete||rows.some(row=>row.unknown)||hasIssues;
   result.materials={status:partial?'partial':'ready',message:partial?'بخشی از مبنای موجودی، پیش‌تولید یا ارتباط برنامه نامشخص است؛ عدد کسری قطعی نیست.':'تعداد ردیف‌های قلم و واحد دارای کسری؛ کسری به‌تنهایی دلیل توقف تولید نیست.',rows,
    stats:{shortageRows:partial?null:rows.filter(r=>!r.unknown&&r.shortage>0).length,unknownRows:report.cohort_complete?rows.filter(r=>r.unknown).length:null}};
  }
 }
 if(sources.tasks&&options.capabilities.tasks){
  const data=sources.tasks;
  if(data.userId!==options.userId||!Array.isArray(data.groups)||!safeCount(data.totalTasks)||typeof data.generatedAt!=='string'||typeof data.range?.today!=='string')throw Error(malformed);
  const now=Date.parse(data.generatedAt);if(!Number.isFinite(now))throw Error(malformed);
  const rows=data.groups.flatMap(group=>{
   if(!safeCount(group.total)||!Array.isArray(group.tasks)||group.tasks.length!==group.total)throw Error(malformed);
   return group.tasks.map(task=>{
    if(typeof task.id!=='string'||!task.id||task.groupId!==group.id||task.targetView!==group.view)throw Error(malformed);
    const timing=workbenchTaskTiming(task,now);
    return {...task,deadlineAt:timing.deadlineAt,overdue:timing.deadlineAt!==null&&Date.parse(timing.deadlineAt)<now,responsible:null,reason:null};
   });
  });
  if(rows.length!==data.totalTasks||new Set(rows.map(t=>JSON.stringify([t.groupId,t.id]))).size!==rows.length)throw Error(malformed);
  result.tasks={status:'ready',message:'کارهای باز تخصیص‌یافته به همین حساب، در همه دوره‌ها؛ مستقل از فیلتر ماه و محصول. تاریخ برنامه مهلت اقدام نیست.',rows,
   stats:{open:rows.length,overdue:rows.filter(t=>t.overdue).length,noDeadline:rows.filter(t=>t.deadlineAt===null).length},today:data.range.today};
 }
 return result;
}

async function readJson(fetcher,path,signal){
 signal?.throwIfAborted();
 const response=await fetcher(path,{cache:'no-store',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000)});
 const data=await response.json();signal?.throwIfAborted();
 if(!response.ok){const error=new Error(data.error||'دریافت اطلاعات انجام نشد؛ دوباره تلاش کنید.');error.status=response.status;throw error;}
 return data;
}
async function readTasks(fetcher,userId,signal){
 const base='/api/workbench?period=month&part=tasks&filter=all';
 const data=await readJson(fetcher,base,signal);
 if(data.userId!==userId||!Array.isArray(data.groups)||!safeCount(data.totalTasks))throw Error(malformed);
 for(const group of data.groups){
  if(!safeCount(group.total)||!Array.isArray(group.tasks)||group.tasks.length>group.total)throw Error(malformed);
  let offset=group.tasks.length;
  while(offset<group.total){
   const next=await readJson(fetcher,base+'&'+new URLSearchParams({group:group.id,offset:String(offset)}),signal);
   if(next.userId!==userId||next.totalTasks!==data.totalTasks||next.range?.today!==data.range?.today||!Array.isArray(next.groups))throw Error('کارها هنگام بارگذاری تغییر کردند؛ دوباره تازه‌سازی کنید.');
   const page=next.groups.find(g=>g.id===group.id);
   if(!page||page.total!==group.total||!Array.isArray(page.tasks)||page.tasks.length===0||offset+page.tasks.length>group.total||next.page?.offset!==offset)throw Error(malformed);
   group.tasks.push(...page.tasks);offset=group.tasks.length;
   if(next.page.nextOffset!==(offset<group.total?offset:null))throw Error(malformed);
  }
 }
 return data;
}

/** Reads existing independently-authorized APIs; no bypass endpoint or business writes. */
export async function loadManagerOverview(fetcher,options){
 const scope=scopeFor(options),sources={};
 const operations=[];
 const attempt=(key,fn)=>operations.push((async()=>{try{sources[key]=await fn();}catch(error){options.signal?.throwIfAborted();sources[key+'Error']=error;}})());
 if(options.capabilities.production)attempt('production',()=>readJson(fetcher,'/api/production-kpis?'+new URLSearchParams({period:scope.period,include_overdue:'false',product_id:scope.product_id}),options.signal).then(data=>{validatePlans(data,scope);return data;}));
 // Production membership is a prerequisite. Read concurrently only when the
 // actor has both visible sections; each API still enforces its own access.
 if(options.capabilities.materials&&options.capabilities.production)attempt('materials',()=>readJson(fetcher,'/api/material-needs',options.signal));
 if(options.capabilities.tasks)attempt('tasks',()=>readTasks(fetcher,options.userId,options.signal));
 await Promise.all(operations);options.signal?.throwIfAborted();
 // A malformed individual source is an error for that section, never a complete
 // zero and never a reason to discard an independently available section.
 for(const key of ['production','materials','tasks'])if(sources[key]){
  try{projectManagerOverview({[key]:sources[key],...(key==='materials'?{production:sources.production}: {})},options);}
  catch(error){sources[key+'Error']=error;delete sources[key];}
 }
 return projectManagerOverview(sources,options);
}

export async function loadManagerProductionDetails(fetcher,{period,productId='',planId,signal}){
 const scope=scopeFor({period,productId});
 const data=await readJson(fetcher,'/api/manager-overview?'+new URLSearchParams({period:scope.period,include_overdue:'false',product_id:scope.product_id,plan_id:planId}),signal);
 if(data.planId!==planId||data.scope?.period!==scope.period||data.scope?.product_id!==scope.product_id||!Array.isArray(data.records)||typeof data.complete!=='boolean'||!Array.isArray(data.issues)||data.rowSnapshot?.id!==planId||data.rowSnapshot?.period!==scope.period||!Array.isArray(data.rowSnapshot?.declarationIds))throw Error(malformed);
 if(data.records.some(r=>typeof r.id!=='string'||!r.id||typeof r.workDate!=='string'||!['accepted','repaired','produced','scrap'].every(k=>r[k]===null||safeCount(r[k])))||new Set(data.records.map(r=>r.id)).size!==data.records.length)throw Error(malformed);
 const snapshot=data.rowSnapshot;
 if(!['target','produced','producedInPeriod'].every(k=>snapshot[k]===null||safeCount(snapshot[k]))||snapshot.declarationIds.length!==data.records.length||!data.records.every(r=>snapshot.declarationIds.includes(r.id))||sum(data.records,'produced')!==snapshot.produced)throw Error(malformed);
 return data;
}

/** A fresh source response must not be shown beside a previous card snapshot. */
export function matchesManagerProductionSnapshot(row,details){
 const snapshot=details?.rowSnapshot;
 if(!row||!snapshot||row.id!==details.planId||!['id','productId','period','target','produced','producedInPeriod'].every(key=>row[key]===snapshot[key]))return false;
 return Array.isArray(row.declarationIds)&&Array.isArray(snapshot.declarationIds)&&row.declarationIds.length===snapshot.declarationIds.length&&row.declarationIds.every(id=>snapshot.declarationIds.includes(id));
}

const ATTENTION_LIMIT=3;
const usableSection=status=>status&&status!=='error'&&status!=='denied';
function takeLimited(rows,kind,filter,reportMode){
 const limited=rows.slice(0,ATTENTION_LIMIT);
 const extra=rows.length-limited.length;
 return {limited,more:extra>0?{kind:'more',key:kind+'-more',count:extra,filter,reportMode}:null};
}

/** Concrete home "needs attention" rows: no zero-count summaries, never built from failed sections. */
export function managerAttentionItems(overview){
 const items=[];
 if(!overview)return items;
 if(usableSection(overview.production?.status)){
  const rows=(overview.production.rows||[]).filter(row=>row.remaining===null||row.remaining>0||row.achievement===null||row.achievement<100);
  const {limited,more}=takeLimited(rows,'production','remaining','production');
  for(const row of limited)items.push({kind:'production',key:'production:'+row.id,title:row.productName||'هویت محصول نامشخص',code:row.code||row.id,remaining:row.remaining,achievement:row.achievement,row});
  if(more)items.push(more);
 }
 if(usableSection(overview.materials?.status)){
  const shortages=(overview.materials.rows||[]).filter(row=>!row.unknown&&row.shortage!==null&&row.shortage>0);
  const unknowns=(overview.materials.rows||[]).filter(row=>row.unknown);
  const shortagePack=takeLimited(shortages,'shortage','shortage','obstacles');
  for(const row of shortagePack.limited)items.push({kind:'material',key:'material:'+row.id,title:row.name,code:row.code||row.catalogItemId||'',shortage:row.shortage,unit:row.unit,row});
  if(shortagePack.more)items.push(shortagePack.more);
  const unknownPack=takeLimited(unknowns,'unknown','unknown','obstacles');
  for(const row of unknownPack.limited)items.push({kind:'unknown',key:'unknown:'+row.id,title:row.name,code:row.code||row.catalogItemId||'',unit:row.unit,row});
  if(unknownPack.more)items.push(unknownPack.more);
 }
 if(usableSection(overview.tasks?.status)){
  const rows=(overview.tasks.rows||[]).filter(row=>row.overdue);
  const {limited,more}=takeLimited(rows,'overdue','overdue','obstacles');
  for(const row of limited)items.push({kind:'task',key:'task:'+row.groupId+':'+row.id,title:row.label,deadlineAt:row.deadlineAt||null,row});
  if(more)items.push(more);
 }
 return items;
}

/** Empty state is only for fully ready sections with no concrete follow-ups; errors and partial data stay unknown, not "all clear". */
export function managerAttentionIsEmpty(overview,items=managerAttentionItems(overview)){
 if(!overview||items.length)return false;
 const statuses=['production','materials','tasks'].map(key=>overview[key]?.status);
 if(statuses.some(status=>status==='error'||status==='denied'||status==='partial'))return false;
 return statuses.some(status=>status==='ready');
}
