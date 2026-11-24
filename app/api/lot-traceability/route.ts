import { activeModuleRecordSql } from '../../lib/module-cancellation-state.mjs';
import {canReadMonthlyPlan} from "../../lib/monthly-plan-policy.mjs";
import { getD1 } from "../../../db";
import { requireRolePermission, requireSessionUser } from "../../../db/auth";
import { traceEvidenceGaps } from "../../lib/definition-readiness.mjs";
import {readCatalogIdentities,resolveTraceIdentity} from '../../lib/catalog-identity.mjs';

type TraceEvent = { id: string; stage: string; title: string; date: string; detail: string; user: string; quantity: number; unit: string; lot: string; rank: number };

// D1 supports at most 100 bound parameters; expand one JSON array in SQL.
const idList = "SELECT value FROM json_each(?)";
// A recorded defective product is not a consumed component. Match the exact
// receipt and movement, including Lot and quantity, before excluding it.
const forcepsDefectMovement = `EXISTS(SELECT 1 FROM record_operation_details d WHERE d.record_id=v.reference_no AND d.record_type='module'
 AND json_extract(CASE WHEN json_valid(d.details_json) THEN d.details_json ELSE '{}' END,'$.forcepsDefect.movementId')=v.id
 AND json_extract(CASE WHEN json_valid(d.details_json) THEN d.details_json ELSE '{}' END,'$.forcepsDefect.itemId')=v.item_id AND json_extract(CASE WHEN json_valid(d.details_json) THEN d.details_json ELSE '{}' END,'$.forcepsDefect.warehouseId')=v.warehouse_id
 AND json_extract(CASE WHEN json_valid(d.details_json) THEN d.details_json ELSE '{}' END,'$.forcepsDefect.lot')=v.lot_number AND -json_extract(CASE WHEN json_valid(d.details_json) THEN d.details_json ELSE '{}' END,'$.forcepsDefect.count')=v.quantity)`;

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "lot-traceability", "view");
    const d1 = getD1();
    const url = new URL(request.url);
    const requestedLot = String(url.searchParams.get("lot") || "").trim();
    // D1 limits compound SELECT terms; aggregate each source independently.
    const sources = [
      ["quality_releases", "lot_number", "created_at"],
      ["packaging_batches", "final_lot", "created_at"],
      ["sterile_dispatches", "lot_number", "created_at"],
      ...(canReadMonthlyPlan(user) ? [["production_plans", "lot_number", "created_at"]] : []),
      ["production_orders", "lot_number", "created_at"],
      ["inventory_movements", "lot_number", "created_at"],
      ["qc_inspections", "lot_number", "inspected_at"],
    ];
    const latest = new Map<string, string>();
    for (const [table, column, date] of sources) {
      const rows = await d1.prepare(`SELECT ${column} as lot, MAX(${date}) as lastDate FROM ${table}
        WHERE ${column} <> '' GROUP BY ${column} ORDER BY lastDate DESC, lot ASC LIMIT 40`)
        .all<{ lot: string; lastDate: string }>();
      for (const row of rows.results) {
        if (!latest.has(row.lot) || row.lastDate > latest.get(row.lot)!) latest.set(row.lot, row.lastDate);
      }
    }
    const recent = { results: [...latest].map(([lot, lastDate]) => ({ lot, lastDate }))
      .sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.lot.localeCompare(b.lot)).slice(0, 40) };
    if (!requestedLot) return Response.json({ recentLots: recent.results, trace: null });

    const directlyRelated = await d1.prepare(`SELECT id, batch_no as batchNo, source_workflow_record_id as sourceWorkflowRecordId,
      product_name as productName, bom_revision_no as bomRevisionNo, source_lot as sourceLot, final_lot as finalLot,
      packed_qty as packedQty, scrap_qty as scrapQty, packaging_date as packagingDate, created_by_name as createdByName,
      created_at as createdAt FROM packaging_batches WHERE source_lot = ? OR final_lot = ? ORDER BY created_at`)
      .bind(requestedLot, requestedLot).all<Record<string, unknown>>();
    const relatedLots = new Set<string>([requestedLot]);
    for (const row of directlyRelated.results) { relatedLots.add(String(row.sourceLot)); relatedLots.add(String(row.finalLot)); }
    const lots = [...relatedLots].filter(Boolean);
    const marks = idList;
    const orders = await d1.prepare(`SELECT id, order_code as orderCode, plan_id as planId,
      product_name as productName, lot_number as lotNumber, work_date as workDate,
      target_count as targetCount, status, created_by_name as createdByName FROM production_orders
      WHERE lot_number IN (${marks}) ORDER BY work_date`).bind(JSON.stringify(lots)).all<Record<string, unknown>>();
    const [plans, releases, movements, dispatches, finishedItems, qcInspections] = await Promise.all([
      canReadMonthlyPlan(user) ? d1.prepare(`SELECT id, plan_code as planCode, product_name as productName, bom_revision_no as bomRevisionNo,
        target_count as targetCount, start_date as startDate, due_date as dueDate, lot_number as lotNumber,
        status, created_by_name as createdByName, created_at as createdAt FROM production_plans
        WHERE lot_number IN (${marks}) OR id IN (SELECT plan_id FROM production_orders WHERE lot_number IN (${marks}))
        ORDER BY created_at`).bind(JSON.stringify(lots), JSON.stringify(lots)).all<Record<string, unknown>>() : Promise.resolve({results:[] as Record<string,unknown>[]}),
      d1.prepare(`SELECT id, release_no as releaseNo, source_type as sourceType, source_record_id as sourceRecordId,
        item_name as itemName, unit, quantity, lot_number as lotNumber, status, qc_by_name as qcByName,
        qc_comment as qcComment, qc_at as qcAt, received_by_name as receivedByName, received_at as receivedAt,
        created_by_name as createdByName, created_at as createdAt FROM quality_releases
        WHERE lot_number IN (${marks}) ORDER BY created_at`).bind(JSON.stringify(lots)).all<Record<string, unknown>>(),
      d1.prepare(`SELECT id, movement_type as movementType, item_name as itemName, unit, quantity,
        lot_number as lotNumber, movement_date as movementDate, reference_no as referenceNo, notes,
        created_by_name as createdByName, created_at as createdAt FROM inventory_movements
        WHERE lot_number IN (${marks}) ORDER BY created_at`).bind(JSON.stringify(lots)).all<Record<string, unknown>>(),
      d1.prepare(`SELECT id, dispatch_no as dispatchNo, item_name as itemName, unit, quantity,
        lot_number as lotNumber, dispatch_date as dispatchDate, dispatch_time as dispatchTime,
        destination_name as destinationName, waybill_no as waybillNo, recipient_name as recipientName,
        driver_name as driverName, vehicle_plate as vehiclePlate, created_by_name as createdByName,
        created_at as createdAt FROM sterile_dispatches WHERE lot_number IN (${marks}) ORDER BY created_at`)
        .bind(JSON.stringify(lots)).all<Record<string, unknown>>(),
      d1.prepare(`SELECT i.current_qty as currentQty,i.catalog_item_id as catalogItemId FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id
        WHERE w.is_active=1 AND (w.warehouse_type='finished' OR w.code IN ('WH-FIN','WH-FP')) AND i.lot_number IN (${marks})`).bind(JSON.stringify(lots)).all<{ currentQty: number;catalogItemId:string }>(),
      d1.prepare(`SELECT id, inspection_no as inspectionNo, template_name as templateName, stage, product_name as productName,
        lot_number as lotNumber, received_qty as receivedQty, sample_size as sampleSize, accepted_qty as acceptedQty,
        rejected_qty as rejectedQty, result, inspected_by_name as inspectedByName, inspected_at as inspectedAt
        FROM qc_inspections WHERE lot_number IN (${marks}) ORDER BY inspected_at`).bind(JSON.stringify(lots)).all<Record<string, unknown>>(),
    ]);

    // Module inventory uses its record id as the movement reference. Read
    // persisted debits, never re-evaluate today's BOM for historic production.
    const moduleRefs = [...new Set([
      ...movements.results.map(row => String(row.referenceNo || "")),
      ...releases.results.map(row => String(row.sourceRecordId || "")),
    ].filter(Boolean))];
    const modules = moduleRefs.length ? await d1.prepare(`SELECT id, product_name as productName,
      module_name as moduleName, work_date as workDate, operator_name as operatorName,
      total_count as totalCount, healthy_count as healthyCount, repair_pending_count as repairPendingCount, NOT (${activeModuleRecordSql("module_records.id")}) as cancelled
      FROM module_records WHERE id IN (${idList}) ORDER BY created_at`)
      .bind(JSON.stringify(moduleRefs)).all<Record<string, unknown>>() : { results: [] as Record<string, unknown>[] };
    const moduleIds = modules.results.map(row => String(row.id));
    const validateDefectiveReceipts=async(ids:string[])=>{
      if(!ids.length)return;
      const missing=await d1.prepare(`SELECT d.record_id FROM record_operation_details d WHERE d.record_type='module' AND d.record_id IN (${idList})
        AND json_type(CASE WHEN json_valid(d.details_json) THEN d.details_json ELSE '{}' END,'$.forcepsDefect')='object'
        AND NOT EXISTS(SELECT 1 FROM inventory_movements v WHERE v.reference_no=d.record_id AND v.movement_type='production_consume' AND ${forcepsDefectMovement}) LIMIT 1`).bind(JSON.stringify(ids)).first();
      if(missing)throw new Error('FORCEPS_TRACE_RECEIPT_MISMATCH');
    };
    await validateDefectiveReceipts(moduleIds);
    const moduleConsumptions = moduleIds.length ? await d1.prepare(`SELECT v.reference_no as moduleRecordId,
      v.item_name as itemName, v.lot_number as lotNumber, v.unit, -SUM(v.quantity) as quantity
      FROM inventory_movements v WHERE v.reference_no IN (${idList})
      AND v.movement_type = 'production_consume' AND NOT ${forcepsDefectMovement} GROUP BY v.reference_no,v.item_id,v.item_name,v.lot_number,v.unit HAVING SUM(v.quantity)<0 ORDER BY MIN(v.created_at),MIN(v.id)`)
      .bind(JSON.stringify(moduleIds)).all<Record<string, unknown>>() : { results: [] as Record<string, unknown>[] };

    // Follow persisted WIP debits back to their producing module. Never infer a
    // previous stage from module numbering or today's BOM; cycles are deduped.
    const visitedModules = new Set(moduleIds);
    let frontier = moduleConsumptions.results;
    for (let depth=0; frontier.length && depth<100; depth++) {
      const inputLots=[...new Set(frontier.map(row=>String(row.lotNumber || '')).filter(Boolean))];
      if(!inputLots.length)break;
      const parents=await d1.prepare(`SELECT DISTINCT m.id,m.product_name as productName,m.module_name as moduleName,
        m.work_date as workDate,m.operator_name as operatorName,m.total_count as totalCount,
        m.healthy_count as healthyCount,m.repair_pending_count as repairPendingCount, NOT (${activeModuleRecordSql("m.id")}) as cancelled
        FROM module_records m WHERE m.id IN (
          SELECT q.source_record_id FROM quality_releases q WHERE EXISTS(SELECT 1 FROM json_each(?) f WHERE q.lot_number=json_extract(f.value,'$.lotNumber') AND q.item_name=json_extract(f.value,'$.itemName'))
          UNION SELECT v.reference_no FROM inventory_movements v WHERE v.quantity>0 AND v.movement_type='production_output' AND EXISTS(SELECT 1 FROM json_each(?) f WHERE v.lot_number=json_extract(f.value,'$.lotNumber') AND v.item_name=json_extract(f.value,'$.itemName'))
        ) ORDER BY m.created_at,m.id`).bind(JSON.stringify(frontier),JSON.stringify(frontier)).all<Record<string,unknown>>();
      const fresh=parents.results.filter(row=>!visitedModules.has(String(row.id)));
      if(!fresh.length)break;
      const ids=fresh.map(row=>String(row.id));ids.forEach(id=>visitedModules.add(id));moduleIds.push(...ids);modules.results.push(...fresh);
      await validateDefectiveReceipts(ids);
      const inputs=await d1.prepare(`SELECT v.reference_no as moduleRecordId,v.item_name as itemName,v.lot_number as lotNumber,v.unit,-SUM(v.quantity) as quantity
        FROM inventory_movements v WHERE v.reference_no IN (${idList}) AND v.movement_type='production_consume' AND NOT ${forcepsDefectMovement} GROUP BY v.reference_no,v.item_id,v.item_name,v.lot_number,v.unit HAVING SUM(v.quantity)<0 ORDER BY MIN(v.created_at),MIN(v.id)`)
        .bind(JSON.stringify(ids)).all<Record<string,unknown>>();
      moduleConsumptions.results.push(...inputs.results);frontier=inputs.results;
      if(depth===99 && frontier.length)throw new Error('TRACE_DEPTH_LIMIT: زنجیره بیش از حد طولانی است؛ گزارش ناقص نمایش داده نشد.');
    }

    // An upstream module owns its output Lot, not the Lot being searched.
    // Keep ambiguous/missing output identity blank rather than inventing a link.
    const moduleOutputs = moduleIds.length ? await d1.prepare(`SELECT reference_no as moduleId,lot_number as lot
      FROM inventory_movements WHERE reference_no IN (${idList}) AND quantity>0 AND movement_type='production_output' AND lot_number<>''
      UNION SELECT source_record_id as moduleId,lot_number as lot FROM quality_releases
      WHERE source_record_id IN (${idList}) AND lot_number<>''`)
      .bind(JSON.stringify(moduleIds),JSON.stringify(moduleIds)).all<{moduleId:string;lot:string}>() : {results:[]};
    const outputLots = new Map<string,Set<string>>();
    for(const row of moduleOutputs.results){const values=outputLots.get(row.moduleId) || new Set<string>();values.add(row.lot);outputLots.set(row.moduleId,values);}

    const orderWorkflows = await d1.prepare(`SELECT id FROM workflow_records WHERE work_order_code IN (
      SELECT order_code FROM production_orders WHERE lot_number IN (${marks}))`).bind(JSON.stringify(lots)).all<{ id: string }>();
    const workflowIds = [...new Set([
      ...orderWorkflows.results.map(row => row.id),
      ...directlyRelated.results.map((row) => String(row.sourceWorkflowRecordId || "")),
      ...releases.results.filter((row) => String(row.sourceType).startsWith("production") || String(row.sourceType).startsWith("injection")).map((row) => String(row.sourceRecordId || "")),
    ].filter(Boolean))];
    const workflows = workflowIds.length ? await d1.prepare(`SELECT id, form_type as formType, plan_id as planId,
      plan_code as planCode, work_order_code as workOrderCode, product_name as productName,
      bom_revision_no as bomRevisionNo, work_date as workDate, module_name as moduleName,
      machine_code as machineCode, mold_code as moldCode, material_name as materialName,
      material_lot as materialLot, total_count as totalCount, accepted_count as acceptedCount,
      repaired_count as repairedCount, scrap_count as scrapCount, rejected_count as rejectedCount,
      created_by_name as createdByName, created_at as createdAt FROM workflow_records
      WHERE id IN (${idList}) ORDER BY created_at`).bind(JSON.stringify(workflowIds)).all<Record<string, unknown>>() : { results: [] as Record<string, unknown>[] };
    const batchIds = directlyRelated.results.map((row) => String(row.id));
    const packagingConsumptions = batchIds.length ? await d1.prepare(`SELECT packaging_batch_id as packagingBatchId,
      item_name as itemName, lot_number as lotNumber, unit, quantity FROM packaging_consumptions
      WHERE packaging_batch_id IN (${idList}) ORDER BY created_at`).bind(JSON.stringify(batchIds)).all<Record<string, unknown>>() : { results: [] as Record<string, unknown>[] };
    const assemblyConsumptions = workflowIds.length ? await d1.prepare(`SELECT a.workflow_record_id as workflowRecordId,
      a.item_name as itemName, a.unit, SUM(a.quantity) as quantity, l.lot_number as lotNumber
      FROM assembly_consumptions a LEFT JOIN cleanroom_material_request_lines l ON l.id = a.request_line_id
      WHERE a.workflow_record_id IN (${idList}) GROUP BY a.workflow_record_id,a.request_line_id,a.item_name,a.unit,l.lot_number HAVING SUM(a.quantity)>0 ORDER BY MIN(a.created_at)`).bind(JSON.stringify(workflowIds)).all<Record<string, unknown>>() : { results: [] as Record<string, unknown>[] };
    const componentLots = [...new Set([...assemblyConsumptions.results, ...moduleConsumptions.results].map((row) => String(row.lotNumber || "")).filter(Boolean))];
    const linkedInspections=await d1.prepare(`SELECT id,inspection_no as inspectionNo,template_name as templateName,stage,product_name as productName,
      lot_number as lotNumber,received_qty as receivedQty,sample_size as sampleSize,accepted_qty as acceptedQty,rejected_qty as rejectedQty,
      result,inspected_by_name as inspectedByName,inspected_at as inspectedAt,source_machine as sourceMachine,source_mold as sourceMold,
      source_material as sourceMaterial,source_operator as sourceOperator,batch_counter as batchCounter
      FROM qc_inspections WHERE lot_number IN (${idList}) OR trace_reference IN (${idList}) ORDER BY inspected_at,id`)
      .bind(JSON.stringify([...lots,...componentLots]),JSON.stringify(moduleIds.map(id=>`module-record:${id}`))).all<Record<string,unknown>>();
    const inspectionById=new Map([...qcInspections.results,...linkedInspections.results].map(row=>[String(row.id),row]));
    qcInspections.results=[...inspectionById.values()];
    const componentReleases = componentLots.length ? await d1.prepare(`SELECT id, release_no as releaseNo,
      source_type as sourceType, source_record_id as sourceRecordId, item_name as itemName, unit, quantity,
      lot_number as lotNumber, status, qc_by_name as qcByName, qc_comment as qcComment, qc_at as qcAt,
      received_by_name as receivedByName, received_at as receivedAt, created_by_name as createdByName,
      created_at as createdAt FROM quality_releases WHERE lot_number IN (${idList})
      ORDER BY created_at`).bind(JSON.stringify(componentLots)).all<Record<string, unknown>>() : { results: [] as Record<string, unknown>[] };
    const injectionWorkflowIds = [...new Set(componentReleases.results.filter((row) => String(row.sourceType).startsWith("injection")).map((row) => String(row.sourceRecordId || "")).filter(Boolean))];
    const injectionWorkflows = injectionWorkflowIds.length ? await d1.prepare(`SELECT id, form_type as formType,
      plan_id as planId, plan_code as planCode, work_order_code as workOrderCode, product_name as productName,
      bom_revision_no as bomRevisionNo, work_date as workDate, module_name as moduleName,
      machine_code as machineCode, mold_code as moldCode, material_name as materialName,
      material_lot as materialLot, total_count as totalCount, accepted_count as acceptedCount,
      repaired_count as repairedCount, scrap_count as scrapCount, rejected_count as rejectedCount,
      created_by_name as createdByName, created_at as createdAt FROM workflow_records
      WHERE id IN (${idList}) ORDER BY created_at`).bind(JSON.stringify(injectionWorkflowIds)).all<Record<string, unknown>>() : { results: [] as Record<string, unknown>[] };
    const allWorkflows = [...injectionWorkflows.results, ...workflows.results].filter((row, index, rows) => rows.findIndex((item) => item.id === row.id) === index);
    const allReleases = [...componentReleases.results, ...releases.results].filter((row, index, rows) => rows.findIndex((item) => item.id === row.id) === index);

    const defectMovementIds=moduleIds.length?new Set((await d1.prepare(`SELECT v.id FROM inventory_movements v WHERE v.reference_no IN (${idList}) AND ${forcepsDefectMovement}`).bind(JSON.stringify(moduleIds)).all<{id:string}>()).results.map(row=>row.id)):new Set<string>();
    const events: TraceEvent[] = [];
    for (const row of modules.results) events.push({ id: `module-${row.id}`, stage: "ثبت آمار ماژول", title: `${row.productName} · ${row.moduleName}`, date: String(row.workDate), detail: `${row.cancelled?"ابطال‌شده · ":""}کل ${row.totalCount} · سالم ${row.healthyCount} · تعمیری ${row.repairPendingCount}`, user: String(row.operatorName), quantity: Number(row.healthyCount), unit: "عدد", lot: outputLots.get(String(row.id))?.size===1 ? [...outputLots.get(String(row.id))!][0] : '', rank: 40 });
    for (const row of orders.results) events.push({ id: `order-${row.id}`, stage: "برنامه اجرایی", title: `${row.orderCode} · ${row.productName}`, date: String(row.workDate), detail: `وضعیت ${row.status}`, user: String(row.createdByName), quantity: Number(row.targetCount), unit: "عدد", lot: String(row.lotNumber), rank: 15 });
    for (const row of movements.results) events.push({ id: `movement-${row.id}`, stage: "گردش انبار", title: `${row.itemName} · ${defectMovementIds.has(String(row.id))?'فورسپس معیوب':row.movementType}`, date: String(row.movementDate), detail: String(row.referenceNo || row.notes || ""), user: String(row.createdByName), quantity: Number(row.quantity), unit: String(row.unit), lot: String(row.lotNumber), rank: 55 });
    for (const row of plans.results) events.push({ id: `plan-${row.id}`, stage: "برنامه", title: `${row.planCode} · ${row.productName}`, date: String(row.startDate), detail: `هدف ${row.targetCount} عدد · BOM ${row.bomRevisionNo} · وضعیت ${row.status}`, user: String(row.createdByName), quantity: Number(row.targetCount), unit: "عدد", lot: String(row.lotNumber), rank: 10 });
    for (const row of allWorkflows) events.push({ id: `workflow-${row.id}`, stage: String(row.formType) === "injection" ? "تزریق" : "مونتاژ", title: `${row.workOrderCode || row.planCode} · ${row.productName}`, date: String(row.workDate), detail: `${row.moduleName || row.moldCode || "ثبت تولید"} · سالم ${row.acceptedCount} · تعمیری ${row.repairedCount} · ضایعات ${row.scrapCount}${row.materialLot ? ` · Lot ماده ${row.materialLot}` : ""}`, user: String(row.createdByName), quantity: Number(row.acceptedCount) + Number(row.repairedCount), unit: "عدد", lot: String(row.materialLot || requestedLot), rank: String(row.formType) === "injection" ? 20 : 40 });
    for (const row of allReleases) events.push({ id: `qc-${row.id}`, stage: "QC و تحویل انبار", title: `${row.releaseNo} · ${row.itemName}`, date: String(row.qcAt || row.receivedAt || row.createdAt), detail: `وضعیت ${row.status}${row.qcByName ? ` · QC: ${row.qcByName}` : ""}${row.receivedByName ? ` · دریافت: ${row.receivedByName}` : ""}${row.qcComment ? ` · ${row.qcComment}` : ""}`, user: String(row.createdByName), quantity: Number(row.quantity), unit: String(row.unit), lot: String(row.lotNumber), rank: String(row.sourceType).startsWith("injection") ? 30 : String(row.sourceType).startsWith("packaging") ? 70 : 50 });
    for (const row of qcInspections.results) events.push({ id: `inspection-${row.id}`, stage: "بازرسی QC", title: `${row.inspectionNo} · ${row.templateName}`, date: String(row.inspectedAt), detail: `نمونه ${row.sampleSize} · قبول ${row.acceptedQty} · رد ${row.rejectedQty} · نتیجه ${row.result === "pass" ? "قبول" : "رد"}${row.sourceMachine ? ` · دستگاه ${row.sourceMachine}` : ''}${row.sourceMold ? ` · قالب ${row.sourceMold}` : ''}${row.sourceMaterial ? ` · مواد ${row.sourceMaterial}` : ''}${row.sourceOperator ? ` · اپراتور ${row.sourceOperator}` : ''}${row.batchCounter ? ` · شمارنده ${row.batchCounter}` : ''}`, user: String(row.inspectedByName), quantity: Number(row.receivedQty), unit: "عدد", lot: String(row.lotNumber), rank: String(row.stage) === "final" ? 75 : String(row.stage) === "injection" ? 25 : 45 });
    for (const row of directlyRelated.results) events.push({ id: `pack-${row.id}`, stage: "بسته‌بندی", title: `${row.batchNo} · ${row.productName}`, date: String(row.packagingDate), detail: `BOM ${row.bomRevisionNo} · Lot ${row.sourceLot} ← ورودی | خروجی → ${row.finalLot} · ضایعات ${row.scrapQty}`, user: String(row.createdByName), quantity: Number(row.packedQty), unit: "عدد", lot: String(row.finalLot), rank: 60 });
    for (const row of dispatches.results) events.push({ id: `dispatch-${row.id}`, stage: "خروج از کارخانه", title: `${row.dispatchNo} · ${row.itemName}`, date: `${row.dispatchDate}${row.dispatchTime ? ` ${row.dispatchTime}` : ""}`, detail: `${row.destinationName} · تحویل ${row.recipientName}${row.waybillNo ? ` · بارنامه ${row.waybillNo}` : ""}${row.driverName ? ` · راننده ${row.driverName}` : ""}${row.vehiclePlate ? ` · پلاک ${row.vehiclePlate}` : ""}`, user: String(row.createdByName), quantity: Number(row.quantity), unit: String(row.unit), lot: String(row.lotNumber), rank: 90 });
    events.sort((a, b) => a.rank - b.rank || a.date.localeCompare(b.date));
    const identity=resolveTraceIdentity([...directlyRelated.results,...modules.results,...orders.results,...plans.results,...allWorkflows.filter(row=>row.formType==='production')].map(row=>row.productName),finishedItems.results.map(row=>row.catalogItemId),await readCatalogIdentities(d1));
    const productName=identity.productName;
    return Response.json({ recentLots: recent.results, trace: {
      requestedLot, relatedLots: lots, productName, events,identitySource:identity.source,
      evidenceGaps: [...identity.issues,...traceEvidenceGaps({ productName, hasProduction: modules.results.length + allWorkflows.length > 0,
        hasMovements: movements.results.length > 0,
        hasConsumption: assemblyConsumptions.results.length + moduleConsumptions.results.length + packagingConsumptions.results.length > 0 })],
      inputs: {
        injectionMaterials: allWorkflows.filter((row) => row.materialLot).map((row) => ({ itemName: row.materialName, lotNumber: row.materialLot })),
        assemblyParts: [...assemblyConsumptions.results, ...moduleConsumptions.results],
        packagingMaterials: packagingConsumptions.results,
      },
      totals: {
        packed: directlyRelated.results.reduce((sum, row) => sum + Number(row.packedQty || 0), 0),
        finishedStock: finishedItems.results.reduce((sum, row) => sum + Number(row.currentQty || 0), 0),
        dispatched: dispatches.results.reduce((sum, row) => sum + Number(row.quantity || 0), 0),
      },
    } });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "گزارش ردیابی Lot ساخته نشد." }, { status });
  }
}
