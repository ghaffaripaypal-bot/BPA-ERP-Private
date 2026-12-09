import {getRuntimeD1,runtimeSchemaErrorMessage,RUNTIME_SCHEMA_MISSING} from '../../db/runtime-schema';
import {requireSessionUser,requireRolePermission,isProductionPlanner} from '../../db/auth';
import {canReadMonthlyPlan} from '../lib/monthly-plan-policy.mjs';
import {todayInTehran} from '../lib/factory-integrity.mjs';
import {captureProductionPlanShortageState,readProductionOrderShortagePreview,readProductionPlanShortages,readSelectedProductionPlanShortages} from '../lib/production-plan-shortages.mjs';

export type MonthlyShortageSelection = { planCode: string; month?: never } | { month: string; planCode?: never };
type MonthlyShortagePlan = {
  planCode: string | null;
  batchCode: string | null;
  month: string;
  productName: string;
  targetCount: number | null;
  complete: boolean;
  documentedOnly: boolean;
  shortageItems: number;
  uncertainItems: number;
  reasons: { code: string; label: string }[];
};

export type MonthlyShortageSummary = {
  totalPlans: number;
  incompletePlans: number;
  truncated: boolean;
  plans: MonthlyShortagePlan[];
};

// Both callers use the original endpoint authorization and data revision checks.
export async function productionPlanShortageResponse(request:Request,selection?:MonthlyShortageSelection){
 try{
  const user=await requireSessionUser(request);
  if(!canReadMonthlyPlan(user))return Response.json({error:'دسترسی برنامهٔ ماهانه فعال نیست.'},{status:403});
  await requireRolePermission(user,'plan','view');
  await requireRolePermission(user,'material-needs','view');
  const db=getRuntimeD1(),today=todayInTehran();
  const query=new URL(request.url).searchParams;
  const previewKeys=['previewPlanId','previewBomRevisionId','previewTargetCount'];
  const preview=!selection&&previewKeys.some(key=>query.has(key));
  const [planId,bomRevisionId,quantity]=previewKeys.map(key=>query.get(key)||'');
  if(preview){
   if(!isProductionPlanner(user))return Response.json({error:'پیش‌نمایش ابلاغ برای نقش شما فعال نیست.'},{status:403});
   await requireRolePermission(user,'work-orders','record');
   if(previewKeys.some(key=>query.getAll(key).length!==1)||!planId||!bomRevisionId||planId.length>120||bomRevisionId.length>120||!/^[1-9][0-9]{0,15}$/.test(quantity)){
    return Response.json({error:'برنامه، نسخهٔ BOM و تعداد معتبر برای پیش‌نمایش لازم است.'},{status:400});
   }
  }
  // Material-needs permission permits factory aggregate, not individual stock,
  // warehouse or lot records. The projection only returns documented totals.
  const verifyPlanIdentity=Boolean(selection);
  const before=await captureProductionPlanShortageState(db,verifyPlanIdentity);
  if(!Number.isInteger(before?.revision)||!Number.isInteger(before?.operationRevision))
   return Response.json({error:'مبنای موجودی قابل تأیید نیست؛ دوباره تلاش کنید.'},{status:409});
  const data=preview
   ? {scenario:await readProductionOrderShortagePreview(db,{planId,bomRevisionId,targetCount:Number(quantity)})}
   : selection ? {summary:await readSelectedProductionPlanShortages(db,selection)} : await readProductionPlanShortages(db);
  // Re-resolve the session and role grants after the long calculation, including
  // the additional issuance grant for preview. Warehouse ACLs confer no new
  // movement authority and are not a condition for aggregate visibility.
  const current=await requireSessionUser(request);
  if(current.id!==user.id||current.roleTitle!==user.roleTitle||!canReadMonthlyPlan(current))return Response.json({error:'دسترسی برنامه تغییر کرده است.'},{status:403});
  await requireRolePermission(current,'plan','view');await requireRolePermission(current,'material-needs','view');
  if(preview){if(!isProductionPlanner(current))return Response.json({error:'پیش‌نمایش ابلاغ برای نقش شما فعال نیست.'},{status:403});await requireRolePermission(current,'work-orders','record');}
  if(JSON.stringify(await captureProductionPlanShortageState(db,verifyPlanIdentity))!==JSON.stringify(before))return Response.json({error:'مبنای محاسبه هم‌زمان تغییر کرد؛ دوباره تلاش کنید.'},{status:409});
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
