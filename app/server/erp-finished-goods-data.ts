import type {AuthUser} from '../../db/auth';
import {actualDateError, productionDateKey, traceableLot} from '../lib/factory-integrity.mjs';
import {isValidJalaliDate, latinDigits, normalizeTextSql} from '../lib/production-period.mjs';
import {isFactoryManager, isProductionManager} from '../lib/system-access.mjs';
import {warehouseStockViewScope} from '../lib/warehouse-settings.mjs';
import type { AssistantSource } from '../lib/erp-assistant-protocol';

export const maximumStockRows = 500;
export const maximumFinishedWarehouses = 100;
export const maximumFinishedFamilyProducts = 30;
const maximumDistinctDates = 4;
const maximumLookupCandidates = 8;

export class FinishedGoodsError extends Error {
  constructor(readonly code: string, readonly status: number, readonly choices: readonly FinishedProduct[] = [],
    readonly source?: AssistantSource) {
    super(code);
  }
}

export type FinishedProduct = { id: string; code: string; name: string };
export type FinishedFamilyProduct = FinishedProduct & { family: string; variant: string };
export type ProductionDateStatus = 'known' | 'missing' | 'ambiguous';
export type FinishedStockRow = {
  id: string; warehouse: string; itemCode: string; lot: string; unit: string; quantity: number;
  productionDate?: string | null; dateStatus?: ProductionDateStatus;
};

const finishedWarehouse = "w.is_active=1 AND (w.warehouse_type='finished' OR w.code IN ('WH-FIN','WH-FP'))";
const stockScope = (user: AuthUser) => warehouseStockViewScope(user,
  isProductionManager(user) || isFactoryManager(user) || user.roleTitle.includes('سرپرست انبارها'));

function productIdentityText(value: string) {
  return latinDigits(value).toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\s\u200c]/g, '');
}

function productIdentitySql(column: string) {
  return `lower(replace(replace(replace(replace(replace(replace(${normalizeTextSql(column)},
    'ي','ی'),'ى','ی'),'ك','ک'),char(8204),''),char(160),''),' ',''))`;
}

function productNameQuery(value: string) {
  const text = latinDigits(value).toLowerCase().replaceAll('\u200c',' ').trim();
  if (/^(?:تروکار\s*)?\d+$/.test(text)) throw new FinishedGoodsError('PRODUCT_AMBIGUOUS', 409);
  const twin = /^(?:tro[ck]ar\s*)?(\d{1,2})\s*(?:e\s+)?(?:d|do\s*[gq]h[ou]l[ou]|d[gq]h[ou]l[ou])(?:ro)?$/.exec(text)
    ?? /^(?:تروکار\s*)?(\d{1,2})\s*دو\s*قلو$/.exec(text);
  return productIdentityText(twin ? `تروکار ${twin[1]} دوقلو` : text);
}

export async function resolveFinishedProduct(db: D1Database, value: string): Promise<FinishedProduct> {
  const code = await db.prepare('SELECT id,code,name FROM products WHERE is_active=1 AND upper(trim(code))=? LIMIT 2')
    .bind(latinDigits(value).trim().toUpperCase()).all<FinishedProduct>();
  const candidates = code.results.length ? code.results : (await db.prepare(
    `SELECT id,code,name FROM products WHERE is_active=1 AND ${productIdentitySql('name')}=? LIMIT 2`,
  ).bind(productNameQuery(value)).all<FinishedProduct>()).results;
  if (candidates.length > 1) throw new FinishedGoodsError('PRODUCT_AMBIGUOUS', 409);
  if (!candidates.length) throw new FinishedGoodsError('PRODUCT_NOT_FOUND', 404);
  return candidates[0];
}

export async function resolveFinishedFamily(db: D1Database, value: string): Promise<FinishedFamilyProduct[]> {
  const {results} = await db.prepare(`SELECT id,code,name,family,variant FROM products
    WHERE is_active=1 AND ${productIdentitySql('family')}=? ORDER BY code,id LIMIT ?`)
    .bind(productIdentityText(value), maximumFinishedFamilyProducts + 1).all<FinishedFamilyProduct>();
  if (results.length > maximumFinishedFamilyProducts) throw new FinishedGoodsError('REPORT_TOO_LARGE', 413);
  if (!results.length) throw new FinishedGoodsError('FAMILY_NOT_FOUND', 404);
  return results;
}

