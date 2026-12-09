import {operationRows,mergeOperationRows} from './access-operations.mjs';
import {enforceRequestOperation,tehranPaymentsExportScope} from '../app/lib/access-operations.mjs';
import { CURRENT_PASSWORD_POLICY_VERSION, evaluateNewPassword, passwordPolicyErrorPayload } from "../app/lib/password-policy.mjs";
import {monthlyPlanPermission} from "../app/lib/monthly-plan-policy.mjs";
import {injectionSubstitutePermissions,accessParent, flowReportScope, isProtectedAccessScope, permissionAllows, resolveAccess,purchaseStageAssigned,isFactoryManagerTehranAccount} from "../app/lib/access-policy.mjs";
import { getRuntimeD1 } from "./runtime-schema";
import {browserSessionDuration,credentialSessionRevocations,sessionCookieId,sessionRequestMetadata} from './session-management.mjs';
import { writeAudit } from "./audit";
import { roleAllowsView } from "../app/lib/role-policy.mjs";
import { isFactoryManager, isSystemOwner, isProductionManager, isProductionPlanner } from "../app/lib/system-access.mjs";
import { isGoodsKeeper, legacyLeaveManagerId, systemOwnerScope } from "../app/lib/jk4-access-names.mjs";
import { apiReadScopeViews, isApiReadScope } from "./api-v1-auth";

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
  accessResolved?: boolean;
};

export type RolePermission = {
  roleTitle: string;
  viewId: string;
  canView: number;
  canRecord: number;
  canEdit: number;
  canApprove: number;
  canDelete?:number;canExport?:number;canPrint?:number;
  inheritedOrgChart?:boolean;
  canRecordDirectChat?:boolean;
};

export type PermissionAction = "view" | "record" | "edit" | "approve" | "delete" | "export" | "print";

const permissionViews = ["dashboard", "daily-reports", "chat", "ppc", "module", "plan", "work-orders", "production-dossier", "progress", "injection-plan", "qc-inspections", "nonconformities", "bom", "master-definitions", "material-needs", "warehouse", "inventory-counts", "cleanroom-requests", "packaging", "sterile-dispatch", "transfer", "exit-permits", "purchase", "finance", "forms", "reports", "monthly-closing", "consumption-variance", "lot-traceability", "performance", "payroll", "leave", "shift-definitions", "system-alerts", "admin", "backup"] as const;

const userFields = `id, username, display_name as displayName, role_title as roleTitle, email, mobile, avatar_key as avatarKey, 0 as mustChangePin`;

async function pinHash(pin: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pin));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Cloudflare Workers currently reject PBKDF2 iteration counts above 100,000.
const PIN_ITERATIONS = 100_000;
// Public equalizer for an identity that resolves to nobody. Not an account credential.
const UNKNOWN_LOGIN_PIN_SALT = "bpa-erp-unknown-login-pin";

function randomSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function strongPinHash(pin: string, salt: string, iterations = PIN_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations }, key, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function permissionsForRole(roleTitle: string) {
  const d1 = getRuntimeD1();
  const result = await d1.prepare(`SELECT role_title as roleTitle, view_id as viewId, can_view as canView,
    can_record as canRecord, can_edit as canEdit, can_approve as canApprove
    FROM role_permissions WHERE role_title = ? ORDER BY view_id`).bind(roleTitle).all<RolePermission>();
  return result.results.map(row => roleAllowsView(roleTitle, accessParent(row.viewId)) ? row : { ...row, canView: 0, canRecord: 0, canEdit: 0, canApprove: 0 });
}

export async function hasRolePermission(user: AuthUser, viewId: string, action: PermissionAction = "view") {
  if (user.accessResolved) {
    if (accessParent(viewId) === "plan" && !monthlyPlanPermission(user,action)) return false;
    return permissionAllows(user,viewId,action);
  }
  const permissions = await permissionsForUser(user,user.permissions?.length ? user.permissions : undefined);
  const resolved={...user,permissions,accessResolved:true};
  if (accessParent(viewId) === "plan" && !monthlyPlanPermission(resolved,action)) return false;
  return permissionAllows(resolved,viewId,action);
}

export async function assignedPermissionsForUser(user:Pick<AuthUser,'id'|'displayName'|'roleTitle'>, existing?:RolePermission[]):Promise<RolePermission[]> {
  const granted = existing || await permissionsForRole(user.roleTitle);
  // jk4: system-owner is a role grant; a second auditor role holder is no longer all-zeroed.
  const effective=granted;
  // Preserve legacy document visibility and stage operations. Creation has its own keeper check.
  const purchase=effective.find((row:RolePermission)=>row.viewId==="purchase") || {roleTitle:user.roleTitle,viewId:"purchase",canView:0,canRecord:0,canEdit:0,canApprove:0};
  const factoryManager=isFactoryManager({...user,permissions:effective});
  const requestPermission=factoryManager?purchase:{...purchase,canView:1,canRecord:1};
  // The fixed report recipient retains legacy review when no role grant exists.
  // Explicit role denials stay zero; personal overrides are resolved below.
  const withPurchase=[...effective.filter((row:RolePermission)=>!['purchase','daily-reports'].includes(row.viewId)),requestPermission,
    {roleTitle:user.roleTitle,viewId:'daily-reports',canView:1,canRecord:1,canEdit:0,canApprove:Number(Boolean(effective.find((row:RolePermission)=>row.viewId==='daily-reports')?.canApprove))}];
  // This grants the personal entry point only; the API limits every row to
  // the uniquely linked employee or the owner's explicitly assigned team.
  if(!user.id)return withPurchase.filter(row=>row.viewId!=="leave");
  if(factoryManager)return withPurchase;
  return [...withPurchase.filter(row=>row.viewId!=="leave"),{roleTitle:user.roleTitle,viewId:"leave",canView:1,canRecord:1,canEdit:1,canApprove:Number(Boolean(effective.find(row=>row.viewId==='leave')?.canApprove))}];
}

