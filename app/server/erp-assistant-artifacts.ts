import type { AssistantArtifact, AssistantFileFormat } from '../lib/erp-assistant-protocol';
import { erpWorkbookBytes } from '../lib/erp-workbook.mjs';
import { authorizeOperationalReport, loadOperationalReport, parseOperationalReportSpec, type OperationalReportAccessSpec } from './erp-operational-report';
import { authorizeFinishedGoodsSnapshot, loadFinishedGoodsReport, parseFinishedGoodsSpec, type FinishedGoodsAccessSpec } from './erp-finished-goods-stock';
import { loadAssistantSensitiveReport, parseSensitiveSpec, recheckSensitiveSpec, type SensitiveSpec } from './erp-assistant-sensitive-read';
import { authorizeWorkspaceReport, loadWorkspaceReport, parseWorkspaceSpec, type WorkspaceReportAccessSpec } from './erp-assistant-workspace-report';
import { assistantGlobalEvidenceKind, assistantStockSummaryTool, loadAssistantGlobalStockReport, parseAssistantGlobalSpec, recheckAssistantGlobalSpec, type AssistantGlobalSpec } from './erp-assistant-global-read';
import type { AssistantReport } from '../lib/erp-assistant-report';

export type AssistantReportAccessSpec = FinishedGoodsAccessSpec | OperationalReportAccessSpec | SensitiveSpec | WorkspaceReportAccessSpec | AssistantGlobalSpec;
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
export const supportsAssistantReportFile = (access: AssistantReportAccessSpec) =>
  access.kind !== assistantGlobalEvidenceKind || access.query.tool === assistantStockSummaryTool;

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
      : report.access.kind === assistantGlobalEvidenceKind ? parseAssistantGlobalSpec(report.access)
      : parseSensitiveSpec(report.access);
    if (access && !supportsAssistantReportFile(access) && report.formats.length) return null;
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
    const verifiesSnapshot = access.kind === 'sensitive-report' || access.kind === 'operational-report' || access.kind === assistantGlobalEvidenceKind;
    const key = JSON.stringify([action, scope, verifiesSnapshot ? fingerprint : null]);
    let found = withinRead.get(key);
    if (!found) {
      found = (async () => {
        try {
          if (access.kind === assistantGlobalEvidenceKind) return await recheckAssistantGlobalSpec(request, access, action);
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
  if (spec.kind === assistantGlobalEvidenceKind) return loadAssistantGlobalStockReport(request, spec, format);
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
