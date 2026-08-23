import { getD1 } from "../../../db";
import { isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { writeAudit } from "../../../db/audit";

const selectFields = `SELECT id, week_label as weekLabel, plan_id as planId, product_name as productName,
  target_count as targetCount, machine_code as machineCode, replacement_mold_code as replacementMoldCode, replacement_target_count as replacementTargetCount, replacement_material_name as replacementMaterialName, replacement_color_name as replacementColorName, mold_code as moldCode, part_name as partName,
  start_date as startDate, end_date as endDate, material_name as materialName, color_name as colorName,
  protocol_notes as protocolNotes, status, notes, announced_by_user_id as announcedByUserId,
  announced_by_name as announcedByName, created_at as createdAt,
  updated_by_name as updatedByName, updated_at as updatedAt FROM injection_weekly_plans`;

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS injection_weekly_plans (
      id TEXT PRIMARY KEY NOT NULL, week_label TEXT NOT NULL, plan_id TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL, target_count INTEGER NOT NULL,
      machine_code TEXT NOT NULL DEFAULT '', replacement_mold_code TEXT NOT NULL DEFAULT '', replacement_target_count INTEGER NOT NULL DEFAULT 0, replacement_material_name TEXT NOT NULL DEFAULT '', replacement_color_name TEXT NOT NULL DEFAULT '', mold_code TEXT NOT NULL DEFAULT '', part_name TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL DEFAULT '', end_date TEXT NOT NULL DEFAULT '', material_name TEXT NOT NULL DEFAULT '', color_name TEXT NOT NULL DEFAULT '', protocol_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'announced',
      notes TEXT NOT NULL DEFAULT '', announced_by_user_id TEXT NOT NULL, announced_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_by_name TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT ''
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_injection_weekly_plans_week ON injection_weekly_plans(week_label, created_at DESC)"),
  ]);
  const columns = await d1.prepare("PRAGMA table_info(injection_weekly_plans)").all<{ name: string }>();
  const existing = new Set(columns.results.map((column) => column.name));
  const additions = [
    ["machine_code", "ALTER TABLE injection_weekly_plans ADD COLUMN machine_code TEXT NOT NULL DEFAULT ''"],
    ["replacement_mold_code", "ALTER TABLE injection_weekly_plans ADD COLUMN replacement_mold_code TEXT NOT NULL DEFAULT ''"],
    ["replacement_target_count", "ALTER TABLE injection_weekly_plans ADD COLUMN replacement_target_count INTEGER NOT NULL DEFAULT 0"],
    ["replacement_material_name", "ALTER TABLE injection_weekly_plans ADD COLUMN replacement_material_name TEXT NOT NULL DEFAULT ''"],
    ["replacement_color_name", "ALTER TABLE injection_weekly_plans ADD COLUMN replacement_color_name TEXT NOT NULL DEFAULT ''"],
    ["mold_code", "ALTER TABLE injection_weekly_plans ADD COLUMN mold_code TEXT NOT NULL DEFAULT ''"],
    ["part_name", "ALTER TABLE injection_weekly_plans ADD COLUMN part_name TEXT NOT NULL DEFAULT ''"],
    ["start_date", "ALTER TABLE injection_weekly_plans ADD COLUMN start_date TEXT NOT NULL DEFAULT ''"],
    ["end_date", "ALTER TABLE injection_weekly_plans ADD COLUMN end_date TEXT NOT NULL DEFAULT ''"],
    ["material_name", "ALTER TABLE injection_weekly_plans ADD COLUMN material_name TEXT NOT NULL DEFAULT ''"],
    ["color_name", "ALTER TABLE injection_weekly_plans ADD COLUMN color_name TEXT NOT NULL DEFAULT ''"],
    ["protocol_notes", "ALTER TABLE injection_weekly_plans ADD COLUMN protocol_notes TEXT NOT NULL DEFAULT ''"],
    ["updated_by_name", "ALTER TABLE injection_weekly_plans ADD COLUMN updated_by_name TEXT NOT NULL DEFAULT ''"],
    ["updated_at", "ALTER TABLE injection_weekly_plans ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const missing = additions.filter(([name]) => !existing.has(name));
  if (missing.length) await d1.batch(missing.map(([, statement]) => d1.prepare(statement)));
  return d1;
}

const canAnnounce = (user: { id: string; username: string; displayName: string; roleTitle: string }) => isProductionManager(user) || user.id === "usr-vahedi";

export async function GET(request: Request) {
  try { const user = await requireSessionUser(request); if (!canAnnounce(user) && !user.roleTitle.includes("تزریق")) return Response.json({ error: "مشاهده برنامه هفتگی تزریق برای نقش شما فعال نیست." }, { status: 403 }); const d1 = await ensureSchema(); const plans = await d1.prepare(`${selectFields} ORDER BY created_at DESC LIMIT 150`).all(); return Response.json({ plans: plans.results }); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "دریافت برنامه تزریق انجام نشد." }, { status: error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "injection-plan", "record");
    if (!canAnnounce(user)) return Response.json({ error: "اعلام برنامه هفتگی تزریق فقط برای خانم واحدی و مدیر تولید فعال است." }, { status: 403 });
    const payload = await request.json() as Record<string, unknown>;
    const text = (key: string) => String(payload[key] ?? "").trim();
    const action = text("action") || "create";
    const targetCount = Math.max(0, Math.trunc(Number(payload.targetCount) || 0));
    const replacementTargetCount = Math.max(0, Math.trunc(Number(payload.replacementTargetCount) || 0));
    if (!text("weekLabel") || !text("productName") || !text("partName") || !text("machineCode") || !text("moldCode") || !text("startDate") || !text("endDate") || targetCount <= 0) return Response.json({ error: "هفته، دستگاه، قالب، قطعه، بازه تاریخ و تعداد هدف الزامی است." }, { status: 400 });
    const d1 = await ensureSchema();
    if (text("replacementMoldCode") && text("replacementMoldCode") === text("moldCode")) return Response.json({ error: "قالب جایگزین باید با قالب اصلی متفاوت باشد." }, { status: 400 });
    if (text("replacementMoldCode") && replacementTargetCount <= 0) return Response.json({ error: "برای قالب جایگزین، تعداد هدف جداگانه وارد کنید." }, { status: 400 });
    if (text("replacementMoldCode") && !text("replacementMaterialName")) return Response.json({ error: "برای قالب جایگزین، ماده اولیه را مشخص کنید." }, { status: 400 });
    if (action === "update") {
      await requireRolePermission(user, "injection-plan", "edit");
      const id = text("id");
      const before = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
      if (!before) return Response.json({ error: "ردیف برنامه تزریق پیدا نشد." }, { status: 404 });
      if (!isProductionManager(user) && String(before.announcedByUserId) !== user.id) return Response.json({ error: "فقط ثبت‌کننده یا مدیر تولید می‌تواند این ردیف را اصلاح کند." }, { status: 403 });
      if (!text("editComment")) return Response.json({ error: "علت ویرایش برای ثبت در سابقه الزامی است." }, { status: 400 });
      await d1.prepare(`UPDATE injection_weekly_plans SET week_label = ?, product_name = ?, target_count = ?, machine_code = ?, replacement_mold_code = ?, replacement_target_count = ?, replacement_material_name = ?, replacement_color_name = ?, mold_code = ?, part_name = ?, start_date = ?, end_date = ?, material_name = ?, color_name = ?, protocol_notes = ?, notes = ?, updated_by_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .bind(text("weekLabel"), text("productName"), targetCount, text("machineCode"), text("replacementMoldCode"), replacementTargetCount, text("replacementMaterialName"), text("replacementColorName"), text("moldCode"), text("partName"), text("startDate"), text("endDate"), text("materialName"), text("colorName"), text("protocolNotes"), text("notes"), user.displayName, id).run();
      const after = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
      await writeAudit(user, { area: "injection", action: "update_weekly_plan", entityType: "injection_weekly_plan", entityId: id, summary: `برنامه تزریق ${text("partName")} اصلاح شد: ${text("editComment")}`, before, after });
      const plans = await d1.prepare(`${selectFields} ORDER BY created_at DESC LIMIT 150`).all();
      return Response.json({ plans: plans.results });
    }
    await d1.prepare(`INSERT INTO injection_weekly_plans (id, week_label, plan_id, product_name, target_count, machine_code, replacement_mold_code, replacement_target_count, replacement_material_name, replacement_color_name, mold_code, part_name, start_date, end_date, material_name, color_name, protocol_notes, status, notes, announced_by_user_id, announced_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'announced', ?, ?, ?)`).bind(`IWP-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, text("weekLabel"), text("planId"), text("productName"), targetCount, text("machineCode"), text("replacementMoldCode"), replacementTargetCount, text("replacementMaterialName"), text("replacementColorName"), text("moldCode"), text("partName"), text("startDate"), text("endDate"), text("materialName"), text("colorName"), text("protocolNotes"), text("notes"), user.id, user.displayName).run();
    const plans = await d1.prepare(`${selectFields} ORDER BY created_at DESC LIMIT 150`).all();
    return Response.json({ plans: plans.results }, { status: 201 });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "اعلام برنامه تزریق انجام نشد." }, { status: 500 }); }
}
