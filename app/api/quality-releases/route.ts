import {hasInjectionReturnStockOrigins, ordinaryInventoryOriginSql, injectionReturnStockOriginGuards} from '../../lib/injection-return-stock-origin-guards.mjs';
import {readQualityAlerts} from '../../lib/system-alerts-read.mjs';
import {existingWarehouseReadIds} from '../../lib/warehouse-settings.mjs';
import {productionDateKey,actualDateError} from '../../lib/factory-integrity.mjs';
import {ensureQcReceiptSchema,readQcGracePolicy,effectiveQcStatusSql,qcReceiptAllowedSql,hasQcStatusColumn,physicalReceiptLineageAvailableSql} from '../../lib/qc-receipt-policy.mjs';
import { warehouseActionScope } from "../../../db/warehouse-access";
import {processingReceipt} from '../../lib/component-processing-ledger.mjs';
import {injectionOutputReceiptPin,injectionReceiptCount,closeInjectionReceiptVariance,isInjectionVarianceReviewer,InjectionOutputError} from '../../lib/injection-output-stock.mjs';
import {stockResultGuard} from '../../lib/stock-transaction-guard.mjs';
import {readyPackingOutputPin,ReadyPackingError} from '../../lib/ready-product-packaging.mjs';
import {finishedInboundWarehouseSql,inboundInvoiceText} from '../../lib/inbound-invoice.mjs';
import {operationErrorResponse} from '../../lib/operation-guard.mjs';
import { getD1 } from "../../../db";
import { hasRolePermission, isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";

async function hasCartonStage(db:D1Database,batchId:string){
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='packaging_carton_stages'").first();
 return table?await db.prepare('SELECT packaging_batch_id FROM packaging_carton_stages WHERE packaging_batch_id=?').bind(batchId).first():null;
}

async function countedInjectionInstalled(db:D1Database){
  return Boolean(await db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='injection_receipt_variances'").first());
}

function releaseFields(hasQcStatus=true,counted=false){return `SELECT q.id, q.release_no as releaseNo, CASE WHEN q.source_type LIKE 'injection%' THEN 'injection' WHEN q.source_type LIKE 'packaging%' THEN 'packaging' ELSE 'production' END as sourceType, q.source_type as rawSourceType, q.source_record_id as sourceRecordId,
  q.target_warehouse_id as targetWarehouseId, ${finishedInboundWarehouseSql('w')} AS targetIsFinished,
  EXISTS(SELECT 1 FROM quality_nonconformities n JOIN quality_releases parent ON parent.id=n.source_release_id
    WHERE n.id=q.source_record_id AND n.followup_release_id=q.id AND parent.status='received') AS reinspectionOnly,
  q.item_name as itemName, q.unit,
  ${counted?`EXISTS(SELECT 1 FROM injection_output_receipts s WHERE s.workflow_record_id=q.source_record_id AND q.source_type='injection') AS countableInjection,
  v.expected_quantity AS expectedQuantity, v.counted_quantity AS countedQuantity, v.reason AS varianceReason, v.actor_name AS varianceActor, v.created_at AS varianceAt, v.status AS varianceStatus, v.closed_by_name AS closedByName, v.closed_at AS closedAt, v.resolution AS resolution,`:''}
  CASE WHEN q.status='received' THEN COALESCE(${counted?'v.counted_quantity,':''}(SELECT r.received_quantity FROM component_processing_receipts r WHERE r.release_id=q.id),q.quantity) ELSE q.quantity END AS quantity,
  q.quantity AS declaredQuantity,COALESCE((SELECT r.scrap_quantity FROM component_processing_receipts r WHERE r.release_id=q.id),0) AS processingScrap,q.lot_number as lotNumber,
  q.status, CASE WHEN ${qcReceiptAllowedSql('q')} AND ${physicalReceiptLineageAvailableSql('q')} THEN 1 ELSE 0 END AS canReceive, ${effectiveQcStatusSql('q',hasQcStatus)} as qcStatus, q.qc_by_name as qcByName, q.qc_comment as qcComment, q.qc_at as qcAt,
  q.received_by_name as receivedByName, q.received_at as receivedAt, q.created_by_user_id as createdByUserId,
  q.created_by_name as createdByName, q.created_at as createdAt, w.name as targetWarehouseName, w.keeper_user_id as targetKeeperUserId
  FROM quality_releases q JOIN warehouses w ON w.id = q.target_warehouse_id ${counted?'LEFT JOIN injection_receipt_variances v ON v.release_id=q.id':''}`;}


async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS quality_releases (
      id TEXT PRIMARY KEY NOT NULL, release_no TEXT NOT NULL UNIQUE, source_type TEXT NOT NULL, source_record_id TEXT NOT NULL,
      target_warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد', quantity REAL NOT NULL,
      lot_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending_qc', qc_by_user_id TEXT NOT NULL DEFAULT '',
      qc_by_name TEXT NOT NULL DEFAULT '', qc_comment TEXT NOT NULL DEFAULT '', qc_at TEXT NOT NULL DEFAULT '',
      received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_quality_releases_status_created ON quality_releases(status, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS component_processing_receipts (release_id TEXT PRIMARY KEY REFERENCES quality_releases(id),declared_quantity REAL NOT NULL,received_quantity REAL NOT NULL CHECK(received_quantity>=0),scrap_quantity REAL NOT NULL CHECK(scrap_quantity>=0),actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,CHECK(abs(declared_quantity-received_quantity-scrap_quantity)<0.000001))`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS qc_inspections (
      id TEXT PRIMARY KEY NOT NULL, inspection_no TEXT NOT NULL UNIQUE, template_id TEXT NOT NULL, template_name TEXT NOT NULL,
      stage TEXT NOT NULL, source_release_id TEXT NOT NULL DEFAULT '', product_name TEXT NOT NULL, lot_number TEXT NOT NULL DEFAULT '',
      supplier_name TEXT NOT NULL DEFAULT '', received_qty REAL NOT NULL DEFAULT 0, sample_size INTEGER NOT NULL DEFAULT 0,
      accepted_qty REAL NOT NULL DEFAULT 0, rejected_qty REAL NOT NULL DEFAULT 0, result TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
      inspected_by_user_id TEXT NOT NULL, inspected_by_name TEXT NOT NULL, inspected_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, item_name TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '',
      item_category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '',
      current_qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0, reorder_qty REAL NOT NULL DEFAULT 0,
      last_movement_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_movements (
      id TEXT PRIMARY KEY NOT NULL, movement_type TEXT NOT NULL, warehouse_id TEXT NOT NULL, item_id TEXT NOT NULL DEFAULT '',
      item_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL, supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '', movement_date TEXT NOT NULL,
      requester_user_id TEXT NOT NULL DEFAULT '', requester_name TEXT NOT NULL DEFAULT '', deliverer_user_id TEXT NOT NULL DEFAULT '', deliverer_name TEXT NOT NULL DEFAULT '',
      keeper_user_id TEXT NOT NULL DEFAULT '', keeper_name TEXT NOT NULL DEFAULT '', reference_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);
  await ensureQcReceiptSchema(d1);
  return d1;
}

function jalaliToday() {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!(await Promise.all(["transfer", "qc-inspections", "forms", "module"].map(view => hasRolePermission(user, view, "view")))).some(Boolean)) return Response.json({ error: "مجوز مشاهده بچ‌های تولید و کیفیت را ندارید." }, { status: 403 });
    const url = new URL(request.url);
    const cursorText = url.searchParams.get("cursor");
    let cursor: [string,string] | null = null;
    if (cursorText) {
      try {
        const parsed: unknown = JSON.parse(cursorText);
        if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(part => typeof part === "string" && part.length > 0 && part.length <= 100)) cursor = parsed as [string,string];
      } catch { /* Reject below. */ }
      if (!cursor) return Response.json({error:"نشانی صفحهٔ بچ‌ها نامعتبر است."},{status:400});
    }
    const requestedSize = Number(url.searchParams.get("pageSize") || 100);
    const pageSize = Number.isInteger(requestedSize) ? Math.max(20,Math.min(requestedSize,200)) : 100;
    const d1 = getD1();
    const alerts=url.searchParams.get('alerts')==='1';
    const counted = !alerts && await countedInjectionInstalled(d1);
    const varianceOnly = !alerts && url.searchParams.get('scope')==='injection-receipt-variances';
    const readFields=alerts?'':releaseFields(await hasQcStatusColumn(d1),counted);
    if(varianceOnly&&!counted)return Response.json({releases:[],nextCursor:null});
    const canCloseVariance=varianceOnly && isInjectionVarianceReviewer(user.id) && await hasRolePermission(user,"transfer","view");
    const varianceStatus=url.searchParams.get('status')==='closed'?'closed':'open';
    const canSeeAll = canCloseVariance || isProductionManager(user) || await hasRolePermission(user, "qc-inspections", "view") || user.roleTitle.includes("سرپرست انبارها");
    const historical=existingWarehouseReadIds(user);
    const scope = `(? = 1 OR q.created_by_user_id = ? OR w.keeper_user_id = ? OR q.target_warehouse_id IN
      (SELECT warehouse_id FROM warehouse_user_access WHERE user_id = ? AND can_view = 1)
      ${historical.length?` OR q.target_warehouse_id IN (${historical.map(()=>'?').join(',')})`:''})`;
    const filter = cursor ? " AND (q.created_at < ? OR (q.created_at = ? AND q.id < ?))" : "";
    const values: (string|number)[] = [Number(canSeeAll),user.id,user.id,user.id,...historical];
    if (cursor) values.push(cursor[0],cursor[0],cursor[1]);
    if(alerts)return Response.json(await readQualityAlerts(d1,{canSeeAll,userId:user.id,cursor,pageSize,existingWarehouseIds:historical}),{headers:{'Cache-Control':'private, no-store'}});
    const result = await d1.prepare(`${readFields} WHERE ${scope}${filter}${varianceOnly?' AND v.status=?':''} ORDER BY q.created_at DESC, q.id DESC LIMIT ?`)
      .bind(...values,...(varianceOnly?[varianceStatus]:[]),pageSize+1).all<{id:string;createdAt:string;rawSourceType:string;sourceRecordId:string;canReceive:number}>();
    const releases = result.results.slice(0,pageSize);
    for(const release of releases)if(release.rawSourceType==='packaging'&&await hasCartonStage(d1,release.sourceRecordId))release.canReceive=0;
    const last = releases.at(-1);
    return Response.json({releases,...(varianceOnly?{canCloseVariance}:{}),qcGracePolicy:await readQcGracePolicy(d1),nextCursor:result.results.length>pageSize&&last?JSON.stringify([last.createdAt,last.id]):null});
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات کیفیت یا دریافت انبار برای نقش شما فعال نیست." }, { status: 403 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: error instanceof Error ? error.message : "دریافت بچ‌های کنترل کیفیت انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = String(payload.action ?? "");
    if(action==="close-injection-receipt-variance"){
      await requireRolePermission(user,"transfer","view");
      return Response.json(await closeInjectionReceiptVariance(getD1(),user,String(payload.id??""),payload.reason));
    }
    await requireRolePermission(user, action === "receive" ? "transfer" : "qc-inspections", "approve");
    if (action === "approve" || action === "reject") return Response.json({error:"تأیید یا رد مرحله QC غیرفعال است؛ نتیجه واقعی را در فرم بازرسی ثبت کنید. QC مانع عملیات نیست."},{status:409});
    const id = String(payload.id ?? "");
    const comment = String(payload.comment ?? "").trim();
    const d1 = await ensureSchema();
    const counted = await countedInjectionInstalled(d1);
    const fields = releaseFields(true,counted);
    const current = id ? await d1.prepare(`${fields} WHERE q.id = ?`).bind(id).first<{ id: string; releaseNo: string; status: string; qcStatus:string; rawSourceType: string; sourceRecordId: string; targetWarehouseId: string; targetIsFinished: number; expectedQuantity?: number; countedQuantity?: number; varianceReason?: string; countableInjection?: number; targetKeeperUserId: string; itemName: string; unit: string; quantity: number; lotNumber: string; createdByUserId: string; createdByName: string }>() : null;
    if (!current) return Response.json({ error: "بچ کنترل کیفیت پیدا نشد." }, { status: 404 });
    if (action === "receive") {
      if(current.rawSourceType==='packaging' && await hasCartonStage(d1,current.sourceRecordId))return Response.json({error:"این بچ از مسیر دریافت شمارش‌شده و تکمیل کارتن قوام‌زاده وارد محصول نهایی می‌شود."},{status:409});
      const canReceive = await warehouseActionScope(d1, user, current.targetWarehouseId, "approve");
      if (!canReceive) return Response.json({ error: "ثبت دریافت فقط برای مسئول انبار مقصد فعال است." }, { status: 403 });
      if (current.status === 'received') {
        if(Object.hasOwn(payload,'countedQuantity')){
          if(!current.countableInjection || user.id!=='usr-vahedi')return Response.json({error:'این سند قابل شمارش مجدد نیست.'},{status:403});
          const replay=injectionReceiptCount(payload,current.expectedQuantity??current.quantity);
          if(replay.quantity!==current.quantity || (replay.difference && replay.reason!==current.varianceReason))
            return Response.json({error:'این بچ با شمارش دیگری تحویل شده است؛ تاریخچهٔ تحویل را بررسی کنید.'},{status:409});
        }
        return Response.json({release:current,replayed:true});
      }
      const originTable=await hasInjectionReturnStockOrigins(d1);
      const ordinaryOrigin=ordinaryInventoryOriginSql(originTable);
      const receiptAllowed=await d1.prepare(`SELECT id FROM quality_releases q WHERE q.id=? AND ${qcReceiptAllowedSql('q')}`).bind(id).first();
      if (!receiptAllowed) return Response.json({ error: "این سند برای دریافت جدید باز نیست؛ وضعیت دریافت یا ابطال را بررسی کنید." }, { status: 400 });
      const followup = await d1.prepare(`SELECT n.id, n.status as ncrStatus, original.id as originalId, original.status as originalStatus,
        original.target_warehouse_id as originalWarehouseId, original.item_name as originalItemName, original.unit as originalUnit,
        original.lot_number as originalLotNumber, original.quantity as originalQuantity
        FROM quality_nonconformities n LEFT JOIN quality_releases original ON original.id=n.source_release_id
        WHERE n.id=? AND n.followup_release_id=?`).bind(current.sourceRecordId,id)
        .first<{id:string;ncrStatus:string;originalId:string;originalStatus:string;originalWarehouseId:string;originalItemName:string;originalUnit:string;originalLotNumber:string;originalQuantity:number}>();
      if(followup && !followup.originalId){
        const existingStock=await d1.prepare("SELECT id FROM inventory_items WHERE item_name=? AND lot_number=? AND current_qty>0 LIMIT 1").bind(current.itemName,current.lotNumber).first();
        if(existingStock)return Response.json({error:'این تعیین تکلیف مستقل با موجودی فعلی همان محصول و Lot هم‌پوشانی دارد و بچ اصلی آن قابل احراز نیست؛ دریافت دوباره تا تعیین سند جابه‌جایی مجاز نیست.'},{status:409});
      }
      if(followup?.originalStatus==='received'){
        if(current.rawSourceType==='ncr_disposal'
          || current.targetWarehouseId!==followup.originalWarehouseId || current.itemName!==followup.originalItemName
          || current.unit!==followup.originalUnit || current.lotNumber!==followup.originalLotNumber || current.quantity>followup.originalQuantity)
          return Response.json({error:'موجودی بچ اصلی قبلاً دریافت شده است؛ دریافت مجدد تعیین تکلیف بدون سند جابه‌جاییِ تأییدشده مجاز نیست و موجودی دوباره اضافه نشد.'},{status:409});
        // This is a reinspection of already-received stock, not another physical
        // receipt. A sample followup never approves or credits the original lot.
        await d1.batch([
          d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM quality_releases q JOIN quality_nonconformities n ON n.followup_release_id=q.id
            JOIN quality_releases original ON original.id=n.source_release_id WHERE q.id=? AND q.source_record_id=n.id AND ${qcReceiptAllowedSql('q')}
            AND q.source_type<>'ncr_disposal' AND original.status='received' AND original.id=?
            AND q.quantity<=original.quantity AND q.target_warehouse_id=original.target_warehouse_id AND q.item_name=original.item_name AND q.unit=original.unit AND q.lot_number=original.lot_number)
            THEN 1 ELSE json('QUALITY_RECEIVE_CONFLICT') END`).bind(id,followup.originalId),
          d1.prepare("UPDATE quality_releases SET qc_status=CASE WHEN status IN ('qc_rejected','rejected','quarantine','quarantined','hold') THEN status WHEN qc_status<>'' THEN qc_status ELSE status END,status='received',received_by_user_id=?,received_by_name=?,received_at=CURRENT_TIMESTAMP WHERE id=?")
            .bind(user.id,user.displayName,id),
        ]);
        return Response.json({release:await d1.prepare(`${fields} WHERE q.id=?`).bind(id).first(),reinspectionOnly:true});
      }
      if(!await d1.prepare(`SELECT id FROM quality_releases q WHERE q.id=? AND ${physicalReceiptLineageAvailableSql('q')}`).bind(id).first())
        return Response.json({error:'بخشی از همین بچ با سند تعیین تکلیف دریافت شده است؛ ثبت دوباره موجودی مجاز نیست. برای مانده باید سند تفکیک و تطبیق ثبت شود.'},{status:409});
      let processing;
      try{processing=await processingReceipt(d1,id);}catch(e){return Response.json({error:e instanceof Error?e.message:'عملیات پیش از ورود کامل نیست.'},{status:409});}
      const expectedQuantity=processing.quantity??current.quantity;
      const injectionPin=await injectionOutputReceiptPin(d1,current);
      if(!injectionPin && Object.hasOwn(payload,"countedQuantity"))return Response.json({error:"شمارش تحویل فقط برای رسید تولید انبار تزریق فعال است."},{status:400});
      const count=injectionReceiptCount(payload,expectedQuantity);
      const receiptQuantity=count.quantity;
      const invoiceNo=current.targetIsFinished&&receiptQuantity>0?inboundInvoiceText(payload.invoiceNo):'';
      const readyPin=await readyPackingOutputPin(d1,current);
      const catalogs = injectionPin ? {results:[{id:injectionPin.catalogId}]} : readyPin ? {results:[{id:readyPin.catalog.id}]} : await d1.prepare("SELECT id FROM inventory_catalog WHERE name = ? AND base_unit = ? AND is_active = 1 LIMIT 2").bind(current.itemName, current.unit).all<{ id: string }>();
      if (catalogs.results.length > 1) return Response.json({ error: "نگاشت کالای این بچ چندمعناست؛ ابتدا شناسنامه کالای مرجع را مشخص کنید." }, { status: 409 });
      const catalogId = catalogs.results[0]?.id || "";
      const separateUnlottedInjection=injectionPin?.separateUnlottedBatch||(current.rawSourceType==='injection_scrap'&&current.lotNumber==='');
      const existing = separateUnlottedInjection ? null : await d1.prepare(`SELECT id FROM inventory_items WHERE warehouse_id = ? AND item_name = ? AND lot_number = ? AND unit = ? AND COALESCE(catalog_item_id, '') = ? AND ${ordinaryOrigin} LIMIT 1`).bind(current.targetWarehouseId, current.itemName, current.lotNumber, current.unit, catalogId || "").first<{ id: string }>();
      const itemId = existing?.id || `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
      const date = String(payload.receiptDate||jalaliToday()).trim();
      const dateError=actualDateError(date);if(dateError)return Response.json({error:dateError},{status:400});
      let sourceDate=current.rawSourceType==='packaging'
        ? await d1.prepare('SELECT packaging_date AS workDate FROM packaging_batches WHERE id=?').bind(current.sourceRecordId).first<{workDate:string}>()
        : null;
      if(!sourceDate)sourceDate=await d1.prepare('SELECT work_date AS workDate FROM workflow_records WHERE id=?').bind(current.sourceRecordId).first<{workDate:string}>();
      if(sourceDate&&productionDateKey(date)<productionDateKey(sourceDate.workDate))return Response.json({error:'تاریخ دریافت انبار نمی‌تواند پیش از تاریخ واقعی تولید باشد.'},{status:400});
      if(!processing.inactive&&!processing.grandfathered){
        const lastOp=await d1.prepare('SELECT MAX(work_date) AS workDate FROM component_processing_events WHERE release_id=?').bind(id).first<{workDate:string}>();
        if(lastOp?.workDate&&productionDateKey(date)<productionDateKey(lastOp.workDate))return Response.json({error:'تاریخ دریافت انبار نمی‌تواند پیش از تاریخ تکمیل عملیات الزامی باشد.'},{status:400});
      }
      const statements: D1PreparedStatement[] = [...(readyPin?[readyPin.fence(existing?.id||'')]:[]),d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM quality_releases q WHERE q.id = ? AND q.quantity=? AND q.item_name=? AND q.lot_number=? AND q.target_warehouse_id=? AND q.unit=? AND ${qcReceiptAllowedSql('q')}
        AND ${physicalReceiptLineageAvailableSql('q')}
        AND NOT EXISTS(SELECT 1 FROM quality_nonconformities n JOIN quality_releases original ON original.id=n.source_release_id WHERE n.id=q.source_record_id AND n.followup_release_id=q.id AND original.status='received'))
        THEN 1 ELSE json('QUALITY_RECEIVE_CONFLICT') END`).bind(id,current.quantity,current.itemName,current.lotNumber,current.targetWarehouseId,current.unit)];
      statements.push(...injectionReturnStockOriginGuards(d1,originTable,itemId));
      if(injectionPin)statements.push(injectionPin.destinationFence(existing?.id||''));
      if(followup && !followup.originalId)statements.push(d1.prepare(`SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM inventory_items WHERE item_name=? AND lot_number=? AND current_qty>0)
        AND EXISTS(SELECT 1 FROM quality_nonconformities n WHERE n.id=? AND n.followup_release_id=? AND NOT EXISTS(SELECT 1 FROM quality_releases original WHERE original.id=n.source_release_id))
        THEN 1 ELSE json('QUALITY_RECEIVE_CONFLICT') END`).bind(current.itemName,current.lotNumber,followup.id,id));
      if(injectionPin)statements.push(...await injectionPin.statements(user,{quantity:expectedQuantity,scrap:processing.scrap||0,date}));
      if(count.difference)statements.push(d1.prepare(`INSERT INTO injection_receipt_variances
        (release_id,expected_quantity,counted_quantity,reason,actor_id,actor_name) VALUES(?,?,?,?,?,?)`)
        .bind(id,expectedQuantity,receiptQuantity,count.reason,user.id,user.displayName));
      if (!existing&&receiptQuantity>0) statements.push(d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, item_category, unit, lot_number, current_qty, min_qty, reorder_qty, last_movement_at, catalog_item_id)
        VALUES (?, ?, ?, 'qc_release', ?, ?, 0, 0, 0, ?, ?)`).bind(itemId, current.targetWarehouseId, current.itemName, current.unit, current.lotNumber, date, catalogId));
      if(injectionPin&&receiptQuantity>0)statements.push(stockResultGuard(d1,itemId,current.targetWarehouseId,receiptQuantity));
      if(receiptQuantity>0)statements.push(
        d1.prepare("UPDATE inventory_items SET current_qty = current_qty + ?, last_movement_at = ? WHERE id = ?").bind(receiptQuantity, date, itemId),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date,
          requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name${invoiceNo?', invoice_no':''})
          VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${invoiceNo?', ?':''})`).bind(
          `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, current.targetWarehouseId, itemId, current.itemName, current.unit, receiptQuantity, current.lotNumber, date,
          current.createdByUserId, current.createdByName, current.createdByUserId, current.createdByName, user.id, user.displayName,
          current.releaseNo, `دریافت فیزیکی؛ نتیجه QC مستقل و اطلاعاتی است${processing.scrap?`؛ ضایعات ثبت‌شدهٔ عملیات پیش از ورود: ${processing.scrap}`:''}${comment ? `؛ ${comment}` : ""}`, user.id, user.displayName, ...(invoiceNo?[invoiceNo]:[]),
        ),
      );
      if(!processing.inactive&&!processing.grandfathered)statements.push(d1.prepare('INSERT INTO component_processing_receipts(release_id,declared_quantity,received_quantity,scrap_quantity,actor_id,actor_name) VALUES(?,?,?,?,?,?)').bind(id,current.quantity,expectedQuantity,processing.scrap||0,user.id,user.displayName));
      statements.push(
        d1.prepare("UPDATE quality_releases SET qc_status=CASE WHEN status IN ('qc_rejected','rejected','quarantine','quarantined','hold') THEN status WHEN qc_status<>'' THEN qc_status ELSE status END,status = 'received', received_by_user_id = ?, received_by_name = ?, received_at = CURRENT_TIMESTAMP WHERE id = ?").bind(user.id, user.displayName, id),
      );
      if (current.rawSourceType === "ncr_disposal") statements.push(
        d1.prepare(`UPDATE quality_nonconformities SET status = 'closed_disposed', closed_by_name = ?,
          closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND followup_release_id = ?`)
          .bind(user.displayName, current.sourceRecordId, id),
        d1.prepare(`INSERT INTO quality_nonconformity_history (id, ncr_id, action, detail, created_by_user_id, created_by_name)
          VALUES (?, ?, 'warehouse_received', ?, ?, ?)`).bind(`NCH-${crypto.randomUUID().slice(0, 10)}`, current.sourceRecordId,
            `${current.quantity} ${current.unit} در انبار مقصد دریافت و پرونده بسته شد.`, user.id, user.displayName),
      );
      if(['production','packaging_stapler'].includes(current.rawSourceType))statements.push(d1.prepare("UPDATE record_operation_details SET details_json=json_set(details_json,'$.exitDate',?) WHERE record_id=?").bind(date,current.sourceRecordId));
      await d1.batch(statements);
    } else return Response.json({ error: "عملیات بچ کنترل کیفیت شناخته نشد." }, { status: 400 });
    const release = await d1.prepare(`${fields} WHERE q.id = ?`).bind(id).first();
    return Response.json({ release });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof InjectionOutputError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&/INJECTION_OUTPUT_CONFLICT|STOCK_TRANSACTION_CONFLICT/.test(error.message))return Response.json({error:'موجودی یا سند انتقال تزریق تغییر کرده است؛ تازه‌سازی کنید. دریافت دوباره ثبت نشد.'},{status:409});
    if(error instanceof ReadyPackingError)return Response.json({error:error.message},{status:error.status});
    const operationError=operationErrorResponse(error);if(operationError)return operationError;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات کیفیت یا دریافت انبار برای نقش شما فعال نیست." }, { status: 403 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && /malformed JSON|QUALITY_RECEIVE_CONFLICT/i.test(error.message)) return Response.json({ error: "این بچ هم‌زمان تعیین تکلیف شده است؛ اطلاعات را تازه‌سازی کنید. دریافت دوباره ثبت نشد." }, { status: 409 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت عملیات کنترل کیفیت انجام نشد." }, { status: 500 });
  }
}
