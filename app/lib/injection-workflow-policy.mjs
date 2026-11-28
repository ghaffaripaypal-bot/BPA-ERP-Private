// Explicit account assignments requested for this workflow only. Do not grant
// warehouse, planning, or production permissions through these overrides.
import {factoryManagerAccountId} from './factory-hr-approval.mjs';
export const normalizedAccountName=value=>String(value||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]/g,'');
// Owner confirmed arefnia; immutable ID verified against the production account.
export const INJECTION_EXECUTOR_ID='usr-arefnia';
export const isInjectionExecutor=user=>user?.id===INJECTION_EXECUTOR_ID;
export async function injectionExecutorUserId(d1) {
  const user=await d1.prepare('SELECT id FROM factory_users WHERE id=? AND is_active=1').bind(INJECTION_EXECUTOR_ID).first();
  return user?.id||null;
}
const reviewOrder=['usr-yazdan',factoryManagerAccountId];
const reviewOrderSql=`SELECT id FROM factory_users WHERE is_active=1 AND id IN ('usr-yazdan','${factoryManagerAccountId}')
  ORDER BY CASE id WHEN 'usr-yazdan' THEN 1 ELSE 2 END LIMIT 1`;
export async function injectionReviewerUserId(d1) {
  return (await d1.prepare(reviewOrderSql).first())?.id||null;
}
export function injectionReviewerGuard(d1,reviewerId) {
  return d1.prepare(`SELECT CASE WHEN (${reviewOrderSql})=? THEN 1 ELSE json('INJECTION_PLAN_CONFLICT') END`).bind(reviewerId);
}
// These are session-only review rights. Existing independent grants remain valid.
export async function injectionSubstitutePermissions(d1,userId,permissions) {
  if(!reviewOrder.slice(1).includes(userId)||await injectionReviewerUserId(d1)!==userId)return permissions;
  return permissions.map(row=>{
    if(row.viewId==='injection-plan')return {...row,canView:1,canApprove:1,injectionReviewSubstitute:true};
    if(row.viewId==='injection-plan:review'||row.viewId==='injection-plan:review-shortage')return {...row,canView:1};
    return row;
  });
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

export const injectionWorkflowScopes={
  manual:'injection-plan:manual',shortage:'injection-plan:shortage',
  review:'injection-plan:review',reviewShortage:'injection-plan:review-shortage',
  manageOthers:'injection-plan:manage-others',execute:'injection-plan:execute',
};

// Compatibility defaults belong at the permissions boundary. Configured
// personal grants and denials supersede these prior responsibilities.
export function legacyInjectionWorkflowStages(user,{manager=false,qa=false,executorId=null}={}){
  const id=user?.id,manual=manager||id==='usr-vahedi';
  return [
    ...(manual?['manual']:[]),
    ...(manual||id==='usr-abdoli'?['shortage']:[]),
    ...(qa||id==='usr-yazdan'?['review']:[]),
    ...(id==='usr-yazdan'?['reviewShortage']:[]),
    ...(manager?['manageOthers']:[]),
    ...(qa||id&&id===executorId?['execute']:[]),
  ];
}

export async function injectionWorkflowCapabilities(user,has,legacy=[]){
  const assigned=stage=>user?.accessResolved||user?.permissions?.some(row=>row.viewId===injectionWorkflowScopes[stage])
    ?has(injectionWorkflowScopes[stage],'view'):legacy.includes(stage);
  const [record,edit,approve,manual,shortage,review,reviewShortage,manageOthers,execute]=await Promise.all([
    has('injection-plan','record'),has('injection-plan','edit'),has('injection-plan','approve'),
    assigned('manual'),assigned('shortage'),assigned('review'),assigned('reviewShortage'),assigned('manageOthers'),assigned('execute'),
  ]);
  return workflowFlags(record,edit,approve,manual,shortage,review,reviewShortage,manageOthers,execute);
}

function workflowFlags(record,edit,approve,manual,shortage,review,reviewShortage,manageOthers,execute){
  return {
    canManual:record&&manual,canShortage:record&&shortage,
    canEditManual:edit&&manual,canEditShortage:edit&&shortage,
    canReview:approve&&review,canReviewShortage:approve&&reviewShortage,
    canManageOthers:manageOthers,canExecute:record&&execute,
  };
}

export function injectionWorkflowUiCapabilities(has){
  return workflowFlags(
    has('injection-plan','record'),has('injection-plan','edit'),has('injection-plan','approve'),
    ...['manual','shortage','review','reviewShortage','manageOthers','execute'].map(stage=>has(injectionWorkflowScopes[stage],'view')),
  );
}

export function canSeeInjectionPlanningQueue(flags){
  return flags.canManual||flags.canShortage||flags.canEditManual||flags.canEditShortage||flags.canReview||flags.canReviewShortage;
}

export const injectionPublishedPlanFilter="status IN ('approved','in_progress','completed','superseded')";

export const injectionStatusLabels={draft:'پیش‌نویس',pending_approval:'در انتظار تأیید برنامه',approved:'تأییدشده',in_progress:'در حال اجرا',completed:'تکمیل‌شده',superseded:'جایگزین‌شده؛ سابقه محفوظ',announced:'اعلام قدیمی؛ نیازمند تأیید اجرا'};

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
