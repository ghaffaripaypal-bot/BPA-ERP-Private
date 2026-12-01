import {permissionAllows} from './access-policy.mjs';
import {leaveManageAllScope,legacyLeaveManagerId} from './jk4-access-names.mjs';
import {grantedPersonnelIds,visibleOrgPersonnelIds,readGrantedPersonnelIds,readVisibleOrgPersonnelIds} from './hr-org.mjs';
import {factoryManagerAccountId} from './factory-hr-approval.mjs';
import {bindHrTeam,canRegisterForHrTeamSql,hrTeamPersonnelIds,isWithinFactorySubtreeSql} from './hr-position-tree.mjs';

// Existing account-scoped entitlement settings and correction authority.
// Rostami's actual account ID was verified read-only against factory_users on
// 2026-10-22; usr-rostami is a legacy alias, not an authorized account identity.
export const canManageAllLeaves = user => legacyLeaveManagerId(user?.id);
export const hasAllPersonnelHrScope = user => Boolean(user && permissionAllows(user,leaveManageAllScope,'view'));
export const canRegisterAllPersonnelHr = user => hasAllPersonnelHrScope(user)
  && permissionAllows(user,'leave','record') && permissionAllows(user,'leave','approve');

// Master classifications verified against the .66 restored copy. Clean-room
// supervisors, QC and services are not assembly/injection workforce.
const assemblyInjectionWorkforce = "is_active=1 AND (department IN ('مونتاژ','تزریق') OR (department='کلین روم' AND job_title IN ('مونتاژکار','تزریق کار')))";
const hasWorkforceScope = (user, purpose) => user?.id === 'usr-azizi' && ['leave','overtime','mission'].includes(purpose);
const hasLeaveRegistrationWorkforceScope = (user,purpose) => ['usr-azizi','usr-yazdan'].includes(user?.id) && ['leave-registration','managed-leave'].includes(purpose);
const teamPurposes = new Set(['managed-leave','leave-registration','overtime','mission']);
export async function resolveLeaveAccess(db, user, canEdit, purpose = 'leave') {
  return resolveLeaveScope(db,user,canEdit,purpose,grantedPersonnelIds,visibleOrgPersonnelIds);
}

export async function readLeaveAccess(db,user,purpose='leave') {
  return resolveLeaveScope(db,user,false,purpose,readGrantedPersonnelIds,readVisibleOrgPersonnelIds);
}

async function resolveLeaveScope(db,user,canEdit,purpose,getGrants,getVisible) {
  if (canManageAllLeaves(user)) return { all: true, personnelId: '', personnelIds: [], leaveGrantIds: [], canEdit: Boolean(canEdit) };
  if (['managed-leave','leave-registration','overtime','mission'].includes(purpose) && hasAllPersonnelHrScope(user)) {
    return { all: true, personnelId: '', personnelIds: [], leaveGrantIds: [], canEdit: Boolean(canEdit && canRegisterAllPersonnelHr(user)) };
  }
  if (!user?.id) return { all: false, personnelId: '', personnelIds: [], leaveGrantIds: [], canEdit: false };
  const rows = (await db.prepare(`SELECT p.id AS personnelId FROM daily_report_penalty_links l
    LEFT JOIN personnel p ON p.id=l.personnel_id ${['overtime','mission'].includes(purpose)?'AND p.is_active=1':''} WHERE l.user_id=?`).bind(user.id).all()).results;
  // Both directions must be unique, even if a damaged legacy table lost its constraints.
  const personnelId = rows.length === 1 ? String(rows[0].personnelId || '') : '';
  const owners = personnelId ? (await db.prepare('SELECT user_id FROM daily_report_penalty_links WHERE personnel_id=?').bind(personnelId).all()).results : [];
  const own = owners.length === 1 ? personnelId : '';
  const conditions = [];
  if (own && (hasWorkforceScope(user,purpose)||hasLeaveRegistrationWorkforceScope(user,purpose))) conditions.push(`(${assemblyInjectionWorkforce})`);
  const workforceIds = conditions.length ? (await db.prepare(`SELECT id FROM personnel WHERE ${conditions.join(' OR ')}`).all()).results.map(row => String(row.id)) : [];
  const leaveGrantIds = own ? await getGrants(db,user.id,'leave') : [];
  const overtimeGrantIds = own ? await getGrants(db,user.id,'overtime') : [];
  const visibleIds = own ? await getVisible(db,user.id) : [];
  const teamIds = teamPurposes.has(purpose) && (own || user.id===factoryManagerAccountId)
    ? await hrTeamPersonnelIds(db,user.id) : [];
  const extras = purpose==='overtime' ? overtimeGrantIds : purpose==='mission' ? [] : purpose==='leave-registration' ? leaveGrantIds : visibleIds;
  const personnelIds = [...new Set([...(own?[own]:[]), ...workforceIds, ...extras, ...teamIds])];
  return { all: false, personnelId: own, personnelIds, leaveGrantIds, workforceIds, teamIds,
    canEdit: Boolean(canEdit && (own || teamIds.length)) };
}

