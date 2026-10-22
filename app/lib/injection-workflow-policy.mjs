// Explicit account assignments requested for this workflow only. Do not grant
// warehouse, planning, or production permissions through these overrides.
export const normalizedAccountName=value=>String(value||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]/g,'');
// Owner confirmed arefnia; immutable ID verified against the production account.
export const INJECTION_EXECUTOR_ID='usr-arefnia';
export const isInjectionExecutor=user=>user?.id===INJECTION_EXECUTOR_ID;
export async function injectionExecutorUserId(d1) {
  const user=await d1.prepare('SELECT id FROM factory_users WHERE id=? AND is_active=1').bind(INJECTION_EXECUTOR_ID).first();
  return user?.id||null;
}
export function injectionAccountPermissions(user, permissions, executorId=null) {
  const assignment=user.id==='usr-vahedi'?{canView:1,canRecord:1,canEdit:0,canApprove:0}
    :user.id==='usr-abdoli'?{canView:1,canRecord:1,canEdit:1,canApprove:0}
    :user.id==='usr-yazdan'?{canView:1,canRecord:0,canEdit:0,canApprove:1}
    :executorId && user.id===executorId?{canView:1,canRecord:1,canEdit:0,canApprove:0}:null;
  if(!assignment)return permissions;
  const existing=permissions.find(p=>p.viewId==='injection-plan');
  return [...permissions.filter(p=>p.viewId!=='injection-plan'),{roleTitle:user.roleTitle,viewId:'injection-plan',...existing,...assignment}];
}
export const injectionStatusLabels={draft:'پیش‌نویس',pending_approval:'در انتظار تأیید یزدان',approved:'تأییدشده',in_progress:'در حال اجرا',completed:'تکمیل‌شده',announced:'اعلام قدیمی؛ نیازمند تأیید اجرا'};

// Pending decisions are operational work, even after their planned dates pass.
export function injectionPlansForTab(notices,tab,today,focusId='') {
 const pending=p=>['pending_approval','announced'].includes(p.status);
 const active=new Set(notices.filter(p=>p.batchId&&(!p.endDate||p.endDate>=today||pending(p))).map(p=>p.batchId));
 const focusBatch=notices.find(p=>p.id===focusId)?.batchId;
 return notices.filter(p=>{
  if(tab==='approval')return pending(p);
  const current=p.batchId?active.has(p.batchId):!p.endDate||p.endDate>=today||pending(p);
  return tab==='archive'?!current:current||p.id===focusId||!!(focusBatch&&p.batchId===focusBatch);
 });
}
