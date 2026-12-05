import {miladNotificationMuted} from '../../lib/milad-notification-policy.mjs';
import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import {DAILY_REPORT_RECIPIENT,DAILY_REPORT_COPY_RECIPIENT,dailyReportCopyReceipt} from '../../lib/daily-work-report.mjs';
import {canReceiveAllDailyReports} from '../../lib/daily-report-recipient.mjs';
import {activeCleanroomCustody} from "../../lib/cleanroom-custody.mjs";
import {notificationTimestamp,sortNotificationsNewestFirst} from "../../lib/notification-time.mjs";
import { getD1 } from "../../../db";
import { getRuntimeD1 } from "../../../db/runtime-schema";
import { isProductionManager, requireSessionUser, hasRolePermission } from "../../../db/auth";
import { monthlyPlanRecordIdFromNotificationKey, purchaseRecordIdFromNotificationKey, transferRecordIdFromNotificationKey, cleanroomRequestIdFromNotificationKey, qualityReleaseIdFromNotificationKey,assignmentRecordIdFromNotificationKey,hrReviewNotificationTarget } from "../../lib/notification-target.mjs";
import {pendingAssignments} from "../../lib/assigned-notifications.mjs";
import {injectionExecutorUserId,injectionReviewerUserId} from "../../lib/injection-workflow-policy.mjs";
import {currentPurchaseReviewReminder,purchaseReviewReminderTarget} from "../../../db/purchase-review-reminders.mjs";
import {purchaseStageReminderTarget} from "../../../db/purchase-stage-reminders.mjs";
import {currentPurchaseStageReminderForUser} from "../../../db/purchase-stage-reminders";
import {purchaseApprovalAudienceAllows,purchaseApprovalPendingStatuses} from "../../lib/purchase-approval-audience.mjs";
import {purchaseBuyerMayReceiveNote,purchaseBuyerNoteTarget} from "../../lib/purchase-buyer-notes.mjs";
import {purchaseStageAllowsAsync} from "../../lib/purchase-stage-access.mjs";

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created ON user_notifications(user_id, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_releases (
      id TEXT PRIMARY KEY NOT NULL, release_no TEXT NOT NULL UNIQUE, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL,
      target_warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد', quantity REAL NOT NULL,
      lot_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending_qc', qc_by_user_id TEXT NOT NULL DEFAULT '',
      qc_by_name TEXT NOT NULL DEFAULT '', qc_comment TEXT NOT NULL DEFAULT '', qc_at TEXT NOT NULL DEFAULT '',
      received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);
  return d1;
}

async function pendingCleanroom(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  if (!await hasRolePermission(user,"cleanroom-requests","view") || !await hasRolePermission(user,"cleanroom-requests","approve")) return [];
  const custody=await activeCleanroomCustody(d1);
  if(!custody || custody.keeperUserId!==user.id)return [];
  const rows = await d1.prepare(`SELECT r.id, r.request_no as requestNo, r.requested_by_name as requestedByName, r.created_at as createdAt,
    COALESCE(n.id,legacy.id) as savedId,CASE WHEN n.is_read=1 OR legacy.is_read=1 THEN 1 ELSE 0 END as isRead,
    CASE WHEN n.is_read=1 THEN n.read_at WHEN legacy.is_read=1 THEN legacy.read_at ELSE '' END as readAt
    FROM cleanroom_material_requests r
    LEFT JOIN user_notifications n ON n.user_id=? AND n.dedupe_key='cleanroom-request:'||r.id
    LEFT JOIN user_notifications legacy ON legacy.user_id=? AND legacy.dedupe_key='CR-ACTION:'||r.id||':'||?
    WHERE r.status IN ('requested','partially_delivered') AND r.cleanroom_warehouse_id=?
    ORDER BY julianday(r.created_at) DESC, r.id DESC`).bind(user.id,user.id,user.id,custody.id).all<{id:string;requestNo:string;requestedByName:string;createdAt:string;savedId:string|null;isRead:number;readAt:string}>();
  return rows.results.map(row=>({id:row.savedId||`CR-ACTION:${row.id}:${user.id}`, title:"درخواست قطعات منتظر تحویل", detail:`${row.requestNo} · ${row.requestedByName}`, targetView:"cleanroom-requests",targetRecordId:row.id,isRead:row.isRead,readAt:row.readAt,createdAt:row.createdAt,requestKey:`cleanroom-request:${row.id}`}));
}

