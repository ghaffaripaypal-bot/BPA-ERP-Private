import { requireSessionUser } from '../../../../db/auth';
import { assistantAccountOpen } from '../../../server/erp-assistant-account';
import { assistantAccessFingerprint } from '../../../server/erp-assistant-access';
import { assistantFileMime, isAssistantReportIndex } from '../../../lib/erp-assistant-protocol';
import { assistantArtifactRef, assistantOutputAction, assistantReportWorkbook,
  isAssistantFileFormat, loadAssistantReport } from '../../../server/erp-assistant-artifacts';
import { readAssistantFile } from '../../../server/erp-assistant-history';
import { AssistantPrivateIssue, assistantPrivateError, assistantUuid, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';
import { FinishedGoodsError } from '../../../server/erp-finished-goods-data';
import { authorizeFinishedGoodsSnapshot, finishedGoodsWorkbook } from '../../../server/erp-finished-goods-stock';
import { AssistantSensitiveReadError } from '../../../server/erp-assistant-sensitive-read';
import { WorkspaceReportError } from '../../../server/erp-assistant-workspace-data';
import { OperationalReportError } from '../../../server/erp-operational-registry';
import { AssistantGlobalReadError } from '../../../server/erp-assistant-global-read';

async function selectedFile(request: Request) {
  requireAssistantOrigin(request);
  const user = await requireSessionUser(request);
  if (!assistantAccountOpen(user.id)) throw new AssistantPrivateIssue('ACCESS_DENIED', 403);
  const params = new URL(request.url).searchParams;
  const keys = [...params.keys()];
  const id = assistantUuid(params.get('turn'));
  const index = params.get('report');
  const format = params.get('format');
  if (keys.length !== 3 || new Set(keys).size !== 3 || !id || !isAssistantReportIndex(index) || !isAssistantFileFormat(format)) {
    throw new AssistantPrivateIssue('INVALID_ARGUMENTS',400);
  }
  const fingerprint = await assistantAccessFingerprint(user);
  const saved = await readAssistantFile(user.id,id,Number(index),format,fingerprint);
  return { id,index:Number(index),format,saved };
}

function deliveryError(error: unknown) {
  if (error instanceof Error && 'code' in error && error.code === 'PDF_RENDER_BUSY') {
    const response = assistantPrivateError(new AssistantPrivateIssue('PDF_RENDER_BUSY',429));
    response.headers.set('Retry-After','3');
    return response;
  }
  if (error instanceof FinishedGoodsError || error instanceof WorkspaceReportError || error instanceof AssistantSensitiveReadError || error instanceof OperationalReportError || error instanceof AssistantGlobalReadError) {
    return assistantPrivateError(new AssistantPrivateIssue(error.code === 'DATA_CHANGED' ? 'SNAPSHOT_CHANGED' : error.code,error.status));
  }
  return assistantPrivateError(error);
}

export async function HEAD(request: Request) {
  try {
    const { saved,format } = await selectedFile(request);
    await loadAssistantReport(request, saved.access, format);
    if (format==='pdf') (await import('../../../server/erp-assistant-pdf')).assertAssistantPdfIdle();
    return new Response(null,{status:204,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
  } catch (error) {
    const failure = deliveryError(error);
    const body = await failure.json() as {error:{code:string}};
    failure.headers.set('X-BPA-Assistant-Error',body.error.code);
    return new Response(null,{status:failure.status,headers:failure.headers});
  }
}

export async function GET(request: Request) {
  try {
    const { id,index,format,saved } = await selectedFile(request);
    const spec = saved.access;
    let binary: Uint8Array<ArrayBuffer> | Blob;
    if (format === 'xlsx' && spec.kind === 'finished-goods-stock') {
      binary = new Uint8Array((await finishedGoodsWorkbook(request,spec)).bytes);
    } else {
      const report = await loadAssistantReport(request, spec, format);
      binary = format === 'pdf' ? await (await import('../../../server/erp-assistant-pdf')).renderAssistantReportPdf(report)
        : new Uint8Array(await assistantReportWorkbook(report));
    }
    if (spec.kind === 'finished-goods-stock') await authorizeFinishedGoodsSnapshot(request,spec,assistantOutputAction(format));
    else await loadAssistantReport(request, spec, format);
    const filename = assistantArtifactRef(id,index,saved,format).filename;
    return new Response(binary, { headers: {
      'Content-Type': assistantFileMime[format],
      'Content-Disposition': `attachment; filename="erp-report.${format}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'private, no-store, no-transform',
      Vary: 'Cookie',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    } });
  } catch (error) {
    return deliveryError(error);
  }
}
