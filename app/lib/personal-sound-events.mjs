import {miladNotificationMuted} from './milad-notification-policy.mjs';
import {notificationTimestamp} from './notification-time.mjs';
import {historicalWarehouseActionAllowed} from './warehouse-settings.mjs';
import {hrReviewerSql} from './factory-hr-approval.mjs';
import {isUserSupervisorOfSql} from './hr-position-tree.mjs';
import {requireTask,taskContext} from './task-store.mjs';
import {routePushNotice} from '../../db/push-routing.mjs';

// Only derive audio events from recipient-scoped inbox rows and current source records.
export async function personalSoundSnapshot(db,user,notices,can,options={},now=Date.now()){
 const events=new Map();
 const one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 let context;
 const task=async id=>{
  context??=taskContext(db,user,{oversight:options.oversight});
  try{return await requireTask(db,await context,id);}catch(e){if(e.status===404)return null;throw e;}
 };
 for(const notice of notices){
  if(miladNotificationMuted(user.id,notice))continue;
  const at=notificationTimestamp(notice.createdAt);
  if(at===null||at<now-45000||at>now+1000)continue;
  const key=String(notice.dedupeKey||notice.requestKey||''),view=notice.targetView,id=notice.targetRecordId||'';
  const parts=key.split(':');
  let event='';
  if(view==='chat'&&(parts[0]==='chat-room'||(parts[0]==='task-mention'&&parts[1]==='chat'))){
   const mention=parts[0]==='task-mention';
   const [,conversation,message,recipient]=mention?parts.slice(1):parts;
   if(recipient!==user.id||!await can('chat','view'))continue;
   const row=await one(`SELECT m.id FROM conversation_messages m JOIN conversations c ON c.id=m.conversation_id
    JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=?
    WHERE m.id=? AND c.id=? AND c.is_active=1 AND m.deleted_at='' AND m.sender_user_id<>? AND ${mention?
    "EXISTS(SELECT 1 FROM task_mentions t WHERE t.user_id=cm.user_id AND t.source='chat' AND t.message_id=m.id AND t.conversation_id=c.id AND t.actor_user_id=m.sender_user_id)":"c.type='direct'"}`,user.id,message,conversation,user.id);
   if(row)event='message:'+message;
  }else if(view==='tasks'&&parts.at(-1)===user.id&&await can('dashboard:tasks','view')){
   if(parts[0]==='task-assigned'&&(await task(parts[1]))?.access.assignee)event=key;
   else if(parts[0]==='task-mention'&&parts[1]==='task-report'&&(await task(parts[2]))?.access.view&&
    await one("SELECT id FROM task_mentions WHERE source='task-report' AND task_id=? AND report_id=? AND user_id=? AND actor_user_id<>?",parts[2],parts[3],user.id,user.id))event=key;
  }else if(view==='leave'&&!notice.isRead&&parts.length===3&&parts[2]===user.id&&/^(leave|work)-(review|final)$/.test(parts[0])&&await can('leave','view')){
   const work=parts[0].startsWith('work-'),final=parts[0].endsWith('-final'),status=final?'pending_manager':'pending_supervisor';
   if(final&&!await can('leave','approve'))continue;
   const stage=work?"(SELECT status FROM personnel_work_approvals a WHERE a.work_id=r.id)":"r.status";
   const reviewer=final?"actor.id=("+hrReviewerSql("r.personnel_id")+")":isUserSupervisorOfSql('actor.id','r.personnel_id');
   if(await one(`SELECT r.id FROM ${work?'personnel_work_records':'personnel_leaves'} r JOIN factory_users actor ON actor.id=? AND actor.is_active=1
    WHERE r.id=? AND ${stage}=? AND ${reviewer}
    ${final?'':"AND (r.created_by_user_id<>actor.id OR EXISTS(SELECT 1 FROM daily_report_penalty_links l WHERE l.user_id=actor.id))"}`,user.id,parts[1],status))event=key;
  }else if(view==='inventory-counts'&&!notice.isRead&&key.startsWith('inventory-count-submit-')&&await can(view,'view')&&await can(view,'approve')){
   const count=await one(`SELECT c.id AS countId,w.id,w.code,w.is_active AS isActive,w.keeper_user_id AS keeperUserId,a.can_view AS canView,a.can_approve AS canApprove
    FROM inventory_counts c JOIN warehouses w ON w.id=c.warehouse_id AND w.is_active=1
    LEFT JOIN warehouse_user_access a ON a.warehouse_id=w.id AND a.user_id=?
    WHERE c.status='submitted' AND instr(?, 'inventory-count-submit-'||c.id||'-')=1
    AND (SELECT h.created_by_user_id FROM inventory_count_history h WHERE h.count_id=c.id AND h.action='submitted' ORDER BY h.rowid DESC LIMIT 1)<>?`,user.id,key,user.id);
   if(count&&(options.globalWarehouse||historicalWarehouseActionAllowed(user,count,'approve')||count.canView&&count.canApprove))event=key;
  }else if(!notice.isRead&&id){
   const source=view==='purchase'&&key.startsWith('purchase-approve-')?['purchase_requests','requested_by_user_id']:
    view==='injection-plan'&&key.startsWith('injection:submit:')?['injection_weekly_plans','announced_by_user_id']:
    view==='cleanroom-requests'&&/^(cleanroom-request:|CR-ACTION:)/.test(key)?['cleanroom_material_requests','requested_by_user_id']:
    view==='transfer'&&key.startsWith('transfer-requested-')?['warehouse_transfers','requested_by_user_id']:
    view==='injection-materials'&&key.startsWith('injection-material:requested:')?['injection_material_requests','requested_by_user_id']:null;
   if(source&&await one(`SELECT id FROM ${source[0]} WHERE id=? AND ${source[1]}<>?`,id,user.id)&&
    await routePushNotice(db,user,notice,can,options))event='approve:'+view+':'+id;
  }
  if(event)events.set(event,Math.max(at,events.get(event)||0));
 }
 return {serverTime:now,events:[...events].map(([id,at])=>({id,at}))};
}
