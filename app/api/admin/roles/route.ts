import { listRoleAccess, requireSessionUser, RolePermission, saveRoleAccess } from "../../../../db/auth";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    return Response.json(await listRoleAccess(user));
  } catch (error) {
    const message = error instanceof Error ? error.message : "دریافت سطح دسترسی نقش‌ها انجام نشد.";
    return Response.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : message === "FORBIDDEN" ? 403 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as { roleTitle?: string; permissions?: RolePermission[] };
    return Response.json(await saveRoleAccess(user, String(payload.roleTitle ?? ""), Array.isArray(payload.permissions) ? payload.permissions : []));
  } catch (error) {
    const message = error instanceof Error ? error.message : "ذخیره سطح دسترسی نقش انجام نشد.";
    return Response.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : message === "FORBIDDEN" ? 403 : 400 });
  }
}
