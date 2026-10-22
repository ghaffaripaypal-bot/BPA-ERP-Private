// Fixed account identities; role titles and display names never grant access.
// Rostami's actual account ID was verified read-only against factory_users on
// 2026-10-22; usr-rostami is a legacy alias, not an authorized account identity.
export const canManageAllLeaves = user => ['usr-milad-zamani', 'usr-0a582200-0'].includes(user?.id);

export async function resolveLeaveAccess(db, user, canEdit) {
  if (canManageAllLeaves(user)) return { all: true, personnelId: '', canEdit: Boolean(canEdit) };
  const rows = (await db.prepare(`SELECT l.personnel_id AS personnelId FROM daily_report_penalty_links l
    JOIN personnel p ON p.id=l.personnel_id WHERE l.user_id=?`).bind(user.id).all()).results;
  // Both directions must be unique, even if a damaged legacy table lost its constraints.
  const personnelId = rows.length === 1 ? String(rows[0].personnelId || '') : '';
  const owners = personnelId ? (await db.prepare('SELECT user_id FROM daily_report_penalty_links WHERE personnel_id=?').bind(personnelId).all()).results : [];
  const own = owners.length === 1 ? personnelId : '';
  return { all: false, personnelId: own, canEdit: Boolean(canEdit && own) };
}

export const canAccessLeavePerson = (access, personnelId) => Boolean(access.all || (access.personnelId && access.personnelId === personnelId));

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
