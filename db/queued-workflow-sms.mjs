export async function sendQueuedWorkflowSms(send, mobile, message) {
  try {
    const result = await send(mobile, message);
    if (result?.sent === true) return {state: 'accepted', code: 'provider_accepted'};
    const reason = result?.reason;
    if (reason === 'webservice_not_configured' || reason === 'webservice_http_429') {
      return {state: 'queued', code: reason};
    }
    if (/^webservice_http_4[0-9]{2}$/.test(reason)) return {state: 'failed', code: reason};
  } catch {
    // The provider may already have accepted the send. Leave it for review.
  }
  return {state: 'unconfirmed', code: 'delivery_unconfirmed'};
}

// Table and key column names come from the workflow modules, never a request.
export function finishQueuedWorkflowSms(db, table, keyColumn, id, {state, code}) {
  return db.prepare(`UPDATE ${table}
    SET state=CASE WHEN ?='queued' AND attempts>=3 THEN 'failed' ELSE ? END,
      result_code=?,next_attempt_at=CASE WHEN ?='queued' AND attempts<3 THEN datetime('now','+5 minutes') ELSE '' END,
      finished_at=CASE WHEN ?='queued' AND attempts<3 THEN '' ELSE CURRENT_TIMESTAMP END
    WHERE ${keyColumn}=? AND state='sending'`).bind(state, state, code, state, state, id);
}

export function markInterruptedWorkflowSms(db, table) {
  return db.prepare(`UPDATE ${table} SET state='unconfirmed',result_code='interrupted',finished_at=CURRENT_TIMESTAMP
    WHERE state='sending' AND attempted_at<datetime('now','-5 minutes')`).run();
}