function teamRegistrationFence(db,user,access,personnelId){
  if(user.id===factoryManagerAccountId && !access.personnelId){
    return db.prepare(`SELECT CASE WHEN ${isWithinFactorySubtreeSql('target.user_id','target.personnel_id')}
      THEN 1 ELSE json('HR_SCOPE_CONFLICT') END FROM (SELECT ? AS user_id,? AS personnel_id) target`).bind(user.id,personnelId);
  }
  return db.prepare(`SELECT CASE WHEN
    (SELECT COUNT(*) FROM daily_report_penalty_links WHERE user_id=?)=1
    AND (SELECT COUNT(*) FROM daily_report_penalty_links WHERE personnel_id=?)=1
    AND EXISTS(SELECT 1 FROM daily_report_penalty_links l JOIN personnel actor ON actor.id=l.personnel_id AND actor.is_active=1
      WHERE l.user_id=? AND l.personnel_id=?)
    AND EXISTS(SELECT 1 FROM personnel p WHERE p.id=? AND p.is_active=1)
    AND ${canRegisterForHrTeamSql('?','?')}
    THEN 1 ELSE json('HR_SCOPE_CONFLICT') END`)
    .bind(user.id,access.personnelId,user.id,access.personnelId,personnelId,...bindHrTeam(user.id,personnelId));
}

// Recheck live master membership and unique ownership in the same transaction
// as a write, so reclassification/archive cannot authorize a stale request.
export function leaveScopeFence(db, user, access, personnelId, purpose = 'leave') {
  if (access.all) return db.prepare('SELECT 1');
  if (access.teamIds?.includes(personnelId)) return teamRegistrationFence(db,user,access,personnelId);
  const grantColumn = purpose==='overtime' ? 'can_register_overtime' : 'can_register_leave';
  const grantSql = purpose==='mission' ? '0' : `EXISTS(SELECT 1 FROM hr_register_grants g WHERE g.registrar_user_id=? AND g.personnel_id=? AND g.${grantColumn}=1)`;
  const workforce = hasWorkforceScope(user,purpose) ? ` OR (${assemblyInjectionWorkforce})` : '';
  const grantBinds = purpose==='mission' ? [] : [user.id,personnelId];
  return db.prepare(`SELECT CASE WHEN
    (SELECT COUNT(*) FROM daily_report_penalty_links WHERE user_id=?)=1
    AND EXISTS(SELECT 1 FROM daily_report_penalty_links l JOIN personnel p ON p.id=l.personnel_id WHERE l.user_id=? AND l.personnel_id=? ${['mission','overtime'].includes(purpose)?'AND p.is_active=1':''})
    AND (SELECT COUNT(*) FROM daily_report_penalty_links WHERE personnel_id=?)=1
    AND EXISTS(SELECT 1 FROM personnel WHERE id=? AND (id=?${workforce} OR ${grantSql}))
    THEN 1 ELSE json('HR_SCOPE_CONFLICT') END`)
    .bind(user.id,user.id,access.personnelId,access.personnelId,personnelId,access.personnelId,...grantBinds);
}

