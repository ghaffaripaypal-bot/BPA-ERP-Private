// Explicit account assignments requested for this workflow only. Do not grant
// warehouse, planning, or production permissions through these overrides.
export const normalizedAccountName=value=>String(value||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]/g,'');
export async function injectionExecutorUserId(d1) {
  const users=await d1.prepare('SELECT id,display_name as displayName FROM factory_users WHERE is_active=1').all();
  const matching=users.results.filter(user=>normalizedAccountName(user.displayName)==='محمدعارفنیا');
  return matching.length===1?matching[0].id:null;
}
export function injectionAccountPermissions(user, permissions, executorId=null) {
  const assignment=user.id==='usr-vahedi'?{canView:1,canRecord:1,canEdit:1,canApprove:0}
    :user.id==='usr-yazdan'?{canView:1,canRecord:0,canEdit:0,canApprove:1}
    :executorId && user.id===executorId?{canView:1,canRecord:1,canEdit:0,canApprove:0}:null;
  if(!assignment)return permissions;
  const existing=permissions.find(p=>p.viewId==='injection-plan');
  return [...permissions.filter(p=>p.viewId!=='injection-plan'),{roleTitle:user.roleTitle,viewId:'injection-plan',...existing,...assignment}];
}
export const injectionStatusLabels={draft:'پیش‌نویس',pending_approval:'در انتظار تأیید یزدان',approved:'تأییدشده',in_progress:'در حال اجرا',completed:'تکمیل‌شده',announced:'اعلام قدیمی؛ نیازمند تأیید اجرا'};
