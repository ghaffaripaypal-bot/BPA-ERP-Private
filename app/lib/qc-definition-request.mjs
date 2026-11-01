// Keep the same key after an uncertain response, including a page refresh.
// Only successful responses clear it; keys contain no form data or credentials.
export async function definitionRequest(payload, scope, fetcher = fetch, storage) {
  if (!scope) throw new Error("اطلاعات کاربر آماده نیست؛ صفحه را تازه‌سازی کنید.");
  if (!storage) { try { storage = globalThis.sessionStorage; } catch { /* Storage unavailable. */ } }
  const serialized = JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${scope}:${serialized}`))), b => b.toString(16).padStart(2, "0")).join("");
  const key = `qc-definition:${hash}`;
  let requestId = pending.get(key);
  try { requestId ||= storage?.getItem(key); } catch { /* Private browsing may disable storage. */ }
  requestId ||= crypto.randomUUID();
  pending.set(key, requestId);
  try { storage?.setItem(key, requestId); } catch { /* In-memory retry still works. */ }
  const response = await fetcher("/api/qc-inspections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, requestId }) });
  // Parse before clearing: a truncated success response is still uncertain.
  const data = await response.json();
  if (response.ok) {
    pending.delete(key);
    try { storage?.removeItem(key); } catch { /* No persistent entry. */ }
  }
  return { response, data };
}
const pending = new Map();
