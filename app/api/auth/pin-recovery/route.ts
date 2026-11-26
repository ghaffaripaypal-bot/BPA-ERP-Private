import { requestPinRecovery, resetPinWithSmsCode, passwordPolicyErrorPayload } from "../../../../db/auth";

import {sendLoginCodeSms} from "../../../../db/login-sms";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ error: "مبدأ درخواست معتبر نیست." }, { status: 403 });
  }
  const payload = await request.json() as Record<string, unknown>;
  const action = String(payload.action || "request");
  if (action === "request") {
    try { const result = await requestPinRecovery(String(payload.identity || ""), String(payload.contact || "")); if (!result.accepted || !result.mobile || !result.code) return Response.json({ error: "نام کاربری و شماره موبایل با اطلاعات حساب مطابقت ندارد." }, { status: 400 }); await sendLoginCodeSms(result.mobile, result.code); return Response.json({ accepted: true, message: "کد بازیابی با موفقیت به شماره موبایل ثبت‌شده پیامک شد." }); }
    catch (error) { console.error("PIN_RECOVERY_REQUEST_FAILED", error); const message = error instanceof Error && error.message === "SMS_NOT_CONFIGURED" ? "سرویس پیامک هنوز تنظیم نشده است." : error instanceof Error && error.message === "RESET_RATE_LIMITED" ? "لطفاً یک دقیقه دیگر دوباره تلاش کنید." : "ارسال کد بازیابی انجام نشد."; return Response.json({ error: message }, { status: 400 }); }
  }
  try {
    if (action !== "reset") return Response.json({ error: "عملیات معتبر نیست." }, { status: 400 });
    await resetPinWithSmsCode(String(payload.identity || ""), String(payload.code || ""), String(payload.newPin || ""));
    return Response.json({ reset: true, message: "رمز با موفقیت تغییر کرد؛ اکنون با رمز جدید وارد شوید." });
  } catch (error) {
    const policy = passwordPolicyErrorPayload(error);
    if (policy) return Response.json({ error: `رمز جدید باید حداقل ${policy.minLength} نویسه باشد و شرایط رمز امن را داشته باشد.`, ...policy }, { status: 400 });
    const message = error instanceof Error && error.message === "PIN_SHORT" ? "رمز ورود جدید حداقل ۶ رقم باشد." : "کد بازیابی نادرست یا منقضی شده است.";
    return Response.json({ error: message }, { status: 400 });
  }
}
