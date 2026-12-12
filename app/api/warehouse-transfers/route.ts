import {transferReturnStatements,withReturnHistory} from '../../lib/warehouse-transfer-return.mjs';
import {hasInjectionReturnStockOrigins, ordinaryInventoryOriginSql, isUnknownInjectionReturnStock, injectionReturnStockOriginGuards} from '../../lib/injection-return-stock-origin-guards.mjs';
import {warehouseGuardSql, withWarehouseDiagnostic} from '../../lib/warehouse-diagnostics.mjs';
import {canonicalNumericText,latinDigits} from '../../lib/locale-format.mjs';
import {isValidJalaliDate} from '../../lib/production-period.mjs';
import {activeRawPartsRoutes,rawPartChoices,rawPartsSourceCodes,rawPartsTransferPrefix,RawPartsTransferError,requestRawPartsStatements,deliverRawPartsStatements} from '../../lib/raw-parts-cleanroom.mjs';
import {goodsKeeperId} from '../../lib/jk4-access-names.mjs';
import {exactTransferAvailability,exactTransferBalance} from '../../lib/warehouse-transfer-exact.mjs';
import {requiredOutboundStock} from '../../lib/outbound-stock-quantity.mjs';
import { stockResultGuard } from "../../lib/stock-transaction-guard.mjs";
import { warehouseActionScope, transferCapabilities } from "../../../db/warehouse-access";
import { getD1 } from "../../../db";
import { AuthUser, isProductionManager, requireRolePermission, requireSessionUser, hasRolePermission } from "../../../db/auth";
import { beginOperation, operationErrorResponse } from "../../lib/operation-guard.mjs";
import {qcStockMovementGuard,qcMovementErrorResponse} from '../../lib/qc-receipt-policy.mjs';
import {injectionOutputGenericStockGuard,InjectionOutputError} from '../../lib/injection-output-stock.mjs';
import {existingWarehouseReadIds,historicalAssemblyActionAllowed,historicalWarehouseActionFence,warehouseTransferReadScope} from '../../lib/warehouse-settings.mjs';
import {finishedInboundWarehouseSql,inboundInvoiceText} from '../../lib/inbound-invoice.mjs';

const transferProjection = `t.id, t.transfer_no as transferNo, t.status, t.source_warehouse_id as sourceWarehouseId,
  t.target_warehouse_id as targetWarehouseId, t.item_id as itemId, t.item_name as itemName, t.unit, t.quantity,
  t.lot_number as lotNumber, t.supplier, t.notes, t.requested_by_name as requestedByName,
  t.dispatched_by_name as dispatchedByName, t.received_by_name as receivedByName,
  t.requested_at as requestedAt, t.dispatched_at as dispatchedAt, t.received_at as receivedAt,
  t.qc_status as qcStatus, t.qc_by_name as qcByName, t.qc_comment as qcComment, t.qc_at as qcAt,
  s.name as sourceWarehouseName, d.name as targetWarehouseName, ${finishedInboundWarehouseSql('d')} AS targetIsFinished`;
const transferFrom = `FROM warehouse_transfers t
  JOIN warehouses s ON s.id = t.source_warehouse_id JOIN warehouses d ON d.id = t.target_warehouse_id`;
const transferFields = `SELECT ${transferProjection} ${transferFrom}`;

