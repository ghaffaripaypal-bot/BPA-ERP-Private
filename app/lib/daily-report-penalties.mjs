import {DAILY_REPORT_RECIPIENT,displayReportDate,calendarStart,factoryWorkday} from './daily-work-report.mjs';
import {dailyReportPolicy} from './daily-report-policy.mjs';
// Owner-confirmed account identities; phone/full-name matches were checked in the source personnel master.
export const approvedReportPersonnel={
 'usr-yazdan':'PER-HR-021','usr-arefnia':'PER-HR-012','usr-abdoli':'PER-HR-002','usr-karimi':'PER-HR-007','usr-ghavamzadeh':'PER-HR-003','usr-vahedi':'PER-HR-039','usr-danesh':'PER-HR-037','usr-azizi':'PER-HR-005','usr-saghian':'PER-HR-016','usr-0a582200-0':'PER-HR-001','usr-bc8e5274-9':'PER-HR-018','usr-d78c72f4-1':'PER-HR-015','usr-efa5be24-6':'PER-HR-011','usr-e4973021-6':'PER-HR-010'};
export const penaltyPeriod=date=>displayReportDate(date).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).slice(0,7);
export const reportPenaltyRial=ordinal=>dailyReportPolicy.penalty.firstRial+(ordinal-1)*dailyReportPolicy.penalty.stepRial;
export async function ensureReportPenaltySchema(db){
 await db.batch([
 db.prepare(`CREATE TABLE IF NOT EXISTS daily_report_penalty_links(user_id TEXT PRIMARY KEY,personnel_id TEXT NOT NULL UNIQUE,source TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
 db.prepare(`CREATE TABLE IF NOT EXISTS daily_report_penalties(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,personnel_id TEXT NOT NULL DEFAULT '',report_date TEXT NOT NULL,period_label TEXT NOT NULL,ordinal INTEGER NOT NULL,amount_rial INTEGER NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(user_id,report_date),UNIQUE(user_id,period_label,ordinal))`)]);
 const cols=(await db.prepare('PRAGMA table_info(payroll_entries)').all()).results;
 if(cols.length&&!cols.some(c=>c.name==='daily_report_fine'))await db.prepare('ALTER TABLE payroll_entries ADD COLUMN daily_report_fine REAL NOT NULL DEFAULT 0').run();
 if((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='personnel'").first()))await db.batch(Object.entries(approvedReportPersonnel).map(([user,person])=>db.prepare(`INSERT OR IGNORE INTO daily_report_penalty_links(user_id,personnel_id,source) SELECT ?,?,'owner-confirmed-2026-10-19' WHERE EXISTS(SELECT 1 FROM factory_users WHERE id=?) AND EXISTS(SELECT 1 FROM personnel WHERE id=?)`).bind(user,person,user,person)));
}
export async function reportPenaltyAmount(db,personnelId,period){return Number((await db.prepare('SELECT COALESCE(SUM(amount_rial),0) AS amount FROM daily_report_penalties WHERE personnel_id=? AND period_label=?').bind(personnelId,period).first())?.amount||0);}
export function reportPenaltyFence(db,personnelId,period,amount){return db.prepare(`SELECT CASE WHEN (SELECT COALESCE(SUM(amount_rial),0) FROM daily_report_penalties WHERE personnel_id=? AND period_label=?)=? THEN 1 ELSE json('REPORT_FINE_CONFLICT') END`).bind(personnelId,period,amount);}
export async function reportPenaltyData(db){await ensureReportPenaltySchema(db);return (await db.prepare(`SELECT f.id,f.user_id AS userId,u.display_name AS userName,f.personnel_id AS personnelId,p.full_name AS personnelName,f.report_date AS reportDate,f.period_label AS periodLabel,f.ordinal,f.amount_rial AS amountRial,f.status,f.created_at AS createdAt FROM daily_report_penalties f JOIN factory_users u ON u.id=f.user_id LEFT JOIN personnel p ON p.id=f.personnel_id ORDER BY f.report_date DESC,f.user_id`).all()).results;}
export async function postDailyReportPenalties(db,now=new Date()){
 await ensureReportPenaltySchema(db);
 const rows=(await db.prepare(`SELECT b.user_id,b.report_date,b.deadline_at,l.personnel_id FROM daily_report_breaches b JOIN factory_users u ON u.id=b.user_id AND u.is_active=1 LEFT JOIN daily_report_penalty_links l ON l.user_id=b.user_id WHERE b.user_id<>? AND b.report_date>=? AND b.deadline_at<? AND NOT EXISTS(SELECT 1 FROM daily_report_penalties f WHERE f.user_id=b.user_id AND f.report_date=b.report_date) ORDER BY b.report_date,b.user_id`).bind(DAILY_REPORT_RECIPIENT,calendarStart,now.toISOString()).all()).results;
 for(const row of rows){
 if(!factoryWorkday(row.report_date).working)continue;
 const period=penaltyPeriod(row.report_date),id='DRF-'+row.user_id+'-'+row.report_date,person=row.personnel_id||'',stamp=now.toISOString();
 const statements=[db.prepare(`INSERT OR IGNORE INTO daily_report_penalties(id,user_id,personnel_id,report_date,period_label,ordinal,amount_rial,status,created_at)
 SELECT ?,?,?,?,?,COUNT(*)+1,(${dailyReportPolicy.penalty.firstRial}+COUNT(*)*${dailyReportPolicy.penalty.stepRial}),?,? FROM daily_report_penalties WHERE user_id=? AND period_label=?`)
 .bind(id,row.user_id,person,row.report_date,period,person?'posted':'unmapped',stamp,row.user_id,period)];
 if(person)statements.push(db.prepare(`UPDATE payroll_entries SET total_deductions=total_deductions+(SELECT COALESCE(SUM(amount_rial),0) FROM daily_report_penalties WHERE personnel_id=? AND period_label=?)-daily_report_fine,net_pay=net_pay-((SELECT COALESCE(SUM(amount_rial),0) FROM daily_report_penalties WHERE personnel_id=? AND period_label=?)-daily_report_fine),daily_report_fine=(SELECT COALESCE(SUM(amount_rial),0) FROM daily_report_penalties WHERE personnel_id=? AND period_label=?),updated_at=CURRENT_TIMESTAMP WHERE personnel_id=? AND period_label=?`)
 .bind(person,period,person,period,person,period,person,period));
 statements.push(db.prepare(`INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
 SELECT 'AUD-'||id,'payroll','daily_report_penalty','daily_report_penalty',id,'جریمهٔ عدم ارسال گزارش در مهلت؛ دورهٔ ماه شمسی','{}',json_object('userId',user_id,'personnelId',personnel_id,'reportDate',report_date,'period',period_label,'ordinal',ordinal,'amountRial',amount_rial,'status',status),'system','زمان‌بند گزارش روزانه' FROM daily_report_penalties WHERE id=?`).bind(id));
 statements.push(db.prepare(`UPDATE daily_report_breaches SET status=? WHERE user_id=? AND report_date=?`).bind(person?'penalty_posted':'penalty_needs_personnel',row.user_id,row.report_date));
 await db.batch(statements);
 }
 return {checked:rows.length};
}
