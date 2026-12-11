import {getD1} from '../../../db';
import {requireSessionUser,canViewProductionData} from '../../../db/auth';
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {roleAllowsView} from '../../lib/role-policy.mjs';
import {parsePlanScope,readPlanKpis,readUnlinkedPeriodProduction,unavailablePeriodProduction} from '../../lib/report-plan-scope.mjs';

export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 try{
  const user=await requireSessionUser(request);
  if(!canReadMonthlyPlan(user)||!roleAllowsView(user.roleTitle,'plan')||!canViewProductionData(user))return Response.json({error:'دسترسی برنامه ماهانه فعال نیست.'},{status:403,headers});
  let scope;try{scope=parsePlanScope(new URL(request.url).searchParams);}catch(error){return Response.json({error:error instanceof Error?error.message:'دامنه گزارش معتبر نیست.'},{status:400,headers});}
  const d1=getD1();const report=await readPlanKpis(d1,scope);
  let unlinked:Awaited<ReturnType<typeof readUnlinkedPeriodProduction>>=unavailablePeriodProduction;
  if(!scope.product_name||report.cohort_complete){
   const productId=scope.product_id||report.plans[0]?.product_id;
   const periodScope=scope.product_name&&productId?{...scope,product_id:productId}:scope;
   try{unlinked=await readUnlinkedPeriodProduction(d1,periodScope);}catch{/* Linked plan totals are still available. */}
  }
  return Response.json({...report,complete:report.complete&&unlinked.complete,unlinked_period_production:unlinked},{headers});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const auth=error instanceof Error&&error.message==='AUTH_REQUIRED';return Response.json({error:auth?'ابتدا وارد سامانه شوید.':'خواندن کامل منابع گزارش انجام نشد؛ دوباره تلاش کنید.'},{status:auth?401:500,headers});}
}
