/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
import {inputNumber,latinDigits} from '../../lib/locale-format.mjs';
import {jalaliMonthDays,isValidJalaliDate,paddedDateSql} from '../../lib/production-period.mjs';
import {importRowWindow,ATTENDANCE_IMPORT_ROW_LIMIT,PAYROLL_IMPORT_ROW_LIMIT} from '../../lib/import-row-window.mjs';
import {operationalPage,operationalLimit,pageRows} from "../../lib/operational-pagination.mjs";
import {approvedOvertimeMinutesSql,monthlyOvertimeBase,payrollSourceStatements} from "../../lib/payroll-overtime.mjs";
import {mergePayrollImport} from "../../lib/payroll-input-template.mjs";
import {payrollImportReceiptDetail} from '../../lib/payroll-import-receipt.mjs';
import {maskPersonnelIban,isMaskedPersonnelBank} from "../../lib/personnel-bank.mjs";
import {ensureReportPenaltySchema,penaltyJalaliDate,reportPenaltyAmount,reportPenaltyFence,reportPenaltyData,prepareLeavePenaltyRelief} from '../../lib/daily-report-penalties.mjs';
import {canRecordPersonnelWork,workRecordData,saveWorkRecord,saveGroupOvertime,readGroupOvertimeReceipt,updateWorkRecord,adjustWorkReviewTime,decideWorkRecord,editOvertimeRequest,PersonnelWorkError} from '../../lib/personnel-work.mjs';
import { getD1 } from "../../../db";
import { hasRolePermission, requireRolePermission, requireSessionUser } from "../../../db/auth";
import * as audit from "../../../db/audit";
import { authoritativePersonnel, personnelAssemblyEligible } from "../../../db/personnel-source.mjs";
import { findPersonnelIdentityMatch,resolveAttendanceIdentity,normalizePersonnelIdentity } from "../../lib/personnel-identity.mjs";
import { sortPersonnel, leaveBalance, leaveRevision, LEAVE_DAY_MINUTES } from "../../lib/payroll-leave.mjs";
import {ensureLeaveEntitlementSchema,prepareLeaveAllocation,leaveEntitlementSummary} from "../../lib/leave-entitlement.mjs";
import {manualAttendanceImportFence,decorateManualAttendance} from "../../lib/manual-attendance.mjs";

import {leavePending,leaveSupervisors,leaveReviewContext,canReviewLeave,leaveApprovalFields,leaveEditCountSql,finalLeaveReviewerSql,leaveReviewAuthorityFence,leaveDecisionStatement,saveLeaveSupervisor,leaveReviewNotice,hrSubmissionRouting} from "../../lib/leave-approval.mjs";
import {
  activeHrEditActorFence,amendmentReviewer,amendmentView,decideHrAmendment,editConflict,HrRequestEditError,latestHrAmendments,
  requestEditAudit,requestEditAuthority,requestEditReason,runHrEdit,submitHrAmendment,
} from '../../lib/hr-request-amendments.mjs';
import {archiveOrgPosition,ensureHrPositions,hrOrgSchemaStatements,orgTreeData,personnelSupervisionData,savePersonnelSupervision,saveOrgNode,saveOrgPosition,savePositionGrants} from "../../lib/hr-org.mjs";
import {bindHrTeam,canRegisterForHrTeamSql,hrTeamPersonnelIds} from "../../lib/hr-position-tree.mjs";
import {previewChart,applyChart,readChart,editPublishedSlot,ownPublishedTitles,publishedAccountTitles} from '../../lib/org-chart-publication.mjs';
import {reportDate} from '../../lib/management-report-filters.mjs';
import {canAdjustHrTime,factoryManagerAccountId,ownerAccountId,reviewTimeRange} from '../../lib/factory-hr-approval.mjs';
import { advanceRevision } from "../../lib/payroll-advance.mjs";
import { parseIntegerInput } from "../../lib/integer-input.mjs";

import { canManageAllLeaves, hasAllPersonnelHrScope, resolveLeaveAccess, canAccessLeavePerson, leaveRegistrationAccess, leaveRegistrationFence, scopeLeaveResponse, payrollLeaveWriteValues, attendanceLeaveWriteValues, isPrivateLeaveStatus, newHrRecordNotification } from "../../lib/leave-access.mjs";

const {writeAudit} = audit;
const personnelSeeds = authoritativePersonnel;
const attendanceReportColumns = {
  weekday: "weekday", firstIn: "first_in", lastOut: "last_out",
  workedMinutes: "worked_minutes", overtimeMinutes: "overtime_minutes", undertimeMinutes: "undertime_minutes",
  delayMinutes: "delay_minutes", earlyLeaveMinutes: "early_leave_minutes",
};
const privateAttendanceStatusSql=["مرخصی","استعلاجی","استحقاقی","تشویقی","غیبت","leave","sick","absence"].map(value=>`lower(attendance_records.status) LIKE '%${value}%'`).join(" OR ");

async function leaveGrants(user: Awaited<ReturnType<typeof requireSessionUser>>) {
  const payrollRecord=await hasRolePermission(user,"payroll","record");
  const canCreate=payrollRecord||await hasRolePermission(user,"leave","record");
  const canUpdate=(!hasAllPersonnelHrScope(user)||canManageAllLeaves(user))&&(payrollRecord||await hasRolePermission(user,"payroll","edit")||await hasRolePermission(user,"leave","edit"));
  const canView=payrollRecord||await hasRolePermission(user,"leave","view")||await hasRolePermission(user,"payroll","view");
  return {canView,canCreate,canUpdate};
}

async function leaveAccess(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>, grants?:Awaited<ReturnType<typeof leaveGrants>>, managed=false) {
  const {canView,canCreate,canUpdate}=grants??await leaveGrants(user);
  const canWrite=canCreate||canUpdate;
  const read=await resolveLeaveAccess(d1,canView?user:undefined,canWrite,managed?'managed-leave':'leave');
  const registration=canWrite?await resolveLeaveAccess(d1,user,true,'leave-registration'):read;
  const write=leaveRegistrationAccess(registration,canCreate&&registration.canEdit,user);
  const editWrite=leaveRegistrationAccess(registration,canUpdate&&registration.canEdit,user,false);
  const correctionTeamIds=canView&&write.canEdit?(write.all?await hrTeamPersonnelIds(d1,user.id):write.teamIds):[];
  return {...read,write,editWrite,correctionTeamIds,canManageEntitlements:canManageAllLeaves(user),canCreate:write.canEdit,canUpdate:editWrite.canEdit,
    writeScope:{all:write.all,personnelIds:write.personnelIds},editScope:{all:editWrite.all,personnelIds:editWrite.personnelIds}};
}

async function canEditPersonnelSupervision(user: Awaited<ReturnType<typeof requireSessionUser>>) {
  return await hasRolePermission(user,'payroll','edit') &&
    await hasRolePermission(user,'org-chart','view') && await hasRolePermission(user,'org-chart','edit');
}
function number(payload: Record<string, unknown>, key: string) {
  return Math.max(0, inputNumber(payload[key]) || 0);
}

function integer(payload: Record<string, unknown>, key: string) {
  return Math.max(0, Math.trunc(inputNumber(payload[key]) || 0));
}

function text(payload: Record<string, unknown>, key: string) {
  const value=String(payload[key] ?? "").trim();
  return /(?:Date|Time)$|^(?:periodLabel|firstDeductionPeriod)$/.test(key)?latinDigits(value):value;
}

const persianDateFormatter = new Intl.DateTimeFormat("en-US-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "UTC",
});

function jalaliParts(date: Date) {
  const parts = persianDateFormatter.formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: value("year"), month: value("month"), day: value("day") };
}

function toJalaliString(date: Date) {
  const { year, month, day } = jalaliParts(date);
  return `${year}/${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

function findGregorianDate(value: string) {
  const match = value.match(/^(1[34]\d{2})\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/);
  if (!match) return null;
  const [, rawYear, rawMonth, rawDay] = match;
  const year = Number(rawYear); const month = Number(rawMonth); const day = Number(rawDay);
  const start = Date.UTC(year + 621, 2, 1);
  for (let offset = 0; offset < 430; offset += 1) {
    const candidate = new Date(start + offset * 86_400_000);
    const parts = jalaliParts(candidate);
    if (parts.year === year && parts.month === month && parts.day === day) return candidate;
  }
  return null;
}

function enumerateJalaliRange(startValue: string, endValue: string) {
  const start = findGregorianDate(startValue); const end = findGregorianDate(endValue);
  if (!start || !end || end.getTime() < start.getTime()) return [];
  const result: string[] = [];
  for (let stamp = start.getTime(); stamp <= end.getTime() && result.length <= 366; stamp += 86_400_000) {
    result.push(toJalaliString(new Date(stamp)));
  }
  return result.length <= 366 ? result : [];
}

type LeaveDecisionRow = {
  id:string;
  personnelId:string;
  personnelName:string;
  personnelActive:number;
  leaveType:string;
  leaveCategory:string;
  leaveDate:string;
  leaveEndDate:string;
  durationDays:number;
  coveredDates:string;
  startTime:string;
  endTime:string;
  minutes:number;
  notes:string;
  status:string;
  createdByName:string;
  createdAt:string;
  createdByUserId:string;
  supervisorUserId:string;
  supervisorApproved:number;
  finalUserId:string;
  editCount:number;
  rejectionReason:string;
  hasSupervisor:number;
  reviewClosed:number;
};

// Registered rows without an approval are historical entries maintained by HR.
const closedLeaveReviewSql=`(leave_category<>'absence' AND (status='rejected' OR
  (status='registered' AND EXISTS(SELECT 1 FROM personnel_leave_approvals r
    WHERE r.leave_id=personnel_leaves.id AND r.final_user_id<>''))))`;

function approvedLeave(row:LeaveDecisionRow) {
  return row.leaveCategory!=='absence'&&row.status==='registered'&&Boolean(row.finalUserId);
}
function leaveRequestEditAuthority(
  review:Awaited<ReturnType<typeof leaveReviewContext>>,user:Awaited<ReturnType<typeof requireSessionUser>>,
  row:LeaveDecisionRow,access:Awaited<ReturnType<typeof leaveAccess>>,
) {
  if(row.leaveCategory==='absence')return null;
  return requestEditAuthority(review,user,row,access.write.canEdit&&canAccessLeavePerson(access.write,row.personnelId),approvedLeave(row));
}

const leaveRequestColumns=`id,personnel_id as personnelId,personnel_name as personnelName,leave_type as leaveType,
  leave_category as leaveCategory,leave_date as leaveDate,COALESCE(NULLIF(leave_end_date,''),leave_date) as leaveEndDate,
  duration_days as durationDays,covered_dates as coveredDates,start_time as startTime,end_time as endTime,minutes,notes,status,
  created_by_name as createdByName,created_at as createdAt,created_by_user_id as createdByUserId,
  EXISTS(SELECT 1 FROM personnel p WHERE p.id=personnel_leaves.personnel_id AND p.is_active=1) AS personnelActive,
  ${closedLeaveReviewSql} AS reviewClosed,${leaveApprovalFields}`;

const leaveAllocationColumns=`(SELECT annual_minutes FROM personnel_leave_allocations a WHERE a.leave_id=personnel_leaves.id) AS annualMinutes,
  (SELECT unpaid_minutes FROM personnel_leave_allocations a WHERE a.leave_id=personnel_leaves.id) AS unpaidMinutes`;

function leaveRevisionFence(d1:D1Database,before:LeaveDecisionRow) {
  return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM personnel_leaves WHERE id=?
    AND personnel_id=? AND personnel_name=? AND leave_type=? AND leave_category=? AND leave_date=?
    AND COALESCE(NULLIF(leave_end_date,''),leave_date)=? AND duration_days=? AND covered_dates=?
    AND start_time=? AND end_time=? AND minutes=? AND notes=? AND status=?
    AND created_by_user_id=? AND ${leaveEditCountSql}=? AND ${finalLeaveReviewerSql}=?
    AND COALESCE((SELECT supervisor_user_id FROM personnel_leave_approvals WHERE leave_id=personnel_leaves.id),'')=?)
    THEN 1 ELSE json('LEAVE_CONFLICT') END`)
    .bind(before.id,before.personnelId,before.personnelName,before.leaveType,before.leaveCategory,before.leaveDate,before.leaveEndDate,
      before.durationDays,before.coveredDates,before.startTime,before.endTime,before.minutes,before.notes,before.status,
      before.createdByUserId,before.editCount,before.finalUserId,before.supervisorUserId);
}

function correctableAbsence(row:Partial<Record<'leaveCategory'|'leaveType'|'status'|'leaveDate'|'leaveEndDate',unknown>>) {
  return row.leaveCategory==='absence'&&row.status==='registered'&&row.leaveDate===row.leaveEndDate&&
    typeof row.leaveDate==='string'&&isValidJalaliDate(row.leaveDate)&&(row.leaveType==='daily'||row.leaveType==='hourly');
}

function leaveOverlap(leave:{id:string;personnelId:string;leaveType:string;leaveDate:string;leaveEndDate:string;startTime:string;endTime:string},includePending=false) {
  const {id,personnelId,leaveType,leaveDate,leaveEndDate,startTime,endTime}=leave;
  const start=paddedDateSql('leave_date'),end=paddedDateSql("COALESCE(NULLIF(leave_end_date,''),leave_date)");
  const from=reportDate(leaveDate),to=reportDate(leaveEndDate);
  if(!from||!to)throw Error('LEAVE_CONFLICT');
  return {sql:`personnel_id=? AND ${includePending?"status IN ('registered','pending_supervisor','pending_manager')":"status='registered'"} AND id!=? AND
    ((leave_type='daily' AND NOT (${end}<? OR ${start}>?))
    OR (leave_type='hourly' AND ${start} BETWEEN ? AND ? AND (?='daily' OR (start_time<? AND end_time>?))))`,
    args:[personnelId,id,from,to,from,to,leaveType,endTime,startTime]};
}



