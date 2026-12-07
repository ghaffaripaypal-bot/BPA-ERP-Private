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

async function sendIpPanelWebservice(settings: SmsSettings, mobile: string, message: string, requireReceipt = false) {
  if (!settings.IP_PANEL_API_TOKEN || !settings.IP_PANEL_SENDER) return { sent: false, reason: "webservice_not_configured" };
  const response = await fetch("https://edge.ippanel.com/v1/api/send", {
    signal: AbortSignal.timeout(20000),
    redirect: requireReceipt ? "error" : "follow",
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
    console.error("IP_PANEL_WEBSERVICE_FAILED", { status: response.status });
    return { sent: false, reason: `webservice_http_${response.status}` };
  }
  if (requireReceipt) {
    const body = await response.json().catch(() => null) as {data?: {message_outbox_ids?: unknown[]}} | null;
    const ids = body?.data?.message_outbox_ids;
    if (!Array.isArray(ids) || !ids.some(id => (typeof id === 'number' && id > 0) || (typeof id === 'string' && /^[1-9][0-9]*$/.test(id))))
      return {sent: false, reason: 'webservice_unconfirmed'};
  }
  return { sent: true, reason: "", provider: "ippanel_webservice" };
}

export function sendWebserviceSmsWithReceipt(mobile: string, message: string) {
  return sendIpPanelWebservice(env as unknown as SmsSettings, mobile, message, true);
}

export const sendGoodsApprovalSms = sendWebserviceSmsWithReceipt;

function workflowPattern(settings: SmsSettings, event: string) {
  if (event.startsWith("purchase_created")) return settings.IP_PANEL_PURCHASE_MANAGER_PATTERN || DEFAULT_PURCHASE_MANAGER_PATTERN;
  if (event.startsWith("purchase_approved")) return settings.IP_PANEL_PURCHASE_BUYER_PATTERN || DEFAULT_PURCHASE_BUYER_PATTERN;
  return "";
}

async function sendIpPanelPattern(settings: SmsSettings, mobile: string, message: string, patternCode: string, patternParameters: PatternParameters, retry: boolean) {
  if (!settings.IP_PANEL_API_TOKEN || !settings.IP_PANEL_SENDER || !patternCode) return { sent: false, reason: "pattern_not_configured", provider: "ippanel_pattern" };
  const sender = e164Iran(settings.IP_PANEL_SENDER);
  const receiver = e164Iran(mobile);
  const params = { code: message };
  Object.assign(params, normalizePatternParameters(message, patternParameters));
  const edgeBody = JSON.stringify({ sending_type: "pattern", from_number: sender, code: patternCode, recipients: [receiver], params });
  const attempts: Array<{ provider: string; endpoint: string; headers: Record<string, string>; body: string }> = [
    { provider: "ippanel_edge", endpoint: "https://edge.ippanel.com/v1/api/send", headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN }, body: edgeBody },
    { provider: "ippanel_edge_retry", endpoint: "https://edge.ippanel.com/v1/api/send", headers: { "Content-Type": "application/json", Authorization: settings.IP_PANEL_API_TOKEN }, body: edgeBody },
    { provider: "ippanel_api2", endpoint: "https://api2.ippanel.com/api/v1/sms/pattern/normal/send", headers: { "Content-Type": "application/json", Apikey: settings.IP_PANEL_API_TOKEN }, body: JSON.stringify({ code: patternCode, sender, recipient: receiver, variable: params }) },
  ];
  let lastReason = "pattern_delivery_failed";
  for (const [index, attempt] of (retry ? attempts : attempts.slice(0, 1)).entries()) {
    const response = await fetch(attempt.endpoint, { method: "POST", headers: attempt.headers, body: attempt.body, signal: AbortSignal.timeout(20000) });
    const responseText = await response.text();
    if (response.ok) {
      let messageId = "";
      try {
        const parsed = JSON.parse(responseText) as { data?: { message_outbox_ids?: Array<string | number> }; message_id?: string | number };
        messageId = String(parsed.data?.message_outbox_ids?.[0] || parsed.message_id || "");
      } catch {
        // A successful provider response may legitimately have no JSON body.
      }
      return { sent: true, reason: "", provider: attempt.provider, patternCode, messageId };
    }
    lastReason = `pattern_http_${response.status}${retry ? `:${responseText.slice(0, 240)}` : ''}`;
    console.error("IP_PANEL_PATTERN_FAILED", { attempt: index + 1, provider: attempt.provider, patternCode, status: response.status, ...(retry ? {response: responseText.slice(0, 1000)} : {}) });
    if (retry && index < attempts.length - 1 && [502, 503, 504].includes(response.status)) await new Promise((resolve) => setTimeout(resolve, 300 * (index + 1)));
  }
  return { sent: false, reason: lastReason, provider: "ippanel_pattern", patternCode };
}