async function pendingPurchases(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  if (!await purchaseApprovalAudienceAllows(user,(scope:string,action:'view'|'record'|'approve')=>hasRolePermission(user,scope,action))) return [];
  const rows = await d1.prepare(`SELECT p.id, p.request_no as requestNo, p.subject, p.requested_by_name as requestedByName, p.created_at as createdAt, n.id as savedId
    FROM purchase_requests p
    LEFT JOIN user_notifications n ON n.user_id=? AND n.target_view='purchase' AND n.dedupe_key='purchase-approve-'||p.id||'-'||?
    WHERE p.status IN (?,?)
    ORDER BY julianday(p.created_at) DESC, p.id DESC`).bind(user.id,user.id,...purchaseApprovalPendingStatuses)
    .all<{id:string;requestNo:string;subject:string;requestedByName:string;createdAt:string;savedId:string|null}>();
  return rows.results.map(row=>({id:`PURCHASE-ACTION:${row.id}:${user.id}`,title:"تأیید درخواست خرید",
    detail:`${row.requestNo} · ${row.subject} · ${row.requestedByName}`,targetView:"purchase",targetRecordId:row.id,
    isRead:0,readAt:"",createdAt:row.createdAt,requestKey:`purchase-approve-${row.id}-${user.id}`,savedId:row.savedId}));
}

// Recovery is a read-only projection for programs saved before durable handoff existed.
async function pendingMonthlyPlans(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  if(user.id!=='usr-abdoli'||!canReadMonthlyPlan(user)||!await hasRolePermission(user,'plan','view'))return [];
  const rows=await d1.prepare(`WITH programs AS (
    SELECT COALESCE(NULLIF(plan_batch_code,''),id) as batchKey,MIN(id) as planId,
      MAX(plan_batch_code) as batchCode,MAX(plan_month) as planMonth,MIN(created_at) as createdAt
    FROM production_plans GROUP BY COALESCE(NULLIF(plan_batch_code,''),id)
    HAVING SUM(CASE WHEN status='active' THEN 0 ELSE 1 END)=0
  ) SELECT * FROM programs g WHERE NOT EXISTS (
    SELECT 1 FROM production_plans p JOIN production_orders o ON o.plan_id=p.id
    WHERE COALESCE(NULLIF(p.plan_batch_code,''),p.id)=g.batchKey AND o.status<>'cancelled'
  ) AND NOT EXISTS (
    SELECT 1 FROM production_plans p JOIN user_notifications n
      ON n.dedupe_key='monthly-plan:'||p.id||':usr-abdoli' AND n.user_id='usr-abdoli'
    WHERE COALESCE(NULLIF(p.plan_batch_code,''),p.id)=g.batchKey
  ) ORDER BY julianday(createdAt) DESC,planId DESC`).all<{planId:string;batchCode:string;planMonth:string;createdAt:string}>();
  return rows.results.map(row=>({id:`MONTHLY-PLAN-ACTION:${row.planId}:usr-abdoli`,title:'برنامهٔ ماهانه برای صدور دستور تولید',
    detail:`برنامهٔ ${row.batchCode||row.planId} · ${row.planMonth}: تعدادها را بر اساس BOM تفکیک و دستورهای تولید را صادر کنید.`,
    targetView:'plan',targetRecordId:row.planId,isRead:0,readAt:'',createdAt:row.createdAt,requestKey:`monthly-plan:${row.planId}:usr-abdoli`}));
}

