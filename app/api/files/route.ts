import {purchaseCanEditRequestAsync,purchaseStageAllowsAsync} from '../../lib/purchase-stage-access.mjs';
import { env } from "cloudflare:workers";
import { canCreatePurchaseRequest, hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { purchaseReadScope } from "../../../db/purchase-access";
import { getD1 } from "../../../db";
import {ownsBackground} from "../../lib/appearance.mjs";
import {DAILY_REPORT_RECIPIENT,DAILY_REPORT_COPY_RECIPIENT,dailyReportCopyReceipt} from '../../lib/daily-work-report.mjs';
import {canReceiveAllDailyReports} from '../../lib/daily-report-recipient.mjs';
import {resolveSterileWarehouseAccess} from '../../lib/sterile-case.mjs';

// Task-report files: the tasks store is loaded only for this kind, so other uploads keep their small dependency set.
async function taskFileContext(user: Awaited<ReturnType<typeof requireSessionUser>>) {
  await requireRolePermission(user, 'dashboard:tasks', 'view');
  const [store, access] = await Promise.all([import('../../lib/task-store.mjs'), import('../../lib/system-access.mjs')]);
  const db = await store.ensureTaskSchema(getD1());
  return { store, db, context: await store.taskContext(db, user, { oversight: access.isSystemOwner(user) || access.isFactoryManager(user) }) };
}

const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "attachment";
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const url = new URL(request.url);
    const kind = url.searchParams.get("kind");
    const conversationId = url.searchParams.get("conversationId") || "";
    const purchaseId=kind==='purchase'?(url.searchParams.get('requestId')||'').slice(0,100):'';
    const dispatchId=url.searchParams.get('dispatchId')||'';
    const taskId=kind==='task'?(url.searchParams.get('taskId')||'').slice(0,100):'';
    if (kind !== "chat" && kind !== "purchase" && kind !== "daily-report" && kind !== 'sterile' && kind !== 'task') return Response.json({ error: "نوع پیوست معتبر نیست." }, { status: 400 });
    const size = Number(request.headers.get("content-length") || 0);
    if (!Number.isFinite(size) || size <= 0 || size > MAX_ATTACHMENT_BYTES) {
      return Response.json({ error: "حجم پیوست باید حداکثر ۵۰ مگابایت باشد." }, { status: 413 });
    }
    let originalName = "attachment";
    try { originalName = decodeURIComponent(request.headers.get("x-file-name") || "attachment").trim().slice(0, 180) || "attachment"; } catch { originalName = "attachment"; }
    if (!request.body) return Response.json({ error: "فایل ارسال نشده است." }, { status: 400 });
    if (kind === "chat") {
      await requireRolePermission(user, "chat", "record");
      const member = conversationId ? await getD1().prepare("SELECT id FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1").bind(conversationId, user.id).first() : null;
      if (!member) return Response.json({ error: "به این گفت‌وگو دسترسی ندارید." }, { status: 403 });
    } else if(kind==='sterile') {
      await requireRolePermission(user,'sterile-dispatch','record');
      const d1=getD1(),access=await resolveSterileWarehouseAccess(d1,user,{canView:await hasRolePermission(user,'sterile-dispatch','view'),canRecord:true,isManager:isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها')});
      if(!access.canCreate||!access.warehouse)return Response.json({error:'اجازهٔ بارگذاری مدرک این انبار را ندارید.'},{status:403});
      const item=await d1.prepare('SELECT status FROM sterile_dispatches WHERE id=? AND warehouse_id=?').bind(dispatchId,access.warehouse.id).first<{status:string}>();
      if(!item)return Response.json({error:'پرونده پیدا نشد.'},{status:404});
      if(item.status!=='dispatched_open')return Response.json({error:'پرونده بسته شده و مدارک آن قابل تغییر نیست.'},{status:409});
    } else if(kind==='daily-report') {
      await requireRolePermission(user,'daily-reports','record');
    } else if(kind==='task') {
      // Task report files: anyone who may write a report on this task (assignee, follower, project member, managers above).
      const {store,db,context}=await taskFileContext(user);
      if(!taskId||!await store.canUploadTaskAttachment(db,context,taskId))return Response.json({error:'اجازهٔ افزودن پیوست به این وظیفه را ندارید.'},{status:403});
    } else {
      await requireRolePermission(user, "purchase", "record");
      const denied=()=>Response.json({error:'ثبت پیوست برای این درخواست خرید مجاز نیست.'},{status:403});
      if(purchaseId){
        const can=(scope:string,action:'view'|'record'|'approve'|'edit')=>hasRolePermission(user,scope,action);
        if(!await purchaseCanEditRequestAsync(user,can))return denied();
        const scope=await purchaseReadScope(user);
        const row=await getD1().prepare(`SELECT status FROM purchase_requests WHERE id=? AND (${scope.sql})`).bind(purchaseId,...scope.args).first<{status:string}>();
        if(!row||!(row.status==='pending'||row.status==='under_review'&&await purchaseStageAllowsAsync(user,'decision',can)))return denied();
      }else if(!canCreatePurchaseRequest(user))return denied();
    }
    const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
    if (!files) return Response.json({ error: "فضای فایل هنوز فعال نیست." }, { status: 503 });
    const key = `attachments/${kind}/${new Date().getFullYear()}/${crypto.randomUUID()}-${safeName(originalName)}`;
    const contentType = (request.headers.get("content-type") || "application/octet-stream").slice(0, 120);
    // The Worker and DOM declarations describe the same native stream differently.
    await files.put(key, request.body as Parameters<R2Bucket["put"]>[1], {
      httpMetadata: { contentType, contentDisposition: `attachment; filename="${safeName(originalName)}"` },
      customMetadata: { kind, ownerUserId: user.id, conversationId, requestId: purchaseId, dispatchId, ...(taskId ? { taskId } : {}), originalName, size: String(size) },
    });
    return Response.json({ attachment: { name: originalName, type: contentType, data: `r2:${key}`, size } }, { status: 201 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message = error instanceof Error ? error.message : "";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : status === 403 ? "اجازه بارگذاری این فایل را ندارید." : "بارگذاری فایل انجام نشد." }, { status });
  }
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const key = new URL(request.url).searchParams.get("key") || "";
    if (!key.startsWith("attachments/") && !key.startsWith("profiles/") && !key.startsWith('backgrounds/')) return Response.json({ error: "فایل معتبر نیست." }, { status: 400 });
    const files = (env as unknown as { BPA_FILES?: R2Bucket }).BPA_FILES;
    if (!files) return Response.json({ error: "فضای فایل هنوز فعال نیست." }, { status: 503 });
    const object = await files.get(key);
    if (!object) return Response.json({ error: "فایل پیدا نشد." }, { status: 404 });
    const metadata = object.customMetadata || {};
    if(key.startsWith('backgrounds/')) {
      const current=await getD1().prepare('SELECT background_key as backgroundKey FROM user_appearance_preferences WHERE user_id=?').bind(user.id).first<{backgroundKey:string}>();
      if(!ownsBackground(key,user.id,metadata)||current?.backgroundKey!==key)return Response.json({error:'به این پس‌زمینه دسترسی ندارید.'},{status:403});
    } else if (key.startsWith("profiles/")) {
      // Profile photos are visible only to signed-in factory users.
    } else if (metadata.kind === "chat") {
      const member = await getD1().prepare("SELECT id FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1").bind(metadata.conversationId || "", user.id).first();
      if (!member) return Response.json({ error: "به این فایل دسترسی ندارید." }, { status: 403 });
    } else if(metadata.kind==='sterile'&&key.startsWith('attachments/sterile/')) {
      await requireRolePermission(user,'sterile-dispatch','view');
      const d1=getD1(),access=await resolveSterileWarehouseAccess(d1,user,{canView:true,canRecord:await hasRolePermission(user,'sterile-dispatch','record'),isManager:isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها')});
      if(!access.canView||!access.warehouse)return Response.json({error:'به مدارک این انبار دسترسی ندارید.'},{status:403});
      const item=await d1.prepare('SELECT status FROM sterile_dispatches WHERE id=? AND warehouse_id=?').bind(metadata.dispatchId||'',access.warehouse.id).first<{status:string}>();
      const linked=item?await d1.prepare('SELECT id FROM sterile_dispatch_documents WHERE dispatch_id=? AND file_key=?').bind(metadata.dispatchId||'',key).first():null;
      const ownDraft=item?.status==='dispatched_open'&&metadata.ownerUserId===user.id&&access.canCreate;
      if(!linked&&!ownDraft)return Response.json({error:'به این مدرک دسترسی ندارید.'},{status:403});
    } else if(metadata.kind==='daily-report'&&key.startsWith('attachments/daily-report/')) {
      await requireRolePermission(user,'daily-reports','view');
      if(metadata.ownerUserId!==user.id){
        const receiveAll=canReceiveAllDailyReports(user);
        if(user.id!==DAILY_REPORT_RECIPIENT&&user.id!==DAILY_REPORT_COPY_RECIPIENT&&!receiveAll)return Response.json({error:'به این گزارش دسترسی ندارید.'},{status:403});
        const db=getD1();
        const scope=user.id===DAILY_REPORT_COPY_RECIPIENT&&!receiveAll?dailyReportCopyReceipt:'recipient_user_id=?';
        const linked=await db.prepare(`SELECT id FROM daily_work_reports WHERE ${scope} AND status='submitted'
          AND EXISTS(SELECT 1 FROM json_each(attachments) f WHERE json_extract(f.value,'$.data')=?) LIMIT 1`).bind(receiveAll?DAILY_REPORT_RECIPIENT:user.id,`r2:${key}`).first();
        if(!linked)return Response.json({error:'این پیوست هنوز در گزارش ارسالی قرار ندارد.'},{status:403});
      }
    } else if(metadata.kind==='task'&&key.startsWith('attachments/task/')) {
      const {store,db,context}=await taskFileContext(user);
      if(!await store.canReadTaskAttachment(db,context,{taskId:metadata.taskId||'',reference:`r2:${key}`,ownerUserId:metadata.ownerUserId||''}))return Response.json({error:'به پیوست این وظیفه دسترسی ندارید.'},{status:403});
    } else if (metadata.kind === "purchase" && key.startsWith('attachments/purchase/')) {
      await requireRolePermission(user,'purchase','view');
      const scope=await purchaseReadScope(user,'p');
      const reference=`r2:${key}`;
      const linked=await getD1().prepare(`SELECT p.id FROM purchase_requests p WHERE (${scope.sql}) AND
        (p.attachment_data = ? OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(p.items) THEN p.items ELSE '[]' END) line
          WHERE json_extract(line.value,'$.attachmentData') = ?)) LIMIT 1`).bind(...scope.args,reference,reference).first();
      const ownDraft=metadata.ownerUserId===user.id && await hasRolePermission(user,'purchase','record');
      if(!linked&&!ownDraft)return Response.json({error:'به درخواست مربوط به این پیوست دسترسی ندارید.'},{status:403});
    } else if (!key.startsWith('profiles/')) {
      return Response.json({ error: "به این فایل دسترسی ندارید." }, { status: 403 });
    }
    const headers = new Headers();
    object.writeHttpMetadata(headers as unknown as Parameters<typeof object.writeHttpMetadata>[0]);
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    if (key.startsWith("profiles/") || key.startsWith('backgrounds/')) {
      headers.set("Content-Disposition", "inline");
    } else {
      const name=(metadata.originalName || 'attachment').replace(/[\\"\r\n]/g,'-');
      headers.set('Content-Disposition',`attachment; filename="${safeName(name)}"; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g,'%27')}`);
    }
    return new Response(object.body as unknown as ReadableStream<Uint8Array>, { headers });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({error:'مجوز دریافت این پیوست را ندارید.'},{status:403});
    return Response.json({ error: "دریافت فایل انجام نشد." }, { status: 500 });
  }
}
