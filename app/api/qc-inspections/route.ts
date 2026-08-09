import { getD1 } from "../../../db";
import { AuthUser, isProductionManager, requireSessionUser } from "../../../db/auth";

type TemplateSeed = { id: string; name: string; stage: string; productPattern: string; sourceType: string; items: Array<[string, string, string, string, number | null, number | null, string]> };

const seeds: TemplateSeed[] = [
  { id: "QCT-INCOMING-GENERAL", name: "کنترل کیفی اقلام ورودی", stage: "incoming", productPattern: "*", sourceType: "", items: [
    ["شکل ظاهری", "سلامت ظاهری", "عدم شکستگی، ترک، پلیسه، آلودگی یا آسیب ظاهری", "pass_fail", null, null, ""],
    ["شکل ظاهری", "تزریق کامل", "قطعه کامل تزریق شده و کسری تزریق نداشته باشد", "pass_fail", null, null, ""],
    ["شکل ظاهری", "تطابق رنگ", "رنگ قطعه با نمونه یا مشخصات فنی مصوب مطابقت داشته باشد", "pass_fail", null, null, ""],
    ["آزمون", "تست پرس التراسونیک", "پس از پرس التراسونیک شکستگی یا آسیب ایجاد نشود", "pass_fail", null, null, ""],
    ["مدارک", "تطابق مشخصات و Lot", "نام، کد، تأمین‌کننده، Lot و تعداد با مدارک ورودی تطابق داشته باشد", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-INJECTION-GENERAL", name: "کنترل قطعات تزریقی", stage: "injection", productPattern: "*", sourceType: "injection", items: [
    ["ظاهری", "سلامت سطح و شکل قطعه", "بدون پلیسه، ترک، سوختگی، تغییر رنگ، حفره یا دفرمگی", "pass_fail", null, null, ""],
    ["تزریق", "کامل بودن تزریق", "تمام جزئیات و نواحی قطعه کامل تزریق شده باشد", "pass_fail", null, null, ""],
    ["ابعادی", "ابعاد بحرانی", "مطابق نقشه و پروتکل کنترل قطعه", "pass_fail", null, null, ""],
    ["عملکرد", "مونتاژ یا فیت آزمایشی", "قطعه بدون گیر، شکستگی یا لقی غیرمجاز مونتاژ شود", "pass_fail", null, null, ""],
    ["مواد", "تطابق ماده و رنگ", "گرید ماده، مستربچ/پیگمنت و Lot با برنامه تزریق مطابق باشد", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-TROCAR-INPROCESS", name: "بازرسی حین تولید تروکار 5/10/12", stage: "in_process", productPattern: "تروکار", sourceType: "production", items: [
    ["مونتاژ", "پرس التراسونیک", "جوش صحیح؛ قطعات و سیلیکون دفرمه یا شکسته نشوند", "pass_fail", null, null, ""],
    ["مونتاژ", "کانولا و قفل کانولا", "مونتاژ صحیح، سلامت ظاهری و عملکرد روان", "pass_fail", null, null, ""],
    ["مونتاژ", "ولو و سیلیکون", "قرارگیری صحیح، بدون پارگی، آلودگی یا نشتی", "pass_fail", null, null, ""],
    ["عملکرد", "ماندرن و کلید", "ماندرن روان، کلید بدون هرزی و اجزای متحرک سالم باشند", "pass_fail", null, null, ""],
    ["نشتی", "آزمون نشتی", "عدم نشتی کانولا، شیر، مغزی و محل پرس التراسونیک", "pass_fail", null, null, ""],
    ["نشتی", "فشار آزمون", "فشار 10 تا 60 Pa به مدت 12 ثانیه و کنترل در چهار جهت", "number", 10, 60, "Pa"],
    ["نهایی", "روغن‌کاری", "روغن‌کاری به اندازه و صحیح انجام شده باشد", "pass_fail", null, null, ""],
    ["نهایی", "چاپ و ظاهر", "چاپ سایز و برند خوانا؛ محصول تمیز و بدون پلیسه یا زدگی", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-TROCAR-FINAL-10", name: "کنترل نهایی تروکار سایز 10", stage: "final", productPattern: "تروکار 10", sourceType: "packaging", items: [
    ["جعبه", "چاپ جعبه", "اطلاعات چاپ‌شده دقیق، کامل و خوانا باشد", "pass_fail", null, null, ""],
    ["جعبه", "برچسب کف جعبه", "در محل صحیح نصب و اطلاعات آن دقیق و خوانا باشد", "pass_fail", null, null, ""],
    ["جعبه", "چیدمان محصول", "6 عدد محصول به‌درستی در جعبه قرار گرفته باشد", "pass_fail", null, null, ""],
    ["جعبه", "سلامت جعبه", "بدون پارگی، آلودگی یا آسیب ظاهری", "pass_fail", null, null, ""],
    ["جعبه", "وزن جعبه تکمیل‌شده", "840 ± 20 گرم", "number", 820, 860, "گرم"],
    ["کارتن مادر", "برچسب کارتن مادر", "در محل صحیح نصب و اطلاعات چاپ‌شده دقیق و خوانا باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "سلامت کارتن مادر", "بدون پارگی و آلودگی باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "تعداد جعبه", "12 عدد جعبه در کارتن مادر قرار گرفته باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "برچسب تعیین سایز", "برچسب سایز صحیح و خوانا نصب شده باشد", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-TROCAR-FINAL-12", name: "کنترل نهایی تروکار سایز 12", stage: "final", productPattern: "تروکار 12", sourceType: "packaging", items: [
    ["جعبه", "چاپ و لیبل جعبه", "اطلاعات چاپ و لیبل دقیق، کامل و خوانا باشد", "pass_fail", null, null, ""],
    ["جعبه", "چیدمان محصول", "تعداد محصول مطابق دستور بسته‌بندی و چیدمان صحیح باشد", "pass_fail", null, null, ""],
    ["جعبه", "سلامت جعبه", "بدون پارگی، آلودگی یا آسیب ظاهری", "pass_fail", null, null, ""],
    ["جعبه", "وزن جعبه تکمیل‌شده", "مطابق استاندارد وزن مصوب تروکار 12", "pass_fail", null, null, ""],
    ["کارتن مادر", "برچسب و سلامت کارتن", "برچسب صحیح؛ کارتن بدون پارگی و آلودگی باشد", "pass_fail", null, null, ""],
    ["کارتن مادر", "تعداد جعبه", "مطابق دستور بسته‌بندی محصول", "pass_fail", null, null, ""],
  ]},
  { id: "QCT-FINAL-GENERAL", name: "کنترل نهایی عمومی محصول", stage: "final", productPattern: "*", sourceType: "packaging", items: [
    ["محصول", "تطابق محصول و Lot", "نام، مدل، تعداد و Lot با بچ بسته‌بندی مطابق باشد", "pass_fail", null, null, ""],
    ["بسته‌بندی", "سلامت بسته‌بندی و لیبل", "بسته‌بندی سالم و اطلاعات لیبل کامل و خوانا باشد", "pass_fail", null, null, ""],
    ["کارتن", "چیدمان و کارتن مادر", "چیدمان، تعداد و کارتن مطابق دستورالعمل مصوب محصول باشد", "pass_fail", null, null, ""],
  ]},
];

function canInspect(user: AuthUser) { return user.roleTitle.includes("QC"); }
function canManage(user: AuthUser) { return isProductionManager(user) || /سرپرست.*QC/.test(user.roleTitle); }
function text(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_templates (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL,
      stage TEXT NOT NULL, product_pattern TEXT NOT NULL DEFAULT '*', source_type TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1, created_by_user_id TEXT NOT NULL DEFAULT 'system',
      created_by_name TEXT NOT NULL DEFAULT 'سیستم', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_template_items (id TEXT PRIMARY KEY NOT NULL, template_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0, category TEXT NOT NULL DEFAULT '', criterion TEXT NOT NULL,
      specification TEXT NOT NULL DEFAULT '', result_type TEXT NOT NULL DEFAULT 'pass_fail',
      options_json TEXT NOT NULL DEFAULT '[]', min_value REAL, max_value REAL, unit TEXT NOT NULL DEFAULT '',
      is_required INTEGER NOT NULL DEFAULT 1)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_inspections (id TEXT PRIMARY KEY NOT NULL,
      inspection_no TEXT NOT NULL UNIQUE, template_id TEXT NOT NULL, template_name TEXT NOT NULL,
      stage TEXT NOT NULL, source_release_id TEXT NOT NULL DEFAULT '', product_name TEXT NOT NULL,
      lot_number TEXT NOT NULL DEFAULT '', supplier_name TEXT NOT NULL DEFAULT '', received_qty REAL NOT NULL DEFAULT 0,
      sample_size INTEGER NOT NULL DEFAULT 0, accepted_qty REAL NOT NULL DEFAULT 0, rejected_qty REAL NOT NULL DEFAULT 0,
      result TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', inspected_by_user_id TEXT NOT NULL,
      inspected_by_name TEXT NOT NULL, inspected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_inspection_results (id TEXT PRIMARY KEY NOT NULL,
      inspection_id TEXT NOT NULL, template_item_id TEXT NOT NULL, criterion TEXT NOT NULL,
      specification TEXT NOT NULL DEFAULT '', result_value TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '')`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_nonconformities (
      id TEXT PRIMARY KEY NOT NULL, ncr_no TEXT NOT NULL UNIQUE, inspection_id TEXT NOT NULL,
      source_release_id TEXT NOT NULL, product_name TEXT NOT NULL, lot_number TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', rejected_qty REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'awaiting_disposition', disposition TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
      assigned_to_user_id TEXT NOT NULL DEFAULT '', assigned_to_name TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL DEFAULT '',
      disposition_notes TEXT NOT NULL DEFAULT '', followup_release_id TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, closed_by_name TEXT NOT NULL DEFAULT '', closed_at TEXT NOT NULL DEFAULT '')`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_nonconformity_history (
      id TEXT PRIMARY KEY NOT NULL, ncr_id TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_templates_stage_active ON qc_templates(stage, is_active)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_template_items_template_sort ON qc_template_items(template_id, sort_order)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_inspections_release_created ON qc_inspections(source_release_id, inspected_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_inspections_lot_created ON qc_inspections(lot_number, inspected_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_qc_inspection_results_inspection ON qc_inspection_results(inspection_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_status_created ON quality_nonconformities(status, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_followup_release ON quality_nonconformities(followup_release_id)"),
  ]);
  for (const template of seeds) {
    await d1.prepare(`INSERT OR IGNORE INTO qc_templates (id, name, stage, product_pattern, source_type)
      VALUES (?, ?, ?, ?, ?)`).bind(template.id, template.name, template.stage, template.productPattern, template.sourceType).run();
    await d1.batch(template.items.map((item, index) => d1.prepare(`INSERT OR IGNORE INTO qc_template_items
      (id, template_id, sort_order, category, criterion, specification, result_type, min_value, max_value, unit)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`${template.id}-${index + 1}`, template.id, index + 1, ...item)));
  }
  return d1;
}

async function loadData(d1: D1Database) {
  const [templates, items, releases, inspections, results] = await Promise.all([
    d1.prepare(`SELECT id, name, stage, product_pattern as productPattern, source_type as sourceType,
      is_active as isActive, created_by_name as createdByName, created_at as createdAt
      FROM qc_templates ORDER BY stage, name`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, template_id as templateId, sort_order as sortOrder, category, criterion,
      specification, result_type as resultType, options_json as optionsJson, min_value as minValue,
      max_value as maxValue, unit, is_required as isRequired FROM qc_template_items
      ORDER BY template_id, sort_order`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, release_no as releaseNo, source_type as sourceType, item_name as itemName,
      unit, quantity, lot_number as lotNumber, status, created_by_name as createdByName,
      created_at as createdAt FROM quality_releases WHERE status = 'pending_qc' ORDER BY created_at`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, inspection_no as inspectionNo, template_id as templateId, template_name as templateName,
      stage, source_release_id as sourceReleaseId, product_name as productName, lot_number as lotNumber,
      supplier_name as supplierName, received_qty as receivedQty, sample_size as sampleSize,
      accepted_qty as acceptedQty, rejected_qty as rejectedQty, result, notes,
      inspected_by_name as inspectedByName, inspected_at as inspectedAt
      FROM qc_inspections ORDER BY inspected_at DESC LIMIT 300`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, inspection_id as inspectionId, template_item_id as templateItemId, criterion,
      specification, result_value as resultValue, status, notes FROM qc_inspection_results`).all<Record<string, unknown>>(),
  ]);
  const groupedItems = new Map<string, Record<string, unknown>[]>();
  for (const item of items.results) groupedItems.set(String(item.templateId), [...(groupedItems.get(String(item.templateId)) || []), item]);
  const groupedResults = new Map<string, Record<string, unknown>[]>();
  for (const result of results.results) groupedResults.set(String(result.inspectionId), [...(groupedResults.get(String(result.inspectionId)) || []), result]);
  return {
    templates: templates.results.map((row) => ({ ...row, items: groupedItems.get(String(row.id)) || [] })),
    releases: releases.results,
    inspections: inspections.results.map((row) => ({ ...row, results: groupedResults.get(String(row.id)) || [] })),
  };
}

function releaseStage(sourceType: string) {
  return sourceType.startsWith("injection") ? "injection" : sourceType.startsWith("packaging") ? "final" : "in_process";
}

function templateMatches(template: Record<string, unknown>, stage: string, sourceType: string, productName: string) {
  const pattern = String(template.productPattern || "*");
  return String(template.stage) === stage && (!template.sourceType || sourceType.startsWith(String(template.sourceType))) && (pattern === "*" || productName.includes(pattern));
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canInspect(user) && !isProductionManager(user) && !user.roleTitle.includes("سرپرست تولید")) return Response.json({ error: "دسترسی مشاهده کنترل کیفیت برای شما فعال نیست." }, { status: 403 });
    return Response.json({ ...(await loadData(await ensureSchema())), permissions: { canInspect: canInspect(user), canManage: canManage(user) } });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت فرم‌های کنترل کیفیت انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    const d1 = await ensureSchema();
    if (action === "create-template" || action === "add-template-item") {
      if (!canManage(user)) return Response.json({ error: "تعریف قالب QC فقط برای سرپرست QC و مدیر تولید فعال است." }, { status: 403 });
      if (action === "create-template") {
        const name = text(payload, "name"); const stage = text(payload, "stage");
        if (!name || !["incoming", "injection", "in_process", "final"].includes(stage)) return Response.json({ error: "نام و مرحله معتبر قالب الزامی است." }, { status: 400 });
        await d1.prepare(`INSERT INTO qc_templates (id, name, stage, product_pattern, source_type, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(`QCT-${crypto.randomUUID().slice(0, 10)}`, name, stage, text(payload, "productPattern") || "*", text(payload, "sourceType"), user.id, user.displayName).run();
      } else {
        const templateId = text(payload, "templateId"); const criterion = text(payload, "criterion");
        if (!templateId || !criterion) return Response.json({ error: "قالب و مشخصه کنترلی الزامی است." }, { status: 400 });
        const maxOrder = await d1.prepare("SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM qc_template_items WHERE template_id = ?").bind(templateId).first<{ maxOrder: number }>();
        await d1.prepare(`INSERT INTO qc_template_items (id, template_id, sort_order, category, criterion,
          specification, result_type, min_value, max_value, unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`QCI-${crypto.randomUUID().slice(0, 10)}`, templateId, Number(maxOrder?.maxOrder || 0) + 1,
            text(payload, "category"), criterion, text(payload, "specification"), text(payload, "resultType") || "pass_fail",
            payload.minValue === "" || payload.minValue == null ? null : Number(payload.minValue),
            payload.maxValue === "" || payload.maxValue == null ? null : Number(payload.maxValue), text(payload, "unit")).run();
      }
      return Response.json(await loadData(d1), { status: 201 });
    }
    if (action !== "inspect-release" && action !== "inspect-incoming") return Response.json({ error: "عملیات QC شناخته نشد." }, { status: 400 });
    if (!canInspect(user)) return Response.json({ error: "ثبت نتیجه فقط برای کاربران QC فعال است." }, { status: 403 });
    const templateId = text(payload, "templateId");
    const template = await d1.prepare(`SELECT id, name, stage, product_pattern as productPattern, source_type as sourceType
      FROM qc_templates WHERE id = ? AND is_active = 1`).bind(templateId).first<Record<string, unknown>>();
    if (!template) return Response.json({ error: "قالب فعال QC پیدا نشد." }, { status: 400 });
    let sourceReleaseId = ""; let productName = text(payload, "productName"); let lotNumber = text(payload, "lotNumber");
    let receivedQty = Number(payload.receivedQty || 0); let sourceType = "incoming"; let unit = text(payload, "unit") || "عدد";
    if (action === "inspect-release") {
      sourceReleaseId = text(payload, "sourceReleaseId");
      const release = await d1.prepare(`SELECT id, source_type as sourceType, item_name as itemName, unit, quantity,
        lot_number as lotNumber, status FROM quality_releases WHERE id = ?`).bind(sourceReleaseId)
        .first<{ id: string; sourceType: string; itemName: string; unit: string; quantity: number; lotNumber: string; status: string }>();
      if (!release || release.status !== "pending_qc") return Response.json({ error: "بچ در انتظار QC پیدا نشد یا قبلاً تعیین تکلیف شده است." }, { status: 400 });
      productName = release.itemName; lotNumber = release.lotNumber; receivedQty = Number(release.quantity); sourceType = release.sourceType; unit = release.unit;
      if (!templateMatches(template, releaseStage(sourceType), sourceType, productName)) return Response.json({ error: "قالب انتخابی با نوع بچ یا محصول تطابق ندارد." }, { status: 400 });
    } else if (String(template.stage) !== "incoming" || !productName) return Response.json({ error: "برای کنترل ورودی، شرح کالا و قالب ورودی الزامی است." }, { status: 400 });
    const itemRows = await d1.prepare(`SELECT id, criterion, specification, result_type as resultType,
      min_value as minValue, max_value as maxValue, is_required as isRequired FROM qc_template_items
      WHERE template_id = ? ORDER BY sort_order`).bind(templateId).all<{ id: string; criterion: string; specification: string; resultType: string; minValue: number | null; maxValue: number | null; isRequired: number }>();
    const submitted = Array.isArray(payload.results) ? payload.results as Array<Record<string, unknown>> : [];
    const byId = new Map(submitted.map((row) => [String(row.templateItemId || ""), row]));
    const normalized: Array<{ item: typeof itemRows.results[number]; value: string; status: string; notes: string }> = [];
    for (const item of itemRows.results) {
      const row = byId.get(item.id); const value = String(row?.resultValue ?? "").trim(); let status = String(row?.status || "");
      if (item.resultType === "number" && value) {
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) return Response.json({ error: `مقدار «${item.criterion}» باید عددی باشد.` }, { status: 400 });
        status = (item.minValue == null || numeric >= item.minValue) && (item.maxValue == null || numeric <= item.maxValue) ? "pass" : "fail";
      }
      if (item.isRequired && (!row || !["pass", "fail"].includes(status))) return Response.json({ error: `نتیجه مشخصه «${item.criterion}» الزامی است.` }, { status: 400 });
      normalized.push({ item, value, status: status || "pass", notes: String(row?.notes || "").trim() });
    }
    const rejectedQty = Math.max(0, Number(payload.rejectedQty || 0));
    const acceptedQty = Math.max(0, Number(payload.acceptedQty ?? Math.max(0, receivedQty - rejectedQty)));
    const overall = normalized.some((row) => row.status === "fail") || rejectedQty > 0 ? "fail" : "pass";
    if (overall === "fail" && rejectedQty <= 0) return Response.json({ error: "برای نتیجه مردود، تعداد ردشده باید بیشتر از صفر باشد." }, { status: 400 });
    const inspectionId = `QIN-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    const inspectionNo = `QI-${String(Date.now()).slice(-9)}`;
    const notes = text(payload, "notes");
    const statements: D1PreparedStatement[] = [d1.prepare(`INSERT INTO qc_inspections (id, inspection_no,
      template_id, template_name, stage, source_release_id, product_name, lot_number, supplier_name,
      received_qty, sample_size, accepted_qty, rejected_qty, result, notes, inspected_by_user_id, inspected_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(inspectionId, inspectionNo, templateId, String(template.name), String(template.stage), sourceReleaseId,
        productName, lotNumber, text(payload, "supplierName"), receivedQty, Math.max(0, Math.trunc(Number(payload.sampleSize || 0))),
        acceptedQty, rejectedQty, overall, notes, user.id, user.displayName)];
    for (const row of normalized) statements.push(d1.prepare(`INSERT INTO qc_inspection_results (id, inspection_id,
      template_item_id, criterion, specification, result_value, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(`QIR-${crypto.randomUUID().slice(0, 10)}`, inspectionId, row.item.id, row.item.criterion, row.item.specification, row.value, row.status, row.notes));
    if (sourceReleaseId) statements.push(d1.prepare(`UPDATE quality_releases SET status = ?, qc_by_user_id = ?,
      qc_by_name = ?, qc_comment = ?, qc_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending_qc'`)
      .bind(overall === "pass" ? "qc_approved" : "qc_rejected", user.id, user.displayName,
        `${inspectionNo} · ${String(template.name)}${notes ? ` · ${notes}` : ""}`, sourceReleaseId));
    const existingNcr = sourceReleaseId ? await d1.prepare(`SELECT id, ncr_no as ncrNo FROM quality_nonconformities
      WHERE followup_release_id = ? LIMIT 1`).bind(sourceReleaseId).first<{ id: string; ncrNo: string }>() : null;
    if (existingNcr) {
      statements.push(
        d1.prepare(`UPDATE quality_nonconformities SET status = ?, inspection_id = ?, rejected_qty = ?, updated_at = CURRENT_TIMESTAMP,
          closed_by_name = ?, closed_at = CASE WHEN ? = 'pass' THEN CURRENT_TIMESTAMP ELSE '' END WHERE id = ?`)
          .bind(overall === "pass" ? "closed_released" : "reopened", inspectionId, rejectedQty, overall === "pass" ? user.displayName : "", overall, existingNcr.id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'reinspection', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, existingNcr.id,
            `${inspectionNo} · کنترل مجدد ${overall === "pass" ? "قبول و پرونده بسته شد" : "مردود و برای تعیین تکلیف برگشت"}`, user.id, user.displayName),
      );
    } else if (overall === "fail") {
      const ncrId = `NCR-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const ncrNo = `NC-${String(Date.now()).slice(-9)}`;
      statements.push(
        d1.prepare(`INSERT INTO quality_nonconformities (id, ncr_no, inspection_id, source_release_id, product_name,
          lot_number, source_type, unit, rejected_qty, status, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_disposition', ?, ?)`).bind(ncrId, ncrNo, inspectionId,
            sourceReleaseId, productName, lotNumber, sourceType, unit, rejectedQty, user.id, user.displayName),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'created', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, ncrId,
            `${inspectionNo} · ${rejectedQty} ${unit} مردود · ${notes || "بدون توضیح تکمیلی"}`, user.id, user.displayName),
        d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
          SELECT 'NOT-' || lower(hex(randomblob(8))), 'ncr-created:' || ? || ':' || id, id, ?, ?, 'nonconformities'
          FROM factory_users WHERE is_active = 1 AND role_title LIKE '%سرپرست QC%'`).bind(ncrId,
            `عدم انطباق جدید ${ncrNo}`, `${productName} · Lot ${lotNumber || "—"} · ${rejectedQty} ${unit}`),
      );
    }
    await d1.batch(statements);
    return Response.json(await loadData(d1), { status: 201 });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت کنترل کیفیت انجام نشد." }, { status });
  }
}
