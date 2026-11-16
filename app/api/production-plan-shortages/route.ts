import {getRuntimeD1,runtimeSchemaErrorMessage,RUNTIME_SCHEMA_MISSING} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission,isProductionManager,isProductionPlanner} from '../../../db/auth';
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {todayInTehran} from '../../lib/factory-integrity.mjs';
import {readProductionOrderShortagePreview,readProductionPlanShortages} from '../../lib/production-plan-shortages.mjs';
import {warehouseStockViewScope} from '../../lib/warehouse-settings.mjs';
import {isFactoryManager} from '../../lib/system-access.mjs';

// Read-only: no schema ensure, reservation, audit, session activity or mutation.
export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  if(!canReadMonthlyPlan(user))return Response.json({error:'دسترسی برنامهٔ ماهانه فعال نیست.'},{status:403});
  await requireRolePermission(user,'plan','view');
  await requireRolePermission(user,'material-needs','view');
  const db=getRuntimeD1(),today=todayInTehran();
  const query=new URL(request.url).searchParams;
  const previewKeys=['previewPlanId','previewBomRevisionId','previewTargetCount'];
  const preview=previewKeys.some(key=>query.has(key));
  const [planId,bomRevisionId,quantity]=previewKeys.map(key=>query.get(key)||'');
  if(preview){
   if(!isProductionPlanner(user))return Response.json({error:'پیش‌نمایش ابلاغ برای نقش شما فعال نیست.'},{status:403});
   await requireRolePermission(user,'work-orders','record');
   if(previewKeys.some(key=>query.getAll(key).length!==1)||!planId||!bomRevisionId||planId.length>120||bomRevisionId.length>120||!/^[1-9][0-9]{0,15}$/.test(quantity)){
    return Response.json({error:'برنامه، نسخهٔ BOM و تعداد معتبر برای پیش‌نمایش لازم است.'},{status:400});
   }
  }
  // Match the existing MRP warehouse policy; a partial view can never establish
  // the owner's requested ALL-warehouse coverage. No private stock is fetched.
  const manager=isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها');
  const stockScope=warehouseStockViewScope(user,isFactoryManager(user));
  const missing=async()=>manager?null:db.prepare(`SELECT 1 FROM warehouses w WHERE w.is_active=1 AND NOT ${stockScope.sql} LIMIT 1`).bind(...stockScope.args).first();
  if(await missing()){
   if(preview)return Response.json({error:'دسترسی لازم برای محاسبهٔ موجودی همهٔ انبارهای فعال کامل نیست.'},{status:403});
   const plans=await db.prepare("SELECT id FROM production_plans WHERE status='active' ORDER BY created_at,id").all<{id:string}>();
   return Response.json({today,scopeComplete:false,plans:plans.results.map(p=>({planId:p.id,complete:false,lines:[],sources:[],issues:[{reason:'دسترسی لازم برای محاسبهٔ کل موجودی همهٔ انبارهای فعال کامل نیست؛ کسری نامشخص است.'}]}))},{headers:{'Cache-Control':'private, no-store'}});
  }
  const data=preview
   ? {scenario:await readProductionOrderShortagePreview(db,{planId,bomRevisionId,targetCount:Number(quantity)})}
   : await readProductionPlanShortages(db);
  if(await missing())return Response.json({error:'دامنهٔ مشاهدهٔ انبارها تغییر کرد؛ دوباره تلاش کنید.'},{status:409});
  return Response.json({...data,today,scopeComplete:true},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
  const message=error instanceof Error?error.message:'';
  const status=(error as {status?:number})?.status;
  if(status===400||status===409)return Response.json({error:message},{status});
  if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
  if(/^(?:ROLE_)?PERMISSION_DENIED$/.test(message))return Response.json({error:'مجوز مشاهدهٔ برنامه و کسری مواد فعال نیست.'},{status:403});
  const detail=runtimeSchemaErrorMessage(error,'محاسبهٔ کسری قطعات برنامه دریافت نشد.');
  return Response.json({error:detail},{status:detail.includes(RUNTIME_SCHEMA_MISSING)?503:500});
 }
}
