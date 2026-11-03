import { evaluateNewPassword } from "../../../lib/password-policy.mjs";
import { adminSaveUser, hasRolePermission, requireSessionUser, newPasswordPolicyForUser, passwordPolicyErrorPayload } from "../../../../db/auth";
import { getRuntimeD1, runtimeSchemaErrorMessage } from "../../../../db/runtime-schema";

export async function GET(request: Request) {
  try {
    const user = await requireSessionUser(request); if (!await hasRolePermission(user, "admin:users", "view")) return Response.json({ error: "دسترسی مدیریت کاربران برای نقش شما فعال نیست." }, { status: 403 });
    const d1 = getRuntimeD1();
    const query = new URL(request.url).searchParams;
    if (query.get("passwordPolicy") === "1") {
      if (!await hasRolePermission(user, "admin:users", "edit")) return Response.json({ error: "دسترسی ویرایش کاربران فعال نیست." }, { status: 403 });
      const id = String(query.get("id") || "");
      const previous = id ? await d1.prepare("SELECT id, display_name as displayName, role_title as roleTitle FROM factory_users WHERE id=?").bind(id).first<{id:string;displayName:string;roleTitle:string}>() : null;
      if (id && !previous) return Response.json({ error: "کاربر پیدا نشد." }, { status: 404 });
      const target = { id: previous?.id || `usr-${crypto.randomUUID().slice(0,10)}`, displayName: previous?.displayName || "", roleTitle: String(query.get("roleTitle") ?? previous?.roleTitle ?? "").trim() };
      if (!target.roleTitle) return Response.json({ error: "نقش الزامی است." }, { status: 400 });
      const authority = await newPasswordPolicyForUser(target);
      return Response.json({ passwordPolicy: { minLength: evaluateNewPassword("", { authority }).minLength } }, { headers: { "Cache-Control": "no-store" } });
    }
    const users = await d1.prepare("SELECT id, username, display_name as displayName, role_title as roleTitle, email, mobile, is_active as isActive, 0 as mustChangePin FROM factory_users ORDER BY rowid").all();
    return Response.json({ users: users.results });
  } catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403}); return Response.json({ error: runtimeSchemaErrorMessage(error, "دریافت کاربران انجام نشد.") }, { status: 500 }); }
}
export async function POST(request: Request) {
  try { const user = await requireSessionUser(request); const payload = await request.json() as Record<string, unknown>; const result = await adminSaveUser(user, payload); return Response.json({ users: result.results }); }
  catch (error) {if((error as {code?:string})?.code==='ACCESS_OPERATION_DENIED')return Response.json({error:'سطح دسترسی این عملیات فعال نیست.'},{status:403}); const policy = passwordPolicyErrorPayload(error); if (policy) return Response.json({ error: `رمز جدید باید حداقل ${policy.minLength} نویسه باشد و شرایط رمز امن را داشته باشد.`, ...policy }, { status: 400 }); const code = error instanceof Error ? error.message : ""; const messages: Record<string,string> = { USER_NOT_FOUND:"کاربر پیدا نشد.", USERNAME_INVALID:"نام کاربری باید ۳ تا ۳۲ نویسه انگلیسی، عدد، نقطه یا خط تیره باشد.", USERNAME_TAKEN:"این نام کاربری قبلاً استفاده شده است.", EMAIL_INVALID:"ایمیل معتبر نیست.", EMAIL_TAKEN:"این ایمیل قبلاً استفاده شده است.", MOBILE_INVALID:"شماره موبایل معتبر نیست.", MOBILE_TAKEN:"این شماره موبایل برای حساب دیگری ثبت شده است.", FORBIDDEN:"دسترسی ویرایش کاربران برای نقش شما فعال نیست.", USER_FIELDS_REQUIRED:"نام، نام کاربری و نقش الزامی است.", PIN_SHORT:"رمز ورود باید حداقل ۶ رقم باشد.", PIN_REQUIRED:"برای کاربر جدید رمز ورود اولیه الزامی است.", CANNOT_DISABLE_SELF:"نمی توانید حساب خودتان را غیرفعال کنید." }; return Response.json({ error: messages[code] || "ذخیره کاربر انجام نشد." }, { status: code === "FORBIDDEN" ? 403 : 400 }); }
}
