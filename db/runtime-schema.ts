import { getD1 } from ".";

export const RUNTIME_SCHEMA_MISSING = "RUNTIME_SCHEMA_MISSING";

export function getRuntimeD1() {
  return getD1();
}

export function runtimeSchemaErrorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  const seen = new Set<Error>();
  let current = error;
  for (let depth = 0; depth < 8 && current instanceof Error && !seen.has(current); depth++) {
    seen.add(current);
    if (/no such table|no such column/i.test(current.message)) {
      return `${RUNTIME_SCHEMA_MISSING}: پایگاه داده این محیط با migrationهای نسخه‌دار همگام نیست. اجرای 0044 فقط پس از preflight عملیاتی مجاز است.`;
    }
    current = current.cause;
  }
  return message || fallback;
}