export const canAccessLeavePerson = (access, personnelId) => Boolean(access.all || (Array.isArray(access.personnelIds) ? access.personnelIds.includes(personnelId) : access.personnelId && access.personnelId === personnelId));

// Write scope for default leave/attendance: own person, leave-registration grants, or workforce. Team visibility alone is not enough.
export const canWriteLeavePerson = (access, personnelId) => Boolean(access.all || (access.canEdit && personnelId && (access.personnelId === personnelId || (access.leaveGrantIds||[]).includes(personnelId) || (access.workforceIds||[]).includes(personnelId))));

// Leave registration is narrower than team visibility and other HR operations.
/** @param {{id?:string}} [user] */
export function leaveRegistrationAccess(readAccess, canWrite, user = undefined, includeTeam = true) {
  const teamIds = canWrite&&includeTeam ? (readAccess.teamIds||[]) : [];
  const personnelIds = readAccess.all ? [] : [...new Set([
    ...(readAccess.personnelId ? [readAccess.personnelId] : []),
    ...(canWrite ? (readAccess.leaveGrantIds||[]) : []),
    ...(canWrite&&hasLeaveRegistrationWorkforceScope(user,'leave-registration') ? (readAccess.workforceIds||readAccess.personnelIds||[]) : []),
    ...teamIds,
  ])];
  return {all: readAccess.all, personnelId: readAccess.personnelId, personnelIds, teamIds, leaveGrantIds: readAccess.leaveGrantIds||[],
    canEdit: Boolean(canWrite && (readAccess.all || personnelIds.length))};
}

export function leaveRegistrationFence(db, user, access, personnelId, allowInactive = false) {
  const target = 'EXISTS(SELECT 1 FROM personnel WHERE id=? AND (is_active=1 OR ?=1))';
  if (access.all) return db.prepare(`SELECT CASE WHEN ${target} THEN 1 ELSE json('HR_SCOPE_CONFLICT') END`).bind(personnelId, Number(allowInactive));
  if (access.teamIds?.includes(personnelId)) return teamRegistrationFence(db,user,access,personnelId);
  const grant='EXISTS(SELECT 1 FROM hr_register_grants g WHERE g.registrar_user_id=? AND g.personnel_id=? AND g.can_register_leave=1)';
  if(hasLeaveRegistrationWorkforceScope(user,'leave-registration'))return db.prepare(`SELECT CASE WHEN
    (SELECT COUNT(*) FROM daily_report_penalty_links WHERE user_id=?)=1
    AND EXISTS(SELECT 1 FROM daily_report_penalty_links l JOIN personnel p ON p.id=l.personnel_id WHERE l.user_id=? AND l.personnel_id=?)
    AND (SELECT COUNT(*) FROM daily_report_penalty_links WHERE personnel_id=?)=1
    AND EXISTS(SELECT 1 FROM personnel WHERE id=? AND (((id=? AND (is_active=1 OR ?=1)) OR (${assemblyInjectionWorkforce}) OR ${grant})))
    THEN 1 ELSE json('HR_SCOPE_CONFLICT') END`)
    .bind(user.id,user.id,access.personnelId,access.personnelId,personnelId,access.personnelId,Number(allowInactive),user.id,personnelId);
  return db.prepare(`SELECT CASE WHEN
    (SELECT COUNT(*) FROM daily_report_penalty_links WHERE user_id=?)=1
    AND EXISTS(SELECT 1 FROM daily_report_penalty_links l JOIN personnel p ON p.id=l.personnel_id WHERE l.user_id=? AND l.personnel_id=?)
    AND (SELECT COUNT(*) FROM daily_report_penalty_links WHERE personnel_id=?)=1
    AND ${target}
    AND (id_ok)
    THEN 1 ELSE json('HR_SCOPE_CONFLICT') END`.replace('id_ok',`(?=? OR ${grant})`))
    .bind(user.id,user.id,access.personnelId,access.personnelId,personnelId,Number(allowInactive),personnelId,access.personnelId,user.id,personnelId);
}

