import {beginOperation,operationErrorResponse} from "../../lib/operation-guard.mjs";
import { getD1 } from "../../../db";
import { AuthUser, isProductionManager, requireSessionUser, hasRolePermission, requireRolePermission } from "../../../db/auth";
import {isFactoryManager} from '../../lib/system-access.mjs';
import { isStockTransactionConflict } from "../../lib/stock-transaction-guard.mjs";
import {injectionOutputGenericStockGuard,InjectionOutputError} from '../../lib/injection-output-stock.mjs';
import {inventoryCountLineSelect} from '../../lib/inventory-count-groups.mjs';
import {inventoryCountListSelectSql} from '../../lib/inventory-count-list.mjs';
import {existingWarehouseReadIds,historicalWarehouseActionAllowed,historicalWarehouseActionFence} from '../../lib/warehouse-settings.mjs';


const missingAddendumLines =`
 SELECT i.id,i.item_name,i.barcode,i.lot_number,i.unit,i.current_qty
 FROM inventory_items i
 WHERE i.warehouse_id=? AND i.item_category='assembly_stock_addendum'
 AND NOT EXISTS (SELECT 1 FROM inventory_count_lines l WHERE l.count_id=? AND l.inventory_item_id=i.id)
`;

const countFields = `SELECT c.id, c.count_no as countNo, c.warehouse_id as warehouseId,
  c.warehouse_name as warehouseName, c.count_date as countDate, c.status, c.notes,
  c.approval_comment as approvalComment, c.created_by_user_id as createdByUserId,
  c.created_by_name as createdByName, c.submitted_by_name as submittedByName,
  c.submitted_at as submittedAt, c.approved_by_name as approvedByName,
  c.approved_at as approvedAt, c.updated_at as updatedAt FROM inventory_counts c`;

function isWarehouseManager(user: AuthUser) {
  return isProductionManager(user) || user.roleTitle.includes("سرپرست انبارها");
}

function text(payload: Record<string, unknown>, key: string) {
  return String(payload[key] ?? "").trim();
}

