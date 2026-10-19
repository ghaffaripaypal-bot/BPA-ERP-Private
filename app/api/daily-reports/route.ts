import {env} from 'cloudflare:workers';
import {getD1} from '../../../db';
import {requireSessionUser,requireRolePermission} from '../../../db/auth';
import {ensureDailyReportSchema,runDailyReportDeadlines} from '../../../db/daily-work-reports';
import {DAILY_REPORT_RECIPIENT,normalizeDailyReport,tehranDay,validReportDate,reportDeadline,reportDutyStatus,effectiveReportDuty,factoryWorkday,calendarStart} from '../../lib/daily-work-report.mjs';
import {payloadHash} from '../../lib/operation-payload.mjs';
import {buildReportPerformance} from '../../lib/report-performance.mjs';

const fields=`id,user_id as userId,report_date as reportDate,author_name as authorName,author_role as authorRole,recipient_user_id as recipientUserId,title,body,attachments,status,submitted_at as submittedAt,seen_at as seenAt,revision,created_at as createdAt,updated_at as updatedAt,
 (SELECT score FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS reviewScore,
 COALESCE((SELECT revision FROM daily_report_reviews WHERE report_id=daily_work_reports.id),0) AS reviewRevision,
 (SELECT reviewed_by_name FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS reviewedByName,
 (SELECT reviewed_at FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS reviewedAt`;
