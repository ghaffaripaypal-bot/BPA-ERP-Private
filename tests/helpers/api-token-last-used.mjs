export const apiTokenLastUsedSql = "UPDATE api_access_tokens SET last_used_at = ? WHERE id = ? AND revoked_at = ''";

// Query-only API fixtures accept the usage stamp without persisting it.
// tests/api-v1-last-used-at.test.mjs executes the real UPDATE.
export function apiTokenUseStub(sql) {
  if (sql !== apiTokenLastUsedSql) return null;
  const statement = {
    bind() { return statement; },
    async first() { return null; },
    async all() { return { results: [] }; },
    async run() { return { success: true, meta: { changes: 1 } }; },
  };
  return statement;
}
