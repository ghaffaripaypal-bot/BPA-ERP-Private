import {getD1} from '../../../db';
import {requireSessionUser,canViewProductionData} from '../../../db/auth';
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {roleAllowsView} from '../../lib/role-policy.mjs';
import {parsePlanScope,readPlanKpis} from '../../lib/report-plan-scope.mjs';
import {managerSourceQuantity} from '../../lib/manager-overview-data.mjs';

/** Source rows for one selected plan, under the exact existing monthly KPI gate. */
export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 try{
  const user=await requireSessionUser(request);
  if(!canReadMonthlyPlan(user)||!roleAllowsView(user.roleTitle,'plan')||!canViewProductionData(user))return Response.json({error:'دسترسی برنامه ماهانه فعال نیست.'},{status:403,headers});
  const params=new URL(request.url).searchParams,ids=params.getAll('plan_id');
  if(ids.length!==1||!ids[0]||ids[0]!==ids[0].trim()||ids[0].length>120||[...ids[0]].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))return Response.json({error:'شناسه برنامه معتبر نیست.'},{status:400,headers});
  params.delete('plan_id');
  let scope;try{scope=parsePlanScope(params);}catch(error){return Response.json({error:error instanceof Error?error.message:'دامنه گزارش معتبر نیست.'},{status:400,headers});}
  const d1=getD1(),before=await d1.prepare('SELECT revision FROM operation_revision WHERE id=1').first<{revision:number}>();
  if(!Number.isSafeInteger(before?.revision))throw Error('SOURCE_REVISION_UNAVAILABLE');
  const report=await readPlanKpis(d1,scope),plan=report.plans.find(p=>p.id===ids[0]);
  if(!plan)return Response.json({error:'برنامه در دامنه انتخاب‌شده موجود نیست.'},{status:404,headers});
  const source=await d1.prepare(`SELECT id,work_date AS workDate,accepted_count AS accepted,repaired_count AS repaired,scrap_count AS scrap
   FROM workflow_records WHERE plan_id=? AND form_type='production' AND result<>'cancelled' ORDER BY work_date,id`).bind(plan.id).all<{id:string;workDate:string;accepted:unknown;repaired:unknown;scrap:unknown}>();
  const expected=new Set(plan.declaration_ids);
  if(source.results.length!==expected.size||source.results.some(r=>!expected.has(r.id)))return Response.json({error:'منبع تولید هنگام خواندن تغییر کرد؛ گزارش را تازه کنید.'},{status:409,headers});
  const records=source.results.map(r=>{
   const accepted=managerSourceQuantity(r.accepted),repaired=managerSourceQuantity(r.repaired),scrap=managerSourceQuantity(r.scrap),total=accepted===null||repaired===null?null:accepted+repaired;
   return {id:r.id,workDate:r.workDate,accepted,repaired,produced:total!==null&&Number.isSafeInteger(total)?total:null,scrap};
  });
  const produced=records.some(r=>r.produced===null)?null:records.reduce((n,r)=>n+(r.produced??0),0);
  const after=await d1.prepare('SELECT revision FROM operation_revision WHERE id=1').first<{revision:number}>();
  if(before?.revision!==after?.revision||produced!==plan.produced)return Response.json({error:'مقدار منبع تولید تغییر کرد؛ گزارش را تازه کنید.'},{status:409,headers});
  const issues=report.issues.filter(i=>i.plan_id===plan.id);
  const rowSnapshot={id:plan.id,productId:plan.product_id,period:plan.period,target:plan.target,produced:plan.produced,producedInPeriod:plan.produced_in_period,declarationIds:plan.declaration_ids};
  return Response.json({scope,planId:plan.id,rowSnapshot,records,complete:issues.length===0,issues},{headers});
 }catch(error){
  if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403,headers});
  const auth=error instanceof Error&&error.message==='AUTH_REQUIRED';
  return Response.json({error:auth?'ابتدا وارد سامانه شوید.':'خواندن منبع تولید انجام نشد؛ دوباره تلاش کنید.'},{status:auth?401:500,headers});
 }
}