export async function permissionsForUser(user:Pick<AuthUser,'id'|'displayName'|'roleTitle'>, existing?:RolePermission[], includeOverrides=true, useAccountDefaults=true):Promise<RolePermission[]> {
  // Bearer reads retain their explicit role baseline; session-only entry-point
  // defaults must not widen an existing API key. Both use the same overrides.
  const assigned = useAccountDefaults ? await assignedPermissionsForUser(user,existing) : existing || await permissionsForRole(user.roleTitle);
  const assignedWithExport=assigned.map((row:RolePermission)=>row.viewId===flowReportScope?{...row,canExport:Number(row.canExport??row.canView)}:row);
  const base = mergeOperationRows(assignedWithExport,await operationRows(getRuntimeD1(),'role',user.roleTitle));
  // Owner report, daily-log, and injection stages come from role_permissions (0129), not an account id.
    const overrides=includeOverrides?(await getRuntimeD1().prepare(`SELECT view_id as viewId,can_view as canView,can_record as canRecord,can_edit as canEdit,can_approve as canApprove FROM user_permission_overrides WHERE user_id=?`).bind(user.id).all<RolePermission>()).results:[];
  const personalOperations=includeOverrides?await operationRows(getRuntimeD1(),'user',user.id):[];
  const result=resolveAccess(user.roleTitle,base,mergeOperationRows(overrides,personalOperations,base),useAccountDefaults?user.id:'') as RolePermission[];
  // Parent monthly-plan flags follow the explicit plan:monthly grant, never an account id.
  const monthly=result.find(row=>row.viewId==='plan:monthly');
  const factoryManager=isFactoryManager({...user,permissions:result});
  const protectedPermissions=result.map(row=>{
    const parent=accessParent(row.viewId);
    const effective=parent==='plan'&&row.viewId!=='plan:monthly'?{...row,
      canView:Number(Boolean(monthly?.canView && row.canView)),
      canRecord:Number(Boolean(monthly?.canRecord && row.canRecord)),
      canEdit:Number(Boolean(monthly?.canEdit && row.canEdit)),
      canApprove:Number(Boolean(monthly?.canApprove && row.canApprove))}:row;
    if(!factoryManager)return effective;
    if(row.viewId===tehranPaymentsExportScope&&useAccountDefaults&&isFactoryManagerTehranAccount(user)){
      const allow=Number(Boolean(overrides.find(grant=>grant.viewId===tehranPaymentsExportScope)?.canView&&
        personalOperations.find(grant=>grant.viewId===tehranPaymentsExportScope)?.canExport));
      return {...effective,canView:allow,canExport:allow,canRecord:0,canEdit:0,canApprove:0,canDelete:0,canPrint:0};
    }
    if(row.viewId==='org-chart'){
      if(!row.inheritedOrgChart)return row;
      // Factory managers have no general payroll edit, but legacy HR managers keep chart edits.
      const edit=useAccountDefaults&&legacyLeaveManagerId(user.id);
      return {...row,canView:Number(edit||Boolean(result.find(permission=>permission.viewId==='leave')?.canView)),canEdit:Number(edit)};
    }
    const hidden=['admin','backup','finance','payroll'].includes(parent)||['purchase:buy','purchase:receive'].includes(row.viewId);
    // An account override on the exit-permit document itself stays effective.
    // Stage rows and every other factory-manager limit stay clamped.
    const exitPermitAccount=row.viewId==='exit-permits';
    return {...effective,
      ...(row.viewId==="chat" ? {canRecordDirectChat:Boolean(effective.canView && effective.canRecord)} : {}),
      canView:hidden?0:effective.canView,
      canRecord:['leave','daily-reports'].includes(row.viewId)||exitPermitAccount?effective.canRecord:0,
      canApprove:['leave','purchase','exit-permits'].includes(row.viewId)?effective.canApprove:0,
      canEdit:exitPermitAccount?effective.canEdit:0,
      canDelete:0,
      canExport:exitPermitAccount?effective.canExport:0,
      canPrint:exitPermitAccount?effective.canPrint:0};
  });
  return useAccountDefaults && includeOverrides ? injectionSubstitutePermissions(getRuntimeD1(),user.id,protectedPermissions) : protectedPermissions;
}

export async function requireRolePermission(user: AuthUser, viewId: string, action: PermissionAction = "view") {
  if (!await hasRolePermission(user, viewId, action)) throw new Error("ROLE_PERMISSION_DENIED");
}

export async function listRoleAccess(manager: AuthUser) {
  if (!await hasRolePermission(manager, "admin:roles", "view")) throw new Error("FORBIDDEN");
  const d1 = getRuntimeD1();
  const storedRoles = await d1.prepare(`SELECT roleTitle FROM (
    SELECT DISTINCT role_title as roleTitle FROM factory_users WHERE role_title <> ''
    UNION SELECT DISTINCT role_title as roleTitle FROM role_permissions WHERE role_title <> ''
  ) ORDER BY roleTitle`).all<{ roleTitle: string }>();
  const roles = [...new Set([...storedRoles.results.map((row) => row.roleTitle), "ادمین سیستم"])]
    .sort((a, b) => a.localeCompare(b, "fa"))
    .map((roleTitle) => ({ roleTitle }));
  // `roles` is a normalized local array, unlike a D1 query result. Reading
  // `.results` here broke the whole role-definition screen after migration.
  const permissions = await d1.prepare(`SELECT role_title as roleTitle, view_id as viewId, can_view as canView,
    can_record as canRecord, can_edit as canEdit, can_approve as canApprove
    FROM role_permissions ORDER BY role_title, view_id`).all<RolePermission>();
  return { roles: roles.map((row) => row.roleTitle), permissions: permissions.results.map(row => roleAllowsView(row.roleTitle, accessParent(row.viewId)) ? row : { ...row, canView: 0, canRecord: 0, canEdit: 0, canApprove: 0 }) };
}

