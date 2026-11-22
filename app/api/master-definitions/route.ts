import { getD1 } from "../../../db";
import { writeAudit } from "../../../db/audit";
import { hasRolePermission, requireSessionUser } from "../../../db/auth";
import { authoritativeInjectionMolds } from "../../data/factory-source-data";

const seeds: Array<[string, string, string, number]> = [
  ["machine", "INJ-60", "60 تن", 10], ["machine", "INJ-120-1", "120-1", 20], ["machine", "INJ-120-2", "120-2", 30],
  // منبع قطعی: «لیست کل قالب‌ها». نام، کد و تفکیک چپ/راست عین فایل نگهداری می‌شود.
  ...authoritativeInjectionMolds.map((mold, index): [string, string, string, number] => ["mold", mold.code, mold.name, (index + 1) * 10]),
  ["material", "PC-121R", "پلی‌کربنات PC 121R", 10], ["material", "ABS-757K", "ABS 757K", 20], ["material", "POM-C", "POM Customized", 30],
  ["material", "PE-MG70", "LDPE MG70", 40], ["material", "PP-340R", "PP 340R", 50], ["material", "PPA-HTN51", "PPA HTN51", 60],
  ["material", "PEI-2110", "PEI 2110", 70], ["material", "PEI-2200", "PEI 2200", 80], ["material", "LCP-22H03", "LCP 22H03", 90], ["material", "TPE", "TPE", 100],
  ["material", "PPA2", "PPA2", 110],
  ["color", "NONE", "بدون رنگ", 10], ["color", "PIG-BLUE", "پیگمنت آبی", 20], ["color", "PIG-RED", "پیگمنت قرمز", 30],
  ["color", "PIG-BLACK", "پیگمنت مشکی", 40], ["color", "PIG-PURPLE", "پیگمنت بنفش", 50], ["color", "PIG-WHITE", "پیگمنت سفید", 60],
  ["color", "PIG-ORANGE", "پیگمنت نارنجی", 70], ["color", "PIG-GOLD", "پیگمنت طلایی", 80], ["color", "MB-BLUE", "مستربچ آبی", 90],
  ["color", "MB-RED", "مستربچ قرمز", 100], ["color", "MB-BLACK", "مستربچ مشکی", 110], ["color", "MB-PURPLE", "مستربچ بنفش", 120],
  ["color", "MB-WHITE", "مستربچ سفید", 130], ["color", "MB-ORANGE", "مستربچ نارنجی", 140], ["color", "MB-GOLD", "مستربچ طلایی", 150],
  ["color", "MB-GREEN", "مستربچ سبز", 160], ["color", "MB-YELLOW", "مستربچ زرد", 170], ["color", "MB-GRAY", "مستربچ طوسی", 180],
  ["unit", "PCS", "عدد", 10], ["unit", "GRAM", "گرم", 20], ["unit", "KG", "کیلوگرم", 30], ["unit", "ROLL", "رول", 40], ["unit", "PACK", "بسته", 50],
  ["department", "PRODUCTION", "تولید", 10], ["department", "INJECTION", "تزریق", 20], ["department", "ASSEMBLY", "مونتاژ", 30],
  ["department", "QC", "کنترل کیفیت", 40], ["department", "WAREHOUSE", "انبار", 50], ["department", "CLEANROOM", "انبار کلین‌روم", 60],
  ["department", "PACKAGING", "بسته‌بندی", 70], ["department", "PPC", "برنامه‌ریزی", 80], ["department", "PROCUREMENT", "خرید و تدارکات", 90],
  ["department", "FINANCE_ADMIN", "مالی و اداری", 100], ["department", "MAINTENANCE", "تأسیسات", 110],
  ["job_title", "OPERATOR", "اپراتور", 10], ["job_title", "SUPERVISOR", "سرپرست", 20], ["job_title", "ASSISTANT_SUPERVISOR", "کمک‌سرپرست", 30],
  ["job_title", "QC_EXPERT", "مسئول کنترل کیفیت", 40], ["job_title", "WAREHOUSE_KEEPER", "انباردار", 50], ["job_title", "PLANNER", "مسئول برنامه‌ریزی", 60],
  ["job_title", "ADMIN_EMPLOYEE", "کارمند اداری", 70], ["job_title", "MANAGER", "مدیر", 80],
  ["product_variant", "SINGLE", "سینگل", 10], ["product_variant", "DUAL", "دوقلو", 20], ["product_variant", "OPTICAL", "اپتیک", 30], ["product_variant", "OTHER", "سایر", 999],
  ["marital_status", "SINGLE", "مجرد", 10], ["marital_status", "MARRIED", "متأهل", 20],
  ["scrap_reason", "BURR", "پلیسه", 10], ["scrap_reason", "WELD", "جوش ناقص", 20], ["scrap_reason", "BREAK", "شکستگی", 30],
  ["scrap_reason", "DIRTY", "آلودگی ظاهری", 40], ["scrap_reason", "DIM", "عدم انطباق ابعادی", 50], ["scrap_reason", "COLOR", "تغییر رنگ", 60], ["scrap_reason", "LEAK", "نشتی", 70], ["scrap_reason", "OTHER", "سایر", 999],
];

