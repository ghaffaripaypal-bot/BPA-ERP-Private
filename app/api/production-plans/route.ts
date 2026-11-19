import {inputNumber} from '../../lib/locale-format.mjs';
import {createMonthlyPlanWithNotification,monthlyPlanRecipientError} from "../../lib/monthly-plan-notification.mjs";
import {canReadMonthlyPlan,canManageMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import {normalizeTextSql} from '../../lib/production-period.mjs';
import {planCalendarIssue} from '../../lib/factory-integrity.mjs';
import {productionPeriod} from '../../lib/production-period.mjs';
import { roleAllowsView } from "../../lib/role-policy.mjs";
import { getD1 } from "../../../db";
import { getRuntimeD1, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import { canViewProductionData, isProductionPlanner, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { writeAudit } from "../../../db/audit";

const createTableSql = `CREATE TABLE IF NOT EXISTS production_plans (
  id TEXT PRIMARY KEY NOT NULL,
  plan_code TEXT NOT NULL UNIQUE,
  plan_batch_code TEXT NOT NULL DEFAULT '',
  plan_month TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE RESTRICT,
  bom_revision_id TEXT NOT NULL DEFAULT '',
  bom_revision_no INTEGER NOT NULL DEFAULT 0,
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

const productIdRequired = "شناسه محصول الزامی است؛ فرم را تازه کنید و محصول را از فهرست انتخاب کنید.";
const productIdInvalid = "محصول انتخاب‌شده موجود و فعال نیست؛ فهرست محصولات را تازه کنید.";
async function selectedProduct(d1: D1Database, value: unknown) {
  if (typeof value !== 'string' || !value || value !== value.trim() || value.length > 120 || /[\x00-\x1f\x7f]/.test(value)) throw new Error(productIdRequired);
  const product = await d1.prepare('SELECT id,name FROM products WHERE id=? AND is_active=1').bind(value).first<{id:string;name:string}>();
  if (!product) throw new Error(productIdInvalid);
  return product;
}
function productGuard(d1: D1Database, product: {id:string;name:string}) {
  return d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM products WHERE id=? AND name=? AND is_active=1)
    THEN 1 ELSE json('MONTHLY_PRODUCT_CHANGED') END`).bind(product.id,product.name);
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(createTableSql),
    d1.prepare(createDateIndexSql),
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);
  const columns = await d1.prepare("PRAGMA table_info(production_plans)").all<{ name: string }>();
  if (!columns.results.some((column) => column.name === "plan_batch_code")) {
    await d1.prepare("ALTER TABLE production_plans ADD COLUMN plan_batch_code TEXT NOT NULL DEFAULT ''").run();
  }
  if (!columns.results.some((column) => column.name === "product_id")) {
    await d1.prepare("ALTER TABLE production_plans ADD COLUMN product_id TEXT REFERENCES products(id) ON DELETE RESTRICT").run();
  }
  return d1;
}

const selectFields = `SELECT id, plan_code as planCode, plan_batch_code as planBatchCode, plan_month as planMonth,
  product_name as productName, product_id as productId, bom_revision_id as bomRevisionId, bom_revision_no as bomRevisionNo, target_count as targetCount, start_date as startDate,
  due_date as dueDate, lot_number as lotNumber, priority, status, notes,
  created_by_user_id as createdByUserId, created_by_name as createdByName,
  created_at as createdAt,
  (SELECT COUNT(*) FROM production_orders o WHERE o.plan_id=production_plans.id AND o.status<>'cancelled') AS productionOrderCount
  FROM production_plans`;

const jalaliMonthNumbers: Record<string, string> = {
  "فروردین": "01", "اردیبهشت": "02", "خرداد": "03", "تیر": "04", "مرداد": "05", "شهریور": "06",
  "مهر": "07", "آبان": "08", "آذر": "09", "دی": "10", "بهمن": "11", "اسفند": "12",
};

function latinDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