export async function createRoleAccess(manager: AuthUser, roleTitle: string) {
  if (!await hasRolePermission(manager, "admin:roles", "edit")) throw new Error("FORBIDDEN");
  const title = roleTitle.trim().replace(/\s+/g, " ").replace(/ي/g, "ی").replace(/ك/g, "ک");
  if (!title || title.length > 100) throw new Error("نام نقش باید بین ۱ تا ۱۰۰ نویسه باشد.");
  const current = await listRoleAccess(manager);
  const normalize = (value: string) => value.replace(/[\s\u200c]+/g, " ").replace(/ي/g, "ی").replace(/ك/g, "ک").trim();
  const existing = current.roles.find(name => normalize(name) === normalize(title));
  if (existing) return { ...current, roleTitle: existing, created: false };
  // Concurrent creates and older clients must never overwrite a role's grants.
  return { ...await saveRoleAccess(manager, title, [], true), roleTitle: title, created: true };
}

export async function saveRoleAccess(manager: AuthUser, roleTitle: string, permissions: RolePermission[], createOnly = false) {
  if (!await hasRolePermission(manager, "admin:roles", "edit")) throw new Error("FORBIDDEN");
  const normalizedRole = roleTitle.trim();
  if (!normalizedRole) throw new Error("ROLE_REQUIRED");
  const d1 = getRuntimeD1();
  if(!isSystemOwner(manager)&&(await permissionsForRole(normalizedRole)).some(row=>isProtectedAccessScope(row.viewId)&&row.canView))throw new Error('FORBIDDEN');
  const byView = new Map(permissions.map((permission) => [permission.viewId, permission]));
  await d1.batch([...permissionViews.map((viewId) => {
    const permission = (roleAllowsView(normalizedRole, viewId) ? byView.get(viewId) : undefined) ?? { roleTitle: normalizedRole, viewId, canView: 0, canRecord: 0, canEdit: 0, canApprove: 0 };
    const hasActionAccess = Boolean(permission.canRecord || permission.canEdit || permission.canApprove);
    // Store role grants here; account-level boundaries and universal purchase
    // request access are applied later by permissionsForUser.
    const canView = viewId === "dashboard" ? 1 : Number(Boolean(permission.canView) || hasActionAccess);
    return d1.prepare(`INSERT INTO role_permissions
      (id, role_title, view_id, can_view, can_record, can_edit, can_approve, updated_by_user_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(role_title, view_id) ${createOnly ? "DO NOTHING" : `DO UPDATE SET can_view = excluded.can_view,
      can_record = excluded.can_record, can_edit = excluded.can_edit, can_approve = excluded.can_approve,
      updated_by_user_id = excluded.updated_by_user_id, updated_at = CURRENT_TIMESTAMP`}`)
      .bind(`RPERM-${crypto.randomUUID()}`, normalizedRole, viewId, canView, Number(Boolean(permission.canRecord)), Number(Boolean(permission.canEdit)), Number(Boolean(permission.canApprove)), manager.id);
  }),d1.prepare(`INSERT INTO access_subject_versions(subject_type,subject_id,revision) VALUES ('role',?,1) ON CONFLICT(subject_type,subject_id) DO UPDATE SET revision=revision+1`).bind(normalizedRole),
  d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name) VALUES (?,'access',?,'role',?,?,'{}',?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,createOnly?'create_role':'update_role_permissions',normalizedRole,`سطح دسترسی نقش «${normalizedRole}» ویرایش شد`,JSON.stringify(permissions),manager.id,manager.displayName)]);
  return listRoleAccess(manager);
}

export async function listUsers() {
  const d1 = getRuntimeD1();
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
  const d1 = getRuntimeD1();
  const user = await d1.prepare(`SELECT u.id as id, u.username as username,
    u.display_name as displayName, u.role_title as roleTitle, u.email as email, u.mobile as mobile,
    u.avatar_key as avatarKey, 0 as mustChangePin FROM app_sessions s
    JOIN factory_users u ON u.id = s.user_id
    WHERE s.id = ? AND s.expires_at > CURRENT_TIMESTAMP AND s.revoked_at = '' AND u.is_active = 1`).bind(id).first<AuthUser>();
  return user ? { ...user, accessResolved:true, permissions: await permissionsForUser(user) } : null;
}

export async function requireSessionUser(request: Request) {
  const user = await getSessionUser(request);
  if (!user) throw new Error("AUTH_REQUIRED");
  await enforceRequestOperation(user,request,hasRolePermission);
  return user;
}

export async function startSession(identity: string, pin: string, request?:Request) {
  const d1 = getRuntimeD1();
  const account = await findLoginUser(identity);
  const user = account ? await d1.prepare(`SELECT ${userFields}, pin_hash as pinHash, pin_salt as pinSalt,
    pin_iterations as pinIterations, failed_login_count as failedLoginCount, locked_until as lockedUntil
    FROM factory_users WHERE id = ? AND is_active = 1`)
    .bind(account.id).first<AuthUser & { pinHash: string; pinSalt: string; pinIterations: number; failedLoginCount: number; lockedUntil: string }>() : null;
  if (!user) { await strongPinHash(pin, UNKNOWN_LOGIN_PIN_SALT, PIN_ITERATIONS); return null; }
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
  const upgrades = [d1.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1 AND pin_hash=?) THEN 1 ELSE json('AUTH_CREDENTIAL_CHANGED') END").bind(user.id,user.pinHash),d1.prepare("UPDATE factory_users SET failed_login_count = 0, locked_until = '' WHERE id = ?").bind(user.id)];
  let verifiedHash=user.pinHash;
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
    verifiedHash=upgradedHash;
  }
  try {
    await d1.batch(upgrades);
  } catch (cause) {
    throw new Error("AUTH_ACCOUNT_UPDATE_FAILED", { cause });
  }
  const factor=await d1.prepare("SELECT method FROM user_mfa WHERE user_id=? AND method<>'none'").bind(user.id).first<{method:string}>();
  if(factor)return {secondFactorRequired:true as const,userId:user.id,credentialHash:verifiedHash};
  return createUserSession(user,verifiedHash,request);
}

