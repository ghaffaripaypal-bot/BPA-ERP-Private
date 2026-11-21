import {getD1} from "../../../db";
import {requireRolePermission,requireSessionUser} from "../../../db/auth";
import {canManageAllLeaves,resolveLeaveAccess,canAccessLeavePerson,canWriteLeavePerson,leaveScopeFence} from "../../lib/leave-access.mjs";
import {validSummaryDate} from "../../lib/personnel-summary.mjs";
import {ManualAttendanceError,validateManualAttendance,attendanceSourceFence,decorateManualAttendance} from "../../lib/manual-attendance.mjs";

const requestColumns=`id,kind,personnel_id AS personnelId,personnel_name AS personnelName,work_date AS workDate,first_in AS firstIn,last_out AS lastOut,worked_minutes AS workedMinutes,reason,notes,source_id AS sourceId,status,revision,attendance_id AS attendanceId,created_by AS createdBy,created_by_name AS createdByName,created_at AS createdAt,reviewed_by AS reviewedBy,reviewed_by_name AS reviewedByName,reviewed_at AS reviewedAt,review_note AS reviewNote`;
const attendanceDto=(row:Record<string,unknown>)=>({id:row.id,personnelId:row.personnel_id,personnelName:row.personnel_name,workDate:row.work_date,firstIn:row.first_in,lastOut:row.last_out,workedMinutes:row.worked_minutes,overtimeMinutes:row.overtime_minutes,undertimeMinutes:row.undertime_minutes,delayMinutes:row.delay_minutes,earlyLeaveMinutes:row.early_leave_minutes,hourlyLeaveMinutes:row.hourly_leave_minutes,status:row.status,sourceFile:row.source_file,sourceRevision:JSON.stringify(row)});
function failure(error:unknown){
 const message=error instanceof Error?error.message:'';
 const conflict=/MANUAL_ATTENDANCE_.*CONFLICT|HR_SCOPE_CONFLICT|UNIQUE constraint failed|malformed JSON/i.test(message);
 const status=error instanceof ManualAttendanceError?error.status:message==='AUTH_REQUIRED'?401:message==='ROLE_PERMISSION_DENIED'?403:conflict?409:error instanceof SyntaxError?400:500;
 return Response.json({error:error instanceof ManualAttendanceError?message:status===401?'ابتدا وارد سامانه شوید.':status===403?'مجوز ثبت یا تأیید تردد این پرسنل را ندارید.':status===409?'تردد یا درخواست تغییر کرده یا همپوشانی دارد؛ فهرست را تازه کنید.':status===400?'درخواست معتبر نیست.':'عملیات تردد دستی انجام نشد.'},{status});
}
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'leave','view');const db=getD1(),access=await resolveLeaveAccess(db,user,true),q=new URL(request.url).searchParams;
 const personnelId=q.get('personnelId')||'',workDate=q.get('workDate')||'';
 if(workDate&&!validSummaryDate(workDate))throw new ManualAttendanceError('تاریخ معتبر وارد کنید.');
 if(personnelId&&!canAccessLeavePerson(access,personnelId))throw new ManualAttendanceError('مجوز مشاهدهٔ تردد این پرسنل را ندارید.',403);
 const people=(await db.prepare('SELECT id,full_name AS fullName FROM personnel ORDER BY full_name').all<{id:string;fullName:string}>()).results.filter(p=>canAccessLeavePerson(access,p.id));
 const ids=people.map(p=>p.id),requests:Record<string,unknown>[]=[],attendance:Record<string,unknown>[]=[];
 // Scoped batches avoid D1 parameter limits and never read foreign reasons.
 for(let i=0;i<ids.length;i+=80){const chunk=ids.slice(i,i+80),conditions=[`personnel_id IN (${chunk.map(()=>'?').join(',')})`],args=[...chunk];if(personnelId){conditions.push('personnel_id=?');args.push(personnelId);}if(workDate){conditions.push('work_date=?');args.push(workDate);}const where=conditions.join(' AND ');
  requests.push(...(await db.prepare(`SELECT ${requestColumns} FROM attendance_manual_requests WHERE ${where} ORDER BY work_date DESC,created_at DESC LIMIT 500`).bind(...args).all<Record<string,unknown>>()).results);
  // Source revision contains private data and is returned only inside leave scope.
  if(personnelId)attendance.push(...(await db.prepare(`SELECT * FROM attendance_records WHERE ${where} ORDER BY work_date DESC,id LIMIT 500`).bind(...args).all<Record<string,unknown>>()).results.map(attendanceDto));
 }
 const history:Record<string,unknown>[]=[];
 for(let i=0;i<requests.length;i+=80){const ids=requests.slice(i,i+80).map(r=>r.id);history.push(...(await db.prepare(`SELECT request_id AS requestId,action,before_data AS beforeData,after_data AS afterData,actor_name AS actorName,created_at AS createdAt,note FROM attendance_manual_audit WHERE request_id IN (${ids.map(()=>'?').join(',')}) ORDER BY created_at,rowid`).bind(...ids).all<Record<string,unknown>>()).results);}
 const withHistory:Record<string,unknown>[]=requests.map(row=>({...row,history:history.filter(h=>h.requestId===row.id).map(({beforeData,afterData,...event})=>({...event,before:JSON.parse(String(beforeData)),after:JSON.parse(String(afterData))}))}));
 return Response.json({personnel:people,requests:withHistory.sort((a,b)=>String(b.workDate).localeCompare(String(a.workDate))),attendance:await decorateManualAttendance(db,attendance),canRequest:access.canEdit,canApprove:canManageAllLeaves(user),monthLockAvailable:false});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}

