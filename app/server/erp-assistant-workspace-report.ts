import { hasRolePermission, requireSessionUser, type AuthUser } from '../../db/auth';
import { getRuntimeD1 } from '../../db/runtime-schema';
import { supportedOperation } from '../lib/access-operations.mjs';
import { parseReportDate, tehranDay } from '../lib/daily-work-report.mjs';
import type { AssistantReport } from '../lib/erp-assistant-report';
import { jalaliMonths, latinDigits, productionPeriod } from '../lib/production-period.mjs';
import {parseTehranMonth} from '../lib/tehran-monthly-cardex.mjs';
import { readWorkspaceData, workspaceReportDefinitions, workspaceRowsStillVisible, workspaceViewAllowed,
  WorkspaceReportError, type WorkspaceData, type WorkspaceFilters, type WorkspaceResource } from './erp-assistant-workspace-data';

export const workspaceReportTool = 'workspace_report';
export const workspaceReportResources = Object.keys(workspaceReportDefinitions) as WorkspaceResource[];
const previewLimit = 20;
const reportLimit = 500;
const statusValues = ['todo','doing','waiting','done'];
const scopeValues = ['mine','accessible'];
const reportModes = ['mine','inbox'];
const filterNames: Partial<Record<WorkspaceResource, readonly string[]>> = {
  'goods-requests':['scope'],tasks: ['scope','status'], projects: ['includeArchived'], 'daily-reports': ['mode','from','to','author','days','includeBody'],
  'monthly-closing': ['month'], 'tehran-monthly-cardex':['month'], notifications: ['unread'],
};

export type WorkspaceReportQuery = { resource: WorkspaceResource; filters: WorkspaceFilters };
export type WorkspaceReportAccessSpec = WorkspaceReportQuery & {
  version: 1; kind: 'workspace-report'; accountId: string; readAt: string; fingerprint: string; scopeRefs: string[];
};
type Action = 'view' | 'export' | 'print';
const denied = (status=403) => new WorkspaceReportError('ACCESS_DENIED',status);
const invalid = () => new WorkspaceReportError('INVALID_ARGUMENTS',400);
const tooLarge = () => new WorkspaceReportError('REPORT_TOO_LARGE',413);

function isResource(value: unknown): value is WorkspaceResource {
  return typeof value === 'string' && Object.hasOwn(workspaceReportDefinitions,value);
}

function validRef(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 180 && value === value.trim()
    && !Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}

function monthLabel(value: unknown) {
  if (typeof value !== 'string' || value.length > 45) throw invalid();
  const text = latinDigits(value).trim().replace(/\s+/g, ' ');
  const numeric = /^(1[2-6]\d{2})[/-](0[1-9]|1[0-2])$/.exec(text);
  const label = numeric ? `${jalaliMonths[Number(numeric[2])-1]} ${numeric[1]}` : text;
  if (label.split(' ').length !== 2) throw invalid();
  try { productionPeriod(label); } catch { throw invalid(); }
  return label;
}

