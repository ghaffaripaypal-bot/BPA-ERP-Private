import { getD1 } from "../../../db";
import { AuthUser, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";

type RequestLineInput = { bomLineId?: unknown; inventoryItemId?: unknown; requestedQty?: unknown };
type FulfillmentInput = { lineId?: unknown; inventoryItemId?: unknown; quantity?: unknown };

const requestFields = `SELECT r.id, r.request_no as requestNo, r.production_order_id as productionOrderId,
  r.order_code as orderCode, r.product_name as productName, r.bom_revision_id as bomRevisionId,
  r.bom_revision_no as bomRevisionNo, r.cleanroom_warehouse_id as cleanroomWarehouseId,
  r.status, r.needed_date as neededDate, r.notes, r.requested_by_user_id as requestedByUserId,
  r.requested_by_name as requestedByName, r.completed_by_name as completedByName,
  r.completed_at as completedAt, r.created_at as createdAt FROM cleanroom_material_requests r`;

function isProductionSupervisor(user: AuthUser) {
  return /سرپرست تولید|کمک.?سرپرست تولید/.test(user.roleTitle);
}

function canView(user: AuthUser) {
  return isProductionManager(user) || isProductionSupervisor(user) || user.roleTitle.includes("انبار کلین‌روم") || user.roleTitle.includes("سرپرست انبارها");
}

function positiveNumber(value: unknown) {
  const amount = Math.round((Number(value) || 0) * 1000) / 1000;
  return amount > 0 ? amount : 0;
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS cleanroom_material_requests (
      id TEXT PRIMARY KEY NOT NULL, request_no TEXT NOT NULL UNIQUE, production_order_id TEXT NOT NULL,
      order_code TEXT NOT NULL, product_name TEXT NOT NULL, bom_revision_id TEXT NOT NULL,
      bom_revision_no INTEGER NOT NULL, cleanroom_warehouse_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested', needed_date TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
      requested_by_user_id TEXT NOT NULL, requested_by_name TEXT NOT NULL,
      completed_by_user_id TEXT NOT NULL DEFAULT '', completed_by_name TEXT NOT NULL DEFAULT '',
      completed_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS cleanroom_material_request_lines (
      id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL, bom_line_id TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL, item_code TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL, per_product_qty REAL NOT NULL DEFAULT 0, requested_qty REAL NOT NULL,
      delivered_qty REAL NOT NULL DEFAULT 0, inventory_item_id TEXT NOT NULL DEFAULT '',
      lot_number TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS cleanroom_material_request_history (
      id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL, action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '', created_by_user_id TEXT NOT NULL,
      created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS assembly_consumptions (
      id TEXT PRIMARY KEY NOT NULL, workflow_record_id TEXT NOT NULL, production_order_id TEXT NOT NULL,
      cleanroom_request_id TEXT NOT NULL, request_line_id TEXT NOT NULL, item_name TEXT NOT NULL,
      unit TEXT NOT NULL, quantity REAL NOT NULL, created_by_user_id TEXT NOT NULL,
      created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_cleanroom_requests_status_created ON cleanroom_material_requests(status, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_cleanroom_requests_order ON cleanroom_material_requests(production_order_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_cleanroom_request_lines_request ON cleanroom_material_request_lines(request_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_cleanroom_request_history_request ON cleanroom_material_request_history(request_id, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_assembly_consumptions_request_line ON assembly_consumptions(cleanroom_request_id, request_line_id)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_catalog (
      id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT '', base_unit TEXT NOT NULL DEFAULT 'عدد', barcode TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT 'system', created_by_name TEXT NOT NULL DEFAULT 'سیستم',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS stock_reservations (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, catalog_item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL,
      source_type TEXT NOT NULL, source_id TEXT NOT NULL, source_line_id TEXT NOT NULL,
      quantity REAL NOT NULL, fulfilled_qty REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
      needed_date TEXT NOT NULL DEFAULT '', created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_reservations_source_line ON stock_reservations(source_type, source_line_id)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY NOT NULL, dedupe_key TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
      title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_view TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0, read_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);
  return d1;
}

async function loadRequests(d1: D1Database) {
  const requests = await d1.prepare(`${requestFields} ORDER BY r.created_at DESC LIMIT 200`).all<Record<string, unknown>>();
  const lines = await d1.prepare(`SELECT id, request_id as requestId, bom_line_id as bomLineId, section,
    item_name as itemName, item_code as itemCode, unit, per_product_qty as perProductQty,
    requested_qty as requestedQty, delivered_qty as deliveredQty,
    COALESCE((SELECT SUM(c.quantity) FROM assembly_consumptions c WHERE c.request_line_id = cleanroom_material_request_lines.id), 0) as consumedQty,
    inventory_item_id as inventoryItemId,
    lot_number as lotNumber, updated_at as updatedAt FROM cleanroom_material_request_lines
    ORDER BY request_id, section, item_name`).all<Record<string, unknown>>();
  const history = await d1.prepare(`SELECT id, request_id as requestId, action, detail,
    created_by_name as createdByName, created_at as createdAt FROM cleanroom_material_request_history
    ORDER BY created_at DESC LIMIT 500`).all<Record<string, unknown>>();
  const groupedLines = new Map<string, Record<string, unknown>[]>();
  for (const line of lines.results) {
    const requestId = String(line.requestId);
    groupedLines.set(requestId, [...(groupedLines.get(requestId) || []), line]);
  }
  return {
    requests: requests.results.map((request) => ({ ...request, lines: groupedLines.get(String(request.id)) || [] })),
    history: history.results,
  };
}

async function cleanroomWarehouse(d1: D1Database) {
  return d1.prepare(`SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName
    FROM warehouses WHERE is_active = 1 AND (code = 'WH-CLEAN' OR warehouse_type = 'cleanroom')
    ORDER BY CASE WHEN code = 'WH-CLEAN' THEN 0 ELSE 1 END LIMIT 1`).first<{ id: string; keeperUserId: string; keeperName: string }>();
}

async function notify(d1: D1Database, userId: string, key: string, title: string, detail: string) {
  if (!userId) return;
  await d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
    VALUES (?, ?, ?, ?, ?, 'cleanroom-requests')`).bind(`NTF-${crypto.randomUUID()}`, key, userId, title, detail).run();
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canView(user)) return Response.json({ error: "مشاهده درخواست‌های کلین‌روم برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = await ensureSchema();
    const cleanroom = await cleanroomWarehouse(d1);
    const stock = cleanroom
      ? await d1.prepare(`SELECT id, item_name as itemName, unit, lot_number as lotNumber,
          current_qty as currentQty FROM inventory_items
          WHERE warehouse_id = ? AND current_qty > 0 ORDER BY item_name, lot_number`).bind(cleanroom.id).all()
      : { results: [] };
    return Response.json({ ...(await loadRequests(d1)), stock: stock.results });
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت درخواست‌های کلین‌روم انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = String(payload.action || "create");
    await requireRolePermission(user, "cleanroom-requests", action === "deliver" ? "approve" : "record");
    const d1 = await ensureSchema();
    const cleanroom = await cleanroomWarehouse(d1);
    if (!cleanroom) return Response.json({ error: "انبار کلین‌روم فعال تعریف نشده است." }, { status: 400 });

    if (action === "create") {
      if (!isProductionSupervisor(user)) return Response.json({ error: "ثبت درخواست قطعه فقط برای سرپرست یا کمک‌سرپرست تولید فعال است." }, { status: 403 });
      const productionOrderId = String(payload.productionOrderId || "").trim();
      const productId = String(payload.productId || "").trim();
      const neededDate = String(payload.neededDate || "").trim();
      const inputLines = Array.isArray(payload.lines) ? payload.lines as RequestLineInput[] : [];
      if (!neededDate || !inputLines.length) return Response.json({ error: "تاریخ نیاز و حداقل یک قلم الزامی است." }, { status: 400 });
      const order = productionOrderId
        ? await d1.prepare(`SELECT id, order_code as orderCode, product_name as productName,
          bom_revision_id as bomRevisionId, bom_revision_no as bomRevisionNo, status
          FROM production_orders WHERE id = ? LIMIT 1`).bind(productionOrderId).first<{ id: string; orderCode: string; productName: string; bomRevisionId: string; bomRevisionNo: number; status: string }>()
        : null;
      if (productionOrderId && (!order || order.status !== "released")) return Response.json({ error: "دستور تولید فعال پیدا نشد." }, { status: 400 });
      const productBom = !order && productId ? await d1.prepare(`SELECT p.name as productName, r.id as bomRevisionId, r.revision_no as bomRevisionNo
        FROM products p JOIN bom_revisions r ON r.product_id = p.id
        WHERE p.id = ? AND p.is_active = 1 AND r.status = 'active' ORDER BY r.revision_no DESC LIMIT 1`)
        .bind(productId).first<{ productName: string; bomRevisionId: string; bomRevisionNo: number }>() : null;
      if (productId && !order && !productBom) return Response.json({ error: "BOM فعال محصول انتخاب‌شده در دسترس نیست." }, { status: 400 });
      const context = order || productBom;
      if (order) {
        const existing = await d1.prepare("SELECT id FROM cleanroom_material_requests WHERE production_order_id = ? AND status <> 'cancelled' LIMIT 1").bind(order.id).first();
        if (existing) return Response.json({ error: "برای این دستور تولید قبلاً درخواست کلین‌روم ثبت شده است." }, { status: 409 });
      }
      const bomLines = await d1.prepare(`SELECT id, section, item_name as itemName, item_code as itemCode,
        quantity, unit FROM bom_lines WHERE bom_revision_id = ?`).bind(context?.bomRevisionId || "").all<{ id: string; section: string; itemName: string; itemCode: string; quantity: string; unit: string }>();
      const bomById = new Map(bomLines.results.map((line) => [line.id, line]));
      const selected = [] as Array<{ source: { id: string; section: string; itemName: string; itemCode: string; quantity: string; unit: string }; requestedQty: number }>;
      for (const line of inputLines) {
        const requestedQty = positiveNumber(line.requestedQty);
        if (!requestedQty) return Response.json({ error: "مقدار همه ردیف‌ها باید مثبت باشد." }, { status: 400 });
        const bomLine = bomById.get(String(line.bomLineId || ""));
        if (bomLine && requestedQty > 0) { selected.push({ source: bomLine, requestedQty }); continue; }
        if (context || line.bomLineId) return Response.json({ error: "قطعه انتخاب‌شده متعلق به BOM این محصول یا برنامه نیست." }, { status: 400 });
        const inventoryItemId = String(line.inventoryItemId || "").trim();
        if (!inventoryItemId || requestedQty <= 0) continue;
        const item = await d1.prepare("SELECT id, item_name as itemName, unit FROM inventory_items WHERE id = ? AND warehouse_id = ? AND current_qty > 0").bind(inventoryItemId, cleanroom.id).first<{ id: string; itemName: string; unit: string }>();
        if (item) selected.push({ source: { id: item.id, section: "موجودی کلین‌روم", itemName: item.itemName, itemCode: "", quantity: "0", unit: item.unit }, requestedQty });
      }
      if (!selected.length || selected.length !== inputLines.length) return Response.json({ error: "همه ردیف‌ها باید قلم معتبر با مقدار مثبت داشته باشند." }, { status: 400 });
      if (new Set(selected.map(row => row.source.id)).size !== selected.length) return Response.json({ error: "قطعه تکراری را در یک ردیف ثبت کنید." }, { status: 400 });
      const id = `CRQ-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
      const requestNo = `CR-${String(Date.now()).slice(-9)}`;
      const statements: D1PreparedStatement[] = [
        d1.prepare(`INSERT INTO cleanroom_material_requests (id, request_no, production_order_id, order_code,
          product_name, bom_revision_id, bom_revision_no, cleanroom_warehouse_id, needed_date, notes,
          requested_by_user_id, requested_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, requestNo, order?.id || "", order?.orderCode || "", context?.productName || "درخواست عمومی", context?.bomRevisionId || "", context?.bomRevisionNo || 0,
            cleanroom.id, neededDate, String(payload.notes || "").trim(), user.id, user.displayName),
        d1.prepare(`INSERT INTO cleanroom_material_request_history (id, request_id, action, detail,
          created_by_user_id, created_by_name) VALUES (?, ?, 'created', ?, ?, ?)`)
          .bind(`CRH-${crypto.randomUUID()}`, id, `درخواست ${selected.length} قلم ${order ? `بر اساس ${order.orderCode}` : "بدون وابستگی به ابلاغ"}`, user.id, user.displayName),
      ];
      const catalogRows = await d1.prepare("SELECT id, name FROM inventory_catalog").all<{ id: string; name: string }>();
      const catalogByName = new Map(catalogRows.results.map((row) => [row.name, row.id]));
      for (const line of selected) {
        const lineId = `CRL-${crypto.randomUUID()}`;
        let catalogItemId = catalogByName.get(line.source.itemName);
        if (!catalogItemId) {
          catalogItemId = `CAT-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; catalogByName.set(line.source.itemName, catalogItemId);
          statements.push(d1.prepare(`INSERT INTO inventory_catalog (id, code, name, category, base_unit, created_by_user_id, created_by_name)
            VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(catalogItemId, `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, line.source.itemName, line.source.section, line.source.unit || "عدد", user.id, user.displayName));
        }
        statements.push(d1.prepare(`INSERT INTO cleanroom_material_request_lines (id, request_id, bom_line_id,
          section, item_name, item_code, unit, per_product_qty, requested_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(lineId, id, line.source.id, line.source.section, line.source.itemName,
            line.source.itemCode, line.source.unit || "عدد", positiveNumber(line.source.quantity), line.requestedQty));
        statements.push(d1.prepare(`INSERT INTO stock_reservations (id, warehouse_id, catalog_item_id, item_name, source_type,
          source_id, source_line_id, quantity, needed_date, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, 'cleanroom_request', ?, ?, ?, ?, ?, ?)`)
          .bind(`RSV-${crypto.randomUUID()}`, cleanroom.id, catalogItemId, line.source.itemName, id, lineId, line.requestedQty, neededDate, user.id, user.displayName));
      }
      await d1.batch(statements);
      await notify(d1, cleanroom.keeperUserId, `cleanroom-request:${id}`, "درخواست جدید قطعات مونتاژ", `${requestNo} ${order ? `برای ${order.productName}` : "به‌صورت عمومی"} ثبت شد.`);
    } else if (action === "deliver") {
      const requestId = String(payload.requestId || "").trim();
      const fulfillments = Array.isArray(payload.fulfillments) ? payload.fulfillments as FulfillmentInput[] : [];
      const current = await d1.prepare(`${requestFields} WHERE r.id = ?`).bind(requestId).first<{ id: string; requestNo: string; status: string; requestedByUserId: string; requestedByName: string; productName: string }>();
      if (!current) return Response.json({ error: "درخواست پیدا نشد." }, { status: 404 });
      const access = await d1.prepare("SELECT can_approve as canApprove FROM warehouse_user_access WHERE warehouse_id = ? AND user_id = ? LIMIT 1").bind(cleanroom.id, user.id).first<{ canApprove: number }>();
      const canDeliver = cleanroom.keeperUserId === user.id || user.roleTitle.includes("سرپرست انبارها") || Boolean(access?.canApprove);
      if (!canDeliver) return Response.json({ error: "ثبت تحویل فقط برای مسئول یا تأییدکننده انبار کلین‌روم فعال است." }, { status: 403 });
      if (!["requested", "partially_delivered"].includes(current.status)) return Response.json({ error: "این درخواست قابل تحویل نیست." }, { status: 400 });
      const requestLines = await d1.prepare("SELECT id, requested_qty as requestedQty, delivered_qty as deliveredQty FROM cleanroom_material_request_lines WHERE request_id = ?").bind(requestId).all<{ id: string; requestedQty: number; deliveredQty: number }>();
      const lineMap = new Map(requestLines.results.map((line) => [line.id, line]));
      const statements: D1PreparedStatement[] = [];
      let deliveredAny = false;
      for (const input of fulfillments) {
        const line = lineMap.get(String(input.lineId || ""));
        const inventoryItemId = String(input.inventoryItemId || "").trim();
        const quantity = positiveNumber(input.quantity);
        if (!line || !inventoryItemId || !quantity) continue;
        if (Number(line.deliveredQty) + quantity > Number(line.requestedQty) + 0.0001) return Response.json({ error: "مقدار تحویل یک ردیف از مقدار درخواست‌شده بیشتر است." }, { status: 400 });
        const item = await d1.prepare(`SELECT id, item_name as itemName, unit, lot_number as lotNumber,
          current_qty as currentQty FROM inventory_items WHERE id = ? AND warehouse_id = ?`).bind(inventoryItemId, cleanroom.id).first<{ id: string; itemName: string; unit: string; lotNumber: string; currentQty: number }>();
        if (!item || Number(item.currentQty) < quantity) return Response.json({ error: `موجودی قلم ${item?.itemName || inventoryItemId} کافی نیست.` }, { status: 400 });
        deliveredAny = true;
        statements.push(
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?").bind(quantity, String(payload.deliveryDate || ""), item.id),
          d1.prepare("UPDATE cleanroom_material_request_lines SET delivered_qty = delivered_qty + ?, inventory_item_id = ?, lot_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(quantity, item.id, item.lotNumber, line.id),
          d1.prepare(`UPDATE stock_reservations SET fulfilled_qty = MIN(quantity, fulfilled_qty + ?),
            status = CASE WHEN fulfilled_qty + ? + 0.0001 >= quantity THEN 'fulfilled' ELSE 'active' END,
            updated_at = CURRENT_TIMESTAMP WHERE source_type = 'cleanroom_request' AND source_line_id = ?`).bind(quantity, quantity, line.id),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit,
            quantity, lot_number, movement_date, requester_name, deliverer_user_id, deliverer_name,
            keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
            VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(`MOV-${crypto.randomUUID()}`, cleanroom.id, item.id, item.itemName, item.unit, quantity,
              item.lotNumber, String(payload.deliveryDate || ""), current.requestedByName, user.id, user.displayName,
              cleanroom.keeperUserId || user.id, cleanroom.keeperName || user.displayName, current.requestNo,
              `تحویل قطعات مونتاژ ${current.productName}`, user.id, user.displayName),
        );
      }
      if (!deliveredAny) return Response.json({ error: "حداقل یک مقدار تحویل معتبر ثبت کنید." }, { status: 400 });
      await d1.batch(statements);
      const remaining = await d1.prepare("SELECT COUNT(*) as count FROM cleanroom_material_request_lines WHERE request_id = ? AND delivered_qty + 0.0001 < requested_qty").bind(requestId).first<{ count: number }>();
      const completed = Number(remaining?.count || 0) === 0;
      await d1.batch([
        d1.prepare(`UPDATE cleanroom_material_requests SET status = ?, completed_by_user_id = ?,
          completed_by_name = ?, completed_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id = ?`)
          .bind(completed ? "delivered" : "partially_delivered", user.id, user.displayName, completed ? 1 : 0, requestId),
        d1.prepare(`INSERT INTO cleanroom_material_request_history (id, request_id, action, detail,
          created_by_user_id, created_by_name) VALUES (?, ?, ?, ?, ?, ?)`)
          .bind(`CRH-${crypto.randomUUID()}`, requestId, completed ? "delivered" : "partial_delivery",
            String(payload.comment || "تحویل دستی اقلام از انبار کلین‌روم"), user.id, user.displayName),
      ]);
      await notify(d1, current.requestedByUserId, `cleanroom-delivery:${requestId}:${Date.now()}`, completed ? "تحویل درخواست کلین‌روم تکمیل شد" : "بخشی از درخواست کلین‌روم تحویل شد", current.requestNo);
    } else {
      return Response.json({ error: "عملیات شناخته نشد." }, { status: 400 });
    }
    return Response.json(await loadRequests(d1));
  } catch (error) {
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت درخواست کلین‌روم انجام نشد." }, { status });
  }
}
