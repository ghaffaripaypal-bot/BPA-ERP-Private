import { listUsers } from "../../../db/auth";
import { hasRolePermission, requireSessionUser } from "../../../db/auth";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request);
    if (!await hasRolePermission(user, "admin:users", "view")) return Response.json({ error: "دسترسی مشاهده کاربران برای نقش شما فعال نیست." }, { status: 403 });
    return Response.json({ users: await listUsers() });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403});
    const status = error instanceof Error && error.message === "AUTH_REQUIRED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "ابتدا وارد سامانه شوید." : error instanceof Error ? error.message : "خطا در دریافت کاربران" }, { status });
  }
}
