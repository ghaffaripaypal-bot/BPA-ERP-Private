import {canManageMonthlyPlan} from "../../../lib/monthly-plan-policy.mjs";
import {ensureMaintenanceResetTokenSchema,installResetFences,resetSeal} from "../../../lib/maintenance-reset-snapshot.mjs";
import { getD1 } from "../../../../db";
import { ensureAuditSchema, prepareAudit } from "../../../../db/audit";
import { hasRolePermission, requireSessionUser } from "../../../../db/auth";

const transactionTables = [
  "module_records", "production_plans", "production_orders", "workflow_records",
  "cleanroom_material_requests", "cleanroom_material_request_lines", "cleanroom_material_request_history", "assembly_consumptions",
  "packaging_batches", "packaging_consumptions", "sterile_dispatches",
  "inventory_items", "inventory_movements", "stock_reservations",
  "purchase_receipt_lines", "purchase_receipts", "purchase_shortage_claims", "purchase_request_sources", "purchase_requests", "purchase_request_history", "warehouse_transfers", "quality_releases",
  "qc_inspections", "qc_inspection_results", "qc_manual_trace_forms", "qc_product_report_inspections", "qc_product_reports", "quality_nonconformities", "quality_nonconformity_history",
  "monthly_closings", "monthly_closing_history", "inventory_counts", "inventory_count_lines", "inventory_count_history",
  "user_notifications", "form_corrections", "injection_softener_deliveries", "injection_weekly_plans", "injection_material_requests",
  "conversation_messages", "conversation_members", "conversations",
  "attendance_records", "personnel_leaves", "payroll_overtime_sources", "payroll_entries", "finance_transaction_cancellations", "finance_transactions",
] as const;

