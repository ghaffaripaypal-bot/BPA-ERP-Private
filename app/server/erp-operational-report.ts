import {productionMetrics, productionSummary} from './erp-production-summary';
import type {AuthUser} from '../../db/auth';
import {requireSessionUser, roleAllowsWorkflow} from '../../db/auth';
import {purchaseReadScope} from '../../db/purchase-access';
import {getRuntimeD1} from '../../db/runtime-schema';
import {warehouseActionScope} from '../../db/warehouse-access';
import {ApiError, mayReadV1Resource, readRows, readV1Selection, v1ResourceSelection, type ResourceReader} from '../api/v1/_phase1';
import {resourcePredicate} from '../api/v1/_source-policy';
import {accessParent, permissionAllows} from '../lib/access-policy.mjs';
import {supportedOperation,warehouseInventoryOutputScope} from '../lib/access-operations.mjs';
import {activeCleanroomCustody, mayReadCleanroomRequests} from '../lib/cleanroom-custody.mjs';
import {erpWorkbookBytes} from '../lib/erp-workbook.mjs';
import {canSeeInjectionPlanningQueue, injectionWorkflowUiCapabilities} from '../lib/injection-workflow-policy.mjs';
import {monthlyPlanPermission} from '../lib/monthly-plan-policy.mjs';
import {isFactoryManager, isProductionManager, isProductionPlanner} from '../lib/system-access.mjs';
import {existingWarehouseReadIds} from '../lib/warehouse-settings.mjs';
import {
  operationalDefinition, operationalFilters, operationalReportResources, OperationalReportError, reportColumns,
  type OperationalFilters, type OperationalResource,
} from './erp-operational-registry';

export {operationalReportResources};
export const operationalReportTool = 'operational_report';
export const operationalReportKind = 'operational-report';
const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const pageSize = 100;
const pageLimit = 5;
const previewLimit = 8;

type Action = 'view' | 'export' | 'print';
type Format = 'xlsx' | 'pdf';
type Definition = ReturnType<typeof operationalDefinition>;
type OperationalReport = {
  title: string; sourceLabel: string; sourceHref: string; readAt: string;
  columns: ReturnType<typeof reportColumns>; rows: Array<Record<string, string | number | null>>;
};
export type OperationalReportAccessSpec = {
  version: 1; kind: typeof operationalReportKind; accountId: string; resource: OperationalResource;
  filters: OperationalFilters; readAt: string; fingerprint: string;
};

const denied = (status = 403) => new OperationalReportError('ACCESS_DENIED', status);
const invalid = () => new OperationalReportError('INVALID_ARGUMENTS', 400);
const notFound = () => new OperationalReportError('SELECTION_NOT_FOUND', 404);

function access(user: AuthUser) {
  return {id: user.id, roleTitle: user.roleTitle, permissions: user.permissions ?? [], accessResolved: true};
}

function readerFor(user: AuthUser): ResourceReader {
  const productionManager = isProductionManager(user);
  const manager = isFactoryManager(user) || productionManager;
  const warehouseSupervisor = user.roleTitle.includes('سرپرست انبارها');
  const workflowTypes = productionManager ? null : ['production', 'injection', 'qc'].filter(type =>
    roleAllowsWorkflow(user, type) || user.id === 'usr-yazdan' && type === 'injection');
  const seesInjectionPlanningQueue = canSeeInjectionPlanningQueue(injectionWorkflowUiCapabilities(
    (scope: string, action: string) => permissionAllows(user, scope, action),
  ));
  return {
    userId: user.id, username: user.username, displayName: user.displayName, roleTitle: user.roleTitle,
    existingWarehouseReadIds: existingWarehouseReadIds(user),
    site: {manager, planner: isProductionPlanner(user), managesWarehouses: manager || warehouseSupervisor,
      seesInjectionPlanningQueue, seesAllWarehouseTransfers: productionManager || warehouseSupervisor || permissionAllows(user, 'qc-inspections', 'view'),
      workflowTypes},
  };
}

function scopeList(def: Definition) {
  return [def.scope, ...(def.dependencies ?? [])];
}

