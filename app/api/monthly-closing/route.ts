import { getD1 } from "../../../db";
import { hasRolePermission, isProductionManager, requireSessionUser } from "../../../db/auth";

function value(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }

const jalaliMonths = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const latinDigits = (value: string) => value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));

function planMonthHasEnded(planMonth: string) {
  const [monthName = "", rawYear = ""] = planMonth.trim().split(/\s+/);
  const month = jalaliMonths.indexOf(monthName) + 1;
  const year = Number(latinDigits(rawYear));
  if (!month || !year) return false;
  const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "numeric", day: "numeric", timeZone: "Asia/Tehran" }).formatToParts(new Date());
  const current = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, Number(latinDigits(part.value))]));
  if (current.year !== year) return Number(current.year) > year;
  if (current.month !== month) return Number(current.month) > month;
  return Number(current.day) >= (month <= 6 ? 31 : month <= 11 ? 30 : 29);
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS monthly_closings (
      id TEXT PRIMARY KEY NOT NULL, close_no TEXT NOT NULL UNIQUE, plan_month TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'closed', snapshot_json TEXT NOT NULL DEFAULT '{}', notes TEXT NOT NULL DEFAULT '',
      variance_notes TEXT NOT NULL DEFAULT '', closed_by_user_id TEXT NOT NULL, closed_by_name TEXT NOT NULL,
      closed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reopened_by_name TEXT NOT NULL DEFAULT '',
      reopened_at TEXT NOT NULL DEFAULT '', reopen_reason TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS monthly_closing_history (
      id TEXT PRIMARY KEY NOT NULL, closing_id TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_monthly_closings_status_month ON monthly_closings(status, plan_month)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_monthly_closing_history_closing ON monthly_closing_history(closing_id, created_at DESC)"),
  ]);
  return d1;
}

type PlanRow = { id: string; productName: string; targetCount: number; status: string };
type WorkflowRow = { id: string; planId: string; productName: string; formType: string; acceptedCount: number; repairedCount: number; scrapCount: number; materialKg: number; materialName: string };

