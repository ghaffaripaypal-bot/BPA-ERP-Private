import {DAILY_REPORT_RECIPIENT,displayReportDate,calendarStart,factoryWorkday,tehranDay} from './daily-work-report.mjs';
import {dailyReportPolicy} from './daily-report-policy.mjs';
// Owner-confirmed account identities; phone/full-name matches were checked in the source personnel master.
export const approvedReportPersonnel={
 'usr-yazdan':'PER-HR-021','usr-arefnia':'PER-HR-012','usr-abdoli':'PER-HR-002','usr-karimi':'PER-HR-007','usr-ghavamzadeh':'PER-HR-003','usr-vahedi':'PER-HR-039','usr-danesh':'PER-HR-037','usr-azizi':'PER-HR-005','usr-saghian':'PER-HR-016','usr-0a582200-0':'PER-HR-001','usr-bc8e5274-9':'PER-HR-018','usr-d78c72f4-1':'PER-HR-015','usr-efa5be24-6':'PER-HR-011','usr-e4973021-6':'PER-HR-010'};
export const penaltyJalaliDate=date=>displayReportDate(date).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
export const penaltyPeriod=date=>penaltyJalaliDate(date).slice(0,7);
export const reportPenaltyRial=ordinal=>dailyReportPolicy.penalty.firstRial+(ordinal-1)*dailyReportPolicy.penalty.stepRial;
const excused='excused_leave';
const active="status<>'excused_leave'";
const totalPenaltySql=`(SELECT COALESCE(SUM(amount_rial),0) FROM daily_report_penalties WHERE personnel_id=? AND period_label=? AND ${active})`;
const payrollDeltaSql=`UPDATE payroll_entries SET total_deductions=total_deductions+${totalPenaltySql}-daily_report_fine,
 net_pay=net_pay-(${totalPenaltySql}-daily_report_fine),daily_report_fine=${totalPenaltySql},updated_at=CURRENT_TIMESTAMP WHERE personnel_id=? AND period_label=?`;