async function createUserSession(user: AuthUser, verifiedCredentialHash:string, request?:Request) {
  const d1=getRuntimeD1();
  const metadata=sessionRequestMetadata(request);
  const id = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
  try {
    await d1.prepare("DELETE FROM app_sessions WHERE expires_at <= CURRENT_TIMESTAMP").run();
    const inserted=await d1.prepare(
      "INSERT INTO app_sessions(id,user_id,expires_at,password_policy_version,device_label,browser_label,last_active_at) "+
      "SELECT ?,u.id,datetime('now',?),?,?,?,CURRENT_TIMESTAMP FROM factory_users u WHERE u.id=? AND u.is_active=1 AND u.pin_hash=? "+
      "AND NOT EXISTS(SELECT 1 FROM user_mfa WHERE user_id=u.id AND method<>'none')"
    ).bind(id,browserSessionDuration,CURRENT_PASSWORD_POLICY_VERSION,metadata.device,metadata.browser,user.id,verifiedCredentialHash).run();
    if(!Number(inserted.meta.changes))throw Error('AUTH_CREDENTIAL_CHANGED');
  } catch (cause) {
    throw new Error("AUTH_SESSION_CREATE_FAILED", { cause });
  }
  return { id, user: { id: user.id, username: user.username, displayName: user.displayName, roleTitle: user.roleTitle, email: user.email, mobile: user.mobile, avatarKey: user.avatarKey, mustChangePin: 0, accessResolved:true, permissions: await permissionsForUser(user) } };
}

export async function endSession(request: Request) {
  const id = sessionId(request);
  if (!id) return;
  const d1 = getRuntimeD1();
  const pushSchema=await d1.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='push_subscriptions'").first();
  if(pushSchema){
    const sessionHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))),b=>b.toString(16).padStart(2,'0')).join('');
    await d1.batch([d1.prepare("UPDATE push_subscriptions SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE session_hash=?").bind(sessionHash),d1.prepare("DELETE FROM app_sessions WHERE id = ?").bind(id)]);
  }else await d1.prepare("DELETE FROM app_sessions WHERE id = ?").bind(id).run();
}

export function roleAllowsWorkflow(user: AuthUser, formType: string) {
  if (isSystemOwner(user)) return formType !== "qc";
  if (user.roleTitle.includes("تزریق")) return formType === "injection";
  if (user.roleTitle.includes("QC")) return false;
  return formType === "production";
}

export function canCreatePurchaseRequest(user: AuthUser) {
  return isGoodsKeeper(user);
}

export function isPurchaser(user: AuthUser) {
  return purchaseStageAssigned(user,'buy');
}

export function isPurchaseWarehouseReceiver(user: AuthUser) {
  return purchaseStageAssigned(user,'receive');
}

export { isSystemOwner, isProductionManager, isProductionPlanner };

export function canViewProductionData(user: AuthUser) {
  return isProductionPlanner(user) || isFactoryManager(user) || /سرپرست تولید|کمک.?سرپرست تولید|تزریق|QC|بسته.?بندی/.test(user.roleTitle);
}

export function canViewPurchasing(user: AuthUser) {
  return Boolean(user.id);
}

export function canViewManagementReports(user: AuthUser) {
  return isProductionPlanner(user) || (isFactoryManager(user)&&permissionAllows(user,'reports','view')) || user.roleTitle.includes("سرپرست تولید");
}

/** Resolve the target through the same effective grants as protected operations.
 * Never classify the requester, a role label, or client-supplied flags. */
export async function newPasswordPolicyForUser(target: Pick<AuthUser, "id" | "displayName" | "roleTitle">) {
  const permissions = await permissionsForUser(target);
  const effective = { ...target, permissions };
  return {
    isOwner: target.id === "usr-milad-zamani",
    financeView: permissionAllows(effective, "finance", "view"),
    financeRecord: permissionAllows(effective, "finance", "record"),
    financeEdit: permissionAllows(effective, "finance", "edit"),
    purchaseApprove: permissionAllows(effective, "purchase", "approve"),
  };
}

async function validateNewPassword(password: string, target: Pick<AuthUser, "id" | "displayName" | "roleTitle" | "username" | "mobile">) {
  const policy = evaluateNewPassword(password, { username: target.username, mobile: target.mobile, authority: await newPasswordPolicyForUser(target) });
  if (!policy.valid) throw Object.assign(new Error("WEAK_PASSWORD"), { passwordPolicy: { code: "WEAK_PASSWORD", reasons: policy.reasons, minLength: policy.minLength } });
}

// API routes use this bounded projection; no credential or identity fields escape.
export { passwordPolicyErrorPayload };

