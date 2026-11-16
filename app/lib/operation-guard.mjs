import { warehouseGuardReason } from './warehouse-diagnostics.mjs';
import { payloadHash } from './operation-payload.mjs';
import { isStockTransactionConflict } from './stock-transaction-guard.mjs';
import { OperationError, readOperation } from './operation-state.mjs';
export { operationErrorResponse } from './operation-state.mjs';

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
    const row = await readOperation(d1,userId,scope,key,hash);
    if (row.status === 'cancelled') throw new OperationError('این درخواست ناتمام بسته شده است؛ اطلاعات را بررسی و ثبت تازه را انجام دهید.',409,{'Idempotency-Key':key,'Idempotency-Status':'cancelled'});
    return row.status === 'committed' ? {id:row.documentId} : null;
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
     * @param {string} [conflictMessage]
     * @param {(response:Response,reason:string)=>Response} [reportGuard]
     */
    async run(perform, replay, conflictMessage='مانده موجودی یا خروجی هم‌زمان تغییر کرده است؛ فهرست را تازه و مقدار را بررسی کنید. ثبت انجام نشد.', reportGuard) {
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
        const guardReason = reportGuard ? warehouseGuardReason(error) : null;
        if (guardReason && reportGuard) return reportGuard(rejected(Response.json({error:conflictMessage},{status:409})), guardReason);
        if (isStockTransactionConflict(error) || error instanceof Error && /STAPLER_OUTPUT_CONFLICT|STAPLER_OUTPUT_IMMUTABLE/.test(error.message)) return rejected(Response.json({error:error instanceof Error&&error.message.includes('purchase cleanroom custody')?'این مقدار برای تحویل و شمارش خرید کلین‌روم رزرو است؛ فقط موجودی آزاد را خارج کنید یا تحویل اختصاصی خرید را ثبت کنید.':conflictMessage},{status:409}));
        throw error;
      }
    },
  };
}
