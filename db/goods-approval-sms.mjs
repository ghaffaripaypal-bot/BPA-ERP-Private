import {factoryManagerAccountId} from '../app/lib/factory-hr-approval.mjs';
import {factoryManagerRole} from '../app/lib/jk4-access-names.mjs';
import {finishQueuedWorkflowSms,markInterruptedWorkflowSms,sendQueuedWorkflowSms} from './queued-workflow-sms.mjs';

// A provider call with an unknown outcome is never automatically repeated.
export async function dispatchGoodsApprovalSms(db,id,send){
 const destination=await db.prepare(`SELECT u.mobile FROM goods_approval_sms s
  JOIN goods_request_approvals a ON a.goods_request_id=s.goods_request_id AND a.status='pending'
  JOIN factory_users u ON u.id=a.reviewer_id AND u.id=? AND u.is_active=1 AND u.role_title=?
  WHERE s.goods_request_id=? AND s.state='queued' AND s.next_attempt_at<=CURRENT_TIMESTAMP AND s.attempts<3 AND trim(u.mobile)<>''`).bind(factoryManagerAccountId,factoryManagerRole,id).first();
 if(!destination)return;
 const claimed=await db.prepare(`UPDATE goods_approval_sms SET state='sending',attempted_at=CURRENT_TIMESTAMP,attempts=attempts+1
  WHERE goods_request_id=? AND state='queued' AND next_attempt_at<=CURRENT_TIMESTAMP AND attempts<3 AND EXISTS(SELECT 1 FROM goods_request_approvals a
   JOIN factory_users u ON u.id=a.reviewer_id WHERE a.goods_request_id=? AND a.status='pending' AND
    u.id=? AND u.role_title=? AND u.is_active=1 AND u.mobile=?)`).bind(id,id,factoryManagerAccountId,factoryManagerRole,destination.mobile).run();
 if(!claimed.meta.changes)return;
 const result=await sendQueuedWorkflowSms(send,destination.mobile,'سامانه BPA ERP · درخواست کالای جدید منتظر تأیید شماست. در بخش درخواست کالا آن را بررسی کنید.');
 const finished=finishQueuedWorkflowSms(db,'goods_approval_sms','goods_request_id',id,result);
 if(result.state!=='queued'){await finished.run();return;}
 // A rejection or approval may have landed during a rate-limited provider call.
 await db.batch([finished,db.prepare(`UPDATE goods_approval_sms SET state='cancelled',finished_at=CURRENT_TIMESTAMP,next_attempt_at=''
  WHERE goods_request_id=? AND state='queued' AND NOT EXISTS(SELECT 1 FROM goods_request_approvals WHERE goods_request_id=? AND status='pending')`).bind(id,id)]);
}
export async function drainGoodsApprovalSms(db,send){
 await markInterruptedWorkflowSms(db,'goods_approval_sms');
 const pending=await db.prepare(`SELECT s.goods_request_id AS id FROM goods_approval_sms s
  JOIN goods_request_approvals a ON a.goods_request_id=s.goods_request_id AND a.status='pending'
  JOIN factory_users u ON u.id=a.reviewer_id AND u.id=? AND u.role_title=? AND u.is_active=1 AND trim(u.mobile)<>''
  WHERE s.state='queued' AND s.next_attempt_at<=CURRENT_TIMESTAMP AND s.attempts<3 ORDER BY s.rowid LIMIT 8`).bind(factoryManagerAccountId,factoryManagerRole).all();
 for(const row of pending.results)await dispatchGoodsApprovalSms(db,row.id,send);
}