export async function adminSaveUser(manager: AuthUser, payload: Record<string, unknown>) {
  if (!await hasRolePermission(manager, "admin:users", "edit")) throw new Error("FORBIDDEN");
  const d1 = getRuntimeD1();
  const id = String(payload.id ?? "").trim();
  const username = String(payload.username ?? "").trim().toLowerCase();
  const displayName = String(payload.displayName ?? "").trim();
  const roleTitle = String(payload.roleTitle ?? "").trim();
  const email = String(payload.email ?? "").trim().toLowerCase();
  const newPin = String(payload.newPin ?? "");
  if (!username || !displayName || !roleTitle) throw new Error("USER_FIELDS_REQUIRED");
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) throw new Error("USERNAME_INVALID");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("EMAIL_INVALID");
  const previous = id ? await d1.prepare("SELECT mobile,role_title AS roleTitle FROM factory_users WHERE id=?").bind(id).first<{mobile:string;roleTitle:string}>() : null;
  if (id && !previous) throw new Error("USER_NOT_FOUND");
  if(!isSystemOwner(manager)){
    if(previous&&await hasRolePermission({...manager,id,roleTitle:previous.roleTitle,accessResolved:false,permissions:undefined},systemOwnerScope))throw new Error('FORBIDDEN');
    if(previous?.roleTitle!==roleTitle&&(await permissionsForRole(roleTitle)).some(row=>isProtectedAccessScope(row.viewId)&&row.canView))throw new Error('FORBIDDEN');
  }
  const rawMobile = String(payload.mobile ?? previous?.mobile ?? "").trim();
  const mobile = normalizedMobile(rawMobile);
  if (rawMobile && !mobile) throw new Error("MOBILE_INVALID");
  await assertIdentityAvailable(id, username, email, mobile);
  const targetId = id || `usr-${crypto.randomUUID().slice(0, 10)}`;
  if (!id && !newPin) throw new Error("PIN_REQUIRED");
  if (newPin) await validateNewPassword(newPin, { id: targetId, username, displayName, roleTitle, mobile });
  if (id) {
    if (id === manager.id && payload.isActive === false) throw new Error("CANNOT_DISABLE_SELF");
    const updates = [];
    if (newPin) {
      const salt = randomSalt();
      updates.push(d1.prepare("UPDATE factory_users SET username = ?, display_name = ?, role_title = ?, email = ?, mobile = ?, is_active = ?, pin_hash = ?, pin_salt = ?, pin_iterations = ?, must_change_pin = 0, password_policy_version = 0 WHERE id = ?")
        .bind(username, displayName, roleTitle, email, mobile, payload.isActive === false ? 0 : 1, await strongPinHash(newPin, salt), salt, PIN_ITERATIONS, id));
    } else updates.push(d1.prepare("UPDATE factory_users SET username = ?, display_name = ?, role_title = ?, email = ?, mobile = ?, is_active = ? WHERE id = ?").bind(username, displayName, roleTitle, email, mobile, payload.isActive === false ? 0 : 1, id));
    if (mobile !== normalizedMobile(previous?.mobile || "")) updates.push(d1.prepare("UPDATE sms_login_settings SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(id));
    if(newPin||payload.isActive===false)updates.push(...await credentialSessionRevocations(d1,id));
    await d1.batch(updates);
  } else {
    const newId = targetId;
    const salt = randomSalt();
    await d1.prepare("INSERT INTO factory_users (id, username, display_name, role_title, email, mobile, is_active, pin_hash, pin_salt, pin_iterations, must_change_pin) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0)")
      .bind(newId, username, displayName, roleTitle, email, mobile, await strongPinHash(newPin, salt), salt, PIN_ITERATIONS).run();
  }
  await writeAudit(manager, { area: "access", action: id ? "update_user" : "create_user", entityType: "user", entityId: id || username, summary: `${id ? "کاربر ویرایش شد" : "کاربر جدید ساخته شد"}: ${displayName}`, after: { username, displayName, roleTitle, email, hasMobile: Boolean(mobile), isActive: payload.isActive !== false, pinReset: Boolean(newPin) } });
  return d1.prepare("SELECT id, username, display_name as displayName, role_title as roleTitle, email, mobile, avatar_key as avatarKey, is_active as isActive, 0 as mustChangePin FROM factory_users ORDER BY rowid").all();
}

export async function updateUserProfile(user: AuthUser, payload: { username?: string; email?: string; mobile?: string; currentPin?: string; newPin?: string }, request?:Request) {
  const d1 = getRuntimeD1();
  const username = String(payload.username ?? user.username).trim().toLowerCase();
  const email = String(payload.email ?? user.email).trim().toLowerCase();
  const rawMobile = String(payload.mobile ?? user.mobile).trim();
  const mobile = normalizedMobile(rawMobile);
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) throw new Error("USERNAME_INVALID");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("EMAIL_INVALID");
  if (rawMobile && !mobile) throw new Error("MOBILE_INVALID");
  await assertIdentityAvailable(user.id, username, email, mobile);
  if(normalizedMobile(mobile)!==normalizedMobile(user.mobile))await checkCurrentPassword(user,String(payload.currentPin||""));
  const newPin = String(payload.newPin ?? "");
  if (newPin) {
    const current = await d1.prepare("SELECT pin_hash as pinHash, pin_salt as pinSalt, pin_iterations as pinIterations FROM factory_users WHERE id = ?").bind(user.id).first<{ pinHash: string; pinSalt: string; pinIterations: number }>();
    const currentPin = String(payload.currentPin ?? "");
    const valid = current && Number(current.pinIterations) > 0 && current.pinSalt
      ? current.pinHash === await strongPinHash(currentPin, current.pinSalt, Number(current.pinIterations))
      : current?.pinHash === await pinHash(currentPin);
    if (!valid) throw new Error("PIN_CURRENT_INVALID");
    await validateNewPassword(newPin, { ...user, username, mobile });
    const salt = randomSalt();
    const keepSessionId=request?sessionCookieId(request):'';
    if(request&&!keepSessionId)throw Error('AUTH_REQUIRED');
    const sessionGuard=request
      ?" AND EXISTS(SELECT 1 FROM app_sessions WHERE id=? AND user_id=? AND revoked_at='' AND expires_at>CURRENT_TIMESTAMP)"
      :'';
    await d1.batch([
      d1.prepare("UPDATE factory_users SET username = ?, email = ?, mobile = ?, pin_hash = ?, pin_salt = ?, pin_iterations = ?, must_change_pin = 0, password_policy_version = ? WHERE id = ? AND is_active = 1 AND pin_hash = ?"+sessionGuard)
        .bind(username,email,mobile,await strongPinHash(newPin,salt),salt,PIN_ITERATIONS,CURRENT_PASSWORD_POLICY_VERSION,user.id,current!.pinHash,...(request?[keepSessionId,user.id]:[])),
      d1.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE abs(-9223372036854775808) END AS password_change_guard"),
      ...await credentialSessionRevocations(d1,user.id,keepSessionId),
      passwordChangeAudit(d1,user,"self_change_password"),
    ]);
  } else {
    await d1.prepare("UPDATE factory_users SET username = ?, email = ?, mobile = ? WHERE id = ?").bind(username, email, mobile, user.id).run();
  }
  if(normalizedMobile(mobile)!==normalizedMobile(user.mobile))await d1.prepare("UPDATE sms_login_settings SET enabled=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").bind(user.id).run();
  const stored = await d1.prepare(`SELECT ${userFields}, password_policy_version as passwordPolicyVersion FROM factory_users WHERE id = ?`).bind(user.id).first<AuthUser & {passwordPolicyVersion:number}>();
  const updated = stored ? (() => {
    const {passwordPolicyVersion: _historicalVersion,...profile}=stored;
    return {...profile,mustChangePin:0};
  })() : null;
  if (username !== user.username.toLowerCase()) {
    await writeAudit(user, { area: "access", action: "self_update_username", entityType: "user", entityId: user.id,
      summary: "نام کاربری حساب تغییر کرد", before: { username: user.username }, after: { username } });
  }
  return updated;
}