// Legacy recovery stored CR-ACTION keys for the same request-created event.
// Project only those known aliases together; delivery and later workflow events
// keep their own keys. Historical rows are never rewritten or deleted by GET.
function visibleNotificationActions(rows:Record<string,unknown>[]){
  const events=new Map<string,Record<string,unknown>>();
  for(const row of sortNotificationsNewestFirst(rows)){
    const key=String(row.dedupeKey||row.requestKey||row.id);
    const requestEvent=row.targetView==='cleanroom-requests'&&row.targetRecordId&&/^(?:cleanroom-request:|CR-ACTION:)/.test(key);
    const identity=requestEvent?`cleanroom-request:${row.targetRecordId}`:`${row.targetView}:${key}`;
    const previous=events.get(identity);
    if(!previous){events.set(identity,row);continue;}
    const selected=requestEvent&&key.startsWith('cleanroom-request:')?row:previous;
    const read=selected.isRead?selected:row.isRead?row:previous.isRead?previous:null;
    events.set(identity,{...selected,isRead:read?1:0,readAt:read?.readAt||selected.readAt});
  }
  const modules:Record<string,string>={purchase:'خرید','cleanroom-requests':'کلین‌روم',plan:'برنامهٔ ماهانه','work-orders':'دستور تولید','daily-reports':'گزارش روزانه',transfer:'حوالهٔ انبار','injection-plan':'برنامهٔ تزریق','injection-materials':'مواد تزریق',nonconformities:'عدم انطباق',chat:'گفتگو',tasks:'وظایف'};
  return sortNotificationsNewestFirst([...events.values()].map(row=>{
    const title=typeof row.title==='string'?row.title.trim():'',detail=typeof row.detail==='string'?row.detail.trim():'';
    return {...row,title:title||`اعلان ${modules[String(row.targetView)]||'سامانه'}`,detail:detail||(row.targetRecordId?`شناسهٔ مرجع: ${row.targetRecordId}`:'متن توضیحی برای این اعلان ثبت نشده است.')};
  }));
}