function mayView(user: AuthUser, reader: ResourceReader, def: Definition) {
  const current = access(user);
  return scopeList(def).every(scope => permissionAllows(current, scope, 'view')) &&
    mayReadV1Resource(reader, current, def.selection.resource);
}

function mayOutput(user: AuthUser, def: Definition, action: 'export' | 'print') {
  const current = access(user);
  if(def.key==='inventory-items'&&permissionAllows(current,warehouseInventoryOutputScope,action))return true;
  return scopeList(def).every(scope => supportedOperation(scope, action) &&
    (accessParent(scope) !== 'plan' || monthlyPlanPermission(current, action)) && permissionAllows(current, scope, action));
}

export function operationalDiscoverySource(user: AuthUser, resource: OperationalResource) {
  if (!user.accessResolved) return null;
  const reader = readerFor(user);
  const definition = operationalDefinition(resource);
  return mayView(user, reader, definition) ? {reader, resource:definition.selection.resource} : null;
}

/** Capability metadata only; the selected report still performs its row checks. */
export function operationalReportCapabilities(user: AuthUser) {
  if (!user.accessResolved) return [];
  const reader = readerFor(user);
  return operationalReportResources.flatMap(resource => {
    const def = operationalDefinition(resource);
    return mayView(user, reader, def) ? [{
      resource, label: def.label, filters: def.selectors,
      canExport: mayOutput(user, def, 'export'), canPrint: mayOutput(user, def, 'print'),
    }] : [];
  });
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

async function selectScope(
  user: AuthUser, def: Definition, action: Action, windows?: NonNullable<ResourceReader['site']>['dateWindows'],
) {
  const reader = readerFor(user);
  if (!mayView(user, reader, def) || (action !== 'view' && !mayOutput(user, def, action))) throw denied();
  if (def.key === 'cleanroom-material-requests') {
    const d1 = getRuntimeD1();
    const custody = await activeCleanroomCustody(d1);
    if (!await mayReadCleanroomRequests(user, custody, isProductionManager(user), (id: string) => warehouseActionScope(d1,user,id,'view'))) throw denied();
  }
  if (!reader.site) throw invalid();
  reader.site.dateWindows = windows;
  if ([def.selection.resource, ...(def.selection.resource.sources ?? [])].some(source => source.scope === 'purchase:read')) {
    const [r, pr] = await Promise.all([purchaseReadScope(user, 'r'), purchaseReadScope(user, 'pr')]);
    reader.site.purchase = {r, pr};
  }
  return reader;
}

function sourceUrl(def: Definition) {
  const params = new URLSearchParams({view: def.view});
  if (def.section) params.set('section', def.section);
  return '/?' + params.toString();
}

function queryUrl(params: URLSearchParams = new URLSearchParams()) {
  const url = new URL('https://erp-read.invalid/');
  url.search = params.toString();
  return url;
}

type Entity = 'warehouses' | 'inventory-catalog' | 'products' | 'bom-revisions' | 'production-orders' | 'purchase-requests';
type Identity = {id: string};
async function resolveIdentity(
  reader: ResourceReader, user: AuthUser, entity: Entity,
  filter: Record<string, string>, columns: Record<string,string> = {},
) {
  const selection = v1ResourceSelection(entity);
  if (!selection || !mayReadV1Resource(reader, access(user), selection.resource)) throw denied();
  const params = new URLSearchParams({...filter, limit: '2'});
  const unwindowed = {...reader, site: reader.site && {...reader.site, dateWindows: undefined}};
  const expressions = 'code' in columns ? {...selection.resource.expressions, code: 'upper(trim(r.code))'} : selection.resource.expressions;
  const resource = {...selection.resource, filters: {...selection.resource.filters, ...columns}, expressions, fields: ['id']};
  const result = await readRows(queryUrl(params), unwindowed, resource);
  if (result.count > 1 || result.nextCursor) throw new OperationalReportError('SELECTION_AMBIGUOUS', 409);
  return (result.data as Identity[])[0]?.id ?? null;
}

async function resolveFilters(user: AuthUser, reader: ResourceReader, def: Definition, filters: OperationalFilters) {
  const selection = {...def.selection};
  const values = new URLSearchParams();
  if (selection.mode === 'lines' || selection.mode === 'needs') {
    const product = await resolveIdentity(reader, user, 'products', {code: String(filters.productCode)}, {code: 'code'});
    if (!product) throw notFound();
    const revisionFilter: Record<string, string> = filters.revision ? {revision: String(filters.revision)} : {status: 'active'};
    const revision = await resolveIdentity(reader, user, 'bom-revisions',
      {productId: product, ...revisionFilter}, {revision: 'revision_no'});
    if (!revision) throw notFound();
    if (selection.mode === 'needs') {
      values.set('bomRevisionId', revision);
      values.set('targetCount', String(filters.targetCount));
    } else selection.parentId = revision;
  } else if (selection.mode === 'history') {
    const parent = await resolveIdentity(reader, user, 'purchase-requests', {requestNo: String(filters.requestNo)});
    if (!parent) throw notFound();
    selection.parentId = parent;
  }
  const resolvedFirst = Object.entries(filters).sort(([left], [right]) =>
    Number(/warehousecode$/i.test(right)) - Number(/warehousecode$/i.test(left)));
  for (const [key, value] of resolvedFirst) {
    if (key === 'from' || key === 'to') { values.set(key, String(value)); continue; }
    if ((selection.mode === 'lines' || selection.mode === 'needs') && (key === 'productCode' || key === 'revision' || key === 'targetCount') ||
        selection.mode === 'history' && key === 'requestNo') continue;
    const filter = def.publicFilters[key];
    if (!filter) throw invalid();
    const native = filter.native;
    let resolved: string | null = String(value);
    if (['warehouseId', 'sourceWarehouseId', 'targetWarehouseId'].includes(native)) {
      resolved = await resolveIdentity(reader, user, 'warehouses', {code: resolved}, {code: 'code'});
      if (!resolved) throw denied();
    } else if (native === 'catalogItemId') {
      resolved = await resolveIdentity(reader, user, 'inventory-catalog', {code: resolved}, {code: 'code'});
    } else if (native === 'productId') {
      resolved = await resolveIdentity(reader, user, 'products', {code: resolved}, {code: 'code'});
    } else if (native === 'orderId' || native === 'productionOrderId') {
      resolved = await resolveIdentity(reader, user, 'production-orders', {orderCode: resolved}, {orderCode: 'order_code'});
    }
    if (!resolved) throw notFound();
    values.set(native, resolved);
  }
  return {selection, values};
}

async function rangedRows(url: URL, reader: ResourceReader, selection: Definition['selection']) {
  const rows: Record<string, unknown>[] = [];
  url.searchParams.set('limit', String(pageSize));
  for (let page = 0; page < pageLimit; page++) {
    const result = await readV1Selection(url, reader, selection);
    if (!Array.isArray(result.data)) throw new OperationalReportError('REPORT_UNAVAILABLE', 503);
    rows.push(...result.data);
    if (!result.nextCursor) return rows;
    url.searchParams.set('cursor', result.nextCursor);
  }
  throw new OperationalReportError('REPORT_TOO_LARGE', 413);
}

const warehouseField: Record<string, string> = {
  warehouseCode: 'warehouseId', sourceWarehouseCode: 'sourceWarehouseId', targetWarehouseCode: 'targetWarehouseId',
};

async function warehouseMembership(reader: ResourceReader, def: Definition) {
  const resource = def.selection.resource;
  const transfers = def.key === 'warehouse-transfers';
  const usesWarehouses = [resource, ...(resource.sources ?? [])].some(source => source.catalog || source.warehouses?.length) ||
    transfers || ['packaging-batches', 'quality-releases'].includes(def.key);
  if (!usesWarehouses) return '';
  const warehouses = v1ResourceSelection('warehouses');
  if (!warehouses) throw new OperationalReportError('REPORT_UNAVAILABLE', 503);
  const values: unknown[] = [];
  const scopedReader = transfers && reader.site
    ? {...reader, site: {...reader.site, managesWarehouses: reader.site.seesAllWarehouseTransfers}}
    : reader;
  const predicate = resourcePredicate(warehouses.resource, scopedReader, values);
  const {results} = await getRuntimeD1().prepare(`SELECT id FROM warehouses r WHERE ${predicate} ORDER BY id LIMIT ?`)
    .bind(...values, pageLimit * pageSize + 1).all<Identity>();
  if (results.length > pageLimit * pageSize) throw new OperationalReportError('REPORT_TOO_LARGE', 413);
  return JSON.stringify(results.map(row => row.id));
}

async function warehouseCodes(reader: ResourceReader, user: AuthUser, rows: Record<string, unknown>[], fields: string[]) {
  const keys = fields.filter(key => warehouseField[key]);
  const ids = [...new Set(rows.flatMap(row => keys.map(key => row[key] == null ? row[warehouseField[key]] : null))
    .filter((id): id is string => !!id && typeof id === 'string'))];
  const selection = v1ResourceSelection('warehouses');
  if (!ids.length || !selection || !mayReadV1Resource(reader, access(user), selection.resource)) return new Map<string, string>();
  const values: unknown[] = [];
  const scope = resourcePredicate(selection.resource, reader, values);
  const {results} = await getRuntimeD1().prepare(
    `SELECT id,code FROM warehouses r WHERE (${scope}) AND id IN (SELECT value FROM json_each(?))`,
  ).bind(...values, JSON.stringify(ids)).all<{id: string; code: string}>();
  return new Map(results.map(row => [row.id, row.code]));
}

function itemSummary(value: unknown) {
  if (!Array.isArray(value)) return null;
  if (value.length > 80) throw new OperationalReportError('REPORT_TOO_LARGE', 413);
  return value.flatMap(item => {
    if (!item || typeof item.itemName !== 'string') return [];
    return [`${item.itemName} ${typeof item.quantity === 'number' ? item.quantity : ''} ${typeof item.unit === 'string' ? item.unit : ''}`.trim()];
  }).join('، ');
}

async function formatRows(raw: Record<string, unknown>[], reader: ResourceReader, user: AuthUser, def: Definition) {
  const columns = reportColumns(def.key);
  const warehouses = await warehouseCodes(reader, user, raw, def.fields);
  const rows = raw.map(row => Object.fromEntries(columns.map(column => {
    const value = warehouseField[column.key] ? row[column.key] ?? warehouses.get(String(row[warehouseField[column.key]])) :
      column.key === 'items' ? itemSummary(row.items) : row[column.key];
    const cell = column.type === 'number'
      ? typeof value === 'number' && Number.isFinite(value) ? value : null
      : typeof value === 'string' ? value : typeof value === 'number' ? String(value) : null;
    if (typeof cell === 'string' && cell.length > 6000) throw new OperationalReportError('REPORT_TOO_LARGE', 413);
    return [column.key, cell];
  })));
  return {columns, rows};
}

async function buildReport(request: Request, def: Definition, filters: OperationalFilters, readAt: string, action: Action, owner?: string) {
  const user = await liveUser(request);
  if (owner && owner !== user.id) throw denied();
  const {windows} = operationalFilters(def, filters);
  const reader = await selectScope(user, def, action, windows);
  try {
    const membership = await warehouseMembership(reader, def);
    const {selection, values} = await resolveFilters(user, reader, def, filters);
    const raw = await rangedRows(queryUrl(values), reader, selection);
    const {columns, rows} = await formatRows(raw, reader, user, def);
    const current = await liveUser(request);
    if (current.id !== user.id) throw denied();
    const currentReader = await selectScope(current, def, action, windows);
    const currentSelection = await resolveFilters(current, currentReader, def, filters);
    if (currentSelection.values.toString() !== values.toString() || currentSelection.selection.parentId !== selection.parentId ||
        JSON.stringify(currentReader) !== JSON.stringify(reader) || await warehouseMembership(currentReader, def) !== membership) throw denied();
    const report: OperationalReport = {
      title: def.label, sourceLabel: def.label, sourceHref: sourceUrl(def), readAt, columns, rows,
    };
    return {report, user: current};
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw notFound();
    if (error instanceof ApiError && error.status === 400) throw invalid();
    throw error;
  }
}

async function reportFingerprint(report: OperationalReport) {
  const {title, sourceHref, columns, rows} = report;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({title, sourceHref, columns, rows})));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

