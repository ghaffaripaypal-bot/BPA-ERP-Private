export async function explicitInjectionMaterialRequestAuthority(d1, user, productionManager) {
  // A general Forms grant can inherit the subsection but cannot authorize requests.
  if (user.roleTitle.includes('تزریق') || productionManager) return true;
  return Boolean(await d1.prepare(`SELECT 1 FROM user_permission_overrides
    WHERE user_id=? AND view_id='warehouse:injection' AND can_view=1 AND can_record=1
    UNION ALL SELECT 1 FROM role_permissions WHERE role_title=? AND view_id='warehouse:injection' AND can_view=1 AND can_record=1 LIMIT 1`)
    .bind(user.id,user.roleTitle).first());
}
