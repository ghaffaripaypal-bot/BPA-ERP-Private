import {accessParent} from './access-policy.mjs';

const actionColumn = {view:'can_view',record:'can_record',edit:'can_edit',approve:'can_approve'};

/** SQL expression: the active user has a role or override grant for viewId/action, including the parent view flag. */
export function hasPermissionSql(userAlias, viewId, action='view') {
  const column = actionColumn[action] || actionColumn.view;
  const parent = accessParent(viewId);
  const grant = (source, titleCol, idCol, uid) =>
    `(SELECT CASE WHEN ${source}.${column}=1 AND ${source}.can_view=1 THEN 1 ELSE 0 END FROM ${idCol} ${source} WHERE ${source}.${titleCol}=${uid} AND ${source}.view_id=?)`;
  // placeholders: override view, role view, parent override, parent role — bound as viewId, viewId, parent, parent
  return `COALESCE(
    (SELECT CASE WHEN o.${column}=1 AND o.can_view=1 THEN 1 ELSE 0 END FROM user_permission_overrides o WHERE o.user_id=${userAlias}.id AND o.view_id=?),
    (SELECT CASE WHEN r.${column}=1 AND r.can_view=1 THEN 1 ELSE 0 END FROM role_permissions r WHERE r.role_title=${userAlias}.role_title AND r.view_id=?),
    0)=1
   AND COALESCE(
    (SELECT CASE WHEN po.can_view=1 THEN 1 ELSE 0 END FROM user_permission_overrides po WHERE po.user_id=${userAlias}.id AND po.view_id=?),
    (SELECT CASE WHEN pr.can_view=1 THEN 1 ELSE 0 END FROM role_permissions pr WHERE pr.role_title=${userAlias}.role_title AND pr.view_id=?),
    0)=1`;
}

export function permissionBind(viewId, action='view') {
  const parent = accessParent(viewId);
  return [viewId, viewId, parent, parent];
}

export async function usersWithPermission(db, viewId, action='view') {
  const sql = `SELECT u.id, u.display_name AS displayName, u.role_title AS roleTitle
    FROM factory_users u WHERE u.is_active=1 AND ${hasPermissionSql('u', viewId, action)}
    ORDER BY u.rowid`;
  const rows = await db.prepare(sql).bind(...permissionBind(viewId, action)).all();
  return (rows.results || rows).map(row => ({id: row.id, displayName: row.displayName, roleTitle: row.roleTitle}));
}

export function insertNoticeForPermission(db, {dedupePrefix, title, detail, targetView, viewId, action='view', idFactory, userIdColumn='user_id'}) {
  // Helper documentation: callers typically INSERT...SELECT from factory_users with hasPermissionSql.
  return {hasPermissionSql: hasPermissionSql('u', viewId, action), binds: permissionBind(viewId, action)};
}