// One canonical identity for Iranian mobiles, independent of keyboard or country prefix.
function normalizedMobile(value: string) {
  const digits = String(value || "").replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660));
  const compact = digits.replace(/[\s()\-\u200c\u200e\u200f]/g, "");
  const local = compact.replace(/^(?:0098|\+98|98)(?=9)/, "0").replace(/^(?=9\d{9}$)/, "0");
  return /^09\d{9}$/.test(local) ? local : "";
}

function digitScript(value: string, digits: string) {
  return value.replace(/\d/g, (digit) => digits[Number(digit)] ?? digit);
}

// Compact forms normalizedMobile already accepts, so SQLite can seek the mobile index.
function mobileLookupKeys(identity: string, mobile: string) {
  const national = mobile.slice(1);
  const forms = [mobile, national, `98${national}`, `0098${national}`, `+98${national}`];
  const keys = new Set<string>([identity, mobile]);
  for (const form of forms) {
    keys.add(form);
    keys.add(digitScript(form, "۰۱۲۳۴۵۶۷۸۹"));
    keys.add(digitScript(form, "٠١٢٣٤٥٦٧٨٩"));
  }
  return [...keys];
}

function loginIdentityMatches(user: AuthUser, identity: string, mobile: string) {
  return user.username.toLowerCase() === identity || !!user.email && user.email.toLowerCase() === identity || !!mobile && (normalizedMobile(user.mobile) === mobile || normalizedMobile(user.username) === mobile);
}

async function findLoginUser(identityValue: string) {
  const identity = String(identityValue || "").trim().toLowerCase();
  if (!identity) return null;
  const mobile = normalizedMobile(identity);
  const d1 = getRuntimeD1();
  // Fetch no password hashes until the identity resolves to exactly one active account.
  const rows = !mobile
    ? await d1.prepare(`SELECT ${userFields} FROM factory_users WHERE is_active=1 AND (lower(username)=? OR lower(email)=?)`).bind(identity, identity).all<AuthUser>()
    : await lookupActiveMobileIdentity(d1, identity, mobile);
  const matches = rows.results.filter((user) => loginIdentityMatches(user, identity, mobile));
  return matches.length === 1 ? matches[0] : null;
}

async function lookupActiveMobileIdentity(d1: ReturnType<typeof getRuntimeD1>, identity: string, mobile: string) {
  const keys = mobileLookupKeys(identity, mobile);
  const marks = keys.map(() => "?").join(",");
  const [byMobile, byUsername] = await Promise.all([
    d1.prepare(`SELECT ${userFields} FROM factory_users WHERE is_active=1 AND mobile IN (${marks})`).bind(...keys).all<AuthUser>(),
    d1.prepare(`SELECT ${userFields} FROM factory_users WHERE is_active=1 AND username IN (${marks})`).bind(...keys).all<AuthUser>(),
  ]);
  const byId = new Map<string, AuthUser>();
  for (const user of [...byMobile.results, ...byUsername.results]) byId.set(user.id, user);
  return { results: [...byId.values()] };
}

async function assertIdentityAvailable(id: string, username: string, email: string, mobile: string) {
  const rows = await getRuntimeD1().prepare("SELECT id,username,email,mobile FROM factory_users WHERE id<>?").bind(id).all<{id:string;username:string;email:string;mobile:string}>();
  for (const other of rows.results) {
    const identities = [other.username, other.email].filter(Boolean).map(v => v.trim().toLowerCase());
    const otherMobile = normalizedMobile(other.mobile);
    if (identities.includes(username) || !!normalizedMobile(username) && (otherMobile === normalizedMobile(username) || identities.some(v => normalizedMobile(v) === normalizedMobile(username)))) throw new Error("USERNAME_TAKEN");
    if (email && identities.includes(email)) throw new Error("EMAIL_TAKEN");
    if (mobile && (otherMobile === mobile || identities.some(v => normalizedMobile(v) === mobile))) throw new Error("MOBILE_TAKEN");
  }
}

