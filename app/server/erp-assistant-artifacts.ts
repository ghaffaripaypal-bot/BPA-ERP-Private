import type { AssistantArtifact, AssistantFileFormat } from '../lib/erp-assistant-protocol';
import { erpWorkbookBytes } from '../lib/erp-workbook.mjs';
import { authorizeOperationalReport, loadOperationalReport, parseOperationalReportSpec, type OperationalReportAccessSpec } from './erp-operational-report';
import { maximumFinishedWarehouses } from './erp-finished-goods-data';
import { authorizeFinishedGoodsSnapshot, loadFinishedGoodsReport, type FinishedGoodsAccessSpec } from './erp-finished-goods-stock';
import { loadAssistantSensitiveReport, parseSensitiveSpec, recheckSensitiveSpec, type SensitiveSpec } from './erp-assistant-sensitive-read';
import { authorizeWorkspaceReport, loadWorkspaceReport, parseWorkspaceSpec, type WorkspaceReportAccessSpec } from './erp-assistant-workspace-report';
import type { AssistantReport } from '../lib/erp-assistant-report';

export type AssistantReportAccessSpec = FinishedGoodsAccessSpec | OperationalReportAccessSpec | SensitiveSpec | WorkspaceReportAccessSpec;
export type AssistantSavedReport = {
  kind: AssistantReportAccessSpec['kind'];
  access: AssistantReportAccessSpec;
  formats: AssistantFileFormat[];
  fileBase: string;
};

type ReportAction = 'view' | 'export' | 'print';
export type AssistantReportAccessCheck = (access: AssistantReportAccessSpec, action: ReportAction) => Promise<boolean>;
export const isAssistantFileFormat = (value: unknown): value is AssistantFileFormat => value === 'xlsx' || value === 'pdf';
export const assistantOutputAction = (format: AssistantFileFormat) => format === 'xlsx' ? 'export' : 'print';

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 120 && value === value.trim()
    && !Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}

function parseFinishedGoodsSpec(access: Partial<FinishedGoodsAccessSpec>): FinishedGoodsAccessSpec | null {
  if (access.version !== 1 || access.kind !== 'finished-goods-stock'
    || !validId(access.accountId) || !validId(access.productId) || !Array.isArray(access.warehouseIds)
    || !access.warehouseIds.length || access.warehouseIds.length > maximumFinishedWarehouses || !access.warehouseIds.every(validId)
    || new Set(access.warehouseIds).size !== access.warehouseIds.length || typeof access.includeProductionDates !== 'boolean'
    || typeof access.readAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(access.readAt)
    || !Number.isFinite(Date.parse(access.readAt)) || typeof access.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(access.fingerprint)) return null;
  return {
    version: 1, kind: 'finished-goods-stock', accountId: access.accountId, productId: access.productId,
    warehouseIds: [...access.warehouseIds], includeProductionDates: access.includeProductionDates,
    readAt: access.readAt, fingerprint: access.fingerprint,
  };
}

export function assistantSavedReport(value: unknown): AssistantSavedReport | null {
  if (!value || typeof value !== 'object') return null;
  const report = value as Partial<AssistantSavedReport>;
  if (!report.access || report.kind !== report.access.kind || !Array.isArray(report.formats)
    || report.formats.length > 2 || !report.formats.every(isAssistantFileFormat) || typeof report.fileBase !== 'string'
    || !/^[\p{L}\p{N}\p{M} _.\u200c-]{1,120}$/u.test(report.fileBase)) return null;
  try {
    const access = report.access.kind === 'finished-goods-stock' ? parseFinishedGoodsSpec(report.access)
      : report.access.kind === 'workspace-report' ? parseWorkspaceSpec(report.access)
      : report.access.kind === 'operational-report' ? parseOperationalReportSpec(report.access)
      : parseSensitiveSpec(report.access);
    return access ? { kind: access.kind, access, formats: [...new Set(report.formats)], fileBase: report.fileBase } : null;
  } catch {
    return null;
  }
}

export function assistantArtifactRef(requestId: string, index: number, report: AssistantSavedReport, format: AssistantFileFormat): AssistantArtifact {
  const params = new URLSearchParams({ turn: requestId, report: String(index), format });
  return { format, filename: `${report.fileBase}.${format}`, href: '/api/erp-assistant/export?' + params };
}

export function assistantReportAccess(request?: Request): AssistantReportAccessCheck {
  const withinRead = new Map<string, Promise<boolean>>();
  return function check(access, action) {
    if (!request) return Promise.resolve(false);
    const { readAt:_readAt, fingerprint, ...scope } = access;
    const verifiesSnapshot = access.kind === 'sensitive-report' || access.kind === 'operational-report';
    const key = JSON.stringify([action, scope, verifiesSnapshot ? fingerprint : null]);
    let found = withinRead.get(key);
    if (!found) {
      found = (async () => {
        try {
          if (access.kind === 'sensitive-report') return await recheckSensitiveSpec(request,access,action);
          if (access.kind === 'workspace-report') await authorizeWorkspaceReport(request, access, action);
          else if (access.kind === 'operational-report') await authorizeOperationalReport(request, access, action);
          else await authorizeFinishedGoodsSnapshot(request, access, action);
          return true;
        } catch { return false; }
      })();
      withinRead.set(key, found);
    }
    return found;
  };
}

export async function loadAssistantReport(request: Request, spec: AssistantReportAccessSpec, format: AssistantFileFormat): Promise<AssistantReport> {
  if (spec.kind === 'finished-goods-stock') return loadFinishedGoodsReport(request, spec, format);
  if (spec.kind === 'workspace-report') return loadWorkspaceReport(request, spec, format);
  if (spec.kind === 'operational-report') return loadOperationalReport(request, spec, format);
  return loadAssistantSensitiveReport(request, spec, format);
}

export async function assistantReportWorkbook(report: AssistantReport) {
  const xlsxModule = await import('xlsx-js-style');
  const XLSX = (('default' in xlsxModule && xlsxModule.default) || xlsxModule) as typeof xlsxModule;
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
    report.columns.map(column=>column.label),
    ...report.rows.map(row=>report.columns.map(column=>row[column.key]??'')),
  ]),'گزارش');
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
    ['عنوان',report.title],['منبع',report.sourceLabel],['زمان خواندن',report.readAt],
  ]),'منبع');
  return erpWorkbookBytes(XLSX,book);
}

export async function assistantReportFiles(requestId: string, reports: AssistantSavedReport[], check: AssistantReportAccessCheck) {
  const artifacts: AssistantArtifact[] = [];
  for (const [index, report] of reports.entries()) {
    for (const format of report.formats) {
      if (await check(report.access, assistantOutputAction(format))) artifacts.push(assistantArtifactRef(requestId, index, report, format));
    }
  }
  return artifacts;
}
