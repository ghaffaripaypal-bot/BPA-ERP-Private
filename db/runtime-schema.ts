import { getD1 } from ".";

export const RUNTIME_SCHEMA_MISSING = "RUNTIME_SCHEMA_MISSING";

export function getRuntimeD1() {
  return getD1();
}

export function runtimeSchemaErrorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  if (/no such table|no such column/i.test(message)) {
    return `${RUNTIME_SCHEMA_MISSING}: پایگاه داده این محیط با migrationهای نسخه‌دار همگام نیست. اجرای 0044 فقط پس از preflight عملیاتی مجاز است.`;
  }
  return message || fallback;
}