const workbookName = (resource: OperationalResource) => `گزارش-عملیاتی-${resource.replace('/', '-')}.xlsx`;

function requestShape(args: unknown) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => !['resource', 'filters'].includes(k))) throw invalid();
  const input = args as {resource?: unknown; filters?: unknown};
  if (typeof input.resource !== 'string') throw invalid();
  const def = operationalDefinition(input.resource);
  return {def, filters: operationalFilters(def, input.filters).filters};
}

export async function readOperationalReport(request: Request, args: unknown, summarize?: (report:OperationalReport)=>string) {
  const {def, filters} = requestShape(args);
  const readAt = new Date().toISOString();
  const {report, user} = await buildReport(request, def, filters, readAt, 'view');
  const accessSpec: OperationalReportAccessSpec = {
    version: 1, kind: operationalReportKind, accountId: user.id, resource: def.key,
    filters, readAt, fingerprint: await reportFingerprint(report),
  };
  const production = def.key === 'reports/production' ? productionSummary(report.rows, filters) : undefined;
  const preview = {
    ...(production && {productionSummary:production}),
    title: report.title, count: report.rows.length, columns: report.columns, readAt,
    rows: report.rows.slice(0, previewLimit).map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [
      key, typeof value === 'string' ? value.slice(0, 160) : value,
    ]))),
  };
  return {
    metrics:production ? productionMetrics(report.rows) : [],
    preview, summary:summarize ? summarize(report) : production, source: {label: report.sourceLabel, href: report.sourceHref, readAt, view: def.view, scope: def.scope},
    accessSpec, canExport: mayOutput(user, def, 'export'), canPrint: mayOutput(user, def, 'print'),
    filename: workbookName(def.key), mediaType: workbookType,
  };
}