export async function ensureReportPenaltySchema(db){
 await db.batch([
 db.prepare(`CREATE TABLE IF NOT EXISTS daily_report_penalty_links(user_id TEXT PRIMARY KEY,personnel_id TEXT NOT NULL UNIQUE,source TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
 db.prepare(`CREATE TABLE IF NOT EXISTS daily_report_penalties(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,personnel_id TEXT NOT NULL DEFAULT '',report_date TEXT NOT NULL,period_label TEXT NOT NULL,ordinal INTEGER NOT NULL,amount_rial INTEGER NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(user_id,report_date),UNIQUE(user_id,period_label,ordinal))`)]);
 const cols=(await db.prepare('PRAGMA table_info(payroll_entries)').all()).results;
 if(cols.length&&!cols.some(c=>c.name==='daily_report_fine'))await db.prepare('ALTER TABLE payroll_entries ADD COLUMN daily_report_fine REAL NOT NULL DEFAULT 0').run();
 await syncReportPenaltyLinks(db);
}

export async function syncReportPenaltyLinks(db){
 if((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='personnel'").first()))await db.batch(Object.entries(approvedReportPersonnel).map(([user,person])=>db.prepare(`INSERT OR IGNORE INTO daily_report_penalty_links(user_id,personnel_id,source) SELECT ?,?,'owner-confirmed-2026-10-19' WHERE EXISTS(SELECT 1 FROM factory_users WHERE id=?) AND EXISTS(SELECT 1 FROM personnel WHERE id=?)`).bind(user,person,user,person)));
}
export async function reportPenaltyAmount(db,personnelId,period){return Number((await db.prepare(`SELECT ${totalPenaltySql} AS amount`).bind(personnelId,period).first())?.amount||0);}
export function reportPenaltyFence(db,personnelId,period,amount){return db.prepare(`SELECT CASE WHEN ${totalPenaltySql}=? THEN 1 ELSE json('REPORT_FINE_CONFLICT') END`).bind(personnelId,period,amount);}
export async function reportPenaltyData(db){await ensureReportPenaltySchema(db);return (await db.prepare(`SELECT f.id,f.user_id AS userId,u.display_name AS userName,f.personnel_id AS personnelId,p.full_name AS personnelName,f.report_date AS reportDate,f.period_label AS periodLabel,f.ordinal,f.amount_rial AS amountRial,f.status,f.created_at AS createdAt FROM daily_report_penalties f JOIN factory_users u ON u.id=f.user_id LEFT JOIN personnel p ON p.id=f.personnel_id ORDER BY f.report_date DESC,f.user_id`).all()).results;}

export async function approvedReportLeaveAvailable(db){
 return Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='personnel_leaves'").first());
}
// Date inputs are canonical Jalali dates. Old records without a populated range cover their start date.
export function approvedReportLeaveSql(personnel,date){
 return `EXISTS (SELECT 1 FROM personnel_leaves l WHERE l.personnel_id=${personnel} AND l.status='registered'
  AND l.leave_category IN ('annual','sick','incentive') AND l.leave_type='daily'
  AND CASE
   WHEN CASE WHEN json_valid(l.covered_dates) THEN json_array_length(l.covered_dates)>0 ELSE 0 END
   THEN (${date}) IN (SELECT value FROM json_each(l.covered_dates) WHERE type='text')
   WHEN l.covered_dates IN ('','[]') OR l.covered_dates IS NULL
   THEN (${date}) BETWEEN l.leave_date AND COALESCE(NULLIF(l.leave_end_date,''),l.leave_date)
   ELSE 0 END)`;
}
const payrollStep=(db,id,period,where='')=>db.prepare(payrollDeltaSql+where).bind(id,period,id,period,id,period,id,period);
const leaveExemption=(db,person,date)=>db.prepare(`SELECT ${approvedReportLeaveSql('?','?')} AS exempt`).bind(person,penaltyJalaliDate(date),penaltyJalaliDate(date));
const confirmedPenaltySql="EXISTS(SELECT 1 FROM audit_events a WHERE a.id='AUD-'||p.id AND a.entity_type='daily_report_penalty' AND a.action='daily_report_penalty' AND a.created_by_user_id='system')";

function leaveFineRelief(db,row,now,hasPayroll){
 const id='DRF-'+row.user_id+'-'+row.report_date,person=row.personnel_id,date=penaltyJalaliDate(row.report_date);
 const period=penaltyPeriod(row.report_date),currentPeriod=penaltyPeriod(tehranDay(now));
 const candidate=`FROM daily_report_penalties p WHERE p.id=? AND p.status='posted' AND p.personnel_id=? AND ${confirmedPenaltySql}
 AND ${approvedReportLeaveSql('p.personnel_id','?')}`+(hasPayroll?`
 AND NOT EXISTS(SELECT 1 FROM payroll_entries e WHERE e.personnel_id=p.personnel_id AND e.period_label=p.period_label
 AND (e.period_label<>? OR e.daily_report_fine<>(SELECT COALESCE(SUM(f.amount_rial),0) FROM daily_report_penalties f
 WHERE f.personnel_id=p.personnel_id AND f.period_label=p.period_label AND f.status<>'excused_leave')))`:'');
 const candidateArgs=hasPayroll?[id,person,date,date,currentPeriod]:[id,person,date,date];
 const auditId='AUD-LEAVE-'+crypto.randomUUID();
 const statements=[db.prepare(`INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
  SELECT ?,'payroll','daily_report_penalty_leave_excused','daily_report_penalty',p.id,'رفع جریمهٔ خودکار به علت مرخصی تأییدشده',
  json_object('amountRial',p.amount_rial,'status',p.status),json_object('amountRial',0,'status','excused_leave'),'system','زمان‌بند گزارش روزانه' ${candidate}`).bind(auditId,...candidateArgs),
  db.prepare(`UPDATE daily_report_penalties SET status='excused_leave' WHERE id=? AND EXISTS (SELECT 1 ${candidate})`).bind(id,...candidateArgs)];
 if(period===currentPeriod){
  const amount=`${dailyReportPolicy.penalty.firstRial}+${dailyReportPolicy.penalty.stepRial}*
   (SELECT COUNT(*) FROM daily_report_penalties previous WHERE previous.user_id=p.user_id AND previous.period_label=p.period_label
    AND previous.status<>'excused_leave' AND previous.ordinal<p.ordinal)`;
  const changed=`p.personnel_id=? AND p.user_id=? AND p.period_label=? AND p.status='posted'
   AND EXISTS(SELECT 1 FROM audit_events WHERE id=?) AND ${confirmedPenaltySql} AND p.amount_rial<>(${amount})`;
  const args=[person,row.user_id,period,auditId];
  statements.push(db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
   SELECT ?||':'||p.id,'payroll','daily_report_penalty_reprice','daily_report_penalty',p.id,'بازمحاسبهٔ جریمهٔ خودکار پس از اعمال مرخصی',
   json_object('amountRial',p.amount_rial),json_object('amountRial',${amount}),'system','زمان‌بند گزارش روزانه'
   FROM daily_report_penalties p WHERE ${changed}`).bind(auditId,...args),
   db.prepare(`UPDATE daily_report_penalties AS p SET amount_rial=${amount} WHERE ${changed}`).bind(...args));
 }
 if(hasPayroll)statements.push(db.prepare(payrollDeltaSql+` AND period_label=? AND EXISTS(SELECT 1 FROM audit_events WHERE id=?)`)
  .bind(person,period,person,period,person,period,person,period,currentPeriod,auditId));
 statements.push(db.prepare("UPDATE daily_report_breaches SET status=? WHERE user_id=? AND report_date=? AND status<>?")
  .bind(excused,row.user_id,row.report_date,excused));
 return statements;
}

