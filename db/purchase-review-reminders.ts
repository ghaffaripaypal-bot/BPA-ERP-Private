import {hasRolePermission,permissionsForUser,type AuthUser} from './auth';
import {createPurchaseReviewReminders} from './purchase-review-reminders.mjs';

export async function runPurchaseReviewReminders(db:D1Database,now=new Date()){
 const row=await db.prepare(`SELECT id,username,display_name AS displayName,role_title AS roleTitle,
 must_change_pin AS mustChangePin FROM factory_users WHERE id='usr-milad-zamani' AND is_active=1`).first<AuthUser>();
 if(!row)return {created:0};
 const user={...row,accessResolved:true,permissions:await permissionsForUser(row)};
 return createPurchaseReviewReminders(db,user,(view:string,action:'view'|'approve')=>hasRolePermission(user,view,action),now);
}
