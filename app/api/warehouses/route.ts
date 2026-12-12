import {sterileGateReportSql,sterileMovementIdentity} from '../../lib/sterile-gate-report.mjs';
import {readWarehouseSuggestions} from '../../lib/warehouse-suggestions.mjs';
import {goodsDelivery} from '../../lib/goods-requests.mjs';
import {beginOperation,operationErrorResponse} from '../../lib/operation-guard.mjs';
import {isGoodsKeeper} from '../../lib/jk4-access-names.mjs';
import {isSideRivetDisplayCatalog,readAssemblyOutputDisplayRows,sideRivetStockStageSql,sideRivetStockStageSqlFor} from '../../lib/assembly-stock-stage.mjs';
import {hasInjectionReturnStockOrigins, ordinaryInventoryOriginSql, isUnknownInjectionReturnStock, injectionReturnStockOriginGuards} from '../../lib/injection-return-stock-origin-guards.mjs';
import {inputNumber,canonicalNumericText} from '../../lib/locale-format.mjs';
import {readWarehouseAlerts} from '../../lib/system-alerts-read.mjs';
import {requiredOutboundStock} from '../../lib/outbound-stock-quantity.mjs';
import {reportWireRows} from '../../lib/report-time.mjs';
import {readWarehouseLedgerFilters,warehouseLedgerPredicate,warehouseLedgerTypeSql,warehouseLedgerSortDateSql} from '../../lib/warehouse-ledger-filters.mjs';
import {indexWarehouseOutboundAvailability} from '../../lib/warehouse-outbound-availability.mjs';
import {warehouseCatalogTotals} from '../../lib/warehouse-catalog-totals.mjs';
import {activeInventoryConsolidationView,allowLegacyInventoryCatalogLinkSql,canonicalConsolidatedCatalogId,consolidateInventoryCatalog,inventoryConsolidationAction,retiredInventoryCatalogMessage} from '../../lib/inventory-catalog-consolidation.mjs';
import {existingPackingMovementAllowed, existingPackingMovementFence, existingWarehouseReadIds, historicalWarehouseActionAllowed, historicalWarehouseActionFence, managedWarehouseIds, packingAccessAdministrationAllowed, scopedCatalogFence, scopedCatalogIds, scopedWarehousePeerAccess, warehouseAccessAdministrationFence, warehouseSettingFence, warehouseSettingTarget, warehouseSettingsAllowed, warehouseStockViewScope} from '../../lib/warehouse-settings.mjs';
import { activeCleanroomCustody, canManageCleanroomCustody } from "../../lib/cleanroom-custody.mjs";
import {canManageInjectionOutputCustody,injectionOutputGenericStockGuard,InjectionOutputError} from '../../lib/injection-output-stock.mjs';
import {ledgerSignedSql,todayInTehran} from '../../lib/factory-integrity.mjs';
import { getD1 } from "../../../db";
import { stockResultGuard, stockTransactionGuard, isStockTransactionConflict } from "../../lib/stock-transaction-guard.mjs";
import {exactTransferBalance} from '../../lib/warehouse-transfer-exact.mjs';
import {readOutboundLotState,prepareOutboundLotGuard,OutboundLotError} from '../../lib/outbound-lot-metadata.mjs';
import {warehouseGuardSql, warehouseGuardReason, withWarehouseDiagnostic} from '../../lib/warehouse-diagnostics.mjs';
import {qcStockMovementGuard,qcMovementErrorResponse} from '../../lib/qc-receipt-policy.mjs';
import { getRuntimeD1, runtimeSchemaErrorMessage } from "../../../db/runtime-schema";
import { writeAudit } from "../../../db/audit";
import * as auth from "../../../db/auth";
import {isFactoryManager} from '../../lib/system-access.mjs';
import {initialImportIdentity,initialImportBarcodeIdentities,initialImportBarcodeKey,initialImportIdentitySnapshotSql,initialImportNewIdentity,normalizedInitialCode,initialStockExistsSql,initialImportInserts} from '../../lib/warehouse-initial-import.mjs';
import {inboundInvoiceText} from '../../lib/inbound-invoice.mjs';
import {payloadHash} from '../../lib/operation-payload.mjs';

type AuthUser = auth.AuthUser;
const {hasRolePermission, requireRolePermission, isProductionManager, requireSessionUser} = auth;
const selectWarehouses = `SELECT id, code, name, warehouse_type as warehouseType,
  keeper_user_id as keeperUserId, keeper_name as keeperName, is_active as isActive,
  created_by_user_id as createdByUserId, created_at as createdAt FROM warehouses`;
const itemColumns = `id, warehouse_id as warehouseId, catalog_item_id as catalogItemId, item_name as itemName, barcode,
  item_category as itemCategory, unit, supplier, lot_number as lotNumber,
  current_qty as currentQty, min_qty as minQty, reorder_qty as reorderQty, last_movement_at as lastMovementAt,
  created_at as createdAt`;
const selectItems = `SELECT ${itemColumns} FROM inventory_items`;
function isUnlinkedAssemblyOutput(item:string) {
  return `COALESCE(${item}.catalog_item_id,'')='' AND ${item}.id GLOB 'ASMOUT-*'
    AND EXISTS(SELECT 1 FROM warehouses w WHERE w.id=${item}.warehouse_id AND w.code='WH-ASSEMBLY')
    AND EXISTS(SELECT 1 FROM assembly_flow_stock_entities e JOIN assembly_record_routes r
      ON r.record_id=substr(${item}.id,8) AND r.version_id=e.version_id AND r.entity_key=e.entity_key
      JOIN module_records m0 ON m0.id=r.record_id WHERE e.item_id=${item}.id)`;
}
const stockLocation = `COALESCE((SELECT l.location FROM warehouse_stock_locations l
  WHERE l.warehouse_id=inventory_items.warehouse_id AND l.catalog_item_id=inventory_items.catalog_item_id), '')`;
const selectMovements = `SELECT m.id, m.movement_type as movementType, m.warehouse_id as warehouseId,
  w.name as warehouseName, m.item_id as itemId, m.item_name as itemName, m.unit, m.quantity,
  m.supplier, m.lot_number as lotNumber, m.movement_date as movementDate,
  m.requester_user_id as requesterUserId, m.requester_name as requesterName,
  m.deliverer_user_id as delivererUserId, m.deliverer_name as delivererName,
  m.keeper_user_id as keeperUserId, m.keeper_name as keeperName,
  m.reference_no as referenceNo, m.invoice_no as invoiceNo, m.notes, m.created_by_user_id as createdByUserId,
  m.created_by_name as createdByName, m.created_at as createdAt FROM inventory_movements m
  JOIN warehouses w ON w.id = m.warehouse_id`;

// A module can consume one item from several physical stock rows. Present its
// single source document once, keeping every underlying movement available.
// Unlinked records, reversals, different warehouses, dates, units and Lots do
// not become one document merely because their names resemble one another.
const moduleDocumentKey = `CASE WHEN m.movement_type='production_consume' AND m.quantity<0 AND m.reference_no<>''
 AND EXISTS(SELECT 1 FROM module_records src WHERE src.id=m.reference_no)
 AND EXISTS(SELECT 1 FROM inventory_items source JOIN inventory_catalog catalog ON catalog.id=source.catalog_item_id WHERE source.id=m.item_id AND source.catalog_item_id<>'')
 THEN json_array('module',m.reference_no,m.warehouse_id,(SELECT source.catalog_item_id FROM inventory_items source WHERE source.id=m.item_id),m.item_name,m.unit,m.lot_number,m.movement_date,m.created_at,m.notes,m.created_by_user_id)
 ELSE json_array('movement',m.id) END`;
const groupedMovements = selectMovements
 .replace('SELECT m.id,',`SELECT MIN(m.id) as id, COUNT(*) as movementCount,
 json_group_array(json_object('id',m.id,'itemId',m.item_id,'quantity',m.quantity,'lotNumber',m.lot_number,'notes',m.notes)) as movementPartsJson,`)
 .replace('m.item_id as itemId, m.item_name as itemName, m.unit, m.quantity,','MIN(m.item_id) as itemId, m.item_name as itemName, m.unit, SUM(m.quantity) as quantity,')
 .replace('m.created_by_name as createdByName, m.created_at as createdAt','m.created_by_name as createdByName, MIN(m.created_at) as createdAt');
const movementParts = (row: Record<string,unknown>) => {const {movementPartsJson,...rest}=row;return {...rest,movementParts:JSON.parse(String(movementPartsJson||'[]'))};};

const historySortColumns = {
  type: "m.movement_type", date: "m.movement_date", warehouse: "w.name",
  item: "m.item_name", quantity: "m.quantity", lot: "m.lot_number",
  requester: "m.requester_name", deliverer: "m.deliverer_name", keeper: "m.keeper_name",
} as const;

function movementReadScope(user: AuthUser) {
  const manager = isWarehouseManager(user) || isFactoryManager(user);
  const historical = existingWarehouseReadIds(user);
  const scope = manager ? "1=1" : `(w.keeper_user_id = ? OR EXISTS (
    SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id = m.warehouse_id
      AND a.user_id = ? AND a.can_view = 1)${historical.length ? ` OR w.id IN (${historical.map(()=>'?').join(',')})` : ''})`;
  const scopeArgs = manager ? [] : [user.id, user.id,...historical];
  return {scope,scopeArgs};
}

// Similar stock rows are search context only. Never join these results into
// the signed ledger, opening balances or the ordinary movement export.
async function reviewUnlinkedMovements(d1:D1Database,user:AuthUser,params:URLSearchParams) {
  const {filters}=readWarehouseLedgerFilters(params);
  const reviewId=params.get('reviewItemId');
  if(!filters.warehouseId || !reviewId || params.getAll('reviewItemId').length!==1)
    return Response.json({error:'انبار و ردیف بررسی را مشخص کنید.'},{status:400});

  const page=Math.min(100000,Math.max(0,parseInt(params.get('page')||'0',10)||0));
  const pageSize=Math.min(100,Math.max(1,parseInt(params.get('pageSize')||'10',10)||10));
  const {scope,scopeArgs}=movementReadScope(user);
  // A catalog filter can constrain the reviewed stock row only. The document
  // has no reliable stock id, even when there is just one possible match.
  const catalog=await canonicalConsolidatedCatalogId(d1,filters.catalogItemId);
  const {where,args}=warehouseLedgerPredicate({...filters,catalogItemId:''},scope,scopeArgs);
  const similar=`i.warehouse_id=m.warehouse_id AND i.unit=m.unit
    AND i.lot_number=m.lot_number AND i.item_name=m.item_name`;
  const source=`FROM inventory_movements m JOIN warehouses w ON w.id=m.warehouse_id
    JOIN inventory_items i ON i.id=? AND ${similar}
    ${where} AND (?='' OR i.catalog_item_id=?)
    AND NOT EXISTS (SELECT 1 FROM inventory_items linked WHERE linked.id=m.item_id)`;
  const bindings=[reviewId,...args,catalog,catalog];
  const order=filters.sort==='date'?warehouseLedgerSortDateSql:filters.sort==='type'?warehouseLedgerTypeSql:historySortColumns[filters.sort];
  const dir=filters.direction==='asc'?'ASC':'DESC';
  const [count,rows]=await d1.batch<Record<string,unknown>>([
    d1.prepare(`SELECT COUNT(*) AS total ${source}`).bind(...bindings),
    d1.prepare(`SELECT m.id,m.reference_no AS referenceNo,m.invoice_no AS invoiceNo,
      m.movement_date AS movementDate,m.created_at AS createdAt,m.lot_number AS lotNumber,
      m.unit,m.item_name AS itemName,${ledgerSignedSql('m.')} AS signedQuantity,
      CASE WHEN trim(coalesce(m.item_id,''))='' THEN 'missing' ELSE 'invalid' END AS linkIssue,
      (SELECT COUNT(*) FROM inventory_items i WHERE ${similar}) AS candidateCount
      ${source} ORDER BY ${order} ${dir},m.created_at ${dir},m.id ${dir} LIMIT ? OFFSET ?`)
      .bind(...bindings,pageSize,page*pageSize),
  ]);
  return Response.json({movements:reportWireRows(rows.results,['createdAt']),total:Number(count.results[0].total),page,pageSize},
    {headers:{'Cache-Control':'private, no-store'}});
}