/** Validate a server-stored report reference before authorizing its current rows. */
export function parseOperationalReportSpec(value: unknown): OperationalReportAccessSpec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  if (Object.keys(value).some(key => !['version', 'kind', 'accountId', 'resource', 'filters', 'readAt', 'fingerprint'].includes(key))) throw invalid();
  const spec = value as Partial<OperationalReportAccessSpec>;
  if (spec.kind !== operationalReportKind || spec.version !== 1 || typeof spec.resource !== 'string' ||
      typeof spec.accountId !== 'string' || !spec.accountId || spec.accountId.length > 120 ||
      typeof spec.readAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(spec.readAt) ||
      !Number.isFinite(Date.parse(spec.readAt)) || new Date(spec.readAt).toISOString() !== spec.readAt ||
      typeof spec.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(spec.fingerprint)) throw invalid();
  const {def, filters} = requestShape({resource: spec.resource, filters: spec.filters});
  return {version: 1, kind: operationalReportKind, accountId: spec.accountId, resource: def.key,
    filters, readAt: spec.readAt, fingerprint: spec.fingerprint};
}

async function readSnapshot(request: Request, value: unknown, action: Action) {
  const spec = parseOperationalReportSpec(value);
  const def = operationalDefinition(spec.resource);
  const {report} = await buildReport(request, def, spec.filters, spec.readAt, action, spec.accountId);
  if (await reportFingerprint(report) !== spec.fingerprint) throw new OperationalReportError('SNAPSHOT_CHANGED', 409);
  return {report, spec};
}

export async function authorizeOperationalReport(request: Request, accessSpec: unknown, action: Action) {
  await readSnapshot(request, accessSpec, action);
}

export async function loadOperationalReport(request: Request, accessSpec: unknown, format: Format) {
  if (format !== 'xlsx' && format !== 'pdf') throw invalid();
  return (await readSnapshot(request, accessSpec, format === 'xlsx' ? 'export' : 'print')).report;
}

export async function operationalWorkbook(request: Request, accessSpec: unknown) {
  const {report, spec} = await readSnapshot(request, accessSpec, 'export');
  const xlsxModule = await import('xlsx-js-style');
  const XLSX = (('default' in xlsxModule && xlsxModule.default) || xlsxModule) as typeof xlsxModule;
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    report.columns.map(column => column.label),
    ...report.rows.map(row => report.columns.map(column => row[column.key] ?? '')),
  ]);
  XLSX.utils.book_append_sheet(book, sheet, 'گزارش عملیاتی');
  return {bytes: erpWorkbookBytes(XLSX, book), filename: workbookName(spec.resource), mediaType: workbookType};
}
