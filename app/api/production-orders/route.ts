import { getD1 } from "../../../db";
import { isProductionPlanner, requireRolePermission, requireSessionUser } from "../../../db/auth";

const fields = `SELECT id, order_code as orderCode, plan_id as planId, plan_code as planCode,
  product_name as productName, bom_revision_id as bomRevisionId, bom_revision_no as bomRevisionNo,
  work_date as workDate, target_count as targetCount, responsible_name as responsibleName,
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
      bom_revision_no INTEGER NOT NULL, work_date TEXT NOT NULL, target_count INTEGER NOT NULL,
      responsible_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'released', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_production_orders_plan_date ON production_orders(plan_id, work_date, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
  ]);
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!isProductionPlanner(user) && !canExecuteOrders(user.roleTitle)) return Response.json({ error: "مشاهده دستورهای تولید برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = await ensureSchema();
    const orders = await d1.prepare(`${fields} ORDER BY work_date DESC, created_at DESC LIMIT 300`).all();
    return Response.json({ orders: orders.results });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت دستورهای تولید انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "work-orders", "record");
    const payload = await request.json() as Record<string, unknown>;
    const d1 = await ensureSchema();
    const action = String(payload.action ?? "create");
    if (action === "close") {
      if (!isProductionPlanner(user) && !canExecuteOrders(user.roleTitle)) return Response.json({ error: "بستن دستور تولید برای نقش شما مجاز نیست." }, { status: 403 });
      const id = String(payload.id ?? "").trim();
      await d1.prepare("UPDATE production_orders SET status = 'closed' WHERE id = ? AND status = 'released'").bind(id).run();
      return Response.json({ ok: true });
    }
    if (!isProductionPlanner(user)) return Response.json({ error: "خردکردن برنامه و صدور دستور فقط برای مسئول برنامه‌ریزی PPC فعال است." }, { status: 403 });
    const planId = String(payload.planId ?? "").trim();
    const bomRevisionId = String(payload.bomRevisionId ?? "").trim();
    const workDate = String(payload.workDate ?? "").trim();
    const responsibleName = String(payload.responsibleName ?? "").trim();
    const targetCount = Math.max(0, Math.trunc(Number(payload.targetCount) || 0));
    if (!planId || !bomRevisionId || !workDate || !responsibleName || targetCount <= 0) return Response.json({ error: "برنامه، BOM، تاریخ، مسئول و تعداد دستور الزامی است." }, { status: 400 });
    const responsible = await d1.prepare(`SELECT id, display_name as displayName FROM factory_users
      WHERE display_name = ? AND is_active = 1 AND (role_title LIKE '%سرپرست تولید%' OR role_title LIKE '%کمک%سرپرست تولید%') LIMIT 1`)
      .bind(responsibleName).first<{ id: string; displayName: string }>();
    if (!responsible) return Response.json({ error: "مجری باید از سرپرست یا کمک‌سرپرست فعال تولید انتخاب شود." }, { status: 400 });
    const plan = await d1.prepare("SELECT id, plan_code as planCode, product_name as productName, target_count as targetCount FROM production_plans WHERE id = ? AND status = 'active'").bind(planId).first<{ id: string; planCode: string; productName: string; targetCount: number }>();
    if (!plan) return Response.json({ error: "برنامه فعال پیدا نشد." }, { status: 400 });
    const revision = await d1.prepare(`SELECT r.id, r.revision_no as revisionNo, p.name as productName, p.code as productCode FROM bom_revisions r
      JOIN products p ON p.id = r.product_id WHERE r.id = ? LIMIT 1`).bind(bomRevisionId).first<{ id: string; revisionNo: number; productName: string; productCode: string }>();
    if (!revision || !sameProduct(plan.productName, { name: revision.productName, code: revision.productCode })) return Response.json({ error: "BOM انتخاب‌شده با محصول برنامه مطابقت ندارد." }, { status: 400 });
    const completed = await d1.prepare("SELECT COALESCE(SUM(target_count), 0) as total FROM production_orders WHERE plan_id = ? AND status <> 'cancelled'").bind(planId).first<{ total: number }>();
    if (Number(completed?.total || 0) + targetCount > Number(plan.targetCount)) return Response.json({ error: "جمع دستورهای روزانه از تعداد برنامه ماهانه بیشتر می‌شود." }, { status: 400 });
    const id = `PO-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const orderCode = `DT-${workDate.replaceAll("/", "")}-${String(Date.now()).slice(-5)}`;
    await d1.prepare(`INSERT INTO production_orders (id, order_code, plan_id, plan_code, product_name,
      bom_revision_id, bom_revision_no, work_date, target_count, responsible_name, status, notes,
      created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'released', ?, ?, ?)`)
      .bind(id, orderCode, plan.id, plan.planCode, plan.productName, revision.id, revision.revisionNo, workDate,
        targetCount, responsibleName, String(payload.notes ?? "").trim(), user.id, user.displayName).run();
    await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
      VALUES (?, ?, ?, ?, ?, 'work-orders')`).bind(`NOTIF-${crypto.randomUUID()}`, `production-order:${id}:${responsible.id}`,
      responsible.id, "دستور تولید جدید از PPC", `${orderCode} · ${plan.productName} · ${targetCount.toLocaleString("fa-IR")} عدد · BOM ${revision.revisionNo}`).run();
    const order = await d1.prepare(`${fields} WHERE id = ?`).bind(id).first();
    return Response.json({ order }, { status: 201 });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت دستور تولید انجام نشد." }, { status });
  }
}
