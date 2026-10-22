import { beginOperation, operationErrorResponse } from "../../lib/operation-guard.mjs";
import {qcStockMovementGuard,qcMovementErrorResponse} from '../../lib/qc-receipt-policy.mjs';
import { getD1 } from "../../../db";
import { AuthUser, isProductionManager, requireRolePermission, requireSessionUser, hasRolePermission } from "../../../db/auth";
import { stockTransactionGuard, isStockTransactionConflict } from "../../lib/stock-transaction-guard.mjs";

function isWarehouseManager(user: AuthUser) {
  return isProductionManager(user) || user.roleTitle.includes("سرپرست انبارها");
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS sterile_dispatches (
      id TEXT PRIMARY KEY NOT NULL, dispatch_no TEXT NOT NULL UNIQUE, warehouse_id TEXT NOT NULL,
      inventory_item_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد',
      quantity REAL NOT NULL, lot_number TEXT NOT NULL, dispatch_date TEXT NOT NULL,
      dispatch_time TEXT NOT NULL DEFAULT '', destination_name TEXT NOT NULL,
      waybill_no TEXT NOT NULL DEFAULT '', recipient_name TEXT NOT NULL,
      driver_name TEXT NOT NULL DEFAULT '', vehicle_plate TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'dispatched_closed',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_sterile_dispatches_date_created ON sterile_dispatches(dispatch_date, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_sterile_dispatches_item_lot ON sterile_dispatches(inventory_item_id, lot_number)"),
  ]);
  return d1;
}

async function finalWarehouseAccess(d1: D1Database, user: AuthUser) {
  const roleView = await hasRolePermission(user, "sterile-dispatch", "view");
  const roleRecord = await hasRolePermission(user, "sterile-dispatch", "record");
  if (!roleView) return { warehouse: null, canView: false, canCreate: false, configurationError: "" };
  let warehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE code = 'WH-FIN' AND is_active = 1 LIMIT 1")
    .first<{ id: string; keeperUserId: string; keeperName: string }>();
  if (!warehouse) {
    // Use the factory's existing master data; never create or reactivate a guessed warehouse.
    const candidates = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE warehouse_type = 'finished' AND is_active = 1 ORDER BY code LIMIT 2")
      .all<{id:string;keeperUserId:string;keeperName:string}>();
    if(candidates.results.length!==1)return {warehouse:null,canView:false,canCreate:false,configurationError:candidates.results.length>1?"بیش از یک انبار محصول نهایی فعال است؛ انبار مرجع خروج باید به‌صورت مشخص تعیین شود.":"انبار فعال محصول نهایی تعریف نشده است؛ تنظیمات انبارها را بررسی کنید."};
    warehouse=candidates.results[0];
  }
  if (isWarehouseManager(user)) return { warehouse, canView: true, canCreate: roleRecord };
  const access = await d1.prepare("SELECT can_view as canView, can_record as canRecord, can_edit as canEdit FROM warehouse_user_access WHERE warehouse_id = ? AND user_id = ? LIMIT 1")
    .bind(warehouse.id, user.id).first<{ canView: number; canRecord: number; canEdit: number }>();
  return {
    warehouse,
    canView: warehouse.keeperUserId === user.id || Boolean(access?.canView),
    canCreate: roleRecord && (warehouse.keeperUserId === user.id || Boolean(access?.canView && access?.canRecord)),
  };
}

