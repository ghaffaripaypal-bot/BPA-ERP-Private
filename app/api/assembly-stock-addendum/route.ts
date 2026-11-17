import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireRolePermission,requireSessionUser} from '../../../db/auth';
import {warehouseActionScope} from '../../../db/warehouse-access';
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';
import {isAssemblyMaintenanceOwner} from '../../lib/assembly-maintenance-policy.mjs';
import {stockAddendumApproval} from '../../lib/assembly-stock-addendum-policy.mjs';
import {prepareStockAddendum,previewStockAddendum,readStockAddendum,StockAddendumError,stockAddendumScope,stockAddendumWarehouse} from '../../lib/assembly-stock-addendum.mjs';

function failure(error:unknown){
 const response=operationErrorResponse(error);if(response)return response;
 const message=error instanceof Error?error.message:'';
 if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
 if(message==='ROLE_PERMISSION_DENIED')return Response.json({error:'دسترسی ثبت و تأیید انبار مونتاژ فعال نیست.'},{status:403});
 if(error instanceof StockAddendumError){
  const descriptions:Record<string,string>={
   APPROVAL_REQUIRED:'سند و بکاپ تأییدشدهٔ افزودهٔ مونتاژ در دسترس نیست.',
   SAME_DAY_BACKUP_REQUIRED:'بکاپ بازیابی‌شدهٔ امروز برای ثبت لازم است.',
   APPROVED_MANIFEST_REQUIRED:'اطلاعات با سند تأییدشده یکسان نیست.',
   EXACT_SOURCE_ROWS_REQUIRED:'پنج ردیف معتبر با هویت و مقدار قطعی لازم است.',
   AUDIT_REASON_REQUIRED:'علت ثبت باید بین ۵ تا ۲۰۰۰ حرف باشد.',
   ASSEMBLY_OPEN_COUNT_OR_TRANSFER:'انبارگردانی یا انتقال باز مونتاژ باید مشخص شود.',
   ASSEMBLY_ADDENDUM_CONFLICT:'این منبع قبلاً ثبت شده یا موجودی بعد از پیش‌نمایش تغییر کرده است.',
  };
  return Response.json({code:error.code,error:descriptions[error.code]||'مرجع یا هویت موجودی برای افزودهٔ مونتاژ معتبر نیست.'},{status:error.status});
 }
 if(message.includes('malformed JSON'))return Response.json({error:'موجودی یا شناسهٔ سند هم‌زمان تغییر کرده است.'},{status:409});
 if(error instanceof SyntaxError)return Response.json({error:'درخواست معتبر نیست.'},{status:400});
 return Response.json({error:'نتیجهٔ ثبت مشخص نیست. همان شناسهٔ عملیات را برای بازیابی رسید به‌کار ببرید.'},{status:500});
}

export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);
  if(!isAssemblyMaintenanceOwner(user))throw Error('ROLE_PERMISSION_DENIED');
  await requireRolePermission(user,'inventory-counts','view');
  await requireRolePermission(user,'inventory-counts','record');
  await requireRolePermission(user,'inventory-counts','approve');
  const db=getRuntimeD1();
  if(!await warehouseActionScope(db,user,stockAddendumWarehouse,'record')||!await warehouseActionScope(db,user,stockAddendumWarehouse,'approve'))throw Error('ROLE_PERMISSION_DENIED');
  const payload=await request.json();
  if(!payload||!['preview','apply'].includes(payload.action))return Response.json({error:'عملیات معتبر نیست.'},{status:400});
  if(payload.action==='preview')return Response.json({preview:await previewStockAddendum(db,user,payload,stockAddendumApproval)});
  const op=await beginOperation(db,request,user.id,stockAddendumScope,payload);
  return await op.run(async()=>{
   const plan=await prepareStockAddendum(db,user,payload,stockAddendumApproval);
   await op.commit(plan.statements,{id:plan.receipt.id});
   return Response.json({receipt:plan.receipt},{status:201});
  },async({id})=>Response.json({receipt:await readStockAddendum(db,id)}));
 }catch(error){return failure(error);}
}
