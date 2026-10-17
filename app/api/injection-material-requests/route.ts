import { getD1 } from "../../../db";
import { isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";

const fields = `SELECT id, request_no as requestNo, request_date as requestDate, machine_code as machineCode,
  mold_code as moldCode, part_name as partName, material_item_id as materialItemId, material_name as materialName,
  material_lot as materialLot, requested_kg as requestedKg, approved_kg as approvedKg, delivered_kg as deliveredKg,
  consumed_kg as consumedKg, color_type as colorType, color_name as colorName, color_code as colorCode,
  color_weight_kg as colorWeightKg, color_percent as colorPercent, drying_temperature as dryingTemperature,
  status, notes, requested_by_name as requestedByName, approved_by_name as approvedByName, approved_at as approvedAt,
  delivered_by_name as deliveredByName, delivered_at as deliveredAt, created_at as createdAt FROM injection_material_requests`;

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS injection_material_requests (
      id TEXT PRIMARY KEY NOT NULL, request_no TEXT NOT NULL UNIQUE, request_date TEXT NOT NULL,
      machine_code TEXT NOT NULL, mold_code TEXT NOT NULL DEFAULT '', part_name TEXT NOT NULL DEFAULT '',
      material_item_id TEXT NOT NULL, material_name TEXT NOT NULL, material_lot TEXT NOT NULL DEFAULT '',
      requested_kg REAL NOT NULL, approved_kg REAL NOT NULL DEFAULT 0, delivered_kg REAL NOT NULL DEFAULT 0,
      consumed_kg REAL NOT NULL DEFAULT 0, color_type TEXT NOT NULL DEFAULT '', color_name TEXT NOT NULL DEFAULT '',
      color_code TEXT NOT NULL DEFAULT '', color_weight_kg REAL NOT NULL DEFAULT 0, color_percent REAL NOT NULL DEFAULT 0,
      drying_temperature REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'requested', notes TEXT NOT NULL DEFAULT '',
      requested_by_user_id TEXT NOT NULL, requested_by_name TEXT NOT NULL, approved_by_name TEXT NOT NULL DEFAULT '',
      approved_at TEXT NOT NULL DEFAULT '', delivered_by_name TEXT NOT NULL DEFAULT '', delivered_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_injection_material_requests_status_date ON injection_material_requests(status, request_date)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_injection_material_requests_material ON injection_material_requests(material_item_id, material_lot)"),
  ]);
  return d1;
}

async function data(d1: D1Database) {
  const [requests, materials] = await Promise.all([
    d1.prepare(`${fields} ORDER BY created_at DESC LIMIT 250`).all(),
    d1.prepare(`SELECT i.id, i.item_name as itemName, i.lot_number as lotNumber, i.current_qty as currentQty,
      i.unit, i.supplier FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id
      WHERE w.code = 'WH-RAW' AND w.is_active = 1 ORDER BY i.item_name, i.lot_number`).all(),
  ]);
  return { requests: requests.results, materials: materials.results };
}

function value(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }
function amount(payload: Record<string, unknown>, key: string) { return Math.max(0, Number(payload[key]) || 0); }

