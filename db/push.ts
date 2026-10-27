import {getRuntimeD1} from './runtime-schema';
import {hasRolePermission,permissionsForUser,isProductionManager,type AuthUser} from './auth';
import {isQaOwner} from '../app/lib/qa-role.mjs';
import {notificationList} from '../app/api/notifications/route';
import {injectionExecutorUserId} from '../app/lib/injection-workflow-policy.mjs';
import {routePushNotice} from './push-routing.mjs';
type PushCandidate={key:string;category:string;target:string};
export async function listPushCandidates(userId:string):Promise<PushCandidate[]>{
 const db=getRuntimeD1();const row=await db.prepare('SELECT id,username,display_name AS displayName,role_title AS roleTitle,must_change_pin AS mustChangePin FROM factory_users WHERE id=? AND is_active=1').bind(userId).first<AuthUser>();if(!row||row.mustChangePin)return[];
 const user={...row,accessResolved:true,permissions:await permissionsForUser(row)};
 const can=(view:string,action='view')=>hasRolePermission(user,view,action as 'view'|'record'|'approve');
 const notices:Record<string,unknown>[]=await notificationList(db,user);
 // Only the fixed warehouse receiver receives purchase delivery actions.
 if(user.id==='usr-ghavamzadeh'&&await can('purchase','record'))for(const r of (await db.prepare("SELECT id FROM purchase_requests WHERE status IN ('purchased','partially_received') ORDER BY created_at DESC LIMIT 100").all<{id:string}>()).results)notices.push({dedupeKey:`purchase-receive-${r.id}-${user.id}`,targetView:'purchase',targetRecordId:r.id});
 const ncrOwner=isQaOwner(user)||user.roleTitle.includes('سرپرست QC');
 if(ncrOwner&&await can('nonconformities','record'))for(const r of (await db.prepare("SELECT id FROM quality_nonconformities WHERE status='awaiting_disposition' ORDER BY created_at DESC LIMIT 100").all<{id:string}>()).results)notices.push({dedupeKey:`ncr-new:${r.id}:${user.id}`,targetView:'nonconformities',targetRecordId:r.id});
 const result=new Map<string,PushCandidate>(),executorId=await injectionExecutorUserId(db);
 for(const n of notices){const candidate=await routePushNotice(db,user,n,can,{executorId,ncrOwner,globalWarehouse:isProductionManager(user)||user.roleTitle.includes('سرپرست انبارها')});if(candidate)result.set(candidate.key,candidate);}
 return [...result.values()];
}