async function buildReport(d1: D1Database, planMonth: string) {
  const planResult = await d1.prepare(`SELECT id, product_name as productName, target_count as targetCount, status
    FROM production_plans WHERE plan_month = ? ORDER BY product_name`).bind(planMonth).all<PlanRow>();
  const plans = planResult.results; const planIds = plans.map((row) => row.id);
  if (!plans.length) return { planMonth, rows: [], materials: [], totals: {}, blockers: { pendingQc: 0, openNcr: 0, openCleanroom: 0 }, warnings: { lowStock: 0, openPurchases: 0 }, readyToClose: false };
  const placeholders = planIds.map(() => "?").join(",");
  const [workflowResult, packagingResult, finishedResult, assemblyResult, packagingMaterialResult, pendingQc, openNcr, openCleanroom, lowStock, openPurchases] = await Promise.all([
    d1.prepare(`SELECT id, plan_id as planId, product_name as productName, form_type as formType,
      accepted_count as acceptedCount, repaired_count as repairedCount, scrap_count as scrapCount,
      material_kg as materialKg, material_name as materialName FROM workflow_records WHERE plan_id IN (${placeholders})`).bind(...planIds).all<WorkflowRow>(),
    d1.prepare(`SELECT b.product_name as productName, SUM(b.packed_qty) as packed, SUM(b.scrap_qty) as scrap
      FROM packaging_batches b JOIN workflow_records w ON w.id = b.source_workflow_record_id
      WHERE w.plan_id IN (${placeholders}) GROUP BY b.product_name`).bind(...planIds).all<{ productName: string; packed: number; scrap: number }>(),
    d1.prepare(`SELECT b.product_name as productName, SUM(q.quantity) as received FROM quality_releases q
      JOIN packaging_batches b ON b.id = q.source_record_id JOIN workflow_records w ON w.id = b.source_workflow_record_id
      WHERE q.source_type = 'packaging' AND q.status = 'received' AND w.plan_id IN (${placeholders}) GROUP BY b.product_name`).bind(...planIds).all<{ productName: string; received: number }>(),
    d1.prepare(`SELECT w.product_name as productName, a.item_name as itemName, a.unit, SUM(a.quantity) as quantity
      FROM assembly_consumptions a JOIN workflow_records w ON w.id = a.workflow_record_id
      WHERE w.plan_id IN (${placeholders}) GROUP BY w.product_name, a.item_name, a.unit`).bind(...planIds).all<{ productName: string; itemName: string; unit: string; quantity: number }>(),
    d1.prepare(`SELECT b.product_name as productName, c.item_name as itemName, c.unit, SUM(c.quantity) as quantity
      FROM packaging_consumptions c JOIN packaging_batches b ON b.id = c.packaging_batch_id
      JOIN workflow_records w ON w.id = b.source_workflow_record_id WHERE w.plan_id IN (${placeholders})
      GROUP BY b.product_name, c.item_name, c.unit`).bind(...planIds).all<{ productName: string; itemName: string; unit: string; quantity: number }>(),
    d1.prepare(`SELECT COUNT(*) as total FROM quality_releases q WHERE q.status = 'pending_qc' AND (
      q.source_record_id IN (SELECT id FROM workflow_records WHERE plan_id IN (${placeholders})) OR
      q.source_record_id IN (SELECT b.id FROM packaging_batches b JOIN workflow_records w ON w.id = b.source_workflow_record_id WHERE w.plan_id IN (${placeholders})))`).bind(...planIds, ...planIds).first<{ total: number }>(),
    d1.prepare(`SELECT COUNT(*) as total FROM quality_nonconformities n WHERE n.status NOT LIKE 'closed_%' AND n.source_release_id IN (
      SELECT q.id FROM quality_releases q WHERE q.source_record_id IN (SELECT id FROM workflow_records WHERE plan_id IN (${placeholders}))
      OR q.source_record_id IN (SELECT b.id FROM packaging_batches b JOIN workflow_records w ON w.id = b.source_workflow_record_id WHERE w.plan_id IN (${placeholders})))`).bind(...planIds, ...planIds).first<{ total: number }>(),
    d1.prepare(`SELECT COUNT(*) as total FROM cleanroom_material_requests r JOIN production_orders o ON o.id = r.production_order_id
      WHERE o.plan_id IN (${placeholders}) AND r.status NOT IN ('delivered','cancelled')`).bind(...planIds).first<{ total: number }>(),
    d1.prepare("SELECT COUNT(*) as total FROM inventory_items WHERE min_qty > 0 AND current_qty <= min_qty").first<{ total: number }>(),
    d1.prepare("SELECT COUNT(*) as total FROM purchase_requests WHERE status NOT IN ('received','rejected')").first<{ total: number }>(),
  ]);
  const workflows = workflowResult.results;
  const productNames = [...new Set(plans.map((row) => row.productName))];
  const rows = productNames.map((productName) => {
    const productPlans = plans.filter((row) => row.productName === productName); const records = workflows.filter((row) => row.productName === productName);
    const productionRecords = records.filter((row) => row.formType === "production"); const injectionRecords = records.filter((row) => row.formType === "injection");
    const target = productPlans.reduce((sum, row) => sum + Number(row.targetCount), 0);
    const production = productionRecords.reduce((sum, row) => sum + Number(row.acceptedCount) + Number(row.repairedCount), 0);
    const productionScrap = productionRecords.reduce((sum, row) => sum + Number(row.scrapCount), 0);
    const injectionAccepted = injectionRecords.reduce((sum, row) => sum + Number(row.acceptedCount), 0);
    const injectionScrap = injectionRecords.reduce((sum, row) => sum + Number(row.scrapCount), 0);
    const packaging = packagingResult.results.find((row) => row.productName === productName); const finished = finishedResult.results.find((row) => row.productName === productName);
    return { productName, target, production, productionScrap, injectionAccepted, injectionScrap,
      packed: Number(packaging?.packed || 0), packagingScrap: Number(packaging?.scrap || 0), finalReceived: Number(finished?.received || 0),
      remaining: Math.max(0, target - production), achievement: target ? Math.round((production / target) * 1000) / 10 : 0 };
  });
  const injectionMaterials = workflows.filter((row) => row.formType === "injection" && Number(row.materialKg) > 0).reduce<Array<{ productName: string; itemName: string; unit: string; quantity: number; source: string }>>((all, row) => {
    const found = all.find((item) => item.productName === row.productName && item.itemName === row.materialName && item.source === "تزریق");
    if (found) found.quantity += Number(row.materialKg); else all.push({ productName: row.productName, itemName: row.materialName || "ماده ثبت‌نشده", unit: "kg", quantity: Number(row.materialKg), source: "تزریق" }); return all;
  }, []);
  const materials = [...injectionMaterials,
    ...assemblyResult.results.map((row) => ({ ...row, quantity: Number(row.quantity), source: "مونتاژ" })),
    ...packagingMaterialResult.results.map((row) => ({ ...row, quantity: Number(row.quantity), source: "بسته‌بندی" }))];
  const blockers = { pendingQc: Number(pendingQc?.total || 0), openNcr: Number(openNcr?.total || 0), openCleanroom: Number(openCleanroom?.total || 0) };
  return { planMonth, rows, materials, totals: {
    target: rows.reduce((sum, row) => sum + row.target, 0), production: rows.reduce((sum, row) => sum + row.production, 0),
    packed: rows.reduce((sum, row) => sum + row.packed, 0), finalReceived: rows.reduce((sum, row) => sum + row.finalReceived, 0),
    scrap: rows.reduce((sum, row) => sum + row.productionScrap + row.injectionScrap + row.packagingScrap, 0),
  }, blockers, warnings: { lowStock: Number(lowStock?.total || 0), openPurchases: Number(openPurchases?.total || 0) },
    readyToClose: !blockers.pendingQc && !blockers.openNcr && !blockers.openCleanroom };
}

