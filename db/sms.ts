import { env } from "cloudflare:workers";

type SmsSettings = { SMS_RELAY_URL?: string; SMS_RELAY_SECRET?: string };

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
  if (!mobile || !settings.SMS_RELAY_URL || !settings.SMS_RELAY_SECRET) return { sent: false, reason: "not_configured" };
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify({ mobile, message, event });
  const signature = await hmacSha256Hex(settings.SMS_RELAY_SECRET, `${timestamp}.${body}`);
  const response = await fetch(settings.SMS_RELAY_URL, { method: "POST", headers: { "Content-Type": "application/json", "X-BPA-Timestamp": timestamp, "X-BPA-Signature": signature }, body });
  if (!response.ok) {
    console.error("WORKFLOW_SMS_FAILED", { event, status: response.status, response: (await response.text()).slice(0, 500) });
    return { sent: false, reason: `http_${response.status}` };
  }
  return { sent: true };
}
