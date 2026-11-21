import {inputNumber} from '../../lib/locale-format.mjs';
import {reportWireRows} from '../../lib/report-time.mjs';
import {env} from 'cloudflare:workers';
import {getD1} from '../../../db';
import {requireSessionUser,requireRolePermission,hasRolePermission} from '../../../db/auth';
import {ensureDailyReportSchema,runDailyReportDeadlines} from '../../../db/daily-work-reports';
import {DAILY_REPORT_RECIPIENT,DAILY_REPORT_COPY_RECIPIENT,dailyReportCopyAuthorScope,dailyReportCopyReceipt,normalizeDailyReport,tehranDay,validReportDate,reportDeadline,reportDutyStatus,effectiveReportDuty,factoryWorkday,calendarStart} from '../../lib/daily-work-report.mjs';
import {payloadHash} from '../../lib/operation-payload.mjs';
import {approvedReportLeaveAvailable,approvedReportLeaveSql,ensureReportPenaltySchema,penaltyJalaliDate} from '../../lib/daily-report-penalties.mjs';
import {buildReportPerformance,performanceDateRange} from '../../lib/report-performance.mjs';
import {canReceiveAllDailyReports,receivingDailyReportsSql} from '../../lib/daily-report-recipient.mjs';

const fields=`id,user_id as userId,report_date as reportDate,author_name as authorName,author_role as authorRole,recipient_user_id as recipientUserId,title,body,attachments,status,submitted_at as submittedAt,seen_at as seenAt,revision,created_at as createdAt,updated_at as updatedAt,
 (SELECT score FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS reviewScore,
 (SELECT band FROM daily_report_review_bands WHERE report_id=daily_work_reports.id) AS reviewScoreBand,
 EXISTS(SELECT 1 FROM daily_report_approvals WHERE report_id=daily_work_reports.id) AS reviewApproved,
 COALESCE((SELECT revision FROM daily_report_reviews WHERE report_id=daily_work_reports.id),0) AS reviewRevision,
 (SELECT reviewed_by_name FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS reviewedByName,
 (SELECT reviewed_at FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS reviewedAt`;
type Report={id:string;userId:string;reportDate:string;status:string;submittedAt:string;attachments:string;revision:number};
function unpack(row:Report){return {...row,attachments:JSON.parse(row.attachments)};}
const failure=(error:unknown)=>{const text=error instanceof Error?error.message:'';const status=text==='AUTH_REQUIRED'?401:text==='ROLE_PERMISSION_DENIED'?403:500;return Response.json({error:status===401?'ابتدا وارد سامانه شوید.':status===403?'اجازهٔ این عملیات را ندارید.':'عملیات گزارش انجام نشد؛ پیش از ارسال دوباره، سابقه را بررسی کنید.'},{status});};
async function approvedLeaveUserIds(db:D1Database,userIds:string[],date:string){
  const ids=[...new Set(userIds.filter(Boolean))];
  if(!ids.length||!await approvedReportLeaveAvailable(db))return new Set<string>();
  await ensureReportPenaltySchema(db);
  const day=penaltyJalaliDate(date);
  const rows=await db.prepare(`SELECT ln.user_id AS userId FROM daily_report_penalty_links ln
    WHERE ln.user_id IN (${ids.map(()=>'?').join(',')}) AND ${approvedReportLeaveSql('ln.personnel_id','?')}`).bind(...ids,day,day).all<{userId:string}>();
  return new Set(rows.results.map(row=>row.userId));
}

