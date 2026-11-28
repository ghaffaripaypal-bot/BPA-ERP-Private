import {getRuntimeD1} from '../../../db/runtime-schema';
import {AuthUser,requireSessionUser,requireRolePermission,hasRolePermission,isProductionManager} from '../../../db/auth';
import {warehouseActionScope} from '../../../db/warehouse-access';
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';
import {previewInventoryAdjustment,prepareInventoryAdjustment,readInventoryAdjustment,InventoryAdjustmentError} from '../../lib/manual-inventory-adjustment.mjs';
import {isStockTransactionConflict} from '../../lib/stock-transaction-guard.mjs';
import {existingWarehouseReadIds,historicalAssemblyActionAllowed,historicalWarehouseActionFence} from '../../lib/warehouse-settings.mjs';

const hasGlobalWarehouseScope=(user:AuthUser)=>isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها');

async function canAdjust(db:D1Database,user:AuthUser,warehouseId:string){
 if(!await hasRolePermission(user,'inventory-counts','approve'))return false;
 if(await historicalAssemblyActionAllowed(db,user,warehouseId,'approve'))return true;
 if(!await warehouseActionScope(db,user,warehouseId,'approve'))return false;
 if(hasGlobalWarehouseScope(user))return true;
 const access=await db.prepare('SELECT can_view,can_approve FROM warehouse_user_access WHERE warehouse_id=? AND user_id=?').bind(warehouseId,user.id).first<{can_view:number;can_approve:number}>();
 return Boolean(access?.can_view&&access?.can_approve);
}
async function canRecordReceipt(db:D1Database,user:AuthUser,warehouseId:string){
 return await hasRolePermission(user,'warehouse','record')&&await hasRolePermission(user,'warehouse:in','record')&&
  await warehouseActionScope(db,user,warehouseId,'record');
}
function firstStockAccessFence(db:D1Database,user:AuthUser,warehouseId:string){
 return db.prepare(`SELECT CASE WHEN EXISTS (
  SELECT 1 FROM warehouse_user_access WHERE warehouse_id=? AND user_id=? AND can_view=1 AND can_approve=1
 ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`).bind(warehouseId,user.id);
}
function failure(error:unknown){
 const operation=operationErrorResponse(error);if(operation)return operation;
 const message=error instanceof Error?error.message:'';
 if(message==='AUTH_REQUIRED')return Response.json({error:'ابتدا وارد سامانه شوید.'},{status:401});
 if(message==='ROLE_PERMISSION_DENIED'||(error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'مجوز اصلاح موجودی برای شما فعال نیست.'},{status:403});
 if(error instanceof InventoryAdjustmentError)return Response.json({error:message},{status:error.status});
 if(isStockTransactionConflict(error))return Response.json({error:'موجودی، رزرو یا مشخصات ردیف تغییر کرده است؛ پیش‌نمایش تازه بگیرید.'},{status:409});
 if((error as {status?:number})?.status===409||(error as {code?:string})?.code==='OUTBOUND_LOT_BLOCKED')return Response.json({error:message},{status:409});
 if(error instanceof SyntaxError)return Response.json({error:'اطلاعات درخواست معتبر نیست.'},{status:400});
 return Response.json({error:'اصلاح موجودی انجام نشد؛ دوباره تلاش کنید.'},{status:500});
}
export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);await requireRolePermission(user,'inventory-counts','view');const db=getRuntimeD1();
  const rows=await db.prepare('SELECT id,name,code,warehouse_type type FROM warehouses WHERE is_active=1 ORDER BY name').all<{id:string;name:string;code:string;type:string}>();
  const warehouses=[];
  const historical=existingWarehouseReadIds(user);
  let rawWarehouseId='',canAdjustRaw=false;
  for(const {id,name,code,type} of rows.results){
   if(!historical.includes(id)&&!await warehouseActionScope(db,user,id,'view'))continue;
   const canAdjustWarehouse=await canAdjust(db,user,id);
   warehouses.push({id,name,canAdjust:canAdjustWarehouse});
   if(code==='WH-RAW'){rawWarehouseId=id;canAdjustRaw=type==='raw'&&canAdjustWarehouse;}
  }
  if(!warehouses.length)return Response.json({warehouses:[],items:[],unstockedCatalog:[]});
  const items=await db.prepare(`SELECT i.id,i.warehouse_id warehouseId,i.catalog_item_id catalogItemId,c.code,c.name itemName,i.unit,i.current_qty currentQuantity,i.lot_number lotNumber,i.supplier
   FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE c.is_active=1 AND trim(c.code)<>'' AND i.unit=c.base_unit AND i.warehouse_id IN (${warehouses.map(()=>'?').join(',')}) ORDER BY c.code,i.lot_number,i.id`).bind(...warehouses.map(w=>w.id)).all();
  const assigned=rawWarehouseId?(await db.prepare(`SELECT a.warehouse_id warehouseId,c.id catalogItemId,c.code,c.name itemName,c.base_unit unit
   FROM warehouse_catalog_assignments a JOIN inventory_catalog c ON c.id=a.catalog_item_id
   WHERE a.warehouse_id=? AND c.is_active=1 AND trim(c.code)<>''
    AND NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.warehouse_id=a.warehouse_id AND i.catalog_item_id=c.id)
   ORDER BY c.code,c.id`).bind(rawWarehouseId).all<{warehouseId:string;catalogItemId:string;code:string;itemName:string;unit:string}>()).results:[];
  const canOpenFirstReceipt=assigned.length>0&&await canRecordReceipt(db,user,rawWarehouseId);
  return Response.json({warehouses,items:items.results,unstockedCatalog:assigned.map(row=>({...row,canOpenFirstReceipt,canAdjustFirstStock:canAdjustRaw&&Boolean(row.unit.trim())}))});
 }catch(error){return failure(error)}
}
export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);await requireRolePermission(user,'inventory-counts','view');await requireRolePermission(user,'inventory-counts','approve');
  const payload=await request.json() as Record<string,unknown>,db=getRuntimeD1();
  if(!payload||!['preview','apply'].includes(String(payload.action)))return Response.json({error:'عملیات اصلاح معتبر نیست.'},{status:400});
  const warehouseId=String(payload.warehouseId||'');
  const legacy=await historicalAssemblyActionAllowed(db,user,warehouseId,'approve');
  if(!await canAdjust(db,user,warehouseId))return Response.json({error:'مجوز تأیید اصلاح در این انبار فعال نیست.'},{status:403});
  const firstStock=payload.firstStock===true;
  if(payload.action==='preview')return Response.json({preview:await previewInventoryAdjustment(db,user,payload)});
  const operation=await beginOperation(db,request,user.id,'inventory:manual-adjustment',payload);
  return await operation.run(async()=>{
   try{
    const plan=await prepareInventoryAdjustment(db,user,payload);
    const accessGuards=[];
    if(legacy)accessGuards.push(historicalWarehouseActionFence(db,user,warehouseId,'approve','COUNT_TRANSACTION_CONFLICT'));
    if(firstStock&&!hasGlobalWarehouseScope(user))accessGuards.push(firstStockAccessFence(db,user,warehouseId));
    await operation.commit([...accessGuards,...plan.statements],{id:plan.id});
    return Response.json({receipt:plan.receipt},{status:201});
   }catch(error){return failure(error)}
  },async({id})=>Response.json({receipt:await readInventoryAdjustment(db,id)}));
 }catch(error){return failure(error)}
}
