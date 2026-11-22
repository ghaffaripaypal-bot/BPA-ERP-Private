import {saveLeaveSupervisor,validSupervisor,notSubject} from './leave-approval.mjs';
import {
  all,archiveOrgPosition,ensureHrPositions,exec,first,hasOccupiedSupervisorSql,hrPositionSchemaStatements,
  isResolvableFinalApproverSql,isUserSupervisorOfSql,resolvableFinalApproverExistsSql,saveOrgPosition,
  supervisorNoticeSelectSql,finalApproverNoticeSelectSql,isAssignedPositionSupervisor,
  currentAssignment,supervisedPersonnelIds,supervisorUserIdsForPerson,
} from './hr-position-tree.mjs';

export {archiveOrgPosition,ensureHrPositions,saveOrgPosition};

export const LEGACY_OVERTIME_TEAMS = {
  'usr-abdoli': ['PER-HR-007', 'PER-HR-011', 'PER-HR-015'],
  'usr-karimi': ['PER-HR-008', 'PER-SRC-045', 'PER-HR-011', 'PER-HR-015'],
};

const nameKey="replace(replace(full_name,'‌',''),' ','')";
const pahlavanMatch=`${nameKey} LIKE '%پهلوانزاده%'`;

export function hrOrgSchemaStatements(db){
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS hr_register_grants (
      personnel_id TEXT NOT NULL REFERENCES personnel(id),
      registrar_user_id TEXT NOT NULL REFERENCES factory_users(id),
      can_register_leave INTEGER NOT NULL DEFAULT 0,
      can_register_overtime INTEGER NOT NULL DEFAULT 0,
      updated_by_user_id TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (personnel_id, registrar_user_id))`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_hr_register_grants_registrar ON hr_register_grants(registrar_user_id, personnel_id)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS personnel_work_approvals (
      work_id TEXT PRIMARY KEY REFERENCES personnel_work_records(id),
      status TEXT NOT NULL DEFAULT 'pending_supervisor',
      supervisor_user_id TEXT NOT NULL DEFAULT '',
      supervisor_approved_at TEXT NOT NULL DEFAULT '',
      final_user_id TEXT NOT NULL DEFAULT '',
      final_reviewed_at TEXT NOT NULL DEFAULT '',
      rejection_reason TEXT NOT NULL DEFAULT '')`),
    db.prepare(`CREATE TABLE IF NOT EXISTS personnel_leave_supervisors (
      personnel_id TEXT PRIMARY KEY REFERENCES personnel(id),
      supervisor_user_id TEXT NOT NULL REFERENCES factory_users(id),
      updated_by_user_id TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_leave_supervisors_account ON personnel_leave_supervisors(supervisor_user_id, personnel_id)"),
    db.prepare(`CREATE TABLE IF NOT EXISTS personnel_leave_approvals (
      leave_id TEXT PRIMARY KEY REFERENCES personnel_leaves(id),
      supervisor_user_id TEXT NOT NULL DEFAULT '',
      supervisor_approved_at TEXT NOT NULL DEFAULT '',
      final_user_id TEXT NOT NULL DEFAULT '',
      final_reviewed_at TEXT NOT NULL DEFAULT '',
      rejection_reason TEXT NOT NULL DEFAULT '')`),
    ...hrPositionSchemaStatements(db),
  ];
}

export async function ensureHrOrgTables(db){
  for(const statement of hrOrgSchemaStatements(db)){
    if(statement.run) await statement.run();
  }
}

export async function ensureHrOrgSchema(db){
  await ensureHrOrgTables(db);
  await ensureHrPositions(db);
}

export async function backfillHrOrgDefaults(db){
  await ensureHrOrgSchema(db);
  for(const [userId,ids] of Object.entries(LEGACY_OVERTIME_TEAMS)){
    for(const personnelId of ids){
      await exec(db,`INSERT OR IGNORE INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id)
        SELECT id,?,0,1,'system-org-backfill' FROM personnel WHERE id=? AND is_active=1
        AND EXISTS(SELECT 1 FROM factory_users u WHERE u.id=? AND u.is_active=1)`,[userId,personnelId,userId]);
    }
  }
  const matches=await all(db,`SELECT id FROM personnel WHERE is_active=1 AND ${pahlavanMatch}`);
  if(matches.length===1){
    const personId=matches[0].id;
    await exec(db,`INSERT INTO personnel_leave_supervisors(personnel_id,supervisor_user_id,updated_by_user_id)
      SELECT ?, 'usr-abdoli', 'system-org-backfill'
      WHERE EXISTS(SELECT 1 FROM factory_users u WHERE u.id='usr-abdoli' AND u.is_active=1)
      AND NOT EXISTS(SELECT 1 FROM personnel_leave_supervisors s WHERE s.personnel_id=?)`,[personId,personId]);
    for(const registrar of ['usr-abdoli','usr-karimi']){
      await exec(db,`INSERT INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id)
        SELECT ?,?,1,1,'system-org-backfill'
        WHERE EXISTS(SELECT 1 FROM factory_users u WHERE u.id=? AND u.is_active=1)
        ON CONFLICT(personnel_id,registrar_user_id) DO UPDATE SET
          can_register_leave=MAX(hr_register_grants.can_register_leave,excluded.can_register_leave),
          can_register_overtime=MAX(hr_register_grants.can_register_overtime,excluded.can_register_overtime),
          updated_by_user_id=excluded.updated_by_user_id,
          updated_at=CURRENT_TIMESTAMP
        WHERE hr_register_grants.updated_by_user_id='system-org-backfill'`,[personId,registrar,registrar]);
    }
  }
  await ensureHrPositions(db);
}

export async function grantedPersonnelIds(db,userId,kind){
  await ensureHrOrgTables(db);
  const column=kind==='overtime'?'can_register_overtime':'can_register_leave';
  return (await all(db,`SELECT personnel_id AS id FROM hr_register_grants WHERE registrar_user_id=? AND ${column}=1`,[userId])).map(row=>String(row.id));
}

export async function visibleOrgPersonnelIds(db,userId){
  await ensureHrOrgSchema(db);
  const granted=await all(db,'SELECT personnel_id AS id FROM hr_register_grants WHERE registrar_user_id=?',[userId]);
  const supervised=await supervisedPersonnelIds(db,userId);
  return [...new Set([...granted.map(row=>String(row.id)),...supervised])];
}

export async function isAssignedSupervisor(db,userId,personnelId){
  await ensureHrPositions(db);
  return isAssignedPositionSupervisor(db,userId,personnelId);
}

export async function orgTreeData(db,user,canEdit){
  await ensureHrOrgSchema(db);
  const people=await all(db,`SELECT p.id,p.personnel_no AS personnelNo,p.full_name AS fullName,p.department,p.job_title AS jobTitle,p.is_active AS isActive
    FROM personnel p WHERE p.is_active=1 ORDER BY CAST(p.personnel_no AS INTEGER),p.full_name`);
  const grantRows=await all(db,`SELECT g.personnel_id AS personnelId,g.registrar_user_id AS registrarUserId,g.can_register_leave AS canRegisterLeave,
    g.can_register_overtime AS canRegisterOvertime,u.display_name AS name
    FROM hr_register_grants g JOIN factory_users u ON u.id=g.registrar_user_id ORDER BY u.display_name,g.registrar_user_id`);
  const grantsByPerson=new Map();
  for(const row of grantRows){
    const list=grantsByPerson.get(row.personnelId)||[];
    list.push({...(canEdit?{registrarUserId:row.registrarUserId}:{}),name:row.name,canRegisterLeave:Number(row.canRegisterLeave),canRegisterOvertime:Number(row.canRegisterOvertime)});
    grantsByPerson.set(row.personnelId,list);
  }
  const accounts=canEdit?await all(db,`SELECT u.id,u.display_name AS name,u.role_title AS role,
    COALESCE((SELECT l.personnel_id FROM daily_report_penalty_links l WHERE l.user_id=u.id
      AND (SELECT COUNT(*) FROM daily_report_penalty_links x WHERE x.user_id=u.id)=1),'') AS personnelId
    FROM factory_users u WHERE u.is_active=1 ORDER BY u.display_name,id`):[];
  const decorated=[];
  for(const person of people){
    const supervisors=await supervisorUserIdsForPerson(db,person.id);
    decorated.push({
      ...person,
      grants:grantsByPerson.get(person.id)||[],
      supervisorName:supervisors[0]?.name||'',
      ...(canEdit?{supervisorUserId:supervisors[0]?.id||'',supervisorUserIds:supervisors.map(item=>item.id)}:{}),
    });
  }
  const peopleById=new Map(decorated.map(person=>[person.id,person]));
  const assignmentRows=await all(db,`SELECT a.position_id AS positionId,a.personnel_id AS personnelId
    FROM hr_position_assignments a WHERE a.ends_at=''`);
  const holdersByPosition=new Map();
  for(const row of assignmentRows){
    const person=peopleById.get(row.personnelId);
    if(!person)continue;
    const list=holdersByPosition.get(row.positionId)||[];
    list.push(person);
    holdersByPosition.set(row.positionId,list);
  }
  const positions=await all(db,`SELECT id,title,department,parent_id AS parentId,is_final_approver AS isFinalApprover,
    sort_order AS sortOrder,is_active AS isActive FROM hr_positions WHERE is_active=1
    ORDER BY sort_order,title,id`);
  const decoratedPositions=positions.map(position=>({
    ...position,
    isFinalApprover:Number(position.isFinalApprover)||0,
    holders:holdersByPosition.get(position.id)||[],
  }));
  const assigned=new Set(assignmentRows.map(row=>row.personnelId));
  return {
    positions:decoratedPositions,
    people:decorated,
    accounts,
    unassigned:decorated.filter(person=>!assigned.has(person.id)),
    permissions:{canEdit:Boolean(canEdit)},
  };
}

export async function saveOrgNode(db,user,payload){
  await ensureHrOrgSchema(db);
  const person=String(payload.personnelId??'').trim();
  const supervisor=String(payload.supervisorUserId??'').trim();
  const grants=Array.isArray(payload.grants)?payload.grants:[];
  const linked=supervisor?await first(db,'SELECT personnel_id AS id FROM daily_report_penalty_links WHERE user_id=?',[supervisor]):null;
  if(linked?.id===person)return {ok:false,status:400,error:'سرپرست نمی‌تواند همان فرد باشد.'};
  try{
    if(!await saveLeaveSupervisor(db,user,{personnelId:person,supervisorUserId:supervisor,expectedSupervisorUserId:payload.expectedSupervisorUserId})){
      return {ok:false,status:400,error:'پرسنل و سرپرست فعال و متفاوت را انتخاب کنید.'};
    }
  }catch(error){
    if(String(error.message||error)==='LEAVE_CONFLICT')return {ok:false,status:409,error:'سابقه تغییر کرده است؛ درخت را تازه کنید.'};
    throw error;
  }
  const assignment=await currentAssignment(db,person);
  if(assignment?.positionId){
    let parentId='';
    if(supervisor&&linked?.id){
      const parent=await currentAssignment(db,linked.id);
      parentId=parent?.positionId||'';
    }
    if(parentId!==assignment.positionId){
      await exec(db,`UPDATE hr_positions SET parent_id=?,updated_by_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [parentId,user.id,assignment.positionId]);
    }
  }
  const seen=new Set();
  for(const grant of grants){
    const registrar=String(grant.registrarUserId??'').trim();
    if(!registrar||seen.has(registrar))continue;
    seen.add(registrar);
    const leave=grant.canRegisterLeave?1:0,overtime=grant.canRegisterOvertime?1:0;
    if(!leave&&!overtime)continue;
    const exists=await first(db,'SELECT 1 FROM factory_users u WHERE u.id=? AND u.is_active=1',[registrar]);
    if(!exists)return {ok:false,status:400,error:'حساب ثبت‌کننده معتبر نیست.'};
    await exec(db,`INSERT INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id)
      VALUES(?,?,?,?,?) ON CONFLICT(personnel_id,registrar_user_id) DO UPDATE SET
      can_register_leave=excluded.can_register_leave,can_register_overtime=excluded.can_register_overtime,
      updated_by_user_id=excluded.updated_by_user_id,updated_at=CURRENT_TIMESTAMP`,[person,registrar,leave,overtime,user.id]);
  }
  await exec(db,`DELETE FROM hr_register_grants WHERE personnel_id=? AND registrar_user_id NOT IN (${[...seen,'_'].map(()=>'?').join(',')})`,[person,...seen,'_']);
  return {ok:true};
}


