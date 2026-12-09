import { requireSessionUser } from '../../../db/auth';
import { getRuntimeD1 } from '../../../db/runtime-schema';
import {
  canCreateExitPermit,
  canManagementExitPermit,
  canSecurityExitPermit,
  canWarehouseExitPermit,
} from '../../lib/exit-permits-access.mjs';
import {
  createExitPermit,
  listExitPermits,
  managementApproveExitPermit,
  managementRejectExitPermit,
  readExitPermit,
  recordExitPermitReturn,
  recordGateExit,
  securityApproveExitPermit,
  securityRejectExitPermit,
  warehouseApproveExitPermit,
  warehouseRejectExitPermit,
} from '../../lib/exit-permits.mjs';
import { beginOperation, operationErrorResponse } from '../../lib/operation-guard.mjs';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

const ACTIONS = new Set([
  'create',
  'warehouse-approve',
  'warehouse-reject',
  'security-approve',
  'security-reject',
  'management-approve',
  'management-reject',
  'gate-exit',
  'record-return',
]);

function errorResponse(error: unknown) {
  if ((error as { code?: string })?.code === 'ACCESS_OPERATION_DENIED') {
    return Response.json({ error: 'سطح دسترسی این عملیات فعال نیست.' }, { status: 403 });
  }
  if (error instanceof Error && error.message === 'AUTH_REQUIRED') {
    return Response.json({ error: 'ابتدا وارد سامانه شوید.' }, { status: 401 });
  }
  return operationErrorResponse(error) ?? Response.json({ error: 'دریافت یا ثبت مجوز خروج انجام نشد.' }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const actor = await requireSessionUser(request);
    const db = getRuntimeD1();
    const query = new URL(request.url).searchParams;
    const today = query.get('today') || undefined;
    if (query.has('id')) {
      return Response.json(await readExitPermit(db, actor, query.get('id') || '', { today }), {
        headers: privateHeaders,
      });
    }
    const status = query.get('status') || '';
    const report = query.get('report') || '';
    const includeStock = query.get('includeStock') === '1';
    return Response.json(
      await listExitPermits(db, actor, { status, report, includeStock, today }),
      { headers: privateHeaders }
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireSessionUser(request);
    const db = getRuntimeD1();
    const payload = (await request.json()) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return Response.json({ error: 'درخواست معتبر نیست.' }, { status: 400 });
    }
    const action = payload.action === undefined ? 'create' : String(payload.action);
    if (!ACTIONS.has(action)) {
      return Response.json({ error: 'عملیات مجوز خروج معتبر نیست.' }, { status: 400 });
    }
    const allowed =
      action === 'create'
        ? canCreateExitPermit(actor)
        : action === 'warehouse-approve' || action === 'warehouse-reject' || action === 'record-return'
        ? canWarehouseExitPermit(actor)
        : action === 'security-approve' || action === 'security-reject' || action === 'gate-exit'
        ? canSecurityExitPermit(actor)
        : canManagementExitPermit(actor);
    if (!allowed) {
      return Response.json({ error: 'سطح دسترسی این مرحله از مجوز خروج برای نقش شما فعال نیست.' }, { status: 403 });
    }
    const operation = await beginOperation(db, request, actor.id, `exit-permit:${action}`, payload);
    const respond = async ({ id }: { id: string }) => {
      const detail = await readExitPermit(db, actor, id);
      return Response.json(
        { id, permit: detail.permit, history: detail.history },
        { status: action === 'create' ? 201 : 200, headers: privateHeaders }
      );
    };
    return await operation.run(async () => {
      let result: { id: string; statements: D1PreparedStatement[] };
      if (action === 'create') result = await createExitPermit(db, actor, payload);
      else if (action === 'warehouse-approve') result = await warehouseApproveExitPermit(db, actor, payload);
      else if (action === 'warehouse-reject') result = await warehouseRejectExitPermit(db, actor, payload);
      else if (action === 'security-approve') result = await securityApproveExitPermit(db, actor, payload);
      else if (action === 'security-reject') result = await securityRejectExitPermit(db, actor, payload);
      else if (action === 'management-approve') result = await managementApproveExitPermit(db, actor, payload);
      else if (action === 'management-reject') result = await managementRejectExitPermit(db, actor, payload);
      else if (action === 'gate-exit') result = await recordGateExit(db, actor, payload);
      else result = await recordExitPermitReturn(db, actor, payload);
      await operation.commit(result.statements, { id: result.id });
      return respond({ id: result.id });
    }, respond);
  } catch (error) {
    return errorResponse(error);
  }
}