function leaveTerms(payload:Record<string,unknown>,before?:LeaveDecisionRow|null) {
  const leaveCategory=text(payload,'leaveCategory')||'annual';
  const leaveType=text(payload,'leaveType'),leaveDate=text(payload,'leaveDate');
  if(!['annual','sick','incentive','absence'].includes(leaveCategory))throw new HrRequestEditError('نوع مرخصی معتبر نیست.');
  if(!['daily','hourly'].includes(leaveType)||!leaveDate)throw new HrRequestEditError('نوع و تاریخ مرخصی معتبر الزامی است.');
  if(before&&before.leaveCategory!==leaveCategory&&(before.leaveCategory==='absence'||leaveCategory==='absence'))
    throw new HrRequestEditError('برای ثبت نوع دیگر، درخواست تازه ایجاد کنید.');
  const startTime=leaveType==='hourly'?text(payload,'startTime'):'';
  const endTime=leaveType==='hourly'?text(payload,'endTime'):'';
  const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
  if(leaveType==='hourly'&&(!clock.test(startTime)||!clock.test(endTime)||endTime<=startTime))
    throw new HrRequestEditError('برای مرخصی ساعتی، ساعت شروع و پایان معتبر وارد کنید.');
  const toMinutes=(value:string)=>{const [hour,minute]=value.split(':').map(Number);return hour*60+minute;};
  const minutes=leaveType==='hourly'?toMinutes(endTime)-toMinutes(startTime):0;
  const leaveEndDate=leaveType==='daily'?text(payload,'leaveEndDate')||leaveDate:leaveDate;
  const dates=enumerateJalaliRange(leaveDate,leaveEndDate);
  if(!dates.length)throw new HrRequestEditError('بازه تاریخ مرخصی معتبر نیست یا بیشتر از ۳۶۶ روز است.');
  return {leaveType,leaveCategory,leaveDate,leaveEndDate,startTime,endTime,minutes,durationDays:dates.length,
    coveredDates:JSON.stringify(dates),notes:text(payload,'notes')};
}
type LeaveTerms=ReturnType<typeof leaveTerms>;
function sameLeaveTerms(before:LeaveDecisionRow,after:LeaveTerms) {
  return before.leaveCategory===after.leaveCategory&&before.leaveType===after.leaveType&&
    before.leaveDate===after.leaveDate&&before.leaveEndDate===after.leaveEndDate&&before.startTime===after.startTime&&before.endTime===after.endTime;
}
async function leaveOverlapFence(d1:D1Database,row:LeaveDecisionRow) {
  const overlap=leaveOverlap(row);
  if(await d1.prepare(`SELECT 1 FROM personnel_leaves WHERE ${overlap.sql} LIMIT 1`).bind(...overlap.args).first())
    throw new HrRequestEditError('زمان یا تاریخ این مرخصی با سابقه دیگری تداخل دارد.',409);
  return d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM personnel_leaves WHERE ${overlap.sql})
    THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(...overlap.args);
}
function leaveChange(d1:D1Database,id:string,fields:LeaveTerms,status:string) {
  return d1.prepare(`UPDATE personnel_leaves SET leave_category=?,leave_type=?,leave_date=?,leave_end_date=?,
    start_time=?,end_time=?,minutes=?,duration_days=?,covered_dates=?,notes=?,status=? WHERE id=?`)
    .bind(fields.leaveCategory,fields.leaveType,fields.leaveDate,fields.leaveEndDate,fields.startTime,fields.endTime,
      fields.minutes,fields.durationDays,fields.coveredDates,fields.notes,status,id);
}
async function leaveReliefChangeFence(d1:D1Database,before:LeaveDecisionRow,after:LeaveTerms) {
  if(before.leaveType!=='daily')return [];
  const retained=new Set(after.leaveType==='daily'?JSON.parse(after.coveredDates) as string[]:[]);
  const removed=new Set(enumerateJalaliRange(before.leaveDate,before.leaveEndDate).filter(day=>!retained.has(day)));
  if(!removed.size)return [];
  // The scheduler already excused these obligations. It cannot safely restore them here.
  const postedSql=`SELECT report_date AS reportDate FROM daily_report_penalties WHERE personnel_id=? AND status='excused_leave'
    UNION SELECT b.report_date FROM daily_report_breaches b JOIN daily_report_penalty_links l ON l.user_id=b.user_id
      WHERE l.personnel_id=? AND b.status='excused_leave'`;
  const args=[before.personnelId,before.personnelId];
  const posted=(await d1.prepare(postedSql).bind(...args).all<{reportDate:string}>()).results;
  if(posted.some(row=>removed.has(penaltyJalaliDate(row.reportDate))))
    throw new HrRequestEditError('برای یکی از روزهای قبلی، معافیت گزارش روزانه اعمال شده است. اصلاح به بررسی حقوق نیاز دارد.',409);
  // Detect an excusal written between the check and the amendment decision.
  const postedDays=posted.map(row=>row.reportDate);
  return [d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM (${postedSql}) WHERE reportDate NOT IN
    (SELECT value FROM json_each(?))) THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(...args,JSON.stringify(postedDays))];
}

async function editLeaveRequest(
  d1:D1Database,user:Awaited<ReturnType<typeof requireSessionUser>>,access:Awaited<ReturnType<typeof leaveAccess>>,
  payload:Record<string,unknown>,action:string,
) {
  const before=await d1.prepare(`SELECT ${leaveRequestColumns} FROM personnel_leaves WHERE id=?`)
    .bind(text(payload,'id')).first<LeaveDecisionRow>();
  if(!before||before.leaveCategory==='absence')throw new HrRequestEditError('دسترسی اصلاح این درخواست فعال نیست.',403);
  const review=await leaveReviewContext(d1,user);
  const revision=leaveRevision(before),revisionFence=leaveRevisionFence(d1,before);
  if(action!=='edit-leave-request'){
    if(!approvedLeave(before))throw editConflict();
    await decideHrAmendment(d1,user,review,{kind:'leave',row:before,revision,input:{...payload,action},revisionFence,
      apply:async (inputFields:Record<string,unknown>)=>{
        const fields=leaveTerms(inputFields,before);
        const after={...before,...fields};
        const overlap=await leaveOverlapFence(d1,after);
        const reliefFence=await leaveReliefChangeFence(d1,before,after);
        const allocation=await prepareLeaveAllocation(d1,{before,after});
        const previous=await d1.prepare('SELECT * FROM personnel_leave_allocations WHERE leave_id=?').bind(before.id).first();
        return {
          before:{...before,allocation:previous},after:{...after,allocation:allocation.allocation},
          fences:[overlap,...reliefFence,...allocation.fences],
          statements:[leaveChange(d1,before.id,fields,'registered'),
            leaveDecisionStatement(d1,user,{...before,status:'pending_manager'},false,''),...allocation.statements],
          settlement:await prepareLeavePenaltyRelief(d1,after),
        };
      },
    });
    return;
  }
  const authority=leaveRequestEditAuthority(review,user,before,access);
  if(!authority)throw new HrRequestEditError('دسترسی اصلاح این درخواست فعال نیست.',403);
  const reason=requestEditReason(payload,['leaveType','leaveCategory','leaveDate','leaveEndDate','startTime','endTime','notes'],approvedLeave(before));
  if(text(payload,'expectedRevision')!==revision)throw editConflict();
  const fields=leaveTerms({...payload,leaveCategory:text(payload,'leaveCategory')||before.leaveCategory},before);
  const after={...before,...fields};
  const overlap=await leaveOverlapFence(d1,after);
  const actorFence=authority==='creator'?leaveRegistrationFence(d1,user,access.write,before.personnelId)
    :leaveReviewAuthorityFence(d1,user,{...before,status:authority});
  const fences=[activeHrEditActorFence(d1,user,before.personnelId),actorFence,revisionFence,overlap];
  const changedTerms=!sameLeaveTerms(before,fields);
  if(approvedLeave(before)){
    if(!changedTerms&&before.notes===fields.notes)throw new HrRequestEditError('مقدار تازه‌ای برای اصلاح وارد نشده است.');
    const reliefFence=await leaveReliefChangeFence(d1,before,fields);
    await submitHrAmendment(d1,user,{kind:'leave',row:before,revision,fields,reason,fences:[...fences,...reliefFence]});
    return;
  }
  const routing=changedTerms&&before.supervisorUserId?await hrSubmissionRouting(d1,{id:''},before.personnelId):null;
  after.status=routing?.status??before.status;
  await runHrEdit(d1,[...fences,...(routing?[routing.fence]:[]),leaveChange(d1,before.id,fields,after.status),
    ...(routing?[d1.prepare('DELETE FROM personnel_leave_approvals WHERE leave_id=?').bind(before.id),leaveReviewNotice(d1,after,after.status)]:[]),
    requestEditAudit(d1,user,'leave',before.id,'edit_leave_request','ویرایش درخواست مرخصی',before,{...after,reason}),
  ]);
}

function payrollTotalsForPerson(payload: Record<string, unknown>, person: { agreedSalary?: number; serviceRoute?: string }, periodLabel: string) {
  const daysInMonth = jalaliMonthDays(periodLabel);
  const workDays = number(payload, "workDays");
  const agreedSalary = Number(person.agreedSalary || 0);
  const baseSalary = agreedSalary > 0
    ? Math.round(agreedSalary * Math.min(workDays, daysInMonth) / daysInMonth)
    : number(payload, "baseSalary");
  const serviceCost = person.serviceRoute ? number(payload, "serviceDriverCost") : 0;
  const grossPay = baseSalary + number(payload, "overtimeAmount") + number(payload, "performanceReward") + number(payload, "otherEarnings") + serviceCost;
  const totalDeductions = number(payload, "undertimeAmount") + number(payload, "lunchCost") + number(payload, "disciplinaryFine") + number(payload, "performanceFine") + number(payload, "advanceDeduction") + number(payload, "insuranceDeduction") + number(payload, "taxDeduction") + number(payload, "otherDeductions");
  return { baseSalary, serviceCost, grossPay, totalDeductions, netPay: Math.max(0, grossPay - totalDeductions) };
}