function lookupText(value: string) {
  return latinDigits(value.normalize('NFKC')).toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[^\p{L}\p{N}-]+/gu, ' ').replace(/دو\s+قلو/g, 'دوقلو').trim();
}

export async function discoverFinishedStockSelection(
  db: D1Database, user: AuthUser, warehouseIds: string[], question: string, value: string,
) {
  const query = lookupText(question);
  const hint = lookupText(value).replaceAll(' ', '');
  const compactQuestion = query.replaceAll(' ', '');
  const matched = (text: string) => Boolean(text) && ` ${query} `.includes(` ${lookupText(text)} `);
  const name = productIdentitySql('name'), familyName = productIdentitySql('family');
  const {results} = await db.prepare(`SELECT id,code,name,family,variant FROM products
    CROSS JOIN (SELECT ? AS hint, ? AS question) query WHERE is_active=1 AND (
      (length(trim(name))>0 AND (instr(query.question,${name})>0 OR (length(query.hint)>=3 AND instr(${name},query.hint)>0))) OR
      (length(trim(family))>0 AND (instr(query.question,${familyName})>0 OR (length(query.hint)>=3 AND instr(${familyName},query.hint)>0))) OR
      (length(trim(code))>=3 AND instr(query.question,lower(trim(code)))>0)
    ) ORDER BY code,id LIMIT ?`).bind(hint, compactQuestion, maximumLookupCandidates + 1).all<FinishedFamilyProduct>();
  if (results.length > maximumLookupCandidates) return null;

  // A catalog entry is a suggestion only when this account can identify stock for it.
  const matches = await Promise.all(results.map(async product => {
    try {
      return (await readFinishedStockRows(db, user, product, warehouseIds, false)).hasStockIdentity ? product : null;
    } catch (error) {
      if (error instanceof FinishedGoodsError && ['STOCK_IDENTITY_AMBIGUOUS', 'REPORT_TOO_LARGE'].includes(error.code)) return null;
      throw error;
    }
  }));
  const choices = matches.filter((product): product is FinishedFamilyProduct => product !== null);
  const exactProducts = choices.filter(product => matched(product.name) || matched(product.code));
  const exactFamilies = [...new Set(choices.map(product => product.family?.trim()).filter(matched))];
  if (exactProducts.length === 1) return {product: exactProducts[0], choices};
  if (exactProducts.length === 0 && exactFamilies.length === 1) return {family: exactFamilies[0], choices};
  return {choices};
}

export async function readFinishedWarehouses(db: D1Database, user: AuthUser) {
  const scope = stockScope(user);
  const {results} = await db.prepare(
    `SELECT w.id,w.code FROM warehouses w WHERE ${finishedWarehouse} AND ${scope.sql} ORDER BY w.id LIMIT ?`,
  ).bind(...scope.args, maximumFinishedWarehouses + 1).all<{id: string; code: string}>();
  if (results.length > maximumFinishedWarehouses) throw new FinishedGoodsError('REPORT_TOO_LARGE', 413);
  return results;
}

export async function readFinishedWarehouseIds(db: D1Database, user: AuthUser) {
  return (await readFinishedWarehouses(db, user)).map(row => row.id);
}

type StockWireRow = {
  id: string; warehouse: string; itemCode: string; lot: string; unit: string; quantity: number;
  identityConflict: number; movementCount: number; linkedCount: number; dates: string;
};

function productionDate(value: unknown) {
  if (typeof value !== 'string') return null;
  const source = latinDigits(value).trim().slice(0, 10).replaceAll('/', '-');
  if (/^[12]\d{3}-\d{2}-\d{2}$/.test(source) && Number(source.slice(0, 4)) >= 1700) {
    const gregorian = new Date(source + 'T00:00:00Z');
    if (!Number.isFinite(gregorian.getTime()) || gregorian.toISOString().slice(0, 10) !== source) return null;
  }
  const normalized = productionDateKey(value);
  return normalized && isValidJalaliDate(normalized) && !actualDateError(normalized) ? normalized : null;
}

