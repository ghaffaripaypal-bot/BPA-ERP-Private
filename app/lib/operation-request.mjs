import { canonicalPayload, payloadHash } from './operation-payload.mjs';

// A form's uncertain submission survives navigation/reload without persisting
// its contents. Each signed-in user and endpoint has an independent slot.
export function createOperationClient() {
  const pending = new Map(), running = new Map();
  return async function operationFetch(url, init, userId, fetcher = fetch, storage) {
    if (!userId) throw Error('اطلاعات کاربر آماده نیست؛ صفحه را تازه‌سازی کنید.');
    if (!storage) { try { storage = globalThis.sessionStorage; } catch { /* Memory fallback. */ } }
    const payload = JSON.parse(init.body);
    const scope = canonicalPayload([userId, url, payload.action || 'create']);
    const serialized = canonicalPayload(payload);
    const active = running.get(scope);
    if (active) {
      if (active.serialized !== serialized) throw Error('ثبت قبلی هنوز در حال بررسی است؛ تا دریافت نتیجه صبر کنید.');
      return (await active.promise).clone();
    }
    // Claim the in-flight slot synchronously, before Web Crypto yields.
    const promise = (async () => {
    const slot = 'bpa-operation:' + await payloadHash(scope);
    const hash = await payloadHash(payload);
    let entry = pending.get(slot);
    try { entry ||= JSON.parse(storage?.getItem(slot) || 'null'); } catch { /* Ignore invalid local entry. */ }
    const resumed = Boolean(entry);
    if (entry && entry.hash !== hash) throw Error('نتیجه ثبت قبلی هنوز مشخص نیست. ابتدا همان اطلاعات را دوباره ارسال کنید و پس از دریافت نتیجه، ثبت تازه را انجام دهید.');
    entry ||= { key: crypto.randomUUID(), hash };
    pending.set(slot, entry);
    try { storage?.setItem(slot, JSON.stringify(entry)); } catch { /* Memory fallback. */ }
    const clear = () => { pending.delete(slot); try { storage?.removeItem(slot); } catch { /* Memory fallback. */ } };
      const headers = new Headers(init.headers); headers.set('Idempotency-Key', entry.key);
      const response = await fetcher(url, { ...init, headers });
      // A truncated success is uncertain. The caller still receives its own body.
      const data = await response.clone().json();
      const acknowledged = response.headers.get('Idempotency-Key') === entry.key && ['committed','replayed'].includes(response.headers.get('Idempotency-Status'));
      const rejected = response.headers.get('Idempotency-Key') === entry.key && response.headers.get('Idempotency-Status') === 'rejected';
      if (response.ok && acknowledged && data && typeof data === 'object') clear();
      else if (!response.ok && (rejected || !resumed && response.status >= 400 && response.status < 500 && ![408,409,429].includes(response.status))) clear();
      else if (response.ok) throw Error('پاسخ ثبت کامل دریافت نشد؛ همان فرم را دوباره ارسال کنید تا نتیجه قبلی بررسی شود.');
      return response;
    })();
    running.set(scope, {serialized,promise});
    try { return (await promise).clone(); } finally { running.delete(scope); }
  };
}
export const operationFetch = createOperationClient();
