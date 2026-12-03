import { canReadPurchaseInboxEvidence, parsePurchaseInboxEvidence, type PurchaseInboxEvidence } from './erp-assistant-purchase-evidence';
import { AssistantPrivateIssue } from './erp-assistant-private-http';
import type { AssistantArtifact, AssistantFileFormat } from '../lib/erp-assistant-protocol';
import { erpWorkbookBytes } from '../lib/erp-workbook.mjs';
import { authorizeOperationalReport, loadOperationalReport, parseOperationalReportSpec, type OperationalReportAccessSpec } from './erp-operational-report';
import { authorizeFinishedGoodsSnapshot, loadFinishedGoodsReport, parseFinishedGoodsSpec, type FinishedGoodsAccessSpec } from './erp-finished-goods-stock';
import { loadAssistantSensitiveReport, parseSensitiveSpec, recheckSensitiveSpec, type SensitiveSpec } from './erp-assistant-sensitive-read';
import { authorizeWorkspaceReport, loadWorkspaceReport, parseWorkspaceSpec, type WorkspaceReportAccessSpec } from './erp-assistant-workspace-report';
import { assistantGlobalEvidenceKind, assistantStockSummaryTool, loadAssistantGlobalStockReport, parseAssistantGlobalSpec, recheckAssistantGlobalSpec, type AssistantGlobalSpec } from './erp-assistant-global-read';
import type { AssistantReport } from '../lib/erp-assistant-report';

type WarehouseReportPair = {
  kind: 'warehouse-stock-pair';
  accountId: string;
  summary: OperationalReportAccessSpec;
  detail: OperationalReportAccessSpec;
};

export type AssistantReportAccessSpec = PurchaseInboxEvidence | WarehouseReportPair | FinishedGoodsAccessSpec | OperationalReportAccessSpec | SensitiveSpec | WorkspaceReportAccessSpec | AssistantGlobalSpec;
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
  access.kind !== 'purchase-inbox' && (access.kind !== assistantGlobalEvidenceKind || access.query.tool === assistantStockSummaryTool);

function warehousePair(summary: OperationalReportAccessSpec, detail: OperationalReportAccessSpec): WarehouseReportPair | null {
  const code = summary.filters.warehouseCode;
  if (summary.resource !== 'reports/inventory' || detail.resource !== 'inventory-items' ||
      !code || detail.filters.warehouseCode !== code || summary.accountId !== detail.accountId ||
      Object.keys(summary.filters).length !== 1 || Object.keys(detail.filters).length !== 1) return null;
  return {kind:'warehouse-stock-pair', accountId:summary.accountId, summary, detail};
}

// A warehouse balance and its underlying stock rows are two views of the same
// selection. Other combinations need clarification before a follow-up export.
export function assistantPriorDownload(reports: AssistantSavedReport[]): AssistantSavedReport | null {
  if (reports.length === 1) return reports[0];
  if (reports.length !== 2) return null;
  const specs = reports.map(report => report.access);
  const summary = specs.find(spec => spec.kind === 'operational-report' && spec.resource === 'reports/inventory');
  const detail = specs.find(spec => spec.kind === 'operational-report' && spec.resource === 'inventory-items');
  if (summary?.kind !== 'operational-report' || detail?.kind !== 'operational-report') return null;
  const access = warehousePair(summary, detail);
  return access ? {kind:access.kind, access, formats:[], fileBase:'موجودی-انبار-'+summary.filters.warehouseCode} : null;
}

export function assistantSavedReport(value: unknown): AssistantSavedReport | null {
  if (!value || typeof value !== 'object') return null;
  const report = value as Partial<AssistantSavedReport>;
  if (!report.access || report.kind !== report.access.kind || !Array.isArray(report.formats)
    || report.formats.length > 2 || !report.formats.every(isAssistantFileFormat) || typeof report.fileBase !== 'string'
    || !/^[\p{L}\p{N}\p{M} _.\u200c-]{1,120}$/u.test(report.fileBase)) return null;
  try {
    const access = report.access.kind === 'warehouse-stock-pair'
      ? warehousePair(parseOperationalReportSpec(report.access.summary),parseOperationalReportSpec(report.access.detail))
      : report.access.kind === 'purchase-inbox' ? parsePurchaseInboxEvidence(report.access)
      : report.access.kind === 'finished-goods-stock' ? parseFinishedGoodsSpec(report.access)
      : report.access.kind === 'workspace-report' ? parseWorkspaceSpec(report.access)
      : report.access.kind === 'operational-report' ? parseOperationalReportSpec(report.access)
      : report.access.kind === assistantGlobalEvidenceKind ? parseAssistantGlobalSpec(report.access)
      : parseSensitiveSpec(report.access);
    if (access?.accountId !== report.access.accountId) return null;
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
  return function check(access, action): Promise<boolean> {
    if (!request) return Promise.resolve(false);
    if (access.kind === 'warehouse-stock-pair') {
      return Promise.all([check(access.summary, action), check(access.detail, action)]).then(values => values.every(Boolean));
    }
    if (access.kind === 'purchase-inbox') {
      if (action !== 'view') return Promise.resolve(false);
      const key = JSON.stringify([action, access]);
      if (!withinRead.has(key)) withinRead.set(key, canReadPurchaseInboxEvidence(request, access).catch(() => false));
      return withinRead.get(key)!;
    }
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
  if (spec.kind === 'purchase-inbox') throw new AssistantPrivateIssue('ACCESS_DENIED', 403);
  if (spec.kind === 'warehouse-stock-pair') {
    const [summary, detail] = await Promise.all([
      loadOperationalReport(request, spec.summary, format),
      loadOperationalReport(request, spec.detail, format),
    ]);
    return {...summary, additionalSections:[detail]};
  }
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
  const sections=[report,...(report.additionalSections??[])];
  for (const section of sections) {
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
      section.columns.map(column=>column.label),
      ...section.rows.map(row=>section.columns.map(column=>row[column.key]??'')),
    ]),sections.length===1?'گزارش':section.title.slice(0,31));
  }
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
    ...sections.flatMap(section=>[['عنوان',section.title],['منبع',section.sourceLabel],['زمان خواندن',section.readAt]]),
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
