import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission} from '../../../db/auth';
import {warehouseActionScope} from '../../../db/warehouse-access';
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';
import {assemblyCountBaselineApproval} from '../../lib/assembly-count-baseline-policy.mjs';
import {previewAssemblyCountBaseline,prepareAssemblyCountBaseline,readAssemblyCountBaselineReceipt,AssemblyCountBaselineError} from '../../lib/assembly-count-baseline.mjs';

function failure(error:unknown){
 const operation=operationErrorResponse(error);if(operation)return operation;
 const message=error instanceof Error?error.message:'';
 if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
 if(message==='ROLE_PERMISSION_DENIED'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'مجوز ثبت و تأیید شمارش برای شما فعال نیست.'},{status:403});
 if(error instanceof AssemblyCountBaselineError){const code=error.code;const descriptions:Record<string,string>={OWNER_REQUIRED:'این ادامهٔ شمارش فقط برای مالک مصوب فعال است.',SAME_DAY_INDEPENDENT_BACKUP_REQUIRED:'مدرک بکاپ و بازیابی مستقل امروز برای ادامهٔ شمارش معتبر نیست.',EXACT_APPROVED_MANIFEST_REQUIRED:'فایل با مرجع مصوب۱۰۵ردیفی مطابقت ندارد.',EXACT_105_SOURCE_ROWS_REQUIRED:'پوشش، هویت یا مقدار۱۰۵ردیف معتبر نیست.',SOURCE_CHECKSUM_CHANGED:'جمع کنترلی فایل تغییر کرده است.',APPROVED_ZERO_COUNT_REQUIRED:'سند صفرسازیِ تأیید و اعمال‌شدهٔ مصوب پیدا نشد.',CURRENT_ZERO_BALANCE_REQUIRED:'مانده یا شناسه‌های مونتاژ پس از صفرسازی تغییر کرده‌اند.',APPROVED_ZERO_LINES_REQUIRED:'ردیف‌های سند صفر با موجودی فعلی مطابقت ندارند.',BASELINE_ALREADY_RECORDED:'این فایل قبلاً به‌عنوان ادامهٔ همین شمارش ثبت شده است.',BASELINE_PREVIEW_CHANGED:'موجودی یا اطلاعات مرجع تغییر کرده است؛ پیش‌نمایش تازه بگیرید.',CATALOG_IDENTITY_CHANGED:'کد، شناسه، نام یا واحد شناسنامهٔ کالا تغییر کرده است.',ACTIVE_ASSEMBLY_RESERVATION:'رزرو فعال جدیدی در مونتاژ وجود دارد.',PENDING_ASSEMBLY_TRANSFER:'انتقال باز مرتبط با مونتاژ وجود دارد.',AUDIT_REASON_REQUIRED:'دلیل ثبت با حداقل پنج حرف الزامی است.'};return Response.json({error:descriptions[code]||'مرجع یا وضعیت انبار برای ادامهٔ شمارش معتبر نیست.',code},{status:code==='OWNER_REQUIRED'?403:error.status});}
 if(message.includes('malformed JSON')||message.includes('ASSEMBLY_BASELINE_CONFLICT'))return Response.json({error:'موجودی یا مرجع هم‌زمان تغییر کرد؛ ثبت انجام نشد و پیش‌نمایش تازه لازم است.'},{status:409});
 if(error instanceof SyntaxError)return Response.json({error:'ساختار فایل یا درخواست معتبر نیست.'},{status:400});
 return Response.json({error:'ادامهٔ شمارش ثبت نشد؛ نتیجهٔ سند را بررسی کنید.'},{status:500});
}
export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);await requireRolePermission(user,'inventory-counts','view');await requireRolePermission(user,'inventory-counts','record');await requireRolePermission(user,'inventory-counts','approve');
  if(user.id!=='usr-milad-zamani')return Response.json({error:'این ادامهٔ شمارش فقط برای مالک مصوب فعال است.'},{status:403});
  const payload=await request.json() as {action?:string;manifest?:{warehouseId?:string};[key:string]:unknown};
  if(!payload||!['preview','apply'].includes(String(payload.action)))return Response.json({error:'عملیات ادامهٔ شمارش معتبر نیست.'},{status:400});
  const db=getRuntimeD1(),warehouseId=String(payload.manifest?.warehouseId||'');
  if(!await warehouseActionScope(db,user,warehouseId,'record')||!await warehouseActionScope(db,user,warehouseId,'approve'))return Response.json({error:'مجوز ثبت و تأیید برای این انبار فعال نیست.'},{status:403});
  if(payload.action==='preview')return Response.json({preview:await previewAssemblyCountBaseline(db,user,payload,assemblyCountBaselineApproval)});
  const operation=await beginOperation(db,request,user.id,'assembly:current-baseline',payload);
  return await operation.run(async()=>{try{const plan=await prepareAssemblyCountBaseline(db,user,payload,assemblyCountBaselineApproval);await operation.commit(plan.statements,{id:plan.id});return Response.json({receipt:plan.receipt},{status:201});}catch(error){return failure(error)}},async({id})=>Response.json({receipt:await readAssemblyCountBaselineReceipt(db,id)}));
 }catch(error){return failure(error)}
}
