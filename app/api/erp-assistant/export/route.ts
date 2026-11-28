import { requireSessionUser } from '../../../../db/auth';
import { assistantAccessFingerprint } from '../../../server/erp-assistant-access';
import { assistantArtifactRef, assistantFileMime, assistantOutputAction, isAssistantFileFormat } from '../../../server/erp-assistant-artifacts';
import { readAssistantFile } from '../../../server/erp-assistant-history';
import { AssistantPrivateIssue, assistantPrivateError, assistantUuid, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';
import { FinishedGoodsError } from '../../../server/erp-finished-goods-data';
import { authorizeFinishedGoodsSnapshot, finishedGoodsWorkbook, loadFinishedGoodsReport } from '../../../server/erp-finished-goods-stock';

export async function GET(request: Request) {
  try {
    requireAssistantOrigin(request);
    const user = await requireSessionUser(request);
    const params = new URL(request.url).searchParams;
    const keys = [...params.keys()];
    const id = assistantUuid(params.get('turn'));
    const index = params.get('report');
    const format = params.get('format');
    if (keys.length !== 3 || new Set(keys).size !== 3 || !id || (index !== '0' && index !== '1') || !isAssistantFileFormat(format)) {
      throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
    }
    const fingerprint = await assistantAccessFingerprint(user);
    const saved = await readAssistantFile(user.id, id, Number(index), format, fingerprint);
    const binary = format === 'xlsx'
      ? new Uint8Array((await finishedGoodsWorkbook(request, saved.access)).bytes)
      : await (await import('../../../server/erp-assistant-pdf')).renderAssistantReportPdf(await loadFinishedGoodsReport(request, saved.access, 'pdf'));
    await authorizeFinishedGoodsSnapshot(request, saved.access, assistantOutputAction(format));
    const filename = assistantArtifactRef(id, Number(index), saved, format).filename;
    return new Response(binary, { headers: {
      'Content-Type': assistantFileMime[format],
      'Content-Disposition': `attachment; filename="erp-report.${format}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'private, no-store, no-transform',
      Vary: 'Cookie',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    } });
  } catch (error) {
    return assistantPrivateError(error instanceof FinishedGoodsError ? new AssistantPrivateIssue(error.code, error.status) : error);
  }
}
