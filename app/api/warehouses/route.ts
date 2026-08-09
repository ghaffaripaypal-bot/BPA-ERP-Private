import { getD1 } from "../../../db";
import { AuthUser, requireSessionUser } from "../../../db/auth";

const selectWarehouses = `SELECT id, code, name, warehouse_type as warehouseType,
  keeper_user_id as keeperUserId, keeper_name as keeperName, is_active as isActive,
  created_by_user_id as createdByUserId, created_at as createdAt FROM warehouses`;
const selectItems = `SELECT id, warehouse_id as warehouseId, item_name as itemName, barcode,
  item_category as itemCategory, unit, supplier, lot_number as lotNumber,
  current_qty as currentQty, min_qty as minQty, reorder_qty as reorderQty, last_movement_at as lastMovementAt,
  created_at as createdAt FROM inventory_items`;
const selectMovements = `SELECT m.id, m.movement_type as movementType, m.warehouse_id as warehouseId,
  w.name as warehouseName, m.item_id as itemId, m.item_name as itemName, m.unit, m.quantity,
  m.supplier, m.lot_number as lotNumber, m.movement_date as movementDate,
  m.requester_user_id as requesterUserId, m.requester_name as requesterName,
  m.deliverer_user_id as delivererUserId, m.deliverer_name as delivererName,
  m.keeper_user_id as keeperUserId, m.keeper_name as keeperName,
  m.reference_no as referenceNo, m.notes, m.created_by_user_id as createdByUserId,
  m.created_by_name as createdByName, m.created_at as createdAt FROM inventory_movements m
  JOIN warehouses w ON w.id = m.warehouse_id`;

const defaultWarehouses = [
  ["WH-RAW", "انبار مواد اولیه", "raw"],
  ["WH-FIN", "انبار محصول نهایی", "finished"],
  ["WH-CONS", "انبار مصرفی", "consumable"],
  ["WH-LABEL", "انبار لیبل", "label"],
  ["WH-SCRAP", "انبار ضایعات", "scrap"],
  ["WH-MILL", "انبار آسیاب", "scrap"],
  ["WH-CLEAN", "انبار کلین‌روم", "cleanroom"],
  ["WH-PACK", "انبار بسته‌بندی", "packaging"],
] as const;

