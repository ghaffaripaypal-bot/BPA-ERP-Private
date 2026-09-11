export class OperationError extends Error {
  constructor(message, status, headers = {}) { super(message); this.status = status; this.headers = headers; }
}
export function operationErrorResponse(error) {
  return error instanceof OperationError ? Response.json({error:error.message}, {status:error.status,headers:error.headers}) : null;
}

/** Read only the authenticated owner's receipt. No business payload is stored. */
export async function readOperation(d1, userId, scope, key, hash) {
  const row = await d1.prepare(`SELECT 'committed' AS status, payload_hash, entity_id AS document_id
    FROM operation_requests WHERE user_id=? AND scope=? AND request_key=?
    UNION ALL SELECT 'cancelled' AS status, payload_hash, '' AS document_id
    FROM operation_cancellations WHERE user_id=? AND scope=? AND request_key=?`).bind(userId,scope,key,userId,scope,key).first();
  if (row && row.payload_hash !== hash) throw new OperationError('شناسه ثبت با اطلاعات این درخواست مطابقت ندارد؛ نتیجه ثبت قبلی را بررسی کنید.',409);
  return {scope,requestKey:key,payloadHash:hash,status:row?.status || 'unknown',documentId:row?.document_id || ''};
}

/** A cancellation and a document claim cannot both win, including late POSTs. */
export async function cancelOperation(d1, userId, scope, key, hash) {
  const before = await readOperation(d1,userId,scope,key,hash);
  if (before.status !== 'unknown') return before;
  await d1.batch([d1.prepare(`INSERT OR IGNORE INTO operation_cancellations(user_id,scope,request_key,payload_hash)
    SELECT ?,?,?,? WHERE NOT EXISTS (
      SELECT 1 FROM operation_requests WHERE user_id=? AND scope=? AND request_key=?
    )`).bind(userId,scope,key,hash,userId,scope,key)]);
  return readOperation(d1,userId,scope,key,hash);
}
