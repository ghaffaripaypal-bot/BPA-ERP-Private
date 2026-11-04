import {getD1} from '../../../db';
import {requireSessionUser} from '../../../db/auth';
import {canReadFlowReport} from '../../lib/flow-report-policy.mjs';
import {flowFilter,buildFlowReport} from '../../lib/flow-report.mjs';
import {readFlowSnapshot} from '../../lib/flow-report-data.mjs';
export async function GET(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 try{
  const user=await requireSessionUser(request);
  if(!canReadFlowReport(user))return Response.json({error:'گزارش تطبیق کل جریان فقط برای مدیر کارخانه فعال است.'},{status:403,headers});
  let scope;try{scope=flowFilter(new URL(request.url).searchParams);}catch(error){return Response.json({error:error instanceof Error?error.message:'فیلتر معتبر نیست.'},{status:400,headers});}
  const snapshot=await readFlowSnapshot(getD1(),scope);return Response.json({report:buildFlowReport(snapshot,scope)},{headers});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const auth=error instanceof Error&&error.message==='AUTH_REQUIRED';return Response.json({error:auth?'ابتدا وارد سامانه شوید.':'خواندن کامل منابع گزارش انجام نشد؛ دوباره تلاش کنید. هیچ عدد ناقصی نمایش داده نشد.'},{status:auth?401:500,headers});}
}
