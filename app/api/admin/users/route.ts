import { adminSaveUser, hasRolePermission, requireSessionUser } from "../../../../db/auth";
import { getRuntimeD1 } from "../../../../db/runtime-schema";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request); if (!await hasRolePermission(user, "admin:users", "view")) return Response.json({ error: "دسترسی مدیریت کاربران برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = getRuntimeD1(); const users = await d1.prepare("SELECT id, username, display_name as displayName, role_title as roleTitle, email, mobile, is_active as isActive, must_change_pin as mustChangePin FROM factory_users ORDER BY rowid").all();
    return Response.json({ users: users.results });
  } catch { return Response.json({ error: "دریافت کاربران انجام نشد." }, { status: 500 }); }
}
export async function POST(request: Request) {
  try { const user = await requireSessionUser(request); const payload = await request.json() as Record<string, unknown>; const result = await adminSaveUser(user, payload); return Response.json({ users: result.results }); }
  catch (error) { const code = error instanceof Error ? error.message : ""; const messages: Record<string,string> = { USER_NOT_FOUND:"کاربر پیدا نشد.", USERNAME_INVALID:"نام کاربری باید ۳ تا ۳۲ نویسه انگلیسی، عدد، نقطه یا خط تیره باشد.", USERNAME_TAKEN:"این نام کاربری قبلاً استفاده شده است.", EMAIL_INVALID:"ایمیل معتبر نیست.", EMAIL_TAKEN:"این ایمیل قبلاً استفاده شده است.", MOBILE_INVALID:"شماره موبایل معتبر نیست.", MOBILE_TAKEN:"این شماره موبایل برای حساب دیگری ثبت شده است.", FORBIDDEN:"دسترسی ویرایش کاربران برای نقش شما فعال نیست.", USER_FIELDS_REQUIRED:"نام، نام کاربری و نقش الزامی است.", PIN_SHORT:"رمز ورود باید حداقل ۶ رقم باشد.", PIN_REQUIRED:"برای کاربر جدید رمز ورود اولیه الزامی است.", CANNOT_DISABLE_SELF:"نمی توانید حساب خودتان را غیرفعال کنید." }; return Response.json({ error: messages[code] || "ذخیره کاربر انجام نشد." }, { status: code === "FORBIDDEN" ? 403 : 400 }); }
}
