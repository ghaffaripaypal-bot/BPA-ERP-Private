import { getD1 } from "../../../db";
import { isProductionManager, requireRolePermission, requireSessionUser, roleAllowsWorkflow } from "../../../db/auth";

const createTableSql = `CREATE TABLE IF NOT EXISTS workflow_records (
  id TEXT PRIMARY KEY NOT NULL,
  form_type TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_code TEXT NOT NULL,
  work_order_code TEXT NOT NULL,
  cleanroom_request_id TEXT NOT NULL DEFAULT '',
  injection_material_request_id TEXT NOT NULL DEFAULT '',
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
  `CREATE TABLE IF NOT EXISTS injection_material_requests (
    id TEXT PRIMARY KEY NOT NULL, request_no TEXT NOT NULL UNIQUE, request_date TEXT NOT NULL,
    machine_code TEXT NOT NULL, mold_code TEXT NOT NULL DEFAULT '', part_name TEXT NOT NULL DEFAULT '',
    material_item_id TEXT NOT NULL, material_name TEXT NOT NULL, material_lot TEXT NOT NULL DEFAULT '',
    requested_kg REAL NOT NULL, approved_kg REAL NOT NULL DEFAULT 0, delivered_kg REAL NOT NULL DEFAULT 0,
    consumed_kg REAL NOT NULL DEFAULT 0, color_type TEXT NOT NULL DEFAULT '', color_name TEXT NOT NULL DEFAULT '',
    color_code TEXT NOT NULL DEFAULT '', color_weight_kg REAL NOT NULL DEFAULT 0, color_percent REAL NOT NULL DEFAULT 0,
    drying_temperature REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'requested', notes TEXT NOT NULL DEFAULT '',
    requested_by_user_id TEXT NOT NULL, requested_by_name TEXT NOT NULL, approved_by_name TEXT NOT NULL DEFAULT '',
    approved_at TEXT NOT NULL DEFAULT '', delivered_by_name TEXT NOT NULL DEFAULT '', delivered_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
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
  `CREATE TABLE IF NOT EXISTS quality_releases (
    id TEXT PRIMARY KEY NOT NULL, release_no TEXT NOT NULL UNIQUE, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL,
    target_warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد', quantity REAL NOT NULL,
    lot_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending_qc', qc_by_user_id TEXT NOT NULL DEFAULT '',
    qc_by_name TEXT NOT NULL DEFAULT '', qc_comment TEXT NOT NULL DEFAULT '', qc_at TEXT NOT NULL DEFAULT '',
    received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL DEFAULT '',
    created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS assembly_consumptions (
    id TEXT PRIMARY KEY NOT NULL, workflow_record_id TEXT NOT NULL, production_order_id TEXT NOT NULL,
    cleanroom_request_id TEXT NOT NULL, request_line_id TEXT NOT NULL, item_name TEXT NOT NULL,
    unit TEXT NOT NULL, quantity REAL NOT NULL, created_by_user_id TEXT NOT NULL,
    created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  "CREATE INDEX IF NOT EXISTS idx_inventory_items_warehouse_lot ON inventory_items(warehouse_id, item_name, lot_number)",
  "CREATE INDEX IF NOT EXISTS idx_quality_releases_status_created ON quality_releases(status, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_assembly_consumptions_request_line ON assembly_consumptions(cleanroom_request_id, request_line_id)",
  "CREATE INDEX IF NOT EXISTS idx_assembly_consumptions_workflow ON assembly_consumptions(workflow_record_id)",
];

const selectFields = `SELECT id, form_type as formType, plan_id as planId,
  plan_code as planCode, work_order_code as workOrderCode, cleanroom_request_id as cleanroomRequestId,
  injection_material_request_id as injectionMaterialRequestId, product_name as productName,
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
  if (!columns.results.some((column) => column.name === "cleanroom_request_id")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN cleanroom_request_id TEXT NOT NULL DEFAULT ''"));
  if (!columns.results.some((column) => column.name === "injection_material_request_id")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN injection_material_request_id TEXT NOT NULL DEFAULT ''"));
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
    if (String(payload.formType ?? "") === "qc") return Response.json({ error: "ثبت QC فقط از بخش فرم‌ها و بازرسی QC انجام می‌شود." }, { status: 400 });
    await requireRolePermission(user, "forms", payload.action === "update" || payload.action === "delete" ? "edit" : "record");
    const text = (key: string) => String(payload[key] ?? "").trim();
    const number = (key: string) => Math.max(0, Number(payload[key]) || 0);
    const integer = (key: string) => Math.trunc(number(key));
    const d1 = await ensureSchema();

    if (payload.action === "delete" || payload.action === "update") {
      return Response.json({ error: "فرم‌های عملیاتی پس از ثبت قابل ویرایش یا حذف نیستند. اصلاح بعدی به‌صورت یک ثبت اصلاحیِ دارای تاریخ و نام کاربر انجام می‌شود." }, { status: 403 });
    }

    const formType = text("formType");
    if (!['production', 'injection', 'qc'].includes(formType) || (formType !== "injection" && !text("planId")) || !text("workDate")) {
      return Response.json({ error: "نوع فرم و تاریخ الزامی است؛ برنامه تولید برای مونتاژ و QC لازم است." }, { status: 400 });
    }
    if (!roleAllowsWorkflow(user, formType)) return Response.json({ error: "دسترسی شما به این فرم مجاز نیست." }, { status: 403 });
    const bomRevisionId = text("bomRevisionId");
    const bomRevisionNo = Math.max(0, Math.trunc(Number(payload.bomRevisionNo) || 0));
    let actualWorkOrderCode = text("workOrderCode");
    let productionOrderId = "";
    let productionOrderTarget = 0;
    if (formType === "production") {
      if (!bomRevisionId || !bomRevisionNo) return Response.json({ error: "در فرم تولید، نسخه BOM مصرف‌شده را مشخص کنید." }, { status: 400 });
      const revision = await d1.prepare(`SELECT r.id FROM bom_revisions r JOIN products p ON p.id = r.product_id WHERE r.id = ? AND r.revision_no = ? AND p.name = ?`).bind(bomRevisionId, bomRevisionNo, text("productName")).first<{ id: string }>();
      if (!revision) return Response.json({ error: "BOM انتخاب‌شده با محصول برنامه مطابقت ندارد." }, { status: 400 });
      productionOrderId = text("productionOrderId");
      if (!productionOrderId) return Response.json({ error: "فرم تولید باید از یک دستور تولید روزانه باز ثبت شود." }, { status: 400 });
      const order = await d1.prepare(`SELECT order_code as orderCode, plan_id as planId, product_name as productName,
        bom_revision_id as bomRevisionId, bom_revision_no as bomRevisionNo, target_count as targetCount
        FROM production_orders WHERE id = ? AND status = 'released' LIMIT 1`).bind(productionOrderId)
        .first<{ orderCode: string; planId: string; productName: string; bomRevisionId: string; bomRevisionNo: number; targetCount: number }>();
      if (!order || order.planId !== text("planId") || order.productName !== text("productName") || order.bomRevisionId !== bomRevisionId || Number(order.bomRevisionNo) !== bomRevisionNo) {
        return Response.json({ error: "دستور تولید، برنامه، محصول و BOM با یکدیگر تطابق ندارند." }, { status: 400 });
      }
      actualWorkOrderCode = order.orderCode;
      productionOrderTarget = Number(order.targetCount);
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

    type AssemblyRequestLine = { id: string; itemName: string; unit: string; requestedQty: number; deliveredQty: number; consumedQty: number };
    let cleanroomRequestId = "";
    let assemblyRequestLines: AssemblyRequestLine[] = [];
    if (formType === "production") {
      cleanroomRequestId = text("cleanroomRequestId");
      if (!cleanroomRequestId) return Response.json({ error: "در فرم تولید، درخواست قطعات کلین‌روم را انتخاب کنید." }, { status: 400 });
      const requestRecord = await d1.prepare(`SELECT id, status FROM cleanroom_material_requests
        WHERE id = ? AND production_order_id = ? AND status IN ('partially_delivered', 'delivered') LIMIT 1`)
        .bind(cleanroomRequestId, productionOrderId).first<{ id: string; status: string }>();
      if (!requestRecord) return Response.json({ error: "درخواست کلین‌روم تحویل‌شده با این دستور تولید مطابقت ندارد." }, { status: 400 });
      const requestLines = await d1.prepare(`SELECT l.id, l.item_name as itemName, l.unit,
        l.requested_qty as requestedQty, l.delivered_qty as deliveredQty,
        COALESCE((SELECT SUM(c.quantity) FROM assembly_consumptions c WHERE c.request_line_id = l.id), 0) as consumedQty
        FROM cleanroom_material_request_lines l WHERE l.request_id = ?`).bind(cleanroomRequestId).all<AssemblyRequestLine>();
      assemblyRequestLines = requestLines.results;
      if (!assemblyRequestLines.length || productionOrderTarget <= 0) return Response.json({ error: "اقلام قابل مصرف برای این درخواست کلین‌روم پیدا نشد." }, { status: 400 });
      for (const line of assemblyRequestLines) {
        const required = Math.round((totalCount * Number(line.requestedQty) / productionOrderTarget) * 1000) / 1000;
        const available = Number(line.deliveredQty) - Number(line.consumedQty);
        if (required > available + 0.0001) return Response.json({ error: `قطعه «${line.itemName}» برای ثبت ${totalCount} محصول کافی نیست؛ مانده قابل مصرف ${available} ${line.unit} است.` }, { status: 400 });
      }
    }

    type InjectionMaterial = { id: string; warehouseId: string; itemName: string; unit: string; supplier: string; lotNumber: string; currentQty: number; keeperUserId: string; keeperName: string };
    type OutputWarehouse = { id: string; keeperUserId: string; keeperName: string };
    let injectionMaterial: InjectionMaterial | null = null;
    let injectionMaterialRequestId = "";
    let outputWarehouse: OutputWarehouse | null = null;
    let outputLotNumber = "";
    const materialItemId = text("materialItemId");

    if (formType === "injection") {
      const materialKg = number("materialKg");
      const outputItemName = text("outputItemName");
      outputLotNumber = text("outputLotNumber");
      injectionMaterialRequestId = text("injectionMaterialRequestId");
      if (!injectionMaterialRequestId || materialKg <= 0 || !outputItemName || !outputLotNumber) {
        return Response.json({ error: "برای ثبت تزریق، درخواست مواد تحویل‌شده، مقدار مصرف، قطعه سالم و Lot خروجی الزامی است." }, { status: 400 });
      }
      injectionMaterial = await d1.prepare(`SELECT i.id, i.warehouse_id as warehouseId, i.item_name as itemName, i.unit, i.supplier,
        i.lot_number as lotNumber, (r.delivered_kg - r.consumed_kg) as currentQty,
        w.keeper_user_id as keeperUserId, w.keeper_name as keeperName
        FROM injection_material_requests r JOIN inventory_items i ON i.id = r.material_item_id
        JOIN warehouses w ON w.id = i.warehouse_id
        WHERE r.id = ? AND r.status IN ('delivered', 'in_use') AND w.code = 'WH-RAW'`).bind(injectionMaterialRequestId).first<InjectionMaterial>();
      if (!injectionMaterial || Number(injectionMaterial.currentQty) < materialKg) {
        return Response.json({ error: "مانده ماده تحویل‌شده در درخواست تزریق کافی نیست." }, { status: 400 });
      }
      outputWarehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE code = 'WH-CLEAN' AND is_active = 1").first<OutputWarehouse>();
      if (!outputWarehouse) return Response.json({ error: "انبار کلین‌روم فعال برای تحویل قطعات تزریق پیدا نشد." }, { status: 400 });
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
    }

    const id = `WF-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const actualMaterialName = injectionMaterial?.itemName || text("materialName");
    const actualMaterialLot = injectionMaterial?.lotNumber || text("materialLot");
    const statements: D1PreparedStatement[] = [d1.prepare(`INSERT INTO workflow_records (
      id, form_type, plan_id, plan_code, work_order_code, cleanroom_request_id, injection_material_request_id, product_name, bom_revision_id, bom_revision_no, work_date, shift,
      module_name, machine_code, mold_code, material_name, color_name, material_lot, qc_stage,
      planned_count, total_count, accepted_count, repaired_count, scrap_count, rejected_count,
      cycle_seconds, material_kg, start_time, end_time, result, inspection_details, notes, created_by_user_id, created_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id, formType, text("planId"), text("planCode"), actualWorkOrderCode, cleanroomRequestId, injectionMaterialRequestId, text("productName") || "تروکار 10D", bomRevisionId, bomRevisionNo,
      text("workDate"), text("shift") || "1", text("moduleName"), text("machineCode"), text("moldCode"),
      actualMaterialName, text("colorName"), actualMaterialLot, text("qcStage"), integer("plannedCount"), totalCount,
      acceptedCount, repairedCount, scrapCount, rejectedCount, number("cycleSeconds"), number("materialKg"),
      text("startTime"), text("endTime"), text("result"), text("inspectionDetails") || "[]", text("notes"), user.id, user.displayName,
    )];
    if (formType === "production") {
      for (const line of assemblyRequestLines) {
        const consumptionQty = Math.round((totalCount * Number(line.requestedQty) / productionOrderTarget) * 1000) / 1000;
        if (consumptionQty <= 0) continue;
        statements.push(d1.prepare(`INSERT INTO assembly_consumptions (id, workflow_record_id, production_order_id,
          cleanroom_request_id, request_line_id, item_name, unit, quantity, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`ASC-${crypto.randomUUID()}`, id, productionOrderId, cleanroomRequestId, line.id, line.itemName, line.unit, consumptionQty, user.id, user.displayName));
      }
    }
    if (formType === "injection" && injectionMaterial) {
      statements.push(
        d1.prepare(`UPDATE injection_material_requests SET consumed_kg = consumed_kg + ?,
          status = CASE WHEN consumed_kg + ? >= delivered_kg THEN 'consumed' ELSE 'in_use' END WHERE id = ?`)
          .bind(number("materialKg"), number("materialKg"), injectionMaterialRequestId),
      );
    }
    if ((formType === "injection" || formType === "production") && outputWarehouse) {
      const outputItemName = text("outputItemName");
      const outputQuantity = formType === "injection" ? acceptedCount : acceptedCount + repairedCount;
      if (outputQuantity > 0) {
        statements.push(d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id, target_warehouse_id, item_name, unit, quantity, lot_number, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, 'عدد', ?, ?, ?, ?)`).bind(
          `QRL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, `QC-${String(Date.now()).slice(-8)}-${crypto.randomUUID().slice(0, 3).toUpperCase()}`,
          formType, id, outputWarehouse.id, outputItemName, outputQuantity, outputLotNumber, user.id, user.displayName,
        ));
      }
    }
    if ((formType === "injection" || formType === "production") && scrapCount > 0) {
      const scrapCode = formType === "injection" ? "WH-MILL" : "WH-SCRAP";
      const scrapWarehouse = await d1.prepare("SELECT id FROM warehouses WHERE code = ? AND is_active = 1").bind(scrapCode).first<{ id: string }>();
      if (scrapWarehouse) statements.push(d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id, target_warehouse_id, item_name, unit, quantity, lot_number, created_by_user_id, created_by_name)
        VALUES (?, ?, ?, ?, ?, ?, 'عدد', ?, ?, ?, ?)`).bind(
        `QRL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, `QC-${String(Date.now()).slice(-8)}-${crypto.randomUUID().slice(0, 3).toUpperCase()}`,
        formType === "injection" ? "injection_scrap" : "production_scrap", id, scrapWarehouse.id,
        `${text("outputItemName") || text("productName")} - ضایعات`, scrapCount, outputLotNumber || actualMaterialLot, user.id, user.displayName,
      ));
    }
    if (formType === "production") {
      statements.push(d1.prepare(`UPDATE production_orders SET status = 'closed'
        WHERE id = ? AND target_count <= (
          SELECT COALESCE(SUM(accepted_count + repaired_count), 0) FROM workflow_records
          WHERE form_type = 'production' AND work_order_code = ?
        )`).bind(productionOrderId, actualWorkOrderCode));
    }
    await d1.batch(statements);
    const record = await d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first();
    return Response.json({ record }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "خطا در ثبت فرم متصل" }, { status: 500 });
  }
}