const text = (payload: Record<string, unknown>, key: string) => String(payload[key] ?? "").trim();
function amount(payload: Record<string, unknown>, key: string) {
  const source = payload[key];
  const raw = typeof source==='string'&&source.trim()?canonicalNumericText(source):source;
  if(raw===null&&source!==null)throw new Error('INVALID_WAREHOUSE_QUANTITY');
  // Empty optional thresholds retain their zero default; objects and booleans are never quantities.
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) return 0;
  if ((typeof raw !== "number" && typeof raw !== "string") ||
    (typeof raw === "string" && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim()))) throw new Error("INVALID_WAREHOUSE_QUANTITY");
  const value = Number(raw);
  // Exact safe whole quantities need no scaling (which would impose an artificial limit).
  // Number() can round an unsafe fractional string to a safe integer: retain its decimal lexeme.
  const [mantissa, exponent = "0"] = String(raw).trim().toLowerCase().split("e");
  const fractionalPlaces = (mantissa.split(".")[1]?.length ?? 0) - Number(exponent);
  const integerLexeme = fractionalPlaces <= 0 || !/[1-9]/.test(mantissa.replace(/[+\-.]/g, "").slice(-fractionalPlaces));
  if (Number.isSafeInteger(value) && (typeof raw === "number" || integerLexeme)) return value;
  const scaled = Math.round(value * 1000);
  if (!Number.isFinite(value) || !Number.isSafeInteger(scaled)) throw new Error("INVALID_WAREHOUSE_QUANTITY");
  return scaled / 1000;
}
const isManager = (user: AuthUser) => isProductionManager(user) || user.roleTitle.includes("سرپرست انبارها");

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS warehouse_transfers (
      id TEXT PRIMARY KEY NOT NULL, transfer_no TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'requested',
      source_warehouse_id TEXT NOT NULL, target_warehouse_id TEXT NOT NULL, item_id TEXT NOT NULL,
      item_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL, lot_number TEXT NOT NULL DEFAULT '', supplier TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      requested_by_user_id TEXT NOT NULL, requested_by_name TEXT NOT NULL,
      dispatched_by_user_id TEXT NOT NULL DEFAULT '', dispatched_by_name TEXT NOT NULL DEFAULT '',
      received_by_user_id TEXT NOT NULL DEFAULT '', received_by_name TEXT NOT NULL DEFAULT '',
      requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, dispatched_at TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL DEFAULT '',
      qc_status TEXT NOT NULL DEFAULT 'not_required', qc_by_user_id TEXT NOT NULL DEFAULT '', qc_by_name TEXT NOT NULL DEFAULT '',
      qc_comment TEXT NOT NULL DEFAULT '', qc_at TEXT NOT NULL DEFAULT ''
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_warehouse_transfers_status_created ON warehouse_transfers(status, requested_at DESC)"),
    d1.prepare("CREATE TABLE IF NOT EXISTS warehouse_user_access (id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, user_id TEXT NOT NULL, can_view INTEGER NOT NULL DEFAULT 1, can_record INTEGER NOT NULL DEFAULT 0, can_edit INTEGER NOT NULL DEFAULT 0, can_approve INTEGER NOT NULL DEFAULT 0, updated_by_user_id TEXT NOT NULL DEFAULT 'system', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
  ]);
  const columns = await d1.prepare("PRAGMA table_info(warehouse_transfers)").all<{ name: string }>();
  const alterations = [
    ["qc_status", "ALTER TABLE warehouse_transfers ADD COLUMN qc_status TEXT NOT NULL DEFAULT 'not_required'"],
    ["qc_by_user_id", "ALTER TABLE warehouse_transfers ADD COLUMN qc_by_user_id TEXT NOT NULL DEFAULT ''"],
    ["qc_by_name", "ALTER TABLE warehouse_transfers ADD COLUMN qc_by_name TEXT NOT NULL DEFAULT ''"],
    ["qc_comment", "ALTER TABLE warehouse_transfers ADD COLUMN qc_comment TEXT NOT NULL DEFAULT ''"],
    ["qc_at", "ALTER TABLE warehouse_transfers ADD COLUMN qc_at TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const missing = alterations.filter(([name]) => !columns.results.some((column) => column.name === name)).map(([, sql]) => d1.prepare(sql));
  if (missing.length) await d1.batch(missing);
  return d1;
}

async function warehouse(d1: D1Database, id: string) {
  return d1.prepare(`SELECT w.id, w.code, w.name, w.keeper_user_id as keeperUserId, w.keeper_name as keeperName,
    ${finishedInboundWarehouseSql('w')} AS isFinished FROM warehouses w WHERE w.id = ? AND w.is_active = 1`).bind(id).first<{ id: string; code: string; name: string; keeperUserId: string; keeperName: string; isFinished: number }>();
}

const assemblyId='WHS-WH-ASSEMBLY';
const hasWarehouseAccess = async (d1: D1Database, user: AuthUser, id: string, approval = false) => {
  const action=approval?'approve':'record';
  return await warehouseActionScope(d1,user,id,action)||await historicalAssemblyActionAllowed(d1,user,id,action);
};
const warehouseCapabilities=async(d1:D1Database,user:AuthUser)=>{
  const result=await transferCapabilities(d1,user);
  if(!result.recordWarehouseIds.includes(assemblyId)&&await hasRolePermission(user,'transfer','record')&&await historicalAssemblyActionAllowed(d1,user,assemblyId,'record'))result.recordWarehouseIds.push(assemblyId);
  if(!result.approveWarehouseIds.includes(assemblyId)&&await hasRolePermission(user,'transfer','approve')&&await historicalAssemblyActionAllowed(d1,user,assemblyId,'approve'))result.approveWarehouseIds.push(assemblyId);
  const routes = [goodsKeeperId,"usr-vahedi"].includes(user.id) ? await activeRawPartsRoutes(d1) : [];
  const requestRoutes = routes.filter(route => route.cleanroom.keeperUserId === user.id);
  const deliveryRoutes = routes.filter(route => route.source.keeperUserId === user.id);
  const rawPartsSources = requestRoutes.length && await hasRolePermission(user,"transfer","approve")
    ? requestRoutes.map(({source}) => ({code:source.code,name:source.name})) : [];
  const rawPartsDeliveryWarehouseIds = deliveryRoutes.length && await hasRolePermission(user,"transfer","record")
    ? deliveryRoutes.map(({source}) => source.id) : [];
  const own=await d1.prepare("SELECT id FROM warehouses WHERE keeper_user_id=? AND is_active=1").bind(user.id).all<{id:string}>();
  return { ...result, returnWarehouseIds:own.results.map(row=>row.id).filter(id=>result.approveWarehouseIds.includes(id)),
    canRequestRawParts: rawPartsSources.length > 0,
    canDeliverRawParts: rawPartsDeliveryWarehouseIds.length > 0,
    rawPartsSources, rawPartsDeliveryWarehouseIds,
  };
};

async function markTransferKinds(d1:D1Database,rows:Record<string,unknown>[]){
  rows = await withReturnHistory(d1,rows);
  rows = rows.map(row => String(row.transferNo).startsWith(rawPartsTransferPrefix) ? {...row,isRawPartsRequest:true} : row);
  if(!rows.length||!await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchase_cleanroom_handoffs'").first())return rows;
  const ids=rows.map(r=>String(r.id));
  const linked=(await d1.prepare(`SELECT transfer_id FROM purchase_cleanroom_handoffs WHERE transfer_id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all<{transfer_id:string}>()).results;
  const selected=new Set(linked.map(r=>r.transfer_id));return rows.map(r=>selected.has(String(r.id))?{...r,isPurchaseCleanroom:true}:r);
}

async function visibleTransfers(d1: D1Database, user: AuthUser) {
  const scope = warehouseTransferReadScope(user.id, existingWarehouseReadIds(user),
    isManager(user) || await hasRolePermission(user, "qc-inspections", "view"));
  const result = await d1.prepare(`${transferFields} WHERE ${scope.sql} ORDER BY t.requested_at DESC LIMIT 200`)
    .bind(...scope.args).all();
  return markTransferKinds(d1,result.results);
}

async function pagedVisibleTransfers(d1: D1Database, user: AuthUser, cursor: [string,string] | null, pageSize: number) {
  const {sql, args: values} = warehouseTransferReadScope(user.id, existingWarehouseReadIds(user),
    isManager(user) || await hasRolePermission(user,"qc-inspections","view"));
  const cursorFilter = cursor ? " AND (t.requested_at < ? OR (t.requested_at = ? AND t.id < ?))" : "";
  if (cursor) values.push(cursor[0],cursor[0],cursor[1]);
  const result = await d1.prepare(`${transferFields} WHERE ${sql}${cursorFilter} ORDER BY t.requested_at DESC, t.id DESC LIMIT ?`)
    .bind(...values,pageSize+1).all<{id:string;requestedAt:string}>();
  const transfers = result.results.slice(0,pageSize);
  const last = transfers.at(-1);
  return {transfers:await markTransferKinds(d1,transfers),nextCursor:result.results.length > pageSize && last ? JSON.stringify([last.requestedAt,last.id]) : null};
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "transfer", "view")) return Response.json({ error: "مجوز مشاهده انتقال انبار برای نقش شما فعال نیست." }, { status: 403 });
    const url = new URL(request.url);
    if (url.searchParams.get("rawParts") === "1") {
      const sourceCode = url.searchParams.get("sourceCode") ?? rawPartsSourceCodes[0];
      if (!rawPartsSourceCodes.includes(sourceCode)) return Response.json({error:"انبار مبدأ درخواست قطعه معتبر نیست."},{status:400});
      const d1 = getD1(), routes = await activeRawPartsRoutes(d1);
      const route = routes.find(({source}) => source.code === sourceCode);
      if (route?.cleanroom.keeperUserId !== user.id || !await hasRolePermission(user,"transfer","approve"))
        return Response.json({error:"مجوز درخواست قطعه از این انبار فعال نیست."},{status:403});
      return Response.json({items:await rawPartChoices(d1,route.source)},{headers:{"Cache-Control":"private, no-store"}});
    }
    const cursorText = url.searchParams.get("cursor");
    let cursor: [string,string] | null = null;
    if (cursorText) {
      try {
        const parsed: unknown = JSON.parse(cursorText);
        if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(value => typeof value === "string" && value.length > 0 && value.length <= 100)) cursor = parsed as [string,string];
      } catch { /* Return a validation error below. */ }
      if (!cursor) return Response.json({error:"نشانی صفحهٔ حواله‌ها نامعتبر است."},{status:400});
    }
    const requestedSize = Number(url.searchParams.get("pageSize") || 100);
    const pageSize = Number.isInteger(requestedSize) ? Math.max(20,Math.min(requestedSize,200)) : 100;
    const d1 = getD1();
    return Response.json({...await pagedVisibleTransfers(d1,user,cursor,pageSize), permissions: await warehouseCapabilities(d1,user) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: "دریافت حواله های انتقال انجام نشد." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    if (action === "request-raw-parts" || action === "deliver-raw-parts")
      return await handleRawParts(request, user, action, payload);
    const returning=action==="reject-delivery"||action==="confirm-return";
    if (!returning && !["create","dispatch","receive","qc-approve","qc-reject"].includes(action)) return Response.json({error:"عملیات حواله شناخته نشد."},{status:400});
    if(returning)await requireRolePermission(user,"transfer","view");
    await requireRolePermission(user, "transfer", returning || action === "qc-approve" || action === "qc-reject" || action === "receive" ? "approve" : "record");
    if (action === "qc-approve" || action === "qc-reject") return Response.json({error:"تأیید یا رد مرحله QC غیرفعال است؛ نتیجه واقعی را در فرم بازرسی ثبت کنید. QC مانع عملیات نیست."},{status:409});
    if (action === "create") amount(payload, "quantity");
    const d1 = await ensureSchema();
    const existingTransfer = action === "create" ? null : await d1.prepare(`${transferFields} WHERE t.id = ?`).bind(text(payload,"id")).first<{ status: string; qcStatus: string; sourceWarehouseId: string; targetWarehouseId: string; itemId: string; itemName: string; unit: string; quantity: number; lotNumber: string; supplier: string; transferNo: string; requestedByName: string; dispatchedByName: string; notes: string }>();
    if(action!=="create" && !existingTransfer)return Response.json({error:"حواله انتقال پیدا نشد."},{status:404});
    // Replays must pass today's role and warehouse scope before reading the receipt.
    const warehouseId=action==="create"?text(payload,"sourceWarehouseId"):(action==="receive"||action==="reject-delivery")?existingTransfer!.targetWarehouseId:existingTransfer!.sourceWarehouseId;
    const grant=returning||action==='receive'?'approve':'record';
    const legacy=await historicalAssemblyActionAllowed(d1,user,warehouseId,grant);
    if((returning&&(await warehouse(d1,warehouseId))?.keeperUserId!==user.id)||!await hasWarehouseAccess(d1,user,warehouseId,grant==="approve"))return Response.json({error:"مجوز عملیات در این انبار فعال نیست."},{status:403});
    if (existingTransfer?.transferNo.startsWith(rawPartsTransferPrefix))
      return Response.json({error:"تحویل این درخواست از دکمهٔ «ثبت تحویل به کلین‌روم» انجام می‌شود."},{status:409});
    const sourceStockId=action==='create'?text(payload,'itemId'):existingTransfer!.itemId;
    const originTable=await hasInjectionReturnStockOrigins(d1);
    if(await isUnknownInjectionReturnStock(d1,originTable,sourceStockId))return Response.json({error:'حوالهٔ عادی برای برگشت تزریق با منشأ نامعلوم مجاز نیست؛ تحویل ماده را از مسیر تزریق ثبت کنید.'},{status:409});
    const sourceOriginGuards=injectionReturnStockOriginGuards(d1,originTable,sourceStockId);
    const injectionStockGuard=await injectionOutputGenericStockGuard(d1,sourceStockId);
    const operation=await beginOperation(d1,request,user.id,`transfer:${action}`,payload);
    const commit=(statements:D1PreparedStatement[],result:{id:string})=>operation.commit(
      legacy?[historicalWarehouseActionFence(d1,user,warehouseId,grant,'TRANSFER_SCOPE_CONFLICT'),...statements]:statements,
      result,
    );
    const respond=async(id:string)=>Response.json({documentId:id,transfers:await visibleTransfers(d1,user),permissions:await warehouseCapabilities(d1,user)});
    return await operation.run(async()=>{
    if(existingTransfer && await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='purchase_cleanroom_handoffs'").first() && await d1.prepare('SELECT transfer_id FROM purchase_cleanroom_handoffs WHERE transfer_id=?').bind(text(payload,'id')).first())return Response.json({error:'حوالهٔ خرید کلین‌روم فقط از بخش تحویل خرید و دریافت شمارش‌شده قابل ثبت است.'},{status:409});
    let documentId=text(payload,"id");
    if (action === "create") {
      const sourceWarehouseId = text(payload, "sourceWarehouseId");
      const targetWarehouseId = text(payload, "targetWarehouseId");
      const itemId = text(payload, "itemId");
      const quantity = amount(payload, "quantity");
      const movementDate = text(payload, "movementDate");
      if (!sourceWarehouseId || !targetWarehouseId || sourceWarehouseId === targetWarehouseId || !itemId || quantity <= 0 || !movementDate) return Response.json({ error: "مبدا، مقصد، کالا، مقدار و تاریخ حواله الزامی است." }, { status: 400 });
      const requiredSourceQty = requiredOutboundStock(canonicalNumericText(payload.quantity)??payload.quantity, quantity);
      if (!await hasWarehouseAccess(d1, user, sourceWarehouseId)) return Response.json({ error: "برای درخواست حواله از این انبار دسترسی ندارید." }, { status: 403 });
      const item = await d1.prepare("SELECT id, item_name as itemName, unit, lot_number as lotNumber, supplier, current_qty as currentQty FROM inventory_items WHERE id = ? AND warehouse_id = ?").bind(itemId, sourceWarehouseId).first<{ id: string; itemName: string; unit: string; lotNumber: string; supplier: string; currentQty: number }>();
      if (!item || Number(item.currentQty) < requiredSourceQty) return Response.json({ error: "کالای انتخابی یا موجودی آن در انبار مبدا کافی نیست." }, { status: 400 });
      const availability=await exactTransferAvailability(d1,item.id,sourceWarehouseId,requiredSourceQty);
      const target = await warehouse(d1, targetWarehouseId);
      if (!target) return Response.json({ error: "انبار مقصد فعال نیست." }, { status: 400 });
      const qcStatus = ["WH-CLEAN", "WH-PACK", "WH-FIN"].includes(target.code) ? "pending" : "not_required";
      const id = `TR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const transferNo = `HVL-${String(Date.now()).slice(-8)}-${id.slice(-6)}`;
      await commit([injectionStockGuard,...sourceOriginGuards,...availability.guards,d1.prepare(`INSERT INTO warehouse_transfers (id, transfer_no, source_warehouse_id, target_warehouse_id, item_id, item_name, unit, quantity, lot_number, supplier, notes, requested_by_user_id, requested_by_name, requested_at, qc_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, transferNo, sourceWarehouseId, targetWarehouseId, item.id, item.itemName, item.unit, quantity, item.lotNumber, item.supplier, text(payload, "notes"), user.id, user.displayName, movementDate, qcStatus)],{id});
      documentId=id;
    } else {
      const id = text(payload, "id");
      const current = existingTransfer;
      if (!current) return Response.json({ error: "حواله انتقال پیدا نشد." }, { status: 404 });
      const movementDate = text(payload, "movementDate") || new Intl.DateTimeFormat("fa-IR-u-ca-persian", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));
      if (returning) {
        try {
          const statements=await transferReturnStatements(d1,user,action,id,current,payload);
          await commit([injectionStockGuard,...sourceOriginGuards,...statements],{id});
        } catch(error) {
          const response=operationErrorResponse(error);
          if(response)return response;
          throw error;
        }
      } else if (action === "dispatch") {
        const source = await warehouse(d1, current.sourceWarehouseId);
        if (!await hasWarehouseAccess(d1, user, current.sourceWarehouseId)) return Response.json({ error: "برای ارسال از انبار مبدا مجوز ثبت لازم است." }, { status: 403 });
        if (current.status !== "requested") return Response.json({ error: "این حواله قبلا ارسال یا تعیین تکلیف شده است." }, { status: 400 });
        const item = await d1.prepare("SELECT id, current_qty as currentQty FROM inventory_items WHERE id = ? AND warehouse_id = ?").bind(current.itemId, current.sourceWarehouseId).first<{ id: string; currentQty: number }>();
        if (!item || Number(item.currentQty) < Number(current.quantity)) return Response.json({ error: "موجودی مبدا برای ارسال این حواله کافی نیست." }, { status: 400 });
        const availability=await exactTransferAvailability(d1,item.id,current.sourceWarehouseId,Number(current.quantity),warehouseGuardSql('stock-balance'));
        const balance=exactTransferBalance(d1,item.id,current.sourceWarehouseId,availability.currentQuantity,-Number(current.quantity),false,warehouseGuardSql('stock-balance'));
        await commit([
          injectionStockGuard,
          ...sourceOriginGuards,
          ...availability.guards,balance.guard,
          await qcStockMovementGuard(d1,current.itemName,current.lotNumber),
          d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM warehouse_transfers t JOIN inventory_items i ON i.id = t.item_id
            WHERE t.id = ? AND t.status = 'requested' AND i.warehouse_id = t.source_warehouse_id AND i.current_qty >= t.quantity)
            THEN 1 ELSE ${warehouseGuardSql('transfer-state')} END`).bind(id),
          d1.prepare("UPDATE inventory_items SET current_qty = ?, last_movement_at = ? WHERE id = ?").bind(balance.nextQuantity, movementDate, item.id),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name)
            VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, current.sourceWarehouseId, item.id, current.itemName, current.unit, current.quantity, current.supplier, current.lotNumber, movementDate, current.requestedByName, user.id, user.displayName, source?.keeperUserId || user.id, source?.keeperName || user.displayName, current.transferNo, current.notes || "ارسال انتقال بین انبارها", user.id, user.displayName),
          d1.prepare("UPDATE warehouse_transfers SET status = 'dispatched', dispatched_by_user_id = ?, dispatched_by_name = ?, dispatched_at = ? WHERE id = ?").bind(user.id, user.displayName, movementDate, id),
        ],{id});
      } else if (action === "receive") {
        const target = await warehouse(d1, current.targetWarehouseId);
        if (!await hasWarehouseAccess(d1, user, current.targetWarehouseId, true)) return Response.json({ error: "تأیید دریافت فقط برای انباردار مقصد یا کاربر تأییدکننده این انبار فعال است." }, { status: 403 });
        if (current.status !== "dispatched") return Response.json({ error: "فقط حواله ارسال شده قابل تایید دریافت است." }, { status: 400 });
        if (!Number.isFinite(current.quantity) || current.quantity <= 0) return Response.json({ error: "مقدار حواله برای ساخت Lot مقصد باید عدد معتبر بیشتر از صفر باشد." }, { status: 400 });
        const invoiceNo=target?.isFinished?inboundInvoiceText(payload.invoiceNo):'';
        const sourceItem = await d1.prepare("SELECT catalog_item_id as catalogItemId FROM inventory_items WHERE id = ?").bind(current.itemId).first<{ catalogItemId: string | null }>();
        const existing = await d1.prepare(`SELECT id,current_qty AS currentQty FROM inventory_items WHERE warehouse_id = ? AND item_name = ? AND lot_number = ? AND unit = ? AND COALESCE(catalog_item_id, '') = ? AND ${ordinaryInventoryOriginSql(originTable)} LIMIT 1`).bind(current.targetWarehouseId, current.itemName, current.lotNumber, current.unit, sourceItem?.catalogItemId || "").first<{ id: string; currentQty: number }>();
        const itemId = existing?.id || `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        const destinationInjectionGuard=existing?await injectionOutputGenericStockGuard(d1,existing.id):null;
        const statements: D1PreparedStatement[] = [
          injectionStockGuard,
          ...(destinationInjectionGuard?[destinationInjectionGuard]:[]),
          ...sourceOriginGuards,
          ...injectionReturnStockOriginGuards(d1,originTable,itemId),
          await qcStockMovementGuard(d1,current.itemName,current.lotNumber),
          d1.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM warehouse_transfers WHERE id = ? AND status = 'dispatched') THEN 1 ELSE json('TRANSFER_RECEIVE_CONFLICT') END`).bind(id)];
        if (!existing) statements.push(d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, item_name, item_category, unit, supplier, lot_number, current_qty, min_qty, last_movement_at, catalog_item_id)
          VALUES (?, ?, ?, 'transfer', ?, ?, ?, 0, 0, ?, ?)`).bind(itemId, current.targetWarehouseId, current.itemName, current.unit, current.supplier, current.lotNumber, movementDate, sourceItem?.catalogItemId || ""));
        const balance=exactTransferBalance(d1,itemId,current.targetWarehouseId,Number(existing?.currentQty||0),Number(current.quantity));
        statements.push(
          balance.guard,
          stockResultGuard(d1, itemId, current.targetWarehouseId, current.quantity),
          d1.prepare("UPDATE inventory_items SET current_qty = ?, last_movement_at = ? WHERE id = ?").bind(balance.nextQuantity, movementDate, itemId),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date, requester_name, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name${invoiceNo?', invoice_no':''})
            VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${invoiceNo?', ?':''})`).bind(`MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, current.targetWarehouseId, itemId, current.itemName, current.unit, current.quantity, current.supplier, current.lotNumber, movementDate, current.requestedByName, current.dispatchedByName || "انبار مبدا", target?.keeperUserId || user.id, target?.keeperName || user.displayName, current.transferNo, current.notes || "دریافت انتقال بین انبارها", user.id, user.displayName, ...(invoiceNo?[invoiceNo]:[])),
          d1.prepare("UPDATE warehouse_transfers SET status = 'received', received_by_user_id = ?, received_by_name = ?, received_at = ? WHERE id = ?").bind(user.id, user.displayName, movementDate, id),
        );
        await commit(statements,{id});
      } else return Response.json({ error: "عملیات حواله شناخته نشد." }, { status: 400 });
    }
    return respond(documentId);
    },async({id}: {id:string})=>respond(id),undefined,
      action==='dispatch'?(response,reason)=>withWarehouseDiagnostic(response,'transfer:dispatch',reason):undefined);
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof InjectionOutputError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&error.message.includes('INJECTION_OUTPUT_CONFLICT'))return Response.json({error:'این موجودی به رسید تولید تزریق متصل شده است؛ انتقال را از دریافت بچ کلین‌روم انجام دهید.'},{status:409});
    if (error instanceof Error && error.message === "INVALID_WAREHOUSE_QUANTITY") return Response.json({ error: "مقدار باید عدد معتبر و متناهی با دقت قابل ثبت باشد." }, { status: 422 });
    const operationResponse=operationErrorResponse(error);if(operationResponse)return operationResponse;
    const qcError=qcMovementErrorResponse(error);if(qcError)return qcError;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات انتقال برای نقش شما فعال نیست." }, { status: 403 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    if (error instanceof Error && /malformed JSON|TRANSFER_.*CONFLICT/i.test(error.message)) return Response.json({ error: "وضعیت حواله یا موجودی تغییر کرده است؛ صفحه را تازه‌سازی کنید. عملیات تکراری ثبت نشد." }, { status: 409 });
    return Response.json({ error: error instanceof Error ? error.message : "ثبت حواله انتقال انجام نشد." }, { status: 500 });
  }
}

async function handleRawParts(request:Request,user:AuthUser,action:"request-raw-parts"|"deliver-raw-parts",payload:Record<string,unknown>) {
  const requesting = action === "request-raw-parts";
  await requireRolePermission(user,"transfer","view");
  await requireRolePermission(user,"transfer",requesting?"approve":"record");
  const d1 = getD1(), routes = (await activeRawPartsRoutes(d1)).filter(route =>
    (requesting ? route.cleanroom.keeperUserId : route.source.keeperUserId) === user.id);
  if (!routes.length)
    return Response.json({error:"این عملیات فقط برای مسئول انبار همین مسیر مجاز است."},{status:403});
  const id = requesting ? `TR-${crypto.randomUUID()}` : text(payload,"id");
  const sourceCode = text(payload,"sourceCode") || rawPartsSourceCodes[0];
  if (requesting && !rawPartsSourceCodes.includes(sourceCode))
    return Response.json({error:"انبار مبدأ درخواست قطعه معتبر نیست."},{status:400});
  const transfer = requesting ? null : await d1.prepare(`SELECT ${transferProjection}, t.requested_by_user_id AS requestedById ${transferFrom}
    WHERE t.id=? AND t.transfer_no LIKE ?`).bind(id,`${rawPartsTransferPrefix}%`)
    .first<{sourceWarehouseId:string;targetWarehouseId:string}>();
  if (!requesting && !transfer) return Response.json({error:"درخواست قطعه برای این مسیر پیدا نشد."},{status:404});
  const route = routes.find(({source,cleanroom}) => requesting ? source.code === sourceCode
    : transfer?.sourceWarehouseId === source.id && transfer.targetWarehouseId === cleanroom.id);
  if (!route) return Response.json({error:"مجوز درخواست یا تحویل قطعه از این انبار فعال نیست."},{status:403});
  const date = latinDigits(text(payload,"movementDate")).replaceAll("-","/");
  const movementDate = date || (requesting ? "" : latinDigits(new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone:"Asia/Tehran", year:"numeric", month:"2-digit", day:"2-digit",
  }).format(new Date())));
  if (!isValidJalaliDate(movementDate))
    return Response.json({error:"تاریخ معتبر را از تقویم انتخاب کنید."},{status:400});
  const operation = await beginOperation(d1,request,user.id,`transfer:${action}`,payload);
  const respond = async (documentId:string) => Response.json({
    documentId, transfers:await visibleTransfers(d1,user), permissions:await warehouseCapabilities(d1,user),
  });
  return operation.run(async () => {
    try {
      if (requesting) {
        const quantityText = canonicalNumericText(payload.quantity);
        const quantity = Number(quantityText);
        const itemId = text(payload,"itemId"), notes = text(payload,"notes");
        if (!quantityText || !/^\d+$/.test(quantityText) || !Number.isSafeInteger(quantity) || quantity <= 0 || !itemId || notes.length > 1000)
          return Response.json({error:"قطعه، تعداد صحیح مثبت و حداکثر ۱۰۰۰ نویسه توضیح وارد کنید."},{status:400});
        const transferNo = `${rawPartsTransferPrefix}${id.slice(-12).toUpperCase()}`;
        const statements = await requestRawPartsStatements(d1,route,user,{id,transferNo,itemId,quantity,movementDate,notes});
        await operation.commit(statements,{id});
      } else if (transfer) {
        const statements = await deliverRawPartsStatements(d1,route,user,transfer,movementDate);
        await operation.commit(statements,{id});
      }
      return respond(id);
    } catch (error) {
      if (error instanceof RawPartsTransferError) return Response.json({error:error.message},{status:error.status});
      throw error;
    }
  },async result=>respond(result.id));
}
