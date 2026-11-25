import { requireSessionUser } from '../../../../db/auth';
import { getRuntimeD1 } from '../../../../db/runtime-schema';
import { sessionCookieId } from '../../../../db/session-management.mjs';
import { listNativePushCandidates } from '../../../../db/android-push';
import { resolveNativeEvent, validNativeId } from '../../../../db/android-push-store.mjs';

function response(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const eventId = new URL(request.url).searchParams.get('eventId');
    if (!validNativeId(eventId)) return response({ code: 'NOT_FOUND' }, 404);
    // An already delivered notification remains actionable after the inbox is read.
    const target = await resolveNativeEvent(getRuntimeD1(), eventId, user.id,
      (userId: string, options?: { selfTest?: boolean }) => listNativePushCandidates(userId, { includeRead: true, ...options }),
      Date.now(), sessionCookieId(request));
    return target ? response({ target }) : response({ code: 'NOT_FOUND' }, 404);
  } catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') return response({ code: 'AUTH_REQUIRED' }, 401);
    if ((error as {code?:string})?.code === 'ACCESS_OPERATION_DENIED') return response({ code: 'NOT_FOUND' }, 404);
    return response({ code: 'NATIVE_PUSH_UNAVAILABLE' }, 503);
  }
}
