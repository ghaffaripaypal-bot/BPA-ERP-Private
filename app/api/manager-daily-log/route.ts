import {getRuntimeD1} from '../../../db/runtime-schema';
import {requireSessionUser,requireRolePermission} from '../../../db/auth';
import {tehranDay} from '../../lib/daily-work-report.mjs';
import {readManagerDailyLog} from '../../lib/manager-daily-log.mjs';
import {managerDailyLogScope} from '../../lib/access-policy.mjs';
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);
 await requireRolePermission(user,managerDailyLogScope,'view');
 const q=new URL(request.url).searchParams;
 if([...q.keys()].some(key=>!['date','cursor','kind'].includes(key)||q.getAll(key).length!==1))throw Error('INVALID_LOG_FILTER');
 return Response.json(await readManagerDailyLog(getRuntimeD1(),{date:q.get('date')||tehranDay(),cursor:q.get('cursor')||'',kind:q.get('kind')||'all'}),{headers:{'Cache-Control':'private, no-store'}});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const reason=e instanceof Error?e.message:'';const status=reason==='AUTH_REQUIRED'?401:reason==='ROLE_PERMISSION_DENIED'?403:reason.startsWith('INVALID_LOG_')?400:500;return Response.json({error:status===400?'تاریخ یا فیلتر سوابق معتبر نیست.':status===401?'ابتدا وارد سامانه شوید.':status===403?'اجازهٔ مشاهده ندارید.':'دریافت سوابق انجام نشد؛ دوباره تلاش کنید.'},{status});}}