async function ensureSchema() {
  return ensureMaintenanceResetTokenSchema(getD1());
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function existingTables(d1: D1Database) {
  const rows = await d1.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all<{ name: string }>();
  const names = new Set(rows.results.map((row) => row.name));
  return transactionTables.filter((table) => names.has(table));
}

async function counts(d1: D1Database) {
  const tables = await existingTables(d1);
  const rows: Array<{ table: string; total: number }> = [];
  for (const table of tables) {
    const result = await d1.prepare(`SELECT COUNT(*) as total FROM ${table}`).first<{ total?: number }>();
    rows.push({ table, total: Number(result?.total || 0) });
  }
  return rows;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "backup", "record")) return Response.json({ error: "اجازه تهیه نسخه ایمنی برای نقش شما فعال نیست." }, { status: 403 });
    const url = new URL(request.url);
    if(url.searchParams.get("action")==="backup" && !canManageMonthlyPlan(user)) return Response.json({error:"دسترسی به پشتیبان کامل برنامه ماهانه مجاز نیست."},{status:403});
    const d1 = await ensureSchema();
    if (url.searchParams.get("action") !== "backup") {
      const tableCounts = await counts(d1);
      return Response.json({ counts: tableCounts, total: tableCounts.reduce((sum, row) => sum + row.total, 0) });
    }
    const tables = await existingTables(d1);
    await installResetFences(d1,tables);
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    const tokenId = `RST-${crypto.randomUUID()}`, seal = resetSeal(tables);
    await d1.prepare(`INSERT INTO maintenance_reset_tokens (id, token_hash, requested_by_user_id, expires_at, snapshot_json)
      VALUES (?, ?, ?, datetime('now', '+30 minutes'), ?)`).bind(tokenId, await digest(token), user.id, seal).run();
    const data: Record<string,unknown[]> = {};
    for(const table of tables)data[table]=(await d1.prepare(`SELECT * FROM ${table}`).all()).results;
    if(!await d1.prepare('SELECT 1 FROM maintenance_reset_tokens WHERE id=? AND snapshot_json=?').bind(tokenId,seal).first())
      return Response.json({error:"داده‌ها هنگام تهیه نسخه ایمنی تغییر کردند؛ دوباره پشتیبان بگیرید."},{status:409});
    const tableCounts=tables.map(table=>({table,total:data[table].length}));
    return Response.json({
      backup: { system: "BPA ERP", exportedAt: new Date().toISOString(), exportedBy: user.displayName, schemaVersion: 34, data },
      resetToken: token, counts: tableCounts,
    });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "تهیه پشتیبان انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "backup", "approve")) return Response.json({ error: "اجازه پاک‌سازی داده‌های عملیاتی برای نقش شما فعال نیست." }, { status: 403 });
    if(!canManageMonthlyPlan(user)) return Response.json({error:"پاک‌سازی داده برنامه ماهانه فقط برای میلاد زمانی مجاز است."},{status:403});
    const payload = await request.json() as Record<string, unknown>;
    if (String(payload.confirmation || "").trim() !== "شروع واقعی BPA") return Response.json({ error: "عبارت تأیید دقیق وارد نشده است." }, { status: 400 });
    const token = String(payload.resetToken || "").trim();
    if (!token) return Response.json({ error: "ابتدا فایل پشتیبان را دریافت کنید." }, { status: 400 });
    const d1 = await ensureSchema();
    const moduleReceiptSchema=await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assembly_module_receipts'").first();
    if(moduleReceiptSchema&&(await d1.prepare('SELECT 1 FROM assembly_module_receipts LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_trace_pairs LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_brand_marks LIMIT 1').first()))return Response.json({error:'رسید مصرف مستقیم و ردیابی ماژول وجود دارد؛ پاک‌سازی عمومی این سوابق و موجودی مجاز نیست.'},{status:409});
    const stored = await d1.prepare(`SELECT id, snapshot_json AS snapshotJson FROM maintenance_reset_tokens WHERE token_hash = ? AND requested_by_user_id = ?
      AND used_at = '' AND expires_at > CURRENT_TIMESTAMP LIMIT 1`).bind(await digest(token), user.id).first() as { id: string; snapshotJson?: string } | null;
    if (!stored) return Response.json({ error: "مجوز پاک‌سازی منقضی یا قبلاً استفاده شده است؛ دوباره پشتیبان بگیرید." }, { status: 400 });
    const tables = await existingTables(d1);
    const seal=resetSeal(tables);
    const conflict=()=>Response.json({error:"از زمان تهیه نسخه ایمنی، داده عملیاتی تغییر کرده است؛ دوباره پشتیبان بگیرید."},{status:409});
    if(stored.snapshotJson!==seal)return conflict();
    const before = await counts(d1);
    const childrenFirst=['purchase_receipt_lines','finance_transaction_cancellations'];
    const receiptFirst=[...tables.filter(table=>childrenFirst.includes(table)),...tables.filter(table=>!childrenFirst.includes(table))];
    await ensureAuditSchema();
    try{await d1.batch([
      d1.prepare("UPDATE maintenance_reset_tokens SET used_at=CURRENT_TIMESTAMP WHERE id=? AND requested_by_user_id=? AND snapshot_json=? AND used_at='' AND expires_at>CURRENT_TIMESTAMP").bind(stored.id,user.id,seal),
      d1.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json('RESET_SNAPSHOT_CONFLICT') END"),
      // Recheck under the same write transaction: QC and brand rows have no
      // foreign key to module_records, so FK checks alone cannot fence a race.
      ...(moduleReceiptSchema?[d1.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM assembly_module_receipts) AND NOT EXISTS(SELECT 1 FROM assembly_module_trace_pairs) AND NOT EXISTS(SELECT 1 FROM assembly_module_brand_marks) THEN 1 ELSE json('ASSEMBLY_MODULE_RESET_CONFLICT') END")]:[]),
      d1.prepare('PRAGMA defer_foreign_keys = ON'),
      ...receiptFirst.map(table=>d1.prepare(`DELETE FROM ${table}`)),
      d1.prepare("SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check) THEN 1 ELSE json('RESET_FOREIGN_KEY_CONFLICT') END"),
      prepareAudit(d1,user, { area: "system", action: "go_live_reset", entityType: "system", summary: "داده‌های آزمایشی پس از تهیه پشتیبان پاک‌سازی شد", before, after: { preserved: ["users", "roles", "warehouses", "products", "BOM", "QC templates", "inventory catalog"] } }),
    ]);}catch(error){
      if(!await d1.prepare("SELECT 1 FROM maintenance_reset_tokens WHERE id=? AND snapshot_json=? AND used_at='' AND expires_at>CURRENT_TIMESTAMP").bind(stored.id,seal).first())return conflict();
      // SQLite reports the fail-closed expression as malformed JSON. After the
      // atomic rollback, distinguish a newly arrived module receipt for the UI.
      if(moduleReceiptSchema&&(await d1.prepare('SELECT 1 FROM assembly_module_receipts LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_trace_pairs LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_brand_marks LIMIT 1').first()))return Response.json({error:'رسید یا ردیابی ماژول هم‌زمان ثبت شد؛ پاک‌سازی انجام نشد. دوباره وضعیت را بررسی کنید.'},{status:409});
      throw error;
    }

    return Response.json({ reset: true, deleted: before.reduce((sum, row) => sum + row.total, 0) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "پاک‌سازی داده‌های تست انجام نشد." }, { status });
  }
}
