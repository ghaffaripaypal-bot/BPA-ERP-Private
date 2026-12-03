import {factoryManagerAccountId, factoryManagerPersonnelId, ownerAccountId} from './factory-hr-approval.mjs';
import {personnelAccountLinksSql} from './personnel-account-links.mjs';

export async function chartPersonnelDirectory(db) {
  const links = 'WITH links AS (' + personnelAccountLinksSql + ') ';
  const [accounts, people] = await db.batch([
    db.prepare(links + `SELECT u.id,u.display_name AS name,l.id AS personnelId FROM factory_users u
      LEFT JOIN links l ON l.accountId=u.id WHERE u.is_active=1 ORDER BY u.display_name,u.id`),
    db.prepare(links + `SELECT p.id,p.full_name AS fullName,p.personnel_no AS personnelNo,
      p.is_active AS isActive,l.accountId FROM personnel p LEFT JOIN links l ON l.id=p.id
      WHERE p.is_active=1 OR l.accountId IS NOT NULL ORDER BY p.full_name,p.personnel_no,p.id`),
  ]);
  return {
    accounts: accounts.results,
    people: people.results.map(row => ({...row,isActive:Boolean(row.isActive)})),
    reserved: {accountId:factoryManagerAccountId,personnelId:factoryManagerPersonnelId},
  };
}

const id = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && value.trim() === value;
export function isPersonnelLinkInput(value) {
  return value && typeof value === 'object' && id(value.accountId) && id(value.personnelId)
    && (value.expectedPersonnelId === null || id(value.expectedPersonnelId));
}

/** @returns {Promise<{ok:true} | {ok:false,status:number,error:string}>} */
export async function saveChartPersonnelLink(db, actor, {accountId, personnelId, expectedPersonnelId}) {
  const conflict = /** @type {const} */ ({ok:false,status:409,error:'اتصال یا دسترسی تغییر کرده است. فهرست را تازه کنید و دوباره بررسی کنید.'});
  if (actor.id !== ownerAccountId) return {ok:false,status:403,error:'دسترسی مدیریت اتصال فعال نیست.'};
  if ((accountId === factoryManagerAccountId) !== (personnelId === factoryManagerPersonnelId)) {
    return {ok:false,status:409,error:'حساب مدیر کارخانه فقط به پروندهٔ پرسنلی تعیین‌شدهٔ خودش قابل اتصال است.'};
  }
  // The owner inherits chart edit in the absence of an explicit chart grant.
  // Recheck both personal and role-level revocations inside the write transaction.
  const allowed = `SELECT 1 FROM factory_users actor
    LEFT JOIN role_permissions role ON role.role_title=actor.role_title AND role.view_id='org-chart'
    LEFT JOIN user_permission_overrides ov ON ov.user_id=actor.id AND ov.view_id='org-chart'
    WHERE actor.id=? AND actor.is_active=1 AND COALESCE(ov.can_edit,role.can_edit,1)=1
      AND COALESCE(ov.can_view,role.can_view,1)=1`;
  const eligible = `SELECT u.id AS accountId,p.id AS personnelId FROM factory_users u,personnel p
    WHERE u.id=? AND p.id=? AND u.is_active=1 AND p.is_active=1 AND EXISTS(${allowed})
      AND NOT EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.personnel_id=p.id AND l.user_id<>u.id)`;
  const args = [accountId,personnelId,actor.id];
  const [write,,current] = await db.batch([
    db.prepare(`WITH eligible AS (${eligible}), links AS (${personnelAccountLinksSql})
      INSERT INTO daily_report_penalty_links(user_id,personnel_id,source)
      SELECT e.accountId,e.personnelId,'org-chart-owner' FROM eligible e
      WHERE (SELECT id FROM links WHERE accountId=e.accountId) IS ?
        AND NOT EXISTS(SELECT 1 FROM links WHERE accountId=e.accountId AND id=e.personnelId)
        AND NOT EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.user_id=e.accountId
          AND NOT EXISTS(SELECT 1 FROM links WHERE accountId=l.user_id AND id=l.personnel_id))
      ON CONFLICT(user_id) DO UPDATE SET personnel_id=excluded.personnel_id,source=excluded.source,created_at=CURRENT_TIMESTAMP`)
      .bind(...args,expectedPersonnelId),
    db.prepare(`INSERT INTO audit_events(id,area,action,entity_type,entity_id,summary,before_data,after_data,created_by_user_id,created_by_name)
      SELECT ?,'org-chart','set_personnel_account_link','personnel_account_link',?,'تعیین اتصال حساب به پروندهٔ پرسنلی',?,?,?,? WHERE changes()=1`)
      .bind(crypto.randomUUID(),accountId,JSON.stringify({personnelId:expectedPersonnelId}),JSON.stringify({personnelId}),actor.id,actor.displayName),
    // A repeat of the same selection (including a confirmed manager fallback)
    // succeeds without adding a second audit entry.
    db.prepare(`WITH eligible AS (${eligible}),links AS (${personnelAccountLinksSql})
      SELECT 1 FROM eligible JOIN links ON links.accountId=eligible.accountId AND links.id=eligible.personnelId`).bind(...args),
  ]);
  return write.meta.changes === 1 || current.results.length ? {ok:true} : conflict;
}
