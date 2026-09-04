import { getD1 } from "../../../db";
import { env } from "cloudflare:workers";
import { isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { STAPLER_PRODUCT, STAPLER_STAGES, STAPLER_WIP_ITEMS, stageOutputCode } from "../../lib/stapler-pilot.mjs";

const createTableSql = `CREATE TABLE IF NOT EXISTS module_records (
  id TEXT PRIMARY KEY NOT NULL,
  work_date TEXT NOT NULL,
  operator_user_id TEXT NOT NULL DEFAULT '',
  operator_name TEXT NOT NULL,
  shift TEXT NOT NULL DEFAULT '1',
  module_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  activity_type TEXT NOT NULL DEFAULT 'production',
  activity_name TEXT NOT NULL DEFAULT '',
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

const normalizeFa = (value: string) => value.trim().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").toLowerCase();

async function staplerInventoryStatements(d1: D1Database, params: {
  recordId: string; moduleName: string; productName: string; totalCount: number; healthyCount: number;
  workDate: string; userId: string; userName: string;
}) {
  if (normalizeFa(params.productName) !== normalizeFa(STAPLER_PRODUCT.name)) return [] as D1PreparedStatement[];
  const stage = STAPLER_STAGES.find((candidate) => normalizeFa(params.moduleName).includes(normalizeFa(candidate.name)));
  if (!stage) throw new Error("ماژول انتخاب‌شده در Routing تأییدشدهٔ استپلر 60P تعریف نشده است.");
  if (stage.qualityOnly) return [] as D1PreparedStatement[];

  const [catalogResult, stockResult, assembly, finished] = await Promise.all([
    d1.prepare("SELECT id, code, name FROM inventory_catalog WHERE is_active = 1").all<{ id: string; code: string; name: string }>(),
    d1.prepare(`SELECT i.id, i.catalog_item_id as catalogItemId, i.item_name as itemName, i.unit,
      i.lot_number as lotNumber, i.current_qty as currentQty, i.warehouse_id as warehouseId, w.code as warehouseCode
      FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id
      WHERE i.current_qty > 0 AND w.code IN ('WH-CLEAN','WH-ASSEMBLY') ORDER BY i.created_at, i.id`)
      .all<{ id: string; catalogItemId: string; itemName: string; unit: string; lotNumber: string; currentQty: number; warehouseId: string; warehouseCode: string }>(),
    d1.prepare("SELECT id FROM warehouses WHERE code = 'WH-ASSEMBLY' AND is_active = 1").first<{ id: string }>(),
    d1.prepare("SELECT id FROM warehouses WHERE code = 'WH-FP' AND is_active = 1").first<{ id: string }>(),
  ]);
  if (!assembly) throw new Error("انبار مونتاژ فعال پیدا نشد.");
  const byCode = new Map(catalogResult.results.map((item) => [item.code, item]));
  const byName = new Map(catalogResult.results.map((item) => [normalizeFa(item.name), item]));
  const statements: D1PreparedStatement[] = [];
  const traceLots: string[] = [];

  for (const input of stage.inputs.filter((line) => line.kind !== "reusable")) {
    const wipCode = input.kind === "wip" ? STAPLER_WIP_ITEMS.find(([, name]) => normalizeFa(name) === normalizeFa(input.name))?.[0] : "";
    const catalog = wipCode ? byCode.get(wipCode) : [input.name, ...(input.aliases || [])].map(normalizeFa).map((name) => byName.get(name)).find(Boolean);
    if (!catalog) throw new Error(`نگاشت کالای «${input.name}» در کاتالوگ مرکزی کامل نیست.`);
    let remaining = Math.round(params.totalCount * input.quantity * 1000) / 1000;
    const candidates = stockResult.results.filter((stock) => stock.catalogItemId === catalog.id || (!stock.catalogItemId && [input.name, ...(input.aliases || [])].map(normalizeFa).includes(normalizeFa(stock.itemName))));
    for (const stock of candidates) {
      if (remaining <= 0) break;
      const used = Math.min(remaining, Number(stock.currentQty));
      if (used <= 0) continue;
      remaining = Math.round((remaining - used) * 1000) / 1000;
      traceLots.push(`${input.name}:${stock.lotNumber || "بدون Lot"}:${used}`);
      statements.push(
        d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ? AND current_qty >= ?").bind(used, params.workDate, stock.id, used),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date, reference_no, notes, created_by_user_id, created_by_name)
          VALUES (?, 'production_consume', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`MOV-${crypto.randomUUID().slice(0, 10)}`, stock.warehouseId, stock.id, stock.itemName, stock.unit, -used, stock.lotNumber, params.workDate, params.recordId, `مصرف خودکار ثبت ماژول ${stage.name}`, params.userId, params.userName),
      );
    }
    if (remaining > 0) throw new Error(`موجودی «${input.name}» برای ثبت ${params.totalCount} عدد کافی نیست.`);
  }

  const outputLot = `STP-${params.workDate.replace(/\D/g, "")}-${params.recordId.slice(-6)}`;
  if (stage.id === "packaging") {
    if (!finished) throw new Error("انبار محصول نهایی فعال پیدا نشد.");
    if (params.healthyCount > 0) statements.push(d1.prepare(`INSERT INTO quality_releases
      (id, release_no, source_type, source_record_id, target_warehouse_id, item_name, unit, quantity, lot_number, created_by_user_id, created_by_name)
      VALUES (?, ?, 'module_stapler_packaging', ?, ?, ?, 'عدد', ?, ?, ?, ?)`)
      .bind(`QRL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, `QC-${Date.now().toString().slice(-8)}-${crypto.randomUUID().slice(0, 3).toUpperCase()}`, params.recordId, finished.id, STAPLER_PRODUCT.name, params.healthyCount, outputLot, params.userId, params.userName));
    return statements;
  }

  const outputCode = stageOutputCode(stage.output);
  const approved = STAPLER_WIP_ITEMS.find(([code]) => code === outputCode);
  if (!approved) throw new Error("کد میان‌ساخت خروجی در Routing تأیید نشده است.");
  let outputCatalog = byCode.get(outputCode);
  if (!outputCatalog) {
    outputCatalog = { id: `CAT-${outputCode}`, code: outputCode, name: approved[1] };
    statements.push(d1.prepare(`INSERT INTO inventory_catalog (id, code, name, category, base_unit, description, created_by_user_id, created_by_name)
      VALUES (?, ?, ?, 'میان‌ساخت استپلر 60P', 'عدد', 'خروجی خودکار ثبت آمار ماژول', ?, ?)`)
      .bind(outputCatalog.id, outputCatalog.code, outputCatalog.name, params.userId, params.userName));
  }
  if (params.healthyCount > 0) {
    const itemId = `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    statements.push(
      d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, catalog_item_id, item_name, item_category, unit, lot_number, current_qty, min_qty, reorder_qty, last_movement_at)
        VALUES (?, ?, ?, ?, 'WIP استپلر 60P', 'عدد', ?, ?, 0, 0, ?)`)
        .bind(itemId, assembly.id, outputCatalog.id, outputCatalog.name, outputLot, params.healthyCount, params.workDate),
      d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date, reference_no, notes, created_by_user_id, created_by_name)
        VALUES (?, 'production_output', ?, ?, ?, 'عدد', ?, ?, ?, ?, ?, ?, ?)`)
        .bind(`MOV-${crypto.randomUUID().slice(0, 10)}`, assembly.id, itemId, outputCatalog.name, params.healthyCount, outputLot, params.workDate, params.recordId, `خروجی خودکار ثبت ماژول ${stage.name}؛ ${traceLots.join(" | ")}`, params.userId, params.userName),
    );
  }
  return statements;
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
    ["activity_type", "ALTER TABLE module_records ADD COLUMN activity_type TEXT NOT NULL DEFAULT 'production'"],
    ["activity_name", "ALTER TABLE module_records ADD COLUMN activity_name TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const existingColumns = new Set(columns.results.map((column) => column.name));
  const missingAdditions = additions.filter(([name]) => !existingColumns.has(name));
  if (missingAdditions.length) await d1.batch(missingAdditions.map(([, statement]) => d1.prepare(statement)));
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "module", "view");
    const d1 = await ensureSchema();
    const records = await d1.prepare(`SELECT
      id, work_date as workDate, operator_user_id as operatorUserId, operator_name as operatorName, shift,
      module_name as moduleName, product_name as productName,
      activity_type as activityType, activity_name as activityName, work_order as workOrder,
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
    const activityType = text("activityType") || "production";
    const activityName = text("activityName");
    const isSupportActivity = activityType === "support";
    const allowedSupportActivities = new Set(["نظافت", "پلیسه‌گیری", "تزریق"]);
    if (!["production", "support"].includes(activityType)) return Response.json({ error: "نوع فعالیت معتبر نیست." }, { status: 400 });
    if (isSupportActivity && !allowedSupportActivities.has(activityName)) return Response.json({ error: "فعالیت جانبی را از فهرست رسمی انتخاب کنید." }, { status: 400 });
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

    if (!text("operatorName")) return Response.json({ error: "نام پرسنل الزامی است." }, { status: 400 });
    if (!isSupportActivity && (!text("productName") || !text("moduleName") || totalCount <= 0)) {
      return Response.json({ error: "محصول، نام ماژول و تعداد کل برای تولید الزامی است." }, { status: 400 });
    }
    if (!isSupportActivity && healthyCount + repairPendingCount !== totalCount) {
      return Response.json({ error: "تعداد کل باید برابر مجموع تعداد سالم و تعداد تعمیری باشد." }, { status: 400 });
    }
    if (!isSupportActivity && repairedCount > healthyCount) {
      return Response.json({ error: "تعداد تعمیری اصلاح‌شده زیرمجموعه تعداد سالم است و نمی‌تواند از سالم بیشتر باشد." }, { status: 400 });
    }
    if (!isSupportActivity && returnedCount !== previousModuleReturnDetailTotal) {
      return Response.json({ error: "جمع جزئیات مرجوعی ماژول قبل باید با تعداد مرجوعی برابر باشد." }, { status: 400 });
    }
    if (!startTime || !endTime || actualMinutes <= 0) {
      return Response.json({ error: "ساعت شروع، پایان و مدت توقف باید کارکرد مفید بیشتر از صفر ایجاد کنند." }, { status: 400 });
    }

    const id = `MOD-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const d1 = await ensureSchema();
    const moduleInsert = d1.prepare(`INSERT INTO module_records (
      id, work_date, operator_user_id, operator_name, shift, module_name, product_name, activity_type, activity_name, work_order,
      total_count, healthy_count, repaired_count, repair_pending_count, washing_count, returned_count, scrap_count, start_time, end_time,
      actual_minutes, downtime_minutes, downtime_reason, scrap_details,
      performance_min_per_hour, performance_max_per_hour, performance_state, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id,
      text("workDate") || new Date().toISOString().slice(0, 10),
      text("operatorUserId") || user.id,
      text("operatorName") || user.displayName,
      text("shift") || "1",
      isSupportActivity ? activityName : text("moduleName"),
      isSupportActivity ? "" : text("productName"),
      activityType,
      isSupportActivity ? activityName : "",
      isSupportActivity ? "" : text("workOrder"),
      isSupportActivity ? 0 : totalCount,
      isSupportActivity ? 0 : healthyCount,
      isSupportActivity ? 0 : repairedCount,
      isSupportActivity ? 0 : repairPendingCount,
      isSupportActivity ? 0 : washingCount,
      isSupportActivity ? 0 : returnedCount,
      0,
      startTime,
      endTime,
      actualMinutes,
      downtimeMinutes,
      text("downtimeReason"),
      JSON.stringify(isSupportActivity ? [] : previousModuleReturnDetails),
      isSupportActivity ? 0 : number("performanceMinPerHour"),
      isSupportActivity ? 0 : number("performanceMaxPerHour"),
      !isSupportActivity && number("performanceMaxPerHour") > 0 ? "pending_supervisor" : "not_applicable",
      text("notes"),
    );
    const inventoryStatements = isSupportActivity ? [] : await staplerInventoryStatements(d1, {
      recordId: id,
      moduleName: text("moduleName"),
      productName: text("productName"),
      totalCount,
      healthyCount,
      workDate: text("workDate") || new Date().toISOString().slice(0, 10),
      userId: user.id,
      userName: user.displayName,
    });
    await d1.batch([moduleInsert, ...inventoryStatements]);

    const record = await d1.prepare("SELECT * FROM module_records WHERE id = ?").bind(id).first();
    return Response.json({ record, inventoryUpdated: inventoryStatements.length > 0 }, { status: 201 });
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