async function ensureSchema() {
  const d1 = getD1();
  await d1.prepare(`CREATE TABLE IF NOT EXISTS master_definitions (
    id TEXT PRIMARY KEY NOT NULL, category TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1,
    created_by_user_id TEXT NOT NULL DEFAULT 'system', created_by_name TEXT NOT NULL DEFAULT 'سیستم',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_master_definitions_category_code ON master_definitions(category, code)").run();
  await d1.prepare(`CREATE TABLE IF NOT EXISTS master_definition_removed_seeds (
    id TEXT PRIMARY KEY NOT NULL, removed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  const removed=new Set(((await d1.prepare("SELECT id FROM master_definition_removed_seeds").all()).results||[]).map(row=>String((row as {id:string}).id)));
  await d1.batch(seeds.filter(([category, code]) => !removed.has(`MASTER-${category}-${code}`)).map(([category, code, name, sort]) => d1.prepare(`INSERT OR IGNORE INTO master_definitions (id, category, code, name, sort_order) VALUES (?, ?, ?, ?, ?)`)
    .bind(`MASTER-${category}-${code}`, category, code, name, sort)));
  // ورود یک‌باره‌ی فهرست مرجع قالب‌ها: رکوردهای قدیمی بایگانی می‌شوند تا سوابق عملیاتی پاک نشود.
  await d1.prepare("CREATE TABLE IF NOT EXISTS app_schema_migrations (id TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const importId = "authoritative-injection-molds-20260824";
  const alreadyImported = await d1.prepare("SELECT id FROM app_schema_migrations WHERE id = ?").bind(importId).first<{ id: string }>();
  if (!alreadyImported) {
    const authoritativeMolds = seeds.filter(([category]) => category === "mold");
    const authoritativeCodes = authoritativeMolds.map(([, code]) => code);
    await d1.batch([
      ...authoritativeMolds.map(([category, code, name, sort]) => d1.prepare(
        "UPDATE master_definitions SET name = ?, sort_order = ?, is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE category = ? AND code = ?"
      ).bind(name, sort, category, code)),
      // کدهای خارج از فایل مرجع فقط بایگانی می‌شوند؛ سوابق تزریق قدیمی دست‌نخورده می‌ماند.
      d1.prepare(`UPDATE master_definitions SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE category = 'mold' AND code NOT IN (${authoritativeCodes.map(() => "?").join(", ")})`).bind(...authoritativeCodes),
      d1.prepare("INSERT INTO app_schema_migrations (id) VALUES (?)").bind(importId),
    ]);
  }
  return d1;
}

async function readRows() {
  const d1 = await ensureSchema();
  return (await d1.prepare(`SELECT id, category, code, name, sort_order as sortOrder, is_active as isActive,
    created_by_name as createdByName, created_at as createdAt, updated_at as updatedAt
    FROM master_definitions ORDER BY category, sort_order, name`).all()).results;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    // Active definition values are shared lookups used by permitted forms.
    // The editor page and all writes remain permission-controlled.
    return Response.json({ definitions: await readRows(), permissions: { canManage: await hasRolePermission(user, "master-definitions", "edit") } });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    return Response.json({ error: error instanceof Error ? error.message : "دریافت تعاریف پایه انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = String(payload.action || ""); const category = String(payload.category || "").trim();
    const requiredAction = action === "save" && !payload.id ? "record" : "edit";
    if (!await hasRolePermission(user, "master-definitions", requiredAction)) return Response.json({ error: "اجازه تغییر تعاریف پایه برای نقش شما فعال نیست." }, { status: 403 });
    const code = String(payload.code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ""); const name = String(payload.name || "").trim();
    const d1 = await ensureSchema();
    if (action === "save") {
      if (!category || !code || !name) return Response.json({ error: "دسته، کد و عنوان الزامی است." }, { status: 400 });
      const id = String(payload.id || "") || `MASTER-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
      const requestedSortOrder = String(payload.sortOrder ?? "").trim();
      let sortOrder = Number(requestedSortOrder);
      if (!requestedSortOrder || !Number.isFinite(sortOrder)) {
        const last = await d1.prepare("SELECT MAX(sort_order) as maxOrder FROM master_definitions WHERE category = ?").bind(category).first<{ maxOrder?: number }>();
        sortOrder = Number(last?.maxOrder || 0) + 10;
      }
      if (payload.id) await d1.prepare("UPDATE master_definitions SET category = ?, code = ?, name = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(category, code, name, sortOrder, id).run();
      else await d1.prepare("INSERT INTO master_definitions (id, category, code, name, sort_order, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(id, category, code, name, sortOrder, user.id, user.displayName).run();
      await writeAudit(user, { area: "master_data", action: payload.id ? "update" : "create", entityType: category, entityId: id, summary: `${payload.id ? "ویرایش" : "افزودن"} تعریف پایه «${name}»`, after: payload });
    } else if (action === "set-active") {
      const id = String(payload.id || ""); if (!id) return Response.json({ error: "شناسه تعریف الزامی است." }, { status: 400 });
      await d1.prepare("UPDATE master_definitions SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(payload.isActive ? 1 : 0, id).run();
      await writeAudit(user, { area: "master_data", action: "set_active", entityType: "master_definition", entityId: id, summary: payload.isActive ? "فعال‌سازی تعریف پایه" : "بایگانی تعریف پایه", after: payload });
    } else if (action === "delete") {
      const id = String(payload.id || ""); if (!id) return Response.json({ error: "شناسه تعریف الزامی است." }, { status: 400 });
      const existing = await d1.prepare("SELECT category, code, name FROM master_definitions WHERE id = ?").bind(id).first<{ category: string; code: string; name: string }>();
      if (!existing) return Response.json({ error: "تعریف موردنظر پیدا نشد." }, { status: 404 });
      if (id.startsWith("MASTER-")) await d1.prepare("INSERT OR IGNORE INTO master_definition_removed_seeds (id) VALUES (?)").bind(id).run();
      await d1.prepare("DELETE FROM master_definitions WHERE id = ?").bind(id).run();
      await writeAudit(user, { area: "master_data", action: "delete", entityType: existing.category, entityId: id, summary: `حذف تعریف پایه «${existing.name}»`, before: existing });
    } else return Response.json({ error: "عملیات ناشناخته است." }, { status: 400 });
    return Response.json({ definitions: await readRows() });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    return Response.json({ error: error instanceof Error ? error.message : "ذخیره تعریف پایه انجام نشد." }, { status: 500 });
  }
}
