import { isModuleCancellationActor, moduleCancellationScope } from '../../lib/module-cancellation-state.mjs';
import {cartonWarehouseCustody,physicalPackagingCustody} from '../../lib/packaging-custody.mjs';
import {getD1} from "../../../db";
import {requireSessionUser, requireRolePermission,hasRolePermission,isProductionPlanner,isProductionManager} from "../../../db/auth";
import {purchaseActionStage,purchaseStageAssigned,purchaseStageAllowsAsync} from '../../lib/purchase-stage-access.mjs';
import {canReadMonthlyPlan} from '../../lib/monthly-plan-policy.mjs';
import {operationScopeDefinition} from "../../lib/operation-scopes.mjs";
import {canManageCleanroomCustody} from '../../lib/cleanroom-custody.mjs';
import {activeRawPartsRoutes} from '../../lib/raw-parts-cleanroom.mjs';
import {cancelOperation, readOperation, operationErrorResponse} from "../../lib/operation-state.mjs";
import {explicitInjectionMaterialRequestAuthority} from '../../lib/injection-material-request-access.mjs';

async function handle(request: Request, cancel: boolean) {
  try {
    const user = await requireSessionUser(request);
    const input = cancel ? await request.json() as Record<string,unknown> : Object.fromEntries(new URL(request.url).searchParams);
    const scope = String(input.scope || ''), key = String(input.requestKey || ''), hash = String(input.payloadHash || '');
    const definition = operationScopeDefinition(scope);
    if (!definition || !/^[a-zA-Z0-9-]{16,80}$/.test(key) || !/^[a-f0-9]{64}$/.test(hash)) return Response.json({error:'شناسه درخواست معتبر نیست.'},{status:400});
    await requireRolePermission(user, definition.view, 'view');
    if(scope===moduleCancellationScope&&(!isModuleCancellationActor(user)||!await hasRolePermission(user,'module','record')))throw Error('ROLE_PERMISSION_DENIED');
    if(scope==='production-order:create'&&(!isProductionPlanner(user)||!canReadMonthlyPlan(user)))throw Error('ROLE_PERMISSION_DENIED');
    if(scope==='injection-material:create'){
      await requireRolePermission(user,'warehouse:injection','record');
      await requireRolePermission(user,'forms','record');
      if(!await explicitInjectionMaterialRequestAuthority(getD1(),user,isProductionManager(user)))throw Error('ROLE_PERMISSION_DENIED');
    }
    if(scope==='injection-material:confirm-report-return'||scope==='injection-material:return-remainder'){
      const permission=scope==='injection-material:confirm-report-return'?'approve':'edit';
      await requireRolePermission(user,'warehouse:injection',permission);
      await requireRolePermission(user,'warehouse',permission);
      const db=getD1(),raw=await db.prepare("SELECT id FROM warehouses WHERE code='WH-RAW' AND is_active=1").first<{id:string}>();
      const {warehouseActionScope}=await import('../../../db/warehouse-access');
      if(!raw||!await warehouseActionScope(db,user,raw.id,permission))throw Error('ROLE_PERMISSION_DENIED');
    }
    if(scope==='cleanroom:return'){
      await requireRolePermission(user,'cleanroom-requests','approve');
      if(!await canManageCleanroomCustody(getD1(),user))throw Error('ROLE_PERMISSION_DENIED');
    }
    if(scope==='purchase-cleanroom:dispatch'||scope==='purchase-cleanroom:receive'){
      if(user.id!==(scope.endsWith(':dispatch')?'usr-ghavamzadeh':'usr-vahedi'))throw new Error('ROLE_PERMISSION_DENIED');
      await requireRolePermission(user,'transfer',scope.endsWith(':dispatch')?'record':'approve');
    }
    if(scope==='transfer:request-raw-parts'||scope==='transfer:deliver-raw-parts'){
      const requesting=scope==='transfer:request-raw-parts';
      const routes=await activeRawPartsRoutes(getD1());
      if(!routes.some(route=>user.id===(requesting?route.cleanroom.keeperUserId:route.source.keeperUserId)))throw Error('ROLE_PERMISSION_DENIED');
      await requireRolePermission(user,'transfer',requesting?'approve':'record');
    }
    if(scope==='packaging:receive'||scope.startsWith('packaging:carton:')){
      await requireRolePermission(user,'packaging','record');
      await requireRolePermission(user,'packaging:batches','record');
      const custody=scope==='packaging:receive'?physicalPackagingCustody:cartonWarehouseCustody;
      if(!await custody(getD1(),user.id))throw new Error('ROLE_PERMISSION_DENIED');
    }
    const purchaseAction=definition.view==='purchase'?scope.slice('purchase:'.length):'';
    const purchaseStage=purchaseActionStage(purchaseAction);
    if(purchaseStage&&!await purchaseStageAllowsAsync(user,purchaseStage,(scope:string,action:'view'|'record'|'approve')=>hasRolePermission(user,scope,action)))throw new Error('ROLE_PERMISSION_DENIED');
    if (cancel) {
      if(purchaseAction==='edit-request'&&(purchaseStageAssigned(user,'buy')||purchaseStageAssigned(user,'receive')))throw new Error('ROLE_PERMISSION_DENIED');
      if(!purchaseStage)await requireRolePermission(user, definition.view, definition.permission || 'record');
      if(definition.qc)await requireRolePermission(user,'qc-inspections','approve');
    }
    const operation = await (cancel ? cancelOperation : readOperation)(getD1(),user.id,scope,key,hash);
    return Response.json({operation});
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const known = operationErrorResponse(error); if (known) return known;
    const status = error instanceof Error && error.message === 'AUTH_REQUIRED' ? 401
      : error instanceof Error && error.message === 'ROLE_PERMISSION_DENIED' ? 403 : 500;
    return Response.json({error:status===401?'برای بررسی نتیجه دوباره وارد حساب خود شوید.':status===403?'مجوز بررسی یا بستن این درخواست را ندارید.':'نتیجه ثبت قبلی هنوز قابل بررسی نیست؛ دوباره تلاش کنید.'},{status});
  }
}
async function respond(request: Request, cancel: boolean) {
  const response = await handle(request,cancel);
  response.headers.set('Cache-Control','private, no-store');
  response.headers.set('Vary','Cookie');
  return response;
}
export const GET = (request: Request) => respond(request,false);
export const POST = (request: Request) => respond(request,true);
