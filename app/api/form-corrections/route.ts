import { getD1 } from "../../../db";
import { canViewManagementReports, isProductionManager, requireSessionUser } from "../../../db/auth";

const allowedSourceTypes = new Set(["module", "workflow"]);
const asText = (payload: Record<string, unknown>, key: string) => String(payload[key] ?? "").trim();

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare("CREATE TABLE IF NOT EXISTS form_corrections (id TEXT PRIMARY KEY NOT NULL, source_type TEXT NOT NULL, source_id TEXT NOT NULL, reason TEXT NOT NULL, correction_data TEXT NOT NULL DEFAULT '{}', created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_form_corrections_source ON form_corrections(source_type, source_id, created_at DESC)"),
  ]);
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const d1 = await ensureSchema();
    const query=new URL(request.url).searchParams;
    if(query.has("sourceType") || query.has("sourceId")) {
      const sourceType=query.get("sourceType") || "", sourceId=query.get("sourceId")?.trim() || "";
      if(!allowedSourceTypes.has(sourceType) || !sourceId) return Response.json({error:"فرم مرجع معتبر نیست."},{status:400});
      const manager=canViewManagementReports(user);
      const statement=d1.prepare(`SELECT id, source_type as sourceType, source_id as sourceId, reason,
        correction_data as correctionData, created_by_name as createdByName, created_at as createdAt
        FROM form_corrections WHERE source_type=? AND source_id=? ${manager?"":"AND created_by_user_id=?"}
        ORDER BY created_at DESC,id DESC`);
      const rows=await statement.bind(sourceType,sourceId,...(manager?[]:[user.id])).all();
      return Response.json({corrections:rows.results},{headers:{"Cache-Control":"private, no-store"}});
    }
    const rows = canViewManagementReports(user)
      ? await d1.prepare("SELECT id, source_type as sourceType, source_id as sourceId, reason, correction_data as correctionData, created_by_name as createdByName, created_at as createdAt FROM form_corrections ORDER BY created_at DESC LIMIT 250").all()
      : await d1.prepare("SELECT id, source_type as sourceType, source_id as sourceId, reason, correction_data as correctionData, created_by_name as createdByName, created_at as createdAt FROM form_corrections WHERE created_by_user_id = ? ORDER BY created_at DESC LIMIT 100").bind(user.id).all();
    return Response.json({ corrections: rows.results });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403}); return Response.json({ error: error instanceof Error ? error.message : "دریافت اصلاحیه‌ها انجام نشد." }, { status: error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const sourceType = asText(payload, "sourceType"); const sourceId = asText(payload, "sourceId"); const reason = asText(payload, "reason");
    if (!allowedSourceTypes.has(sourceType) || !sourceId || !reason) return Response.json({ error: "فرم مرجع و علت اصلاح الزامی است." }, { status: 400 });
    const d1 = await ensureSchema();
    const table = sourceType === "module" ? "module_records" : "workflow_records";
    const original = await d1.prepare(`SELECT ${sourceType==='module'?'operator_user_id':'created_by_user_id'} as createdByUserId FROM ${table} WHERE id = ?`).bind(sourceId).first<{ createdByUserId: string }>();
    if (!original) return Response.json({ error: "فرم مرجع پیدا نشد." }, { status: 404 });
    const isManager = isProductionManager(user);
    if (!isManager && original.createdByUserId !== user.id) return Response.json({ error: "فقط ثبت‌کننده فرم یا مدیر تولید می‌تواند اصلاحیه ثبت کند." }, { status: 403 });
    const correctionData = typeof payload.correctionData === "object" && payload.correctionData ? JSON.stringify(payload.correctionData) : "{}";
    await d1.prepare("INSERT INTO form_corrections (id, source_type, source_id, reason, correction_data, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(`COR-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, sourceType, sourceId, reason, correctionData, user.id, user.displayName).run();
    const rows = canViewManagementReports(user)
      ? await d1.prepare("SELECT id, source_type as sourceType, source_id as sourceId, reason, correction_data as correctionData, created_by_name as createdByName, created_at as createdAt FROM form_corrections ORDER BY created_at DESC LIMIT 250").all()
      : await d1.prepare("SELECT id, source_type as sourceType, source_id as sourceId, reason, correction_data as correctionData, created_by_name as createdByName, created_at as createdAt FROM form_corrections WHERE created_by_user_id = ? ORDER BY created_at DESC LIMIT 100").bind(user.id).all();
    return Response.json({ corrections: rows.results }, { status: 201 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 }); return Response.json({ error: error instanceof Error ? error.message : "ثبت اصلاحیه انجام نشد." }, { status: 500 }); }
}
