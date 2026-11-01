import { getRuntimeD1, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import { AuthUser, isProductionManager, requireSessionUser } from "../../../db/auth";
import { isQaOwner } from "../../lib/qa-role.mjs";

const ncrFields = `SELECT n.id, n.ncr_no as ncrNo, n.inspection_id as inspectionId,
  n.source_release_id as sourceReleaseId, n.product_name as productName, n.lot_number as lotNumber,
  n.source_type as sourceType, n.unit, n.rejected_qty as rejectedQty, n.status, n.disposition,
  n.reason, n.assigned_to_user_id as assignedToUserId, n.assigned_to_name as assignedToName,
  n.due_date as dueDate, n.disposition_notes as dispositionNotes, n.followup_release_id as followupReleaseId,
  n.created_by_name as createdByName, n.created_at as createdAt, n.updated_at as updatedAt,
  n.closed_by_name as closedByName, n.closed_at as closedAt FROM quality_nonconformities n`;

function canView(user: AuthUser) {
  return isProductionManager(user) || /QC|سرپرست تولید|کمک.?سرپرست تولید|تزریق|انبار/.test(user.roleTitle);
}
function canDisposition(user: AuthUser) { return user.roleTitle.includes("سرپرست QC") || isQaOwner(user); }
function canCompleteRework(user: AuthUser, assignedToUserId: string) {
  return user.id === assignedToUserId || /سرپرست تولید|کمک.?سرپرست تولید|سرپرست تزریق/.test(user.roleTitle) || isQaOwner(user);
}
function text(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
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
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_status_created ON quality_nonconformities(status, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_release ON quality_nonconformities(source_release_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_followup_release ON quality_nonconformities(followup_release_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_ncr_history_ncr_created ON quality_nonconformity_history(ncr_id, created_at DESC)"),
  ]);
  return d1;
}

async function loadData(d1: D1Database, user: AuthUser, focusId = "") {
  const [ncrs, history, people, warehouses] = await Promise.all([
    d1.prepare(`${ncrFields} ORDER BY CASE WHEN n.id=? THEN 0 ELSE 1 END, n.created_at DESC LIMIT 300`).bind(focusId).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, ncr_id as ncrId, action, detail, created_by_name as createdByName,
      created_at as createdAt FROM quality_nonconformity_history ORDER BY created_at DESC`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, display_name as displayName, role_title as roleTitle FROM factory_users
      WHERE is_active = 1 AND (role_title LIKE '%تولید%' OR role_title LIKE '%تزریق%') ORDER BY display_name`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, code, name FROM warehouses WHERE is_active = 1 AND code IN ('WH-SCRAP','WH-MILL') ORDER BY code`).all<Record<string, unknown>>(),
  ]);
  const grouped = new Map<string, Record<string, unknown>[]>();
  for (const row of history.results) grouped.set(String(row.ncrId), [...(grouped.get(String(row.ncrId)) || []), row]);
  return {
    ncrs: ncrs.results.map((row) => ({ ...row, history: grouped.get(String(row.id)) || [] })),
    people: people.results, warehouses: warehouses.results,
    permissions: { canDisposition: canDisposition(user), currentUserId: user.id,
      canCompleteAny: /سرپرست تولید|کمک.?سرپرست تولید|سرپرست تزریق/.test(user.roleTitle) || isQaOwner(user) },
  };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canView(user)) return Response.json({ error: "دسترسی مشاهده عدم انطباق برای شما فعال نیست." }, { status: 403 });
    const query=new URL(request.url).searchParams;
    if(query.get('report')==='1'){
      const {readReportPage}=await import('../../lib/report-page.mjs');
      const page=await readReportPage(await ensureSchema(),`SELECT id,product_name AS productName,status,created_at AS createdAt,created_at AS pageAt FROM quality_nonconformities`,'created_at',query,['createdAt']);
      return Response.json({ncrs:page.rows,nextCursor:page.nextCursor});
    }
    return Response.json(await loadData(await ensureSchema(), user,(new URL(request.url).searchParams.get("focus")||"").slice(0,120)));
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : runtimeSchemaErrorMessage(error, "دریافت عدم انطباق‌ها انجام نشد.") }, { status: unauthorized ? 401 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request); const payload = await request.json() as Record<string, unknown>;
    const d1 = getRuntimeD1(); const action = text(payload, "action"); const id = text(payload, "id");
    const current = id ? await d1.prepare(`${ncrFields} WHERE n.id = ?`).bind(id).first<{
      id: string; ncrNo: string; sourceReleaseId: string; sourceType: string; productName: string; lotNumber: string;
      unit: string; rejectedQty: number; status: string; assignedToUserId: string;
    }>() : null;
    if (!current) return Response.json({ error: "عدم انطباق پیدا نشد." }, { status: 404 });

    if (action === "set-disposition") {
      if (!canDisposition(user)) return Response.json({ error: "تعیین تکلیف فقط برای سرپرست QC فعال است." }, { status: 403 });
      if (!["awaiting_disposition", "quarantined", "reopened"].includes(current.status)) return Response.json({ error: "این عدم انطباق در مرحله تعیین تکلیف نیست." }, { status: 400 });
      const disposition = text(payload, "disposition"); const reason = text(payload, "reason"); const notes = text(payload, "notes");
      if (!reason || !["quarantine", "rework", "scrap", "mill"].includes(disposition)) return Response.json({ error: "نوع تعیین تکلیف و علت الزامی است." }, { status: 400 });
      const statements: D1PreparedStatement[] = [];
      let assignedToUserId = ""; let assignedToName = ""; let followupReleaseId = ""; let status = "quarantined";
      if (disposition === "rework") {
        if (current.sourceType === "incoming" || current.sourceType.startsWith("injection")) return Response.json({ error: "اقلام ورودی و قطعات تزریقی مسیر اصلاح ندارند؛ فقط قرنطینه یا ضایعات/آسیاب مجاز است." }, { status: 400 });
        assignedToUserId = text(payload, "assignedToUserId");
        const assignee = await d1.prepare("SELECT display_name as displayName FROM factory_users WHERE id = ? AND is_active = 1").bind(assignedToUserId).first<{ displayName: string }>();
        if (!assignee) return Response.json({ error: "مسئول اصلاح را انتخاب کنید." }, { status: 400 });
        assignedToName = assignee.displayName; status = "rework_assigned";
      } else if (disposition === "scrap" || disposition === "mill") {
        if (disposition === "mill" && !current.sourceType.startsWith("injection")) return Response.json({ error: "انبار آسیاب فقط برای ضایعات تزریق قابل انتخاب است." }, { status: 400 });
        const code = disposition === "mill" ? "WH-MILL" : "WH-SCRAP";
        const warehouse = await d1.prepare("SELECT id, name FROM warehouses WHERE code = ? AND is_active = 1").bind(code).first<{ id: string; name: string }>();
        if (!warehouse) return Response.json({ error: `انبار مقصد ${disposition === "mill" ? "آسیاب" : "ضایعات"} تعریف نشده است.` }, { status: 400 });
        followupReleaseId = `QREL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const releaseNo = `QR-${String(Date.now()).slice(-9)}`;
        statements.push(d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id,
          target_warehouse_id, item_name, unit, quantity, lot_number, status, qc_by_user_id, qc_by_name, qc_comment,
          qc_at, created_by_user_id, created_by_name) VALUES (?, ?, 'ncr_disposal', ?, ?, ?, ?, ?, ?, 'pending_qc', ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)`)
          .bind(followupReleaseId, releaseNo, current.id, warehouse.id, current.productName, current.unit,
            current.rejectedQty, current.lotNumber, user.id, user.displayName, `${current.ncrNo} · تعیین تکلیف ${disposition === "mill" ? "آسیاب" : "ضایعات"}`, user.id, user.displayName));
        status = "awaiting_warehouse";
      }
      statements.push(
        d1.prepare(`UPDATE quality_nonconformities SET status = ?, disposition = ?, reason = ?, assigned_to_user_id = ?,
          assigned_to_name = ?, due_date = ?, disposition_notes = ?, followup_release_id = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`).bind(status, disposition, reason, assignedToUserId, assignedToName, text(payload, "dueDate"), notes, followupReleaseId, id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'disposition', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, id,
            `${disposition} · ${reason}${assignedToName ? ` · مسئول: ${assignedToName}` : ""}${notes ? ` · ${notes}` : ""}`, user.id, user.displayName),
      );
      if (assignedToUserId) statements.push(d1.prepare(`INSERT OR IGNORE INTO user_notifications
        (id, dedupe_key, user_id, title, detail, target_view) VALUES (?, ?, ?, ?, ?, 'nonconformities')`)
        .bind(`NOT-${crypto.randomUUID().slice(0, 10)}`, `ncr-assigned:${id}:${assignedToUserId}`, assignedToUserId,
          `اقدام اصلاحی ${current.ncrNo}`, `${current.productName} · Lot ${current.lotNumber || "—"} · ${current.rejectedQty} ${current.unit}`));
      await d1.batch(statements);
    } else if (action === "complete-rework") {
      if (current.status !== "rework_assigned") return Response.json({ error: "این مورد در انتظار تکمیل اصلاح نیست." }, { status: 400 });
      if (!canCompleteRework(user, current.assignedToUserId)) return Response.json({ error: "ثبت پایان اصلاح فقط برای مسئول تعیین‌شده یا سرپرست واحد فعال است." }, { status: 403 });
      const original = await d1.prepare(`SELECT source_type as sourceType, target_warehouse_id as targetWarehouseId,
        item_name as itemName, unit, lot_number as lotNumber FROM quality_releases WHERE id = ?`).bind(current.sourceReleaseId)
        .first<{ sourceType: string; targetWarehouseId: string; itemName: string; unit: string; lotNumber: string }>();
      if (!original) return Response.json({ error: "بچ مرجع برای کنترل مجدد پیدا نشد." }, { status: 400 });
      const quantity = Number(payload.quantity || current.rejectedQty);
      if (!(quantity > 0) || quantity > current.rejectedQty) return Response.json({ error: "تعداد اصلاح‌شده باید بیشتر از صفر و حداکثر برابر تعداد مردود باشد." }, { status: 400 });
      const releaseId = `QREL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const releaseNo = `QR-${String(Date.now()).slice(-9)}`;
      await d1.batch([
        d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id, target_warehouse_id,
          item_name, unit, quantity, lot_number, status, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_qc', ?, ?)`).bind(releaseId, releaseNo, original.sourceType, current.id,
            original.targetWarehouseId, original.itemName, original.unit, quantity, original.lotNumber, user.id, user.displayName),
        d1.prepare(`UPDATE quality_nonconformities SET status = 'awaiting_reinspection', followup_release_id = ?,
          updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(releaseId, id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'rework_completed', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, id,
            `اصلاح ${quantity} ${current.unit} تکمیل و بچ ${releaseNo} برای کنترل مجدد ساخته شد.${text(payload, "notes") ? ` · ${text(payload, "notes")}` : ""}`, user.id, user.displayName),
      ]);
    } else return Response.json({ error: "عملیات عدم انطباق شناخته نشد." }, { status: 400 });
    return Response.json(await loadData(d1, user), { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : runtimeSchemaErrorMessage(error, "ثبت اقدام عدم انطباق انجام نشد.") }, { status: unauthorized ? 401 : 500 });
  }
}
