import type {AuthUser} from '../../db/auth';
import {hasRolePermission, requireSessionUser} from '../../db/auth';
import {getRuntimeD1} from '../../db/runtime-schema';
import {supportedOperation} from '../lib/access-operations.mjs';
import {inventoryOutputScopeFor} from '../lib/access-policy.mjs';
import {erpWorkbookBytes} from '../lib/erp-workbook.mjs';
import {findAssistantAliasRefs, matchesAssistantAliasTarget} from './erp-assistant-aliases';
import {
  discoverFinishedStockSelection, FinishedGoodsError, maximumFinishedFamilyProducts, maximumFinishedWarehouses, maximumStockRows,
  readFinishedStockRows, readFinishedWarehouseIds, resolveFinishedFamily, resolveFinishedProduct,
  type FinishedFamilyProduct, type FinishedProduct,
} from './erp-finished-goods-data';

export const finishedGoodsStockTool = 'finished_goods_stock_snapshot';
export const finishedGoodsArtifactKind = 'finished-goods-stock-xlsx';
const stockScope = 'warehouse:stock';
const traceScope = 'lot-traceability';
const snapshotKind = 'finished-goods-stock';
const sourceLabel = 'موجودی ثبت‌شدهٔ انبار محصول نهایی';
const sourceHref = '/?view=warehouse&section=stock';
const xlsxMediaType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const previewLimit = 8;
const productionStatusLabel = {known: 'ثبت‌شده', missing: 'شاهد کافی در دسترس نیست', ambiguous: 'تاریخ متعارض'};

export type FinishedGoodsAccessSpec = {
  version: 1; kind: typeof snapshotKind; accountId: string; warehouseIds: string[];
  includeProductionDates: boolean; readAt: string; fingerprint: string;
} & ({productId: string; family?: never; familyProductIds?: never} |
  {productId?: never; family: string; familyProductIds: string[]});
export type FinishedGoodsReport = {
  title: string; readAt: string; sourceLabel: string; sourceHref: string;
  columns: Array<{key: string; label: string; type: 'text' | 'number' | 'date'}>;
  rows: Array<Record<string, string | number | null>>;
};
type SnapshotAction = 'view' | 'export' | 'print';
type DateAccess = 'allowed' | 'denied' | 'not_requested';
type BuiltSnapshot = Awaited<ReturnType<typeof readFinishedStockRows>>;
type FamilySnapshot = Array<{product: FinishedFamilyProduct; stock: BuiltSnapshot}>;

const denied = (status = 403) => new FinishedGoodsError('ACCESS_DENIED', status);
const invalid = () => new FinishedGoodsError('INVALID_ARGUMENTS', 400);
const controlCharacter = (character: string) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127;
const previewText = (text: string) => Array.from(text).slice(0, 160)
  .map(character => controlCharacter(character) ? ' ' : character).join('');
const validId = (value: unknown): value is string => typeof value === 'string' &&
  value.length > 0 && value.length <= 120 && value === value.trim() && !Array.from(value).some(controlCharacter);
const validInstant = (value: unknown): value is string => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;

export function parseFinishedGoodsSpec(value: unknown): FinishedGoodsAccessSpec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const spec = value as Partial<FinishedGoodsAccessSpec>;
  if (spec.version !== 1 || spec.kind !== snapshotKind || !validId(spec.accountId) ||
      !Array.isArray(spec.warehouseIds) || !spec.warehouseIds.length || spec.warehouseIds.length > maximumFinishedWarehouses ||
      !spec.warehouseIds.every(validId) || new Set(spec.warehouseIds).size !== spec.warehouseIds.length ||
      typeof spec.includeProductionDates !== 'boolean' || !validInstant(spec.readAt) ||
      typeof spec.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(spec.fingerprint)) {
    throw invalid();
  }
  const shared: Omit<FinishedGoodsAccessSpec, 'productId' | 'family' | 'familyProductIds'> = {
    version: spec.version, kind: spec.kind, accountId: spec.accountId, warehouseIds: [...spec.warehouseIds],
    includeProductionDates: spec.includeProductionDates, readAt: spec.readAt, fingerprint: spec.fingerprint};
  if (validId(spec.productId) && spec.family === undefined && spec.familyProductIds === undefined) return {...shared, productId: spec.productId};
  if (spec.productId !== undefined || !validId(spec.family) || !Array.isArray(spec.familyProductIds) ||
      !spec.familyProductIds.length || spec.familyProductIds.length > maximumFinishedFamilyProducts ||
      !spec.familyProductIds.every(validId) || new Set(spec.familyProductIds).size !== spec.familyProductIds.length) throw invalid();
  return {...shared, family: spec.family, familyProductIds: [...spec.familyProductIds]};
}

