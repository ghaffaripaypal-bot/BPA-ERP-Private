import {approvedOvertimeEvidenceSql,refreshWorkPayroll} from './payroll-overtime.mjs';
import {productionDateKey} from './factory-integrity.mjs';
import {parseReportDate,validReportDate} from './daily-work-report.mjs';
import {reportDate} from './management-report-filters.mjs';
import {latinDigits,paddedDateSql} from './production-period.mjs';
import {canManageAllLeaves,resolveLeaveAccess,canAccessLeavePerson,leaveScopeFence} from './leave-access.mjs';
import {canAdjustHrTime,reviewTimeRange} from './factory-hr-approval.mjs';
import {hrSubmissionRouting,leaveReviewContext} from './leave-approval.mjs';
import {
  activeHrEditActorFence,amendmentReviewer,amendmentView,decideHrAmendment,editConflict,HrRequestEditError,latestHrAmendments,
  requestEditAudit,requestEditAuthority,requestEditReason,runHrEdit,submitHrAmendment,
} from './hr-request-amendments.mjs';
import {workApprovalFields,canReviewWork,workReviewAuthorityFence,workDecisionStatement,workReviewNotice} from './hr-org.mjs';

export class PersonnelWorkError extends Error {
  constructor(message,status=400) { super(message);this.status=status; }
}
const fail=(message,status=400)=>{throw new PersonnelWorkError(message,status);};
export async function canRecordPersonnelWork(d1,user) {
  return (await resolveLeaveAccess(d1,user,true,'overtime')).canEdit;
}
const revisionColumns=['id','personnel_id','personnel_name','work_type','work_date','start_time','end_time','minutes','notes','request_key','created_by_user_id','created_by_name','created_at'];
const revisionCount="(SELECT COUNT(*) FROM audit_events a WHERE a.entity_type='personnel_work' AND a.action IN ('update_work','adjust_work_time','edit_overtime_request','approve_overtime_amendment') AND a.entity_id=personnel_work_records.id)";
const workStatus = row => row.status||'registered';
const workRevision = row => JSON.stringify([...revisionColumns.filter(key=>key!=='request_key'&&key!=='created_by_user_id').map(key=>row[key]),workStatus(row),Number(row.editCount||0)]);
const finalWorkReviewerSql="COALESCE((SELECT final_user_id FROM personnel_work_approvals a WHERE a.work_id=personnel_work_records.id),'')";
const approvedWorkSql=`EXISTS(SELECT 1 FROM personnel_work_records w JOIN personnel_work_approvals a ON a.work_id=w.id
  WHERE w.id=personnel_work_records.id AND ${approvedOvertimeEvidenceSql})`;
const workSelect = `SELECT *, EXISTS(SELECT 1 FROM personnel p WHERE p.id=personnel_work_records.personnel_id AND p.is_active=1) AS personnelActive,
  ${finalWorkReviewerSql} AS finalUserId,${approvedWorkSql} AS approvedOvertime, (work_type='overtime' AND EXISTS(SELECT 1 FROM personnel_work_approvals a
  WHERE a.work_id=personnel_work_records.id AND a.status IN ('registered','rejected'))) AS reviewClosed,${revisionCount} AS editCount,${workApprovalFields} FROM personnel_work_records`;
const workResponse = row => ({id:row.id,personnelId:row.personnel_id,personnelName:row.personnel_name,workType:row.work_type,workDate:reportDate(row.work_date)||row.work_date,startTime:row.start_time,endTime:row.end_time,minutes:row.minutes,notes:row.notes,reviewClosed:Boolean(row.reviewClosed),status:workStatus(row),supervisorUserId:row.supervisorUserId||'',rejectionReason:row.rejectionReason||'',createdByName:row.created_by_name,createdAt:row.created_at,revision:workRevision(row)});