export async function savePositionGrants(db,user,grants,holderIds){
  const allowed=new Set((holderIds||[]).map(id=>String(id)));
  const grouped=new Map();
  for(const grant of Array.isArray(grants)?grants:[]){
    const personnelId=String(grant.personnelId??'').trim();
    if(!personnelId||(allowed.size&&!allowed.has(personnelId)))continue;
    const list=grouped.get(personnelId)||[];
    list.push(grant);
    grouped.set(personnelId,list);
  }
  for(const [personnelId,rows] of grouped){
    const seen=new Set();
    for(const grant of rows){
      const registrar=String(grant.registrarUserId??'').trim();
      if(!registrar||seen.has(registrar))continue;
      seen.add(registrar);
      const leave=grant.canRegisterLeave?1:0,overtime=grant.canRegisterOvertime?1:0;
      if(!leave&&!overtime)continue;
      const exists=await first(db,'SELECT 1 FROM factory_users u WHERE u.id=? AND u.is_active=1',[registrar]);
      if(!exists)return {ok:false,status:400,error:'حساب ثبت‌کننده معتبر نیست.'};
      await exec(db,`INSERT INTO hr_register_grants(personnel_id,registrar_user_id,can_register_leave,can_register_overtime,updated_by_user_id)
        VALUES(?,?,?,?,?) ON CONFLICT(personnel_id,registrar_user_id) DO UPDATE SET
        can_register_leave=excluded.can_register_leave,can_register_overtime=excluded.can_register_overtime,
        updated_by_user_id=excluded.updated_by_user_id,updated_at=CURRENT_TIMESTAMP`,[personnelId,registrar,leave,overtime,user.id]);
    }
    await exec(db,`DELETE FROM hr_register_grants WHERE personnel_id=? AND registrar_user_id NOT IN (${[...seen,'_'].map(()=>'?').join(',')})`,[personnelId,...seen,'_']);
  }
  return {ok:true};
}

