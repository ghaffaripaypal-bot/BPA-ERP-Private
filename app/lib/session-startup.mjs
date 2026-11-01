import {deadlineFetch} from './injection-plan-client.mjs';

export const SESSION_STARTUP_TIMEOUT_MS = 20000;
export async function loadInitialSession(fetcher = fetch, timeoutMs = SESSION_STARTUP_TIMEOUT_MS) {
  const response = await deadlineFetch(fetcher, timeoutMs,
    'پاسخ بررسی ورود در ۲۰ ثانیه دریافت نشد. اتصال را بررسی کنید و دوباره تلاش کنید.')('/api/auth/me', {cache: 'no-store'});
  if (response.status === 401) return null;
  if (!response.ok) throw Error('سرور بررسی ورود پاسخ معتبر نداد. دوباره تلاش کنید.');
  let data;
  try { data = await response.json(); }
  catch { throw Error('پاسخ بررسی ورود قابل خواندن نیست. دوباره تلاش کنید.'); }
  if (!data?.user || typeof data.user.id !== 'string' || !data.user.id) {
    throw Error('اطلاعات نشست معتبر نیست. دوباره تلاش کنید.');
  }
  return data.user;
}
