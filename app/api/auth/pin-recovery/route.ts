import { env } from "cloudflare:workers";
import { requestPinRecovery, resetPinWithSmsCode } from "../../../../db/auth";

type SmsEnv = { IP_PANEL_API_TOKEN?: string; IP_PANEL_SENDER?: string };

async function sendResetSms(mobile: string, code: string) {
  const settings = env as unknown as SmsEnv;
  if (!settings.IP_PANEL_API_TOKEN || !settings.IP_PANEL_SENDER) throw new Error("SMS_NOT_CONFIGURED");
  const receiver = mobile.replace(/^0/, "+98");
  const response = await fetch("https://edge.ippanel.com/v1/api/send", { method: "POST", headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN }, body: JSON.stringify({ sending_type: "webservice", from_number: settings.IP_PANEL_SENDER, message: `BPA ERP\nکد بازیابی PIN: ${code}\nاین کد تا ۵ دقیقه معتبر است.`, params: { recipients: [receiver] } }) });
  if (!response.ok) throw new Error("SMS_DELIVERY_FAILED");
}

export async function POST(request: Request) {
  const payload = await request.json() as Record<string, unknown>;
  const action = String(payload.action || "request");
  if (action === "request") {
    try { const result = await requestPinRecovery(String(payload.identity || ""), String(payload.contact || "")); if (result.mobile && result.code) await sendResetSms(result.mobile, result.code); return Response.json({ accepted: true, message: "اگر اطلاعات با حساب شما منطبق باشد، کد بازیابی پیامک شد." }); }
    catch (error) { const message = error instanceof Error && error.message === "SMS_NOT_CONFIGURED" ? "سرویس پیامک هنوز تنظیم نشده است." : error instanceof Error && error.message === "RESET_RATE_LIMITED" ? "لطفاً یک دقیقه دیگر دوباره تلاش کنید." : "ارسال کد بازیابی انجام نشد."; return Response.json({ error: message }, { status: 400 }); }
  }
  try {
    if (action !== "reset") return Response.json({ error: "عملیات معتبر نیست." }, { status: 400 });
    return Response.json(await resetPinWithSmsCode(String(payload.identity || ""), String(payload.code || ""), String(payload.newPin || "")));
  } catch (error) {
    const message = error instanceof Error && error.message === "PIN_SHORT" ? "PIN جدید حداقل ۶ رقم باشد." : "کد بازیابی نادرست یا منقضی شده است.";
    return Response.json({ error: message }, { status: 400 });
  }
}