export async function POST(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'leave','record');const db=getD1(),p=await request.json() as Record<string,unknown>;
 if(!p||Array.isArray(p)||typeof p!=='object')throw new ManualAttendanceError('درخواست معتبر نیست.');
 const action=p.action;
 const access=await resolveLeaveAccess(db,user,true);
 if(action==='request'){
  const row=validateManualAttendance(p);
  if(!access.canEdit||!canWriteLeavePerson(access,row.personnelId))throw new ManualAttendanceError('مجوز درخواست تردد این پرسنل را ندارید.',403);
  const person=await db.prepare('SELECT id,full_name AS fullName FROM personnel WHERE id=?').bind(row.personnelId).first<{id:string;fullName:string}>();if(!person)throw new ManualAttendanceError('پرسنل پیدا نشد.',404);
  const source=row.kind==='device-correction'?await db.prepare('SELECT * FROM attendance_records WHERE id=? AND personnel_id=? AND work_date=?').bind(row.sourceId,row.personnelId,row.workDate).first<Record<string,unknown>>():null;
  if(row.kind==='device-correction'&&(!source||p.sourceRevision!==JSON.stringify(source)))throw new ManualAttendanceError('اصل تردد تغییر کرده؛ فهرست را تازه کنید.',409);
  const id='MAT-'+crypto.randomUUID(),original=JSON.stringify(source);
  await db.batch([leaveScopeFence(db,user,access,row.personnelId),attendanceSourceFence(db,row.personnelId,row.workDate,source),
   db.prepare(`INSERT INTO attendance_manual_requests(id,kind,personnel_id,personnel_name,work_date,first_in,last_out,worked_minutes,reason,notes,source_id,original_data,created_by,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,row.kind,row.personnelId,person.fullName,row.workDate,row.firstIn,row.lastOut,row.workedMinutes,row.reason,row.notes,row.sourceId,original,user.id,user.displayName),
   db.prepare(`INSERT INTO attendance_manual_audit(id,request_id,action,before_data,after_data,actor_id,actor_name) VALUES(?,?,'requested',?,?,?,?)`).bind('MAA-'+crypto.randomUUID(),id,original,JSON.stringify(row),user.id,user.displayName)]);
  return Response.json({request:await db.prepare(`SELECT ${requestColumns} FROM attendance_manual_requests WHERE id=?`).bind(id).first()},{status:201});
 }
 if(!['approve','reject'].includes(String(action)))throw new ManualAttendanceError('عملیات معتبر نیست.');
 if(!canManageAllLeaves(user))throw new ManualAttendanceError('تأیید و اعمال اصلاح تردد فقط برای مدیر و رستمی مجاز است.',403);
 if(!Number.isSafeInteger(p.expectedRevision)||Number(p.expectedRevision)<0||typeof p.id!=='string'||!p.id)throw new ManualAttendanceError('نسخهٔ درخواست معتبر نیست.');
 const note=typeof p.reviewNote==='string'?p.reviewNote.trim():'';if(note.length>2000||action==='reject'&&!note)throw new ManualAttendanceError('برای رد درخواست، توضیح معتبر وارد کنید.');
 const row=await db.prepare('SELECT * FROM attendance_manual_requests WHERE id=?').bind(p.id).first<Record<string,unknown>>();if(!row)throw new ManualAttendanceError('درخواست پیدا نشد.',404);
 if(row.status!=='pending'||row.revision!==p.expectedRevision)throw new ManualAttendanceError('درخواست قبلاً بررسی شده یا تغییر کرده است.',409);
 const original=JSON.parse(String(row.original_data)) as Record<string,unknown>|null,id=String(row.id),approved=action==='approve',attendanceId=approved?(original?String(original.id):'MATATT-'+id):'';
 const statements=[db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM attendance_manual_requests WHERE id=? AND status='pending' AND revision=?) THEN 1 ELSE json('MANUAL_ATTENDANCE_REQUEST_CONFLICT') END`).bind(id,p.expectedRevision)];
 let after=original;
 if(approved){
  statements.push(attendanceSourceFence(db,String(row.personnel_id),String(row.work_date),original));
  if(original){
   after={...original,first_in:row.first_in,last_out:row.last_out,worked_minutes:row.worked_minutes};
   statements.push(db.prepare('UPDATE attendance_records SET first_in=?,last_out=?,worked_minutes=? WHERE id=?').bind(row.first_in,row.last_out,row.worked_minutes,attendanceId));
  }else{
   // No guessed shift/payroll deductions: unknown measurements are masked by
   // decorateManualAttendance; canonical storage defaults are not observations.
   after={id:attendanceId,personnel_id:row.personnel_id,work_date:row.work_date,first_in:row.first_in,last_out:row.last_out,worked_minutes:row.worked_minutes,source_file:'manual-attendance:'+id};
   statements.push(db.prepare(`INSERT INTO attendance_records(id,personnel_id,personnel_name,device_code,work_date,first_in,last_out,worked_minutes,source_file,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(attendanceId,row.personnel_id,row.personnel_name,'manual:'+row.personnel_id,row.work_date,row.first_in,row.last_out,row.worked_minutes,'manual-attendance:'+id,user.id,user.displayName));
  }
 }
 statements.push(db.prepare(`UPDATE attendance_manual_requests SET status=?,revision=revision+1,attendance_id=?,reviewed_by=?,reviewed_by_name=?,reviewed_at=strftime('%Y-%m-%d %H:%M:%f','now'),review_note=? WHERE id=?`).bind(approved?'approved':'rejected',attendanceId,user.id,user.displayName,note,id));
 statements.push(db.prepare(`INSERT INTO attendance_manual_audit(id,request_id,action,before_data,after_data,actor_id,actor_name,note) VALUES(?,?,?,?,?,?,?,?)`).bind('MAA-'+crypto.randomUUID(),id,approved?'approved':'rejected',String(row.original_data),JSON.stringify(after),user.id,user.displayName,note));
 await db.batch(statements);
 return Response.json({ok:true,request:await db.prepare(`SELECT ${requestColumns} FROM attendance_manual_requests WHERE id=?`).bind(id).first()});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(e);}}