function parseQuery(input: unknown): WorkspaceReportQuery {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const raw = input as {resource?:unknown;filters?:unknown};
  if (!isResource(raw.resource) || Object.keys(input).some(key=>!['resource','filters'].includes(key))) throw invalid();
  const resource = raw.resource;
  if (raw.filters !== undefined && (!raw.filters || typeof raw.filters !== 'object' || Array.isArray(raw.filters))) throw invalid();
  const filters = (raw.filters ?? {}) as WorkspaceFilters;
  if (Object.keys(filters).some(key => !(filterNames[resource] ?? []).includes(key))) throw invalid();
  if(resource==='goods-requests'){
    if(filters.scope!==undefined&&!scopeValues.includes(filters.scope))throw invalid();
    return {resource,filters:{scope:filters.scope??'accessible'}};
  }
  if (resource === 'tasks') {
    if ((filters.scope !== undefined && !scopeValues.includes(filters.scope))
      || (filters.status !== undefined && !statusValues.includes(filters.status))) throw invalid();
    return { resource, filters: { scope: filters.scope ?? 'mine', ...(filters.status && { status: filters.status }) } };
  }
  if (resource === 'projects') {
    if (filters.includeArchived !== undefined && typeof filters.includeArchived !== 'boolean') throw invalid();
    return { resource, filters:{ includeArchived: filters.includeArchived ?? false } };
  }
  if (resource === 'daily-reports') {
    if (filters.mode !== undefined && !reportModes.includes(filters.mode)) throw invalid();
    if ((filters.from !== undefined && (typeof filters.from !== 'string'||filters.from.length > 20))
      || (filters.to !== undefined && (typeof filters.to !== 'string'||filters.to.length > 20))) throw invalid();
    if (filters.author !== undefined && (!validRef(filters.author) || filters.author.length > 100)
      || filters.includeBody !== undefined && typeof filters.includeBody !== 'boolean') throw invalid();
    if (filters.days !== undefined && (!Number.isInteger(filters.days) || filters.days < 1 || filters.days > 31
      || filters.from !== undefined || filters.to !== undefined)) throw invalid();
    const today = tehranDay();
    const to = parseReportDate(filters.to ?? filters.from ?? today);
    const start = filters.days === undefined ? to
      : new Date(Date.parse(today + 'T00:00:00Z') - (filters.days - 1) * 86_400_000).toISOString().slice(0,10);
    const from = parseReportDate(filters.from ?? start);
    if (!from || !to || from > to) throw invalid();
    return { resource, filters: { mode: filters.mode ?? (filters.author ? 'inbox' : 'mine'), from, to,
      ...(filters.author && { author: filters.author }), ...(filters.includeBody && { includeBody: true }) } };
  }
  if (resource === 'monthly-closing') return { resource, filters:{ month: monthLabel(filters.month) } };
  if (resource === 'tehran-monthly-cardex') {
    if (typeof filters.month !== 'string') throw invalid();
    try { return {resource,filters:{month:parseTehranMonth(new URLSearchParams({month:filters.month})).month}}; }
    catch { throw invalid(); }
  }
  if (resource === 'notifications') {
    if (filters.unread !== undefined && typeof filters.unread !== 'boolean') throw invalid();
    return { resource, filters:{ unread: filters.unread ?? false } };
  }
  return { resource, filters:{} };
}

export function parseWorkspaceSpec(input: unknown): WorkspaceReportAccessSpec | null {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const raw = input as Partial<WorkspaceReportAccessSpec>;
    if (raw.version !== 1 || raw.kind !== 'workspace-report' || !validRef(raw.accountId)
      || typeof raw.readAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.readAt)
      || !Number.isFinite(Date.parse(raw.readAt)) || new Date(raw.readAt).toISOString() !== raw.readAt
      || typeof raw.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(raw.fingerprint)
      || !Array.isArray(raw.scopeRefs) || raw.scopeRefs.length > previewLimit || !raw.scopeRefs.every(validRef)
      || new Set(raw.scopeRefs).size !== raw.scopeRefs.length) return null;
    const parsed = parseQuery({ resource:raw.resource, filters:raw.filters });
    return { ...parsed, version:1,kind:'workspace-report',accountId:raw.accountId,readAt:raw.readAt,
      fingerprint:raw.fingerprint,scopeRefs:[...raw.scopeRefs] };
  } catch { return null; }
}

async function signedIn(request: Request) {
  try { return await requireSessionUser(request); }
  catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') throw denied(401);
    if (error instanceof Error && error.message === 'ROLE_PERMISSION_DENIED') throw denied();
    throw error;
  }
}

function reportOutputAllowed(user: AuthUser, resource: WorkspaceResource, action: 'export' | 'print') {
  const rule = workspaceReportDefinitions[resource];
  return rule.output && supportedOperation(rule.scope,action) ? hasRolePermission(user,rule.scope,action) : Promise.resolve(false);
}

