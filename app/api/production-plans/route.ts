import { getD1 } from "../../../db";
import { isProductionManager, requireSessionUser } from "../../../db/auth";

const createTableSql = `CREATE TABLE IF NOT EXISTS production_plans (
  id TEXT PRIMARY KEY NOT NULL,
  plan_code TEXT NOT NULL UNIQUE,
  plan_month TEXT NOT NULL,
  product_name TEXT NOT NULL,
  target_count INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  lot_number TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;

const createDateIndexSql = `CREATE INDEX IF NOT EXISTS idx_production_plans_created_at
ON production_plans(created_at DESC)`;

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(createTableSql),
    d1.prepare(createDateIndexSql),
  ]);
  return d1;
}

const selectFields = `SELECT id, plan_code as planCode, plan_month as planMonth,
  product_name as productName, target_count as targetCount, start_date as startDate,
  due_date as dueDate, lot_number as lotNumber, priority, status, notes,
  created_by_user_id as createdByUserId, created_by_name as createdByName,
  created_at as createdAt FROM production_plans`;

export async function GET(request: Request) {
  try {
    await requireSessionUser(request);
    const d1 = await ensureSchema();
    const plans = await d1.prepare(`${selectFields} ORDER BY created_at DESC`).all();
    return Response.json({ plans: plans.results });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json(
      { error: error instanceof Error ? error.message : "خطا در دریافت برنامه‌های تولید" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!isProductionManager(user)) return Response.json({ error: "ثبت و ویرایش برنامه تولید فقط برای مدیر تولید فعال است." }, { status: 403 });
    const payload = (await request.json()) as Record<string, unknown>;
    const text = (key: string) => String(payload[key] ?? "").trim();
    const d1 = await ensureSchema();

    if (payload.action === "delete") {
      const id = text("id");
      if (!id) return Response.json({ error: "شناسه برنامه الزامی است." }, { status: 400 });
      await d1.prepare("DELETE FROM production_plans WHERE id = ?").bind(id).run();
      return Response.json({ deleted: true });
    }

    const targetCount = Math.max(0, Math.trunc(Number(payload.targetCount) || 0));
    if (!text("planMonth") || !text("productName") || targetCount <= 0 || !text("startDate") || !text("dueDate")) {
      return Response.json({ error: "ماه، محصول، تعداد هدف و تاریخ‌های برنامه الزامی است." }, { status: 400 });
    }
    if (text("dueDate") < text("startDate")) {
      return Response.json({ error: "تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد." }, { status: 400 });
    }

    if (payload.action === "update") {
      const id = text("id");
      if (!id) return Response.json({ error: "شناسه برنامه الزامی است." }, { status: 400 });
      await d1.prepare(`UPDATE production_plans SET
        plan_month = ?, product_name = ?, target_count = ?, start_date = ?, due_date = ?,
        lot_number = ?, priority = ?, notes = ? WHERE id = ?`).bind(
        text("planMonth"),
        text("productName"),
        targetCount,
        text("startDate"),
        text("dueDate"),
        text("lotNumber"),
        text("priority") || "normal",
        text("notes"),
        id,
      ).run();
      const plan = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
      if (!plan) return Response.json({ error: "برنامه موردنظر پیدا نشد." }, { status: 404 });
      return Response.json({ plan });
    }

    const id = `PLAN-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const planCode = `PP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    await d1.prepare(`INSERT INTO production_plans (
      id, plan_code, plan_month, product_name, target_count, start_date, due_date,
      lot_number, priority, status, notes, created_by_user_id, created_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`).bind(
      id,
      planCode,
      text("planMonth"),
      text("productName"),
      targetCount,
      text("startDate"),
      text("dueDate"),
      text("lotNumber"),
      text("priority") || "normal",
      text("notes"),
      user.id,
      user.displayName,
    ).run();

    const plan = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
    return Response.json({ plan }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json(
      { error: error instanceof Error ? error.message : "خطا در ثبت برنامه تولید" },
      { status: 500 },
    );
  }
}
