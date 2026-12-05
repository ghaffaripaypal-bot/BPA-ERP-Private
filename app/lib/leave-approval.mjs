import {factoryManagerPersonnelId,factoryManagerAccountId,hrReviewerSql,hrFinalAuthority,canFinalizeHr} from './factory-hr-approval.mjs';
import {
  ensureHrPositions,hasHrReportingLineSql,hasOccupiedSupervisorSql,
  isUserSupervisorOfSql,
  supervisedPersonnelIds,supervisorNoticeSelectSql,
} from './hr-position-tree.mjs';

export const leavePending = ['pending_supervisor','pending_manager'];

const routeSubmissionSql=`WITH target(personnel_id,actor_id) AS (SELECT ?,?),
  review AS (
    SELECT personnel_id,actor_id,(${hrReviewerSql('target.personnel_id')}) AS final_id
    FROM target
  ),
  authority AS (
    SELECT personnel_id,actor_id,
      ${isUserSupervisorOfSql('review.actor_id','review.personnel_id')} AS actor_is_supervisor,
      ${isUserSupervisorOfSql('review.final_id','review.personnel_id')} AS final_is_supervisor,
      ${hasHrReportingLineSql('review.personnel_id')} AS has_reporting_line
    FROM review
  )
  SELECT CASE WHEN personnel_id='${factoryManagerPersonnelId}' OR actor_is_supervisor
    OR final_is_supervisor OR NOT has_reporting_line THEN 'pending_manager' ELSE 'pending_supervisor' END AS status,
    CASE WHEN personnel_id<>'${factoryManagerPersonnelId}' AND actor_is_supervisor AND NOT final_is_supervisor
      THEN actor_id ELSE '' END AS supervisorUserId
  FROM authority`;

export async function hrSubmissionRouting(db,user,personnelId) {
  const routing=await db.prepare(routeSubmissionSql).bind(personnelId,user.id).first();
  return {
    status:routing.status, supervisorUserId:routing.supervisorUserId,
    fence:db.prepare(`SELECT CASE WHEN EXISTS(SELECT 1 FROM (${routeSubmissionSql})
      WHERE status=? AND supervisorUserId=?) THEN 1 ELSE json('HR_ROUTING_CONFLICT') END`)
      .bind(personnelId,user.id,routing.status,routing.supervisorUserId),
  };
}
// Names are shown only to authorized HR administrators in the assignment workspace.
export async function leaveSupervisors(db){
 const [assigned,accounts]=await Promise.all([
  db.prepare('SELECT personnel_id AS personnelId,supervisor_user_id AS supervisorUserId FROM personnel_leave_supervisors').all(),
  db.prepare('SELECT id,display_name AS name,role_title AS role FROM factory_users WHERE is_active=1 ORDER BY display_name,id').all(),
 ]);
 return {assigned:assigned.results,accounts:accounts.results};
}

export const notSubject=(userSql,personSql)=>`NOT EXISTS(SELECT 1 FROM daily_report_penalty_links li WHERE li.user_id=${userSql} AND li.personnel_id=${personSql})`;
export const validSupervisor=`EXISTS(SELECT 1 FROM factory_users u WHERE u.id=s.supervisor_user_id AND u.is_active=1)
 AND ${notSubject('s.supervisor_user_id','s.personnel_id')}`;

export async function leaveReviewContext(db,user){
 await ensureHrPositions(db);
 return readLeaveReviewContext(db,user);
}

