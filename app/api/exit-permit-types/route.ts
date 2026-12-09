import { hasRolePermission, requireSessionUser } from '../../../db/auth';
import { getRuntimeD1 } from '../../../db/runtime-schema';
import {
  deleteExitPermitType,
  listExitPermitTypes,
  saveExitPermitType,
  setExitPermitTypeActive,
} from '../../lib/exit-permit-types.mjs';
import { operationErrorResponse } from '../../lib/operation-guard.mjs';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

function errorResponse(error: unknown) {
  if ((error as { code?: string })?.code === 'ACCESS_OPERATION_DENIED') {
    return Response.json({ error: 'سطح دسترسی این عملیات فعال نیست.' }, { status: 403 });
  }
  if (error instanceof Error && error.message === 'AUTH_REQUIRED') {
    return Response.json({ error: 'ابتدا وارد سامانه شوید.' }, { status: 401 });
  }
  return operationErrorResponse(error) ?? Response.json({ error: 'عملیات انواع مجوز خروج انجام نشد.' }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const db = getRuntimeD1();
    const activeOnly = new URL(request.url).searchParams.get('activeOnly') === '1';
    const types = await listExitPermitTypes(db, { activeOnly });
    const canCreate = await hasRolePermission(user, 'master-definitions', 'record');
    const canEdit = await hasRolePermission(user, 'master-definitions', 'edit');
    const canDelete = await hasRolePermission(user, 'master-definitions', 'delete');
    return Response.json(
      { types, permissions: { canCreate, canEdit, canDelete, canManage: canEdit } },
      { headers: privateHeaders }
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const db = getRuntimeD1();
    const payload = (await request.json()) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return Response.json({ error: 'درخواست معتبر نیست.' }, { status: 400 });
    }
    const action = String(payload.action || '').trim();
    const requiredAction =
      action === 'save' && !payload.id
        ? 'record'
        : action === 'delete'
        ? 'delete'
        : 'edit';
    if (!(await hasRolePermission(user, 'master-definitions', requiredAction))) {
      return Response.json({ error: 'اجازه تغییر انواع مجوز خروج در تعاریف پایه برای نقش شما فعال نیست.' }, { status: 403 });
    }
    if (action === 'save') {
      const id = await saveExitPermitType(db, user, payload);
      return Response.json({ id, types: await listExitPermitTypes(db) }, { headers: privateHeaders });
    }
    if (action === 'set-active') {
      await setExitPermitTypeActive(db, user, String(payload.id || ''), Boolean(payload.isActive));
      return Response.json({ types: await listExitPermitTypes(db) }, { headers: privateHeaders });
    }
    if (action === 'delete') {
      await deleteExitPermitType(db, user, String(payload.id || ''));
      return Response.json({ types: await listExitPermitTypes(db) }, { headers: privateHeaders });
    }
    return Response.json({ error: 'عملیات ناشناخته است.' }, { status: 400 });
  } catch (error) {
    return errorResponse(error);
  }
}