async function liveUser(request: Request) {
  try {
    return await requireSessionUser(request);
  } catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') throw denied(401);
    if (error instanceof Error && ['ROLE_PERMISSION_DENIED', 'ACCESS_OPERATION_DENIED'].includes(error.message)) throw denied();
    throw error;
  }
}

async function outputAllowed(user: AuthUser, action: 'export' | 'print', includeDates: boolean) {
  const inventoryScope=inventoryOutputScopeFor(user,action);
  const scopes = includeDates ? [inventoryScope, traceScope] : [inventoryScope];
  const permissions = await Promise.all(scopes.map(scope =>
    supportedOperation(scope, action) && hasRolePermission(user, scope, action)));
  return permissions.every(Boolean);
}

async function permittedSnapshot(request: Request, value: unknown, action: SnapshotAction) {
  const spec = parseFinishedGoodsSpec(value);
  const user = await liveUser(request);
  if (user.id !== spec.accountId || !await hasRolePermission(user, stockScope, 'view') ||
      (spec.includeProductionDates && !await hasRolePermission(user, traceScope, 'view')) ||
      (action !== 'view' && !await outputAllowed(user, action, spec.includeProductionDates))) {
    throw denied();
  }
  const db = getRuntimeD1();
  const visible = new Set(await readFinishedWarehouseIds(db, user));
  if (!spec.warehouseIds.every(id => visible.has(id))) throw denied();
  if (spec.family !== undefined) {
    const products = await resolveFinishedFamily(db, spec.family).catch(error => {
      if (error instanceof FinishedGoodsError && error.code === 'FAMILY_NOT_FOUND') throw new FinishedGoodsError('SNAPSHOT_CHANGED', 409);
      throw error;
    });
    const {familyProductIds} = spec;
    if (products.length !== familyProductIds.length || products.some((product, index) => product.id !== familyProductIds[index])) {
      throw new FinishedGoodsError('SNAPSHOT_CHANGED', 409);
    }
    return {spec, user, db, products, product: null};
  }
  const product = await db.prepare('SELECT id,code,name FROM products WHERE id=? AND is_active=1')
    .bind(spec.productId).first<FinishedProduct>();
  if (!product) throw new FinishedGoodsError('SNAPSHOT_CHANGED', 409);
  return {spec, user, db, product, products: null};
}

export async function authorizeFinishedGoodsSnapshot(request: Request, spec: unknown, action: SnapshotAction) {
  await permittedSnapshot(request, spec, action);
}

async function fingerprint(product: FinishedProduct | string, stock: BuiltSnapshot | FamilySnapshot) {
  const data = new TextEncoder().encode(JSON.stringify({product, stock}));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function fileBase(product: FinishedProduct) {
  const safeCode = product.code.replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 40);
  return `موجودی-محصول-نهایی-${safeCode || 'کالای-انتخابی'}`;
}

function familyFileBase(family: string) {
  const name = family.replace(/[^\p{L}\p{N}\p{M} _.‌-]/gu, '-').slice(0, 80);
  return `موجودی-محصول-نهایی-${name}`;
}

async function readFamilyStock(db: D1Database, user: AuthUser, products: FinishedFamilyProduct[], warehouseIds: string[], includeDates: boolean) {
  const snapshots = await Promise.all(products.map(async product => ({
    product, stock: await readFinishedStockRows(db, user, product, warehouseIds, includeDates),
  })));
  const rows = snapshots.flatMap(({stock}) => stock.rows);
  if (rows.length > maximumStockRows) throw new FinishedGoodsError('REPORT_TOO_LARGE', 413);
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new FinishedGoodsError('STOCK_IDENTITY_AMBIGUOUS', 409);
  return snapshots;
}