export async function readLeaveReviewContext(db,user){
 const [subjects,team,final]=await Promise.all([
  db.prepare('SELECT personnel_id AS personnelId FROM daily_report_penalty_links WHERE user_id=?').bind(user.id).all(),
  supervisedPersonnelIds(db,user.id),
  hrFinalAuthority(db,user.id),
 ]);
 const subjectIds=new Set((subjects.results||subjects).map(x=>x.personnelId));
 const teamIds=new Set(team);
 return {subjectIds,teamIds,final};
}
export function canReviewLeave(context,userId,leave){
 if(leave.status==='pending_manager')return canFinalizeHr(context,leave.personnelId);
 if(context.subjectIds.has(leave.personnelId)||(!context.subjectIds.size&&leave.createdByUserId===userId))return false;
 return leave.status==='pending_supervisor'&&context.teamIds.has(leave.personnelId);
}
export const leaveEditCountSql="(SELECT COUNT(*) FROM audit_events a WHERE a.entity_type='personnel_leave' AND a.action IN ('edit_leave_request','approve_leave_amendment') AND a.entity_id=personnel_leaves.id)";
export const finalLeaveReviewerSql="COALESCE((SELECT final_user_id FROM personnel_leave_approvals r WHERE r.leave_id=personnel_leaves.id),'')";
export const leaveApprovalFields=/* SQL */`
 ${leaveEditCountSql} AS editCount,${finalLeaveReviewerSql} AS finalUserId,
 COALESCE((SELECT supervisor_user_id FROM personnel_leave_approvals r WHERE r.leave_id=personnel_leaves.id),'') AS supervisorUserId,
 EXISTS(SELECT 1 FROM personnel_leave_approvals r WHERE r.leave_id=personnel_leaves.id AND r.supervisor_approved_at<>'') AS supervisorApproved,
 COALESCE((SELECT rejection_reason FROM personnel_leave_approvals r WHERE r.leave_id=personnel_leaves.id),'') AS rejectionReason,
 ${hasOccupiedSupervisorSql('personnel_leaves.personnel_id')} AS hasSupervisor`;

function bindSupervisorFence(userId,personnelId){
 const marked=isUserSupervisorOfSql('\u0001','\u0002');
 const args=[];
 let i=0;
 while(i<marked.length){
  const one=marked.indexOf('\u0001',i);
  const two=marked.indexOf('\u0002',i);
  if(one<0&&two<0)break;
  if(two<0||(one>=0&&one<two)){args.push(userId);i=one+1;}
  else {args.push(personnelId);i=two+1;}
 }
 return args;
}

export function leaveReviewAuthorityFence(db,user,leave){
 const actor=`EXISTS(SELECT 1 FROM factory_users u WHERE u.id=? AND u.role_title=? AND u.is_active=1)
 AND EXISTS(SELECT 1 FROM personnel p WHERE p.id=? AND p.is_active=1)
 AND ${notSubject('?','?')}`;
 const stage=leave.status==='pending_supervisor'
  ?isUserSupervisorOfSql('?','?')
  :`?=(${hrReviewerSql('?')})`;
 const args=leave.status==='pending_supervisor'?bindSupervisorFence(user.id,leave.personnelId):[user.id,leave.personnelId];
 return db.prepare(`SELECT CASE WHEN ${actor} AND ${stage} THEN 1 ELSE json('LEAVE_CONFLICT') END`)
  .bind(user.id,user.roleTitle,leave.personnelId,user.id,leave.personnelId,...args);
}

export function leaveDecisionStatement(db,user,leave,reject,reason){
 if(leave.status==='pending_supervisor')return db.prepare(`INSERT INTO personnel_leave_approvals(leave_id,supervisor_user_id,supervisor_approved_at,rejection_reason)
  VALUES(?,?,CASE WHEN ?=0 THEN CURRENT_TIMESTAMP ELSE '' END,?) ON CONFLICT(leave_id) DO UPDATE SET
  supervisor_user_id=excluded.supervisor_user_id,supervisor_approved_at=excluded.supervisor_approved_at,
  final_user_id='',final_reviewed_at='',rejection_reason=excluded.rejection_reason`).bind(leave.id,user.id,Number(reject),reason);
 return db.prepare(`INSERT INTO personnel_leave_approvals(leave_id,final_user_id,final_reviewed_at,rejection_reason)
   VALUES(?,?,CURRENT_TIMESTAMP,?) ON CONFLICT(leave_id) DO UPDATE SET
   final_user_id=excluded.final_user_id,final_reviewed_at=excluded.final_reviewed_at,rejection_reason=excluded.rejection_reason`)
  .bind(leave.id,user.id,reason);
}

