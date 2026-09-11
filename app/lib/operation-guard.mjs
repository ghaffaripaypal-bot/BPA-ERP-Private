import { payloadHash } from './operation-payload.mjs';
import { isStockTransactionConflict } from './stock-transaction-guard.mjs';

class OperationError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
export function operationErrorResponse(error) {
  return error instanceof OperationError ? Response.json({error:error.message}, {status:error.status}) : null;
}

/** Call only AFTER authenticating and checking the current role/resource scope.
 * @param {D1Database} d1
 * @param {Request} request
 * @param {string} userId
 * @param {string} scope
 * @param {Record<string, unknown>} payload
 */
export async function beginOperation(d1, request, userId, scope, payload) {
  const key = request.headers.get('Idempotency-Key') || (scope === 'module:create' ? String(payload.requestKey || '') : '');
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(key)) throw new OperationError('شناسه امن ثبت موجود یا معتبر نیست؛ صفحه را تازه‌سازی و دوباره تلاش کنید.',400);
  const hash = await payloadHash(payload);
  /** @type {{id:string}|null} */
  let committed = null;
  let replayed = false;
  const lookup = async () => {
    const row = await d1.prepare('SELECT payload_hash, entity_id FROM operation_requests WHERE user_id=? AND scope=? AND request_key=?').bind(userId,scope,key).first();
    if (!row) return null;
    if (row.payload_hash !== hash) throw new OperationError('این شناسه قبلاً با اطلاعات دیگری استفاده شده است؛ نتیجه ثبت قبلی را بررسی کنید.',409);
    return {id:String(row.entity_id)};
  };
  return {
    /** The claim and ALL document/inventory mutations commit or roll back together.
     * @param {D1PreparedStatement[]} statements
     * @param {{id:string}} result
     */
    async commit(statements, result) {
      await d1.batch([d1.prepare('INSERT INTO operation_requests(user_id,scope,request_key,payload_hash,entity_id) VALUES(?,?,?,?,?)').bind(userId,scope,key,hash,result.id), ...statements]);
      committed = result;
    },
    /** @param {()=>Promise<Response>} perform
     * @param {(result:{id:string})=>Promise<Response>} replay
     */
    async run(perform, replay) {
      const respond = response => {
        if (committed) { response.headers.set('Idempotency-Key',key); response.headers.set('Idempotency-Status',replayed?'replayed':'committed'); }
        return response;
      };
      const rejected = response => {
        response.headers.set('Idempotency-Key',key);
        response.headers.set('Idempotency-Status','rejected');
        return response;
      };
      committed = await lookup();
      if (committed) { replayed=true; return respond(await replay(committed)); }
      try {
        const response = await perform();
        // A concurrent request may have committed before our stock/state read.
        if (!response.ok) {
          committed = await lookup();
          if (committed) { replayed=true; return respond(await replay(committed)); }
          if (response.status >= 400 && response.status < 500 && ![408,429].includes(response.status)) return rejected(response);
        }
        return respond(response);
      } catch (error) {
        // A UNIQUE collision or lost commit response must return the winner,
        // never run the inventory statements again. No pending claim survives.
        committed = await lookup();
        if (committed) { replayed=true; return respond(await replay(committed)); }
        // These errors abort the database batch. A corrected form is a new
        // operation; authentication failures outside this boundary are not.
        if (error instanceof Error && error.message.includes('PERIOD_CLOSED')) return rejected(Response.json({error:'این سند به ماه بسته‌شده مربوط است. ابتدا ماه را با مجوز و ثبت علت بازگشایی کنید.'},{status:409}));
        if (isStockTransactionConflict(error) || error instanceof Error && /STAPLER_OUTPUT_CONFLICT|STAPLER_OUTPUT_IMMUTABLE/.test(error.message)) return rejected(Response.json({error:'مانده موجودی یا خروجی هم‌زمان تغییر کرده است؛ فهرست را تازه و مقدار را بررسی کنید. ثبت انجام نشد.'},{status:409}));
        throw error;
      }
    },
  };
}
