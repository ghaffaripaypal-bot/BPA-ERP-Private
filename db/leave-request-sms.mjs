import {factoryManagerAccountId} from '../app/lib/factory-hr-approval.mjs';
import {finishQueuedWorkflowSms,markInterruptedWorkflowSms,sendQueuedWorkflowSms} from './queued-workflow-sms.mjs';

const message = 'سامانه BPA ERP · یک درخواست مرخصی جدید ثبت شد. جزئیات را در بخش مرخصی پرسنل ببینید.';
const due = "state='queued' AND next_attempt_at<=CURRENT_TIMESTAMP AND attempts<3";
const destination = "SELECT trim(mobile) FROM factory_users WHERE id=? AND is_active=1 AND trim(mobile)<>''";

export async function drainLeaveRequestSms(db, send) {
  await markInterruptedWorkflowSms(db, 'leave_request_sms');
  const pending = await db.prepare(`SELECT leave_id AS id FROM leave_request_sms
    WHERE ${due} AND EXISTS(${destination}) ORDER BY rowid LIMIT 8`).bind(factoryManagerAccountId).all();
  for (const {id} of pending.results) {
    // Read the current destination at the same time as claiming the send.
    const claimed = await db.prepare(`UPDATE leave_request_sms
      SET state='sending',attempted_at=CURRENT_TIMESTAMP,attempts=attempts+1
      WHERE leave_id=? AND ${due} AND EXISTS(${destination})
      RETURNING (${destination}) AS mobile`).bind(id, factoryManagerAccountId, factoryManagerAccountId).first();
    if (!claimed) continue;
    const result = await sendQueuedWorkflowSms(send, claimed.mobile, message);
    await finishQueuedWorkflowSms(db, 'leave_request_sms', 'leave_id', id, result).run();
  }
}