export async function requestPinRecovery(identityValue: string, contactValue: string) {
  const d1 = getRuntimeD1();
  const identity = String(identityValue || "").trim().toLowerCase();
  const contact = String(contactValue || "").trim().toLowerCase();
  if (!identity || !contact) return { accepted: false, mobile: "", code: "" };
  const user = await findLoginUser(identity);
  const contactMatches = user && !!normalizedMobile(contact) && normalizedMobile(contact) === normalizedMobile(user.mobile);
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
  const d1 = getRuntimeD1();
  const identity = String(identityValue || "").trim().toLowerCase(); const code = String(codeValue || "").trim(); const newPin = String(newPinValue || "");
  const user = await findLoginUser(identity);
  if (!user) throw new Error("RESET_CODE_INVALID");
  const token = await d1.prepare(`SELECT id, code_hash as codeHash, code_salt as codeSalt, expires_at as expiresAt, attempt_count as attemptCount
    FROM pin_reset_tokens WHERE user_id = ? AND used_at = '' ORDER BY requested_at DESC LIMIT 1`).bind(user.id).first<{ id: string; codeHash: string; codeSalt: string; expiresAt: string; attemptCount: number }>();
  if (!token || Date.parse(token.expiresAt) <= Date.now() || Number(token.attemptCount) >= 5) throw new Error("RESET_CODE_INVALID");
  const valid = token.codeHash === await strongPinHash(code, token.codeSalt);
  if (!valid) { await d1.prepare("UPDATE pin_reset_tokens SET attempt_count = attempt_count + 1 WHERE id = ?").bind(token.id).run(); throw new Error("RESET_CODE_INVALID"); }
  await validateNewPassword(newPin, user);
  const salt = randomSalt();
  // The batch serializes writers: recheck the verified token at the password write,
  // then consume it only if that write won. A stale reader changes neither row.
  const result = await d1.batch([
    d1.prepare(`UPDATE factory_users SET pin_hash = ?, pin_salt = ?, pin_iterations = ?, must_change_pin = 0, password_policy_version = ?, failed_login_count = 0, locked_until = ''
      WHERE id = ? AND is_active = 1 AND EXISTS (SELECT 1 FROM pin_reset_tokens
        WHERE id = ? AND user_id = ? AND used_at = '' AND attempt_count < 5
          AND julianday(expires_at) > julianday('now') AND code_hash = ? AND code_salt = ?)`)
      .bind(await strongPinHash(newPin, salt), salt, PIN_ITERATIONS, CURRENT_PASSWORD_POLICY_VERSION, user.id, token.id, user.id, token.codeHash, token.codeSalt),
    d1.prepare("UPDATE pin_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ? AND changes() = 1").bind(token.id),
    // SQLite raises on abs(min-int); a missing consumption aborts the entire batch,
    // including a password update, rather than detecting failure after commit.
    d1.prepare("SELECT CASE WHEN changes() = 1 THEN 1 ELSE abs(-9223372036854775808) END AS recovery_claim_guard"),
    ...await credentialSessionRevocations(d1,user.id),
    passwordChangeAudit(d1,user,"recover_password"),
  ]).catch((cause) => { throw new Error("RESET_CODE_INVALID", { cause }); });
  if (!Number(result[0].meta.changes) || !Number(result[1].meta.changes)) throw new Error("RESET_CODE_INVALID");
  return { reset: true };
}

function passwordChangeAudit(d1: D1Database, user: AuthUser, action: "self_change_password" | "recover_password") {
  return d1.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
    VALUES(?,'access',?,'user',?,?,'{}',?,?,?)`).bind(`AUD-${crypto.randomUUID()}`,action,user.id,
    action === "recover_password" ? "رمز حساب با کد تأیید بازیابی شد" : "رمز شخصی حساب تغییر کرد",
    JSON.stringify({passwordPolicyVersion:CURRENT_PASSWORD_POLICY_VERSION}),user.id,user.displayName);
}

function temporaryPin() { const value = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000; return String(value).padStart(6, "0"); }

function tokenHash(token: string) { return pinHash(token); }

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `bpa_live_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function createApiToken(user: AuthUser, label: string, requestedScopes: unknown = [], requestedExpiry?: string) {
  if (!Array.isArray(requestedScopes) || !requestedScopes.every(isApiReadScope)) throw new Error("API_SCOPE_INVALID");
  const scopes = [...new Set(requestedScopes)];
  for (const scope of scopes) await requireRolePermission(user, apiReadScopeViews[scope]);
  const expiresAt = requestedExpiry ?? (scopes.length ? new Date(Date.now() + 90 * 86400_000).toISOString() : "");
  if ((scopes.length && !expiresAt) || (expiresAt && (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()))) throw new Error("API_EXPIRY_INVALID");
  const d1 = getRuntimeD1();
  const token = randomToken();
  const id = `API-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await d1.prepare(`INSERT INTO api_access_tokens (id, user_id, label, token_hash, token_prefix, scopes, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, user.id, label.trim() || "اتصال خارجی", await tokenHash(token), token.slice(0, 17), JSON.stringify(scopes), expiresAt).run();
  return { id, token, label: label.trim() || "اتصال خارجی", prefix: token.slice(0, 17), scopes, expiresAt };
}

export async function listApiTokens(user: AuthUser) {
  const d1 = getRuntimeD1();
  const result = await d1.prepare(`SELECT id, label, token_prefix as prefix, last_used_at as lastUsedAt,
    created_at as createdAt, scopes, expires_at as expiresAt FROM api_access_tokens WHERE user_id = ? AND revoked_at = '' ORDER BY created_at DESC`).bind(user.id).all();
  return result.results;
}

export async function revokeApiToken(user: AuthUser, id: string) {
  const d1 = getRuntimeD1();
  await d1.prepare("UPDATE api_access_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?").bind(id, user.id).run();
}

export async function authenticateApiRequest(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!token.startsWith("bpa_live_")) return null;
  const d1 = getRuntimeD1();
  const tokenRow = await d1.prepare(`SELECT u.id as id, u.username as username, u.display_name as displayName,
    u.role_title as roleTitle, u.email as email, t.scopes, t.expires_at as expiresAt FROM api_access_tokens t
    JOIN factory_users u ON u.id = t.user_id
    WHERE t.token_hash = ? AND t.revoked_at = '' AND u.is_active = 1`).bind(await tokenHash(token)).first<AuthUser & { scopes?: string; expiresAt?: string }>();
  if (!tokenRow) return null;
  if (tokenRow.expiresAt && (!Number.isFinite(Date.parse(tokenRow.expiresAt)) || Date.parse(tokenRow.expiresAt) <= Date.now())) return null;
  let scopes: unknown;
  try { scopes = JSON.parse(tokenRow.scopes ?? "[]"); } catch { return null; }
  // Section keys must never gain the legacy production routes' broader access.
  if (!Array.isArray(scopes) || (scopes.length && new URL(request.url).pathname !== "/api/v1/health")) return null;
  return tokenRow;
}


