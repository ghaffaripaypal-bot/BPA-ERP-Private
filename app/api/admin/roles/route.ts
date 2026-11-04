import { createRoleAccess, listRoleAccess, requireSessionUser, RolePermission, saveRoleAccess } from "../../../../db/auth";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    return Response.json(await listRoleAccess(user));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message = error instanceof Error ? error.message : "دریافت سطح دسترسی نقش‌ها انجام نشد.";
    return Response.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : message === "FORBIDDEN" ? 403 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireSessionUser(request);
    const payload = await request.json() as { action?: string; roleTitle?: string; permissions?: RolePermission[] };
    if (payload.action && !["create-role", "save-permissions"].includes(payload.action)) return Response.json({ error: "عملیات نقش معتبر نیست." }, { status: 400 });
    // v0.19.45 and v0.19.46 sent no action and [] when creating a role.
    if (payload.action === "create-role" || (!payload.action && Array.isArray(payload.permissions) && payload.permissions.length === 0)) {
      return Response.json(await createRoleAccess(user, String(payload.roleTitle ?? "")));
    }
    if (!Array.isArray(payload.permissions)) return Response.json({ error: "فهرست دسترسی‌ها ارسال نشده است." }, { status: 400 });
    return Response.json(await saveRoleAccess(user, String(payload.roleTitle ?? ""), payload.permissions));
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const message = error instanceof Error ? error.message : "ذخیره سطح دسترسی نقش انجام نشد.";
    return Response.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : message === "FORBIDDEN" ? 403 : 400 });
  }
}
