import {inputNumber} from '../../lib/locale-format.mjs';
import { beginOperation, operationErrorResponse } from "../../lib/operation-guard.mjs";
import {qcStockMovementGuard,qcMovementErrorResponse} from '../../lib/qc-receipt-policy.mjs';
import { getD1 } from "../../../db";
import { AuthUser, isProductionManager, requireRolePermission, requireSessionUser, hasRolePermission } from "../../../db/auth";
import { stockTransactionGuard, isStockTransactionConflict } from "../../lib/stock-transaction-guard.mjs";
import {requiredOutboundStock} from '../../lib/outbound-stock-quantity.mjs';
import {isFactoryManager} from '../../lib/system-access.mjs';
import { env } from "cloudflare:workers";
import { ensureSterileCaseSchema, resolveSterileWarehouseAccess, sterileWarehouseMutationGuard, loadSterileCase, sterileCaseWriteGuard, sterileCaseEvent, sterileDocumentTypes, requiredSterileDocuments } from "../../lib/sterile-case.mjs";

function isWarehouseManager(user: AuthUser) {
  return isProductionManager(user) || user.roleTitle.includes("سرپرست انبارها");
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS sterile_dispatches (
      id TEXT PRIMARY KEY NOT NULL, dispatch_no TEXT NOT NULL UNIQUE, warehouse_id TEXT NOT NULL,
      inventory_item_id TEXT NOT NULL, item_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'عدد',
      quantity REAL NOT NULL, lot_number TEXT NOT NULL, dispatch_date TEXT NOT NULL,
      dispatch_time TEXT NOT NULL DEFAULT '', destination_name TEXT NOT NULL,
      waybill_no TEXT NOT NULL DEFAULT '', recipient_name TEXT NOT NULL,
      driver_name TEXT NOT NULL DEFAULT '', vehicle_plate TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'dispatched_open',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_sterile_dispatches_date_created ON sterile_dispatches(dispatch_date, created_at DESC)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_sterile_dispatches_item_lot ON sterile_dispatches(inventory_item_id, lot_number)"),
  ]);
  await ensureSterileCaseSchema(d1);
  return d1;
}

async function finalWarehouseAccess(d1: D1Database, user: AuthUser, isManager = isWarehouseManager(user), readOnly = false) {
  return resolveSterileWarehouseAccess(d1,user,{
    canView:await hasRolePermission(user,'sterile-dispatch','view'),
    canRecord:!readOnly && await hasRolePermission(user,'sterile-dispatch','record'),
    isManager,
  });
}

async function loadData(d1: D1Database, warehouseId: string) {
  const items = await d1.prepare(`SELECT id, warehouse_id as warehouseId, item_name as itemName, unit,
    lot_number as lotNumber, current_qty as currentQty FROM inventory_items
    WHERE warehouse_id = ? AND current_qty > 0 ORDER BY item_name, lot_number`).bind(warehouseId).all();
  const dispatches = await d1.prepare(`SELECT id, dispatch_no as dispatchNo, warehouse_id as warehouseId,
    inventory_item_id as inventoryItemId, item_name as itemName, unit, quantity,
    lot_number as lotNumber, dispatch_date as dispatchDate, dispatch_time as dispatchTime,
    destination_name as destinationName, waybill_no as waybillNo, recipient_name as recipientName,
    driver_name as driverName, vehicle_plate as vehiclePlate, notes, status,
    created_by_name as createdByName, created_at as createdAt,
    (SELECT COUNT(*) FROM sterile_dispatch_documents doc WHERE doc.dispatch_id=sterile_dispatches.id) as documentCount
    FROM sterile_dispatches WHERE warehouse_id=? ORDER BY dispatch_date DESC,created_at DESC,id DESC`).bind(warehouseId).all();
  const excluded=await d1.prepare("SELECT COUNT(*) AS total FROM inventory_items WHERE warehouse_id=? AND current_qty>0 AND trim(lot_number) IN ('','—','-','بدون','نامشخص')").bind(warehouseId).first<{total:number}>();
  return { items: items.results, dispatches: dispatches.results,untraceableCount:excluded?.total||0 };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const managerRead = isFactoryManager(user);
    const d1 = managerRead ? getD1() : await ensureSchema();
    const access = await finalWarehouseAccess(d1, user, managerRead || isWarehouseManager(user), managerRead);
    if(access.configurationError)return Response.json({error:access.configurationError,code:"FINAL_WAREHOUSE_CONFIGURATION"},{status:409});
    if (!access.warehouse || !access.canView) return Response.json({ error: "دسترسی مشاهده خروج محصول نهایی برای شما فعال نیست." }, { status: 403 });
    const dispatchId=new URL(request.url).searchParams.get('dispatchId');
    if(dispatchId){
      const detail=await loadSterileCase(d1,dispatchId,access.warehouse.id);
      return detail?Response.json({case:detail,permissions:{canCreate:access.canCreate}},{headers:{'Cache-Control':'private, no-store'}}):Response.json({error:'پرونده پیدا نشد.'},{status:404});
    }
    return Response.json({ ...(await loadData(d1, access.warehouse.id)), permissions: { canCreate: access.canCreate } });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : "دریافت حواله‌های خروج انجام نشد." }, { status });
  }
}

