import { getD1 } from ".";
import { writeAudit } from "./audit";

export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  roleTitle: string;
  email: string;
  mobile: string;
  avatarKey: string;
  mustChangePin: number;
  permissions?: RolePermission[];
};

export type RolePermission = {
  roleTitle: string;
  viewId: string;
  canView: number;
  canRecord: number;
  canEdit: number;
  canApprove: number;
};

export type PermissionAction = "view" | "record" | "edit" | "approve";

const permissionViews = ["dashboard", "chat", "ppc", "module", "plan", "work-orders", "production-dossier", "progress", "injection-plan", "qc-inspections", "nonconformities", "bom", "material-needs", "warehouse", "inventory-counts", "cleanroom-requests", "packaging", "sterile-dispatch", "transfer", "purchase", "finance", "forms", "reports", "monthly-closing", "consumption-variance", "lot-traceability", "performance", "payroll", "shift-definitions", "system-alerts", "admin", "backup"] as const;

function defaultVisibleViews(roleTitle: string) {
  // Purchase requests are a company-wide workflow: every current and future
  // role can open the page and submit a request. The workflow actions remain
  // protected separately by identity below.
  const base = ["dashboard", "chat", "purchase"];
  if (roleTitle.includes("مدیر تولید") || roleTitle.includes("مدیر کل") || roleTitle.includes("ادمین سیستم")) return [...permissionViews];
  if (/برنامه.?ریزی/.test(roleTitle)) return [...base, "ppc", "plan", "work-orders", "production-dossier", "progress", "injection-plan", "material-needs", "reports", "consumption-variance", "lot-traceability"];
  if (/سرپرست تولید|کمک.?سرپرست تولید/.test(roleTitle)) return [...base, "module", "plan", "work-orders", "production-dossier", "progress", "forms", "qc-inspections", "nonconformities", "bom", "material-needs", "cleanroom-requests", "transfer", "reports", "monthly-closing", "consumption-variance", "lot-traceability", "performance"];
  if (roleTitle.includes("تزریق")) return [...base, "forms", "injection-plan", "qc-inspections", "warehouse", "transfer"];
  if (roleTitle.includes("QC")) return [...base, "qc-inspections", "nonconformities", "transfer", "lot-traceability"];
  if (roleTitle.includes("سرپرست انبارها")) return [...base, "warehouse", "inventory-counts", "cleanroom-requests", "sterile-dispatch", "transfer", "purchase", "material-needs", "lot-traceability"];
  if (roleTitle.includes("انبار کلین")) return [...base, "warehouse", "inventory-counts", "cleanroom-requests", "transfer"];
  if (roleTitle.includes("بسته‌بندی")) return [...base, "forms", "module", "packaging", "warehouse", "transfer"];
  if (roleTitle.includes("اداری")) return [...base, "purchase", "finance", "payroll", "shift-definitions"];
  return base;
}

function defaultPermission(roleTitle: string, viewId: string): RolePermission {
  const visible = defaultVisibleViews(roleTitle).includes(viewId);
  const administrator = roleTitle.includes("ادمین سیستم") || roleTitle.includes("مدیر کل");
  const supervisor = administrator || /مدیر تولید|برنامه.?ریزی|سرپرست تولید|سرپرست QC|سرپرست انبارها/.test(roleTitle);
  return { roleTitle, viewId, canView: visible ? 1 : 0, canRecord: visible ? 1 : 0, canEdit: visible ? 1 : 0, canApprove: visible && supervisor ? 1 : 0 };
}

const users = [
  ["usr-milad-zamani", "milad.zamani", "میلاد زمانی", "مدیر تولید"],
  ["usr-yazdan", "yazdan", "آقای یزدان", "سرپرست تولید"],
  ["usr-arefnia", "arefnia", "آقای عارف‌نیا", "سرپرست تزریق"],
  ["usr-abdoli", "abdoli", "خانم عبدلی", "مسئول برنامه‌ریزی"],
  ["usr-karimi", "karimi", "خانم کریمی", "مسئول QC"],
  ["usr-ghavamzadeh", "ghavamzadeh", "خانم قوام‌زاده", "سرپرست انبارها"],
  ["usr-vahedi", "vahedi", "خانم واحدی", "مسئول انبار کلین‌روم"],
  ["usr-danesh", "danesh", "خانم دانش", "مسئول واحد بسته‌بندی"],
  ["usr-azizi", "azizi", "خانم عزیزی", "کمک‌سرپرست تولید"],
  ["usr-saghian", "saghian", "خانم سقاییان", "کارمند اداری"],
] as const;

