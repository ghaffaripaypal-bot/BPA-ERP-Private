import {readOrderAlerts} from '../../lib/system-alerts-read.mjs';
import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import {BOM_OWNER_ID,orderUnstartedSql} from '../../lib/bom-revision-policy.mjs';
import {productionDateKey,orderCompletionDateError} from '../../lib/factory-integrity.mjs';
import {reserveOrderStatements,releaseOrderStatements,supplyInstalled} from '../../lib/production-supply.mjs';
import { getD1 } from "../../../db";
import { getRuntimeD1 } from "../../../db/runtime-schema";
import { hasRolePermission, isProductionPlanner, requireRolePermission, requireSessionUser } from "../../../db/auth";

const fields = `SELECT id, order_code as orderCode, plan_id as planId, plan_code as planCode,
  product_name as productName, bom_revision_id as bomRevisionId, bom_revision_no as bomRevisionNo,
  work_date as workDate, lot_number as lotNumber, target_count as targetCount, responsible_name as responsibleName,
  completed_date as completedDate, completed_by_name as completedByName, closed_at as closedAt,
  status, notes, created_by_user_id as createdByUserId, created_by_name as createdByName,
  created_at as createdAt FROM production_orders`;

function canExecuteOrders(roleTitle: string) {
  return /سرپرست تولید|کمک.?سرپرست تولید/.test(roleTitle);
}

