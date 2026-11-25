import { env } from 'cloudflare:workers';
import { getRuntimeD1 } from '../../../../db/runtime-schema';
import { requireSessionUser } from '../../../../db/auth';
import { sessionCookieId } from '../../../../db/session-management.mjs';
import { canUseNativeSelfTest, listNativePushCandidates } from '../../../../db/android-push';
import { nativeCategoryPreferences, saveNativeCategoryChoices } from '../../../../db/android-push-category-preferences';
import { nativeDevice, removeNativeDevice, renewNativeDevice, saveNativeDevice, validNativeId, validNativeToken } from '../../../../db/android-push-store.mjs';

function response(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
function configured() {
  return (env as unknown as Record<string,string>).BPA_ANDROID_PUSH_ENABLED === '1';
}
function failure(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message === 'AUTH_REQUIRED') return response({ code: 'AUTH_REQUIRED' }, 401);
  if ((error as {code?:string})?.code === 'ACCESS_OPERATION_DENIED') return response({ code: 'FORBIDDEN' }, 403);
  if (message.includes('UNIQUE constraint failed')) return response({ code: 'DEVICE_TOKEN_IN_USE' }, 409);
  return response({ code: 'NATIVE_PUSH_UNAVAILABLE' }, 503);
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!configured()) return response({ configured: false, registered: false });
    const installationId = new URL(request.url).searchParams.get('installationId');
    if (installationId !== null && !validNativeId(installationId)) return response({ code: 'INVALID_DEVICE' }, 400);
    const device = installationId
      ? await nativeDevice(getRuntimeD1(), installationId, user.id, sessionCookieId(request))
      : null;
    return response({ configured: true, registered: Boolean(device), bindingId: device?.id, canSelfTest: canUseNativeSelfTest(user),
      categoryPreferences: await nativeCategoryPreferences(getRuntimeD1(), user.id) });
  } catch (error) { return failure(error); }
}

async function update(request: Request, revoke: boolean) {
  try {
    const user = await requireSessionUser(request);
    const sessionId = sessionCookieId(request);
    if (request.headers.get('origin') !== new URL(request.url).origin) return response({ code: 'ORIGIN_REQUIRED' }, 403);
    let input;
    try {
      const raw = await request.text();
      if (raw.length > 8192) return response({ code: 'PAYLOAD_TOO_LARGE' }, 413);
      input = JSON.parse(raw);
    } catch { return response({ code: 'INVALID_DEVICE' }, 400); }
    if (!revoke && input?.categoryPreferences !== undefined) {
      if (!configured()) return response({ code:'NATIVE_PUSH_DISABLED' },503);
      const db = getRuntimeD1();
      if (!await saveNativeCategoryChoices(db, user.id, input.categoryPreferences)) return response({ code:'INVALID_PREFERENCES' },400);
      return response({ configured:true, categoryPreferences:await nativeCategoryPreferences(db,user.id) });
    }
    const installationId = input?.installationId;
    if (!validNativeId(installationId)) return response({ code: 'INVALID_DEVICE' }, 400);
    if (!configured()) return response({ code: 'NATIVE_PUSH_DISABLED' }, 503);
    const db = getRuntimeD1();
    if (revoke) {
      await removeNativeDevice(db, installationId, user.id, sessionId);
      return response({ configured: true, registered: false });
    }
    if (!validNativeToken(input.token)) return response({ code: 'INVALID_DEVICE' }, 400);
    const enrollment = { installationId, token: input.token, userId: user.id, sessionId };
    const device = input.enable === true
      ? await saveNativeDevice(db, { ...enrollment, baseline: await listNativePushCandidates(user.id) })
      : await renewNativeDevice(db, enrollment);
    return response({ configured: true, registered: Boolean(device), bindingId: device?.id });
  } catch (error) { return failure(error); }
}

export const POST = (request: Request) => update(request, false);
export const DELETE = (request: Request) => update(request, true);