async function discussionReport(db:D1Database,id:string,userId:string){
 return db.prepare(`SELECT id,user_id AS userId,recipient_user_id AS recipientUserId,report_date AS reportDate,
 EXISTS(SELECT 1 FROM daily_report_approvals a WHERE a.report_id=r.id) AS approved
 FROM daily_work_reports r WHERE id=? AND status='submitted' AND (user_id=? OR recipient_user_id=?)`).bind(id,userId,userId===DAILY_REPORT_RECIPIENT?userId:'').first<{id:string;userId:string;recipientUserId:string;reportDate:string;approved:number}>();
}
export async function GET(request:Request) {
  try {
    const user=await requireSessionUser(request);await requireRolePermission(user,'daily-reports','view');
    const db=getD1();await ensureDailyReportSchema(db);
    const query=new URL(request.url).searchParams,date=query.get('date')||tehranDay();
    if(query.get('unread')==='1'){
      const unread=await db.prepare(`SELECT m.report_id AS reportId,COUNT(*) AS count FROM daily_report_messages m
        JOIN daily_work_reports r ON r.id=m.report_id JOIN daily_report_approvals a ON a.report_id=r.id
        WHERE r.status='submitted' AND (r.user_id=? OR r.recipient_user_id=?) AND m.sender_user_id<>?
        AND NOT EXISTS(SELECT 1 FROM daily_report_message_reads x WHERE x.user_id=? AND x.message_id=m.id) GROUP BY m.report_id`)
        .bind(user.id,user.id===DAILY_REPORT_RECIPIENT?user.id:'',user.id,user.id).all();
      return Response.json({userId:user.id,unread:unread.results},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(query.has('discussion')){
      const id=query.get('discussion')||'',report=await discussionReport(db,id,user.id);
      if(!report)return Response.json({error:'گزارش پیدا نشد.'},{status:404});
      if(!report.approved)return Response.json({approved:false,messages:[],nextCursor:null},{headers:{'Cache-Control':'private, no-store'}});
      const raw=query.get('before');let cursor:string[]|null=null;
      if(raw){try{cursor=JSON.parse(raw);if(!Array.isArray(cursor)||cursor.length!==2||cursor.some(v=>typeof v!=='string'||!v||v.length>400))throw Error();}catch{return Response.json({error:'صفحهٔ گفتگو معتبر نیست.'},{status:400});}}
      const rows=await db.prepare(`SELECT id,sender_user_id AS senderUserId,sender_name AS senderName,body,created_at AS createdAt FROM daily_report_messages WHERE report_id=? ${cursor?'AND (created_at<? OR (created_at=? AND id<?))':''} ORDER BY created_at DESC,id DESC LIMIT 51`).bind(id,...(cursor?[cursor[0],cursor[0],cursor[1]]:[])).all<{id:string;senderUserId:string;createdAt:string}>();
      const page=rows.results.slice(0,50),last=page.at(-1);return Response.json({approved:true,messages:page.reverse().map(row=>({...row,isManager:row.senderUserId===report.recipientUserId})),nextCursor:rows.results.length>50&&last?JSON.stringify([last.createdAt,last.id]):null},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(!validReportDate(date))return Response.json({error:'تاریخ معتبر نیست.'},{status:400});
    const manager=user.id===DAILY_REPORT_RECIPIENT;
    const copyRecipient=user.id===DAILY_REPORT_COPY_RECIPIENT;
    const receiveAll=!manager&&canReceiveAllDailyReports(user);
    const mode=query.get('mode')||'mine',offset=Number(query.get('offset')||0);
    const performanceOnly=query.get('performance')==='1';
    if(!['mine','inbox'].includes(mode)||(mode==='inbox'&&!manager&&(!(copyRecipient||receiveAll)||performanceOnly)))return Response.json({error:'به گزارش‌های دیگران دسترسی ندارید.'},{status:403});
    if(!Number.isInteger(offset)||offset<0||offset>10000)return Response.json({error:'صفحه معتبر نیست.'},{status:400});
    const targetId=query.get('reportId')||'';
    const inboxScope=`status='submitted' AND ${receiveAll?'recipient_user_id=? AND user_id<>?':copyRecipient?dailyReportCopyReceipt:'recipient_user_id=?'}`;
    const inboxArgs=receiveAll?[DAILY_REPORT_RECIPIENT,user.id]:[user.id];
    const canReadInbox=manager||copyRecipient||receiveAll;
    const focused=targetId?await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE id=? AND (user_id=?${canReadInbox?` OR (${inboxScope})`:''})`).bind(targetId,user.id,...(canReadInbox?inboxArgs:[])).first<Report>():null;
    const mine=await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE user_id=? AND report_date=?`).bind(user.id,date).first<Report>();
    const explicitDuty=await db.prepare(`SELECT is_required as isRequired,deadline_at as deadlineAt FROM daily_report_workdays WHERE user_id=? AND report_date=?`).bind(user.id,date).first<{isRequired:number;deadlineAt:string}>();
    const duty=effectiveReportDuty(user.id,date,explicitDuty);
    const requestedPeriod=query.get('period')||'all',period=requestedPeriod==='month'?'this_month':requestedPeriod,authorId=query.get('authorId')||'',requestedFrom=query.get('from')||'',requestedTo=query.get('to')||'',search=(query.get('search')||'').trim();
    const presetRange=performanceDateRange(period,new Date()),from=presetRange.from||requestedFrom,to=presetRange.to||requestedTo;
    if(!['day','all','range','this_month','last_month','last3months'].includes(period)||search.length>200||authorId.length>150)return Response.json({error:'فیلتر گزارش معتبر نیست.'},{status:400});
    if((from&&!validReportDate(from))||(to&&!validReportDate(to))||(period==='range'&&((!from&&!to)||(from&&to&&from>to))))return Response.json({error:'بازهٔ تاریخ معتبر نیست؛ تاریخ پایان نباید پیش از شروع باشد.'},{status:400});
    if(!manager&&!(receiveAll&&mode==='inbox')&&authorId&&authorId!==user.id)return Response.json({error:'به گزارش‌های دیگران دسترسی ندارید.'},{status:403});
    const where=[mode==='inbox'?inboxScope:"user_id=?"],args:(string|number)[]=mode==='inbox'?[...inboxArgs]:[user.id];
    if(period==='day'){where.push('report_date=?');args.push(date);}
    if(period==='range'||presetRange.from){if(from){where.push('report_date>=?');args.push(from);}if(to){where.push('report_date<=?');args.push(to);}}
    if(authorId){where.push('user_id=?');args.push(authorId);}
    if(search){const normalized=search.replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s‌]+/g,'').toLocaleLowerCase('fa');where.push("instr(lower(replace(replace(replace(replace(replace(author_name||title||body,'ي','ی'),'ك','ک'),' ',''),char(10),''),'‌','')),?)>0");args.push(normalized);}
    const performance=performanceOnly?buildReportPerformance((await db.prepare(`SELECT user_id AS userId,author_name AS authorName,report_date AS reportDate,
      (SELECT score FROM daily_report_reviews WHERE report_id=daily_work_reports.id) AS score,
      (SELECT band FROM daily_report_review_bands WHERE report_id=daily_work_reports.id) AS scoreBand FROM daily_work_reports
      WHERE ${where.join(' AND ')} AND status='submitted' ORDER BY report_date,id`).bind(...args).all<{userId:string;authorName:string;reportDate:string;score:number|null;scoreBand:number|null}>()).results):null;
    const rows=performanceOnly?{results:[]}:await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE ${where.join(' AND ')} ORDER BY report_date DESC,submitted_at DESC,id DESC LIMIT 51 OFFSET ?`).bind(...args,offset).all<Report>();
    const authors=manager?(await db.prepare(`SELECT id,display_name AS displayName FROM factory_users WHERE id<>? AND (is_active=1 OR EXISTS(SELECT 1 FROM daily_work_reports r WHERE r.user_id=factory_users.id AND r.recipient_user_id=? AND r.status='submitted')) ORDER BY display_name`).bind(DAILY_REPORT_RECIPIENT,user.id).all()).results
      :receiveAll&&mode==='inbox'?(await db.prepare(`SELECT user_id AS id,MAX(author_name) AS displayName FROM daily_work_reports WHERE ${inboxScope} GROUP BY user_id ORDER BY displayName`).bind(...inboxArgs).all()).results:[];
    let roster:unknown[]=[],users:unknown[]=[];
    if(manager){
      const all=await db.prepare(`SELECT u.id,u.display_name as displayName,u.role_title as roleTitle,w.is_required as isRequired,w.deadline_at as deadlineAt,r.status,r.submitted_at as submittedAt,b.status as breachStatus
        FROM factory_users u LEFT JOIN daily_report_workdays w ON w.user_id=u.id AND w.report_date=?
        LEFT JOIN daily_work_reports r ON r.user_id=u.id AND r.report_date=? LEFT JOIN daily_report_breaches b ON b.user_id=u.id AND b.report_date=?
        WHERE u.is_active=1 AND u.id<>? ORDER BY u.display_name`).bind(date,date,date,DAILY_REPORT_RECIPIENT).all<{id:string;isRequired:number;deadlineAt:string;status:string;submittedAt:string}>();
      users=all.results.map(row=>({...row,...effectiveReportDuty(row.id,date,row.isRequired===null?null:row)}));
    }
    const leaveIds=await approvedLeaveUserIds(db,[user.id,...(users as {id:string}[]).map(row=>row.id)],date);
    if(manager)roster=(users as {id:string;isRequired:number;deadlineAt:string;status:string;submittedAt:string}[]).map(row=>({...row,dutyStatus:reportDutyStatus(row,row,new Date(),{onApprovedLeave:leaveIds.has(row.id)})}));
    const visibleReports=[...rows.results.slice(0,50),...(mine?[mine]:[]),...(focused?[focused]:[])],reportIds=[...new Set(visibleReports.map(r=>r.id))];
    const unread=reportIds.length?(await db.prepare(`SELECT m.report_id AS reportId,COUNT(*) AS count FROM daily_report_messages m
      JOIN daily_report_approvals a ON a.report_id=m.report_id
      WHERE m.report_id IN (${reportIds.map(()=>'?').join(',')}) AND m.sender_user_id<>?
      AND NOT EXISTS(SELECT 1 FROM daily_report_message_reads x WHERE x.user_id=? AND x.message_id=m.id) GROUP BY m.report_id`).bind(...reportIds,user.id,user.id).all<{reportId:string;count:number}>()).results:[];
    const unpackUnread=(row:Report)=>{
      const dto={...unpack(row),discussionUnreadCount:unread.find(r=>r.reportId===row.id)?.count||0};
      if((copyRecipient||receiveAll)&&row.userId!==user.id)return {...dto,seenAt:'',reviewScore:null,reviewScoreBand:null,reviewApproved:false,reviewRevision:0,reviewedByName:'',reviewedAt:'',discussionUnreadCount:0};
      return performanceOnly?reportWireRows([dto],['createdAt','updatedAt','submittedAt','seenAt','reviewedAt'])[0]:dto;
    };
    return Response.json({userId:user.id,isManager:manager,canApprove:manager&&await hasRolePermission(user,'daily-reports','record')&&await hasRolePermission(user,'daily-reports','approve'),date,today:tehranDay(),deadlineAt:reportDeadline(date),mine:mine?unpackUnread(mine):null,focused:focused?unpackUnread(focused):null,duty:performanceOnly?reportWireRows([duty],['deadlineAt'])[0]:duty,dutyStatus:reportDutyStatus(duty,mine,new Date(),{onApprovedLeave:leaveIds.has(user.id)}),reports:rows.results.slice(0,50).map(unpackUnread),nextOffset:rows.results.length>50?offset+50:null,roster:performanceOnly?reportWireRows(roster as Record<string,unknown>[],['submittedAt','deadlineAt']):roster,users:performanceOnly?reportWireRows(users as Record<string,unknown>[],['submittedAt','deadlineAt']):users,authors,performance,effectiveFilters:{period,from:period==='day'?date:period==='all'?'':from,to:period==='day'?date:period==='all'?'':to},penaltyRule:'monthly_incremental_200k_100k_toman',timezone:'Asia/Tehran'});
  }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
export async function POST(request:Request) {
  try {
    const user=await requireSessionUser(request);
    const length=Number(request.headers.get('content-length')||0);if(length>100000)return Response.json({error:'حجم درخواست بیش از حد است.'},{status:413});
    const payload=await request.json() as Record<string,unknown>,action=String(payload.action||''),date=String(payload.reportDate||''),now=new Date(),stamp=now.toISOString();
    await requireRolePermission(user,'daily-reports',action==='read-discussion'?'view':'record');
    const db=getD1();await ensureDailyReportSchema(db);
    if(action==='read-discussion'){
      const id=String(payload.id||''),report=await discussionReport(db,id,user.id);
      if(!report)return Response.json({error:'گزارش پیدا نشد.'},{status:404});
      if(!report.approved)return Response.json({error:'گفتگو هنوز تأیید نشده است.'},{status:409});
      const ids=payload.messageIds;
      if(!Array.isArray(ids)||ids.length>50||ids.some(v=>typeof v!=='string'||!v||v.length>400))return Response.json({error:'پیام‌های خوانده‌شده معتبر نیستند.'},{status:400});
      if(ids.length)await db.batch([
        db.prepare(`INSERT OR IGNORE INTO daily_report_message_reads(user_id,message_id,read_at)
          SELECT ?,m.id,? FROM daily_report_messages m WHERE m.report_id=? AND m.id IN (${ids.map(()=>'?').join(',')}) AND m.sender_user_id<>?`).bind(user.id,stamp,id,...ids,user.id),
        db.prepare(`UPDATE user_notifications SET is_read=1,read_at=? WHERE user_id=? AND is_read=0 AND dedupe_key IN
          (SELECT CASE WHEN m.id LIKE 'DRM-REVIEW-%' THEN 'daily-report-review:'||m.report_id||':'||substr(m.id,12) ELSE 'daily-report-message:'||m.report_id||':'||m.id END FROM daily_report_messages m JOIN daily_report_message_reads x ON x.message_id=m.id AND x.user_id=? WHERE m.report_id=? AND m.id IN (${ids.map(()=>'?').join(',')}))`).bind(stamp,user.id,user.id,id,...ids)
      ]);
      const unread=await db.prepare(`SELECT COUNT(*) AS count FROM daily_report_messages m WHERE report_id=? AND sender_user_id<>?
        AND NOT EXISTS(SELECT 1 FROM daily_report_message_reads x WHERE x.user_id=? AND x.message_id=m.id)`).bind(id,user.id,user.id).first<{count:number}>();
      return Response.json({ok:true,discussionUnreadCount:unread?.count||0});
    }
    if(action==='reply'){
      const id=String(payload.id||''),report=await discussionReport(db,id,user.id);
      if(!report)return Response.json({error:'گزارش پیدا نشد.'},{status:404});
      if(!report.approved)return Response.json({error:'گفتگو پس از بررسی مدیر فعال می‌شود.'},{status:409});
      const body=typeof payload.body==='string'?payload.body.trim():'',requestId=String(payload.requestId||'');
      if(!body||body.length>5000||! /^[a-zA-Z0-9-]{10,100}$/.test(requestId))return Response.json({error:'متن پاسخ باید بین ۱ تا ۵۰۰۰ نویسه باشد.'},{status:400});
      const messageId='DRM-'+user.id+'-'+requestId,hash=await payloadHash({id,body,sender:user.id});
      const previous=await db.prepare('SELECT request_hash FROM daily_report_messages WHERE id=?').bind(messageId).first<{request_hash:string}>();
      if(previous)return previous.request_hash===hash?Response.json({ok:true,replayed:true}):Response.json({error:'شناسهٔ تکراری با متن متفاوت است.'},{status:409});
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO daily_report_messages(id,report_id,sender_user_id,sender_name,body,request_hash,created_at) SELECT ?,r.id,?,?,?,?,? FROM daily_work_reports r JOIN daily_report_approvals a ON a.report_id=r.id WHERE r.id=? AND r.status='submitted' AND (r.user_id=? OR r.recipient_user_id=?)`).bind(messageId,user.id,user.displayName,body,hash,stamp,id,user.id,user.id===DAILY_REPORT_RECIPIENT?user.id:''),
        db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) SELECT ?,?,?,'پاسخ به گزارش روزانه',?,'daily-reports',? FROM daily_report_messages WHERE id=? AND request_hash=?`).bind('N-'+messageId,'daily-report-message:'+id+':'+messageId,user.id===report.recipientUserId?report.userId:report.recipientUserId,report.reportDate+' — '+(user.id===report.recipientUserId?'مدیر':user.displayName)+'؛ پاسخ جدید به گزارش شما',stamp,messageId,hash),
        db.prepare(`INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name,created_at) SELECT ?,'daily-reports','reply','daily-work-report',report_id,'پاسخ در گفتگو گزارش روزانه',?,?,? FROM daily_report_messages WHERE id=? AND request_hash=?`).bind('AUD-'+messageId,user.id,user.displayName,stamp,messageId,hash)
      ]);
      const saved=await db.prepare('SELECT request_hash FROM daily_report_messages WHERE id=?').bind(messageId).first<{request_hash:string}>();
      if(saved?.request_hash!==hash)return Response.json({error:'پاسخ ثبت نشد یا هم‌زمان تغییر کرد؛ گفتگو را تازه‌سازی کنید.'},{status:409});
      return Response.json({ok:true});
    }
    if(action==='review')return Response.json({error:'امتیازدهی گزارش غیرفعال شده است؛ گزارش را بدون امتیاز بررسی و پاسخ دهید.'},{status:409});
    if(action==='approve'){
      if(user.id!==DAILY_REPORT_RECIPIENT||!await hasRolePermission(user,'daily-reports','approve'))return Response.json({error:'بررسی گزارش فقط برای مدیر دارای مجوز تأیید مجاز است.'},{status:403});
      const id=String(payload.id||''),requestId=String(payload.requestId||''),reply=typeof payload.reply==='string'?payload.reply.trim():'';
      if(!/^[a-zA-Z0-9-]{10,100}$/.test(requestId)||reply.length>5000||payload.score!==undefined||payload.scoreBand!==undefined)return Response.json({error:'شناسه درخواست یا پاسخ معتبر نیست؛ امتیازدهی غیرفعال است.'},{status:400});
      const report=await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE id=? AND recipient_user_id=? AND status='submitted'`).bind(id,user.id).first<Report>();
      if(!report)return Response.json({error:'گزارش ارسال‌شده پیدا نشد.'},{status:404});
      const hash=await payloadHash({action:'approve',id,reply}),prior=await db.prepare('SELECT report_id,request_hash FROM daily_report_review_receipts WHERE request_id=?').bind(requestId).first<{report_id:string;request_hash:string}>();
      if(prior)return prior.report_id===id&&prior.request_hash===hash?Response.json({ok:true,report:unpack(report),replayed:true}):Response.json({error:'شناسه درخواست با محتوای متفاوت استفاده شده است.'},{status:409});
      if(await db.prepare('SELECT report_id FROM daily_report_approvals WHERE report_id=?').bind(id).first())return Response.json({error:'گزارش قبلاً بررسی شده است؛ پاسخ بعدی را در گفتگو بنویسید.'},{status:409});
      const committed=`EXISTS(SELECT 1 FROM daily_report_review_receipts WHERE request_id=? AND report_id=? AND request_hash=?)`,args=[requestId,id,hash],messageId='DRM-REVIEW-'+requestId;
      const ss:D1PreparedStatement[]=[
        db.prepare(`INSERT OR IGNORE INTO daily_report_review_receipts(request_id,report_id,request_hash) SELECT ?,r.id,? FROM daily_work_reports r WHERE r.id=? AND r.recipient_user_id=? AND r.status='submitted' AND r.revision=? AND NOT EXISTS(SELECT 1 FROM daily_report_approvals WHERE report_id=r.id)`).bind(requestId,hash,id,user.id,report.revision),
        db.prepare(`INSERT OR IGNORE INTO daily_report_approvals(report_id,approved_by,approved_at) SELECT ?,?,? WHERE ${committed}`).bind(id,user.id,stamp,...args),
      ];
      if(reply)ss.push(db.prepare(`INSERT OR IGNORE INTO daily_report_messages(id,report_id,sender_user_id,sender_name,body,request_hash,created_at) SELECT ?,?,?,?,?,?,? WHERE ${committed}`).bind(messageId,id,user.id,user.displayName,reply,hash,stamp,...args));
      ss.push(db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at) SELECT ?,?,r.user_id,?,r.report_date||?,'daily-reports',? FROM daily_work_reports r WHERE r.id=? AND ${committed}`).bind('N-DREV-'+id+'-'+requestId,'daily-report-review:'+id+':'+requestId,reply?'پاسخ مدیر به گزارش':'گزارش روزانه بررسی شد',reply?'؛ پاسخ تازه مدیر را در گزارش ببینید.':'؛ گفتگو درباره گزارش فعال شد.',stamp,id,...args));
      ss.push(db.prepare(`INSERT OR IGNORE INTO audit_events(id,area,action,entity_type,entity_id,summary,created_by_user_id,created_by_name,created_at) SELECT ?,'daily-reports','approve','daily-work-report',?,'گزارش بدون امتیاز بررسی شد',?,?,? WHERE ${committed}`).bind('AUD-DREV-'+requestId,id,user.id,user.displayName,stamp,...args));
      await db.batch(ss);
      const receipt=await db.prepare('SELECT report_id,request_hash FROM daily_report_review_receipts WHERE request_id=?').bind(requestId).first<{report_id:string;request_hash:string}>();
      if(receipt?.report_id!==id||receipt?.request_hash!==hash)return Response.json({error:'گزارش هم‌زمان تغییر کرد یا بررسی شد؛ فهرست را تازه کنید.'},{status:409});
      return Response.json({ok:true,report:unpack((await db.prepare(`SELECT ${fields} FROM daily_work_reports WHERE id=?`).bind(id).first<Report>())!)});
    }

    if(action==='mark-seen'){
      if(user.id!==DAILY_REPORT_RECIPIENT)return Response.json({error:'این عملیات فقط برای مدیر مجاز است.'},{status:403});
      await db.prepare(`UPDATE daily_work_reports SET seen_at=CASE WHEN seen_at='' THEN ? ELSE seen_at END WHERE id=? AND recipient_user_id=? AND status='submitted'`).bind(stamp,String(payload.id||''),user.id).run();
      return Response.json({ok:true});
    }
    if(!validReportDate(date))return Response.json({error:'تاریخ معتبر نیست.'},{status:400});
    if(action==='set-workday'){
      if(user.id!==DAILY_REPORT_RECIPIENT)return Response.json({error:'تعیین روز کاری فقط برای مدیر مجاز است.'},{status:403});
      if(date<tehranDay(now)||stamp>=reportDeadline(date))return Response.json({error:'الزام روز گذشته یا پس از مهلت قابل تغییر نیست.'},{status:409});
      const ids=payload.userIds;
      if(!Array.isArray(ids)||ids.length>300||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)return Response.json({error:'فهرست کاربران معتبر نیست.'},{status:400});
      const active=await db.prepare('SELECT id FROM factory_users WHERE is_active=1').all<{id:string}>();
      if(ids.includes(DAILY_REPORT_RECIPIENT))return Response.json({error:'مدیر دریافت‌کنندهٔ گزارش است و مشمول گزارش‌دهی نیست.'},{status:400});
      const cal=factoryWorkday(date);if(date>=calendarStart&&cal.known&&!cal.working&&ids.length)return Response.json({error:'پنجشنبه، جمعه و تعطیلات رسمی مشمول گزارش نیستند.'},{status:400});
      if(ids.some(id=>!active.results.some(u=>u.id===id)))return Response.json({error:'کاربر غیرفعال یا نامعتبر است.'},{status:400});
      const before=await db.prepare('SELECT user_id,is_required FROM daily_report_workdays WHERE report_date=?').bind(date).all();
      await db.batch([...active.results.map(u=>db.prepare(`INSERT INTO daily_report_workdays(user_id,report_date,is_required,deadline_at,configured_by,configured_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,report_date) DO UPDATE SET is_required=excluded.is_required,configured_by=excluded.configured_by,configured_at=excluded.configured_at`).bind(u.id,date,Number(ids.includes(u.id)),reportDeadline(date),user.id,stamp)),
        db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name,created_at) VALUES(?,'daily-reports','set-workday','daily-report-workday',?,'تعیین کاربران مشمول گزارش روزانه',?,?,?,?,?)`).bind(crypto.randomUUID(),date,JSON.stringify(before.results),JSON.stringify(ids),user.id,user.displayName,stamp)]);
      return Response.json({ok:true});
    }
    if(user.id===DAILY_REPORT_RECIPIENT)return Response.json({error:'حساب مدیر فقط برای دریافت و پیگیری گزارش‌هاست.'},{status:403});
    if(!['draft','submit'].includes(action))return Response.json({error:'عملیات معتبر نیست.'},{status:400});
    if(date>tehranDay(now))return Response.json({error:'ثبت گزارش روز آینده مجاز نیست.'},{status:400});
    const requestId=String(payload.requestId||'');if(!/^[a-zA-Z0-9-]{10,100}$/.test(requestId))return Response.json({error:'شناسهٔ ارسال معتبر نیست.'},{status:400});
    let report:ReturnType<typeof normalizeDailyReport>;
    try{report=normalizeDailyReport(payload);}catch(e){return Response.json({error:e instanceof Error?e.message:'گزارش معتبر نیست.'},{status:400});}
    const hash=await payloadHash({action,date,...report});
    const prior=await db.prepare(`SELECT ${fields},last_request_id as lastRequestId,request_hash as requestHash FROM daily_work_reports WHERE user_id=? AND report_date=?`).bind(user.id,date).first<Report & {lastRequestId:string;requestHash:string}>();
    if(prior?.lastRequestId===requestId){if(prior.requestHash!==hash)return Response.json({error:'شناسهٔ تکراری با محتوای متفاوت است.'},{status:409});return Response.json({ok:true,report:unpack(prior),replayed:true});}
    if(prior?.status==='submitted')return Response.json({error:'گزارش این روز ارسال شده است؛ سابقه را ببینید.'},{status:409});
    if(inputNumber(payload.revision||0)!==(prior?.revision||0))return Response.json({error:'پیش‌نویس در دستگاه دیگری تغییر کرده است؛ تازه‌سازی کنید.'},{status:409});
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
    if(action==='submit'){
      statements.push(db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at)
        SELECT ?,'daily-report:'||id||':'||recipient_user_id,recipient_user_id,'گزارش کار روزانهٔ جدید',author_name||' — '||report_date||' — '||title,'daily-reports',? FROM daily_work_reports WHERE id=? AND last_request_id=? AND status='submitted'`)
        .bind(crypto.randomUUID(),stamp,id,requestId));
      statements.push(db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at)
        SELECT ?,'daily-report:'||r.id||':'||u.id,u.id,'گزارش کار روزانهٔ جدید',r.author_name||' — '||r.report_date||' — '||r.title,'daily-reports',?
        FROM daily_work_reports r JOIN factory_users u ON u.id=? AND u.is_active=1 AND u.id<>r.user_id
        WHERE r.id=? AND r.last_request_id=? AND r.request_hash=? AND r.status='submitted' AND r.${dailyReportCopyAuthorScope}`)
        .bind(crypto.randomUUID(),stamp,DAILY_REPORT_COPY_RECIPIENT,id,requestId,hash));
      statements.push(db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,created_at)
        SELECT 'NTF-'||lower(hex(randomblob(16))),'daily-report:'||r.id||':'||u.id,u.id,'گزارش کار روزانهٔ جدید',r.author_name||' — '||r.report_date||' — '||r.title,'daily-reports',?
        FROM daily_work_reports r JOIN factory_users u ON u.is_active=1 AND u.id<>r.user_id AND u.id<>r.recipient_user_id
        WHERE r.id=? AND r.last_request_id=? AND r.request_hash=? AND r.status='submitted' AND ${receivingDailyReportsSql}`)
        .bind(stamp,id,requestId,hash));
    }
    await db.batch(statements);
    const saved=await db.prepare(`SELECT ${fields},last_request_id as lastRequestId FROM daily_work_reports WHERE user_id=? AND report_date=?`).bind(user.id,date).first<Report & {lastRequestId:string}>();
    if(!saved||saved.lastRequestId!==requestId)return Response.json({error:'گزارش هم‌زمان تغییر کرد؛ سابقه را تازه‌سازی کنید.'},{status:409});
    // Submission has already committed. Deadline housekeeping must not turn success into a retry-inducing error.
    let deadlineCheckPending=false;
    if(action==='submit')try{await runDailyReportDeadlines(db,now);}catch{deadlineCheckPending=true;}
    return Response.json({ok:true,report:unpack(saved),deadlineCheckPending});
  }catch(error){if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});return failure(error);}
}
