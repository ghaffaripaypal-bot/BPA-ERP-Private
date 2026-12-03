// Owner-confirmed account and beneficiary identities. Display names and role titles are mutable.
export const factoryManagerPersonnelId = 'PER-75fb7cb1-b';
export const factoryManagerAccountId = 'usr-c25f4657-3';
export const ownerAccountId = 'usr-milad-zamani';

// Resolves at most one authorized active reviewer. An unresolved manager leaves the request pending.
// The alternate reviews only requests for the designated manager, regardless of who submitted them.
export function hrReviewerSql(personnelSql) {
  return `SELECT u.id
    FROM (SELECT ${personnelSql} AS personnel_id) subject
    JOIN factory_users u ON u.id=CASE WHEN subject.personnel_id='${factoryManagerPersonnelId}'
      THEN '${ownerAccountId}' ELSE '${factoryManagerAccountId}' END AND u.is_active=1
    LEFT JOIN role_permissions role ON role.role_title=u.role_title AND role.view_id='leave'
    LEFT JOIN user_permission_overrides ov ON ov.user_id=u.id AND ov.view_id='leave'
    WHERE COALESCE(ov.can_view,role.can_view,0)=1 AND COALESCE(ov.can_approve,role.can_approve,0)=1
      AND NOT EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.user_id=u.id AND l.personnel_id=subject.personnel_id)
      AND (u.id='${ownerAccountId}' OR (
        EXISTS(SELECT 1 FROM hr_positions p JOIN hr_position_assignments a ON a.position_id=p.id AND a.ends_at=''
          JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1
          WHERE p.id='POS-FACTORY-MANAGER' AND p.is_active=1 AND p.is_final_approver=1 AND pe.id='${factoryManagerPersonnelId}')
        AND (SELECT COUNT(*) FROM hr_position_assignments WHERE position_id='POS-FACTORY-MANAGER' AND ends_at='')=1
        AND NOT EXISTS(SELECT 1 FROM daily_report_penalty_links l
          WHERE (l.user_id=u.id AND l.personnel_id<>'${factoryManagerPersonnelId}')
             OR (l.personnel_id='${factoryManagerPersonnelId}' AND l.user_id<>u.id))
      ))`;
}

export async function hrFinalAuthority(db,userId) {
  if (userId!==factoryManagerAccountId && userId!==ownerAccountId) return null;
  const onlyManager=userId===ownerAccountId;
  const row=await db.prepare(hrReviewerSql('?')).bind(onlyManager?factoryManagerPersonnelId:'').first();
  return row?.id===userId ? (onlyManager?'manager-request':'staff-request') : null;
}

export function canFinalizeHr(context,personnelId) {
  if(context.subjectIds.has(personnelId))return false;
  return context.final===(personnelId===factoryManagerPersonnelId?'manager-request':'staff-request');
}


// Timing changes belong to the designated final reviewer's own queue.
export function canAdjustHrTime(userId, canReview, row) {
  return userId===factoryManagerAccountId && canReview && row.status==='pending_manager'
    && (row.workType==='overtime' || (row.leaveType==='hourly' && row.leaveCategory!=='absence'));
}

export function reviewTimeRange(input) {
  if(Object.keys(input).some(key=>!['action','id','expectedRevision','startTime','endTime'].includes(key)))return null;
  const {startTime,endTime}=input;
  const clock=/^([01]\d|2[0-3]):[0-5]\d$/;
  if(![startTime,endTime].every(time=>typeof time==='string' && clock.test(time)) || endTime<=startTime)return null;
  const minutesFromMidnight=time=>Number(time.slice(0,2))*60+Number(time.slice(3));
  return {startTime,endTime,minutes:minutesFromMidnight(endTime)-minutesFromMidnight(startTime)};
}
