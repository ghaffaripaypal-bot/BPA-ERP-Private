import type {AuthUser} from '../../db/auth';
import {hasRolePermission, requireSessionUser} from '../../db/auth';
import {getRuntimeD1} from '../../db/runtime-schema';
import {supportedOperation} from '../lib/access-operations.mjs';
import {erpWorkbookBytes} from '../lib/erp-workbook.mjs';
import {
  FinishedGoodsError, maximumFinishedWarehouses, readFinishedStockRows, readFinishedWarehouseIds,
  resolveFinishedProduct, type FinishedProduct,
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
  version: 1; kind: typeof snapshotKind; accountId: string; productId: string; warehouseIds: string[];
  includeProductionDates: boolean; readAt: string; fingerprint: string;
};
export type FinishedGoodsReport = {
  title: string; readAt: string; sourceLabel: string; sourceHref: string;
  columns: Array<{key: string; label: string; type: 'text' | 'number' | 'date'}>;
  rows: Array<Record<string, string | number | null>>;
};
type SnapshotAction = 'view' | 'export' | 'print';
type DateAccess = 'allowed' | 'denied' | 'not_requested';
type BuiltSnapshot = Awaited<ReturnType<typeof readFinishedStockRows>>;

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

function readSpec(value: unknown): FinishedGoodsAccessSpec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const spec = value as Partial<FinishedGoodsAccessSpec>;
  if (spec.version !== 1 || spec.kind !== snapshotKind || !validId(spec.accountId) || !validId(spec.productId) ||
      !Array.isArray(spec.warehouseIds) || !spec.warehouseIds.length || spec.warehouseIds.length > maximumFinishedWarehouses ||
      !spec.warehouseIds.every(validId) || new Set(spec.warehouseIds).size !== spec.warehouseIds.length ||
      typeof spec.includeProductionDates !== 'boolean' || !validInstant(spec.readAt) ||
      typeof spec.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(spec.fingerprint)) {
    throw invalid();
  }
  return spec as FinishedGoodsAccessSpec;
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
  const scopes = includeDates ? [stockScope, traceScope] : [stockScope];
  const permissions = await Promise.all(scopes.map(scope =>
    supportedOperation(scope, action) && hasRolePermission(user, scope, action)));
  return permissions.every(Boolean);
}

async function permittedSnapshot(request: Request, value: unknown, action: SnapshotAction) {
  const spec = readSpec(value);
  const user = await liveUser(request);
  if (user.id !== spec.accountId || !await hasRolePermission(user, stockScope, 'view') ||
      (spec.includeProductionDates && !await hasRolePermission(user, traceScope, 'view')) ||
      (action !== 'view' && !await outputAllowed(user, action, spec.includeProductionDates))) {
    throw denied();
  }
  const db = getRuntimeD1();
  const visible = new Set(await readFinishedWarehouseIds(db, user));
  if (!spec.warehouseIds.every(id => visible.has(id))) throw denied();
  const product = await db.prepare('SELECT id,code,name FROM products WHERE id=? AND is_active=1')
    .bind(spec.productId).first<FinishedProduct>();
  if (!product) throw new FinishedGoodsError('SNAPSHOT_CHANGED', 409);
  return {spec, user, db, product};
}

export async function authorizeFinishedGoodsSnapshot(request: Request, spec: unknown, action: SnapshotAction) {
  await permittedSnapshot(request, spec, action);
}

