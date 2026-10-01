import { getD1 } from "../../../db";
import { getRuntimeD1 } from "../../../db/runtime-schema";
import { isProductionManager, requireSessionUser, hasRolePermission } from "../../../db/auth";
import { purchaseRecordIdFromNotificationKey, transferRecordIdFromNotificationKey, cleanroomRequestIdFromNotificationKey, qualityReleaseIdFromNotificationKey } from "../../lib/notification-target.mjs";

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created ON user_notifications(user_id, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_releases (
      id TEXT PRIMARY KEY NOT NULL, release_no TEXT NOT NULL UNIQUE, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL,
      target_warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد', quantity REAL NOT NULL,
      lot_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending_qc', qc_by_user_id TEXT NOT NULL DEFAULT '',
      qc_by_name TEXT NOT NULL DEFAULT '', qc_comment TEXT NOT NULL DEFAULT '', qc_at TEXT NOT NULL DEFAULT '',
      received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);
  return d1;
}

async function insertNotification(d1: D1Database, userId: string, dedupeKey: string, title: string, detail: string, targetView: string) {
  if (!userId) return;
  await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
    VALUES (?, ?, ?, ?, ?, ?)`).bind(`NTF-${crypto.randomUUID().slice(0, 12)}`, dedupeKey, userId, title, detail, targetView).run();
}

function jalaliToday() {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
}

async function syncActionableNotifications(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  const schema = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
  const available = new Set(schema.results.map((row) => row.name));
  const hasPurchases = available.has("purchase_requests");
  const hasPlans = available.has("production_plans");
  const hasTransfers = available.has("warehouse_transfers");
  const hasWarehouses = available.has("warehouses");
  const hasInventory = available.has("inventory_items");

  if (isProductionManager(user) && hasPurchases) {
    const rows = await d1.prepare("SELECT id, request_no as requestNo, subject FROM purchase_requests WHERE status = 'pending'").all<{ id: string; requestNo: string; subject: string }>();
    for (const row of rows.results) await insertNotification(d1, user.id, `purchase-approve-${row.id}-${user.id}`, "تأیید درخواست خرید", `${row.requestNo} · ${row.subject}`, "purchase");
  }
  if (isProductionManager(user) && hasPlans) {
    const delayed = await d1.prepare("SELECT id, plan_code as planCode, product_name as productName, due_date as dueDate FROM production_plans WHERE status = 'active' AND due_date <> '' AND due_date < ?").bind(jalaliToday()).all<{ id: string; planCode: string; productName: string; dueDate: string }>();
    for (const row of delayed.results) await insertNotification(d1, user.id, `plan-overdue-${row.id}-${user.id}-${jalaliToday()}`, "برنامه تولید عقب‌افتاده", `${row.planCode} · ${row.productName} · سررسید ${row.dueDate}`, "progress");
  }
  if (hasPurchases) {
    if (user.id === "usr-saghian" || user.roleTitle.includes("مسئول خرید")) {
      const rows = await d1.prepare("SELECT id, request_no as requestNo, subject FROM purchase_requests WHERE status = 'approved'").all<{ id: string; requestNo: string; subject: string }>();
      for (const row of rows.results) await insertNotification(d1, user.id, `purchase-buy-${row.id}-${user.id}`, "درخواست آماده خرید", `${row.requestNo} · ${row.subject}`, "purchase");
    }
    const purchased = await d1.prepare("SELECT id, request_no as requestNo, subject FROM purchase_requests WHERE status = 'purchased' AND requested_by_user_id = ?").bind(user.id).all<{ id: string; requestNo: string; subject: string }>();
    for (const row of purchased.results) await insertNotification(d1, user.id, `purchase-receive-${row.id}-${user.id}`, "خرید آماده تحویل به انبار", `${row.requestNo} · ${row.subject}`, "purchase");
    const rejectedPurchases = await d1.prepare("SELECT id, request_no as requestNo, subject, approval_comment as approvalComment FROM purchase_requests WHERE status = 'rejected' AND requested_by_user_id = ?").bind(user.id).all<{ id: string; requestNo: string; subject: string; approvalComment: string }>();
    for (const row of rejectedPurchases.results) await insertNotification(d1, user.id, `purchase-rejected-${row.id}-${user.id}`, "درخواست خرید رد شد", `${row.requestNo} · ${row.approvalComment || row.subject}`, "purchase");
  }

  if (hasTransfers && (user.roleTitle.includes("سرپرست انبارها") || hasWarehouses)) {
    const transfers = user.roleTitle.includes("سرپرست انبارها")
      ? await d1.prepare(`SELECT t.id, t.transfer_no as transferNo, t.status, t.item_name as itemName FROM warehouse_transfers t
          WHERE t.status = 'requested' OR (t.status = 'dispatched' AND t.qc_status IN ('approved', 'not_required'))`).all<{ id: string; transferNo: string; status: string; itemName: string }>()
      : await d1.prepare(`SELECT t.id, t.transfer_no as transferNo, t.status, t.item_name as itemName,
          s.keeper_user_id as sourceKeeperId, d.keeper_user_id as targetKeeperId
          FROM warehouse_transfers t JOIN warehouses s ON s.id = t.source_warehouse_id JOIN warehouses d ON d.id = t.target_warehouse_id
          WHERE (t.status = 'requested' AND s.keeper_user_id = ?) OR (t.status = 'dispatched' AND t.qc_status IN ('approved', 'not_required') AND d.keeper_user_id = ?)`)
          .bind(user.id, user.id).all<{ id: string; transferNo: string; status: string; itemName: string }>();
    for (const row of transfers.results) await insertNotification(d1, user.id, `transfer-${row.status}-${row.id}-${user.id}`, row.status === "requested" ? "درخواست خروج از انبار" : "محموله در انتظار اقدام", `${row.transferNo} · ${row.itemName}`, "transfer");
    const rejectedTransfers = await d1.prepare("SELECT id, transfer_no as transferNo, item_name as itemName, qc_comment as qcComment FROM warehouse_transfers WHERE qc_status = 'rejected' AND requested_by_user_id = ?").bind(user.id).all<{ id: string; transferNo: string; itemName: string; qcComment: string }>();
    for (const row of rejectedTransfers.results) await insertNotification(d1, user.id, `transfer-rejected-${row.id}-${user.id}`, "حواله توسط QC رد شد", `${row.transferNo} · ${row.itemName}${row.qcComment ? ` · ${row.qcComment}` : ""}`, "transfer");
  }

  if (user.roleTitle.includes("QC")) {
    const releases = await d1.prepare("SELECT id, release_no as releaseNo, item_name as itemName, quantity FROM quality_releases WHERE status = 'pending_qc'").all<{ id: string; releaseNo: string; itemName: string; quantity: number }>();
    for (const row of releases.results) await insertNotification(d1, user.id, `quality-review-${row.id}-${user.id}`, "بچ در انتظار تأیید QC", `${row.releaseNo} · ${row.itemName} · ${row.quantity} عدد`, "transfer");
    if (hasTransfers) {
      const transferQc = await d1.prepare("SELECT id, transfer_no as transferNo, item_name as itemName FROM warehouse_transfers WHERE status = 'dispatched' AND qc_status = 'pending'").all<{ id: string; transferNo: string; itemName: string }>();
      for (const row of transferQc.results) await insertNotification(d1, user.id, `transfer-quality-${row.id}-${user.id}`, "حواله در انتظار QC", `${row.transferNo} · ${row.itemName}`, "transfer");
    }
  }
  const ready = user.roleTitle.includes("سرپرست انبارها")
    ? await d1.prepare("SELECT id, release_no as releaseNo, item_name as itemName FROM quality_releases WHERE status = 'qc_approved'").all<{ id: string; releaseNo: string; itemName: string }>()
    : hasWarehouses ? await d1.prepare(`SELECT q.id, q.release_no as releaseNo, q.item_name as itemName FROM quality_releases q
        JOIN warehouses w ON w.id = q.target_warehouse_id WHERE q.status = 'qc_approved' AND w.keeper_user_id = ?`).bind(user.id).all<{ id: string; releaseNo: string; itemName: string }>()
      : { results: [] as Array<{ id: string; releaseNo: string; itemName: string }> };
  for (const row of ready.results) await insertNotification(d1, user.id, `quality-receive-${row.id}-${user.id}`, "بچ QC شده آماده دریافت", `${row.releaseNo} · ${row.itemName}`, "transfer");
  const rejectedReleases = await d1.prepare("SELECT id, release_no as releaseNo, item_name as itemName, qc_comment as qcComment FROM quality_releases WHERE status = 'qc_rejected' AND created_by_user_id = ?").bind(user.id).all<{ id: string; releaseNo: string; itemName: string; qcComment: string }>();
  for (const row of rejectedReleases.results) await insertNotification(d1, user.id, `quality-rejected-${row.id}-${user.id}`, "خروجی تولید توسط QC رد شد", `${row.releaseNo} · ${row.itemName}${row.qcComment ? ` · ${row.qcComment}` : ""}`, "transfer");

  if (hasInventory && hasWarehouses) {
    const lowStock = user.roleTitle.includes("سرپرست انبارها")
      ? await d1.prepare(`SELECT i.id, i.item_name as itemName, i.current_qty as currentQty, i.min_qty as minQty, i.unit, w.name as warehouseName
          FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id WHERE i.min_qty > 0 AND i.current_qty <= i.min_qty`).all<{ id: string; itemName: string; currentQty: number; minQty: number; unit: string; warehouseName: string }>()
      : await d1.prepare(`SELECT i.id, i.item_name as itemName, i.current_qty as currentQty, i.min_qty as minQty, i.unit, w.name as warehouseName
          FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id WHERE i.min_qty > 0 AND i.current_qty <= i.min_qty AND w.keeper_user_id = ?`).bind(user.id).all<{ id: string; itemName: string; currentQty: number; minQty: number; unit: string; warehouseName: string }>();
    for (const row of lowStock.results) await insertNotification(d1, user.id, `low-stock-${row.id}-${user.id}-${jalaliToday()}`, "هشدار حداقل موجودی", `${row.warehouseName} · ${row.itemName} · مانده ${row.currentQty} ${row.unit}`, "warehouse");
  }
}

async function pendingCleanroom(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  if (!await hasRolePermission(user,"cleanroom-requests","approve")) return [];
  const rows = await d1.prepare(`SELECT r.id, r.request_no as requestNo, r.requested_by_name as requestedByName, r.created_at as createdAt
    FROM cleanroom_material_requests r JOIN warehouses w ON w.id=r.cleanroom_warehouse_id
    WHERE r.status IN ('requested','partially_delivered') AND w.is_active=1
    AND (w.keeper_user_id=? OR ?=1 OR EXISTS (SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_approve=1))
    ORDER BY r.created_at DESC LIMIT 100`).bind(user.id, user.roleTitle.includes("سرپرست انبارها")?1:0, user.id).all<{id:string;requestNo:string;requestedByName:string;createdAt:string}>();
  return rows.results.map(row=>({id:`CR-ACTION:${row.id}:${user.id}`, title:"درخواست قطعات منتظر تحویل", detail:`${row.requestNo} · ${row.requestedByName}`, targetView:"cleanroom-requests",targetRecordId:row.id,isRead:0,readAt:"",createdAt:row.createdAt,requestKey:`cleanroom-request:${row.id}`}));
}

async function pendingPurchases(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  if (user.id !== "usr-milad-zamani" || !await hasRolePermission(user,"purchase","view") || !await hasRolePermission(user,"purchase","approve")) return [];
  const rows = await d1.prepare(`SELECT p.id, p.request_no as requestNo, p.subject, p.requested_by_name as requestedByName, p.created_at as createdAt
    FROM purchase_requests p WHERE p.status='pending'
    AND NOT EXISTS (SELECT 1 FROM user_notifications n WHERE n.user_id=? AND n.dedupe_key='purchase-approve-'||p.id||'-'||?)
    ORDER BY p.created_at DESC, p.id DESC LIMIT 100`).bind(user.id,user.id)
    .all<{id:string;requestNo:string;subject:string;requestedByName:string;createdAt:string}>();
  return rows.results.map(row=>({id:`PURCHASE-ACTION:${row.id}:${user.id}`,title:"تأیید درخواست خرید",
    detail:`${row.requestNo} · ${row.subject} · ${row.requestedByName}`,targetView:"purchase",targetRecordId:row.id,
    isRead:0,readAt:"",createdAt:row.createdAt,requestKey:`purchase-approve-${row.id}-${user.id}`}));
}

async function notificationList(d1: D1Database, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  const stored = await d1.prepare(`SELECT id, dedupe_key as dedupeKey, title, detail, target_view as targetView, is_read as isRead,
    read_at as readAt, created_at as createdAt FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`).bind(user.id).all<Record<string,unknown>>();
  const pending = [...await pendingCleanroom(d1,user), ...await pendingPurchases(d1,user)];
  const saved = await Promise.all(stored.results.map(async row => ({
    ...row,
    targetRecordType: row.targetView === "transfer" && qualityReleaseIdFromNotificationKey(row.dedupeKey,user.id) ? "quality-release" : "",
    targetRecordId: row.targetView === "purchase"
      ? purchaseRecordIdFromNotificationKey(row.dedupeKey, user.id)
      : row.targetView === "transfer"
        ? transferRecordIdFromNotificationKey(row.dedupeKey, user.id) || qualityReleaseIdFromNotificationKey(row.dedupeKey,user.id)
        : row.targetView === "cleanroom-requests"
          ? cleanroomRequestIdFromNotificationKey(row.dedupeKey) || (
            String(row.dedupeKey || "").startsWith("cleanroom-delivery:")
              ? (await d1.prepare("SELECT request_id as requestId FROM cleanroom_material_request_history WHERE id = ?")
                  .bind(String(row.dedupeKey).slice("cleanroom-delivery:".length)).first<{requestId:string}>())?.requestId || ""
              : "")
          : "",
  })));
  return [...pending.filter(row=>!stored.results.some(saved=>saved.id===row.id||saved.dedupeKey===row.requestKey)),...saved];
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const d1 = getRuntimeD1();
    return Response.json({ notifications: await notificationList(d1,user) });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "دریافت اعلان‌ها انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const d1 = await ensureSchema();
    if (payload.action === "read-all" || (payload.action === "read" && /^(CR|PURCHASE)-ACTION:/.test(String(payload.id || "")))) {
      const pending = await pendingCleanroom(d1,user);
      for (const row of pending.filter(row=>payload.action === "read-all" || row.id===payload.id)) {
        await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id,dedupe_key,user_id,title,detail,target_view,is_read,read_at)
          VALUES (?,?,?,?,?,'cleanroom-requests',1,CURRENT_TIMESTAMP)`).bind(row.id,row.id,user.id,row.title,row.detail).run();
      }
      const purchases = await pendingPurchases(d1,user);
      for (const row of purchases.filter(row=>payload.action === "read-all" || row.id===payload.id)) {
        await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id,dedupe_key,user_id,title,detail,target_view,is_read,read_at)
          VALUES (?,?,?,?,?,'purchase',1,CURRENT_TIMESTAMP)`).bind(row.id,row.requestKey,user.id,row.title,row.detail).run();
      }
    }
    if (payload.action === "read-all") await d1.prepare("UPDATE user_notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_read = 0").bind(user.id).run();
    else if (payload.action === "read" && String(payload.id ?? "")) await d1.prepare("UPDATE user_notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?").bind(String(payload.id), user.id).run();
    else return Response.json({ error: "عملیات اعلان شناخته نشد." }, { status: 400 });
    return Response.json({ notifications: await notificationList(d1,user) });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت وضعیت اعلان انجام نشد." }, { status: 500 });
  }
}