function shiftSchema(d1:D1Database){
  return [
    d1.prepare(`CREATE TABLE IF NOT EXISTS work_shifts (
      id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
      break_minutes INTEGER NOT NULL DEFAULT 90, is_active INTEGER NOT NULL DEFAULT 1, created_by_user_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`INSERT OR IGNORE INTO work_shifts
      (id, code, name, start_time, end_time, break_minutes, created_by_user_id)
      VALUES ('SHIFT-1', '1', 'شیفت ۱', '07:00', '17:00', 90, 'system')`),
  ];
}

async function ensureShiftSchema(){
  const d1=getD1();
  await d1.batch(shiftSchema(d1));
  return d1;
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.prepare("CREATE TABLE IF NOT EXISTS personnel_work_records(id TEXT PRIMARY KEY NOT NULL,personnel_id TEXT NOT NULL,personnel_name TEXT NOT NULL,work_type TEXT NOT NULL CHECK(work_type IN ('overtime','mission')),work_date TEXT NOT NULL,start_time TEXT NOT NULL,end_time TEXT NOT NULL,minutes INTEGER NOT NULL CHECK(minutes>0),notes TEXT NOT NULL,request_key TEXT NOT NULL UNIQUE,created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS personnel (
      id TEXT PRIMARY KEY NOT NULL, personnel_no TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'مونتاژ', job_title TEXT NOT NULL DEFAULT 'اپراتور', mobile TEXT NOT NULL DEFAULT '', agreed_salary REAL NOT NULL DEFAULT 0,
      default_shift_id TEXT NOT NULL DEFAULT 'SHIFT-1', service_route TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_personnel_department_active ON personnel(department, is_active, full_name)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS payroll_entries (
      id TEXT PRIMARY KEY NOT NULL, period_label TEXT NOT NULL, personnel_id TEXT NOT NULL, personnel_name TEXT NOT NULL,
      work_days REAL NOT NULL DEFAULT 0, reported_leave_days REAL NOT NULL DEFAULT 0,
      reported_leave_minutes INTEGER NOT NULL DEFAULT 0, total_leave_used_text TEXT NOT NULL DEFAULT '', base_salary REAL NOT NULL DEFAULT 0,
      overtime_minutes INTEGER NOT NULL DEFAULT 0, overtime_amount REAL NOT NULL DEFAULT 0,
      undertime_minutes INTEGER NOT NULL DEFAULT 0, undertime_amount REAL NOT NULL DEFAULT 0,
      lunch_cost REAL NOT NULL DEFAULT 0, disciplinary_fine REAL NOT NULL DEFAULT 0, performance_fine REAL NOT NULL DEFAULT 0,
      performance_reward REAL NOT NULL DEFAULT 0,
      advance_deduction REAL NOT NULL DEFAULT 0, advance_sequence INTEGER NOT NULL DEFAULT 0,
      insurance_deduction REAL NOT NULL DEFAULT 0, tax_deduction REAL NOT NULL DEFAULT 0,
      other_earnings REAL NOT NULL DEFAULT 0, other_deductions REAL NOT NULL DEFAULT 0,
      service_driver_cost REAL NOT NULL DEFAULT 0, gross_pay REAL NOT NULL DEFAULT 0,
      total_deductions REAL NOT NULL DEFAULT 0, net_pay REAL NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(period_label, personnel_id))`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_payroll_period_created ON payroll_entries(period_label, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS attendance_records (
      id TEXT PRIMARY KEY NOT NULL, personnel_id TEXT NOT NULL DEFAULT '', personnel_name TEXT NOT NULL DEFAULT '', device_code TEXT NOT NULL DEFAULT '',
      work_date TEXT NOT NULL, weekday TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', first_in TEXT NOT NULL DEFAULT '', last_out TEXT NOT NULL DEFAULT '',
      worked_minutes INTEGER NOT NULL DEFAULT 0, overtime_minutes INTEGER NOT NULL DEFAULT 0, undertime_minutes INTEGER NOT NULL DEFAULT 0,
      delay_minutes INTEGER NOT NULL DEFAULT 0, early_leave_minutes INTEGER NOT NULL DEFAULT 0, hourly_leave_minutes INTEGER NOT NULL DEFAULT 0,
      source_file TEXT NOT NULL DEFAULT '', created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(device_code, work_date))`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_attendance_period_person ON attendance_records(work_date, personnel_id, device_code)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS personnel_leaves (
      id TEXT PRIMARY KEY NOT NULL, personnel_id TEXT NOT NULL, personnel_name TEXT NOT NULL,
      leave_type TEXT NOT NULL, leave_date TEXT NOT NULL, leave_end_date TEXT NOT NULL DEFAULT '', duration_days INTEGER NOT NULL DEFAULT 1,
      covered_dates TEXT NOT NULL DEFAULT '[]', start_time TEXT NOT NULL DEFAULT '', end_time TEXT NOT NULL DEFAULT '',
      minutes INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'registered',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_personnel_leaves_date_person ON personnel_leaves(leave_date DESC, personnel_id)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS payroll_advances (
      id TEXT PRIMARY KEY NOT NULL, advance_no TEXT NOT NULL UNIQUE, personnel_id TEXT NOT NULL, personnel_name TEXT NOT NULL,
      request_date TEXT NOT NULL, amount REAL NOT NULL, installment_count INTEGER NOT NULL DEFAULT 1,
      installment_amount REAL NOT NULL DEFAULT 0, first_deduction_period TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '', created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_payroll_advances_person_status ON payroll_advances(personnel_id, status, request_date DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS payroll_import_batches (
      id TEXT PRIMARY KEY NOT NULL, import_type TEXT NOT NULL, period_label TEXT NOT NULL DEFAULT '', source_file TEXT NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0, matched_rows INTEGER NOT NULL DEFAULT 0, unmatched_rows INTEGER NOT NULL DEFAULT 0,
      detail_json TEXT NOT NULL DEFAULT '[]', created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_payroll_import_batches_created ON payroll_import_batches(created_at DESC)"),
    ...shiftSchema(d1),
  ]);
  const personnelColumns = await d1.prepare("PRAGMA table_info(personnel)").all<{ name: string }>();
  const existingColumns = new Set(personnelColumns.results.map((column) => column.name));
  const profileColumns: Array<[string, string]> = [
    ["employment_start_date", "ALTER TABLE personnel ADD COLUMN employment_start_date TEXT NOT NULL DEFAULT ''"],
    ["marital_status", "ALTER TABLE personnel ADD COLUMN marital_status TEXT NOT NULL DEFAULT ''"],
    ["children_count", "ALTER TABLE personnel ADD COLUMN children_count INTEGER NOT NULL DEFAULT 0"],
    ["children_status", "ALTER TABLE personnel ADD COLUMN children_status TEXT NOT NULL DEFAULT ''"],
    ["insurance_history", "ALTER TABLE personnel ADD COLUMN insurance_history TEXT NOT NULL DEFAULT ''"],
    ["bank_name", "ALTER TABLE personnel ADD COLUMN bank_name TEXT NOT NULL DEFAULT ''"],
    ["card_no", "ALTER TABLE personnel ADD COLUMN card_no TEXT NOT NULL DEFAULT ''"],
    ["iban", "ALTER TABLE personnel ADD COLUMN iban TEXT NOT NULL DEFAULT ''"],
    ["account_holder_name", "ALTER TABLE personnel ADD COLUMN account_holder_name TEXT NOT NULL DEFAULT ''"],
    ["agreed_salary", "ALTER TABLE personnel ADD COLUMN agreed_salary REAL NOT NULL DEFAULT 0"],
  ];
  const missingProfileColumns = profileColumns.filter(([name]) => !existingColumns.has(name));
  if (missingProfileColumns.length) await d1.batch(missingProfileColumns.map(([, statement]) => d1.prepare(statement)));
  const leaveColumns = await d1.prepare("PRAGMA table_info(personnel_leaves)").all<{ name: string }>();
  const existingLeaveColumns = new Set(leaveColumns.results.map((column) => column.name));
  const leaveRangeColumns: Array<[string, string]> = [
    ["leave_end_date", "ALTER TABLE personnel_leaves ADD COLUMN leave_end_date TEXT NOT NULL DEFAULT ''"],
    ["duration_days", "ALTER TABLE personnel_leaves ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 1"],
    ["covered_dates", "ALTER TABLE personnel_leaves ADD COLUMN covered_dates TEXT NOT NULL DEFAULT '[]'"],
  ];
  const missingLeaveColumns = leaveRangeColumns.filter(([name]) => !existingLeaveColumns.has(name));
  if (missingLeaveColumns.length) await d1.batch(missingLeaveColumns.map(([, statement]) => d1.prepare(statement)));
  const payrollColumns = await d1.prepare("PRAGMA table_info(payroll_entries)").all<{ name: string }>();
  const existingPayrollColumns = new Set(payrollColumns.results.map((column) => column.name));
  const payrollImportColumns: Array<[string, string]> = [
    ["reported_leave_days", "ALTER TABLE payroll_entries ADD COLUMN reported_leave_days REAL NOT NULL DEFAULT 0"],
    ["reported_leave_minutes", "ALTER TABLE payroll_entries ADD COLUMN reported_leave_minutes INTEGER NOT NULL DEFAULT 0"],
    ["total_leave_used_text", "ALTER TABLE payroll_entries ADD COLUMN total_leave_used_text TEXT NOT NULL DEFAULT ''"],
    ["performance_fine", "ALTER TABLE payroll_entries ADD COLUMN performance_fine REAL NOT NULL DEFAULT 0"],
  ];
  const missingPayrollColumns = payrollImportColumns.filter(([name]) => !existingPayrollColumns.has(name));
  if (missingPayrollColumns.length) await d1.batch(missingPayrollColumns.map(([, statement]) => d1.prepare(statement)));
  await d1.prepare("CREATE TABLE IF NOT EXISTS app_schema_migrations (id TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const personnelImportId = "authoritative-personnel-20260824";
  const personnelImported = await d1.prepare("SELECT id FROM app_schema_migrations WHERE id = ?").bind(personnelImportId).first<{ id: string }>();
  if (!personnelImported) {
    const sourceNames = personnelSeeds.map((person) => person.fullName);
    const statements = personnelSeeds.flatMap((person, index) => [
      d1.prepare(`UPDATE personnel SET department = ?, job_title = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP
        WHERE trim(full_name) = trim(?)`).bind(person.workplace, person.jobTitle, person.fullName),
      d1.prepare(`INSERT INTO personnel
        (id, personnel_no, full_name, department, job_title, default_shift_id, is_active, created_by_user_id)
        SELECT ?, ?, ?, ?, ?, 'SHIFT-1', 1, 'excel-import-20260824'
        WHERE NOT EXISTS (SELECT 1 FROM personnel WHERE trim(full_name) = trim(?))`)
        .bind(`PER-SRC-${String(index + 1).padStart(3, "0")}`, `SRC-${String(index + 1).padStart(3, "0")}`, person.fullName, person.workplace, person.jobTitle, person.fullName),
    ]);
    statements.push(
      d1.prepare(`UPDATE personnel SET is_active = 0, updated_at = CURRENT_TIMESTAMP
        WHERE created_by_user_id LIKE 'excel-import%' AND trim(full_name) NOT IN (${sourceNames.map(() => "?").join(", ")})`).bind(...sourceNames),
      d1.prepare("INSERT INTO app_schema_migrations (id) VALUES (?)").bind(personnelImportId),
    );
    await d1.batch(statements);
  }
  await ensureReportPenaltySchema(d1);
  await ensureLeaveEntitlementSchema(d1);
  await d1.batch(hrOrgSchemaStatements(d1));
  await ensureHrPositions(d1);
  return d1;
}

async function scopedLeaveBalances(d1:D1Database,access:Awaited<ReturnType<typeof leaveAccess>>){
 const rows=await d1.prepare('SELECT id FROM personnel ORDER BY id').all<{id:string}>();
 return Promise.all(rows.results.filter(row=>canAccessLeavePerson(access,row.id)).map(row=>leaveEntitlementSummary(d1,row.id)));
}

async function shiftDefinitions(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  const [shifts, canRecord, canEdit, canDelete] = await Promise.all([
    d1.prepare(`SELECT id, code, name, start_time as startTime, end_time as endTime, break_minutes as breakMinutes,
      is_active as isActive FROM work_shifts ORDER BY is_active DESC, code`).all(),
    hasRolePermission(user, "shift-definitions", "record"),
    hasRolePermission(user, "shift-definitions", "edit"),
    hasRolePermission(user, "shift-definitions", "delete"),
  ]);
  return {shifts: shifts.results, shiftPermissions: {canRecord, canEdit, canDelete}};
}

async function responseData(d1: D1Database, includePayroll: boolean, access: Awaited<ReturnType<typeof leaveAccess>>, user: Awaited<ReturnType<typeof requireSessionUser>>, page:ReturnType<typeof operationalPage>=null, complete=false) {
  const [personnel, shifts] = await Promise.all([
    d1.prepare(`SELECT id, personnel_no as personnelNo, full_name as fullName, department, job_title as jobTitle,
      ${includePayroll ? `mobile, employment_start_date as employmentStartDate, marital_status as maritalStatus,
      children_count as childrenCount, children_status as childrenStatus, insurance_history as insuranceHistory,
      bank_name as bankName, card_no as cardNo, iban, account_holder_name as accountHolderName,
      service_route as serviceRoute, agreed_salary as agreedSalary, created_at as createdAt, updated_at as updatedAt,` : ""}
      default_shift_id as defaultShiftId, is_active as isActive,
      COALESCE((SELECT used_days FROM personnel_leave_openings o WHERE o.personnel_id=personnel.id AND o.as_of_date<='1405/06/01'),0)+COALESCE((SELECT SUM(CASE WHEN a.known_basis=1 THEN COALESCE((SELECT SUM(json_extract(portion.value,'$.annualMinutes')) FROM json_each(a.portions) portion WHERE json_extract(portion.value,'$.date')=covered.value),0)/540.0 ELSE 1 END) FROM personnel_leaves l LEFT JOIN personnel_leave_allocations a ON a.leave_id=l.id,json_each(CASE WHEN json_valid(l.covered_dates) AND json_array_length(l.covered_dates)>0 THEN l.covered_dates ELSE json_array(l.leave_date) END) covered WHERE l.personnel_id=personnel.id AND l.leave_category='annual' AND l.leave_type='daily' AND l.status='registered' AND covered.value<='1405/06/01' AND covered.value>COALESCE((SELECT as_of_date FROM personnel_leave_openings o WHERE o.personnel_id=personnel.id AND o.as_of_date<='1405/06/01'),'')),0) AS leaveUsedDaysTo14050601,
      COALESCE((SELECT used_minutes FROM personnel_leave_openings o WHERE o.personnel_id=personnel.id AND o.as_of_date<='1405/06/01'),0)+COALESCE((SELECT SUM(CASE WHEN a.known_basis=1 THEN a.annual_minutes ELSE l.minutes END) FROM personnel_leaves l LEFT JOIN personnel_leave_allocations a ON a.leave_id=l.id WHERE l.personnel_id=personnel.id AND l.leave_category='annual' AND l.leave_type='hourly' AND l.status='registered' AND l.leave_date<='1405/06/01' AND l.leave_date>COALESCE((SELECT as_of_date FROM personnel_leave_openings o WHERE o.personnel_id=personnel.id AND o.as_of_date<='1405/06/01'),'')),0) AS leaveUsedMinutesTo14050601
      FROM personnel ORDER BY is_active DESC, full_name`).all(),
    d1.prepare(`SELECT id, code, name, start_time as startTime, end_time as endTime, break_minutes as breakMinutes,
      is_active as isActive, created_at as createdAt, updated_at as updatedAt FROM work_shifts ORDER BY is_active DESC, code`).all(),
  ]);
  const payrollEntries = includePayroll ? await d1.prepare(`SELECT id, period_label as periodLabel, personnel_id as personnelId,
    personnel_name as personnelName, work_days as workDays, reported_leave_days as reportedLeaveDays,
    reported_leave_minutes as reportedLeaveMinutes, total_leave_used_text as totalLeaveUsedText, base_salary as baseSalary,
    overtime_minutes as overtimeMinutes, overtime_amount as overtimeAmount,
    CASE WHEN s.entry_id IS NOT NULL AND s.monthly_base_rial IS NULL THEN
      (SELECT (${approvedOvertimeMinutesSql}) FROM payroll_entries p WHERE p.id=payroll_entries.id) ELSE 0 END AS unratedOvertimeMinutes,
    s.monthly_base_rial as overtimeMonthlyBase,s.source_minutes as sourceOvertimeMinutes,s.source_amount_rial as sourceOvertimeAmount,
    undertime_minutes as undertimeMinutes, undertime_amount as undertimeAmount,
    daily_report_fine as dailyReportFine,lunch_cost as lunchCost, disciplinary_fine as disciplinaryFine, performance_fine as performanceFine, performance_reward as performanceReward,
    advance_deduction as advanceDeduction, advance_sequence as advanceSequence,
    insurance_deduction as insuranceDeduction, tax_deduction as taxDeduction,
    other_earnings as otherEarnings, other_deductions as otherDeductions,
    service_driver_cost as serviceDriverCost, gross_pay as grossPay, total_deductions as totalDeductions,
    net_pay as netPay, notes, created_by_name as createdByName, created_at as createdAt, updated_at as updatedAt,
    (SELECT COALESCE(SUM(CASE WHEN a.known_basis=1 THEN COALESCE((SELECT SUM(json_extract(portion.value,'$.annualMinutes')) FROM json_each(a.portions) portion WHERE json_extract(portion.value,'$.date')=covered.value),0)/540.0 ELSE 1 END),0) FROM personnel_leaves l LEFT JOIN personnel_leave_allocations a ON a.leave_id=l.id,
      json_each(CASE WHEN json_valid(l.covered_dates) AND json_array_length(l.covered_dates) > 0
        THEN l.covered_dates ELSE json_array(l.leave_date) END) covered
      WHERE l.personnel_id = payroll_entries.personnel_id AND l.leave_category = 'annual' AND l.leave_type = 'daily'
      AND l.status = 'registered' AND covered.value LIKE payroll_entries.period_label || '/%') as leaveDays,
    COALESCE((SELECT SUM(CASE WHEN a.known_basis=1 THEN a.annual_minutes ELSE l.minutes END) FROM personnel_leaves l LEFT JOIN personnel_leave_allocations a ON a.leave_id=l.id WHERE l.personnel_id = payroll_entries.personnel_id AND l.leave_category = 'annual' AND l.leave_type = 'hourly'
      AND l.status = 'registered' AND l.leave_date LIKE payroll_entries.period_label || '/%'), 0) as leaveMinutes
    ,(SELECT json_object(
      'sickMinutes',COALESCE(SUM(CASE WHEN category='sick' THEN duration ELSE 0 END),0),
      'incentiveMinutes',COALESCE(SUM(CASE WHEN category='incentive' THEN duration ELSE 0 END),0),
      'absenceMinutes',COALESCE(SUM(CASE WHEN category='absence' THEN duration ELSE 0 END),0),
      'unpaidMinutes',CASE WHEN COUNT(CASE WHEN category='annual' AND known=0 THEN 1 END)>0 THEN NULL ELSE COALESCE(SUM(unpaid),0) END)
      FROM (SELECT l.leave_category AS category,COALESCE(a.known_basis,0) AS known,
        CASE WHEN l.leave_type='daily' THEN 540 ELSE l.minutes END AS duration,
        CASE WHEN l.leave_category='annual' AND a.known_basis=1 THEN (SELECT SUM(json_extract(part.value,'$.unpaidMinutes'))
          FROM json_each(a.portions) part WHERE json_extract(part.value,'$.date')=covered.value) ELSE 0 END AS unpaid
        FROM personnel_leaves l LEFT JOIN personnel_leave_allocations a ON a.leave_id=l.id,
          json_each(CASE WHEN l.leave_type='daily' AND json_valid(l.covered_dates) AND json_array_length(l.covered_dates)>0
            THEN l.covered_dates ELSE json_array(l.leave_date) END) covered
        WHERE l.status='registered' AND l.personnel_id=payroll_entries.personnel_id AND covered.value LIKE payroll_entries.period_label || '/%')) AS approvedLeave
    FROM payroll_entries LEFT JOIN payroll_overtime_sources s ON s.entry_id=payroll_entries.id ORDER BY period_label DESC, personnel_name,id${operationalLimit(page)}`).all() : { results: [] };
  const attendance = includePayroll ? await d1.prepare(`SELECT id, personnel_id as personnelId, personnel_name as personnelName, device_code as deviceCode,
    work_date as workDate, weekday, status, first_in as firstIn, last_out as lastOut, worked_minutes as workedMinutes,
    overtime_minutes as overtimeMinutes, undertime_minutes as undertimeMinutes, delay_minutes as delayMinutes,
    early_leave_minutes as earlyLeaveMinutes, hourly_leave_minutes as hourlyLeaveMinutes, source_file as sourceFile, created_at as createdAt
    FROM attendance_records ORDER BY work_date DESC, personnel_name,id${page?operationalLimit(page):complete?"":" LIMIT 5000"}`).all() : { results: [] };
  const leaves = includePayroll ? await d1.prepare(`SELECT ${leaveRequestColumns},${leaveAllocationColumns}
    FROM personnel_leaves ORDER BY leave_date DESC,created_at DESC,id`).all<LeaveDecisionRow>() : { results: [] };
  const advances = includePayroll ? await d1.prepare(`SELECT id, advance_no as advanceNo, personnel_id as personnelId,
    personnel_name as personnelName, request_date as requestDate, amount, installment_count as installmentCount,
    installment_amount as installmentAmount, first_deduction_period as firstDeductionPeriod, status, notes,
    created_by_name as createdByName, created_at as createdAt, updated_at as updatedAt
    FROM payroll_advances ORDER BY request_date DESC, created_at DESC, id`).all() : { results: [] };
  const importBatches = includePayroll ? await d1.prepare(`SELECT id, import_type as importType, period_label as periodLabel,
    source_file as sourceFile, total_rows as totalRows, matched_rows as matchedRows, unmatched_rows as unmatchedRows,
    detail_json as detailJson, created_by_name as createdByName, created_at as createdAt
    FROM payroll_import_batches ORDER BY created_at DESC LIMIT 30`).all() : { results: [] };
  const pageSets=[payrollEntries,attendance];
  const hasMore=pageSets.some(result=>pageRows(result.results,page).hasMore);
  if(page)for(const result of pageSets)result.results=pageRows(result.results,page).rows;
  const normalizedPersonnel = sortPersonnel(personnel.results).map((person:any)=>{
    const balance=leaveBalance(person.leaveUsedDaysTo14050601,person.leaveUsedMinutesTo14050601);
    return {...person,assemblyEligible:personnelAssemblyEligible(person),...(includePayroll?{iban:maskPersonnelIban(person.iban)}:{}),leaveUsedDaysTo14050601:balance.days,leaveUsedMinutesTo14050601:balance.totalMinutes%LEAVE_DAY_MINUTES};
  });
  const normalizedPayroll=payrollEntries.results.map((row:any)=>{
    const balance=leaveBalance(row.leaveDays,row.leaveMinutes);
    return {...row,approvedLeave:JSON.parse(row.approvedLeave),leaveDays:balance.days,leaveMinutes:balance.totalMinutes%LEAVE_DAY_MINUTES};
  });
  const scoped=scopeLeaveResponse({ leaveWriteScope:access.writeScope,leaveEditScope:access.editScope,...(page?{pagination:{...page,hasMore}}:complete?{snapshotComplete:true}:{}),leaveBalances:await scopedLeaveBalances(d1,access),canManageLeaveEntitlements:access.canManageEntitlements,dailyReportPenalties:includePayroll?await reportPenaltyData(d1):[],personnel: normalizedPersonnel, shifts: shifts.results, payrollEntries: normalizedPayroll,
    attendance: await decorateManualAttendance(d1,attendance.results), leaves: leaves.results,
    advances: advances.results.map(row=>({...row,revision:advanceRevision(row)})), importBatches: importBatches.results }, access);
  if(!includePayroll)return scoped;
  const [review,amendments]=await Promise.all([leaveReviewContext(d1,user),latestHrAmendments(d1,'leave')]);
  const visible=new Set<string>(scoped.leaves.map((row:LeaveDecisionRow)=>row.id));
  const result=scopedLeaves(leaves.results,visible,review,user,access,amendments);
  return {...scoped,leaves:result,canReviewWork:Boolean(review.final||review.teamIds.size)};
}

async function responseLeaveData(d1: D1Database, access: Awaited<ReturnType<typeof leaveAccess>>, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  const personnel=await d1.prepare(`SELECT id,personnel_no as personnelNo,full_name as fullName,is_active as isActive
    FROM personnel WHERE is_active=1`).all();
  const leaves=await d1.prepare(`SELECT ${leaveRequestColumns},${leaveAllocationColumns}
    FROM personnel_leaves ORDER BY leave_date DESC,created_at DESC,id`).all<LeaveDecisionRow>();
  const review=await leaveReviewContext(d1,user);
  const amendments=await latestHrAmendments(d1,'leave');
  const teamIds=await hrTeamPersonnelIds(d1,user.id);
  const teamPersonnel=teamIds.length ? sortPersonnel((await d1.prepare(`SELECT id,personnel_no AS personnelNo,
    full_name AS fullName,department,job_title AS jobTitle FROM personnel WHERE is_active=1
    AND id IN(SELECT value FROM json_each(?))`).bind(JSON.stringify(teamIds)).all()).results) : [];
  const assign=await hasRolePermission(user,'payroll','edit');
  const scoped=scopeLeaveResponse({leaveWriteScope:access.writeScope,leaveEditScope:access.editScope,teamPersonnel,leaveBalances:await scopedLeaveBalances(d1,access),canManageLeaveEntitlements:access.canManageEntitlements,personnel:sortPersonnel(personnel.results),leaves:leaves.results.map(row=>({...row,revision:leaveRevision(row)})),
    }, access, true);
  const visible=new Set<string>(scoped.leaves.map((row:{id:string})=>row.id));
  const visibleLeaves=scopedLeaves(leaves.results,visible,review,user,access,amendments);
  return {...scoped,leaves:visibleLeaves,canReviewWork:Boolean(review.final||review.teamIds.size),
    ...(assign?{supervisors:await leaveSupervisors(d1),supervisorPersonnel:sortPersonnel(personnel.results)}:{}),
    permissions:{canManage:false,canRecord:access.canCreate,canEditPersonnel:false,canEditLeaves:access.canUpdate,canCreateLeaves:access.canCreate}};
}

function scopedLeaves(
  rows:LeaveDecisionRow[],visible:Set<string>,review:Awaited<ReturnType<typeof leaveReviewContext>>,
  user:Awaited<ReturnType<typeof requireSessionUser>>,access:Awaited<ReturnType<typeof leaveAccess>>,
  amendments:Awaited<ReturnType<typeof latestHrAmendments>>,
) {
  return rows.flatMap(row=>{
    const canReview=canReviewLeave(review,user.id,row);
    const amendment=amendments.get(row.id);
    const canReviewAmendment=amendmentReviewer(review,user,row,amendment);
    const edit=leaveRequestEditAuthority(review,user,row,access);
    if(!visible.has(row.id)&&!canReview&&!edit&&!canReviewAmendment)return [];
    const safe:Partial<LeaveDecisionRow>={...row};
    delete safe.supervisorUserId;
    delete safe.supervisorApproved;
    delete safe.createdByUserId;
    delete safe.personnelActive;
    delete safe.finalUserId;
    delete safe.editCount;
    return [{...safe,canReview,canEditRequest:Boolean(edit&&!amendment?.status.startsWith('pending_')),
      amendment:edit||canReviewAmendment?amendmentView(amendment,canReviewAmendment):undefined,
      canAdjustTime:canAdjustHrTime(user.id,canReview,row),reviewClosed:Boolean(row.reviewClosed),revision:leaveRevision(row),
      canCorrectAbsence:access.correctionTeamIds.includes(row.personnelId)&&correctableAbsence(row)}];
  });
}

async function fullPayrollAfterWrite(
  d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>,
  access: Awaited<ReturnType<typeof leaveAccess>>, operationSummary?: Record<string,unknown>,
){
  const permissions={
    canManage:true,
    canRecord:await hasRolePermission(user,"payroll","record"),
    canEditPersonnel:await hasRolePermission(user,"payroll","edit"),
    canExport:await hasRolePermission(user,"payroll","export"),
    canPrint:await hasRolePermission(user,"payroll","print"),
    canDelete:await hasRolePermission(user,"payroll","delete"),
    canEditLeaves:access.canUpdate,canCreateLeaves:access.canCreate,
  };
  return Response.json({...await responseData(d1,true,access,user),permissions,operationSummary});
}

const aliasRosterSql="SELECT json_group_array(json_array(id,full_name,personnel_no)) AS snapshot FROM (SELECT id,full_name,personnel_no FROM personnel ORDER BY id)";
async function attendanceRoster(d1:D1Database){
  const row=await d1.prepare(aliasRosterSql).first<{snapshot:string}>();
  if(!row)throw new Error("دریافت فهرست هویت‌های پرسنل انجام نشد.");
  const identities=JSON.parse(row.snapshot) as [string,string,string][];
  return {snapshot:row.snapshot,people:identities.map(([id,fullName,personnelNo])=>({id,fullName,personnelNo}))};
}
const aliasConflict=()=>Response.json({error:"نام دستگاه با هویت دیگری تداخل دارد یا پرونده تغییر کرده است."},{status:409});

async function confirmAttendanceAlias(d1:D1Database,user:Awaited<ReturnType<typeof requireSessionUser>>,payload:Record<string,unknown>){
  const personnelId=text(payload,"personnelId"),printedName=text(payload,"printedName");
  const sourceKey=normalizePersonnelIdentity(printedName);
  if(!personnelId || !/\p{L}/u.test(sourceKey) || printedName.length>200)
    return Response.json({error:"پرونده و نام چاپ‌شدهٔ دستگاه را وارد کنید."},{status:400});
  const {snapshot,people}=await attendanceRoster(d1);
  if(!people.some(person=>person.id===personnelId))return Response.json({error:"پروندهٔ پرسنل پیدا نشد."},{status:404});
  if(people.some(person=>person.id!==personnelId&&normalizePersonnelIdentity(person.fullName)===sourceKey))return aliasConflict();

  const existing=()=>d1.prepare("SELECT id,personnel_id AS personnelId FROM attendance_personnel_aliases WHERE source_key=?")
    .bind(sourceKey).first<{id:string;personnelId:string}>();
  const priorResponse=(prior:{id:string;personnelId:string})=>prior.personnelId===personnelId
    ?Response.json({id:prior.id,personnelId,alreadyConfirmed:true}):aliasConflict();
  const prior=await existing();
  if(prior)return priorResponse(prior);
  const id=`ATA-${crypto.randomUUID()}`;
  try{
    await d1.batch([
      d1.prepare(`SELECT CASE WHEN (${aliasRosterSql})=? THEN 1 ELSE json('ATTENDANCE_ALIAS_CONFLICT') END`).bind(snapshot),
      d1.prepare(`INSERT INTO attendance_personnel_aliases(id,source_key,printed_name,personnel_id,created_by_user_id)
        VALUES(?,?,?,?,?)`).bind(id,sourceKey,printedName,personnelId,user.id),
      audit.prepareAudit(d1,user,{area:"payroll",action:"confirm_attendance_alias",entityType:"attendance_personnel_alias",
        entityId:id,summary:"تأیید نام چاپی دستگاه برای پروندهٔ پرسنل",after:{personnelId}}),
    ]);
  }catch(error){
    if(String(error).includes("malformed JSON"))return aliasConflict();
    const concurrent=await existing();
    if(concurrent)return priorResponse(concurrent);
    throw error;
  }
  return Response.json({id,personnelId,alreadyConfirmed:false});
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const searchParams=new URL(request.url).searchParams;
    if(searchParams.get("scope")==="attendance-aliases"){
      if(!await hasRolePermission(user,"payroll","view") || !await hasRolePermission(user,"payroll","edit"))
        return Response.json({error:"اجازهٔ ویرایش پروندهٔ پرسنل لازم است."},{status:403});
      const personnelId=(searchParams.get("personnelId")||"").trim();
      if(!personnelId)return Response.json({error:"پروندهٔ پرسنل را مشخص کنید."},{status:400});
      const rows=await getD1().prepare(`SELECT id,printed_name AS printedName,created_at AS createdAt
        FROM attendance_personnel_aliases WHERE personnel_id=? ORDER BY printed_name`).bind(personnelId).all();
      return Response.json({aliases:rows.results},{headers:{"Cache-Control":"no-store"}});
    }
    if(searchParams.get("scope")==="shifts"){
      if(!await hasRolePermission(user, "shift-definitions", "view"))return Response.json({error:"دسترسی مشاهدهٔ شیفت‌ها فعال نیست."},{status:403});
      return Response.json(await shiftDefinitions(await ensureShiftSchema(),user));
    }
    if(searchParams.get('scope')==='my-chart-titles'){
      return Response.json({titles:await ownPublishedTitles(getD1(),user.id)},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(searchParams.get('scope')==='account-chart-titles'){
      if(!await hasRolePermission(user,'admin:users','view') || !await hasRolePermission(user,'org-chart','view')){
        return Response.json({error:'دسترسی مشاهدهٔ کاربران و چارت سازمانی لازم است.'},{status:403});
      }
      return Response.json({titles:await publishedAccountTitles(getD1())},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(searchParams.get('scope')==='personnel-supervision'){
      const headers={'Cache-Control':'private, no-store'};
      if(!await canEditPersonnelSupervision(user))return Response.json({error:'دسترسی ویرایش پرسنل و چارت لازم است.'},{status:403,headers});
      const data=await personnelSupervisionData(getD1(),(searchParams.get('personnelId')||'').trim());
      return data ? Response.json(data,{headers}) : Response.json({error:'پروندهٔ فعال پیدا نشد.'},{status:404,headers});
    }
    if(searchParams.get('scope')==='org-chart'){
      const d1=await ensureSchema();
      const canEdit=await hasRolePermission(user,'org-chart','edit');
      if(!await hasRolePermission(user,'org-chart','view'))return Response.json({error:'دسترسی مشاهده چارت سازمانی فعال نیست.'},{status:403});
      return Response.json({...await orgTreeData(d1,user,canEdit),publishedChart:await readChart(d1,canEdit),canPublishChart:canEdit&&user.id===ownerAccountId},{headers:{'Cache-Control':'no-store'}});
    }
    if(searchParams.get('scope')==='work'){
      if(!await hasRolePermission(user,"leave","view"))return Response.json({error:'دسترسی مشاهده کارکرد فعال نیست.'},{status:403});
      if(searchParams.has('groupRequestKey')){
        const d1=getD1();
        if(!await hasRolePermission(user,"leave","record")||!await canRecordPersonnelWork(d1,user))return Response.json({error:'دسترسی بررسی ثبت گروهی فعال نیست.'},{status:403});
        const headers={'Cache-Control':'no-store'};
        try{
          const groupReceipt=await readGroupOvertimeReceipt(d1,user,searchParams.get('groupRequestKey'));
          return groupReceipt?Response.json({groupReceipt},{headers}):Response.json({error:'رسید ثبت گروهی هنوز پیدا نشد.'},{status:404,headers});
        }catch(error){if(error instanceof PersonnelWorkError)return Response.json({error:error.message},{status:error.status,headers});throw error;}
      }
      return Response.json(await workRecordData(await ensureSchema(),user,await hasRolePermission(user,"leave","record")));
    }
    if(new URL(request.url).searchParams.get("scope")==="leaves"){
      const grants=await leaveGrants(user);
      if(!grants.canView)return Response.json({error:"دسترسی مشاهدهٔ مرخصی برای این حساب فعال نیست."},{status:403});
      const d1=await ensureSchema();
      return Response.json({...await responseLeaveData(d1,await leaveAccess(d1,user,grants,true),user),canRecordWork:await hasRolePermission(user,"leave","view")&&await hasRolePermission(user,"leave","record")&&await canRecordPersonnelWork(d1,user)});
    }
    let page;try{page=operationalPage(new URL(request.url).searchParams);}catch(error){return Response.json({error:(error as Error).message},{status:400});}
    const d1 = await ensureSchema();
    const includePayroll = await hasRolePermission(user, "payroll", "view");
    const canUseOperationalDirectory = includePayroll
      || await hasRolePermission(user, "module", "view")
      || await hasRolePermission(user, "forms", "view");
    if (!canUseOperationalDirectory) return Response.json({ error: "دسترسی مشاهده فهرست عملیاتی پرسنل برای این نقش فعال نیست." }, { status: 403 });
    const canEditPersonnel = await hasRolePermission(user, "payroll", "edit");
    const access=await leaveAccess(d1,user);
    return Response.json({ ...(await responseData(d1, includePayroll, access,user,page,!page&&new URL(request.url).searchParams.get("complete")==="1")), permissions: { canExport:await hasRolePermission(user,"payroll","export"),canPrint:await hasRolePermission(user,"payroll","print"),canDelete:await hasRolePermission(user,"payroll","delete"),canManage: includePayroll, canRecord: await hasRolePermission(user,"payroll","record"), canEditPersonnel, canEditLeaves: access.canUpdate,canCreateLeaves:access.canCreate } });
  } catch (error) {
    if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت اطلاعات پرسنل و حقوق انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    const shiftScope=new URL(request.url).searchParams.get("scope")==="shifts";
    if(shiftScope && action!=="save-shift")return Response.json({error:"عملیات تعریف شیفت معتبر نیست."},{status:400});
    if(action==="confirm-attendance-alias"){
      await requireRolePermission(user,"payroll","view");
      await requireRolePermission(user,"payroll","edit");
      return await confirmAttendanceAlias(getD1(),user,payload);
    }
    if(action==="save-shift"){
      await requireRolePermission(user, "shift-definitions", "view");
      const existingId=text(payload,"id");
      await requireRolePermission(user, "shift-definitions", existingId?"edit":"record");
      if(payload.isActive===false)await requireRolePermission(user, "shift-definitions", "delete");
      const d1=await ensureShiftSchema();
      const id=existingId || `SHIFT-${crypto.randomUUID().slice(0, 8)}`;
      const code=text(payload,"code"),name=text(payload,"name"),start=text(payload,"startTime"),end=text(payload,"endTime");
      if(!code||!name||!start||!end)return Response.json({error:"کد، نام و ساعت شروع و پایان شیفت الزامی است."},{status:400});
      const before=existingId ? await d1.prepare("SELECT * FROM work_shifts WHERE id=?").bind(id).first() : null;
      if(existingId && !before)return Response.json({error:"شیفت پیدا نشد."},{status:404});
      const values=[code,name,start,end,integer(payload,"breakMinutes"),payload.isActive===false?0:1];
      if(existingId){
        const changed=await d1.prepare(`UPDATE work_shifts SET code=?,name=?,start_time=?,end_time=?,break_minutes=?,is_active=?,updated_at=CURRENT_TIMESTAMP
          WHERE id=?`).bind(...values,id).run();
        if(!changed.meta.changes)return Response.json({error:"شیفت پیدا نشد."},{status:404});
      }else{
        await d1.prepare(`INSERT INTO work_shifts (code,name,start_time,end_time,break_minutes,is_active,id,created_by_user_id)
          VALUES (?,?,?,?,?,?,?,?)`).bind(...values,id,user.id).run();
      }
      await writeAudit(user,{area:"payroll",action:before?"update_shift":"create_shift",entityType:"work_shift",entityId:id,summary:`شیفت ${name} ذخیره شد`,before,after:payload});
      if(!shiftScope && await hasRolePermission(user,"payroll","view") && await hasRolePermission(user,"payroll","record")){
        const payrollDb=await ensureSchema();
        return fullPayrollAfterWrite(payrollDb,user,await leaveAccess(payrollDb,user));
      }
      return Response.json(await shiftDefinitions(d1,user));
    }
    if(action==='edit-published-chart-slot'){
      if(!await hasRolePermission(user,'org-chart','view')||!await hasRolePermission(user,'org-chart','edit'))return Response.json({error:'دسترسی ویرایش چارت فعال نیست.'},{status:403});
      try{return Response.json({chart:await editPublishedSlot(getD1(),user,payload)},{headers:{'Cache-Control':'no-store'}});}
      catch(error){if((error as {status?:number}).status===409)return Response.json({error:(error as Error).message},{status:409});throw error;}
    }
    if(action==='save-personnel-supervision'){
      const headers={'Cache-Control':'private, no-store'};
      if(!await canEditPersonnelSupervision(user))return Response.json({error:'دسترسی ویرایش پرسنل و چارت لازم است.'},{status:403,headers});
      const d1=getD1();
      const result=await savePersonnelSupervision(d1,user,payload);
      if(!result.ok)return Response.json({error:result.error},{status:result.status,headers});
      return Response.json(await personnelSupervisionData(d1,text(payload,'personnelId')),{headers});
    }
    if(action==='preview-approved-chart'||action==='publish-approved-chart'){
      if(user.id!==ownerAccountId||!await hasRolePermission(user,'org-chart','view')||!await hasRolePermission(user,'org-chart','edit')){
        return Response.json({error:'تأیید چارت با حساب مالک و دسترسی ویرایش چارت انجام می‌شود.'},{status:403});
      }
      try{
        const d1=getD1();
        const chart=action==='preview-approved-chart'?await previewChart(d1):await applyChart(d1,user,payload.expectedRevision);
        return Response.json({chart:action==='publish-approved-chart'?await readChart(d1,true):chart},{headers:{'Cache-Control':'no-store'}});
      }catch(error){
        if(error instanceof Error&&(error as Error&{status?:number}).status===409)return Response.json({error:error.message},{status:409});
        throw error;
      }
    }
    if(action==='save-org-node'){
      const d1=await ensureSchema();
      const canEdit=await hasRolePermission(user,'org-chart','edit');
      if(!canEdit)return Response.json({error:'دسترسی ویرایش چارت سازمانی فعال نیست.'},{status:403});
      const result=await saveOrgNode(d1,user,payload);
      if(!result.ok)return Response.json({error:result.error},{status:result.status});
      return Response.json(await orgTreeData(d1,user,true));
    }
    if(action==='save-org-position'){
      const d1=await ensureSchema();
      const canEdit=await hasRolePermission(user,'org-chart','edit');
      if(!canEdit)return Response.json({error:'دسترسی ویرایش چارت سازمانی فعال نیست.'},{status:403});
      const result=await saveOrgPosition(d1,user,payload);
      if(!result.ok){const failed=result as {error?:string;status?:number};return Response.json({error:failed.error},{status:failed.status});}
      const grants=await savePositionGrants(d1,user,payload.grants,payload.holderIds||payload.holders||[]);
      if(!grants.ok)return Response.json({error:grants.error},{status:grants.status});
      return Response.json({...(await orgTreeData(d1,user,true)),savedPositionId:(result as {positionId?:string}).positionId});
    }
    if(action==='archive-org-position'){
      const d1=await ensureSchema();
      const canEdit=await hasRolePermission(user,'org-chart','edit');
      if(!canEdit)return Response.json({error:'دسترسی ویرایش چارت سازمانی فعال نیست.'},{status:403});
      const result=await archiveOrgPosition(d1,user,payload.positionId);
      if(!result.ok)return Response.json({error:result.error},{status:result.status});
      return Response.json(await orgTreeData(d1,user,true));
    }
    if(['edit-overtime-request','approve-overtime-amendment','reject-overtime-amendment'].includes(action)){
      await requireRolePermission(user,'leave','view');
      const d1=await ensureSchema();
      const canRecord=await hasRolePermission(user,'leave','record');
      await editOvertimeRequest(d1,user,{...payload,action},canRecord);
      return Response.json(await workRecordData(d1,user,canRecord));
    }
    if(['edit-leave-request','approve-leave-amendment','reject-leave-amendment'].includes(action)){
      const grants=await leaveGrants(user);
      if(!grants.canView)throw Error('ROLE_PERMISSION_DENIED');
      const d1=await ensureSchema();
      const access=await leaveAccess(d1,user,grants,true);
      await editLeaveRequest(d1,user,access,payload,action);
      if(new URL(request.url).searchParams.get('scope')==='leaves'||!await hasRolePermission(user,'payroll','view'))
        return Response.json(await responseLeaveData(d1,access,user));
      return fullPayrollAfterWrite(d1,user,access);
    }
    if(action==='approve-work'||action==='reject-work'||action==='adjust-work-time'){
      if(!await hasRolePermission(user,'leave','view'))return Response.json({error:'دسترسی بررسی کارکرد فعال نیست.'},{status:403});
      const d1=await ensureSchema();
      try{
        if(action==='adjust-work-time')await adjustWorkReviewTime(d1,user,payload);
        else await decideWorkRecord(d1,user,payload,action==='reject-work');
      }
      catch(error){if(error instanceof PersonnelWorkError)return Response.json({error:error.message},{status:error.status});throw error;}
      return Response.json(await workRecordData(d1,user,await hasRolePermission(user,"leave","record")));
    }
    if(action==='save-work'||action==='save-work-group'||action==='update-work'){
      await requireRolePermission(user,"leave",action==='update-work'?"edit":"record");
      const d1=await ensureSchema();
      let groupReceipt;
      try{if(action==='update-work')await updateWorkRecord(d1,user,payload);else if(action==='save-work-group')groupReceipt=await saveGroupOvertime(d1,user,payload);else await saveWorkRecord(d1,user,payload);}
      catch(error){if(error instanceof PersonnelWorkError)return Response.json({error:error.message},{status:error.status});throw error;}
      return Response.json({...await workRecordData(d1,user,await hasRolePermission(user,"leave","record")),...(groupReceipt?{groupReceipt}:{})});
    }
    if(action==='reveal-personnel-iban'){
      await requireRolePermission(user,"payroll","view");
      const d1=await ensureSchema();
      const id=text(payload,"id");
      const person=await d1.prepare("SELECT id,iban FROM personnel WHERE id=?").bind(id).first<{id:string;iban:string}>();
      if(!person)return Response.json({error:"پرونده یافت نشد."},{status:404,headers:{"Cache-Control":"no-store"}});
      await writeAudit(user,{area:"payroll",action:"reveal_personnel_iban",entityType:"personnel",entityId:id,summary:"مشاهده صریح شبای پرسنل",after:{personnelId:id,field:"iban"}});
      return Response.json({id:person.id,iban:person.iban},{headers:{"Cache-Control":"no-store"}});
    }
    if(action==="set-leave-supervisor"){
      await requireRolePermission(user,"payroll","edit");
      const d1=await ensureSchema();
      if(!await saveLeaveSupervisor(d1,user,payload))return Response.json({error:"پرسنل و سرپرست فعال و متفاوت را انتخاب کنید."},{status:400});
      return Response.json({...await responseLeaveData(d1,await leaveAccess(d1,user,undefined,true),user)});
    }
    const reviewing=action==="approve-leave"||action==="reject-leave";
    const correcting=action==='correct-absence-to-leave';
    const adjustingTime=action==='adjust-leave-time';
    const leaveAction=adjustingTime||reviewing||correcting||["save-leave","update-leave","cancel-leave"].includes(action);
    const grants=leaveAction?await leaveGrants(user):undefined;
    if(grants){
      const allowed:Record<string,boolean>={
        'adjust-leave-time':grants.canView&&user.id===factoryManagerAccountId,'approve-leave':grants.canView,'reject-leave':grants.canView,'save-leave':grants.canCreate,
        'correct-absence-to-leave':grants.canView&&grants.canCreate,
        'update-leave':grants.canUpdate,'cancel-leave':grants.canUpdate,
      };
      if(!allowed[action])throw new Error("ROLE_PERMISSION_DENIED");
      if(correcting&&Object.keys(payload).some(key=>!['action','id','expectedRevision','leaveCategory','reason'].includes(key)))
        return Response.json({error:'اصلاح غیبت فقط برای همان پرسنل و همان تاریخ انجام می‌شود.'},{status:400});
    }else await requireRolePermission(user, "payroll", action === "update-advance" || action === "save-personnel" || action === "archive-personnel" || action === "restore-personnel" ? "edit" : "record");
    const d1 = await ensureSchema();
    const access=await leaveAccess(d1,user,grants,leaveAction);
    let operationSummary: Record<string, unknown> | undefined;

    if (action === "save-personnel") {
      const id = text(payload, "id") || `PER-${crypto.randomUUID().slice(0, 10)}`;
      const personnelNo = text(payload, "personnelNo"); const fullName = text(payload, "fullName");
      if (!personnelNo || !fullName) return Response.json({ error: "شماره پرسنلی و نام کامل الزامی است." }, { status: 400 });
      const before = await d1.prepare("SELECT * FROM personnel WHERE id = ?").bind(id).first();
      if(!before&&/^tmp/i.test(personnelNo))return Response.json({error:"ایجاد پروندهٔ آزمایشی با کد TMP در اطلاعات اصلی مجاز نیست؛ کد پرسنلی مصوب را وارد کنید."},{status:422});
      const bankFields={bankName:"bank_name",cardNo:"card_no",iban:"iban",accountHolderName:"account_holder_name"} as const;
      for(const key of Object.keys(bankFields))if(Object.hasOwn(payload,key)&&isMaskedPersonnelBank(payload[key]))return Response.json({error:"مقدار پوشانده‌شده قابل ذخیره نیست."},{status:400});
      const bankValue=(key:keyof typeof bankFields)=>Object.hasOwn(payload,key)?text(payload,key):String((before as Record<string,unknown>|null)?.[bankFields[key]]??"");
      await d1.prepare(`INSERT INTO personnel (id, personnel_no, full_name, department, job_title, mobile, agreed_salary,
        employment_start_date, marital_status, children_count, children_status, insurance_history,
        bank_name, card_no, iban, account_holder_name, default_shift_id,
        service_route, is_active, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET personnel_no = excluded.personnel_no, full_name = excluded.full_name,
        department = excluded.department, job_title = excluded.job_title, mobile = excluded.mobile,
        employment_start_date = excluded.employment_start_date, marital_status = excluded.marital_status,
        children_count = excluded.children_count, children_status = excluded.children_status,
        insurance_history = excluded.insurance_history, bank_name = excluded.bank_name, card_no = excluded.card_no,
        iban = excluded.iban, account_holder_name = excluded.account_holder_name,
        default_shift_id = excluded.default_shift_id, service_route = excluded.service_route, agreed_salary = excluded.agreed_salary,
        is_active = excluded.is_active, updated_at = CURRENT_TIMESTAMP`)
        .bind(id, personnelNo, fullName, text(payload, "department") || "مونتاژ", text(payload, "jobTitle") || "اپراتور",
          text(payload, "mobile"), number(payload, "agreedSalary"), text(payload, "employmentStartDate"), text(payload, "maritalStatus"), integer(payload, "childrenCount"),
          text(payload, "childrenStatus"), text(payload, "insuranceHistory"), bankValue("bankName"), bankValue("cardNo"),
          bankValue("iban"), bankValue("accountHolderName"), text(payload, "defaultShiftId") || "SHIFT-1", text(payload, "serviceRoute"),
          payload.isActive === false ? 0 : 1, user.id).run();
      await writeAudit(user, { area: "payroll", action: before ? "update_personnel" : "create_personnel", entityType: "personnel", entityId: id, summary: `پرونده پرسنلی ${fullName} ذخیره شد`, before, after: {...payload,...Object.fromEntries(Object.keys(bankFields).map(key=>[key,bankValue(key as keyof typeof bankFields)]))} });
    } else if (action === "archive-personnel" || action === "restore-personnel") {
      const id = text(payload, "id");
      const before = id ? await d1.prepare("SELECT * FROM personnel WHERE id = ?").bind(id).first<Record<string, unknown>>() : null;
      if (!before) return Response.json({ error: "پرسنل موردنظر پیدا نشد." }, { status: 404 });
      const isActive = action === "restore-personnel" ? 1 : 0;
      await d1.prepare("UPDATE personnel SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(isActive, id).run();
      await writeAudit(user, { area: "payroll", action, entityType: "personnel", entityId: id,
        summary: `${String(before.full_name)} ${isActive ? "از بایگانی بازگردانده" : "بایگانی"} شد`, before, after: { isActive } });
    } else if (leaveAction) {
      const id=action==="save-leave"?`LEV-${crypto.randomUUID()}`:text(payload,"id");
      const before=action==="save-leave"?null:await d1.prepare(`SELECT ${leaveRequestColumns} FROM personnel_leaves WHERE id=?`).bind(id).first<LeaveDecisionRow>();
      const actionWrite=action==='save-leave'||correcting?access.write:access.editWrite;
      if(correcting){
        if(!before||!access.correctionTeamIds.includes(before.personnelId))throw Error('ROLE_PERMISSION_DENIED');
        if(!correctableAbsence(before))throw Error('LEAVE_CONFLICT');
      }else if(reviewing||adjustingTime){
        if(!before)return Response.json({error:"دسترسی بررسی این درخواست فعال نیست."},{status:403});
        if((canAccessLeavePerson(access,before.personnelId)||canAccessLeavePerson(access.write,before.personnelId))&&
          text(payload,"expectedRevision")!==leaveRevision(before))throw Error("LEAVE_CONFLICT");
        const canReview=canReviewLeave(await leaveReviewContext(d1,user),user.id,before);
        if(!canReview||(adjustingTime&&!canAdjustHrTime(user.id,canReview,before)))return Response.json({error:"دسترسی بررسی این مرحله فعال نیست."},{status:403});
      }else if(!actionWrite.canEdit || (before && !canAccessLeavePerson(actionWrite,before.personnelId)) || (action!=="cancel-leave" && !canAccessLeavePerson(actionWrite,text(payload,"personnelId"))))return Response.json({error:"دسترسی ثبت یا ویرایش مرخصی این پرسنل فعال نیست."},{status:403});
      if(before?.reviewClosed && ['update-leave','cancel-leave'].includes(action))
        return Response.json({error:'بررسی این درخواست تمام شده و ویرایش یا لغو آن بسته است.'},{status:409});
      if(action!=="save-leave"&&!before)return Response.json({error:"سابقه مرخصی پیدا نشد."},{status:404});
      if(before&&(!["registered",...leavePending].includes(before.status)||text(payload,"expectedRevision")!==leaveRevision(before)))throw Error("LEAVE_CONFLICT");
      const scopeIds=[...new Set([before?.personnelId,action!=="cancel-leave"?text(payload,"personnelId"):""].filter(Boolean))];
      const statements: D1PreparedStatement[]=(reviewing||adjustingTime)&&before?[leaveReviewAuthorityFence(d1,user,before)]:scopeIds.map(personnelId=>leaveRegistrationFence(d1,user,actionWrite,personnelId,personnelId===before?.personnelId));
      if(before)statements.push(leaveRevisionFence(d1,before));
      let after: Record<string,unknown>;
      if(adjustingTime&&before){
        const times=reviewTimeRange(payload);
        if(!times)return Response.json({error:'فقط ساعت شروع و پایان معتبر را وارد کنید. پایان باید بعد از شروع باشد.'},{status:400});
        const overlap=leaveOverlap({...before,...times});
        statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM personnel_leaves WHERE ${overlap.sql})
          THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(...overlap.args));
        statements.push(d1.prepare('UPDATE personnel_leaves SET start_time=?,end_time=?,minutes=? WHERE id=?')
          .bind(times.startTime,times.endTime,times.minutes,id));
        after={...before,...times};
      }else if(correcting&&before){
        const category=text(payload,'leaveCategory'),reason=text(payload,'reason');
        if(!['annual','sick','incentive'].includes(category)||!reason||reason.length>500)
          return Response.json({error:'نوع مرخصی و دلیل اصلاح را تا ۵۰۰ نویسه وارد کنید.'},{status:400});
        const overlap=leaveOverlap(before,true);
        if(await d1.prepare(`SELECT id FROM personnel_leaves WHERE ${overlap.sql} LIMIT 1`).bind(...overlap.args).first())throw Error('LEAVE_CONFLICT');
        const routing=await hrSubmissionRouting(d1,user,before.personnelId);
        statements.unshift(routing.fence,d1.prepare(`SELECT CASE WHEN
          EXISTS(SELECT 1 FROM factory_users WHERE id=? AND role_title=? AND is_active=1)
          AND ${canRegisterForHrTeamSql('?','?')} THEN 1 ELSE json('HR_SCOPE_CONFLICT') END`)
          .bind(user.id,user.roleTitle,...bindHrTeam(user.id,before.personnelId)));
        statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM personnel_leaves WHERE ${overlap.sql})
          AND NOT EXISTS(SELECT 1 FROM personnel_leave_approvals WHERE leave_id=?) THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(...overlap.args,id));
        statements.push(d1.prepare('UPDATE personnel_leaves SET leave_category=?,status=? WHERE id=?').bind(category,routing.status,id));
        if(routing.supervisorUserId)statements.push(leaveDecisionStatement(d1,user,{id,status:'pending_supervisor'},false,''));
        after={...before,leaveCategory:category,status:routing.status,supervisorUserId:routing.supervisorUserId,reason};
      }else if(reviewing&&before){
        const reject=action==="reject-leave",reason=text(payload,"reason");
        if(reject&&(!reason||reason.length>500))return Response.json({error:"دلیل رد درخواست را تا ۵۰۰ نویسه وارد کنید."},{status:400});
        const status=reject?"rejected":before.status==="pending_supervisor"?"pending_manager":"registered";
        if(status==="registered"){
          const overlap=leaveOverlap(before);
          if(await d1.prepare("SELECT id FROM personnel_leaves WHERE "+overlap.sql+" LIMIT 1").bind(...overlap.args).first())throw Error("LEAVE_CONFLICT");
          statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM personnel_leaves WHERE ${overlap.sql}) THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(...overlap.args));
        }
        statements.push(leaveDecisionStatement(d1,user,before,reject,reject?reason:""));
        statements.push(d1.prepare("UPDATE personnel_leaves SET status=? WHERE id=?").bind(status,id));
        after={...before,status,...(before.status==='pending_manager'?{approvalPolicy:'factory-manager-v1'}:{}),...(reject&&{rejectionReason:reason})};
      }else if(action==="cancel-leave"){
        const reason=text(payload,"reason");if(!reason)return Response.json({error:"دلیل حذف مرخصی را وارد کنید."},{status:400});
        statements.push(d1.prepare("UPDATE personnel_leaves SET status='cancelled' WHERE id=?").bind(id));
        after={...before,status:"cancelled",reason};
      }else{
        const personnelId=text(payload,"personnelId");
        const person=await d1.prepare("SELECT id,full_name as fullName FROM personnel WHERE id=? AND (is_active=1 OR id=?)").bind(personnelId,before?.personnelId||"").first<{id:string;fullName:string}>();
        if(!person)return Response.json({error:'پرسنل معتبر الزامی است.'},{status:400});
        const terms=leaveTerms(payload,before);
        const {leaveCategory:category,leaveType,leaveDate,leaveEndDate,durationDays,coveredDates,startTime,endTime,minutes,notes}=terms;
        const {sql:overlapCondition,args:overlapArgs}=leaveOverlap({id,personnelId:person.id,leaveDate,leaveEndDate,leaveType,endTime,startTime});
        if(await d1.prepare(`SELECT id FROM personnel_leaves WHERE ${overlapCondition} LIMIT 1`).bind(...overlapArgs).first())return Response.json({error:"زمان یا تاریخ این مرخصی با سابقه دیگری تداخل دارد."},{status:409});
        statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM personnel_leaves WHERE ${overlapCondition}) THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(...overlapArgs));
        if(action==="save-leave"&&category!=="absence"){
          // A lost submit response must never create two identical pending requests.
          const duplicate=`SELECT 1 FROM personnel_leaves WHERE personnel_id=? AND leave_category=? AND leave_type=?
            AND leave_date=? AND COALESCE(NULLIF(leave_end_date,''),leave_date)=? AND start_time=? AND end_time=?
            AND status IN ('pending_supervisor','pending_manager')`;
          statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(${duplicate}) THEN 1 ELSE json('LEAVE_CONFLICT') END`)
            .bind(person.id,category,leaveType,leaveDate,leaveEndDate,startTime,endTime));
        }
        const unchangedTerms=before?.personnelId===person.id&&sameLeaveTerms(before,terms);
        const routing=category!=="absence"&&!unchangedTerms?await hrSubmissionRouting(d1,user,person.id):null;
        if(routing)statements.unshift(routing.fence);
        const status=category==="absence"?"registered":routing?.status??before?.status;
        after={id,personnelId:person.id,personnelName:person.fullName,leaveCategory:category,leaveType,leaveDate,leaveEndDate,durationDays,coveredDates,startTime,endTime,minutes,notes,status,
          supervisorUserId:routing?.supervisorUserId??before?.supervisorUserId??""};
        if(before){
          statements.push(d1.prepare(`UPDATE personnel_leaves SET personnel_id=?,personnel_name=?,leave_category=?,leave_type=?,leave_date=?,leave_end_date=?,duration_days=?,covered_dates=?,start_time=?,end_time=?,minutes=?,notes=?,status=? WHERE id=?`)
            .bind(person.id,person.fullName,category,leaveType,leaveDate,leaveEndDate,durationDays,coveredDates,startTime,endTime,minutes,notes,status,id));
          if(!unchangedTerms)statements.push(d1.prepare("DELETE FROM personnel_leave_approvals WHERE leave_id=?").bind(id));
        }else statements.push(d1.prepare(`INSERT INTO personnel_leaves(id,personnel_id,personnel_name,leave_category,leave_type,leave_date,leave_end_date,duration_days,covered_dates,start_time,end_time,minutes,notes,status,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(id,person.id,person.fullName,category,leaveType,leaveDate,leaveEndDate,durationDays,coveredDates,startTime,endTime,minutes,notes,status,user.id,user.displayName));
        if(routing?.supervisorUserId)statements.push(leaveDecisionStatement(d1,user,{id,status:"pending_supervisor"},false,""));
      }
      const previousAllocation=before?await d1.prepare('SELECT * FROM personnel_leave_allocations WHERE leave_id=?').bind(id).first():null;
      const preparedAllocation=await prepareLeaveAllocation(d1,{before,after});
      statements.unshift(...preparedAllocation.fences);
      statements.push(...preparedAllocation.statements);
      statements.push(d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)`)
        .bind(`AUD-${crypto.randomUUID()}`,"payroll",action.replaceAll("-","_"),"personnel_leave",id,adjustingTime?'اصلاح ساعت مرخصی پیش از تأیید نهایی':correcting?'اصلاح غیبت به درخواست مرخصی':action==="cancel-leave"?"حذف مرخصی با حفظ سابقه":action==="update-leave"?"ویرایش مرخصی":"ثبت مرخصی",JSON.stringify(before?{...before,allocation:previousAllocation}:null),JSON.stringify({...after,allocation:preparedAllocation.allocation}),user.id,user.displayName));
      if(reviewing&&after.status==="registered")statements.push(...await prepareLeavePenaltyRelief(d1,after));
      if(action==="save-leave"&&after.status==="registered")statements.push(...newHrRecordNotification(d1,user,"leave",id));
      else if(!adjustingTime&&(reviewing||after.status==="pending_supervisor"||after.status==="pending_manager"))statements.push(leaveReviewNotice(d1,after,after.status));
      if(action==='save-leave'&&after.leaveCategory!=='absence')
        statements.push(d1.prepare('INSERT INTO leave_request_sms(leave_id) VALUES(?)').bind(id));
      try { await d1.batch(statements); } catch (e) { if (String(e).includes("malformed JSON")) throw new Error("LEAVE_CONFLICT"); throw e; }
      operationSummary={type:"leave",id,action,status:after.status,warning:preparedAllocation.warning};
    } else if (["save-advance","update-advance"].includes(action)) {
      const updating=action==="update-advance",id=updating?text(payload,"id"):`ADV-${crypto.randomUUID()}`;
      if(!id)return Response.json({error:"شناسه مساعده الزامی است."},{status:400});
      const before=updating?await d1.prepare(`SELECT id,advance_no as advanceNo,personnel_id as personnelId,personnel_name as personnelName,
        request_date as requestDate,amount,installment_count as installmentCount,installment_amount as installmentAmount,
        first_deduction_period as firstDeductionPeriod,status,notes,updated_at as updatedAt FROM payroll_advances WHERE id=?`).bind(id).first<Record<string,unknown>>():null;
      if(updating&&!before)return Response.json({error:"مساعده موردنظر پیدا نشد."},{status:404});
      if(before&&text(payload,"expectedRevision")!==advanceRevision(before))return Response.json({error:"مساعده تغییر کرده است؛ فهرست را تازه کنید."},{status:409});
      const personnelId=text(payload,"personnelId");
      const person=await d1.prepare("SELECT id,full_name as fullName FROM personnel WHERE id=? AND (is_active=1 OR id=?)")
        .bind(personnelId,before?.personnelId||"").first<{id:string;fullName:string}>();
      const amountInput=typeof payload.amount==='number'||typeof payload.amount==='string'?parseIntegerInput(String(payload.amount),1):{valid:false,value:null};
      const countInput=typeof payload.installmentCount==='number'||typeof payload.installmentCount==='string'?parseIntegerInput(String(payload.installmentCount),1):{valid:false,value:null};
      const amount=amountInput.value,installmentCount=countInput.value;
      const requestDate=text(payload,"requestDate"),firstDeductionPeriod=text(payload,"firstDeductionPeriod");
      if(!person||!findGregorianDate(requestDate)||!/^1[34]\d{2}\/(0[1-9]|1[0-2])$/.test(firstDeductionPeriod)||!amountInput.valid||!countInput.valid||!amount||!installmentCount||installmentCount>36)
        return Response.json({error:"پرسنل، تاریخ، دوره کسر، مبلغ صحیح مثبت و تعداد اقساط ۱ تا ۳۶ معتبر وارد کنید."},{status:400});
      const advanceNo=before?String(before.advanceNo):`MS-${requestDate.replaceAll("/", "")}-${crypto.randomUUID().slice(0,5).toUpperCase()}`;
      const installmentAmount=Math.ceil(amount/installmentCount),notes=text(payload,"notes"),statements:D1PreparedStatement[]=[];
      if(before){
        statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM payroll_advances WHERE id=? AND personnel_id=? AND personnel_name=?
          AND request_date=? AND amount=? AND installment_count=? AND installment_amount=? AND first_deduction_period=? AND status=? AND notes=? AND updated_at=?)
          THEN 1 ELSE json('ADVANCE_CONFLICT') END`).bind(id,before.personnelId,before.personnelName,before.requestDate,before.amount,before.installmentCount,before.installmentAmount,before.firstDeductionPeriod,before.status,before.notes,before.updatedAt));
        statements.push(d1.prepare(`UPDATE payroll_advances SET personnel_id=?,personnel_name=?,request_date=?,amount=?,installment_count=?,installment_amount=?,first_deduction_period=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
          .bind(person.id,person.fullName,requestDate,amount,installmentCount,installmentAmount,firstDeductionPeriod,notes,id));
      }else statements.push(d1.prepare(`INSERT INTO payroll_advances(id,advance_no,personnel_id,personnel_name,request_date,amount,installment_count,installment_amount,first_deduction_period,notes,created_by_user_id,created_by_name)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,advanceNo,person.id,person.fullName,requestDate,amount,installmentCount,installmentAmount,firstDeductionPeriod,notes,user.id,user.displayName));
      const after={id,advanceNo,personnelId:person.id,personnelName:person.fullName,requestDate,amount,installmentCount,installmentAmount,firstDeductionPeriod,notes,status:before?.status||"active"};
      statements.push(d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?)`)
        .bind(`AUD-${crypto.randomUUID()}`,"payroll",updating?"update_advance":"create_advance","payroll_advance",id,`مساعده ${advanceNo} ${updating?"ویرایش":"ثبت"} شد`,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName));
      try{await d1.batch(statements);}catch(error){if(String(error).includes("malformed JSON"))throw new Error("ADVANCE_CONFLICT");throw error;}
      operationSummary={type:updating?"advance-update":"advance",advanceNo,installmentAmount};
    } else if (action === "set-advance-status") {
      const id = text(payload, "id"); const status = text(payload, "status");
      if (!id || !["active", "settled", "cancelled"].includes(status)) return Response.json({ error: "وضعیت مساعده معتبر نیست." }, { status: 400 });
      const before = await d1.prepare("SELECT * FROM payroll_advances WHERE id = ?").bind(id).first<Record<string, unknown>>();
      if (!before) return Response.json({ error: "مساعده موردنظر پیدا نشد." }, { status: 404 });
      await d1.prepare("UPDATE payroll_advances SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(status, id).run();
      operationSummary = { type: "advance-status", status };
      await writeAudit(user, { area: "payroll", action: "set_advance_status", entityType: "payroll_advance", entityId: id,
        summary: `وضعیت مساعده ${String(before.advance_no)} تغییر کرد`, before, after: { status } });
    } else if (action === "import-attendance") {
      const {rows, omittedRows} = importRowWindow(payload.rows, ATTENDANCE_IMPORT_ROW_LIMIT) as {rows: Array<Record<string, unknown>>; omittedRows: number};
      if (!rows.length) return Response.json({ error: "ردیف معتبری از فایل حضور‌وغیاب پیدا نشد." }, { status: 400 });
      const roster=await attendanceRoster(d1);
      const unmatched = new Set<string>(); let matchedRows = 0;
      const statements: D1PreparedStatement[]=[];
      const datedRows=rows.filter((row)=>String(row.workDate||'').trim());
      const invalidDates=[...new Set(datedRows.map((row)=>String(row.workDate||'').trim()).filter((date)=>!isValidJalaliDate(date)))];
      if(invalidDates.length)return Response.json({error:`تاریخ نامعتبر در فایل حضور: ${invalidDates.slice(0,5).join('، ')}. این روز در تقویم وجود ندارد.`},{status:400});
      // Device exports are daily summaries. An ambiguous identity/day would
      // overwrite other rows via ON CONFLICT instead of preserving them.
      const aliasRows=(await d1.prepare("SELECT source_key AS sourceKey,personnel_id AS personnelId FROM attendance_personnel_aliases")
        .all<{sourceKey:string;personnelId:string}>()).results;
      const aliases=new Map(aliasRows.map(row=>[row.sourceKey,row.personnelId]));
      const aliasTargets=new Set(aliases.values());
      // Confirmations are append-only. A mapping confirmed during parsing requires matching the whole file again.
      statements.push(d1.prepare("SELECT CASE WHEN (SELECT COUNT(*) FROM attendance_personnel_aliases)=? THEN 1 ELSE json('ATTENDANCE_ALIAS_CONFLICT') END").bind(aliases.size));
      if(aliases.size)statements.push(d1.prepare(`SELECT CASE WHEN (${aliasRosterSql})=? THEN 1 ELSE json('ATTENDANCE_ALIAS_CONFLICT') END`).bind(roster.snapshot));
      const seenDeviceDays = new Set<string>();
      const seenPersonnelDays = new Set<string>();
      for(const row of datedRows) {
        const deviceCode = String(row.deviceCode || row.personnelName || "").trim();
        const personnelName = String(row.personnelName || "").trim();
        if (!deviceCode || /^[0-9۰-۹٠-٩]+$/.test(personnelName))
          return Response.json({error:"هویت پرسنل در فایل حضور خوانا نیست. ستون نام و کد پرسنلی را بررسی کنید؛ هیچ ردیفی ثبت نشد."},{status:422});
        const deviceDay = JSON.stringify([deviceCode,String(row.workDate)]);
        if (seenDeviceDays.has(deviceDay))
          return Response.json({error:"برای یک شناسهٔ دستگاه و یک تاریخ چند ردیف در همین فایل وجود دارد؛ برای جلوگیری از بازنویسی تردد هیچ ردیفی ثبت نشد."},{status:422});
        seenDeviceDays.add(deviceDay);
        const {person,conflict}=resolveAttendanceIdentity(roster.people,row.deviceCode,personnelName,aliases);
        const personDay=person?JSON.stringify([person.id,String(row.workDate)]):'';
        if(personDay&&seenPersonnelDays.has(personDay))return Response.json({error:"برای یک پرسنل در یک روز چند ردیف با شناسه‌های متفاوت وجود دارد؛ هیچ ردیفی ثبت نشد."},{status:422});
        if(personDay)seenPersonnelDays.add(personDay);
        if(person && aliasTargets.has(person.id)){
          statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM attendance_records
            WHERE work_date=? AND ((personnel_id=? AND device_code<>?) OR (device_code=? AND personnel_id NOT IN ('',?))))
            THEN 1 ELSE json('ATTENDANCE_ALIAS_CONFLICT') END`).bind(String(row.workDate),person.id,deviceCode,deviceCode,person.id));
        }
        if(conflict)return Response.json({error:"کد و نام پرسنل در فایل حضور با هویت یکتا تطبیق ندارد؛ اطلاعات فایل را بازبینی کنید. هیچ ردیفی ثبت نشد."},{status:422});
        const before=await d1.prepare("SELECT personnel_id,status,hourly_leave_minutes FROM attendance_records WHERE device_code=? AND work_date=?").bind(deviceCode,String(row.workDate || "")).first<Record<string,unknown>>();
        if(before && before.personnel_id!==(person?.id||"") && (Number(before.hourly_leave_minutes)>0||isPrivateLeaveStatus(before.status)) && (!canAccessLeavePerson(access,String(before.personnel_id))||!canAccessLeavePerson(access,person?.id||"")))return Response.json({error:"دسترسی تغییر هویت سابقهٔ خصوصی مرخصی فعال نیست."},{status:403});
        const leaveValues=attendanceLeaveWriteValues(access,person?.id||"",row,before);
        const canWriteLeaves=canAccessLeavePerson(access,person?.id||"");
        // A device report can omit whole columns. Only supplied fields may replace an existing day.
        const updates=Object.entries(attendanceReportColumns)
          .filter(([field])=>row[field]!=null)
          .map(([,column])=>`${column}=excluded.${column}`);
        if(row.status!=null){
          if(canWriteLeaves)updates.push("status=excluded.status");
          else if(!isPrivateLeaveStatus(row.status))updates.push(`status=CASE WHEN ${privateAttendanceStatusSql} THEN attendance_records.status ELSE excluded.status END`);
        }
        if(canWriteLeaves&&row.hourlyLeaveMinutes!=null)updates.push("hourly_leave_minutes=excluded.hourly_leave_minutes");
        updates.push("source_file=excluded.source_file","created_by_user_id=excluded.created_by_user_id","created_by_name=excluded.created_by_name");
        statements.push(manualAttendanceImportFence(d1,deviceCode,String(row.workDate||''),person?.id||''));
        if(!access.all)statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM attendance_records WHERE device_code=? AND work_date=? AND personnel_id!=? AND (hourly_leave_minutes>0 OR ${privateAttendanceStatusSql})) THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(deviceCode,String(row.workDate || ""),person?.id||""));
        if (person) matchedRows += 1; else unmatched.add(String(row.personnelName || deviceCode || "ردیف بدون شناسه"));
        statements.push(d1.prepare(`INSERT INTO attendance_records (id, personnel_id, personnel_name, device_code, work_date, weekday, status, first_in, last_out,
          worked_minutes, overtime_minutes, undertime_minutes, delay_minutes, early_leave_minutes, hourly_leave_minutes, source_file, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(device_code, work_date) DO UPDATE SET personnel_id=excluded.personnel_id, personnel_name=excluded.personnel_name,
          ${updates.join(", ")}`)
          .bind(`ATT-${crypto.randomUUID()}`, person?.id || "", person?.fullName || String(row.personnelName || `شناسه ${deviceCode}`), deviceCode,
            String(row.workDate || ""), String(row.weekday || ""), String(leaveValues.status || ""), String(row.firstIn || ""), String(row.lastOut || ""),
            integer(row, "workedMinutes"), integer(row, "overtimeMinutes"), integer(row, "undertimeMinutes"), integer(row, "delayMinutes"),
            integer(row, "earlyLeaveMinutes"), integer(leaveValues, "hourlyLeaveMinutes"), text(payload, "sourceFile"), user.id, user.displayName));
      }
      const batchId = `IMP-${crypto.randomUUID()}`; const unmatchedRows = datedRows.length - matchedRows;
      statements.push(d1.prepare(`INSERT INTO payroll_import_batches (id, import_type, period_label, source_file, total_rows, matched_rows,
        unmatched_rows, detail_json, created_by_user_id, created_by_name) VALUES (?, 'attendance', ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(batchId, text(payload, "periodLabel"), text(payload, "sourceFile"), datedRows.length, matchedRows, unmatchedRows,
          JSON.stringify([...unmatched].slice(0, 100)), user.id, user.displayName));
      statements.push(audit.prepareAudit(d1,user, { area: "payroll", action: "import_attendance", entityType: "attendance", entityId: text(payload, "sourceFile"),
        summary: `${datedRows.length} ردیف حضور‌وغیاب وارد شد؛ ${matchedRows} ردیف تطبیق یافت`,
        after: { batchId, rows: datedRows.length, matchedRows, unmatchedRows, sourceFile: text(payload, "sourceFile") } }));
      await d1.batch(statements);
      operationSummary = { type: "attendance-import", totalRows: datedRows.length, matchedRows, unmatchedRows, omittedRows, unmatched: [...unmatched].slice(0, 20) };
    } else if (action === "import-payroll") {
      const {rows, omittedRows} = importRowWindow(payload.rows, PAYROLL_IMPORT_ROW_LIMIT) as {rows: Array<Record<string, unknown>>; omittedRows: number};
      const periodLabel = text(payload, "periodLabel");
      const validPeriod=(value:string)=>/^1[34]\d{2}\/(0[1-9]|1[0-2])$/.test(value);
      const filePeriod=text(payload,"filePeriod"),selectedPeriod=text(payload,"selectedPeriod");
      if(!validPeriod(periodLabel)||(filePeriod&&(!validPeriod(filePeriod)||filePeriod!==periodLabel))||(selectedPeriod&&!validPeriod(selectedPeriod)))return Response.json({error:"دورهٔ فایل و دورهٔ ثبت باید معتبر و یکسان باشند."},{status:422});
      if(selectedPeriod&&selectedPeriod!==periodLabel&&payload.periodConfirmed!==true)return Response.json({error:"دورهٔ فایل با دورهٔ انتخابی متفاوت است؛ ابتدا تغییر دوره را صریح تأیید کنید.",code:"PAYROLL_PERIOD_MISMATCH",selectedPeriod,filePeriod:periodLabel},{status:409});
      if (!rows.length || !/^1[34]\d{2}\/\d{2}$/.test(periodLabel)) return Response.json({ error: "دوره و ردیف‌های معتبر فایل حقوق الزامی است." }, { status: 400 });
      const personnel = await d1.prepare("SELECT id, personnel_no as personnelNo, full_name as fullName, agreed_salary as agreedSalary, service_route as serviceRoute FROM personnel").all<{ id: string; personnelNo: string; fullName: string; agreedSalary:number; serviceRoute:string }>();
      // Validate every matched new period before queuing any personnel or payroll writes.
      const preparedRows: Array<Record<string, unknown>> = [];
      for (const sourceRow of rows) {
        const person = findPersonnelIdentityMatch(personnel.results, sourceRow.personnelNo, sourceRow.personnelName) as typeof personnel.results[number] | undefined;
        if (!person) { preparedRows.push(sourceRow); continue; }
        const existing = await d1.prepare("SELECT p.*,s.entry_id AS source_id,s.legacy_hold,s.monthly_base_rial,s.agreed_basis,s.source_minutes,s.source_amount_rial FROM payroll_entries p LEFT JOIN payroll_overtime_sources s ON s.entry_id=p.id WHERE period_label=? AND personnel_id=?").bind(periodLabel, person.id).first<Record<string,unknown>>();
        if(existing?.legacy_hold && existing.monthly_base_rial == null && !number(sourceRow,"overtimeMonthlyBase"))
          return Response.json({error:"مبنای ماهانهٔ اضافه‌کاری این ردیف تاریخی مشخص نیست. ابتدا مبنای مستند را در ویرایش ردیف حقوق ثبت کنید."},{status:422});
        if(text(sourceRow,"overtimeMonthlyBase") && (!Number.isSafeInteger(number(sourceRow,"overtimeMonthlyBase")) || number(sourceRow,"overtimeMonthlyBase")<=0))
          return Response.json({error:"مبنای ماهانهٔ مستند باید مبلغ صحیح و مثبت ریالی باشد."},{status:422});
        if(existing?.source_id) {
          existing.overtime_minutes=existing.source_minutes;
          existing.overtime_amount=existing.source_amount_rial;
        }
        try { preparedRows.push({...mergePayrollImport(sourceRow, existing), hasSalaryRow:Boolean(existing), savedMonthlyBase:existing?.monthly_base_rial, savedAgreedBasis:existing?.agreed_basis}); }
        catch (error) { return Response.json({error:error instanceof Error?error.message:"ستون‌های مالی الزامی کامل نیست."},{status:400}); }
      }
      const statements: D1PreparedStatement[] = []; const unmatched = new Set<string>(); let matchedRows = 0;
      const importedBankChanges:Array<{id:string;before:Record<string,unknown>;after:Record<string,unknown>}>=[];
      for (const sourceRow of preparedRows) {
        const row={...sourceRow};
        const person = findPersonnelIdentityMatch(personnel.results, row.personnelNo, row.personnelName) as typeof personnel.results[number] | undefined;
        if (!person) { unmatched.add(String(row.personnelName || row.personnelNo || "ردیف بدون شناسه")); continue; }
        matchedRows += 1;
        const bankBefore=await d1.prepare("SELECT bank_name as bankName,card_no as cardNo,iban,account_holder_name as accountHolderName FROM personnel WHERE id=?").bind(person.id).first<Record<string,unknown>>();
        // A serializer-generated export mask means preserve, never a real bank edit.
        if(isMaskedPersonnelBank(row.iban)&&text(row,"iban")===maskPersonnelIban(bankBefore?.iban))delete row.iban;
        const bankAfter={...bankBefore};
        for(const key of ["bankName","cardNo","iban","accountHolderName"]){
          // Keep the legacy numeric-zero-as-blank import rule; normalize once for
          // permission comparison, bound SQL values, and the resulting audit.
          row[key]=String(row[key]||"").trim();
          if(isMaskedPersonnelBank(row[key]))return Response.json({error:"مقدار پوشانده‌شده قابل ذخیره نیست."},{status:400});
          if(row[key])bankAfter[key]=row[key];
        }
        if(JSON.stringify(bankBefore)!==JSON.stringify(bankAfter)){
          await requireRolePermission(user,"payroll","edit");
          importedBankChanges.push({id:person.id,before:bankBefore||{},after:bankAfter});
        }
        const privateBefore=canAccessLeavePerson(access,person.id)?null:await d1.prepare("SELECT reported_leave_days,reported_leave_minutes,total_leave_used_text FROM payroll_entries WHERE period_label=? AND personnel_id=?").bind(periodLabel,person.id).first();
        const leaveValues=payrollLeaveWriteValues(access,person.id,row,privateBefore);
        const agreedSalary=row.hasSalaryRow?(row.savedAgreedBasis?Number(row.savedMonthlyBase):0):person.agreedSalary;
        const calculated = payrollTotalsForPerson(row, {...person,agreedSalary}, periodLabel);
        const automatic=await reportPenaltyAmount(d1,person.id,periodLabel);
        const grossPay=calculated.grossPay,totalDeductions=calculated.totalDeductions+automatic,netPay=calculated.netPay-automatic;
        statements.push(d1.prepare(`UPDATE personnel SET
          employment_start_date = COALESCE(NULLIF(?, ''), employment_start_date),
          job_title = COALESCE(NULLIF(?, ''), job_title), marital_status = COALESCE(NULLIF(?, ''), marital_status),
          children_count = CASE WHEN ? = '' THEN children_count ELSE ? END,
          insurance_history = COALESCE(NULLIF(?, ''), insurance_history), bank_name = COALESCE(NULLIF(?, ''), bank_name),
          card_no = COALESCE(NULLIF(?, ''), card_no), iban = COALESCE(NULLIF(?, ''), iban),
          account_holder_name = COALESCE(NULLIF(?, ''), account_holder_name), updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(String(row.employmentStartDate || ""), String(row.jobTitle || ""), String(row.maritalStatus || ""),
            row.childrenCount === "" || row.childrenCount === undefined ? "" : String(row.childrenCount), integer(row, "childrenCount"),
            String(row.insuranceHistory || ""), String(row.bankName || ""), String(row.cardNo || ""), String(row.iban || ""),
            String(row.accountHolderName || ""), person.id));
        statements.push(reportPenaltyFence(d1,person.id,periodLabel,automatic));
        statements.push(d1.prepare(`INSERT INTO payroll_entries (id, period_label, personnel_id, personnel_name, work_days,
          reported_leave_days, reported_leave_minutes, total_leave_used_text, base_salary,
          overtime_minutes, overtime_amount, undertime_minutes, undertime_amount, lunch_cost, disciplinary_fine, performance_fine,
          performance_reward, advance_deduction, advance_sequence, insurance_deduction, tax_deduction,
          other_earnings, other_deductions, service_driver_cost, gross_pay, total_deductions, net_pay, notes,
          created_by_user_id, created_by_name,daily_report_fine) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(period_label, personnel_id) DO UPDATE SET daily_report_fine=excluded.daily_report_fine, personnel_name=excluded.personnel_name, work_days=excluded.work_days,
          reported_leave_days=${canAccessLeavePerson(access,person.id)?"excluded.reported_leave_days":"payroll_entries.reported_leave_days"}, reported_leave_minutes=${canAccessLeavePerson(access,person.id)?"excluded.reported_leave_minutes":"payroll_entries.reported_leave_minutes"},
          total_leave_used_text=${canAccessLeavePerson(access,person.id)?"excluded.total_leave_used_text":"payroll_entries.total_leave_used_text"},
          base_salary=excluded.base_salary, overtime_minutes=excluded.overtime_minutes, overtime_amount=excluded.overtime_amount,
          undertime_minutes=excluded.undertime_minutes, undertime_amount=excluded.undertime_amount, lunch_cost=excluded.lunch_cost,
          disciplinary_fine=excluded.disciplinary_fine, performance_fine=excluded.performance_fine, performance_reward=excluded.performance_reward,
          advance_deduction=excluded.advance_deduction, advance_sequence=excluded.advance_sequence,
          insurance_deduction=excluded.insurance_deduction, tax_deduction=excluded.tax_deduction,
          other_earnings=excluded.other_earnings, other_deductions=excluded.other_deductions, service_driver_cost=excluded.service_driver_cost,
          gross_pay=excluded.gross_pay, total_deductions=excluded.total_deductions, net_pay=excluded.net_pay,
          notes=excluded.notes, updated_at=CURRENT_TIMESTAMP`)
          .bind(`PAY-${crypto.randomUUID()}`, periodLabel, person.id, person.fullName, number(row, "workDays"),
            number(leaveValues, "reportedLeaveDays"), integer(leaveValues, "reportedLeaveMinutes"), String(leaveValues.totalLeaveUsedText || ""), calculated.baseSalary,
            integer(row, "overtimeMinutes"), number(row, "overtimeAmount"), integer(row, "undertimeMinutes"), number(row, "undertimeAmount"),
            number(row, "lunchCost"), number(row, "disciplinaryFine"), number(row, "performanceFine"), number(row, "performanceReward"), number(row, "advanceDeduction"),
            integer(row, "advanceSequence"), number(row, "insuranceDeduction"), number(row, "taxDeduction"), number(row, "otherEarnings"),
            number(row, "otherDeductions"), calculated.serviceCost, grossPay, totalDeductions, netPay,
            String(row.notes ?? `ورود از ${text(payload, "sourceFile")}`), user.id, user.displayName,automatic));
        statements.push(...payrollSourceStatements(d1,person.id,periodLabel,monthlyOvertimeBase({saved:row.savedMonthlyBase,agreed:agreedSalary,explicit:number(row,"overtimeMonthlyBase"),earned:calculated.baseSalary,workDays:number(row,"workDays"),monthDays:jalaliMonthDays(periodLabel)}),agreedSalary>0));
      }
      const batchId = `IMP-${crypto.randomUUID()}`; const unmatchedRows = rows.length - matchedRows;
      await d1.prepare(`INSERT INTO payroll_import_batches (id, import_type, period_label, source_file, total_rows, matched_rows,
        unmatched_rows, detail_json, created_by_user_id, created_by_name) VALUES (?, 'payroll', ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(batchId, periodLabel, text(payload, "sourceFile"), rows.length, matchedRows, unmatchedRows,
          payrollImportReceiptDetail({status: 'pending', unmatched}), user.id, user.displayName).run();
      for(const change of importedBankChanges) statements.push(audit.prepareAudit(d1,user,{area:'payroll',action:'update_personnel_bank_import',
        entityType:'personnel',entityId:change.id,summary:'ویرایش اطلاعات بانکی از فایل حقوق',before:change.before,after:change.after}));
      statements.push(audit.prepareAudit(d1,user,{area:'payroll',action:'import_payroll',entityType:'payroll_import',entityId:batchId,
        summary:`فایل حقوق ${periodLabel}: ${matchedRows} ردیف تطبیق و ثبت شد`,after:{sourceFile:text(payload,"sourceFile"),totalRows:rows.length,matchedRows,unmatchedRows}}));
      statements.push(d1.prepare("UPDATE payroll_import_batches SET detail_json = ? WHERE id = ?")
        .bind(payrollImportReceiptDetail({status: 'complete', unmatched}), batchId));
      try {
        await d1.batch(statements);
      } catch (importError) {
        // A lost response can follow a successful commit. Never relabel its completed receipt.
        try {
          await d1.prepare("UPDATE payroll_import_batches SET detail_json = ? WHERE id = ? AND json_extract(detail_json,'$.status')='pending'")
            .bind(payrollImportReceiptDetail({status: 'failed', unmatched, error: 'هیچ ردیفی از این ورود ثبت نشد'}),batchId).run();
        } catch { /* Preserve the original transaction error if the receipt database is unavailable. */ }
        throw importError;
      }
      operationSummary = { type: "payroll-import", totalRows: rows.length, matchedRows, unmatchedRows, omittedRows, unmatched: [...unmatched].slice(0, 20) };
    } else if (action === "save-payroll") {
      const periodLabel = text(payload, "periodLabel"); const personnelId = text(payload, "personnelId");
      const person = await d1.prepare("SELECT id, full_name as fullName, agreed_salary as agreedSalary, service_route as serviceRoute FROM personnel WHERE id = ? AND is_active = 1").bind(personnelId).first<{ id: string; fullName: string; agreedSalary:number; serviceRoute:string }>();
      if (jalaliMonthDays(periodLabel)===null || !person) return Response.json({ error: "دوره حقوق و پرسنل فعال را انتخاب کنید." }, { status: 400 });
      const id = text(payload, "id") || `PAY-${crypto.randomUUID().slice(0, 10)}`;
      const basis=await d1.prepare(`SELECT s.monthly_base_rial,s.agreed_basis,s.legacy_hold FROM payroll_overtime_sources s
        JOIN payroll_entries p ON p.id=s.entry_id WHERE p.personnel_id=? AND p.period_label=?`).bind(personnelId,periodLabel).first<{monthly_base_rial:number|null;agreed_basis:number;legacy_hold:number}>();
      const missingBasis=Boolean(basis?.legacy_hold && basis.monthly_base_rial===null);
      const confirmedBasis=number(payload,"overtimeMonthlyBase");
      if((missingBasis || text(payload,"overtimeMonthlyBase")) && (!Number.isSafeInteger(confirmedBasis)||confirmedBasis<=0))
        return Response.json({error:"مبنای ماهانهٔ مستند اضافه‌کاری را به ریال وارد کنید."},{status:422});
      const before = await d1.prepare("SELECT * FROM payroll_entries WHERE period_label = ? AND personnel_id = ?").bind(periodLabel, personnelId).first();
      const agreedSalary=before?(basis?.agreed_basis?Number(basis.monthly_base_rial):0):person.agreedSalary;
      const calculated = payrollTotalsForPerson(payload,{...person,agreedSalary},periodLabel);
      const automatic=await reportPenaltyAmount(d1,person.id,periodLabel);
        const grossPay=calculated.grossPay,totalDeductions=calculated.totalDeductions+automatic,netPay=calculated.netPay-automatic;
      // Foreign private leave values are immutable through salary operations,
      // including forged explicit inputs and creation of a new payroll period.
      const leaveValues=payrollLeaveWriteValues(access,personnelId,payload,before);
      const existingId = before ? String((before as Record<string, unknown>).id) : id;
      const payrollWrite=d1.prepare(`INSERT INTO payroll_entries (id, period_label, personnel_id, personnel_name, work_days,
        reported_leave_days, reported_leave_minutes, total_leave_used_text, base_salary,
        overtime_minutes, overtime_amount, undertime_minutes, undertime_amount, lunch_cost, disciplinary_fine, performance_fine,
        performance_reward, advance_deduction, advance_sequence, insurance_deduction, tax_deduction,
        other_earnings, other_deductions, service_driver_cost, gross_pay, total_deductions, net_pay, notes,
        created_by_user_id, created_by_name,daily_report_fine) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(period_label, personnel_id) DO UPDATE SET daily_report_fine=excluded.daily_report_fine, personnel_name = excluded.personnel_name, work_days = excluded.work_days,
        reported_leave_days = ${canAccessLeavePerson(access,personnelId)?"excluded.reported_leave_days":"payroll_entries.reported_leave_days"}, reported_leave_minutes = ${canAccessLeavePerson(access,personnelId)?"excluded.reported_leave_minutes":"payroll_entries.reported_leave_minutes"},
        total_leave_used_text = ${canAccessLeavePerson(access,personnelId)?"excluded.total_leave_used_text":"payroll_entries.total_leave_used_text"},
        base_salary = excluded.base_salary, overtime_minutes = excluded.overtime_minutes, overtime_amount = excluded.overtime_amount,
        undertime_minutes = excluded.undertime_minutes, undertime_amount = excluded.undertime_amount, lunch_cost = excluded.lunch_cost,
        disciplinary_fine = excluded.disciplinary_fine, performance_fine = excluded.performance_fine, performance_reward = excluded.performance_reward,
        advance_deduction = excluded.advance_deduction, advance_sequence = excluded.advance_sequence,
        insurance_deduction = excluded.insurance_deduction, tax_deduction = excluded.tax_deduction,
        other_earnings = excluded.other_earnings, other_deductions = excluded.other_deductions,
        service_driver_cost = excluded.service_driver_cost, gross_pay = excluded.gross_pay,
        total_deductions = excluded.total_deductions, net_pay = excluded.net_pay, notes = excluded.notes,
        updated_at = CURRENT_TIMESTAMP`)
        .bind(existingId, periodLabel, personnelId, person.fullName, number(payload, "workDays"),
          number(leaveValues, "reportedLeaveDays"), integer(leaveValues, "reportedLeaveMinutes"), text(leaveValues, "totalLeaveUsedText"), calculated.baseSalary,
          integer(payload, "overtimeMinutes"), number(payload, "overtimeAmount"), integer(payload, "undertimeMinutes"), number(payload, "undertimeAmount"),
          number(payload, "lunchCost"), number(payload, "disciplinaryFine"), number(payload, "performanceFine"), number(payload, "performanceReward"), number(payload, "advanceDeduction"),
          integer(payload, "advanceSequence"), number(payload, "insuranceDeduction"), number(payload, "taxDeduction"), number(payload, "otherEarnings"),
          number(payload, "otherDeductions"), calculated.serviceCost, grossPay, totalDeductions, netPay,
          text(payload, "notes"), user.id, user.displayName,automatic);
      const receipt=d1.prepare(`INSERT INTO audit_events (id,area,action,entity_type,entity_id,summary,
        before_data,after_data,created_by_user_id,created_by_name)
        SELECT ?,'payroll',?,'payroll_entry',p.id,?,?,json_patch(?,json_object(
          'overtimeMinutes',p.overtime_minutes,'overtimeAmount',p.overtime_amount,'grossPay',p.gross_pay,
          'totalDeductions',p.total_deductions,'netPay',p.net_pay)),?,?
        FROM payroll_entries p WHERE p.period_label=? AND p.personnel_id=?`)
        .bind(`AUD-${crypto.randomUUID()}`,before?"update_payroll":"create_payroll",`حقوق ${person.fullName} برای ${periodLabel} ذخیره شد`,
          JSON.stringify(before??{}),JSON.stringify({...leaveValues,dailyReportFine:automatic}),user.id,user.displayName,periodLabel,personnelId);
      await d1.batch([reportPenaltyFence(d1,personnelId,periodLabel,automatic),payrollWrite,
        ...payrollSourceStatements(d1,personnelId,periodLabel,monthlyOvertimeBase({saved:basis?.monthly_base_rial,agreed:agreedSalary,explicit:confirmedBasis,earned:calculated.baseSalary,workDays:number(payload,"workDays"),monthDays:jalaliMonthDays(periodLabel)}),agreedSalary>0),receipt]);
    } else return Response.json({ error: "عملیات حقوق و پرسنل شناخته نشد." }, { status: 400 });

    const includePayroll=await hasRolePermission(user,"payroll","view");
    if(!includePayroll||new URL(request.url).searchParams.get("scope")==="leaves")return Response.json({...await responseLeaveData(d1,access,user),operationSummary});
    return fullPayrollAfterWrite(d1,user,access,operationSummary);
  } catch (error) {
    if(error instanceof HrRequestEditError||error instanceof PersonnelWorkError)return Response.json({error:error.message},{status:error.status});
    if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message = error instanceof Error ? error.message : "";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : (message.includes("LEAVE_CONFLICT")||message.includes("ADVANCE_CONFLICT")||message.includes("REPORT_FINE_CONFLICT")||message.includes("malformed JSON")) ? 409 : 500;
    return Response.json({ error: status === 409 ? message.includes("ADVANCE_CONFLICT")?"مساعده هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.":"سابقه هم‌زمان تغییر کرده یا با مرخصی دیگری تداخل دارد؛ فهرست را تازه کنید." : status === 401 ? "ابتدا وارد سامانه شوید." : status === 403 ? "سطح دسترسی لازم برای این عملیات فعال نیست." : message || "ذخیره اطلاعات حقوق انجام نشد." }, { status });
  }
}
