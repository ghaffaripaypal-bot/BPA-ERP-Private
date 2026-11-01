import { getRuntimeD1 } from "./runtime-schema";

export type ApiReadScope = "warehouse:read" | "bom:read";
export type ApiPrincipal = { tokenId: string; userId: string; roleTitle: string; scopes: ApiReadScope[] };

export async function scopedApiPrincipal(request: Request): Promise<ApiPrincipal | null> {
  const match = /^Bearer (bpa_live_[a-f0-9]{48})$/i.exec(request.headers.get("authorization") ?? "");
  if (!match) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(match[1]));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const row = await getRuntimeD1().prepare(`SELECT t.id as tokenId, u.id as userId, u.role_title as roleTitle,
    t.scopes, t.expires_at as expiresAt FROM api_access_tokens t
    JOIN factory_users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.revoked_at = '' AND u.is_active = 1`)
    .bind(hash).first<{ tokenId: string; userId: string; roleTitle: string; scopes: string; expiresAt: string }>();
  if (!row) return null;
  // Scoped keys must have a valid expiry; legacy keys fail the scope check below.
  if (row.expiresAt && (!Number.isFinite(Date.parse(row.expiresAt)) || Date.parse(row.expiresAt) <= Date.now())) return null;
  let scopes: unknown;
  try { scopes = JSON.parse(row.scopes); } catch { return null; }
  if (!Array.isArray(scopes) || scopes.some((scope) => scope !== "warehouse:read" && scope !== "bom:read")) return null;
  if (scopes.length && !row.expiresAt) return null;
  return { tokenId: row.tokenId, userId: row.userId, roleTitle: row.roleTitle, scopes };
}
