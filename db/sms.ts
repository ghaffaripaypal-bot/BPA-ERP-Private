import { env } from "cloudflare:workers";

type SmsSettings = {
  SMS_RELAY_URL?: string;
  SMS_RELAY_SECRET?: string;
  IP_PANEL_API_TOKEN?: string;
  IP_PANEL_SENDER?: string;
};

function e164Iran(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("98")) return `+${digits}`;
  if (digits.startsWith("0")) return `+98${digits.slice(1)}`;
  return `+98${digits}`;
}

async function sendIpPanelWebservice(settings: SmsSettings, mobile: string, message: string) {
  if (!settings.IP_PANEL_API_TOKEN || !settings.IP_PANEL_SENDER) return { sent: false, reason: "webservice_not_configured" };
  const response = await fetch("https://edge.ippanel.com/v1/api/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN },
    body: JSON.stringify({
      sending_type: "webservice",
      from_number: e164Iran(settings.IP_PANEL_SENDER),
      message,
      params: { recipients: [e164Iran(mobile)] },
    }),
  });
  if (!response.ok) {
    console.error("IP_PANEL_WEBSERVICE_FAILED", { status: response.status, response: (await response.text()).slice(0, 500) });
    return { sent: false, reason: `webservice_http_${response.status}` };
  }
  return { sent: true, reason: "" };
}

async function hmacSha256Hex(secret: string, value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function workflowSmsDateTime() {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

export async function sendWorkflowSms(mobile: string, message: string, event: string) {
  const settings = env as unknown as SmsSettings;
  if (!mobile) return { sent: false, reason: "mobile_missing" };
  if (!settings.SMS_RELAY_URL || !settings.SMS_RELAY_SECRET) return sendIpPanelWebservice(settings, mobile, message);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify({ mobile, message, event });
  const signature = await hmacSha256Hex(settings.SMS_RELAY_SECRET, `${timestamp}.${body}`);
  const response = await fetch(settings.SMS_RELAY_URL, { method: "POST", headers: { "Content-Type": "application/json", "X-BPA-Timestamp": timestamp, "X-BPA-Signature": signature }, body });
  if (!response.ok) {
    const responseText = (await response.text()).slice(0, 500);
    console.error("WORKFLOW_SMS_FAILED", { event, status: response.status, response: responseText });
    const fallback = await sendIpPanelWebservice(settings, mobile, message);
    return fallback.sent ? fallback : { sent: false, reason: `${fallback.reason};relay_http_${response.status}` };
  }
  return { sent: true };
}