type Report={id:string;userId:string;reportDate:string;status:string;submittedAt:string;attachments:string;revision:number};
function unpack(row:Report){return {...row,attachments:JSON.parse(row.attachments)};}
const failure=(error:unknown)=>{const text=error instanceof Error?error.message:'';const status=text==='AUTH_REQUIRED'?401:text==='ROLE_PERMISSION_DENIED'?403:500;return Response.json({error:status===401?'ابتدا وارد سامانه شوید.':status===403?'اجازهٔ این عملیات را ندارید.':'عملیات گزارش انجام نشد؛ پیش از ارسال دوباره، سابقه را بررسی کنید.'},{status});};
export async function GET(request:Request) {
  try {
    const user=await requireSessionUser(request);await requireRolePermission(user,'daily-reports','view');
    const db=getD1();await ensureDailyReportSchema(db);
    const query=new URL(request.url).searchParams,date=query.get('date')||tehranDay();
    if(!validReportDate(date))return Response.json({error:'تاریخ معتبر نیست.'},{status:400});
    const manager=user.id===DAILY_REPORT_RECIPIENT;
    const mode=query.get('mode')||'mine',offset=Number(query.get('offset')||0);
    if(!['mine','inbox'].includes(mode)||(!manager&&mode==='inbox'))return Response.json({error:'به گزارش‌های دیگران دسترسی ندارید.'},{status:403});
    if(!Number.isInteger(offset)||offset<0||offset>10000)return Response.json({error:'صفحه معتبر نیست.'},{status:400});
    const targetId=query.get('reportId')||'';
    const focused=targetId?await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE id=? AND (user_id=? OR (recipient_user_id=? AND status='submitted'))`).bind(targetId,user.id,manager?user.id:'').first<Report>():null;
    const mine=await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE user_id=? AND report_date=?`).bind(user.id,date).first<Report>();
    const explicitDuty=await db.prepare(`SELECT is_required as isRequired,deadline_at as deadlineAt FROM daily_report_workdays WHERE user_id=? AND report_date=?`).bind(user.id,date).first<{isRequired:number;deadlineAt:string}>();
    const duty=effectiveReportDuty(user.id,date,explicitDuty);
    const period=query.get('period')||(mode==='inbox'?'day':'all'),authorId=query.get('authorId')||'',from=query.get('from')||'',to=query.get('to')||'',search=(query.get('search')||'').trim();
    if(!['day','all','range'].includes(period)||search.length>200||authorId.length>150)return Response.json({error:'فیلتر گزارش معتبر نیست.'},{status:400});
    if((from&&!validReportDate(from))||(to&&!validReportDate(to))||(period==='range'&&((!from&&!to)||(from&&to&&from>to))))return Response.json({error:'بازهٔ تاریخ معتبر نیست؛ تاریخ پایان نباید پیش از شروع باشد.'},{status:400});
    if(!manager&&authorId&&authorId!==user.id)return Response.json({error:'به گزارش‌های دیگران دسترسی ندارید.'},{status:403});
    const where=[mode==='inbox'?"recipient_user_id=? AND status='submitted'":"user_id=?"],args:(string|number)[]=[user.id];
    if(period==='day'){where.push('report_date=?');args.push(date);}
    if(period==='range'){if(from){where.push('report_date>=?');args.push(from);}if(to){where.push('report_date<=?');args.push(to);}}
    if(authorId){where.push('user_id=?');args.push(authorId);}
    if(search){const normalized=search.replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s‌]+/g,'').toLocaleLowerCase('fa');where.push("instr(lower(replace(replace(replace(replace(replace(author_name||title||body,'ي','ی'),'ك','ک'),' ',''),char(10),''),'‌','')),?)>0");args.push(normalized);}
    const performanceOnly=query.get('performance')==='1';
    const performance=performanceOnly?buildReportPerformance((await db.prepare(`SELECT user_id AS userId,author_name AS authorName,report_date AS reportDate,
      (SELECT score FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS score FROM daily_work_reports
      WHERE ${where.join(' AND ')} AND status='submitted' ORDER BY report_date,id`).bind(...args).all<{userId:string;authorName:string;reportDate:string;score:number|null}>()).results):null;
    const rows=performanceOnly?{results:[]}:await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE ${where.join(' AND ')} ORDER BY report_date DESC,submitted_at DESC,id DESC LIMIT 51 OFFSET ?`).bind(...args,offset).all<Report>();
    const authors=manager?(await db.prepare(`SELECT id,display_name AS displayName FROM factory_users WHERE id<>? AND (is_active=1 OR EXISTS(SELECT 1 FROM daily_work_reports r WHERE r.user_id=factory_users.id AND r.recipient_user_id=? AND r.status='submitted')) ORDER BY display_name`).bind(DAILY_REPORT_RECIPIENT,user.id).all()).results:[];
    let roster:unknown[]=[],users:unknown[]=[];
    if(manager){
      const all=await db.prepare(`SELECT u.id,u.display_name as displayName,u.role_title as roleTitle,w.is_required as isRequired,w.deadline_at as deadlineAt,r.status,r.submitted_at as submittedAt,b.status as breachStatus
        FROM factory_users u LEFT JOIN daily_report_workdays w ON w.user_id=u.id AND w.report_date=?
        LEFT JOIN daily_work_reports r ON r.user_id=u.id AND r.report_date=? LEFT JOIN daily_report_breaches b ON b.user_id=u.id AND b.report_date=?
        WHERE u.is_active=1 AND u.id<>? ORDER BY u.display_name`).bind(date,date,date,DAILY_REPORT_RECIPIENT).all<{id:string;isRequired:number;deadlineAt:string;status:string;submittedAt:string}>();
      users=all.results.map(row=>({...row,...effectiveReportDuty(row.id,date,row.isRequired===null?null:row)}));roster=(users as typeof all.results).map(row=>({...row,dutyStatus:reportDutyStatus(row,row)}));
    }
    return Response.json({userId:user.id,isManager:manager,date,today:tehranDay(),deadlineAt:reportDeadline(date),mine:mine?unpack(mine):null,focused:focused?unpack(focused):null,duty,dutyStatus:reportDutyStatus(duty,mine),reports:rows.results.slice(0,50).map(unpack),nextOffset:rows.results.length>50?offset+50:null,roster,users,authors,performance,penaltyRule:'monthly_incremental_200k_100k_toman',timezone:'Asia/Tehran'});
  }catch(error){return failure(error);}
}
export async function POST(request:Request) {
  try {
    const user=await requireSessionUser(request);await requireRolePermission(user,'daily-reports','record');
    const length=Number(request.headers.get('content-length')||0);if(length>100000)return Response.json({error:'حجم درخواست بیش از حد است.'},{status:413});
    const payload=await request.json() as Record<string,unknown>,action=String(payload.action||''),date=String(payload.reportDate||''),now=new Date(),stamp=now.toISOString();
    const db=getD1();await ensureDailyReportSchema(db);
    if(action==='review'){
      if(user.id!==DAILY_REPORT_RECIPIENT)return Response.json({error:'امتیازدهی فقط برای زمانی مجاز است.'},{status:403});
      const id=String(payload.id||''),score=payload.score,expected=payload.expectedReviewRevision,requestId=String(payload.requestId||'');
      if(typeof score!=='number'||!Number.isInteger(score)||score<0||score>100||typeof expected!=='number'||!Number.isInteger(expected)||expected<0||! /^[a-zA-Z0-9-]{10,100}$/.test(requestId))return Response.json({error:'امتیاز باید عدد صحیح از صفر تا صد باشد.'},{status:400});
      const report=await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE id=? AND recipient_user_id=? AND status='submitted'`).bind(id,user.id).first<Report>();
      if(!report)return Response.json({error:'گزارش ارسال‌شده پیدا نشد.'},{status:404});
      const before=await db.prepare('SELECT * FROM daily_report_reviews WHERE report_id=?').bind(id).first<{score:number;revision:number;last_request_id:string}>();
      if(before?.last_request_id===requestId){if(before.score!==score)return Response.json({error:'شناسهٔ تکراری با امتیاز متفاوت است.'},{status:409});return Response.json({ok:true,report:unpack(report),replayed:true});}
      if((before?.revision||0)!==expected)return Response.json({error:'امتیاز در دستگاه دیگری تغییر کرده است؛ گزارش را دوباره باز کنید.'},{status:409});
      const mutation=db.prepare(`INSERT INTO daily_report_reviews(report_id,score,revision,reviewed_by_user_id,reviewed_by_name,reviewed_at,last_request_id)
        SELECT id,?,1,?,?,?,? FROM daily_work_reports WHERE id=? AND recipient_user_id=? AND status='submitted'
        ON CONFLICT(report_id) DO UPDATE SET score=excluded.score,revision=daily_report_reviews.revision+1,reviewed_by_user_id=excluded.reviewed_by_user_id,reviewed_by_name=excluded.reviewed_by_name,reviewed_at=excluded.reviewed_at,last_request_id=excluded.last_request_id WHERE daily_report_reviews.revision=?`)
        .bind(score,user.id,user.displayName,stamp,requestId,id,user.id,expected);
      const audit=db.prepare(`INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name,created_at)
        SELECT ?,'daily-reports','review','daily-work-report',report_id,'ارزیابی گزارش روزانه',?,?,?, ?,? FROM daily_report_reviews WHERE report_id=? AND last_request_id=?`)
        .bind('DREV-'+id+'-'+requestId,JSON.stringify(before||{}),JSON.stringify({score,revision:expected+1}),user.id,user.displayName,stamp,id,requestId);
      const notify=db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at)
        SELECT ?,?,r.user_id,'امتیاز گزارش روزانه',r.report_date||' — امتیاز '||v.score||' از ۱۰۰','daily-reports',? FROM daily_work_reports r JOIN daily_report_reviews v ON v.report_id=r.id WHERE r.id=? AND v.last_request_id=?`)
        .bind('N-DREV-'+id+'-'+requestId,'daily-report-review:'+id+':'+requestId,stamp,id,requestId);
      await db.batch([mutation,audit,notify]);
      const saved=await db.prepare('SELECT last_request_id FROM daily_report_reviews WHERE report_id=?').bind(id).first<{last_request_id:string}>();
      if(saved?.last_request_id!==requestId)return Response.json({error:'امتیاز هم‌زمان تغییر کرد؛ گزارش را دوباره باز کنید.'},{status:409});
      return Response.json({ok:true,report:unpack((await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE id=?`).bind(id).first<Report>())!)});
    }
    if(action==='mark-seen'){
      if(user.id!==DAILY_REPORT_RECIPIENT)return Response.json({error:'این عملیات فقط برای زمانی مجاز است.'},{status:403});
      await db.prepare(`UPDATE daily_work_reports SET seen_at=CASE WHEN seen_at='' THEN ? ELSE seen_at END WHERE id=? AND recipient_user_id=? AND status='submitted'`).bind(stamp,String(payload.id||''),user.id).run();
      return Response.json({ok:true});
    }
    if(!validReportDate(date))return Response.json({error:'تاریخ معتبر نیست.'},{status:400});
    if(action==='set-workday'){
      if(user.id!==DAILY_REPORT_RECIPIENT)return Response.json({error:'تعیین روز کاری فقط برای زمانی مجاز است.'},{status:403});
      if(date<tehranDay(now)||stamp>=reportDeadline(date))return Response.json({error:'الزام روز گذشته یا پس از مهلت قابل تغییر نیست.'},{status:409});
      const ids=payload.userIds;
      if(!Array.isArray(ids)||ids.length>300||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)return Response.json({error:'فهرست کاربران معتبر نیست.'},{status:400});
      const active=await db.prepare('SELECT id FROM factory_users WHERE is_active=1').all<{id:string}>();
      if(ids.includes(DAILY_REPORT_RECIPIENT))return Response.json({error:'زمانی مدیر و دریافت‌کنندهٔ گزارش است و مشمول گزارش‌دهی نیست.'},{status:400});
      const cal=factoryWorkday(date);if(date>=calendarStart&&cal.known&&!cal.working&&ids.length)return Response.json({error:'پنجشنبه، جمعه و تعطیلات رسمی مشمول گزارش نیستند.'},{status:400});
      if(ids.some(id=>!active.results.some(u=>u.id===id)))return Response.json({error:'کاربر غیرفعال یا نامعتبر است.'},{status:400});
      const before=await db.prepare('SELECT user_id,is_required FROM daily_report_workdays WHERE report_date=?').bind(date).all();
      await db.batch([...active.results.map(u=>db.prepare(`INSERT INTO daily_report_workdays(user_id,report_date,is_required,deadline_at,configured_by,configured_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,report_date) DO UPDATE SET is_required=excluded.is_required,configured_by=excluded.configured_by,configured_at=excluded.configured_at`).bind(u.id,date,Number(ids.includes(u.id)),reportDeadline(date),user.id,stamp)),
        db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name,created_at) VALUES(?,'daily-reports','set-workday','daily-report-workday',?,'تعیین کاربران مشمول گزارش روزانه',?,?,?,?,?)`).bind(crypto.randomUUID(),date,JSON.stringify(before.results),JSON.stringify(ids),user.id,user.displayName,stamp)]);
      return Response.json({ok:true});
    }
    if(user.id===DAILY_REPORT_RECIPIENT)return Response.json({error:'حساب زمانی فقط برای دریافت و پیگیری گزارش‌هاست.'},{status:403});
    if(!['draft','submit'].includes(action))return Response.json({error:'عملیات معتبر نیست.'},{status:400});
    if(date>tehranDay(now))return Response.json({error:'ثبت گزارش روز آینده مجاز نیست.'},{status:400});
    const requestId=String(payload.requestId||'');if(!/^[a-zA-Z0-9-]{10,100}$/.test(requestId))return Response.json({error:'شناسهٔ ارسال معتبر نیست.'},{status:400});
    let report:ReturnType<typeof normalizeDailyReport>;
    try{report=normalizeDailyReport(payload);}catch(e){return Response.json({error:e instanceof Error?e.message:'گزارش معتبر نیست.'},{status:400});}
    const hash=await payloadHash({action,date,...report});
    const prior=await db.prepare(`SELECT ${fields},last_request_id as lastRequestId,request_hash as requestHash FROM daily_work_reports WHERE user_id=? AND report_date=?`).bind(user.id,date).first<Report & {lastRequestId:string;requestHash:string}>();
    if(prior?.lastRequestId===requestId){if(prior.requestHash!==hash)return Response.json({error:'شناسهٔ تکراری با محتوای متفاوت است.'},{status:409});return Response.json({ok:true,report:unpack(prior),replayed:true});}
    if(prior?.status==='submitted')return Response.json({error:'گزارش این روز ارسال شده است؛ سابقه را ببینید.'},{status:409});
    if(Number(payload.revision||0)!==(prior?.revision||0))return Response.json({error:'پیش‌نویس در دستگاه دیگری تغییر کرده است؛ تازه‌سازی کنید.'},{status:409});
    const recipient=await db.prepare('SELECT id FROM factory_users WHERE id=? AND is_active=1').bind(DAILY_REPORT_RECIPIENT).first();
    if(!recipient)return Response.json({error:'حساب گیرنده فعال نیست؛ گزارش ارسال نشد.'},{status:409});
    const bucket=(env as unknown as {BPA_FILES?:R2Bucket}).BPA_FILES;
    for(const file of report.attachments){
      const object=await bucket?.head(file.data.slice(3));
      if(!object||object.customMetadata?.kind!=='daily-report'||object.customMetadata.ownerUserId!==user.id||Number(object.size)!==file.size)return Response.json({error:'یکی از پیوست‌ها متعلق به شما نیست یا قابل دریافت نیست؛ دوباره انتخاب کنید.'},{status:403});
    }
    const id=prior?.id||`DWR-${user.id}-${date}`,submitted=action==='submit'?stamp:'',status=action==='submit'?'submitted':'draft',revision=prior?.revision||0;
    const mutation=db.prepare(`INSERT INTO daily_work_reports(id,user_id,report_date,author_name,author_role,recipient_user_id,title,body,attachments,status,submitted_at,revision,last_request_id,request_hash,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?) ON CONFLICT(user_id,report_date) DO UPDATE SET title=excluded.title,body=excluded.body,attachments=excluded.attachments,status=excluded.status,submitted_at=excluded.submitted_at,revision=daily_work_reports.revision+1,last_request_id=excluded.last_request_id,request_hash=excluded.request_hash,updated_at=excluded.updated_at WHERE daily_work_reports.status='draft' AND daily_work_reports.revision=?`)
      .bind(id,user.id,date,user.displayName,user.roleTitle,DAILY_REPORT_RECIPIENT,report.title,report.body,JSON.stringify(report.attachments),status,submitted,requestId,hash,stamp,stamp,revision);
    const audit=db.prepare(`INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name,created_at)
      SELECT ?,'daily-reports',?,'daily-work-report',id,?,'{}',?, ?,?,? FROM daily_work_reports WHERE id=? AND last_request_id=? AND request_hash=?`)
      .bind(`DRA-${id}-${requestId}`,action,action==='submit'?'ارسال گزارش کار روزانه':'ذخیرهٔ پیش‌نویس گزارش',JSON.stringify({date,revision:revision+1,attachmentCount:report.attachments.length}),user.id,user.displayName,stamp,id,requestId,hash);
    const statements=[mutation,audit];
    if(action==='submit')statements.push(db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at)
      SELECT ?,'daily-report:'||id||':'||recipient_user_id,recipient_user_id,'گزارش کار روزانهٔ جدید',author_name||' — '||report_date||' — '||title,'daily-reports',? FROM daily_work_reports WHERE id=? AND last_request_id=? AND status='submitted'`)
      .bind(crypto.randomUUID(),stamp,id,requestId));
    await db.batch(statements);
    const saved=await db.prepare(`SELECT ${fields},last_request_id as lastRequestId FROM daily_work_reports WHERE user_id=? AND report_date=?`).bind(user.id,date).first<Report & {lastRequestId:string}>();
    if(!saved||saved.lastRequestId!==requestId)return Response.json({error:'گزارش هم‌زمان تغییر کرد؛ سابقه را تازه‌سازی کنید.'},{status:409});
    // Submission has already committed. Deadline housekeeping must not turn success into a retry-inducing error.
    let deadlineCheckPending=false;
    if(action==='submit')try{await runDailyReportDeadlines(db,now);}catch{deadlineCheckPending=true;}
    return Response.json({ok:true,report:unpack(saved),deadlineCheckPending});
  }catch(error){return failure(error);}
}