function snapshotPreview(product: FinishedProduct, stock: BuiltSnapshot, dateAccess: DateAccess, readAt: string) {
  const includeDates = dateAccess === 'allowed';
  const totals = new Map<string, number>();
  for (const row of stock.rows) totals.set(row.unit, (totals.get(row.unit) || 0) + row.quantity);
  const groups = [...totals.entries()].map(([unit, quantity]) => ({unit: previewText(unit), quantity}));
  if (groups.some(row => !Number.isFinite(row.quantity))) throw new FinishedGoodsError('STOCK_IDENTITY_AMBIGUOUS', 409);
  return {
    productCode: previewText(product.code), productName: previewText(product.name), readAt,
    total: groups.length === 1 ? groups[0].quantity : stock.hasStockIdentity && groups.length === 0 ? 0 : null,
    unit: groups.length === 1 ? groups[0].unit : null, totals: groups, rowCount: stock.rows.length,
    stockState: stock.rows.length ? 'known' : stock.hasStockIdentity ? 'no_positive_stock' : 'not_listed',
    dateAccess,
    dateCounts: includeDates ? {
      known: stock.rows.filter(row => row.dateStatus === 'known').length,
      missing: stock.rows.filter(row => row.dateStatus === 'missing').length,
      ambiguous: stock.rows.filter(row => row.dateStatus === 'ambiguous').length,
    } : undefined,
    rows: stock.rows.slice(0, previewLimit).map(row => ({
      warehouse: previewText(row.warehouse), itemCode: previewText(row.itemCode), lot: previewText(row.lot),
      quantity: row.quantity, unit: previewText(row.unit),
      ...(includeDates ? {productionDate: row.productionDate ?? null, dateStatus: row.dateStatus} : {}),
    })),
  };
}

function familyPreview(family: string, snapshots: FamilySnapshot, dateAccess: DateAccess, readAt: string) {
  const rows = snapshots.flatMap(({stock}) => stock.rows);
  const hasStockIdentity = snapshots.some(({stock}) => stock.hasStockIdentity);
  const complete = snapshots.every(({stock}) => stock.hasStockIdentity);
  const summary = snapshotPreview({id:'',code:'',name:family}, {rows,hasStockIdentity}, dateAccess, readAt);
  const products = snapshots.map(({product, stock}) => {
    const variant = snapshotPreview(product, stock, dateAccess, readAt);
    return {
      productCode: variant.productCode, productName: variant.productName, variant: previewText(product.variant),
      total: variant.total, unit: variant.unit, totals: variant.totals, stockState: variant.stockState,
      rowCount: variant.rowCount, dateCounts: variant.dateCounts,
    };
  });
  const productCodes = snapshots.flatMap(({product, stock}) => stock.rows.map(() => product.code)).slice(0, previewLimit);
  return {...summary, familyName: previewText(family), products, total: complete ? summary.total : null,
    stockState: hasStockIdentity && !complete ? 'partial' : summary.stockState,
    rows: summary.rows.map((row,index) => ({...row,productCode:previewText(productCodes[index])}))};
}

async function finishedStockAlias(db: D1Database, user: AuthUser, warehouseIds: string[], phrase: string) {
  const refs = (await findAssistantAliasRefs(user.id,phrase)).filter(ref => ref.kind === 'products');
  const matches = new Map<string,FinishedProduct>();
  for (const ref of refs) {
    const selector = ref.targetId !== undefined ? 'id' : 'upper(trim(code))';
    const {results} = await db.prepare(`SELECT id,code,name FROM products WHERE is_active=1 AND ${selector}=? LIMIT 2`)
      .bind(ref.targetId ?? ref.targetCode).all<FinishedProduct>();
    const candidate = results[0];
    if (results.length === 1 && matchesAssistantAliasTarget(ref,candidate) && !matches.has(candidate.id) &&
        (await readFinishedStockRows(db,user,candidate,warehouseIds,false)).hasStockIdentity) {
      matches.set(candidate.id,candidate);
      if (matches.size > 1) return undefined;
    }
  }
  return matches.values().next().value;
}