export async function workRecordData(d1,user,allowRecord=true) {
  const scope=await resolveLeaveAccess(d1,user,true,'overtime');
  const missionScope=await resolveLeaveAccess(d1,user,true,'mission');
  const personnel=(await d1.prepare('SELECT id,full_name AS fullName,personnel_no AS personnelNo FROM personnel WHERE is_active=1 ORDER BY CAST(personnel_no AS INTEGER),full_name').all()).results.filter(row=>canAccessLeavePerson(scope,row.id));
  const missionPersonnel=personnel.filter(row=>canAccessLeavePerson(missionScope,row.id));
  const context=await leaveReviewContext(d1,user);
  const amendments=await latestHrAmendments(d1,'overtime');
  const rows=(await d1.prepare(`${workSelect} ORDER BY work_date DESC,created_at DESC,id`).all()).results.flatMap(row=>{
    const view=workResponse(row);
    view.canReview=canReviewWork(context,user.id,{...view,createdByUserId:row.created_by_user_id});
    view.canAdjustTime=canAdjustHrTime(user.id,view.canReview,view);
    const current=requestWorkRow(row);
    const amendment=amendments.get(row.id);
    const canReviewAmendment=amendmentReviewer(context,user,current,amendment);
    const edit=workRequestAuthority(context,user,row,current,scope,allowRecord);
    view.canEditRequest=Boolean(edit&&!(amendment?.status.startsWith('pending_')));
    if(edit||canReviewAmendment)view.amendment=amendmentView(amendment,canReviewAmendment);
    return edit||canReviewAmendment||view.canReview||canAccessLeavePerson(row.work_type==='mission'?missionScope:scope,row.personnel_id)?[view]:[];
  });
  return {personnel,missionPersonnel,rows,permissions:{canRecord:Boolean(allowRecord && scope.canEdit && personnel.length),canEdit:canManageAllLeaves(user),canRecordMission:Boolean(allowRecord && missionScope.canEdit && missionPersonnel.length)}};
}

function workValues(input) {
  if(typeof input.workType!=='string')fail('نوع کارکرد باید از فهرست انتخاب شود.');
  const rawDate=latinDigits(input.workDate||'').trim().replaceAll('-','/');
  const date=productionDateKey(rawDate),type=String(input.workType||''),start=String(input.startTime||''),end=String(input.endTime||''),notes=String(input.notes||'').trim();
  if(!/^\d{4}\/\d{2}\/\d{2}$/.test(rawDate)||!parseReportDate(date)
    ||(Number(rawDate.slice(0,4))>=1700&&!validReportDate(rawDate.replaceAll('/','-'))))fail('تاریخ درخواست کارکرد معتبر نیست.');
  if(!['overtime','mission'].includes(type)||![start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))fail('نوع کارکرد و ساعت‌ها معتبر نیستند.');
  const toMinutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));const minutes=toMinutes(end)-toMinutes(start);
  if(minutes<=0||notes.length<3||notes.length>1000)fail('پایان باید بعد از شروع باشد و شرح کار وارد شود.');
  return {date,type,start,end,minutes,notes};
}
async function scopedPerson(d1,user,input,before=null) {
  const scope=await resolveLeaveAccess(d1,user,true,input.workType),personnelId=String(input.personnelId||'');
  if(!scope.canEdit||!canAccessLeavePerson(scope,personnelId))fail('دسترسی کارکرد این پرسنل فعال نیست.',403);
  const person=await d1.prepare('SELECT id,full_name AS name FROM personnel WHERE id=? AND (is_active=1 OR id=?)').bind(personnelId,before?.personnel_id||'').first();
  if(!person)fail('پرسنل فعال را انتخاب کنید.');
  return {...person,scope};
}
function workScopeFence(d1,user,person,before=null) {
  const args=[person.id,person.name,before?.personnel_id||''];
  return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM personnel WHERE id=? AND full_name=? AND (is_active=1 OR id=?))
    THEN 1 ELSE json('PERSONNEL_WORK_CONFLICT') END`).bind(...args);
}
async function workInsertStatements(d1,user,person,key,{date,type,start,end,minutes,notes}) {
  const id='PWORK-'+crypto.randomUUID();
  const {status,supervisorUserId,fence}=await hrSubmissionRouting(d1,user,person.id);
  const row={id,personnelId:person.id,createdByUserId:user.id,workType:type};
  return [
    leaveScopeFence(d1,user,person.scope,person.id,type),
    workScopeFence(d1,user,person),
    fence,
    d1.prepare('INSERT INTO personnel_work_records(id,personnel_id,personnel_name,work_type,work_date,start_time,end_time,minutes,notes,request_key,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,person.id,person.name,type,date,start,end,minutes,notes,key,user.id,user.displayName),
    d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'personnel','record_work','personnel_work',?,'ثبت کارکرد؛ بدون محاسبه خودکار حقوق',?,?,?)`).bind(crypto.randomUUID(),id,JSON.stringify({personnelId:person.id,type,date,start,end,minutes,notes,status,supervisorUserId}),user.id,user.displayName),
    workSubmissionApproval(d1,id,status,supervisorUserId),
    workReviewNotice(d1,row,status),
  ];
}

