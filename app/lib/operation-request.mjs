import { canonicalPayload, payloadHash } from './operation-payload.mjs';
import { operationDefinition } from './operation-scopes.mjs';

// Only the key and hash survive reload. Neither form contents nor credentials
// are persisted. Recovery checks a receipt or fences a late request on the server.
export function createOperationClient() {
  const pending = new Map(), running = new Map(), listeners = new Set();
  const notify = () => { for (const listener of listeners) listener(); };
  const storageFor = storage => { if (storage) return storage; try { return globalThis.sessionStorage; } catch { return undefined; } };
  const scopeFor = (url,userId,action='create') => canonicalPayload([userId,url,action]);
  const slotFor = async scope => 'bpa-operation:' + await payloadHash(scope);
  const documentIdFrom = payload => String(payload?.requestId ?? payload?.id ?? payload?.documentId ?? '').trim();
  const read = (slot,storage) => {
    let entry = pending.get(slot);
    try { entry ||= JSON.parse(storage?.getItem(slot) || 'null'); } catch { /* Invalid local entry. */ }
    return entry && typeof entry.key==='string' && typeof entry.hash==='string' ? entry : null;
  };
  const clear = (slot,storage) => { pending.delete(slot); try { storage?.removeItem(slot); } catch { /* Memory fallback. */ } notify(); };

  async function operationFetch(url, init, userId, fetcher = fetch, storage) {
    if (!userId) throw Error('اطلاعات کاربر آماده نیست؛ صفحه را تازه‌سازی کنید.');
    storage = storageFor(storage);
    const payload = JSON.parse(init.body);
    const scope = scopeFor(url,userId,payload.action || 'create');
    const serialized = canonicalPayload(payload);
    const active = running.get(scope);
    if (active) {
      if (active.kind !== 'submit' || active.serialized !== serialized) throw Error('ثبت قبلی هنوز در حال بررسی است؛ تا دریافت نتیجه صبر کنید.');
      return (await active.promise).clone();
    }
    const promise = (async () => {
      const slot = await slotFor(scope), hash = await payloadHash(payload);
      let entry = read(slot,storage);
      const resumed = Boolean(entry);
      if (entry && entry.hash !== hash) throw Error('نتیجه ثبت قبلی هنوز مشخص نیست. از بخش «نتیجه ثبت قبلی» نتیجه را بررسی کنید یا درخواست ناتمام را ببندید.');
      entry ||= {key:crypto.randomUUID(),hash,documentId:documentIdFrom(payload)};
      if (entry.documentId === undefined) entry.documentId = documentIdFrom(payload);
      pending.set(slot,entry);
      try { storage?.setItem(slot,JSON.stringify(entry)); } catch { /* Memory fallback. */ }
      notify();
      const headers = new Headers(init.headers); headers.set('Idempotency-Key',entry.key);
      const response = await fetcher(url,{...init,headers});
      const data = await response.clone().json();
      const matching = response.headers.get('Idempotency-Key') === entry.key;
      const state = response.headers.get('Idempotency-Status');
      if (response.ok && matching && ['committed','replayed'].includes(state) && data && typeof data==='object') clear(slot,storage);
      else if (!response.ok && (matching && ['rejected','cancelled'].includes(state) || !resumed && response.status>=400 && response.status<500 && ![408,409,429].includes(response.status))) clear(slot,storage);
      else if (response.ok) throw Error('پاسخ ثبت کامل دریافت نشد؛ از بخش «نتیجه ثبت قبلی» وضعیت را بررسی کنید.');
      return response;
    })();
    running.set(scope,{kind:'submit',serialized,promise});
    try { return (await promise).clone(); } finally { running.delete(scope); notify(); }
  }

  async function getPending(url,userId,storage,action='create') {
    if (!userId) return null;
    const scope = scopeFor(url,userId,action), entry = read(await slotFor(scope),storageFor(storage));
    return entry ? {...entry,inFlight:running.get(scope)?.kind==='submit'} : null;
  }

  async function resolvePending(url,userId,cancel=false,fetcher=fetch,storage,action='create',expectedDocumentId='') {
    const definition=operationDefinition(url,action);
    if (!userId || !definition) throw Error('مسیر بررسی درخواست معتبر نیست.');
    const scope = scopeFor(url,userId,action);
    if (running.has(scope)) throw Error('ثبت قبلی هنوز در حال بررسی است؛ تا دریافت نتیجه صبر کنید.');
    storage = storageFor(storage);
    const promise = (async () => {
      const slot = await slotFor(scope), entry = read(slot,storage);
      if (!entry || expectedDocumentId && entry.documentId && entry.documentId!==expectedDocumentId) return null;
      // Older entries have no document id. Only the receipt can identify them, before cancellation.
      if(cancel && expectedDocumentId && !entry.documentId) return null;
      const identity = {scope:definition.scope,requestKey:entry.key,payloadHash:entry.hash};
      const response = await fetcher('/api/operation-requests' + (cancel ? '' : '?' + new URLSearchParams(identity)),{
        method:cancel?'POST':'GET',cache:'no-store',headers:{'Content-Type':'application/json'},
        ...(cancel ? {body:JSON.stringify(identity)} : {}),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'بررسی نتیجه انجام نشد؛ دوباره تلاش کنید.');
      const result = data.operation;
      if (!result || result.scope!==identity.scope || result.requestKey!==entry.key || result.payloadHash!==entry.hash
        || !['committed','cancelled','unknown'].includes(result.status) || result.status==='committed' && !result.documentId) throw Error('پاسخ بررسی کامل نیست؛ دوباره تلاش کنید.');
      if(expectedDocumentId && result.status==='committed' && result.documentId!==expectedDocumentId) return null;
      if (result.status !== 'unknown') clear(slot,storage);
      return result;
    })();
    running.set(scope,{kind:'recovery',promise});
    try { return await promise; } finally { running.delete(scope); notify(); }
  }
  const subscribe = listener => { listeners.add(listener); return () => {listeners.delete(listener);}; };
  return Object.assign(operationFetch,{getPending,resolvePending,subscribe});
}
export const operationFetch = createOperationClient();