export const workApprovalFields=/* SQL */`
 COALESCE((SELECT status FROM personnel_work_approvals r WHERE r.work_id=personnel_work_records.id),'registered') AS status,
 COALESCE((SELECT supervisor_user_id FROM personnel_work_approvals r WHERE r.work_id=personnel_work_records.id),'') AS supervisorUserId,
 COALESCE((SELECT rejection_reason FROM personnel_work_approvals r WHERE r.work_id=personnel_work_records.id),'') AS rejectionReason,
 ${hasOccupiedSupervisorSql('personnel_work_records.personnel_id')} AS hasSupervisor`;

export function workPendingStatus(workType,registrarIsSupervisor){
  if(workType!=='overtime')return 'registered';
  return registrarIsSupervisor?'pending_manager':'pending_supervisor';
}

export function workApprovalInsert(db,id,status,user){
  if(status==='registered')return [];
  const approved=status==='pending_manager'?1:0;
  return [db.prepare(`INSERT INTO personnel_work_approvals(work_id,status,supervisor_user_id,supervisor_approved_at)
    VALUES(?,?,?,CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE '' END)`).bind(id,status,approved?user.id:'',approved)];
}

export function canReviewWork(context,userId,row){
  if(row.workType!=='overtime')return false;
  if(context.subjectIds.has(row.personnelId)||(!context.subjectIds.size&&row.createdByUserId===userId))return false;
  if(row.status==='pending_supervisor')return context.teamIds.has(row.personnelId);
  return row.status==='pending_manager'&&context.final&&Boolean(row.supervisorUserId&&row.supervisorUserId!==userId);
}
export function workReviewAuthorityFence(db,user,row){
  const actor=`EXISTS(SELECT 1 FROM factory_users u WHERE u.id=? AND u.role_title=? AND u.is_active=1)
    AND EXISTS(SELECT 1 FROM personnel p WHERE p.id=? AND p.is_active=1)
    AND ${notSubject('?','?')}`;
  const stage=row.status==='pending_supervisor'
    ? isUserSupervisorOfSql('?','?')
    :`EXISTS(SELECT 1 FROM personnel_work_approvals WHERE work_id=? AND supervisor_user_id<>? AND supervisor_user_id<>'' AND supervisor_approved_at<>'')
      AND ((${resolvableFinalApproverExistsSql} AND ${isResolvableFinalApproverSql('?')}) OR (NOT ${resolvableFinalApproverExistsSql}))`;
  const args=row.status==='pending_supervisor'
    ? bindSupervisorFence(user.id,row.personnelId)
    :[row.id,user.id,user.id,user.id];
  return db.prepare(`SELECT CASE WHEN ${actor} AND ${stage} THEN 1 ELSE json('PERSONNEL_WORK_CONFLICT') END`)
    .bind(user.id,user.roleTitle,row.personnelId,user.id,row.personnelId,...args);
}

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

