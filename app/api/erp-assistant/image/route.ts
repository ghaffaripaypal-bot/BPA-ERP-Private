import { assistantChatAvailable } from '../../../server/erp-assistant-runtime';
import { requireSessionUser } from '../../../../db/auth';
import { readAssistantImage, uploadAssistantImage } from '../../../server/erp-assistant-images';
import { AssistantPrivateIssue, assistantPrivateError, assistantPrivateJson, assistantUuid, requireAssistantOrigin } from '../../../server/erp-assistant-private-http';

export async function GET(request: Request) {
  try {
    requireAssistantOrigin(request);
    const user = await requireSessionUser(request);
    const params = new URL(request.url).searchParams;
    const id = assistantUuid(params.get('imageId'));
    if (!id || [...params].length !== 1) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
    const image = await readAssistantImage(user.id, id);
    if (!image) throw new AssistantPrivateIssue('IMAGE_NOT_FOUND', 404);
    const disposition = image.filename
      ? "attachment; filename*=UTF-8''" + encodeURIComponent(image.filename).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16))
      : 'inline';
    return new Response(image.bytes, { headers: {
      'Content-Type': image.contentType, 'Content-Disposition': disposition,
      'Cache-Control': 'private, no-store', 'Vary': 'Cookie', 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'none'; sandbox",
    } });
  } catch (error) {
    return assistantPrivateError(error);
  }
}

export async function POST(request: Request) {
  try {
    requireAssistantOrigin(request, true);
    const user = await requireSessionUser(request);
    if (!assistantChatAvailable()) {
      throw new AssistantPrivateIssue('ASSISTANT_UNAVAILABLE', 503);
    }
    if (new URL(request.url).search) throw new AssistantPrivateIssue('INVALID_ARGUMENTS', 400);
    return assistantPrivateJson({ image: await uploadAssistantImage(user.id, request) }, 201);
  } catch (error) {
    return assistantPrivateError(error);
  }
}
