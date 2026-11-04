import {getD1} from "../../../db";
import {requireSessionUser,requireRolePermission,hasRolePermission} from "../../../db/auth";
import {personnelSummary,validSummaryDate as validDate} from "../../lib/personnel-summary.mjs";
import {hoursToMinutes} from "../../lib/payroll-leave.mjs";
import {resolveLeaveAccess,canAccessLeavePerson} from "../../lib/leave-access.mjs";
export async function GET(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'payroll','view');const db=getD1(),q=new URL(request.url).searchParams;
 const id=q.get('personnelId')||'',from=q.get('from')||'',to=q.get('to')||'';
 if(!validDate(from)||!validDate(to)||from>to)return Response.json({error:'بازه تاریخ شمسی معتبر وارد کنید.'},{status:400});
 const person=await db.prepare('SELECT id,full_name as fullName FROM personnel WHERE id=?').bind(id).first();if(!person)return Response.json({error:'پرسنل پیدا نشد.'},{status:404});
 const access=await resolveLeaveAccess(db,user,await hasRolePermission(user,'payroll','edit'));
 const canViewLeaves=canAccessLeavePerson(access,id);
 if(!canViewLeaves){
  const advances=await db.prepare('SELECT request_date as requestDate,amount,status FROM payroll_advances WHERE personnel_id=? AND request_date BETWEEN ? AND ?').bind(id,from,to).all();
  return Response.json({person,from,to,advances:personnelSummary([],advances.results,null,from,to).advances,canViewLeaves:false,canEdit:false});
 }
 const leaves=await db.prepare(`SELECT l.leave_type as leaveType,l.leave_category as leaveCategory,l.leave_date as leaveDate,l.covered_dates as coveredDates,l.minutes,l.status,a.known_basis as allocationKnownBasis,a.portions as allocationPortions FROM personnel_leaves l LEFT JOIN personnel_leave_allocations a ON a.leave_id=l.id AND a.personnel_id=l.personnel_id WHERE l.personnel_id=? AND l.leave_date<=?`).bind(id,to).all();
 const advances=await db.prepare('SELECT request_date as requestDate,amount,status FROM payroll_advances WHERE personnel_id=? AND request_date BETWEEN ? AND ?').bind(id,from,to).all();
 const rawOpening=await db.prepare('SELECT * FROM personnel_leave_openings WHERE personnel_id=?').bind(id).first();
 const opening=rawOpening?{asOfDate:rawOpening.as_of_date,usedDays:rawOpening.used_days,usedMinutes:rawOpening.used_minutes,notes:rawOpening.notes}:null;
 return Response.json({person,...personnelSummary(leaves.results,advances.results,opening,from,to),openingRevision:JSON.stringify(rawOpening),canViewLeaves:true,canEdit:access.canEdit});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const msg=e instanceof Error?e.message:'';return Response.json({error:msg==='ROLE_PERMISSION_DENIED'?'مجوز مشاهده حقوق ندارید.':'دریافت گزارش انجام نشد.'},{status:msg==='AUTH_REQUIRED'?401:msg==='ROLE_PERMISSION_DENIED'?403:500});}}
export async function POST(request:Request){try{
 const user=await requireSessionUser(request);await requireRolePermission(user,'payroll','edit');const p=await request.json() as Record<string,unknown>,db=getD1();
 const id=String(p.personnelId||''),date=String(p.asOfDate||''),days=Number(p.usedDays),minutes="usedHours" in p?hoursToMinutes(p.usedHours):Number(p.usedMinutes);
 const access=await resolveLeaveAccess(db,user,true);
 if(!access.canEdit||!canAccessLeavePerson(access,id))return Response.json({error:'دسترسی ویرایش مبنای مرخصی این پرسنل فعال نیست.'},{status:403});
 if(!['number','string'].includes(typeof p.usedDays)||!['number','string'].includes(typeof ('usedHours' in p?p.usedHours:p.usedMinutes))||!String(p.usedDays).trim()||!String(("usedHours" in p?p.usedHours:p.usedMinutes)??"").trim()||!validDate(date)||!Number.isFinite(days)||days<0||minutes===null||!Number.isSafeInteger(minutes)||minutes<0||typeof p.usedDays==='boolean'||typeof p.usedMinutes==='boolean')return Response.json({error:'تاریخ مبنا و مصرف غیرمنفی معتبر وارد کنید.'},{status:400});
 if(!await db.prepare('SELECT id FROM personnel WHERE id=?').bind(id).first())return Response.json({error:'پرسنل پیدا نشد.'},{status:404});
 const before=await db.prepare('SELECT * FROM personnel_leave_openings WHERE personnel_id=?').bind(id).first();
 if(JSON.stringify(before)!==p.expectedRevision)return Response.json({error:'مبنای مصرف تغییر کرده؛ گزارش را تازه کنید.'},{status:409});
 await db.batch([
 db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM personnel_leave_openings WHERE personnel_id=?)=? AND NOT EXISTS(SELECT 1 FROM personnel_leave_openings WHERE personnel_id=? AND (as_of_date!=? OR used_days!=? OR used_minutes!=? OR notes!=? OR updated_by!=? OR updated_at!=?)) THEN 1 ELSE json('OPENING_CONFLICT') END`).bind(id,before?1:0,id,before?.as_of_date||'',before?.used_days||0,before?.used_minutes||0,before?.notes||'',before?.updated_by||'',before?.updated_at||''),
 db.prepare(`INSERT INTO personnel_leave_openings(personnel_id,as_of_date,used_days,used_minutes,notes,updated_by) VALUES(?,?,?,?,?,?) ON CONFLICT(personnel_id) DO UPDATE SET as_of_date=excluded.as_of_date,used_days=excluded.used_days,used_minutes=excluded.used_minutes,notes=excluded.notes,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`).bind(id,date,days,minutes,String(p.notes||''),user.id),
 db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)`).bind('AUD-'+crypto.randomUUID(),'payroll','save_opening','personnel',id,'ثبت مبنای مصرف مرخصی',JSON.stringify(before),JSON.stringify({...p,usedMinutes:minutes}),user.id,user.displayName)
 ]);return Response.json({ok:true});
}catch(e){if((e as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});const msg=e instanceof Error?e.message:'';return Response.json({error:msg==='ROLE_PERMISSION_DENIED'?'مجوز ویرایش حقوق ندارید.':'ثبت مبنا انجام نشد.'},{status:msg==='AUTH_REQUIRED'?401:msg==='ROLE_PERMISSION_DENIED'?403:500});}}
