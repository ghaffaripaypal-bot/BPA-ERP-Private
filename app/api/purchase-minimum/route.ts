import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission,isProductionManager} from '../../../db/auth';
import {purchaseReadScope} from '../../../db/purchase-access';
import {purchaseSourceWarehouses} from '../../lib/purchase-shortage-source.mjs';
import {readMinimumPurchases} from '../../lib/purchase-minimum.mjs';
import {purchaseStageAssigned} from '../../lib/purchase-stage-access.mjs';

export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'material-needs','view');
  const db=getRuntimeD1(),requestId=new URL(request.url).searchParams.get('requestId')||'';
  if(requestId){
   await requireRolePermission(user,'purchase','edit');
   const scope=await purchaseReadScope(user);
   if(purchaseStageAssigned(user,'buy')||purchaseStageAssigned(user,'receive')||!await db.prepare(`SELECT id FROM purchase_requests WHERE id=? AND (${scope.sql})`).bind(requestId,...scope.args).first())return Response.json({error:'درخواست در دامنهٔ ویرایش شما نیست.'},{status:403});
  }
  const ids=await purchaseSourceWarehouses(db,user,isProductionManager(user));
  const result=await readMinimumPurchases(db,ids,requestId);
  return Response.json({rows:result.rows},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
  const message=error instanceof Error?error.message:'دریافت کسری حداقل موجودی انجام نشد.';
  return Response.json({error:message},{status:message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:500});
 }
}
