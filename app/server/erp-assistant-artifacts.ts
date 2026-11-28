import type { AssistantArtifact, AssistantFileFormat } from '../lib/erp-assistant-protocol';
import { maximumFinishedWarehouses } from './erp-finished-goods-data';
import { authorizeFinishedGoodsSnapshot, type FinishedGoodsAccessSpec } from './erp-finished-goods-stock';

export const assistantFileMime: Record<AssistantFileFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

export type AssistantSavedReport = {
  kind: 'finished-goods-stock';
  access: FinishedGoodsAccessSpec;
  formats: AssistantFileFormat[];
  fileBase: string;
};

type ReportAction = 'view' | 'export' | 'print';
export type AssistantReportAccessCheck = (access: FinishedGoodsAccessSpec, action: ReportAction) => Promise<boolean>;
export const isAssistantFileFormat = (value: unknown): value is AssistantFileFormat => value === 'xlsx' || value === 'pdf';
export const assistantOutputAction = (format: AssistantFileFormat) => format === 'xlsx' ? 'export' : 'print';

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 120 && value === value.trim()
    && !Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
}

export function assistantSavedReport(value: unknown): AssistantSavedReport | null {
  if (!value || typeof value !== 'object') return null;
  const report = value as Partial<AssistantSavedReport>;
  const access = report.access;
  if (report.kind !== 'finished-goods-stock' || !access || access.version !== 1 || access.kind !== report.kind
    || !validId(access.accountId) || !validId(access.productId) || !Array.isArray(access.warehouseIds)
    || !access.warehouseIds.length || access.warehouseIds.length > maximumFinishedWarehouses || !access.warehouseIds.every(validId)
    || new Set(access.warehouseIds).size !== access.warehouseIds.length || typeof access.includeProductionDates !== 'boolean'
    || typeof access.readAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(access.readAt)
    || !Number.isFinite(Date.parse(access.readAt)) || !/^[0-9a-f]{64}$/.test(access.fingerprint)
    || !Array.isArray(report.formats) || report.formats.length > 2 || !report.formats.every(isAssistantFileFormat)
    || typeof report.fileBase !== 'string' || !/^[\p{L}\p{N}\p{M} _.\u200c-]{1,120}$/u.test(report.fileBase)) return null;
  return {
    kind: 'finished-goods-stock', formats: [...new Set(report.formats)], fileBase: report.fileBase,
    access: { version: 1, kind: 'finished-goods-stock', accountId: access.accountId, productId: access.productId,
      warehouseIds: [...access.warehouseIds], includeProductionDates: access.includeProductionDates,
      readAt: access.readAt, fingerprint: access.fingerprint },
  };
}

export function assistantArtifactRef(requestId: string, index: number, report: AssistantSavedReport, format: AssistantFileFormat): AssistantArtifact {
  const params = new URLSearchParams({ turn: requestId, report: String(index), format });
  return { format, filename: `${report.fileBase}.${format}`, href: '/api/erp-assistant/export?' + params };
}

export function assistantReportAccess(request?: Request): AssistantReportAccessCheck {
  const withinRead = new Map<string, Promise<boolean>>();
  return function check(access, action) {
    if (!request) return Promise.resolve(false);
    const key = JSON.stringify([action, access.accountId, access.productId, access.warehouseIds, access.includeProductionDates]);
    let found = withinRead.get(key);
    if (!found) {
      found = authorizeFinishedGoodsSnapshot(request, access, action).then(() => true, () => false);
      withinRead.set(key, found);
    }
    return found;
  };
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