/** کد ماهانه: AP + دو رقم سال شمسی + دو رقم ماه شمسی (نمونه: شهریور ۱۴۰۵ = AP0506). */
function monthlyPlanCode(planMonth: string) {
  const normalized = latinDigits(planMonth);
  const year = normalized.match(/1[34]\d{2}/)?.[0];
  const monthName = Object.keys(jalaliMonthNumbers).find((month) => normalized.includes(month));
  if (!year || !monthName) throw new Error("ماه و سال برنامه شمسی معتبر نیست.");
  return `AP${year.slice(-2)}${jalaliMonthNumbers[monthName]}`;
}

/**
 * یک ماه می‌تواند چند برنامه مستقل داشته باشد. برنامه نخست AP0506 است و
 * برنامه‌های بعدی همان ماه AP0506-2، AP0506-3 و … می‌شوند. برنامه بسته‌شده
 * فقط در آرشیو است و نباید ثبت برنامه جدید را متوقف کند.
 */
async function nextBatchCode(d1: D1Database, baseCode: string) {
  const stored = await d1.prepare(`SELECT DISTINCT plan_batch_code as batchCode
    FROM production_plans WHERE plan_batch_code = ? OR plan_batch_code GLOB ?`)
    .bind(baseCode, `${baseCode}-[0-9]*`).all<{ batchCode: string }>();
  let highest = 0;
  for (const row of stored.results) {
    if (row.batchCode === baseCode) { highest = Math.max(highest, 1); continue; }
    const suffix = Number(row.batchCode.slice(baseCode.length + 1));
    if (Number.isInteger(suffix) && suffix > 0) highest = Math.max(highest, suffix);
  }
  return highest === 0 ? baseCode : `${baseCode}-${highest + 1}`;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canReadMonthlyPlan(user) || !roleAllowsView(user.roleTitle, "plan") || !canViewProductionData(user)) return Response.json({ error: "مشاهده برنامه تولید برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = getRuntimeD1();
    const plans = await d1.prepare(`${selectFields} ORDER BY created_at DESC`).all();
    return Response.json({ plans: plans.results.map(p=>({...p,calendarIssue:planCalendarIssue(p)})) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    console.error("production-plans POST failed", error);
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json(
      { error: runtimeSchemaErrorMessage(error, "خطا در دریافت برنامه‌های تولید") },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canManageMonthlyPlan(user)) return Response.json({error:"ثبت و اصلاح برنامه ماهانه فقط برای میلاد زمانی مجاز است."},{status:403});
    const payload = (await request.json()) as Record<string, unknown>;
    const action = String(payload.action ?? "");
    await requireRolePermission(user, "plan", ["update","close","correct-batch-month"].includes(action) ? "edit" : "record");
    if (!isProductionPlanner(user)) return Response.json({ error: "ثبت و ویرایش برنامه تولید فقط برای مدیر تولید یا مسئول برنامه‌ریزی فعال است." }, { status: 403 });
    const text = (key: string) => String(payload[key] ?? "").trim();
    const d1 = getRuntimeD1();

    if(action==='correct-batch-month') {
      const batchCode=text('batchCode'),planMonth=text('planMonth'),reason=text('reason'),expectedMonth=text('expectedMonth');
      if(!batchCode||!reason||!expectedMonth)return Response.json({error:'برنامه، ماه قبلی و علت اصلاح الزامی است.'},{status:400});
      let period;try{period=productionPeriod(planMonth);}catch{return Response.json({error:'ماه اصلاح‌شده معتبر نیست.'},{status:400});}
      const before=await d1.prepare(`${selectFields} WHERE plan_batch_code=?`).bind(batchCode).all<Record<string,unknown>>();
      if(!before.results.length)return Response.json({error:'برنامهٔ ماهانه پیدا نشد.'},{status:404});
      if(before.results.some(p=>p.planMonth!==expectedMonth))return Response.json({error:'ماه برنامه هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
      if(before.results.some(p=>planCalendarIssue({...p,planMonth})))return Response.json({error:'ماه پیشنهادی با بازهٔ اجرای ردیف‌ها یکسان نیست؛ تاریخ‌ها را جداگانه با علت بررسی کنید.'},{status:400});
      const closed=await d1.prepare(`SELECT 1 FROM monthly_closings WHERE status='closed' AND ${normalizeTextSql("plan_month")} IN (?,?) LIMIT 1`).bind(latinDigits(expectedMonth),latinDigits(planMonth)).first();
      if(closed)return Response.json({error:'یکی از ماه‌ها بسته شده است؛ ابتدا با مجوز و ثبت علت بازگشایی کنید. تصویر ماه بسته بازنویسی نشد.'},{status:409});
      await d1.batch([
        d1.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM production_plans WHERE plan_batch_code=?)=?
          AND NOT EXISTS(SELECT 1 FROM production_plans WHERE plan_batch_code=? AND (plan_month<>? OR start_date<? OR due_date>=?))
          AND NOT EXISTS(SELECT 1 FROM monthly_closings WHERE status='closed' AND ${normalizeTextSql('plan_month')} IN (?,?))
          THEN 1 ELSE json('PLAN_MONTH_CONFLICT') END`).bind(batchCode,before.results.length,batchCode,expectedMonth,period.start,period.end,latinDigits(expectedMonth),latinDigits(planMonth)),
        d1.prepare("UPDATE production_plans SET plan_month=? WHERE plan_batch_code=? AND plan_month=?").bind(planMonth,batchCode,expectedMonth),
        d1.prepare(`INSERT INTO audit_events (id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
          VALUES (?,'ppc','correct_plan_month','production_plan_batch',?,?,?,?,?,?)`)
          .bind(`AUD-${crypto.randomUUID()}`,batchCode,`اصلاح ماه برنامه ${batchCode}: ${reason}`,JSON.stringify(before.results),JSON.stringify({planMonth,reason,ids:before.results.map(p=>p.id)}),user.id,user.displayName),
      ]);
      return Response.json({ok:true,batchCode,planMonth,changed:before.results.length});
    }

    if (payload.action === "close") {
      const planId = text("planId");
      if (!planId) return Response.json({ error: "برنامه برای بستن مشخص نشده است." }, { status: 400 });
      const before = await d1.prepare(`${selectFields} WHERE id = ?`).bind(planId).first<Record<string, unknown>>();
      if (!before) return Response.json({ error: "برنامه پیدا نشد." }, { status: 404 });
      await d1.prepare("UPDATE production_plans SET status = 'closed' WHERE id = ?").bind(planId).run();
      const plan = await d1.prepare(`${selectFields} WHERE id = ?`).bind(planId).first();
      await writeAudit(user, { area: "ppc", action: "close_plan", entityType: "production_plan", entityId: planId, summary: `برنامه ${String(before.planCode || "")} به‌صورت دستی بسته شد`, before, after: plan });
      return Response.json({ plan });
    }

    if (payload.action === "update") {
      const planId = text("planId");
      const before = await d1.prepare(`${selectFields} WHERE id = ?`).bind(planId).first<Record<string, unknown>>();
      if (!before) return Response.json({ error: "برنامه پیدا نشد." }, { status: 404 });
      if (String(before.status) !== "active") return Response.json({ error: "فقط برنامه فعال قابل اصلاح است." }, { status: 409 });
      const targetCount = Math.max(0, Math.trunc(inputNumber(payload.targetCount) || 0));
      if (targetCount <= 0 || !text("startDate") || !text("dueDate")) return Response.json({ error: "تعداد هدف و بازه برنامه الزامی است." }, { status: 400 });
      if (text("dueDate") < text("startDate")) return Response.json({ error: "تاریخ پایان نمی‌تواند قبل از شروع باشد." }, { status: 400 });
      const calendarIssue=planCalendarIssue({...before,startDate:text("startDate"),dueDate:text("dueDate")});
      if(calendarIssue)return Response.json({error:calendarIssue},{status:400});
      const update = d1.prepare(`UPDATE production_plans SET target_count = ?, start_date = ?, due_date = ?, lot_number = '', priority = ?, notes = ? WHERE id = ? AND status = 'active'
        AND ? >= (SELECT COALESCE(SUM(target_count), 0) FROM production_orders WHERE plan_id = ? AND status <> 'cancelled')`)
        .bind(targetCount, text("startDate"), text("dueDate"), text("priority") || "normal", text("notes"), planId, targetCount, planId);
      const tracksSupply = await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_supply_revision'").first();
      const updated = tracksSupply
        ? (await d1.batch([update, d1.prepare("UPDATE production_supply_revision SET revision=revision+1 WHERE id=1 AND changes()>0")]))[0]
        : await update.run();
      if (!updated.meta.changes) return Response.json({ error: "تعداد هدف نمی‌تواند از جمع دستورهای تخصیص‌یافته کمتر باشد؛ وضعیت برنامه را تازه‌سازی کنید." }, { status: 409 });
      const plan = await d1.prepare(`${selectFields} WHERE id = ?`).bind(planId).first();
      await writeAudit(user, { area: "ppc", action: "update_plan", entityType: "production_plan", entityId: planId, summary: `برنامه ${String(before.planCode || "")} اصلاح شد`, before, after: plan });
      return Response.json({ plan });
    }
    if (payload.action === "delete") return Response.json({ error: "برنامه دارای سابقه حذف نمی‌شود؛ آن را ببندید یا اصلاح کنید." }, { status: 403 });

    const lines = Array.isArray(payload.lines) ? payload.lines as Record<string, unknown>[] : [];
    if (payload.action === "create-batch") {
      if (!text("planMonth") || !text("startDate") || !text("dueDate") || !lines.length) return Response.json({ error: "ماه، بازه تاریخ و حداقل یک محصول الزامی است." }, { status: 400 });
      if (text("dueDate") < text("startDate")) return Response.json({ error: "تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد." }, { status: 400 });
      const calendarIssue=planCalendarIssue({planMonth:text("planMonth"),startDate:text("startDate"),dueDate:text("dueDate")});
      if(calendarIssue)return Response.json({error:calendarIssue},{status:400});
      const batchCode = await nextBatchCode(d1, monthlyPlanCode(text("planMonth")));
      const preparedLines = await Promise.all(lines.map(async (line) => ({
        product: await selectedProduct(d1,line.productId),
        targetCount: Math.max(0, Math.trunc(Number(line.targetCount) || 0)),
        priority: String(line.priority ?? "normal").trim() || "normal",
      })));
      if (preparedLines.some((line) => line.targetCount <= 0)) return Response.json({ error: "برای همه ردیف‌ها محصول و تعداد هدف را وارد کنید." }, { status: 400 });
      const createdIds = preparedLines.map((_, index) => `PLAN-${Date.now()}-${index + 1}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`);
      await createMonthlyPlanWithNotification(d1, [...preparedLines.map(line=>productGuard(d1,line.product)), ...preparedLines.map((line, index) => d1.prepare(`INSERT INTO production_plans (
        id, plan_code, plan_batch_code, plan_month, product_name, product_id, bom_revision_id, bom_revision_no, target_count, start_date, due_date,
        lot_number, priority, status, notes, created_by_user_id, created_by_name
      ) VALUES (?, ?, ?, ?, ?, ?, '', 0, ?, ?, ?, '', ?, 'active', ?, ?, ?)`).bind(
        createdIds[index], `${batchCode}-${String(index + 1).padStart(2, "0")}`, batchCode, text("planMonth"), line.product.name, line.product.id,
        line.targetCount, text("startDate"), text("dueDate"), line.priority, text("notes"), user.id, user.displayName,
      ))], {planId:createdIds[0],batchCode,planMonth:text("planMonth")});
      const plans = await d1.prepare(`${selectFields} WHERE plan_batch_code = ? ORDER BY plan_code`).bind(batchCode).all();
      return Response.json({ plans: plans.results, batchCode }, { status: 201 });
    }

    const targetCount = Math.max(0, Math.trunc(inputNumber(payload.targetCount) || 0));
    const product = await selectedProduct(d1,payload.productId);
    if (!text("planMonth") || targetCount <= 0 || !text("startDate") || !text("dueDate")) {
      return Response.json({ error: "ماه، محصول، تعداد هدف و تاریخ‌های برنامه الزامی است." }, { status: 400 });
    }
    if (text("dueDate") < text("startDate")) {
      return Response.json({ error: "تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد." }, { status: 400 });
    }
    const bomRevisionId = text("bomRevisionId");
    const bomRevisionNo = Math.max(0, Math.trunc(inputNumber(payload.bomRevisionNo) || 0));
    if (bomRevisionId || bomRevisionNo) {
      const revision = await d1.prepare(`SELECT r.id FROM bom_revisions r
        JOIN products p ON p.id = r.product_id WHERE r.id = ? AND r.revision_no = ? AND p.id = ? AND r.status IN ('active','available')`).bind(bomRevisionId, bomRevisionNo, product.id).first<{ id: string }>();
      if (!revision) return Response.json({ error: "نسخه BOM انتخاب‌شده معتبر نیست." }, { status: 400 });
    }

    const id = `PLAN-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const batchCode = await nextBatchCode(d1, monthlyPlanCode(text("planMonth")));
    const planCode = `${batchCode}-01`;
    const guards = [productGuard(d1,product)];
    if(bomRevisionId)guards.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM bom_revisions WHERE id=? AND revision_no=? AND product_id=? AND status IN ('active','available')) THEN 1 ELSE json('MONTHLY_PRODUCT_CHANGED') END`).bind(bomRevisionId,bomRevisionNo,product.id));
    await createMonthlyPlanWithNotification(d1, [...guards,d1.prepare(`INSERT INTO production_plans (
      id, plan_code, plan_batch_code, plan_month, product_name, product_id, bom_revision_id, bom_revision_no, target_count, start_date, due_date,
      lot_number, priority, status, notes, created_by_user_id, created_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`).bind(
      id,
      planCode,
      batchCode,
      text("planMonth"),
      product.name,
      product.id,
      bomRevisionId,
      bomRevisionNo,
      targetCount,
      text("startDate"),
      text("dueDate"),
      text("lotNumber"),
      text("priority") || "normal",
      text("notes"),
      user.id,
      user.displayName,
    )], {planId:id,batchCode,planMonth:text("planMonth")});

    const plan = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
    return Response.json({ plan }, { status: 201 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof Error && [productIdRequired,productIdInvalid].includes(error.message))return Response.json({error:error.message},{status:400});
    // SQLite json() raises "malformed JSON" for transactional guards.
    if(error instanceof Error && /MONTHLY_PRODUCT_CHANGED|malformed JSON/.test(error.message))return Response.json({error:'اطلاعات برنامه یا محصول هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
    if(error instanceof Error && error.message===monthlyPlanRecipientError)return Response.json({error:error.message},{status:409});
    if(error instanceof Error&&/^(?:ROLE_)?PERMISSION_DENIED$/.test(error.message))return Response.json({error:'مجوز این تغییر برنامه برای نقش شما فعال نیست.'},{status:403});
    if(error instanceof Error&&/PLAN_MONTH_CONFLICT/.test(error.message))return Response.json({error:'اطلاعات برنامه هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json(
      { error: runtimeSchemaErrorMessage(error, "خطا در ثبت برنامه تولید") },
      { status: 500 },
    );
  }
}
