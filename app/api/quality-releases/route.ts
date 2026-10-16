import {productionDateKey,actualDateError} from '../../lib/factory-integrity.mjs';
import { warehouseActionScope } from "../../../db/warehouse-access";
import { getD1 } from "../../../db";
import { hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";

const fields = `SELECT q.id, q.release_no as releaseNo, CASE WHEN q.source_type LIKE 'injection%' THEN 'injection' WHEN q.source_type LIKE 'packaging%' THEN 'packaging' ELSE 'production' END as sourceType, q.source_type as rawSourceType, q.source_record_id as sourceRecordId,
  q.target_warehouse_id as targetWarehouseId, q.item_name as itemName, q.unit, q.quantity, q.lot_number as lotNumber,
  q.status, q.qc_by_name as qcByName, q.qc_comment as qcComment, q.qc_at as qcAt,
  q.received_by_name as receivedByName, q.received_at as receivedAt, q.created_by_user_id as createdByUserId,
  q.created_by_name as createdByName, q.created_at as createdAt, w.name as targetWarehouseName, w.keeper_user_id as targetKeeperUserId
  FROM quality_releases q JOIN warehouses w ON w.id = q.target_warehouse_id`;

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_releases (
      id TEXT PRIMARY KEY NOT NULL, release_no TEXT NOT NULL UNIQUE, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL,
      target_warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد', quantity REAL NOT NULL,
      lot_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending_qc', qc_by_user_id TEXT NOT NULL DEFAULT '',
      qc_by_name TEXT NOT NULL DEFAULT '', qc_comment TEXT NOT NULL DEFAULT '', qc_at TEXT NOT NULL DEFAULT '',
      received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_releases_status_created ON quality_releases(status, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_inspections (
      id TEXT PRIMARY KEY NOT NULL, inspection_no TEXT NOT NULL UNIQUE, template_id TEXT NOT NULL, template_name TEXT NOT NULL,
      stage TEXT NOT NULL, source_release_id TEXT NOT NULL DEFAULT '', product_name TEXT NOT NULL, lot_number TEXT NOT NULL DEFAULT '',
      supplier_name TEXT NOT NULL DEFAULT '', received_qty REAL NOT NULL DEFAULT 0, sample_size INTEGER NOT NULL DEFAULT 0,
      accepted_qty REAL NOT NULL DEFAULT 0, rejected_qty REAL NOT NULL DEFAULT 0, result TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
      inspected_by_user_id TEXT NOT NULL, inspected_by_name TEXT NOT NULL, inspected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '',
      item_category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '',
      current_qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0, reorder_qty REAL NOT NULL DEFAULT 0,
      last_movement_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_movements (
      id TEXT PRIMARY KEY NOT NULL, movement_type TEXT NOT NULL, warehouse_id TEXT NOT NULL, item_id TEXT NOT NULL DEFAULT '',
      item_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL, supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '', movement_date TEXT NOT NULL,
      requester_user_id TEXT NOT NULL DEFAULT '', requester_name TEXT NOT NULL DEFAULT '', deliverer_user_id TEXT NOT NULL DEFAULT '', deliverer_name TEXT NOT NULL DEFAULT '',
      keeper_user_id TEXT NOT NULL DEFAULT '', keeper_name TEXT NOT NULL DEFAULT '', reference_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);
  return d1;
}

function jalaliToday() {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!(await Promise.all(["transfer", "qc-inspections", "forms", "module"].map(view => hasRolePermission(user, view, "view")))).some(Boolean)) return Response.json({ error: "مجوز مشاهده بچ‌های تولید و کیفیت را ندارید." }, { status: 403 });
    const url = new URL(request.url);
    const cursorText = url.searchParams.get("cursor");
    let cursor: [string,string] | null = null;
    if (cursorText) {
      try {
        const parsed: unknown = JSON.parse(cursorText);
        if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(part => typeof part === "string" && part.length > 0 && part.length <= 100)) cursor = parsed as [string,string];
      } catch { /* Reject below. */ }
      if (!cursor) return Response.json({error:"نشانی صفحهٔ بچ‌ها نامعتبر است."},{status:400});
    }
    const requestedSize = Number(url.searchParams.get("pageSize") || 100);
    const pageSize = Number.isInteger(requestedSize) ? Math.max(20,Math.min(requestedSize,200)) : 100;
    const d1 = await ensureSchema();
    const canSeeAll = isProductionManager(user) || await hasRolePermission(user, "qc-inspections", "view") || user.roleTitle.includes("سرپرست انبارها");
    const scope = `(? = 1 OR q.created_by_user_id = ? OR w.keeper_user_id = ? OR q.target_warehouse_id IN
      (SELECT warehouse_id FROM warehouse_user_access WHERE user_id = ? AND can_view = 1))`;
    const filter = cursor ? " AND (q.created_at < ? OR (q.created_at = ? AND q.id < ?))" : "";
    const values: (string|number)[] = [Number(canSeeAll),user.id,user.id,user.id];
    if (cursor) values.push(cursor[0],cursor[0],cursor[1]);
    const result = await d1.prepare(`${fields} WHERE ${scope}${filter} ORDER BY q.created_at DESC, q.id DESC LIMIT ?`)
      .bind(...values,pageSize+1).all<{id:string;createdAt:string}>();
    const releases = result.results.slice(0,pageSize);
    const last = releases.at(-1);
    return Response.json({releases,nextCursor:result.results.length>pageSize&&last?JSON.stringify([last.createdAt,last.id]):null});
  } catch (error) {
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات کیفیت یا دریافت انبار برای نقش شما فعال نیست." }, { status: 403 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "دریافت بچ‌های کنترل کیفیت انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = String(payload.action ?? "");
    await requireRolePermission(user, action === "receive" ? "transfer" : "qc-inspections", "approve");
    const id = String(payload.id ?? "");
    const comment = String(payload.comment ?? "").trim();
    const d1 = await ensureSchema();
    const current = id ? await d1.prepare(`${fields} WHERE q.id = ?`).bind(id).first<{ id: string; releaseNo: string; status: string; rawSourceType: string; sourceRecordId: string; targetWarehouseId: string; targetKeeperUserId: string; itemName: string; unit: string; quantity: number; lotNumber: string; createdByUserId: string; createdByName: string }>() : null;
    if (!current) return Response.json({ error: "بچ کنترل کیفیت پیدا نشد." }, { status: 404 });
    if (action === "approve" || action === "reject") {
      const inspection = await d1.prepare("SELECT result FROM qc_inspections i WHERE source_release_id = ? AND NOT EXISTS(SELECT 1 FROM production_record_revisions v JOIN json_each(json_extract(v.before_data,'$.invalidatedInspectionIds')) old ON old.value=i.id WHERE v.source_type='workflow' AND v.source_id=(SELECT source_record_id FROM quality_releases WHERE id=i.source_release_id)) ORDER BY inspected_at DESC LIMIT 1").bind(id).first<{ result: string }>();
      if (!inspection) return Response.json({ error: "تأیید یا رد بچ فقط با تکمیل فرم کنترل کیفیت تخصصی انجام می‌شود." }, { status: 400 });
      if ((action === "approve") !== (inspection.result === "pass")) return Response.json({ error: "عملیات با نتیجه آخرین بازرسی تخصصی QC تطابق ندارد." }, { status: 400 });

      if (current.status !== "pending_qc") return Response.json({ error: "این بچ قبلاً توسط QC تعیین تکلیف شده است." }, { status: 400 });
      if (action === "reject" && !comment) return Response.json({ error: "علت رد QC را در توضیحات ثبت کنید." }, { status: 400 });
      await d1.prepare("UPDATE quality_releases SET status = ?, qc_by_user_id = ?, qc_by_name = ?, qc_comment = ?, qc_at = CURRENT_TIMESTAMP WHERE id = ?")
        .bind(action === "approve" ? "qc_approved" : "qc_rejected", user.id, user.displayName, comment, id).run();
    } else if (action === "receive") {
      const canReceive = await warehouseActionScope(d1, user, current.targetWarehouseId, "approve");
      if (!canReceive) return Response.json({ error: "ثبت دریافت فقط برای مسئول انبار مقصد فعال است." }, { status: 403 });
      if (current.status !== "qc_approved") return Response.json({ error: "فقط بچ تأییدشده توسط QC قابل ورود به انبار است." }, { status: 400 });
      const catalogs = await d1.prepare("SELECT id FROM inventory_catalog WHERE name = ? AND base_unit = ? AND is_active = 1 LIMIT 2").bind(current.itemName, current.unit).all<{ id: string }>();
      if (catalogs.results.length > 1) return Response.json({ error: "نگاشت کالای این بچ چندمعناست؛ ابتدا شناسنامه کالای مرجع را مشخص کنید." }, { status: 409 });
      const catalogId = catalogs.results[0]?.id || "";
      const existing = await d1.prepare("SELECT id FROM inventory_items WHERE warehouse_id = ? AND item_name = ? AND lot_number = ? AND unit = ? AND COALESCE(catalog_item_id, '') = ? LIMIT 1").bind(current.targetWarehouseId, current.itemName, current.lotNumber, current.unit, catalogId || "").first<{ id: string }>();
      const itemId = existing?.id || `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
      const date = String(payload.receiptDate||jalaliToday()).trim();
      const dateError=actualDateError(date);if(dateError)return Response.json({error:dateError},{status:400});
      const sourceDate=await d1.prepare('SELECT work_date AS workDate FROM workflow_records WHERE id=?').bind(current.sourceRecordId).first<{workDate:string}>();
      if(sourceDate&&productionDateKey(date)<productionDateKey(sourceDate.workDate))return Response.json({error:'تاریخ دریافت انبار نمی‌تواند پیش از تاریخ واقعی تولید باشد.'},{status:400});
      const statements: D1PreparedStatement[] = [d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM quality_releases WHERE id = ? AND status = 'qc_approved')
        THEN 1 ELSE json('QUALITY_RECEIVE_CONFLICT') END`).bind(id)];
      if (!existing) statements.push(d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, item_category, unit, lot_number, current_qty, min_qty, reorder_qty, last_movement_at, catalog_item_id)
        VALUES (?, ?, ?, 'qc_release', ?, ?, 0, 0, 0, ?, ?)`).bind(itemId, current.targetWarehouseId, current.itemName, current.unit, current.lotNumber, date, catalogId));
      statements.push(
        d1.prepare("UPDATE inventory_items SET current_qty = current_qty + ?, last_movement_at = ? WHERE id = ?").bind(current.quantity, date, itemId),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date,
          requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
          VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
          `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, current.targetWarehouseId, itemId, current.itemName, current.unit, current.quantity, current.lotNumber, date,
          current.createdByUserId, current.createdByName, current.createdByUserId, current.createdByName, user.id, user.displayName,
          current.releaseNo, `ورود پس از تأیید QC${comment ? `؛ ${comment}` : ""}`, user.id, user.displayName,
        ),
        d1.prepare("UPDATE quality_releases SET status = 'received', received_by_user_id = ?, received_by_name = ?, received_at = CURRENT_TIMESTAMP WHERE id = ?").bind(user.id, user.displayName, id),
      );
      if (current.rawSourceType === "ncr_disposal") statements.push(
        d1.prepare(`UPDATE quality_nonconformities SET status = 'closed_disposed', closed_by_name = ?,
          closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND followup_release_id = ?`)
          .bind(user.displayName, current.sourceRecordId, id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'warehouse_received', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, current.sourceRecordId,
            `${current.quantity} ${current.unit} در انبار مقصد دریافت و پرونده بسته شد.`, user.id, user.displayName),
      );
      if(['production','packaging_stapler'].includes(current.rawSourceType))statements.push(d1.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.exitDate',?) WHERE record_id=?").bind(date,current.sourceRecordId));
      await d1.batch(statements);
    } else return Response.json({ error: "عملیات بچ کنترل کیفیت شناخته نشد." }, { status: 400 });
    const release = await d1.prepare(`${fields} WHERE q.id = ?`).bind(id).first();
    return Response.json({ release });
  } catch (error) {
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات کیفیت یا دریافت انبار برای نقش شما فعال نیست." }, { status: 403 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && /malformed JSON|QUALITY_RECEIVE_CONFLICT/i.test(error.message)) return Response.json({ error: "این بچ هم‌زمان تعیین تکلیف شده است؛ اطلاعات را تازه‌سازی کنید. دریافت دوباره ثبت نشد." }, { status: 409 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت عملیات کنترل کیفیت انجام نشد." }, { status: 500 });
  }
}