export async function recordSessionActivity(request:Request) {
  const id=sessionId(request),db=getRuntimeD1();
  if(!id)return false;
  const result=await db.prepare("UPDATE app_sessions SET expires_at=datetime('now',?),last_active_at=CASE WHEN last_active_at IS NULL OR last_active_at<=datetime('now','-5 minutes') THEN CURRENT_TIMESTAMP ELSE last_active_at END WHERE id=? AND revoked_at='' AND expires_at>CURRENT_TIMESTAMP AND user_id IN (SELECT id FROM factory_users WHERE is_active=1)").bind(browserSessionDuration,id).run();
  return Number(result.meta.changes)>0;
}

export async function checkCurrentPassword(user:AuthUser,pin:string) {
  const current=await getRuntimeD1().prepare("SELECT pin_hash AS pinHash,pin_salt AS pinSalt,pin_iterations AS pinIterations FROM factory_users WHERE id=? AND is_active=1").bind(user.id).first<{pinHash:string;pinSalt:string;pinIterations:number}>();
  const valid=current && (current.pinIterations>0&&current.pinSalt ? current.pinHash===await strongPinHash(pin,current.pinSalt,current.pinIterations) : current.pinHash===await pinHash(pin));
  if(!valid)throw Error('PIN_CURRENT_INVALID');
  return current.pinHash;
}

export async function smsLoginSettings(user:AuthUser) {
  const factor=await getRuntimeD1().prepare("SELECT method FROM user_mfa WHERE user_id=? AND method<>'none'").bind(user.id).first();
  const row=await getRuntimeD1().prepare("SELECT mobile FROM sms_login_settings WHERE user_id=? AND enabled=1").bind(user.id).first<{mobile:string}>();
  return {passwordEnabled:true,smsEnabled:!factor&&!!row&&normalizedMobile(row.mobile)===normalizedMobile(user.mobile),hasMobile:!!user.mobile,secondFactorEnabled:!!factor};
}

export async function createSmsLoginChallenge(user:AuthUser,purpose:'enable'|'login') {
  const db=getRuntimeD1();
  if(!/^09\d{9}$/.test(normalizedMobile(user.mobile)))throw Error('MOBILE_INVALID');
  if(purpose==='login' && !(await smsLoginSettings(user)).smsEnabled)throw Error('SMS_LOGIN_UNAVAILABLE');
  // A conditional insert serializes concurrent sends on the same account.
  const id=crypto.randomUUID(),code=temporaryPin(),salt=randomSalt();
  const result=await db.prepare(`INSERT INTO sms_login_challenges(id,user_id,mobile,purpose,code_hash,code_salt,expires_at)
    SELECT ?,?,?,?,?,?,datetime('now','+5 minutes') WHERE NOT EXISTS
    (SELECT 1 FROM sms_login_challenges WHERE user_id=? AND requested_at>datetime('now','-1 minute'))`)
    .bind(id,user.id,normalizedMobile(user.mobile),purpose,await strongPinHash(code,salt),salt,user.id).run();
  if(!Number(result.meta.changes))throw Error('RESET_RATE_LIMITED');
  return {id,mobile:normalizedMobile(user.mobile),code};
}

export async function smsLoginUser(identity:string) {
  return findLoginUser(identity);
}

export async function consumeSmsLoginChallenge(id:string,code:string,purpose:'enable'|'login',ownerId?:string) {
  const db=getRuntimeD1();
  const token=await db.prepare(`SELECT c.id,c.user_id AS userId,c.mobile,c.code_hash AS codeHash,c.code_salt AS codeSalt,u.pin_hash AS credentialHash
    FROM sms_login_challenges c JOIN factory_users u ON u.id=c.user_id AND u.is_active=1
    WHERE c.id=? AND c.purpose=? AND c.used_at='' AND c.attempt_count<5 AND c.expires_at>CURRENT_TIMESTAMP`).bind(id,purpose).first<{id:string;userId:string;mobile:string;codeHash:string;codeSalt:string;credentialHash:string}>();
  if(!token || (ownerId&&ownerId!==token.userId))throw Error('RESET_CODE_INVALID');
  const valid=token.codeHash===await strongPinHash(code,token.codeSalt);
  // Count every verification, even successful ones; consumption itself is atomic.
  const claim=await db.prepare(`UPDATE sms_login_challenges SET attempt_count=attempt_count+1,used_at=CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE '' END
    WHERE id=? AND used_at='' AND attempt_count<5 AND expires_at>CURRENT_TIMESTAMP
    AND EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1 AND pin_hash=?)`).bind(Number(valid),id,token.userId,token.credentialHash).run();
  if(!valid||!Number(claim.meta.changes))throw Error('RESET_CODE_INVALID');
  const user=await db.prepare(`SELECT ${userFields} FROM factory_users WHERE id=? AND is_active=1`).bind(token.userId).first<AuthUser>();
  if(!user||normalizedMobile(user.mobile)!==token.mobile)throw Error('RESET_CODE_INVALID');
  return {user,credentialHash:token.credentialHash};
}

export async function finishSmsLogin(id:string,code:string,request?:Request) {
  const {user,credentialHash}=await consumeSmsLoginChallenge(id,code,'login');
  if(!(await smsLoginSettings(user)).smsEnabled)throw Error('RESET_CODE_INVALID');
  return createUserSession(user,credentialHash,request);
}
