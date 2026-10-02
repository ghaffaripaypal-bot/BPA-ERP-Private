import { getD1 } from "../../../db";
import { isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { isQaOwner } from "../../lib/qa-role.mjs";
import { writeAudit } from "../../../db/audit";
import {injectionExecutorUserId} from "../../lib/injection-workflow-policy.mjs";
import {assignmentStatements,injectionStageNotices} from "../../lib/assigned-notifications.mjs";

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

const canAnnounce = (user: Awaited<ReturnType<typeof requireSessionUser>>) => isProductionManager(user) || user.id === "usr-vahedi";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user,"injection-plan","view");
    const d1=await ensureSchema();
    if (!canAnnounce(user) && user.id!=="usr-yazdan" && !user.roleTitle.includes("تزریق") && user.id!==await injectionExecutorUserId(d1)) return Response.json({error:"مجوز مشاهده برنامه تزریق ندارید."},{status:403});
    const url = new URL(request.url);
    const cursorText = url.searchParams.get("cursor");
    let cursor: [string, string] | null = null;
    if (cursorText) {
      try {
        const parsed: unknown = JSON.parse(cursorText);
        if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(value => typeof value === "string" && value.length > 0 && value.length <= 100)) cursor = parsed as [string, string];
      } catch { /* Return a validation error below. */ }
      if (!cursor) return Response.json({error:"نشانی صفحهٔ برنامه‌ها نامعتبر است."},{status:400});
    }
    const requestedSize = Number(url.searchParams.get("pageSize") || 100);
    const pageSize = Number.isInteger(requestedSize) ? Math.max(20, Math.min(requestedSize, 200)) : 100;
    const filters = canAnnounce(user) || user.id === "usr-yazdan" ? [] : ["status IN ('approved','in_progress','completed')"];
    const values: (string | number)[] = [];
    if (cursor) { filters.push("(created_at < ? OR (created_at = ? AND id < ?))"); values.push(cursor[0], cursor[0], cursor[1]); }
    const where = filters.length ? ` WHERE ${filters.join(" AND ")}` : "";
    const plans = await d1.prepare(`${selectFields}${where} ORDER BY created_at DESC, id DESC LIMIT ?`).bind(...values,pageSize+1).all<{id:string;createdAt:string}>();
    const visible = plans.results.slice(0,pageSize);
    const last = visible.at(-1);
    const nextCursor = plans.results.length > pageSize && last ? JSON.stringify([last.createdAt,last.id]) : null;
    return Response.json({plans:visible,nextCursor});
  }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "دریافت برنامه تزریق انجام نشد." }, { status: error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message==='ROLE_PERMISSION_DENIED'?403:500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const text = (key: string) => String(payload[key] ?? "").trim();
    const action = text("action") || "create";
    if(!['create','update','submit','approve','start','complete'].includes(action))return Response.json({error:"عملیات نامعتبر است."},{status:400});
    if(['submit','approve','start','complete'].includes(action)) {
      await requireRolePermission(user,"injection-plan",action==='approve'?'approve':'record');
      const d1=await ensureSchema();
      if(!isQaOwner(user) && (action==='approve' ? user.id!=='usr-yazdan' : action==='submit' ? !canAnnounce(user) : user.id!==await injectionExecutorUserId(d1)))return Response.json({error:"این مرحله برای حساب شما مجاز نیست؛ حساب فعال و یکتای محمد عارف‌نیا برای اجرا لازم است."},{status:403});
      const before=await d1.prepare(`${selectFields} WHERE id=?`).bind(text('id')).first<Record<string,unknown>>();
      if(!before)return Response.json({error:"برنامه پیدا نشد."},{status:404});
      if(action==='submit' && !isProductionManager(user) && before.announcedByUserId!==user.id)return Response.json({error:"فقط ثبت‌کننده می‌تواند برنامه را ارسال کند."},{status:403});
      const transitions:Record<string,{from:string[];to:string}>={submit:{from:['draft'],to:'pending_approval'},approve:{from:['pending_approval','announced'],to:'approved'},start:{from:['approved'],to:'in_progress'},complete:{from:['in_progress'],to:'completed'}};
      const step=transitions[action];
      if(!step.from.includes(String(before.status)))return Response.json({error:"وضعیت برنامه برای این عملیات معتبر نیست؛ صفحه را تازه کنید."},{status:409});
      const notices=injectionStageNotices({action,id:text('id'),partName:String(before.partName||''),creatorId:String(before.announcedByUserId||''),executorId:action==='approve'?await injectionExecutorUserId(d1):null});
      await d1.batch([
        d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM injection_weekly_plans WHERE id=? AND status=?) THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END").bind(text('id'),before.status),
        d1.prepare('UPDATE injection_weekly_plans SET status=?,updated_by_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(step.to,user.displayName,text('id')),
        d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
          VALUES(?,'injection',?,'injection_weekly_plan',?,?,?,?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,action,text('id'),`وضعیت برنامه: ${before.status} → ${step.to}`,JSON.stringify({status:before.status}),JSON.stringify({status:step.to}),user.id,user.displayName),
        ...assignmentStatements(d1,notices),
      ]);
      return GET(request);
    }
    await requireRolePermission(user,"injection-plan",action==='update'?'edit':'record');
    if(!canAnnounce(user))return Response.json({error:"ثبت برنامه فقط برای واحدی و مدیر تولید فعال است."},{status:403});
    const targetCount = Number(payload.targetCount);
    const replacementTargetCount = Number(payload.replacementTargetCount || 0);
    if(!Number.isSafeInteger(targetCount)||targetCount<=0||!Number.isSafeInteger(replacementTargetCount)||replacementTargetCount<0)return Response.json({error:"تعداد هدف باید عدد صحیح معتبر باشد."},{status:400});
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
      if(!['draft','pending_approval','announced'].includes(String(before.status)))return Response.json({error:"برنامه تأییدشده یا در حال اجرا قابل ویرایش نیست؛ برنامه جدید ثبت کنید."},{status:409});
      if (!isProductionManager(user) && String(before.announcedByUserId) !== user.id) return Response.json({ error: "فقط ثبت‌کننده یا مدیر تولید می‌تواند این ردیف را اصلاح کند." }, { status: 403 });
      if (!text("editComment")) return Response.json({ error: "علت ویرایش برای ثبت در سابقه الزامی است." }, { status: 400 });
      await d1.prepare(`UPDATE injection_weekly_plans SET week_label = ?, product_name = ?, target_count = ?, machine_code = ?, replacement_mold_code = ?, replacement_target_count = ?, replacement_material_name = ?, replacement_color_name = ?, mold_code = ?, part_name = ?, start_date = ?, end_date = ?, material_name = ?, color_name = ?, protocol_notes = ?, notes = ?, updated_by_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('draft','pending_approval','announced')`)
        .bind(text("weekLabel"), text("productName"), targetCount, text("machineCode"), text("replacementMoldCode"), replacementTargetCount, text("replacementMaterialName"), text("replacementColorName"), text("moldCode"), text("partName"), text("startDate"), text("endDate"), text("materialName"), text("colorName"), text("protocolNotes"), text("notes"), user.displayName, id).run();
      const after = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
      await writeAudit(user, { area: "injection", action: "update_weekly_plan", entityType: "injection_weekly_plan", entityId: id, summary: `برنامه تزریق ${text("partName")} اصلاح شد: ${text("editComment")}`, before, after });
      const plans = await d1.prepare(`${selectFields} ORDER BY created_at DESC LIMIT 150`).all();
      return Response.json({ plans: plans.results });
    }
    const planId=`IWP-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
    await d1.batch([d1.prepare(`INSERT INTO injection_weekly_plans (id, week_label, plan_id, product_name, target_count, machine_code, replacement_mold_code, replacement_target_count, replacement_material_name, replacement_color_name, mold_code, part_name, start_date, end_date, material_name, color_name, protocol_notes, status, notes, announced_by_user_id, announced_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(planId, text("weekLabel"), text("planId"), text("productName"), targetCount, text("machineCode"), text("replacementMoldCode"), replacementTargetCount, text("replacementMaterialName"), text("replacementColorName"), text("moldCode"), text("partName"), text("startDate"), text("endDate"), text("materialName"), text("colorName"), text("protocolNotes"),payload.saveDraft===true?'draft':'pending_approval', text("notes"), user.id, user.displayName),
      ...assignmentStatements(d1,payload.saveDraft===true?[]:injectionStageNotices({action:'submit',id:planId,partName:text('partName')}))]);
    const plans = await d1.prepare(`${selectFields} ORDER BY created_at DESC LIMIT 150`).all();
    return Response.json({ plans: plans.results }, { status: 201 });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "اعلام برنامه تزریق انجام نشد." }, { status: error instanceof Error && error.message==='AUTH_REQUIRED'?401:error instanceof Error && error.message==='ROLE_PERMISSION_DENIED'?403:error instanceof Error && error.message.includes('INJECTION_PLAN_CONFLICT')?409:500 }); }
}
