import { getD1 } from "../../../db";
import { env } from "cloudflare:workers";
import { canViewModuleRecords, isProductionManager, requireRolePermission, requireSessionUser, roleAllowsModuleRecord } from "../../../db/auth";

const createTableSql = `CREATE TABLE IF NOT EXISTS module_records (
  id TEXT PRIMARY KEY NOT NULL,
  work_date TEXT NOT NULL,
  operator_user_id TEXT NOT NULL DEFAULT '',
  operator_name TEXT NOT NULL,
  shift TEXT NOT NULL DEFAULT '1',
  module_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  work_order TEXT NOT NULL,
  total_count INTEGER NOT NULL,
  healthy_count INTEGER NOT NULL,
  repaired_count INTEGER NOT NULL DEFAULT 0,
  repair_pending_count INTEGER NOT NULL DEFAULT 0,
  washing_count INTEGER NOT NULL DEFAULT 0,
  returned_count INTEGER NOT NULL DEFAULT 0,
  scrap_count INTEGER NOT NULL DEFAULT 0,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  actual_minutes INTEGER NOT NULL,
  downtime_minutes INTEGER NOT NULL DEFAULT 0,
  downtime_reason TEXT NOT NULL DEFAULT '',
  scrap_details TEXT NOT NULL DEFAULT '[]',
  performance_min_per_hour REAL NOT NULL DEFAULT 0,
  performance_max_per_hour REAL NOT NULL DEFAULT 0,
  performance_state TEXT NOT NULL DEFAULT 'not_applicable',
  supervisor_review_name TEXT NOT NULL DEFAULT '',
  supervisor_review_at TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;

const createDateIndexSql = `CREATE INDEX IF NOT EXISTS idx_module_records_work_date
ON module_records(work_date, created_at DESC)`;

function effectiveWorkMinutes(startTime: string, endTime: string, downtimeMinutes: number) {
  const toMinutes = (value: string) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]); const minutes = Number(match[2]);
    return hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60 ? hours * 60 + minutes : null;
  };
  const start = toMinutes(startTime); const end = toMinutes(endTime);
  if (start === null || end === null || start === end) return 0;
  const elapsed = end > start ? end - start : end + 1440 - start;
  return Math.max(0, elapsed - Math.max(0, downtimeMinutes));
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(createTableSql),
    d1.prepare(createDateIndexSql),
  ]);
  const columns = await d1.prepare("PRAGMA table_info(module_records)").all<{ name: string }>();
  if (!columns.results.some((column) => column.name === "operator_user_id")) {
    await d1.prepare("ALTER TABLE module_records ADD COLUMN operator_user_id TEXT NOT NULL DEFAULT ''").run();
  }
  const additions = [
    ["performance_min_per_hour", "ALTER TABLE module_records ADD COLUMN performance_min_per_hour REAL NOT NULL DEFAULT 0"],
    ["performance_max_per_hour", "ALTER TABLE module_records ADD COLUMN performance_max_per_hour REAL NOT NULL DEFAULT 0"],
    ["performance_state", "ALTER TABLE module_records ADD COLUMN performance_state TEXT NOT NULL DEFAULT 'not_applicable'"],
    ["supervisor_review_name", "ALTER TABLE module_records ADD COLUMN supervisor_review_name TEXT NOT NULL DEFAULT ''"],
    ["supervisor_review_at", "ALTER TABLE module_records ADD COLUMN supervisor_review_at TEXT NOT NULL DEFAULT ''"],
    ["repair_pending_count", "ALTER TABLE module_records ADD COLUMN repair_pending_count INTEGER NOT NULL DEFAULT 0"],
    ["washing_count", "ALTER TABLE module_records ADD COLUMN washing_count INTEGER NOT NULL DEFAULT 0"],
    ["returned_count", "ALTER TABLE module_records ADD COLUMN returned_count INTEGER NOT NULL DEFAULT 0"],
  ] as const;
  const existingColumns = new Set(columns.results.map((column) => column.name));
  const missingAdditions = additions.filter(([name]) => !existingColumns.has(name));
  if (missingAdditions.length) await d1.batch(missingAdditions.map(([, statement]) => d1.prepare(statement)));
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canViewModuleRecords(user)) return Response.json({ error: "مشاهده آمار ماژول برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = await ensureSchema();
    const records = await d1.prepare(`SELECT
      id, work_date as workDate, operator_user_id as operatorUserId, operator_name as operatorName, shift,
      module_name as moduleName, product_name as productName, work_order as workOrder,
      total_count as totalCount, healthy_count as healthyCount,
      repaired_count as repairedCount, repair_pending_count as repairPendingCount,
      washing_count as washingCount, returned_count as returnedCount,
      start_time as startTime, end_time as endTime, actual_minutes as actualMinutes,
      downtime_minutes as downtimeMinutes, downtime_reason as downtimeReason,
      scrap_details as previousModuleReturnDetails,
      performance_min_per_hour as performanceMinPerHour, performance_max_per_hour as performanceMaxPerHour,
      performance_state as performanceState, supervisor_review_name as supervisorReviewName,
      supervisor_review_at as supervisorReviewAt, notes, created_at as createdAt
      FROM module_records ORDER BY created_at DESC LIMIT 100`).all();

    return Response.json({ records: records.results });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json(
      { error: error instanceof Error ? error.message : "خطا در دریافت ثبت‌ها" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = (await request.json()) as Record<string, unknown>;
    if (payload.action === "reset-test-data") {
      if (!isProductionManager(user)) return Response.json({ error: "فقط مدیر تولید امکان پاک‌سازی دارد." }, { status: 403 });
      return resetModuleRecords(String(payload.resetKey ?? ""));
    }
    if (payload.action === "review-performance") {
      await requireRolePermission(user, "performance", "approve");
      const canReview = isProductionManager(user) || user.roleTitle.includes("سرپرست تولید");
      if (!canReview) return Response.json({ error: "تأیید عملکرد فقط برای سرپرست یا مدیر تولید مجاز است." }, { status: 403 });
      const recordId = String(payload.recordId ?? "").trim();
      const state = String(payload.performanceState ?? "").trim();
      if (!recordId || !["approved", "returned"].includes(state)) {
        return Response.json({ error: "وضعیت تأیید معتبر نیست." }, { status: 400 });
      }
      const d1 = await ensureSchema();
      await d1.prepare(`UPDATE module_records
        SET performance_state = ?, supervisor_review_name = ?, supervisor_review_at = CURRENT_TIMESTAMP
        WHERE id = ?`).bind(state, user.displayName, recordId).run();
      return Response.json({ ok: true });
    }
    await requireRolePermission(user, "module", "record");

    const number = (key: string) => Math.max(0, Math.trunc(Number(payload[key]) || 0));
    const text = (key: string) => String(payload[key] ?? "").trim();
    const totalCount = number("totalCount");
    const healthyCount = number("healthyCount");
    const repairedCount = number("repairedCount");
    const repairPendingCount = number("repairPendingCount");
    const washingCount = number("washingCount");
    const returnedCount = number("returnedCount");
    const previousModuleReturnDetails = Array.isArray(payload.previousModuleReturnDetails)
      ? payload.previousModuleReturnDetails
      : [];
    const previousModuleReturnDetailTotal = previousModuleReturnDetails.reduce(
      (sum, row) =>
        sum +
        Math.max(
          0,
          Math.trunc(
            Number(
              row && typeof row === "object" && "count" in row
                ? (row as { count?: unknown }).count
                : 0,
            ) || 0,
          ),
        ),
      0,
    );
    const startTime = text("startTime");
    const endTime = text("endTime");
    const downtimeMinutes = number("downtimeMinutes");
    const actualMinutes = effectiveWorkMinutes(startTime, endTime, downtimeMinutes);

    if (!text("productName") || !text("moduleName") || !text("operatorName") || totalCount <= 0) {
      return Response.json({ error: "محصول، نام ماژول، اپراتور و تعداد کل الزامی است." }, { status: 400 });
    }
    if (healthyCount + repairPendingCount !== totalCount) {
      return Response.json({ error: "تعداد کل باید برابر مجموع تعداد سالم و تعداد تعمیری باشد." }, { status: 400 });
    }
    if (repairedCount > healthyCount) {
      return Response.json({ error: "تعداد تعمیری اصلاح‌شده زیرمجموعه تعداد سالم است و نمی‌تواند از سالم بیشتر باشد." }, { status: 400 });
    }
    if (returnedCount !== previousModuleReturnDetailTotal) {
      return Response.json({ error: "جمع جزئیات مرجوعی ماژول قبل باید با تعداد مرجوعی برابر باشد." }, { status: 400 });
    }
    if (!startTime || !endTime || actualMinutes <= 0) {
      return Response.json({ error: "ساعت شروع، پایان و مدت توقف باید کارکرد مفید بیشتر از صفر ایجاد کنند." }, { status: 400 });
    }

    if (!roleAllowsModuleRecord(user)) return Response.json({ error: "ثبت آمار ماژول فقط برای مسئولان تولید و بسته‌بندی فعال است؛ مدیر تولید فقط گزارش‌ها را مشاهده می‌کند." }, { status: 403 });
    const id = `MOD-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const d1 = await ensureSchema();
    await d1.prepare(`INSERT INTO module_records (
      id, work_date, operator_user_id, operator_name, shift, module_name, product_name, work_order,
      total_count, healthy_count, repaired_count, repair_pending_count, washing_count, returned_count, scrap_count, start_time, end_time,
      actual_minutes, downtime_minutes, downtime_reason, scrap_details,
      performance_min_per_hour, performance_max_per_hour, performance_state, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id,
      text("workDate") || new Date().toISOString().slice(0, 10),
      user.id,
      text("operatorName") || user.displayName,
      text("shift") || "1",
      text("moduleName"),
      text("productName") || "تروکار 10D",
      text("workOrder") || "WO-1405-04-10D-03",
      totalCount,
      healthyCount,
      repairedCount,
      repairPendingCount,
      washingCount,
      returnedCount,
      0,
      startTime,
      endTime,
      actualMinutes,
      downtimeMinutes,
      text("downtimeReason"),
      JSON.stringify(previousModuleReturnDetails),
      number("performanceMinPerHour"),
      number("performanceMaxPerHour"),
      number("performanceMaxPerHour") > 0 ? "pending_supervisor" : "not_applicable",
      text("notes"),
    ).run();

    const record = await d1.prepare("SELECT * FROM module_records WHERE id = ?").bind(id).first();
    return Response.json({ record }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json(
      { error: error instanceof Error ? error.message : "خطا در ثبت فرم" },
      { status: 500 },
    );
  }
}

async function resetModuleRecords(suppliedKey: string | null) {
  try {
    const resetKey = (env as unknown as { BPA_RESET_KEY?: string }).BPA_RESET_KEY;

    if (!resetKey || suppliedKey !== resetKey) {
      return Response.json({ error: "دسترسی به پاک‌سازی داده‌ها مجاز نیست." }, { status: 403 });
    }

    const d1 = await ensureSchema();
    const before = await d1.prepare("SELECT COUNT(*) AS count FROM module_records").first<{ count: number }>();
    await d1.prepare("DELETE FROM module_records").run();

    return Response.json({ deletedCount: Number(before?.count ?? 0) });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "خطا در پاک‌سازی داده‌های آزمایشی" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  return resetModuleRecords(request.headers.get("x-bpa-reset-key"));
}