export async function POST(request: Request) {
  let caseAction=false;
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, "sterile-dispatch", "record");
    const payload = await request.json() as Record<string, unknown>;
    const d1 = await ensureSchema();
    const isManager=isWarehouseManager(user);
    const access = await finalWarehouseAccess(d1, user, isManager);
    if(access.configurationError)return Response.json({error:access.configurationError,code:"FINAL_WAREHOUSE_CONFIGURATION"},{status:409});
    if (!access.warehouse || !access.canCreate) return Response.json({ error: "دسترسی ثبت خروج از انبار محصول نهایی برای شما فعال نیست." }, { status: 403 });
    const warehouseId = access.warehouse.id;
    const warehouseGuard=sterileWarehouseMutationGuard(d1,warehouseId,user.id,isManager);
    if(payload.action){
      if(!['add-document','close-case'].includes(String(payload.action)))return Response.json({error:'عملیات پرونده معتبر نیست.'},{status:400});
      caseAction=true;
      return await mutateCase(d1,request,user,warehouseId,payload,warehouseGuard);
    }
    const inventoryItemId = String(payload.inventoryItemId || "").trim();
    const quantity = Math.round((inputNumber(payload.quantity) || 0) * 1000) / 1000;
    const dispatchDate = String(payload.dispatchDate || "").trim();
    const dispatchTime = String(payload.dispatchTime || "").trim();
    const destinationName = String(payload.destinationName || "").trim();
    const recipientName = String(payload.recipientName || "").trim();
    if (!inventoryItemId || !Number.isFinite(quantity) || quantity <= 0 || !dispatchDate || !destinationName || !recipientName) {
      return Response.json({ error: "محصول، تعداد، تاریخ خروج، مقصد استریل و تحویل‌گیرنده الزامی است." }, { status: 400 });
    }
    const requiredStock = requiredOutboundStock(payload.quantity, quantity);
    const warehouseKeeperId = access.warehouse.keeperUserId;
    const warehouseKeeperName = access.warehouse.keeperName;
    const operation = await beginOperation(d1, request, user.id, "sterile:create", payload);
    return await operation.run(async () => {
    const item = await d1.prepare(`SELECT id, catalog_item_id as catalogItemId, item_name as itemName, unit, lot_number as lotNumber,
      current_qty as currentQty FROM inventory_items WHERE id = ? AND warehouse_id = ? LIMIT 1`)
      .bind(inventoryItemId, warehouseId).first<{ id: string; catalogItemId: string; itemName: string; unit: string; lotNumber: string; currentQty: number }>();
    if (!item || Number(item.currentQty) < requiredStock) return Response.json({ error: "موجودی Lot انتخاب‌شده برای این خروج کافی نیست." }, { status: 400 });
    if (item.unit === "عدد" && !Number.isInteger(quantity)) return Response.json({ error: "تعداد خروج برای واحد «عدد» باید عدد صحیح باشد." }, { status: 400 });
    const id = `STD-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
    const dispatchNo = `ST-${String(Date.now()).slice(-9)}`;
    const waybillNo = String(payload.waybillNo || "").trim();
    const driverName = String(payload.driverName || "").trim();
    const vehiclePlate = String(payload.vehiclePlate || "").trim();
    const notes = String(payload.notes || "").trim();
    await operation.commit([
      warehouseGuard,
      await qcStockMovementGuard(d1,item.itemName,item.lotNumber),
      stockTransactionGuard(d1, item.id, warehouseId, requiredStock),
      d1.prepare(`SELECT CASE WHEN EXISTS (
        SELECT 1 FROM inventory_items WHERE id=? AND warehouse_id=? AND catalog_item_id=?
          AND item_name=? AND unit=? AND lot_number=?
      ) THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`)
        .bind(item.id, warehouseId, item.catalogItemId, item.itemName, item.unit, item.lotNumber),
      d1.prepare(`INSERT INTO sterile_dispatches (id, dispatch_no, warehouse_id, inventory_item_id,
        item_name, unit, quantity, lot_number, dispatch_date, dispatch_time, destination_name,
        waybill_no, recipient_name, driver_name, vehicle_plate, notes, created_by_user_id, created_by_name,status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'dispatched_open')`)
        .bind(id, dispatchNo, warehouseId, item.id, item.itemName, item.unit, quantity, item.lotNumber,
          dispatchDate, dispatchTime, destinationName, waybillNo, recipientName, driverName, vehiclePlate, notes,
          user.id, user.displayName),
      sterileCaseEvent(d1,id,'dispatched',user,{quantity,itemName:item.itemName,lotNumber:item.lotNumber,destinationName}),
      d1.prepare("UPDATE inventory_items SET current_qty = current_qty - ?, last_movement_at = ? WHERE id = ?")
        .bind(quantity, dispatchDate, item.id),
      d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name,
        unit, quantity, lot_number, movement_date, requester_user_id, requester_name,
        deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes,
        created_by_user_id, created_by_name) VALUES (?, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(`MOV-${crypto.randomUUID()}`, warehouseId, item.id, item.itemName, item.unit, quantity,
          item.lotNumber, dispatchDate, user.id, user.displayName, user.id, user.displayName,
          warehouseKeeperId || user.id, warehouseKeeperName || user.displayName,
          dispatchNo, `خروج از کارخانه برای استریل · ${destinationName}${waybillNo ? ` · بارنامه ${waybillNo}` : ""}${notes ? ` · ${notes}` : ""}`,
          user.id, user.displayName),
    ], { id });
    return Response.json({ ...(await loadData(d1, warehouseId)), permissions: { canCreate: access.canCreate } }, { status: 201 });
    }, async () => Response.json({...await loadData(d1,warehouseId),permissions:{canCreate:access.canCreate},replayed:true},{status:201}));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const operationError = operationErrorResponse(error); if (operationError) return operationError;
    const qcError=qcMovementErrorResponse(error);if(qcError)return qcError;
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (isStockTransactionConflict(error)) return Response.json({ error: caseAction?'پرونده هم‌زمان تغییر کرده است؛ آن را دوباره باز کنید.':"موجودی هم‌زمان تغییر کرده است؛ فهرست را تازه کنید و مقدار خروج را بررسی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز ثبت خروج استریل برای نقش شما فعال نیست." }, { status: 403 });
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "ثبت خروج از کارخانه انجام نشد." }, { status });
  }
}

async function mutateCase(d1:D1Database,request:Request,user:AuthUser,warehouseId:string,payload:Record<string,unknown>,warehouseGuard:D1PreparedStatement){
  const id=String(payload.dispatchId||'');
  if(!id)return Response.json({error:'پرونده را انتخاب کنید.'},{status:400});
  const action=String(payload.action);
  const operation=await beginOperation(d1,request,user.id,`sterile:${action}`,payload);
  const current=async(status=200)=>Response.json({case:await loadSterileCase(d1,id,warehouseId)},{status});
  return operation.run(async()=>{
    const item=await loadSterileCase(d1,id,warehouseId);
    if(!item)return Response.json({error:'پرونده پیدا نشد.'},{status:404});
    if(item.status!=='dispatched_open')return Response.json({error:'پرونده بسته شده است و مدارک آن قابل تغییر نیست.'},{status:409});
    const guard=sterileCaseWriteGuard(d1,id,warehouseId,item.documents.length);
    if(action==='close-case'){
      if(item.missingDocuments.length)return Response.json({error:'برای بستن پرونده، چهار مدرک الزامی را پیوست کنید.',missingDocuments:item.missingDocuments},{status:409});
      const files=(env as unknown as {BPA_FILES?:R2Bucket}).BPA_FILES;
      if(!files)return Response.json({error:'فضای مدارک در دسترس نیست؛ دوباره تلاش کنید.'},{status:503});
      // A saved reference alone is not evidence: verify the private files still exist.
      for(const required of requiredSterileDocuments){
        let available=false;
        for(const document of item.documents.filter((d:{documentType:string})=>d.documentType===required)){
          const object=await files.head(document.fileKey);
          if(object&&object.customMetadata?.kind==='sterile'&&object.customMetadata?.dispatchId===id){available=true;break;}
        }
        if(!available)return Response.json({error:'یکی از فایل‌های الزامی پرونده در دسترس نیست؛ بستن پرونده انجام نشد.'},{status:409});
      }
      await operation.commit([warehouseGuard,guard,d1.prepare("UPDATE sterile_dispatches SET status='dispatched_closed' WHERE id=? AND warehouse_id=? AND status='dispatched_open'").bind(id,warehouseId),sterileCaseEvent(d1,id,'closed',user,{documents:item.documents.map((d:{id:string})=>d.id)})],{id});
      return current();
    }
    const type=String(payload.documentType||'');
    if(!Object.hasOwn(sterileDocumentTypes,type))return Response.json({error:'نوع مدرک معتبر نیست.'},{status:400});
    const attachment=payload.attachment as Record<string,unknown>|undefined;
    const reference=String(attachment?.data||'');
    if(!reference.startsWith('r2:attachments/sterile/'))return Response.json({error:'فایل مدرک را بارگذاری کنید.'},{status:400});
    const files=(env as unknown as {BPA_FILES?:R2Bucket}).BPA_FILES;
    if(!files)return Response.json({error:'فضای مدارک در دسترس نیست.'},{status:503});
    const key=reference.slice(3),object=await files.head(key),metadata=object?.customMetadata||{};
    if(!object||metadata.kind!=='sterile'||metadata.ownerUserId!==user.id||metadata.dispatchId!==id)return Response.json({error:'این فایل متعلق به شما و این پرونده نیست.'},{status:403});
    const size=Number(object.size||metadata.size||0);
    if(!Number.isFinite(size)||size<=0||size>50*1024*1024)return Response.json({error:'حجم مدرک معتبر نیست.'},{status:400});
    const name=String(metadata.originalName||attachment?.name||'مدرک').slice(0,180);
    const contentType=object.httpMetadata?.contentType||'application/octet-stream';
    const existing=await d1.prepare('SELECT id FROM sterile_dispatch_documents WHERE file_key=?').bind(key).first();
    if(existing)return Response.json({error:'این فایل قبلاً به پرونده پیوست شده است.'},{status:409});
    const documentId=crypto.randomUUID();
    await operation.commit([warehouseGuard,guard,d1.prepare(`INSERT INTO sterile_dispatch_documents(id,dispatch_id,document_type,file_key,file_name,content_type,size_bytes,created_by_user_id,created_by_name) VALUES(?,?,?,?,?,?,?,?,?)`)
      .bind(documentId,id,type,key,name,contentType,size,user.id,user.displayName),sterileCaseEvent(d1,id,'document_added',user,{documentId,documentType:type,fileName:name})],{id});
    return current(201);
  },()=>current(action==='add-document'?201:200),'پرونده هم‌زمان تغییر کرده است؛ آن را دوباره باز کنید. ثبت انجام نشد.');
}