const userFields = `id, username, display_name as displayName, role_title as roleTitle, email, mobile, avatar_key as avatarKey, must_change_pin as mustChangePin`;

async function pinHash(pin: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pin));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Cloudflare Workers currently reject PBKDF2 iteration counts above 100,000.
const PIN_ITERATIONS = 100_000;

function randomSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function strongPinHash(pin: string, salt: string, iterations = PIN_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations }, key, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, "0")).join("");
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
      mobile TEXT NOT NULL DEFAULT '',
      avatar_key TEXT NOT NULL DEFAULT '',
      pin_hash TEXT NOT NULL DEFAULT '',
      pin_salt TEXT NOT NULL DEFAULT '',
      pin_iterations INTEGER NOT NULL DEFAULT 0,
      must_change_pin INTEGER NOT NULL DEFAULT 1,
      failed_login_count INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT NOT NULL DEFAULT '',
      last_seen_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS app_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_app_sessions_expiry ON app_sessions(expires_at)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS role_permissions (
      id TEXT PRIMARY KEY NOT NULL,
      role_title TEXT NOT NULL,
      view_id TEXT NOT NULL,
      can_view INTEGER NOT NULL DEFAULT 0,
      can_record INTEGER NOT NULL DEFAULT 0,
      can_edit INTEGER NOT NULL DEFAULT 0,
      can_approve INTEGER NOT NULL DEFAULT 0,
      updated_by_user_id TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_role_permissions_role_view ON role_permissions(role_title, view_id)"),
    d1.prepare(`CREATE TABLE IF NOT EXISTS pin_reset_tokens (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      code_salt TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      used_at TEXT NOT NULL DEFAULT '',
      requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_pin_reset_tokens_user ON pin_reset_tokens(user_id, requested_at)"),
  ]);

  const columns = await d1.prepare("PRAGMA table_info(factory_users)").all<{ name: string }>();
  if (!columns.results.some((column) => column.name === "pin_hash")) {
    await d1.prepare("ALTER TABLE factory_users ADD COLUMN pin_hash TEXT NOT NULL DEFAULT ''").run();
  }
  if (!columns.results.some((column) => column.name === "email")) {
    await d1.prepare("ALTER TABLE factory_users ADD COLUMN email TEXT NOT NULL DEFAULT ''").run();
  }
  const authAdditions = [
    ["mobile", "ALTER TABLE factory_users ADD COLUMN mobile TEXT NOT NULL DEFAULT ''"],
    ["pin_salt", "ALTER TABLE factory_users ADD COLUMN pin_salt TEXT NOT NULL DEFAULT ''"],
    ["pin_iterations", "ALTER TABLE factory_users ADD COLUMN pin_iterations INTEGER NOT NULL DEFAULT 0"],
    ["must_change_pin", "ALTER TABLE factory_users ADD COLUMN must_change_pin INTEGER NOT NULL DEFAULT 1"],
    ["failed_login_count", "ALTER TABLE factory_users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0"],
    ["locked_until", "ALTER TABLE factory_users ADD COLUMN locked_until TEXT NOT NULL DEFAULT ''"],
    ["last_seen_at", "ALTER TABLE factory_users ADD COLUMN last_seen_at TEXT NOT NULL DEFAULT ''"],
    ["avatar_key", "ALTER TABLE factory_users ADD COLUMN avatar_key TEXT NOT NULL DEFAULT ''"],
  ] as const;
  const existingColumns = new Set(columns.results.map((column) => column.name));
  const missingAuthAdditions = authAdditions.filter(([name]) => !existingColumns.has(name));
  if (missingAuthAdditions.length) await d1.batch(missingAuthAdditions.map(([, sql]) => d1.prepare(sql)));

  const defaultPinHash = await pinHash("123456");
  await d1.batch(users.map((user) => d1.prepare(`INSERT OR IGNORE INTO factory_users
    (id, username, display_name, role_title, is_active, pin_hash) VALUES (?, ?, ?, ?, 1, ?)`)
    .bind(...user, defaultPinHash)));
  await d1.prepare("UPDATE factory_users SET display_name = 'خانم سقاییان', role_title = 'کارمند اداری' WHERE id = 'usr-saghian'").run();
  await d1.prepare("UPDATE factory_users SET display_name = 'خانم عبدلی', role_title = 'مسئول برنامه‌ریزی' WHERE id = 'usr-abdoli'").run();
  // The factory owner account must never lose administrative access because of an accidental role edit.
  // Previous migration form: role_title = 'مدیر تولید', is_active = 1.
  // Keep the role title selected by the manager (for example «مدیر کل»); access is
  // granted by account identity as well as the title in isProductionManager.
  await d1.prepare("UPDATE factory_users SET display_name = 'میلاد زمانی', is_active = 1 WHERE id = 'usr-milad-zamani' OR username = 'milad.zamani'").run();
  await d1.prepare("UPDATE factory_users SET pin_hash = ? WHERE pin_hash = ''").bind(defaultPinHash).run();
  const storedRoles = await d1.prepare("SELECT DISTINCT role_title as roleTitle FROM factory_users WHERE role_title <> ''").all<{ roleTitle: string }>();
  const roles = [...new Set([...storedRoles.results.map((row) => row.roleTitle), "ادمین سیستم"] )].map((roleTitle) => ({ roleTitle }));
  await d1.batch(roles.flatMap(({ roleTitle }) => permissionViews.map((viewId) => {
    const permission = defaultPermission(roleTitle, viewId);
    return d1.prepare(`INSERT OR IGNORE INTO role_permissions
      (id, role_title, view_id, can_view, can_record, can_edit, can_approve)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(`RPERM-${crypto.randomUUID()}`, roleTitle, viewId, permission.canView, permission.canRecord, permission.canEdit, permission.canApprove);
  })));
  return d1;
}