export async function GET(request: Request) {
  try { const user=await requireSessionUser(request); await requireRolePermission(user,'warehouse:injection','view'); return Response.json(await data(await ensureSchema())); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "دریافت درخواست مواد تزریق انجام نشد." }, { status: error instanceof Error && error.message==='ROLE_PERMISSION_DENIED'?403:error instanceof Error && error.message==='AUTH_REQUIRED'?401:500 }); }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = value(payload, "action") || "create";
    await requireRolePermission(user,'warehouse:injection',action==='create'?'record':['approve','deliver'].includes(action)?'approve':'edit');
    const d1 = await ensureSchema();
    if (action === "create") {
      await requireRolePermission(user, "forms", "record");
      if (!user.roleTitle.includes("تزریق") && !isProductionManager(user)) return Response.json({ error: "ثبت درخواست مواد فقط برای سرپرست تزریق فعال است." }, { status: 403 });
      const materialItemId = value(payload, "materialItemId"); const requestedKg = amount(payload, "requestedKg");
      const material = await d1.prepare(`SELECT i.item_name as itemName, i.lot_number as lotNumber FROM inventory_items i
        JOIN warehouses w ON w.id = i.warehouse_id WHERE i.id = ? AND w.code = 'WH-RAW'`).bind(materialItemId).first<{ itemName: string; lotNumber: string }>();
      if (!material || requestedKg <= 0) return Response.json({ error: "ماده اولیه و وزن درخواستی معتبر الزامی است." }, { status: 400 });
      const id = `IMR-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const requestNo = `MR-${String(Date.now()).slice(-9)}`;
      await d1.prepare(`INSERT INTO injection_material_requests (id, request_no, request_date, machine_code, mold_code,
        part_name, material_item_id, material_name, material_lot, requested_kg, color_type, color_name, color_code,
        color_weight_kg, color_percent, drying_temperature, notes, requested_by_user_id, requested_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, requestNo,
        value(payload, "requestDate"), value(payload, "machineCode"), value(payload, "moldCode"), value(payload, "partName"),
        materialItemId, material.itemName, material.lotNumber, requestedKg, value(payload, "colorType"), value(payload, "colorName"),
        value(payload, "colorCode"), amount(payload, "colorWeightKg"), amount(payload, "colorPercent"),
        amount(payload, "dryingTemperature"), value(payload, "notes"), user.id, user.displayName).run();
    } else {
      await requireRolePermission(user, "warehouse", action === "approve" || action === "deliver" ? "approve" : "edit");
      const id = value(payload, "id");
      const current = await d1.prepare(`${fields} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
      if (!current) return Response.json({ error: "درخواست مواد پیدا نشد." }, { status: 404 });
      if (action === "approve") {
        const approvedKg = amount(payload, "approvedKg") || Number(current.requestedKg);
        await d1.prepare("UPDATE injection_material_requests SET approved_kg = ?, status = 'approved', approved_by_name = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'requested'").bind(approvedKg, user.displayName, id).run();
      } else if (action === "deliver") {
        const deliveredKg = amount(payload, "deliveredKg") || Number(current.approvedKg);
        const stock = await d1.prepare("SELECT current_qty as currentQty, warehouse_id as warehouseId, unit FROM inventory_items WHERE id = ?").bind(String(current.materialItemId)).first<{ currentQty: number; warehouseId: string; unit: string }>();
        if (!stock || deliveredKg <= 0 || deliveredKg > Number(current.approvedKg) || deliveredKg > Number(stock.currentQty)) return Response.json({ error: "وزن تحویلی از مقدار تأییدشده یا موجودی بیشتر است." }, { status: 400 });
        await d1.batch([
          d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM injection_material_requests r JOIN inventory_items i ON i.id = r.material_item_id
            WHERE r.id = ? AND r.status = 'approved' AND r.approved_kg >= ? AND i.current_qty >= ?)
            THEN 1 ELSE json('INJECTION_DELIVERY_CONFLICT') END`).bind(id, deliveredKg, deliveredKg),
          d1.prepare("UPDATE injection_material_requests SET delivered_kg = ?, status = 'delivered', delivered_by_name = ?, delivered_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'approved'").bind(deliveredKg, user.displayName, id),
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?").bind(deliveredKg, String(current.requestDate), String(current.materialItemId)),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity,
            lot_number, movement_date, requester_name, deliverer_name, keeper_name, reference_no, notes,
            created_by_user_id, created_by_name) VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(`MOV-${crypto.randomUUID()}`, stock.warehouseId, String(current.materialItemId), String(current.materialName), stock.unit,
              deliveredKg, String(current.materialLot), String(current.requestDate), String(current.requestedByName), user.displayName,
              user.displayName, String(current.requestNo), "تحویل مواد برای برنامه تزریق", user.id, user.displayName),
        ]);
      } else if (action === "return-remainder") {
        const remainder = Math.max(0, Number(current.deliveredKg) - Number(current.consumedKg));
        if (!remainder) return Response.json({ error: "باقیمانده‌ای برای برگشت وجود ندارد." }, { status: 400 });
        const stock = await d1.prepare("SELECT warehouse_id as warehouseId, unit FROM inventory_items WHERE id = ?").bind(String(current.materialItemId)).first<{ warehouseId: string; unit: string }>();
        if (!stock) return Response.json({ error: "ردیف موجودی ماده پیدا نشد." }, { status: 400 });
        await d1.batch([
          d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM injection_material_requests WHERE id = ? AND status = 'delivered'
            AND delivered_kg - consumed_kg = ?) THEN 1 ELSE json('INJECTION_RETURN_CONFLICT') END`).bind(id, remainder),
          d1.prepare("UPDATE injection_material_requests SET delivered_kg = consumed_kg, status = 'closed' WHERE id = ?").bind(id),
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty + ?, last_movement_at = ? WHERE id = ?").bind(remainder, String(current.requestDate), String(current.materialItemId)),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity,
            lot_number, movement_date, requester_name, deliverer_name, keeper_name, reference_no, notes,
            created_by_user_id, created_by_name) VALUES (?, 'return', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(`MOV-${crypto.randomUUID()}`, stock.warehouseId, String(current.materialItemId), String(current.materialName), stock.unit,
              remainder, String(current.materialLot), String(current.requestDate), String(current.requestedByName), user.displayName,
              user.displayName, String(current.requestNo), "برگشت باقیمانده مواد نو تزریق", user.id, user.displayName),
        ]);
      } else return Response.json({ error: "عملیات درخواست مواد شناخته نشد." }, { status: 400 });
    }
    return Response.json(await data(d1), { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    const message = error instanceof Error ? error.message : "ثبت درخواست مواد انجام نشد.";
    if (/malformed JSON|INJECTION_.*CONFLICT/i.test(message)) return Response.json({ error: "وضعیت درخواست یا موجودی تغییر کرده است؛ اطلاعات را تازه‌سازی کنید. هیچ تغییر ناقصی ثبت نشد." }, { status: 409 });
    return Response.json({ error: message }, { status: message === "ROLE_PERMISSION_DENIED" ? 403 : 500 });
  }
}