export async function notificationList(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  // Return bells join their read receipt to the still-pending, authorized source.
  const {results} = await d1.prepare(`SELECT id, dedupe_key as dedupeKey, title, detail, target_view as targetView, is_read as isRead,
    read_at as readAt, created_at as createdAt FROM user_notifications WHERE user_id = ?
    AND dedupe_key NOT LIKE 'quality-review-%' AND dedupe_key NOT LIKE 'transfer-quality-%'
    AND dedupe_key NOT LIKE 'injection-material:return:%'
    AND NOT (?='usr-milad-zamani' AND (title='بچ منتظر تأیید QC' OR dedupe_key LIKE 'daily-report-sms:%'))
    ORDER BY julianday(created_at) DESC, id DESC`).bind(user.id,user.id).all<Record<string,unknown>>();
  const stored=results.filter(row=>!miladNotificationMuted(user.id,row));
  const goodsKeys=stored.filter(row=>row.targetView==='goods-requests').map(row=>String(row.dedupeKey));
  const goodsTargets=goodsKeys.length?await (await import('../../lib/goods-requests.mjs')).visibleGoodsNotificationTargets(d1,user,goodsKeys):new Map();
  const access=new Map<string,Promise<boolean>>();
  const canView=(view:string,action='view')=>{if(view==='tasks')view='dashboard:tasks';const key=view+':'+action;if(!access.has(key))access.set(key,hasRolePermission(user,view,action as 'view'|'approve'));return access.get(key)!;};
  const purchases = await pendingPurchases(d1,user);
  const openPurchaseKeys = new Set(purchases.map(row=>row.requestKey));
  const recoveredPurchases = purchases.flatMap(({savedId,...row})=>savedId?[]:[row]);
  const pending = [...await pendingMonthlyPlans(d1,user),...await pendingCleanroom(d1,user),...recoveredPurchases,...await pendingAssignments(d1,user,canView,await injectionExecutorUserId(d1),isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها'))];
  const submission=(row:Record<string,unknown>)=>row.targetView==='daily-reports'&&String(row.dedupeKey).startsWith('daily-report:');
  const reportId=(row:Record<string,unknown>)=>submission(row)?assignmentRecordIdFromNotificationKey(row.dedupeKey,user.id):row.targetView==='daily-reports'&&/^daily-report-(review|message):/.test(String(row.dedupeKey))?String(row.dedupeKey).split(':')[1]||'':'';
  const reportIds=await canView('daily-reports')?[...new Set(stored.map(reportId).filter(Boolean))]:[];
  const reports=new Map<string,{id:string;userId:string;recipientUserId:string;authorName:string;reportDate:string}>();
  const receiveAll=user.id!==DAILY_REPORT_RECIPIENT&&canReceiveAllDailyReports(user);
  // Bound parameters and enforce participant scope even for legacy or stale stored notices.
  for(let offset=0;offset<reportIds.length;offset+=80){
    const ids=reportIds.slice(offset,offset+80);
    const copyRecipient=user.id===DAILY_REPORT_COPY_RECIPIENT;
    const rows=await d1.prepare(`SELECT id,user_id as userId,recipient_user_id as recipientUserId,author_name as authorName,report_date as reportDate FROM daily_work_reports WHERE id IN (${ids.map(()=>'?').join(',')}) AND status='submitted' AND (user_id=? OR recipient_user_id=?${copyRecipient?` OR (${dailyReportCopyReceipt})`:''})`).bind(...ids,user.id,receiveAll?DAILY_REPORT_RECIPIENT:copyRecipient?'':user.id,...(copyRecipient?[user.id]:[])).all<{id:string;userId:string;recipientUserId:string;authorName:string;reportDate:string}>();
    for(const report of rows.results)reports.set(report.id,report);
  }
  const cleanroomActions=stored.filter(row=>row.targetView==='cleanroom-requests'&&/^(?:cleanroom-request:|CR-ACTION:)/.test(String(row.dedupeKey)));
  const cleanroomCustody=cleanroomActions.length?await activeCleanroomCustody(d1):null;
  const noteTargets=stored.flatMap(row=>{
    const target=row.targetView==='purchase'?purchaseBuyerNoteTarget(row.dedupeKey,user.id):null;
    return target?[target.noteId]:[];
  });
  const visibleBuyerNotes=new Map<string,string>();
  if(noteTargets.length&&await purchaseStageAllowsAsync(user,'buy',canView)){
    const notes=await d1.prepare(`SELECT h.id,p.id AS requestId,p.status,p.buyer_user_id AS buyerUserId
      FROM purchase_request_history h JOIN purchase_requests p ON p.id=h.purchase_request_id
      WHERE h.action='buyer-note' AND h.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(noteTargets)).all<{id:string;requestId:string;status:string;buyerUserId:string}>();
    for(const note of notes.results)if(purchaseBuyerMayReceiveNote(note,user.id))visibleBuyerNotes.set(note.id,note.requestId);
  }
  const reviewNotice=(row:Record<string,unknown>)=>row.targetView==='injection-plan'&&String(row.dedupeKey).startsWith('injection:submit:');
  const reviewerId=stored.some(reviewNotice)?await injectionReviewerUserId(d1):null;
  const visible=[];
  for(const row of stored){
    if(row.targetView==='goods-requests'){
      if(goodsTargets.has(row.dedupeKey))visible.push(row);
      continue;
    }
    if(reviewNotice(row)&&reviewerId!==user.id)continue;
    if(submission(row)&&(!reportId(row)||!reports.has(reportId(row))))continue;
    if((user.id===DAILY_REPORT_COPY_RECIPIENT||receiveAll)&&reportId(row)&&!submission(row)&&reports.get(reportId(row))?.userId!==user.id)continue;
    if(String(row.dedupeKey).startsWith('purchase-approve-')&&(row.targetView!=='purchase'||!openPurchaseKeys.has(String(row.dedupeKey))))continue;
    if(String(row.dedupeKey).startsWith('purchase-buyer-note:')){
      const target=purchaseBuyerNoteTarget(row.dedupeKey,user.id);
      if(!target||visibleBuyerNotes.get(target.noteId)!==target.requestId||row.targetView!=='purchase')continue;
    }
    if(String(row.dedupeKey).startsWith('purchase-stage:')&&(row.targetView!=='purchase'||!await currentPurchaseStageReminderForUser(d1,user,String(row.dedupeKey))))continue;
    if(String(row.dedupeKey).startsWith('purchase-review:')&&(row.targetView!=='purchase'||!await currentPurchaseReviewReminder(d1,user,row.dedupeKey,canView)))continue;
    if(row.targetView==='plan'&&!canReadMonthlyPlan(user))continue;
    if(cleanroomActions.includes(row)){
      if(!cleanroomCustody||cleanroomCustody.keeperUserId!==user.id||!await canView('cleanroom-requests','approve'))continue;
      const key=String(row.dedupeKey);
      const requestId=key.startsWith('cleanroom-request:')?cleanroomRequestIdFromNotificationKey(key):key.slice('CR-ACTION:'.length,-(`:${user.id}`).length);
      const request=await d1.prepare("SELECT id FROM cleanroom_material_requests WHERE id=? AND cleanroom_warehouse_id=? AND status IN ('requested','partially_delivered')").bind(requestId,cleanroomCustody.id).first();
      if(!request)continue;
    }
    if(await canView(String(row.targetView))&&(!reportId(row)||reports.has(reportId(row))))visible.push(row);
  }
  const reportIdentity=(row:Record<string,unknown>)=>{
    const report=reports.get(reportId(row));if(!report)return {};
    if(submission(row))return {};
    const peer=user.id===report.recipientUserId?report.authorName:'مدیر';
    const date=/^\d{4}-\d{2}-\d{2}$/.test(report.reportDate)?new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran'}).format(new Date(report.reportDate+'T12:00:00Z')):report.reportDate;
    return {title:String(row.dedupeKey).startsWith('daily-report-message:')?`پاسخ ${peer} به گزارش روزانه`:'نتیجهٔ بررسی مدیر',detail:`${peer} · گزارش ${date}`};
  };
  const saved = await Promise.all(visible.map(async row => {
    const hrTarget = row.targetView === 'leave' ? hrReviewNotificationTarget(row.dedupeKey,user.id) : null;
    return {
    ...row,...reportIdentity(row),
    targetRecordType: hrTarget?.section || (row.targetView === "transfer" && qualityReleaseIdFromNotificationKey(row.dedupeKey,user.id) ? "quality-release" : ""),
    targetRecordId: row.targetView === "goods-requests" ? goodsTargets.get(row.dedupeKey) : row.targetView === "leave" ? hrTarget?.id || "" : row.targetView === "plan" ? monthlyPlanRecordIdFromNotificationKey(row.dedupeKey,user.id) : row.targetView === "purchase"
      ? purchaseBuyerNoteTarget(row.dedupeKey,user.id)?.requestId || purchaseStageReminderTarget(row.dedupeKey,user.id)?.purchaseRequestId || purchaseReviewReminderTarget(row.dedupeKey,user.id)?.purchaseRequestId || purchaseRecordIdFromNotificationKey(row.dedupeKey, user.id)
      : row.targetView === "transfer"
        ? transferRecordIdFromNotificationKey(row.dedupeKey, user.id) || qualityReleaseIdFromNotificationKey(row.dedupeKey,user.id)
        : row.targetView === "cleanroom-requests"
          ? cleanroomRequestIdFromNotificationKey(row.dedupeKey) || (String(row.dedupeKey).startsWith("CR-ACTION:")&&String(row.dedupeKey).endsWith(`:${user.id}`)?String(row.dedupeKey).slice("CR-ACTION:".length,-(`:${user.id}`).length):"") || (
            String(row.dedupeKey || "").startsWith("cleanroom-delivery:")
              ? (await d1.prepare("SELECT request_id as requestId FROM cleanroom_material_request_history WHERE id = ?")
                  .bind(String(row.dedupeKey).slice("cleanroom-delivery:".length)).first<{requestId:string}>())?.requestId || ""
              : "")
          : row.targetView==='daily-reports'&&/^daily-report-(review|message):/.test(String(row.dedupeKey))?String(row.dedupeKey).split(':')[1]||'':assignmentRecordIdFromNotificationKey(row.dedupeKey,user.id),
    };
  }));
  return visibleNotificationActions([...pending.filter(row=>!stored.some(saved=>saved.id===row.id||saved.dedupeKey===row.requestKey)),...saved]);
}

// Paginate the authorized, deduplicated durable/recovery union, never a raw SQL
// page: filtering raw rows first can hide aliases or drop recovered assignments.
function inboxQuery(request:Request){
  const params=new URL(request.url).searchParams;
  if(!params.has('limit'))return null;
  if(['limit','unread','type','from','to','cursor'].some(key=>params.getAll(key).length>1))throw Error('INVALID_NOTIFICATION_QUERY');
  const limit=params.get('limit');
  const unread=params.get('unread')||'',type=params.get('type')||'',from=params.get('from')||'',to=params.get('to')||'';
  const validDate=(value:string)=>!value||(/^\d{4}-\d{2}-\d{2}$/.test(value)&&notificationTimestamp(value)!==null);
  if(limit!=='30'||!['','1','0'].includes(unread)||!validDate(from)||!validDate(to)||(from&&to&&from>to)||type.length>80||!/^[a-z0-9:-]*$/.test(type))throw Error('INVALID_NOTIFICATION_QUERY');
  let cursor:[number|null,string]|null=null;
  if(params.get('cursor')){
    try{cursor=JSON.parse(decodeURIComponent(params.get('cursor')!));}catch{throw Error('INVALID_NOTIFICATION_QUERY');}
    if(!Array.isArray(cursor)||cursor.length!==2||(cursor[0]!==null&&(!Number.isFinite(cursor[0])||typeof cursor[0]!=='number'))||typeof cursor[1]!=='string'||!cursor[1]||cursor[1].length>1000)throw Error('INVALID_NOTIFICATION_QUERY');
  }
  return {unread,type,from,to,cursor};
}
function inboxPage(rows:Record<string,unknown>[],query:NonNullable<ReturnType<typeof inboxQuery>>){
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
  const filtered=rows.filter(row=>{
    if(query.unread&&Boolean(row.isRead)===(query.unread==='1'))return false;
    if(query.type&&row.targetView!==query.type)return false;
    if(query.from||query.to){const stamp=notificationTimestamp(row.createdAt);if(stamp===null)return false;const day=date.format(new Date(stamp));if((query.from&&day<query.from)||(query.to&&day>query.to))return false;}
    if(query.cursor){const [stamp,id]=query.cursor,current=notificationTimestamp(row.createdAt);if(current===stamp)return String(row.id)<id;if(stamp===null)return false;if(current!==null&&current>=stamp)return false;}
    return true;
  });
  const notifications=filtered.slice(0,30),last=notifications.at(-1);
  return {notifications,nextCursor:filtered.length>30&&last?encodeURIComponent(JSON.stringify([notificationTimestamp(last.createdAt),String(last.id)])):null};
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const query=inboxQuery(request),d1 = getRuntimeD1();
    const notifications=await notificationList(d1,user);
    if(!query&&new URL(request.url).searchParams.get('sound')==='1'){
      const {personalSoundSnapshot}=await import('../../lib/personal-sound-events.mjs');
      const {isFactoryManager,isSystemOwner}=await import('../../lib/system-access.mjs');
      const sound=await personalSoundSnapshot(d1,user,notifications,(view:string,action:'view'|'approve'|'record'='view')=>hasRolePermission(user,view,action),
        {oversight:isSystemOwner(user)||isFactoryManager(user),globalWarehouse:isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها')}).catch(()=>null);
      return Response.json({notifications,sound},{headers:{'Cache-Control':'private, no-store'}});
    }
    return Response.json(query?inboxPage(notifications,query):{notifications},{headers:{'Cache-Control':'private, no-store'}});
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message === 'INVALID_NOTIFICATION_QUERY') return Response.json({error:'فیلتر یا نشانگر صفحهٔ اعلان معتبر نیست.'},{status:400});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "دریافت اعلان‌ها انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const d1 = await ensureSchema();
    let recoveredReadKey='';
    if (payload.action === "read-all" || (payload.action === "read" && /^(?:(CR|PURCHASE|MONTHLY-PLAN)-ACTION:|ASSIGNMENT:)/.test(String(payload.id || "")))) {
      const pending = await pendingCleanroom(d1,user);
      for (const row of pending.filter(row=>payload.action === "read-all" || row.id===payload.id || payload.id===`CR-ACTION:${row.targetRecordId}:${user.id}`)) {
        if(payload.action==='read')recoveredReadKey=row.requestKey;
        await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id,dedupe_key,user_id,title,detail,target_view,is_read,read_at,created_at)
          VALUES (?,?,?,?,?,'cleanroom-requests',1,CURRENT_TIMESTAMP,?)`).bind(row.id,row.requestKey,user.id,row.title,row.detail,row.createdAt).run();
      }
      const monthlyPlans=await pendingMonthlyPlans(d1,user);
      for(const row of monthlyPlans.filter(row=>payload.action==='read-all'||row.id===payload.id)){
        await d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,is_read,read_at,created_at)
          VALUES(?,?,?,?,?,'plan',1,CURRENT_TIMESTAMP,?)`).bind(row.id,row.requestKey,user.id,row.title,row.detail,row.createdAt).run();
      }
      const purchases = await pendingPurchases(d1,user);
      for (const row of purchases.filter(row=>payload.action === "read-all" || row.id===payload.id)) {
        if(payload.action==='read')recoveredReadKey=row.requestKey;
        if(row.savedId)continue;
        await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id,dedupe_key,user_id,title,detail,target_view,is_read,read_at,created_at)
          VALUES (?,?,?,?,?,'purchase',1,CURRENT_TIMESTAMP,?)`).bind(row.id,row.requestKey,user.id,row.title,row.detail,row.createdAt).run();
      }
      const assignments=await pendingAssignments(d1,user,(view:string,action='view')=>hasRolePermission(user,view,action as 'view'|'approve'),await injectionExecutorUserId(d1),isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها'));
      const selected=assignments.filter(row=>payload.action==='read-all'||row.id===payload.id);
      if(selected.length)await d1.batch(selected.map(row=>d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,is_read,read_at,created_at)
        VALUES(?,?,?,?,?,?,1,CURRENT_TIMESTAMP,?)`).bind(row.id,row.dedupeKey,user.id,row.title,row.detail,row.targetView,row.createdAt)));
    }
    if (payload.action === "read-all") await d1.prepare("UPDATE user_notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_read = 0").bind(user.id).run();
    else if (payload.action === "read" && String(payload.id ?? "")) await d1.prepare("UPDATE user_notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND (id = ? OR (?<>'' AND dedupe_key=?))").bind(user.id,String(payload.id),recoveredReadKey,recoveredReadKey).run();
    else return Response.json({ error: "عملیات اعلان شناخته نشد." }, { status: 400 });
    return Response.json({ notifications: await notificationList(d1,user) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت وضعیت اعلان انجام نشد." }, { status: 500 });
  }
}