export async function permissionsForRole(roleTitle: string) {
  const d1 = await ensureAuthSchema();
  let result = await d1.prepare(`SELECT role_title as roleTitle, view_id as viewId, can_view as canView,
    can_record as canRecord, can_edit as canEdit, can_approve as canApprove
    FROM role_permissions WHERE role_title = ? ORDER BY view_id`).bind(roleTitle).all<RolePermission>();
  if (!result.results.length) {
    await d1.batch(permissionViews.map((viewId) => {
      const permission = defaultPermission(roleTitle, viewId);
      return d1.prepare(`INSERT OR IGNORE INTO role_permissions
        (id, role_title, view_id, can_view, can_record, can_edit, can_approve)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(`RPERM-${crypto.randomUUID()}`, roleTitle, viewId, permission.canView, permission.canRecord, permission.canEdit, permission.canApprove);
    }));
    result = await d1.prepare(`SELECT role_title as roleTitle, view_id as viewId, can_view as canView,
      can_record as canRecord, can_edit as canEdit, can_approve as canApprove
      FROM role_permissions WHERE role_title = ? ORDER BY view_id`).bind(roleTitle).all<RolePermission>();
  }
  return result.results;
}

export async function hasRolePermission(user: AuthUser, viewId: string, action: PermissionAction = "view") {
  if (isProductionManager(user)) return true;
  // This invariant deliberately overrides old role_permission rows as well as
  // defaults for roles created in the future. Fine-grained purchase actions
  // are checked by the purchase endpoint after this page-level gate.
  if (viewId === "purchase" && (action === "view" || action === "record")) return true;
  const isYazdanOrAzizi = user.id === "usr-yazdan" || user.id === "usr-azizi" || user.username === "yazdan" || user.username === "azizi";
  const isArefnia = user.id === "usr-arefnia" || user.username === "arefnia";
  // Operational access is identity-bound so stale role rows cannot make the
  // production and injection forms disappear for their assigned owners.
  if (isYazdanOrAzizi && ["module", "work-orders", "production-dossier", "forms", "cleanroom-requests", "warehouse"].includes(viewId)) return true;
  if (isArefnia && ["forms", "injection-plan"].includes(viewId)) return true;
  const permissions = user.permissions?.length ? user.permissions : await permissionsForRole(user.roleTitle);
  const permission = permissions.find((row) => row.viewId === viewId);
  if (!permission) return false;
  if (action === "record") return Boolean(permission.canView) && Boolean(permission.canRecord);
  if (action === "edit") return Boolean(permission.canView) && Boolean(permission.canEdit);
  if (action === "approve") return Boolean(permission.canView) && Boolean(permission.canApprove);
  return Boolean(permission.canView);
}

export async function requireRolePermission(user: AuthUser, viewId: string, action: PermissionAction = "view") {
  if (!await hasRolePermission(user, viewId, action)) throw new Error("ROLE_PERMISSION_DENIED");
}

export async function listRoleAccess(manager: AuthUser) {
  if (!isProductionManager(manager)) throw new Error("FORBIDDEN");
  const d1 = await ensureAuthSchema();
  const storedRoles = await d1.prepare(`SELECT roleTitle FROM (
    SELECT DISTINCT role_title as roleTitle FROM factory_users WHERE role_title <> ''
    UNION SELECT DISTINCT role_title as roleTitle FROM role_permissions WHERE role_title <> ''
  ) ORDER BY roleTitle`).all<{ roleTitle: string }>();
  const roles = [...new Set([...storedRoles.results.map((row) => row.roleTitle), "ادمین سیستم"])]
    .sort((a, b) => a.localeCompare(b, "fa"))
    .map((roleTitle) => ({ roleTitle }));
  // `roles` is a normalized local array, unlike a D1 query result. Reading
  // `.results` here broke the whole role-definition screen after migration.
  for (const { roleTitle } of roles) await permissionsForRole(roleTitle);
  const permissions = await d1.prepare(`SELECT role_title as roleTitle, view_id as viewId, can_view as canView,
    can_record as canRecord, can_edit as canEdit, can_approve as canApprove
    FROM role_permissions ORDER BY role_title, view_id`).all<RolePermission>();
  return { roles: roles.map((row) => row.roleTitle), permissions: permissions.results };
}

export async function saveRoleAccess(manager: AuthUser, roleTitle: string, permissions: RolePermission[]) {
  if (!isProductionManager(manager)) throw new Error("FORBIDDEN");
  const normalizedRole = roleTitle.trim();
  if (!normalizedRole) throw new Error("ROLE_REQUIRED");
  const d1 = await ensureAuthSchema();
  const byView = new Map(permissions.map((permission) => [permission.viewId, permission]));
  await d1.batch(permissionViews.map((viewId) => {
    const permission = byView.get(viewId) ?? defaultPermission(normalizedRole, viewId);
    const protectManager = normalizedRole.includes("مدیر تولید") && (viewId === "dashboard" || viewId === "admin");
    const hasActionAccess = Boolean(permission.canRecord || permission.canEdit || permission.canApprove);
    const canView = protectManager ? 1 : Number(Boolean(permission.canView) || hasActionAccess);
    return d1.prepare(`INSERT INTO role_permissions
      (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(role_title, view_id) DO UPDATE SET can_view = excluded.can_view,
      can_record = excluded.can_record, can_edit = excluded.can_edit, can_approve = excluded.can_approve,
      updated_by_user_id = excluded.updated_by_user_id, updated_at = CURRENT_TIMESTAMP`)
      .bind(`RPERM-${crypto.randomUUID()}`, normalizedRole, viewId, canView, Number(Boolean(permission.canRecord)), Number(Boolean(permission.canEdit)), Number(Boolean(permission.canApprove)), manager.id);
  }));
  await writeAudit(manager, { area: "access", action: "update_role_permissions", entityType: "role", entityId: normalizedRole, summary: `سطح دسترسی نقش «${normalizedRole}» ویرایش شد`, after: permissions });
  return listRoleAccess(manager);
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
    u.display_name as displayName, u.role_title as roleTitle, u.email as email, u.mobile as mobile,
    u.avatar_key as avatarKey, u.must_change_pin as mustChangePin FROM app_sessions s
    JOIN factory_users u ON u.id = s.user_id
    WHERE s.id = ? AND s.expires_at > CURRENT_TIMESTAMP AND u.is_active = 1`).bind(id).first<AuthUser>();
  return user ? { ...user, permissions: await permissionsForRole(user.roleTitle) } : null;
}

export async function requireSessionUser(request: Request) {
  const user = await getSessionUser(request);
  if (!user) throw new Error("AUTH_REQUIRED");
  if (Number(user.mustChangePin)) throw new Error("PIN_CHANGE_REQUIRED");
  return user;
}

export async function startSession(identity: string, pin: string) {
  const d1 = await ensureAuthSchema();
  const normalizedIdentity = identity.trim().toLowerCase();
  const user = await d1.prepare(`SELECT ${userFields}, pin_hash as pinHash, pin_salt as pinSalt,
    pin_iterations as pinIterations, failed_login_count as failedLoginCount, locked_until as lockedUntil
    FROM factory_users WHERE (lower(username) = ? OR lower(email) = ?) AND is_active = 1 LIMIT 1`)
    .bind(normalizedIdentity, normalizedIdentity).first<AuthUser & { pinHash: string; pinSalt: string; pinIterations: number; failedLoginCount: number; lockedUntil: string }>();
  if (!user) { await pinHash(pin); return null; }
  if (user.lockedUntil && user.lockedUntil > new Date().toISOString().replace("T", " ").slice(0, 19)) return { locked: true as const };
  const valid = Number(user.pinIterations) > 0 && user.pinSalt
    ? user.pinHash === await strongPinHash(pin, user.pinSalt, Number(user.pinIterations))
    : user.pinHash === await pinHash(pin);
  if (!valid) {
    const nextCount = Number(user.failedLoginCount || 0) + 1;
    await d1.prepare(`UPDATE factory_users SET failed_login_count = ?,
      locked_until = CASE WHEN ? >= 5 THEN datetime('now', '+15 minutes') ELSE locked_until END WHERE id = ?`)
      .bind(nextCount, nextCount, user.id).run();
    return null;
  }
  const upgrades = [d1.prepare("UPDATE factory_users SET failed_login_count = 0, locked_until = '' WHERE id = ?").bind(user.id)];
  if (!Number(user.pinIterations) || !user.pinSalt) {
    const salt = randomSalt();
    let upgradedHash: string;
    try {
      upgradedHash = await strongPinHash(pin, salt);
    } catch (cause) {
      throw new Error("AUTH_PIN_UPGRADE_HASH_FAILED", { cause });
    }
    upgrades.push(d1.prepare("UPDATE factory_users SET pin_hash = ?, pin_salt = ?, pin_iterations = ? WHERE id = ?")
      .bind(upgradedHash, salt, PIN_ITERATIONS, user.id));
  }
  try {
    await d1.batch(upgrades);
  } catch (cause) {
    throw new Error("AUTH_ACCOUNT_UPDATE_FAILED", { cause });
  }
  const id = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
  try {
    await d1.prepare("DELETE FROM app_sessions WHERE expires_at <= CURRENT_TIMESTAMP").run();
    await d1.prepare("INSERT INTO app_sessions (id, user_id, expires_at) VALUES (?, ?, datetime('now', '+12 hours'))").bind(id, user.id).run();
  } catch (cause) {
    throw new Error("AUTH_SESSION_CREATE_FAILED", { cause });
  }
  return { id, user: { id: user.id, username: user.username, displayName: user.displayName, roleTitle: user.roleTitle, email: user.email, mobile: user.mobile, avatarKey: user.avatarKey, mustChangePin: user.mustChangePin, permissions: await permissionsForRole(user.roleTitle) } };
}

export async function endSession(request: Request) {
  const id = sessionId(request);
  if (!id) return;
  const d1 = await ensureAuthSchema();
  await d1.prepare("DELETE FROM app_sessions WHERE id = ?").bind(id).run();
}

export function roleAllowsWorkflow(user: AuthUser, formType: string) {
  if (isProductionManager(user)) return formType !== "qc";
  if (user.roleTitle.includes("تزریق")) return formType === "injection";
  if (user.roleTitle.includes("QC")) return false;
  return /سرپرست تولید|کمک.?سرپرست تولید|بسته.?بندی/.test(user.roleTitle) && formType === "production";
}

export function roleAllowsModuleRecord(user: AuthUser) {
  return isProductionManager(user) || /سرپرست تولید|کمک.?سرپرست تولید|بسته.?بندی/.test(user.roleTitle);
}

export function canCreatePurchaseRequest(user: AuthUser) {
  return Boolean(user.id);
}

export function isPurchaser(user: AuthUser) {
  return user.id === "usr-saghian" || user.username === "saghian";
}

export function isPurchaseWarehouseReceiver(user: AuthUser) {
  return user.id === "usr-ghavamzadeh" || user.username === "ghavamzadeh";
}

export function isProductionManager(user: AuthUser) {
  return user.id === "usr-milad-zamani" || user.username === "milad.zamani" || user.displayName === "میلاد زمانی" || user.roleTitle.includes("مدیر تولید") || user.roleTitle.includes("مدیر کل") || user.roleTitle.includes("ادمین سیستم");
}

export function isProductionPlanner(user: AuthUser) {
  return isProductionManager(user) || /برنامه.?ریزی/.test(user.roleTitle);
}

export function canViewProductionData(user: AuthUser) {
  return isProductionPlanner(user) || /سرپرست تولید|کمک.?سرپرست تولید|تزریق|QC|بسته.?بندی/.test(user.roleTitle);
}

export function canViewPurchasing(user: AuthUser) {
  return Boolean(user.id);
}

export function canViewModuleRecords(user: AuthUser) {
  return isProductionManager(user) || /سرپرست تولید|کمک.?سرپرست تولید|بسته.?بندی/.test(user.roleTitle);
}

export function canViewManagementReports(user: AuthUser) {
  return isProductionPlanner(user) || user.roleTitle.includes("سرپرست تولید");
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
    if (newPin) {
      const salt = randomSalt();
      await d1.prepare("UPDATE factory_users SET username = ?, display_name = ?, role_title = ?, email = ?, is_active = ?, pin_hash = ?, pin_salt = ?, pin_iterations = ?, must_change_pin = 1 WHERE id = ?")
        .bind(username, displayName, roleTitle, email, payload.isActive === false ? 0 : 1, await strongPinHash(newPin, salt), salt, PIN_ITERATIONS, id).run();
    }
    else await d1.prepare("UPDATE factory_users SET username = ?, display_name = ?, role_title = ?, email = ?, is_active = ? WHERE id = ?").bind(username, displayName, roleTitle, email, payload.isActive === false ? 0 : 1, id).run();
  } else {
    const newId = `usr-${crypto.randomUUID().slice(0, 10)}`;
    if (!newPin) throw new Error("PIN_REQUIRED");
    const salt = randomSalt();
    await d1.prepare("INSERT INTO factory_users (id, username, display_name, role_title, email, is_active, pin_hash, pin_salt, pin_iterations, must_change_pin) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 1)")
      .bind(newId, username, displayName, roleTitle, email, await strongPinHash(newPin, salt), salt, PIN_ITERATIONS).run();
  }
  await writeAudit(manager, { area: "access", action: id ? "update_user" : "create_user", entityType: "user", entityId: id || username, summary: `${id ? "کاربر ویرایش شد" : "کاربر جدید ساخته شد"}: ${displayName}`, after: { username, displayName, roleTitle, email, isActive: payload.isActive !== false, pinReset: Boolean(newPin) } });
  return d1.prepare("SELECT id, username, display_name as displayName, role_title as roleTitle, email, mobile, avatar_key as avatarKey, is_active as isActive, must_change_pin as mustChangePin FROM factory_users ORDER BY rowid").all();
}

export async function updateUserProfile(user: AuthUser, payload: { email?: string; mobile?: string; currentPin?: string; newPin?: string }) {
  const d1 = await ensureAuthSchema();
  const email = String(payload.email ?? user.email).trim().toLowerCase();
  const mobile = String(payload.mobile ?? user.mobile).trim().replace(/[\s-]/g, "");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("EMAIL_INVALID");
  if (mobile && !/^(?:\+98|0098|98|0)?9\d{9}$/.test(mobile)) throw new Error("MOBILE_INVALID");
  const newPin = String(payload.newPin ?? "");
  if (newPin && newPin.length < 6) throw new Error("PIN_SHORT");
  if (newPin) {
    const current = await d1.prepare("SELECT pin_hash as pinHash, pin_salt as pinSalt, pin_iterations as pinIterations FROM factory_users WHERE id = ?").bind(user.id).first<{ pinHash: string; pinSalt: string; pinIterations: number }>();
    const currentPin = String(payload.currentPin ?? "");
    const valid = current && Number(current.pinIterations) > 0 && current.pinSalt
      ? current.pinHash === await strongPinHash(currentPin, current.pinSalt, Number(current.pinIterations))
      : current?.pinHash === await pinHash(currentPin);
    if (!valid) throw new Error("PIN_CURRENT_INVALID");
    const salt = randomSalt();
    await d1.prepare("UPDATE factory_users SET email = ?, mobile = ?, pin_hash = ?, pin_salt = ?, pin_iterations = ?, must_change_pin = 0 WHERE id = ?")
      .bind(email, mobile, await strongPinHash(newPin, salt), salt, PIN_ITERATIONS, user.id).run();
  } else {
    await d1.prepare("UPDATE factory_users SET email = ?, mobile = ? WHERE id = ?").bind(email, mobile, user.id).run();
  }
  return d1.prepare(`SELECT ${userFields} FROM factory_users WHERE id = ?`).bind(user.id).first<AuthUser>();
}

function normalizedMobile(value: string) {
  return value.replace(/[\s-]/g, "").replace(/^0098/, "0").replace(/^\+98/, "0").replace(/^98(?=9)/, "0");
}

export async function requestPinRecovery(identityValue: string, contactValue: string) {
  const d1 = await ensureAuthSchema();
  const identity = String(identityValue || "").trim().toLowerCase();
  const contact = String(contactValue || "").trim().toLowerCase();
  if (!identity || !contact) return { accepted: false, mobile: "", code: "" };
  const user = await d1.prepare(`SELECT ${userFields} FROM factory_users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1`)
    .bind(identity, identity).first<AuthUser>();
  const contactMatches = user && normalizedMobile(contact) === normalizedMobile(user.mobile);
  if (!user || !contactMatches || !user.mobile) return { accepted: false, mobile: "", code: "" };
  const latest = await d1.prepare("SELECT requested_at as requestedAt FROM pin_reset_tokens WHERE user_id = ? ORDER BY requested_at DESC LIMIT 1").bind(user.id).first<{ requestedAt: string }>();
  if (latest?.requestedAt && Date.now() - Date.parse(`${latest.requestedAt}Z`) < 60_000) throw new Error("RESET_RATE_LIMITED");
  const code = temporaryPin(); const salt = randomSalt(); const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  await d1.prepare(`INSERT INTO pin_reset_tokens (id, user_id, code_hash, code_salt, expires_at)
    VALUES (?, ?, ?, ?, ?)`)
    .bind(`PRT-${crypto.randomUUID()}`, user.id, await strongPinHash(code, salt), salt, expiresAt).run();
  return { accepted: true, mobile: normalizedMobile(user.mobile), code };
}

export async function resetPinWithSmsCode(identityValue: string, codeValue: string, newPinValue: string) {
  const d1 = await ensureAuthSchema();
  const identity = String(identityValue || "").trim().toLowerCase(); const code = String(codeValue || "").trim(); const newPin = String(newPinValue || "").trim();
  if (newPin.length < 6) throw new Error("PIN_SHORT");
  const user = await d1.prepare(`SELECT ${userFields} FROM factory_users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1`).bind(identity, identity).first<AuthUser>();
  if (!user) throw new Error("RESET_CODE_INVALID");
  const token = await d1.prepare(`SELECT id, code_hash as codeHash, code_salt as codeSalt, expires_at as expiresAt, attempt_count as attemptCount
    FROM pin_reset_tokens WHERE user_id = ? AND used_at = '' ORDER BY requested_at DESC LIMIT 1`).bind(user.id).first<{ id: string; codeHash: string; codeSalt: string; expiresAt: string; attemptCount: number }>();
  if (!token || Date.parse(token.expiresAt) < Date.now() || Number(token.attemptCount) >= 5) throw new Error("RESET_CODE_INVALID");
  const valid = token.codeHash === await strongPinHash(code, token.codeSalt);
  if (!valid) { await d1.prepare("UPDATE pin_reset_tokens SET attempt_count = attempt_count + 1 WHERE id = ?").bind(token.id).run(); throw new Error("RESET_CODE_INVALID"); }
  const salt = randomSalt();
  await d1.batch([
    d1.prepare("UPDATE factory_users SET pin_hash = ?, pin_salt = ?, pin_iterations = ?, must_change_pin = 0, failed_login_count = 0, locked_until = '' WHERE id = ?").bind(await strongPinHash(newPin, salt), salt, PIN_ITERATIONS, user.id),
    d1.prepare("UPDATE pin_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?").bind(token.id),
  ]);
  return { reset: true };
}

function temporaryPin() { const value = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000; return String(value).padStart(6, "0"); }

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
