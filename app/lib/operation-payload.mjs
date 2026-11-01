// Object key order is irrelevant; array order and user-entered values are not.
export function canonicalPayload(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalPayload).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canonicalPayload(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
export async function payloadHash(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalPayload(value)))), b => b.toString(16).padStart(2, '0')).join('');
}
