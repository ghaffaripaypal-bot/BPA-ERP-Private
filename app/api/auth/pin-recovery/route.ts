import { env } from "cloudflare:workers";
import { requestPinRecovery, resetPinWithSmsCode } from "../../../../db/auth";

type SmsEnv = { IP_PANEL_API_TOKEN?: string; IP_PANEL_SENDER?: string; IP_PANEL_PATTERN_CODE?: string };

async function sendResetSms(mobile: string, code: string) {
  const settings = env as unknown as SmsEnv;
  if (!settings.IP_PANEL_API_TOKEN || !settings.IP_PANEL_SENDER || !settings.IP_PANEL_PATTERN_CODE) throw new Error("SMS_NOT_CONFIGURED");
  const receiver = mobile.replace(/^0/, "+98");
  const sender = settings.IP_PANEL_SENDER.startsWith("+") ? settings.IP_PANEL_SENDER : `+98${settings.IP_PANEL_SENDER.replace(/^0/, "")}`;
  const edgeBody = JSON.stringify({ sending_type: "pattern", from_number: sender, code: settings.IP_PANEL_PATTERN_CODE, recipients: [receiver], params: { code } });
  const attempts = [
    { provider: "edge-https", endpoint: "https://edge.ippanel.com/v1/api/send", headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN }, body: edgeBody },
    { provider: "edge-https-retry", endpoint: "https://edge.ippanel.com/v1/api/send", headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN }, body: edgeBody },
    { provider: "edge-http", endpoint: "http://edge.ippanel.com/v1/api/send", headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN }, body: edgeBody },
    { provider: "api2", endpoint: "https://api2.ippanel.com/api/v1/sms/pattern/normal/send", headers: { "Content-Type": "application/json", Apikey: settings.IP_PANEL_API_TOKEN }, body: JSON.stringify({ code: settings.IP_PANEL_PATTERN_CODE, sender, recipient: receiver, variable: { code } }) },
  ];
  for (const [attempt, request] of attempts.entries()) {
    const response = await fetch(request.endpoint, { method: "POST", headers: request.headers, body: request.body });
    const responseText = await response.text();
    if (response.ok) return;
    console.error("IPPANEL_SEND_FAILED", { attempt: attempt + 1, provider: request.provider, status: response.status, response: responseText.slice(0, 1000) });
    if (![502, 503, 504].includes(response.status) || attempt === attempts.length - 1) throw new Error(`SMS_DELIVERY_FAILED:${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
  }
}

export async function POST(request: Request) {
  const payload = await request.json() as Record<string, unknown>;
  const action = String(payload.action || "request");
  if (action === "request") {
    try { const result = await requestPinRecovery(String(payload.identity || ""), String(payload.contact || "")); if (result.mobile && result.code) await sendResetSms(result.mobile, result.code); return Response.json({ accepted: true, message: "اگر اطلاعات با حساب شما منطبق باشد، کد بازیابی پیامک شد." }); }
    catch (error) { console.error("PIN_RECOVERY_REQUEST_FAILED", error); const message = error instanceof Error && error.message === "SMS_NOT_CONFIGURED" ? "سرویس پیامک هنوز تنظیم نشده است." : error instanceof Error && error.message === "RESET_RATE_LIMITED" ? "لطفاً یک دقیقه دیگر دوباره تلاش کنید." : "ارسال کد بازیابی انجام نشد."; return Response.json({ error: message }, { status: 400 }); }
  }
  try {
    if (action !== "reset") return Response.json({ error: "عملیات معتبر نیست." }, { status: 400 });
    return Response.json(await resetPinWithSmsCode(String(payload.identity || ""), String(payload.code || ""), String(payload.newPin || "")));
  } catch (error) {
    const message = error instanceof Error && error.message === "PIN_SHORT" ? "PIN جدید حداقل ۶ رقم باشد." : "کد بازیابی نادرست یا منقضی شده است.";
    return Response.json({ error: message }, { status: 400 });
  }
}
