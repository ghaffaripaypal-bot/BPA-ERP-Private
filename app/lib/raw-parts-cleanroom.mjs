import {activeCleanroomCustody} from './cleanroom-custody.mjs';
import {injectionMoldCatalog} from './injection-mold-catalog.mjs';
import {goodsKeeperId} from './jk4-access-names.mjs';
import {hasInjectionReturnStockOrigins, ordinaryInventoryOriginSql, injectionReturnStockOriginGuards} from './injection-return-stock-origin-guards.mjs';
import {injectionOutputGenericStockGuard} from './injection-output-stock.mjs';
import {exactTransferAvailability, exactTransferBalance} from './warehouse-transfer-exact.mjs';
import {stockResultGuard} from './stock-transaction-guard.mjs';

export const rawPartsTransferPrefix = 'HVL-CR-';
export const rawPartsSourceCodes = Object.freeze(['WH-RAW', 'WH-REWORK']);
const moldedCodes = JSON.stringify([...new Set(injectionMoldCatalog.flatMap(mold => mold.catalogCodes))]);

/** @param {D1Database} db */
export async function activeRawPartsRoutes(db) {
  const cleanroom = await activeCleanroomCustody(db);
  if (!cleanroom) return [];
  const {results} = await db.prepare(`SELECT w.id, w.code, w.name, w.keeper_user_id AS keeperUserId, u.display_name AS keeperName
    FROM warehouses w JOIN factory_users u ON u.id=w.keeper_user_id AND u.is_active=1
    WHERE w.code IN (?,?) AND w.is_active=1 AND w.keeper_user_id=? ORDER BY w.code`)
    .bind(...rawPartsSourceCodes, goodsKeeperId).all();
  return /** @type {{id:string,code:string,name:string,keeperUserId:string,keeperName:string}[]} */ (results)
    .map(source => ({source, cleanroom}));
}

function routeGuard(db, {source, cleanroom}) {
  return db.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM warehouses s JOIN factory_users su ON su.id=s.keeper_user_id AND su.is_active=1
    JOIN warehouses d ON d.id=? JOIN factory_users du ON du.id=d.keeper_user_id AND du.is_active=1
    WHERE s.id=? AND s.code=? AND s.keeper_user_id=? AND s.is_active=1
      AND d.code='WH-CLEAN' AND d.keeper_user_id=? AND d.is_active=1
  ) THEN 1 ELSE json('TRANSFER_SCOPE_CONFLICT') END`)
    .bind(cleanroom.id, source.id, source.code, source.keeperUserId, cleanroom.keeperUserId);
}

const eligibleStock = `inventory_items JOIN inventory_catalog c ON c.id=inventory_items.catalog_item_id
  AND c.is_active=1 AND c.base_unit='عدد' AND trim(c.code)<>''
  AND upper(trim(c.code)) NOT IN (SELECT value FROM json_each(?))
  WHERE inventory_items.warehouse_id=? AND inventory_items.unit='عدد'`;
const stockFields = `inventory_items.id, inventory_items.item_name AS itemName, inventory_items.lot_number AS lotNumber`;
const receiptExclusion = 'NOT EXISTS(SELECT 1 FROM injection_output_receipts r WHERE r.inventory_item_id=inventory_items.id)';
// Externally received rework can share a catalog code with molded parts.
// The two inventory provenance checks still apply to both source warehouses.
const excludedCatalogCodes = source => source.code === 'WH-RAW' ? moldedCodes : '[]';

async function stockFilter(db) {
  const origins = await hasInjectionReturnStockOrigins(db);
  const receipts = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='injection_output_receipts'").first();
  return {origins, sql: `${eligibleStock} AND ${ordinaryInventoryOriginSql(origins)} AND ${receipts ? receiptExclusion : '1'}`};
}

/** Only the document identity fields needed for a request, without raw warehouse balances.
 * @param {D1Database} db @param {{id:string,code:string}} source */
export async function rawPartChoices(db, source) {
  const {sql} = await stockFilter(db);
  return (await db.prepare(`SELECT ${stockFields}, c.code AS itemCode FROM ${sql}
    ORDER BY inventory_items.item_name,inventory_items.lot_number,inventory_items.id`).bind(excludedCatalogCodes(source), source.id).all()).results;
}

async function sourceStock(db, source, id) {
  const {origins, sql} = await stockFilter(db);
  const stock = await db.prepare(`SELECT ${stockFields}, inventory_items.supplier, inventory_items.item_category AS itemCategory,
    inventory_items.unit, c.id AS catalogItemId, c.code AS itemCode FROM ${sql} AND inventory_items.id=?`)
    .bind(excludedCatalogCodes(source), source.id, id).first();
  return {stock, origins, sql};
}

function sourceIdentityGuard(db, source, stock) {
  return db.prepare(`SELECT CASE WHEN EXISTS (
    SELECT 1 FROM ${eligibleStock} AND inventory_items.id=? AND inventory_items.catalog_item_id=?
    AND inventory_items.item_name=? AND inventory_items.lot_number=? AND inventory_items.supplier=?
  ) THEN 1 ELSE json('TRANSFER_SOURCE_CONFLICT') END`)
    .bind(excludedCatalogCodes(source), source.id, stock.id, stock.catalogItemId, stock.itemName, stock.lotNumber, stock.supplier);
}

function notification(db, userId, transferId, title, documentNo) {
  return db.prepare(`INSERT OR IGNORE INTO user_notifications (id,dedupe_key,user_id,title,detail,target_view)
    VALUES(?,?,?,?,?,'transfer')`).bind(`NTF-${crypto.randomUUID()}`, `transfer-requested-${transferId}-${userId}`, userId, title, documentNo);
}

export class RawPartsTransferError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Prepare an ordinary transfer document in its own numbering series. Stock stays available
 * until actual delivery. The claimant and notification commit with the document.
 * @param {D1Database} db */
export async function requestRawPartsStatements(db, route, actor, {id, transferNo, itemId, quantity, movementDate, notes}) {
  const {source, cleanroom} = route;
  const {stock, origins} = await sourceStock(db, source, itemId);
  if (!stock) throw new RawPartsTransferError('ردیف موجودی قطعهٔ شمارشی را از انبار مبدأ انتخاب کنید.', 400);
  const sourceGuard = await injectionOutputGenericStockGuard(db, stock.id);
  return [
    routeGuard(db, route),
    sourceIdentityGuard(db, source, stock),
    sourceGuard,
    ...injectionReturnStockOriginGuards(db, origins, stock.id),
    db.prepare(`INSERT INTO warehouse_transfers (id,transfer_no,source_warehouse_id,target_warehouse_id,item_id,item_name,unit,
      quantity,lot_number,supplier,notes,requested_by_user_id,requested_by_name,requested_at,raw_parts_catalog_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,transferNo,source.id,cleanroom.id,stock.id,stock.itemName,stock.unit,
      quantity,stock.lotNumber,stock.supplier,notes,actor.id,actor.displayName,movementDate,stock.catalogItemId),
    notification(db, source.keeperUserId, id, `درخواست قطعه از ${source.name}`, transferNo),
  ];
}

