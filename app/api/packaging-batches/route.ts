/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
import {physicalPackagingCustody,physicalPackagingCustodyFence} from '../../lib/packaging-custody.mjs';
import {inputNumber} from '../../lib/locale-format.mjs';
import {inheritedPackagingLot} from '../../lib/packaging-lot.mjs';
import {warehouseActionScope} from "../../../db/warehouse-access";
import {PHYSICAL_PACKAGING_VERSION,newPhysicalPackagingRequirements,packagingFreeStockGuard,validateDeferredPackagingLines} from '../../lib/physical-packaging-policy.mjs';
import {cartonStageInsert} from '../../lib/physical-packaging.mjs';
import { beginOperation, operationErrorResponse } from "../../lib/operation-guard.mjs";
import { calculatePackagingConsumption, PackagingInputError, packagingUnit, packagingMaterialKind } from "../../lib/packaging-consumption.mjs";
import {qcStockMovementGuard,qcMovementErrorResponse,ensureQcReceiptSchema,qcReceiptAllowedSql,effectiveQcStatusSql} from '../../lib/qc-receipt-policy.mjs';
import {STAPLER_PACKAGING_RULE_SOURCE} from '../../lib/stapler-packaging-rules.mjs';
import {readLabelHandoff,calculateHandoffLabelQuantity} from '../../lib/assembly-label-handoff.mjs';
import {isAuthenticityBomLine} from '../../lib/bom-authenticity-policy.mjs';
import { getD1 } from "../../../db";
import { stockTransactionGuard, isStockTransactionConflict } from "../../lib/stock-transaction-guard.mjs";
import { requireRolePermission, requireSessionUser, hasRolePermission } from "../../../db/auth";
import { hemoclipIdentities } from "../../lib/hemoclip-identities.mjs";

type ConsumptionInput = { bomLineId?: unknown; inventoryItemId?: unknown; quantity?: unknown };
type PackagingBomLine = {
  id: string; bomRevisionId: string; section: string; itemName: string; itemCode: string;
  catalogItemId: string; catalogCode: string; catalogName: string; quantity: string; unit: string;
  notes: string; el009LinePolicy?: string; allowedCatalogIds?: string[]; ruleSource?: string;
};

function amount(value: unknown) {
  return Math.round((Number(value) || 0) * 1000) / 1000;
}



async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS packaging_batches (
      id TEXT PRIMARY KEY NOT NULL, batch_no TEXT NOT NULL UNIQUE, source_release_id TEXT NOT NULL,
      source_workflow_record_id TEXT NOT NULL, source_inventory_item_id TEXT NOT NULL,
      product_name TEXT NOT NULL, bom_revision_id TEXT NOT NULL, bom_revision_no INTEGER NOT NULL,
      source_lot TEXT NOT NULL, final_lot TEXT NOT NULL, packed_qty INTEGER NOT NULL,
      scrap_qty INTEGER NOT NULL DEFAULT 0, returned_to_assembly_qty INTEGER NOT NULL DEFAULT 0, packaging_counter TEXT NOT NULL DEFAULT '', delivered_qty INTEGER NOT NULL DEFAULT 0,
      box_consumed_qty INTEGER NOT NULL DEFAULT 0, box_scrap_qty INTEGER NOT NULL DEFAULT 0,
      carton_consumed_qty INTEGER NOT NULL DEFAULT 0, carton_scrap_qty INTEGER NOT NULL DEFAULT 0,
      discrepancy_qty INTEGER NOT NULL DEFAULT 0, packaging_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_final_qc', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS packaging_consumptions (
      id TEXT PRIMARY KEY NOT NULL, packaging_batch_id TEXT NOT NULL, bom_line_id TEXT NOT NULL,
      inventory_item_id TEXT NOT NULL, item_name TEXT NOT NULL, lot_number TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL, quantity REAL NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_packaging_batches_source_created ON packaging_batches(source_release_id, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_packaging_batches_status_created ON packaging_batches(status, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_packaging_consumptions_batch ON packaging_consumptions(packaging_batch_id)"),
  ]);
  const columns = await d1.prepare("PRAGMA table_info(packaging_batches)").all<{ name: string }>();
  const additions = [
    ["returned_to_assembly_qty", "ALTER TABLE packaging_batches ADD COLUMN returned_to_assembly_qty INTEGER NOT NULL DEFAULT 0"],
    ["packaging_counter", "ALTER TABLE packaging_batches ADD COLUMN packaging_counter TEXT NOT NULL DEFAULT ''"],
    ["delivered_qty", "ALTER TABLE packaging_batches ADD COLUMN delivered_qty INTEGER NOT NULL DEFAULT 0"],
    ["box_consumed_qty", "ALTER TABLE packaging_batches ADD COLUMN box_consumed_qty INTEGER NOT NULL DEFAULT 0"],
    ["box_scrap_qty", "ALTER TABLE packaging_batches ADD COLUMN box_scrap_qty INTEGER NOT NULL DEFAULT 0"],
    ["carton_consumed_qty", "ALTER TABLE packaging_batches ADD COLUMN carton_consumed_qty INTEGER NOT NULL DEFAULT 0"],
    ["carton_scrap_qty", "ALTER TABLE packaging_batches ADD COLUMN carton_scrap_qty INTEGER NOT NULL DEFAULT 0"],
    ["discrepancy_qty", "ALTER TABLE packaging_batches ADD COLUMN discrepancy_qty INTEGER NOT NULL DEFAULT 0"],
  ] as const;
  const missing = additions.filter(([name]) => !columns.results.some((column) => column.name === name));
  if (missing.length) await d1.batch(missing.map(([, sql]) => d1.prepare(sql)));
  await ensureQcReceiptSchema(d1);
  await d1.prepare(`CREATE TABLE IF NOT EXISTS packaging_receipts (source_release_id TEXT PRIMARY KEY NOT NULL, declared_qty INTEGER NOT NULL, received_qty INTEGER NOT NULL, discrepancy_reason TEXT NOT NULL DEFAULT '', received_by_user_id TEXT NOT NULL, received_by_name TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`).run();
  return d1;
}

type OutputCatalog = { id: string; code: string; name: string; base_unit: string };

// A production order and its frozen BOM can identify a catalogue item even when
// the release keeps the older product display name. Competing identities fail closed.
const clipProductPins = hemoclipIdentities.map(clip=>
  `('${clip.productId}','${clip.legacyProductCode}','${clip.finalCode}','${clip.catalogItemId}')`).join(',');
