import {getD1} from '../../../db';
import {requireSessionUser,requireRolePermission,hasRolePermission} from '../../../db/auth';
import {warehouseActionScope} from "../../../db/warehouse-access";
import {physicalPackagingData,recordPhysicalPackaging,PhysicalPackingError} from '../../lib/physical-packaging.mjs';
import {operationErrorResponse} from '../../lib/operation-guard.mjs';
const headers={'Cache-Control':'private, no-store'};
function errorResponse(error:unknown){
 if(error instanceof PhysicalPackingError)return Response.json({error:error.message},{status:error.status,headers});
 const operation=operationErrorResponse(error);if(operation)return operation;
 const message=error instanceof Error?error.message:'';
 if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401,headers});
 if(message==='ROLE_PERMISSION_DENIED')return Response.json({error:'مجوز عملیات بسته‌بندی برای این حساب فعال نیست.'},{status:403,headers});
 return Response.json({error:'دریافت یا تکمیل کارتن انجام نشد؛ اطلاعات قبلی حفظ شد.'},{status:500,headers});
}
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'packaging','view');const db=getD1();
 const warehouses=await db.prepare('SELECT id,keeper_user_id AS keeperUserId FROM warehouses WHERE is_active=1').all<{id:string;keeperUserId:string}>(),ids=[];
 for(const w of warehouses.results)if(w.keeperUserId===user.id&&await warehouseActionScope(db,user,w.id,'record'))ids.push(w.id);
 const data=await physicalPackagingData(db,user,ids);data.canRecord=data.canRecord&&await hasRolePermission(user,'packaging','record')&&await hasRolePermission(user,'packaging:batches','record');return Response.json(data,{headers});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return errorResponse(e);}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'packaging','record');await requireRolePermission(user,'packaging:batches','record');
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return Response.json({error:'مبدأ درخواست معتبر نیست.'},{status:403,headers});
 const input=await request.json();if(!input||typeof input!=='object'||Array.isArray(input))return Response.json({error:'درخواست معتبر نیست.'},{status:400,headers});
 const db=getD1();return await recordPhysicalPackaging(db,user,input,request,{canUseWarehouse:async(id:string)=>{
  const warehouse=await db.prepare('SELECT keeper_user_id AS keeperUserId FROM warehouses WHERE id=? AND is_active=1').bind(id).first<{keeperUserId:string}>();
  return warehouse?.keeperUserId===user.id&&await warehouseActionScope(db,user,id,'record');
 }});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return errorResponse(e);}}
