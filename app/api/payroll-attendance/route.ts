import {operationalPage,operationalLimit,pageRows} from "../../lib/operational-pagination.mjs";
import {getD1} from "../../../db";
import {requireRolePermission,requireSessionUser} from "../../../db/auth";
import {validSummaryDate} from "../../lib/personnel-summary.mjs";
import {resolveLeaveAccess,scopeLeaveAttendance} from "../../lib/leave-access.mjs";
import {decorateManualAttendance} from "../../lib/manual-attendance.mjs";

export async function GET(request:Request){
 try{
  const user=await requireSessionUser(request);
  await requireRolePermission(user,'payroll','view');
  const query=new URL(request.url).searchParams;
  let page;try{page=operationalPage(query);}catch(error){return Response.json({error:(error as Error).message},{status:400});}
  const personnelId=query.get('personnelId')||'';
  const from=query.get('from')||'';
  const to=query.get('to')||'';
  if(!personnelId||!validSummaryDate(from)||!validSummaryDate(to)||from>to){
   return Response.json({error:'پرسنل و بازهٔ تاریخ شمسی معتبر را انتخاب کنید.'},{status:400});
  }
  const db=getD1();
  const person=await db.prepare('SELECT id,full_name AS fullName FROM personnel WHERE id=?').bind(personnelId).first<{id:string;fullName:string}>();
  if(!person)return Response.json({error:'پروندهٔ پرسنل پیدا نشد.'},{status:404});
  const attendance=(await db.prepare(`SELECT id,personnel_id AS personnelId,personnel_name AS personnelName,device_code AS deviceCode,
    work_date AS workDate,weekday,status,first_in AS firstIn,last_out AS lastOut,
    worked_minutes AS workedMinutes,overtime_minutes AS overtimeMinutes,undertime_minutes AS undertimeMinutes,
    delay_minutes AS delayMinutes,early_leave_minutes AS earlyLeaveMinutes,hourly_leave_minutes AS hourlyLeaveMinutes,
    source_file AS sourceFile,created_at AS createdAt
    FROM attendance_records WHERE personnel_id=? AND work_date BETWEEN ? AND ? ORDER BY work_date DESC,id DESC${operationalLimit(page)}`)
   .bind(personnelId,from,to).all()).results;
  const access=await resolveLeaveAccess(db,user,false);
  const result=pageRows(attendance,page);
  return Response.json({person,from,to,...(page?{pagination:{...page,hasMore:result.hasMore}}:{}),attendance:scopeLeaveAttendance(await decorateManualAttendance(db,result.rows),access)});
 }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
  const message=error instanceof Error?error.message:'';
  return Response.json({error:message==='ROLE_PERMISSION_DENIED'?'مجوز مشاهدهٔ حضور و غیاب ندارید.':'دریافت ریز حضور و غیاب انجام نشد.'},{status:message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:500});
 }
}
