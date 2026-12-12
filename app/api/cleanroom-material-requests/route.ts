import {readCleanroomStock,allocateCleanroomCount,countedLineStatements} from "../../lib/cleanroom-stock.mjs";
import {warehouseGuardSql, withWarehouseDiagnostic} from '../../lib/warehouse-diagnostics.mjs';
import {safeBomAmount} from '../../lib/bom-amount.mjs';
import {isAuthenticityBomLine,retiredAuthenticityBomMessage} from '../../lib/bom-authenticity-policy.mjs';
import { activeCleanroomCustody, isCleanroomProductionSupervisor as isProductionSupervisor, mayReadCleanroomRequests } from "../../lib/cleanroom-custody.mjs";
import { cleanroomMatches } from "../../lib/cleanroom-matching.mjs";
import { getD1 } from "../../../db";
import { warehouseActionScope } from "../../../db/warehouse-access";
import { isProductionManager, requireRolePermission, requireSessionUser } from "../../../db/auth";
import { isQaOwner } from "../../lib/qa-role.mjs";
import { beginOperation, operationErrorResponse } from "../../lib/operation-guard.mjs";
import {cancelCleanroomRemainder,CleanroomResolutionError} from '../../lib/cleanroom-resolution.mjs';
import {editCleanroomRequest,CleanroomEditError} from '../../lib/cleanroom-request-edit.mjs';
import {assemblyPartReturnData,returnAssemblyPart,AssemblyPartReturnError,attachAssemblyPartReturns} from '../../lib/assembly-part-return.mjs';

type RequestLineInput = { catalogItemId?: unknown; bomLineId?: unknown; inventoryItemId?: unknown; requestedQty?: unknown };
type FulfillmentInput = { lineId?: unknown; inventoryItemId?: unknown; quantity?: unknown };

const requestFields = `SELECT r.id, r.request_no as requestNo, r.production_order_id as productionOrderId,
  r.order_code as orderCode, r.product_name as productName, r.bom_revision_id as bomRevisionId,
  r.bom_revision_no as bomRevisionNo, r.cleanroom_warehouse_id as cleanroomWarehouseId,
  r.status, r.needed_date as neededDate, r.notes, r.requested_by_user_id as requestedByUserId,
  r.requested_by_name as requestedByName, r.completed_by_name as completedByName,
  r.completed_at as completedAt, r.created_at as createdAt,
  COALESCE((SELECT o.status FROM production_orders o WHERE o.id=r.production_order_id),'') as productionOrderStatus,
  (SELECT count(*) FROM cleanroom_material_request_history h WHERE h.request_id=r.id) as revision
  FROM cleanroom_material_requests r`;