function sameProduct(planName: string, product: { name: string; code: string }) {
  if (planName.trim() === product.name.trim()) return true;
  const normalized = planName.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).toUpperCase();
  const size = ["5", "10", "12"].find((value) => new RegExp(`(^|\\D)${value}(\\D|$)`).test(normalized));
  const prefix = /اپتیک|OPTICAL/.test(normalized) ? "BPO" : /دوقلو|DUAL|\dD\b/.test(normalized) ? "BPD" : /سینگل|SINGLE|\dS\b/.test(normalized) ? "BPS" : "";
  return Boolean(size && prefix && product.code === `${prefix}-${size}`);
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS production_orders (
      id TEXT PRIMARY KEY NOT NULL, order_code TEXT NOT NULL UNIQUE, plan_id TEXT NOT NULL,
      plan_code TEXT NOT NULL, product_name TEXT NOT NULL, bom_revision_id TEXT NOT NULL,
      bom_revision_no INTEGER NOT NULL, work_date TEXT NOT NULL, lot_number TEXT NOT NULL DEFAULT '', target_count INTEGER NOT NULL,
      responsible_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'released', notes TEXT NOT NULL DEFAULT '',
      completed_date TEXT NOT NULL DEFAULT '', completed_by_name TEXT NOT NULL DEFAULT '', closed_at TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_production_orders_plan_date ON production_orders(plan_id, work_date, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
  ]);
  const columns = await d1.prepare("PRAGMA table_info(production_orders)").all<{ name: string }>();
  const existing = new Set(columns.results.map((column) => column.name));
  if (!existing.has("completed_date")) await d1.prepare("ALTER TABLE production_orders ADD COLUMN completed_date TEXT NOT NULL DEFAULT ''").run();
  if (!existing.has("completed_by_name")) await d1.prepare("ALTER TABLE production_orders ADD COLUMN completed_by_name TEXT NOT NULL DEFAULT ''").run();
  if (!existing.has("closed_at")) await d1.prepare("ALTER TABLE production_orders ADD COLUMN closed_at TEXT NOT NULL DEFAULT ''").run();
  if (!existing.has("lot_number")) await d1.prepare("ALTER TABLE production_orders ADD COLUMN lot_number TEXT NOT NULL DEFAULT ''").run();
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!isProductionPlanner(user) && !canExecuteOrders(user.roleTitle)) return Response.json({ error: "مشاهده دستورهای تولید برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = getRuntimeD1();
    const focusId = (new URL(request.url).searchParams.get("focus") || "").slice(0,120);
    if(new URL(request.url).searchParams.get('alerts')==='1')return Response.json(await readOrderAlerts(d1,{planner:isProductionPlanner(user),userId:user.id,displayName:user.displayName,focusId}),{headers:{'Cache-Control':'private, no-store'}});
    const orders = isProductionPlanner(user)
      ? await d1.prepare(`${fields} ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, work_date DESC, created_at DESC LIMIT 300`).bind(focusId).all()
      : await d1.prepare(`${fields} WHERE (responsible_name = ? OR (?='usr-azizi' AND responsible_name=(SELECT display_name FROM factory_users WHERE id='usr-yazdan' AND is_active=1))) AND status = 'released' ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, work_date DESC, created_at DESC LIMIT 300`).bind(user.displayName,user.id,focusId).all();
    const executors = isProductionPlanner(user)
      ? await d1.prepare(`SELECT id, display_name as displayName, role_title as roleTitle, is_active as isActive
          FROM factory_users
          WHERE is_active = 1 AND (role_title LIKE '%سرپرست تولید%' OR role_title LIKE '%کمک%سرپرست تولید%')
          ORDER BY display_name`).all()
      : { results: [] };
    const codes=orders.results.map(row=>String((row as Record<string,unknown>).orderCode));
    const actuals=codes.length?await d1.prepare("SELECT work_order_code as orderCode,work_date as workDate FROM workflow_records WHERE form_type='production' AND result<>'cancelled' AND work_order_code IN (SELECT value FROM json_each(?))").bind(JSON.stringify(codes)).all<{orderCode:string;workDate:string}>():{results:[]};
    const canApproveBomChange=user.id===BOM_OWNER_ID&&await hasRolePermission(user,'work-orders','edit');
    const eligible=canApproveBomChange&&codes.length?await d1.prepare(`SELECT o.id FROM production_orders o WHERE o.order_code IN (SELECT value FROM json_each(?)) AND ${orderUnstartedSql()}`).bind(JSON.stringify(codes)).all<{id:string}>():{results:[]};
    const eligibleIds=new Set(eligible.results.map(row=>row.id));
    const decorated=orders.results.map(raw=>{const row=raw as Record<string,unknown>;const dates=actuals.results.filter(actual=>actual.orderCode===row.orderCode).map(actual=>productionDateKey(actual.workDate)).filter(Boolean).sort();return {...row,canChangeBom:canApproveBomChange&&eligibleIds.has(String(row.id)),actualStartDate:dates[0]||'',actualLastDate:dates.at(-1)||''};});
    return Response.json({ orders: decorated, executors: executors.results });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت دستورهای تولید انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const d1 = await ensureSchema();
    const action = String(payload.action ?? "create");
    if(action==='change-bom'){
      if(user.id!==BOM_OWNER_ID)return Response.json({error:'تغییر BOM دستور ابلاغ‌شده فقط با تأیید شخص مدیر مجاز است.'},{status:403});
      await requireRolePermission(user,'work-orders','edit');
      const id=String(payload.id??'').trim(),revisionId=String(payload.bomRevisionId??'').trim(),expected=String(payload.expectedBomRevisionId??'').trim(),changeReason=String(payload.changeReason??'').trim();
      if(!id||!revisionId||!expected||!changeReason)return Response.json({error:'دستور، نسخه قبلی و جدید BOM و علت تغییر الزامی است.'},{status:400});
      const before=await d1.prepare(`${fields} WHERE id=?`).bind(id).first<Record<string,unknown>>();
      if(!before)return Response.json({error:'دستور تولید پیدا نشد.'},{status:404});
      if(before.bomRevisionId!==expected||expected===revisionId)return Response.json({error:'نسخه قبلی تغییر کرده یا نسخه جدید همان نسخه قبلی است؛ فهرست را تازه کنید.'},{status:409});
      const eligible=await d1.prepare(`SELECT 1 FROM production_orders o WHERE o.id=? AND ${orderUnstartedSql()}`).bind(id).first();
      if(!eligible)return Response.json({error:'دستور سابقه تولید، ماژول، تأمین، رزرو یا گردش موجودی دارد؛ BOM تاریخی آن قابل تعویض نیست.'},{status:409});
      const revision=await d1.prepare(`SELECT r.id,r.revision_no AS revisionNo FROM bom_revisions r JOIN products p ON p.id=r.product_id
        WHERE r.id=? AND r.status='active' AND p.is_active=1
        AND r.product_id=(SELECT product_id FROM bom_revisions WHERE id=?)
        AND (SELECT COUNT(*) FROM bom_revisions a WHERE a.product_id=r.product_id AND a.status='active')=1`).bind(revisionId,expected).first<{id:string;revisionNo:number}>();
      if(!revision)return Response.json({error:'نسخه جدید باید فعال، یکتا و متعلق به همان محصول باشد.'},{status:409});
      const after={...before,bomRevisionId:revision.id,bomRevisionNo:revision.revisionNo,changeReason};
      const supply=await supplyInstalled(d1)?await reserveOrderStatements(d1,after,user,{revisionDelta:1}):null;
      await d1.batch([
        d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM production_orders o WHERE o.id=? AND o.bom_revision_id=? AND ${orderUnstartedSql()})
          AND EXISTS(SELECT 1 FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE r.id=? AND r.revision_no=? AND r.status='active' AND p.is_active=1
            AND r.product_id=(SELECT product_id FROM bom_revisions WHERE id=?)
            AND (SELECT COUNT(*) FROM bom_revisions a WHERE a.product_id=r.product_id AND a.status='active')=1)
          THEN 1 ELSE json('BOM_ORDER_CONFLICT') END`).bind(id,expected,revision.id,revision.revisionNo,expected),
        d1.prepare('UPDATE production_orders SET bom_revision_id=?,bom_revision_no=? WHERE id=? AND bom_revision_id=?').bind(revision.id,revision.revisionNo,id,expected),
        ...(supply?.statements||[]),
        d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
          VALUES (?,'production','change-bom','production_order',?,'استثنای تغییر BOM دستور شروع‌نشده با تأیید مدیر',?,?,?,?)`)
          .bind(`AUD-${crypto.randomUUID()}`,id,JSON.stringify(before),JSON.stringify(after),user.id,user.displayName),
      ]);
      return Response.json({ok:true,order:after});
    }
    if (action === "close") {
      await requireRolePermission(user, "work-orders", "record");
      if (!isProductionPlanner(user) && !canExecuteOrders(user.roleTitle)) return Response.json({ error: "بستن دستور تولید برای نقش شما مجاز نیست." }, { status: 403 });
      const id = String(payload.id ?? "").trim();
      const completedDate = String(payload.completedDate ?? "").trim();
      if (!id || !completedDate) return Response.json({ error: "تاریخ انجام واقعی الزامی است." }, { status: 400 });
      const initialDateError=orderCompletionDateError(completedDate,[]);if(initialDateError)return Response.json({error:initialDateError},{status:400});
      const order = await d1.prepare("SELECT responsible_name as responsibleName,work_date as workDate FROM production_orders WHERE id = ? AND status = 'released'").bind(id).first<{ responsibleName: string;workDate:string }>();
      if (!order) return Response.json({ error: "ابلاغ باز پیدا نشد." }, { status: 404 });
      if (!isProductionPlanner(user) && order.responsibleName !== user.displayName) return Response.json({ error: "فقط مجری همان ابلاغ می‌تواند انجام آن را ثبت کند." }, { status: 403 });
      const production=await d1.prepare("SELECT work_date as workDate FROM workflow_records WHERE form_type='production' AND result<>'cancelled' AND work_order_code=(SELECT order_code FROM production_orders WHERE id=?)").bind(id).all<{workDate:string}>();
      if(!production.results.length)return Response.json({error:"برای این دستور، آمار تولید روزانهٔ متصل ثبت نشده است؛ بسته‌شدن دستور به معنی تولید هدف نیست."},{status:409});
      const dateError=orderCompletionDateError(completedDate,production.results.map(row=>row.workDate));if(dateError)return Response.json({error:dateError},{status:400});
      const outstanding=await d1.prepare("SELECT request_no AS requestNo FROM cleanroom_material_requests WHERE production_order_id=? AND status IN ('requested','partially_delivered') LIMIT 8").bind(id).all<{requestNo:string}>();
      if(outstanding.results.length)return Response.json({error:"درخواست تأمین مرتبط هنوز باز است؛ ابتدا تحویل یا لغو آن را ثبت کنید.",requests:outstanding.results},{status:409});
      await d1.batch([
        d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM production_orders WHERE id=? AND status='released' AND work_date=?)
          AND (SELECT COUNT(*) FROM workflow_records WHERE form_type='production' AND result<>'cancelled' AND work_order_code=(SELECT order_code FROM production_orders WHERE id=?))=?
          AND NOT EXISTS(SELECT 1 FROM workflow_records WHERE form_type='production' AND result<>'cancelled' AND work_order_code=(SELECT order_code FROM production_orders WHERE id=?) AND work_date NOT IN (SELECT value FROM json_each(?)))
          AND NOT EXISTS(SELECT 1 FROM cleanroom_material_requests WHERE production_order_id=? AND status IN ('requested','partially_delivered'))
          THEN 1 ELSE json('ORDER_CLOSE_CONFLICT') END`).bind(id,order.workDate,id,production.results.length,id,JSON.stringify(production.results.map(row=>row.workDate)),id),
        ...await releaseOrderStatements(d1,id,user,'آزادسازی باقی‌مانده رزرو پس از بستن دستور'),
        d1.prepare("UPDATE production_orders SET status = 'closed', completed_date = ?, completed_by_name = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'released'")
          .bind(completedDate, user.displayName, id),
        d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
          VALUES (?,'production','close_order','production_order',?,?,?,?,?,?)`)
          .bind(`AUD-${crypto.randomUUID()}`,id,'بستن دستور پس از ثبت تولید و تعیین تکلیف تأمین',JSON.stringify({status:'released',workDate:order.workDate}),JSON.stringify({status:'closed',completedDate}),user.id,user.displayName),
      ]);
      return Response.json({ ok: true });
    }
    await requireRolePermission(user, "work-orders", "record");
    if (!canReadMonthlyPlan(user) || !isProductionPlanner(user)) return Response.json({ error: "خردکردن برنامه و صدور دستور فقط برای مسئول برنامه‌ریزی PPC فعال است." }, { status: 403 });
    const planId = String(payload.planId ?? "").trim();
    const bomRevisionId = String(payload.bomRevisionId ?? "").trim();
    const workDate = String(payload.workDate ?? "").trim();
    const responsibleName = String(payload.responsibleName ?? "").trim();
    const lotNumber = String(payload.lotNumber ?? "").trim();
    const targetCount = Math.max(0, Math.trunc(Number(payload.targetCount) || 0));
    if (!planId || !bomRevisionId || !workDate || !responsibleName || targetCount <= 0) return Response.json({ error: "برنامه، BOM، تاریخ، مسئول و تعداد دستور الزامی است." }, { status: 400 });
    const responsible = await d1.prepare(`SELECT id, display_name as displayName FROM factory_users
      WHERE display_name = ? AND is_active = 1 AND (role_title LIKE '%سرپرست تولید%' OR role_title LIKE '%کمک%سرپرست تولید%') LIMIT 1`)
      .bind(responsibleName).first<{ id: string; displayName: string }>();
    if (!responsible) return Response.json({ error: "مجری باید از سرپرست یا کمک‌سرپرست فعال تولید انتخاب شود." }, { status: 400 });
    const plan = await d1.prepare("SELECT id, plan_code as planCode, product_name as productName, lot_number as lotNumber, target_count as targetCount FROM production_plans WHERE id = ? AND status = 'active'").bind(planId).first<{ id: string; planCode: string; productName: string; lotNumber: string; targetCount: number }>();
    if (!plan) return Response.json({ error: "برنامه فعال پیدا نشد." }, { status: 400 });
    const revision = await d1.prepare(`SELECT r.id, r.revision_no as revisionNo, p.name as productName, p.code as productCode FROM bom_revisions r
      JOIN products p ON p.id = r.product_id WHERE r.id = ? AND r.status IN ('active','available') AND p.is_active=1 LIMIT 1`).bind(bomRevisionId).first<{ id: string; revisionNo: number; productName: string; productCode: string }>();
    if (!revision || !sameProduct(plan.productName, { name: revision.productName, code: revision.productCode })) return Response.json({ error: "BOM انتخاب‌شده با محصول برنامه مطابقت ندارد." }, { status: 400 });
    const completed = await d1.prepare("SELECT COALESCE(SUM(target_count), 0) as total FROM production_orders WHERE plan_id = ? AND status <> 'cancelled'").bind(planId).first<{ total: number }>();
    if (Number(completed?.total || 0) + targetCount > Number(plan.targetCount)) return Response.json({ error: "جمع دستورهای روزانه از تعداد برنامه ماهانه بیشتر می‌شود." }, { status: 400 });
    const id = `PO-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const orderCode = `DT-${workDate.replaceAll("/", "")}-${String(Date.now()).slice(-5)}`;
    const effectiveLotNumber = lotNumber || plan.lotNumber || orderCode;
    const insert = d1.prepare(`INSERT INTO production_orders (id, order_code, plan_id, plan_code, product_name,
      bom_revision_id, bom_revision_no, work_date, lot_number, target_count, responsible_name, status, notes,
      created_by_user_id, created_by_name) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'released', ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM production_plans p WHERE p.id = ? AND p.status = 'active' AND p.target_count >= ? +
        (SELECT COALESCE(SUM(o.target_count), 0) FROM production_orders o WHERE o.plan_id = p.id AND o.status <> 'cancelled'))
      AND EXISTS(SELECT 1 FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE r.id=? AND r.status IN ('active','available') AND p.is_active=1)`)
      .bind(id, orderCode, plan.id, plan.planCode, plan.productName, revision.id, revision.revisionNo, workDate,
        effectiveLotNumber, targetCount, responsibleName, String(payload.notes ?? "").trim(), user.id, user.displayName, plan.id, targetCount,revision.id);
    const supply=await supplyInstalled(d1)?await reserveOrderStatements(d1,{id,orderCode,planId:plan.id,productName:plan.productName,bomRevisionId:revision.id,bomRevisionNo:revision.revisionNo,targetCount,workDate,status:'released'},user):null;
    await d1.batch([insert,d1.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('PRODUCTION_RESERVATION_CONFLICT') END"),...(supply?.statements||[]),d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
      VALUES (?, ?, ?, ?, ?, 'work-orders')`).bind(`NOTIF-${crypto.randomUUID()}`, `production-order:${id}:${responsible.id}`,
      responsible.id, "دستور تولید جدید از PPC", `${orderCode} · ${plan.productName} · ${targetCount.toLocaleString("fa-IR")} عدد · BOM ${revision.revisionNo}`)]);
    const order = await d1.prepare(`${fields} WHERE id = ?`).bind(id).first();
    return Response.json({ order,supply:supply?.projection }, { status: 201 });
  } catch (error) {
    if(error instanceof Error && /ORDER_CLOSE_CONFLICT|BOM_ORDER_CONFLICT|PRODUCTION_RESERVATION|malformed JSON/.test(error.message))return Response.json({error:'دستور، رزرو یا درخواست تأمین هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
    if(error instanceof Error && /^(?:ROLE_)?PERMISSION_DENIED$/.test(error.message))return Response.json({error:'مجوز ثبت دستور تولید ندارید.'},{status:403});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت دستور تولید انجام نشد." }, { status });
  }
}
