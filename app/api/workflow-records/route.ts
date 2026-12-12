import {effectiveInjectionDeliverySql} from '../../lib/injection-material-settlement.mjs';
import {progressFilter} from '../../lib/management-report-filters.mjs';
import {MILAD_DASHBOARD_USER_ID} from '../../lib/milad-dashboard.mjs';
/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
import {inputNumber} from '../../lib/locale-format.mjs';
import {isReadyProduct} from '../../lib/ready-product-identity.mjs';
import {attachWorkflowOrderIds} from '../../lib/report-source-lineage.mjs';
import {reportWireRows} from '../../lib/report-time.mjs';
import {optionalConsumptionStatements,readConsumption,attachConsumption,statisticsConsumptionSources,validateConsumptionPolicy} from '../../lib/production-optional-consumption.mjs';
import {readLabelHandoff} from '../../lib/assembly-label-handoff.mjs';
import {releaseOrderStatements} from '../../lib/production-supply.mjs';
import {assemblyReadySources,allocateAssemblyReady} from '../../lib/assembly-flow.mjs';
import {editInjectionStats} from '../../lib/injection-stats-revisions.mjs';
import {injectionOutputCreateStatements,InjectionOutputError,resolveInjectionLegacyOutput} from '../../lib/injection-output-stock.mjs';
import {injectionExecutionGuardStatements,InjectionSupplyError} from '../../lib/injection-supply.mjs';
import {injectionMaterialAllocationStatements} from '../../lib/injection-material-fifo.mjs';
import {prepareInjectionReturnDeclaration} from '../../lib/injection-report-return.mjs';
import {injectionOperationDetails,injectionWorkTime} from '../../lib/injection-daily-details.mjs';
import {ensureProductionRevisions,revisionFields,editProductionOutput,cancelDuplicateProduction,ProductionRevisionError} from '../../lib/production-revisions.mjs';
import {actualDateError} from '../../lib/factory-integrity.mjs';
import { beginOperation, operationErrorResponse } from "../../lib/operation-guard.mjs";
import {RECORD_MODE_STATISTICS,canRecordIndependentStatistics} from '../../lib/production-record-mode.mjs';
import { isStaplerPilotProduct, staplerOutputSources, allocateStaplerOutput } from "../../lib/stapler-output.mjs";
import { getD1 } from "../../../db";
import { getRuntimeD1, RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import { isProductionManager, requireRolePermission, requireSessionUser, roleAllowsWorkflow } from "../../../db/auth";


import type {
  ProductionInspectionRow,
  ProductionWasteRow,
} from "../../lib/production-inspection";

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
  operator_personnel_id TEXT NOT NULL DEFAULT '',
  operator_name_snapshot TEXT NOT NULL DEFAULT '',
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

const createProductionChildTablesSql = [
  `CREATE TABLE IF NOT EXISTS production_waste_rows (
    id TEXT PRIMARY KEY NOT NULL, workflow_record_id TEXT NOT NULL, sort_order INTEGER NOT NULL,
    item_name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK (quantity >= 0),
    reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (workflow_record_id) REFERENCES workflow_records(id) ON DELETE RESTRICT
  )`,
  `CREATE TABLE IF NOT EXISTS production_in_process_inspections (
    id TEXT PRIMARY KEY NOT NULL, workflow_record_id TEXT NOT NULL, sort_order INTEGER NOT NULL,
    product_name_snapshot TEXT NOT NULL, product_family_snapshot TEXT NOT NULL,
    operator_personnel_id TEXT NOT NULL, operator_name_snapshot TEXT NOT NULL,
    inspection_time TEXT NOT NULL, cumulative_total_count INTEGER NOT NULL CHECK (cumulative_total_count >= 0),
    sample_count INTEGER NOT NULL CHECK (sample_count >= 0), healthy_count INTEGER NOT NULL CHECK (healthy_count >= 0),
    rejected_count INTEGER NOT NULL CHECK (rejected_count >= 0),
    result TEXT NOT NULL CHECK (result IN ('healthy', 'rejected')), notes TEXT NOT NULL DEFAULT '',
    criteria_template_id TEXT NOT NULL DEFAULT '', criteria_template_name_snapshot TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (workflow_record_id) REFERENCES workflow_records(id) ON DELETE RESTRICT,
    FOREIGN KEY (operator_personnel_id) REFERENCES personnel(id) ON DELETE RESTRICT
  )`,
  `CREATE TABLE IF NOT EXISTS production_inspection_parameter_results (
    id TEXT PRIMARY KEY NOT NULL, inspection_id TEXT NOT NULL, sort_order INTEGER NOT NULL,
    criteria_template_id TEXT NOT NULL, criterion_id TEXT NOT NULL, criterion_snapshot TEXT NOT NULL,
    specification_snapshot TEXT NOT NULL DEFAULT '', result_value TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('healthy', 'rejected')), notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (inspection_id) REFERENCES production_in_process_inspections(id) ON DELETE RESTRICT
  )`,
  "CREATE INDEX IF NOT EXISTS idx_production_waste_workflow_order ON production_waste_rows(workflow_record_id, sort_order, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_production_inspection_workflow_order ON production_in_process_inspections(workflow_record_id, sort_order, inspection_time, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_production_parameter_inspection_order ON production_inspection_parameter_results(inspection_id, sort_order, created_at)",
];

const workflowFields = `record_mode as recordMode, (SELECT status FROM quality_releases q WHERE q.source_record_id=workflow_records.id AND q.source_type IN ('production','packaging_stapler') LIMIT 1) as releaseStatus, ${revisionFields('workflow_records','workflow')}, id, form_type as formType, plan_id as planId,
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
  end_time as endTime, result, inspection_details as inspectionDetails,
  operator_personnel_id as operatorPersonnelId, operator_name_snapshot as operatorNameSnapshot,
  notes, created_by_user_id as createdByUserId,
  created_by_name as createdByName, created_at as createdAt,
  (SELECT details_json FROM record_operation_details WHERE record_id = workflow_records.id) as operationDetails`;
const selectFields = `SELECT ${workflowFields} FROM workflow_records`;

const injectionReportFields = `CASE WHEN form_type='injection' THEN (
  SELECT json_object('id', receipt.catalog_item_id, 'code', COALESCE(catalog.code, ''))
  FROM injection_output_receipts receipt
  LEFT JOIN inventory_catalog catalog ON catalog.id=receipt.catalog_item_id
  WHERE receipt.workflow_record_id=workflow_records.id
) END AS injectionOutputPart`;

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
  if (!columns.results.some((column) => column.name === "operator_personnel_id")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN operator_personnel_id TEXT NOT NULL DEFAULT ''"));
  if (!columns.results.some((column) => column.name === "operator_name_snapshot")) statements.push(d1.prepare("ALTER TABLE workflow_records ADD COLUMN operator_name_snapshot TEXT NOT NULL DEFAULT ''"));
  if (statements.length) await d1.batch(statements);
  await d1.batch(createProductionChildTablesSql.map((sql) => d1.prepare(sql)));
  return d1;
}

type ProductionWasteRecord = ProductionWasteRow & {
  id: string;
  workflowRecordId: string;
  sortOrder: number;
  createdAt: string;
};

type ProductionInspectionRecord = ProductionInspectionRow & {
  id: string;
  workflowRecordId: string;
  sortOrder: number;
  productNameSnapshot: string;
  productFamilySnapshot: string;
  operatorPersonnelId: string;
  operatorNameSnapshot: string;
  criteriaTemplateId: string;
  criteriaTemplateNameSnapshot: string;
  createdAt: string;
};

type ProductionParameterRecord = {
  id: string;
  inspectionId: string;
  sortOrder: number;
  criteriaTemplateId: string;
  criterionId: string;
  criterionSnapshot: string;
  specificationSnapshot: string;
  resultValue: string;
  status: "healthy" | "rejected";
  notes: string;
  createdAt: string;
};

function attachProductionChildren(
  records: Record<string, unknown>[],
  wasteRows: ProductionWasteRecord[],
  inspections: ProductionInspectionRecord[],
  parameterResults: ProductionParameterRecord[],
) {
  const parametersByInspection = new Map<string, ProductionParameterRecord[]>();
  for (const parameter of parameterResults) {
    const current = parametersByInspection.get(parameter.inspectionId) || [];
    current.push(parameter);
    parametersByInspection.set(parameter.inspectionId, current);
  }
  const wasteByParent = new Map<string, ProductionWasteRecord[]>();
  for (const waste of wasteRows) {
    const current = wasteByParent.get(waste.workflowRecordId) || [];
    current.push(waste);
    wasteByParent.set(waste.workflowRecordId, current);
  }
  const inspectionsByParent = new Map<string, ProductionInspectionRecord[]>();
  for (const inspection of inspections) {
    const current = inspectionsByParent.get(inspection.workflowRecordId) || [];
    current.push({
      ...inspection,
      parameterResults: parametersByInspection.get(inspection.id) || [],
    });
    inspectionsByParent.set(inspection.workflowRecordId, current);
  }
  return records.map((record) => ({
    ...record,
    wasteRows: wasteByParent.get(String(record.id || "")) || [],
    inspections: inspectionsByParent.get(String(record.id || "")) || [],
  }));
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "forms", "view");
    const d1 = getRuntimeD1();
    const url = new URL(request.url);
    if(url.searchParams.has('statisticsConsumptionProductId')){if(!canRecordIndependentStatistics(user)||!roleAllowsWorkflow(user,'production'))return Response.json({error:'مجوز منبع مصرف آماری ندارید.'},{status:403});await requireRolePermission(user,'forms','record');return Response.json({consumptionSources:await statisticsConsumptionSources(d1,url.searchParams.get('statisticsConsumptionProductId')||'')});}
    if (url.searchParams.get("action") === "output-warehouses") {
      const codes = [
        ...(roleAllowsWorkflow(user, "production") ? ["WH-PACK", "PACKING", "WH-FP"] : []),
        ...(roleAllowsWorkflow(user, "injection") ? ["WH-CLEAN"] : []),
      ];
      if (!codes.length) return Response.json({ warehouses: [] });
      // Destination identity is operational form context, not inventory access.
      const result = await d1.prepare(`SELECT id,code,name FROM warehouses WHERE is_active=1 AND code IN (${codes.map(()=>"?").join(",")}) ORDER BY code`).bind(...codes).all();
      return Response.json({ warehouses: result.results });
    }
    if (url.searchParams.get("action") === "module-output-sources") {
      const product=url.searchParams.get('productName')||'',order=url.searchParams.get('workOrder')||'';
      const flow=await assemblyReadySources(d1,product,order);
      return Response.json({active:flow.active,readyRoutes:flow.active?flow.readyRoutes:null,sources:flow.active?flow.sources:await staplerOutputSources(d1,product,order)});
    }
    const cursorText = url.searchParams.get("cursor");
    let cursor: [string, string] | null = null;
    if (cursorText) {
      try {
        const parsed: unknown = JSON.parse(cursorText);
        if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(value => typeof value === "string" && value.length > 0 && value.length <= 100)) cursor = parsed as [string, string];
      } catch { /* invalid cursor is handled below */ }
      if (!cursor) return Response.json({ error: "نشانی صفحهٔ سوابق نامعتبر است." }, { status: 400 });
    }
    const requestedSize = Number(url.searchParams.get("pageSize") || 100);
    const pageSize = Number.isInteger(requestedSize) ? Math.max(20, Math.min(requestedSize, 200)) : 100;
    const allowedTypes = isProductionManager(user) ? null : ["production", "injection", "qc"].filter(type => roleAllowsWorkflow(user, type) || user.id==='usr-yazdan'&&type==='injection');
    const filters = allowedTypes === null ? [] : allowedTypes.length ? [`form_type IN (${allowedTypes.map(() => "?").join(",")})`] : ["1=0"];
    const values: (string | number)[] = allowedTypes || [];
    const dashboard = url.searchParams.get('dashboard')==='1';
    if(dashboard){
      if(user.id!==MILAD_DASHBOARD_USER_ID)return Response.json({error:'دسترسی داشبورد شخصی فعال نیست.'},{status:403});
      if(!url.searchParams.get('from')||!url.searchParams.get('to'))return Response.json({error:'بازهٔ آمار تولید را انتخاب کنید.'},{status:400});
      let range;try{range=progressFilter(url.searchParams);}catch(error){return Response.json({error:(error as Error).message},{status:400});}
      filters.push("form_type IN ('production','injection') AND COALESCE(result,'')<>'cancelled'");
      if(range.where)filters.push(range.where.slice(' WHERE '.length));
      values.push(...range.args);
    }
    if (cursor) { filters.push("(created_at < ? OR (created_at = ? AND id < ?))"); values.push(cursor[0], cursor[0], cursor[1]); }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const fields=dashboard
      ? 'SELECT id,form_type AS formType,product_name AS productName,work_date AS workDate,created_at AS createdAt,machine_code AS machineCode,total_count AS totalCount,accepted_count AS acceptedCount,repaired_count AS repairedCount,scrap_count AS scrapCount,result FROM workflow_records'
      : `SELECT ${workflowFields}, ${injectionReportFields} FROM workflow_records`;
    const records = await d1.prepare(`${fields} ${where} ORDER BY created_at DESC, id DESC LIMIT ?`).bind(...values, pageSize + 1).all<Record<string, unknown>>();
    const visibleParents = records.results.slice(0, pageSize);
    const last = visibleParents.at(-1);
    const nextCursor = records.results.length > pageSize && last ? JSON.stringify([last.createdAt, last.id]) : null;
    if(dashboard){
      const injectionMachines=!cursor&&(allowedTypes===null||allowedTypes.includes('injection'))
        ? (await d1.prepare("SELECT code,name FROM master_definitions WHERE category='machine' AND is_active=1 ORDER BY sort_order,name,code").all<{code:string;name:string}>()).results
        : [];
      return Response.json({records:visibleParents,nextCursor,...(!cursor?{injectionMachines}:{})},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(url.searchParams.get('report')==='1')return Response.json({records:reportWireRows(await attachWorkflowOrderIds(d1,visibleParents),['createdAt']),nextCursor});
    const visibleIds = visibleParents.map(record => String(record.id || ""));
    const placeholders = visibleIds.map(() => "?").join(",");
    const [wasteRows, inspections, parameterResults, personnel, criteriaTemplates, criteriaItems] = await Promise.all([
      visibleIds.length ? d1.prepare(`SELECT id, workflow_record_id as workflowRecordId, sort_order as sortOrder,
        item_name as itemName, quantity, reason, created_at as createdAt
        FROM production_waste_rows WHERE workflow_record_id IN (${placeholders}) ORDER BY workflow_record_id, sort_order, created_at, id`).bind(...visibleIds).all<ProductionWasteRecord>() : { results: [] as ProductionWasteRecord[] },
      visibleIds.length ? d1.prepare(`SELECT id, workflow_record_id as workflowRecordId, sort_order as sortOrder,
        product_name_snapshot as productNameSnapshot, product_family_snapshot as productFamilySnapshot,
        operator_personnel_id as operatorPersonnelId, operator_name_snapshot as operatorNameSnapshot,
        inspection_time as inspectionTime, cumulative_total_count as cumulativeTotalCount,
        sample_count as sampleCount, healthy_count as healthyCount, rejected_count as rejectedCount,
        result, notes, criteria_template_id as criteriaTemplateId,
        criteria_template_name_snapshot as criteriaTemplateNameSnapshot, created_at as createdAt
        FROM production_in_process_inspections WHERE workflow_record_id IN (${placeholders})
        ORDER BY workflow_record_id, sort_order, inspection_time, created_at, id`).bind(...visibleIds).all<ProductionInspectionRecord>() : { results: [] as ProductionInspectionRecord[] },
      visibleIds.length ? d1.prepare(`SELECT id, inspection_id as inspectionId, sort_order as sortOrder,
        criteria_template_id as criteriaTemplateId, criterion_id as criterionId,
        criterion_snapshot as criterionSnapshot, specification_snapshot as specificationSnapshot,
        result_value as resultValue, status, notes, created_at as createdAt
        FROM production_inspection_parameter_results
        WHERE inspection_id IN (SELECT id FROM production_in_process_inspections WHERE workflow_record_id IN (${placeholders}))
        ORDER BY inspection_id, sort_order, created_at, id`).bind(...visibleIds).all<ProductionParameterRecord>() : { results: [] as ProductionParameterRecord[] },
      d1.prepare(`SELECT id, personnel_no as personnelNo, full_name as fullName, department, job_title as jobTitle,
        default_shift_id as defaultShiftId
        FROM personnel WHERE is_active = 1 ORDER BY full_name, personnel_no`).all(),
      d1.prepare(`SELECT id, name, governance_status as governanceStatus, erp_ready as ready,
          product_id as productId, product_family as productFamily
        FROM qc_templates
        WHERE stage = 'in_process' AND is_active = 1
          AND governance_status = 'Official Controlled Current' AND erp_ready = 1
        ORDER BY product_family, product_id, id`).all<Record<string, unknown>>(),
       d1.prepare(`SELECT id, template_id as templateId, criterion, specification,
           result_type as resultType, min_value as minValue, max_value as maxValue,
           unit, is_required as isRequired
        FROM qc_template_items ORDER BY template_id, sort_order, id`).all<Record<string, unknown>>(),
    ]);
    return Response.json({
      records: await attachConsumption(d1,attachProductionChildren(
        visibleParents,
        wasteRows.results,
        inspections.results,
        parameterResults.results,
      )),
      nextCursor,
      personnel: personnel.results,
      criteriaTemplates: criteriaTemplates.results.map((template: Record<string, unknown>) => ({
        ...template,
        ready: Number(template.ready) === 1,
        parameters: criteriaItems.results.filter(
          (item: Record<string, unknown>) => String(item.templateId || "") === String(template.id || ""),
        ),
      })),
    });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز مشاهده این فرم را ندارید." }, { status: 403 });
    const schemaMessage = runtimeSchemaErrorMessage(error, "خطا در دریافت فرم‌های متصل");
    return Response.json({ error: schemaMessage }, { status: schemaMessage.startsWith(RUNTIME_SCHEMA_MISSING) ? 503 : 500 });
  }
}

