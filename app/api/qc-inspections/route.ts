import { activeModuleRecordSql } from '../../lib/module-cancellation-state.mjs';
import {inputNumber} from '../../lib/locale-format.mjs';
import {ncrReinspectionDisposition} from '../../lib/ncr-reinspection.mjs';
import { validateQcVisits } from "../../lib/qc-visits.mjs";
import { qcPartStageReviewSql, qcPartStageVersionsSql, validateQcResults } from "../../lib/qc-workspace.mjs";
import { validateQcStops } from "../../lib/qc-stops.mjs";
import { qcLookups, resolveEntityInspection,incomingTemplateSourceIsExempt } from "../../lib/qc-workspace-data.mjs";
import { getRuntimeD1 } from "../../../db/runtime-schema";
import { handleQcDefinition, QcDefinitionError } from "../../../db/qc-definitions";
import { AuthUser, hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { isQcInspector, isQaOwner } from "../../lib/qa-role.mjs";
import {readIncomingPolicies} from '../../lib/qc-incoming-policy.mjs';
import {ensureQcReceiptSchema,readQcGracePolicy,effectiveQcStatusSql,pendingQcSql,hasQcStatusColumn} from '../../lib/qc-receipt-policy.mjs';
import {inboundInvoiceText} from '../../lib/inbound-invoice.mjs';
import {beginOperation} from '../../lib/operation-guard.mjs';
import {operationErrorResponse} from '../../lib/operation-state.mjs';
import {installQcCatalogChecklistsAction,qcCatalogChecklistInstallRecorded} from '../../lib/qc-catalog-checklists.mjs';

const OFFICIAL_CONTROLLED_CURRENT = "Official Controlled Current";

function canInspect(user: AuthUser) { return isQcInspector(user); }
function canManage(user: AuthUser) { return isProductionManager(user) || /سرپرست.*QC/.test(user.roleTitle); }
function text(payload: Record<string, unknown>, key: string) { return String(payload[key] ?? "").trim(); }

const historyStages = new Set(["incoming", "imported", "injection", "in_process", "final"]);
async function loadHistoryPage(d1: D1Database, stage: string, cursorAt: string, cursorId: string) {
  const imported = stage === "imported";
  const sourceFilter = stage === "incoming" || imported
    ? `AND ${imported ? "t.source_type = 'imported'" : "COALESCE(t.source_type, '') <> 'imported'"}` : "";
  const cursorFilter = cursorAt ? "AND (q.inspected_at < ? OR (q.inspected_at = ? AND q.id < ?))" : "";
  const rows = await d1.prepare(`SELECT q.id, q.inspection_no as inspectionNo, q.template_id as templateId,
    q.template_name as templateName, q.stage, q.product_name as productName,
    q.module_name as moduleName, q.lot_number as lotNumber, q.batch_counter as batchCounter,
    q.invoice_no as invoiceNo, q.supplier_name as supplierName, q.stop_events_json as stopEventsJson, q.trace_reference as traceReference,
    q.received_qty as receivedQty, q.sample_size as sampleSize, q.accepted_qty as acceptedQty,
    q.rejected_qty as rejectedQty, q.repair_qty as repairQty, q.repair_corrected_qty as repairCorrectedQty,
    q.scrap_details as scrapDetails, q.inspected_at as inspectedAt
    FROM qc_inspections q LEFT JOIN qc_templates t ON t.id = q.template_id
    WHERE q.stage = ? ${sourceFilter} ${cursorFilter}
    ORDER BY q.inspected_at DESC, q.id DESC LIMIT 51`)
    .bind(...(cursorAt ? [imported ? "incoming" : stage, cursorAt, cursorAt, cursorId] : [imported ? "incoming" : stage]))
    .all<Record<string, unknown>>();
  const hasMore = rows.results.length > 50;
  const page = rows.results.slice(0, 50);
  if (!page.length) return { inspections: [], nextCursor: null };
  const ids = page.map(row => String(row.id));
  const marks = ids.map(() => "?").join(",");
  const [results, visits] = await Promise.all([
    d1.prepare(`SELECT inspection_id as inspectionId, template_item_id as templateItemId, criterion,
      result_value as resultValue, status, visit_no as visitNo
      FROM qc_inspection_results WHERE inspection_id IN (${marks})`).bind(...ids).all<Record<string, unknown>>(),
    d1.prepare(`SELECT inspection_id as inspectionId, inspection_date as inspectionDate,
      inspection_time as inspectionTime, sample_size as sampleSize
      FROM qc_inspection_visits WHERE inspection_id IN (${marks}) ORDER BY inspection_id, row_no`).bind(...ids).all<Record<string, unknown>>(),
  ]);
  const groupedResults = new Map<string, Record<string, unknown>[]>();
  for (const row of results.results) groupedResults.set(String(row.inspectionId), [...(groupedResults.get(String(row.inspectionId)) || []), row]);
  const groupedVisits = new Map<string, Record<string, unknown>[]>();
  for (const row of visits.results) groupedVisits.set(String(row.inspectionId), [...(groupedVisits.get(String(row.inspectionId)) || []), row]);
  const last = page.at(-1)!;
  return {
    inspections: page.map(row => ({ ...row, results: groupedResults.get(String(row.id)) || [], visits: groupedVisits.get(String(row.id)) || [] })),
    nextCursor: hasMore ? { inspectedAt: String(last.inspectedAt), id: String(last.id) } : null,
  };
}

// Rework references the case, not the original workflow. Use the same exact
// product and module in the inspection picker and again when saving.
const releaseProductJoins = `LEFT JOIN quality_nonconformities n ON n.id=q.source_record_id AND n.followup_release_id=q.id
      LEFT JOIN quality_releases parent ON parent.id=n.source_release_id AND q.source_type=parent.source_type
        AND q.unit=parent.unit AND q.item_name=parent.item_name AND q.lot_number=parent.lot_number
      LEFT JOIN workflow_records w ON w.id=COALESCE(parent.source_record_id,q.source_record_id)
      LEFT JOIN module_records m ON m.id=COALESCE(parent.source_record_id,q.source_record_id)
      LEFT JOIN products p ON p.name=COALESCE(m.product_name,w.product_name) AND p.is_active=1`;

async function loadData(d1: D1Database) {
  const hasQcStatus=await hasQcStatusColumn(d1);
  const [templates, items, releases, inspections, results, personnel, visits] = await Promise.all([
    d1.prepare(`SELECT id, name, stage, product_pattern as productPattern, module_pattern as modulePattern, source_type as sourceType,
      governance_status as governanceStatus, erp_ready as ready, product_id as productId, product_family as productFamily,
      catalog_item_id as catalogItemId, layout_json as layoutJson,
      is_active as isActive, created_by_name as createdByName, created_at as createdAt
      , (governance_status = 'Official Controlled Current' OR
        EXISTS(SELECT 1 FROM qc_inspections q WHERE q.template_id = qc_templates.id) OR
        EXISTS(SELECT 1 FROM production_in_process_inspections p WHERE p.criteria_template_id = qc_templates.id)) as isLocked,
      (SELECT source_template_id FROM qc_template_versions v WHERE v.template_id = qc_templates.id) as sourceTemplateId,
      (SELECT source_reference FROM qc_template_versions v WHERE v.template_id = qc_templates.id) as sourceReference,
      CASE WHEN json_extract(layout_json,'$.partStageChange')=1 THEN ${qcPartStageReviewSql('qc_templates')} END as partStageReview
      FROM qc_templates ORDER BY stage, name`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, template_id as templateId, sort_order as sortOrder, category, criterion,
      specification, result_type as resultType, options_json as optionsJson, min_value as minValue,
      max_value as maxValue, unit, method_tool as methodTool, check_frequency as checkFrequency, is_required as isRequired FROM qc_template_items
      ORDER BY template_id, sort_order`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT q.id, q.release_no as releaseNo, q.source_type as sourceType, q.item_name as itemName,
      COALESCE(m.module_name, w.module_name, '') as moduleName, COALESCE(p.id, '') as productId, COALESCE(p.family, '') as productFamily,
      q.unit, q.quantity, q.lot_number as lotNumber, q.status, ${effectiveQcStatusSql('q',hasQcStatus)} as qcStatus, q.created_by_name as createdByName,
      q.created_at as createdAt FROM quality_releases q
      ${releaseProductJoins}
      WHERE ${pendingQcSql('q',hasQcStatus)} ORDER BY q.created_at`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, inspection_no as inspectionNo, template_id as templateId, template_name as templateName,
      stage, source_release_id as sourceReleaseId, product_name as productName, lot_number as lotNumber, invoice_no as invoiceNo,
      inventory_item_id as inventoryItemId, source_mold as sourceMold, repair_qty as repairQty,
      repair_corrected_qty as repairCorrectedQty, scrap_details as scrapDetails,
      supplier_name as supplierName, module_name as moduleName, part_name as partName, trace_reference as traceReference, source_machine as sourceMachine,
      source_material as sourceMaterial, source_operator_personnel_id as sourceOperatorPersonnelId,
      source_operator as sourceOperator, stop_form_no as stopFormNo, stop_events_json as stopEventsJson, production_date as productionDate,
      batch_counter as batchCounter, inspection_time as inspectionTime, received_qty as receivedQty, sample_size as sampleSize,
      accepted_qty as acceptedQty, rejected_qty as rejectedQty, result, finalized_release as finalizedRelease, notes,
      inspected_by_name as inspectedByName, inspected_at as inspectedAt
      FROM qc_inspections ORDER BY inspected_at DESC, id DESC LIMIT 300`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, inspection_id as inspectionId, template_item_id as templateItemId, criterion,
      specification, result_value as resultValue, status, notes, visit_no as visitNo FROM qc_inspection_results
      WHERE inspection_id IN (SELECT id FROM qc_inspections ORDER BY inspected_at DESC, id DESC LIMIT 300)`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT id, personnel_no as personnelNo, full_name as fullName, department, job_title as jobTitle
      FROM personnel WHERE is_active = 1 ORDER BY full_name, personnel_no`).all<Record<string, unknown>>(),
    d1.prepare(`SELECT inspection_id as inspectionId, inspection_date as inspectionDate, inspection_time as inspectionTime, sample_size as sampleSize FROM qc_inspection_visits
      WHERE inspection_id IN (SELECT id FROM qc_inspections ORDER BY inspected_at DESC, id DESC LIMIT 300)
      ORDER BY inspection_id, row_no`).all<Record<string, unknown>>(),
  ]);
  const groupedItems = new Map<string, Record<string, unknown>[]>();
  for (const item of items.results) groupedItems.set(String(item.templateId), [...(groupedItems.get(String(item.templateId)) || []), item]);
  const groupedResults = new Map<string, Record<string, unknown>[]>();
  for (const result of results.results) groupedResults.set(String(result.inspectionId), [...(groupedResults.get(String(result.inspectionId)) || []), result]);
  const groupedVisits = new Map<string, Record<string, unknown>[]>();
  for (const visit of visits.results) groupedVisits.set(String(visit.inspectionId), [...(groupedVisits.get(String(visit.inspectionId)) || []), visit]);
  let referenceItems: string[] = [];
  try {
    const references = await d1.prepare(`SELECT name FROM products WHERE is_active = 1
      UNION SELECT item_name as name FROM inventory_items
      UNION SELECT item_name as name FROM bom_lines ORDER BY name`).all<{ name: string }>();
    referenceItems = references.results.map((row: { name: string }) => row.name).filter(Boolean);
  } catch { referenceItems = []; }
  return {
    qcGracePolicy:await readQcGracePolicy(d1),
    moduleSources: (await d1.prepare(`SELECT m.id, m.product_name as productName, p.id as productId,
      m.module_name as moduleName, m.work_date as workDate, m.operator_name as operatorName,
      m.total_count as totalCount, m.healthy_count as healthyCount, m.repaired_count as repairedCount, m.repair_pending_count as repairPendingCount FROM module_records m JOIN products p ON p.name = m.product_name
      WHERE p.is_active = 1 AND m.record_mode='operational' AND ${activeModuleRecordSql("m.id")} ORDER BY m.created_at DESC LIMIT 300`).all()).results,
    templates: templates.results.map((row: Record<string, unknown>) => ({ ...row, items: groupedItems.get(String(row.id)) || [] })),
    releases: releases.results,
    inspections: inspections.results.map((row: Record<string, unknown>) => ({ ...row, visits: groupedVisits.get(String(row.id)) || [], results: groupedResults.get(String(row.id)) || [] })),
    personnel: personnel.results,
    referenceItems,
    incomingItems: templates.results.filter((row: Record<string, unknown>) => row.stage === "incoming" && row.productPattern !== "*")
      .map((row: Record<string, unknown>) => String(row.productPattern)).sort((a: string, b: string) => a.localeCompare(b, "fa")),
  };
}

function releaseStage(sourceType: string) {
  return sourceType.startsWith("injection") ? "injection" : (sourceType.startsWith("packaging") || sourceType === "module_stapler_packaging") ? "final" : "in_process";
}

function templateMatches(template: Record<string, unknown>, stage: string, sourceType: string, productName: string, moduleName = "") {
  const pattern = String(template.productPattern || "*");
  const modulePattern = String(template.modulePattern || "*");
  return String(template.stage) === stage && (!template.sourceType || sourceType.startsWith(String(template.sourceType)))
    && (pattern === "*" || productName.includes(pattern)) && (modulePattern === "*" || moduleName.includes(modulePattern));
}

function isOperationalQcTemplate(template: Record<string, unknown>) {
  return template.governanceStatus === OFFICIAL_CONTROLLED_CURRENT && Number(template.ready) === 1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "qc-inspections", "view");
    const query = new URL(request.url).searchParams;
    if(query.get('report')==='1'){
      const {readReportPage}=await import('../../lib/report-page.mjs');
      const page=await readReportPage(getRuntimeD1(),`SELECT id,inspection_no AS inspectionNo,stage,product_name AS productName,module_name AS moduleName,
        lot_number AS lotNumber,production_date AS productionDate,sample_size AS sampleSize,accepted_qty AS acceptedQty,rejected_qty AS rejectedQty,
        result,inspected_at AS inspectedAt,inspected_at AS pageAt FROM qc_inspections`,'inspected_at',query,['inspectedAt']);
      return Response.json({inspections:page.rows,nextCursor:page.nextCursor});
    }
    if (query.get("history") === "1") {
      const stage = query.get("stage") || "";
      const cursorAt = query.get("cursorAt") || "";
      const cursorId = query.get("cursorId") || "";
      if (!historyStages.has(stage) || Boolean(cursorAt) !== Boolean(cursorId)
        || cursorAt.length > 50 || cursorId.length > 100)
        return Response.json({ error: "درخواست تاریخچه معتبر نیست." }, { status: 400 });
      return Response.json(await loadHistoryPage(getRuntimeD1(), stage, cursorAt, cursorId));
    }
    // Read access follows the same role permission used by navigation. Write gates remain separate.
    const d1 = getRuntimeD1();
    const data = await loadData(d1);
    const manage = canManage(user) && await hasRolePermission(user, "qc-inspections", "edit");
    const approve = manage && await hasRolePermission(user, "qc-inspections", "approve");
    return Response.json({ ...data, ...(query.get("workspace") === "1" ? {lookups:await qcLookups(d1)} : {}), permissions: {
      requestScope: user.id,
      canInspect: canInspect(user) && await hasRolePermission(user, "qc-inspections", "record"),
      canManage: manage,
      canApprove: approve,
      canInstallCatalogChecklists: approve && isQaOwner(user) && !(await qcCatalogChecklistInstallRecorded(d1)),
    } });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    console.error("QC_INSPECTIONS_GET_FAILED", error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    const status = error instanceof QcDefinitionError ? error.status : error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت فرم‌های کنترل کیفیت انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    const templateActions = ["import-source-template", "link-source-catalog", "create-template", "save-template-mapping", "update-template", "set-template-active", "delete-template", "add-template-item", "update-template-item", "delete-template-item", "clone-template", "approve-template", installQcCatalogChecklistsAction];
    const requiresApproval = action === "approve-template" || action === installQcCatalogChecklistsAction;
    await requireRolePermission(user, "qc-inspections", requiresApproval ? "approve" : templateActions.includes(action) ? "edit" : "record");
    const d1 = getRuntimeD1();
    await ensureQcReceiptSchema(d1);
    if (templateActions.includes(action)) {
      if (requiresApproval) await requireRolePermission(user, "qc-inspections", "edit");
      if (action === installQcCatalogChecklistsAction && !isQaOwner(user))
        return Response.json({error:"ثبت این مجموعه قالب فقط با حساب مالک سامانه مجاز است."},{status:403});
      if (!canManage(user)) return Response.json({ error: "تعریف قالب QC فقط برای سرپرست QC و مدیر تولید فعال است." }, { status: 403 });
      const result = await handleQcDefinition(d1, user, payload);
      return Response.json({ ...(await loadData(d1)), ...result }, { status: result.replayed ? 200 : 201 });
    }
    if (action !== "inspect-release" && action !== "inspect-incoming" && action !== "inspect-independent" && action !== "inspect-entity") return Response.json({ error: "عملیات QC شناخته نشد." }, { status: 400 });
    if (!canInspect(user)) return Response.json({ error: "ثبت نتیجه فقط برای کاربران QC فعال است." }, { status: 403 });
    const isPartInspection = action === "inspect-entity" && ["imported", "injection"].includes(text(payload, "stage"));
    const operation = isPartInspection && request.headers.has("Idempotency-Key")
      ? await beginOperation(d1, request, user.id, "qc:part-inspection", payload) : null;
    const save = () => saveInspection(d1, user, payload, action, operation);
    return await (operation ? operation.run(save, async () => Response.json({...(await loadData(d1)),replayed:true})) : save());
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const operationError=operationErrorResponse(error);if(operationError)return operationError;
    if(error instanceof Error&&error.message.includes('QC_SOURCE_CHANGED'))return Response.json({error:'تعداد، لات یا وضعیت بچ هم‌زمان اصلاح شده است؛ فرم بازرسی را تازه کنید.'},{status:409});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && /QC_REPORT_FINALIZED|UNIQUE constraint failed: qc_product_report_inspections/.test(error.message))
      return Response.json({error:"فرم محصول نهایی شده یا همین عملیات هم‌زمان ثبت شده است؛ فهرست را تازه‌سازی کنید."},{status:409});
    console.error("QC_INSPECTIONS_POST_FAILED", error instanceof Error ? `${error.name}: ${error.message}` : String(error));
    const status = error instanceof QcDefinitionError ? error.status : error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت کنترل کیفیت انجام نشد." }, { status });
  }
}

async function saveInspection(
  d1: D1Database, user: AuthUser, payload: Record<string, unknown>, action: string,
  operation: Awaited<ReturnType<typeof beginOperation>> | null,
) {
    const invoiceNo = inboundInvoiceText(payload.invoiceNo);
    const entityInspection = action === "inspect-entity";
    const requestedStage = entityInspection ? text(payload,"stage") : "";
    const reportId = text(payload, "reportId");
    const reportRequestId = text(payload, "requestId");
    let reportPayloadHash = "";
    if (reportId) {
      if (!entityInspection || text(payload, "stage") !== "in_process") return Response.json({error:"فرم محصول فقط برای کنترل حین تولید معتبر است."},{status:400});
      if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(reportRequestId)) return Response.json({error:"شناسه ذخیرهٔ مرحله معتبر نیست."},{status:400});
      reportPayloadHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(payload)))),byte=>byte.toString(16).padStart(2,"0")).join("");
      const replay = await d1.prepare("SELECT payload_hash as payloadHash,created_by_user_id as userId FROM qc_product_report_inspections WHERE request_id=?")
        .bind(reportRequestId).first<{payloadHash:string;userId:string}>();
      if (replay) {
        if (replay.payloadHash !== reportPayloadHash || replay.userId !== user.id) return Response.json({error:"این شناسه برای ثبت دیگری استفاده شده است."},{status:409});
        return Response.json({...(await loadData(d1)),replayed:true});
      }
    }
    if (entityInspection) {
      try { payload = await resolveEntityInspection(d1, payload, (await loadData(d1)).templates); action = String(payload.action); }
      catch (error) { return Response.json({error:error instanceof Error ? error.message : "انتخاب QC معتبر نیست."},{status:400}); }
    }
    const templateId = text(payload, "templateId");
    const template = await d1.prepare(`SELECT id, name, stage, product_pattern as productPattern, module_pattern as modulePattern, source_type as sourceType,
      governance_status as governanceStatus, erp_ready as ready, product_id as productId, product_family as productFamily,
      catalog_item_id as catalogItemId, layout_json as layoutJson
      FROM qc_templates WHERE id = ? AND is_active = 1`).bind(templateId).first<Record<string, unknown>>();
    if (!template) return Response.json({ error: "قالب فعال QC پیدا نشد." }, { status: 400 });
    if (!isOperationalQcTemplate(template)) {
      return Response.json({ error: "قالب Candidate/Legacy یا NOT_READY در ثبت عملیاتی QC قابل استفاده نیست؛ فقط Official Controlled Current + ERP READY مجاز است." }, { status: 400 });
    }
    const templateLayout = JSON.parse(String(template.layoutJson || '{}'));
    const catalogPartId = !templateLayout.sourceKey
      && (template.stage === 'injection' || (template.stage === 'incoming' && template.sourceType === 'imported'))
      ? String(template.catalogItemId || '') : '';
    const partVersionError = 'نسخهٔ جاری قالب این قطعه تغییر کرده است؛ فهرست را تازه‌سازی کنید.';
    if (catalogPartId) {
      const {results:versions} = await d1.prepare(qcPartStageVersionsSql()).bind(catalogPartId).all<{id:string}>();
      if (versions.length && (versions.length !== 1 || versions[0].id !== templateId))
        return Response.json({error:partVersionError},{status:409});
    }
    let sourceReleaseId = ""; let productName = text(payload, "productName"); let lotNumber = text(payload, "lotNumber");
    let receivedQty = inputNumber(payload.receivedQty || 0); let sourceType = "incoming"; let unit = text(payload, "unit") || "عدد"; let moduleName = text(payload, "moduleName"); let partName = text(payload, "partName");
    let authoritativeProduct: { id: string; name: string; family: string } | null = null;
    const sourceModuleRecordId = text(payload, "sourceModuleRecordId");
    let traceReference = text(payload, "traceReference");
    let productionDate = text(payload, "productionDate");
    if (sourceModuleRecordId) {
      if (action !== "inspect-independent" || text(payload, "stage") !== "in_process") return Response.json({ error: "ارتباط ماژول فقط برای کنترل مستقل حین تولید معتبر است." }, { status: 400 });
      const source = await d1.prepare(`SELECT product_name as productName, module_name as moduleName, work_date as workDate, total_count as totalCount FROM module_records WHERE id = ? AND record_mode='operational' AND ${activeModuleRecordSql("module_records.id")}`)
        .bind(sourceModuleRecordId).first<{ productName: string; moduleName: string; workDate: string; totalCount: number }>();
      if (!source || source.productName !== productName || source.moduleName !== moduleName) return Response.json({ error: "رکورد تولید انتخاب‌شده با محصول و ماژول QC تطابق ندارد." }, { status: 400 });
      traceReference = `module-record:${sourceModuleRecordId}`;
      productionDate = source.workDate;
      receivedQty = source.totalCount;
    }
    if (action === "inspect-release") {
      sourceReleaseId = text(payload, "sourceReleaseId");
      const release = await d1.prepare(`SELECT q.id, q.source_type as sourceType, q.item_name as itemName, q.unit, q.quantity,
        q.lot_number as lotNumber, q.status, ${effectiveQcStatusSql('q')} as qcStatus, COALESCE(m.module_name, w.module_name, '') as moduleName,
        COALESCE(p.id, '') as productId, COALESCE(p.name, '') as productMasterName, COALESCE(p.family, '') as productFamily
        FROM quality_releases q
        ${releaseProductJoins}
        WHERE q.id = ?`).bind(sourceReleaseId)
        .first<{ id: string; sourceType: string; itemName: string; unit: string; quantity: number; lotNumber: string; status: string; qcStatus:string; moduleName: string; productId: string; productMasterName: string; productFamily: string }>();
      if (!release || release.qcStatus !== "pending_qc" || !['pending_qc','received'].includes(release.status)) return Response.json({ error: "بچ در انتظار QC پیدا نشد یا قبلاً تعیین تکلیف شده است." }, { status: 400 });
      productName = release.itemName; lotNumber = release.lotNumber; receivedQty = Number(release.quantity); sourceType = release.sourceType === "module_stapler_packaging" ? "packaging" : release.sourceType; unit = release.unit; moduleName = release.moduleName; partName = release.itemName;
      if (release.productId) authoritativeProduct = { id: release.productId, name: release.productMasterName, family: release.productFamily };
      if (!templateMatches(template, releaseStage(sourceType), sourceType, productName, moduleName)) return Response.json({ error: "قالب انتخابی با نوع بچ، محصول یا ماژول تطابق ندارد." }, { status: 400 });
    } else if (action === "inspect-incoming") {
      if (String(template.stage) !== "incoming" || !productName) return Response.json({ error: "برای کنترل ورودی، شرح کالا و قالب ورودی الزامی است." }, { status: 400 });
      sourceType = entityInspection && String(template.sourceType) === "imported" ? "imported" : "incoming";
      if(sourceType==='incoming'&&!entityInspection&&await incomingTemplateSourceIsExempt(d1,template))
        return Response.json({error:'مرجع این کالا از QC ورودی معاف شده است.'},{status:400});
      if(sourceType==='incoming'&&String(template.catalogItemId||'')){
        const policies=await readIncomingPolicies(d1);
        if(policies.some((row:{catalogItemId:string;status:string})=>row.catalogItemId===template.catalogItemId&&row.status==='not_required'))
          return Response.json({error:'این کالا با تصمیم مسئول QC از کنترل ورودی معاف شده است.'},{status:400});
      }
      partName ||= productName;
      if (!entityInspection && !templateMatches(template, "incoming", "incoming", productName)) return Response.json({ error: "قالب انتخابی با کالای ورودی تطابق ندارد." }, { status: 400 });
    } else {
      const stage = text(payload, "stage");
      sourceType = stage === "injection" ? "injection" : stage === "final" ? "packaging" : "production";
      if (!productName || !["injection", "in_process", "final"].includes(stage)) return Response.json({ error: "برای کنترل مستقل، مرحله و محصول الزامی است." }, { status: 400 });
      const productId = text(payload, "productId");
      authoritativeProduct = productId
        ? await d1.prepare("SELECT id, name, family FROM products WHERE id = ? AND name = ? AND is_active = 1")
            .bind(productId, productName).first<{ id: string; name: string; family: string }>()
        : null;
      if (!entityInspection && !templateMatches(template, stage, sourceType, productName, moduleName)) return Response.json({ error: "قالب انتخابی با محصول، ماژول یا قطعه انتخاب‌شده تطابق ندارد." }, { status: 400 });
    }
    if (String(template.stage) === "in_process") {
      if (!authoritativeProduct) {
        return Response.json({ error: "هویت دقیق محصول فعال در Product Master برای معیار حین فرآیند پیدا نشد." }, { status: 400 });
      }
      if (String(template.productId) !== authoritativeProduct.id || String(template.productFamily) !== authoritativeProduct.family) {
        return Response.json({ error: "قالب رسمی با Product ID و خانواده دقیق محصول تطابق ندارد." }, { status: 400 });
      }
    }
    let reportRevision = 0;
    if (reportId) {
      const report=await d1.prepare("SELECT product_id as productId,product_name as productName,work_date as workDate,lot_number as lotNumber,required_operations_json as requiredOperations,status FROM qc_product_reports WHERE id=?")
        .bind(reportId).first<{productId:string;productName:string;workDate:string;lotNumber:string;requiredOperations:string;status:string}>();
      if (!report || report.status !== "draft" || report.productId !== authoritativeProduct?.id || report.productName !== productName
        || report.workDate !== productionDate || !Array.isArray(JSON.parse(report.requiredOperations))
        || !JSON.parse(report.requiredOperations).includes(moduleName))
        return Response.json({error:"فرم پیش‌نویس، محصول، تاریخ یا عملیات تطابق ندارد."},{status:409});
      if (report.lotNumber && lotNumber && report.lotNumber !== lotNumber)
        return Response.json({error:"Lot رکورد تولید با فرم محصول تطابق ندارد."},{status:409});
      lotNumber ||= report.lotNumber;
      const previous=await d1.prepare("SELECT COALESCE(MAX(revision),0) as revision FROM qc_product_report_inspections WHERE report_id=? AND operation_name=?")
        .bind(reportId,moduleName).first<{revision:number}>();
      reportRevision=Number(previous?.revision||0)+1;
    }
    const sourceOperatorPersonnelId = text(payload, "sourceOperatorPersonnelId");
    const sourceOperatorRequired = (entityInspection && String(template.sourceType) !== "imported")
      || (action === "inspect-independent" && String(template.stage) === "in_process");
    if (sourceOperatorRequired && !sourceOperatorPersonnelId) {
      return Response.json({ error: "برای بازرسی حین تولید / مونتاژ، انتخاب اپراتور فعال از Personnel Master الزامی است." }, { status: 400 });
    }
    const sourceOperator = sourceOperatorPersonnelId
      ? await d1.prepare("SELECT id, full_name as fullName FROM personnel WHERE id = ? AND is_active = 1")
          .bind(sourceOperatorPersonnelId).first<{ id: string; fullName: string }>()
      : null;
    if (sourceOperatorPersonnelId && !sourceOperator) {
      return Response.json({ error: "اپراتور انتخاب‌شده در Personnel Master فعال نیست." }, { status: 400 });
    }
    if (String(template.stage) === "in_process") {
      if (!authoritativeProduct) {
        return Response.json({ error: "هویت دقیق محصول فعال در Product Master برای معیار حین فرآیند پیدا نشد." }, { status: 400 });
      }
      if (String(template.productId) !== authoritativeProduct.id || String(template.productFamily) !== authoritativeProduct.family) {
        return Response.json({ error: "قالب رسمی با Product ID و خانواده دقیق محصول تطابق ندارد." }, { status: 400 });
      }
    }
    const itemRows = await d1.prepare(`SELECT id, criterion, specification, result_type as resultType,
      min_value as minValue, max_value as maxValue, is_required as isRequired FROM qc_template_items
      WHERE template_id = ? ORDER BY sort_order`).bind(templateId).all<{ id: string; criterion: string; specification: string; resultType: string; minValue: number | null; maxValue: number | null; isRequired: number }>();
    if (!itemRows.results.length) return Response.json({ error: "قالب بدون مشخصه کنترل قابل ثبت نیست." }, { status: 400 });
    const submitted = Array.isArray(payload.results) ? payload.results as Array<Record<string, unknown>> : [];
    const byId = new Map(submitted.map((row) => [String(row.templateItemId || ""), row]));
    let normalized: Array<{ item: typeof itemRows.results[number]; value: string; status: string; notes: string; visitNo?: number }> = [];
    if (entityInspection) {
      try { normalized = validateQcResults(itemRows.results, submitted, Array.isArray(payload.visits) ? payload.visits.length : 0); }
      catch(error) { return Response.json({error:error instanceof Error ? error.message : "نتایج بازرسی معتبر نیست."},{status:400}); }
    }
    for (const item of entityInspection ? [] : itemRows.results) {
      const row = byId.get(item.id); const value = String(row?.resultValue ?? "").trim(); let status = String(row?.status || "");
      if (item.resultType === "number" && value) {
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) return Response.json({ error: `مقدار «${item.criterion}» باید عددی باشد.` }, { status: 400 });
        status = (item.minValue == null || numeric >= item.minValue) && (item.maxValue == null || numeric <= item.maxValue) ? "pass" : "fail";
      }
      if (item.isRequired && (!row || !["pass", "fail"].includes(status))) return Response.json({ error: `نتیجه مشخصه «${item.criterion}» الزامی است.` }, { status: 400 });
      normalized.push({ item, value, status: status || "pass", notes: String(row?.notes || "").trim() });
    }
    const rejectedQty = inputNumber(payload.rejectedQty || 0);
    let visitData;
    try {
      visitData = validateQcVisits(payload.visits ?? [{ inspectionDate: text(payload, "inspectionDate") || productionDate, inspectionTime: text(payload, "inspectionTime"), sampleSize: inputNumber(payload.sampleSize) }], receivedQty, rejectedQty);
    } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "ردیف بازرسی معتبر نیست." }, { status: 400 }); }

    if(entityInspection && payload.sampleSize!==undefined && inputNumber(payload.sampleSize)!==visitData.sampleSize)return Response.json({error:"تعداد کل نمونه باید با جمع نمونه نوبت‌ها برابر باشد."},{status:400});
    const acceptedQty = visitData.sampleSize - rejectedQty;
    if (payload.acceptedQty !== undefined && inputNumber(payload.acceptedQty) !== acceptedQty) {
      return Response.json({ error: "تعداد نمونه سالم باید برابر تعداد نمونه بازرسی‌شده منهای نمونه مردود باشد؛ این مقدار از کل بچ محاسبه نمی‌شود." }, { status: 400 });
    }
    const overall = normalized.some((row) => row.status === "fail") || rejectedQty > 0 ? "fail" : "pass";
    const independentStage=requestedStage;
    let stopEvents: Array<{start:string;end:string;reason:string;duration:number}>=[];
    try { stopEvents=validateQcStops(independentStage==="injection"?payload.stopEvents??[]:[]); }
    catch(error){return Response.json({error:error instanceof Error?error.message:"توقف معتبر نیست."},{status:400});}
    if (independentStage!=="injection" && Array.isArray(payload.stopEvents) && payload.stopEvents.length) return Response.json({error:"توقف فقط برای فرم تزریق است."},{status:400});
    const supplierName=text(payload,"supplierName");
    if (independentStage==="imported") {
      if(!supplierName)return Response.json({error:"تأمین‌کنندهٔ وارداتی را از فهرست انبار انتخاب کنید."},{status:400});
      const sourceKey=text(payload,"sourceKey");
      const linked=sourceKey?await d1.prepare('SELECT catalog_item_id as catalogItemId FROM qc_source_catalog_links WHERE source_key=?').bind(sourceKey).first<{catalogItemId:string}>():null;
      const supplierCatalogId=linked?.catalogItemId||(!sourceKey?text(payload,"catalogItemId"):"");
      const supplier=templateLayout.catalogChecklist
        ? await d1.prepare(`WITH suppliers AS (
            SELECT i.catalog_item_id,TRIM(i.supplier) AS name FROM inventory_items i
            JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
            JOIN warehouses w ON w.id=i.warehouse_id AND w.is_active=1 WHERE TRIM(i.supplier)<>''
          ) SELECT 1 FROM suppliers WHERE name=? AND (
            catalog_item_id=? OR NOT EXISTS (SELECT 1 FROM suppliers WHERE catalog_item_id=?)
          ) LIMIT 1`).bind(supplierName,supplierCatalogId,supplierCatalogId).first()
        : await d1.prepare(`SELECT 1 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id AND c.is_active=1
          WHERE TRIM(i.supplier)=? AND (?='' OR i.catalog_item_id=?) LIMIT 1`)
          .bind(supplierName,supplierCatalogId,supplierCatalogId).first();
      if(!supplier)return Response.json({error:"تأمین‌کننده برای قطعهٔ انتخابی در انبار ثبت نشده است."},{status:400});
    }
    const finalizeRelease = payload.finalizeRelease === true || text(payload, "finalizeRelease") === "true";
    if (overall === "fail" && rejectedQty <= 0) return Response.json({ error: "برای نتیجه مردود، تعداد ردشده باید بیشتر از صفر باشد." }, { status: 400 });
    const inspectionId = `QIN-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    const inspectionNo = `QI-${String(Date.now()).slice(-9)}`;
    const notes = text(payload, "notes");
    const statements: D1PreparedStatement[] = [d1.prepare(`INSERT INTO qc_inspections (id, inspection_no,
      template_id, template_name, stage, source_release_id, product_name, lot_number, supplier_name, module_name, part_name, trace_reference,
      source_machine, source_material, source_operator_personnel_id, source_operator, stop_form_no, stop_events_json, production_date, batch_counter, inspection_time,
      received_qty, sample_size, accepted_qty, rejected_qty, result, finalized_release, notes, inspected_by_user_id, inspected_by_name, invoice_no)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(inspectionId, inspectionNo, templateId, String(template.name), String(template.stage), sourceReleaseId,
        productName, lotNumber, supplierName, moduleName, partName, traceReference, text(payload, "sourceMachine"), text(payload, "sourceMaterial"),
        sourceOperator?.id || "", sourceOperator?.fullName || "", text(payload, "stopFormNo"), JSON.stringify(stopEvents), productionDate, text(payload, "batchCounter"), visitData.visits[0].inspectionTime,
        receivedQty, visitData.sampleSize,
        acceptedQty, rejectedQty, overall, finalizeRelease ? 1 : 0, notes, user.id, user.displayName, invoiceNo)];
    if (catalogPartId) statements.unshift(d1.prepare(`WITH current AS (${qcPartStageVersionsSql()})
      SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM current WHERE id<>? OR is_active<>1)
      THEN 1 ELSE json_extract('[]', '$..QC_PART_VERSION_CHANGED') END`).bind(catalogPartId,templateId));
    if(traceReference.startsWith('module-record:'))statements.unshift(d1.prepare(`SELECT CASE WHEN
      EXISTS(SELECT 1 FROM module_records m WHERE m.id=? AND m.record_mode='operational' AND ${activeModuleRecordSql('m.id')})
      THEN 1 ELSE json('QC_SOURCE_CHANGED') END`).bind(traceReference.slice('module-record:'.length)));
    if (entityInspection) statements.push(d1.prepare(`UPDATE qc_inspections SET inventory_item_id=?,source_mold=?,repair_qty=?,repair_corrected_qty=?,scrap_details=? WHERE id=?`)
      .bind(text(payload,"inventoryItemId"),text(payload,"sourceMold"),inputNumber(payload.repairQty),inputNumber(payload.repairCorrectedQty),JSON.stringify(payload.scrapDetails || []),inspectionId));
    if (reportId) statements.push(d1.prepare(`INSERT INTO qc_product_report_inspections(report_id,operation_name,revision,inspection_id,request_id,payload_hash,created_by_user_id)
      VALUES(?,?,?,?,?,?,?)`).bind(reportId,moduleName,reportRevision,inspectionId,reportRequestId,reportPayloadHash,user.id));
    visitData.visits.forEach((visit, index) => statements.push(d1.prepare(`INSERT INTO qc_inspection_visits (inspection_id, row_no, inspection_date, inspection_time, sample_size) VALUES (?, ?, ?, ?, ?)`).bind(inspectionId, index, visit.inspectionDate, visit.inspectionTime, visit.sampleSize)));
    for (const row of normalized) statements.push(d1.prepare(`INSERT INTO qc_inspection_results (id, inspection_id,
      template_item_id, criterion, specification, result_value, status, notes, visit_no) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(`QIR-${crypto.randomUUID().slice(0, 10)}`, inspectionId, row.item.id, row.item.criterion, row.item.specification, row.value, row.status, row.notes, row.visitNo ?? null));
    if(sourceReleaseId)statements.unshift(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM quality_releases q WHERE q.id=? AND ${pendingQcSql('q')} AND q.quantity=? AND q.lot_number=? AND q.item_name=? AND q.unit=?) THEN 1 ELSE json_extract('[]','$..QC_SOURCE_CHANGED') END`).bind(sourceReleaseId,receivedQty,lotNumber,productName,unit));
    if (sourceReleaseId && (overall === "fail" || finalizeRelease)) statements.push(d1.prepare(`UPDATE quality_releases SET status = CASE WHEN status='received' THEN status ELSE ? END, qc_status=?, qc_by_user_id = ?,
      qc_by_name = ?, qc_comment = ?, qc_at = CURRENT_TIMESTAMP WHERE id = ? AND (status='pending_qc' OR (status='received' AND qc_status='pending_qc'))`)
      .bind(overall === "pass" ? "qc_approved" : "qc_rejected",overall === "pass" ? "qc_approved" : "qc_rejected", user.id, user.displayName,
        `${inspectionNo} · ${String(template.name)}${notes ? ` · ${notes}` : ""}`, sourceReleaseId));
    const existingNcr = sourceReleaseId ? await d1.prepare(`SELECT id, ncr_no as ncrNo, rejected_qty as rejectedQty FROM quality_nonconformities
      WHERE followup_release_id = ? LIMIT 1`).bind(sourceReleaseId).first<{ id: string; ncrNo: string; rejectedQty: number }>() : null;
    if (existingNcr && (overall === "fail" || finalizeRelease)) {
      statements.unshift(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM quality_nonconformities
        WHERE id=? AND followup_release_id=? AND rejected_qty=? AND rejected_qty>=?)
        THEN 1 ELSE json_extract('[]','$..QC_SOURCE_CHANGED') END`).bind(existingNcr.id,sourceReleaseId,existingNcr.rejectedQty,receivedQty));
      const disposition = ncrReinspectionDisposition({overall, existingRejectedQty: existingNcr.rejectedQty, receivedQty});
      statements.push(
        d1.prepare(`UPDATE quality_nonconformities SET status = ?, inspection_id = ?, rejected_qty = ?, followup_release_id = CASE WHEN ? THEN '' ELSE followup_release_id END, updated_at = CURRENT_TIMESTAMP,
          closed_by_name = ?, closed_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE '' END WHERE id = ?`)
          .bind(disposition.status, inspectionId, disposition.rejectedQty, disposition.clearFollowup ? 1 : 0, disposition.closed ? user.displayName : "", disposition.closed ? 1 : 0, existingNcr.id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'reinspection', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, existingNcr.id,
            `${inspectionNo} · کنترل مجدد ${disposition.closed ? "قبول و پرونده بسته شد" : overall === "pass" ? `قبول شد؛ ${disposition.rejectedQty} ${unit} باقی‌مانده برای تعیین تکلیف باز است` : "مردود و برای تعیین تکلیف برگشت"}`, user.id, user.displayName),
      );
    } else if (overall === "fail") {
      const ncrId = `NCR-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; const ncrNo = `NC-${String(Date.now()).slice(-9)}`;
      statements.push(
        d1.prepare(`INSERT INTO quality_nonconformities (id, ncr_no, inspection_id, source_release_id, product_name,
          lot_number, source_type, unit, rejected_qty, status, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_disposition', ?, ?)`).bind(ncrId, ncrNo, inspectionId,
            sourceReleaseId, productName, lotNumber, sourceType, unit, rejectedQty, user.id, user.displayName),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'created', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, ncrId,
            `${inspectionNo} · ${rejectedQty} ${unit} مردود · ${notes || "بدون توضیح تکمیلی"}`, user.id, user.displayName),
        d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
          SELECT 'NOT-' || lower(hex(randomblob(8))), 'ncr-created:' || ? || ':' || id, id, ?, ?, 'nonconformities'
          FROM factory_users WHERE is_active = 1 AND role_title LIKE '%سرپرست QC%'`).bind(ncrId,
            `عدم انطباق جدید ${ncrNo}`, `${productName} · Lot ${lotNumber || "—"} · ${rejectedQty} ${unit}`),
      );
    }
    try {
      if (operation) await operation.commit(statements, {id:inspectionId});
      else await d1.batch(statements);
    }
    catch (error) {
      if (catalogPartId && error instanceof Error && error.message.includes('QC_PART_VERSION_CHANGED'))
        return Response.json({error:partVersionError},{status:409});
      throw error;
    }
    return Response.json(await loadData(d1), { status: 201 });
}