async function readMovementHistory(d1: D1Database, user: AuthUser, url: URL) {
  const revisionBefore=await d1.prepare('SELECT revision FROM operation_revision WHERE id=1').first<{revision:number}>();
  const page = Math.min(100000, Math.max(0, Number.parseInt(url.searchParams.get("page") || "0", 10) || 0));
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("pageSize") || "20", 10) || 20));
  const sort = url.searchParams.get("sort") || "date";
  const sortColumn = historySortColumns[sort as keyof typeof historySortColumns] || historySortColumns.date;
  const direction = url.searchParams.get("direction") === "asc" ? "ASC" : "DESC";
  const {filters} = readWarehouseLedgerFilters(url.searchParams);
  filters.catalogItemId = await canonicalConsolidatedCatalogId(d1,filters.catalogItemId);
  const {scope,scopeArgs}=movementReadScope(user);
  const {where,args} = warehouseLedgerPredicate(filters,scope,scopeArgs);
  const total = await d1.prepare(`SELECT COUNT(*) as total FROM (SELECT 1 FROM inventory_movements m JOIN warehouses w ON w.id = m.warehouse_id ${where} GROUP BY ${moduleDocumentKey})`)
    .bind(...args).first<{ total: number }>();
  const rows = await d1.prepare(`${groupedMovements.replace('SELECT MIN(m.id)', `SELECT ${warehouseLedgerTypeSql} as ledgerType, MIN(m.id)`)} ${where} GROUP BY ${moduleDocumentKey} ORDER BY ${sort === 'date' ? warehouseLedgerSortDateSql : sort === 'type' ? warehouseLedgerTypeSql : sort === 'quantity' ? 'SUM(m.quantity)' : sortColumn} ${direction}, MIN(m.created_at) ${direction}, MIN(m.id) ${direction} LIMIT ? OFFSET ?`)
    .bind(...args, pageSize, page * pageSize).all();
  const revisionAfter=await d1.prepare('SELECT revision FROM operation_revision WHERE id=1').first<{revision:number}>();
  if(!revisionBefore||!revisionAfter||revisionBefore.revision!==revisionAfter.revision)throw Error('گردش انبار هم‌زمان تغییر کرد؛ دوباره تلاش کنید.');
  return { movements: rows.results.map(row=>movementParts(row as Record<string,unknown>)), total: Number(total?.total || 0), page, pageSize, snapshotRevision:Number(revisionAfter.revision) };
}

const defaultWarehouses = [
  ["WH-RAW", "انبار مواد اولیه", "raw"],
  ["WH-FIN", "انبار محصول نهایی", "finished"],
  ["WH-CONS", "انبار مصرفی", "consumable"],
  ["WH-LABEL", "انبار لیبل", "label"],
  ["WH-SCRAP", "انبار ضایعات", "scrap"],
  ["WH-MILL", "انبار آسیاب", "scrap"],
  ["WH-CLEAN", "انبار کلین‌روم", "cleanroom"],
  ["WH-PACK", "انبار بسته‌بندی", "packaging"],
] as const;

function isWarehouseManager(user: AuthUser) {
  return isProductionManager(user) || user.roleTitle.includes("سرپرست انبارها");
}

async function ensureSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      warehouse_type TEXT NOT NULL DEFAULT 'general', keeper_user_id TEXT NOT NULL DEFAULT '',
      keeper_name TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT 'system', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, catalog_item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL, barcode TEXT NOT NULL DEFAULT '',
      item_category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'عدد', supplier TEXT NOT NULL DEFAULT '',
      lot_number TEXT NOT NULL DEFAULT '', current_qty REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 0, reorder_qty REAL NOT NULL DEFAULT 0,
      last_movement_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_movements (
      id TEXT PRIMARY KEY NOT NULL, movement_type TEXT NOT NULL, warehouse_id TEXT NOT NULL,
      item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL, unit TEXT NOT NULL, quantity REAL NOT NULL,
      supplier TEXT NOT NULL DEFAULT '', lot_number TEXT NOT NULL DEFAULT '', movement_date TEXT NOT NULL,
      requester_user_id TEXT NOT NULL DEFAULT '', requester_name TEXT NOT NULL DEFAULT '',
      deliverer_user_id TEXT NOT NULL DEFAULT '', deliverer_name TEXT NOT NULL DEFAULT '',
      keeper_user_id TEXT NOT NULL DEFAULT '', keeper_name TEXT NOT NULL DEFAULT '',
      reference_no TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_items_warehouse_lot ON inventory_items(warehouse_id, item_name, lot_number)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_movements_warehouse_created ON inventory_movements(warehouse_id, created_at DESC)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS warehouse_user_access (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, user_id TEXT NOT NULL,
      can_view INTEGER NOT NULL DEFAULT 1, can_record INTEGER NOT NULL DEFAULT 0,
      can_edit INTEGER NOT NULL DEFAULT 0, can_approve INTEGER NOT NULL DEFAULT 0,
      updated_by_user_id TEXT NOT NULL DEFAULT 'system', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_warehouse_user_access_warehouse_user ON warehouse_user_access(warehouse_id, user_id)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS inventory_catalog (
      id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT '', base_unit TEXT NOT NULL DEFAULT 'عدد', barcode TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT 'system', created_by_name TEXT NOT NULL DEFAULT 'سیستم',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_catalog_active_name ON inventory_catalog(is_active, name)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS stock_reservations (
      id TEXT PRIMARY KEY NOT NULL, warehouse_id TEXT NOT NULL, catalog_item_id TEXT NOT NULL DEFAULT '', item_name TEXT NOT NULL,
      source_type TEXT NOT NULL, source_id TEXT NOT NULL, source_line_id TEXT NOT NULL,
      quantity REAL NOT NULL, fulfilled_qty REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active',
      needed_date TEXT NOT NULL DEFAULT '', created_by_user_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_reservations_source_line ON stock_reservations(source_type, source_line_id)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_stock_reservations_item_status ON stock_reservations(warehouse_id, item_name, status)"),
  ]);
  const itemColumns = await d1.prepare("PRAGMA table_info(inventory_items)").all<{ name: string }>();
  if (!itemColumns.results.some((column) => column.name === "barcode")) {
    await d1.prepare("ALTER TABLE inventory_items ADD COLUMN barcode TEXT NOT NULL DEFAULT ''").run();
  }
  if (!itemColumns.results.some((column) => column.name === "catalog_item_id")) {
    await d1.prepare("ALTER TABLE inventory_items ADD COLUMN catalog_item_id TEXT NOT NULL DEFAULT ''").run();
  }
  await d1.prepare("CREATE INDEX IF NOT EXISTS idx_inventory_items_catalog_warehouse ON inventory_items(catalog_item_id, warehouse_id)").run();
  const count = await d1.prepare("SELECT count(*) as total FROM warehouses").first<{ total: number }>();
  if (!Number(count?.total)) {
    await d1.batch(defaultWarehouses.filter(([code]) => code !== "WH-CLEAN").map(([code, name, type]) => d1.prepare(`INSERT INTO warehouses
      (id, code, name, warehouse_type, keeper_user_id, keeper_name, created_by_user_id)
      VALUES (?, ?, ?, ?, 'usr-ghavamzadeh', 'خانم قوام‌زاده', 'system')`)
      .bind(`WHS-${code}`, code, name, type)));
  }
  await d1.batch(defaultWarehouses.filter(([code]) => code !== "WH-CLEAN").map(([code, name, type]) => d1.prepare(`INSERT OR IGNORE INTO warehouses
    (id, code, name, warehouse_type, keeper_user_id, keeper_name, created_by_user_id)
    VALUES (?, ?, ?, ?, 'usr-ghavamzadeh', 'خانم قوام‌زاده', 'system')`)
    .bind(`WHS-${code}`, code, name, type)));
  await d1.prepare(`INSERT OR IGNORE INTO warehouses
    (id,code,name,warehouse_type,keeper_user_id,keeper_name,created_by_user_id)
    SELECT 'WHS-WH-CLEAN','WH-CLEAN','انبار کلین‌روم','cleanroom',id,display_name,'system'
    FROM factory_users WHERE id='usr-vahedi' AND is_active=1`).run();
  await d1.prepare(`INSERT OR IGNORE INTO warehouses
    (id, code, name, warehouse_type, keeper_user_id, keeper_name, created_by_user_id)
    VALUES ('WHS-WH-ASSEMBLY', 'WH-ASSEMBLY', 'انبار مونتاژ', 'assembly', 'usr-yazdan', 'آقای یزدان', 'system')`).run();
  await d1.prepare(`UPDATE warehouses SET keeper_user_id = 'usr-yazdan', keeper_name = 'آقای یزدان', is_active = 1
    WHERE code = 'WH-ASSEMBLY'`).run();
  await d1.prepare(`INSERT INTO warehouse_user_access
    (id, warehouse_id, user_id, can_view, can_record, can_edit, can_approve, updated_by_user_id)
    VALUES ('ACCESS-WHS-WH-ASSEMBLY-usr-yazdan', 'WHS-WH-ASSEMBLY', 'usr-yazdan', 1, 1, 1, 1, 'system')
    ON CONFLICT(id) DO UPDATE SET can_view = 1, can_record = 1, can_edit = 1, can_approve = 1, updated_at = CURRENT_TIMESTAMP
    WHERE warehouse_user_access.can_view IS NOT 1 OR warehouse_user_access.can_record IS NOT 1
      OR warehouse_user_access.can_edit IS NOT 1 OR warehouse_user_access.can_approve IS NOT 1`).run();
  await d1.prepare(`INSERT OR IGNORE INTO warehouse_user_access (id, warehouse_id, user_id, can_view, can_record, can_edit, can_approve, updated_by_user_id)
    SELECT 'ACCESS-' || w.id || '-' || w.keeper_user_id, w.id, w.keeper_user_id, 1, 1, 1, 1, 'system'
    FROM warehouses w WHERE w.keeper_user_id <> ''`).run();
  const unmappedNames = await d1.prepare(`SELECT DISTINCT item_name as name, unit, barcode, item_category as category FROM inventory_items
    WHERE catalog_item_id = '' AND item_name <> '' AND ${allowLegacyInventoryCatalogLinkSql}`).all<{ name: string; unit: string; barcode: string; category: string }>();
  if (unmappedNames.results.length) {
    const catalogCandidates = unmappedNames.results.map((row) => d1.prepare(`INSERT OR IGNORE INTO inventory_catalog
      (id, code, name, category, base_unit, barcode) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(`CAT-${crypto.randomUUID().slice(0, 10)}`, `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, row.name, row.category, row.unit || "عدد", row.barcode || ""));
    try {
      await d1.batch([...catalogCandidates,
        d1.prepare(`UPDATE inventory_items SET catalog_item_id = COALESCE((SELECT c.id FROM inventory_catalog c
          WHERE c.name = inventory_items.item_name LIMIT 1), '') WHERE catalog_item_id = '' AND ${allowLegacyInventoryCatalogLinkSql}`)]);
    } catch (error) {
      // The active reservation owns the stock identity. The database aborts
      // the whole optional legacy batch and the requested warehouse action can continue.
      if (!(error instanceof Error) || !/PRODUCTION_RESERVATION_IDENTITY_CONFLICT|STOCK_TRANSACTION_CONFLICT: purchase cleanroom custody identity/.test(error.message)) throw error;
    }
  }
  // Older Excel imports stored the real AnbarOnline item code in `barcode` and
  // temporarily generated an ITM code for the central catalog.  The imported
  // business code can be recovered only when the label still describes a
  // single catalog identity. A shared physical barcode is insufficient.
  await d1.prepare(`UPDATE inventory_catalog AS target SET code = target.barcode, updated_at = CURRENT_TIMESTAMP
    WHERE target.code LIKE 'ITM-%' AND trim(target.barcode) <> ''
      AND NOT EXISTS (SELECT 1 FROM ${activeInventoryConsolidationView} p WHERE p.source_code=upper(trim(target.barcode)))
      AND NOT EXISTS (SELECT 1 FROM inventory_catalog AS other WHERE other.id <> target.id
        AND (upper(trim(other.code))=upper(trim(target.barcode)) OR upper(trim(other.barcode))=upper(trim(target.barcode))))
      AND NOT EXISTS (SELECT 1 FROM inventory_items AS stock WHERE COALESCE(stock.catalog_item_id,'') <> target.id
        AND upper(trim(stock.barcode))=upper(trim(target.barcode)))`).run();
  return d1;
}

function text(payload: Record<string, unknown>, key: string) {
  return String(payload[key] ?? "").trim();
}

function firstReceiptConflict() {
  return Response.json({
    error: "وضعیت کالا یا انبار تغییر کرده است. موجودی فعلی را بررسی کنید و در صورت وجود ردیف، از اصلاح دستی استفاده کنید.",
    code: "FIRST_RECEIPT_CONFLICT",
  }, { status: 409 });
}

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
  const ledger = scaled / 1000;
  // Canonical Persian/Arabic/Latin text is already normalized. If the exact
  // requested amount is not the 3-decimal ledger quantity (e.g. 2.2504 or
  // '۲٫۲۵۰۴'), do not silently write 2.25.
  if (typeof source === "string" && value !== ledger) throw new Error("INVALID_WAREHOUSE_QUANTITY");
  return ledger;
}

async function person(d1: D1Database, id: string) {
  if (!id) return { id: "", name: "" };
  const user = await d1.prepare("SELECT id, display_name as displayName FROM factory_users WHERE id = ? AND is_active = 1").bind(id).first<{ id: string; displayName: string }>();
  return user ? { id: user.id, name: user.displayName } : { id: "", name: "" };
}

async function accessFor(d1: D1Database, user: AuthUser) {
  const accesses = await d1.prepare("SELECT warehouse_id as warehouseId, user_id as userId, can_view as canView, can_record as canRecord, can_edit as canEdit, can_approve as canApprove, updated_at as updatedAt FROM warehouse_user_access WHERE user_id = ?").bind(user.id).all();
  return accesses.results as Array<{ warehouseId: string; userId: string; canView: number; canRecord: number; canEdit: number; canApprove: number; updatedAt: string }>;
}