async function hmacSha256Hex(secret: string, value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

type PatternParameters = Record<string, string>;

function normalizePatternParameters(code: string, values: PatternParameters = {}) {
  const normalized = Object.fromEntries(Object.entries(values)
    .filter(([key, value]) => /^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(key) && typeof value === "string")
    .map(([key, value]) => [key, value.trim().slice(0, 140)]));
  // All BPA patterns keep `code` for backward compatibility. Purchase
  // patterns can additionally use request/requester/date/time and aliases.
  return { code, ...normalized };
}

async function sendWorkflowThroughIranRelay(settings: SmsSettings, mobile: string, patternValue: string, event: string, patternCode: string, patternParameters: PatternParameters, delivery: "browser" | "server") {
  if (!settings.SMS_RELAY_URL || !settings.SMS_RELAY_SECRET) return { sent: false, reason: "relay_not_configured", provider: "relay", patternCode };
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify({ mobile, code: patternValue, event, patternCode, params: normalizePatternParameters(patternValue, patternParameters) });
  const signature = await hmacSha256Hex(settings.SMS_RELAY_SECRET, `${timestamp}.${body}`);
  if (delivery === "server") {
    const response = await fetch(settings.SMS_RELAY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-BPA-Timestamp": timestamp, "X-BPA-Signature": signature },
      body,
      signal: AbortSignal.timeout(25000),
      redirect: "error",
    });
    if (!response.ok) return { sent: false, reason: `relay_http_${response.status}`, provider: "signed_iran_relay", patternCode };
    const acknowledgement = (await response.json().catch(() => null)) as { ok?: boolean } | null;
    const sent = acknowledgement?.ok === true;
    return { sent, reason: sent ? "" : acknowledgement?.ok === false ? "relay_rejected" : "relay_unconfirmed", provider: "signed_iran_relay", patternCode };
  }
  const relayRequest = { url: settings.SMS_RELAY_URL, body, timestamp, signature };
  return { sent: false, reason: "client_relay_required", provider: "signed_iran_relay", patternCode, relayRequest };
}

export function workflowSmsDateTime() {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

export async function sendWorkflowSms(mobile: string, message: string, event: string, patternValue = "", patternParameters: PatternParameters = {}, relayDelivery: "browser" | "server" = "browser") {
  const settings = env as unknown as SmsSettings;
  if (!mobile) return { sent: false, reason: "mobile_missing" };
  const patternCode = workflowPattern(settings, event);
  if (patternCode) {
    if (settings.SMS_RELAY_URL && settings.SMS_RELAY_SECRET) {
      return sendWorkflowThroughIranRelay(settings, mobile, patternValue || message, event, patternCode, patternParameters, relayDelivery);
    }
    return sendIpPanelPattern(settings, mobile, patternValue || message, patternCode, patternParameters, relayDelivery === "browser");
  }
  if (!settings.SMS_RELAY_URL || !settings.SMS_RELAY_SECRET) return sendIpPanelWebservice(settings, mobile, message);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify({ mobile, message, event });
  const signature = await hmacSha256Hex(settings.SMS_RELAY_SECRET, `${timestamp}.${body}`);
  const response = await fetch(settings.SMS_RELAY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-BPA-Timestamp": timestamp, "X-BPA-Signature": signature },
    body,
    signal: AbortSignal.timeout(25000),
    redirect: "error",
  });
  if (!response.ok) {
    await response.text().catch(() => "");
    console.error("WORKFLOW_SMS_FAILED", { event, status: response.status });
    const fallback = await sendIpPanelWebservice(settings, mobile, message);
    return fallback.sent === true ? fallback : { sent: false, reason: `${fallback.reason};relay_http_${response.status}`, patternCode };
  }
  const acknowledgement = (await response.json().catch(() => null)) as { ok?: boolean } | null;
  if (acknowledgement?.ok === true) return { sent: true, reason: "", provider: "relay" };
  return { sent: false, reason: acknowledgement?.ok === false ? "relay_rejected" : "relay_unconfirmed", provider: "relay" };
}