export async function saveLeaveSupervisor(db,user,payload){
 const person=String(payload.personnelId??'').trim(),sup=String(payload.supervisorUserId??'').trim();
 const expected=String(payload.expectedSupervisorUserId??'').trim();
 const previous=(await db.prepare('SELECT supervisor_user_id AS id FROM personnel_leave_supervisors WHERE personnel_id=?').bind(person).first())?.id||'';
 if(expected!==previous)throw Error('LEAVE_CONFLICT');
 const subject=await db.prepare('SELECT 1 FROM personnel WHERE id=? AND is_active=1').bind(person).first();
 const supervisor=sup?await db.prepare(`SELECT 1 FROM factory_users u WHERE u.id=? AND u.is_active=1 AND ${notSubject('u.id','?')}`).bind(sup,person).first():true;
 if(!subject||!supervisor)return false;
 const statements=[db.prepare(`SELECT CASE WHEN COALESCE((SELECT supervisor_user_id FROM personnel_leave_supervisors WHERE personnel_id=?),'')=?
  AND EXISTS(SELECT 1 FROM personnel WHERE id=? AND is_active=1)
  AND (?='' OR EXISTS(SELECT 1 FROM factory_users u WHERE u.id=? AND u.is_active=1 AND ${notSubject('u.id','?')}))
  THEN 1 ELSE json('LEAVE_CONFLICT') END`).bind(person,expected,person,sup,sup,person)];
 if(sup===previous)return true;
 statements.push(sup
  ?db.prepare(`INSERT INTO personnel_leave_supervisors(personnel_id,supervisor_user_id,updated_by_user_id) VALUES(?,?,?)
   ON CONFLICT(personnel_id) DO UPDATE SET supervisor_user_id=excluded.supervisor_user_id,updated_by_user_id=excluded.updated_by_user_id,updated_at=CURRENT_TIMESTAMP`).bind(person,sup,user.id)
  :db.prepare('DELETE FROM personnel_leave_supervisors WHERE personnel_id=?').bind(person));
 statements.push(db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
  VALUES(?,'payroll','set_leave_supervisor','personnel',?,'تعیین سرپرست مستقیم تأیید مرخصی',?,?,?,?)`)
  .bind('AUD-'+crypto.randomUUID(),person,JSON.stringify({supervisorUserId:previous}),JSON.stringify({supervisorUserId:sup}),user.id,user.displayName));
 if(sup)statements.push(db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
  SELECT 'NTF-'||?||'-'||l.id,'leave-review:'||l.id||':'||?,?,
  'درخواست مرخصی در انتظار تأیید سرپرست','برای بررسی به مرخصی پرسنل بروید.','leave'
  FROM personnel_leaves l WHERE l.personnel_id=? AND l.status='pending_supervisor'`).bind(sup,sup,sup,person));
 try{await db.batch(statements);}catch(e){if(String(e).includes('malformed JSON'))throw Error('LEAVE_CONFLICT');throw e;}
 return true;
}

export function leaveReviewNotice(db,leave,stage){
 if(stage==='pending_supervisor')return db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
  SELECT 'NTF-'||src.user_id||'-'||?,'leave-review:'||?||':'||src.user_id,
  src.user_id,'درخواست مرخصی در انتظار تأیید سرپرست','برای بررسی به مرخصی پرسنل بروید.','leave'
  FROM (${supervisorNoticeSelectSql('?')}) src
  WHERE EXISTS(SELECT 1 FROM personnel_leaves l WHERE l.id=? AND l.status='pending_supervisor')
  ON CONFLICT(dedupe_key) DO UPDATE SET is_read=0,read_at='',created_at=CURRENT_TIMESTAMP`)
  .bind(leave.id,leave.id,leave.personnelId,leave.id);
 if(stage==='pending_manager')return db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
  SELECT 'NTF-MGR-'||u.id||'-'||?,'leave-final:'||?||':'||u.id,
  u.id,'درخواست مرخصی در انتظار تأیید نهایی','برای بررسی به مرخصی پرسنل بروید.','leave'
  FROM factory_users u WHERE u.id=(${hrReviewerSql('?')})
    ON CONFLICT(dedupe_key) DO UPDATE SET is_read=0,read_at='',created_at=CURRENT_TIMESTAMP`)
  .bind(leave.id,leave.id,leave.personnelId);
 return db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
  SELECT 'NTF-LEAVE-'||u.id||'-'||?,'leave-result:'||?||':'||u.id,
  u.id,?,'نتیجهٔ درخواست را در بخش مرخصی ببینید.','leave' FROM factory_users u WHERE u.is_active=1 AND
  (u.id=? OR (u.id=? AND ?=?) OR EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.user_id=u.id AND l.personnel_id=?))
    ON CONFLICT(dedupe_key) DO UPDATE SET title=excluded.title,is_read=0,read_at='',created_at=CURRENT_TIMESTAMP`)
  .bind(leave.id,leave.id,stage==='registered'?'مرخصی تأیید نهایی شد':'درخواست مرخصی رد شد',leave.createdByUserId,factoryManagerAccountId,leave.personnelId,factoryManagerPersonnelId,leave.personnelId);
}