function quantity(value: unknown) {
  if (value === "" || value === null || value === undefined) return null;
  const parsed = Number(String(value).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replaceAll(",", "").replaceAll("٫", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 1000) / 1000 : Number.NaN;
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_counts (
      id TEXT PRIMARY KEY NOT NULL, count_no TEXT NOT NULL UNIQUE, warehouse_id TEXT NOT NULL,
      warehouse_name TEXT NOT NULL, count_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
      notes TEXT NOT NULL DEFAULT '', approval_comment TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      submitted_by_name TEXT NOT NULL DEFAULT '', submitted_at TEXT NOT NULL DEFAULT '',
      approved_by_name TEXT NOT NULL DEFAULT '', approved_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_count_lines (
      id TEXT PRIMARY KEY NOT NULL, count_id TEXT NOT NULL, inventory_item_id TEXT NOT NULL,
      item_name TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL, system_qty REAL NOT NULL DEFAULT 0, actual_qty REAL,
      variance_qty REAL NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
      counted_by_user_id TEXT NOT NULL DEFAULT '', counted_by_name TEXT NOT NULL DEFAULT '',
      counted_at TEXT NOT NULL DEFAULT '')`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_count_history (
      id TEXT PRIMARY KEY NOT NULL, count_id TEXT NOT NULL, action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '', created_by_user_id TEXT NOT NULL,
      created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_counts_warehouse_status ON inventory_counts(warehouse_id, status, count_date)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_count_lines_count ON inventory_count_lines(count_id, item_name)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_count_history_count ON inventory_count_history(count_id, created_at DESC)"),
  ]);
  await d1.prepare("PRAGMA optimize").run();
  return d1;
}

async function warehouseAccess(d1: D1Database, user: AuthUser, warehouseId: string) {
  const warehouse = await d1.prepare(`SELECT id, code, name, keeper_user_id as keeperUserId, is_active AS isActive FROM warehouses
    WHERE id = ? AND is_active = 1`).bind(warehouseId).first<{ id: string; code: string; name: string; keeperUserId: string; isActive: number }>();
  if (!warehouse) return null;
  const access = await d1.prepare(`SELECT can_view as canView, can_record as canRecord,
    can_edit as canEdit, can_approve as canApprove FROM warehouse_user_access
    WHERE warehouse_id = ? AND user_id = ? LIMIT 1`).bind(warehouseId, user.id)
    .first<{ canView: number; canRecord: number; canEdit: number; canApprove: number }>();
  const legacyRecord=historicalWarehouseActionAllowed(user,warehouse,'record');
  const legacyApprove=historicalWarehouseActionAllowed(user,warehouse,'approve');
  return {
    warehouse,
    legacyRecord,legacyApprove,
    canView: await hasRolePermission(user, "inventory-counts", "view") && (isWarehouseManager(user) || warehouse.keeperUserId === user.id || Boolean(access?.canView) || existingWarehouseReadIds(user).includes(warehouseId)),
    canRecord: await hasRolePermission(user, "inventory-counts", "record") && (isWarehouseManager(user) || legacyRecord || warehouse.keeperUserId === user.id || Boolean(access?.canView && access?.canRecord)),
    canApprove: await hasRolePermission(user, "inventory-counts", "approve") && (isWarehouseManager(user) || legacyApprove || Boolean(access?.canView && access?.canApprove)),
  };
}

async function allowedWarehouseIds(d1: D1Database, user: AuthUser) {
  if (isWarehouseManager(user) || isFactoryManager(user)) {
    const rows = await d1.prepare("SELECT id FROM warehouses WHERE is_active = 1").all<{ id: string }>();
    return rows.results.map((row) => row.id);
  }
  const historical=existingWarehouseReadIds(user);
  const rows = await d1.prepare(`SELECT DISTINCT w.id FROM warehouses w LEFT JOIN warehouse_user_access a
    ON a.warehouse_id = w.id AND a.user_id = ? WHERE w.is_active = 1
    AND (w.keeper_user_id = ? OR a.can_view = 1${historical.length?` OR w.id IN (${historical.map(()=>'?').join(',')})`:''})`).bind(user.id, user.id,...historical).all<{ id: string }>();
  return rows.results.map((row) => row.id);
}

async function readData(d1: D1Database, user: AuthUser) {
  const warehouseIds = await allowedWarehouseIds(d1, user);
  if (!warehouseIds.length) return { counts: [], lines: [], history: [], permissions: { canManage: false } };
  const placeholders = warehouseIds.map(() => "?").join(",");
  const counts = await d1.prepare(inventoryCountListSelectSql(countFields, placeholders)).bind(...warehouseIds, ...warehouseIds).all<Record<string, unknown>>();
  const countIds = counts.results.map((row) => String(row.id));
  const countPlaceholders = countIds.map(() => "?").join(",");
  const [lines, history] = countIds.length ? await Promise.all([
    d1.prepare(`${inventoryCountLineSelect}
      WHERE c.id IN (${countPlaceholders}) ORDER BY l.item_name, l.lot_number`).bind(...countIds).all<Record<string, unknown>>(),
    d1.prepare(`SELECT h.id, h.count_id as countId, h.action, h.detail,
      h.created_by_name as createdByName, h.created_at as createdAt
      FROM inventory_count_history h WHERE h.count_id IN (${countPlaceholders}) ORDER BY h.created_at DESC`).bind(...countIds).all<Record<string, unknown>>(),
  ]) : [{ results: [] }, { results: [] }];
  const approvalIds: string[] = [];
  const recordIds: string[] = [];
  for (const warehouseId of warehouseIds) {
    const access = await warehouseAccess(d1, user, warehouseId);
    if (access?.canApprove) approvalIds.push(warehouseId);
    if (access?.canRecord) recordIds.push(warehouseId);
  }
  return { counts: counts.results, lines: lines.results, history: history.results,
    permissions: { canManage: isWarehouseManager(user) && await hasRolePermission(user, "inventory-counts", "record"), recordWarehouseIds: recordIds, approveWarehouseIds: approvalIds } };
}

async function historyStatement(d1: D1Database, countId: string, action: string, detail: string, user: AuthUser) {
  return d1.prepare(`INSERT INTO inventory_count_history
    (id, count_id, action, detail, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(`ICH-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, countId, action, detail, user.id, user.displayName);
}

async function notificationStatements(d1: D1Database, countId: string, countNo: string, warehouseName: string) {
  const approvers = await d1.prepare(`SELECT DISTINCT u.id FROM factory_users u LEFT JOIN warehouse_user_access a ON a.user_id = u.id
    WHERE u.is_active = 1 AND (u.role_title LIKE '%مدیر تولید%' OR u.role_title LIKE '%سرپرست انبارها%' OR a.can_approve = 1)`).all<{ id: string }>();
  if (!approvers.results.length) return [];
  return approvers.results.map((row) => d1.prepare(`INSERT OR IGNORE INTO user_notifications
    (id, dedupe_key, user_id, title, detail, target_view) VALUES (?, ?, ?, ?, ?, 'inventory-counts')`)
    .bind(`NTF-${crypto.randomUUID().slice(0, 12)}`, `inventory-count-submit-${countId}-${crypto.randomUUID()}-${row.id}`, row.id,
      "انبارگردانی در انتظار تأیید", `${countNo} · ${warehouseName}`));
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "inventory-counts", "view")) return Response.json({ error: "مجوز مشاهده انبارگردانی برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = isFactoryManager(user) ? getD1() : await ensureSchema();
    return Response.json(await readData(d1, user));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : "دریافت انبارگردانی انجام نشد." }, { status: unauthorized ? 401 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    const permission = ["approve", "return"].includes(action) ? "approve" : "record";
    await requireRolePermission(user, "inventory-counts", permission);
    const d1 = await ensureSchema();

    if(!['create','save','submit','refresh','approve','return'].includes(action))return Response.json({error:'عملیات انبارگردانی شناخته نشد.'},{status:400});
    const existing=action==='create'?null:await d1.prepare('SELECT warehouse_id as warehouseId FROM inventory_counts WHERE id=?').bind(text(payload,'countId')).first<{warehouseId:string}>();
    if(action!=='create'&&!existing)return Response.json({error:'سند انبارگردانی پیدا نشد.'},{status:404});
    const scopeAccess=await warehouseAccess(d1,user,action==='create'?text(payload,'warehouseId'):existing!.warehouseId);
    if(!scopeAccess || !(permission==='approve'?scopeAccess.canApprove:scopeAccess.canRecord))return Response.json({error:'مجوز عملیات در این انبار فعال نیست.'},{status:403});
    const operation=await beginOperation(d1,request,user.id,`count:${action}`,payload);
    const legacy=permission==='approve'?scopeAccess.legacyApprove:scopeAccess.legacyRecord;
    const commit=(statements:D1PreparedStatement[], result:{id:string})=>operation.commit(
      legacy?[historicalWarehouseActionFence(d1,user,scopeAccess.warehouse.id,permission,'COUNT_TRANSACTION_CONFLICT'),...statements]:statements,
      result,
    );
    const respond=async(id:string)=>Response.json({...await readData(d1,user),documentId:id},{status:201});
    return await operation.run(async()=>{
    let documentId=text(payload,'countId');
    if (action === "create") {
      const warehouseId = text(payload, "warehouseId");
      const access = await warehouseAccess(d1, user, warehouseId);
      if (!access?.canRecord) return Response.json({ error: "برای ایجاد انبارگردانی این انبار دسترسی ندارید." }, { status: 403 });
      const open = await d1.prepare("SELECT count_no as countNo FROM inventory_counts WHERE warehouse_id = ? AND status IN ('draft','returned','submitted') LIMIT 1")
        .bind(warehouseId).first<{ countNo: string }>();
      if (open) return Response.json({ error: `ابتدا انبارگردانی باز ${open.countNo} را تعیین تکلیف کنید.` }, { status: 400 });
      const items = await d1.prepare(`SELECT id, item_name as itemName, barcode, lot_number as lotNumber,
        unit, current_qty as currentQty FROM inventory_items WHERE warehouse_id = ? ORDER BY item_name, lot_number`)
        .bind(warehouseId).all<{ id: string; itemName: string; barcode: string; lotNumber: string; unit: string; currentQty: number }>();
      if (!items.results.length) return Response.json({ error: "برای این انبار هنوز قلم موجودی تعریف نشده است." }, { status: 400 });
      const id = `IC-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
      const countNo = `IC-${String(Date.now()).slice(-9)}-${id.slice(-6)}`;
      const countDate = text(payload, "countDate");
      if (!countDate) return Response.json({ error: "تاریخ شمارش الزامی است." }, { status: 400 });
      const statements: D1PreparedStatement[] = [
        d1.prepare("SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM inventory_counts WHERE warehouse_id = ? AND status IN ('draft','returned','submitted')) THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END").bind(warehouseId),
        d1.prepare(`INSERT INTO inventory_counts (id, count_no, warehouse_id, warehouse_name, count_date,
          notes, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, countNo, warehouseId, access.warehouse.name, countDate, text(payload, "notes"), user.id, user.displayName),
      ];
      for (const item of items.results) statements.push(d1.prepare(`INSERT INTO inventory_count_lines
        (id, count_id, inventory_item_id, item_name, barcode, lot_number, unit, system_qty)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(`ICL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, id,
        item.id, item.itemName, item.barcode, item.lotNumber, item.unit, Number(item.currentQty)));
      statements.push(await historyStatement(d1, id, "created", `انبارگردانی با ${items.results.length} ردیف ایجاد شد.`, user));
      await commit(statements,{id});
      documentId=id;
    } else {
      const countId = text(payload, "countId");
      const current = await d1.prepare(`${countFields} WHERE c.id = ?`).bind(countId)
        .first<{ id: string; countNo: string; warehouseId: string; warehouseName: string; countDate: string; status: string; createdByUserId: string }>();
      if (!current) return Response.json({ error: "سند انبارگردانی پیدا نشد." }, { status: 404 });
      const access = await warehouseAccess(d1, user, current.warehouseId);

      if (["submit","approve"].includes(action) && await d1.prepare(missingAddendumLines+" LIMIT 1").bind(current.warehouseId,countId).first()) {
        return Response.json({error:"پس از این سند ردیف افزودهٔ مونتاژ ثبت شده است. مبنای شمارش را به‌روز و ردیف‌های تازه را شمارش کنید."},{status:409});
      }
      const requireCurrentAddendumLines=()=>d1.prepare("SELECT CASE WHEN NOT EXISTS ("+missingAddendumLines+") THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END").bind(current.warehouseId,countId);
      if (action === "refresh") {
        if (!access?.canRecord) return Response.json({ error: "برای به‌روزرسانی مبنای شمارش دسترسی ندارید." }, { status: 403 });
        if (!["draft", "returned"].includes(current.status)) return Response.json({ error: "مبنای سند ارسال‌شده یا تأییدشده قابل تغییر نیست." }, { status: 400 });
        await commit([
          d1.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM inventory_counts WHERE id = ? AND status IN ('draft','returned')) THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END").bind(countId),
          d1.prepare(`UPDATE inventory_count_lines SET
            system_qty = (SELECT current_qty FROM inventory_items WHERE id = inventory_count_lines.inventory_item_id),
            variance_qty = CASE WHEN actual_qty IS NULL THEN 0 ELSE actual_qty - (SELECT current_qty FROM inventory_items WHERE id = inventory_count_lines.inventory_item_id) END
            WHERE count_id = ?`).bind(countId),
          d1.prepare("UPDATE inventory_counts SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(countId),
          d1.prepare(`INSERT INTO inventory_count_lines(id,count_id,inventory_item_id,item_name,barcode,lot_number,unit,system_qty)
            SELECT 'ICL-'||hex(randomblob(16)),?,id,item_name,barcode,lot_number,unit,current_qty FROM (${missingAddendumLines})`).bind(countId,current.warehouseId,countId),
          await historyStatement(d1, countId, "baseline_refreshed", "موجودی مبنای سیستم پیش از ارسال به‌روزرسانی شد.", user),
        ],{id:countId});
      } else if (action === "save" || action === "submit") {
        if (!access?.canRecord) return Response.json({ error: "برای ثبت شمارش این انبار دسترسی ندارید." }, { status: 403 });
        if (!["draft", "returned"].includes(current.status)) return Response.json({ error: "این سند دیگر قابل ثبت یا ویرایش نیست." }, { status: 400 });
        const rows = Array.isArray(payload.rows) ? payload.rows as Array<Record<string, unknown>> : [];
        const existing = await d1.prepare("SELECT id FROM inventory_count_lines WHERE count_id = ?").bind(countId).all<{ id: string }>();
        const validIds = new Set(existing.results.map((row) => row.id));
        const statements: D1PreparedStatement[] = [d1.prepare(`SELECT CASE WHEN EXISTS (
          SELECT 1 FROM inventory_counts WHERE id = ? AND status IN ('draft', 'returned')
        ) THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END`).bind(countId)];
        for (const row of rows) {
          const lineId = text(row, "id");
          if (!validIds.has(lineId)) continue;
          const actualQty = quantity(row.actualQty);
          if (Number.isNaN(actualQty)) return Response.json({ error: "موجودی واقعی باید صفر یا عدد مثبت باشد." }, { status: 400 });
          statements.push(d1.prepare(`UPDATE inventory_count_lines SET actual_qty = ?,
            variance_qty = CASE WHEN ? IS NULL THEN 0 ELSE ? - system_qty END, notes = ?,
            counted_by_user_id = ?, counted_by_name = ?, counted_at = CURRENT_TIMESTAMP WHERE id = ? AND count_id = ?`)
            .bind(actualQty, actualQty, actualQty, text(row, "notes"), user.id, user.displayName, lineId, countId));
        }
        if (statements.length === 1) return Response.json({ error: "حداقل یک ردیف شمارش را وارد کنید." }, { status: 400 });
        statements.push(d1.prepare("UPDATE inventory_counts SET notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
          .bind(text(payload, "notes"), countId));
        if (action === "submit") {
          statements.push(requireCurrentAddendumLines(),
            d1.prepare("SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM inventory_count_lines WHERE count_id=? AND actual_qty IS NULL) THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END").bind(countId));
          const savedIds = new Set(rows.filter((row) => quantity(row.actualQty) !== null).map((row) => text(row, "id")));
          const missing = existing.results.filter((row) => !savedIds.has(row.id));
          if (missing.length) return Response.json({ error: `${missing.length} ردیف هنوز شمارش نشده است؛ حتی موجودی صفر را هم ثبت کنید.` }, { status: 400 });
          statements.push(d1.prepare(`UPDATE inventory_counts SET status = 'submitted', submitted_by_name = ?,
            submitted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(user.displayName, countId));
          statements.push(await historyStatement(d1, countId, "submitted", "شمارش برای تأیید نهایی ارسال شد.", user));
        } else statements.push(await historyStatement(d1, countId, "saved", "مقادیر شمارش به‌صورت پیش‌نویس ذخیره شد.", user));
        if (action === "submit") statements.push(...await notificationStatements(d1,countId,current.countNo,current.warehouseName));
        await commit(statements,{id:countId});
      } else if (action === "return") {
        if (!access?.canApprove) return Response.json({ error: "دسترسی بررسی انبارگردانی را ندارید." }, { status: 403 });
        if (current.status !== "submitted") return Response.json({ error: "فقط سند ارسال‌شده قابل برگشت است." }, { status: 400 });
        const comment = text(payload, "comment");
        if (!comment) return Response.json({ error: "علت برگشت الزامی است." }, { status: 400 });
        await commit([
          d1.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM inventory_counts WHERE id = ? AND status = 'submitted') THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END").bind(countId),
          d1.prepare(`UPDATE inventory_counts SET status = 'returned', approval_comment = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(comment, countId),
          await historyStatement(d1, countId, "returned", comment, user),
          d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
            VALUES (?, ?, ?, ?, ?, 'inventory-counts')`).bind(`NTF-${crypto.randomUUID().slice(0, 12)}`,
            `inventory-count-return-${countId}-${Date.now()}`, current.createdByUserId, "انبارگردانی برگشت داده شد", `${current.countNo} · ${comment}`),
        ],{id:countId});
      } else if (action === "approve") {
        if (!access?.canApprove) return Response.json({ error: "دسترسی تأیید انبارگردانی را ندارید." }, { status: 403 });
        if (current.status !== "submitted") return Response.json({ error: "فقط سند ارسال‌شده قابل تأیید است." }, { status: 400 });
        const lines = await d1.prepare(`SELECT id, inventory_item_id as inventoryItemId, item_name as itemName,
          lot_number as lotNumber, unit, system_qty as systemQty, actual_qty as actualQty,
          variance_qty as varianceQty FROM inventory_count_lines WHERE count_id = ?`).bind(countId)
          .all<{ id: string; inventoryItemId: string; itemName: string; lotNumber: string; unit: string; systemQty: number; actualQty: number | null; varianceQty: number }>();
        if (lines.results.some((line) => line.actualQty === null)) return Response.json({ error: "همه ردیف‌ها باید شمارش شده باشند." }, { status: 400 });
        const itemIds = lines.results.map((line) => line.inventoryItemId);
        const placeholders = itemIds.map(() => "?").join(",");
        const currentItems = await d1.prepare(`SELECT id, current_qty as currentQty FROM inventory_items WHERE id IN (${placeholders})`).bind(...itemIds).all<{ id: string; currentQty: number }>();
        const currentById = new Map(currentItems.results.map((item) => [item.id, Number(item.currentQty)]));
        const staleLines = lines.results.filter((line) => currentById.get(line.inventoryItemId) !== Number(line.systemQty));
        if (staleLines.length) return Response.json({ error: `پس از ایجاد فرم برای ${staleLines.length} ردیف گردش موجودی ثبت شده است. سند را برگشت دهید و «به‌روزرسانی مبنا» را بزنید.` }, { status: 409 });
        const hasVariance = lines.results.some((line) => Number(line.varianceQty) !== 0);
        const comment = text(payload, "comment");
        if (hasVariance && !comment) return Response.json({ error: "برای تأیید سند دارای مغایرت، توضیح تأییدکننده الزامی است." }, { status: 400 });
        const injectionStockGuards=[];
        for(const line of lines.results)if(Number(line.actualQty)!==Number(line.systemQty)||Number(line.varianceQty)!==0)injectionStockGuards.push(await injectionOutputGenericStockGuard(d1,line.inventoryItemId));
        const statements: D1PreparedStatement[] = [
          requireCurrentAddendumLines(),
          ...injectionStockGuards,
          d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM inventory_counts WHERE id = ? AND status = 'submitted')
            AND NOT EXISTS (SELECT 1 FROM inventory_count_lines l LEFT JOIN inventory_items i ON i.id = l.inventory_item_id
              WHERE l.count_id = ? AND (i.id IS NULL OR i.warehouse_id <> ? OR i.current_qty <> l.system_qty OR l.actual_qty IS NULL))
            THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END`).bind(countId, countId, current.warehouseId),
          ...lines.results.map(line => d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM inventory_count_lines
            WHERE id = ? AND count_id = ? AND system_qty = ? AND actual_qty = ? AND variance_qty = ?)
            THEN 1 ELSE json('COUNT_TRANSACTION_CONFLICT') END`).bind(line.id, countId, line.systemQty, line.actualQty, line.varianceQty)),
        ];
        for (const line of lines.results) {
          const variance = Math.round(Number(line.varianceQty) * 1000) / 1000;
          if (variance === 0) continue;
          statements.push(d1.prepare("UPDATE inventory_items SET current_qty = ?, last_movement_at = ? WHERE id = ? AND warehouse_id = ?")
            .bind(Number(line.actualQty), current.countDate, line.inventoryItemId, current.warehouseId));
          statements.push(d1.prepare(`INSERT INTO inventory_movements
            (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date,
            requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name,
            reference_no, notes, created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', ?, ?, ?, ?, ?, ?)`)
            .bind(`MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, variance > 0 ? "count_adjustment_in" : "count_adjustment_out",
              current.warehouseId, line.inventoryItemId, line.itemName, line.unit, Math.abs(variance), line.lotNumber,
              current.countDate, user.id, user.displayName, current.countNo,
              `اصلاح موجودی پس از انبارگردانی؛ موجودی سیستم ${line.systemQty}، شمارش واقعی ${line.actualQty}${comment ? ` · ${comment}` : ""}`,
              user.id, user.displayName));
        }
        statements.push(
          d1.prepare(`UPDATE inventory_counts SET status = 'approved', approval_comment = ?, approved_by_name = ?,
            approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'submitted'`).bind(comment, user.displayName, countId),
          await historyStatement(d1, countId, "approved", `${hasVariance ? "مغایرت‌ها اعمال شد" : "بدون مغایرت"}${comment ? ` · ${comment}` : ""}`, user),
          d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
            VALUES (?, ?, ?, ?, ?, 'inventory-counts')`).bind(`NTF-${crypto.randomUUID().slice(0, 12)}`,
            `inventory-count-approved-${countId}`, current.createdByUserId, "انبارگردانی تأیید شد", `${current.countNo} · ${current.warehouseName}`),
        );
        await commit(statements,{id:countId});
      } else return Response.json({ error: "عملیات انبارگردانی شناخته نشد." }, { status: 400 });
    }
    return respond(documentId);
    },async(result)=>respond(result.id));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof InjectionOutputError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&error.message.includes('INJECTION_OUTPUT_CONFLICT'))return Response.json({error:'این ردیف به رسید تولید تزریق متصل شده است؛ اصلاح شمارش به سند اصلاحی مرتبط نیاز دارد.'},{status:409});
    const known=operationErrorResponse(error);if(known)return known;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات انبارگردانی برای نقش شما فعال نیست." }, { status: 403 });
    if (isStockTransactionConflict(error)) return Response.json({ error: "وضعیت سند یا موجودی مبنا هم‌زمان تغییر کرده است؛ فهرست را تازه کنید و در صورت نیاز سند را برای شمارش مجدد برگشت دهید." }, { status: 409 });
    const unauthorized = error instanceof Error && error.message === "AUTH_REQUIRED";
    return Response.json({ error: unauthorized ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "عملیات انبارگردانی انجام نشد." }, { status: unauthorized ? 401 : 500 });
  }
}