export function workDecisionStatement(db,user,row,reject,reason){
  if(row.status==='pending_supervisor'){
    const next=reject?'rejected':'pending_manager';
    return db.prepare(`UPDATE personnel_work_approvals SET status=?,supervisor_user_id=?,supervisor_approved_at=CASE WHEN ?=0 THEN CURRENT_TIMESTAMP ELSE '' END,final_user_id='',final_reviewed_at='',rejection_reason=? WHERE work_id=?`)
      .bind(next,user.id,Number(reject),reason,row.id);
  }
  const next=reject?'rejected':'registered';
  return db.prepare(`UPDATE personnel_work_approvals SET status=?,final_user_id=?,final_reviewed_at=CURRENT_TIMESTAMP,rejection_reason=? WHERE work_id=?`)
    .bind(next,user.id,reason,row.id);
}

const fallbackManagerNotice=`FROM factory_users u WHERE u.is_active=1 AND u.id<>? AND ${notSubject('u.id','?')}
    AND EXISTS(SELECT 1 FROM role_permissions p WHERE p.role_title=u.role_title AND p.view_id IN ('admin:system-owner','factory-manager') AND p.can_view=1)
    AND COALESCE((SELECT o.can_approve FROM user_permission_overrides o WHERE o.user_id=u.id AND o.view_id='leave'),
     (SELECT p.can_approve FROM role_permissions p WHERE p.role_title=u.role_title AND p.view_id='leave'),0)=1`;

