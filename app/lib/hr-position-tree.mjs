import {hrReviewerSql} from './factory-hr-approval.mjs';

export const FACTORY_MANAGER_POSITION_ID='POS-FACTORY-MANAGER';
export const FACTORY_MANAGER_TITLE='مدیر کارخانه';
export const SYSTEM_ORG_SEED='system-org-seed';
const nameKey="replace(replace(full_name,'‌',''),' ','')";
export const khodayariMatch=`${nameKey} LIKE '%خدایاری%'`;

export const notSubjectSql=(userSql,personSql)=>`NOT EXISTS(SELECT 1 FROM daily_report_penalty_links li WHERE li.user_id=${userSql} AND li.personnel_id=${personSql})`;

export function autoPositionId(personnelId){return 'POS-'+personnelId;}
export function autoAssignmentId(personnelId){return 'ASN-'+personnelId;}

export function hrPositionSchemaStatements(db){
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS hr_positions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT '',
      parent_id TEXT NOT NULL DEFAULT '',
      is_final_approver INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by_user_id TEXT NOT NULL DEFAULT '${SYSTEM_ORG_SEED}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_by_user_id TEXT NOT NULL DEFAULT '${SYSTEM_ORG_SEED}',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_hr_positions_parent ON hr_positions(parent_id, is_active)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS hr_position_assignments (
      id TEXT PRIMARY KEY,
      position_id TEXT NOT NULL,
      personnel_id TEXT NOT NULL,
      starts_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ends_at TEXT NOT NULL DEFAULT '',
      assigned_by_user_id TEXT NOT NULL DEFAULT '${SYSTEM_ORG_SEED}',
      assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_hr_assignments_current ON hr_position_assignments(personnel_id, ends_at)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_hr_assignments_position ON hr_position_assignments(position_id, ends_at)"),
    db.prepare(`CREATE TABLE IF NOT EXISTS personnel_supervision_overrides (
      personnel_id TEXT PRIMARY KEY NOT NULL REFERENCES personnel(id),
      direct_supervisor_user_id TEXT REFERENCES factory_users(id),
      acting_supervisor_user_id TEXT REFERENCES factory_users(id),
      revision INTEGER NOT NULL CHECK (revision > 0),
      updated_by_user_id TEXT NOT NULL REFERENCES factory_users(id),
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ];
}

export async function exec(db,sql,args=[]){
  const statement=db.prepare(sql);
  const bound=typeof statement.bind==='function'?statement.bind(...args):statement;
  if(typeof bound.run==='function')return bound.run();
  if(typeof statement.run==='function')return statement.run(...args);
  return {skipped:true};
}

export async function all(db,sql,args=[]){
  const statement=db.prepare(sql);
  const bound=statement.bind?statement.bind(...args):statement;
  if(bound.all){
    const rows=await bound.all();
    return Array.isArray(rows)?rows:rows.results||[];
  }
  return statement.all(...args);
}

export async function first(db,sql,args=[]){
  const statement=db.prepare(sql);
  const bound=statement.bind?statement.bind(...args):statement;
  if(bound.first)return bound.first();
  return statement.get(...args)||null;
}

export async function hasPositionTables(db){
  const rows=await all(db,"SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='hr_position_assignments'");
  return rows.length>0;
}

export const firstOccupiedAncestorSql=(personSql)=>`
SELECT id FROM (
  WITH RECURSIVE ancestry AS (
    SELECT pos.id,pos.parent_id,0 AS depth
    FROM hr_position_assignments asg
    JOIN hr_positions pos ON pos.id=asg.position_id AND pos.is_active=1
    WHERE asg.personnel_id=${personSql} AND asg.ends_at=''
    UNION ALL
    SELECT pos.id,pos.parent_id,ancestry.depth+1
    FROM ancestry
    JOIN hr_positions pos ON pos.id=ancestry.parent_id AND pos.is_active=1
    WHERE ancestry.depth<40 AND IFNULL(ancestry.parent_id,'')<>''
  )
  SELECT id,depth FROM ancestry
  WHERE depth>0 AND EXISTS(
    SELECT 1 FROM hr_position_assignments hold
    JOIN personnel holder ON holder.id=hold.personnel_id AND holder.is_active=1
    WHERE hold.position_id=ancestry.id AND hold.ends_at=''
  )
  ORDER BY depth
  LIMIT 1
)`;

export function isUserSupervisorOfSql(userSql,personSql){
  return `EXISTS(SELECT 1 FROM (${supervisorNoticeSelectSql(personSql)}) supervisor WHERE supervisor.user_id=${userSql})`;
}

export const hasOccupiedSupervisorSql=personSql=>`EXISTS(${supervisorNoticeSelectSql(personSql)})`;

export const hasHrReportingLineSql=personSql=>`(
  EXISTS(SELECT 1 FROM personnel_supervision_overrides o WHERE o.personnel_id=${personSql}
    AND (o.direct_supervisor_user_id IS NOT NULL OR o.acting_supervisor_user_id IS NOT NULL))
  OR EXISTS(SELECT 1 FROM (${firstOccupiedAncestorSql(personSql)}))
  OR EXISTS(SELECT 1 FROM personnel_leave_supervisors s WHERE s.personnel_id=${personSql})
)`;

export function isWithinFactorySubtreeSql(userSql,personSql){
  return `(${userSql}=(${hrReviewerSql("''")}) AND (EXISTS(
    WITH RECURSIVE team(position_id) AS (
      SELECT id FROM hr_positions WHERE parent_id='${FACTORY_MANAGER_POSITION_ID}' AND is_active=1
      UNION
      SELECT p.id FROM hr_positions p JOIN team t ON t.position_id=p.parent_id WHERE p.is_active=1
    )
    SELECT 1 FROM team t
    JOIN hr_position_assignments a ON a.position_id=t.position_id AND a.ends_at=''
    JOIN personnel target_person ON target_person.id=a.personnel_id AND target_person.is_active=1
    WHERE target_person.id=${personSql}
  ) OR EXISTS(
    WITH RECURSIVE reporting_line(personnel_id,supervisor_user_id) AS (
      SELECT o.personnel_id,u.id FROM personnel_supervision_overrides o
      JOIN personnel subject_person ON subject_person.id=o.personnel_id AND subject_person.is_active=1
      JOIN factory_users u ON u.id=COALESCE(o.acting_supervisor_user_id,o.direct_supervisor_user_id) AND u.is_active=1
      WHERE o.personnel_id=${personSql} AND ${notSubjectSql('u.id','o.personnel_id')}
      UNION
      SELECT o.personnel_id,u.id FROM reporting_line line
      JOIN daily_report_penalty_links l ON l.user_id=line.supervisor_user_id
      JOIN personnel p ON p.id=l.personnel_id AND p.is_active=1
      JOIN personnel_supervision_overrides o ON o.personnel_id=p.id
      JOIN factory_users u ON u.id=COALESCE(o.acting_supervisor_user_id,o.direct_supervisor_user_id) AND u.is_active=1
      WHERE (SELECT COUNT(*) FROM daily_report_penalty_links x WHERE x.user_id=l.user_id)=1
        AND (SELECT COUNT(*) FROM daily_report_penalty_links x WHERE x.personnel_id=l.personnel_id)=1
        AND ${notSubjectSql('u.id','o.personnel_id')}
    )
    SELECT 1 FROM reporting_line WHERE supervisor_user_id=${userSql}
  )))`;
}

export function canRegisterForHrTeamSql(userSql,personSql){
  return `(${isUserSupervisorOfSql(userSql,personSql)} OR ${isWithinFactorySubtreeSql(userSql,personSql)})`;
}

export function bindHrTeam(userId,personnelId){
  const marked=canRegisterForHrTeamSql(':hrUser',':hrPerson');
  return [...marked.matchAll(/:hrUser|:hrPerson/g)].map(([key])=>key===':hrUser'?userId:personnelId);
}

export async function hrTeamPersonnelIds(db,userId){
  if(!await hasPositionTables(db))return [];
  const predicate=canRegisterForHrTeamSql('?','p.id');
  const args=Array.from({length:countPlaceholders(predicate)},()=>userId);
  return (await all(db,`SELECT p.id FROM personnel p WHERE p.is_active=1 AND ${predicate}`,args)).map(row=>String(row.id));
}

export async function hrSupervisorsForPerson(db,personnelId){
  return all(db,`SELECT u.id,u.display_name AS name FROM (${supervisorNoticeSelectSql('?')}) supervisor
    JOIN factory_users u ON u.id=supervisor.user_id ORDER BY u.display_name,u.id`,[personnelId]);
}

export const resolvableFinalApproverExistsSql=`EXISTS(
  SELECT 1 FROM hr_positions p
  JOIN hr_position_assignments a ON a.position_id=p.id AND a.ends_at=''
  JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1
  JOIN daily_report_penalty_links l ON l.personnel_id=pe.id
  JOIN factory_users u ON u.id=l.user_id AND u.is_active=1
  WHERE p.is_final_approver=1 AND p.is_active=1
)`;

export function isResolvableFinalApproverSql(userSql){
  return `EXISTS(
    SELECT 1 FROM hr_positions p
    JOIN hr_position_assignments a ON a.position_id=p.id AND a.ends_at=''
    JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1
    JOIN daily_report_penalty_links l ON l.personnel_id=pe.id AND l.user_id=${userSql}
    JOIN factory_users u ON u.id=${userSql} AND u.is_active=1
    WHERE p.is_final_approver=1 AND p.is_active=1
  )`;
}

export function canFinalizeViaPositionOrFallbackSql(userSql){
  return `((${resolvableFinalApproverExistsSql} AND ${isResolvableFinalApproverSql(userSql)}) OR (NOT ${resolvableFinalApproverExistsSql}))`;
}

export async function uniqueNamedPersonnel(db,matchSql){
  const rows=await all(db,`SELECT id FROM personnel WHERE is_active=1 AND ${matchSql}`);
  return rows.length===1?String(rows[0].id):'';
}

export async function ensureHrPositions(db){
  for(const statement of hrPositionSchemaStatements(db)){
    if(statement.run)await statement.run();
  }
  await seedHrPositions(db);
}

export async function seedHrPositions(db){
  const tables=new Set((await all(db,"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('hr_positions','hr_position_assignments','personnel')")).map(row=>row.name));
  if(tables.size<3)return;
  const columns=new Set((await all(db,'PRAGMA table_info(personnel)')).map(row=>row.name));
  if(!columns.has('full_name')||!columns.has('is_active'))return;
  await exec(db,`INSERT OR IGNORE INTO hr_positions(id,title,department,parent_id,is_final_approver,sort_order,is_active,created_by_user_id,updated_by_user_id)
    VALUES(?,?,'','',1,0,1,?,?)`,[FACTORY_MANAGER_POSITION_ID,FACTORY_MANAGER_TITLE,SYSTEM_ORG_SEED,SYSTEM_ORG_SEED]);

  const khodayari=await uniqueNamedPersonnel(db,khodayariMatch);
  if(khodayari){
    const onManager=await first(db,`SELECT 1 AS ok FROM hr_position_assignments WHERE position_id=? AND personnel_id=? AND ends_at=''`,[FACTORY_MANAGER_POSITION_ID,khodayari]);
    const current=await first(db,`SELECT id,position_id FROM hr_position_assignments WHERE personnel_id=? AND ends_at=''`,[khodayari]);
    const managerHolders=await first(db,`SELECT COUNT(*) AS n FROM hr_position_assignments WHERE position_id=? AND ends_at=''`,[FACTORY_MANAGER_POSITION_ID]);
    if(!onManager && (!current || (current.position_id===autoPositionId(khodayari) && Number(managerHolders?.n||0)===0))){
      if(current)await exec(db,`UPDATE hr_position_assignments SET ends_at=CURRENT_TIMESTAMP WHERE id=?`,[current.id]);
      await exec(db,`INSERT INTO hr_position_assignments(id,position_id,personnel_id,assigned_by_user_id)
        VALUES(?,?,?,?)`,[autoAssignmentId(khodayari)+'-mgr',FACTORY_MANAGER_POSITION_ID,khodayari,SYSTEM_ORG_SEED]);
      if(current?.position_id===autoPositionId(khodayari)){
        const leftover=await first(db,`SELECT 1 AS ok FROM hr_position_assignments WHERE position_id=? AND ends_at=''`,[current.position_id]);
        if(!leftover)await exec(db,`UPDATE hr_positions SET is_active=0,updated_by_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND created_by_user_id=?`,[SYSTEM_ORG_SEED,current.position_id,SYSTEM_ORG_SEED]);
      }
    }
  }

  await exec(db,`INSERT OR IGNORE INTO hr_positions(id,title,department,parent_id,is_final_approver,sort_order,is_active,created_by_user_id,updated_by_user_id)
    SELECT 'POS-'||p.id, CASE WHEN trim(p.job_title)='' THEN 'سِمت' ELSE p.job_title END, p.department, '', 0, 0, 1, '${SYSTEM_ORG_SEED}', '${SYSTEM_ORG_SEED}'
    FROM personnel p
    WHERE p.is_active=1
    AND NOT EXISTS(SELECT 1 FROM hr_position_assignments a WHERE a.personnel_id=p.id AND a.ends_at='')
    AND NOT EXISTS(SELECT 1 FROM hr_positions x WHERE x.id='POS-'||p.id)`);

  await exec(db,`INSERT OR IGNORE INTO hr_position_assignments(id,position_id,personnel_id,assigned_by_user_id)
    SELECT 'ASN-'||p.id, 'POS-'||p.id, p.id, '${SYSTEM_ORG_SEED}'
    FROM personnel p
    WHERE p.is_active=1
    AND NOT EXISTS(SELECT 1 FROM hr_position_assignments a WHERE a.personnel_id=p.id AND a.ends_at='')
    AND EXISTS(SELECT 1 FROM hr_positions x WHERE x.id='POS-'||p.id AND x.is_active=1)`);

  await wireParentsFromLegacySupervisors(db);
}

async function wireParentsFromLegacySupervisors(db){
  const rows=await all(db,`SELECT p.id AS positionId, a.personnel_id AS personnelId
    FROM hr_positions p
    JOIN hr_position_assignments a ON a.position_id=p.id AND a.ends_at=''
    WHERE p.is_active=1 AND p.parent_id='' AND p.updated_by_user_id=?`,[SYSTEM_ORG_SEED]);
  const byPosition=new Map();
  for(const row of rows){
    const list=byPosition.get(row.positionId)||[];
    list.push(row.personnelId);
    byPosition.set(row.positionId,list);
  }
  for(const [positionId,holders] of byPosition){
    if(holders.length!==1)continue;
    const supervisor=await first(db,`SELECT pos.position_id AS parentId
      FROM personnel_leave_supervisors s
      JOIN daily_report_penalty_links l ON l.user_id=s.supervisor_user_id
        AND (SELECT COUNT(*) FROM daily_report_penalty_links x WHERE x.user_id=s.supervisor_user_id)=1
      JOIN hr_position_assignments pos ON pos.personnel_id=l.personnel_id AND pos.ends_at=''
      JOIN hr_positions sp ON sp.id=pos.position_id AND sp.is_active=1
      WHERE s.personnel_id=?`,[holders[0]]);
    const parentId=String(supervisor?.parentId||'');
    if(!parentId||parentId===positionId)continue;
    if(await wouldCycle(db,positionId,parentId))continue;
    await exec(db,`UPDATE hr_positions SET parent_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND parent_id='' AND updated_by_user_id=?`,[parentId,positionId,SYSTEM_ORG_SEED]);
  }
}

export async function wouldCycle(db,positionId,parentId){
  if(!parentId)return false;
  if(parentId===positionId)return true;
  const seen=new Set([positionId]);
  let current=parentId;
  for(let depth=0;depth<40&&current;depth++){
    if(seen.has(current))return true;
    seen.add(current);
    current=String((await first(db,'SELECT parent_id AS id FROM hr_positions WHERE id=? AND is_active=1',[current]))?.id||'');
  }
  return false;
}

export async function resolvableFinalApproverUserIds(db){
  const rows=await all(db,`SELECT DISTINCT l.user_id AS id
    FROM hr_positions p
    JOIN hr_position_assignments a ON a.position_id=p.id AND a.ends_at=''
    JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1
    JOIN daily_report_penalty_links l ON l.personnel_id=pe.id
    JOIN factory_users u ON u.id=l.user_id AND u.is_active=1
    WHERE p.is_final_approver=1 AND p.is_active=1
    ORDER BY u.display_name,l.user_id`);
  return rows.map(row=>String(row.id));
}

export async function canFinalizeByOrg(db,user){
  const approvers=await resolvableFinalApproverUserIds(db);
  if(approvers.length)return approvers.includes(user.id);
  return null;
}

export async function supervisorUserIdsForPerson(db,personnelId){
  const rows=await all(db,`SELECT DISTINCT l.user_id AS id,u.display_name AS name
    FROM (${firstOccupiedAncestorSql('?')}) ancestor
    JOIN hr_position_assignments h ON h.position_id=ancestor.id AND h.ends_at=''
    JOIN personnel pe ON pe.id=h.personnel_id AND pe.is_active=1
    JOIN daily_report_penalty_links l ON l.personnel_id=h.personnel_id
    JOIN factory_users u ON u.id=l.user_id AND u.is_active=1
    ORDER BY u.display_name,l.user_id`,[personnelId]);
  if(rows.length)return rows.map(row=>({id:String(row.id),name:String(row.name||row.id)}));
  const legacy=await first(db,`SELECT s.supervisor_user_id AS id,u.display_name AS name
    FROM personnel_leave_supervisors s
    JOIN factory_users u ON u.id=s.supervisor_user_id AND u.is_active=1
    WHERE s.personnel_id=? AND ${notSubjectSql('s.supervisor_user_id','s.personnel_id')}`,[personnelId]);
  return legacy?.id?[{id:String(legacy.id),name:String(legacy.name||legacy.id)}]:[];
}

function countPlaceholders(sql){
  return (sql.match(/\?/g)||[]).length;
}

function bindUserPerson(userId,personnelId){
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

export async function supervisedPersonnelIds(db,userId){
  if(!await hasPositionTables(db))return [];
  const pred=isUserSupervisorOfSql('?','p.id');
  const args=Array.from({length:countPlaceholders(pred)},()=>userId);
  const rows=await all(db,`SELECT p.id AS id FROM personnel p WHERE p.is_active=1 AND ${pred}`,args);
  return rows.map(row=>String(row.id));
}

export async function isAssignedPositionSupervisor(db,userId,personnelId){
  if(!await hasPositionTables(db))return false;
  const sql=isUserSupervisorOfSql('?','?');
  return Boolean(await first(db,`SELECT 1 AS ok WHERE ${sql}`,bindUserPerson(userId,personnelId)));
}

export async function descendants(db,positionId){
  const rows=await all(db,`WITH RECURSIVE kids AS (
    SELECT id FROM hr_positions WHERE parent_id=? AND is_active=1
    UNION ALL
    SELECT p.id FROM hr_positions p JOIN kids ON p.parent_id=kids.id WHERE p.is_active=1
  ) SELECT id FROM kids`,[positionId]);
  return new Set(rows.map(row=>String(row.id)));
}

export async function currentAssignment(db,personnelId){
  return first(db,`SELECT id,position_id AS positionId FROM hr_position_assignments WHERE personnel_id=? AND ends_at=''`,[personnelId]);
}

export async function setHolders(db,positionId,holderIds,userId){
  const unique=[...new Set(holderIds.map(id=>String(id||'').trim()).filter(Boolean))];
  for(const personnelId of unique){
    const person=await first(db,'SELECT id FROM personnel WHERE id=? AND is_active=1',[personnelId]);
    if(!person)return {ok:false,status:400,error:'پرسنل فعال را برای این سِمت انتخاب کنید.'};
    const current=await currentAssignment(db,personnelId);
    if(current?.positionId===positionId)continue;
    if(current)await exec(db,`UPDATE hr_position_assignments SET ends_at=CURRENT_TIMESTAMP WHERE id=?`,[current.id]);
    await exec(db,`INSERT INTO hr_position_assignments(id,position_id,personnel_id,assigned_by_user_id)
      VALUES(?,?,?,?)`,['ASN-'+crypto.randomUUID(),positionId,personnelId,userId]);
  }
  const keep=unique.length?unique:['__none__'];
  await exec(db,`UPDATE hr_position_assignments SET ends_at=CURRENT_TIMESTAMP
    WHERE position_id=? AND ends_at='' AND personnel_id NOT IN (${keep.map(()=>'?').join(',')})`,[positionId,...keep]);
  return {ok:true};
}

export async function saveOrgPosition(db,user,payload){
  const title=String(payload.title??'').trim()||'سِمت';
  const parentId=String(payload.parentId??payload.parent_id??'').trim();
  const isFinal=payload.isFinalApprover?1:0;
  const holders=Array.isArray(payload.holderIds)?payload.holderIds:Array.isArray(payload.holders)?payload.holders:[];
  let positionId=String(payload.positionId??payload.id??'').trim();
  const creating=!positionId;
  if(creating)positionId='POS-'+crypto.randomUUID();
  if(parentId===positionId||await wouldCycle(db,positionId,parentId)){
    return {ok:false,status:400,error:'سِمت مافوق نمی‌تواند خودش یا زیردست همین سِمت باشد.'};
  }
  if(parentId){
    const parent=await first(db,'SELECT 1 AS ok FROM hr_positions WHERE id=? AND is_active=1',[parentId]);
    if(!parent)return {ok:false,status:400,error:'سِمت مافوق معتبر نیست.'};
  }
  if(!creating){
    const existing=await first(db,'SELECT parent_id AS parentId FROM hr_positions WHERE id=? AND is_active=1',[positionId]);
    if(!existing)return {ok:false,status:400,error:'سِمت مورد نظر پیدا نشد.'};
    const expectedParent=payload.expectedParentId;
    if(expectedParent!==undefined&&String(expectedParent)!==String(existing.parentId||'')){
      return {ok:false,status:409,error:'سابقه تغییر کرده است؛ درخت را تازه کنید.'};
    }
    const currentHolders=(await all(db,`SELECT personnel_id AS id FROM hr_position_assignments WHERE position_id=? AND ends_at='' ORDER BY personnel_id`,[positionId])).map(row=>String(row.id));
    const expectedHolders=payload.expectedHolderIds;
    if(Array.isArray(expectedHolders)){
      const previous=[...expectedHolders].map(String).sort().join(',');
      if(previous!==[...currentHolders].sort().join(','))return {ok:false,status:409,error:'سابقه تغییر کرده است؛ درخت را تازه کنید.'};
    }
    await exec(db,`UPDATE hr_positions SET title=?,parent_id=?,is_final_approver=?,updated_by_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
      [title,parentId,isFinal,user.id,positionId]);
  }else{
    await exec(db,`INSERT INTO hr_positions(id,title,department,parent_id,is_final_approver,created_by_user_id,updated_by_user_id)
      VALUES(?,?,'',?,?,?,?)`,[positionId,title,parentId,isFinal,user.id,user.id]);
  }
  const holdersResult=await setHolders(db,positionId,holders,user.id);
  if(!holdersResult.ok)return holdersResult;
  return {ok:true,positionId};
}