async function fingerprint(product: FinishedProduct, stock: BuiltSnapshot) {
  const data = new TextEncoder().encode(JSON.stringify({product, stock}));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function fileBase(product: FinishedProduct) {
  const safeCode = product.code.replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 40);
  return `موجودی-محصول-نهایی-${safeCode || 'کالای-انتخابی'}`;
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

export async function readFinishedGoodsStock(request: Request, args: unknown) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || !Object.hasOwn(args, 'product') ||
      Object.keys(args).some(key => key !== 'product' && key !== 'includeProductionDates')) throw invalid();
  const {product: selection, includeProductionDates: requestedDates} = args as {
    product: unknown; includeProductionDates?: unknown;
  };
  if (typeof selection !== 'string' || !selection.trim() || selection.length > 160) throw invalid();
  if (Object.hasOwn(args, 'includeProductionDates') && typeof requestedDates !== 'boolean') throw invalid();
  const user = await liveUser(request);
  if (!await hasRolePermission(user, stockScope, 'view')) throw denied();
  const includeProductionDates = requestedDates !== false && await hasRolePermission(user, traceScope, 'view');
  if (requestedDates === true && !includeProductionDates) throw new FinishedGoodsError('DATE_ACCESS_DENIED', 403);
  const dateAccess = includeProductionDates ? 'allowed' : requestedDates === false ? 'not_requested' : 'denied';
  const db = getRuntimeD1();
  const warehouseIds = await readFinishedWarehouseIds(db, user);
  if (!warehouseIds.length) throw denied();
  const product = await resolveFinishedProduct(db, selection);
  const stock = await readFinishedStockRows(db, user, product, warehouseIds, includeProductionDates);
  const readAt = new Date().toISOString();
  const accessSpec: FinishedGoodsAccessSpec = {
    version: 1, kind: snapshotKind, accountId: user.id, productId: product.id,
    warehouseIds, includeProductionDates, readAt, fingerprint: await fingerprint(product, stock),
  };
  const current = await permittedSnapshot(request, accessSpec, 'view');
  const [canExport, canPrint] = await Promise.all([
    outputAllowed(current.user, 'export', includeProductionDates), outputAllowed(current.user, 'print', includeProductionDates),
  ]);
  return {
    preview: snapshotPreview(product, stock, dateAccess, readAt),
    source: {scope: stockScope, view: 'warehouse', href: sourceHref, label: sourceLabel, readAt},
    accessSpec, canExport, canPrint, filename: fileBase(product) + '.xlsx', mediaType: xlsxMediaType,
  };
}

async function authorizedReport(request: Request, accessSpec: unknown, format: 'xlsx' | 'pdf') {
  if (format !== 'xlsx' && format !== 'pdf') throw invalid();
  const action = format === 'xlsx' ? 'export' : 'print';
  const {spec, user, db, product} = await permittedSnapshot(request, accessSpec, action);
  const stock = await readFinishedStockRows(db, user, product, spec.warehouseIds, spec.includeProductionDates);
  await permittedSnapshot(request, spec, action);
  if (await fingerprint(product, stock) !== spec.fingerprint) throw new FinishedGoodsError('SNAPSHOT_CHANGED', 409);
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
  const rows = stock.rows.map(row => {
    const cells: FinishedGoodsReport['rows'][number] = {
      warehouse: row.warehouse, itemCode: row.itemCode, lot: row.lot, quantity: row.quantity, unit: row.unit,
    };
    if (spec.includeProductionDates) {
      cells.productionDate = row.productionDate ?? null;
      cells.dateStatus = productionStatusLabel[row.dateStatus ?? 'missing'];
    }
    return cells;
  });
  const report: FinishedGoodsReport = {
    title: `موجودی محصول نهایی «${product.name}» · ${product.code}`, readAt: spec.readAt, sourceLabel, sourceHref,
    columns, rows,
  };
  return {report, product};
}

export async function loadFinishedGoodsReport(request: Request, accessSpec: unknown, format: 'xlsx' | 'pdf') {
  return (await authorizedReport(request, accessSpec, format)).report;
}

export async function finishedGoodsWorkbook(request: Request, accessSpec: unknown) {
  const {report, product} = await authorizedReport(request, accessSpec, 'xlsx');
  const xlsxModule = await import('xlsx-js-style');
  const XLSX = (('default' in xlsxModule && xlsxModule.default) || xlsxModule) as typeof xlsxModule;
  const workbook = XLSX.utils.book_new();
  // Arrays pass only scalar values to SheetJS; text from a Lot or code cannot become a formula.
  const worksheet = XLSX.utils.aoa_to_sheet([
    report.columns.map(column => column.label),
    ...report.rows.map(row => report.columns.map(column => row[column.key] ?? '')),
  ]);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'موجودی محصول نهایی');
  return {bytes: erpWorkbookBytes(XLSX, workbook), filename: fileBase(product) + '.xlsx', mediaType: xlsxMediaType};
}