/** Reconcile the recent automatic charges in the approval transaction.
 * The deadline job also reconciles eligible records outside this bounded batch.
 */
export async function prepareLeavePenaltyRelief(db,leave,now=new Date()){
 if(leave.status!=='registered'||leave.leaveType!=='daily'||!['annual','sick','incentive'].includes(leave.leaveCategory))return [];
 const covered=new Set(JSON.parse(leave.coveredDates||'[]'));
 const records=(await db.prepare(`SELECT p.user_id,p.personnel_id,p.report_date FROM daily_report_penalties p
  JOIN daily_report_penalty_links l ON l.user_id=p.user_id AND l.personnel_id=p.personnel_id
  WHERE p.personnel_id=? AND p.status='posted' AND
  (p.period_label=? OR NOT EXISTS(SELECT 1 FROM payroll_entries e WHERE e.personnel_id=p.personnel_id AND e.period_label=p.period_label))
  ORDER BY p.report_date DESC`).bind(leave.personnelId,penaltyPeriod(tehranDay(now))).all()).results;
 return records.filter(row=>covered.has(penaltyJalaliDate(row.report_date))).slice(0,12).flatMap(row=>leaveFineRelief(db,row,now,true));
}
export async function postDailyReportPenalties(db,now=new Date()){
 await syncReportPenaltyLinks(db);
 const canCheckLeave=await approvedReportLeaveAvailable(db);
 const hasPayroll=Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='payroll_entries'").first());
 const rows=(await db.prepare(`SELECT b.user_id,b.report_date,b.deadline_at,l.personnel_id,
 f.status AS existing_status FROM daily_report_breaches b JOIN factory_users u ON u.id=b.user_id AND u.is_active=1
 LEFT JOIN daily_report_penalty_links l ON l.user_id=b.user_id
 LEFT JOIN daily_report_penalties f ON f.user_id=b.user_id AND f.report_date=b.report_date
 WHERE b.user_id<>? AND b.report_date>=? AND b.deadline_at<?
 AND (f.id IS NULL OR (${canCheckLeave?'1':'0'}=1 AND f.status='posted' AND l.personnel_id=f.personnel_id AND (b.status<>'excused_leave' OR f.period_label=?)))
 ORDER BY b.report_date,b.user_id`).bind(DAILY_REPORT_RECIPIENT,calendarStart,now.toISOString(),penaltyPeriod(tehranDay(now))).all()).results;
 for(const row of rows){
  if(!factoryWorkday(row.report_date).working)continue;
  const person=row.personnel_id||'';
  if(canCheckLeave&&person&&(await leaveExemption(db,person,row.report_date).first())?.exempt){
   await db.batch(leaveFineRelief(db,row,now,hasPayroll));
   continue;
  }
  if(row.existing_status)continue;
  const period=penaltyPeriod(row.report_date),id='DRF-'+row.user_id+'-'+row.report_date,stamp=now.toISOString();
  const leaveFence=canCheckLeave&&person?` HAVING NOT ${approvedReportLeaveSql('?','?')}`:'';
  const fenceArgs=leaveFence?[person,penaltyJalaliDate(row.report_date),penaltyJalaliDate(row.report_date)]:[];
  const statements=[db.prepare(`INSERT OR IGNORE INTO daily_report_penalties(id,user_id,personnel_id,report_date,period_label,ordinal,amount_rial,status,created_at)
   SELECT ?,?,?,?,?,COALESCE(MAX(ordinal),0)+1,(${dailyReportPolicy.penalty.firstRial}+COALESCE(SUM(${active}),0)*${dailyReportPolicy.penalty.stepRial}),?,?
   FROM daily_report_penalties WHERE user_id=? AND period_label=?${leaveFence}`)
   .bind(id,row.user_id,person,row.report_date,period,person?'posted':'unmapped',stamp,row.user_id,period,...fenceArgs)];
  if(person&&hasPayroll)statements.push(payrollStep(db,person,period));
  statements.push(db.prepare(`INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
   SELECT 'AUD-'||id,'payroll','daily_report_penalty','daily_report_penalty',id,'جریمهٔ عدم ارسال گزارش در مهلت؛ دورهٔ ماه شمسی','{}',json_object('userId',user_id,'personnelId',personnel_id,'reportDate',report_date,'period',period_label,'ordinal',ordinal,'amountRial',amount_rial,'status',status),'system','زمان‌بند گزارش روزانه' FROM daily_report_penalties WHERE id=?`).bind(id),
   db.prepare("UPDATE daily_report_breaches SET status=? WHERE user_id=? AND report_date=? AND EXISTS(SELECT 1 FROM daily_report_penalties WHERE id=?)")
   .bind(person?'penalty_posted':'penalty_needs_personnel',row.user_id,row.report_date,id));
  await db.batch(statements);
 }
 return {checked:rows.length};
}