export async function workspaceReportCapabilities(user: AuthUser) {
  const flags = await Promise.all(workspaceReportResources.map(resource => workspaceViewAllowed(user,resource)));
  return workspaceReportResources.filter((_,index)=>flags[index]);
}

async function authorized(request: Request, raw: unknown, action: Action) {
  const user = await signedIn(request);
  const spec = parseWorkspaceSpec(raw);
  if (!spec) throw invalid();
  if (spec.accountId !== user.id || !await workspaceViewAllowed(user,spec.resource,spec.filters)
    || (action !== 'view' && !await reportOutputAllowed(user,spec.resource,action))) throw denied();
  const db = getRuntimeD1();
  if (!await workspaceRowsStillVisible(db,user,spec.resource,spec.filters,spec.scopeRefs)) throw denied();
  return { spec, user, db };
}

export async function authorizeWorkspaceReport(request: Request, spec: unknown, action: Action) {
  await authorized(request,spec,action);
}

async function digest(data: Pick<AssistantReport,'columns'|'rows'>) {
  const bytes = new TextEncoder().encode(JSON.stringify([data.columns,data.rows]));
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(hash)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}

function reportFor(query: WorkspaceReportQuery, data: WorkspaceData, readAt: string): AssistantReport {
  const source = workspaceReportDefinitions[query.resource].label;
  return { title: query.filters.month ? source+' · '+query.filters.month : source,
    readAt, sourceLabel:source, columns:data.columns, rows:data.rows };
}

export async function readWorkspaceReport(request: Request, input: unknown) {
  const user = await signedIn(request);
  const query = parseQuery(input);
  const { resource, filters } = query;
  if (!await workspaceViewAllowed(user,resource,filters)) throw denied();
  const db = getRuntimeD1();
  const definition = workspaceReportDefinitions[resource];
  const limit = definition.output ? reportLimit : previewLimit;
  const data = await readWorkspaceData(db,user,resource,filters,limit+1);
  const truncated = data.rows.length > limit;
  const readAt = new Date().toISOString();
  const full = reportFor(query,{ ...data,rows:data.rows.slice(0,limit) },readAt);
  const accessSpec: WorkspaceReportAccessSpec = { ...query,version:1,kind:'workspace-report',accountId:user.id,readAt,
    fingerprint:await digest(full),scopeRefs:[...new Set(data.refs.slice(0,previewLimit))] };
  const current = await authorized(request,accessSpec,'view');
  const [canExport,canPrint] = await Promise.all(([ 'export','print' ] as const).map(action =>
    !truncated && reportOutputAllowed(current.user,resource,action)));
  const { view, label, scope } = definition;
  const daily = resource === 'daily-reports' ? { from: filters.from, to: filters.to,
    ...(filters.author && { author: filters.author }), ...(data.bodyTruncated && { bodyTruncated: true }) } : {};
  return { preview:{ ...full, ...daily, rows:full.rows.slice(0,previewLimit),truncated:truncated||full.rows.length>previewLimit },
    source:{label,href:'/?view='+view+(resource==='tehran-monthly-cardex'?'&report=tehran':''),readAt,view,scope},accessSpec,canExport,canPrint,
    filename:`گزارش-${resource}.xlsx` };
}

export async function loadWorkspaceReport(request: Request, raw: unknown, format: 'xlsx' | 'pdf') {
  if (format !== 'xlsx' && format !== 'pdf') throw invalid();
  const action = format==='xlsx'?'export':'print';
  const { spec,user,db } = await authorized(request,raw,action);
  const data = await readWorkspaceData(db,user,spec.resource,spec.filters,reportLimit+1);
  if (data.rows.length > reportLimit) throw tooLarge();
  const report = reportFor(spec,data,spec.readAt);
  if (await digest(report) !== spec.fingerprint) throw new WorkspaceReportError('SNAPSHOT_CHANGED',409);
  await authorized(request,spec,action);
  return report;
}
