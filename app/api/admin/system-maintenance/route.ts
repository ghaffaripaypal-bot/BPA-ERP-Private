import {canManageMonthlyPlan} from "../../../lib/monthly-plan-policy.mjs";
import {ensureMaintenanceResetTokenSchema,fingerprintGrew,operationalFingerprint,parseFingerprint,serializeFingerprint} from "../../../lib/maintenance-reset-snapshot.mjs";
import { getD1 } from "../../../../db";
import { writeAudit } from "../../../../db/audit";
import { hasRolePermission, requireSessionUser } from "../../../../db/auth";

const transactionTables = [
  "module_records", "production_plans", "production_orders", "workflow_records",
  "cleanroom_material_requests", "cleanroom_material_request_lines", "cleanroom_material_request_history", "assembly_consumptions",
  "packaging_batches", "packaging_consumptions", "sterile_dispatches",
  "inventory_items", "inventory_movements", "stock_reservations",
  "purchase_receipt_lines", "purchase_receipts", "purchase_shortage_claims", "purchase_request_sources", "purchase_requests", "purchase_request_history", "warehouse_transfers", "quality_releases",
  "qc_inspections", "qc_inspection_results", "qc_manual_trace_forms", "qc_product_report_inspections", "qc_product_reports", "quality_nonconformities", "quality_nonconformity_history",
  "monthly_closings", "monthly_closing_history", "inventory_counts", "inventory_count_lines", "inventory_count_history",
  "user_notifications", "form_corrections", "injection_weekly_plans", "injection_material_requests",
  "conversation_messages", "conversation_members", "conversations",
  "attendance_records", "personnel_leaves", "payroll_entries", "finance_transaction_cancellations", "finance_transactions",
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
    const tableCounts = await counts(d1);
    if (url.searchParams.get("action") !== "backup") return Response.json({ counts: tableCounts, total: tableCounts.reduce((sum, row) => sum + row.total, 0) });
    const tables = await existingTables(d1);
    const results: Array<{ results: unknown[] }> = [];
    for (const table of tables) results.push(await d1.prepare(`SELECT * FROM ${table}`).all());
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    const fingerprint = await operationalFingerprint(d1, tables);
    await d1.prepare(`INSERT INTO maintenance_reset_tokens (id, token_hash, requested_by_user_id, expires_at, snapshot_json)
      VALUES (?, ?, ?, datetime('now', '+30 minutes'), ?)`).bind(`RST-${crypto.randomUUID()}`, await digest(token), user.id, serializeFingerprint(fingerprint)).run();
    const data = Object.fromEntries(tables.map((table, index) => [table, results[index].results || []]));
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
    const tablesNow = await existingTables(d1);
    const current = await operationalFingerprint(d1, tablesNow);
    const previous = parseFingerprint(stored.snapshotJson);
    if (!previous.length || fingerprintGrew(previous, current)) return Response.json({ error: "از زمان تهیه نسخه ایمنی، داده عملیاتی جدید ثبت شده است؛ ابتدا دوباره پشتیبان بگیرید." }, { status: 409 });
    const before = await counts(d1);
    const tables = await existingTables(d1);
    // Cancellation history and its original rows are one reset unit even if other
    // reset groups use separate batches. No ordinary finance action reaches this.
    const financeTables=tables.filter(table=>['finance_transactions','finance_transaction_cancellations'].includes(table));
    if(financeTables.includes('finance_transactions')&&!moduleReceiptSchema){
      const sidecar=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='finance_transaction_cancellations'").first();
      await d1.batch([...(sidecar?[d1.prepare('DELETE FROM finance_transaction_cancellations')]:[]),d1.prepare('DELETE FROM finance_transactions')]);
    }
    // Purchase receipt trace and its physical stock/MOV must survive or reset
    // together, including failure in a later operational delete. Keep every
    // nonfinance dependency in one atomic batch; finance retains its own pair.
    // With module history installed every reset delete shares the module fence,
    // including finance; a late QC/brand receipt must leave the entire reset intact.
    const otherTables=tables.filter(table=>moduleReceiptSchema||!financeTables.includes(table));
    const childrenFirst=['purchase_receipt_lines','finance_transaction_cancellations'];
    const receiptFirst=[...otherTables.filter(table=>childrenFirst.includes(table)),...otherTables.filter(table=>!childrenFirst.includes(table))];
    if(receiptFirst.length)try{await d1.batch([
      // Recheck under the same write transaction: QC and brand rows have no
      // foreign key to module_records, so FK checks alone cannot fence a race.
      ...(moduleReceiptSchema?[d1.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM assembly_module_receipts) AND NOT EXISTS(SELECT 1 FROM assembly_module_trace_pairs) AND NOT EXISTS(SELECT 1 FROM assembly_module_brand_marks) THEN 1 ELSE json('ASSEMBLY_MODULE_RESET_CONFLICT') END")]:[]),
      d1.prepare('PRAGMA defer_foreign_keys = ON'),
      ...receiptFirst.map(table=>d1.prepare(`DELETE FROM ${table}`)),
      d1.prepare("SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check) THEN 1 ELSE json('RESET_FOREIGN_KEY_CONFLICT') END"),
    ]);}catch(error){
      // SQLite reports the fail-closed expression as malformed JSON. After the
      // atomic rollback, distinguish a newly arrived module receipt for the UI.
      if(moduleReceiptSchema&&(await d1.prepare('SELECT 1 FROM assembly_module_receipts LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_trace_pairs LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_brand_marks LIMIT 1').first()))return Response.json({error:'رسید یا ردیابی ماژول هم‌زمان ثبت شد؛ پاک‌سازی انجام نشد. دوباره وضعیت را بررسی کنید.'},{status:409});
      throw error;
    }
    await d1.prepare("UPDATE maintenance_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?").bind(stored.id).run();
    await writeAudit(user, { area: "system", action: "go_live_reset", entityType: "system", summary: "داده‌های آزمایشی پس از تهیه پشتیبان پاک‌سازی شد", before, after: { preserved: ["users", "roles", "warehouses", "products", "BOM", "QC templates", "inventory catalog"] } });
    return Response.json({ reset: true, deleted: before.reduce((sum, row) => sum + row.total, 0) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "پاک‌سازی داده‌های تست انجام نشد." }, { status });
  }
}
