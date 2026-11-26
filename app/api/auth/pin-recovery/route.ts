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
    const message = "اگر اطلاعات با حساب فعال یکی باشد، کد بازیابی به شماره ثبت‌شده پیامک می‌شود.";
    try {
      const result = await requestPinRecovery(String(payload.identity || ""), String(payload.contact || ""));
      if (result.accepted && result.mobile && result.code) await sendLoginCodeSms(result.mobile, result.code);
    } catch (error) {
      console.error("PIN_RECOVERY_REQUEST_FAILED", error);
    }
    return Response.json({ accepted: true, message });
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
