import {requireSideRivetCatalog,sideRivetCatalogFence,sideRivetCode} from '../../lib/stapler-side-rivet.mjs';
import {assemblyRawStockSql} from '../../lib/assembly-stock-stage.mjs';
/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
import {inputNumber} from '../../lib/locale-format.mjs';
import {forcepsDefectiveSources,forcepsDefectivePlan} from '../../lib/forceps-defective-stock.mjs';
import {assemblyModuleFamily,eligibleAssemblyModules} from '../../lib/assembly-module-eligibility.mjs';
import {readModuleDefinitions,AssemblyModuleError} from '../../lib/assembly-module-store.mjs';
import {planModuleExecution,readModuleReceipt,moduleReferenceOptions,reusableModuleSources} from '../../lib/assembly-module-execution.mjs';
import {assemblyTraceOptions,planAssemblyMarking} from '../../lib/assembly-module-trace.mjs';
import { getRuntimeD1, RUNTIME_SCHEMA_MISSING, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import {reportWireRows,reportInstantIso} from '../../lib/report-time.mjs';
import {canExposeModulePersonCodes} from '../../lib/module-labor-report-policy.mjs';
import {optionalConsumptionStatements,readConsumption as readLegacyConsumption,validateConsumptionPolicy} from '../../lib/production-optional-consumption.mjs';
import {readModuleListConsumptions} from '../../lib/module-list-consumption.mjs';
import {assemblyConversionStatements,assemblyRouteOptions,mergeAssemblyContext} from '../../lib/assembly-flow.mjs';
import {previewRates,rateCatalog,saveModuleRate,staleRateIdentity,workRate} from '../../lib/module-rate-store.mjs';
import {reportDate} from '../../lib/management-report-filters.mjs';
import {nextPerformanceState} from '../../lib/assembly-performance-review.mjs';
import {resolvePrintingStatisticPart} from '../../lib/printing-statistics.mjs';
import {readyProductCodes} from '../../lib/ready-product-identity.mjs';
import {assemblyStatisticsObservations,hasValvePressStatistics,isAssemblyStatisticsObservation} from '../../lib/assembly-statistics-observations.mjs';
import {readyPackagingStatisticsContext,READY_PACKAGING_STATISTICS_MODULE,LABEL_ATTACHMENT_MODULE,isLabelAttachmentModule,isReadyExtraActivity,isReadyPackagingStatisticsManager,managerReadyPackagingStatistics} from '../../lib/ready-packaging-statistics.mjs';
import {activityProductMatches,activityProducts,commonTrocarAssembly,isSharedTrocar,isSharedTrocarLabelAttachment,supportActivities,validateModuleOperation} from '../../lib/production-activity.mjs';
import {ensureProductionRevisions,revisionFields,reviewModulePerformance,editModuleRecord,ProductionRevisionError} from '../../lib/production-revisions.mjs';
import {actualDateError} from '../../lib/factory-integrity.mjs';
import { beginOperation, operationErrorResponse } from "../../lib/operation-guard.mjs";
import { activeModuleRecordSql, aziziModuleRegistrations, canMonitorModuleCancellations, isModuleCancellationActor, moduleCancellationAction, moduleCancellationScope } from '../../lib/module-cancellation-state.mjs';
import { cancelOwnModuleRegistration } from '../../lib/module-record-cancellation.mjs';
import {RECORD_MODE_STATISTICS,canRecordIndependentStatistics,isStatisticsRecord,requiresOperationalModuleEntry} from '../../lib/production-record-mode.mjs';
import { helperMinutes } from "../../lib/module-labor.mjs";
import { ModuleInventoryPlanError, ModuleInventoryShortageError } from "../../lib/module-inventory-error.mjs";
import { formatStockQuantity } from "../../lib/stock-quantity.mjs";
import { getD1 } from "../../../db";
import { env } from "cloudflare:workers";
import { hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { approvedModulePrintContext, buildModuleContext, displayModuleOperations, isRecordOnlyModule, isRetiredNewModuleOption, moduleReturnParts, moduleWasteParts, decodeModuleDetails, encodeModuleDetails, validateDetailRows } from "../../lib/module-context.mjs";
import { STAPLER_PRODUCT, STAPLER_STAGES, STAPLER_WIP_ITEMS, stageById, stageOutputCode, staplerStandardStageInputs } from "../../lib/stapler-pilot.mjs";
import {staplerIndicatorCatalog,staplerIndicatorEvidence,staplerIndicatorFence,staplerIndicatorInput,staplerIndicatorProduct} from '../../lib/stapler-indicator-policy.mjs';
import { modulesForProduct } from "../../data/factory-source-data";
import {finalHolderName} from '../../lib/operational-holder-custody.mjs';
import {fireQcSources,planLockQc} from '../../lib/stapler-lock-qc.mjs';
import type {ModuleLine,ModuleOption} from '../../lib/module-context.mjs';

async function readConsumption(d1:D1Database,id:string){
 const detail=await d1.prepare("SELECT details_json FROM record_operation_details WHERE record_id=? AND record_type='module'").bind(id).first<{details_json:string}>();
 let defect=null;try{defect=detail?.details_json?JSON.parse(detail.details_json).forcepsDefect:null;}catch{defect=null;}
 if(defect){const movement=await d1.prepare("SELECT id FROM inventory_movements WHERE id=? AND reference_no=? AND item_id=? AND warehouse_id=? AND quantity=? AND lot_number=?").bind(defect.movementId,id,defect.itemId,defect.warehouseId,-defect.count,defect.lot).first();return {status:movement?'applied':'skipped',sourceKind:'forceps_defective',message:movement?'فورسپس معیوب از انبار مونتاژ کسر شد':'رسید ضایعات نیاز به بررسی دارد',allocations:[],history:[]};}
 const direct=await readModuleReceipt(d1,id);if(!direct)return readLegacyConsumption(d1,id);
 return {receiptId:direct.id,revision:direct.revision_no,status:direct.receipt.status==='cancelled'?'reversed':direct.definition.kind==='qc'?'not_required':'applied',sourceKind:'assembly_direct',sourceId:direct.record_id,authorityVersion:direct.definition_revision_id,message:direct.definition.kind==='qc'?'آزمون بدون گردش موجودی':'مصرف مستقیم و خروجی نیمه‌ساخته ثبت شد',allocations:direct.receipt.allocations,outputs:direct.receipt.outputs,history:[],at:direct.created_at};
}

const createTableSql = `CREATE TABLE IF NOT EXISTS module_records (
  id TEXT PRIMARY KEY NOT NULL,
  work_date TEXT NOT NULL,
  operator_user_id TEXT NOT NULL DEFAULT '',
  operator_name TEXT NOT NULL,
  shift TEXT NOT NULL DEFAULT '1',
  module_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  activity_type TEXT NOT NULL DEFAULT 'production',
  activity_name TEXT NOT NULL DEFAULT '',
  work_order TEXT NOT NULL,
  total_count INTEGER NOT NULL,
  healthy_count INTEGER NOT NULL,
  repaired_count INTEGER NOT NULL DEFAULT 0,
  repair_pending_count INTEGER NOT NULL DEFAULT 0,
  washing_count INTEGER NOT NULL DEFAULT 0,
  returned_count INTEGER NOT NULL DEFAULT 0,
  scrap_count INTEGER NOT NULL DEFAULT 0,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  actual_minutes INTEGER NOT NULL,
  downtime_minutes INTEGER NOT NULL DEFAULT 0,
  downtime_reason TEXT NOT NULL DEFAULT '',
  scrap_details TEXT NOT NULL DEFAULT '[]',
  performance_min_per_hour REAL NOT NULL DEFAULT 0,
  performance_max_per_hour REAL NOT NULL DEFAULT 0,
  performance_state TEXT NOT NULL DEFAULT 'not_applicable',
  supervisor_review_name TEXT NOT NULL DEFAULT '',
  supervisor_review_at TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;

const createDateIndexSql = `CREATE INDEX IF NOT EXISTS idx_module_records_work_date
ON module_records(work_date, created_at DESC)`;

function effectiveWorkMinutes(startTime: string, endTime: string, downtimeMinutes: number) {
  const toMinutes = (value: string) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]); const minutes = Number(match[2]);
    return hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60 ? hours * 60 + minutes : null;
  };
  const start = toMinutes(startTime); const end = toMinutes(endTime);
  if (start === null || end === null || start === end) return 0;
  const elapsed = end > start ? end - start : end + 1440 - start;
  return Math.max(0, elapsed - Math.max(0, downtimeMinutes));
}

const normalizeFa = (value: string) => value.trim().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[\s\u200c]+/g, " ").toLowerCase();

type InventoryPreview = { inputs: Array<{ name: string; unit?: string; catalogCode?:string; sourceStage?:string; requiredQty: number; availableQty: number; shortage: number; reusable: boolean }>; output: string; outputQty: number; destination: string; issues: string[]; operationalRecipeRevisionId?: string };

async function staplerInventoryStatements(d1: D1Database, params: {
  recordId: string; moduleName: string; productName: string; totalCount: number; healthyCount: number;
  workDate: string; userId: string; userName: string; wasteRows: Array<{part: string; count: number}>; preview?: InventoryPreview; restored?: Map<string,number>; suppressOutput?: boolean; operationalHolderItemId?: string; workOrder?: string; operationalRecipe?: boolean; expectedOperationalRecipeRevisionId?: unknown;
  fallbackPackingRevision?: boolean; newOperationDetails?: Record<string,unknown>;
}) {
  const flow=params.fallbackPackingRevision?null:await assemblyConversionStatements(d1,params);
  if(flow!==null){
    if(!Array.isArray(flow))throw new Error('ASSEMBLY_STATEMENT_PLAN_REQUIRED');
    return flow;
  }
  if(params.moduleName===finalHolderName&&!params.restored)throw Object.assign(Error('نسخه مسیر و مرجع هولدر برگشتی محصول نهایی در این محیط فعال نیست.'),{status:422});
  if (normalizeFa(params.productName) !== normalizeFa(STAPLER_PRODUCT.name)) return [] as D1PreparedStatement[];
  const stage = STAPLER_STAGES.find((candidate) => normalizeFa(params.moduleName) === normalizeFa(candidate.name));
  if (!stage) throw new Error("ماژول انتخاب‌شده در Routing تأییدشدهٔ استپلر 60P تعریف نشده است.");
  if (params.preview) {
    params.preview.output = stage.output || "ثبت عملیات و نفرـساعت";
    params.preview.outputQty = stage.qualityOnly ? 0 : params.healthyCount;
    params.preview.destination = stage.qualityOnly ? "بدون خروجی انبار" : stage.id === "packaging" ? "آماده اعلام خروج؛ سپس QC نهایی" : "انبار مونتاژ";
    for (const input of stage.inputs.filter(row => row.kind === "reusable")) params.preview.inputs.push({ name: input.name, requiredQty: 0, availableQty: 0, shortage: 0, reusable: true });
  }
  if (stage.qualityOnly && !params.wasteRows.length) return [] as D1PreparedStatement[];

  const moduleOutputSchema=await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assembly_module_output_links'").first();
  const repairExclusion=moduleOutputSchema?"AND NOT EXISTS (SELECT 1 FROM assembly_module_output_links aml WHERE aml.item_id=i.id AND aml.disposition='repair')":"";
  const [catalogResult, stockResult, assembly, ] = await Promise.all([
    d1.prepare("SELECT id,code,name,base_unit,is_active FROM inventory_catalog WHERE is_active=1").all<{id:string;code:string;name:string;base_unit:string;is_active:number}>(),
    d1.prepare(`SELECT i.id, i.catalog_item_id as catalogItemId, i.item_name as itemName, i.unit,
      i.lot_number as lotNumber, i.current_qty as currentQty, i.warehouse_id as warehouseId, w.code as warehouseCode, (${assemblyRawStockSql}) as rawEligible,
      EXISTS(SELECT 1 FROM assembly_flow_stock_entities l JOIN assembly_flow_entities e ON e.entity_key=l.entity_key AND e.version_id=l.version_id
       WHERE l.item_id=i.id AND e.family='stapler' AND e.kind='module' AND e.name='پرچ بغل') as legacySide
      FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id
      WHERE w.code = 'WH-ASSEMBLY' AND w.is_active = 1 ${repairExclusion} ORDER BY i.created_at, i.id`)
      .all<{ id: string; catalogItemId: string; itemName: string; unit: string; lotNumber: string; currentQty: number; warehouseId: string; warehouseCode: string; legacySide:number; rawEligible:number }>(),
    d1.prepare("SELECT id FROM warehouses WHERE code = 'WH-ASSEMBLY' AND is_active = 1").first<{ id: string }>(),
    d1.prepare("SELECT id FROM warehouses WHERE code = 'WH-FP' AND is_active = 1").first<{ id: string }>(),
  ]);
  if (!assembly) throw new Error("انبار مونتاژ فعال پیدا نشد.");
  const priorDetails=params.restored?await d1.prepare('SELECT details_json FROM record_operation_details WHERE record_id=?').bind(params.recordId).first<{details_json:string}>():null;
  const priorPolicy=JSON.parse(priorDetails?.details_json||'{}');
  const priorIndicator=priorPolicy.staplerIndicatorApproval;
  const omitAuthenticity=stage.id==='packaging'&&(!params.restored||priorPolicy.staplerFallbackAuthenticityOmitted===true);
  if(omitAuthenticity&&params.newOperationDetails)params.newOperationDetails.staplerFallbackAuthenticityOmitted=true;
  const requiredInputs=omitAuthenticity?staplerStandardStageInputs(stage):stage.inputs;
  const indicatorProduct=stage.id==='packaging'&&(!params.restored||priorIndicator)?await staplerIndicatorProduct(d1,params.productName):null;
  if(priorIndicator&&!indicatorProduct)throw Object.assign(Error('مسیر ثبت قبلی اندیکاتور EO863 قابل تغییر نیست.'),{status:409});
  const indicator=indicatorProduct?staplerIndicatorCatalog(catalogResult.results,assembly.id,priorIndicator):null;
  for (const stock of stockResult.results) stock.currentQty=Number(stock.currentQty)+(params.restored?.get(stock.id)||0);
  const byCode = new Map(catalogResult.results.map((item) => [item.code, item]));
  
  const statements: D1PreparedStatement[] = [];
  if(indicator&&!params.preview)statements.push(staplerIndicatorFence(d1,indicatorProduct,assembly.id,indicator));
  const inputIssues: string[] = [], shortageIssues: string[] = [];
  if(stage.id==='side-rivet'&&params.healthyCount>0){
    try { requireSideRivetCatalog(catalogResult.results); }
    catch(error) {
      if(!(error instanceof Error))throw error;
      inputIssues.push(error.message);
    }
  }
  const traceLots: string[] = [];

  const inputs = [
    ...requiredInputs.filter(line => line.kind !== "reusable").map(line => ({ ...line, requiredQty: params.totalCount * line.quantity })),
    ...params.wasteRows.filter(row => row.count > 0).map(row => ({name: row.part, aliases: STAPLER_STAGES.flatMap(stage=>stage.inputs).find(input=>normalizeFa(input.name)===normalizeFa(row.part))?.aliases||[] as string[], kind: "raw", quantity: 0, requiredQty: row.count})),
  ];
  for (const input of inputs) {
    const wipCode = input.kind === "wip" ? STAPLER_WIP_ITEMS.find(([, name]) => normalizeFa(name) === normalizeFa(input.name))?.[0] : "";
    const acceptedNames = [input.name, ...(input.aliases || [])].map(normalizeFa);
    const isIndicator=Boolean(indicator&&input.name==='اندیکاتور');
    const isRawPin=input.kind==='raw'&&['پین پرچ کارتریج','پین پرچ بغل'].includes(input.name);
    const matches = isRawPin?catalogResult.results.filter(item=>item.code==='ES018'&&item.base_unit==='عدد'):isIndicator?[]:catalogResult.results.filter(item => acceptedNames.includes(normalizeFa(item.name)));
    if (!wipCode && matches.length > 1) {
      inputIssues.push(`نگاشت «${input.name}» چند گزینه دارد؛ نوع واقعی کالا/برچسب باید پیش از مصرف مشخص شود.`);
      continue;
    }
    let catalog:{id:string;code:string;name:string}|undefined=isIndicator?indicator:wipCode?byCode.get(wipCode):matches[0];
    if(wipCode===sideRivetCode){
      catalog=byCode.get(sideRivetCode)||{id:'',code:sideRivetCode,name:'پرچ بغل آماده'};
    }else if (!catalog && wipCode) {
      const approved=STAPLER_WIP_ITEMS.find(([code])=>code===wipCode)!;
      catalog={id:`CAT-${wipCode}`,code:wipCode,name:approved[1]};
      statements.push(d1.prepare("INSERT OR IGNORE INTO inventory_catalog(id,code,name,category,base_unit,description,created_by_user_id,created_by_name) VALUES(?,?,?,'میان‌ساخت استپلر 60P','عدد','مسیر مصوب ماژول',?,?)").bind(catalog.id,catalog.code,catalog.name,params.userId,params.userName));
    }
    if (!catalog) {
      inputIssues.push(`نگاشت کالای «${input.name}» در کاتالوگ مرکزی کامل نیست.`);
      continue;
    }
    let remaining = Math.round(input.requiredQty * 1000) / 1000;
    const matchingStock=stockResult.results.filter(stock=>wipCode===sideRivetCode
      ?stock.unit==='عدد'&&((catalog.id&&stock.catalogItemId===catalog.id)||stock.legacySide===1)
      :isRawPin?stock.unit==='عدد'&&stock.rawEligible===1&&stock.catalogItemId===catalog.id:isIndicator
      ?stock.catalogItemId===catalog.id&&stock.unit===staplerIndicatorInput.unit
      :stock.catalogItemId===catalog.id||(!stock.catalogItemId&&acceptedNames.includes(normalizeFa(stock.itemName))));
    const candidates = matchingStock.filter(stock=>stock.warehouseCode==='WH-ASSEMBLY');
    let unitsChecked = 0;
    const wrongUnit = candidates.find(stock => {
      const used = Math.min(remaining - unitsChecked, Number(stock.currentQty));
      if (used <= 0) return false;
      unitsChecked = Math.round((unitsChecked + used) * 1000) / 1000;
      return stock.unit !== "عدد";
    });
    if (wrongUnit) {
      inputIssues.push(`واحد ${wrongUnit.itemName} نیازمند تبدیل تأییدشده است؛ مصرف خودکار انجام نشد.`);
      continue;
    }
    const availableQty = candidates.reduce((sum, stock) => sum + Number(stock.currentQty), 0);
    const identity=wipCode?{sourceStage:input.name,catalogCode:wipCode}:catalog.code?{catalogCode:catalog.code}:{};
    const shortage = Math.max(0, Math.round((remaining - availableQty) * 1000) / 1000);
    params.preview?.inputs.push({ name: input.name, requiredQty: remaining, availableQty, shortage, reusable: false, ...identity });
    for (const stock of candidates) {
      if (remaining <= 0) break;
      const used = Math.min(remaining, Number(stock.currentQty));
      if (used <= 0) continue;
      remaining = Math.round((remaining - used) * 1000) / 1000;
      stock.currentQty -= used;
      if (params.preview) continue;
      traceLots.push(`${input.name}:${stock.lotNumber || "بدون Lot"}:${used}`);
      if(isRawPin||wipCode===sideRivetCode){
        const stageProof=isRawPin?assemblyRawStockSql:
          "((?<>'' AND i.catalog_item_id=?) OR EXISTS(SELECT 1 FROM assembly_flow_stock_entities l JOIN assembly_flow_entities e ON e.entity_key=l.entity_key AND e.version_id=l.version_id WHERE l.item_id=i.id AND e.family='stapler' AND e.kind='module' AND e.name='پرچ بغل'))";
        statements.push(d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i WHERE i.id=? AND i.warehouse_id=? AND i.catalog_item_id=? AND i.unit='عدد' AND i.lot_number=? AND ${stageProof}) THEN 1 ELSE json('ASSEMBLY_STOCK_CONFLICT') END`).bind(stock.id,assembly.id,stock.catalogItemId,stock.lotNumber,...(isRawPin?[]:[catalog.id,catalog.id])));
      }
      statements.push(
        isIndicator?d1.prepare(`UPDATE inventory_items SET current_qty=current_qty-?,last_movement_at=?
          WHERE id=? AND current_qty>=? AND warehouse_id=? AND catalog_item_id=? AND unit=? AND lot_number=?`)
          .bind(used,params.workDate,stock.id,used,assembly.id,catalog.id,staplerIndicatorInput.unit,stock.lotNumber):
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ? AND current_qty >= ?").bind(used, params.workDate, stock.id, used),
        d1.prepare("INSERT INTO module_inventory_guards (id, ok) VALUES (?, changes())").bind(`GUARD-${crypto.randomUUID()}`),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date, reference_no, notes, created_by_user_id, created_by_name)
          VALUES (?, 'production_consume', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`MOV-${crypto.randomUUID().slice(0, 10)}`, stock.warehouseId, stock.id, stock.itemName, stock.unit, -used, stock.lotNumber, params.workDate, params.recordId, `مصرف خودکار ثبت ماژول ${stage.name}${isIndicator?'؛ '+staplerIndicatorInput.source:''}`, params.userId, params.userName),
      );
      statements.push(d1.prepare(`INSERT INTO assembly_consumptions (id, workflow_record_id, production_order_id,
        cleanroom_request_id, request_line_id, item_name, unit, quantity, created_by_user_id, created_by_name)
        SELECT ?, ?, r.production_order_id, r.id, l.id, l.item_name, l.unit, ?, ?, ?
        FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id = l.request_id
        WHERE 'CRASM-' || l.id = ?`)
        .bind(`ASC-${crypto.randomUUID()}`, params.recordId, used, params.userId, params.userName, stock.id));
    }
    if (remaining > 0) {
      const message = `موجودی قابل مصرف «${input.name}»${isIndicator?' (کد EO863)':''} در انبار مونتاژ ${availableQty} عدد است؛ نیاز این ثبت ${input.requiredQty} عدد، کسری ${formatStockQuantity(remaining)} عدد. ابتدا تحویل به مونتاژ یا تولید مرحله قبل را ثبت کنید.`;
      shortageIssues.push(message);
    }
  }

  const issues = [...new Set([...inputIssues, ...shortageIssues])];
  if (params.preview) { params.preview.issues.push(...issues); return []; }
  if (inputIssues.length) throw new ModuleInventoryPlanError(issues);
  if (shortageIssues.length) throw new ModuleInventoryShortageError(issues);

  if(indicator&&!params.preview&&!params.restored)statements.push(staplerIndicatorEvidence(d1,params.recordId,assembly.id,indicator));
  if (stage.qualityOnly || params.suppressOutput) return statements;
  const outputLot = `STP-${params.workDate.replace(/\D/g, "")}-${params.recordId.slice(-6)}`;
  // Finished module output is allocated by the production declaration. Its
  // parts have already been consumed here; declaring output consumes no parts.
  if (stage.id === "packaging") return statements;

  const outputCode = stageOutputCode(stage.output);
  const approved = STAPLER_WIP_ITEMS.find(([code]) => code === outputCode);
  if (!approved) throw new Error("کد میان‌ساخت خروجی در Routing تأیید نشده است.");
  let outputCatalog:{id:string;code:string;name:string}|undefined = byCode.get(outputCode);
  if(outputCode===sideRivetCode){
    outputCatalog=requireSideRivetCatalog(catalogResult.results);
    if (!outputCatalog) throw Error('WIP-STP-SIDE-RIVET');
    statements.push(sideRivetCatalogFence(d1,outputCatalog.id));
  }else if (!outputCatalog) {
    outputCatalog = { id: `CAT-${outputCode}`, code: outputCode, name: approved[1] };
    statements.push(d1.prepare(`INSERT OR IGNORE INTO inventory_catalog (id, code, name, category, base_unit, description, created_by_user_id, created_by_name)
      VALUES (?, ?, ?, 'میان‌ساخت استپلر 60P', 'عدد', 'خروجی خودکار ثبت آمار ماژول', ?, ?)`)
      .bind(outputCatalog.id, outputCatalog.code, outputCatalog.name, params.userId, params.userName));
  }
  if (params.healthyCount > 0) {
    const itemId = `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    statements.push(
      d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, catalog_item_id, item_name, item_category, unit, lot_number, current_qty, min_qty, reorder_qty, last_movement_at)
        VALUES (?, ?, ?, ?, 'WIP استپلر 60P', 'عدد', ?, ?, 0, 0, ?)`)
        .bind(itemId, assembly.id, outputCatalog.id, outputCatalog.name, outputLot, params.healthyCount, params.workDate),
      d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date, reference_no, notes, created_by_user_id, created_by_name)
        VALUES (?, 'production_output', ?, ?, ?, 'عدد', ?, ?, ?, ?, ?, ?, ?)`)
        .bind(`MOV-${crypto.randomUUID().slice(0, 10)}`, assembly.id, itemId, outputCatalog.name, params.healthyCount, outputLot, params.workDate, params.recordId, `خروجی خودکار ثبت ماژول ${stage.name}؛ ${traceLots.join(" | ")}`, params.userId, params.userName),
    );
  }
  return statements;
}

async function readyModuleProduct(d1:D1Database,productName:string){
 return d1.prepare('SELECT code,is_active AS isActive FROM products WHERE name=? AND code IN(SELECT value FROM json_each(?)) LIMIT 1').bind(productName,JSON.stringify(readyProductCodes)).first<{code:string;isActive:number}>();
}
async function readyModuleStatisticsContext(d1:D1Database,productName:string){
 return readyPackagingStatisticsContext(await readyModuleProduct(d1,productName),RECORD_MODE_STATISTICS);
}
const productLabelObservation:ModuleOption={label:LABEL_ATTACHMENT_MODULE,title:LABEL_ATTACHMENT_MODULE,group:'packaging',parts:[],observationOnly:true};
async function managerReadyStatisticsPurpose(d1:D1Database,user:{id:string},payload:Record<string,unknown>){
 if(!isReadyPackagingStatisticsManager(user))return false;
 const action=String(payload.action||'create');let before:Record<string,unknown>|null=null;
 if(action==='update'){
  before=await d1.prepare('SELECT product_name,module_name,activity_type,record_mode FROM module_records WHERE id=?').bind(String(payload.id||'')).first<Record<string,unknown>>();
  if(!before||!isStatisticsRecord(before)||before.activity_type!=='production'||before.module_name!==READY_PACKAGING_STATISTICS_MODULE||!managerReadyPackagingStatistics(user,await readyModuleProduct(d1,String(before.product_name))))return false;
 }else if(action!=='create'||payload.recordMode!==RECORD_MODE_STATISTICS)return false;
 const mode=payload.recordMode??before?.record_mode,activity=payload.activityType??before?.activity_type??'production',moduleName=String(payload.moduleName??before?.module_name??'').trim(),productName=String(payload.productName??before?.product_name??'').trim();
 return mode===RECORD_MODE_STATISTICS&&activity==='production'&&moduleName===READY_PACKAGING_STATISTICS_MODULE&&managerReadyPackagingStatistics(user,await readyModuleProduct(d1,productName));
}
async function moduleFlowOptions(d1:D1Database,productName:string,recordMode='operational',options={}){
 if(recordMode===RECORD_MODE_STATISTICS&&commonTrocarAssembly(productName))return {active:false,routes:[]};
 if(recordMode===RECORD_MODE_STATISTICS){const ready=await readyModuleStatisticsContext(d1,productName);if(ready)return ready;}
 if(recordMode===RECORD_MODE_STATISTICS&&assemblyModuleFamily(productName)&&!(options as {includeRetired?:boolean}).includeRetired){
  const state=await readModuleDefinitions(d1),definitions=eligibleAssemblyModules(state.modules,productName);
  const routes=definitions.map(m=>({label:m.displayName||m.name,title:m.displayName||m.name,family:m.family,group:'main',parts:m.inputs.map(i=>i.name),definitionId:m.id,kind:m.kind,references:m.references,reusePredecessor:m.reusePredecessor}));
  const recordOnly=buildModuleContext(modulesForProduct(productName),[]).filter(m=>isRecordOnlyModule(productName,m.label)
   &&!routes.some(r=>r.label===m.label||(isLabelAttachmentModule(r.label)&&isLabelAttachmentModule(m.label))));
  return {active:true,strictModules:true,definitionRevisionId:state.revisionId,schemaReady:state.schemaReady,referenceOptions:await moduleReferenceOptions(d1,productName,definitions),reusableSources:await reusableModuleSources(d1),trace:assemblyModuleFamily(productName)==='stapler'?await assemblyTraceOptions(d1):undefined,routes:[...routes,...recordOnly,...assemblyStatisticsObservations(productName,definitions).filter(item=>!routes.some(route=>route.label===item.label))]};
 }
 if(recordMode===RECORD_MODE_STATISTICS&&!assemblyModuleFamily(productName)){
  const active=await d1.prepare('SELECT COUNT(*) AS count FROM products WHERE name=? AND is_active=1').bind(productName).first<{count:number}>();
  const found=active?.count===1;
  return {active:found,strictModules:true,routes:found?[productLabelObservation]:[]};
 }
 return assemblyRouteOptions(d1,productName,options);
}
async function approvedModuleContext(d1:D1Database,productName:string,flow:{active:boolean;routes:ModuleOption[]},lines:ModuleLine[],recordMode='operational'){
 if(commonTrocarAssembly(productName))return flow.routes;
 if(recordMode===RECORD_MODE_STATISTICS){const ready=await readyModuleStatisticsContext(d1,productName);if(ready)return ready.routes;}
 const modules=displayModuleOperations(productName,(flow as {strictModules?:boolean}).strictModules?flow.routes:mergeAssemblyContext(flow,buildModuleContext(modulesForProduct(productName),lines)));
 if(!modules.some((row:ModuleOption)=>row.label==='چاپ قطعات'))return modules;
 const [catalog,product]=await Promise.all([
  d1.prepare('SELECT code,name FROM inventory_catalog WHERE is_active=1 ORDER BY code').all<{code:string;name:string}>(),
  d1.prepare('SELECT code FROM products WHERE name=? AND is_active=1').bind(productName).all<{code:string}>(),
 ]);
 return approvedModulePrintContext(productName,modules,catalog.results,{recordMode,productCode:product.results.length===1?product.results[0].code:undefined});
}

const operationalModuleRequired=()=>Response.json({error:'ثبت جدید ماژول برای این حساب فقط با مسیر عملیاتی مجاز است.',code:'MODULE_OPERATIONAL_REQUIRED'},{status:403});
const validModuleRequestKey=/^[a-zA-Z0-9-]{16,80}$/;
async function moduleRequestHash(payload:Record<string,unknown>){
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload))))).map(byte=>byte.toString(16).padStart(2,"0")).join("");
}
async function replayHistoricalModuleStatistics(request:Request,userId:string,payload:Record<string,unknown>){
 if(payload.action!==undefined&&payload.action!=='create')return operationalModuleRequired();
 const requestKey=String(payload.requestKey??'').trim();
 if(!validModuleRequestKey.test(request.headers.get('Idempotency-Key')||requestKey))return operationalModuleRequired();
 const d1=getRuntimeD1();
 const replay=async({id}:{id:string})=>{
  const record=await d1.prepare('SELECT * FROM module_records WHERE id=? AND record_mode=?').bind(id,RECORD_MODE_STATISTICS).first();
  return record?Response.json({record:{...record,consumption:await readConsumption(d1,id)},replayed:true}):operationalModuleRequired();
 };
 const operation=await beginOperation(d1,request,userId,'module:create',payload);
 return operation.run(async()=>{
  if(!validModuleRequestKey.test(requestKey)||!await d1.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='module_request_keys'").first())return operationalModuleRequired();
  const prior=await d1.prepare('SELECT user_id AS userId,payload_hash AS payloadHash,record_id AS id FROM module_request_keys WHERE request_key=?').bind(requestKey).first<{userId:string;payloadHash:string;id:string}>();
  if(!prior)return operationalModuleRequired();
  if(prior.userId!==userId||prior.payloadHash!==await moduleRequestHash(payload))return Response.json({error:'شناسه تکراری با اطلاعات متفاوت؛ فرم را بازبینی کنید.'},{status:409});
  return replay(prior);
 },replay);
}
async function operationalModuleOptions(d1:D1Database,productName:string,withReferences=false,operationalRecipe=true){
 const products=(await d1.prepare('SELECT id,code,name,is_active AS isActive FROM products WHERE is_active=1').all<{id:string;code:string;name:string;isActive:number}>()).results;
 const exact=products.filter(product=>product.name===productName);
 const ready=exact.length===1?readyPackagingStatisticsContext(exact[0],RECORD_MODE_STATISTICS):null;
 if(ready)return {...ready,routes:ready.routes.map(route=>({...route,operationalInformationOnly:true,observationOnly:true}))};
 if(!activityProducts(products,{recordMode:'operational'}).some(product=>product.name===productName))return {active:false,routes:[]};
 if(!assemblyModuleFamily(productName))return {active:exact.length===1,routes:exact.length===1?[{...productLabelObservation,operationalInformationOnly:true}]:[]};
 const {recipeState,...flow}=await assemblyRouteOptions(d1,productName,{operationalRecipe});
 if(commonTrocarAssembly(productName)){
  const routes:ModuleOption[]=flow.routes.map((route:ModuleOption)=>({...route,operationalInformationOnly:false}));
  return {...flow,routes};
 }
 const options=await approvedModuleContext(d1,productName,flow,[]);
 const routes:ModuleOption[]=options.flatMap<ModuleOption>((route:ModuleOption)=>{
  const physical=flow.routes.some((item:ModuleOption)=>item.label===route.label)||(!flow.active&&normalizeFa(productName)===normalizeFa(STAPLER_PRODUCT.name)&&STAPLER_STAGES.some(stage=>!stage.qualityOnly&&stage.name===route.label));
  if(isSharedTrocar(productName)&&/بسته.?بندی/.test(route.label))return [];
  if(physical)return [{...route,operationalInformationOnly:false}];
  return isRecordOnlyModule(productName,route.label)?[{...route,operationalInformationOnly:true}]:[];
 });
 if(hasValvePressStatistics(productName)){
  const state=await readModuleDefinitions(d1);
  const observations=assemblyStatisticsObservations(productName,eligibleAssemblyModules(state.modules,productName),{includePackaging:false});
  routes.push(...observations.filter(observation=>!routes.some(route=>route.label===observation.label)).map(observation=>({...observation,operationalInformationOnly:true})));
 }
 if(exact.length===1&&exact[0].code===STAPLER_PRODUCT.code){
  const finalRoute=routes.find(route=>route.label===finalHolderName&&route.entityKey);
  if(finalRoute)finalRoute.requiresOperationalHolder=true;
  routes.push({label:'QC قفل',title:'QC قفل',group:'main',parts:[],operationalInformationOnly:true,observationOnly:true});
  return {...flow,routes,...(withReferences?{fireQcSources:await fireQcSources(d1,productName),...(finalRoute?{reusableSources:await reusableModuleSources(d1)}:{})}:{})};
 }
 return {...flow,routes,operationalRecipeRevisionId:recipeState?.revisionId};
}

// Use the very same selectable routes as operational and independent entries.
async function rateRoutes(d1:D1Database,productName:string){
 const operating=await operationalModuleOptions(d1,productName);
 const stats=await moduleFlowOptions(d1,productName,RECORD_MODE_STATISTICS);
 const independent=await approvedModuleContext(d1,productName,stats,[],RECORD_MODE_STATISTICS);
 const options=new Map<string,ModuleOption>();
 for(const route of [...operating.routes,...independent]){
   if(isRetiredNewModuleOption(productName,route.label)||isSharedTrocarLabelAttachment(productName,route.label))continue;
   if(isSharedTrocar(productName)&&/بسته.?بندی/.test(route.label))continue;
   options.set(route.label,route);
 }
 const definitionRevisionId='definitionRevisionId' in stats&&stats.schemaReady?stats.definitionRevisionId:undefined;
 return [...options.values()].map(option=>({...option,definitionRevisionId}));
}

async function moduleProductNames(d1:D1Database,productName:string){
 if(!isSharedTrocar(productName))return [productName];
 const {results}=await d1.prepare('SELECT name FROM products WHERE is_active=1').all<{name:string}>();
 return results.filter(row=>activityProductMatches(row.name,productName)).map(row=>row.name);
}

async function moduleRevisionContext(d1:D1Database,before:any,input:any,user:{id:string},removedLastHelper:boolean){
 const next=(key:string,oldKey:string)=>String(input[key]??before[oldKey]??'').trim();
 const activityType=next('activityType','activity_type'),activityName=activityType==='support'?next('activityName','activity_name'):'';
 if(!['support','production'].includes(activityType)||activityType==='support'&&!supportActivities.includes(activityName))throw new ProductionRevisionError('نوع یا نام فعالیت معتبر نیست.');
 const productName=activityType==='support'?'':next('productName','product_name'),moduleName=activityType==='support'?activityName:next('moduleName','module_name');
 if(isReadyPackagingStatisticsManager(user)&&isStatisticsRecord(before)&&!await managerReadyStatisticsPurpose(d1,user,{...input,action:'update',id:before.id}))throw new ProductionRevisionError('مجوز مدیر فقط برای آمار بسته‌بندی همین محصولات آماده است.',403);
 const identityChanged=productName!==before.product_name||moduleName!==before.module_name||activityType!==before.activity_type;
 if(identityChanged&&isSharedTrocarLabelAttachment(productName,moduleName))throw new ProductionRevisionError('برای ثبت چسباندن لیبل، محصول بسته‌بندی را انتخاب کنید.',422);
 const names=await moduleProductNames(d1,productName);
 if(activityType==='production'&&identityChanged){const p=await d1.prepare('SELECT name FROM products WHERE is_active=1 AND name IN(SELECT value FROM json_each(?)) LIMIT 1').bind(JSON.stringify(names)).first();if(!p)throw new ProductionRevisionError('محصول فعال را انتخاب کنید.');}
 const lines=(await d1.prepare(`SELECT section,item_name AS itemName FROM bom_lines WHERE bom_revision_id IN(SELECT r.id FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE p.name IN(SELECT value FROM json_each(?)) AND r.id=(SELECT r2.id FROM bom_revisions r2 WHERE r2.product_id=p.id ORDER BY (r2.status='active') DESC,r2.revision_no DESC LIMIT 1))`).bind(JSON.stringify(names)).all<{section:string;itemName:string}>()).results;
 const recordMode=isStatisticsRecord(before)?RECORD_MODE_STATISTICS:'operational';
 const readyContext=await readyModuleStatisticsContext(d1,productName);
 const recipeMarker=recordMode==='operational'?await d1.prepare(`SELECT json_extract(details_json,'$.assemblyRecipeStageKey') AS stageKey,
   json_extract(details_json,'$.assemblyRecipeRevisionId') AS revisionId FROM record_operation_details WHERE record_id=? AND json_valid(details_json)`)
   .bind(before.id).first<{stageKey:string|null;revisionId:string|null}>():null;
 const strictReceipt=await readModuleReceipt(d1,before.id);
 const flow=strictReceipt&&!identityChanged?{active:true,strictModules:true,routes:[{label:before.module_name,title:before.module_name,parts:strictReceipt.definition.inputs.map(i=>i.name),group:'main'}]}:await moduleFlowOptions(d1,productName,recordMode,{includeRetired:!identityChanged&&!isAssemblyStatisticsObservation(productName,moduleName),operationalRecipe:Boolean(recipeMarker?.stageKey),pinnedRecipeRevisionId:recipeMarker?.revisionId??undefined});
 const modules=readyContext?.routes??await approvedModuleContext(d1,productName,flow,lines,recordMode);
 const selected=modules.find((m:ModuleOption)=>m.label===moduleName);
 if(activityType==='production'&&identityChanged&&!selected)throw new ProductionRevisionError('ماژول باید متعلق به محصول انتخاب‌شده باشد.');
 let operatorId=String(input.operatorPersonnelId??input.operatorUserId??before.operator_user_id).trim(),operatorName=before.operator_name;
 if(operatorId!==before.operator_user_id){const p=await d1.prepare('SELECT id,full_name AS name FROM personnel WHERE id=? AND is_active=1').bind(operatorId).first<{id:string;name:string}>();if(!p)throw new ProductionRevisionError('اپراتور جدید را از فهرست پرسنل فعال انتخاب کنید.');operatorId=p.id;operatorName=p.name;}
 const shift=next('shift','shift');if(shift!==before.shift&&!await d1.prepare('SELECT code FROM work_shifts WHERE is_active=1 AND code=?').bind(shift).first())throw new ProductionRevisionError('شیفت معتبر را انتخاب کنید.');
 const workOrder=activityType==='support'?'':next('workOrder','work_order');
 if(recipeMarker?.stageKey&&(identityChanged||workOrder!==before.work_order))throw new ProductionRevisionError('محصول، مرحله و دستور یک ثبت با نسخهٔ مصرف ثابت قابل تغییر نیست.',409);
 if(commonTrocarAssembly(productName)&&workOrder)throw new ProductionRevisionError('ثبت مشترک ماژول به دستور یک محصول متصل نمی‌شود.');
 if(isStatisticsRecord(before)){
  if(workOrder)throw new ProductionRevisionError('آمار مستقل به دستور مصرف متصل نمی‌شود.');
  if(activityType==='production'){
   const p=await d1.prepare("SELECT id FROM products WHERE is_active=1 AND name IN(SELECT value FROM json_each(?)) LIMIT 1").bind(JSON.stringify(names)).first();
   if(!p||!selected||(isSharedTrocar(productName)&&/بسته.?بندی/.test(moduleName)))throw new ProductionRevisionError('محصول تولیدی و ماژول معتبر را انتخاب کنید.');
  }
 }
 if((workOrder!==before.work_order||productName!==before.product_name)&&workOrder){const o=await d1.prepare('SELECT product_name AS product FROM production_orders WHERE order_code=? OR id=?').bind(workOrder,workOrder).first<{product:string}>();if(!o||!names.includes(o.product))throw new ProductionRevisionError('دستور تولید باید متعلق به محصول همین آمار باشد.');}
 const oldParts=decodeModuleDetails(before.scrap_details);
 const workDate=next('workDate','work_date');
 const renewRate=identityChanged||reportDate(workDate)!==reportDate(before.work_date)||(activityType==='production'&&removedLastHelper);
 const {standard,guard:activeProductGuard}=activityType==='production'&&renewRate
   ?await workRate(d1,productName,selected,workDate):{};
 return {fields:{product_name:productName,module_name:moduleName,activity_type:activityType,activity_name:activityName,operator_user_id:operatorId,operator_name:operatorName,shift,work_order:workOrder,...(renewRate?{performance_min_per_hour:standard?.minPerHour||0,performance_max_per_hour:standard?.maxPerHour||0}:{})},activeProductGuard,printingParts:selected?.printingParts||[],observationWasteAllowed:Boolean(selected?.wasteParts?.length),wasteParts:[...moduleWasteParts(productName,moduleName,modules),...(!readyContext&&!identityChanged?oldParts.waste.map(r=>r.part):[])],returnParts:readyContext?[]:[...moduleReturnParts(moduleName,modules,lines),...(!identityChanged?oldParts.returns.map(r=>r.part):[])]};
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(createTableSql),
    d1.prepare(createDateIndexSql),
  ]);
  const columns = await d1.prepare("PRAGMA table_info(module_records)").all<{ name: string }>();
  if (!columns.results.some((column) => column.name === "operator_user_id")) {
    await d1.prepare("ALTER TABLE module_records ADD COLUMN operator_user_id TEXT NOT NULL DEFAULT ''").run();
  }
  const additions = [
    ["performance_min_per_hour", "ALTER TABLE module_records ADD COLUMN performance_min_per_hour REAL NOT NULL DEFAULT 0"],
    ["performance_max_per_hour", "ALTER TABLE module_records ADD COLUMN performance_max_per_hour REAL NOT NULL DEFAULT 0"],
    ["performance_state", "ALTER TABLE module_records ADD COLUMN performance_state TEXT NOT NULL DEFAULT 'not_applicable'"],
    ["supervisor_review_name", "ALTER TABLE module_records ADD COLUMN supervisor_review_name TEXT NOT NULL DEFAULT ''"],
    ["supervisor_review_at", "ALTER TABLE module_records ADD COLUMN supervisor_review_at TEXT NOT NULL DEFAULT ''"],
    ["repair_pending_count", "ALTER TABLE module_records ADD COLUMN repair_pending_count INTEGER NOT NULL DEFAULT 0"],
    ["washing_count", "ALTER TABLE module_records ADD COLUMN washing_count INTEGER NOT NULL DEFAULT 0"],
    ["returned_count", "ALTER TABLE module_records ADD COLUMN returned_count INTEGER NOT NULL DEFAULT 0"],
    ["activity_type", "ALTER TABLE module_records ADD COLUMN activity_type TEXT NOT NULL DEFAULT 'production'"],
    ["activity_name", "ALTER TABLE module_records ADD COLUMN activity_name TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const existingColumns = new Set(columns.results.map((column) => column.name));
  const missingAdditions = additions.filter(([name]) => !existingColumns.has(name));
  if (missingAdditions.length) await d1.batch(missingAdditions.map(([, statement]) => d1.prepare(statement)));
  await d1.prepare("CREATE TABLE IF NOT EXISTS module_inventory_guards (id TEXT PRIMARY KEY NOT NULL, ok INTEGER NOT NULL CHECK(ok = 1))").run();
  await d1.prepare("CREATE TABLE IF NOT EXISTS module_request_keys (request_key TEXT PRIMARY KEY NOT NULL, payload_hash TEXT NOT NULL, user_id TEXT NOT NULL, record_id TEXT NOT NULL)").run();
  await ensureProductionRevisions(d1);
  return d1;
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "module", "view");
    const params=new URL(request.url).searchParams;
    const reportOnly=params.get('report')==='1';
    const includePersonnelCodes=canExposeModulePersonCodes(reportOnly,reportOnly?await hasRolePermission(user,'reports','view'):false);
    const d1 = getRuntimeD1();
    if(params.get('rateHistory')==='1'){
      if(!isProductionManager(user))return Response.json({error:'مدیریت نرخ فقط برای مدیر تولید فعال است.'},{status:403});
      const productName=params.get('productName')||'';
      return await rateCatalog(d1,productName,()=>rateRoutes(d1,productName));
    }
    const defectiveSourcesFor=params.get('forcepsDefectiveSources');
    if(defectiveSourcesFor){
      await requireRolePermission(user,'module','record');
      return Response.json({sources:await forcepsDefectiveSources(d1,user,defectiveSourcesFor)});
    }
    const optionsFor=params.get('optionsFor');
    if(optionsFor){
      const mode=params.get('recordMode')===RECORD_MODE_STATISTICS?RECORD_MODE_STATISTICS:'operational';
      // Historical statistics editors still read their original option set.
      const revisionOptions=params.get('forRevision')==='1';
      const flow=mode==='operational'?await operationalModuleOptions(d1,optionsFor,true):await moduleFlowOptions(d1,optionsFor,mode);
      const routes=mode==='operational'?flow.routes:await approvedModuleContext(d1,optionsFor,flow,[],mode);
      const visible=routes.filter((route:ModuleOption)=>
        (revisionOptions||(!isRetiredNewModuleOption(optionsFor,route.label)&&!isSharedTrocarLabelAttachment(optionsFor,route.label)))&&
        !(isReadyPackagingStatisticsManager(user)&&mode===RECORD_MODE_STATISTICS&&isReadyExtraActivity(route.label))
      );
      return Response.json({...flow,...await previewRates(d1,optionsFor,visible)},{headers:{'Cache-Control':'private, no-store'}});
    }
    let cursor: string[] = [];
    const rawCursor = params.get("cursor");
    const recordId=params.get("recordId");
    const recordHeaders={"Cache-Control":"private, no-store"};
    if(recordId!==null&&(!recordId.trim()||recordId.length>200||rawCursor||params.getAll("recordId").length!==1))
      return Response.json({error:"نشانی سند ماژول معتبر نیست."},{status:400,headers:recordHeaders});
    if (rawCursor) {
      try { const parsed = JSON.parse(rawCursor); if (!Array.isArray(parsed) || parsed.length !== 2 || !parsed.every(value => typeof value === "string" && value.length < 200)) throw new Error(); cursor = parsed; }
      catch { return Response.json({ error: "نشانی صفحه سوابق معتبر نیست." }, { status: 400 }); }
    }
    const where=[reportOnly?activeModuleRecordSql('module_records.id'):'',recordId!==null?'module_records.id = ?':'',cursor.length?'(created_at < ? OR (created_at = ? AND id < ?))':''].filter(Boolean);
    const values=recordId!==null?[recordId]:cursor.length?[cursor[0],cursor[0],cursor[1]]:[];
    const records = await d1.prepare(`SELECT
      ${revisionFields('module_records','module')}, record_mode as recordMode, id, work_date as workDate, operator_user_id as operatorUserId, operator_name as operatorName, shift,
      module_name as moduleName, product_name as productName,
      (SELECT start_time FROM work_shifts WHERE code=module_records.shift) AS laborShiftStart,
      (SELECT end_time FROM work_shifts WHERE code=module_records.shift) AS laborShiftEnd,
      (SELECT break_minutes FROM work_shifts WHERE code=module_records.shift) AS laborShiftBreak,
      activity_type as activityType, activity_name as activityName, work_order as workOrder,
      total_count as totalCount, healthy_count as healthyCount,
      repaired_count as repairedCount, repair_pending_count as repairPendingCount,
      washing_count as washingCount, returned_count as returnedCount,
      start_time as startTime, end_time as endTime, actual_minutes as actualMinutes,
      downtime_minutes as downtimeMinutes, downtime_reason as downtimeReason,
      scrap_details as previousModuleReturnDetails,
      performance_min_per_hour as performanceMinPerHour, performance_max_per_hour as performanceMaxPerHour,
      performance_state as performanceState, supervisor_review_name as supervisorReviewName,
      supervisor_review_at as supervisorReviewAt, notes, created_at as createdAt,
      (SELECT details_json FROM record_operation_details WHERE record_id = module_records.id) as operationDetails
      FROM module_records ${where.length?`WHERE ${where.join(" AND ")}`:""}
      ORDER BY created_at DESC, id DESC LIMIT 101`).bind(...values).all();
    if(recordId!==null&&!records.results.length)
      return Response.json({error:"سند ثبت ماژول پیدا نشد."},{status:404,headers:recordHeaders});
    const hasMore = records.results.length > 100;
    records.results = records.results.slice(0, 100);
    const last = records.results.at(-1);
    const nextCursor = hasMore && last ? JSON.stringify([last.createdAt, last.id]) : null;

    const helpers = records.results.length ? await d1.prepare(`SELECT module_record_id as recordId, personnel_id as personnelId, name_snapshot as name,
      start_time as startTime, end_time as endTime, downtime_minutes as downtimeMinutes, actual_minutes as actualMinutes
      FROM module_record_helpers WHERE module_record_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, id`)
      .bind(JSON.stringify(records.results.map(record => record.id))).all() : { results: [] };
    // Old records may contain account IDs or an unlinked name in operator_user_id.
    // Only ID and personnel number are needed; never load private profile fields.
    const verifyPersonnel=includePersonnelCodes||(!reportOnly&&params.get('performance')==='1'&&await hasRolePermission(user,'performance','view'));
    const candidateIds=verifyPersonnel?[...new Set([...records.results.map(record=>String(record.operatorUserId||'')),...helpers.results.map(helper=>String(helper.personnelId||''))].filter(Boolean))]:[];
    const personnelIds=candidateIds.length?(await d1.prepare(`SELECT id, ${includePersonnelCodes?'personnel_no':'NULL'} AS personnelNo FROM personnel WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(candidateIds)).all()).results:[];
    const verifiedIds=new Map(personnelIds.map(row=>[String(row.id),String(row.personnelNo||'')]));
    const canMonitor=canMonitorModuleCancellations(user);
    const canRecord=recordId===null&&!reportOnly&&isModuleCancellationActor(user)&&await hasRolePermission(user,'module','record');
    const owned=!reportOnly&&isModuleCancellationActor(user)
      ?await aziziModuleRegistrations(d1,records.results.map(record=>String(record.id))):new Set<string>();
    const preparedRecords = records.results.map(record => {
      const details = decodeModuleDetails(record.previousModuleReturnDetails);
      let operationDetails='{}';
      let cancellation: {status:'cancelled';reason?:string;by?:string;at?:string}|undefined;
      try{
        const operation=JSON.parse(String(record.operationDetails||'{}'));
        if(operation.forcepsDefect)operation.forcepsDefect={count:operation.forcepsDefect.count};
        const saved=operation.moduleCancellation;
        if(saved?.status==='cancelled'){
          cancellation=canMonitor||owned.has(String(record.id))?{status:'cancelled',reason:saved.reason,by:saved.by,at:saved.at}:{status:'cancelled'};
          delete operation.moduleCancellation;
        }
        operationDetails=JSON.stringify(operation);
      }catch{ /* Historical details can be unavailable. */ }
      return { operationDetails,cancellation,canCancel:canRecord&&owned.has(String(record.id))&&!cancellation,
        previousModuleReturnDetails: JSON.stringify(details.returns), wasteRows: details.waste };
    });
    const consumptions=await readModuleListConsumptions(d1,records.results);
    const visibleRecords = records.results.map((record,index) => ({
      ...record,
      ...preparedRecords[index],
      ...(verifyPersonnel?{operatorPersonnelId:verifiedIds.has(String(record.operatorUserId||''))?record.operatorUserId:null}:{}),
      ...(includePersonnelCodes?{operatorPersonnelNumber:verifiedIds.get(String(record.operatorUserId||''))||null}:{}),
      consumption:consumptions.get(String(record.id))||null,
      helpers: helpers.results.filter(helper => helper.recordId === record.id).map(helper=>verifyPersonnel?{
        ...helper,verifiedPersonnelId:verifiedIds.has(String(helper.personnelId||''))?helper.personnelId:null,
        ...(includePersonnelCodes?{verifiedPersonnelNumber:verifiedIds.get(String(helper.personnelId||''))||null}:{})
      }:helper),
    }));
    return Response.json({nextCursor,records:reportOnly?reportWireRows(visibleRecords,['createdAt','supervisorReviewAt']).map(record=>({...record,consumption:record.consumption?{...record.consumption,at:reportInstantIso(record.consumption.at),history:reportWireRows(record.consumption.history||[],['at'])}:record.consumption})):visibleRecords},recordId===null?undefined:{headers:recordHeaders});
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof Error&&'status' in error&&typeof error.status==='number')return Response.json({error:error.message},{status:error.status});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات را ندارید." }, { status: 403 });
    const schemaMessage = runtimeSchemaErrorMessage(error, "خطا در دریافت ثبت‌ها");
    return Response.json(
      { error: schemaMessage },
      { status: schemaMessage.startsWith(RUNTIME_SCHEMA_MISSING) ? 503 : 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = (await request.json()) as Record<string, unknown>;
    if(payload.action==='set-module-rate'){
      await requireRolePermission(user,'module','view');
      if(!isProductionManager(user))return Response.json({error:'مدیریت نرخ فقط برای مدیر تولید فعال است.'},{status:403});
      const d1=getRuntimeD1();
      return await saveModuleRate(d1,request,user,payload,()=>rateRoutes(d1,String(payload.productName)));
    }
    if(payload.action===moduleCancellationAction){
      if(!isModuleCancellationActor(user))return Response.json({error:'اختیار ابطال این ثبت فقط برای حساب ثبت‌کننده فعال است.'},{status:403});
      await requireRolePermission(user,'module','record');
      const d1=await ensureSchema();
      const operation=await beginOperation(d1,request,user.id,moduleCancellationScope,payload);
      return await operation.run(async()=>{
        try{
          const result=await cancelOwnModuleRegistration(d1,user,payload,(statements:D1PreparedStatement[],result:{id:string})=>operation.commit(statements,result));
          return Response.json(result);
        }catch(error){
          if(error instanceof ProductionRevisionError||error instanceof AssemblyModuleError)
            return Response.json({error:error.message},{status:error.status});
          throw error;
        }
      },async result=>Response.json({...result,replayed:true}));
    }
    const managerReadyPurpose=isReadyPackagingStatisticsManager(user)&&(payload.recordMode===RECORD_MODE_STATISTICS||payload.action==='update')?await managerReadyStatisticsPurpose(getRuntimeD1(),user,payload):false;
    validateConsumptionPolicy(user,payload,payload.recordMode===RECORD_MODE_STATISTICS||payload.action==='update'||payload.action==='cancel-duplicate',{managerReadyPackaging:managerReadyPurpose});
    if(payload.recordMode===RECORD_MODE_STATISTICS&&isReadyPackagingStatisticsManager(user)&&!canRecordIndependentStatistics(user)&&!managerReadyPurpose)return Response.json({error:'مجوز آمار مدیر فقط برای سه محصول تکمیل بسته‌بندی است.'},{status:403});
    if(payload.action!==undefined&&!['create','update','review-performance','preview-inventory','reset-test-data'].includes(String(payload.action)))return Response.json({error:'عملیات ثبت ماژول معتبر نیست.'},{status:400});
    if (payload.action === "reset-test-data") {
      if (!isProductionManager(user)) return Response.json({ error: "فقط مدیر تولید امکان پاک‌سازی دارد." }, { status: 403 });
      return resetModuleRecords(String(payload.resetKey ?? ""));
    }
    if (payload.action === "review-performance") {
      await requireRolePermission(user, "module", "view");
      await requireRolePermission(user, "performance", "approve");
      const recordId = String(payload.recordId ?? "").trim();
      const state = String(payload.performanceState ?? "").trim();
      if (!recordId || !["approved", "returned"].includes(state)) {
        return Response.json({ error: "وضعیت تأیید معتبر نیست." }, { status: 400 });
      }
      const d1 = getRuntimeD1();
      const operation=await beginOperation(d1,request,user.id,'module:review-performance',payload);
      return await operation.run(async()=>{
        await reviewModulePerformance(d1,user,{recordId,performanceState:state,expectedRevision:payload.expectedRevision},
          (statements,result)=>operation.commit(statements,result));
        return Response.json({ok:true});
      },async()=>Response.json({ok:true,replayed:true}),
      'این نسخه تغییر کرده یا شرایط ارزیابی فردی را ندارد. فهرست را تازه کنید.');
    }
    if(payload.action==='update'){
      await requireRolePermission(user,'module','edit');const d1=await ensureSchema();
      const operation=await beginOperation(d1,request,user.id,'module:update',payload);
      return await operation.run(async()=>{
        const id=await editModuleRecord(d1,user,payload,async(before,after,restored,hasOutput)=>{
          const stage=STAPLER_STAGES.find(row=>normalizeFa(row.name)===normalizeFa(after.module_name));
          const identityChanged=before.module_name!==after.module_name||before.product_name!==after.product_name||before.activity_type!==after.activity_type;
          const routedWaste=await d1.prepare("SELECT 1 FROM record_operation_details d JOIN assembly_flow_versions v ON v.id=json_extract(d.details_json,'$.assemblyFlowWasteVersion') WHERE d.record_id=?").bind(before.id).first();
          const routed=await d1.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_record_routes'").first()&&await d1.prepare('SELECT 1 FROM assembly_record_routes WHERE record_id=?').bind(before.id).first();
          // Keep the source of a physical fallback receipt if a graph is installed later.
          const fallbackPackingRevision=!routed&&!routedWaste&&restored.size>0
            &&normalizeFa(before.product_name)===normalizeFa(STAPLER_PRODUCT.name)
            &&normalizeFa(before.module_name)===stageById('packaging')?.name;
          if(fallbackPackingRevision&&(identityChanged||before.work_order!==after.work_order))
            throw new ProductionRevisionError('محصول، مرحله و دستور مصرف ثبت‌شدهٔ بسته‌بندی استپلر قابل تغییر نیست.',409);
          if(after.activity_type==='support')return [];
          if(!routed&&!routedWaste&&/کلیپس/.test(before.product_name)&&JSON.stringify(decodeModuleDetails(before.scrap_details).waste)!==JSON.stringify(decodeModuleDetails(after.scrap_details).waste))throw new ProductionRevisionError('این ثبت قدیمی سند مصرف قابل تطبیق ندارد؛ ابتدا مصرف ضایعات آن تعیین تکلیف شود. موجودی یا ضایعات تاریخی خودکار بازنویسی نشد.',409);
          // Legacy activity-only records remain editable. Never manufacture a
          // historical input consumption that the original document did not have.
          if(!restored.size&&!hasOutput&&!routedWaste)return [];
          if(routed||routedWaste)return staplerInventoryStatements(d1,{recordId:before.id,moduleName:after.module_name,productName:after.product_name,totalCount:after.total_count,healthyCount:after.healthy_count,workDate:after.work_date,userId:user.id,userName:user.displayName,wasteRows:decodeModuleDetails(after.scrap_details).waste,restored,suppressOutput:hasOutput&&!identityChanged});
          if(!identityChanged&&!stage)return [];
          if(restored.size&&!identityChanged&&(!stage||normalizeFa(before.product_name)!==normalizeFa(STAPLER_PRODUCT.name)))throw new ProductionRevisionError('این ثبت قدیمی مسیر مصرف متفاوت دارد؛ پیش از تغییر تعداد، نگاشت مستند مصرف آن باید تطبیق داده شود.',409);
          return staplerInventoryStatements(d1,{recordId:before.id,moduleName:after.module_name,productName:after.product_name,totalCount:after.total_count,healthyCount:after.healthy_count,workDate:after.work_date,userId:user.id,userName:user.displayName,wasteRows:decodeModuleDetails(after.scrap_details).waste,restored,suppressOutput:hasOutput&&!identityChanged,fallbackPackingRevision});
        }, (statements,result)=>operation.commit(statements,result), (before,input,removedLastHelper)=>moduleRevisionContext(d1,before,input,user,removedLastHelper));
        return Response.json({id});
      },async result=>Response.json({...result,replayed:true}),
      'ویرایش ذخیره نشد. فهرست را تازه کنید و نسخهٔ سند، نرخ روز کار و موجودی مرتبط را بررسی کنید.');
    }
    await requireRolePermission(user, "module", "record");
    if(payload.recordMode!==undefined&&!['operational',RECORD_MODE_STATISTICS].includes(String(payload.recordMode)))return Response.json({error:'نوع ثبت معتبر نیست.'},{status:400});
    const statistics=payload.recordMode===RECORD_MODE_STATISTICS;
    const sharedActivity=commonTrocarAssembly(String(payload.productName??''));
    if(sharedActivity&&(statistics||String(payload.workOrder??'').trim())){
      return Response.json({error:'ثبت مشترک ماژول فقط در فرم عملیاتی و بدون اتصال به دستور یک محصول انجام می‌شود.'},{status:422});
    }
    let operationalObservation:ModuleOption|undefined;
    let selectedRoute:ModuleOption|undefined;
    if(statistics&&requiresOperationalModuleEntry(user))return await replayHistoricalModuleStatistics(request,user.id,payload);
    if(isSharedTrocarLabelAttachment(String(payload.productName??''),String(payload.moduleName??'')))return Response.json({error:'برای ثبت چسباندن لیبل، محصول بسته‌بندی را انتخاب کنید.'},{status:422});
    if(!statistics&&
      (String(payload.activityType??'').trim()||'production')==='production'&&(payload.productName||payload.moduleName)){
        const productName=String(payload.productName??'').trim(),options=await operationalModuleOptions(getRuntimeD1(),productName,false,!String(payload.workOrder??'').trim());
        const name=String(payload.moduleName??'').trim(),route=options.routes.find(item=>normalizeFa(item.label)===normalizeFa(name));
        if(!route)return Response.json({error:'برای این محصول و ماژول مسیر عملیاتی مصوب وجود ندارد؛ ثبت انجام نشد.',code:'MODULE_OPERATIONAL_ROUTE_REQUIRED'},{status:422});
        selectedRoute=route;
        if(route.operationalInformationOnly&&(route.label==='چاپ قطعات'||route.observationOnly)){
          if(route.label!==name)return Response.json({error:'فعالیت را از فهرست مصوب انتخاب کنید.'},{status:422});
          operationalObservation=route;
        }
    }
    if(payload.operationalHolderItemId&&(statistics||payload.moduleName!==finalHolderName))return Response.json({error:'مرجع هولدر برگشتی به این عملیات تعلق ندارد.'},{status:422});
    const directModulePayload=['definitionRevisionId','reusableHolderItemId','referenceSources','tracePairIds','traceRepairPairIds'].some(key=>Array.isArray(payload[key])?payload[key].length>0:Boolean(payload[key]));
    if(directModulePayload&&assemblyModuleFamily(String(payload.productName||''))&&!statistics)return Response.json({error:'این درخواست مربوط به آمار مستقل با تعریف مصرف مستقیم است؛ نوع ثبت با تعریف انتخاب‌شده سازگار نیست.',code:'MODULE_RECORD_MODE_REQUIRED'},{status:422});
    if(statistics&&!canRecordIndependentStatistics(user)&&!managerReadyPurpose)return Response.json({error:'مجوز ثبت آمار مستقل ندارید.'},{status:403});
    if (payload.action === "preview-inventory") {
      if (isRetiredNewModuleOption(payload.productName,payload.moduleName)) return Response.json({error:'ثبت تازهٔ QC سوزن در فرم ماژول انجام نمی‌شود؛ از کنترل کیفیت حین تولید استفاده کنید.',code:'MODULE_OPTION_RETIRED'},{status:422});
      const preview: InventoryPreview = { inputs: [], output: "", outputQty: 0, destination: "", issues: [] };
      if(operationalObservation?.label==='QC قفل')await planLockQc(getRuntimeD1(),{recordId:payload.fireQcRecordId,productName:String(payload.productName),totalCount:inputNumber(payload.totalCount),workDate:String(payload.workDate||'')});
      if(operationalObservation)return Response.json({preview:{...preview,output:'ثبت تعداد و کارکرد',destination:'بدون گردش انبار'},ready:true});
      if(statistics&&isReadyExtraActivity(normalizeFa(String(payload.moduleName??'')))){
        const options=await readyModuleStatisticsContext(getRuntimeD1(),String(payload.productName??'').trim());
        if(options||!isLabelAttachmentModule(payload.moduleName)){
          if(!options?.routes.some(route=>route.label===String(payload.moduleName??'').trim()))return Response.json({error:'این فعالیت برای محصول انتخاب‌شده مجاز نیست.'},{status:400});
          return Response.json({preview:{...preview,output:'فقط آمار مرحله',destination:'بدون گردش انبار'},ready:true});
        }
      }
      if(statistics&&isAssemblyStatisticsObservation(String(payload.productName||''),String(payload.moduleName||''))){
        const flow=await moduleFlowOptions(getRuntimeD1(),String(payload.productName||''),RECORD_MODE_STATISTICS);
        if(!flow.routes.some((route:ModuleOption)=>route.label===payload.moduleName))return Response.json({error:'ماژول باید متعلق به محصول انتخاب‌شده باشد.'},{status:400});
        return Response.json({preview:{...preview,output:'فقط آمار مرحله',destination:'بدون گردش انبار'},ready:true});
      }
      if(statistics&&assemblyModuleFamily(String(payload.productName||''))){
        try{const plan=await planModuleExecution(getRuntimeD1(),user,{recordId:'PREVIEW',productName:String(payload.productName||''),moduleName:String(payload.moduleName||''),definitionRevisionId:String(payload.definitionRevisionId||''),totalCount:inputNumber(payload.totalCount),healthyCount:inputNumber(payload.healthyCount),workDate:'',wasteRows:(payload.wasteRows||[]) as Array<{part:string;count:number}>,referenceSources:payload.referenceSources,reusableHolderItemId:String(payload.reusableHolderItemId||''),tracePairIds:payload.tracePairIds,traceRepairPairIds:payload.traceRepairPairIds});
          preview.inputs=plan.previewInputs;preview.output=plan.definition.kind==='qc'?'بدون گردش موجودی':plan.definition.name;preview.outputQty=plan.definition.kind==='qc'?0:inputNumber(payload.healthyCount);preview.destination='انبار مونتاژ';return Response.json({preview,ready:true});
        }catch(error){
          if(error instanceof AssemblyModuleError&&Array.isArray(error.details.previewInputs)&&Array.isArray(error.details.issues)){
            preview.issues=error.details.issues as string[];
            preview.inputs=error.details.previewInputs as InventoryPreview['inputs'];
            return error.code==='INSUFFICIENT_STOCK'
              ? Response.json({preview,ready:false})
              : Response.json({error:error.message,code:error.code,...error.details,preview,ready:false},{status:error.status});
          }
          throw error;
        }
      }
      if (!(await assemblyRouteOptions(getD1(),String(payload.productName||""))).active && normalizeFa(String(payload.productName || "")) !== normalizeFa(STAPLER_PRODUCT.name)) return Response.json({ error: "پیش‌نمایش مصرف خودکار فعلاً برای استپلر 60P فعال است." }, { status: 400 });
      if (!Number.isSafeInteger(inputNumber(payload.totalCount)) || inputNumber(payload.totalCount) <= 0 || !Number.isSafeInteger(inputNumber(payload.healthyCount)) || inputNumber(payload.healthyCount) < 0 || inputNumber(payload.healthyCount) > inputNumber(payload.totalCount) || !validateDetailRows(payload.wasteRows ?? [])) return Response.json({ error: "تعداد کل، سالم و ردیف‌های ضایعات را تکمیل کنید." }, { status: 400 });
      try {
        // Prepare the exact save plan without executing any statement/schema write.
        await staplerInventoryStatements(getD1(), { recordId: "PREVIEW", productName: String(payload.productName), moduleName: String(payload.moduleName), totalCount: inputNumber(payload.totalCount), healthyCount: inputNumber(payload.healthyCount), workDate: "", userId: user.id, userName: user.displayName, operationalHolderItemId:String(payload.operationalHolderItemId||''), wasteRows: (payload.wasteRows ?? []) as Array<{ part: string; count: number }>, preview, operationalRecipe:!statistics,workOrder:String(payload.workOrder??'').trim() });
      } catch (error) { preview.issues.push(error instanceof Error ? error.message : "محاسبه موجودی انجام نشد."); }
      return Response.json({ preview, ready: preview.issues.length === 0 });
    }


    const number = (key: string) => Math.max(0, Math.trunc(inputNumber(payload[key]) || 0));
    const text = (key: string) => String(payload[key] ?? "").trim();
    const activityType = text("activityType") || "production";
    const activityName = text("activityName");
    const isSupportActivity = activityType === "support";
    const allowedSupportActivities = new Set(supportActivities);
    if (!["production", "support"].includes(activityType)) return Response.json({ error: "نوع فعالیت معتبر نیست." }, { status: 400 });
    if (isSupportActivity && !allowedSupportActivities.has(activityName)) return Response.json({ error: "فعالیت جانبی را از فهرست رسمی انتخاب کنید." }, { status: 400 });
    const totalCount = number("totalCount");
    const healthyCount = number("healthyCount");
    const repairedCount = number("repairedCount");
    const repairPendingCount = number("repairPendingCount");
    const washingCount = number("washingCount");
    const returnedCount = number("returnedCount");
    const previousModuleReturnDetails = payload.previousModuleReturnDetails ?? [];
    const wasteRows = payload.wasteRows ?? [];
    const rawDefective=payload.defectiveCount??0,defectiveCount=inputNumber(rawDefective);
    if(!Number.isSafeInteger(defectiveCount)||defectiveCount<0)return Response.json({error:'تعداد معیوب باید عدد صحیح نامنفی باشد.'},{status:400});
    const forcepsQC=activityType==='production'&&text('moduleName')==='کنترل کیفیت'&&Boolean(await getRuntimeD1().prepare("SELECT id FROM products WHERE name=? AND is_active=1 AND code IN ('PA-BF-18','PA-BF-23')").bind(text('productName')).first());
    if((defectiveCount||text('defectiveSourceId'))&&!forcepsQC)return Response.json({error:'ضایعات محصول فقط در کنترل کیفیت فورسپس قابل ثبت است.'},{status:400});
    if((defectiveCount>0)!==Boolean(text('defectiveSourceId')))return Response.json({error:'برای تعداد معیوب، ردیف موجودی انبار مونتاژ را انتخاب کنید.'},{status:400});
    if (!validateDetailRows(previousModuleReturnDetails) || !validateDetailRows(wasteRows)) {
      return Response.json({ error: "هر ردیف مرجوعی یا ضایعات باید نام قطعه و تعداد صحیح مثبت داشته باشد." }, { status: 400 });
    }
    const previousModuleReturnDetailTotal = previousModuleReturnDetails.reduce(
      (sum, row) =>
        sum +
        Math.max(
          0,
          Math.trunc(
            Number(
              row && typeof row === "object" && "count" in row
                ? (row as { count?: unknown }).count
                : 0,
            ) || 0,
          ),
        ),
      0,
    );
    const startTime = text("startTime");
    const endTime = text("endTime");
    const downtimeMinutes = number("downtimeMinutes");
    const actualMinutes = effectiveWorkMinutes(startTime, endTime, downtimeMinutes);

    if (!text("operatorName")) return Response.json({ error: "نام پرسنل الزامی است." }, { status: 400 });
    if (!isSupportActivity && (!text("productName") || !text("moduleName") || totalCount <= 0)) {
      return Response.json({ error: "محصول، نام ماژول و تعداد کل برای تولید الزامی است." }, { status: 400 });
    }
    if (!isSupportActivity && healthyCount + repairPendingCount + (forcepsQC?defectiveCount:0) !== totalCount) {
      return Response.json({ error: forcepsQC?'تعداد کل باید برابر مجموع سالم، تعمیری و معیوب باشد.':"تعداد کل باید برابر مجموع تعداد سالم و تعداد تعمیری باشد." }, { status: 400 });
    }
    if (!isSupportActivity && repairedCount > healthyCount) {
      return Response.json({ error: "تعداد تعمیری اصلاح‌شده زیرمجموعه تعداد سالم است و نمی‌تواند از سالم بیشتر باشد." }, { status: 400 });
    }
    if (!isSupportActivity && returnedCount !== previousModuleReturnDetailTotal) {
      return Response.json({ error: "جمع جزئیات مرجوعی ماژول قبل باید با تعداد مرجوعی برابر باشد." }, { status: 400 });
    }
    if (!startTime || !endTime || actualMinutes <= 0) {
      return Response.json({ error: "ساعت شروع، پایان و مدت توقف باید کارکرد مفید بیشتر از صفر ایجاد کنند." }, { status: 400 });
    }

    const id = `MOD-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const d1 = await ensureSchema();
    const operation = await beginOperation(d1, request, user.id, "module:create", payload);
    return await operation.run(async () => {
    if(operationalObservation&&(text('workOrder')||text('actualConsumptionSource')||previousModuleReturnDetails.length||
      (wasteRows.length&&!operationalObservation.wasteParts?.length)))return Response.json({error:'این فعالیت فقط آمار دارد و به مصرف، مرجوعی یا دستور کار متصل نمی‌شود.'},{status:400});
    let printingParts:Array<{code:string;name:string}>=[];
    if(statistics){
      if(!text('workDate')||['totalCount','healthyCount','repairedCount','repairPendingCount','washingCount','returnedCount','downtimeMinutes'].some(k=>payload[k]!==undefined&&(!['number','string'].includes(typeof payload[k])||!String(payload[k]).trim()||!Number.isSafeInteger(inputNumber(payload[k]))||inputNumber(payload[k])<0)))return Response.json({error:'تاریخ و تعدادهای صحیح نامنفی معتبر الزامی است.'},{status:400});
      const person=await d1.prepare('SELECT id FROM personnel WHERE id=? AND is_active=1').bind(text('operatorPersonnelId')||text('operatorUserId')).first();
      if(!person)return Response.json({error:'اپراتور اصلی را از پرسنل فعال انتخاب کنید.'},{status:400});
      if(!await d1.prepare('SELECT id FROM work_shifts WHERE code=? AND is_active=1').bind(text('shift')||'1').first())return Response.json({error:'شیفت فعال را انتخاب کنید.'},{status:400});
      if(!isSupportActivity){
        const names=await moduleProductNames(d1,text('productName'));
        const product=await d1.prepare("SELECT id FROM products WHERE is_active=1 AND name IN(SELECT value FROM json_each(?)) LIMIT 1").bind(JSON.stringify(names)).first();
        if(!product)return Response.json({error:'محصول تولیدی فعال را انتخاب کنید.'},{status:400});
        const readyContext=await readyModuleStatisticsContext(d1,text('productName'));
        if((readyContext||isAssemblyStatisticsObservation(text('productName'),text('moduleName')))&&text('actualConsumptionSource'))return Response.json({error:'این آمار ماژول منبع مصرف ندارد.'},{status:400});
        const flow=await moduleFlowOptions(d1,text('productName'),RECORD_MODE_STATISTICS);
        const modules=await approvedModuleContext(d1,text('productName'),flow,[],RECORD_MODE_STATISTICS);
        selectedRoute=modules.find((m:ModuleOption)=>m.label===text('moduleName'));
        if(!selectedRoute||(isSharedTrocar(text('productName'))&&/بسته.?بندی/.test(text('moduleName'))))return Response.json({error:'ماژول باید متعلق به محصول انتخاب‌شده باشد.'},{status:400});
        printingParts=selectedRoute.printingParts||[];
      }
      if(text('workOrder'))return Response.json({error:'آمار مستقل به دستور مصرف متصل نمی‌شود.'},{status:400});
    }
    const workDate=text("workDate")||new Date().toISOString().slice(0,10);
    const dateError=actualDateError(workDate);if(dateError)return Response.json({error:dateError},{status:400});
    const requestKey = text("requestKey");
    if (normalizeFa(text("productName")) === normalizeFa(STAPLER_PRODUCT.name) && !requestKey && !request.headers.get("Idempotency-Key")) return Response.json({error:"برای ثبت استپلر صفحه را تازه‌سازی کنید تا شناسه امن درخواست ایجاد شود."}, {status:400});
    if (requestKey && !validModuleRequestKey.test(requestKey)) return Response.json({error:"شناسه درخواست معتبر نیست."}, {status:400});
    const payloadHash = await moduleRequestHash(payload);
    if (requestKey) {
      const prior = await d1.prepare("SELECT payload_hash as payloadHash, user_id as userId, record_id as recordId FROM module_request_keys WHERE request_key = ?").bind(requestKey).first<{payloadHash:string; userId:string; recordId:string}>();
      if (prior) {
        if (prior.userId !== user.id || prior.payloadHash !== payloadHash) return Response.json({error:"شناسه تکراری با اطلاعات متفاوت؛ فرم را بازبینی کنید."}, {status:409});
        const record = await d1.prepare("SELECT * FROM module_records WHERE id = ?").bind(prior.recordId).first();
        return Response.json({record:record?{...record,consumption:await readConsumption(d1,prior.recordId)}:record, replayed:true});
      }
    }
    if (isRetiredNewModuleOption(payload.productName,payload.moduleName)) return Response.json({error:'ثبت تازهٔ QC سوزن در فرم ماژول انجام نمی‌شود؛ از کنترل کیفیت حین تولید استفاده کنید.',code:'MODULE_OPTION_RETIRED'},{status:422});
    const requestedHelpers = payload.helpers ?? [];
    if (!Array.isArray(requestedHelpers) || requestedHelpers.length > 20) return Response.json({ error: "فهرست نفرات کمکی معتبر نیست (حداکثر ۲۰ نفر)." }, { status: 400 });
    const helperRows: Array<{ personnelId: string; name: string; startTime: string; endTime: string; downtimeMinutes: number; actualMinutes: number }> = [];
    let primaryId = text("operatorUserId") || user.id;
    let primaryName = text("operatorName");
    // New clients supply the Personnel Master key. Legacy single-person submissions still work.
    if (text("operatorPersonnelId") || requestedHelpers.length) {
      const primary = await d1.prepare("SELECT id, full_name as name FROM personnel WHERE id = ? AND is_active = 1")
        .bind(text("operatorPersonnelId") || text("operatorUserId")).first<{ id: string; name: string }>();
      if (!primary) return Response.json({ error: "اپراتور اصلی را از پرسنل فعال انتخاب کنید." }, { status: 400 });
      primaryId = primary.id; primaryName = primary.name;
    }
    const seen = new Set([primaryId]);
    for (const candidate of requestedHelpers) {
      if (!candidate || typeof candidate !== "object") return Response.json({ error: "ردیف نفر کمکی معتبر نیست." }, { status: 400 });
      const helperId = String(candidate.personnelId || "").trim();
      if (!helperId || seen.has(helperId)) return Response.json({ error: "نفر کمکی را انتخاب کنید؛ تکرار نفر یا انتخاب اپراتور اصلی مجاز نیست." }, { status: 400 });
      seen.add(helperId);
      const person = await d1.prepare("SELECT id, full_name as name FROM personnel WHERE id = ? AND is_active = 1").bind(helperId).first<{ id: string; name: string }>();
      if (!person) return Response.json({ error: "نفر کمکی انتخاب‌شده در فهرست پرسنل فعال نیست." }, { status: 400 });
      const row = { personnelId: person.id, name: person.name, startTime: String(candidate.startTime || ""), endTime: String(candidate.endTime || ""), downtimeMinutes: Number(candidate.downtimeMinutes ?? 0), actualMinutes: 0 };
      try { row.actualMinutes = helperMinutes(row, { startTime, endTime }); }
      catch (error) { return Response.json({ error: error instanceof Error ? error.message : "زمان نفر کمکی معتبر نیست." }, { status: 400 }); }
      helperRows.push(row);
    }
    if (!isSupportActivity && (previousModuleReturnDetails.length || wasteRows.length)) {
      const names=await moduleProductNames(d1,text('productName'));
      const lines = await d1.prepare(`SELECT section, item_name as itemName FROM bom_lines WHERE bom_revision_id IN (
        SELECT r.id FROM bom_revisions r JOIN products p ON p.id=r.product_id WHERE p.name IN(SELECT value FROM json_each(?))
        AND r.id=(SELECT r2.id FROM bom_revisions r2 WHERE r2.product_id=p.id ORDER BY (r2.status='active') DESC,r2.revision_no DESC LIMIT 1))`).bind(JSON.stringify(names)).all<{section:string;itemName:string}>();
      const flow=await moduleFlowOptions(d1,text('productName'),statistics?RECORD_MODE_STATISTICS:'operational',{operationalRecipe:!statistics&&!text('workOrder')});
      const modules = operationalObservation?[operationalObservation]:
        await approvedModuleContext(d1,text('productName'),flow,lines.results,statistics?RECORD_MODE_STATISTICS:'operational');
      const ownParts = moduleWasteParts(text('productName'),text('moduleName'),modules);
      const previousParts = moduleReturnParts(text("moduleName"), modules, lines.results);
      if (wasteRows.some(row => !ownParts.includes(row.part)) || previousModuleReturnDetails.some(row => !previousParts.includes(row.part))) {
        return Response.json({ error: "قطعه ضایعات یا مرجوعی با محصول و مسیر ماژول انتخاب‌شده تطابق ندارد؛ ارتباط مراحل در BOM را بررسی کنید." }, { status: 400 });
      }
    }
    const selectedContext=buildModuleContext(modulesForProduct(text('productName')),[]);
    if(['تست نشتی','تیغ و روغن','رکورد سوزن','پودر زنی فک فلزی','پودر زنی پوشر و کارتریج','چاپ قطعات','تمیزکاری'].includes(text('moduleName'))&&!selectedContext.some(row=>row.label===text('moduleName')))return Response.json({error:'این ماژول برای محصول انتخاب‌شده تعریف نشده است.'},{status:400});
    let operationDetails;
    try{operationDetails=validateModuleOperation(payload,{moduleName:isSupportActivity?'':text('moduleName'),activityName,totalCount,healthyCount,repairPendingCount},{productName:text('productName')});
      if(statistics||operationalObservation){const printedPart=resolvePrintingStatisticPart(payload.printedPart,{productName:text('productName'),moduleName:text('moduleName'),activityType,options:operationalObservation?.printingParts||printingParts});if(printedPart)operationDetails.printedPart=printedPart;}
      if(operationalObservation)Object.assign(operationDetails,{operationalObservation:true});
    }
    catch(error){return Response.json({error:error instanceof Error?error.message:'اطلاعات عملیات معتبر نیست.'},{status:400});}
    let defectiveStatements:D1PreparedStatement[]=[];
    if(defectiveCount>0){
      const plan=await forcepsDefectivePlan(d1,user,{recordId:id,productName:text('productName'),sourceId:text('defectiveSourceId'),count:defectiveCount,workDate:text('workDate')});
      operationDetails.forcepsDefect=plan.receipt;defectiveStatements=plan.statements;
    }
    const individual=!isSupportActivity&&!helperRows.length;
    const previewed=!isSupportActivity&&(payload.expectedRateIdentity!==undefined||payload.expectedRateDate!==undefined);
    const {standard,guard:rateGuard,identity}=!isSupportActivity?await workRate(d1,text('productName'),selectedRoute,workDate,individual):{};
    if(previewed&&(!identity||payload.expectedRateIdentity!==identity))return staleRateIdentity();
    if(individual&&previewed&&payload.expectedRateDate!==(standard?.effectiveFrom||''))
      return Response.json({error:'نرخ این روز تغییر کرد. پیش‌نمایش را تازه و دوباره بررسی کنید.',code:'MODULE_RATE_STALE'},{status:409});
    const moduleInsert = d1.prepare(`INSERT INTO module_records (
      id, work_date, operator_user_id, operator_name, shift, module_name, product_name, activity_type, activity_name, work_order,
      total_count, healthy_count, repaired_count, repair_pending_count, washing_count, returned_count, scrap_count, start_time, end_time,
      actual_minutes, downtime_minutes, downtime_reason, scrap_details,
      performance_min_per_hour, performance_max_per_hour, performance_state, notes, record_mode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
      id,
      workDate,
      primaryId,
      primaryName,
      text("shift") || "1",
      isSupportActivity ? activityName : text("moduleName"),
      isSupportActivity ? "" : text("productName"),
      activityType,
      isSupportActivity ? activityName : "",
      isSupportActivity ? "" : text("workOrder"),
      isSupportActivity ? 0 : totalCount,
      isSupportActivity ? 0 : healthyCount,
      isSupportActivity ? 0 : repairedCount,
      isSupportActivity ? 0 : repairPendingCount,
      isSupportActivity ? 0 : washingCount,
      isSupportActivity ? 0 : returnedCount,
      isSupportActivity ? 0 : wasteRows.reduce((sum, row) => sum + row.count, 0),
      startTime,
      endTime,
      actualMinutes,
      downtimeMinutes,
      text("downtimeReason"),
      isSupportActivity ? "[]" : encodeModuleDetails(previousModuleReturnDetails, wasteRows),
      standard?.minPerHour||0,
      standard?.maxPerHour||0,
      nextPerformanceState({activityType: isSupportActivity ? "support" : "production", helperCount: helperRows.length, minPerHour: standard?.minPerHour||0, maxPerHour: standard?.maxPerHour||0}),
      text("notes"),
      statistics ? RECORD_MODE_STATISTICS : 'operational',
    );
    let inventoryStatements: D1PreparedStatement[];
    try { inventoryStatements = isSupportActivity || statistics || operationalObservation ? [] : await staplerInventoryStatements(d1, {
      recordId: id, moduleName: text("moduleName"), productName: text("productName"), totalCount, healthyCount,
      workDate: text("workDate") || new Date().toISOString().slice(0, 10), userId: user.id, userName: user.displayName, operationalHolderItemId:text('operationalHolderItemId'),wasteRows,operationalRecipe:true,workOrder:text('workOrder'),expectedOperationalRecipeRevisionId:payload.operationalRecipeRevisionId,newOperationDetails:operationDetails,
    }); } catch (error) {
      // The plan has not run. A known shortage is safe to correct; unexpected
      // errors and failures during commit keep the operation's uncertain state.
      if (error instanceof ModuleInventoryPlanError) return Response.json({ error: error.message, issues: error.issues }, { status: error.status });
      if (error instanceof Error && (error as {code?:string}).code==='ASSEMBLY_RECIPE_PREVIEW_STALE')
        return Response.json({error:error.message,code:'MODULE_CONFLICT'},{status:409});
      throw error;
    }
    if(operationalObservation?.label==='QC قفل'){
      const plan=await planLockQc(d1,{recordId:payload.fireQcRecordId,productName:text('productName'),totalCount,workDate:text('workDate')});
      operationDetails.fireQcReference=plan.reference;inventoryStatements.push(plan.guard);
    }
    if(statistics&&!isSupportActivity&&assemblyModuleFamily(text('productName'))){
      const state=await readModuleDefinitions(d1),definition=eligibleAssemblyModules(state.modules,text('productName')).find(m=>(m.displayName||m.name)===text('moduleName'));
      if(definition)inventoryStatements=(await planModuleExecution(d1,user,{recordId:id,productName:text('productName'),moduleName:text('moduleName'),totalCount,healthyCount,repairPendingCount,workDate:text('workDate'),definitionRevisionId:text('definitionRevisionId'),referenceSources:payload.referenceSources,reusableHolderItemId:text('reusableHolderItemId'),tracePairIds:payload.tracePairIds,traceRepairPairIds:payload.traceRepairPairIds,wasteRows})).statements;
      else if(payload.inventoryPolicy==='if_available'&&text('moduleName')!=='دمونتاژ پیش تولید ماژول 1'&&!/QC|کنترل|تست|لیزر/.test(text('moduleName')))inventoryStatements=await optionalConsumptionStatements(d1,user,{recordId:id,sourceType:'module',productName:text('productName'),moduleName:text('moduleName'),activityType,totalCount,healthyCount,workDate:text('workDate'),wasteRows});
      inventoryStatements.push(...await planAssemblyMarking(d1,user,{...payload,recordId:id,productName:text('productName'),moduleName:text('moduleName'),totalCount}));
      // QC/laser have no material effect. Existing non-QC ancillary statistics keep their prior policy.
    }else if(statistics&&payload.inventoryPolicy==='if_available'&&!defectiveCount)inventoryStatements=await optionalConsumptionStatements(d1,user,{recordId:id,sourceType:'module',productName:text('productName'),moduleName:text('moduleName'),activityType,totalCount,healthyCount,workDate:text('workDate'),wasteRows});
    await operation.commit([...(rateGuard?[rateGuard]:[]),...(requestKey ? [d1.prepare("INSERT INTO module_request_keys (request_key,payload_hash,user_id,record_id) VALUES (?,?,?,?)").bind(requestKey,payloadHash,user.id,id)] : []), ...defectiveStatements.slice(0,2), moduleInsert, d1.prepare("INSERT INTO record_operation_details (record_id,record_type,details_json) VALUES (?,'module',?)").bind(id, JSON.stringify(operationDetails)), ...defectiveStatements.slice(2), ...helperRows.map(row => d1.prepare(`INSERT INTO module_record_helpers
      (id, module_record_id, personnel_id, name_snapshot, start_time, end_time, downtime_minutes, actual_minutes, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(crypto.randomUUID(), id, row.personnelId, row.name, row.startTime, row.endTime, row.downtimeMinutes, row.actualMinutes, user.id)), ...inventoryStatements, ...(statistics ? [d1.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name) VALUES(?,'production','create_statistics','module',?,'ثبت آمار مستقل ماژول',?,?,?)").bind(crypto.randomUUID(),id,JSON.stringify({productName:text('productName'),moduleName:text('moduleName'),activityType,totalCount,healthyCount,workDate:text('workDate'),recordMode:RECORD_MODE_STATISTICS}),user.id,user.displayName)] : operationalObservation ? [] : [d1.prepare("DELETE FROM module_inventory_guards")])], { id });

    const record = await d1.prepare("SELECT * FROM module_records WHERE id = ?").bind(id).first();
    return Response.json({ record:record?{...record,consumption:await readConsumption(d1,id)}:record }, { status: 201 });
    }, async result => {const record=await d1.prepare("SELECT * FROM module_records WHERE id = ?").bind(result.id).first();return Response.json({record:record?{...record,consumption:await readConsumption(d1,result.id)}:record,replayed:true});},
    'ثبت انجام نشد. فهرست را تازه کنید و محصول، مرحله، نرخ روز کار، موجودی و خروجی مرتبط را بررسی کنید.');
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof AssemblyModuleError)return Response.json({error:error.message,code:error.code,...error.details},{status:error.status});
    if(error instanceof ModuleInventoryPlanError)return Response.json({error:error.message,issues:error.issues},{status:error.status});
    if(error instanceof Error&&/ASSEMBLY_DEFINITION_CONFLICT|ASSEMBLY_EXECUTION_CONFLICT|ASSEMBLY_TRACE_CONFLICT|ASSEMBLY_RECIPE_CONFLICT/.test(error.message))return Response.json({error:'تعریف، موجودی یا هویت قطعه همزمان تغییر کرد؛ پیش‌نویس را نگه دارید و فهرست را تازه کنید.',code:'MODULE_CONFLICT'},{status:409});
    if(error instanceof ProductionRevisionError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&/PRODUCTION_REVISION_CONFLICT/.test(error.message))return Response.json({error:"سابقه یا موجودی هم‌زمان تغییر کرده است؛ فهرست را تازه کنید. ویرایش ذخیره نشد."},{status:409});
    const operationError = operationErrorResponse(error); if (operationError) return operationError;
    if(error instanceof Error&&'status' in error&&typeof error.status==='number')return Response.json({error:error.message},{status:error.status});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات را ندارید." }, { status: 403 });
    return Response.json(
      { error: runtimeSchemaErrorMessage(error, "خطا در ثبت فرم") },
      { status: 500 },
    );
  }
}

async function resetModuleRecords(suppliedKey: string | null) {
  try {
    const resetKey = (env as unknown as { BPA_RESET_KEY?: string }).BPA_RESET_KEY;

    if (!resetKey || suppliedKey !== resetKey) {
      return Response.json({ error: "دسترسی به پاک‌سازی داده‌ها مجاز نیست." }, { status: 403 });
    }

    const d1 = getRuntimeD1();
    const before = await d1.prepare("SELECT COUNT(*) AS count FROM module_records").first<{ count: number }>();
    const directSchema=await d1.prepare("SELECT 1 FROM sqlite_master WHERE name='assembly_module_receipts'").first();
    if(directSchema&&(await d1.prepare('SELECT 1 FROM assembly_module_receipts LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_trace_pairs LIMIT 1').first()||await d1.prepare('SELECT 1 FROM assembly_module_brand_marks LIMIT 1').first()))return Response.json({error:'ثبت دارای رسید مصرف یا ردیابی ماژول است؛ پاک‌سازی مستقیم مجاز نیست.'},{status:409});
    const linked = await d1.prepare("SELECT COUNT(*) as total FROM inventory_movements WHERE reference_no IN (SELECT id FROM module_records)").first<{total:number}>();
    if (Number(linked?.total)) return Response.json({error:"رکورد ماژول به گردش انبار متصل است؛ پاک‌سازی مستقیم مجاز نیست."}, {status:409});
    if(directSchema){
      const blocked="EXISTS(SELECT 1 FROM assembly_module_receipts) OR EXISTS(SELECT 1 FROM assembly_module_trace_pairs) OR EXISTS(SELECT 1 FROM assembly_module_brand_marks) OR EXISTS(SELECT 1 FROM inventory_movements WHERE reference_no IN(SELECT id FROM module_records))";
      try{await d1.batch([d1.prepare(`SELECT CASE WHEN NOT(${blocked}) THEN 1 ELSE json('ASSEMBLY_MODULE_RESET_CONFLICT') END`),d1.prepare('DELETE FROM module_records')]);}
      catch(error){if((await d1.prepare(`SELECT ${blocked} AS blocked`).first<{blocked:number}>())?.blocked)return Response.json({error:'ثبت دارای رسید مصرف یا ردیابی ماژول است؛ پاک‌سازی مستقیم مجاز نیست.'},{status:409});throw error;}
    }else await d1.prepare("DELETE FROM module_records").run();

    return Response.json({ deletedCount: Number(before?.count ?? 0) });
  } catch (error) {
    if(error instanceof Error&&error.message.includes('ASSEMBLY_MODULE_RESET_CONFLICT'))return Response.json({error:'ثبت دارای رسید مصرف یا ردیابی ماژول است؛ پاک‌سازی مستقیم مجاز نیست.'},{status:409});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    return Response.json(
      { error: runtimeSchemaErrorMessage(error, "خطا در پاک‌سازی داده‌های آزمایشی") },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  return resetModuleRecords(request.headers.get("x-bpa-reset-key"));
}
