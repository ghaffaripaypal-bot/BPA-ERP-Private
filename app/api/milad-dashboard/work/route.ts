import { getRuntimeD1 } from '../../../../db/runtime-schema';
import { hasRolePermission, requireSessionUser } from '../../../../db/auth';
import { ownerAccountId } from '../../../lib/factory-hr-approval.mjs';
import { loadMiladDashboardWork } from '../../../lib/milad-dashboard-work.mjs';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (user.id !== ownerAccountId) return Response.json({ error: 'این کارتابل برای حساب شما فعال نیست.' }, { status: 403, headers });
    const db = getRuntimeD1();
    const access = new Map<string, Promise<boolean>>();
    const can = (scope: string, action: 'view' | 'record' | 'approve' = 'view') => {
      const key = scope + ':' + action;
      if (!access.has(key)) access.set(key, hasRolePermission(user, scope, action));
      return access.get(key)!;
    };
    return Response.json(await loadMiladDashboardWork(db, user, can), { headers });
  } catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') return Response.json({ error: 'ابتدا وارد سامانه شوید.' }, { status: 401, headers });
    if ((error as {code?: string})?.code === 'ACCESS_OPERATION_DENIED') return Response.json({ error: 'سطح دسترسی این عملیات فعال نیست.' }, { status: 403, headers });
    return Response.json({ error: 'دریافت کارتابل شخصی انجام نشد.' }, { status: 500, headers });
  }
}