type CleanroomBomSource={id:string;section:string;itemName:string;itemCode:string;quantity:string;unit:string;catalogItemId?:string;catalogCode?:string;catalogName?:string;baseUnit?:string;productName?:string;el009LinePolicy?:string};
function cleanroomBomQuantity(source: CleanroomBomSource, fromBom: boolean) {
  if (!fromBom) return 0;
  if(source.itemCode?.toUpperCase()==='EL009'&&(!source.catalogItemId||source.catalogCode?.toUpperCase()!=='EL009'||!source.baseUnit))throw Object.assign(new Error('هویت لیبل معتبر نیست.'),{code:'INVALID_BOM_QTY'});
  const amount = safeBomAmount(source,source.catalogItemId&&source.baseUnit?[{id:source.catalogItemId,code:source.catalogCode,baseUnit:source.baseUnit}]:[]);
  if (!amount.valid || !Number.isFinite(amount.amount) || amount.amount <= 0)
    throw Object.assign(new Error("مقدار یا واحد ردیف BOM معتبر نیست؛ ابتدا مرجع را اصلاح کنید."), {code:"INVALID_BOM_QTY"});
  return amount.amount;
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
    d1.prepare(`CREATE TABLE IF NOT EXISTS cleanroom_material_request_omissions (
      line_id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL,
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
  const requests = await d1.prepare(`${requestFields} ORDER BY r.created_at DESC, r.id DESC`).all<Record<string, unknown>>();
  const lines = await d1.prepare(`SELECT id, request_id as requestId, bom_line_id as bomLineId, section,
    item_name as itemName, item_code as itemCode, unit, per_product_qty as perProductQty,
    requested_qty as requestedQty, delivered_qty as deliveredQty,
    EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=cleanroom_material_request_lines.id) as omitted,
    COALESCE((SELECT SUM(c.quantity) FROM assembly_consumptions c WHERE c.request_line_id = cleanroom_material_request_lines.id), 0) as consumedQty,
    inventory_item_id as inventoryItemId,
    lot_number as lotNumber, updated_at as updatedAt FROM cleanroom_material_request_lines
    ORDER BY request_id, section, item_name`).all<Record<string, unknown>>();
  const history = await d1.prepare(`SELECT id, request_id as requestId, action, detail,
    created_by_name as createdByName, created_at as createdAt FROM cleanroom_material_request_history
    ORDER BY created_at DESC, id DESC`).all<Record<string, unknown>>();
  const groupedLines = new Map<string, Record<string, unknown>[]>();
  for (const line of await attachAssemblyPartReturns(d1,lines.results)) {
    const requestId = String(line.requestId);
    groupedLines.set(requestId, [...(groupedLines.get(requestId) || []), line]);
  }
  return {
    requests: requests.results.map((request) => ({ ...request, lines: groupedLines.get(String(request.id)) || [] })),
    history: history.results,
  };
}

type PageCursor = [string, string];

function parsePageCursor(value: string | null): PageCursor | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(part => typeof part === "string" && part.length > 0 && part.length <= 100)) return parsed as PageCursor;
  } catch { /* Invalid cursor is rejected by GET. */ }
  throw new Error("INVALID_CURSOR");
}

async function requestPage(d1: D1Database, cursor: PageCursor | null, pageSize: number) {
  const filter = cursor ? " WHERE (r.created_at < ? OR (r.created_at = ? AND r.id < ?))" : "";
  const values = cursor ? [cursor[0], cursor[0], cursor[1]] : [];
  const result = await d1.prepare(`${requestFields}${filter} ORDER BY r.created_at DESC, r.id DESC LIMIT ?`)
    .bind(...values, pageSize + 1).all<Record<string, unknown>>();
  const requests = result.results.slice(0, pageSize);
  const ids = requests.map(row => String(row.id));
  const lines = ids.length ? await d1.prepare(`SELECT id, request_id as requestId, bom_line_id as bomLineId, section,
    item_name as itemName, item_code as itemCode, unit, per_product_qty as perProductQty,
    requested_qty as requestedQty, delivered_qty as deliveredQty,
    EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=cleanroom_material_request_lines.id) as omitted,
    COALESCE((SELECT SUM(c.quantity) FROM assembly_consumptions c WHERE c.request_line_id = cleanroom_material_request_lines.id), 0) as consumedQty,
    inventory_item_id as inventoryItemId, lot_number as lotNumber, updated_at as updatedAt
    FROM cleanroom_material_request_lines WHERE request_id IN (${ids.map(() => "?").join(",")})
    ORDER BY request_id, section, item_name`).bind(...ids).all<Record<string, unknown>>() : {results: []};
  const grouped = new Map<string, Record<string, unknown>[]>();
  for (const line of await attachAssemblyPartReturns(d1,lines.results)) {
    const requestId = String(line.requestId);
    grouped.set(requestId, [...(grouped.get(requestId) || []), line]);
  }
  const last = requests.at(-1);
  return {
    requests: requests.map(row => ({...row, lines: grouped.get(String(row.id)) || []})),
    nextCursor: result.results.length > pageSize && last ? JSON.stringify([last.createdAt, last.id]) : null,
  };
}

async function historyPage(d1: D1Database, cursor: PageCursor | null, pageSize: number) {
  const filter = cursor ? " WHERE (created_at < ? OR (created_at = ? AND id < ?))" : "";
  const values = cursor ? [cursor[0], cursor[0], cursor[1]] : [];
  const result = await d1.prepare(`SELECT id, request_id as requestId, action, detail,
    created_by_name as createdByName, created_at as createdAt FROM cleanroom_material_request_history
    ${filter} ORDER BY created_at DESC, id DESC LIMIT ?`).bind(...values, pageSize + 1).all<Record<string, unknown>>();
  const history = result.results.slice(0, pageSize);
  const last = history.at(-1);
  return {history, historyNextCursor: result.results.length > pageSize && last ? JSON.stringify([last.createdAt, last.id]) : null};
}


function notificationStatements(d1: D1Database, userId: string, key: string, title: string, detail: string) {
  if (!userId) return [];
  return [d1.prepare(`INSERT OR IGNORE INTO user_notifications (id, dedupe_key, user_id, title, detail, target_view)
    VALUES (?, ?, ?, ?, ?, 'cleanroom-requests')`).bind(`NTF-${crypto.randomUUID()}`, key, userId, title, detail)];
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user,"cleanroom-requests","view");
    const d1 = getD1();
    const cleanroom = await activeCleanroomCustody(d1);
    if (!await mayReadCleanroomRequests(user, cleanroom, isProductionManager(user), (id: string) => warehouseActionScope(d1, user, id, "view"))) {
      return Response.json({ error: "مشاهده درخواست‌های کلین‌روم برای نقش شما فعال نیست." }, { status: 403 });
    }
    const url = new URL(request.url);
    if(url.searchParams.get('returnSources')==='1'){
      await requireRolePermission(user,'cleanroom-requests','approve');
      return Response.json(await assemblyPartReturnData(d1,user,{search:url.searchParams.get('search')||'',cursor:url.searchParams.get('cursor')||''}));
    }
    const pageType = url.searchParams.get("pageType") || "requests";
    if (!['requests','history'].includes(pageType)) return Response.json({error:"نوع صفحهٔ درخواست نامعتبر است."},{status:400});
    const cursor = parsePageCursor(url.searchParams.get("cursor"));
    const requestedSize = Number(url.searchParams.get("pageSize") || 100);
    const pageSize = Number.isInteger(requestedSize) ? Math.max(20, Math.min(requestedSize, 200)) : 100;
    if (pageType === "history") return Response.json(await historyPage(d1, cursor, pageSize));
    const stock = cleanroom ? Array.from((await readCleanroomStock(d1,cleanroom.id)).items.values())
      .sort((a,b)=>a.itemName.localeCompare(b.itemName,'fa') || a.lotNumber.localeCompare(b.lotNumber)) : [];
    return Response.json({ ...(await requestPage(d1,cursor,pageSize)), ...(cursor ? {history:[],historyNextCursor:null} : await historyPage(d1,null,pageSize)), stock, canDeliver: Boolean(cleanroom && cleanroom.keeperUserId === user.id) });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof AssemblyPartReturnError)return Response.json({error:error.message},{status:error.status});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message === "ROLE_PERMISSION_DENIED" ? 403 : error instanceof Error && error.message === "INVALID_CURSOR" ? 400 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت درخواست‌های کلین‌روم انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = String(payload.action || "create");
    if(!["create","deliver","cancel","update","return"].includes(action))return Response.json({error:"عملیات شناخته نشد."},{status:400});
    await requireRolePermission(user, "cleanroom-requests", action === "create" ? "record" : action==='update'?'edit':"approve");
    if(action==='cancel'&&!isProductionManager(user)&&!isQaOwner(user))return Response.json({error:'لغو مانده فقط برای مدیر مجاز فعال است.'},{status:403});
    const d1 = await ensureSchema();
    const cleanroom = await activeCleanroomCustody(d1);
    if (!cleanroom) return Response.json({ error: "انبار کلین‌روم فعال تعریف نشده است." }, { status: 400 });

    if(action==="create" && !isProductionSupervisor(user))return Response.json({error:"ثبت درخواست قطعه فقط برای سرپرست یا کمک‌سرپرست تولید فعال است."},{status:403});
    if(action==='update'&&!isProductionSupervisor(user)&&!isProductionManager(user))return Response.json({error:'ویرایش درخواست قطعه برای این نقش فعال نیست.'},{status:403});
    if(action==="deliver"||action==='return'){
      if(cleanroom.keeperUserId !== user.id)return Response.json({error:"ثبت تحویل فقط برای مسئول یا تأییدکننده انبار کلین‌روم فعال است."},{status:403});
    }
    const operation=await beginOperation(d1,request,user.id,`cleanroom:${action}`,payload);
    const respond=async(id:string)=>Response.json({documentId:id,...await(action==='return'?assemblyPartReturnData(d1,user):loadRequests(d1))});
    return await operation.run(async()=>{
    let documentId="";

    if(action==='return'){
      try{documentId=await returnAssemblyPart(d1,user,payload,(statements:D1PreparedStatement[],result:{id:string})=>operation.commit(statements,result));}
      catch(error){if(error instanceof AssemblyPartReturnError)return Response.json({error:error.message},{status:error.status});throw error;}
    } else if(action==='update'){
      try{documentId=await editCleanroomRequest(d1,user,payload,(statements:D1PreparedStatement[],result:{id:string})=>operation.commit(statements,result),{allowAll:isProductionManager(user)||isQaOwner(user),warehouseId:cleanroom.id});}
      catch(error){if(error instanceof CleanroomEditError)return Response.json({error:error.message},{status:error.status});throw error;}
    } else if(action==='cancel'){
      documentId=await cancelCleanroomRemainder(d1,user,payload,(statements:D1PreparedStatement[],result:{id:string})=>operation.commit(statements,result));
    } else if (action === "create") {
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
      const activeProductBomSql = `SELECT p.name as productName, r.id as bomRevisionId, r.revision_no as bomRevisionNo
        FROM products p JOIN bom_revisions r ON r.product_id = p.id
        WHERE p.id = ? AND p.is_active = 1 AND r.status = 'active' ORDER BY r.revision_no DESC LIMIT 1`;
      const productBom = !order && productId ? await d1.prepare(activeProductBomSql)
        .bind(productId).first<{ productName: string; bomRevisionId: string; bomRevisionNo: number }>() : null;
      if (productId && !order && !productBom) return Response.json({ error: "BOM فعال محصول انتخاب‌شده در دسترس نیست." }, { status: 400 });
      const context = order || productBom;
      if (order) {
        const existing = await d1.prepare("SELECT id FROM cleanroom_material_requests WHERE production_order_id = ? AND status <> 'cancelled' LIMIT 1").bind(order.id).first();
        if (existing) return Response.json({ error: "برای این دستور تولید قبلاً درخواست کلین‌روم ثبت شده است." }, { status: 409 });
      }
      const bomLines = await d1.prepare(`SELECT b.id,b.bom_revision_id as bomRevisionId,b.section,b.item_name as itemName,b.item_code as itemCode,
        b.catalog_item_id as catalogItemId,c.code as catalogCode,c.name as catalogName,c.base_unit as baseUnit,b.quantity,b.unit,b.notes,p.policy as el009LinePolicy FROM bom_lines b
        LEFT JOIN inventory_catalog c ON c.id=b.catalog_item_id LEFT JOIN el009_line_policy p ON p.line_id=b.id WHERE b.bom_revision_id = ?`).bind(context?.bomRevisionId || "").all<CleanroomBomSource>();
      const currentBomLines = bomLines.results.filter(line=>!isAuthenticityBomLine(line));
      const bomById = new Map(currentBomLines.map((line) => [line.id, line]));
      type SelectedStock = {id:string;itemName:string;unit:string;catalogCode:string;catalogItemId:string};
      const snapshot = await readCleanroomStock(d1,cleanroom.id);
      const identities=new Set<string>();
      const selected = [] as Array<{ source: CleanroomBomSource; stock: SelectedStock; requestedQty?: number }>;
      for (const line of inputLines) {
        const requestedQty = line.requestedQty;
        if (requestedQty !== undefined && (context || user.id!=="usr-azizi" || typeof requestedQty!=="number" ||
            !Number.isSafeInteger(requestedQty) || requestedQty<=0 || !line.catalogItemId))
          return Response.json({error:"تعداد باید عدد صحیح مثبت برای قطعهٔ کددار درخواست عمومی باشد."},{status:400});
        const bomLine = bomById.get(String(line.bomLineId || ""));
        if (!bomLine && line.bomLineId && bomLines.results.some(source=>source.id===line.bomLineId && isAuthenticityBomLine(source)))
          return Response.json({error:retiredAuthenticityBomMessage},{status:422});
        if (line.bomLineId && !bomLine) return Response.json({ error: "قطعه انتخاب‌شده متعلق به BOM این محصول یا برنامه نیست." }, { status: 400 });
        const inventoryItemId = String(line.inventoryItemId || "").trim();
        const stock = await d1.prepare(`SELECT i.id,i.item_name as itemName,i.unit,i.catalog_item_id as catalogItemId,c.code as catalogCode
          FROM inventory_items i LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
          WHERE i.warehouse_id=? AND i.current_qty>0 AND (?='' OR i.id=?)`).bind(cleanroom.id,inventoryItemId,inventoryItemId).all<SelectedStock>();
        const matches=(source:CleanroomBomSource,item:{itemName:string;unit:string;catalogCode:string;catalogItemId:string})=>cleanroomMatches(source,item)||Boolean(source.catalogItemId&&source.catalogItemId===item.catalogItemId&&source.baseUnit===item.unit&&(()=>{try{return cleanroomBomQuantity({...source,productName:context?.productName},true)>0;}catch{return false;}})());
        const item = inventoryItemId ? stock.results[0] : bomLine ? stock.results.find(item=>matches(bomLine,item)) : null;
        if (!item) return Response.json({error:"قطعه باید از موجودی فعلی کلین‌روم انتخاب شود."},{status:400});
        const matchedBom = bomLine || (context ? currentBomLines.find(line=>matches(line,item)) : null);
        if (context && (!matchedBom || !matches(matchedBom,item))) return Response.json({error:"این قلم کلین‌روم در BOM محصول انتخاب‌شده وجود ندارد."},{status:400});
        const physical=snapshot.items.get(item.id);
        const identity=JSON.stringify([item.catalogItemId||item.id,item.unit]);
        if(identities.has(identity))return Response.json({error:"برای هر قطعه فقط یک ردیف انتخاب کنید."},{status:400});
        identities.add(identity);
        if(!physical||physical.catalogItemId!==item.catalogItemId || (line.catalogItemId!==undefined && line.catalogItemId!==item.catalogItemId)
          || (requestedQty!==undefined && (!physical.identified || item.unit!=="عدد")))
          return Response.json({error:"شناسنامه یا واحد قطعه را بررسی کنید."},{status:400});
        selected.push({stock:item,requestedQty,source:matchedBom ? {...matchedBom,productName:context?.productName} : {id:item.id,section:"موجودی کلین‌روم",itemName:item.itemName,itemCode:item.catalogCode || "",quantity:"0",unit:item.unit}});
      }
      if (!selected.length || selected.length !== inputLines.length) return Response.json({ error: "همه ردیف‌ها باید قلم معتبر داشته باشند." }, { status: 400 });
      if (new Set(selected.map(row => row.source.id)).size !== selected.length) return Response.json({ error: "قطعه تکراری را در یک ردیف ثبت کنید." }, { status: 400 });
      const invalidBomLine = selected.find(({source}) => {
        try { cleanroomBomQuantity(source, bomById.has(source.id)); return false; } catch { return true; }
      });
      if (invalidBomLine) return Response.json({error:"مقدار یا واحد ردیف BOM معتبر نیست؛ درخواست ثبت نشد.",invalidBomLine:invalidBomLine.source.id},{status:422});
      const id = `CRQ-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
      const requestNo = `CR-${String(Date.now()).slice(-9)}-${id.slice(-6)}`;
      const statements: D1PreparedStatement[] = [
        ...(order?[d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM production_orders WHERE id=? AND status='released' AND bom_revision_id=?) THEN 1 ELSE json('CLEANROOM_DELIVERY_CONFLICT') END").bind(order.id,order.bomRevisionId)]:[]),
        ...(productBom?[d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM (${activeProductBomSql}) latest
          WHERE latest.bomRevisionId=? AND latest.bomRevisionNo=? AND latest.productName=?)
          THEN 1 ELSE json('CLEANROOM_CREATE_CONFLICT') END`).bind(productId,productBom.bomRevisionId,productBom.bomRevisionNo,productBom.productName)]:[]),
        ...selected.map(({stock})=>d1.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM inventory_items i
          LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id WHERE i.id=? AND i.warehouse_id=? AND i.current_qty>0
          AND i.item_name=? AND i.unit=? AND i.catalog_item_id=? AND c.code IS ?)
          THEN 1 ELSE json('CLEANROOM_CREATE_CONFLICT') END`).bind(stock.id,cleanroom.id,stock.itemName,stock.unit,stock.catalogItemId,stock.catalogCode)),
        d1.prepare(`INSERT INTO cleanroom_material_requests (id, request_no, production_order_id, order_code,
          product_name, bom_revision_id, bom_revision_no, cleanroom_warehouse_id, needed_date, notes,
          requested_by_user_id, requested_by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, requestNo, order?.id || "", order?.orderCode || "", context?.productName || "درخواست عمومی", context?.bomRevisionId || "", context?.bomRevisionNo || 0,
            cleanroom.id, neededDate, String(payload.notes || "").trim(), user.id, user.displayName),
        d1.prepare(`INSERT INTO cleanroom_material_request_history (id, request_id, action, detail,
          created_by_user_id, created_by_name) VALUES (?, ?, 'created', ?, ?, ?)`)
          .bind(`CRH-${crypto.randomUUID()}`, id, `درخواست ${selected.length} قلم ${order ? `بر اساس ${order.orderCode}` : "بدون وابستگی به ابلاغ"}`, user.id, user.displayName),
      ];
      statements.unshift(snapshot.guard);
      for (const line of selected) {
        if(line.requestedQty!==undefined){
          const allocations=allocateCleanroomCount(snapshot.items,snapshot.items.get(line.stock.id),line.requestedQty);
          if(!allocations.length)return Response.json({error:"موجودی آزاد این قطعه کافی نیست. مانده و رزروها را دوباره بررسی کنید."},{status:409});
          for(const {row,quantity} of allocations)statements.push(...countedLineStatements(d1,id,row,quantity,neededDate,user));
          continue;
        }
        const lineId = `CRL-${crypto.randomUUID()}`;
        if(line.source.catalogCode?.toUpperCase()==='EL009')statements.push(d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM el009_line_policy WHERE line_id=? AND policy=?) THEN 1 ELSE json('CLEANROOM_DELIVERY_CONFLICT') END").bind(line.source.id,line.source.el009LinePolicy));
        statements.push(d1.prepare(`INSERT INTO cleanroom_material_request_lines (id, request_id, bom_line_id,
          section, item_name, item_code, unit, per_product_qty, requested_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(lineId, id, line.source.id, line.source.section, line.source.itemName,
            line.source.itemCode, line.source.baseUnit || line.source.unit || "عدد", cleanroomBomQuantity(line.source, bomById.has(line.source.id)), 0));

      }
      statements.push(...notificationStatements(d1, cleanroom.keeperUserId, `cleanroom-request:${id}`, "درخواست جدید قطعات مونتاژ", `${requestNo} ${order ? `برای ${order.productName}` : "به‌صورت عمومی"} ثبت شد.`));
      await operation.commit(statements,{id});
      documentId=id;
    } else if (action === "deliver") {
      const assembly = await d1.prepare("SELECT id FROM warehouses WHERE code = 'WH-ASSEMBLY' AND is_active = 1").first<{id: string}>();
      if (!assembly) return Response.json({error: "انبار مونتاژ فعال تعریف نشده است؛ تحویل ثبت نشد."}, {status:400});

      const requestId = String(payload.requestId || "").trim();
      if(!String(payload.deliveryDate||"").trim())return Response.json({error:"تاریخ تحویل الزامی است."},{status:400});
      const fulfillments = Array.isArray(payload.fulfillments) ? payload.fulfillments as FulfillmentInput[] : [];
      const current = await d1.prepare(`${requestFields} WHERE r.id = ?`).bind(requestId).first<{ id: string; productionOrderId:string;requestNo: string; status: string; neededDate:string; requestedByUserId: string; requestedByName: string; productName: string;productionOrderStatus:string;cleanroomWarehouseId:string }>();
      if (!current) return Response.json({ error: "درخواست پیدا نشد." }, { status: 404 });
      if (current.cleanroomWarehouseId !== cleanroom.id) return Response.json({error:"انبار درخواست با انبار کلین‌روم فعال یکسان نیست؛ برای حفظ سابقه تحویل ثبت نشد."},{status:409});
      const canDeliver = cleanroom.keeperUserId === user.id;
      if (!canDeliver) return Response.json({ error: "ثبت تحویل فقط برای مسئول یا تأییدکننده انبار کلین‌روم فعال است." }, { status: 403 });
      if (!["requested", "partially_delivered"].includes(current.status)) return Response.json({ error: "این درخواست قابل تحویل نیست." }, { status: 400 });
      const closedParent=['closed','cancelled'].includes(current.productionOrderStatus);
      const closedOrderReason=String(payload.closedOrderReason||'').trim();
      if(closedParent&&closedOrderReason.length<5)return Response.json({error:'دستور مرتبط بسته است؛ واقعیت تحویل و علت ثبت آن برای دستور بسته را توضیح دهید.'},{status:400});
      const requestLines = await d1.prepare("SELECT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=cleanroom_material_request_lines.id) as omitted, id, item_name as itemName, item_code as itemCode, unit, lot_number as lotNumber, inventory_item_id as inventoryItemId, requested_qty as requestedQty, delivered_qty as deliveredQty FROM cleanroom_material_request_lines WHERE request_id = ?").bind(requestId).all<{ id: string; itemName: string; itemCode: string; unit: string; lotNumber:string; inventoryItemId: string; requestedQty: number; deliveredQty: number; omitted: number }>();
      const lineMap = new Map(requestLines.results.map((line) => [line.id, line]));
      const snapshot=await readCleanroomStock(d1,cleanroom.id,true);
      const statements: D1PreparedStatement[] = [snapshot.guard];
      const rawOmissions = payload.omittedLineIds ?? [];
      if (!Array.isArray(rawOmissions) || rawOmissions.some(id=>typeof id !== 'string') || new Set(rawOmissions).size !== rawOmissions.length)
        return Response.json({error:"ردیف‌های کنارگذاشته‌شده معتبر نیستند."},{status:400});
      const omissions = new Set<string>(rawOmissions);
      for (const id of omissions) {
        const line = lineMap.get(id);
        if (!line) return Response.json({error:"ردیف کنارگذاشته‌شده متعلق به این درخواست نیست."},{status:400});
        if (line.deliveredQty > 0 || line.omitted) return Response.json({error:"ردیف قبلاً تحویل یا کنار گذاشته شده است؛ فهرست را تازه کنید."},{status:409});
        if (fulfillments.some(row=>row.lineId===id && String(row.quantity ?? '').trim() !== '' && Number(row.quantity)!==0))
          return Response.json({error:"یک ردیف هم‌زمان قابل تحویل و کنارگذاشتن نیست."},{status:400});
        statements.push(d1.prepare(`SELECT CASE WHEN EXISTS (
          SELECT 1 FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id=l.request_id
          WHERE l.id=? AND l.request_id=? AND l.delivered_qty=0 AND r.status IN ('requested','partially_delivered')
          AND NOT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=l.id)
        ) THEN 1 ELSE ${warehouseGuardSql('request-state')} END`).bind(id,requestId));
        statements.push(d1.prepare(`INSERT INTO cleanroom_material_request_omissions(line_id,request_id,created_by_user_id,created_by_name) VALUES(?,?,?,?)`).bind(id,requestId,user.id,user.displayName));
        statements.push(d1.prepare(`UPDATE stock_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE source_type='cleanroom_request' AND source_line_id=? AND status='active'`).bind(id));
        statements.push(d1.prepare(`INSERT INTO cleanroom_material_request_history(id,request_id,action,detail,created_by_user_id,created_by_name) VALUES(?,?,'line_omitted',?,?,?)`).bind(`CRH-${crypto.randomUUID()}`,requestId,`کنارگذاشتن پیش از تحویل: ${line.itemName} · ردیف ${id}`,user.id,user.displayName));
      }
      let deliveredAny = false;
      const seen = new Set<string>();
      for (const input of fulfillments) {
        const line = lineMap.get(String(input.lineId || ""));
        const inventoryItemId = String(input.inventoryItemId || "").trim();
        const quantity = Number(input.quantity);
        if (!input.quantity || Number(input.quantity) === 0) continue;
        if (!line || !inventoryItemId || !Number.isFinite(quantity) || quantity<=0 || !['number','string'].includes(typeof input.quantity)) return Response.json({ error: "قلم و تعداد واقعی تحویل را بررسی کنید." }, { status: 400 });
        if (seen.has(line.id)) return Response.json({ error: "ردیف تحویل تکراری است." }, { status: 400 });
        seen.add(line.id);
        if (line.omitted || line.deliveredQty > 0) return Response.json({ error: "این ردیف قبلاً تحویل شده است؛ برای تحویل جدید درخواست تازه ثبت کنید." }, { status: 409 });
        const item = await d1.prepare(`SELECT id, catalog_item_id as catalogItemId, item_name as itemName, unit, lot_number as lotNumber,
          current_qty as currentQty, (SELECT code FROM inventory_catalog WHERE id = inventory_items.catalog_item_id) as catalogCode FROM inventory_items WHERE id = ? AND warehouse_id = ?`).bind(inventoryItemId, cleanroom.id).first<{ id: string;catalogItemId:string; itemName: string; unit: string; lotNumber: string; currentQty: number; catalogCode: string }>();
        if(line.id.startsWith('CRL-COUNT-') && (quantity>line.requestedQty || inventoryItemId!==line.inventoryItemId))
          return Response.json({error:"تعداد یا سری با رزرو این ردیف یکسان نیست."},{status:409});
        if (!item || Number(item.currentQty) < quantity) return Response.json({ error: `موجودی قلم ${item?.itemName || inventoryItemId} کافی نیست.` }, { status: 400 });
        if (!cleanroomMatches(line, item)) return Response.json({ error: "قلم و واحد تحویلی باید با قطعه درخواست‌شده یکسان باشد." }, { status: 400 });
        const physical=snapshot.items.get(item.id);
        const own=snapshot.holds.find(h=>h.kind==='cleanroom_request' && h.requestId===requestId && h.lineId===line.id);
        const counted=line.id.startsWith('CRL-COUNT-');
        if(!physical || (counted && (!own || own.itemId!==item.id || own.catalogItemId!==item.catalogItemId ||
           line.inventoryItemId!==item.id || line.lotNumber!==item.lotNumber || own.unit!==item.unit ||
           own.quantity!==line.requestedQty || own.fulfilled!==0 || !Number.isSafeInteger(quantity) || quantity>line.requestedQty)))
          return Response.json({error:"تعداد یا سری با رزرو این ردیف یکسان نیست."},{status:409});
        const reserved=own && (!own.itemId||own.itemId===item.id) && (!own.catalogItemId||own.catalogItemId===item.catalogItemId)
          ? Math.max(0,own.quantity-own.fulfilled) : 0;
        if(quantity>physical.availableQty+reserved)return Response.json({error:"موجودی آزاد این ردیف برای تحویل کافی نیست."},{status:409});
        physical.availableQty-=Math.max(0,quantity-reserved);
        if(counted && quantity<line.requestedQty){
          // Preserve the original delivery link. The undelivered balance is a
          // distinct open line so later fulfilment and returns stay lot-specific.
          const remainder=line.requestedQty-quantity;
          statements.push(d1.prepare("UPDATE cleanroom_material_request_lines SET requested_qty=? WHERE id=? AND delivered_qty=0").bind(quantity,line.id),
            d1.prepare("UPDATE stock_reservations SET quantity=? WHERE source_type='cleanroom_request' AND source_line_id=? AND status='active'").bind(quantity,line.id),
            d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_requests WHERE id=? AND needed_date=?) THEN 1 ELSE json('CLEANROOM_DELIVERY_CONFLICT') END").bind(requestId,current.neededDate),
            ...countedLineStatements(d1,requestId,physical,remainder,current.neededDate,user),
            d1.prepare(`INSERT INTO cleanroom_material_request_history(id,request_id,action,detail,created_by_user_id,created_by_name)
             VALUES(?,?,'delivery',?,?,?)`).bind('CRH-'+crypto.randomUUID(),requestId,`تحویل بخشی از ${line.itemName}، سری ${item.lotNumber||'بدون سری'}، از ${line.requestedQty} عدد، ${remainder} عدد در رزرو ماند.`,user.id,user.displayName));
        }
        // D1 batch rolls back every statement if a concurrent delivery or stock change invalidates this guard.
        statements.push(d1.prepare(`SELECT CASE WHEN EXISTS (
          SELECT 1 FROM cleanroom_material_request_lines l JOIN cleanroom_material_requests r ON r.id = l.request_id
          JOIN inventory_items i ON i.id = ? WHERE l.id = ? AND l.delivered_qty = ?
          AND l.request_id = ? AND NOT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=l.id)
          AND r.status IN ('requested','partially_delivered') AND i.current_qty >= ?
          AND i.warehouse_id=? AND i.catalog_item_id=? AND i.item_name=? AND i.unit=? AND i.lot_number=?
        ) THEN 1 ELSE ${warehouseGuardSql('delivery-line-or-stock')} END`).bind(item.id, line.id, line.deliveredQty, requestId, quantity,
          cleanroom.id,item.catalogItemId,item.itemName,item.unit,item.lotNumber));
        const assemblyItemId = `CRASM-${line.id}`;
        statements.push(
          d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, catalog_item_id, item_name, item_category, unit, supplier, lot_number, current_qty, last_movement_at)
            SELECT ?, ?, catalog_item_id, item_name, item_category, unit, supplier, lot_number, ?, ? FROM inventory_items WHERE id = ?
            ON CONFLICT(id) DO UPDATE SET current_qty = inventory_items.current_qty + excluded.current_qty, last_movement_at = excluded.last_movement_at`)
            .bind(assemblyItemId, assembly.id, quantity, String(payload.deliveryDate || ""), item.id),
          d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, lot_number, movement_date, reference_no, notes, created_by_user_id, created_by_name)
            VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(`MOV-${crypto.randomUUID()}`, assembly.id, assemblyItemId, item.itemName, item.unit, quantity, item.lotNumber,
              String(payload.deliveryDate || ""), current.requestNo, `ورود قطعات از کلین‌روم؛ ردیف ${line.id}`, user.id, user.displayName),
        );
        deliveredAny = true;
        statements.push(
          // Settle this line before the physical debit. The stock floor still protects all other reservations.
          d1.prepare(`UPDATE stock_reservations SET fulfilled_qty = MIN(quantity, fulfilled_qty + ?),
            status = 'fulfilled',
            updated_at = CURRENT_TIMESTAMP WHERE source_type = 'cleanroom_request' AND status = 'active' AND source_line_id = ?`).bind(quantity, line.id),
          d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?").bind(quantity, String(payload.deliveryDate || ""), item.id),
          d1.prepare("UPDATE cleanroom_material_request_lines SET delivered_qty = delivered_qty + ?, inventory_item_id = ?, lot_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(quantity, item.id, item.lotNumber, line.id),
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
      if (!deliveredAny && !omissions.size) return Response.json({ error: "حداقل یک مقدار تحویل معتبر ثبت کنید." }, { status: 400 });
      const outstanding = "SELECT 1 FROM cleanroom_material_request_lines l WHERE request_id = ? AND delivered_qty = 0 AND NOT EXISTS(SELECT 1 FROM cleanroom_material_request_omissions o WHERE o.line_id=l.id)";
      statements.push(d1.prepare(`UPDATE cleanroom_material_requests SET
        status = CASE WHEN EXISTS (${outstanding}) THEN CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines WHERE request_id=cleanroom_material_requests.id AND delivered_qty>0) THEN 'partially_delivered' ELSE 'requested' END ELSE CASE WHEN EXISTS(SELECT 1 FROM cleanroom_material_request_lines WHERE request_id=cleanroom_material_requests.id AND delivered_qty>0) THEN 'delivered' ELSE 'cancelled' END END,
        completed_by_user_id = ?, completed_by_name = ?,
        completed_at = CASE WHEN EXISTS (${outstanding}) THEN completed_at ELSE CURRENT_TIMESTAMP END WHERE id = ?`)
        .bind(requestId, user.id, user.displayName, requestId, requestId));
      const historyId=`CRH-${crypto.randomUUID()}`;
      statements.push(d1.prepare(`INSERT INTO cleanroom_material_request_history (id, request_id, action, detail, created_by_user_id, created_by_name)
        VALUES (?, ?, 'delivery', ?, ?, ?)`)
        .bind(historyId, requestId, String(payload.comment || (deliveredAny ? "تحویل واقعی قطعات به مونتاژ" : "کنارگذاشتن اقلام پیش از تحویل"))+(closedParent?` · دستور ${current.productionOrderStatus} · علت ثبت تحویل: ${closedOrderReason}`:''), user.id, user.displayName));
      statements.push(d1.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
        SELECT ?,?,?,CASE WHEN status='cancelled' THEN 'اقلام درخواست پیش از تحویل کنار گذاشته شدند' WHEN status='delivered' THEN 'تحویل درخواست کلین‌روم تکمیل شد' ELSE 'آماده‌سازی و تحویل درخواست کلین‌روم ثبت شد' END,request_no,'cleanroom-requests'
        FROM cleanroom_material_requests WHERE id=?`).bind(`NTF-${crypto.randomUUID()}`,`cleanroom-delivery:${historyId}`,current.requestedByUserId,requestId));
      await operation.commit(statements,{id:requestId});
      documentId=requestId;
    } else {
      return Response.json({ error: "عملیات شناخته نشد." }, { status: 400 });
    }
    return respond(documentId);
    },async({id}: {id:string})=>respond(id),action==='update'?'درخواست یا تحویل هم‌زمان تغییر کرده است؛ ویرایش انجام نشد. فهرست را تازه کنید.':action==='return'?'هویت قطعه، موجودی آزاد یا رسید برگشت هم‌زمان تغییر کرده است؛ برگشت ثبت نشد. فهرست را تازه کنید.':undefined,
      action==='deliver'?(response,reason)=>withWarehouseDiagnostic(response,'cleanroom:deliver',reason):undefined);
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof AssemblyPartReturnError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof CleanroomEditError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&error.message.includes('CLEANROOM_EDIT_CONFLICT'))return Response.json({error:'درخواست یا تحویل هم‌زمان تغییر کرده است؛ ویرایش انجام نشد. فهرست را تازه کنید.'},{status:409});
    if(error instanceof CleanroomResolutionError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&error.message.includes('CLEANROOM_CREATE_CONFLICT'))return Response.json({error:'نسخهٔ BOM یا موجودی انتخاب‌شده تغییر کرد. فهرست را تازه کنید و دوباره قطعه را انتخاب کنید.'},{status:409});
    if(error instanceof Error&&error.message.includes('CLEANROOM_DELIVERY_CONFLICT'))return Response.json({error:'تحویل، موجودی یا ردیف‌های درخواست هم‌زمان تغییر کرده‌اند؛ ثبت انجام نشد. فهرست را تازه کنید.'},{status:409});
    if(error instanceof Error&&error.message.includes('CLEANROOM_CANCEL_CONFLICT'))return Response.json({error:'تحویل یا وضعیت درخواست هم‌زمان تغییر کرده است؛ لغو انجام نشد. فهرست را تازه کنید.'},{status:409});
    const operationResponse=operationErrorResponse(error);if(operationResponse)return operationResponse;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : error instanceof Error && error.message === "ROLE_PERMISSION_DENIED" ? 403 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت درخواست کلین‌روم انجام نشد." }, { status });
  }
}