export async function readFinishedGoodsStock(request: Request, args: unknown, question?: string) {
  if (!args || typeof args !== 'object' || Array.isArray(args) ||
      Object.keys(args).some(key => !['product', 'family', 'includeProductionDates'].includes(key))) throw invalid();
  const {product: selection, family, includeProductionDates: requestedDates} = args as {
    product?: unknown; family?: unknown; includeProductionDates?: unknown;
  };
  const value = family ?? selection;
  if ((family == null) === (selection == null) || typeof value !== 'string' || !value.trim() || value.length > 160) throw invalid();
  if (Object.hasOwn(args, 'includeProductionDates') && typeof requestedDates !== 'boolean') throw invalid();
  const user = await liveUser(request);
  if (!await hasRolePermission(user, stockScope, 'view')) throw denied();
  const includeProductionDates = requestedDates !== false && await hasRolePermission(user, traceScope, 'view');
  if (requestedDates === true && !includeProductionDates) throw new FinishedGoodsError('DATE_ACCESS_DENIED', 403);
  const dateAccess = includeProductionDates ? 'allowed' : requestedDates === false ? 'not_requested' : 'denied';
  const db = getRuntimeD1();
  const warehouseIds = await readFinishedWarehouseIds(db, user);
  if (!warehouseIds.length) throw denied();
  const readAt = new Date().toISOString();
  const source = {scope: stockScope, view: 'warehouse', href: sourceHref, label: sourceLabel, readAt};
  const specCommon = {version:1, kind:snapshotKind, accountId:user.id, warehouseIds, includeProductionDates, readAt} as const;
  let products: FinishedFamilyProduct[] | undefined;
  let product: FinishedProduct | undefined;
  try {
    if (family != null) products = await resolveFinishedFamily(db, value);
    else product = await resolveFinishedProduct(db, value);
  } catch (error) {
    if (!(error instanceof FinishedGoodsError) || !['PRODUCT_NOT_FOUND', 'FAMILY_NOT_FOUND'].includes(error.code)) throw error;
    if (family == null) product = await finishedStockAlias(db,user,warehouseIds,question ?? value);
    if (!product) {
      if (!question) throw error;
      const found = await discoverFinishedStockSelection(db, user, warehouseIds, question, value);
      if (found?.product) product = found.product;
      else if (found?.family) products = await resolveFinishedFamily(db, found.family);
      else if (found?.choices.length) throw new FinishedGoodsError(error.code, error.status, found.choices, source);
      else throw error;
    }
  }
  if (products) {
    const familyName = products[0].family.trim();
    const stock = await readFamilyStock(db, user, products, warehouseIds, includeProductionDates);
    const accessSpec: FinishedGoodsAccessSpec = {...specCommon, family: familyName, familyProductIds: products.map(product => product.id),
      fingerprint: await fingerprint(familyName, stock)};
    const current = await permittedSnapshot(request, accessSpec, 'view');
    const [canExport, canPrint] = await Promise.all([
      outputAllowed(current.user, 'export', includeProductionDates), outputAllowed(current.user, 'print', includeProductionDates),
    ]);
    return {preview: familyPreview(familyName, stock, dateAccess, readAt), source, accessSpec, canExport, canPrint,
      filename: familyFileBase(familyName) + '.xlsx', mediaType: xlsxMediaType};
  }
  if (!product) throw invalid();
  const stock = await readFinishedStockRows(db, user, product, warehouseIds, includeProductionDates);
  const accessSpec: FinishedGoodsAccessSpec = {
    ...specCommon, productId: product.id, fingerprint: await fingerprint(product, stock),
  };
  const current = await permittedSnapshot(request, accessSpec, 'view');
  const [canExport, canPrint] = await Promise.all([
    outputAllowed(current.user, 'export', includeProductionDates), outputAllowed(current.user, 'print', includeProductionDates),
  ]);
  return {
    preview: snapshotPreview(product, stock, dateAccess, readAt),
    source,
    accessSpec, canExport, canPrint, filename: fileBase(product) + '.xlsx', mediaType: xlsxMediaType,
  };
}

