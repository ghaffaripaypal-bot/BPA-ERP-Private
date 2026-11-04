import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission,isProductionManager} from '../../../db/auth';
import {QcIncomingPolicyError,saveIncomingPolicy} from '../../lib/qc-incoming-policy.mjs';

export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'qc-inspections','edit');
  if(!isProductionManager(user)&&!/سرپرست.*QC/.test(user.roleTitle))throw Error('ROLE_PERMISSION_DENIED');
  if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403});
  return Response.json(await saveIncomingPolicy(getRuntimeD1(),user,await request.json()),{status:201});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
  const message=error instanceof Error?error.message:'';
  const status=message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:error instanceof QcIncomingPolicyError?error.status:500;
  return Response.json({error:status===401?'ابتدا وارد سامانه شوید.':status===403?'تغییر دامنه QC فقط برای مسئول مجاز فعال است.':status===500?'ثبت تصمیم QC انجام نشد.':message},{status});
 }
}
