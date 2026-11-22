import {workflowSmsOutcome} from '../app/lib/purchase-sms-result.mjs';
import {factoryWorkday} from '../app/lib/factory-work-calendar.mjs';
import {purchaseReceiptReadback,compareExactQuantity} from '../app/lib/purchase-receipts.mjs';

export const purchaseStageRecipients={buyer:'usr-saghian',manager:'usr-milad-zamani',delivery:'usr-ghavamzadeh'};
const tehran=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function localParts(date){const p=Object.fromEntries(tehran.formatToParts(date).map(p=>[p.type,p.value]));return {day:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}:${p.second}`};}
export function purchaseStageClock(stamp,now=new Date()){
 if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(stamp)))return {known:false,reason:'invalid_timestamp'};
 const start=new Date(stamp.replace(' ','T')+'Z');
 if(!Number.isFinite(start.getTime())||start.toISOString().slice(0,19).replace('T',' ')!==stamp||!Number.isFinite(now.getTime()))return {known:false,reason:'invalid_timestamp'};
 const a=localParts(start),b=localParts(now);
 if(!factoryWorkday(a.day).known||!factoryWorkday(b.day).known)return {known:false,reason:'calendar_unknown'};
 if(start>now)return {known:false,reason:'future_timestamp'};
 let days=0;
 for(let cursor=Date.parse(a.day+'T12:00:00Z')+86400000;cursor<=Date.parse(b.day+'T12:00:00Z');cursor+=86400000){
  const date=new Date(cursor).toISOString().slice(0,10),work= factoryWorkday(date);
  if(!work.known)return {known:false,reason:'calendar_unknown'};
  if(work.working&&(date!==b.day||b.time>=a.time))days++;
 }
 return {known:true,days};
}

// Only actual, audited transitions start an episode. rowid distinguishes two
// approvals in the same second; canonical timestamps must agree with history.
// Approve counts when the history actor and approved_by are the same non-empty
// user. Use evidence recorded with the committed decision first. Older records
// without a decision marker or operation receipt retain their legacy checks.
export const legacyApprovalAuthoritySql=`u.id='usr-milad-zamani' OR u.role_title='مدیر کارخانه'
  OR EXISTS(SELECT 1 FROM role_permissions r WHERE r.role_title=u.role_title AND ((r.view_id='purchase:decision' AND r.can_view=1) OR (r.view_id='purchase' AND r.can_approve=1)))
  OR EXISTS(SELECT 1 FROM user_permission_overrides o WHERE o.user_id=u.id AND ((o.view_id='purchase:decision' AND o.can_view=1) OR (o.view_id='purchase' AND o.can_approve=1)))`;
const episodeSql=`SELECT h.id FROM purchase_request_history h WHERE h.purchase_request_id=p.id
 AND h.rowid=(SELECT MAX(n.rowid) FROM purchase_request_history n WHERE n.purchase_request_id=p.id AND n.action IN ('approve','reject','under-review','mark-purchased'))
 AND json_valid(h.before_data) AND json_valid(h.after_data)
 AND ((p.status IN ('approved','purchasing','awaiting_confirmation') AND h.action='approve'
 AND h.created_by_user_id=p.approved_by_user_id AND p.approved_by_user_id<>'' AND p.approved_at=h.created_at
 AND json_extract(h.before_data,'$.status') IN ('pending','under_review') AND json_extract(h.after_data,'$.status')='approved'
 AND (json_extract(h.after_data,'$.decisionAuthorized')=1
  OR EXISTS(SELECT 1 FROM operation_requests op WHERE op.user_id=h.created_by_user_id AND op.scope='purchase:approve'
    AND op.entity_id=h.purchase_request_id AND op.created_at=h.created_at)
  OR EXISTS(SELECT 1 FROM factory_users u WHERE u.id=p.approved_by_user_id AND (${legacyApprovalAuthoritySql}))))
 OR (p.status IN ('purchased','partially_received') AND h.action='mark-purchased' AND h.created_by_user_id='usr-saghian'
 AND p.buyer_user_id='usr-saghian' AND p.purchased_at=h.created_at
 AND json_extract(h.before_data,'$.status') IN ('purchasing','awaiting_confirmation') AND json_extract(h.after_data,'$.status')='purchased'))`;
const receiptSnapshot=`json_object('headers',json((SELECT json_group_array(json_array(id,request_id,receipt_no,operation_key,received_by_user_id,received_by_name,received_at,movement_date)) FROM (SELECT * FROM purchase_receipts WHERE request_id=p.id ORDER BY rowid))),
 'lines',json((SELECT json_group_array(json_array(id,receipt_id,request_id,request_line_id,catalog_item_id,item_code,item_name,unit,warehouse_id,supplier_name,lot_number,quantity,quantity_text,overage_quantity_text,inventory_item_id,movement_id)) FROM (SELECT * FROM purchase_receipt_lines WHERE request_id=p.id ORDER BY rowid))))`;
const candidates=`SELECT p.*,(${episodeSql}) AS episode_id,${receiptSnapshot} AS receipt_snapshot FROM purchase_requests p WHERE p.status IN ('approved','purchasing','awaiting_confirmation','purchased','partially_received')`;
export {episodeSql as purchaseStageEpisodeSql};
const keyFor=(p,stage,cycle)=>`purchase-stage:${encodeURIComponent(p.id)}:${encodeURIComponent(p.episode_id)}:${stage}:${cycle}:${purchaseStageRecipients[stage]}`;
export function purchaseStageReminderTarget(key,userId){
 const m=/^purchase-stage:([^:]+):([^:]+):(buyer|manager|delivery):([1-9]\d*):([^:]+)$/.exec(String(key||''));
 if(!m||m[5]!==userId||purchaseStageRecipients[m[3]]!==userId||!Number.isSafeInteger(Number(m[4]))||m[3]==='manager'&&m[4]!=='1')return null;
 try{return {purchaseRequestId:decodeURIComponent(m[1]),episodeId:decodeURIComponent(m[2]),stage:m[3],cycle:Number(m[4])};}catch{return null;}
}
function dueStages(p,days){return ['approved','purchasing','awaiting_confirmation'].includes(p.status)?[...(days>=3?[['buyer',Math.floor(days/3)]]:[]),...(days>=7?[['manager',1]]:[])]:days>=10?[['delivery',Math.floor(days/10)]]:[];}
async function event(db,p,key,status,reason,stamp){
 const id=key?`${key}:${status}`:`unknown:${encodeURIComponent(p.id)}:${encodeURIComponent(p.approved_at||p.purchased_at||'')}:${reason}:${stamp.slice(0,10)}`;
 await db.prepare('INSERT OR IGNORE INTO purchase_stage_reminder_events(id,claim_key,request_id,status,reason,created_at) VALUES(?,?,?,?,?,?)').bind(id,key,p.id,status,reason,stamp).run();
}
async function deliveryRemaining(db,p){
 if(!['purchased','partially_received'].includes(p.status))return true;
 try{await purchaseReceiptReadback(db,[p]);return p.receiptState.lines.length>0&&p.receiptState.lines.some(line=>compareExactQuantity(line.remainingQuantityText,0)>0);}catch{return false;}
}
function currentGuard(p,recipient){
 return {sql:`p.id=? AND p.status=? AND p.items=? AND p.receipt_tracking_version=? AND (${episodeSql})=?
 AND p.approved_at=? AND p.purchased_at=? AND ${receiptSnapshot}=? AND (${recipient.scope.sql}) AND (${recipient.guard.sql})
 AND EXISTS(SELECT 1 FROM factory_users WHERE id=? AND is_active=1)`,
 args:[p.id,p.status,p.items,p.receipt_tracking_version,p.episode_id,p.approved_at,p.purchased_at,p.receipt_snapshot,...recipient.scope.args,...recipient.guard.args,recipient.user.id]};
}
async function current(db,p,recipient){const g=currentGuard(p,recipient);return !!await db.prepare(`SELECT p.id FROM purchase_requests p WHERE ${g.sql}`).bind(...g.args).first();}

export async function currentPurchaseStageReminder(db,user,key,resolveRecipient,now=new Date()){
 const target=purchaseStageReminderTarget(key,user?.id);if(!target)return false;
 const recipient=await resolveRecipient(user.id,target.stage);if(!recipient||recipient.user.id!==user.id)return false;
 const p=await db.prepare(`${candidates} AND p.id=?`).bind(target.purchaseRequestId).first();
 if(!p||p.episode_id!==target.episodeId||!await deliveryRemaining(db,p))return false;
 const clock=purchaseStageClock(target.stage==='delivery'?p.purchased_at:p.approved_at,now);
 if(!clock.known||!dueStages(p,clock.days).some(([stage,cycle])=>stage===target.stage&&cycle>=target.cycle))return false;
 return current(db,p,recipient);
}

export async function createPurchaseStageReminders(db,{resolveRecipient,sendSms},now=new Date()){
 const stamp=now.toISOString(),result={created:0,attempted:0};
 const rows=(await db.prepare(candidates).all()).results;
 for(const p of rows){
  const clock=purchaseStageClock(['approved','purchasing','awaiting_confirmation'].includes(p.status)?p.approved_at:p.purchased_at,now);
  if(!p.episode_id||!clock.known){await event(db,p,'','unknown',!p.episode_id?'unproven_episode':clock.reason,stamp);continue;}
  if(!await deliveryRemaining(db,p)){await event(db,p,'','unknown','receipt_remaining_unknown_or_complete',stamp);continue;}
  for(const [stage,cycle] of dueStages(p,clock.days)){
   const recipient=await resolveRecipient(purchaseStageRecipients[stage],stage);
   if(!recipient||recipient.user.id!==purchaseStageRecipients[stage])continue;
   const key=keyFor(p,stage,cycle),guard=currentGuard(p,recipient),title=stage==='delivery'?'یادآوری تحویل خرید به انبار':stage==='manager'?'تأخیر در انجام خرید':'یادآوری انجام خرید';
   const detail=`${p.request_no} · ${p.subject} · ${clock.days} روز کاری از ${stage==='delivery'?'ثبت انجام خرید':'تأیید خرید'} گذشته است؛ ${stage==='delivery'?'ماندهٔ دریافت را پیگیری کنید.':'خرید هنوز انجام نشده است.'}`;
   // Claim + immutable attempted evidence + in-app notice commit together, before
   // any external call. Only the INSERT winner may send. No recovery resends.
   const claimed=await db.batch([
    db.prepare(`INSERT OR IGNORE INTO purchase_stage_reminder_claims(dedupe_key,request_id,episode_id,stage,recipient_user_id,cycle,attempted_at) SELECT ?,p.id,?,?,?,?,? FROM purchase_requests p WHERE ${guard.sql}`).bind(key,p.episode_id,stage,recipient.user.id,cycle,stamp,...guard.args),
    db.prepare(`INSERT OR IGNORE INTO purchase_stage_reminder_events(id,claim_key,request_id,status,reason,created_at) SELECT ?,?,?,'attempted','',? WHERE changes()=1`).bind(key+':attempted',key,p.id,stamp),
    db.prepare(`INSERT OR IGNORE INTO user_notifications(id,dedupe_key,user_id,title,detail,target_view,is_read,created_at) SELECT ?,?,?,?,?, 'purchase',0,? WHERE changes()=1`).bind(key,key,recipient.user.id,title,detail,stamp),
   ]);
   if(!Number(claimed[0].meta?.changes))continue;
   result.created+=Number(claimed[2].meta?.changes||0);result.attempted++;
   // Reload effective permissions and exact active account immediately before SMS.
   const fresh=await resolveRecipient(purchaseStageRecipients[stage],stage);
   if(!fresh||fresh.user.id!==purchaseStageRecipients[stage]||!await current(db,p,fresh)){await event(db,p,key,'skipped','state_or_access_changed',stamp);continue;}
   let sent;
   try{sent=await sendSms(fresh.user,detail,`purchase_stage_reminder_${stage}`);}catch{await event(db,p,key,'ambiguous','sms_acceptance_unknown',stamp);continue;}
   const outcome=workflowSmsOutcome(sent);
   await event(db,p,key,outcome==='unknown'?'ambiguous':outcome,outcome==='unknown'?'sms_acceptance_unknown':outcome==='failed'?'sms_rejected':'',stamp);
  }
 }
 return result;
}
