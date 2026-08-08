import { getD1 } from "../../../db";
import { isProductionManager, requireSessionUser, roleAllowsWorkflow } from "../../../db/auth";

const createTableSql = `CREATE TABLE IF NOT EXISTS workflow_records (
  id TEXT PRIMARY KEY NOT NULL,
  form_type TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_code TEXT NOT NULL,
  work_order_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  bom_revision_id TEXT NOT NULL DEFAULT '',
  bom_revision_no INTEGER NOT NULL DEFAULT 0,
  work_date TEXT NOT NULL,
  shift TEXT NOT NULL DEFAULT '1',
  module_name TEXT NOT NULL DEFAULT '',
  machine_code TEXT NOT NULL DEFAULT '',
  mold_code TEXT NOT NULL DEFAULT '',
  material_name TEXT NOT NULL DEFAULT '',
  color_name TEXT NOT NULL DEFAULT '',
  material_lot TEXT NOT NULL DEFAULT '',
  qc_stage TEXT NOT NULL DEFAULT '',
  planned_count INTEGER NOT NULL DEFAULT 0,
  total_count INTEGER NOT NULL DEFAULT 0,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  repaired_count INTEGER NOT NULL DEFAULT 0,
  scrap_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  cycle_seconds REAL NOT NULL DEFAULT 0,
  material_kg REAL NOT NULL DEFAULT 0,
  start_time TEXT NOT NULL DEFAULT '',
  end_time TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL DEFAULT '',
  inspection_details TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;

const createIndexSql = `CREATE INDEX IF NOT EXISTS idx_workflow_records_plan_type
ON workflow_records(plan_id, form_type, created_at DESC)`;

const createWarehouseTablesSql = [
  `CREATE TABLE IF NOT EXISTS warehouses (
    id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    warehouse_type TEXT NOT NULL DEFAULT 'general', keeper_user_id TEXT NOT NULL DEFAULT '',
    keeper_name TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
    created_by_user_id TEXT NOT NULL DEFAULT 'system', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS inventory_items (
    id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL,
    item_category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', supplier TEXT NOT NULL DEFAULT '',
    lot_number TEXT NOT NULL DEFAULT '', current_qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0, reorder_qty REAL NOT NULL DEFAULT 0,
    last_movement_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS inventory_movements (
    id TEXT PRIMARY KEY NOT NULL, movement_type TEXT NOT NULL, warehouse_id TEXT NOT NULL,
    item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL,
    supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '', movement_date TEXT NOT NULL,
    requester_user_id TEXT NOT NULL DEFAULT '', requester_name TEXT NOT NULL DEFAULT '',
    deliverer_user_id TEXT NOT NULL DEFAULT '', deliverer_name TEXT NOT NULL DEFAULT '',
    keeper_user_id TEXT NOT NULL DEFAULT '', keeper_name TEXT NOT NULL DEFAULT '',
    reference_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
    created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  "CREATE INDEX IF NOT EXISTS idx_inventory_items_warehouse_lot ON inventory_items(warehouse_id, item_name, lot_number)",
];

const selectFields = `SELECT id, form_type as formType, plan_id as planId,
  plan_code as planCode, work_order_code as workOrderCode, product_name as productName,
  bom_revision_id as bomRevisionId, bom_revision_no as bomRevisionNo,
  work_date as workDate, shift, module_name as moduleName, machine_code as machineCode,
  mold_code as moldCode, material_name as materialName, material_lot as materialLot,
  color_name as colorName,
  qc_stage as qcStage, planned_count as plannedCount, total_count as totalCount,
  accepted_count as acceptedCount, repaired_count as repairedCount,
  scrap_count as scrapCount, rejected_count as rejectedCount,
  cycle_seconds as cycleSeconds, material_kg as materialKg, start_time as startTime,
  end_time as endTime, result, inspection_details as inspectionDetails, notes, created_by_user_id as createdByUserId,
  created_by_name as createdByName, created_at as createdAt FROM workflow_records`;

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([d1.prepare(createTableSql), d1.prepare(createIndexSql), ...createWarehouseTablesSql.map((sql) => d1.prepare(sql))]);
  const columns = await d1.prepare("PRAGMA table_info(workflow_records)").all<{ name: string }>();
  const statements = [];
  if (!columns.results.some((column) => column.name === "color_name")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN color_name TEXT NOT NULL DEFAULT ''"));
  if (!columns.results.some((column) => column.name === "inspection_details")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN inspection_details TEXT NOT NULL DEFAULT '[]'"));
  if (!columns.results.some((column) => column.name === "bom_revision_id")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN bom_revision_id TEXT NOT NULL DEFAULT ''"));
  if (!columns.results.some((column) => column.name === "bom_revision_no")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN bom_revision_no INTEGER NOT NULL DEFAULT 0"));
  if (statements.length) await d1.batch(statements);
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const d1 = await ensureSchema();
    const records = await d1.prepare(`${selectFields} ORDER BY created_at DESC LIMIT 200`).all();
    const visible = isProductionManager(user)
      ? records.results
      : records.results.filter((record) => roleAllowsWorkflow(user, String((record as { formType?: string }).formType ?? "")));
    return Response.json({ records: visible });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "خطا در دریافت فرم‌های متصل" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = (await request.json()) as Record<string, unknown>;
    const text = (key: string) => String(payload[key] ?? "").trim();
    const number = (key: string) => Math.max(0, Number(payload[key]) || 0);
    const integer = (key: string) => Math.trunc(number(key));
    const d1 = await ensureSchema();

    if (payload.action === "delete" || payload.action === "update") {
      return Response.json({ error: "فرم‌های عملیاتی پس از ثبت قابل ویرایش یا حذف نیستند. اصلاح بعدی به‌صورت یک ثبت اصلاحیِ دارای تاریخ و نام کاربر انجام می‌شود." }, { status: 403 });
    }

    const formType = text("formType");
    if (!['production', 'injection', 'qc'].includes(formType) || !text("planId") || !text("workDate")) {
      return Response.json({ error: "نوع فرم، برنامه تولید و تاریخ الزامی است." }, { status: 400 });
    }
    if (!roleAllowsWorkflow(user, formType)) return Response.json({ error: "دسترسی شما به این فرم مجاز نیست." }, { status: 403 });
    const bomRevisionId = text("bomRevisionId");
    const bomRevisionNo = Math.max(0, Math.trunc(Number(payload.bomRevisionNo) || 0));
    if (formType === "production") {
      if (!bomRevisionId || !bomRevisionNo) return Response.json({ error: "در فرم تولید، نسخه BOM مصرف‌شده را مشخص کنید." }, { status: 400 });
      const revision = await d1.prepare(`SELECT r.id FROM bom_revisions r JOIN products p ON p.id = r.product_id WHERE r.id = ? AND r.revision_no = ? AND p.name = ?`).bind(bomRevisionId, bomRevisionNo, text("productName")).first<{ id: string }>();
      if (!revision) return Response.json({ error: "BOM انتخاب‌شده با محصول برنامه مطابقت ندارد." }, { status: 400 });
    }
    const totalCount = integer("totalCount");
    const acceptedCount = integer("acceptedCount");
    const repairedCount = integer("repairedCount");
    const scrapCount = integer("scrapCount");
    const rejectedCount = integer("rejectedCount");
    if (totalCount <= 0) return Response.json({ error: "تعداد کل باید بیشتر از صفر باشد." }, { status: 400 });
    if (formType === "production" && acceptedCount + repairedCount + scrapCount !== totalCount) {
      return Response.json({ error: "در فرم تولید، جمع سالم، تعمیری و ضایعات باید با تعداد کل برابر باشد." }, { status: 400 });
    }
    if (formType === "injection" && acceptedCount + scrapCount !== totalCount) {
      return Response.json({ error: "در فرم تزریق، جمع سالم و ضایعات باید با تعداد کل برابر باشد." }, { status: 400 });
    }
    if (formType === "qc" && acceptedCount + rejectedCount !== totalCount) {
      return Response.json({ error: "در فرم QC، جمع قبول و رد باید با تعداد نمونه برابر باشد." }, { status: 400 });
    }

    type InjectionMaterial = { id: string; warehouseId: string; itemName: string; unit: string; supplier: string; lotNumber: string; currentQty: number; keeperUserId: string; keeperName: string };
    type OutputWarehouse = { id: string; keeperUserId: string; keeperName: string };
    let injectionMaterial: InjectionMaterial | null = null;
    let outputWarehouse: OutputWarehouse | null = null;
    let outputItemId = "";
    let outputLotNumber = "";
    const materialItemId = text("materialItemId");

    if (formType === "injection") {
      const materialKg = number("materialKg");
      const outputWarehouseId = text("outputWarehouseId");
      const outputItemName = text("outputItemName");
      outputLotNumber = text("outputLotNumber");
      if (!materialItemId || materialKg <= 0 || !outputWarehouseId || !outputItemName || !outputLotNumber) {
        return Response.json({ error: "برای ثبت تزریق، ماده اولیه از موجودی، مقدار مصرف، قطعه سالم و Lot خروجی الزامی است." }, { status: 400 });
      }
      injectionMaterial = await d1.prepare(`SELECT i.id, i.warehouse_id as warehouseId, i.item_name as itemName, i.unit, i.supplier,
        i.lot_number as lotNumber, i.current_qty as currentQty, w.keeper_user_id as keeperUserId, w.keeper_name as keeperName
        FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id
        WHERE i.id = ? AND w.code = 'WH-RAW' AND w.is_active = 1`).bind(materialItemId).first<InjectionMaterial>();
      if (!injectionMaterial || Number(injectionMaterial.currentQty) < materialKg) {
        return Response.json({ error: "ماده اولیه انتخاب‌شده در انبار مواد اولیه موجودی کافی ندارد." }, { status: 400 });
      }
      outputWarehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND code = 'WH-CLEAN' AND is_active = 1").bind(outputWarehouseId).first<OutputWarehouse>();
      if (!outputWarehouse) return Response.json({ error: "انبار کلین‌روم فعال برای ورود قطعه پیدا نشد." }, { status: 400 });
      const existingOutput = await d1.prepare("SELECT id FROM inventory_items WHERE warehouse_id = ? AND item_name = ? AND lot_number = ? LIMIT 1").bind(outputWarehouse.id, outputItemName, outputLotNumber).first<{ id: string }>();
      outputItemId = existingOutput?.id || `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    }

    if (formType === "production") {
      const outputWarehouseId = text("outputWarehouseId");
      const outputItemName = text("outputItemName");
      outputLotNumber = text("outputLotNumber");
      if (!outputWarehouseId || !outputItemName || !outputLotNumber) {
        return Response.json({ error: "برای ثبت تولید، محصول تحویلی، Lot و انبار بسته‌بندی الزامی است." }, { status: 400 });
      }
      outputWarehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND code = 'WH-PACK' AND is_active = 1").bind(outputWarehouseId).first<OutputWarehouse>();
      if (!outputWarehouse) return Response.json({ error: "انبار بسته‌بندی فعال برای تحویل خروجی تولید پیدا نشد." }, { status: 400 });
      const existingOutput = await d1.prepare("SELECT id FROM inventory_items WHERE warehouse_id = ? AND item_name = ? AND lot_number = ? LIMIT 1").bind(outputWarehouse.id, outputItemName, outputLotNumber).first<{ id: string }>();
      outputItemId = existingOutput?.id || `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    }

    const id = `WF-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const actualMaterialName = injectionMaterial?.itemName || text("materialName");
    const actualMaterialLot = injectionMaterial?.lotNumber || text("materialLot");
    const statements: D1PreparedStatement[] = [d1.prepare(`INSERT INTO workflow_records (
      id, form_type, plan_id, plan_code, work_order_code, product_name, bom_revision_id, bom_revision_no, work_date, shift,
      module_name, machine_code, mold_code, material_name, color_name, material_lot, qc_stage,
      planned_count, total_count, accepted_count, repaired_count, scrap_count, rejected_count,
      cycle_seconds, material_kg, start_time, end_time, result, inspection_details, notes, created_by_user_id, created_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id, formType, text("planId"), text("planCode"), text("workOrderCode"), text("productName") || "تروکار 10D", bomRevisionId, bomRevisionNo,
      text("workDate"), text("shift") || "1", text("moduleName"), text("machineCode"), text("moldCode"),
      actualMaterialName, text("colorName"), actualMaterialLot, text("qcStage"), integer("plannedCount"), totalCount,
      acceptedCount, repairedCount, scrapCount, rejectedCount, number("cycleSeconds"), number("materialKg"),
      text("startTime"), text("endTime"), text("result"), text("inspectionDetails") || "[]", text("notes"), user.id, user.displayName,
    )];
    if (formType === "injection" && injectionMaterial && outputWarehouse) {
      const outputItemName = text("outputItemName");
      const workDate = text("workDate");
      const referenceNo = `INJ-${id}`;
      const existingOutput = await d1.prepare("SELECT id FROM inventory_items WHERE id = ?").bind(outputItemId).first<{ id: string }>();
      statements.push(
        d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?").bind(number("materialKg"), workDate, injectionMaterial.id),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
          requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
          VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
          `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, injectionMaterial.warehouseId, injectionMaterial.id, injectionMaterial.itemName, injectionMaterial.unit, number("materialKg"), injectionMaterial.supplier, injectionMaterial.lotNumber, workDate,
          user.id, user.displayName, user.id, user.displayName, injectionMaterial.keeperUserId || user.id, injectionMaterial.keeperName || user.displayName,
          referenceNo, "مصرف واقعی ماده اولیه در ثبت فرم تزریق", user.id, user.displayName,
        ),
      );
      if (acceptedCount > 0) {
        if (!existingOutput) statements.push(d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, item_category, unit, supplier, lot_number, current_qty, min_qty, reorder_qty, last_movement_at)
          VALUES (?, ?, ?, 'injection_output', 'عدد', ?, ?, 0, 0, 0, ?)`).bind(outputItemId, outputWarehouse.id, outputItemName, injectionMaterial.supplier, outputLotNumber, workDate));
        statements.push(
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty + ?, last_movement_at = ? WHERE id = ?").bind(acceptedCount, workDate, outputItemId),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
          requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
          VALUES (?, 'in', ?, ?, ?, 'عدد', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
          `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, outputWarehouse.id, outputItemId, outputItemName, acceptedCount, injectionMaterial.supplier, outputLotNumber, workDate,
          user.id, user.displayName, user.id, user.displayName, outputWarehouse.keeperUserId || user.id, outputWarehouse.keeperName || user.displayName,
          referenceNo, "ورود قطعه سالم حاصل از فرم تزریق", user.id, user.displayName,
        ),
        );
      }
    }
    if (formType === "production" && outputWarehouse) {
      const outputItemName = text("outputItemName");
      const workDate = text("workDate");
      const outputQuantity = acceptedCount + repairedCount;
      const referenceNo = `PRD-${id}`;
      const existingOutput = await d1.prepare("SELECT id FROM inventory_items WHERE id = ?").bind(outputItemId).first<{ id: string }>();
      if (outputQuantity > 0) {
        if (!existingOutput) statements.push(d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, item_category, unit, supplier, lot_number, current_qty, min_qty, reorder_qty, last_movement_at)
          VALUES (?, ?, ?, 'assembly_output', 'عدد', '', ?, 0, 0, 0, ?)`).bind(outputItemId, outputWarehouse.id, outputItemName, outputLotNumber, workDate));
        statements.push(
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty + ?, last_movement_at = ? WHERE id = ?").bind(outputQuantity, workDate, outputItemId),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
            requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
            VALUES (?, 'in', ?, ?, ?, 'عدد', ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
            `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, outputWarehouse.id, outputItemId, outputItemName, outputQuantity, outputLotNumber, workDate,
            user.id, user.displayName, user.id, user.displayName, outputWarehouse.keeperUserId || user.id, outputWarehouse.keeperName || user.displayName,
            referenceNo, "تحویل خروجی قابل قبول مونتاژ به انبار بسته‌بندی", user.id, user.displayName,
          ),
        );
      }
    }
    await d1.batch(statements);
    const record = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
    return Response.json({ record }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "خطا در ثبت فرم متصل" }, { status: 500 });
  }
}