const outputCatalogSql = `
  WITH release AS (
    SELECT q.item_name,q.unit,q.source_record_id FROM quality_releases q
    WHERE q.id=? AND q.source_type='production' AND q.unit='عدد'
  ), product_pin AS (
    SELECT p.id,p.code,p.name,r.id AS bom_id,r.revision_no,f.work_order_code,f.plan_id
    FROM release q
    JOIN workflow_records f ON f.id=q.source_record_id AND f.form_type='production'
      AND f.record_mode='operational' AND f.product_name=q.item_name
    JOIN bom_revisions r ON r.id=f.bom_revision_id AND r.revision_no=f.bom_revision_no
    JOIN products p ON p.id=r.product_id AND p.name=f.product_name AND p.is_active=1 AND p.code<>''
  ), provenance AS (
    SELECT p.code FROM product_pin p
    JOIN production_orders o ON o.order_code=p.work_order_code AND o.plan_id=p.plan_id
      AND o.product_name=p.name AND (o.bom_revision_id=p.bom_id AND o.bom_revision_no=p.revision_no
        OR EXISTS(SELECT 1 FROM bom_plan_cutovers c WHERE c.scope='order' AND c.entity_id=o.id AND c.source_revision_id=p.bom_id))
  ), clip_ids(product_id,legacy_code,final_code,component_id) AS (VALUES ${clipProductPins}),
  clip_product AS (
    SELECT h.* FROM clip_ids h JOIN product_pin p ON p.id=h.product_id AND p.code IN (h.legacy_code,h.final_code)
  ), linked_finished_clip AS (
    SELECT e.catalog_item_id FROM catalog_identity_events e JOIN clip_product h ON h.product_id=e.product_id
    WHERE e.revision=(SELECT MAX(prior.revision) FROM catalog_identity_events prior WHERE prior.catalog_item_id=e.catalog_item_id)
  ), candidates AS (
    SELECT c.id,c.code,c.name,c.base_unit FROM inventory_catalog c JOIN release q ON c.name=q.item_name
      WHERE c.is_active=1 AND c.base_unit=q.unit
    UNION
    SELECT c.id,c.code,c.name,c.base_unit FROM inventory_catalog c JOIN provenance p ON upper(c.code)=upper(p.code)
      WHERE c.is_active=1
  )
  SELECT * FROM candidates c
  WHERE NOT EXISTS(SELECT 1 FROM clip_product h WHERE c.id=h.component_id)
    AND (NOT EXISTS(SELECT 1 FROM linked_finished_clip)
      OR ((SELECT COUNT(*) FROM linked_finished_clip)=1 AND EXISTS(
        SELECT 1 FROM linked_finished_clip link JOIN candidates approved ON approved.id=link.catalog_item_id
        JOIN release q ON q.item_name=approved.name AND q.unit=approved.base_unit
        WHERE NOT EXISTS(SELECT 1 FROM clip_product h WHERE approved.id=h.component_id)
      )))
`;
const outputCatalog = (db: D1Database, releaseId: string) =>
  db.prepare(outputCatalogSql).bind(releaseId).all<OutputCatalog>();
const outputCatalogFence = (db: D1Database, releaseId: string, catalog: OutputCatalog) =>
  db.prepare(`SELECT CASE WHEN COUNT(*)=1 AND MAX(id=? AND code=? AND name=? AND base_unit=?)=1
    THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END FROM (${outputCatalogSql})`)
    .bind(catalog.id,catalog.code,catalog.name,catalog.base_unit,releaseId);