function workSubmissionApproval(d1,id,status,supervisorUserId) {
  return d1.prepare(`INSERT INTO personnel_work_approvals(work_id,status,supervisor_user_id,supervisor_approved_at)
    VALUES(?,?,?,CASE WHEN ?='' THEN '' ELSE CURRENT_TIMESTAMP END)
    ON CONFLICT(work_id) DO UPDATE SET status=excluded.status,supervisor_user_id=excluded.supervisor_user_id,
      supervisor_approved_at=excluded.supervisor_approved_at,final_user_id='',final_reviewed_at='',rejection_reason=''`)
    .bind(id,status,supervisorUserId,supervisorUserId);
}
function matchesWork(row,user,personId,{date,type,start,end,notes}) {
  return row?.created_by_user_id===user.id&&row.personnel_id===personId&&row.work_type===type&&reportDate(row.work_date)===date&&row.start_time===start&&row.end_time===end&&row.notes===notes;
}
export async function saveWorkRecord(d1,user,input) {
  const values=workValues(input),person=await scopedPerson(d1,user,input);
  const key=String(input.requestKey||'');if(!/^[a-zA-Z0-9-]{16,80}$/.test(key))fail('شناسه ثبت معتبر نیست.');
  const prior=await d1.prepare('SELECT * FROM personnel_work_records WHERE request_key=?').bind(key).first();
  if(prior){if(!matchesWork(prior,user,person.id,values))fail('شناسه ثبت با اطلاعات متفاوت تکرار شده است.',409);return;}
  try {
    await d1.batch(await workInsertStatements(d1,user,person,key,values));
  } catch(error) {
    if(String(error).includes('malformed JSON'))fail('دسترسی یا سابقه کارکرد هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
    // Concurrent retries can both pass preflight. The unique key rolls the losing
    // batch back; only an identical actor and payload may reuse the result.
    if(!String(error).includes('UNIQUE constraint failed: personnel_work_records.request_key'))throw error;
    const current=await d1.prepare('SELECT * FROM personnel_work_records WHERE request_key=?').bind(key).first();
    if(matchesWork(current,user,person.id,values))return;
    fail('شناسه ثبت با اطلاعات متفاوت تکرار شده است.',409);
  }
}

function groupRequestPrefixes(user,key){
  if(typeof key!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(key))fail('شناسه ثبت معتبر نیست.');
  return [`group-v2:${encodeURIComponent(user.id)}:${key}:`,`group:${key}:`];
}

async function groupRequestRows(d1,user,[prefix,legacy]){
  return (await d1.prepare(`SELECT * FROM personnel_work_records WHERE created_by_user_id=?
    AND ((request_key>=? AND request_key<?) OR (request_key>=? AND request_key<?)) ORDER BY personnel_id`)
    .bind(user.id,prefix,prefix.slice(0,-1)+';',legacy,legacy.slice(0,-1)+';').all()).results;
}

export async function readGroupOvertimeReceipt(d1,user,key){
  const rows=await groupRequestRows(d1,user,groupRequestPrefixes(user,key));
  return rows.length?{status:'committed',count:rows.length}:null;
}

export async function saveGroupOvertime(d1,user,input) {
  const ids=input.personnelIds,prefixes=groupRequestPrefixes(user,input.requestKey);
  if(input.workType!=='overtime'||!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||!id.trim())||new Set(ids).size!==ids.length)fail('ثبت گروهی فقط برای اضافه‌کاری و پرسنل یکتا مجاز است.');
  const values=workValues(input),orderedIds=[...ids].sort(),people=[];
  for(const personnelId of orderedIds)people.push(await scopedPerson(d1,user,{...input,personnelId}));
  const [prefix]=prefixes,read=()=>groupRequestRows(d1,user,prefixes),receipt={status:'committed',count:orderedIds.length};
  const checkReplay=rows=>{
    if(rows.length!==orderedIds.length||!rows.every((row,index)=>matchesWork(row,user,orderedIds[index],values)))fail('شناسه ثبت گروهی با اطلاعات متفاوت تکرار شده است.',409);
  };
  const prior=await read();if(prior.length){checkReplay(prior);return receipt;}
  try {
    await d1.batch((await Promise.all(people.map((person,index)=>workInsertStatements(d1,user,person,prefix+index,values)))).flat());
  } catch(error) {
    if(String(error).includes('malformed JSON'))fail('دسترسی یا سابقه کارکرد هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
    if(!String(error).includes('UNIQUE constraint failed: personnel_work_records.request_key'))throw error;
    checkReplay(await read());
  }
  return receipt;
}

function workRevisionFence(d1,row) {
  return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM personnel_work_records
    WHERE ${revisionColumns.map(key=>key+'=?').join(' AND ')} AND ${revisionCount}=?
    AND COALESCE((SELECT status FROM personnel_work_approvals WHERE work_id=personnel_work_records.id),'registered')=?
    AND COALESCE((SELECT supervisor_user_id FROM personnel_work_approvals WHERE work_id=personnel_work_records.id),'')=?
    AND ${finalWorkReviewerSql}=?)
    THEN 1 ELSE json('PERSONNEL_WORK_CONFLICT') END`)
    .bind(...revisionColumns.map(key=>row[key]),Number(row.editCount||0),workStatus(row),row.supervisorUserId,row.finalUserId);
}

export async function updateWorkRecord(d1,user,input) {
  if(!canManageAllLeaves(user))fail('دسترسی ویرایش کارکرد فعال نیست.',403);
  const id=String(input.id||''),reason=String(input.reason||'').trim();
  if(reason.length<3||reason.length>1000)fail('دلیل ویرایش کارکرد را وارد کنید.');
  const before=await d1.prepare(`${workSelect} WHERE id=?`).bind(id).first();
  if(!before)fail('سابقه کارکرد پیدا نشد.',404);
  if(before.reviewClosed)fail('بررسی این درخواست تمام شده و ویرایش آن بسته است.',409);
  if(String(input.expectedRevision||'')!==workRevision(before))fail('سابقه کارکرد تغییر کرده است؛ فهرست را تازه کنید.',409);
  const {date,type,start,end,minutes,notes}=workValues(input),person=await scopedPerson(d1,user,input,before);
  const after={...workResponse(before),personnelId:person.id,personnelName:person.name,workType:type,workDate:date,startTime:start,endTime:end,minutes,notes};
  const termsChanged=person.id!==before.personnel_id||type!==before.work_type||date!==productionDateKey(before.work_date)||start!==before.start_time||end!==before.end_time;
  const routing=termsChanged?await hrSubmissionRouting(d1,user,person.id):null;
  if(routing){
    after.status=routing.status;
    after.rejectionReason='';after.supervisorUserId=routing.supervisorUserId;
  }
  delete after.revision;
  const statements=[
    leaveScopeFence(d1,user,person.scope,person.id,type),
    workScopeFence(d1,user,person,before),
    workRevisionFence(d1,before),
    d1.prepare('UPDATE personnel_work_records SET personnel_id=?,personnel_name=?,work_type=?,work_date=?,start_time=?,end_time=?,minutes=?,notes=? WHERE id=?').bind(person.id,person.name,type,date,start,end,minutes,notes,id),

  ];
  if(routing){
    statements.unshift(routing.fence);
    statements.push(workSubmissionApproval(d1,id,routing.status,routing.supervisorUserId));
    statements.push(workReviewNotice(d1,after,routing.status));
  }
  statements.push(d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'personnel','update_work','personnel_work',?,?,?,?,?,?)`).bind(crypto.randomUUID(),id,'ویرایش کارکرد: '+reason,JSON.stringify(workResponse(before)),JSON.stringify(after),user.id,user.displayName));
  if(termsChanged&&before.work_type==='overtime'&&workStatus(before)==='registered'){
    statements.push(...refreshWorkPayroll(d1,before.personnel_id,before.work_date));
  }
  try {await d1.batch(statements);}catch(error){if(String(error).includes('malformed JSON'))fail('سابقه کارکرد هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);throw error;}
}


async function checkOvertimeOverlap(d1,view){
  const overlapSql=`SELECT 1 FROM personnel_work_records w JOIN personnel_work_approvals a ON a.work_id=w.id
    WHERE w.personnel_id=? AND ${paddedDateSql('w.work_date')} IN (?,?) AND w.id<>? AND w.start_time<? AND w.end_time>?
      AND ${approvedOvertimeEvidenceSql}`;
  const gregorianDay=parseReportDate(view.workDate);
  if(!gregorianDay)fail('تاریخ درخواست کارکرد معتبر نیست.');
  const range=[view.personnelId,view.workDate,gregorianDay.replaceAll('-','/'),view.id,view.endTime,view.startTime];
  const check=async()=>{
    if(await d1.prepare(overlapSql+' LIMIT 1').bind(...range).first())
      fail('ساعت این درخواست با اضافه‌کاری تأییدشدهٔ همین فرد در همان روز هم‌پوشانی دارد.',409);
  };
  await check();
  return {check,fence:d1.prepare(`SELECT CASE WHEN NOT EXISTS(${overlapSql}) THEN 1 ELSE json('PERSONNEL_WORK_CONFLICT') END`).bind(...range)};
}

export async function adjustWorkReviewTime(d1,user,input) {
  const before=await d1.prepare(`${workSelect} WHERE id=?`).bind(String(input.id||'')).first();
  if(!before)fail('دسترسی اصلاح ساعت این درخواست فعال نیست.',403);
  const view={...workResponse(before),createdByUserId:before.created_by_user_id};
  const context=await leaveReviewContext(d1,user);
  if(!canAdjustHrTime(user.id,canReviewWork(context,user.id,view),view))fail('دسترسی اصلاح ساعت این درخواست فعال نیست.',403);
  if(input.expectedRevision!==view.revision)fail('درخواست تغییر کرده است؛ فهرست را تازه کنید.',409);
  const times=reviewTimeRange(input);
  if(!times)fail('فقط ساعت شروع و پایان معتبر را وارد کنید. پایان باید بعد از شروع باشد.');
  const overlap=await checkOvertimeOverlap(d1,{...view,...times});
  const statements=[workReviewAuthorityFence(d1,user,view),workRevisionFence(d1,before),overlap.fence,
    d1.prepare('UPDATE personnel_work_records SET start_time=?,end_time=?,minutes=? WHERE id=?')
      .bind(times.startTime,times.endTime,times.minutes,view.id),
    d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      VALUES(?,'personnel','adjust_work_time','personnel_work',?,'اصلاح ساعت اضافه‌کاری پیش از تأیید نهایی',?,?,?,?)`)
      .bind(crypto.randomUUID(),view.id,JSON.stringify({startTime:view.startTime,endTime:view.endTime,minutes:view.minutes}),JSON.stringify(times),user.id,user.displayName),
  ];
  try{await d1.batch(statements);}catch(error){
    if(String(error).includes('malformed JSON')){
      await overlap.check();
      fail('درخواست یا دسترسی هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
    }
    throw error;
  }
}

export async function decideWorkRecord(d1,user,input,reject=false){
  const id=String(input.id||''),reason=String(input.reason||'').trim();
  if(reject&&(!reason||reason.length>500))fail('دلیل رد درخواست را تا ۵۰۰ نویسه وارد کنید.');
  const before=await d1.prepare(`${workSelect} WHERE id=?`).bind(id).first();
  if(!before)fail('سابقه کارکرد پیدا نشد.',404);
  if(!['pending_supervisor','pending_manager'].includes(workStatus(before)))fail('این سابقه در انتظار بررسی نیست.');
  if(String(input.expectedRevision||'')!==workRevision(before))fail('سابقه کارکرد تغییر کرده است؛ فهرست را تازه کنید.',409);
  const view={...workResponse(before),createdByUserId:before.created_by_user_id};
  const context=await leaveReviewContext(d1,user);
  if(!canReviewWork(context,user.id,view))fail('دسترسی بررسی این درخواست فعال نیست.',403);
  const status=reject?'rejected':before.status==='pending_supervisor'?'pending_manager':'registered';
  const settleOvertime = status==='registered' && view.workType==='overtime';
  const workLabel=view.workType==='mission'?'مأموریت':'اضافه‌کاری';
  const overlap=settleOvertime?await checkOvertimeOverlap(d1,view):null;
  const statements=[
    workReviewAuthorityFence(d1,user,view),
    ...(overlap?[overlap.fence]:[]),
    workRevisionFence(d1,before),
    workDecisionStatement(d1,user,view,reject,reason),
    d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'personnel',?,'personnel_work',?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(),reject?'reject_work':'approve_work',id,(reject?'رد ':'تأیید ')+workLabel,JSON.stringify(workResponse(before)),JSON.stringify({...workResponse(before),status,rejectionReason:reason,...(before.status==='pending_manager'?{approvalPolicy:'factory-manager-v1'}:{})}),user.id,user.displayName),
    workReviewNotice(d1,view,status),
    ...(settleOvertime?refreshWorkPayroll(d1,view.personnelId,view.workDate,{enroll:true}):[]),
  ];
  try{await d1.batch(statements);}catch(error){
    if(String(error).includes('malformed JSON')){
      if(overlap)await overlap.check();
      fail('سابقه کارکرد هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.',409);
    }
    throw error;
  }
}

function requestWorkRow(before) {
  return {...workResponse(before),createdByUserId:before.created_by_user_id,finalUserId:before.finalUserId,personnelActive:before.personnelActive,supervisorApproved:Boolean(before.supervisorApproved)};
}

function workRequestAuthority(context,user,before,row,scope,allowRecord) {
  if(row.workType!=='overtime')return null;
  return requestEditAuthority(context,user,row,
    Boolean(allowRecord&&scope.canEdit&&canAccessLeavePerson(scope,row.personnelId)),Boolean(before.approvedOvertime));
}

function overtimeAmendmentFields(input) {
  const values=workValues({...input,workType:'overtime'});
  return {workDate:values.date,startTime:values.start,endTime:values.end,minutes:values.minutes,notes:values.notes};
}

function overtimeChange(d1,id,fields) {
  return d1.prepare('UPDATE personnel_work_records SET work_date=?,start_time=?,end_time=?,minutes=?,notes=? WHERE id=?')
    .bind(fields.workDate,fields.startTime,fields.endTime,fields.minutes,fields.notes,id);
}

async function overtimeAmendmentPayroll(d1,row,fields) {
  const oldPeriod=reportDate(row.workDate).slice(0,7),newPeriod=reportDate(fields.workDate).slice(0,7);
  if(oldPeriod===newPeriod&&row.minutes===fields.minutes)return {fences:[],settlement:[]};
  const guardedPayroll=`SELECT 1 FROM payroll_entries p LEFT JOIN payroll_overtime_sources s ON s.entry_id=p.id
    WHERE p.personnel_id=? AND p.period_label IN (?,?) AND s.monthly_base_rial IS NULL
      AND (p.overtime_minutes<>0 OR p.overtime_amount<>0)`;
  const args=[row.personnelId,oldPeriod,newPeriod];
  if(await d1.prepare(guardedPayroll).bind(...args).first())
    throw new HrRequestEditError('مبنای محاسبهٔ حقوق یکی از دوره‌ها مشخص نیست. اصلاح اضافه‌کاری به بررسی حقوق نیاز دارد.',409);
  return {
    fences:[d1.prepare(`SELECT CASE WHEN NOT EXISTS(${guardedPayroll}) THEN 1 ELSE json('HR_EDIT_CONFLICT') END`).bind(...args)],
    settlement:[
      ...refreshWorkPayroll(d1,row.personnelId,fields.workDate,{enroll:true}),
      ...(oldPeriod!==newPeriod?refreshWorkPayroll(d1,row.personnelId,row.workDate):[]),
    ],
  };
}

export async function editOvertimeRequest(d1,user,input,allowRecord) {
  const before=await d1.prepare(`${workSelect} WHERE id=?`).bind(String(input.id||'')).first();
  if(!before||before.work_type!=='overtime')throw new HrRequestEditError('دسترسی اصلاح این درخواست فعال نیست.',403);
  const context=await leaveReviewContext(d1,user);
  const row=requestWorkRow(before);
  const finalReviewerFence=d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM personnel_work_records
    WHERE id=? AND ${finalWorkReviewerSql}=? AND ${approvedWorkSql})
    THEN 1 ELSE json('HR_EDIT_CONFLICT') END`).bind(row.id,row.finalUserId);
  const revisionFence=workRevisionFence(d1,before);
  if(input.action!=='edit-overtime-request'){
    if(!before.approvedOvertime)throw editConflict();
    await decideHrAmendment(d1,user,context,{kind:'overtime',row,revision:row.revision,input,revisionFence,
      apply:async inputFields=>{
        const fields=overtimeAmendmentFields(inputFields);
        const overlap=await checkOvertimeOverlap(d1,{...row,...fields});
        const payroll=await overtimeAmendmentPayroll(d1,row,fields);
        return {before:row,after:{...row,...fields},fences:[finalReviewerFence,overlap.fence,...payroll.fences],
          statements:[overtimeChange(d1,row.id,fields),workDecisionStatement(d1,user,{...row,status:'pending_manager'},false,'')],
          settlement:payroll.settlement};
      },
    });
    return;
  }
  const scope=await resolveLeaveAccess(d1,user,true,'overtime');
  const authority=workRequestAuthority(context,user,before,row,scope,allowRecord);
  if(!authority)throw new HrRequestEditError('دسترسی اصلاح این درخواست فعال نیست.',403);
  const reason=requestEditReason(input,['workDate','startTime','endTime','notes'],Boolean(before.approvedOvertime));
  if(input.expectedRevision!==row.revision)throw editConflict();
  const fields=overtimeAmendmentFields(input);
  const changedTerms=row.workDate!==fields.workDate||row.startTime!==fields.startTime||row.endTime!==fields.endTime;
  const overlap=await checkOvertimeOverlap(d1,{...row,...fields});
  const actorFence=authority==='creator'?leaveScopeFence(d1,user,scope,row.personnelId,'overtime')
    :workReviewAuthorityFence(d1,user,{...row,status:authority});
  const fences=[activeHrEditActorFence(d1,user,row.personnelId),actorFence,revisionFence,overlap.fence];
  if(before.approvedOvertime){
    if(!changedTerms&&row.notes===fields.notes)throw new HrRequestEditError('مقدار تازه‌ای برای اصلاح وارد نشده است.');
    const payroll=await overtimeAmendmentPayroll(d1,row,fields);
    await submitHrAmendment(d1,user,{kind:'overtime',row,revision:row.revision,fields,reason,
      fences:[...fences,finalReviewerFence,...payroll.fences]});
    return;
  }
  // An existing supervisor decision does not approve hours the supervisor never saw.
  const routing=changedTerms&&row.supervisorUserId?await hrSubmissionRouting(d1,{id:''},row.personnelId):null;
  const after={...row,...fields,status:routing?.status??row.status};
  await runHrEdit(d1,[...fences,...(routing?[routing.fence]:[]),overtimeChange(d1,row.id,fields),
    ...(routing?[workSubmissionApproval(d1,row.id,routing.status,''),workReviewNotice(d1,after,routing.status)]:[]),
    requestEditAudit(d1,user,'overtime',row.id,'edit_overtime_request','ویرایش درخواست اضافه‌کاری',row,{...after,reason}),
  ]);
}