async function responseData(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>, month: string) {
  const [months, closings, history] = await Promise.all([
    d1.prepare("SELECT DISTINCT plan_month as planMonth FROM production_plans ORDER BY created_at DESC").all<{ planMonth: string }>(),
    d1.prepare(`SELECT id, close_no as closeNo, plan_month as planMonth, status, snapshot_json as snapshotJson,
      notes, variance_notes as varianceNotes, closed_by_name as closedByName, closed_at as closedAt,
      reopened_by_name as reopenedByName, reopened_at as reopenedAt, reopen_reason as reopenReason, updated_at as updatedAt
      FROM monthly_closings ORDER BY updated_at DESC`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, closing_id as closingId, action, detail, created_by_name as createdByName,
      created_at as createdAt FROM monthly_closing_history ORDER BY created_at DESC`).all<Record<string, unknown>>(),
  ]);
  const selectedMonth = month || months.results[0]?.planMonth || "";
  let report = selectedMonth ? await buildReport(d1, selectedMonth) : null;
  const currentClosing = closings.results.find((row) => String(row.planMonth) === selectedMonth);
  if (currentClosing?.status === "closed" && currentClosing.snapshotJson) {
    try { report = JSON.parse(String(currentClosing.snapshotJson)); } catch { /* keep the live report if an old snapshot is invalid */ }
  }
  return { months: months.results.map((row) => row.planMonth), selectedMonth, report, closings: closings.results, history: history.results, permissions: { canClose: isProductionManager(user) && await hasRolePermission(user, "monthly-closing", "approve") } };
}

export async function GET(request: Request) {
  try { const user = await requireSessionUser(request); if (!await hasRolePermission(user, "monthly-closing", "view")) return Response.json({ error: "دسترسی گزارش ماهانه فعال نیست." }, { status: 403 }); const url = new URL(request.url); const d1 = await ensureSchema(); return Response.json(await responseData(d1, user, url.searchParams.get("month") || "")); }
  catch (error) { return Response.json({ error: error instanceof Error && error.message === "AUTH_REQUIRED" ? "ابتدا وارد سامانه شوید." : "دریافت گزارش بستن ماه انجام نشد." }, { status: error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request); if (!isProductionManager(user) || !await hasRolePermission(user, "monthly-closing", "approve")) return Response.json({ error: "مجوز بستن یا بازگشایی ماه برای نقش شما فعال نیست." }, { status: 403 });
    const payload = await request.json() as Record<string, unknown>; const action = value(payload, "action"); const planMonth = value(payload, "planMonth"); const d1 = await ensureSchema();
    if (!planMonth) return Response.json({ error: "ماه برنامه مشخص نشده است." }, { status: 400 });
    const existing = await d1.prepare("SELECT id, status FROM monthly_closings WHERE plan_month = ?").bind(planMonth).first<{ id: string; status: string }>();
    if (action === "close") {
      if (existing?.status === "closed") return Response.json({ error: "این ماه قبلاً بسته شده است." }, { status: 400 });
      if (!planMonthHasEnded(planMonth)) return Response.json({ error: "بستن ماه پیش از پایان آخرین روز همان ماه شمسی مجاز نیست." }, { status: 400 });
      const report = await buildReport(d1, planMonth); if (!report.rows.length) return Response.json({ error: "برای این ماه برنامه تولیدی وجود ندارد." }, { status: 400 });
      if (!report.readyToClose) return Response.json({ error: `ماه قابل بستن نیست: ${report.blockers.pendingQc} بچ QC، ${report.blockers.openNcr} NCR و ${report.blockers.openCleanroom} درخواست کلین‌روم باز است.` }, { status: 400 });
      const hasVariance = report.rows.some((row) => row.remaining > 0 || row.packed !== row.production || row.finalReceived !== row.packed);
      const varianceNotes = value(payload, "varianceNotes"); if (hasVariance && !varianceNotes) return Response.json({ error: "برای اختلاف برنامه، تولید، بسته‌بندی یا محصول نهایی توضیح مغایرت ثبت کنید." }, { status: 400 });
      const id = existing?.id || `MCL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const closeNo = `MC-${String(Date.now()).slice(-9)}`;
      const statements: D1PreparedStatement[] = existing ? [
        d1.prepare(`UPDATE monthly_closings SET close_no = ?, status = 'closed', snapshot_json = ?, notes = ?, variance_notes = ?,
          closed_by_user_id = ?, closed_by_name = ?, closed_at = CURRENT_TIMESTAMP, reopened_by_name = '', reopened_at = '', reopen_reason = '', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(closeNo, JSON.stringify(report), value(payload, "notes"), varianceNotes, user.id, user.displayName, id),
      ] : [d1.prepare(`INSERT INTO monthly_closings (id, close_no, plan_month, status, snapshot_json, notes,
        variance_notes, closed_by_user_id, closed_by_name) VALUES (?, ?, ?, 'closed', ?, ?, ?, ?, ?)`)
        .bind(id, closeNo, planMonth, JSON.stringify(report), value(payload, "notes"), varianceNotes, user.id, user.displayName)];
      statements.push(
        d1.prepare("UPDATE production_plans SET status = 'closed' WHERE plan_month = ?").bind(planMonth),
        d1.prepare(`INSERT INTO monthly_closing_history (id, closing_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'closed', ?, ?, ?)`).bind(`MCH-${crypto.randomUUID().slice(0, 10)}`, id, `ماه ${planMonth} بسته شد.${varianceNotes ? ` · مغایرت: ${varianceNotes}` : ""}`, user.id, user.displayName),
      ); await d1.batch(statements);
    } else if (action === "reopen") {
      if (!existing || existing.status !== "closed") return Response.json({ error: "ماه بسته‌شده برای بازگشایی پیدا نشد." }, { status: 400 }); const reason = value(payload, "reason"); if (!reason) return Response.json({ error: "علت بازگشایی الزامی است." }, { status: 400 });
      await d1.batch([
        d1.prepare(`UPDATE monthly_closings SET status = 'reopened', reopened_by_name = ?, reopened_at = CURRENT_TIMESTAMP,
          reopen_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(user.displayName, reason, existing.id),
        d1.prepare("UPDATE production_plans SET status = 'active' WHERE plan_month = ?").bind(planMonth),
        d1.prepare(`INSERT INTO monthly_closing_history (id, closing_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'reopened', ?, ?, ?)`).bind(`MCH-${crypto.randomUUID().slice(0, 10)}`, existing.id, reason, user.id, user.displayName),
      ]);
    } else return Response.json({ error: "عملیات بستن ماه شناخته نشد." }, { status: 400 });
    return Response.json(await responseData(d1, user, planMonth), { status: 201 });
  } catch (error) { const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED"; return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "عملیات بستن ماه انجام نشد." }, { status: unauthorized ? 401 : 500 }); }
}
