import {getD1} from '../../../db';
import {requireSessionUser} from '../../../db/auth';
import {testDailyReportReminder} from '../../../db/daily-report-reminders';
export async function POST(request:Request){try{const user=await requireSessionUser(request),payload=await request.json();const result=await testDailyReportReminder(getD1(),user.id,String(payload.requestId||''));return Response.json(result);}catch(e){const error=e instanceof Error?e.message:'';return Response.json({error:error==='ROLE_PERMISSION_DENIED'?'فقط زمانی مجاز به تست پیامک خودش است.':'آزمون پیامک انجام نشد؛ پیش از تکرار سابقه را بررسی کنید.'},{status:error==='ROLE_PERMISSION_DENIED'?403:error==='AUTH_REQUIRED'?401:400});}}
