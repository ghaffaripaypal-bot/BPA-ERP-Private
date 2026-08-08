import { getD1 } from ".";

export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  roleTitle: string;
  email: string;
};

const users = [
  ["usr-milad-zamani", "milad.zamani", "میلاد زمانی", "مدیر تولید"],
  ["usr-yazdan", "yazdan", "آقای یزدان", "سرپرست تولید"],
  ["usr-arefnia", "arefnia", "آقای عارف‌نیا", "سرپرست تزریق"],
  ["usr-abdoli", "abdoli", "خانم عبدلی", "سرپرست QC"],
  ["usr-karimi", "karimi", "خانم کریمی", "مسئول QC"],
  ["usr-ghavamzadeh", "ghavamzadeh", "خانم قوام‌زاده", "سرپرست انبارها"],
  ["usr-vahedi", "vahedi", "خانم واحدی", "مسئول انبار کلین‌روم"],
  ["usr-danesh", "danesh", "خانم دانش", "مسئول واحد بسته‌بندی"],
  ["usr-azizi", "azizi", "خانم عزیزی", "کمک‌سرپرست تولید"],
  ["usr-saghian", "saghian", "خانم سقاییان", "کارمند اداری"],
] as const;

const userFields = `id, username, display_name as displayName, role_title as roleTitle, email`;

async function pinHash(pin: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pin));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function ensureAuthSchema() {
  const d1 = getD1();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS factory_users (
      id TEXT PRIMARY KEY NOT NULL,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      email TEXT NOT NULL DEFAULT '',
      pin_hash TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS app_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_app_sessions_expiry ON app_sessions(expires_at)"),
  ]);

  const columns = await d1.prepare("PRAGMA table_info(factory_users)").all<{ name: string }>();
  if (!columns.results.some((column) => column.name === "pin_hash")) {
    await d1.prepare("ALTER TABLE factory_users ADD COLUMN pin_hash TEXT NOT NULL DEFAULT ''").run();
  }
  if (!columns.results.some((column) => column.name === "email")) {
    await d1.prepare("ALTER TABLE factory_users ADD COLUMN email TEXT NOT NULL DEFAULT ''").run();
  }

  const defaultPinHash = await pinHash("123456");
  await d1.batch(users.map((user) => d1.prepare(`INSERT OR IGNORE INTO factory_users
    (id, username, display_name, role_title, is_active, pin_hash) VALUES (?, ?, ?, ?, 1, ?)`)
    .bind(...user, defaultPinHash)));
  await d1.prepare("UPDATE factory_users SET display_name = 'خانم سقاییان', role_title = 'کارمند اداری' WHERE id = 'usr-saghian'").run();
  await d1.prepare("UPDATE factory_users SET pin_hash = ? WHERE pin_hash = ''").bind(defaultPinHash).run();
  return d1;
}

export async function listUsers() {
  const d1 = await ensureAuthSchema();
  const result = await d1.prepare(`SELECT id, username, display_name as displayName, role_title as roleTitle, is_active as isActive
    FROM factory_users WHERE is_active = 1 ORDER BY rowid`).all();
  return result.results;
}

function sessionId(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  return cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("bpa_session="))?.slice("bpa_session=".length) ?? "";
}

export async function getSessionUser(request: Request): Promise<AuthUser | null> {
  const id = sessionId(request);
  if (!id) return null;
  const d1 = await ensureAuthSchema();
  const user = await d1.prepare(`SELECT u.id as id, u.username as username,
    u.display_name as displayName, u.role_title as roleTitle, u.email as email FROM app_sessions s
    JOIN factory_users u ON u.id = s.user_id
    WHERE s.id = ? AND s.expires_at > CURRENT_TIMESTAMP AND u.is_active = 1`).bind(id).first<AuthUser>();
  return user ?? null;
}

export async function requireSessionUser(request: Request) {
  const user = await getSessionUser(request);
  if (!user) throw new Error("AUTH_REQUIRED");
  return user;
}

export async function startSession(userId: string, pin: string) {
  const d1 = await ensureAuthSchema();
  const user = await d1.prepare(`SELECT ${userFields}, pin_hash as pinHash FROM factory_users
    WHERE id = ? AND is_active = 1`).bind(userId).first<AuthUser & { pinHash: string }>();
  if (!user || user.pinHash !== await pinHash(pin)) return null;
  const id = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
  await d1.prepare("DELETE FROM app_sessions WHERE expires_at <= CURRENT_TIMESTAMP").run();
  await d1.prepare("INSERT INTO app_sessions (id, user_id, expires_at) VALUES (?, ?, datetime('now', '+12 hours'))").bind(id, user.id).run();
  return { id, user: { id: user.id, username: user.username, displayName: user.displayName, roleTitle: user.roleTitle, email: user.email } };
}

export async function endSession(request: Request) {
  const id = sessionId(request);
  if (!id) return;
  const d1 = await ensureAuthSchema();
  await d1.prepare("DELETE FROM app_sessions WHERE id = ?").bind(id).run();
}

export function roleAllowsWorkflow(user: AuthUser, formType: string) {
  if (user.roleTitle.includes("تزریق")) return formType === "injection";
  if (user.roleTitle.includes("QC")) return formType === "qc";
  return /سرپرست تولید|کمک.?سرپرست تولید|بسته.?بندی/.test(user.roleTitle) && formType === "production";
}

export function roleAllowsModuleRecord(user: AuthUser) {
  return /سرپرست تولید|کمک.?سرپرست تولید|بسته.?بندی/.test(user.roleTitle);
}

