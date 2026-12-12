import {OperationError} from '../../lib/operation-state.mjs';
import {purchaseReadScope} from '../../../db/purchase-access';
import {decoratePurchaseSupply} from '../../lib/purchase-shortage-source.mjs';
import {getRuntimeD1} from "../../../db/runtime-schema";
import {hasRolePermission,isProductionPlanner,requireRolePermission,requireSessionUser} from "../../../db/auth";
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {setProductionSupplyPriority} from '../../lib/production-supply-priority.mjs';
import {releaseOrderStatements,productionSupplyProjection} from '../../lib/production-supply.mjs';
import {maskUncertainSupply,summarizeSupply} from '../../lib/production-supply-summary.mjs';
const message=(e:unknown)=>e instanceof Error?e.message:'دریافت تأمین دستور انجام نشد.';
type SupplyLine=Record<string,unknown>;
type SupplyOrder=Record<string,unknown>&{allocations?:unknown;dueDate?:unknown;manualPriority?:unknown;priorityRevision?:unknown;unresolvedPreproduction?:boolean;lines:SupplyLine[]};
export async function GET(request:Request){
 try{const user=await requireSessionUser(request);await requireRolePermission(user,'material-needs','view');const db=getRuntimeD1();
  const before=await db.prepare('SELECT (SELECT revision FROM production_supply_revision WHERE id=1) supply,(SELECT revision FROM operation_revision WHERE id=1) operation').first<{supply:number;operation:number}>();
  if(!Number.isInteger(before?.supply)||!Number.isInteger(before?.operation))throw Error('PRODUCTION_RESERVATION_CONFLICT');
  const url=new URL(request.url),id=url.searchParams.get('orderId');
  const planner=isProductionPlanner(user)&&canReadMonthlyPlan(user);
  const completeStockScope=true;
  const projection=await productionSupplyProjection(db,{orderId:id||'',stockScope:'all-active'});
  const redact=(line:SupplyLine,uncertain=false)=>maskUncertainSupply(line,!completeStockScope||uncertain);
  const decorated=await decoratePurchaseSupply(db,projection.orders,await purchaseReadScope(user,'p'),id?null:projection);
  const after=await db.prepare('SELECT (SELECT revision FROM production_supply_revision WHERE id=1) supply,(SELECT revision FROM operation_revision WHERE id=1) operation').first<{supply:number;operation:number}>();
  if(before?.supply!==after?.supply||before?.operation!==after?.operation)throw Error('PRODUCTION_RESERVATION_CONFLICT');
  return Response.json({...projection,completeStockScope,rows:summarizeSupply(decorated).map((row:SupplyLine)=>redact(row)),orders:decorated.map(({dueDate,manualPriority,priorityRevision,...row}:SupplyOrder)=>{delete row.allocations;return {...row,lines:row.lines.map((line:SupplyLine)=>redact(line,row.unresolvedPreproduction)),...(canReadMonthlyPlan(user)?{dueDate,manualPriority,priorityRevision}:{})}}),canReserve:false,canCancelOrder:planner&&await hasRolePermission(user,'work-orders','record')&&await hasRolePermission(user,'work-orders','delete'),canEditPriority:planner&&await hasRolePermission(user,'work-orders','edit'),basis:'issued-bom-free-stock-and-completed-modules'}, {headers:{'Cache-Control':'private, no-store'}});
 }catch(e){
  if(e instanceof OperationError && e.status===409)return Response.json({error:e.message},{status:409});
  if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const m=message(e);if(m==='PRODUCTION_RESERVATION_CONFLICT')return Response.json({error:'موجودی یا اولویت‌ها تغییر کرده‌اند. کسری مواد را تازه کنید.'},{status:409});return Response.json({error:m},{status:m==='AUTH_REQUIRED'?401:m==='ROLE_PERMISSION_DENIED'?403:500});}
}
export async function POST(request:Request){
 try{
  const user=await requireSessionUser(request);
  const p=await request.json() as Record<string,unknown>;
  const priorityEdit=p.action==='set-priority';
  await requireRolePermission(user,'work-orders',priorityEdit?'edit':'record');
  if(!isProductionPlanner(user)||!canReadMonthlyPlan(user))return Response.json({error:'این عملیات فقط برای مسئول برنامه‌ریزی و مدیر فعال است.'},{status:403});
  const id=String(p.orderId||''),db=getRuntimeD1();
  if(priorityEdit)return Response.json(await setProductionSupplyPriority(db,user,{orderId:id,priority:p.priority,expectedRevision:p.expectedRevision}));
  if(p.action==='reserve')return Response.json({error:'رزرو دستی دستور غیرفعال است. کسری مواد را تازه کنید.'},{status:410});
  if(p.action==='cancel-order'){
   const reason=String(p.reason||'').trim();if(reason.length<5)return Response.json({error:'علت لغو باقی‌مانده دستور را بنویسید.'},{status:400});
   const order=await db.prepare("SELECT id FROM production_orders WHERE id=? AND status='released'").bind(id).first();if(!order)return Response.json({error:'دستور باز پیدا نشد.'},{status:409});
   if(await db.prepare("SELECT 1 FROM cleanroom_material_requests WHERE production_order_id=? AND status IN ('requested','partially_delivered')").bind(id).first())return Response.json({error:'ابتدا درخواست تحویل بازِ این دستور را تعیین تکلیف کنید.'},{status:409});
   await db.batch([db.prepare("UPDATE production_orders SET status='cancelled' WHERE id=? AND status='released' AND NOT EXISTS(SELECT 1 FROM cleanroom_material_requests WHERE production_order_id=? AND status IN ('requested','partially_delivered'))").bind(id,id),db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('PRODUCTION_RESERVATION_CONFLICT') END"),...await releaseOrderStatements(db,id,user,reason)]);return Response.json({ok:true});
  }return Response.json({error:'عملیات معتبر نیست.'},{status:400});
 }catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const status=(e as {status?:number})?.status;if(status===400||status===409)return Response.json({error:message(e)},{status});const m=message(e);return Response.json({error:/RESERVATION|malformed JSON/.test(m)?'موجودی یا رزرو هم‌زمان تغییر کرده است؛ تازه‌سازی کنید.':m},{status:m==='AUTH_REQUIRED'?401:m==='ROLE_PERMISSION_DENIED'?403:/RESERVATION|malformed JSON/.test(m)?409:500});}
}