export async function archiveOrgPosition(db,user,positionId){
  const id=String(positionId||'').trim();
  const row=await first(db,'SELECT 1 AS ok FROM hr_positions WHERE id=? AND is_active=1',[id]);
  if(!row)return {ok:false,status:400,error:'سِمت مورد نظر پیدا نشد.'};
  if(id===FACTORY_MANAGER_POSITION_ID)return {ok:false,status:400,error:'سِمت مدیر کارخانه بایگانی نمی‌شود.'};
  const holders=await first(db,`SELECT 1 AS ok FROM hr_position_assignments WHERE position_id=? AND ends_at=''`,[id]);
  if(holders)return {ok:false,status:400,error:'ابتدا متصدیان این سِمت را به سِمت دیگری منتقل کنید.'};
  const kids=await first(db,`SELECT 1 AS ok FROM hr_positions WHERE parent_id=? AND is_active=1`,[id]);
  if(kids)return {ok:false,status:400,error:'ابتدا سِمت‌های زیردست را جابه‌جا کنید.'};
  await exec(db,`UPDATE hr_positions SET is_active=0,updated_by_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,[user.id,id]);
  return {ok:true};
}

export function supervisorNoticeSelectSql(personSql){
  // An inactive explicit assignment awaits correction and never falls through.
  return `WITH subject(personnel_id) AS (SELECT ${personSql}),
    override AS (
      SELECT COALESCE(acting_supervisor_user_id,direct_supervisor_user_id) AS user_id
      FROM personnel_supervision_overrides WHERE personnel_id=(SELECT personnel_id FROM subject)
      AND (acting_supervisor_user_id IS NOT NULL OR direct_supervisor_user_id IS NOT NULL)
    ),
    occupied AS (${firstOccupiedAncestorSql('(SELECT personnel_id FROM subject)')}),
    candidates AS (
      SELECT user_id FROM override
      UNION
      SELECT l.user_id FROM occupied
      JOIN hr_position_assignments a ON a.position_id=occupied.id AND a.ends_at=''
      JOIN personnel p ON p.id=a.personnel_id AND p.is_active=1
      JOIN daily_report_penalty_links l ON l.personnel_id=p.id
      WHERE NOT EXISTS(SELECT 1 FROM override)
      AND (SELECT COUNT(*) FROM daily_report_penalty_links x WHERE x.user_id=l.user_id)=1
      AND (SELECT COUNT(*) FROM daily_report_penalty_links x WHERE x.personnel_id=l.personnel_id)=1
      UNION
      SELECT (${hrReviewerSql("''")}) FROM occupied WHERE occupied.id='${FACTORY_MANAGER_POSITION_ID}'
      AND NOT EXISTS(SELECT 1 FROM override)
      UNION
      SELECT s.supervisor_user_id FROM personnel_leave_supervisors s
      WHERE s.personnel_id=(SELECT personnel_id FROM subject)
      AND NOT EXISTS(SELECT 1 FROM override) AND NOT EXISTS(SELECT 1 FROM occupied)
    )
    SELECT u.id AS user_id FROM candidates c JOIN factory_users u ON u.id=c.user_id AND u.is_active=1
    WHERE ${notSubjectSql('u.id','(SELECT personnel_id FROM subject)')}`;
}

export function finalApproverNoticeSelectSql(excludeUserSql,personSql){
  return `SELECT DISTINCT l.user_id AS user_id
    FROM hr_positions p
    JOIN hr_position_assignments a ON a.position_id=p.id AND a.ends_at=''
    JOIN personnel pe ON pe.id=a.personnel_id AND pe.is_active=1
    JOIN daily_report_penalty_links l ON l.personnel_id=pe.id
    JOIN factory_users u ON u.id=l.user_id AND u.is_active=1
    WHERE p.is_final_approver=1 AND p.is_active=1 AND u.id<>${excludeUserSql} AND ${notSubjectSql('u.id',personSql)}`;
}

