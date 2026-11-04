import {warehouseActionScope} from "../../../db/warehouse-access";
import {getD1} from '../../../db';
import {requireSessionUser,hasRolePermission,requireRolePermission} from '../../../db/auth';
import {readyPackingData,recordReadyPacking,receiveReadyTransfer,ensureReadyPackingSchema,ReadyPackingError} from '../../lib/ready-product-packaging.mjs';
import {ensureQcReceiptSchema,qcMovementErrorResponse} from '../../lib/qc-receipt-policy.mjs';
import {operationErrorResponse} from '../../lib/operation-guard.mjs';
const headers={'Cache-Control':'private, no-store'};
async function canRecord(user:Awaited<ReturnType<typeof requireSessionUser>>){return user.id==='usr-danesh'&&await hasRolePermission(user,'packaging','record')&&await hasRolePermission(user,'packaging:batches','record');}
async function database(){const db=getD1();await ensureReadyPackingSchema(db);await ensureQcReceiptSchema(db);return db;}
function failure(error:unknown){
 if(error instanceof ReadyPackingError)return Response.json({error:error.message},{status:error.status,headers});
 const qc=qcMovementErrorResponse(error);if(qc)return qc;
 const operation=operationErrorResponse(error);if(operation)return operation;
 if(error instanceof SyntaxError)return Response.json({error:'اطلاعات درخواست معتبر نیست.'},{status:400,headers});
 const message=error instanceof Error?error.message:'';
 if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401,headers});
 if(message==='ROLE_PERMISSION_DENIED')return Response.json({error:'دسترسی بسته‌بندی برای این حساب فعال نیست.'},{status:403,headers});
 if(message.includes('PERIOD_CLOSED'))return Response.json({error:'دورهٔ ثبت بسته است؛ ابتدا با مجوز و علت بازگشایی شود.'},{status:409,headers});
 console.error('READY_PACKAGING_FAILED');return Response.json({error:'ثبت یا دریافت بسته‌بندی محصول آماده انجام نشد؛ اطلاعات قبلی حفظ شد.'},{status:500,headers});
}
export async function GET(request:Request){try{const user=await requireSessionUser(request);await requireRolePermission(user,'packaging','view');return Response.json(await readyPackingData(await database(),user,{canRecord:await canRecord(user)}),{headers});}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'packaging','record');await requireRolePermission(user,'packaging:batches','record');
 if(!await canRecord(user))throw new ReadyPackingError('ثبت و دریافت محصول آماده فقط برای دانش مجاز است.',403);
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403,headers});
 const raw=await request.text();if(raw.length>16384)return Response.json({error:'حجم درخواست بیشتر از حد مجاز است.'},{status:413,headers});
 const input=JSON.parse(raw);if(!input||typeof input!=='object'||Array.isArray(input))throw new SyntaxError();
 const db=await database();
 if(input.action==='receive-ready')return await receiveReadyTransfer(db,user,input,request,{canUseWarehouse:async(id:string)=>warehouseActionScope(db,user,id,'record')});
 if(input.action&&input.action!=='create')throw new ReadyPackingError('عملیات بسته‌بندی شناخته نشد.');
 return await recordReadyPacking(db,user,input,request,{canUseWarehouse:async(id:string)=>warehouseActionScope(db,user,id,'record')});
 }catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
