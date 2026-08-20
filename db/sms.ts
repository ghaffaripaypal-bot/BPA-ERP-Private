import { env } from "cloudflare:workers";

type SmsSettings = {
  SMS_RELAY_URL?: string;
  SMS_RELAY_SECRET?: string;
  IP_PANEL_API_TOKEN?: string;
  IP_PANEL_SENDER?: string;
  IP_PANEL_PURCHASE_MANAGER_PATTERN?: string;
  IP_PANEL_PURCHASE_BUYER_PATTERN?: string;
};

const DEFAULT_PURCHASE_MANAGER_PATTERN = "k51vi7wwib03if6";
const DEFAULT_PURCHASE_BUYER_PATTERN = "28a32lbyedw5aba";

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
  return { sent: true, reason: "", provider: "ippanel_webservice" };
}

function workflowPattern(settings: SmsSettings, event: string) {
  if (event.startsWith("purchase_created")) return settings.IP_PANEL_PURCHASE_MANAGER_PATTERN || DEFAULT_PURCHASE_MANAGER_PATTERN;
  if (event.startsWith("purchase_approved")) return settings.IP_PANEL_PURCHASE_BUYER_PATTERN || DEFAULT_PURCHASE_BUYER_PATTERN;
  return "";
}

async function sendIpPanelPattern(settings: SmsSettings, mobile: string, message: string, patternCode: string) {
  if (!settings.IP_PANEL_API_TOKEN || !settings.IP_PANEL_SENDER || !patternCode) return { sent: false, reason: "pattern_not_configured", provider: "ippanel_pattern" };
  const patternResponse = await fetch(`https://edge.ippanel.com/v1/api/patterns/${encodeURIComponent(patternCode)}`, {
    headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN },
  });
  const patternText = await patternResponse.text();
  if (!patternResponse.ok) {
    console.error("IP_PANEL_PATTERN_LOOKUP_FAILED", { patternCode, status: patternResponse.status, response: patternText.slice(0, 1000) });
    return { sent: false, reason: `pattern_lookup_http_${patternResponse.status}:${patternText.slice(0, 240)}`, provider: "ippanel_pattern", patternCode };
  }
  let variableNames: string[] = [];
  let patternStatus = "";
  try {
    const pattern = JSON.parse(patternText) as { data?: { variable?: Array<{ name?: string }>; pattern_status?: string } };
    variableNames = (pattern.data?.variable || []).map((variable) => String(variable.name || "").trim()).filter(Boolean);
    patternStatus = String(pattern.data?.pattern_status || "");
  } catch {}
  if (patternStatus && patternStatus !== "active") return { sent: false, reason: `pattern_status_${patternStatus}`, provider: "ippanel_pattern", patternCode };
  const params = Object.fromEntries(variableNames.map((name) => [name, message]));
  const response = await fetch("https://edge.ippanel.com/v1/api/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN },
    body: JSON.stringify({
      sending_type: "pattern",
      from_number: e164Iran(settings.IP_PANEL_SENDER),
      code: patternCode,
      recipients: [e164Iran(mobile)],
      params,
    }),
  });
  const responseText = await response.text();
  if (!response.ok) {
    console.error("IP_PANEL_PATTERN_FAILED", { patternCode, status: response.status, response: responseText.slice(0, 1000) });
    return { sent: false, reason: `pattern_http_${response.status}:${responseText.slice(0, 240)}`, provider: "ippanel_pattern", patternCode, variables: variableNames };
  }
  let messageId = "";
  try { messageId = String((JSON.parse(responseText) as { data?: { message_outbox_ids?: Array<string | number> } }).data?.message_outbox_ids?.[0] || ""); } catch {}
  return { sent: true, reason: "", provider: "ippanel_pattern", patternCode, messageId };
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
  const patternCode = workflowPattern(settings, event);
  if (patternCode) {
    const patternResult = await sendIpPanelPattern(settings, mobile, message, patternCode);
    if (patternResult.sent) return patternResult;
    if (event.endsWith("_test")) return patternResult;
    const fallback = !settings.SMS_RELAY_URL || !settings.SMS_RELAY_SECRET
      ? await sendIpPanelWebservice(settings, mobile, message)
      : null;
    if (fallback?.sent) return { ...fallback, reason: patternResult.reason, provider: "ippanel_webservice_fallback", patternCode };
    if (!settings.SMS_RELAY_URL || !settings.SMS_RELAY_SECRET) return patternResult;
  }
  if (!settings.SMS_RELAY_URL || !settings.SMS_RELAY_SECRET) return sendIpPanelWebservice(settings, mobile, message);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify({ mobile, message, event });
  const signature = await hmacSha256Hex(settings.SMS_RELAY_SECRET, `${timestamp}.${body}`);
  const response = await fetch(settings.SMS_RELAY_URL, { method: "POST", headers: { "Content-Type": "application/json", "X-BPA-Timestamp": timestamp, "X-BPA-Signature": signature }, body });
  if (!response.ok) {
    const responseText = (await response.text()).slice(0, 500);
    console.error("WORKFLOW_SMS_FAILED", { event, status: response.status, response: responseText });
    const fallback = await sendIpPanelWebservice(settings, mobile, message);
    return fallback.sent ? fallback : { sent: false, reason: `${fallback.reason};relay_http_${response.status}`, patternCode };
  }
  return { sent: true, reason: "", provider: "relay" };
}