const destinationIdentity = `warehouse_id=? AND catalog_item_id=? AND item_name=? AND unit=? AND lot_number=? AND supplier=?`;

/** Prepare both sides of the physical handoff. The source custodian records it;
 * the destination custodian is written as keeper, not as the recording actor.
 * @param {D1Database} db */
export async function deliverRawPartsStatements(db, route, actor, transfer, movementDate) {
  const {source, cleanroom} = route;
  const {id, itemId, quantity, itemName, unit, lotNumber, supplier, requestedByName, requestedById, transferNo, notes} = transfer;
  if (transfer.status !== 'requested' || !Number.isSafeInteger(quantity) || quantity <= 0)
    throw new RawPartsTransferError('این حواله آمادهٔ تحویل نیست. فهرست را تازه‌سازی کنید.', 409);

  const snapshot = await db.prepare("SELECT raw_parts_catalog_id AS catalogItemId FROM warehouse_transfers WHERE id=?").bind(id).first();
  const {stock, origins, sql: sourceSql} = await sourceStock(db, source, itemId);
  if (!stock || stock.catalogItemId !== snapshot?.catalogItemId || stock.itemName !== itemName || stock.unit !== unit || stock.lotNumber !== lotNumber || stock.supplier !== supplier)
    throw new RawPartsTransferError('هویت قطعه یا Lot مبدا تغییر کرده است. حواله قابل تحویل نیست.', 409);

  const availability = await exactTransferAvailability(db, itemId, source.id, quantity);
  const sourceBalance = exactTransferBalance(db, itemId, source.id, availability.currentQuantity, -quantity);
  const targetArgs = [cleanroom.id, stock.catalogItemId, itemName, unit, lotNumber, supplier];
  const targetSql = `FROM inventory_items WHERE ${destinationIdentity} AND ${ordinaryInventoryOriginSql(origins)}`;
  const targetRows = (await db.prepare(`SELECT id,current_qty AS currentQty ${targetSql} LIMIT 2`).bind(...targetArgs).all()).results;
  if (targetRows.length > 1) throw new RawPartsTransferError('بیش از یک موجودی با هویت یکسان در مقصد پیدا شد. Lot را بررسی کنید.', 409);
  const targetId = targetRows[0]?.id || `ITEM-${crypto.randomUUID()}`;
  const targetBalance = exactTransferBalance(db, targetId, cleanroom.id, Number(targetRows[0]?.currentQty ?? 0), quantity);
  const sourceGuard = await injectionOutputGenericStockGuard(db, itemId);
  const targetGuard = await injectionOutputGenericStockGuard(db, targetId);

  const ledger = (type, warehouse, stockId) => db.prepare(`INSERT INTO inventory_movements
    (id,movement_type,warehouse_id,item_id,item_name,unit,quantity,supplier,lot_number,movement_date,
     requester_user_id,requester_name,deliverer_user_id,deliverer_name,keeper_user_id,keeper_name,reference_no,notes,created_by_user_id,created_by_name)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(`MOV-${crypto.randomUUID()}`,type,warehouse.id,stockId,itemName,unit,quantity,supplier,lotNumber,
    movementDate,requestedById,requestedByName,actor.id,actor.displayName,warehouse.keeperUserId,warehouse.keeperName,transferNo,notes,actor.id,actor.displayName);

  return [
    routeGuard(db, route),
    db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM warehouse_transfers WHERE id=? AND status='requested' AND transfer_no=?
      AND source_warehouse_id=? AND target_warehouse_id=? AND item_id=? AND item_name=? AND unit=? AND lot_number=?
      AND supplier=? AND quantity=? AND requested_by_user_id=? AND raw_parts_catalog_id=?) THEN 1 ELSE json('TRANSFER_STATE_CONFLICT') END`)
      .bind(id,transferNo,source.id,cleanroom.id,itemId,itemName,unit,lotNumber,supplier,quantity,requestedById,stock.catalogItemId),
    sourceIdentityGuard(db, source, stock),
    sourceGuard, targetGuard,
    ...injectionReturnStockOriginGuards(db, origins, itemId),
    ...injectionReturnStockOriginGuards(db, origins, targetId),
    ...availability.guards,
    sourceBalance.guard,
    db.prepare(`SELECT CASE WHEN
      (SELECT COALESCE(SUM(inventory_items.current_qty),0) FROM ${sourceSql} AND c.id=?)
      - (SELECT COALESCE(SUM(MAX(quantity-fulfilled_qty,0)),0) FROM stock_reservations
        WHERE warehouse_id=? AND status='active' AND (catalog_item_id=? OR (catalog_item_id='' AND item_name=?))) >= ?
      THEN 1 ELSE json('STOCK_TRANSACTION_CONFLICT') END`)
      .bind(excludedCatalogCodes(source),source.id,stock.catalogItemId,source.id,stock.catalogItemId,itemName,quantity),
    db.prepare(`SELECT CASE WHEN (SELECT count(*) ${targetSql})=? AND (?=0 OR EXISTS(SELECT 1 ${targetSql} AND id=?))
      THEN 1 ELSE json('TRANSFER_DESTINATION_CONFLICT') END`)
      .bind(...targetArgs,targetRows.length,targetRows.length,...targetArgs,targetId),
    ...(targetRows.length ? [] : [db.prepare(`INSERT INTO inventory_items
      (id,warehouse_id,catalog_item_id,item_name,item_category,unit,supplier,lot_number,current_qty,last_movement_at)
      VALUES(?,?,?,?,?,?,?,?,0,?)`).bind(targetId,cleanroom.id,stock.catalogItemId,itemName,stock.itemCategory,unit,supplier,lotNumber,movementDate)]),
    targetBalance.guard,
    stockResultGuard(db,targetId,cleanroom.id,quantity),
    db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(sourceBalance.nextQuantity,movementDate,itemId),
    db.prepare('UPDATE inventory_items SET current_qty=?,last_movement_at=? WHERE id=?').bind(targetBalance.nextQuantity,movementDate,targetId),
    ledger('out',source,itemId),
    ledger('in',cleanroom,targetId),
    db.prepare(`UPDATE warehouse_transfers SET status='received',dispatched_by_user_id=?,dispatched_by_name=?,dispatched_at=?,
      received_by_user_id=?,received_by_name=?,received_at=? WHERE id=?`)
      .bind(actor.id,actor.displayName,movementDate,actor.id,actor.displayName,movementDate,id),
    notification(db, cleanroom.keeperUserId, id, 'تحویل قطعه به انبار کلین‌روم ثبت شد', transferNo),
  ];
}
