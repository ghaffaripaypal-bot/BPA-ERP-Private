// Fixed account identities; role titles and display names never grant access.
// Rostami's actual account ID was verified read-only against factory_users on
// 2026-10-22; usr-rostami is a legacy alias, not an authorized account identity.
export const canManageAllLeaves = user => ['usr-milad-zamani', 'usr-0a582200-0'].includes(user?.id);

// Approved direct teams, matched only by verified account and master personnel IDs.
const directTeams = {
  'usr-abdoli': ['PER-HR-007', 'PER-HR-011', 'PER-HR-015'],
  'usr-karimi': ['PER-HR-008', 'PER-SRC-045', 'PER-HR-011', 'PER-HR-015'],
};

export async function resolveLeaveAccess(db, user, canEdit) {
  if (canManageAllLeaves(user)) return { all: true, personnelId: '', personnelIds: [], canEdit: Boolean(canEdit) };
  if (!user?.id) return { all: false, personnelId: '', personnelIds: [], canEdit: false };
  const rows = (await db.prepare(`SELECT p.id AS personnelId FROM daily_report_penalty_links l
    LEFT JOIN personnel p ON p.id=l.personnel_id WHERE l.user_id=?`).bind(user.id).all()).results;
  // Both directions must be unique, even if a damaged legacy table lost its constraints.
  const personnelId = rows.length === 1 ? String(rows[0].personnelId || '') : '';
  const owners = personnelId ? (await db.prepare('SELECT user_id FROM daily_report_penalty_links WHERE personnel_id=?').bind(personnelId).all()).results : [];
  const own = owners.length === 1 ? personnelId : '';
  const team = own ? directTeams[user.id] || [] : [];
  const existingTeam = team.length ? (await db.prepare(`SELECT id FROM personnel WHERE id IN (${team.map(() => '?').join(',')})`).bind(...team).all()).results.map(row => String(row.id)) : [];
  const personnelIds = own ? [...new Set([own, ...existingTeam])] : [];
  return { all: false, personnelId: own, personnelIds, canEdit: Boolean(canEdit && own) };
}

export const canAccessLeavePerson = (access, personnelId) => Boolean(access.all || (Array.isArray(access.personnelIds) ? access.personnelIds.includes(personnelId) : access.personnelId && access.personnelId === personnelId));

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
  const remove = (row, keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
  const personnel = data.personnel || [];
  return {
    ...data,
    personnel: leavesOnly ? personnel.filter(row => allowed(row.id)) : personnel.map(row => allowed(row.id) ? row : remove(row, ['leaveUsedDaysTo14050601', 'leaveUsedMinutesTo14050601'])),
    leavePersonnel: personnel.filter(row => allowed(row.id)),
    leaves: (data.leaves || []).filter(row => allowed(row.personnelId)),
    ...(data.payrollEntries && { payrollEntries: data.payrollEntries.map(row => allowed(row.personnelId) ? row : remove(row, ['leaveDays', 'leaveMinutes', 'reportedLeaveDays', 'reportedLeaveMinutes', 'totalLeaveUsedText'])) }),
    ...(data.attendance && { attendance: scopeLeaveAttendance(data.attendance, access) }),
  };
}
