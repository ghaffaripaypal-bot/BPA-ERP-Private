import { getD1 } from ".";

export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  roleTitle: string;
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
] as const;

const userFields = `id, username, display_name as displayName, role_title as roleTitle`;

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

  const defaultPinHash = await pinHash("123456");
  await d1.batch(users.map((user) => d1.prepare(`INSERT OR IGNORE INTO factory_users
    (id, username, display_name, role_title, is_active, pin_hash) VALUES (?, ?, ?, ?, 1, ?)`)
    .bind(...user, defaultPinHash)));
  await d1.prepare("UPDATE factory_users SET pin_hash = ? WHERE pin_hash = ''").bind(defaultPinHash).run();
  return d1;
}

export async function listUsers() {
  const d1 = await ensureAuthSchema();
  const result = await d1.prepare(`SELECT ${userFields}, is_active as isActive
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
    u.display_name as displayName, u.role_title as roleTitle FROM app_sessions s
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
  return { id, user: { id: user.id, username: user.username, displayName: user.displayName, roleTitle: user.roleTitle } };
}

export async function endSession(request: Request) {
  const id = sessionId(request);
  if (!id) return;
  const d1 = await ensureAuthSchema();
  await d1.prepare("DELETE FROM app_sessions WHERE id = ?").bind(id).run();
}

export function roleAllowsWorkflow(user: AuthUser, formType: string) {
  if (user.roleTitle.includes("مدیر تولید")) return true;
  if (user.roleTitle.includes("تزریق")) return formType === "injection";
  if (user.roleTitle.includes("QC")) return formType === "qc";
  return /سرپرست تولید|کمک.?سرپرست تولید|بسته.?بندی/.test(user.roleTitle) && formType === "production";
}

export function isProductionManager(user: AuthUser) {
  return user.roleTitle.includes("مدیر تولید");
}