export function newHrRecordNotification(db, user, kind, id) {
  if (user.id === 'usr-0a582200-0') return [];
  return [db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    VALUES(?,?,'usr-0a582200-0',?,?,'leave')`).bind('NTF-'+crypto.randomUUID(),'hr-record:'+kind+':'+id,
      kind === 'leave' ? 'مرخصی ثبت شد' : 'اضافه‌کاری ثبت شد','ثبت مستقیم توسط '+user.displayName)];
}

export function payrollLeaveWriteValues(access, personnelId, payload, before) {
  if (canAccessLeavePerson(access, personnelId)) return payload;
  return {...payload,
    reportedLeaveDays: before?.reported_leave_days ?? 0,
    reportedLeaveMinutes: before?.reported_leave_minutes ?? 0,
    totalLeaveUsedText: before?.total_leave_used_text ?? '',
  };
}

export const isPrivateLeaveStatus = value => /مرخصی|استعلاجی|استحقاقی|تشویقی|غیبت|\b(?:leave|sick|absence)\b/i.test(String(value || ''));

export function attendanceLeaveWriteValues(access, personnelId, payload, before) {
  if (canAccessLeavePerson(access, personnelId)) return payload;
  return {...payload,
    hourlyLeaveMinutes: before?.hourly_leave_minutes ?? 0,
    status: isPrivateLeaveStatus(payload.status) || isPrivateLeaveStatus(before?.status) ? before?.status ?? '' : payload.status,
  };
}

export function scopeLeaveAttendance(rows, access) {
  return rows.map(row => {
    if (canAccessLeavePerson(access, row.personnelId)) return row;
    const { hourlyLeaveMinutes, ...safe } = row;
    // Imported status cells may include a leave category followed by a private
    // reason. Ordinary attendance states and work/payroll measurements remain.
    if (isPrivateLeaveStatus(safe.status)) delete safe.status;
    return safe;
  });
}

export function scopeLeaveResponse(data, access, leavesOnly = false) {
  const allowed = id => canAccessLeavePerson(access, id);
  const leaveAllowed = id => allowed(id)||Boolean(access.write?.canEdit&&canAccessLeavePerson(access.write,id));
  const leavePerson = row => allowed(row.id)?row:Object.fromEntries(['id','personnelNo','fullName','isActive'].filter(key=>key in row).map(key=>[key,row[key]]));
  const remove = (row, keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
  const personnel = data.personnel || [];
  return {
    ...data,
    personnel: leavesOnly ? personnel.filter(row => leaveAllowed(row.id)).map(leavePerson) : personnel.map(row => allowed(row.id) ? row : remove(row, ['leaveUsedDaysTo14050601', 'leaveUsedMinutesTo14050601'])),
    leavePersonnel: personnel.filter(row => leaveAllowed(row.id)).map(leavePerson),
    leaves: (data.leaves || []).filter(row => leaveAllowed(row.personnelId)),
    ...(data.payrollEntries && { payrollEntries: data.payrollEntries.map(row => allowed(row.personnelId) ? row : remove(row, ['approvedLeave', 'leaveDays', 'leaveMinutes', 'reportedLeaveDays', 'reportedLeaveMinutes', 'totalLeaveUsedText'])) }),
    ...(data.attendance && { attendance: scopeLeaveAttendance(data.attendance, access) }),
  };
}
