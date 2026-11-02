import { getRuntimeD1 } from "./runtime-schema";
import type { AuthUser } from "./auth";
import { requireRolePermission } from "./auth";
import { ensureAuditSchema } from "./audit";
import { apiReadScopeViews } from "./api-v1-auth";
import { API_SCOPE_OPTIONS, validateApiKeyDraft, type ApiKeySummary, type ApiKeyScope, type ApiKeyDraft } from "../app/lib/api-key-contract";

const fields = "id, label, token_prefix AS prefix, scopes, expires_at AS expiresAt, created_at AS createdAt, revoked_at AS revokedAt";
type Stored = { id: string; label: string; prefix: string; scopes: string; expiresAt: string; createdAt: string; revokedAt: string };
function summary(row: Stored): ApiKeySummary {
  let parsed: unknown;
  try { parsed = JSON.parse(row.scopes); } catch { parsed = null; }
  const valid = Array.isArray(parsed) && parsed.every((scope) => API_SCOPE_OPTIONS.some((option) => option.value === scope));
  const scopes = valid ? parsed as ApiKeyScope[] : [];
  const expiryValid = Boolean(row.expiresAt) && Number.isFinite(Date.parse(row.expiresAt));
  const status = row.revokedAt ? "revoked" : !valid || (scopes.length && !expiryValid) || (row.expiresAt && !expiryValid) ? "invalid" : expiryValid && Date.parse(row.expiresAt) <= Date.now() ? "expired" : !scopes.length ? "legacy" : "active";
  return { id: row.id, label: row.label, prefix: row.prefix, scopes, expiresAt: row.expiresAt, createdAt: row.createdAt, revokedAt: row.revokedAt, status };
}
function owner(user: AuthUser) { if (user.id !== "usr-milad-zamani") throw new Error("FORBIDDEN"); }
async function permitted(user: AuthUser, draft: ApiKeyDraft) {
  for (const scope of draft.scopes) await requireRolePermission(user, apiReadScopeViews[scope]);
}
async function existingRow(user: AuthUser, id: unknown) {
  owner(user);
  if (typeof id !== "string" || !/^API-[a-zA-Z0-9-]{1,90}$/.test(id)) throw new Error("API_ID_INVALID");
  const row = await getRuntimeD1().prepare(`SELECT ${fields} FROM api_access_tokens WHERE id = ? AND user_id = ?`).bind(id, user.id).first<Stored>();
  if (!row) throw new Error("API_KEY_NOT_FOUND");
  return row;
}
async function existing(user: AuthUser, id: unknown) { return summary(await existingRow(user, id)); }
function audit(user: AuthUser, id: string, action: string, before: unknown, after: unknown) {
  return getRuntimeD1().prepare(`INSERT INTO audit_events (id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    SELECT ?, 'api-keys', ?, 'api-key', ?, ?, ?, ?, ?, ? WHERE changes() > 0`)
    .bind(`AUD-${crypto.randomUUID()}`, action, id, "مدیریت کلید API", JSON.stringify(before ?? {}), JSON.stringify(after ?? {}), user.id, user.displayName);
}
async function commit(user: AuthUser, id: string, change: D1PreparedStatement, action: string, before: unknown, after: unknown) {
  await ensureAuditSchema();
  const results = await getRuntimeD1().batch([change, audit(user, id, action, before, after)]);
  if (!Number(results[0]?.meta.changes)) throw new Error("API_KEY_CONFLICT");
  return existing(user, id);
}

export async function listManagedApiKeys(user: AuthUser) {
  owner(user);
  const rows = await getRuntimeD1().prepare(`SELECT ${fields} FROM api_access_tokens WHERE user_id = ? ORDER BY created_at DESC, id DESC`).bind(user.id).all<Stored>();
  return rows.results.map(summary);
}
export async function createManagedApiKey(user: AuthUser, input: unknown) {
  owner(user); const draft = validateApiKeyDraft(input); await permitted(user, draft);
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = `bpa_live_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const id = `API-${crypto.randomUUID()}`; const prefix = token.slice(0, 17);
  const change = getRuntimeD1().prepare(`INSERT INTO api_access_tokens (id,user_id,label,token_hash,token_prefix,scopes,expires_at,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).bind(id, user.id, draft.label, hash, prefix, JSON.stringify(draft.scopes), draft.expiresAt, new Date().toISOString());
  const apiKey = await commit(user, id, change, "create_api_key", {}, { ...draft, prefix });
  return { apiKey, token };
}
export async function updateManagedApiKey(user: AuthUser, input: Record<string, unknown>) {
  const row = await existingRow(user, input.id); const before = summary(row);
  if (before.status === "revoked") throw new Error("API_KEY_REVOKED");
  const draft = validateApiKeyDraft(input); await permitted(user, draft);
  const change = getRuntimeD1().prepare(`UPDATE api_access_tokens SET label = ?, scopes = ?, expires_at = ? WHERE id = ? AND user_id = ? AND revoked_at = '' AND label = ? AND scopes = ? AND expires_at = ?`)
    .bind(draft.label, JSON.stringify(draft.scopes), draft.expiresAt, before.id, user.id, row.label, row.scopes, row.expiresAt);
  return commit(user, before.id, change, "update_api_key", before, draft);
}
export async function revokeManagedApiKey(user: AuthUser, id: unknown) {
  const row = await existingRow(user, id); const before = summary(row);
  if (before.status === "revoked") return before;
  const revokedAt = new Date().toISOString();
  const change = getRuntimeD1().prepare("UPDATE api_access_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at = '' AND label = ? AND scopes = ? AND expires_at = ?").bind(revokedAt, before.id, user.id, row.label, row.scopes, row.expiresAt);
  return commit(user, before.id, change, "revoke_api_key", before, { revokedAt });
}