async function readCreatedWorkflow(d1: D1Database, id: string) {
    const [record, createdWasteRows, createdInspections, createdParameters] = await Promise.all([
      d1.prepare(`${selectFields} WHERE id = ?`).bind(id).first<Record<string, unknown>>(),
      d1.prepare(`SELECT id, workflow_record_id as workflowRecordId, sort_order as sortOrder,
        item_name as itemName, quantity, reason, created_at as createdAt
        FROM production_waste_rows WHERE workflow_record_id = ?
        ORDER BY sort_order, created_at, id`).bind(id).all<ProductionWasteRecord>(),
      d1.prepare(`SELECT id, workflow_record_id as workflowRecordId, sort_order as sortOrder,
        product_name_snapshot as productNameSnapshot, product_family_snapshot as productFamilySnapshot,
        operator_personnel_id as operatorPersonnelId, operator_name_snapshot as operatorNameSnapshot,
        inspection_time as inspectionTime, cumulative_total_count as cumulativeTotalCount,
        sample_count as sampleCount, healthy_count as healthyCount, rejected_count as rejectedCount,
        result, notes, criteria_template_id as criteriaTemplateId,
        criteria_template_name_snapshot as criteriaTemplateNameSnapshot, created_at as createdAt
        FROM production_in_process_inspections WHERE workflow_record_id = ?
        ORDER BY sort_order, inspection_time, created_at, id`).bind(id).all<ProductionInspectionRecord>(),
      d1.prepare(`SELECT p.id, p.inspection_id as inspectionId, p.sort_order as sortOrder,
        p.criteria_template_id as criteriaTemplateId, p.criterion_id as criterionId,
        p.criterion_snapshot as criterionSnapshot, p.specification_snapshot as specificationSnapshot,
        p.result_value as resultValue, p.status, p.notes, p.created_at as createdAt
        FROM production_inspection_parameter_results p
        JOIN production_in_process_inspections i ON i.id = p.inspection_id
        WHERE i.workflow_record_id = ? ORDER BY p.inspection_id, p.sort_order, p.created_at, p.id`)
        .bind(id).all<ProductionParameterRecord>(),
    ]);
    const created = record
      ? attachProductionChildren([record], createdWasteRows.results, createdInspections.results, createdParameters.results)[0]
      : null;
    return created?{...created,consumption:await readConsumption(d1,id)}:created;
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = (await request.json()) as Record<string, unknown>;
    validateConsumptionPolicy(user,payload,payload.recordMode===RECORD_MODE_STATISTICS||payload.action==='update'||payload.action==='cancel-duplicate');
    if (String(payload.formType ?? "") === "qc") return Response.json({ error: "ثبت QC فقط از بخش فرم‌ها و بازرسی QC انجام می‌شود." }, { status: 400 });
    await requireRolePermission(user, "forms", payload.action === "update" || payload.action === "delete" || payload.action === "cancel-duplicate" ? "edit" : "record");
    const text = (key: string) => String(payload[key] ?? "").trim();
    const number = (key: string) => Math.max(0, inputNumber(payload[key]) || 0);
    const integer = (key: string) => Math.trunc(number(key));
    const d1 = await ensureSchema();
    await ensureProductionRevisions(d1);
    if(payload.action==='cancel-duplicate'){
      if(!roleAllowsWorkflow(user,'production'))return Response.json({error:'مجوز اصلاح ثبت تولید ندارید.'},{status:403});
      const operation=await beginOperation(d1,request,user.id,'workflow:cancel-duplicate',payload);
      return await operation.run(async()=>{const id=await cancelDuplicateProduction(d1,user,payload,(statements:any,result:any)=>operation.commit(statements,result));return Response.json({id});},async result=>Response.json({...result,replayed:true}));
    }
    if(payload.action==='update'){
      const source=await d1.prepare('SELECT form_type AS formType FROM workflow_records WHERE id=?').bind(text('id')).first<{formType:string}>();
      const injection=source?.formType==='injection';
      if(!roleAllowsWorkflow(user,injection?'injection':'production'))return Response.json({error:'دسترسی اصلاح این نوع آمار برای این حساب فعال نیست.'},{status:403});
      const operation=await beginOperation(d1,request,user.id,'workflow:update',payload);
      return await operation.run(async()=>{const id=await (injection?editInjectionStats:editProductionOutput)(d1,user,payload,(statements:any,result:any)=>operation.commit(statements,result));return Response.json({id});},async result=>Response.json({...result,replayed:true}));
    }
    if(payload.recordMode!==undefined&&!['operational',RECORD_MODE_STATISTICS].includes(text('recordMode')))return Response.json({error:'نوع ثبت معتبر نیست.'},{status:400});
    if(text('recordMode')===RECORD_MODE_STATISTICS){
      if(!canRecordIndependentStatistics(user)||!roleAllowsWorkflow(user,'production'))return Response.json({error:'مجوز ثبت آمار مستقل ندارید.'},{status:403});
      if(text('formType')!=='production'||payload.action)return Response.json({error:'نوع فرم آمار معتبر نیست.'},{status:400});
      const operation=await beginOperation(d1,request,user.id,'workflow:create',payload);
      return await operation.run(async()=>{
        const dateError=actualDateError(text('workDate'));if(dateError)return Response.json({error:dateError},{status:400});
        const total=inputNumber(payload.totalCount);
        if(!['number','string'].includes(typeof payload.totalCount)||!String(payload.totalCount).trim()||!Number.isSafeInteger(total)||total<=0)return Response.json({error:'تعداد تولید باید عدد صحیح مثبت باشد.'},{status:400});
        if(['repairedCount','scrapCount','rejectedCount'].some(k=>payload[k]!==undefined&&inputNumber(payload[k])!==0)||(payload.acceptedCount!==undefined&&inputNumber(payload.acceptedCount)!==total)||text('operatorPersonnelId')||(Array.isArray(payload.wasteRows)&&payload.wasteRows.length)||(Array.isArray(payload.inspections)&&payload.inspections.length))return Response.json({error:'شمارش آمار تولید معتبر نیست؛ بازرسی و ضایعات از فرم تخصصی ثبت می‌شوند.'},{status:400});
        const product=await d1.prepare('SELECT id,code,name,variant FROM products WHERE id=? AND is_active=1').bind(text('productId')).first<{id:string;code:string;name:string;variant:string}>();
        if(!product)return Response.json({error:'محصول فعال را انتخاب کنید.'},{status:400});
        if(isReadyProduct(product)&&text('actualConsumptionSource'))return Response.json({error:'این محصول آماده، ماژول مونتاژ ندارد؛ آمار روزانه بدون منبع مصرف مونتاژ ثبت می‌شود.'},{status:400});
        const lot=text('outputLotNumber')||text('lotNumber');
        if(!lot||lot.length>120||text('counter').length>120||text('productionConditions').length>500||text('notes').length>5000)return Response.json({error:'لات، شمارنده یا توضیحات معتبر نیست.'},{status:400});
        if(['planId','productionOrderId','workOrderCode','bomRevisionId','sourceModuleId','cleanroomRequestId','outputWarehouseId'].some(k=>text(k)))return Response.json({error:'آمار مستقل به سند مصرف یا دریافت انبار متصل نمی‌شود.'},{status:400});
        const id=`WF-${Date.now()}-${crypto.randomUUID().slice(0,6).toUpperCase()}`;
        const details={productId:product.id,productCode:product.code,productSize:product.variant,lotNumber:lot,counter:text('counter'),productionConditions:text('productionConditions')};
        await operation.commit([
          d1.prepare("INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,total_count,accepted_count,result,notes,created_by_user_id,created_by_name,record_mode) VALUES(?,'production','','','',?,?,?,?,'statistics_recorded',?,?,?,?)").bind(id,product.name,text('workDate'),total,total,text('notes'),user.id,user.displayName,RECORD_MODE_STATISTICS),
          d1.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'production',?)").bind(id,JSON.stringify(details)),
          d1.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'production','create_statistics','workflow',?,'ثبت آمار مستقل تولید',?,?,?)").bind(crypto.randomUUID(),id,JSON.stringify({...details,totalCount:total,workDate:text('workDate'),recordMode:RECORD_MODE_STATISTICS}),user.id,user.displayName),
          ...(payload.inventoryPolicy==='if_available'?await optionalConsumptionStatements(d1,user,{recordId:id,sourceType:'workflow',productId:product.id,productName:product.name,totalCount:total,workDate:text('workDate'),actualConsumptionSource:text('actualConsumptionSource')}):[]),
        ],{id});
        return Response.json({record:await readCreatedWorkflow(d1,id)},{status:201});
      },async result=>Response.json({record:await readCreatedWorkflow(d1,result.id),replayed:true},{status:201}));
    }
    const shiftCode = text('formType')==='production'?'':text("shift");
    const shift = shiftCode
      ? await d1.prepare("SELECT id FROM work_shifts WHERE code = ? AND is_active = 1 LIMIT 1").bind(shiftCode).first()
      : null;
    if (text("formType")!=="production" && !shift) return Response.json({ error: "یک شیفت فعال و معتبر انتخاب کنید." }, { status: 400 });

    if (payload.action === "delete" || payload.action === "update") {
      return Response.json({ error: "فرم‌های عملیاتی پس از ثبت قابل ویرایش یا حذف نیستند. اصلاح بعدی به‌صورت یک ثبت اصلاحیِ دارای تاریخ و نام کاربر انجام می‌شود." }, { status: 403 });
    }

    const formType = text("formType");
    const staplerOutput = formType === "production" && isStaplerPilotProduct(text("productName"));
    const sourceModuleId = text("sourceModuleId");

    if (!['production', 'injection', 'qc'].includes(formType) || (formType !== "injection" && !text("planId")) || !text("workDate")) {
      return Response.json({ error: "نوع فرم و تاریخ الزامی است؛ برنامه تولید برای مونتاژ و QC لازم است." }, { status: 400 });
    }
    if (!roleAllowsWorkflow(user, formType)) return Response.json({ error: "دسترسی شما به این فرم مجاز نیست." }, { status: 403 });
    const operation = await beginOperation(d1, request, user.id, "workflow:create", payload);
    return await operation.run(async () => {
    const actualError=actualDateError(text("workDate"));if(actualError)return Response.json({error:actualError},{status:400});
    const bomRevisionId = text("bomRevisionId");
    const bomRevisionNo = Math.max(0, Math.trunc(inputNumber(payload.bomRevisionNo) || 0));
    let actualWorkOrderCode = text("workOrderCode");
    let productionOrderId = "";
    let productionOrderTarget = 0;
    if (formType === "production") {
      if (!bomRevisionId || !bomRevisionNo) return Response.json({ error: "در فرم تولید، نسخه BOM مصرف‌شده را مشخص کنید." }, { status: 400 });
      const revision = await d1.prepare(`SELECT r.id FROM bom_revisions r JOIN products p ON p.id = r.product_id
        WHERE r.id = ? AND r.revision_no = ? AND p.name = ? AND p.is_active = 1`)
        .bind(bomRevisionId, bomRevisionNo, text("productName")).first<{ id: string }>();
      if (!revision) return Response.json({ error: "BOM انتخاب‌شده با محصول برنامه مطابقت ندارد." }, { status: 400 });
      productionOrderId = text("productionOrderId");
      if (!productionOrderId) return Response.json({ error: "فرم تولید باید از یک دستور تولید روزانه باز ثبت شود." }, { status: 400 });
      const order = await d1.prepare(`SELECT order_code as orderCode, plan_id as planId, product_name as productName,
        bom_revision_id as bomRevisionId, bom_revision_no as bomRevisionNo, target_count as targetCount, work_date as workDate,responsible_name AS responsibleName
        FROM production_orders WHERE id = ? AND status = 'released' LIMIT 1`).bind(productionOrderId)
        .first<{ orderCode: string; planId: string; productName: string; bomRevisionId: string; bomRevisionNo: number; targetCount: number;workDate:string;responsibleName:string }>();
      if (!order || order.planId !== text("planId") || order.productName !== text("productName") || order.bomRevisionId !== bomRevisionId || Number(order.bomRevisionNo) !== bomRevisionNo) {
        return Response.json({ error: "دستور تولید، برنامه، محصول و BOM با یکدیگر تطابق ندارند." }, { status: 400 });
      }
      if(user.id==='usr-azizi'&&order.responsibleName!==user.displayName){
        const supervisor=await d1.prepare("SELECT display_name AS name FROM factory_users WHERE id='usr-yazdan' AND is_active=1").first<{name:string}>();
        if(!supervisor||order.responsibleName!==supervisor.name)return Response.json({error:'عزیزی فقط خروج دستورهای ابلاغ‌شده به خودش یا یزدان را می‌تواند ثبت کند.'},{status:403});
      }
      // work_date on the order is a schedule, not a lower bound on real work.
      const dateError=actualDateError(text("workDate"));if(dateError)return Response.json({error:dateError},{status:400});
      actualWorkOrderCode = order.orderCode;
      productionOrderTarget = Number(order.targetCount);
    }
    const readyFlow=formType==='production'?await assemblyReadySources(d1,text('productName'),actualWorkOrderCode):{active:false,sources:[]};
    const moduleOutput=staplerOutput||readyFlow.active;
    if(!moduleOutput&&sourceModuleId)return Response.json({error:'منبع خروج ماژول برای این محصول فعال نیست.'},{status:400});
    const countInputs = [
      payload.totalCount,
      payload.acceptedCount,
      payload.repairedCount,
      payload.scrapCount,
      payload.rejectedCount,
    ];
    const parentCounts = countInputs.map((value)=>Number(value));
    if (!countInputs.every(value=>(typeof value==='number'||typeof value==='string') && String(value).trim()!=='') || !parentCounts.every((value) => Number.isSafeInteger(value) && value >= 0)) {
      return Response.json({ error: "شمارش‌های فرم باید عدد صحیح نامنفی باشند." }, { status: 400 });
    }
    const [totalCount, acceptedCount, repairedCount, scrapCount, rejectedCount] = parentCounts;
    if (totalCount <= 0) return Response.json({ error: "تعداد کل باید بیشتر از صفر باشد." }, { status: 400 });
    if (formType === "injection" && acceptedCount <= 0) return Response.json({ error: "تعداد سالم برای ساخت Lot خروج تزریق باید بیشتر از صفر باشد." }, { status: 400 });
    if (formType === "production" && acceptedCount + repairedCount !== totalCount) {
      return Response.json({ error: "در فرم تولید، جمع سالم و تعمیری باید با تعداد کل برابر باشد." }, { status: 400 });
    }
    if (formType === "injection" && acceptedCount + scrapCount !== totalCount) {
      return Response.json({ error: "در فرم تزریق، جمع سالم و ضایعات باید با تعداد کل برابر باشد." }, { status: 400 });
    }
    if (formType === "qc" && acceptedCount + rejectedCount !== totalCount) {
      return Response.json({ error: "در فرم QC، جمع قبول و رد باید با تعداد نمونه برابر باشد." }, { status: 400 });
    }

    const wasteRows: ProductionWasteRow[] = Array.isArray(payload.wasteRows)
      ? payload.wasteRows.map((value) => {
          const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
          return {
            itemName: String(row.itemName || "").trim(),
            quantity: Number(row.quantity),
            reason: String(row.reason || "").trim(),
          };
        })
      : [];
    const inspections: ProductionInspectionRow[] = Array.isArray(payload.inspections)
      ? payload.inspections.map((value) => {
          const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
          return {
            inspectionTime: String(row.inspectionTime || "").trim(),
            cumulativeTotalCount: Number(row.cumulativeTotalCount),
            sampleCount: Number(row.sampleCount),
            healthyCount: Number(row.healthyCount),
            rejectedCount: Number(row.rejectedCount),
            result: String(row.result || "") as "healthy" | "rejected",
            notes: String(row.notes || "").trim(),
            criteriaTemplateId: String(row.criteriaTemplateId || "").trim(),
            criteriaTemplateNameSnapshot: String(row.criteriaTemplateNameSnapshot || "").trim(),
            parameterResults: Array.isArray(row.parameterResults)
              ? row.parameterResults.map((parameterValue) => {
                  const parameter = parameterValue && typeof parameterValue === "object"
                    ? parameterValue as Record<string, unknown>
                    : {};
                  return {
                    criterionId: String(parameter.criterionId || "").trim(),
                    criterionSnapshot: String(parameter.criterionSnapshot || "").trim(),
                    specificationSnapshot: String(parameter.specificationSnapshot || "").trim(),
                    resultValue: String(parameter.resultValue || "").trim(),
                    status: String(parameter.status || "") as "healthy" | "rejected",
                    notes: String(parameter.notes || "").trim(),
                  };
                })
              : [],
          };
        })
      : [];

    if (formType === "production" && (text("operatorPersonnelId") || wasteRows.length || inspections.length || repairedCount || scrapCount || rejectedCount)) {
      return Response.json({error:"فرم خروج محصول محل ثبت اپراتور، ضایعات یا بازرسی نیست؛ صفحه را تازه‌سازی کنید. بازرسی از مسیر QC ثبت می‌شود."},{status:400});
    }
    if (formType !== "production" && (wasteRows.length || inspections.length)) return Response.json({error:"بازرسی را از فرم تخصصی QC ثبت کنید."},{status:400});


    if (moduleOutput) {
      if (text("cleanroomRequestId")) return Response.json({error:"مصرف قطعات استپلر در ماژول ثبت شده است؛ خروج محصول دوباره درخواست قطعه را مصرف نمی‌کند."},{status:400});
      const sources = readyFlow.active?readyFlow.sources:await staplerOutputSources(d1, text("productName"), actualWorkOrderCode);
      if (!sourceModuleId || !sources.some((row: { id: string; remainingQty: number }) => row.id === sourceModuleId && Number(row.remainingQty) >= totalCount)) return Response.json({error:"خروجی بسته‌بندی ماژول را با مانده کافی انتخاب کنید؛ منبع قبلاً خارج‌شده قابل ثبت دوباره نیست."},{status:409});
    }

    const sourceDetails = formType==='production'&&sourceModuleId?await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(sourceModuleId).first<{details_json:string}>():null;
    const sourceHandoff = readLabelHandoff(sourceDetails);

    type AssemblyRequestLine = { id: string; itemName: string; unit: string; requestedQty: number; perProductQty: number; deliveredQty: number; consumedQty: number };
    let cleanroomRequestId = "";
    let assemblyRequestLines: AssemblyRequestLine[] = [];
    if (formType === "production") {
      cleanroomRequestId = text("cleanroomRequestId");
      if (cleanroomRequestId) {
        const requestRecord = await d1.prepare(`SELECT id, status FROM cleanroom_material_requests
          WHERE id = ? AND production_order_id = ? AND status IN ('partially_delivered', 'delivered') LIMIT 1`)
          .bind(cleanroomRequestId, productionOrderId).first<{ id: string; status: string }>();
        if (!requestRecord) return Response.json({ error: "درخواست کلین‌روم تحویل‌شده با این دستور تولید مطابقت ندارد." }, { status: 400 });
        const requestLines = await d1.prepare(`SELECT l.id, l.item_name as itemName, l.unit,
          l.requested_qty as requestedQty, l.per_product_qty as perProductQty, l.delivered_qty as deliveredQty,
          COALESCE((SELECT SUM(c.quantity) FROM assembly_consumptions c WHERE c.request_line_id = l.id), 0) as consumedQty
          FROM cleanroom_material_request_lines l WHERE l.request_id = ?`).bind(cleanroomRequestId).all<AssemblyRequestLine>();
        assemblyRequestLines = requestLines.results;
        if (!assemblyRequestLines.length || productionOrderTarget <= 0) return Response.json({ error: "اقلام قابل مصرف برای این درخواست کلین‌روم پیدا نشد." }, { status: 400 });
        for (const line of assemblyRequestLines) {
          const required = Math.round((totalCount * (Number(line.requestedQty) > 0 ? Number(line.requestedQty) / productionOrderTarget : Number(line.perProductQty))) * 1000) / 1000;
          const available = Number(line.deliveredQty) - Number(line.consumedQty);
          if (required > available + 0.0001) return Response.json({ error: `قطعه «${line.itemName}» برای ثبت ${totalCount} محصول کافی نیست؛ مانده قابل مصرف ${available} ${line.unit} است.` }, { status: 400 });
        }
      }
    }

    type InjectionMaterial = { id: string; catalogItemId: string; warehouseId: string; itemName: string; unit: string; supplier: string; lotNumber: string; currentQty: number; keeperUserId: string; keeperName: string };
    type OutputWarehouse = { id: string; keeperUserId: string; keeperName: string };
    let injectionMaterial: InjectionMaterial | null = null;
    let injectionMaterialRequestId = "";
    let injectionProgramId = '';
    let injectionProgramGuard: D1PreparedStatement | null = null;
    let injectionProgramPartName = '';
    let injectionOutputName=text('outputItemName');
    let injectionOutputCatalogId='';
    let injectionOutputGuards: D1PreparedStatement[]=[];
    let outputWarehouse: OutputWarehouse | null = null;
    let outputLotNumber = "";
    const injectionTimes=formType==='injection'?injectionWorkTime(text('startTime'),text('endTime')):null;
    const injectionOperation = formType === 'injection' ? injectionOperationDetails(payload,{}, {...injectionTimes,counts:{totalCount,acceptedCount,scrapCount}}) : null;
    const actualMaterialKg = injectionOperation?.injection.consumption?.materialKg ?? number('materialKg');
    if (formType === "injection") {
      const materialKg = actualMaterialKg;
      const outputItemName = text("outputItemName");
      outputLotNumber = text("outputLotNumber");
      injectionMaterialRequestId = text("injectionMaterialRequestId");
      injectionProgramId = text('injectionProgramId');
      if (!injectionMaterialRequestId || materialKg <= 0 || !outputItemName) {
        return Response.json({ error: "برای ثبت تزریق، درخواست مواد تحویل‌شده، مقدار مصرف و قطعه سالم الزامی است." }, { status: 400 });
      }
      injectionMaterial = await d1.prepare(`SELECT i.id, i.warehouse_id as warehouseId, i.item_name as itemName, i.unit, i.supplier,
        i.lot_number as lotNumber, COALESCE(c.id,'') AS catalogItemId, ((${effectiveInjectionDeliverySql('r')}) - r.consumed_kg) as currentQty,
        w.keeper_user_id as keeperUserId, w.keeper_name as keeperName
        FROM injection_material_requests r JOIN inventory_items i ON i.id = r.material_item_id
        JOIN warehouses w ON w.id = i.warehouse_id LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
        WHERE r.id = ? AND r.status IN ('delivered', 'in_use', 'consumed') AND w.code = 'WH-RAW'`).bind(injectionMaterialRequestId).first<InjectionMaterial>();
      if (!injectionMaterial) {
        return Response.json({ error: "مانده ماده تحویل‌شده در درخواست تزریق کافی نیست." }, { status: 400 });
      }
      if(!injectionProgramId){
        const currentProgram=await d1.prepare("SELECT p.status FROM injection_material_program_links l JOIN injection_weekly_plans p ON p.id=l.program_row_id WHERE l.request_id=?").bind(injectionMaterialRequestId).first<{status:string}>();
        if(currentProgram?.status==='superseded')return Response.json({error:'برای سند متعلق به برنامهٔ جایگزین‌شده، برنامهٔ ادامهٔ فعال با همان ماده را انتخاب کنید.'},{status:409});
        injectionProgramGuard=d1.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM injection_material_program_links l JOIN injection_weekly_plans p ON p.id=l.program_row_id WHERE l.request_id=? AND p.status='superseded') THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END").bind(injectionMaterialRequestId);
      }
      if(injectionProgramId){
        if(!await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_workflow_program_links'").first())return Response.json({error:'ساختار ثبت برنامهٔ تزریق آماده نیست.'},{status:503});
        const sameMaterial=`EXISTS(SELECT 1 FROM injection_weekly_plans p JOIN master_definitions m ON m.category='material' AND m.is_active=1 AND m.name=p.material_name JOIN inventory_catalog c ON c.name=m.name AND c.is_active=1 JOIN injection_material_requests r ON r.id=? JOIN inventory_items i ON i.id=r.material_item_id AND i.catalog_item_id=c.id JOIN warehouses w ON w.id=i.warehouse_id AND w.code='WH-RAW' AND w.is_active=1 WHERE p.id=? AND p.status IN ('approved','in_progress') AND p.machine_code=? AND p.mold_code=? AND r.status IN ('delivered','in_use','consumed') AND (SELECT COUNT(*) FROM master_definitions WHERE category='material' AND name=p.material_name AND is_active=1)=1 AND (SELECT COUNT(*) FROM inventory_catalog WHERE name=p.material_name AND is_active=1)=1)`;
        const args=[injectionMaterialRequestId,injectionProgramId,text('machineCode'),text('moldCode')];
        const matched=await d1.prepare(`SELECT CASE WHEN ${sameMaterial} THEN 1 ELSE 0 END AS ok`).bind(...args).first<{ok:number}>();
        if(!matched?.ok)return Response.json({error:'مادهٔ انتخاب‌شده با شناسنامهٔ یکتای مادهٔ برنامه، دستگاه یا قالب مطابقت ندارد.'},{status:409});
        const program=await d1.prepare('SELECT part_name AS partName FROM injection_weekly_plans WHERE id=?').bind(injectionProgramId).first<{partName:string}>();
        if(!program?.partName?.trim())return Response.json({error:'نام قطعهٔ برنامه مشخص نیست.'},{status:409});
        injectionProgramPartName=program.partName;
        if(!text('outputCatalogId'))return Response.json({error:'قطعهٔ خروجی شمارشی برنامه را انتخاب کنید.'},{status:400});
        injectionProgramGuard=d1.prepare(`SELECT CASE WHEN ${sameMaterial} AND EXISTS(SELECT 1 FROM injection_weekly_plans WHERE id=? AND part_name=?) THEN 1 ELSE json('INJECTION_SUPPLY_CONFLICT') END`).bind(...args,injectionProgramId,injectionProgramPartName);
      }
      const resolved=await resolveInjectionLegacyOutput(d1,{requestId:injectionMaterialRequestId,programId:injectionProgramId,moldCode:text('moldCode'),itemName:injectionOutputName,catalogId:text('outputCatalogId')});
      injectionOutputName=resolved.itemName;injectionOutputGuards=resolved.guards;
      injectionOutputCatalogId=resolved.catalogId||'';
      outputWarehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE code = 'WH-CLEAN' AND is_active = 1").first<OutputWarehouse>();
      if (!outputWarehouse) return Response.json({ error: "انبار کلین‌روم فعال برای تحویل قطعات تزریق پیدا نشد." }, { status: 400 });
    }

    if (formType === "production") {
      const outputWarehouseId = text("outputWarehouseId");
      const outputItemName = text("outputItemName") || text("productName");
      if (outputItemName !== text("productName")) return Response.json({ error: "محصول خروج باید همان محصول دستور تولید باشد." }, { status: 400 });
      outputLotNumber = text("outputLotNumber");
      if (!outputWarehouseId || !outputItemName || !outputLotNumber) {
        return Response.json({ error: "برای ثبت تولید، محصول تحویلی، Lot و انبار بسته‌بندی الزامی است." }, { status: 400 });
      }
      outputWarehouse = await d1.prepare("SELECT id, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND code = ? AND is_active = 1").bind(outputWarehouseId, staplerOutput&&!sourceHandoff ? 'WH-FP' : user.id==='usr-azizi' ? 'PACKING' : 'WH-PACK').first<OutputWarehouse>();
      if (!outputWarehouse) return Response.json({ error: "انبار بسته‌بندی فعال برای تحویل خروجی تولید پیدا نشد." }, { status: 400 });
    }

    const productMaster=formType==='production'?await d1.prepare('SELECT variant FROM products WHERE name=? AND is_active=1').bind(text('productName')).first<{variant:string}>():null;
    const productionDetails = { counter: text("counter"), productSize: productMaster?.variant||'', productionConditions: text("productionConditions"), exitDate: '', lotNumber: outputLotNumber,...(sourceHandoff?{labelsDeferred:sourceHandoff}:{}) };
    if (formType === "production" && (productionDetails.counter.length > 120 || productionDetails.productSize.length > 120 || productionDetails.productionConditions.length > 500 || (productionDetails.exitDate && !/^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(productionDetails.exitDate)))) return Response.json({error:"سایز، شرایط تولید یا تاریخ خروج معتبر نیست."},{status:400});
    const id = `WF-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    if(injectionOperation)prepareInjectionReturnDeclaration(injectionOperation,injectionMaterial?.catalogItemId||'');
    const materialAllocation=formType==='injection'?await injectionMaterialAllocationStatements(d1,injectionMaterialRequestId,actualMaterialKg,id,user):null;
    const actualMaterialName = injectionMaterial?.itemName || text("materialName");
    const actualMaterialLot = materialAllocation ? (materialAllocation.allocations.length===1 ? materialAllocation.pool.find((row:{id:string})=>row.id===materialAllocation.allocations[0].requestId)?.materialLot||'' : '') : injectionMaterial?.lotNumber || text("materialLot");
    const injectionDetails = formType === 'injection' ? {...injectionOperation,
      materialRequestId:injectionMaterialRequestId,outputItemName:injectionOutputName,outputLotNumber} : null;
    const statements: D1PreparedStatement[] = [d1.prepare(`INSERT INTO workflow_records (
      id, form_type, plan_id, plan_code, work_order_code, cleanroom_request_id, injection_material_request_id, product_name, bom_revision_id, bom_revision_no, work_date, shift,
      module_name, machine_code, mold_code, material_name, color_name, material_lot, qc_stage,
      planned_count, total_count, accepted_count, repaired_count, scrap_count, rejected_count,
      cycle_seconds, material_kg, start_time, end_time, result, inspection_details,
      operator_personnel_id, operator_name_snapshot, notes, created_by_user_id, created_by_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id, formType, text("planId"), text("planCode"), actualWorkOrderCode, cleanroomRequestId, injectionMaterialRequestId, injectionProgramPartName || text("productName") || "تروکار 10D", bomRevisionId, bomRevisionNo,
      text("workDate"), shiftCode, text("moduleName"), text("machineCode"), text("moldCode"),
      actualMaterialName, injectionDetails?.injection.colorName ?? text("colorName"), actualMaterialLot, text("qcStage"), integer("plannedCount"), totalCount,
      acceptedCount, repairedCount, scrapCount, rejectedCount, number("cycleSeconds"), actualMaterialKg,
      injectionTimes?.startTime ?? text("startTime"), injectionTimes?.endTime ?? text("endTime"), formType === "production" ? "pending_qc" : text("result"), formType === "production" ? "[]" : text("inspectionDetails") || "[]",
      "", "", text("notes"), user.id, user.displayName,
    )];
    if (formType === "production") {
      if(sourceModuleId)statements.push(d1.prepare("SELECT CASE WHEN COALESCE((SELECT details_json FROM record_operation_details WHERE record_id=?),'')=? THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END").bind(sourceModuleId,sourceDetails?.details_json||''));
      if(readyFlow.active)statements.push(...await allocateAssemblyReady(d1,{workflowId:id,moduleId:sourceModuleId,productName:text('productName'),workOrder:actualWorkOrderCode,quantity:totalCount,workDate:text('workDate'),userId:user.id,userName:user.displayName}));
      else if (staplerOutput) statements.push(allocateStaplerOutput(d1, id, sourceModuleId, totalCount));
      statements.push(d1.prepare("INSERT INTO record_operation_details (record_id,record_type,details_json) VALUES (?,'production',?)").bind(id,JSON.stringify(productionDetails)));
      for (const line of assemblyRequestLines) {
        const consumptionQty = Math.round((totalCount * (Number(line.requestedQty) > 0 ? Number(line.requestedQty) / productionOrderTarget : Number(line.perProductQty))) * 1000) / 1000;
        if (consumptionQty <= 0) continue;
        const assemblyItemId = `CRASM-${line.id}`;
        const assemblyStock = await d1.prepare(`SELECT i.id FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
          WHERE i.id = ? AND w.code = 'WH-ASSEMBLY' AND w.is_active = 1`).bind(assemblyItemId).first();
        if (!assemblyStock && line.requestedQty === 0) return Response.json({error:"این تحویل هنوز موجودی رسمی مونتاژ ندارد؛ مانده تحویل قدیمی باید تطبیق داده شود."}, {status:400});
        if (assemblyStock) statements.push(
          d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM inventory_items WHERE id = ? AND current_qty >= ?)
            THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`).bind(assemblyItemId, consumptionQty),
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?").bind(consumptionQty, text("workDate"), assemblyItemId),
          d1.prepare(`INSERT INTO inventory_movements (id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name)
            SELECT ?, 'production_consume', warehouse_id, id, item_name, unit, ?, lot_number, ?, ?, 'مصرف مونتاژ از تحویل کلین‌روم', ?, ? FROM inventory_items WHERE id = ?`)
            .bind(`MOV-${crypto.randomUUID()}`, -consumptionQty, text("workDate"), id, user.id, user.displayName, assemblyItemId)
        );
        statements.push(d1.prepare(`INSERT INTO assembly_consumptions (id, workflow_record_id, production_order_id,
          cleanroom_request_id, request_line_id, item_name, unit, quantity, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`ASC-${crypto.randomUUID()}`, id, productionOrderId, cleanroomRequestId, line.id, line.itemName, line.unit, consumptionQty, user.id, user.displayName));
      }
    }
    if (formType === "injection" && injectionMaterial) {
      // The existing discriminator accepts workflow production records; the
      // JSON.injection namespace carries the injection-specific evidence.
      statements.push(d1.prepare("INSERT INTO record_operation_details(record_id,record_type,details_json) VALUES(?,'production',?)").bind(id,JSON.stringify(injectionDetails)));
      statements.unshift(...await injectionExecutionGuardStatements(d1,injectionMaterialRequestId,injectionOutputName,injectionProgramId),...injectionOutputGuards,...(injectionProgramGuard?[injectionProgramGuard]:[]));
      statements.push(...materialAllocation!.statements);
    }
    if ((formType === "injection" || formType === "production") && outputWarehouse) {
      const outputItemName = formType==="production"?text("productName"):injectionOutputName;
      const outputQuantity = formType === "injection" ? acceptedCount : acceptedCount + repairedCount;
      if (outputQuantity > 0) {
        if(formType==='production' && user.id==='usr-azizi' && !(staplerOutput&&!sourceHandoff)) statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='PACKING' AND is_active=1) AND (SELECT COUNT(*) FROM warehouses WHERE code='PACKING' AND is_active=1)=1 THEN 1 ELSE json('PRODUCTION_REVISION_CONFLICT') END").bind(outputWarehouse.id));
        statements.push(d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id, target_warehouse_id, item_name, unit, quantity, lot_number, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, 'عدد', ?, ?, ?, ?)`).bind(
          `QRL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, `QC-${String(Date.now()).slice(-8)}-${crypto.randomUUID().slice(0, 3).toUpperCase()}`,
          staplerOutput&&!sourceHandoff ? "packaging_stapler" : formType, id, outputWarehouse.id, outputItemName, outputQuantity, outputLotNumber, user.id, user.displayName,
        ));
      }
    }
    if (formType === "injection" && scrapCount > 0) {
      const scrapCode = "WH-MILL";
      const scrapWarehouse = await d1.prepare("SELECT id FROM warehouses WHERE code = ? AND is_active = 1").bind(scrapCode).first<{ id: string }>();
      if (scrapWarehouse) statements.push(d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id, target_warehouse_id, item_name, unit, quantity, lot_number, created_by_user_id, created_by_name)
        VALUES (?, ?, ?, ?, ?, ?, 'عدد', ?, ?, ?, ?)`).bind(
        `QRL-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, `QC-${String(Date.now()).slice(-8)}-${crypto.randomUUID().slice(0, 3).toUpperCase()}`,
        formType === "injection" ? "injection_scrap" : "production_scrap", id, scrapWarehouse.id,
        `${formType==='injection'?injectionOutputName:text("outputItemName") || text("productName")} - ضایعات`, scrapCount, outputLotNumber, user.id, user.displayName,
      ));
    }
    if (formType === "production") {
      statements.push(d1.prepare(`UPDATE production_orders SET status = 'closed'
        WHERE id = ? AND target_count <= (
          SELECT COALESCE(SUM(accepted_count + repaired_count), 0) FROM workflow_records
          WHERE form_type = 'production' AND work_order_code = ?
        )`).bind(productionOrderId, actualWorkOrderCode));
      statements.push(...await releaseOrderStatements(d1,productionOrderId,user,'آزادسازی مانده رزرو پس از رسیدن به هدف تولید',true,[],id));
    }
    if(formType==='injection'){
      statements.push(...await injectionOutputCreateStatements(d1,user,{workflowId:id,requestId:injectionMaterialRequestId,programId:injectionProgramId,moldCode:text('moldCode'),itemName:injectionOutputName,catalogId:injectionOutputCatalogId,lot:outputLotNumber,quantity:acceptedCount,date:text('workDate')}));
      if(injectionProgramId)statements.push(d1.prepare('INSERT INTO injection_workflow_program_links(workflow_record_id,program_row_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)').bind(id,injectionProgramId,user.id,user.displayName));
    }
    if (formType==='production' && productionOrderId) {
      statements.unshift(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM production_orders WHERE id=? AND status='released' AND bom_revision_id=? AND bom_revision_no=?) THEN 1 ELSE json('PRODUCTION_ORDER_CHANGED') END")
        .bind(productionOrderId,bomRevisionId,bomRevisionNo));
    }
    await operation.commit(statements, { id });
    const created = await readCreatedWorkflow(d1, id);
    return Response.json({ record: created }, { status: 201 });
    }, async result => Response.json({record:await readCreatedWorkflow(d1,result.id),replayed:true},{status:201}));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof Error&&error.message.startsWith('INJECTION_INPUT:'))return Response.json({error:error.message.slice('INJECTION_INPUT:'.length)},{status:400});
    if(error instanceof Error&&error.message==='INJECTION_MATERIAL_INSUFFICIENT')return Response.json({error:'مانده ماده تحویل‌شده کافی نیست.'},{status:400});
    if(error instanceof Error&&error.message==='INJECTION_MATERIAL_DELIVERY_DATE')return Response.json({error:'تاریخ یکی از تحویل‌های این ماده مشخص نیست؛ ابتدا سند تحویل تطبیق داده شود.'},{status:409});
    if(error instanceof Error&&/^INJECTION_MATERIAL_(ALLOCATION|BALANCE|NOT_FOUND|QUANTITY)/.test(error.message))return Response.json({error:'اطلاعات تحویل یا تخصیص ماده نیاز به تطبیق دارد.'},{status:409});
    if(error instanceof ProductionRevisionError||error instanceof InjectionSupplyError||error instanceof InjectionOutputError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&error.message.includes('INJECTION_MATERIAL_CONFLICT'))return Response.json({error:'ماندهٔ مواد هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
    if(error instanceof Error&&/PRODUCTION_REVISION_CONFLICT|malformed JSON/.test(error.message))return Response.json({error:'سابقه، بچ یا موجودی هم‌زمان تغییر کرده است؛ فهرست را تازه کنید. ویرایش ذخیره نشد.'},{status:409});
    const operationError = operationErrorResponse(error); if (operationError) return operationError;
    if(error instanceof Error&&'status' in error&&typeof error.status==='number')return Response.json({error:error.message},{status:error.status});
    if (error instanceof Error && /STAPLER_OUTPUT_CONFLICT|STAPLER_OUTPUT_IMMUTABLE/.test(error.message)) return Response.json({error:"مانده خروجی ماژول هم‌زمان تغییر کرده است؛ منبع را تازه‌سازی کنید. خروج یا مصرف دوباره ثبت نشد."},{status:409});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز ثبت این فرم را ندارید." }, { status: 403 });
    return Response.json({ error: error instanceof Error ? error.message : "خطا در ثبت فرم متصل" }, { status: 500 });
  }
}
