import {getRuntimeD1} from '../../../db/runtime-schema';
import {hasRolePermission,isProductionManager,requireSessionUser} from '../../../db/auth';
import {isQaOwner} from '../../lib/qa-role.mjs';
import {injectionExecutorUserId,injectionWorkflowScopes} from '../../lib/injection-workflow-policy.mjs';
import {loadWorkbench} from '../../lib/workbench-data.mjs';
import {purchaseStageScopes} from '../../lib/purchase-stage-access.mjs';

export async function GET(request:Request) {
  try {
    const user=await requireSessionUser(request);
    const views=['purchase',...Object.values(purchaseStageScopes),'cleanroom-requests','work-orders','injection-plan',...Object.values(injectionWorkflowScopes),'module','performance','nonconformities','transfer','qc-inspections','warehouse','finance'];
    const permissions=new Map<string,boolean>();
    await Promise.all(views.flatMap(view=>['view','record','approve'].map(async action=>permissions.set(`${view}:${action}`,await hasRolePermission(user,view,action as 'view'|'record'|'approve')))));
    const url=new URL(request.url),offset=Number(url.searchParams.get('offset')||0);
    if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return Response.json({error:'نشانی صفحهٔ کارپوشه معتبر نیست.'},{status:400});
    const d1=getRuntimeD1();
    const result=await loadWorkbench(d1,user,(view:string,action='view')=>permissions.get(`${view}:${action}`)===true,{
      executorId:permissions.get('injection-plan:view')?await injectionExecutorUserId(d1):null,
      globalWarehouse:isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها'),qaOwner:isQaOwner(user),
      filter:url.searchParams.get('filter')||'all',metric:url.searchParams.get('metric')||'',part:url.searchParams.get('part')||'all',period:url.searchParams.get('period')||'today',group:url.searchParams.get('group')||'',offset,
    });
    return Response.json(result,{headers:{'Cache-Control':'private, no-store'}});
  }catch(error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message=error instanceof Error?error.message:'';
    const status=message==='AUTH_REQUIRED'?401:message==='WORKBENCH_GROUP_DENIED'?403:(message==='بازهٔ خلاصه معتبر نیست.'||message==='WORKBENCH_PART_INVALID')?400:500;
    return Response.json({error:status===401?'ابتدا وارد سامانه شوید.':status===403?'این کارپوشه برای حساب شما مجاز نیست.':status===400?message:'دریافت کارپوشه انجام نشد؛ دوباره تلاش کنید.'},{status,headers:{'Cache-Control':'private, no-store'}});
  }
}
