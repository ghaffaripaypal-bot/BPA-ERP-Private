import { adminSaveUser, hasRolePermission, requireSessionUser } from "../../../../db/auth";
import { getRuntimeD1, runtimeSchemaErrorMessage } from "../../../../db/runtime-schema";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request); if (!await hasRolePermission(user, "admin", "view")) return Response.json({ error: "دسترسی مدیریت کاربران برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = getRuntimeD1(); const users = await d1.prepare("SELECT id, username, display_name as displayName, role_title as roleTitle, email, is_active as isActive, must_change_pin as mustChangePin FROM factory_users ORDER BY rowid").all();
    return Response.json({ users: users.results });
  } catch (error) { return Response.json({ error: runtimeSchemaErrorMessage(error, "دریافت کاربران انجام نشد.") }, { status: 500 }); }
}
export async function POST(request: Request) {
  try { const user = await requireSessionUser(request); const payload = await request.json() as Record<string, unknown>; const result = await adminSaveUser(user, payload); return Response.json({ users: result.results }); }
  catch (error) { const code = error instanceof Error ? error.message : ""; const messages: Record<string,string> = { FORBIDDEN:"دسترسی ویرایش کاربران برای نقش شما فعال نیست.", USER_FIELDS_REQUIRED:"نام، نام کاربری و نقش الزامی است.", PIN_SHORT:"رمز ورود باید حداقل ۶ رقم باشد.", PIN_REQUIRED:"برای کاربر جدید رمز ورود اولیه الزامی است.", CANNOT_DISABLE_SELF:"نمی توانید حساب خودتان را غیرفعال کنید." }; return Response.json({ error: messages[code] || "ذخیره کاربر انجام نشد." }, { status: code === "FORBIDDEN" ? 403 : 400 }); }
}