async function loadData(d1: D1Database, warehouseId: string) {
  const items = await d1.prepare(`SELECT id, warehouse_id as warehouseId, item_name as itemName, unit,
    lot_number as lotNumber, current_qty as currentQty FROM inventory_items
    WHERE warehouse_id = ? AND current_qty > 0 ORDER BY item_name, lot_number`).bind(warehouseId).all();
  const dispatches = await d1.prepare(`SELECT id, dispatch_no as dispatchNo, warehouse_id as warehouseId,
    inventory_item_id as inventoryItemId, item_name as itemName, unit, quantity,
    lot_number as lotNumber, dispatch_date as dispatchDate, dispatch_time as dispatchTime,
    destination_name as destinationName, waybill_no as waybillNo, recipient_name as recipientName,
    driver_name as driverName, vehicle_plate as vehiclePlate, notes, status,
    created_by_name as createdByName, created_at as createdAt
    FROM sterile_dispatches ORDER BY created_at DESC LIMIT 250`).all();
  const excluded=await d1.prepare("SELECT COUNT(*) AS total FROM inventory_items WHERE warehouse_id=? AND current_qty>0 AND trim(lot_number) IN ('','—','-','بدون','نامشخص')").bind(warehouseId).first<{total:number}>();
  return { items: items.results, dispatches: dispatches.results,untraceableCount:excluded?.total||0 };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const d1 = await ensureSchema();
    const access = await finalWarehouseAccess(d1, user);
    if(access.configurationError)return Response.json({error:access.configurationError,code:"FINAL_WAREHOUSE_CONFIGURATION"},{status:409});
    if (!access.warehouse || !access.canView) return Response.json({ error: "دسترسی مشاهده خروج محصول نهایی برای شما فعال نیست." }, { status: 403 });
    return Response.json({ ...(await loadData(d1, access.warehouse.id)), permissions: { canCreate: access.canCreate } });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت حواله‌های خروج انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "sterile-dispatch", "record");
    const payload = await request.json() as Record<string, unknown>;
    const d1 = await ensureSchema();
    const access = await finalWarehouseAccess(d1, user);
    if(access.configurationError)return Response.json({error:access.configurationError,code:"FINAL_WAREHOUSE_CONFIGURATION"},{status:409});
    if (!access.warehouse || !access.canCreate) return Response.json({ error: "دسترسی ثبت خروج از انبار محصول نهایی برای شما فعال نیست." }, { status: 403 });
    const inventoryItemId = String(payload.inventoryItemId || "").trim();
    const quantity = Math.round((Number(payload.quantity) || 0) * 1000) / 1000;
    const dispatchDate = String(payload.dispatchDate || "").trim();
    const dispatchTime = String(payload.dispatchTime || "").trim();
    const destinationName = String(payload.destinationName || "").trim();
    const recipientName = String(payload.recipientName || "").trim();
    if (!inventoryItemId || !Number.isFinite(quantity) || quantity <= 0 || !dispatchDate || !destinationName || !recipientName) {
      return Response.json({ error: "محصول، تعداد، تاریخ خروج، مقصد استریل و تحویل‌گیرنده الزامی است." }, { status: 400 });
    }
    const warehouseId = access.warehouse.id;
    const warehouseKeeperId = access.warehouse.keeperUserId;
    const warehouseKeeperName = access.warehouse.keeperName;
    const operation = await beginOperation(d1, request, user.id, "sterile:create", payload);
    return await operation.run(async () => {
    const item = await d1.prepare(`SELECT id, item_name as itemName, unit, lot_number as lotNumber,
      current_qty as currentQty FROM inventory_items WHERE id = ? AND warehouse_id = ? LIMIT 1`)
      .bind(inventoryItemId, warehouseId).first<{ id: string; itemName: string; unit: string; lotNumber: string; currentQty: number }>();
    if (!item || Number(item.currentQty) < quantity) return Response.json({ error: "موجودی Lot انتخاب‌شده برای این خروج کافی نیست." }, { status: 400 });
    if (item.unit === "عدد" && !Number.isInteger(quantity)) return Response.json({ error: "تعداد خروج برای واحد «عدد» باید عدد صحیح باشد." }, { status: 400 });
    const id = `STD-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    const dispatchNo = `ST-${String(Date.now()).slice(-9)}`;
    const waybillNo = String(payload.waybillNo || "").trim();
    const driverName = String(payload.driverName || "").trim();
    const vehiclePlate = String(payload.vehiclePlate || "").trim();
    const notes = String(payload.notes || "").trim();
    await operation.commit([
      await qcStockMovementGuard(d1,item.itemName,item.lotNumber),
      stockTransactionGuard(d1, item.id, warehouseId, quantity),
      d1.prepare(`INSERT INTO sterile_dispatches (id, dispatch_no, warehouse_id, inventory_item_id,
        item_name, unit, quantity, lot_number, dispatch_date, dispatch_time, destination_name,
        waybill_no, recipient_name, driver_name, vehicle_plate, notes, created_by_user_id, created_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, dispatchNo, warehouseId, item.id, item.itemName, item.unit, quantity, item.lotNumber,
          dispatchDate, dispatchTime, destinationName, waybillNo, recipientName, driverName, vehiclePlate, notes,
          user.id, user.displayName),
      d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?")
        .bind(quantity, dispatchDate, item.id),
      d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name,
        unit, quantity, lot_number, movement_date, requester_user_id, requester_name,
        deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes,
        created_by_user_id, created_by_name) VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(`MOV-${crypto.randomUUID()}`, warehouseId, item.id, item.itemName, item.unit, quantity,
          item.lotNumber, dispatchDate, user.id, user.displayName, user.id, user.displayName,
          warehouseKeeperId || user.id, warehouseKeeperName || user.displayName,
          dispatchNo, `خروج از کارخانه برای استریل · ${destinationName}${waybillNo ? ` · بارنامه ${waybillNo}` : ""}${notes ? ` · ${notes}` : ""}`,
          user.id, user.displayName),
    ], { id });
    return Response.json({ ...(await loadData(d1, warehouseId)), permissions: { canCreate: access.canCreate } }, { status: 201 });
    }, async () => Response.json({...await loadData(d1,warehouseId),permissions:{canCreate:access.canCreate},replayed:true},{status:201}));
  } catch (error) {
    const operationError = operationErrorResponse(error); if (operationError) return operationError;
    const qcError=qcMovementErrorResponse(error);if(qcError)return qcError;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (isStockTransactionConflict(error)) return Response.json({ error: "موجودی هم‌زمان تغییر کرده است؛ فهرست را تازه کنید و مقدار خروج را بررسی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز ثبت خروج استریل برای نقش شما فعال نیست." }, { status: 403 });
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت خروج از کارخانه انجام نشد." }, { status });
  }
}
