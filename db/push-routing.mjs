import {miladNotificationMuted} from '../app/lib/milad-notification-policy.mjs';
import {injectionReviewerUserId} from '../app/lib/injection-workflow-policy.mjs';
import {unreadMessageSql} from '../app/lib/chat-read-cursor.mjs';
import {qcReceiptAllowedSql} from '../app/lib/qc-receipt-policy.mjs';
import {workbenchTarget} from '../app/lib/workbench-navigation.mjs';
import {DAILY_REPORT_RECIPIENT} from '../app/lib/daily-work-report.mjs';
import {purchaseApprovalAudienceAllows,purchaseApprovalPendingStatuses} from '../app/lib/purchase-approval-audience.mjs';
export async function routePushNotice(db,user,n,can,{executorId='usr-arefnia',ncrOwner=false,globalWarehouse=false}={}){
 if(miladNotificationMuted(user.id,n))return null;
 const id=String(n.targetRecordId||''),view=String(n.targetView||''),key=String(n.dedupeKey||n.requestKey||n.id||'');
 if(!key||key.startsWith('injection-material:return:')||!await can(view))return null;
 let category='action',current=false;
 const one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 // Stored notices are only hints. Recheck their exact recipient and unread source
 // here, since delivery calls this again after the work has entered the outbox.
 if(view==='chat'||view==='daily-reports'){
  const parts=key.match(view==='chat'?/^chat-room:([^:]+):([^:]+):([^:]+)$/:/^daily-report-(message|review):([^:]+):([^:]+)$/);
  if(!parts)return null;
  const record=view==='chat'?parts[1]:parts[2];
  if(id&&id!==record||view==='chat'&&parts[3]!==user.id)return null;
  if(!await one('SELECT id FROM user_notifications WHERE dedupe_key=? AND user_id=? AND target_view=? AND is_read=0',key,user.id,view))return null;
  if(view==='chat'){
   current=!!await one(`SELECT m.id FROM conversation_messages m
    JOIN conversations c ON c.id=m.conversation_id AND c.is_active=1
    JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=?
    WHERE c.id=? AND m.id=? AND m.deleted_at='' AND m.sender_user_id<>?
    AND ${unreadMessageSql('m')}`,user.id,record,parts[2],user.id);
   return current?{key,category,target:`/?${new URLSearchParams({view,conversationId:record})}`}:null;
  }
  const report=await one(`SELECT r.user_id,r.recipient_user_id FROM daily_work_reports r
   WHERE r.id=? AND r.status='submitted' AND (r.user_id=? OR r.recipient_user_id=?)`,record,user.id,user.id===DAILY_REPORT_RECIPIENT?user.id:'');
  if(!report)return null;
  if(parts[1]==='message'){
   const peer=user.id===report.user_id?report.recipient_user_id:report.user_id;
   current=peer!==user.id&&!!await one(`SELECT m.id FROM daily_report_messages m
    JOIN daily_report_approvals a ON a.report_id=m.report_id
    WHERE m.report_id=? AND m.id=? AND m.sender_user_id=? AND NOT EXISTS
    (SELECT 1 FROM daily_report_message_reads x WHERE x.user_id=? AND x.message_id=m.id)`,record,parts[3],peer,user.id);
  }else if(user.id===report.user_id&&report.recipient_user_id===DAILY_REPORT_RECIPIENT&&user.id!==report.recipient_user_id){
   current=!!await one(`SELECT v.report_id FROM daily_report_approvals v
    JOIN daily_report_review_receipts receipt ON receipt.report_id=v.report_id AND receipt.request_id=?
    WHERE v.report_id=? AND v.approved_by=? AND NOT EXISTS
    (SELECT 1 FROM daily_report_messages m JOIN daily_report_message_reads x ON x.message_id=m.id
     WHERE m.report_id=v.report_id AND m.id=? AND x.user_id=?)`,parts[3],record,report.recipient_user_id,'DRM-REVIEW-'+parts[3],user.id);
  }
  return current?{key,category,target:`/?${new URLSearchParams({view,task:record})}`}:null;
 }
 if(!id)return null;
 if(view==='purchase'){
  const row=await one('SELECT status FROM purchase_requests WHERE id=?',id);if(!row)return null;
  if(key.startsWith('purchase-approve-')){current=key===`purchase-approve-${id}-${user.id}`&&purchaseApprovalPendingStatuses.includes(row.status)&&await purchaseApprovalAudienceAllows(user,can);category='approval';}
  else if(key.startsWith('purchase-buy-'))current=user.id==='usr-saghian'&&row.status==='approved'&&await can(view,'record');
  else if(key.startsWith('purchase-receive-')){current=user.id==='usr-ghavamzadeh'&&['purchased','partially_received'].includes(row.status)&&await can(view,'record');category='purchase';}
 }else if(view==='nonconformities'){
  const row=await one('SELECT status,assigned_to_user_id FROM quality_nonconformities WHERE id=?',id);category='ncr';
  current=!!row&&(row.status==='rework_assigned'&&row.assigned_to_user_id===user.id||row.status==='awaiting_disposition'&&ncrOwner)&&await can(view,'record');
 }else if(view==='injection-plan'){
  const row=await one('SELECT status FROM injection_weekly_plans WHERE id=?',id);
  if(user.id===await injectionReviewerUserId(db)){current=key.startsWith('injection:submit:')&&key.endsWith(':'+user.id)&&!!row&&['pending_approval','announced'].includes(row.status)&&await can(view,'approve');category='approval';}
  else current=user.id===executorId&&row?.status==='approved'&&await can(view,'record');
 }else if(view==='work-orders'){
  current=!!await one("SELECT id FROM production_orders WHERE id=? AND status='released' AND responsible_name=?",id,user.displayName)&&await can('forms','record');
 }else if(view==='cleanroom-requests'||view==='injection-materials'){
  const material=view==='injection-materials',scope=material?'warehouse:injection':view;
  if(!await can(scope,'approve'))return null;
  const join=material?'JOIN inventory_items i ON i.id=r.material_item_id JOIN warehouses w ON w.id=i.warehouse_id':'JOIN warehouses w ON w.id=r.cleanroom_warehouse_id';
  current=!!await one(`SELECT r.id FROM ${material?'injection_material_requests':'cleanroom_material_requests'} r ${join}
   WHERE r.id=? AND r.status IN (${material?"'requested','approved'":"'requested','partially_delivered'"}) AND w.is_active=1
   AND (w.keeper_user_id=? OR ?=1 OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_approve=1))`,id,user.id,Number(globalWarehouse),user.id);
 }else if(view==='transfer'){
  const quality=key.startsWith('quality-');if(key.startsWith('quality-review-')||key.startsWith('transfer-quality-'))return null;
  if(!await can('transfer','approve'))return null;
  const scope=`(w.keeper_user_id=? OR ?=1 OR EXISTS(SELECT 1 FROM warehouse_user_access a WHERE a.warehouse_id=w.id AND a.user_id=? AND a.can_view=1 AND a.can_approve=1))`;
  if(quality&&key.startsWith('quality-receive-'))current=!!await one(`SELECT q.id FROM quality_releases q JOIN warehouses w ON w.id=q.target_warehouse_id WHERE q.id=? AND ${qcReceiptAllowedSql('q')} AND w.is_active=1 AND ${scope}`,id,user.id,Number(globalWarehouse),user.id);
  else if(key.startsWith('transfer-requested-')||key.startsWith('transfer-dispatched-')){const incoming=key.startsWith('transfer-dispatched-');current=!!await one(`SELECT t.id FROM warehouse_transfers t JOIN warehouses w ON w.id=t.${incoming?'target':'source'}_warehouse_id WHERE t.id=? AND t.status=? AND w.is_active=1  AND ${scope}`,id,incoming?'dispatched':'requested',user.id,Number(globalWarehouse),user.id);}
 }
 if(!current)return null;
 return{key,category,target:workbenchTarget({id,targetView:view,targetRecordType:n.targetRecordType||'',section:view==='injection-plan'?(category==='approval'?'approval':'schedule'):''})};
}
