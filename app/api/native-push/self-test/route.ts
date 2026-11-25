import { env } from 'cloudflare:workers';
import { requireSessionUser } from '../../../../db/auth';
import { canUseNativeSelfTest, listNativePushCandidates } from '../../../../db/android-push';
import { nativeDevice, queueNativeSelfTest, validNativeId } from '../../../../db/android-push-store.mjs';
import { getRuntimeD1 } from '../../../../db/runtime-schema';
import { sessionCookieId } from '../../../../db/session-management.mjs';

function response(body: object, status: number) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!canUseNativeSelfTest(user) || request.headers.get('origin') !== new URL(request.url).origin) {
      return response({ code: 'FORBIDDEN' }, 403);
    }
    if ((env as unknown as Record<string, string>).BPA_ANDROID_PUSH_ENABLED !== '1') {
      return response({ code: 'NATIVE_PUSH_DISABLED' }, 503);
    }
    const body = await request.text();
    if (body.length > 256) return response({ code: 'INVALID_DEVICE' }, 400);
    let installationId;
    try { ({ installationId } = JSON.parse(body)); }
    catch { return response({ code: 'INVALID_DEVICE' }, 400); }
    if (!validNativeId(installationId)) return response({ code: 'INVALID_DEVICE' }, 400);

    const db = getRuntimeD1();
    const sessionId = sessionCookieId(request);
    if (!await nativeDevice(db, installationId, user.id, sessionId)) {
      return response({ code: 'UNREGISTERED_DEVICE' }, 409);
    }
    const notices = await listNativePushCandidates(user.id, { selfTest: true });
    if (!notices.length) return response({ code: 'NO_ELIGIBLE_NOTICE' }, 409);
    const event = await queueNativeSelfTest(db, { installationId, userId: user.id, sessionId, notices });
    return event ? response({ eventId: event.id }, 202) : response({ code: 'SELF_TEST_UNAVAILABLE' }, 409);
  } catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') return response({ code: 'AUTH_REQUIRED' }, 401);
    if ((error as { code?: string })?.code === 'ACCESS_OPERATION_DENIED') return response({ code: 'FORBIDDEN' }, 403);
    return response({ code: 'NATIVE_PUSH_UNAVAILABLE' }, 503);
  }
}