export function workReviewNotice(db,row,stage,actorId){
  if(stage==='pending_supervisor')return db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    SELECT 'NTF-W-'||src.user_id||'-'||?,'work-review:'||?||':'||src.user_id,
    src.user_id,'درخواست اضافه‌کاری در انتظار تأیید سرپرست','برای بررسی به کارکرد پرسنل بروید.','payroll'
    FROM (${supervisorNoticeSelectSql('?')}) src`).bind(row.id,row.id,row.personnelId,row.personnelId);
  if(stage==='pending_manager')return db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    SELECT 'NTF-WMGR-'||u.id||'-'||?,'work-final:'||?||':'||u.id,
    u.id,'درخواست اضافه‌کاری در انتظار تأیید نهایی','برای بررسی به کارکرد پرسنل بروید.','payroll'
    FROM factory_users u WHERE u.is_active=1 AND u.id<>? AND ${notSubject('u.id','?')}
    AND ((${resolvableFinalApproverExistsSql} AND ${isResolvableFinalApproverSql('u.id')})
      OR (NOT ${resolvableFinalApproverExistsSql} AND EXISTS(SELECT 1 FROM role_permissions p WHERE p.role_title=u.role_title AND p.view_id IN ('admin:system-owner','factory-manager') AND p.can_view=1)
        AND COALESCE((SELECT o.can_approve FROM user_permission_overrides o WHERE o.user_id=u.id AND o.view_id='leave'),
         (SELECT p.can_approve FROM role_permissions p WHERE p.role_title=u.role_title AND p.view_id='leave'),0)=1))`)
    .bind(row.id,row.id,actorId,row.personnelId);
  return db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view)
    SELECT 'NTF-WORK-'||u.id||'-'||?,'work-result:'||?||':'||u.id,
    u.id,?,'نتیجهٔ درخواست را در بخش کارکرد ببینید.','payroll' FROM factory_users u WHERE u.is_active=1 AND
    (u.id=? OR EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.user_id=u.id AND l.personnel_id=?))`)
    .bind(row.id,row.id,stage==='registered'?'اضافه‌کاری تأیید نهایی شد':'درخواست اضافه‌کاری رد شد',row.createdByUserId,row.personnelId);
}

