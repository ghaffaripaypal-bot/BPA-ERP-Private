import {getRuntimeD1,runtimeSchemaErrorMessage,RUNTIME_SCHEMA_MISSING} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission,isProductionManager} from '../../../db/auth';
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {todayInTehran} from '../../lib/factory-integrity.mjs';
import {readProductionPlanShortages} from '../../lib/production-plan-shortages.mjs';

// Read-only: no schema ensure, reservation, audit, session activity or mutation.
export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  if(!canReadMonthlyPlan(user))return Response.json({error:'دسترسی برنامهٔ ماهانه فعال نیست.'},{status:403});
  await requireRolePermission(user,'plan','view');
  await requireRolePermission(user,'material-needs','view');
  const db=getRuntimeD1(),today=todayInTehran();
  // Match the existing MRP warehouse policy; a partial view can never establish
  // the owner's requested ALL-warehouse coverage. No private stock is fetched.
  const manager=isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها');
  const missing=manager?null:await db.prepare(`SELECT 1 FROM warehouses w WHERE w.is_active=1 AND NOT (w.keeper_user_id=? OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1)) LIMIT 1`).bind(user.id,user.id).first();
  if(missing){
   const plans=await db.prepare("SELECT id FROM production_plans WHERE status='active' ORDER BY created_at,id").all<{id:string}>();
   return Response.json({today,scopeComplete:false,plans:plans.results.map(p=>({planId:p.id,complete:false,lines:[],sources:[],issues:[{reason:'دسترسی لازم برای محاسبهٔ کل موجودی همهٔ انبارهای فعال کامل نیست؛ کسری نامشخص است.'}]}))},{headers:{'Cache-Control':'private, no-store'}});
  }
  return Response.json({...await readProductionPlanShortages(db),today,scopeComplete:true},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
  const message=error instanceof Error?error.message:'';
  if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
  if(/^(?:ROLE_)?PERMISSION_DENIED$/.test(message))return Response.json({error:'مجوز مشاهدهٔ برنامه و کسری مواد فعال نیست.'},{status:403});
  const detail=runtimeSchemaErrorMessage(error,'محاسبهٔ کسری قطعات برنامه دریافت نشد.');
  return Response.json({error:detail},{status:detail.includes(RUNTIME_SCHEMA_MISSING)?503:500});
 }
}
