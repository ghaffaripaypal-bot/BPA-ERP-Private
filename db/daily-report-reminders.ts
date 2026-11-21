import {sendWorkflowSms} from './sms';
import {approvedReportLeaveAvailable,approvedReportLeaveSql,ensureReportPenaltySchema,penaltyJalaliDate} from '../app/lib/daily-report-penalties.mjs';
import {ensureReportWorkday} from './daily-work-reports';
import {DAILY_REPORT_RECIPIENT,tehranDay,reportDeadline,factoryWorkday,dailyReminderMessage} from '../app/lib/daily-work-report.mjs';
export async function ensureReportReminderSchema(db:D1Database){await db.prepare(`CREATE TABLE IF NOT EXISTS daily_report_reminders(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL,report_date TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,
 attempted_at TEXT NOT NULL,finished_at TEXT NOT NULL DEFAULT '',provider TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL DEFAULT '',
 UNIQUE(user_id,report_date,kind))`).run();}
type Recipient={id:string;name:string;mobile:string};
async function deliver(db:D1Database,recipient:Recipient,date:string,now:Date,testKey=''){
 const kind=testKey?'test:'+testKey:'reminder',id=crypto.randomUUID(),stamp=now.toISOString();
 const canCheckLeave=!testKey&&await approvedReportLeaveAvailable(db);
 const leaveSql=canCheckLeave?` AND NOT ${approvedReportLeaveSql('(SELECT personnel_id FROM daily_report_penalty_links WHERE user_id=?)','?')}`:'';
 const jalali=penaltyJalaliDate(date),leaveArgs=canCheckLeave?[recipient.id,jalali,jalali]:[];
 const claim=await db.prepare(`INSERT OR IGNORE INTO daily_report_reminders(id,user_id,report_date,kind,status,attempted_at)
 SELECT ?,?,?,?,'sending',? WHERE ?=1 OR (NOT EXISTS(SELECT 1 FROM daily_work_reports WHERE user_id=? AND report_date=? AND status='submitted')${leaveSql})`)
 .bind(id,recipient.id,date,kind,stamp,Number(!!testKey),recipient.id,date,...leaveArgs).run();
 if(!claim.meta.changes)return {sent:false,skipped:true};
 // Never automatically retry a claimed SMS: a timeout can follow actual provider acceptance.
 let result:{sent:boolean;reason?:string;provider?:string};
 try{result=await sendWorkflowSms(recipient.mobile,dailyReminderMessage(recipient.name,date,!!testKey),testKey?'daily_report_reminder_test':'daily_report_reminder');}
 catch{result={sent:false,reason:'transport_outcome_unknown'};}
 await db.prepare('UPDATE daily_report_reminders SET status=?,finished_at=?,provider=?,reason=? WHERE id=?')
 .bind(result.sent?'accepted':result.reason==='transport_outcome_unknown'?'unknown':'failed',new Date().toISOString(),result.provider||'',(result.reason||'').slice(0,300),id).run();
 return {sent:result.sent,skipped:false,reason:result.reason||'',provider:result.provider||''};
}
export async function runDailyReportReminders(db:D1Database,now=new Date()){
 const date=tehranDay(now),calendar=factoryWorkday(date),start=new Date(date+'T18:00:00+03:30');
 if(!calendar.known){
 await ensureReportWorkday(db,now);
 await db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view) VALUES(?,?,?,'تقویم رسمی گزارش روزانه نیازمند به‌روزرسانی است',?,'daily-reports')`).bind('DRCAL-'+date.slice(0,4),'daily-report-calendar:'+date.slice(0,4),DAILY_REPORT_RECIPIENT,calendar.reason+'؛ ارسال خودکار تا تأیید تقویم متوقف است.').run();
 return {eligible:false,attempted:0};
 }
 if(!calendar.working||now<start||now>=new Date(reportDeadline(date)))return {eligible:false,attempted:0};
 await ensureReportWorkday(db,now);await ensureReportReminderSchema(db);
 if(await approvedReportLeaveAvailable(db))await ensureReportPenaltySchema(db);
 const rows=await db.prepare(`SELECT u.id,u.display_name AS name,u.mobile FROM factory_users u
 JOIN daily_report_workdays w ON w.user_id=u.id AND w.report_date=? AND w.is_required=1
 WHERE u.is_active=1 AND u.id<>? AND NOT EXISTS(SELECT 1 FROM daily_work_reports r WHERE r.user_id=u.id AND r.report_date=? AND r.status='submitted')
 ORDER BY u.id`).bind(date,DAILY_REPORT_RECIPIENT,date).all<Recipient>();
 let attempted=0,accepted=0;
 for(const row of rows.results){const result=await deliver(db,row,date,now);if(!result.skipped)attempted++;if(result.sent)accepted++;}
 return {eligible:true,attempted,accepted};
}
export async function testDailyReportReminder(db:D1Database,userId:string,key:string){
 if(userId!==DAILY_REPORT_RECIPIENT)throw Error('ROLE_PERMISSION_DENIED');
 if(!/^[a-zA-Z0-9-]{10,100}$/.test(key))throw Error('INVALID_REQUEST_KEY');
 await ensureReportWorkday(db);await ensureReportReminderSchema(db);
 const user=await db.prepare('SELECT id,display_name AS name,mobile FROM factory_users WHERE id=? AND is_active=1').bind(userId).first<Recipient>();
 if(!user)throw Error('AUTH_REQUIRED');
 return deliver(db,user,tehranDay(),new Date(),key);
}