function isWarehouseManager(user: AuthUser) {
  return user.roleTitle.includes("مدیر تولید") || user.roleTitle.includes("سرپرست انبارها");
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      warehouse_type TEXT NOT NULL DEFAULT 'general', keeper_user_id TEXT NOT NULL DEFAULT '',
      keeper_name TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT 'system', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '',
      item_category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', supplier TEXT NOT NULL DEFAULT '',
      lot_number TEXT NOT NULL DEFAULT '', current_qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0, reorder_qty REAL NOT NULL DEFAULT 0,
      last_movement_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_movements (
      id TEXT PRIMARY KEY NOT NULL, movement_type TEXT NOT NULL, warehouse_id TEXT NOT NULL,
      item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL,
      supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '', movement_date TEXT NOT NULL,
      requester_user_id TEXT NOT NULL DEFAULT '', requester_name TEXT NOT NULL DEFAULT '',
      deliverer_user_id TEXT NOT NULL DEFAULT '', deliverer_name TEXT NOT NULL DEFAULT '',
      keeper_user_id TEXT NOT NULL DEFAULT '', keeper_name TEXT NOT NULL DEFAULT '',
      reference_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_items_warehouse_lot ON inventory_items(warehouse_id, item_name, lot_number)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_movements_warehouse_created ON inventory_movements(warehouse_id, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS warehouse_user_access (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, user_id TEXT NOT NULL,
      can_view INTEGER NOT NULL DEFAULT 1, can_record INTEGER NOT NULL DEFAULT 0,
      can_edit INTEGER NOT NULL DEFAULT 0, can_approve INTEGER NOT NULL DEFAULT 0,
      updated_by_user_id TEXT NOT NULL DEFAULT 'system', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_warehouse_user_access_warehouse_user ON warehouse_user_access(warehouse_id, user_id)"),
  ]);
  const itemColumns = await d1.prepare("PRAGMA table_info(inventory_items)").all<{ name: string }>();
  if (!itemColumns.results.some((column) => column.name === "barcode")) {
    await d1.prepare("ALTER TABLE inventory_items ADD COLUMN barcode TEXT NOT NULL DEFAULT ''").run();
  }
  const count = await d1.prepare("SELECT count(*) as total FROM warehouses").first<{ total: number }>();
  if (!Number(count?.total)) {
    await d1.batch(defaultWarehouses.map(([code, name, type]) => d1.prepare(`INSERT INTO warehouses
      (id, code, name, warehouse_type, keeper_user_id, keeper_name, created_by_user_id)
      VALUES (?, ?, ?, ?, 'usr-ghavamzadeh', 'خانم قوام‌زاده', 'system')`)
      .bind(`WHS-${code}`, code, name, type)));
  }
  await d1.batch(defaultWarehouses.map(([code, name, type]) => d1.prepare(`INSERT OR IGNORE INTO warehouses
    (id, code, name, warehouse_type, keeper_user_id, keeper_name, created_by_user_id)
    VALUES (?, ?, ?, ?, 'usr-ghavamzadeh', 'خانم قوام‌زاده', 'system')`)
    .bind(`WHS-${code}`, code, name, type)));
  await d1.prepare(`INSERT OR IGNORE INTO warehouse_user_access (id, warehouse_id, user_id, can_view, can_record, can_edit, can_approve, updated_by_user_id)
    SELECT 'ACCESS-' || w.id || '-' || w.keeper_user_id, w.id, w.keeper_user_id, 1, 1, 1, 1, 'system'
    FROM warehouses w WHERE w.keeper_user_id <> ''`).run();
  return d1;
}

function text(payload: Record<string, unknown>, key: string) {
  return String(payload[key] ?? "").trim();
}

function amount(payload: Record<string, unknown>, key: string) {
  return Math.round((Number(payload[key]) || 0) * 1000) / 1000;
}

async function person(d1: D1Database, id: string) {
  if (!id) return { id: "", name: "" };
  const user = await d1.prepare("SELECT id, display_name as displayName FROM factory_users WHERE id = ? AND is_active = 1").bind(id).first<{ id: string; displayName: string }>();
  return user ? { id: user.id, name: user.displayName } : { id: "", name: "" };
}

async function accessFor(d1: D1Database, user: AuthUser) {
  const accesses = await d1.prepare("SELECT warehouse_id as warehouseId, user_id as userId, can_view as canView, can_record as canRecord, can_edit as canEdit, can_approve as canApprove, updated_at as updatedAt FROM warehouse_user_access WHERE user_id = ?").bind(user.id).all();
  return accesses.results as Array<{ warehouseId: string; userId: string; canView: number; canRecord: number; canEdit: number; canApprove: number; updatedAt: string }>;
}

async function readData(d1: D1Database, user?: AuthUser) {
  const [warehouses, items, movements, allAccesses] = await Promise.all([
    d1.prepare(`${selectWarehouses} ORDER BY is_active DESC, name`).all(),
    d1.prepare(`${selectItems} ORDER BY item_name, lot_number`).all(),
    d1.prepare(`${selectMovements} ORDER BY m.created_at DESC LIMIT 250`).all(),
    d1.prepare("SELECT warehouse_id as warehouseId, user_id as userId, can_view as canView, can_record as canRecord, can_edit as canEdit, can_approve as canApprove, updated_at as updatedAt FROM warehouse_user_access").all(),
  ]);
  if (!user || isWarehouseManager(user)) return { warehouses: warehouses.results, items: items.results, movements: movements.results, accesses: allAccesses.results };
  const own = (allAccesses.results as Array<{ warehouseId: string; userId: string; canView: number }>).filter((access) => access.userId === user.id && Number(access.canView));
  const allowedIds = new Set(own.map((access) => access.warehouseId));
  for (const warehouse of warehouses.results as Array<{ id: string; keeperUserId: string }>) if (warehouse.keeperUserId === user.id) allowedIds.add(warehouse.id);
  return {
    warehouses: (warehouses.results as Array<{ id: string }>).filter((warehouse) => allowedIds.has(warehouse.id)),
    items: (items.results as Array<{ warehouseId: string }>).filter((item) => allowedIds.has(item.warehouseId)),
    movements: (movements.results as Array<{ warehouseId: string }>).filter((movement) => allowedIds.has(movement.warehouseId)),
    accesses: own,
  };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const d1 = await ensureSchema();
    const data = await readData(d1, user);
    const ownAccess = await accessFor(d1, user);
    const canMove = isWarehouseManager(user) || ownAccess.some((access) => Number(access.canRecord) || Number(access.canEdit));
    return Response.json({ ...data, permissions: { canManage: isWarehouseManager(user), canMove, access: ownAccess } });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "دریافت اطلاعات انبار انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    const d1 = await ensureSchema();

    if (action === "create-warehouse" || action === "update-warehouse") {
      if (!isWarehouseManager(user)) return Response.json({ error: "تعریف و ویرایش انبار فقط برای سرپرست انبارها و مدیر تولید فعال است." }, { status: 403 });
      const code = text(payload, "code").toUpperCase().replace(/[^A-Z0-9-]/g, "");
      const name = text(payload, "name");
      if (!code || !name) return Response.json({ error: "کد و نام انبار الزامی است." }, { status: 400 });
      const keeper = await person(d1, text(payload, "keeperUserId"));
      if (action === "update-warehouse") {
        const id = text(payload, "id");
        if (!id) return Response.json({ error: "شناسه انبار الزامی است." }, { status: 400 });
        await d1.prepare(`UPDATE warehouses SET code = ?, name = ?, warehouse_type = ?, keeper_user_id = ?, keeper_name = ?, is_active = ? WHERE id = ?`).bind(
          code, name, text(payload, "warehouseType") || "general", keeper.id, keeper.name, payload.isActive === false ? 0 : 1, id,
        ).run();
      } else {
        const id = `WHS-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        await d1.prepare(`INSERT INTO warehouses (id, code, name, warehouse_type, keeper_user_id, keeper_name, is_active, created_by_user_id)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?)`).bind(id, code, name, text(payload, "warehouseType") || "general", keeper.id, keeper.name, user.id).run();
      }
      return Response.json(await readData(d1, user));
    }

    if (action === "set-access") {
      if (!isWarehouseManager(user)) return Response.json({ error: "تنظیم سطح دسترسی انبار فقط برای مدیر تولید و سرپرست انبارها فعال است." }, { status: 403 });
      const warehouseId = text(payload, "warehouseId"); const userId = text(payload, "userId");
      if (!warehouseId || !userId) return Response.json({ error: "انبار و کاربر را انتخاب کنید." }, { status: 400 });
      const canView = payload.canView === false ? 0 : 1;
      const existing = await d1.prepare("SELECT id FROM warehouse_user_access WHERE warehouse_id = ? AND user_id = ? LIMIT 1").bind(warehouseId, userId).first<{ id: string }>();
      if (existing) await d1.prepare("UPDATE warehouse_user_access SET can_view = ?, can_record = ?, can_edit = ?, can_approve = ?, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(canView, payload.canRecord ? 1 : 0, payload.canEdit ? 1 : 0, payload.canApprove ? 1 : 0, user.id, existing.id).run();
      else await d1.prepare("INSERT INTO warehouse_user_access (id, warehouse_id, user_id, can_view, can_record, can_edit, can_approve, updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(`ACCESS-${crypto.randomUUID().slice(0, 10)}`, warehouseId, userId, canView, payload.canRecord ? 1 : 0, payload.canEdit ? 1 : 0, payload.canApprove ? 1 : 0, user.id).run();
      return Response.json(await readData(d1, user));
    }

    if (action === "set-reorder") {
      if (!isWarehouseManager(user)) return Response.json({ error: "تنظیم حداقل موجودی و مقدار سفارش فقط برای مدیر تولید و سرپرست انبارها فعال است." }, { status: 403 });
      const itemId = text(payload, "itemId"); const minQty = amount(payload, "minQty"); const reorderQty = amount(payload, "reorderQty");
      if (!itemId || minQty < 0 || reorderQty < 0) return Response.json({ error: "قلم و مقادیر معتبر را وارد کنید." }, { status: 400 });
      await d1.prepare("UPDATE inventory_items SET min_qty = ?, reorder_qty = ? WHERE id = ?").bind(minQty, reorderQty, itemId).run();
      return Response.json(await readData(d1, user));
    }

    if (action === "record-movement") {
      const warehouseId = text(payload, "warehouseId");
      const movementType = text(payload, "movementType");
      const qty = amount(payload, "quantity");
      let itemName = text(payload, "itemName");
      let unit = text(payload, "unit") || "عدد";
      const requestedItemId = text(payload, "itemId");
      const date = text(payload, "movementDate");
      if (!warehouseId || !["in", "out", "return"].includes(movementType) || !qty || qty <= 0 || (!itemName && !requestedItemId) || !date) {
        return Response.json({ error: "نوع گردش، انبار، کالا، مقدار و تاریخ الزامی است." }, { status: 400 });
      }
      const warehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND is_active = 1").bind(warehouseId).first<{ id: string; keeperUserId: string; keeperName: string }>();
      if (!warehouse) return Response.json({ error: "انبار فعال پیدا نشد." }, { status: 404 });
      const ownAccess = await accessFor(d1, user);
      const access = ownAccess.find((item) => item.warehouseId === warehouseId);
      if (!isWarehouseManager(user) && warehouse.keeperUserId !== user.id && !Number(access?.canRecord) && !Number(access?.canEdit)) return Response.json({ error: "برای ثبت گردش در این انبار دسترسی ندارید." }, { status: 403 });
      let lot = text(payload, "lotNumber");
      let item = requestedItemId
        ? await d1.prepare(`${selectItems} WHERE id = ? AND warehouse_id = ? LIMIT 1`).bind(requestedItemId, warehouseId).first<{ id: string; itemName: string; lotNumber: string; currentQty: number; unit: string }>()
        : await d1.prepare(`${selectItems} WHERE warehouse_id = ? AND item_name = ? AND lot_number = ? LIMIT 1`).bind(warehouseId, itemName, lot).first<{ id: string; itemName: string; lotNumber: string; currentQty: number; unit: string }>();
      if (requestedItemId && item) { itemName = item.itemName; lot = item.lotNumber; unit = item.unit; }
      if (movementType === "out" && (!item || Number(item.currentQty) < qty)) return Response.json({ error: "موجودی این کالا برای خروج کافی نیست." }, { status: 400 });
      if (!item) {
        if (movementType === "out") return Response.json({ error: "کالای انتخاب‌شده در این انبار وجود ندارد." }, { status: 400 });
        const id = `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        await d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, item_category, unit, supplier, lot_number, current_qty, min_qty, last_movement_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`).bind(id, warehouseId, itemName, text(payload, "itemCategory"), unit, text(payload, "supplier"), lot, date).run();
        item = { id, itemName, lotNumber: lot, currentQty: 0, unit };
      }
      const requester = await person(d1, text(payload, "requesterUserId"));
      const deliverer = await person(d1, text(payload, "delivererUserId"));
      const delta = movementType === "out" ? -qty : qty;
      const movementId = `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      await d1.batch([
        d1.prepare("UPDATE inventory_items SET current_qty = current_qty + ?, unit = ?, supplier = CASE WHEN ? <> '' THEN ? ELSE supplier END, last_movement_at = ? WHERE id = ?")
          .bind(delta, unit, text(payload, "supplier"), text(payload, "supplier"), date, item.id),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
          requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
          movementId, movementType, warehouseId, item.id, itemName, unit, qty, text(payload, "supplier"), lot, date,
          requester.id, requester.name, deliverer.id, deliverer.name, warehouse.keeperUserId || user.id, warehouse.keeperName || user.displayName,
          text(payload, "referenceNo"), text(payload, "notes"), user.id, user.displayName,
        ),
      ]);
      return Response.json(await readData(d1, user), { status: 201 });
    }

    if (action === "import-initial") {
      if (!isWarehouseManager(user)) return Response.json({ error: "ورود اولیه از Excel فقط برای سرپرست انبارها و مدیر تولید فعال است." }, { status: 403 });
      const warehouseId = text(payload, "warehouseId");
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      const movementDate = text(payload, "movementDate");
      if (!warehouseId || !movementDate || !rows.length) return Response.json({ error: "انبار، تاریخ و حداقل یک ردیف معتبر الزامی است." }, { status: 400 });
      if (rows.length > 1000) return Response.json({ error: "در هر ورود اولیه حداکثر ۱۰۰۰ ردیف قابل ثبت است." }, { status: 400 });
      const warehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND is_active = 1").bind(warehouseId).first<{ id: string; keeperUserId: string; keeperName: string }>();
      if (!warehouse) return Response.json({ error: "انبار فعال پیدا نشد." }, { status: 404 });
      const existing = await d1.prepare("SELECT count(*) as total FROM inventory_items WHERE warehouse_id = ?").bind(warehouseId).first<{ total: number }>();
      if (Number(existing?.total)) return Response.json({ error: "برای این انبار قبلاً موجودی ثبت شده است. برای جلوگیری از دوباره‌کاری، ورودهای بعدی را از فرم «ورود کالا» ثبت کنید." }, { status: 400 });
      const referenceNo = `EXCEL-INITIAL-${Date.now()}`;
      const statements: D1PreparedStatement[] = [];
      let accepted = 0;
      for (const rawRow of rows) {
        const row = rawRow as Record<string, unknown>;
        const itemName = text(row, "itemName");
        const quantity = amount(row, "quantity");
        if (!itemName || quantity < 0) continue;
        const itemId = `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        const unit = text(row, "unit") || "عدد";
        const supplier = text(row, "supplier");
        const lot = text(row, "lotNumber");
        statements.push(d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, barcode, item_category, unit, supplier, lot_number, current_qty, min_qty, last_movement_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`).bind(itemId, warehouseId, itemName, text(row, "barcode"), text(row, "itemCategory"), unit, supplier, lot, quantity, movementDate));
        if (quantity > 0) statements.push(d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
            requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
            VALUES (?, 'initial_import', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
            `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, warehouseId, itemId, itemName, unit, quantity, supplier, lot, movementDate,
            user.id, user.displayName, user.id, user.displayName, warehouse.keeperUserId || user.id, warehouse.keeperName || user.displayName,
            referenceNo, "ورود اولیه از Excel", user.id, user.displayName,
          ));
        accepted++;
      }
      if (!accepted) return Response.json({ error: "هیچ ردیف معتبر دارای نام کالا و مقدار بیشتر از صفر پیدا نشد." }, { status: 400 });
      for (let start = 0; start < statements.length; start += 100) {
        await d1.batch(statements.slice(start, start + 100));
      }
      return Response.json({ ...(await readData(d1, user)), imported: accepted, referenceNo }, { status: 201 });
    }

    return Response.json({ error: "عملیات انبار شناخته نشد." }, { status: 400 });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت عملیات انبار انجام نشد." }, { status: 500 });
  }
}
