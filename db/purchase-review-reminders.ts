import {hasRolePermission,permissionsForUser,type AuthUser} from './auth';
import {createPurchaseReviewReminders} from './purchase-review-reminders.mjs';
import {runPurchaseStageReminders} from './purchase-stage-reminders';

export async function runPurchaseReviewReminders(db:D1Database,now=new Date()){
 const row=await db.prepare(`SELECT id,username,display_name AS displayName,role_title AS roleTitle,
 must_change_pin AS mustChangePin FROM factory_users WHERE id='usr-milad-zamani' AND is_active=1`).first<AuthUser>();
 let result={created:0};
 if(row){
  const user={...row,accessResolved:true,permissions:await permissionsForUser(row)};
  result=await createPurchaseReviewReminders(db,user,(view:string,action:'view'|'approve')=>hasRolePermission(user,view,action),now);
 }
 // Preserve the established review result and calendar-day semantics. Buyer and
 // delivery work must still run when the manager is inactive or lacks access.
 await runPurchaseStageReminders(db,now);
 return result;
}