function lotProductionDate(row: StockWireRow): {productionDate: string | null; dateStatus: ProductionDateStatus} {
  if (!traceableLot(row.lot)) return {productionDate: null, dateStatus: 'missing'};
  const dates = JSON.parse(row.dates) as unknown[];
  const canonical = dates.map(productionDate);
  const distinct = [...new Set(canonical.filter((date): date is string => date !== null))];
  if (distinct.length > 1) return {productionDate: null, dateStatus: 'ambiguous'};
  if (distinct.length === 1 && dates.length < maximumDistinctDates &&
      !canonical.includes(null) && row.movementCount > 0 && row.movementCount === row.linkedCount) {
    return {productionDate: distinct[0], dateStatus: 'known'};
  }
  return {productionDate: null, dateStatus: 'missing'};
}

export async function readFinishedStockRows(
  db: D1Database, user: AuthUser, product: FinishedProduct, warehouseIds: string[], includeDates: boolean,
  {allowLegacyName = true}: {allowLegacyName?: boolean} = {},
): Promise<{rows: FinishedStockRow[]; hasStockIdentity: boolean}> {
  const scope = stockScope(user);
  // Infer identity only from a coded catalogue, the approved mapping, or a
  // persisted receipt. Never treat another SKU with the same size as this product.
  const query = `SELECT * FROM (
    WITH request(product_id,product_code,product_name,warehouse_ids,include_dates,allow_legacy_name) AS (VALUES(?,?,?,?,?,?)),
    stock AS (
      SELECT i.id,i.warehouse_id,w.name AS warehouse,w.code AS warehouse_code,i.lot_number AS lot,
        i.unit,i.current_qty AS quantity,COALESCE(c.code,'') AS itemCode,
        (SELECT e.product_id FROM catalog_identity_events e WHERE e.catalog_item_id=i.catalog_item_id
          ORDER BY e.revision DESC LIMIT 1) AS mapped_product,
        CASE WHEN c.is_active=1 AND c.base_unit=i.unit AND upper(c.code)=r.product_code THEN 1
          WHEN r.allow_legacy_name=1 AND ((c.id IS NULL AND trim(COALESCE(i.catalog_item_id,''))='') OR
            (c.is_active=1 AND c.base_unit=i.unit AND ${productIdentitySql('c.name')}=r.product_name))
          THEN ${productIdentitySql('i.item_name')}=r.product_name ELSE 0 END AS exact_identity
      FROM inventory_items i JOIN warehouses w ON w.id=i.warehouse_id
      CROSS JOIN request r LEFT JOIN inventory_catalog c ON c.id=i.catalog_item_id
      WHERE ${finishedWarehouse} AND ${scope.sql} AND w.id IN (SELECT value FROM json_each(r.warehouse_ids))
    ),
    incoming AS (
      SELECT s.id AS stock_id,m.id AS movement_id,m.warehouse_id,m.reference_no,m.item_name,m.unit,m.lot_number AS lot,m.quantity
      FROM stock s JOIN inventory_movements m ON m.item_id=s.id AND m.warehouse_id=s.warehouse_id
        AND m.lot_number=s.lot AND m.unit=s.unit AND m.movement_type='in' AND m.quantity>0
      WHERE trim(s.lot)<>''
    ),
    receipts AS (
      SELECT m.stock_id,m.movement_id,m.lot,q.source_type,q.source_record_id,q.item_name
      FROM incoming m JOIN quality_releases q ON q.release_no=m.reference_no
        AND q.target_warehouse_id=m.warehouse_id AND q.item_name=m.item_name AND q.unit=m.unit
        AND q.lot_number=m.lot AND q.quantity=m.quantity AND q.status='received'
      WHERE q.source_type IN ('production','packaging')
      UNION
      SELECT m.stock_id,m.movement_id,m.lot,q.source_type,q.source_record_id,q.item_name
      FROM incoming m JOIN packaging_batches b ON b.batch_no=m.reference_no AND b.final_lot=m.lot AND b.status='received'
      JOIN packaging_carton_stages stage ON stage.packaging_batch_id=b.id AND trim(stage.completed_at)<>''
        AND stage.received_qty=m.quantity
      JOIN quality_releases q ON q.source_type='packaging' AND q.source_record_id=b.id
        AND q.target_warehouse_id=m.warehouse_id AND q.item_name=m.item_name AND q.unit=m.unit
        AND q.lot_number=m.lot AND q.quantity=m.quantity AND q.status='received'
    ),
    origins AS (
      SELECT r.stock_id,r.movement_id,bom.product_id,CASE WHEN request.include_dates=1 THEN f.work_date END AS work_date
      FROM receipts r CROSS JOIN request
      LEFT JOIN packaging_batches b ON r.source_type='packaging' AND b.id=r.source_record_id AND b.final_lot=r.lot
      JOIN workflow_records f ON f.id=CASE WHEN r.source_type='production' THEN r.source_record_id ELSE b.source_workflow_record_id END
      JOIN bom_revisions bom ON bom.id=f.bom_revision_id AND bom.revision_no=f.bom_revision_no
      WHERE f.form_type='production' AND f.record_mode='operational' AND COALESCE(f.result,'')<>'cancelled'
        AND ((r.source_type='production' AND r.item_name=f.product_name)
          OR (b.bom_revision_id=bom.id AND b.bom_revision_no=bom.revision_no AND b.product_name=f.product_name
            AND EXISTS (SELECT 1 FROM quality_releases q WHERE q.id=b.source_release_id AND q.source_type='production'
              AND q.source_record_id=f.id AND q.lot_number=b.source_lot AND q.item_name=f.product_name AND q.status='received')))
    )
    SELECT s.id,s.warehouse,s.itemCode,s.lot,s.unit,s.quantity,
      (COALESCE(s.mapped_product,'') NOT IN ('',r.product_id) OR
        EXISTS(SELECT 1 FROM origins o WHERE o.stock_id=s.id AND o.product_id<>r.product_id)) AS identityConflict,
      (SELECT COUNT(*) FROM incoming m WHERE m.stock_id=s.id) AS movementCount,
      (SELECT COUNT(DISTINCT o.movement_id) FROM origins o WHERE o.stock_id=s.id AND o.product_id=r.product_id) AS linkedCount,
      (SELECT json_group_array(d.work_date) FROM (
        SELECT DISTINCT work_date FROM origins o WHERE o.stock_id=s.id AND o.product_id=r.product_id
        ORDER BY work_date LIMIT ${maximumDistinctDates}
      ) d) AS dates
    FROM stock s CROSS JOIN request r
    WHERE s.mapped_product=r.product_id OR s.exact_identity OR
      EXISTS(SELECT 1 FROM origins o WHERE o.stock_id=s.id AND o.product_id=r.product_id)
    ORDER BY s.warehouse_code,s.warehouse_id,s.lot,s.id LIMIT ?
  )`;
  const {results} = await db.prepare(query).bind(product.id, product.code.toUpperCase(), productIdentityText(product.name),
    JSON.stringify(warehouseIds), Number(includeDates), Number(allowLegacyName), ...scope.args, maximumStockRows + 1).all<StockWireRow>();
  if (results.length > maximumStockRows) throw new FinishedGoodsError('REPORT_TOO_LARGE', 413);
  if (results.some(row => row.identityConflict || !Number.isFinite(row.quantity) || row.quantity < 0 || !row.unit.trim())) {
    throw new FinishedGoodsError('STOCK_IDENTITY_AMBIGUOUS', 409);
  }
  const rows = results.filter(row => row.quantity > 0).map(row => ({
    id: row.id, warehouse: row.warehouse, itemCode: row.itemCode, lot: row.lot, unit: row.unit, quantity: row.quantity,
    ...(includeDates ? lotProductionDate(row) : {}),
  }));
  return {rows, hasStockIdentity: results.length > 0};
}