export function canCreatePurchaseRequest(user: AuthUser) {
  return user.roleTitle.includes("سرپرست انبارها");
}

export function isPurchaser(user: AuthUser) {
  return user.id === "usr-saghian" || user.username === "saghian";
}

export function isProductionManager(user: AuthUser) {
  return user.roleTitle.includes("مدیر تولید");
}

export async function adminSaveUser(manager: AuthUser, payload: Record<string, unknown>) {
  if (!isProductionManager(manager)) throw new Error("FORBIDDEN");
  const d1 = await ensureAuthSchema();
  const id = String(payload.id ?? "").trim();
  const username = String(payload.username ?? "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
  const displayName = String(payload.displayName ?? "").trim();
  const roleTitle = String(payload.roleTitle ?? "").trim();
  const email = String(payload.email ?? "").trim().toLowerCase();
  const newPin = String(payload.newPin ?? "").trim();
  if (!username || !displayName || !roleTitle) throw new Error("USER_FIELDS_REQUIRED");
  if (newPin && newPin.length < 6) throw new Error("PIN_SHORT");
  if (id) {
    if (id === manager.id && payload.isActive === false) throw new Error("CANNOT_DISABLE_SELF");
    if (newPin) await d1.prepare("UPDATE factory_users SET username = ?, display_name = ?, role_title = ?, email = ?, is_active = ?, pin_hash = ? WHERE id = ?").bind(username, displayName, roleTitle, email, payload.isActive === false ? 0 : 1, await pinHash(newPin), id).run();
    else await d1.prepare("UPDATE factory_users SET username = ?, display_name = ?, role_title = ?, email = ?, is_active = ? WHERE id = ?").bind(username, displayName, roleTitle, email, payload.isActive === false ? 0 : 1, id).run();
  } else {
    const newId = `usr-${crypto.randomUUID().slice(0, 10)}`;
    await d1.prepare("INSERT INTO factory_users (id, username, display_name, role_title, email, is_active, pin_hash) VALUES (?, ?, ?, ?, ?, 1, ?)").bind(newId, username, displayName, roleTitle, email, await pinHash(newPin || "123456")).run();
  }
  return d1.prepare("SELECT id, username, display_name as displayName, role_title as roleTitle, email, is_active as isActive FROM factory_users ORDER BY rowid").all();
}

export async function updateUserProfile(user: AuthUser, payload: { email?: string; currentPin?: string; newPin?: string }) {
  const d1 = await ensureAuthSchema();
  const email = String(payload.email ?? user.email).trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("EMAIL_INVALID");
  const newPin = String(payload.newPin ?? "");
  if (newPin && newPin.length < 6) throw new Error("PIN_SHORT");
  if (newPin) {
    const current = await d1.prepare("SELECT pin_hash as pinHash FROM factory_users WHERE id = ?").bind(user.id).first<{ pinHash: string }>();
    if (!current || current.pinHash !== await pinHash(String(payload.currentPin ?? ""))) throw new Error("PIN_CURRENT_INVALID");
    await d1.prepare("UPDATE factory_users SET email = ?, pin_hash = ? WHERE id = ?").bind(email, await pinHash(newPin), user.id).run();
  } else {
    await d1.prepare("UPDATE factory_users SET email = ? WHERE id = ?").bind(email, user.id).run();
  }
  return d1.prepare(`SELECT ${userFields} FROM factory_users WHERE id = ?`).bind(user.id).first<AuthUser>();
}

function tokenHash(token: string) { return pinHash(token); }

export async function ensureApiTokenSchema() {
  const d1 = await ensureAuthSchema();
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS api_access_tokens (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      label TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL,
      last_used_at TEXT NOT NULL DEFAULT '',
      revoked_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_api_access_tokens_hash ON api_access_tokens(token_hash)"),
  ]);
  return d1;
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `bpa_live_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function createApiToken(user: AuthUser, label: string) {
  const d1 = await ensureApiTokenSchema();
  const token = randomToken();
  const id = `API-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await d1.prepare(`INSERT INTO api_access_tokens (id, user_id, label, token_hash, token_prefix)
    VALUES (?, ?, ?, ?, ?)`).bind(id, user.id, label.trim() || "اتصال خارجی", await tokenHash(token), token.slice(0, 17)).run();
  return { id, token, label: label.trim() || "اتصال خارجی", prefix: token.slice(0, 17) };
}

export async function listApiTokens(user: AuthUser) {
  const d1 = await ensureApiTokenSchema();
  const result = await d1.prepare(`SELECT id, label, token_prefix as prefix, last_used_at as lastUsedAt,
    created_at as createdAt FROM api_access_tokens WHERE user_id = ? AND revoked_at = '' ORDER BY created_at DESC`).bind(user.id).all();
  return result.results;
}

export async function revokeApiToken(user: AuthUser, id: string) {
  const d1 = await ensureApiTokenSchema();
  await d1.prepare("UPDATE api_access_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?").bind(id, user.id).run();
}

export async function authenticateApiRequest(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!token.startsWith("bpa_live_")) return null;
  const d1 = await ensureApiTokenSchema();
  const tokenRow = await d1.prepare(`SELECT u.id as id, u.username as username, u.display_name as displayName,
    u.role_title as roleTitle, u.email as email, t.id as tokenId FROM api_access_tokens t
    JOIN factory_users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.revoked_at = '' AND u.is_active = 1`).bind(await tokenHash(token)).first<AuthUser & { tokenId: string }>();
  if (!tokenRow) return null;
  await d1.prepare("UPDATE api_access_tokens SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?").bind(tokenRow.tokenId).run();
  return tokenRow;
}