async function loadData(d1: D1Database, canReceive=false) {
  // Packaging operators need actual choices for their own workflow even when
  // general warehouse stock navigation is denied. This projection grants no
  // warehouse operation or visibility outside the active packaging warehouse.
  const packagingItems=await d1.prepare(`SELECT i.id,i.warehouse_id as warehouseId,i.catalog_item_id as catalogItemId,
    i.item_name as itemName,i.unit,i.lot_number as lotNumber,i.current_qty as currentQty,
    w.code as warehouseCode,w.name as warehouseName,COALESCE(c.code,'') as catalogCode,COALESCE(c.name,'') as catalogName
    FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
    LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
    WHERE w.code='WH-PACK' AND w.is_active=1 AND (COALESCE(i.catalog_item_id,'')='' OR c.is_active=1)
    ORDER BY i.item_name,i.lot_number,i.id`).all<{itemName:string;catalogItemId:string;catalogCode:string;catalogName:string}>();
  const sources = await d1.prepare(`SELECT q.id, q.release_no as releaseNo, q.source_record_id as sourceWorkflowRecordId,
    q.item_name as productName, q.quantity, q.quantity as declaredQty, (SELECT received_qty FROM packaging_receipts WHERE source_release_id=q.id) as receivedQty, (SELECT discrepancy_reason FROM packaging_receipts WHERE source_release_id=q.id) as discrepancyReason, q.received_by_name as receivedByName, q.lot_number as lotNumber, q.received_at as receivedAt,
    w.id as warehouseId, w.name as warehouseName,
    wf.bom_revision_id as bomRevisionId, wf.bom_revision_no as bomRevisionNo,
    (SELECT details_json FROM record_operation_details WHERE record_id=wf.id AND record_type='production') as operationDetails,
    sourceProduct.id as productId,sourceProduct.code as productCode,
    (SELECT i.id FROM inventory_items i WHERE i.warehouse_id = q.target_warehouse_id
      AND i.item_name = q.item_name AND i.lot_number = q.lot_number LIMIT 1) as sourceInventoryItemId,
    COALESCE((SELECT i.current_qty FROM inventory_items i WHERE i.warehouse_id = q.target_warehouse_id
      AND i.item_name = q.item_name AND i.lot_number = q.lot_number LIMIT 1), 0) as currentQty,
    COALESCE((SELECT received_qty FROM packaging_receipts WHERE source_release_id=q.id),q.quantity) - COALESCE((SELECT SUM(pb.packed_qty + pb.scrap_qty + pb.returned_to_assembly_qty) FROM packaging_batches pb WHERE pb.source_release_id = q.id), 0) as remainingReleaseQty
    FROM quality_releases q JOIN warehouses w ON w.id = q.target_warehouse_id
    JOIN workflow_records wf ON wf.id = q.source_record_id
    LEFT JOIN bom_revisions sourceBom ON sourceBom.id=wf.bom_revision_id LEFT JOIN products sourceProduct ON sourceProduct.id=sourceBom.product_id
    WHERE q.source_type = 'production' AND q.status = 'received' AND w.code IN ('WH-PACK','PACKING')
    ORDER BY q.received_at DESC`).all();
  const batches = await d1.prepare(`SELECT b.id, b.batch_no as batchNo, b.source_release_id as sourceReleaseId,
    b.product_name as productName, b.bom_revision_id as bomRevisionId, b.bom_revision_no as bomRevisionNo,
    b.source_lot as sourceLot, b.final_lot as finalLot, b.packed_qty as packedQty, b.scrap_qty as scrapQty,
    b.returned_to_assembly_qty as returnedToAssemblyQty,
    b.packaging_counter as packagingCounter, b.delivered_qty as deliveredQty, b.box_consumed_qty as boxConsumedQty,
    b.box_scrap_qty as boxScrapQty, b.carton_consumed_qty as cartonConsumedQty,
    b.carton_scrap_qty as cartonScrapQty, b.discrepancy_qty as discrepancyQty,
    b.packaging_date as packagingDate, COALESCE((SELECT q.status FROM quality_releases q
      WHERE q.source_type = 'packaging' AND q.source_record_id = b.id LIMIT 1), b.status) as status,
    b.notes, b.created_by_name as createdByName, b.created_at as createdAt
    FROM packaging_batches b WHERE b.source_release_id NOT LIKE 'ready-stock:%' ORDER BY b.created_at DESC LIMIT 200`).all<Record<string, unknown>>();
  const authenticityBatches = await d1.prepare(`SELECT b.id, b.batch_no as batchNo, b.product_name as productName, b.final_lot as finalLot,
    b.packed_qty as packedQty, b.packaging_date as packagingDate, b.created_at as createdAt
    FROM packaging_batches b WHERE b.source_release_id NOT LIKE 'ready-stock:%' ORDER BY b.created_at DESC LIMIT 5000`).all<Record<string, unknown>>();
  const consumptions = await d1.prepare(`SELECT id, packaging_batch_id as packagingBatchId, bom_line_id as bomLineId,
    inventory_item_id as inventoryItemId, item_name as itemName, lot_number as lotNumber, unit, quantity
    FROM packaging_consumptions ORDER BY created_at`).all<Record<string, unknown>>();
  const grouped = new Map<string, Record<string, unknown>[]>();
  for (const row of consumptions.results) grouped.set(String(row.packagingBatchId), [...(grouped.get(String(row.packagingBatchId)) || []), row]);
  const pendingReceipts=await d1.prepare(`SELECT q.id,q.release_no as releaseNo,q.item_name as productName,q.quantity as declaredQty,q.lot_number as lotNumber,q.created_at as createdAt,wf.bom_revision_id as bomRevisionId,wf.bom_revision_no as bomRevisionNo,${effectiveQcStatusSql('q')} as qcStatus,CASE WHEN ${qcReceiptAllowedSql('q')} OR q.status='received' THEN 1 ELSE 0 END as canReceive FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id JOIN workflow_records wf ON wf.id=q.source_record_id WHERE q.source_type='production' AND w.code IN ('WH-PACK','PACKING') AND w.is_active=1 AND NOT EXISTS(SELECT 1 FROM packaging_receipts r WHERE r.source_release_id=q.id) AND (${qcReceiptAllowedSql('q')} OR q.status='received') ORDER BY q.created_at DESC`).all();
  return { flowVersion:PHYSICAL_PACKAGING_VERSION,canRecord:canReceive,pendingReceipts:pendingReceipts.results.map((row:Record<string,unknown>)=>({...row,canReceive:canReceive && Boolean(row.canReceive)})), packagingItems:packagingItems.results.filter(item=>!isAuthenticityBomLine(item)), sources: sources.results.map((source:Record<string,unknown>)=>{const {operationDetails,...row}=source;return {...row,labelHandoff:readLabelHandoff(operationDetails)};}), batches: batches.results.map((batch) => ({ ...batch, consumptions: grouped.get(String(batch.id)) || [] })), authenticityBatches: authenticityBatches.results };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "packaging", "view")) return Response.json({ error: "مشاهده بچ‌های بسته‌بندی برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = await ensureSchema();
    return Response.json(await loadData(d1,await hasRolePermission(user,'packaging','record') && await hasRolePermission(user,'packaging:batches','record') && Boolean(await physicalPackagingCustody(d1,user.id))));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت بچ‌های بسته‌بندی انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "packaging", "record");
    await requireRolePermission(user, "packaging:batches", "record");
    const payload = await request.json() as Record<string, unknown>;
    const d1=await ensureSchema();
    if(!await physicalPackagingCustody(d1,user.id))return Response.json({error:'مجوز مسئولیت انبار بسته‌بندی فعال نیست.'},{status:403});
    if(payload.action==='receive')return await receivePackaging(d1,request,user,payload);
    const operation=await beginOperation(d1,request,user.id,'packaging:create',payload);
    return await operation.run(async()=>{
    const sourceReleaseId = String(payload.sourceReleaseId || "").trim();
    const packagingDate = String(payload.packagingDate || "").trim();
    const packedQty = inputNumber(payload.packedQty);
    const returnedToAssemblyQty = inputNumber(payload.returnedToAssemblyQty ?? 0);
    if (!Number.isSafeInteger(packedQty) || packedQty <= 0 || !Number.isSafeInteger(returnedToAssemblyQty) || returnedToAssemblyQty < 0) return Response.json({error:"تعداد بسته‌بندی و مرجوعی به مونتاژ باید عدد صحیح معتبر باشد."},{status:400});
    if (inputNumber(payload.scrapQty || 0) !== 0) return Response.json({error:"ثبت ضایعات بسته‌بندی جدید غیرفعال است؛ تعداد شمارش‌شده را در مرجوعی به مونتاژ وارد کنید."},{status:400});
    const scrapQty = 0;
    const deliveredQty = inputNumber(payload.deliveredQty ?? packedQty + returnedToAssemblyQty);
    if (!Number.isSafeInteger(deliveredQty) || deliveredQty < 0) return Response.json({error:"تعداد تحویلی باید عدد صحیح نامنفی باشد."},{status:400});
    const discrepancyQty = deliveredQty - packedQty - returnedToAssemblyQty;
    const boxScrapQty=inputNumber(payload.boxScrapQty || 0),cartonScrapQty=inputNumber(payload.cartonScrapQty || 0);
    if([payload.boxScrapQty,payload.cartonScrapQty].some(value=>typeof value==='boolean') || !Number.isSafeInteger(boxScrapQty) || boxScrapQty<0 || !Number.isSafeInteger(cartonScrapQty) || cartonScrapQty<0)
      return Response.json({error:'تعداد ضایعات جعبه و کارتن باید عدد صحیح نامنفی باشد.'},{status:400});
    const inputConsumptions = Array.isArray(payload.consumptions) ? payload.consumptions as ConsumptionInput[] : [];
    if (!sourceReleaseId || !packagingDate || packedQty <= 0) return Response.json({ error: "بچ مونتاژ، تاریخ، Lot نهایی و تعداد بسته‌بندی الزامی است." }, { status: 400 });
    if(payload.flowVersion!==PHYSICAL_PACKAGING_VERSION)return Response.json({error:"فرم بسته‌بندی تغییر کرده است؛ صفحه را تازه کنید."},{status:409});
    if(cartonScrapQty)return Response.json({error:"مصرف و ضایعات کارتن در مرحله قوام‌زاده ثبت می‌شود."},{status:400});
    const source = await d1.prepare(`SELECT q.id, q.release_no as releaseNo, q.source_record_id as sourceWorkflowRecordId,
      q.item_name as productName, q.quantity, q.quantity as declaredQty, (SELECT received_qty FROM packaging_receipts WHERE source_release_id=q.id) as receivedQty, (SELECT discrepancy_reason FROM packaging_receipts WHERE source_release_id=q.id) as discrepancyReason, q.received_by_name as receivedByName, q.lot_number as sourceLot, q.target_warehouse_id as warehouseId,
      wf.bom_revision_id as bomRevisionId, wf.bom_revision_no as bomRevisionNo,
      (SELECT details_json FROM record_operation_details WHERE record_id=wf.id AND record_type='production') as operationDetails,
      sourceProduct.id as productId,sourceProduct.code as productCode,
      (SELECT i.id FROM inventory_items i WHERE i.warehouse_id = q.target_warehouse_id AND i.item_name = q.item_name AND i.lot_number = q.lot_number LIMIT 1) as sourceInventoryItemId,
      COALESCE((SELECT i.current_qty FROM inventory_items i WHERE i.warehouse_id = q.target_warehouse_id AND i.item_name = q.item_name AND i.lot_number = q.lot_number LIMIT 1), 0) as currentQty,
      COALESCE((SELECT received_qty FROM packaging_receipts WHERE source_release_id=q.id),q.quantity) - COALESCE((SELECT SUM(pb.packed_qty + pb.scrap_qty + pb.returned_to_assembly_qty) FROM packaging_batches pb WHERE pb.source_release_id = q.id), 0) as remainingReleaseQty
      FROM quality_releases q JOIN warehouses w ON w.id = q.target_warehouse_id
      JOIN workflow_records wf ON wf.id = q.source_record_id
      LEFT JOIN bom_revisions sourceBom ON sourceBom.id=wf.bom_revision_id LEFT JOIN products sourceProduct ON sourceProduct.id=sourceBom.product_id
      WHERE q.id = ? AND q.source_type = 'production' AND q.status = 'received' AND w.code IN ('WH-PACK','PACKING') LIMIT 1`)
      .bind(sourceReleaseId).first<{ id: string; releaseNo: string; sourceWorkflowRecordId: string; productName: string; productId:string;productCode:string; quantity: number; receivedQty:number|null; sourceLot: string; warehouseId: string; bomRevisionId: string; bomRevisionNo: number; sourceInventoryItemId: string; currentQty: number; remainingReleaseQty: number; operationDetails:string; labelHandoff?:ReturnType<typeof readLabelHandoff> }>();
    if(source && source.receivedQty==null)return Response.json({error:"این بچ سابقه دریافت شمارش‌شدهٔ بسته‌بندی ندارد؛ پیش از بسته‌بندی، دریافت واقعی و مغایرت با تولید تعیین تکلیف شود."},{status:409});
    const inputQty = packedQty + returnedToAssemblyQty;
    if (!Number.isSafeInteger(inputQty)) return Response.json({error:"مجموع تعداد بسته‌بندی و مرجوعی نامعتبر است."},{status:400});
    if (!source?.sourceInventoryItemId || inputQty > Number(source.currentQty) || inputQty > Number(source.remainingReleaseQty)) return Response.json({ error: "موجودی یا مانده بچ مونتاژ برای این تعداد بسته‌بندی کافی نیست." }, { status: 400 });
    const lotReview=inheritedPackagingLot(source.sourceLot,payload.finalLot);
    if(lotReview.error)return Response.json({error:lotReview.error},{status:400});
    const finalLot=lotReview.lot;
    const labelHandoff=readLabelHandoff(source.operationDetails);source.labelHandoff=labelHandoff;
    const sourceItem = await d1.prepare("SELECT unit,catalog_item_id as catalogItemId FROM inventory_items WHERE id=?").bind(source.sourceInventoryItemId).first<{unit:string;catalogItemId:string}>();
    if (!sourceItem || packagingUnit(sourceItem.unit) !== 'عدد') return Response.json({error:"واحد محصول مبدأ برای ثبت تعداد بسته‌بندی و مرجوعی باید عدد باشد."},{status:400});
    const destinations=await d1.prepare("SELECT id,code FROM warehouses WHERE is_active=1 AND (code IN ('WH-FP','WH-FIN') OR warehouse_type='finished')").all<{id:string;code:string}>();
    const explicit=destinations.results.find(row=>row.code==='WH-FP');
    const finalWarehouse=explicit || (destinations.results.length===1?destinations.results[0]:null);
    if (!finalWarehouse) return Response.json({ error: "انبار محصول نهایی فعال تعریف نشده است." }, { status: 400 });
    const outputs=await outputCatalog(d1,source.id);
    if(outputs.results.length!==1||outputs.results[0].base_unit!=='عدد')return Response.json({error:"نگاشت یکتای محصول نهایی در مرجع کالا مشخص نیست؛ پیش از مصرف، مرجع محصول را تکمیل کنید."},{status:409});
    const output=outputs.results[0];
    const sourceItems=await d1.prepare('SELECT id,unit,catalog_item_id AS catalogItemId FROM inventory_items WHERE warehouse_id=? AND lot_number=? AND (item_name=? OR catalog_item_id=?)').bind(source.warehouseId,source.sourceLot,source.productName,output.id).all<{id:string;unit:string;catalogItemId:string}>();
    if(sourceItems.results.length!==1 || sourceItems.results[0].id!==source.sourceInventoryItemId || sourceItems.results[0].catalogItemId!==output.id || sourceItems.results[0].unit!=='عدد')return Response.json({error:'هویت یکتای موجودی محصول و لات با کالای مرجع تطبیق ندارد.'},{status:409});
    const custody=await physicalPackagingCustody(d1,user.id,source.warehouseId);
    if(!custody || !await warehouseActionScope(d1,user,source.warehouseId,'record'))return Response.json({error:'ثبت بسته‌بندی فقط در انبار فعال با مجوز مسئولیت بسته‌بندی مجاز است.'},{status:403});
    const materialsWarehouse=await d1.prepare("SELECT id FROM warehouses WHERE code='WH-PACK' AND is_active=1").first<{id:string}>();
    const materialsCustody=materialsWarehouse ? await physicalPackagingCustody(d1,user.id,materialsWarehouse.id) : null;
    if(!materialsWarehouse || !materialsCustody || !await warehouseActionScope(d1,user,materialsWarehouse.id,'record'))return Response.json({error:'مجوز انبار اقلام بسته‌بندی فعال نیست.'},{status:403});
    const assemblyWarehouse = returnedToAssemblyQty > 0 ? await d1.prepare("SELECT id FROM warehouses WHERE code = 'WH-ASSEMBLY' AND is_active = 1 LIMIT 1").first<{ id: string }>() : null;
    if (returnedToAssemblyQty > 0 && !assemblyWarehouse) return Response.json({error:"انبار مونتاژ فعال برای دریافت مرجوعی تعریف نشده است."},{status:400});
    const bomColumns = await d1.prepare("PRAGMA table_info(bom_lines)").all<{name:string}>();
    const catalogColumn = bomColumns.results.some(row=>row.name==='catalog_item_id') ? 'b.catalog_item_id' : "''";
    const bomSnapshotSql = `SELECT json_group_array(json_object(
      'id',id,'bomRevisionId',bomRevisionId,'section',section,'itemName',itemName,'itemCode',itemCode,'catalogItemId',catalogItemId,
      'catalogCode',catalogCode,'catalogName',catalogName,'quantity',quantity,'unit',unit,'notes',notes,'el009LinePolicy',el009LinePolicy))
      FROM (SELECT b.id,b.bom_revision_id AS bomRevisionId,b.section,b.item_name AS itemName,b.item_code AS itemCode,
        ${catalogColumn} AS catalogItemId,c.code AS catalogCode,c.name AS catalogName,b.quantity,b.unit,b.notes,lp.policy AS el009LinePolicy
        FROM bom_lines b LEFT JOIN inventory_catalog c ON c.id=${catalogColumn}
        LEFT JOIN el009_line_policy lp ON lp.line_id=b.id WHERE b.bom_revision_id=? ORDER BY b.id)`;
    const bomSnapshot = (await d1.prepare(`SELECT (${bomSnapshotSql}) AS snapshot`).bind(source.bomRevisionId).first<{snapshot:string}>())?.snapshot || '[]';
    const split = newPhysicalPackagingRequirements(JSON.parse(bomSnapshot) as PackagingBomLine[]);
    if(inputConsumptions.some(input=>split.authenticityExcludedBomLineIds.includes(String(input.bomLineId || ''))))
      return Response.json({error:'برچسب اصالت از ثبت تازهٔ بسته‌بندی برداشته شده است؛ فرم را تازه کنید.'},{status:409});
    if(!split.carton.some(line=>packagingMaterialKind(line)==='carton'))return Response.json({error:'ردیف واقعی کارتن در BOM این محصول مشخص نیست؛ مرجع محصول را پیش از مصرف تکمیل کنید.'},{status:409});
    const requiredPackagingLines = split.product;
    if (!requiredPackagingLines.length && !split.authenticityExcludedBomLineIds.length) return Response.json({ error: "برای BOM این محصول هیچ قلم بسته‌بندی تعریف نشده است." }, { status: 400 });
    const calculated = calculatePackagingConsumption(requiredPackagingLines, packedQty);
    const handoffCatalog=await d1.prepare('SELECT id,code,name,base_unit as baseUnit,is_active as isActive FROM inventory_catalog WHERE is_active=1').all<{id:string;code:string;baseUnit:string}>();
    try{split.carton=validateDeferredPackagingLines(split.carton,packedQty,handoffCatalog.results,source.productName);}catch(error){return Response.json({error:error instanceof Error?error.message:'تعریف مرحله کارتن معتبر نیست.'},{status:409});}
    const bomById = new Map(requiredPackagingLines.map((line) => [line.id, line]));
    const selected: Array<{ bom: { id: string; section: string; itemName: string; itemCode: string; unit: string; quantity:string; el009LinePolicy?:string; allowedCatalogIds?:string[] }; item: { id: string; itemName: string; unit: string; lotNumber: string; currentQty: number; catalogItemId:string; catalogCode:string; catalogName:string }; quantity: number; basis?:unknown }> = [];
    const seenLines = new Set<string>();
    for (const input of inputConsumptions) {
      const bom = bomById.get(String(input.bomLineId || ""));
      if (!bom || !requiredPackagingLines.some(line=>line.id===bom.id) || seenLines.has(bom.id)) return Response.json({error:"ردیف مصرف بسته‌بندی نامعتبر یا تکراری است."},{status:400});
      seenLines.add(bom.id);
      const labelRequirement=!packagingMaterialKind(bom)?calculateHandoffLabelQuantity(bom,packedQty,handoffCatalog.results,source.productName):null;
      const quantity = labelRequirement?.quantity ?? calculated.quantities[bom.id] ?? amount(input.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) return Response.json({error:`مقدار مصرف «${bom.itemName}» معتبر نیست.`},{status:400});
      const item = await d1.prepare(`SELECT i.id, i.item_name as itemName, i.unit, i.lot_number as lotNumber, i.current_qty as currentQty
        FROM inventory_items i JOIN warehouses w ON w.id = i.warehouse_id
        WHERE i.id = ? AND i.warehouse_id = ? AND w.code = 'WH-PACK'`).bind(String(input.inventoryItemId || ""), materialsWarehouse.id)
        .first<{ id: string; itemName: string; unit: string; lotNumber: string; currentQty: number }>();
      if (!item || item.id === source.sourceInventoryItemId || quantity > Number(item.currentQty)) return Response.json({ error: `موجودی قلم بسته‌بندی «${bom.itemName}» کافی یا معتبر نیست.` }, { status: 400 });
      const identity = await d1.prepare(`SELECT i.catalog_item_id as catalogItemId, c.code as itemCode,c.name as catalogName,c.is_active as catalogActive FROM inventory_items i LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=?`).bind(item.id).first<{catalogItemId:string;itemCode:string;catalogName:string;catalogActive:number}>();
      if(identity&&isAuthenticityBomLine({...identity,itemName:item.itemName}))return Response.json({error:'برچسب اصالت برای مصرف تازهٔ بسته‌بندی قابل انتخاب نیست.'},{status:400});
      const identityMatches = bom.allowedCatalogIds ? Boolean(identity?.catalogActive && bom.allowedCatalogIds.includes(identity.catalogItemId)) : bom.catalogItemId ? identity?.catalogItemId === bom.catalogItemId : bom.itemCode ? identity?.itemCode === bom.itemCode : item.itemName.trim() === bom.itemName.trim();
      const declaredCode=String(bom.itemCode||'').trim().toUpperCase();
      const codeMatches=!declaredCode||declaredCode==='/'||(identity?.itemCode?.toUpperCase()===declaredCode&&handoffCatalog.results.filter(c=>c.code.toUpperCase()===declaredCode).length===1);
      const expectedUnit=labelRequirement?.unit||bom.unit;
      if (!identityMatches || !codeMatches || !identity?.catalogActive || (packagingUnit(expectedUnit) && packagingUnit(item.unit) !== packagingUnit(expectedUnit))) return Response.json({error:`هویت یا واحد موجودی «${bom.itemName}» با BOM تطبیق ندارد؛ تبدیل واحد تأییدشده لازم است.`},{status:400});
      selected.push({ bom, item:{...item,catalogItemId:identity?.catalogItemId||'',catalogCode:identity?.itemCode||'',catalogName:identity?.catalogName||''}, quantity, ...(labelRequirement?.conversion?{basis:{bomRevisionId:source.bomRevisionId,bomLineId:bom.id,originalQuantity:bom.quantity,originalUnit:bom.unit,conversion:labelRequirement.conversion,amountApproval:labelRequirement.amountApproval||null}}:{}) });
    }
    if (!selected.length && requiredPackagingLines.length) return Response.json({ error: "حداقل یک قلم بسته‌بندی معتبر ثبت کنید." }, { status: 400 });
    const selectedIds = new Set(selected.map((row) => row.bom.id));
    const missingLines = requiredPackagingLines.filter((line) => !selectedIds.has(line.id));
    if (missingLines.length) return Response.json({ error: `قلم بسته‌بندی «${missingLines[0].itemName}» باید به موجودی واقعی متصل و مقدار مصرف آن ثبت شود.` }, { status: 400 });
    for(const [kind,waste] of [['box',boxScrapQty],['carton',cartonScrapQty]] as const){
      if(!waste)continue;
      const rows=selected.filter(row=>packagingMaterialKind(row.bom)===kind),label=kind==='box'?'جعبه':'کارتن';
      if(rows.length!==1)return Response.json({error:`تخصیص ضایعات ${label} به ردیف واقعی موجودی مشخص نیست؛ برای چند قلم، تعداد ضایعات باید به تفکیک همان ردیف تعیین شود.`},{status:400});
      const row=rows[0];
      if(!['عدد','جعبه','کارتن','بسته'].includes(packagingUnit(row.item.unit)))return Response.json({error:`واحد ردیف «${row.bom.itemName}» برای ثبت تعداد ضایعات ${label} معتبر نیست؛ تبدیل تأییدشده لازم است.`},{status:400});
      row.quantity+=waste;
      if(!Number.isSafeInteger(row.quantity))return Response.json({error:`مجموع مصرف و ضایعات ${label} معتبر نیست.`},{status:400});
    }
    const requiredStock = new Map<string, number>([[source.sourceInventoryItemId, inputQty]]);
    for (const row of selected) requiredStock.set(row.item.id, (requiredStock.get(row.item.id) || 0) + row.quantity);
    const id = `PKB-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    const batchNo = `PK-${String(Date.now()).slice(-9)}`;
    const statements: D1PreparedStatement[] = [
      outputCatalogFence(d1,source.id,output),
      physicalPackagingCustodyFence(d1,user.id,source.warehouseId,custody.keeperUserId),
      physicalPackagingCustodyFence(d1,user.id,materialsWarehouse.id,materialsCustody.keeperUserId),
      d1.prepare("SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=? AND lot_number=? AND (item_name=? OR catalog_item_id=?))=1 AND EXISTS(SELECT 1 FROM inventory_items WHERE id=? AND catalog_item_id=? AND unit='عدد' AND warehouse_id=? AND item_name=? AND lot_number=?) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END").bind(source.warehouseId,source.sourceLot,source.productName,output.id,source.sourceInventoryItemId,output.id,source.warehouseId,source.productName,source.sourceLot),
      d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND is_active=1 AND (code IN ('WH-FP','WH-FIN') OR warehouse_type='finished')) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(finalWarehouse.id),
      await qcStockMovementGuard(d1,source.productName,source.sourceLot),
      d1.prepare(`SELECT CASE WHEN (${bomSnapshotSql})=? THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(source.bomRevisionId,bomSnapshot),
      ...([d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM workflow_records wf JOIN bom_revisions b ON b.id=wf.bom_revision_id JOIN products p ON p.id=b.product_id
        WHERE wf.id=? AND wf.bom_revision_id=? AND wf.bom_revision_no=? AND p.id=? AND p.code=?
        AND COALESCE((SELECT details_json FROM record_operation_details WHERE record_id=wf.id AND record_type='production'),'{}')=?)
        THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(source.sourceWorkflowRecordId,source.bomRevisionId,source.bomRevisionNo,source.productId,source.productCode,source.operationDetails||'{}')]),
      ...(requiredPackagingLines.some(line=>line.ruleSource===STAPLER_PACKAGING_RULE_SOURCE)?[d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM workflow_records wf JOIN bom_revisions b ON b.id=wf.bom_revision_id JOIN products p ON p.id=b.product_id
        WHERE wf.id=? AND b.id=? AND p.id=? AND p.code='STP-60P') THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(source.sourceWorkflowRecordId,source.bomRevisionId,source.productId)]:[]),
      d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM quality_releases q WHERE q.id = ? AND q.status = 'received' AND q.source_type='production' AND q.source_record_id=? AND q.target_warehouse_id=? AND q.item_name=? AND q.unit='عدد' AND q.lot_number=?
        AND COALESCE((SELECT received_qty FROM packaging_receipts WHERE source_release_id=q.id),q.quantity) >= ? + COALESCE((SELECT SUM(b.packed_qty + b.scrap_qty + b.returned_to_assembly_qty) FROM packaging_batches b WHERE b.source_release_id = q.id), 0))
        THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(source.id,source.sourceWorkflowRecordId,source.warehouseId,source.productName,source.sourceLot,inputQty),
      ...[...requiredStock].map(([itemId, required]) => stockTransactionGuard(d1, itemId, itemId===source.sourceInventoryItemId?source.warehouseId:materialsWarehouse.id, required)),
      d1.prepare(`INSERT INTO packaging_batches (id, batch_no, source_release_id, source_workflow_record_id,
        source_inventory_item_id, product_name, bom_revision_id, bom_revision_no, source_lot, final_lot,
        packed_qty, scrap_qty, returned_to_assembly_qty, packaging_counter, delivered_qty, box_consumed_qty, box_scrap_qty,
        carton_consumed_qty, carton_scrap_qty, discrepancy_qty, packaging_date, notes, created_by_user_id, created_by_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, batchNo, source.id, source.sourceWorkflowRecordId, source.sourceInventoryItemId, source.productName,
          source.bomRevisionId, source.bomRevisionNo, source.sourceLot, finalLot, packedQty, scrapQty, returnedToAssemblyQty,
          String(payload.packagingCounter || "").trim(), deliveredQty, calculated.boxConsumedQty,
          boxScrapQty, calculated.cartonConsumedQty,
          cartonScrapQty, discrepancyQty, packagingDate,
          [String(payload.notes || "").trim(),...(requiredPackagingLines.some(line=>line.ruleSource===STAPLER_PACKAGING_RULE_SOURCE)?['ضریب استپلر با تأیید مالک 1405/07/30؛ 6 محصول در جعبه C یا AZ، 120 محصول در کارتن؛ انتخاب واقعی موجودی ثبت شد.']:[]),...(labelHandoff?[`نصب لیبل محصول و تکمیل جعبه توسط مسئول بسته‌بندی؛ آماده تحویل به قوام‌زاده؛ ${labelHandoff.source}؛ قاعده ${labelHandoff.rule}؛ ماژول مبدأ ${labelHandoff.sourceModuleId}`]:[])].filter(Boolean).join('؛ '), user.id, user.displayName),
      d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?").bind(inputQty, packagingDate, source.sourceInventoryItemId),
      d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit,
        quantity, lot_number, movement_date, requester_name, deliverer_user_id, deliverer_name,
        keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
        VALUES (?, 'out', ?, ?, ?, 'عدد', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(`MOV-${crypto.randomUUID()}`, source.warehouseId, source.sourceInventoryItemId, source.productName, inputQty,
          source.sourceLot, packagingDate, user.displayName, user.id, user.displayName, custody.keeperUserId, custody.keeperName || (custody.keeperUserId === user.id ? user.displayName : ""),
          batchNo, "خروج محصول مونتاژشده برای بسته‌بندی و مرجوعی شمارش‌شده به مونتاژ", user.id, user.displayName),
      d1.prepare(`INSERT INTO quality_releases (id, release_no, source_type, source_record_id, target_warehouse_id,
        item_name, unit, quantity, lot_number, created_by_user_id, created_by_name)
        VALUES (?, ?, 'packaging', ?, ?, ?, 'عدد', ?, ?, ?, ?)`)
        .bind(`QRL-${crypto.randomUUID()}`, `QC-${String(Date.now()).slice(-8)}-P`, id, finalWarehouse.id,
          output.name, packedQty, finalLot, user.id, user.displayName),
    ];
    for (const row of selected) {
      statements.push(
        ...(row.item.catalogCode.toUpperCase()==='EL009'?[d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM el009_line_policy WHERE line_id=? AND policy=?) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END").bind(row.bom.id,row.bom.el009LinePolicy)]:[]),
        await qcStockMovementGuard(d1,row.item.itemName,row.item.lotNumber),
        ...([d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id JOIN warehouses w ON w.id=i.warehouse_id
          WHERE i.id=? AND i.warehouse_id=? AND i.item_name=? AND i.lot_number=? AND i.unit=? AND i.catalog_item_id=? AND c.code=? AND c.name=? AND c.base_unit=? AND c.is_active=1 AND w.code='WH-PACK' AND w.is_active=1)
          AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1
          THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(row.item.id,materialsWarehouse.id,row.item.itemName,row.item.lotNumber,row.item.unit,row.item.catalogItemId,row.item.catalogCode,row.item.catalogName,row.item.unit,row.item.catalogCode)]),
        ...(row.bom.allowedCatalogIds?[d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i JOIN inventory_catalog c ON c.id=i.catalog_item_id JOIN warehouses w ON w.id=i.warehouse_id
          WHERE i.id=? AND i.warehouse_id=? AND i.item_name=? AND i.lot_number=? AND i.unit=? AND i.catalog_item_id=? AND c.base_unit='عدد' AND c.is_active=1 AND w.code='WH-PACK' AND w.is_active=1 AND i.catalog_item_id IN (${row.bom.allowedCatalogIds.map(()=>'?').join(',')})) THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`)
          .bind(row.item.id,materialsWarehouse.id,row.item.itemName,row.item.lotNumber,row.item.unit,row.item.catalogItemId,...row.bom.allowedCatalogIds)]:[]),
        d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?").bind(row.quantity, packagingDate, row.item.id),
        d1.prepare(`INSERT INTO packaging_consumptions (id, packaging_batch_id, bom_line_id, inventory_item_id,
          item_name, lot_number, unit, quantity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`PKC-${crypto.randomUUID()}`, id, row.bom.id, row.item.id, row.item.itemName, row.item.lotNumber, row.item.unit, row.quantity),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit,
          quantity, lot_number, movement_date, requester_name, deliverer_user_id, deliverer_name,
          keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
          VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(`MOV-${crypto.randomUUID()}`, materialsWarehouse.id, row.item.id, row.item.itemName, row.item.unit, row.quantity,
            row.item.lotNumber, packagingDate, user.displayName, user.id, user.displayName, materialsCustody.keeperUserId, materialsCustody.keeperName || (materialsCustody.keeperUserId === user.id ? user.displayName : ""),
            batchNo, `مصرف بسته‌بندی برای ${source.productName}${row.basis?'؛ مبنای مصرف: '+JSON.stringify(row.basis):''}`, user.id, user.displayName),
      );
    }
    if (returnedToAssemblyQty > 0 && assemblyWarehouse) {
      // Resolve/upsert within the same transaction: concurrent returns to the
      // same product/source Lot must add to one inventory identity.
      const returnItemId = `RET-${crypto.randomUUID()}`;
      statements.push(
        d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouses WHERE id=? AND code='WH-ASSEMBLY' AND is_active=1)
          AND NOT EXISTS(SELECT 1 FROM inventory_items WHERE warehouse_id=? AND item_name=? AND lot_number=? AND (unit<>? OR catalog_item_id<>?))
          THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END`).bind(assemblyWarehouse.id,assemblyWarehouse.id,source.productName,source.sourceLot,sourceItem.unit,sourceItem.catalogItemId),
        d1.prepare(`INSERT INTO inventory_items (id,warehouse_id,catalog_item_id,item_name,unit,lot_number,current_qty,last_movement_at)
          SELECT ?,?,?,?, ?,?,0,? WHERE NOT EXISTS (SELECT 1 FROM inventory_items WHERE warehouse_id=? AND item_name=? AND lot_number=?)`)
          .bind(returnItemId,assemblyWarehouse.id,sourceItem.catalogItemId,source.productName,sourceItem.unit,source.sourceLot,packagingDate,assemblyWarehouse.id,source.productName,source.sourceLot),
        d1.prepare(`UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=(SELECT id FROM inventory_items WHERE warehouse_id=? AND item_name=? AND lot_number=? ORDER BY id LIMIT 1)`)
          .bind(returnedToAssemblyQty,packagingDate,assemblyWarehouse.id,source.productName,source.sourceLot),
        d1.prepare(`INSERT INTO inventory_movements (id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name)
          SELECT ?,'in',?,id,item_name,unit,?,lot_number,?,?,?, ?,? FROM inventory_items WHERE warehouse_id=? AND item_name=? AND lot_number=? ORDER BY id LIMIT 1`)
          .bind(`MOV-${crypto.randomUUID()}`,assemblyWarehouse.id,returnedToAssemblyQty,packagingDate,batchNo,`مرجوعی شمارش‌شده از بسته‌بندی؛ بچ مبدأ ${source.releaseNo}؛ سند ${id}`,user.id,user.displayName,assemblyWarehouse.id,source.productName,source.sourceLot),
      );
    }
    const aggregate=new Map<string,number>();for(const row of selected)aggregate.set(row.item.itemName,(aggregate.get(row.item.itemName)||0)+row.quantity);
    if(source.warehouseId===materialsWarehouse.id)aggregate.set(source.productName,(aggregate.get(source.productName)||0)+inputQty);
    for(const line of split.carton){const catalog=handoffCatalog.results.find(c=>c.id===line.catalogItemId)!;statements.unshift(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_catalog WHERE id=? AND code=? AND base_unit=? AND is_active=1) AND (SELECT COUNT(*) FROM inventory_catalog WHERE upper(code)=upper(?) AND is_active=1)=1 THEN 1 ELSE json('PACKAGING_TRANSACTION_CONFLICT') END").bind(catalog.id,catalog.code,catalog.baseUnit,catalog.code));}
    statements.unshift(...(source.warehouseId===materialsWarehouse.id?[]:[packagingFreeStockGuard(d1,source.warehouseId,source.productName,inputQty)]),...[...aggregate].map(([name,qty])=>packagingFreeStockGuard(d1,materialsWarehouse.id,name,qty)));
    statements.push(cartonStageInsert(d1,id,packedQty,{lines:split.carton,output,productCode:source.productCode,bomRevisionId:source.bomRevisionId,bomRevisionNo:source.bomRevisionNo,
      ...(split.authenticityExcludedBomLineIds.length?{authenticityExcludedBomLineIds:split.authenticityExcludedBomLineIds}:{})}));
    statements.push(d1.prepare("UPDATE packaging_batches SET status='ready_carton' WHERE id=?").bind(id),d1.prepare("UPDATE quality_releases SET status='pending_carton' WHERE source_type='packaging' AND source_record_id=?").bind(id));
    await operation.commit(statements, { id });
    return Response.json(await loadData(d1,Boolean(await physicalPackagingCustody(d1,user.id))), { status: 201 });
    }, async () => Response.json({...await loadData(d1,Boolean(await physicalPackagingCustody(d1,user.id))),replayed:true},{status:201}));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof PackagingInputError) return Response.json({error:error.message},{status:400});
    if(error instanceof Error && /PACKAGING_RECEIVE_CONFLICT|UNIQUE constraint failed: packaging_receipts/.test(error.message))return Response.json({error:'این بچ قبلاً دریافت شده یا اطلاعات آن هم‌زمان تغییر کرده است.'},{status:409});
    const qcError=qcMovementErrorResponse(error);if(qcError)return qcError;
    const operationError = operationErrorResponse(error); if (operationError) return operationError;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (isStockTransactionConflict(error)) return Response.json({ error: "مانده بچ یا موجودی اقلام بسته‌بندی هم‌زمان تغییر کرده یا مجموع مصرف ردیف‌ها از موجودی بیشتر است؛ اطلاعات را تازه کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز ثبت بسته‌بندی برای نقش شما فعال نیست." }, { status: 403 });
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت بچ بسته‌بندی انجام نشد." }, { status });
  }
}
async function receivePackaging(d1:D1Database,request:Request,user:Awaited<ReturnType<typeof requireSessionUser>>,payload:Record<string,unknown>){
  const id=String(payload.sourceReleaseId||'').trim(),qty=payload.receivedQty,reason=String(payload.discrepancyReason||'').trim();
  if(!['number','string'].includes(typeof qty) || String(qty).trim()===''  || !Number.isSafeInteger(Number(qty)) || Number(qty)<=0)return Response.json({error:'تعداد واقعی دریافت باید عدد صحیح بیشتر از صفر باشد.'},{status:400});
  const receivedQty=Number(qty);
  const operation=await beginOperation(d1,request,user.id,'packaging:receive',payload);
  return operation.run(async()=>{
    const q=await d1.prepare(`SELECT q.*,w.code as warehouseCode FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id JOIN workflow_records wf ON wf.id=q.source_record_id WHERE q.id=? AND q.source_type='production' AND w.code IN ('WH-PACK','PACKING') AND w.is_active=1`).bind(id).first<Record<string,any>>();
    if(!q)return Response.json({error:'بچ تولید برای انبار بسته‌بندی معتبر نیست.'},{status:400});
    const missingCountedReceipt=q.status==='received'&&!(await d1.prepare('SELECT 1 AS n FROM packaging_receipts WHERE source_release_id=?').bind(id).first());
    if(q.status==='received'&&!missingCountedReceipt)return Response.json({error:'این بچ قبلاً دریافت شده است.'},{status:409});
    if(receivedQty>Number(q.quantity))return Response.json({error:'تعداد واقعی از اعلام تولید بیشتر است؛ ابتدا سند تولید اصلاح شود.'},{status:400});
    if(receivedQty!==Number(q.quantity)&&!reason)return Response.json({error:'علت رفع مغایرت شمارش با تحویل‌دهنده الزامی است.'},{status:400});
    if(!missingCountedReceipt){
      const allowed=await d1.prepare(`SELECT id FROM quality_releases q WHERE q.id=? AND ${qcReceiptAllowedSql('q')}`).bind(id).first();
      if(!allowed)return Response.json({error:'این سند برای دریافت جدید باز نیست؛ دریافت یا ابطال قبلی را بررسی کنید.'},{status:400});
    }
    if(q.unit!=='عدد')return Response.json({error:'واحد محصول برای شمارش باید عدد باشد.'},{status:400});
    const catalogs=await outputCatalog(d1,id);
    if(catalogs.results.length>1)return Response.json({error:'نگاشت کالای مرجع این بچ چندمعناست.'},{status:409});
    if(catalogs.results.length!==1||catalogs.results[0].base_unit!=='عدد')return Response.json({error:'نگاشت یکتای کالای مرجع با واحد عدد برای دریافت مشخص نیست.'},{status:409});
    const catalog=catalogs.results[0],catalogId=catalog.id;
    const custody=await physicalPackagingCustody(d1,user.id,q.target_warehouse_id);
    if(!custody||!await warehouseActionScope(d1,user,q.target_warehouse_id,'record'))return Response.json({error:'دریافت فقط در انبار فعال با مجوز مسئولیت بسته‌بندی مجاز است.'},{status:403});
    const existing=await d1.prepare('SELECT id,item_name,unit,catalog_item_id FROM inventory_items WHERE warehouse_id=? AND lot_number=? AND (item_name=? OR catalog_item_id=?)').bind(q.target_warehouse_id,q.lot_number,q.item_name,catalogId).all<Record<string,any>>();
    if(existing.results.length>1 || existing.results.some(i=>i.item_name!==q.item_name || i.unit!==q.unit || (i.catalog_item_id||'')!==catalogId))return Response.json({error:'هویت موجودی محصول و Lot چندمعناست.'},{status:409});
    const itemId=existing.results[0]?.id||`ITEM-${crypto.randomUUID()}`,date=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).replace(/[۰-۹]/g,digit=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
    const statements=[physicalPackagingCustodyFence(d1,user.id,q.target_warehouse_id,custody.keeperUserId),d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id JOIN workflow_records wf ON wf.id=q.source_record_id WHERE q.id=? AND q.source_type='production' AND q.quantity=? AND q.item_name=? AND q.lot_number=? AND q.unit=? AND q.target_warehouse_id=? AND w.code IN ('WH-PACK','PACKING') AND w.is_active=1 AND ${missingCountedReceipt?`q.status='received'`:`${qcReceiptAllowedSql('q')}`}) AND NOT EXISTS(SELECT 1 FROM packaging_receipts WHERE source_release_id=?) THEN 1 ELSE json('PACKAGING_RECEIVE_CONFLICT') END`).bind(id,q.quantity,q.item_name,q.lot_number,q.unit,q.target_warehouse_id,id),
      d1.prepare(`INSERT INTO packaging_receipts(source_release_id,declared_qty,received_qty,discrepancy_reason,received_by_user_id,received_by_name) VALUES(?,?,?,?,?,?)`).bind(id,q.quantity,receivedQty,reason,user.id,user.displayName)];
    if(!missingCountedReceipt){
      statements.push(outputCatalogFence(d1,id,catalog));
      statements.push(d1.prepare(`SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_items WHERE warehouse_id=? AND lot_number=? AND (item_name=? OR catalog_item_id=?))=? AND NOT EXISTS(SELECT 1 FROM inventory_items WHERE warehouse_id=? AND lot_number=? AND (item_name=? OR catalog_item_id=?) AND (id<>? OR item_name<>? OR unit<>? OR COALESCE(catalog_item_id,'')<>?)) THEN 1 ELSE json('PACKAGING_RECEIVE_CONFLICT') END`).bind(q.target_warehouse_id,q.lot_number,q.item_name,catalogId,existing.results.length,q.target_warehouse_id,q.lot_number,q.item_name,catalogId,itemId,q.item_name,q.unit,catalogId));
      if(!existing.results.length)statements.push(d1.prepare(`INSERT INTO inventory_items(id,warehouse_id,item_name,unit,lot_number,current_qty,last_movement_at,catalog_item_id) VALUES(?,?,?,?,?,0,?,?)`).bind(itemId,q.target_warehouse_id,q.item_name,q.unit,q.lot_number,date,catalogId));
      statements.push(d1.prepare('UPDATE inventory_items SET current_qty=current_qty+?,last_movement_at=? WHERE id=?').bind(receivedQty,date,itemId),
        d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name) VALUES(?,'in',?,?,?,?,?,?,?,?,?,?,?)`).bind(`MOV-${crypto.randomUUID()}`,q.target_warehouse_id,itemId,q.item_name,q.unit,receivedQty,q.lot_number,date,q.release_no,`دریافت شمارش‌شده؛ اعلام ${q.quantity}؛ دریافت ${receivedQty}؛ ${reason}`,user.id,user.displayName));
    }
    statements.push(d1.prepare(`UPDATE quality_releases SET qc_status=CASE WHEN status IN ('qc_rejected','rejected','quarantine','quarantined','hold') THEN status WHEN qc_status<>'' THEN qc_status ELSE status END,status='received',received_by_user_id=?,received_by_name=?,received_at=CURRENT_TIMESTAMP WHERE id=?`).bind(user.id,user.displayName,id));
    await operation.commit(statements,{id});
    return Response.json(await loadData(d1,Boolean(await physicalPackagingCustody(d1,user.id))),{status:201});
  },async()=>Response.json({...await loadData(d1,Boolean(await physicalPackagingCustody(d1,user.id))),replayed:true},{status:201}));
}
