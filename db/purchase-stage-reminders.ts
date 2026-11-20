import {hasRolePermission,permissionsForUser,type AuthUser} from './auth';
import {purchaseReadScope} from './purchase-access';
import {sendWorkflowSms} from './sms';
import {createPurchaseStageReminders,currentPurchaseStageReminder,purchaseStageRecipients} from './purchase-stage-reminders.mjs';

// Snapshot the raw authority as well as evaluating the canonical resolver. The
// snapshot is rechecked under the claim's write lock, closing the async gap if a
// role or personal override changes after permissionsForUser returned.
const accessSnapshot=`json_object('role',json((SELECT json_group_array(json_array(view_id,can_view,can_record,can_edit,can_approve)) FROM (SELECT * FROM role_permissions WHERE role_title=u.role_title ORDER BY view_id))),
 'user',json((SELECT json_group_array(json_array(view_id,can_view,can_record,can_edit,can_approve)) FROM (SELECT * FROM user_permission_overrides WHERE user_id=u.id ORDER BY view_id))))`;
type RecipientRow=AuthUser&{accessSnapshot:string};
export function purchaseStageRecipientResolver(db:D1Database){
 return async(id:string,stage:string)=>{
  if(purchaseStageRecipients[stage as keyof typeof purchaseStageRecipients]!==id)return null;
  const row=await db.prepare(`SELECT u.id,u.username,u.display_name AS displayName,u.role_title AS roleTitle,u.mobile,
   ${accessSnapshot} AS accessSnapshot FROM factory_users u WHERE u.id=? AND u.is_active=1`).bind(id).first<RecipientRow>();
  if(!row)return null;
  const user={...row,accessResolved:true,permissions:await permissionsForUser(row)};
  if(!await hasRolePermission(user,'purchase','view')||!await hasRolePermission(user,'purchase',stage==='manager'?'approve':'record'))return null;
  const scope=await purchaseReadScope(user,'p');
  const guard={sql:`EXISTS(SELECT 1 FROM factory_users u WHERE u.id=? AND u.is_active=1 AND u.role_title=? AND u.mobile=? AND ${accessSnapshot}=?)`,args:[id,row.roleTitle,row.mobile,row.accessSnapshot]};
  // Changes while resolving permissions also fail closed, before offering the
  // same guard to the atomic INSERT SELECT and the immediate pre-SMS read.
  if(!await db.prepare(`SELECT 1 AS allowed WHERE ${guard.sql}`).bind(...guard.args).first())return null;
  return {user,scope,guard};
 };
}

export async function runPurchaseStageReminders(db:D1Database,now=new Date()){
 return createPurchaseStageReminders(db,{resolveRecipient:purchaseStageRecipientResolver(db),sendSms:(user:AuthUser,message:string,event:string)=>sendWorkflowSms(user.mobile,message,event)},now);
}

export async function currentPurchaseStageReminderForUser(db:D1Database,user:AuthUser,key:string,now=new Date()){
 return currentPurchaseStageReminder(db,user,key,purchaseStageRecipientResolver(db),now);
}
