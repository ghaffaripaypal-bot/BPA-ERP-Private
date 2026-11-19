import {approvedReportLeaveAvailable,approvedReportLeaveSql,ensureReportPenaltySchema,penaltyJalaliDate,postDailyReportPenalties} from '../app/lib/daily-report-penalties.mjs';
import {DAILY_REPORT_RECIPIENT,tehranDay,reportDeadline,factoryWorkday,calendarStart,dailyReportPolicy} from '../app/lib/daily-work-report.mjs';

export const dailyReportSchema = [
  `CREATE TABLE IF NOT EXISTS daily_work_reports (
    id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, report_date TEXT NOT NULL,
    author_name TEXT NOT NULL, author_role TEXT NOT NULL, recipient_user_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', attachments TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted')), submitted_at TEXT NOT NULL DEFAULT '',
    seen_at TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1,
    last_request_id TEXT NOT NULL, request_hash TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(user_id, report_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_daily_reports_recipient_date ON daily_work_reports(recipient_user_id,report_date,status)`,
  `CREATE TABLE IF NOT EXISTS daily_report_workdays (
    user_id TEXT NOT NULL, report_date TEXT NOT NULL, is_required INTEGER NOT NULL CHECK(is_required IN (0,1)),
    deadline_at TEXT NOT NULL, configured_by TEXT NOT NULL, configured_at TEXT NOT NULL,
    PRIMARY KEY(user_id,report_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_daily_workdays_deadline ON daily_report_workdays(is_required,deadline_at)`,
  `CREATE TABLE IF NOT EXISTS daily_report_breaches (
    id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,report_date TEXT NOT NULL,deadline_at TEXT NOT NULL,
    detected_at TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending_rule',UNIQUE(user_id,report_date)
  )`,
];
export const dailyReportDiscussionSchema = [
 `CREATE TABLE IF NOT EXISTS daily_report_approvals (report_id TEXT PRIMARY KEY NOT NULL,approved_by TEXT NOT NULL,approved_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS daily_report_review_receipts (request_id TEXT PRIMARY KEY NOT NULL,report_id TEXT NOT NULL,request_hash TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS daily_report_messages (id TEXT PRIMARY KEY NOT NULL,report_id TEXT NOT NULL,sender_user_id TEXT NOT NULL,sender_name TEXT NOT NULL,body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 5000),request_hash TEXT NOT NULL,created_at TEXT NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS idx_daily_report_messages_page ON daily_report_messages(report_id,created_at,id)`,
];
export const dailyReportReadSchema = `CREATE TABLE IF NOT EXISTS daily_report_message_reads (user_id TEXT NOT NULL,message_id TEXT NOT NULL,read_at TEXT NOT NULL,PRIMARY KEY(user_id,message_id))`;
export async function ensureDailyReportSchema(db:D1Database) {
  await db.batch(dailyReportSchema.map(sql=>db.prepare(sql)));
  await db.prepare(dailyReportReviewSchema).run();
  await db.prepare(dailyReportReviewBandSchema).run();
  await db.batch(dailyReportDiscussionSchema.map(sql=>db.prepare(sql)));
  await db.prepare(dailyReportReadSchema).run();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS user_notifications(id TEXT PRIMARY KEY NOT NULL,dedupe_key TEXT NOT NULL UNIQUE,user_id TEXT NOT NULL,title TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',target_view TEXT NOT NULL DEFAULT 'dashboard',is_read INTEGER NOT NULL DEFAULT 0,read_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS audit_events(id TEXT PRIMARY KEY NOT NULL,area TEXT NOT NULL,action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL DEFAULT '',summary TEXT NOT NULL,before_data TEXT NOT NULL DEFAULT '{}',after_data TEXT NOT NULL DEFAULT '{}',created_by_user_id TEXT NOT NULL,created_by_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
  ]);
}
export const dailyReportReviewSchema = `CREATE TABLE IF NOT EXISTS daily_report_reviews (
 report_id TEXT PRIMARY KEY NOT NULL, score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
 revision INTEGER NOT NULL DEFAULT 1, reviewed_by_user_id TEXT NOT NULL, reviewed_by_name TEXT NOT NULL,
 reviewed_at TEXT NOT NULL, last_request_id TEXT NOT NULL
)`;
export const dailyReportReviewBandSchema = `CREATE TABLE IF NOT EXISTS daily_report_review_bands (
 report_id TEXT PRIMARY KEY NOT NULL REFERENCES daily_report_reviews(report_id), band INTEGER NOT NULL CHECK(band IN (1,2,3,4,5))
)`;
// Only today's default is materialized; historical reports and attendance are untouched.
export async function ensureReportWorkday(db:D1Database,now=new Date()){
 await ensureDailyReportSchema(db);
 const date=tehranDay(now),calendar=factoryWorkday(date);
 if(date<calendarStart||!calendar.known)return calendar;
 await db.prepare(`INSERT OR IGNORE INTO daily_report_workdays(user_id,report_date,is_required,deadline_at,configured_by,configured_at)
 SELECT id,?,?,?,'factory-calendar-1405',? FROM factory_users WHERE is_active=1 AND id<>?`).bind(date,Number(calendar.working),reportDeadline(date),now.toISOString(),DAILY_REPORT_RECIPIENT).run();
 return calendar;
}
// Deadline jobs only record breaches for explicitly configured workdays. No payroll deduction is inferred.
export async function runDailyReportDeadlines(db:D1Database,now=new Date()) {
  await ensureReportWorkday(db,now);
  const stamp=now.toISOString();
  const workdays=(await db.prepare('SELECT DISTINCT report_date FROM daily_report_workdays WHERE report_date>=?').bind(calendarStart).all<{report_date:string}>()).results;
  const holidays=workdays.filter(r=>{const c=factoryWorkday(r.report_date);return c.known&&!c.working;});
  if(holidays.length)await db.batch(holidays.map(r=>db.prepare("UPDATE daily_report_workdays SET is_required=0 WHERE report_date=?").bind(r.report_date)));
  const canCheckLeave=await approvedReportLeaveAvailable(db);
  if(canCheckLeave)await ensureReportPenaltySchema(db);
  const dates=JSON.stringify(Object.fromEntries(workdays.map(row=>[row.report_date,penaltyJalaliDate(row.report_date)])));
  const leaveFilter=(row:'w'|'b')=>{
    if(!canCheckLeave)return '';
    const lookup=`(SELECT value FROM json_each(?) WHERE key=${row}.report_date)`;
    const person=`(SELECT personnel_id FROM daily_report_penalty_links ln WHERE ln.user_id=${row}.user_id)`;
    return ` AND NOT ${approvedReportLeaveSql(person,lookup)}`;
  };
  const leaveArgs=canCheckLeave?[dates,dates]:[];
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO daily_report_breaches(id,user_id,report_date,deadline_at,detected_at)
      SELECT 'DRB-'||w.user_id||'-'||w.report_date,w.user_id,w.report_date,w.deadline_at,?
      FROM daily_report_workdays w JOIN factory_users u ON u.id=w.user_id AND u.is_active=1
      LEFT JOIN daily_work_reports r ON r.user_id=w.user_id AND r.report_date=w.report_date
      WHERE w.user_id<>? AND w.is_required=1 AND w.deadline_at<? AND (r.submitted_at IS NULL OR r.submitted_at='' OR r.submitted_at>w.deadline_at)${leaveFilter('w')}`)
      .bind(stamp,DAILY_REPORT_RECIPIENT,stamp,...leaveArgs),
    db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at)
      SELECT 'N-'||b.id,'daily-report-breach:'||b.id,b.user_id,'مهلت گزارش روزانه گذشته است',b.report_date||' — گزارش را ارسال کنید؛ تأخیر ثبت شده است.','daily-reports',?
      FROM daily_report_breaches b JOIN factory_users u ON u.id=b.user_id AND u.is_active=1 WHERE b.user_id<>?${leaveFilter('b')}`).bind(stamp,DAILY_REPORT_RECIPIENT,...leaveArgs),
    db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at)
      SELECT 'NM-'||b.report_date,'daily-report-breaches:'||b.report_date,?,?,b.report_date||' — '||group_concat(u.display_name,'، '),'daily-reports',?
      FROM daily_report_breaches b JOIN factory_users u ON u.id=b.user_id AND u.is_active=1
      JOIN daily_report_workdays w ON w.user_id=b.user_id AND w.report_date=b.report_date AND w.is_required=1
      LEFT JOIN daily_work_reports r ON r.user_id=b.user_id AND r.report_date=b.report_date
      WHERE b.user_id<>? AND b.report_date=? AND (r.status IS NULL OR r.status<>'submitted') AND w.deadline_at<=?${leaveFilter('b')} GROUP BY b.report_date`).bind(DAILY_REPORT_RECIPIENT,dailyReportPolicy.managerNoticeTitle,stamp,DAILY_REPORT_RECIPIENT,tehranDay(now),new Date(now.getTime()-60_000).toISOString(),...leaveArgs),
  ]);
  await postDailyReportPenalties(db,now);
}
