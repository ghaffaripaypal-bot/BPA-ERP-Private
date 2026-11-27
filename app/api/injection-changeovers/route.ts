import { hasRolePermission, requireRolePermission, requireSessionUser } from '../../../db/auth';
import { getRuntimeD1 } from '../../../db/runtime-schema';
import { readInjectionChangeoverDefinitions, readInjectionChangeovers, saveInjectionChangeover } from '../../../db/injection-changeover.mjs';
import { injectionExecutorUserId, injectionWorkflowScopes, isInjectionExecutor } from '../../lib/injection-workflow-policy.mjs';

type SessionUser = Awaited<ReturnType<typeof requireSessionUser>>;
const headers = { 'Cache-Control': 'private, no-store' };

async function canRecord(db: D1Database, user: SessionUser) {
  return isInjectionExecutor(user)
    && await injectionExecutorUserId(db) === user.id
    && await hasRolePermission(user, 'injection-plan', 'record')
    && await hasRolePermission(user, injectionWorkflowScopes.execute, 'view');
}

function failure(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  const denied = (error as { code?: string } | undefined)?.code === 'ACCESS_OPERATION_DENIED';
  if (code === 'AUTH_REQUIRED') return Response.json({ error: 'ابتدا وارد حساب خود شوید.' }, { status: 401, headers });
  if (denied || code === 'ROLE_PERMISSION_DENIED') return Response.json({ error: 'مجوز این عملیات را ندارید.' }, { status: 403, headers });
  if (code === 'INJECTION_CHANGEOVER_INVALID' || error instanceof SyntaxError) {
    return Response.json({ error: 'دستگاه، قالب و هر دو زمان را به دقیقهٔ صحیح وارد کنید.' }, { status: 400, headers });
  }
  if (code === 'INJECTION_CHANGEOVER_CONFLICT') {
    return Response.json({ error: 'مرجع زمان یا تعریف دستگاه و قالب تغییر کرده است. فهرست را تازه کنید.' }, { status: 409, headers });
  }
  console.error('INJECTION_CHANGEOVER_FAILED', { kind: error instanceof Error ? error.name : 'unknown' });
  return Response.json({ error: 'دریافت یا ثبت زمان تعویض قالب انجام نشد.' }, { status: 500, headers });
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    await requireRolePermission(user, 'injection-plan', 'view');
    const db = getRuntimeD1();
    const [rows, definitions, allowed] = await Promise.all([
      readInjectionChangeovers(db),
      readInjectionChangeoverDefinitions(db),
      canRecord(db, user),
    ]);
    return Response.json({ rows, ...definitions, canRecord: allowed }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get('origin') !== new URL(request.url).origin || request.headers.get('sec-fetch-site') === 'cross-site') {
      return Response.json({ error: 'مبدأ درخواست معتبر نیست.' }, { status: 403, headers });
    }
    if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return Response.json({ error: 'نوع درخواست معتبر نیست.' }, { status: 415, headers });
    }
    const user = await requireSessionUser(request);
    await requireRolePermission(user, 'injection-plan', 'view');
    const db = getRuntimeD1();
    if (!await canRecord(db, user)) return failure(Error('ROLE_PERMISSION_DENIED'));
    const row = await saveInjectionChangeover(db, await request.json(), user);
    return Response.json({ row }, { status: 201, headers });
  } catch (error) {
    return failure(error);
  }
}