type WarehouseLocationScope = {id:string;code:string;keeperUserId:string;isActive:number};
function mayEditStockLocation(user: AuthUser, warehouse: WarehouseLocationScope, ownAccess: Awaited<ReturnType<typeof accessFor>>) {
  return Boolean(Number(warehouse.isActive) && (isWarehouseManager(user) || warehouse.keeperUserId===user.id ||
    historicalWarehouseActionAllowed(user,warehouse,'edit') ||
    ownAccess.some(access=>access.warehouseId===warehouse.id && Number(access.canView) && Number(access.canEdit))));
}

async function updateStockLocation(d1: D1Database, user: AuthUser, payload: Record<string,unknown>) {
  const warehouseId=text(payload,'warehouseId'),catalogItemId=text(payload,'catalogItemId');
  const requested=payload.storageLocation,expected=payload.expectedLocation;
  const valid=(value: unknown): value is string =>
    typeof value==='string' && value.trim().length<=80 && !Array.from(value).some(character=>{
      const code=character.charCodeAt(0);
      return code<32 || (code>=127 && code<=159);
    });
  if(!warehouseId||!catalogItemId||!valid(requested)||!valid(expected)||expected!==expected.trim())
    return Response.json({error:'کالا، انبار و محل معتبر (حداکثر ۸۰ نویسه، در یک خط) لازم است.'},{status:400});
  const storageLocation=requested.trim();
  const warehouse=await d1.prepare(`SELECT id,code,keeper_user_id AS keeperUserId,is_active AS isActive FROM warehouses WHERE id=?`)
    .bind(warehouseId).first<WarehouseLocationScope>();
  if(!warehouse||!mayEditStockLocation(user,warehouse,await accessFor(d1,user)))
    return Response.json({error:'ویرایش محل در این انبار برای نقش و دسترسی شما فعال نیست.'},{status:403});
  const targetSql=`SELECT ${stockLocation} AS storageLocation FROM inventory_items
    JOIN warehouses w ON w.id=inventory_items.warehouse_id AND w.is_active=1
    JOIN inventory_catalog c ON c.id=inventory_items.catalog_item_id
    WHERE inventory_items.warehouse_id=? AND inventory_items.catalog_item_id=? LIMIT 1`;
  const prior=await d1.prepare(targetSql).bind(warehouseId,catalogItemId).first<{storageLocation:string}>();
  if(!prior) return Response.json({error:'این کالا در انبار انتخابی یافت نشد.'},{status:404});
  if(prior.storageLocation!==expected)
    return Response.json({error:'محل کالا هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.'},{status:409});
  if(storageLocation!==expected){
    const guards=[];
    if(!isWarehouseManager(user)){
      const fence=historicalWarehouseActionAllowed(user,warehouse,'edit') ?
        historicalWarehouseActionFence(d1,user,warehouseId,'edit','WAREHOUSE_SETTINGS_CONFLICT') :
        warehouseSettingFence(d1,user,warehouseId);
      guards.push(fence);
    }
    const before={warehouseId,catalogItemId,storageLocation:expected},after={warehouseId,catalogItemId,storageLocation};
    await d1.batch([
      ...guards,
      d1.prepare(`SELECT CASE WHEN (${targetSql})=? THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END`)
        .bind(warehouseId,catalogItemId,expected),
      storageLocation?
        d1.prepare(`INSERT INTO warehouse_stock_locations(warehouse_id,catalog_item_id,location) VALUES(?,?,?)
          ON CONFLICT(warehouse_id,catalog_item_id) DO UPDATE SET location=excluded.location`).bind(warehouseId,catalogItemId,storageLocation):
        d1.prepare(`DELETE FROM warehouse_stock_locations WHERE warehouse_id=? AND catalog_item_id=?`).bind(warehouseId,catalogItemId),
      d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
        VALUES(?,'inventory','set-stock-location','warehouse_stock_location',?,?,?,?,?,?)`)
        .bind(`AUD-${crypto.randomUUID()}`,JSON.stringify([warehouseId,catalogItemId]),'ویرایش محل قرارگیری کالا',JSON.stringify(before),JSON.stringify(after),user.id,user.displayName),
    ]);
  }
  return Response.json({...await readData(d1,user),storageLocation});
}

async function assignCatalogItem(d1: D1Database, user: AuthUser, payload: Record<string, unknown>) {
  const warehouseId = text(payload, "warehouseId"), catalogItemId = text(payload, "catalogItemId");
  if (!warehouseId || !catalogItemId) return Response.json({error: "انبار و شناسنامه را انتخاب کنید."}, {status: 400});
  const global = isWarehouseManager(user);
  if (!global && !await warehouseSettingTarget(d1,user,warehouseId))
    return Response.json({error: "مجوز تخصیص کالا به این انبار فعال نیست."}, {status: 403});
  const target = `SELECT 1 FROM warehouses w CROSS JOIN inventory_catalog c
    WHERE w.id=? AND w.is_active=1 AND c.id=? AND c.is_active=1`;
  if (!await d1.prepare(target).bind(warehouseId,catalogItemId).first())
    return Response.json({error: "انبار یا شناسنامهٔ فعال پیدا نشد."}, {status: 404});
  await d1.batch([
    ...(global ? [] : [warehouseSettingFence(d1,user,warehouseId)]),
    d1.prepare(`SELECT CASE WHEN EXISTS(${target}) THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END`).bind(warehouseId,catalogItemId),
    d1.prepare(`INSERT INTO warehouse_catalog_assignments(warehouse_id,catalog_item_id) VALUES(?,?)
      ON CONFLICT(warehouse_id,catalog_item_id) DO NOTHING`).bind(warehouseId,catalogItemId),
    d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      SELECT ?,'inventory','assign-catalog-item','warehouse_catalog_assignment',?,'تخصیص شناسنامهٔ کالا به انبار','{}',?,?,? WHERE changes()=1`)
      .bind(`AUD-${crypto.randomUUID()}`,JSON.stringify([warehouseId,catalogItemId]),JSON.stringify({warehouseId,catalogItemId}),user.id,user.displayName),
  ]);
  return Response.json(await readData(d1,user));
}

