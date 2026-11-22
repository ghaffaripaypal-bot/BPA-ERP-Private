import { getRuntimeD1 } from "./runtime-schema";

export const apiReadScopeViews = { "warehouse:read": "warehouse", "bom:read": "bom", "purchase:read": "purchase", "production:read": "plan", "reports:read": "reports", "settings:read": "admin" } as const;
export type ApiReadScope = keyof typeof apiReadScopeViews;
export function isApiReadScope(scope: unknown): scope is ApiReadScope {
  return typeof scope === "string" && Object.hasOwn(apiReadScopeViews, scope);
}
export type ApiPrincipal = { tokenId: string; userId: string; username: string; displayName: string; roleTitle: string; scopes: ApiReadScope[]; existingWarehouseReadIds?: readonly string[] };

export async function scopedApiPrincipal(request: Request): Promise<ApiPrincipal | null> {
  const match = /^Bearer (bpa_live_[a-f0-9]{48})$/i.exec(request.headers.get("authorization") ?? "");
  if (!match) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(match[1]));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const row = await getRuntimeD1().prepare(`SELECT t.id as tokenId, u.id as userId, u.username, u.display_name as displayName, u.role_title as roleTitle,
    t.scopes, t.expires_at as expiresAt FROM api_access_tokens t
    JOIN factory_users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.revoked_at = '' AND u.is_active = 1`)
    .bind(hash).first<{ tokenId: string; userId: string; username: string; displayName: string; roleTitle: string; scopes: string; expiresAt: string }>();
  if (!row) return null;
  // Scoped keys must have a valid expiry; legacy keys fail the scope check below.
  if (row.expiresAt && (!Number.isFinite(Date.parse(row.expiresAt)) || Date.parse(row.expiresAt) <= Date.now())) return null;
  let scopes: unknown;
  try { scopes = JSON.parse(row.scopes); } catch { return null; }
  if (!Array.isArray(scopes) || !scopes.every(isApiReadScope)) return null;
  if (scopes.length && !row.expiresAt) return null;
  return { tokenId: row.tokenId, userId: row.userId, username: row.username, displayName: row.displayName, roleTitle: row.roleTitle, scopes };
}

export const apiTokenLastUsedSql = "UPDATE api_access_tokens SET last_used_at = ? WHERE id = ? AND revoked_at = ''";

export async function recordApiTokenUse(tokenId: string) {
  await getRuntimeD1().prepare(apiTokenLastUsedSql).bind(new Date().toISOString(), tokenId).run();
}
