import {validSummaryDate} from './personnel-summary.mjs';

export const manualAttendanceReasons={mission:'مأموریت',forgot:'فراموشی', 'device-failure':'خرابی دستگاه'};
export const manualAttendanceStatus={pending:'در انتظار تأیید',approved:'تأییدشده',rejected:'ردشده'};
export class ManualAttendanceError extends Error {
 constructor(message,status=400){super(message);this.status=status;}
}
export function validateManualAttendance(payload){
 const text=key=>typeof payload[key]==='string'?payload[key].trim():'';
 const row={kind:text('kind')||'manual',personnelId:text('personnelId'),workDate:text('workDate'),firstIn:text('firstIn'),lastOut:text('lastOut'),reason:text('reason'),notes:text('notes'),sourceId:text('sourceId')};
 const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 if(!['manual','device-correction'].includes(row.kind)||!row.personnelId||!validSummaryDate(row.workDate)||!time.test(row.firstIn)||!time.test(row.lastOut)||row.firstIn>=row.lastOut||!Object.hasOwn(manualAttendanceReasons,row.reason)||row.notes.length>2000||row.personnelId.length>100||row.sourceId.length>150)throw new ManualAttendanceError('پرسنل، تاریخ، ورود و خروج همان روز، علت و توضیح معتبر را وارد کنید.');
 if(row.kind==='manual'&&row.sourceId||row.kind==='device-correction'&&!row.sourceId)throw new ManualAttendanceError('برای اصلاح، رکورد اصلی دستگاه را انتخاب کنید.');
 const minutes=value=>{const [h,m]=value.split(':').map(Number);return h*60+m;};
 return {...row,workedMinutes:minutes(row.lastOut)-minutes(row.firstIn)};
}
export function attendanceSourceFence(db,personnelId,workDate,source){
 if(!source)return db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM attendance_records WHERE personnel_id=? AND work_date=?) THEN 1 ELSE json('MANUAL_ATTENDANCE_SOURCE_CONFLICT') END`).bind(personnelId,workDate);
 // Every persisted source field participates, including private leave values,
 // importer identity and payroll measurements; no lossy timestamp comparison.
 const columns=['id','personnel_id','personnel_name','device_code','work_date','weekday','status','first_in','last_out','worked_minutes','overtime_minutes','undertime_minutes','delay_minutes','early_leave_minutes','hourly_leave_minutes','source_file','created_by_user_id','created_by_name','created_at'];
 return db.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM attendance_records WHERE personnel_id=? AND work_date=?)=1 AND EXISTS(SELECT 1 FROM attendance_records WHERE ${columns.map(k=>k+' IS ?').join(' AND ')}) THEN 1 ELSE json('MANUAL_ATTENDANCE_SOURCE_CONFLICT') END`).bind(personnelId,workDate,...columns.map(k=>source[k]));
}
export function manualAttendanceImportFence(db,deviceCode,workDate,personnelId=''){
 return db.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM attendance_records a JOIN attendance_manual_requests r ON r.attendance_id=a.id AND r.status='approved' WHERE a.work_date=? AND (a.device_code=? OR (?<>'' AND a.personnel_id=?))) THEN 1 ELSE json('MANUAL_ATTENDANCE_IMPORT_CONFLICT') END`).bind(workDate,deviceCode,personnelId,personnelId);
}
export async function decorateManualAttendance(db,rows){
 if(!rows.length)return rows;
 const ids=[...new Set(rows.map(r=>r.id).filter(Boolean))],records=[];
 for(let i=0;i<ids.length;i+=80){const chunk=ids.slice(i,i+80);records.push(...(await db.prepare(`SELECT id,kind,attendance_id,reviewed_by,reviewed_by_name,reviewed_at FROM attendance_manual_requests WHERE status='approved' AND attendance_id IN (${chunk.map(()=>'?').join(',')}) ORDER BY reviewed_at,id`).bind(...chunk).all()).results);}
 return rows.map(row=>{
  const references=records.filter(r=>r.attendance_id===row.id);if(!references.length)return row;
  const last=references.at(-1),manual=references.some(r=>r.kind==='manual');
  return {...row,attendanceSource:manual?'manual':'device-corrected',manualRequestId:last.id,approvedBy:last.reviewed_by,approvedByName:last.reviewed_by_name,approvedAt:last.reviewed_at,calculationPending:manual,...(manual?{overtimeMinutes:null,undertimeMinutes:null,delayMinutes:null,earlyLeaveMinutes:null,hourlyLeaveMinutes:null}:{})};
 });
}