async function readData(d1: D1Database, user?: AuthUser) {
  const [warehouses, items, movements, allAccesses, catalog, assignments, reservations, availabilitySnapshot, lotState, outputDisplayRows] = await Promise.all([
    d1.prepare(`${selectWarehouses} ORDER BY is_active DESC, name`).all(),
    d1.prepare(`SELECT ${itemColumns}, ${stockLocation} AS storageLocation, (${isUnlinkedAssemblyOutput('inventory_items')}) AS outputCardex, ${sideRivetStockStageSql} AS rivetStockStage FROM inventory_items ORDER BY item_name, lot_number, id`).all(),
    d1.prepare(`${selectMovements} ORDER BY m.created_at DESC LIMIT 250`).all(),
    d1.prepare("SELECT warehouse_id as warehouseId, user_id as userId, can_view as canView, can_record as canRecord, can_edit as canEdit, can_approve as canApprove, updated_at as updatedAt FROM warehouse_user_access").all(),
    d1.prepare(`SELECT id, code, name, category, base_unit as baseUnit, barcode, description, is_active as isActive,
      created_by_name as createdByName, created_at as createdAt, updated_at as updatedAt FROM inventory_catalog ORDER BY is_active DESC, name`).all(),
    d1.prepare("SELECT warehouse_id AS warehouseId, catalog_item_id AS catalogItemId FROM warehouse_catalog_assignments").all<{warehouseId:string;catalogItemId:string}>(),
    d1.prepare(`SELECT warehouse_id as warehouseId, catalog_item_id as catalogItemId, item_name as itemName,
      SUM(MAX(quantity - fulfilled_qty, 0)) as reservedQty FROM stock_reservations WHERE status = 'active'
      GROUP BY warehouse_id, catalog_item_id, item_name`).all(),
    d1.prepare(`SELECT json_object('inventoryItems',json((SELECT json_group_array(json_object('id',id,'warehouse_id',warehouse_id,'catalog_item_id',catalog_item_id,'item_name',item_name,'unit',unit,'current_qty',current_qty)) FROM inventory_items)),'reservations',json((SELECT json_group_array(json_object('id',id,'warehouse_id',warehouse_id,'catalog_item_id',catalog_item_id,'item_name',item_name,'quantity',quantity,'fulfilled_qty',fulfilled_qty,'status',status,'source_type',source_type,'source_line_id',source_line_id)) FROM stock_reservations)),'catalog',json((SELECT json_group_array(json_object('id',id,'name',name,'base_unit',base_unit)) FROM inventory_catalog)),'allocations',json((SELECT json_group_array(json_object('reservation_id',reservation_id,'item_id',item_id,'unit',unit)) FROM production_stock_allocations))) AS snapshot`).first<{snapshot:string}>(),
    readOutboundLotState(d1),
    readAssemblyOutputDisplayRows(d1),
  ]);
  const snapshot=availabilitySnapshot ? JSON.parse(availabilitySnapshot.snapshot) : {};
  const availabilityFor = indexWarehouseOutboundAvailability({...snapshot,complete:Boolean(availabilitySnapshot)});
  const snapshotItems = new Map<string,Record<string,unknown>>((snapshot.inventoryItems || []).map((r:Record<string,unknown>)=>[r.id,r]));
  const sideRivetCatalog=(catalog.results as Array<Record<string,unknown>>).find(isSideRivetDisplayCatalog);
  const lotIdentities=new Map(lotState.snapshot.items.map(item=>[item.id,item]));
  const outputDisplayRowsById=new Map(outputDisplayRows.map(row=>[row.itemId,row]));
  const projectedItems=(items.results as Array<Record<string,unknown>>).map(item=>{
    const raw=snapshotItems.get(String(item.id));
    const projected={...item,...(raw ? {currentQty:raw.current_qty,unit:raw.unit,itemName:raw.item_name,catalogItemId:raw.catalog_item_id,warehouseId:raw.warehouse_id}:{})};
    const identity=lotIdentities.get(item.id),sameIdentity=identity&&identity.warehouse_id===projected.warehouseId&&identity.catalog_item_id===projected.catalogItemId&&identity.item_name===projected.itemName&&identity.unit===projected.unit&&identity.lot_number===item.lotNumber;
    const sameLocationKey=!raw || (item.warehouseId===raw.warehouse_id && item.catalogItemId===raw.catalog_item_id);
    const rivetStockStage=sameLocationKey&&(!raw||raw.unit===item.unit)?item.rivetStockStage:undefined;
    const outputDisplayRow=outputDisplayRowsById.get(String(item.id));
    const assemblyDisplayCatalogItemId=outputDisplayRow&&sameIdentity&&projected.catalogItemId===''&&outputDisplayRow.warehouseId===projected.warehouseId
      ? outputDisplayRow.catalogItemId : undefined;
    return {...projected,rivetStockStage,rivetDisplayCatalogItemId:rivetStockStage==='side'?sideRivetCatalog?.id:undefined,storageLocation:sameLocationKey?item.storageLocation:'',
      assemblyDisplayCatalogItemId,outboundAvailability:availabilityFor(item.id),outboundLot:sameIdentity?lotState.metadata.get(String(item.id)):undefined};
  });
  const assignmentsByCatalog = new Map<string,string[]>();
  for (const {catalogItemId,warehouseId} of assignments.results) {
    const ids = assignmentsByCatalog.get(catalogItemId);
    if (ids) ids.push(warehouseId);
    else assignmentsByCatalog.set(catalogItemId,[warehouseId]);
  }
  const decorateCatalog = (visibleItems: Array<Record<string, unknown>>, allowedWarehouseIds?: Set<string>) =>
    warehouseCatalogTotals(catalog.results, visibleItems, reservations.results, allowedWarehouseIds).map((row:Record<string,unknown>) => ({
      ...row, assignedWarehouseIds:(assignmentsByCatalog.get(String(row.id)) || []).filter(id => !allowedWarehouseIds || allowedWarehouseIds.has(id)),
    }));
  if (!user || isWarehouseManager(user)) return { warehouses: warehouses.results, items: projectedItems, movements: movements.results, accesses: allAccesses.results, catalogItems: decorateCatalog(projectedItems) };
  const own = (allAccesses.results as Array<{ warehouseId: string; userId: string; canView: number }>).filter((access) => access.userId === user.id && Number(access.canView));
  if (isFactoryManager(user)) return { warehouses: warehouses.results, items: projectedItems, movements: movements.results, accesses: own, catalogItems: decorateCatalog(projectedItems) };
  const allowedIds = new Set(own.map((access) => access.warehouseId));
  const historical = new Set(existingWarehouseReadIds(user));
  for (const warehouse of warehouses.results as Array<{ id: string; code: string; keeperUserId: string }>) {
    if (warehouse.keeperUserId === user.id || historical.has(warehouse.id)) allowedIds.add(warehouse.id);
  }
  const visibleItems = (projectedItems as Array<Record<string, unknown> & { warehouseId: string }>).filter((item) => allowedIds.has(item.warehouseId));
  const managed = new Set(await managedWarehouseIds(d1,user));
  const peerAccessWarehouseIds=await hasRolePermission(user,'warehouse:access','view') ?
    (historical.size ? allowedIds : managed) : new Set<string>();
  return {
    warehouses: (warehouses.results as Array<{ id: string }>).filter((warehouse) => allowedIds.has(warehouse.id)),
    items: visibleItems,
    movements: (movements.results as Array<{ warehouseId: string }>).filter((movement) => allowedIds.has(movement.warehouseId)),
    accesses: (allAccesses.results as Array<{warehouseId:string;userId:string;canView:number}>)
      .filter(access => peerAccessWarehouseIds.has(access.warehouseId) || (access.userId === user.id && Number(access.canView))),
    catalogItems: decorateCatalog(visibleItems, allowedIds),
  };
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "warehouse", "view")) return Response.json({ error: "دسترسی مشاهده انبار برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = getRuntimeD1();
    const url = new URL(request.url);
    const section=url.searchParams.get('section');
    if(section)await requireRolePermission(user,'warehouse:'+section,'view');
    if(section==='suggestions' && url.searchParams.get('batches')==='1'){
      await requireRolePermission(user,'forms','view');
      const mayReadInjection=isProductionManager(user)||auth.roleAllowsWorkflow(user,'injection')||user.id==='usr-yazdan';
      const suggestions=mayReadInjection?await readWarehouseSuggestions(d1,user,isWarehouseManager(user)||isFactoryManager(user)):[];
      return Response.json({suggestions},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(section==='stock' && url.searchParams.get('report')==='1' && url.searchParams.get('warehouseType')==='finished'){
      const scope=warehouseStockViewScope(user,isWarehouseManager(user)||isFactoryManager(user));
      const where=`w.warehouse_type='finished' AND w.is_active=1 AND ${scope.sql}`;
      type StockRow = {warehouseId:string; id:string|null; catalogItemId:string|null; itemName:string|null; unit:string|null; currentQty:number|null};
      const {results}=await d1.prepare(`SELECT w.id AS warehouseId,i.id,i.catalog_item_id AS catalogItemId,
        i.item_name AS itemName,i.unit,i.current_qty AS currentQty FROM warehouses w LEFT JOIN inventory_items i ON i.warehouse_id=w.id
        WHERE ${where} ORDER BY w.name,w.id,i.item_name,i.lot_number,i.id`).bind(...scope.args).all<StockRow>();
      const warehouses=[...new Set(results.map(row=>row.warehouseId))].map(id=>({id,warehouseType:'finished',isActive:1}));
      return Response.json({warehouses,items:results.filter(row=>row.id!==null)},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(url.searchParams.get('alerts')==='1')return Response.json(await readWarehouseAlerts(d1,{manager:isWarehouseManager(user)||isFactoryManager(user),userId:user.id,existingWarehouseIds:existingWarehouseReadIds(user)}),{headers:{'Cache-Control':'private, no-store'}});
    if (["movement-history","unlinked-movements"].includes(url.searchParams.get("action")||"")) {
      await requireRolePermission(user,'warehouse:history','view');
      const {error} = readWarehouseLedgerFilters(url.searchParams);
      if(error)return Response.json({error},{status:400});
      if(url.searchParams.get("action")==="unlinked-movements")return await reviewUnlinkedMovements(d1,user,url.searchParams);
      const history=await readMovementHistory(d1,user,url);
      return Response.json(url.searchParams.get('report')==='1'?{...history,movements:reportWireRows(history.movements,['createdAt'])}:history);
    }
    const requestedCatalogItemId = url.searchParams.get("catalogItemId") || "";
    const warehouseId = url.searchParams.get("warehouseId") || "";
    const stockItemId = url.searchParams.get("stockItemId") || "";
    if (requestedCatalogItemId || stockItemId) {
      await requireRolePermission(user,'warehouse:history','view');
      if(stockItemId && (!warehouseId || requestedCatalogItemId))return Response.json({error:"برای کاردکس خروجی، یک ردیف و انبار آن را انتخاب کنید."},{status:400});
      const ownAccess = await accessFor(d1, user);
      const warehouse = warehouseId ? await d1.prepare("SELECT id, code, keeper_user_id as keeperUserId FROM warehouses WHERE id = ?").bind(warehouseId).first<{ id: string; code:string; keeperUserId: string }>() : null;
      const permitted = isWarehouseManager(user) || isFactoryManager(user) || Boolean(warehouse && (warehouse.keeperUserId === user.id || existingWarehouseReadIds(user).includes(warehouse.id) || ownAccess.some((row) => row.warehouseId === warehouseId && Number(row.canView))));
      if (!permitted) return Response.json({ error: "برای مشاهده کاردکس این انبار دسترسی ندارید." }, { status: 403 });
      const catalogItemId = await canonicalConsolidatedCatalogId(d1,requestedCatalogItemId);
      let identity = stockItemId ? `i.id=? AND i.warehouse_id=? AND ${isUnlinkedAssemblyOutput('i')}` : "i.catalog_item_id=?";
      const identityArgs = stockItemId ? [stockItemId,warehouseId] : [catalogItemId];
      const subject = stockItemId
        ? await d1.prepare(`SELECT i.id,i.item_name AS name,i.unit AS baseUnit FROM inventory_items i WHERE ${identity}`).bind(...identityArgs).first()
        : await d1.prepare("SELECT id, code, name, base_unit as baseUnit, is_active as isActive FROM inventory_catalog WHERE id = ?").bind(catalogItemId).first();
      if (!subject) return Response.json({ error:stockItemId?"خروجی ثبت‌شدهٔ این انبار پیدا نشد.":"کالای مرکزی پیدا نشد." }, { status: 404 });
      const legacySideStage = `COALESCE(${sideRivetStockStageSqlFor('i')},'')='side'`;
      if(!stockItemId && isSideRivetDisplayCatalog(subject))identity=`(i.catalog_item_id=? OR ${legacySideStage})`;
      if(!stockItemId && subject.code==='ES018'){
        const split=await d1.prepare("SELECT code,name,base_unit as baseUnit,is_active as isActive FROM inventory_catalog WHERE code='WIP-STP-SIDE-RIVET'").first();
        if(isSideRivetDisplayCatalog(split))identity=`i.catalog_item_id=? AND NOT (${legacySideStage})`;
      }
      let relatedMovements='';
      if(!stockItemId&&!isSideRivetDisplayCatalog(subject)&&subject.code!=='ES018'&&(!warehouseId||warehouse?.code==='WH-ASSEMBLY')){
        const outputRows=await readAssemblyOutputDisplayRows(d1);
        const ids=outputRows.filter(row=>row.catalogItemId===catalogItemId&&(!warehouseId||row.warehouseId===warehouseId)).map(row=>row.itemId);
        if(ids.length){
          identity=`(${identity} OR (i.catalog_item_id='' AND i.id IN (SELECT value FROM json_each(?))))`;
          identityArgs.push(JSON.stringify(ids));
          relatedMovements='AND (i.catalog_item_id<>\'\' OR m.warehouse_id=i.warehouse_id)';
        }
      }
      const cardexMovements=selectMovements.replace('SELECT m.id,',`SELECT ${ledgerSignedSql('m.')} AS signedQuantity,
        d.dispatch_time AS dispatchTime, g.actualExitAt, g.gatePermitNo, g.gateActorName, m.id,`);
      const rows = await d1.prepare(`${cardexMovements} JOIN inventory_items i ON i.id = m.item_id
        LEFT JOIN sterile_dispatches d ON ${sterileMovementIdentity}
        LEFT JOIN (${await sterileGateReportSql(d1,user)}) g ON g.movement_id=m.id AND g.dispatch_id=d.id
        WHERE ${identity} AND (? = '' OR m.warehouse_id = ?) ${relatedMovements}
        ORDER BY ${warehouseLedgerSortDateSql} ASC, julianday(m.created_at) ASC, m.rowid ASC`).bind(...identityArgs, warehouseId, warehouseId).all<Record<string, unknown>>();
      let runningBalance = 0; let totalIn = 0; let totalOut = 0;
      const entries = rows.results.map((row) => {
        const {signedQuantity,...movement}=row;
        const quantity=Number(signedQuantity || 0);
        const incomingQty=Math.max(0,quantity),outgoingQty=Math.max(0,-quantity);
        totalIn+=incomingQty;
        totalOut+=outgoingQty;
        runningBalance+=quantity;
        return { ...movement, incomingQty, outgoingQty, runningBalance };
      }).reverse();
      const balance = await d1.prepare(`SELECT COALESCE(SUM(i.current_qty), 0) as balance FROM inventory_items i WHERE ${identity} AND (? = '' OR i.warehouse_id = ?)`).bind(...identityArgs, warehouseId, warehouseId).first<{ balance: number }>();
      const reconciliation=await d1.prepare(`SELECT i.id,i.item_name AS itemName,i.lot_number AS lotNumber,i.unit,i.current_qty AS currentQty,
        COALESCE(SUM(${ledgerSignedSql('m.')}),0) AS ledgerBalance FROM inventory_items i LEFT JOIN inventory_movements m ON m.item_id=i.id ${stockItemId?'AND m.warehouse_id=i.warehouse_id':relatedMovements}
        WHERE ${identity} AND (?='' OR i.warehouse_id=?) GROUP BY i.id`).bind(...identityArgs,warehouseId,warehouseId).all<Record<string,unknown>>();
      const {isActive: subjectActive,...cardexIdentity}=subject;
      void subjectActive;
      return Response.json({ cardex: { ...(stockItemId?{stockItem:cardexIdentity}:{catalogItem:cardexIdentity}), warehouseId, totalIn, totalOut, balance: Number(balance?.balance || 0), ledgerBalance:runningBalance, reconciliationDifference:Math.round((Number(balance?.balance||0)-runningBalance)*1000)/1000,
        reconciliation:reconciliation.results.map(r=>({...r,difference:Math.round((Number(r.currentQty)-Number(r.ledgerBalance))*1000)/1000})).filter(r=>r.difference!==0),entries:reportWireRows(entries,['createdAt']) } });
    }
    const data = await readData(d1, user);
    if(url.searchParams.get('report')==='1')return Response.json({items:reportWireRows(data.items,['createdAt']),warehouses:reportWireRows(data.warehouses,['createdAt'])});
    const ownAccess = await accessFor(d1, user);
    const roleRecord = await hasRolePermission(user, "warehouse", "record");
    const custody = await activeCleanroomCustody(d1);
    const recordWarehouseIds = data.warehouses.filter((warehouse) => roleRecord && Number(warehouse.isActive) && (warehouse.code === 'WH-CLEAN'
      ? custody?.id === warehouse.id && custody?.keeperUserId === user.id
      : isWarehouseManager(user) || warehouse.keeperUserId === user.id || ownAccess.some((access) => access.warehouseId === warehouse.id && Number(access.canView) && Number(access.canRecord)))).map((warehouse) => warehouse.id);
    const canMove = recordWarehouseIds.length > 0;
    const packingMovementWarehouseIds = data.warehouses.filter(w => roleRecord && Number(w.isActive) && existingPackingMovementAllowed(user,w,'in')).map(w=>w.id);
    const assemblyMovementWarehouseIds = data.warehouses.filter(w => roleRecord && w.code==='WH-ASSEMBLY' && historicalWarehouseActionAllowed(user,w,'record')).map(w=>w.id);
    const global = isWarehouseManager(user);
    const settingsIds = global ? undefined : await managedWarehouseIds(d1,user);
    const displayNameIds = global ? undefined : data.warehouses.filter(w=>historicalWarehouseActionAllowed(user,w,'edit')).map(w=>w.id);
    const reorderIds = global ? undefined : data.warehouses.filter(w=>['WH-ASSEMBLY','WH-INJECTION'].includes(String(w.code))&&historicalWarehouseActionAllowed(user,w,'edit')).map(w=>w.id);
    const catalogIds = global ? undefined : await scopedCatalogIds(d1,user);
    const accessManageIds = global ? undefined : data.warehouses
      .filter(w=>packingAccessAdministrationAllowed(user,w)||(settingsIds?.includes(w.id)&&w.keeperUserId===user.id))
      .map(w=>w.id);
    const canManage = (global || warehouseSettingsAllowed(user,'edit')) && await hasRolePermission(user, "warehouse", "edit");
    const canReadAccess = (global || existingWarehouseReadIds(user).length>0 || !!settingsIds?.length || !!accessManageIds?.length) && await hasRolePermission(user,'warehouse:access','view');
    const canCreate = (global || warehouseSettingsAllowed(user,'record')) && roleRecord;
    const stockLocationWarehouseIds=await hasRolePermission(user,'warehouse','edit') && await hasRolePermission(user,'warehouse:stock','edit')
      ? data.warehouses.filter(w=>mayEditStockLocation(user,w as WarehouseLocationScope,ownAccess)).map(w=>w.id) : [];
    const importWarehouseIds = global ? undefined : recordWarehouseIds.filter(id => custody?.keeperUserId === user.id && custody.id === id || warehouseSettingsAllowed(user,'record'));
    return Response.json({ ...data, permissions: { canManage, canCreate, canImport: global ? canCreate || Boolean(roleRecord && custody?.keeperUserId === user.id) : !!importWarehouseIds?.length,
      canMove: canMove || packingMovementWarehouseIds.length>0 || assemblyMovementWarehouseIds.length>0, canReadAccess, accessManageIds, recordWarehouseIds, packingMovementWarehouseIds, assemblyMovementWarehouseIds, settingsIds, displayNameIds, reorderIds, catalogIds, importWarehouseIds, stockLocationWarehouseIds, access: ownAccess } });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    if(error instanceof Error && error.message==='ROLE_PERMISSION_DENIED')return Response.json({error:'دسترسی این بخش انبار برای شما فعال نیست.'},{status:403});
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: runtimeSchemaErrorMessage(error, "دریافت اطلاعات انبار انجام نشد.") }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as Record<string, unknown>;
    const action = text(payload, "action");
    await requireRolePermission(user, "warehouse", ["record-movement", "import-initial", "create-catalog-item", "create-warehouse"].includes(action) ? "record" : "edit");
    const section=action==='record-movement'?text(payload,'movementType')
      :action==='import-initial'?'import'
      :['set-access','remove-access'].includes(action)?'access'
      :['create-warehouse','update-warehouse','archive-warehouse'].includes(action)?'define'
      :['create-catalog-item','update-catalog-item','set-catalog-item-active',inventoryConsolidationAction].includes(action)?'catalog'
      :action==='assign-catalog-item'?'catalog'
      :action==='record-ledger-baseline'?'history':['set-reorder','set-stock-location'].includes(action)?'stock':null;
    if(section)await requireRolePermission(user,'warehouse:'+section,['record-movement','import-initial','create-catalog-item','create-warehouse'].includes(action)?'record':'edit');
    if(action===inventoryConsolidationAction){
      await requireRolePermission(user,'warehouse','approve');
      return await consolidateInventoryCatalog(getRuntimeD1(),user,payload);
    }
    if(action==='assign-catalog-item')return await assignCatalogItem(getRuntimeD1(),user,payload);
    if(action==='set-stock-location')return await updateStockLocation(getRuntimeD1(),user,payload);
    // Validate every numeric input before bootstrap, catalog creation or audit writes.
    if(payload.goodsRequestId&&(action!=='record-movement'||payload.movementType!=='out'||!text(payload,'itemId')))
      return Response.json({error:'درخواست کالا به خروج ردیف مشخص از انبار نیاز دارد.'},{status:400});
    const firstReceipt = payload.firstReceipt === true;
    if (action === "record-movement") {
      amount(payload, "quantity");
      if (payload.firstReceipt !== undefined && typeof payload.firstReceipt !== "boolean") {
        return Response.json({ error: "نوع ثبت اولین موجودی معتبر نیست." }, { status: 400 });
      }
      if (firstReceipt && (section !== "in" || text(payload, "itemId") ||
        ![payload.catalogItemId, payload.lotNumber, payload.notes].every(value => typeof value === "string" && value.trim()))) {
        return Response.json({ error: "برای ثبت اولین موجودی، کالای مرکزی، Lot واقعی و دلیل ثبت الزامی است." }, { status: 400 });
      }
    }
    if (action === "set-reorder") { amount(payload, "minQty"); amount(payload, "reorderQty"); }
    if (action === "import-initial" && Array.isArray(payload.rows)) {
      for (const row of payload.rows) amount((row ?? {}) as Record<string, unknown>, "quantity");
    }
    const importPreview = action === 'import-initial' && payload.mode === 'preview';
    // Both import modes validate on the migrated database. The optional
    // warehouse bootstrap can repair legacy identities before validation.
    const d1 = action === 'import-initial' ? getRuntimeD1() : await ensureSchema();
    const global = isWarehouseManager(user);

    if(action==='record-ledger-baseline'){
      await requireRolePermission(user,'warehouse','approve');
      if(!global&&!warehouseSettingsAllowed(user,'edit'))return Response.json({error:'ثبت سند مبنای کاردکس فقط برای مسئول مجاز انبار فعال است.'},{status:403});
      const itemId=text(payload,'itemId'),reason=text(payload,'reason');
      const expectedQty=inputNumber(payload.expectedQty),expectedLedger=inputNumber(payload.expectedLedger);
      if(!itemId||!reason||!Number.isFinite(expectedQty)||!Number.isFinite(expectedLedger))return Response.json({error:'قلم، مانده‌های بررسی‌شده و علت اصلاح الزامی است.'},{status:400});
      const item=await d1.prepare(`${selectItems} WHERE id=?`).bind(itemId).first<{id:string;warehouseId:string;itemName:string;unit:string;lotNumber:string;currentQty:number}>();
      if(!item)return Response.json({error:'قلم موجودی پیدا نشد.'},{status:404});
      if(!global&&!await warehouseSettingTarget(d1,user,item.warehouseId))return Response.json({error:'مجوز ثبت سند در این انبار فعال نیست.'},{status:403});
      const ledger=await d1.prepare(`SELECT ROUND(COALESCE(SUM(${ledgerSignedSql()}),0),3) AS balance FROM inventory_movements WHERE item_id=?`).bind(itemId).first<{balance:number}>();
      if(Number(item.currentQty)!==expectedQty||Number(ledger?.balance||0)!==expectedLedger)return Response.json({error:'ماندهٔ کالا یا دفتر تغییر کرده است؛ کاردکس را تازه کنید.'},{status:409});
      const delta=Math.round((expectedQty-expectedLedger)*1000)/1000;
      if(!delta)return Response.json({error:'ماندهٔ کاردکس و موجودی برابر است؛ سند اضافی ساخته نشد.'},{status:409});
      const id=`MOV-${crypto.randomUUID()}`,referenceNo=`BASELINE-${crypto.randomUUID().slice(0,10).toUpperCase()}`,date=todayInTehran();
      await d1.batch([
        ...(!global?[warehouseSettingFence(d1,user,item.warehouseId)]:[]),
        d1.prepare(`SELECT CASE WHEN (SELECT current_qty FROM inventory_items WHERE id=?)=?
          AND (SELECT ROUND(COALESCE(SUM(${ledgerSignedSql()}),0),3) FROM inventory_movements WHERE item_id=?)=?
          THEN 1 ELSE json('LEDGER_BASELINE_CONFLICT') END`).bind(itemId,expectedQty,itemId,expectedLedger),
        d1.prepare(`INSERT INTO inventory_movements(id,movement_type,warehouse_id,item_id,item_name,unit,quantity,lot_number,movement_date,reference_no,notes,created_by_user_id,created_by_name)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,delta>0?'ledger_baseline_in':'ledger_baseline_out',item.warehouseId,itemId,item.itemName,item.unit,delta,item.lotNumber,date,referenceNo,`سند مبنای کاردکس با حفظ موجودی فیزیکی؛ علت: ${reason}`,user.id,user.displayName),
        d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
          VALUES (?,'inventory','ledger_baseline','inventory_item',?,?,?,?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,itemId,'ثبت سند مبنای کاردکس؛ بدون تغییر موجودی',JSON.stringify({currentQty:expectedQty,ledgerBalance:expectedLedger}),JSON.stringify({currentQty:expectedQty,delta,referenceNo,reason}),user.id,user.displayName),
      ]);
      return Response.json({...await readData(d1,user),ok:true,referenceNo,delta,currentQty:expectedQty});
    }

    if (["create-catalog-item", "update-catalog-item", "set-catalog-item-active"].includes(action)) {
      if (!global && !warehouseSettingsAllowed(user,action==='create-catalog-item'?'record':'edit')) return Response.json({ error: "مجوز مدیریت شناسنامه کالا فعال نیست." }, { status: 403 });
      const id = text(payload, "id"); const name = text(payload, "name");
      if(!global&&action!=='create-catalog-item'&&!(await scopedCatalogIds(d1,user)).includes(id))return Response.json({error:'این کالا خارج از دامنهٔ مدیریت شماست.'},{status:403});
      const code = text(payload, "code").toUpperCase().replace(/[^A-Z0-9-]/g, "");
      if (action !== "set-catalog-item-active" && (!name || !code)) return Response.json({ error: "کد و نام کالا الزامی است." }, { status: 400 });
      if (action === "create-catalog-item") {
        const catalogId = `CAT-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        await d1.prepare(`INSERT INTO inventory_catalog (id, code, name, category, base_unit, barcode, description, created_by_user_id, created_by_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(catalogId, code, name, text(payload, "category"), text(payload, "baseUnit") || "عدد", text(payload, "barcode"), text(payload, "description"), user.id, user.displayName).run();
        await writeAudit(user, { area: "inventory", action, entityType: "inventory_catalog", entityId: catalogId, summary: `شناسنامه کالا «${name}» ساخته شد`, after: payload });
      } else if (action === "update-catalog-item") {
        const before = await d1.prepare("SELECT * FROM inventory_catalog WHERE id = ?").bind(id).first();
        if (!before) return Response.json({ error: "شناسنامه کالا پیدا نشد." }, { status: 404 });
        if (String(before.base_unit) !== (text(payload, "baseUnit") || "عدد")) {
          const used = await d1.prepare("SELECT 1 FROM inventory_items WHERE catalog_item_id = ? LIMIT 1").bind(id).first();
          if (used) return Response.json({ error: "واحد پایه کالای دارای سابقه انبار قابل تغییر مستقیم نیست؛ تبدیل واحد باید با سند تبدیل و ضریب معتبر انجام شود." }, { status: 409 });
        }
        await d1.batch([
          ...(!global?[scopedCatalogFence(d1,user,id)]:[]),
          d1.prepare(`UPDATE inventory_catalog SET code = ?, name = ?, category = ?, base_unit = ?, barcode = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .bind(code, name, text(payload, "category"), text(payload, "baseUnit") || "عدد", text(payload, "barcode"), text(payload, "description"), id),
          d1.prepare("UPDATE inventory_items SET item_name = ?, item_category = ?, unit = ?, barcode = CASE WHEN ? <> '' THEN ? ELSE barcode END WHERE catalog_item_id = ?")
            .bind(name, text(payload, "category"), text(payload, "baseUnit") || "عدد", text(payload, "barcode"), text(payload, "barcode"), id),
          d1.prepare("INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES(?,'inventory',?,'inventory_catalog',?,?,?,?,?,?)")
            .bind(`AUD-${crypto.randomUUID()}`,action,id,`شناسنامه کالا «${name}» ویرایش شد`,JSON.stringify(before),JSON.stringify(payload),user.id,user.displayName),
        ]);
      } else {
        const before = await d1.prepare("SELECT id, name, is_active as isActive FROM inventory_catalog WHERE id = ?").bind(id).first<{ id: string; name: string; isActive: number }>();
        if (!before) return Response.json({ error: "شناسنامه کالا پیدا نشد." }, { status: 404 });
        const active = payload.isActive === true;
        await d1.batch([...(!global?[scopedCatalogFence(d1,user,id)]:[]),
          d1.prepare("UPDATE inventory_catalog SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(active ? 1 : 0, id)]);
        await writeAudit(user, { area: "inventory", action, entityType: "inventory_catalog", entityId: id, summary: `${active ? "فعال‌سازی" : "غیرفعال‌سازی"} کالای «${before.name}»`, before, after: { isActive: active } });
      }
      return Response.json(await readData(d1, user));
    }

    if (action === "archive-warehouse") {
      const id = text(payload, "id"); const before = await d1.prepare("SELECT id, name, is_active as isActive FROM warehouses WHERE id = ?").bind(id).first<{ id: string; name: string; isActive: number }>();
      if(!global&&(await warehouseSettingTarget(d1,user,id))?.keeperUserId!==user.id)return Response.json({error:'بایگانی فقط در انبار تحت مسئولیت شما مجاز است.'},{status:403});
      if (!before) return Response.json({ error: "انبار پیدا نشد." }, { status: 404 });
      const itemCount = await d1.prepare("SELECT COUNT(*) as total FROM inventory_items WHERE warehouse_id = ? AND current_qty <> 0").bind(id).first<{ total: number }>();
      if (Number(itemCount?.total || 0)) return Response.json({ error: "این انبار موجودی دارد؛ ابتدا موجودی را انتقال یا صفر کنید، سپس بایگانی کنید." }, { status: 400 });
      await d1.batch([...(!global?[warehouseSettingFence(d1,user,id,{keeperOnly:true,requireEmpty:true})]:[]),
        d1.prepare("UPDATE warehouses SET is_active = 0 WHERE id = ?").bind(id)]);
      await writeAudit(user, { area: "inventory", action, entityType: "warehouse", entityId: id, summary: `انبار «${before.name}» بایگانی شد`, before, after: { isActive: false } });
      return Response.json(await readData(d1, user));
    }

    if (action === "create-warehouse" || action === "update-warehouse") {
      if (!global && !warehouseSettingsAllowed(user,action==='create-warehouse'?'record':'edit')) return Response.json({ error: "مجوز تعریف و ویرایش انبار فعال نیست." }, { status: 403 });
      const code = text(payload, "code").toUpperCase().replace(/[^A-Z0-9-]/g, "");
      const name = text(payload, "name");
      if (!code || !name) return Response.json({ error: "کد و نام انبار الزامی است." }, { status: 400 });
      const keeper = await person(d1, text(payload, "keeperUserId"));
      const target = !global&&action==='update-warehouse' ? await warehouseSettingTarget(d1,user,text(payload,'id')) : null;
      if(!global&&action==='update-warehouse'&&!target){
        const id=text(payload,'id');
        const prior=await d1.prepare("SELECT id,code,name,warehouse_type AS warehouseType,keeper_user_id AS keeperUserId,is_active AS isActive FROM warehouses WHERE id=?").bind(id).first<{id:string;code:string;name:string;warehouseType:string;keeperUserId:string;isActive:number}>();
        if(prior&&historicalWarehouseActionAllowed(user,prior,'edit')){
          if(prior.code!==code || ('keeperUserId' in payload&&prior.keeperUserId!==text(payload,'keeperUserId')) ||
            ('warehouseType' in payload&&prior.warehouseType!==text(payload,'warehouseType')) ||
            ('isActive' in payload&&Boolean(prior.isActive)!==(payload.isActive!==false)))
            return Response.json({error:'فقط نام نمایشی این انبار قابل تغییر است.'},{status:403});
          await d1.batch([
            historicalWarehouseActionFence(d1,user,id,'edit','WAREHOUSE_SETTINGS_CONFLICT'),
            d1.prepare("SELECT CASE WHEN EXISTS (SELECT 1 FROM warehouses WHERE id=? AND name=?) THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END").bind(id,prior.name),
            d1.prepare("UPDATE warehouses SET name=? WHERE id=?").bind(name,id),
            d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
              VALUES(?,'inventory','update-warehouse','warehouse',?,?,?,?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,id,'ویرایش نام نمایشی انبار',JSON.stringify({name:prior.name}),JSON.stringify({name}),user.id,user.displayName),
          ]);
          return Response.json(await readData(d1,user));
        }
      }
      if(!global&&action==='update-warehouse'&&(!target||(target.keeperUserId!==user.id&&
        (target.code!==code||target.keeperUserId!==keeper.id||target.warehouseType!==(text(payload,'warehouseType')||'general')||Boolean(target.isActive)!==(payload.isActive!==false)))))
        return Response.json({error:'تغییر هویت یا مسئول انبار امانی مجاز نیست.'},{status:403});
      const prior = action === 'update-warehouse' ? await d1.prepare("SELECT code FROM warehouses WHERE id=?").bind(text(payload,'id')).first<{code:string}>() : null;
      if ((code === 'WH-CLEAN' || prior?.code === 'WH-CLEAN') && (code !== 'WH-CLEAN' || keeper.id !== 'usr-vahedi')) return Response.json({error:"هویت انبار کلین‌روم و مسئولیت واحدی طبق تصمیم مدیر محفوظ است."},{status:409});
      if ((code === 'WH-INJECTION' || prior?.code === 'WH-INJECTION') && (code !== 'WH-INJECTION' || keeper.id !== 'usr-vahedi')) return Response.json({error:"هویت انبار تزریق و مسئولیت واحدی طبق تصمیم مدیر محفوظ است."},{status:409});
      if (action === "update-warehouse") {
        const id = text(payload, "id");
        if (!id) return Response.json({ error: "شناسه انبار الزامی است." }, { status: 400 });
        await d1.batch([...(!global?[warehouseSettingFence(d1,user,id)]:[]),
          d1.prepare(`UPDATE warehouses SET code = ?, name = ?, warehouse_type = ?, keeper_user_id = ?, keeper_name = ?, is_active = ? WHERE id = ?`).bind(
          code, name, text(payload, "warehouseType") || "general", keeper.id, keeper.name, payload.isActive === false ? 0 : 1, id,
        )]);
      } else {
        const id = `WHS-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        await d1.prepare(`INSERT INTO warehouses (id, code, name, warehouse_type, keeper_user_id, keeper_name, is_active, created_by_user_id)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?)`).bind(id, code, name, text(payload, "warehouseType") || "general", keeper.id, keeper.name, user.id).run();
      }
      await writeAudit(user, { area: "inventory", action, entityType: "warehouse", entityId: text(payload, "id") || code, summary: `${action === "update-warehouse" ? "ویرایش" : "تعریف"} انبار «${name}»`, after: payload });
      return Response.json(await readData(d1, user));
    }

    if (action === "set-access") {
      const warehouseId = text(payload, "warehouseId"); const userId = text(payload, "userId");
      if (!warehouseId || !userId) return Response.json({ error: "انبار و کاربر را انتخاب کنید." }, { status: 400 });
      const warehouse = await d1.prepare("SELECT id,code,keeper_user_id AS keeperUserId,is_active AS isActive FROM warehouses WHERE id = ? AND is_active = 1").bind(warehouseId).first<{id:string;code:string;keeperUserId:string;isActive:number}>();
      const {allowed,packingAdmin}=scopedWarehousePeerAccess(user,warehouse,userId);
      if (!global && !allowed) return Response.json({ error: "مجوز تغییر دسترسی این کاربر در انبار فعال نیست." }, { status: 403 });
      const selectedUser = await person(d1, userId);
      if (!warehouse || !selectedUser.id) return Response.json({ error: "انبار فعال یا کاربر انتخاب‌شده پیدا نشد." }, { status: 404 });
      const canView = payload.canView === false ? 0 : 1;
      const existing = await d1.prepare("SELECT id FROM warehouse_user_access WHERE warehouse_id = ? AND user_id = ? LIMIT 1").bind(warehouseId, userId).first<{ id: string }>();
      const grant=existing
        ? d1.prepare("UPDATE warehouse_user_access SET can_view = ?, can_record = ?, can_edit = ?, can_approve = ?, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(canView, payload.canRecord ? 1 : 0, payload.canEdit ? 1 : 0, payload.canApprove ? 1 : 0, user.id, existing.id)
        : d1.prepare("INSERT INTO warehouse_user_access (id, warehouse_id, user_id, can_view, can_record, can_edit, can_approve, updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(`ACCESS-${crypto.randomUUID().slice(0, 10)}`, warehouseId, userId, canView, payload.canRecord ? 1 : 0, payload.canEdit ? 1 : 0, payload.canApprove ? 1 : 0, user.id);
      await d1.batch([...(!global?[warehouseAccessAdministrationFence(d1,user,warehouseId,userId,packingAdmin)]:[]),grant]);
      await writeAudit(user, { area: "access", action, entityType: "warehouse_access", entityId: `${warehouseId}:${userId}`, summary: "سطح دسترسی اختصاصی انبار تغییر کرد", after: payload });
      return Response.json(await readData(d1, user));
    }

    if (action === "remove-access") {
      const warehouseId = text(payload, "warehouseId"); const userId = text(payload, "userId");
      if (!warehouseId || !userId) return Response.json({ error: "انبار و کاربر را انتخاب کنید." }, { status: 400 });
      const warehouse = await d1.prepare("SELECT id,code,keeper_user_id AS keeperUserId,is_active AS isActive FROM warehouses WHERE id = ?").bind(warehouseId).first<{id:string;code:string;keeperUserId:string;isActive:number}>();
      const {allowed,packingAdmin}=scopedWarehousePeerAccess(user,warehouse,userId);
      if (!global && !allowed) return Response.json({ error: "مجوز تغییر دسترسی این کاربر در انبار فعال نیست." }, { status: 403 });
      if (!warehouse) return Response.json({ error: "انبار پیدا نشد." }, { status: 404 });
      if (warehouse.keeperUserId === userId) return Response.json({ error: "برای تغییر مسئول اصلی، ابتدا انبار را ویرایش کنید؛ دسترسی مسئول اصلی از این بخش حذف نمی‌شود." }, { status: 400 });
      const before = await d1.prepare("SELECT * FROM warehouse_user_access WHERE warehouse_id = ? AND user_id = ? LIMIT 1").bind(warehouseId, userId).first<Record<string, unknown>>();
      if (!before) return Response.json({ error: "دسترسی اختصاصی این کاربر پیدا نشد." }, { status: 404 });
      await d1.batch([...(!global?[warehouseAccessAdministrationFence(d1,user,warehouseId,userId,packingAdmin)]:[]),
        d1.prepare("DELETE FROM warehouse_user_access WHERE warehouse_id = ? AND user_id = ?").bind(warehouseId, userId)]);
      await writeAudit(user, { area: "access", action, entityType: "warehouse_access", entityId: `${warehouseId}:${userId}`, summary: "دسترسی اختصاصی کاربر از انبار لغو شد", before });
      return Response.json(await readData(d1, user));
    }

    if (action === "set-reorder") {
      const itemId = text(payload, "itemId"); const catalogItemId = text(payload, "catalogItemId"); const warehouseId = text(payload, "warehouseId"); const minQty = amount(payload, "minQty"); const reorderQty = amount(payload, "reorderQty");
      if (!itemId || minQty < 0 || reorderQty < 0) return Response.json({ error: "قلم و مقادیر معتبر را وارد کنید." }, { status: 400 });
      const actual = !global ? await d1.prepare("SELECT w.id,w.code,w.is_active AS isActive,i.catalog_item_id AS catalogItemId FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=?").bind(itemId).first<{id:string;code:string;isActive:number;catalogItemId:string}>() : null;
      const legacy=Boolean(actual&&['WH-ASSEMBLY','WH-INJECTION'].includes(actual.code)&&historicalWarehouseActionAllowed(user,actual,'edit'));
      if(!global&&(!actual||(!legacy&&!await warehouseSettingTarget(d1,user,actual.id))||(warehouseId&&warehouseId!==actual.id)||(catalogItemId&&catalogItemId!==actual.catalogItemId)))
        return Response.json({error:'این قلم خارج از دامنهٔ مدیریت شماست.'},{status:403});
      const update = catalogItemId && warehouseId
        ? d1.prepare("UPDATE inventory_items SET min_qty = ?, reorder_qty = ? WHERE warehouse_id = ? AND catalog_item_id = ?").bind(minQty, reorderQty, warehouseId, catalogItemId)
        : d1.prepare("UPDATE inventory_items SET min_qty = ?, reorder_qty = ? WHERE id = ?").bind(minQty, reorderQty, itemId);
      await d1.batch([...(!global&&actual?[legacy?historicalWarehouseActionFence(d1,user,actual.id,'edit','WAREHOUSE_SETTINGS_CONFLICT'):warehouseSettingFence(d1,user,actual.id)]:[]),update]);
      await writeAudit(user, { area: "inventory", action, entityType: "inventory_item", entityId: itemId, summary: "حداقل موجودی و مقدار سفارش تغییر کرد", after: { minQty, reorderQty } });
      return Response.json(await readData(d1, user));
    }

    if (action === "record-movement") {
      const warehouseId = text(payload, "warehouseId");
      const movementType = text(payload, "movementType");
      const qty = amount(payload, "quantity");
      let itemName = text(payload, "itemName");
      let unit = text(payload, "unit") || "عدد";
      const requestedItemId = text(payload, "itemId");
      const requestedCatalogItemId = text(payload, "catalogItemId");
      const date = text(payload, "movementDate");
      if (!warehouseId || !["in", "out", "return"].includes(movementType) || !qty || qty <= 0 || (!itemName && !requestedItemId && !requestedCatalogItemId) || !date) {
        return Response.json({ error: "نوع گردش، انبار، کالا، مقدار و تاریخ الزامی است." }, { status: 400 });
      }
      // amount() validates the input and keeps the existing three-decimal ledger
      // format. Rounding down must never authorize a request above actual stock;
      // rounding up must still be covered by the physical deduction as well.
      const requiredOutboundQty = movementType === "out" ? requiredOutboundStock(canonicalNumericText(payload.quantity)??payload.quantity, qty) : 0;
      const warehouse = await d1.prepare("SELECT id, code, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND is_active = 1").bind(warehouseId).first<{ id: string; code: string; keeperUserId: string; keeperName: string }>();
      if (!warehouse) return Response.json({ error: "انبار فعال پیدا نشد." }, { status: 404 });
      const warehouseType=await d1.prepare("SELECT warehouse_type AS type FROM warehouses WHERE id=?").bind(warehouseId).first<{type:string}>();
      if(warehouse.code==='WH-INJECTION'&&!await canManageInjectionOutputCustody(d1,user,warehouseId))return Response.json({error:'ثبت گردش انبار تزریق فقط برای واحدی فعال است.'},{status:403});
      if(warehouseType?.type==='finished' && movementType!=='out')return Response.json({error:"ورود محصول نهایی از مسیر دریافت بچ تأییدشدهٔ QC انجام می‌شود؛ ورود عمومی مجاز نیست."},{status:400});
      const ownAccess = await accessFor(d1, user);
      const access = ownAccess.find((item) => item.warehouseId === warehouseId);
      const packingMovement = existingPackingMovementAllowed(user,warehouse,movementType);
      const assemblyMovement=warehouse.code==='WH-ASSEMBLY'&&historicalWarehouseActionAllowed(user,{...warehouse,isActive:1},'record');
      if (warehouse.code === "WH-CLEAN" ? !await canManageCleanroomCustody(d1,user,warehouseId) : !global && !packingMovement && !assemblyMovement && warehouse.keeperUserId !== user.id && !(Number(access?.canView) && Number(access?.canRecord))) return Response.json({ error: "برای ثبت گردش در این انبار دسترسی ندارید." }, { status: 403 });
      if(payload.goodsRequestId&&!isGoodsKeeper(user))return Response.json({error:'تحویل درخواست کالا فقط برای مسئول انبار فعال است.'},{status:403});
      const goodsOperation=payload.goodsRequestId?await beginOperation(d1,request,user.id,'goods:deliver',payload):null;
      const recordMovement=async()=>{
      let lot = text(payload, "lotNumber");
      const requestedCatalog = requestedCatalogItemId ? await d1.prepare("SELECT id, name, category, base_unit as baseUnit FROM inventory_catalog WHERE id = ? AND is_active = 1").bind(requestedCatalogItemId).first<{ id: string; name: string; category: string; baseUnit: string }>() : null;
      if (requestedCatalog) { itemName = requestedCatalog.name; unit = requestedCatalog.baseUnit; }
      let firstReceiptGuard: D1PreparedStatement | null = null;
      if (firstReceipt) {
        if (warehouse.code !== "WH-RAW") return Response.json({ error: "ثبت اولین موجودی از این مسیر فقط برای انبار مواد اولیه است." }, { status: 400 });
        if (!requestedCatalog) return firstReceiptConflict();
        const target = `SELECT 1 FROM warehouse_catalog_assignments a
          JOIN warehouses w ON w.id=a.warehouse_id
          JOIN inventory_catalog c ON c.id=a.catalog_item_id
          WHERE w.id=? AND w.code='WH-RAW' AND w.is_active=1
            AND c.id=? AND c.is_active=1 AND trim(c.code)<>'' AND c.name=? AND c.base_unit=?
            AND (?=1 OR w.keeper_user_id=? OR EXISTS (
              SELECT 1 FROM warehouse_user_access access WHERE access.warehouse_id=w.id AND access.user_id=?
                AND access.can_view=1 AND access.can_record=1
            ))
            AND NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.warehouse_id=w.id AND i.catalog_item_id=c.id)`;
        const targetValues = [warehouseId, requestedCatalogItemId, itemName, unit, Number(global), user.id, user.id];
        if (!await d1.prepare(target).bind(...targetValues).first()) return firstReceiptConflict();
        // The same target must still be unstocked when the stock and ledger batch commits.
        firstReceiptGuard = d1.prepare(`SELECT CASE WHEN EXISTS (${target})
          THEN 1 ELSE ${warehouseGuardSql('first-receipt')} END`).bind(...targetValues);
      }
      type MovementItem = { id: string; catalogItemId: string; itemName: string; lotNumber: string; currentQty: number; unit: string };
      const conflictSql = movementType === 'out' ? warehouseGuardSql('stock-balance') : undefined;
      const originTable = await hasInjectionReturnStockOrigins(d1);
      const fallbackWhere = `warehouse_id = ? AND ${requestedCatalogItemId ? "catalog_item_id" : "item_name"} = ? AND lot_number = ? AND supplier = ? AND ${ordinaryInventoryOriginSql(originTable)}`;
      const fallbackValues = [warehouseId, requestedCatalogItemId || itemName, lot, text(payload, "supplier")];
      let fallbackIdentityGuard: D1PreparedStatement | null = null;
      let newItem: D1PreparedStatement | null = null;
      let item: MovementItem | null;
      if (requestedItemId) {
        item = await d1.prepare(`${selectItems} WHERE id = ? AND warehouse_id = ? LIMIT 1`).bind(requestedItemId, warehouseId).first<MovementItem>();
      } else if (movementType === "out") {
        const matches = await d1.prepare(`${selectItems} WHERE ${fallbackWhere} LIMIT 2`).bind(...fallbackValues).all<MovementItem>();
        if (matches.results.length > 1) return Response.json({ error: "چند ردیف موجودی با این مشخصات وجود دارد؛ ردیف دقیق کالا را برای خروج انتخاب کنید." }, { status: 409 });
        item = matches.results[0] || null;
        if (item) {
          // Recheck the same bounded identity inside the stock transaction: a
          // concurrent duplicate or replacement must never select another row.
          fallbackIdentityGuard = d1.prepare(`SELECT CASE WHEN (
            SELECT COUNT(*) = 1 AND COUNT(CASE WHEN id = ? THEN 1 END) = 1
            FROM (SELECT id FROM inventory_items WHERE ${fallbackWhere} LIMIT 2)
          ) THEN 1 ELSE ${warehouseGuardSql('stock-identity')} END`).bind(item.id, ...fallbackValues);
        }
      } else {
        item = await d1.prepare(`${selectItems} WHERE ${fallbackWhere} LIMIT 1`).bind(...fallbackValues).first<MovementItem>();
      }
      if (movementType === "out" && item && lot && lot !== item.lotNumber) return Response.json({error:"Lot واردشده با موجودی انتخاب‌شده تطابق ندارد؛ ردیف موجودی همان Lot را انتخاب کنید."},{status:409});
      if (requestedItemId && item) { itemName = item.itemName; lot = item.lotNumber; unit = item.unit; }
      const unknownOrigin = item ? await isUnknownInjectionReturnStock(d1, originTable, item.id) : false;
      if (unknownOrigin && movementType !== 'out') return Response.json({error:'ورود و برگشت عادی به ردیف برگشت تزریق با منشأ نامعلوم مجاز نیست.'},{status:409});
      const movementSupplier = unknownOrigin ? '' : text(payload, "supplier");
      const injectionStockGuard=item?await injectionOutputGenericStockGuard(d1,item.id):null;
      if (movementType === "out") {
        if (!item) return Response.json({ error: "کالا / Lot انتخاب‌شده در این انبار موجود نیست؛ از موجودی همین انبار انتخاب کنید." }, { status: 400 });
        if (Number(item.currentQty) < requiredOutboundQty) return withWarehouseDiagnostic(Response.json({ error: `موجودی همین کالا / Lot برای خروج کافی نیست؛ ماندهٔ Lot «${item.lotNumber || "ثبت نشده"}» در این انبار: ${item.currentQty} ${item.unit}.`,code:'INSUFFICIENT_STOCK',availableQty:item.currentQty,itemId:item.id,warehouseId,lotNumber:item.lotNumber,unit:item.unit }, { status: 422 }), 'warehouse:out', 'quantity-limit');
        const totals = await d1.prepare(`SELECT
          (SELECT COALESCE(SUM(current_qty), 0) FROM inventory_items WHERE warehouse_id = ? AND item_name = ?) as onHand,
          (SELECT COALESCE(SUM(MAX(quantity - fulfilled_qty, 0)), 0) FROM stock_reservations WHERE warehouse_id = ? AND item_name = ? AND status = 'active') as reserved`)
          .bind(warehouseId, itemName, warehouseId, itemName).first<{ onHand: number; reserved: number }>();
        if (Number(totals?.onHand || 0) - Number(totals?.reserved || 0) < requiredOutboundQty) return withWarehouseDiagnostic(Response.json({ error: "بخشی از موجودی برای درخواست مونتاژ رزرو شده و قابل خروج آزاد نیست.", code: 'STOCK_TRANSACTION_CONFLICT' }, { status: 409 }), 'warehouse:out', 'free-stock');
      }
      if (!item) {
        if (movementType === "out") return Response.json({ error: "کالای انتخاب‌شده در این انبار وجود ندارد." }, { status: 400 });
        const catalog = requestedCatalog || await d1.prepare("SELECT id, name, category, base_unit as baseUnit FROM inventory_catalog WHERE name = ? AND is_active = 1 LIMIT 1").bind(itemName).first<{ id: string; name: string; category: string; baseUnit: string }>();
        if (!catalog) return Response.json({ error: "ابتدا کالا را با کد یکتا در شناسنامه مرکزی کالا تعریف کنید." }, { status: 400 });
        const id = `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        newItem = d1.prepare(`INSERT INTO inventory_items (id, warehouse_id, catalog_item_id, item_name, item_category, unit, supplier, lot_number, current_qty, min_qty, last_movement_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`).bind(id, warehouseId, catalog.id, itemName, catalog.category || text(payload, "itemCategory"), unit, text(payload, "supplier"), lot, date);
        item = { id, catalogItemId: catalog.id, itemName, lotNumber: lot, currentQty: 0, unit };
      }
      const movementId = `MOV-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      const goods=payload.goodsRequestId?await goodsDelivery(d1,user,payload,item,movementId,qty):null;
      const movementReference = goods?.row.id || text(payload, "referenceNo");
      // The ordinary inbound form labels its reference field «شماره فاکتور/قبض».
      // Keep that same text in the dedicated invoice column so the item cardex can
      // show it as its own value instead of only beside the date.
      const movementInvoiceNo = movementType === "in" && !goods ? inboundInvoiceText(movementReference) : "";
      const requester = goods?{id:goods.row.requesterId,name:goods.row.requesterName}:await person(d1, text(payload, "requesterUserId"));
      const deliverer = goods?{id:user.id,name:user.displayName}:await person(d1, text(payload, "delivererUserId"));
      const requesterName = goods?requester.name:text(payload, "requesterName") || requester.name;
      const delivererName = goods?deliverer.name:text(payload, "delivererName") || deliverer.name;
      const delta = movementType === "out" ? -qty : qty;
      const balance=exactTransferBalance(d1,item.id,warehouseId,item.currentQty,delta,true,conflictSql);
      const outboundLot=movementType==='out'?await prepareOutboundLotGuard(d1,item.id):null;
      const movements=[
        ...(firstReceiptGuard ? [firstReceiptGuard] : []),
        ...(packingMovement?[existingPackingMovementFence(d1,user,warehouseId)]:[]),
        ...(assemblyMovement?[historicalWarehouseActionFence(d1,user,warehouseId,'record','WAREHOUSE_SETTINGS_CONFLICT')]:[]),
        ...(newItem?[newItem]:[]),
        ...(injectionStockGuard?[injectionStockGuard]:[]),
        ...injectionReturnStockOriginGuards(d1, originTable, item.id, unknownOrigin),
        ...(fallbackIdentityGuard ? [fallbackIdentityGuard] : []),
        // An explicit row ID cannot authorize a different Lot/catalog/unit if
        // its identity changes between preflight and the atomic deduction.
        ...(movementType === 'out' ? [d1.prepare(`SELECT CASE WHEN EXISTS (
          SELECT 1 FROM inventory_items WHERE id = ? AND warehouse_id = ?
            AND catalog_item_id = ? AND item_name = ? AND lot_number = ? AND unit = ?
        ) THEN 1 ELSE ${warehouseGuardSql('stock-identity')} END`)
          .bind(item.id, warehouseId, item.catalogItemId, item.itemName, item.lotNumber, item.unit)] : []),
        ...(movementType === 'out' ? [await qcStockMovementGuard(d1,itemName,lot)] : []),
        ...(outboundLot?[outboundLot.guard]:[]),
        stockResultGuard(d1, item.id, warehouseId, delta, conflictSql),
        balance.guard,
        stockTransactionGuard(d1, item.id, warehouseId, requiredOutboundQty, conflictSql),
        ...(movementType === "out" ? [d1.prepare(`SELECT CASE WHEN
          (SELECT COALESCE(SUM(current_qty), 0) FROM inventory_items WHERE warehouse_id = ? AND item_name = ?) -
          (SELECT COALESCE(SUM(MAX(quantity - fulfilled_qty, 0)), 0) FROM stock_reservations WHERE warehouse_id = ? AND item_name = ? AND status = 'active') >= ?
          THEN 1 ELSE ${warehouseGuardSql('free-stock')} END`).bind(warehouseId, itemName, warehouseId, itemName, requiredOutboundQty)] : []),
        d1.prepare("UPDATE inventory_items SET current_qty = ?, unit = ?, supplier = CASE WHEN ? <> '' THEN ? ELSE supplier END, last_movement_at = ? WHERE id = ?")
          .bind(balance.nextQuantity, unit, movementSupplier, movementSupplier, date, item.id),
        d1.prepare(`INSERT INTO inventory_movements (id, movement_type, warehouse_id, item_id, item_name, unit, quantity, supplier, lot_number, movement_date,
          requester_user_id, requester_name, deliverer_user_id, deliverer_name, keeper_user_id, keeper_name, reference_no, notes, created_by_user_id, created_by_name${movementInvoiceNo?',invoice_no':''})
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${movementInvoiceNo?',?':''})`).bind(
          movementId, movementType, warehouseId, item.id, itemName, unit, qty, movementSupplier, lot, date,
          requester.id, requesterName, deliverer.id, delivererName, warehouse.keeperUserId || user.id, warehouse.keeperName || user.displayName,
          movementReference, text(payload, "notes"), user.id, user.displayName, ...(movementInvoiceNo?[movementInvoiceNo]:[]),
        ),
        ...(goods?.statements || []),
      ];
      if(goods&&goodsOperation){
        movements.push(d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,after_data,created_by_user_id,created_by_name)
          VALUES(?,'inventory','record_movement','inventory_movement',?,?,?,?,?)`)
          .bind('AUD-'+crypto.randomUUID(),movementId,'تحویل درخواست کالا',JSON.stringify({goodsRequestId:goods.row.id,warehouseId,itemName,lot,qty,date}),user.id,user.displayName));
        await goodsOperation.commit(movements,{id:movementId});
        return Response.json({id:goods.row.id,movementId},{status:201});
      }
      await d1.batch(movements);
      await writeAudit(user, { area: "inventory", action: "record_movement", entityType: "inventory_movement", entityId: movementId, summary: `${movementType === "out" ? "خروج" : movementType === "return" ? "برگشت" : "ورود"} ${qty} ${unit} از کالای «${itemName}»`, after: { warehouseId, itemName, lot, qty, movementType, date } });
      return Response.json(await readData(d1, user), { status: 201 });
      };
      return goodsOperation?await goodsOperation.run(recordMovement,async({id})=>Response.json({id:payload.goodsRequestId,movementId:id},{status:201})):await recordMovement();
    }

    if (action === "import-initial") {
      const warehouseId = text(payload, "warehouseId");
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      const movementDate = text(payload, "movementDate");
      if (!warehouseId || !movementDate || !rows.length) return Response.json({ error: "انبار، تاریخ و حداقل یک ردیف معتبر الزامی است." }, { status: 400 });
      if (rows.length > 1000) return Response.json({ error: "در هر ورود اولیه حداکثر ۱۰۰۰ ردیف قابل ثبت است." }, { status: 400 });
      const warehouse = await d1.prepare("SELECT id, code, keeper_user_id as keeperUserId, keeper_name as keeperName FROM warehouses WHERE id = ? AND is_active = 1").bind(warehouseId).first<{ id: string; code: string; keeperUserId: string; keeperName: string }>();
      if (!warehouse) return Response.json({ error: "انبار فعال پیدا نشد." }, { status: 404 });
      if (warehouse.code === 'WH-CLEAN' ? !await canManageCleanroomCustody(d1,user,warehouseId) :
          !global&&(warehouse.code==='WH-INJECTION'||!await warehouseSettingTarget(d1,user,warehouseId,'record'))) return Response.json({error:"مجوز ورود اولیه در این انبار فعال نیست."},{status:403});
      const guard = d1.prepare(initialStockExistsSql).bind(warehouseId, warehouseId, warehouseId);
      if (await guard.first()) return Response.json({error:"برای این انبار قبلاً موجودی یا گردش ثبت شده است. ورود بعدی را از فرم ورود کالا ثبت کنید."},{status:409});
      const referenceNo = `EXCEL-INITIAL-${crypto.randomUUID()}`;
      const catalog: unknown[][] = [], items: unknown[][] = [], movements: unknown[][] = [];
      const inputs = rows.flatMap(candidate => {
        if (!candidate || typeof candidate !== 'object') return [];
        const row = candidate as Record<string,unknown>;
        return [{itemName:text(row,'itemName'),itemCode:text(row,'itemCode'),barcode:text(row,'barcode')}];
      });
      const keys = inputs.flatMap(row=>[row.itemCode,row.barcode]).filter(Boolean);
      const identityKeys = JSON.stringify({
        names:[...new Set(inputs.map(row=>row.itemName).filter(Boolean))],
        codes:[...new Set(keys.map(normalizedInitialCode).filter(Boolean))],
        labels:[...new Set(keys.map(initialImportBarcodeKey))],
      });
      const identitySnapshot = await d1.prepare(`SELECT (${initialImportIdentitySnapshotSql}) AS snapshot`).bind(identityKeys).first<{snapshot:string}>();
      if (!identitySnapshot) throw Error('INITIAL_IMPORT_IDENTITY_SNAPSHOT_UNAVAILABLE');
      const snapshot: {catalog:{id:string,name:string,code:string}[],barcodes:{barcode:string,identity:string}[]} = JSON.parse(identitySnapshot.snapshot);
      const catalogByName = new Map(snapshot.catalog.map(row => [row.name,row.id]));
      const catalogByCode = new Map<string,string>();
      const ambiguousCodes = new Set<string>();
      for (const row of snapshot.catalog) {
        const code = initialImportBarcodeKey(row.code);
        if (!code) continue;
        if (catalogByCode.has(code)) ambiguousCodes.add(code);
        else catalogByCode.set(code,row.id);
      }
      const catalogNames = new Map(snapshot.catalog.map(row => [row.id,row.name]));
      const catalogIdentityKeys = new Map<string,string>();
      // Include assignments from the entire workbook so an earlier row cannot
      // silently choose a barcode made ambiguous by a later row.
      const assignedBarcodes = inputs.flatMap(({itemCode,barcode,itemName}) => {
        const code = normalizedInitialCode(itemCode || barcode);
        if (!code || !barcode || !itemName) return [];
        const identity = catalogByCode.get(code) || catalogByName.get(itemName) || initialImportNewIdentity(code,itemName);
        return [{barcode,identity}];
      });
      const barcodeIdentities = initialImportBarcodeIdentities([...snapshot.barcodes,...assignedBarcodes]);
      const importIdentities:string[] = [];
      let accepted = 0;
      for (const rawRow of rows) {
        if (!rawRow || typeof rawRow !== "object") return Response.json({error:"ردیف موجودی اولیه معتبر نیست."},{status:400});
        const row = rawRow as Record<string, unknown>;
        const itemName = text(row, "itemName");
        const quantity = amount(row, "quantity");
        if (!itemName || quantity < 0) return Response.json({error:"هر ردیف باید نام کالا و مقدار صفر یا مثبت داشته باشد."},{status:400});
        const identity = initialImportIdentity({
          explicitCode:text(row,'itemCode'), barcode:text(row,'barcode'), itemName,
          catalogByCode, catalogByName, catalogNames, ambiguousCodes, barcodeIdentities, catalogIdentityKeys,
        });
        if (!identity.ok) return Response.json({ error: identity.error }, { status: 400 });
        const {itemCode} = identity;
        const itemId = `ITEM-${crypto.randomUUID().slice(0, 10).toUpperCase()}`;
        const unit = text(row, "unit") || "عدد";
        const supplier = text(row, "supplier");
        const lot = text(row, "lotNumber");
        let catalogItemId = identity.catalogItemId;
        if (!catalogItemId) {
          catalogItemId = `CAT-${crypto.randomUUID().slice(0, 10).toUpperCase()}`; catalogByName.set(itemName, catalogItemId); catalogByCode.set(itemCode, catalogItemId);
          catalogNames.set(catalogItemId,itemName);
          catalogIdentityKeys.set(catalogItemId,initialImportNewIdentity(itemCode,itemName));
          catalog.push([catalogItemId, itemCode, itemName, text(row, "itemCategory"), unit, text(row, "barcode"), user.id, user.displayName]);
        }
        importIdentities.push(catalogIdentityKeys.get(catalogItemId) || catalogItemId);
        items.push([itemId,warehouseId,catalogItemId,itemName,text(row,"barcode"),text(row,"itemCategory"),unit,supplier,lot,quantity,0,movementDate]);
        if (quantity > 0) movements.push([`MOV-${crypto.randomUUID()}`, "initial_import", warehouseId,itemId,itemName,unit,quantity,supplier,lot,movementDate,
          user.id,user.displayName,user.id,user.displayName,warehouse.keeperUserId||user.id,warehouse.keeperName||user.displayName,referenceNo,"ورود اولیه از Excel",user.id,user.displayName]);
        accepted++;
      }
      const reviewHash = await payloadHash({actorId:user.id,warehouseId,movementDate,rows,importIdentities});
      if (importPreview) return Response.json({accepted,reviewHash},{headers:{'Cache-Control':'private, no-store'}});
      if (payload.mode === 'apply' && text(payload,'reviewHash') !== reviewHash)
        return Response.json({error:'هویت یک یا چند ردیف یا محتوای فایل پس از بررسی تغییر کرده است. فایل را دوباره بررسی کنید.'},{status:409});
      const scopeFence = !global && warehouse.code !== 'WH-CLEAN' ? [warehouseSettingFence(d1,user,warehouseId,{action:'record'})] : [];
      const identityFence = d1.prepare(
        `SELECT CASE WHEN (${initialImportIdentitySnapshotSql})=? THEN 1 ELSE json('INITIAL_IMPORT_IDENTITY_CONFLICT') END`,
      ).bind(identityKeys,identitySnapshot.snapshot);
      const warehouseFence = d1.prepare(`SELECT CASE WHEN EXISTS(
        SELECT 1 FROM warehouses w WHERE w.id=? AND w.code=? AND w.is_active=1
          AND w.keeper_user_id=? AND w.keeper_name=?
          AND (w.code<>'WH-CLEAN' OR EXISTS(SELECT 1 FROM factory_users u WHERE u.id=w.keeper_user_id AND u.id=? AND u.is_active=1))
      ) THEN 1 ELSE json('WAREHOUSE_SETTINGS_CONFLICT') END`).bind(warehouseId,warehouse.code,warehouse.keeperUserId,warehouse.keeperName,user.id);
      const summary = `${accepted} ردیف موجودی اولیه از Excel ثبت شد`;
      await d1.batch([
        ...scopeFence,
        warehouseFence,
        identityFence,
        d1.prepare(`SELECT CASE WHEN EXISTS(${initialStockExistsSql}) THEN json('INITIAL_IMPORT_CONFLICT') ELSE 1 END`).bind(warehouseId,warehouseId,warehouseId),
        ...initialImportInserts(d1,{catalog,items,movements}),
        ...['import_initial_committed','import_initial'].map(action => d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
          VALUES (?,'inventory',?,'warehouse',?,?,'{}',?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,action,warehouseId,summary,JSON.stringify({referenceNo,movementDate,accepted}),user.id,user.displayName)),
      ]);
      return Response.json({ ...(await readData(d1, user)), imported: accepted, referenceNo }, { status: 201 });
    }

    return Response.json({ error: "عملیات انبار شناخته نشد." }, { status: 400 });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const goodsError=operationErrorResponse(error);if(goodsError)return goodsError;
    if(error instanceof OutboundLotError)return Response.json({error:error.message,code:error.code},{status:409});
    if(error instanceof InjectionOutputError)return Response.json({error:error.message},{status:error.status});
    if(error instanceof Error&&error.message.includes('INJECTION_OUTPUT_CONFLICT'))return Response.json({error:'موجودی به رسید تولید تزریق متصل شده است؛ گردش عمومی ثبت نشد. از سند مرتبط استفاده کنید.'},{status:409});
    if (error instanceof Error && error.message === "INVALID_WAREHOUSE_QUANTITY") return Response.json({ error: "مقدار باید عدد معتبر و متناهی با دقت قابل ثبت باشد." }, { status: 422 });
    if(error instanceof Error&&error.message==='STOCK_TRANSACTION_CONFLICT: unrepresentable exact transfer balance')return Response.json({error:'این مقدار در ماندهٔ فعلی با دقت موجودی قابل ثبت نیست؛ گردشی ثبت نشد.',code:'STOCK_PRECISION_CONFLICT'},{status:409});
    const failedGuard = warehouseGuardReason(error);
    if (failedGuard === 'first-receipt') return firstReceiptConflict();
    if (failedGuard && ['stock-identity','stock-balance','free-stock'].includes(failedGuard)) return withWarehouseDiagnostic(Response.json({ error: 'موجودی آزاد یا رزرو انبار هم‌زمان تغییر کرده است؛ ماندهٔ فعلی را بررسی کنید.', code: 'STOCK_TRANSACTION_CONFLICT' }, { status: 409 }), 'warehouse:out', failedGuard);
    const qcError=qcMovementErrorResponse(error);if(qcError)return qcError;
    if(error instanceof Error&&error.message.includes('INVENTORY_CATALOG_RETIRED'))return Response.json({error:retiredInventoryCatalogMessage},{status:409});
    if(error instanceof Error&&error.message.includes('INVENTORY_CATALOG_CONSOLIDATION_LOCKED'))return Response.json({error:'تغییر هویت شناسنامهٔ یکپارچه‌شده نیاز به برگشت کنترل‌شده دارد.'},{status:409});
    if(error instanceof Error&&error.message.includes('INVENTORY_CONSOLIDATION_POSTCONDITION'))return Response.json({error:'تطبیق نهایی مانده یا سوابق کالا موفق نبود و عملیات برگشت داده شد.'},{status:409});
    if(error instanceof Error&&/WAREHOUSE_SETTINGS_CONFLICT|LEDGER_BASELINE_CONFLICT|INVENTORY_CONSOLIDATION_CONFLICT|malformed JSON/.test(error.message))return Response.json({error:"وضعیت انبار یا مجوز عملیات هم‌زمان تغییر کرده است؛ دوباره بررسی کنید."},{status:409});
    if (error instanceof Error && error.message.includes("PERIOD_CLOSED")) return Response.json({ error: "این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید." }, { status: 409 });
    if (error instanceof Error && error.message === "ROLE_PERMISSION_DENIED") return Response.json({ error: "مجوز این عملیات انبار برای نقش شما فعال نیست." }, { status: 403 });
    if (isStockTransactionConflict(error)) return Response.json({ error: "موجودی آزاد یا رزرو انبار هم‌زمان تغییر کرده است؛ اطلاعات را تازه کنید.", code: "STOCK_TRANSACTION_CONFLICT" }, { status: 409 });
    if (error instanceof Error && error.message === "AUTH_REQUIRED") return Response.json({ error: "ابتدا وارد سامانه شوید." }, { status: 401 });
    return Response.json({ error: runtimeSchemaErrorMessage(error, "ثبت عملیات انبار انجام نشد.") }, { status: 500 });
  }
}