async function authorizedReport(request: Request, accessSpec: unknown, format: 'xlsx' | 'pdf') {
  if (format !== 'xlsx' && format !== 'pdf') throw invalid();
  const action = format === 'xlsx' ? 'export' : 'print';
  const {spec, user, db, product, products} = await permittedSnapshot(request, accessSpec, action);
  const family = spec.family;
  const familyStock = products ? await readFamilyStock(db, user, products, spec.warehouseIds, spec.includeProductionDates) : null;
  const stock = product ? await readFinishedStockRows(db, user, product, spec.warehouseIds, spec.includeProductionDates) : null;
  await permittedSnapshot(request, spec, action);
  const currentFingerprint = family && familyStock ? await fingerprint(family, familyStock)
    : product && stock ? await fingerprint(product, stock) : '';
  if (currentFingerprint !== spec.fingerprint) throw new FinishedGoodsError('SNAPSHOT_CHANGED', 409);
  const columns: FinishedGoodsReport['columns'] = [
    {key: 'warehouse', label: 'انبار', type: 'text'},
    {key: 'itemCode', label: 'کد کالا', type: 'text'},
    {key: 'lot', label: 'Lot', type: 'text'},
    {key: 'quantity', label: 'موجودی فیزیکی', type: 'number'},
    {key: 'unit', label: 'واحد', type: 'text'},
  ];
  if (spec.includeProductionDates) columns.push(
    {key: 'productionDate', label: 'تاریخ تولید', type: 'date'},
    {key: 'dateStatus', label: 'وضعیت تاریخ', type: 'text'},
  );
  if (family) {
    columns.unshift({key: 'productCode', label: 'کد محصول', type: 'text'},
      {key: 'productName', label: 'نام محصول', type: 'text'}, {key: 'variant', label: 'مدل یا سایز', type: 'text'});
    columns.push({key:'stockStatus',label:'وضعیت مانده',type:'text'});
  }
  const stockCells = (row: BuiltSnapshot['rows'][number]) => {
    const cells: FinishedGoodsReport['rows'][number] = {
      warehouse: row.warehouse, itemCode: row.itemCode, lot: row.lot, quantity: row.quantity, unit: row.unit,
    };
    if (spec.includeProductionDates) {
      cells.productionDate = row.productionDate ?? null;
      cells.dateStatus = productionStatusLabel[row.dateStatus ?? 'missing'];
    }
    return cells;
  };
  const rows = familyStock ? familyStock.flatMap<FinishedGoodsReport['rows'][number]>(({product,stock}) => {
    const variant = {productCode: product.code, productName: product.name, variant: product.variant};
    return stock.rows.length ? stock.rows.map(row => ({...stockCells(row), ...variant, stockStatus:'ثبت‌شده'}))
      : [{...variant, quantity:stock.hasStockIdentity ? 0 : null,
        stockStatus:stock.hasStockIdentity ? 'موجودی مثبت ثبت نشده' : 'ردیف موجودی شناسایی نشد'}];
  }) : (stock?.rows ?? []).map(stockCells);
  const report: FinishedGoodsReport = {
    title: product ? `موجودی محصول نهایی «${product.name}» · ${product.code}` : `موجودی خانوادهٔ محصول نهایی «${family}»`,
    readAt: spec.readAt, sourceLabel, sourceHref,
    columns, rows,
  };
  return {report, filename: (product ? fileBase(product) : familyFileBase(family!)) + '.xlsx'};
}

export async function loadFinishedGoodsReport(request: Request, accessSpec: unknown, format: 'xlsx' | 'pdf') {
  return (await authorizedReport(request, accessSpec, format)).report;
}

export async function finishedGoodsWorkbook(request: Request, accessSpec: unknown) {
  const {report, filename} = await authorizedReport(request, accessSpec, 'xlsx');
  const xlsxModule = await import('xlsx-js-style');
  const XLSX = (('default' in xlsxModule && xlsxModule.default) || xlsxModule) as typeof xlsxModule;
  const workbook = XLSX.utils.book_new();
  // Arrays pass only scalar values to SheetJS; text from a Lot or code cannot become a formula.
  const worksheet = XLSX.utils.aoa_to_sheet([
    report.columns.map(column => column.label),
    ...report.rows.map(row => report.columns.map(column => row[column.key] ?? '')),
  ]);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'موجودی محصول نهایی');
  return {bytes: erpWorkbookBytes(XLSX, workbook), filename, mediaType: xlsxMediaType};
}
