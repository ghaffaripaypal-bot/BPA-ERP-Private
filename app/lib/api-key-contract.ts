export const API_SCOPE_OPTIONS = [
  { value: "warehouse:read", label: "انبار" }, { value: "bom:read", label: "BOM" },
  { value: "purchase:read", label: "خرید" }, { value: "production:read", label: "تولید" },
  { value: "reports:read", label: "گزارش‌ها" }, { value: "settings:read", label: "تنظیمات" },
] as const;
export type ApiKeyScope = typeof API_SCOPE_OPTIONS[number]["value"];
export type ApiKeyStatus = "active" | "expired" | "revoked" | "legacy" | "invalid";
export type ApiKeySummary = { id: string; label: string; prefix: string; scopes: ApiKeyScope[]; expiresAt: string; createdAt: string; revokedAt: string; status: ApiKeyStatus };
export type ApiKeyDraft = { label: string; scopes: ApiKeyScope[]; expiresAt: string };

export function validateApiKeyDraft(input: unknown, now = Date.now()): ApiKeyDraft {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("API_DRAFT_INVALID");
  const value = input as Record<string, unknown>;
  if (typeof value.label !== "string" || !value.label.trim() || value.label.trim().length > 120 || Array.from(value.label).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) throw new Error("API_LABEL_INVALID");
  if (!Array.isArray(value.scopes) || !value.scopes.length || !value.scopes.every((scope) => API_SCOPE_OPTIONS.some((option) => option.value === scope))) throw new Error("API_SCOPE_INVALID");
  if (typeof value.expiresAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.expiresAt)) throw new Error("API_EXPIRY_INVALID");
  const expiry = new Date(value.expiresAt);
  if (!Number.isFinite(expiry.getTime()) || expiry.toISOString() !== value.expiresAt || expiry.getTime() <= now) throw new Error("API_EXPIRY_INVALID");
  return { label: value.label.trim(), scopes: [...new Set(value.scopes as ApiKeyScope[])], expiresAt: expiry.toISOString() };
}

const tehranParts = (date: Date) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
}).formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));

export function toTehranInput(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("API_EXPIRY_INVALID");
  const p = tehranParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function fromTehranInput(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("API_EXPIRY_INVALID");
  const [, year, month, day, hour, minute] = match.map(Number);
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  const p = tehranParts(new Date(naive));
  const projected = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  const result = new Date(naive - (projected - naive)).toISOString();
  if (toTehranInput(result) !== value) throw new Error("API_EXPIRY_INVALID");
  return result;
}

export const API_KEY_STATUS_LABELS: Record<ApiKeyStatus, string> = { active: "فعال", expired: "منقضی", revoked: "لغوشده", legacy: "قدیمی؛ بدون دامنه", invalid: "تنظیمات نامعتبر" };
export const API_KEY_ERRORS: Record<string, string> = {
  API_LABEL_INVALID: "نام اتصال را بین ۱ تا ۱۲۰ کاراکتر وارد کنید.", API_SCOPE_INVALID: "حداقل یک بخش مجاز انتخاب کنید.",
  API_EXPIRY_INVALID: "تاریخ و ساعت انقضا باید معتبر و در آینده باشد.", ROLE_PERMISSION_DENIED: "مجوز بخش انتخاب‌شده برای حساب شما فعال نیست.",
  API_KEY_REVOKED: "کلید لغوشده قابل ویرایش نیست؛ کلید جدید بسازید.", API_KEY_NOT_FOUND: "کلید پیدا نشد؛ فهرست را تازه کنید.",
  AUTH_REQUIRED: "نشست شما پایان یافته است؛ دوباره وارد شوید.", FORBIDDEN: "مدیریت کلیدها فقط برای مالک فعال است.",
  API_KEY_CONFLICT: "وضعیت کلید تغییر کرده است؛ فهرست را تازه کنید.",
};
