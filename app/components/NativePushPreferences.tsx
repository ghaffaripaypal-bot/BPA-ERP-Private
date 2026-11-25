'use client';

import { useEffect, useRef, useState } from 'react';
import { installClientVersionRefresh } from '../lib/background-refresh.mjs';
import { ActionButton } from './Workspace';
import { nativeNoticeKindIds, nativeNoticeKinds, type NativeNoticeKind } from '../lib/native-notice-kinds';

type NativeStatus = 'ready' | 'unavailable' | 'permission_required' | 'permission_granted' | 'permission_denied';
type NativeMessage = { requestId?: string; type?: string; status?: NativeStatus; installationId?: string; token?: string };
type Bridge = { postMessage(message: string): void; addEventListener(event: 'message', listener: (event: MessageEvent<string>) => void): void; removeEventListener(event: 'message', listener: (event: MessageEvent<string>) => void): void };

function androidBridge() {
  return typeof window === 'undefined' ? undefined
    : (window as Window & { BpaNativePush?: Bridge }).BpaNativePush;
}

export function acknowledgeNativeNotice(eventId: string) {
  androidBridge()?.postMessage(JSON.stringify({ op: 'notice_consumed', eventId }));
}

export function clearNativePushBinding(userId?: string) {
  const bridge = androidBridge();
  if (!bridge) return;
  if (userId) localStorage.removeItem(optInKey(userId));
  bridge.postMessage(JSON.stringify({ op: 'signed_out' }));
}

function sendRequest(bridge: Bridge, op: string, signal: AbortSignal): Promise<NativeMessage> {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    function cleanup() {
      clearTimeout(timeout);
      bridge.removeEventListener('message', receive);
      signal.removeEventListener('abort', abort);
    }
    function abort() { cleanup(); reject(new Error('NATIVE_BRIDGE_TIMEOUT')); }
    function receive(event: MessageEvent<string>) {
      let value: NativeMessage;
      try { value = JSON.parse(event.data); } catch { return; }
      if (value.requestId !== requestId) return;
      cleanup();
      resolve(value);
    }
    const timeout = setTimeout(abort, op === 'request_permission' ? 60000 : 10000);
    bridge.addEventListener('message', receive);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) { abort(); return; }
    try { bridge.postMessage(JSON.stringify({ op, requestId })); } catch { abort(); }
  });
}

const endpoint = '/api/native-push/registration';
const optInKey = (userId: string) => 'bpa:native-push:enabled:' + userId;

async function bindDevice(device: NativeMessage, signal: AbortSignal, enable = false) {
  if (device.status !== 'ready' || !device.installationId || !device.token) throw new Error('DEVICE_UNAVAILABLE');
  const response = await fetch(endpoint, { method: 'POST', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ installationId: device.installationId, token: device.token, enable }) });
  const result = await response.json();
  if (!response.ok || !result.registered || typeof result.bindingId !== 'string') throw new Error('DEVICE_BIND_FAILED');
  signal.throwIfAborted();
  androidBridge()?.postMessage(JSON.stringify({ op: 'bound', bindingId: result.bindingId }));
}

// Mount at the signed-in app root so an enrolled app can rotate its device token
// regardless of the current workspace. Browser sessions have no native bridge.
export function NativePushRegistration({ userId }: { userId: string }) {
  useEffect(() => {
    const bridge = androidBridge();
    if (!bridge || localStorage.getItem(optInKey(userId)) !== '1') return;
    const controller = new AbortController();
    let inFlight = false;
    let repeat = false;
    async function refresh() {
      if (!bridge || controller.signal.aborted || localStorage.getItem(optInKey(userId)) !== '1') return;
      if (inFlight) { repeat = true; return; }
      inFlight = true;
      try {
        const device = await sendRequest(bridge, 'prepare', controller.signal);
        if (device.status === 'ready') await bindDevice(device, controller.signal);
      } catch {
        // The profile exposes explicit retry and permission feedback.
      } finally {
        inFlight = false;
        if (repeat) { repeat = false; void refresh(); }
      }
    }
    const receive = (event: MessageEvent<string>) => {
      try { if (JSON.parse(event.data)?.type === 'token_changed') void refresh(); } catch { /* Ignore unrelated messages. */ }
    };
    bridge.addEventListener('message', receive);
    void refresh();
    return () => { controller.abort(); bridge.removeEventListener('message', receive); };
  }, [userId]);
  return null;
}

export function NativePushPreferences({ userId }: { userId: string }) {
  const [present, setPresent] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [canSelfTest, setCanSelfTest] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [categories, setCategories] = useState<Record<NativeNoticeKind, boolean> | null>(null);
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), [userId]);
  useEffect(() => {
    if (!androidBridge()) return;
    const controller = new AbortController();
    setPresent(true);
    setEnabled(localStorage.getItem(optInKey(userId)) === '1');
    void fetch(endpoint, { cache: 'no-store', signal: controller.signal })
      .then(response => response.json()).then(result => {
        setConfigured(result.configured === true);
        setCanSelfTest(result.canSelfTest === true);
        if (result.categoryPreferences) setCategories(result.categoryPreferences);
      })
      .catch(() => { if (!controller.signal.aborted) setFeedback('تنظیم اعلان اندروید دریافت نشد.'); });
    return () => controller.abort();
  }, [userId]);

  async function change(turnOn: boolean) {
    const bridge = androidBridge();
    if (!bridge) return;
    setBusy(true);
    setFeedback('');
    const attempt = new AbortController();
    action.current?.abort();
    action.current = attempt;
    const timeout = setTimeout(() => attempt.abort(), 90000);
    const signal = attempt.signal;
    try {
      let device = await sendRequest(bridge, 'prepare', signal);
      if (turnOn) {
        if (device.status === 'permission_required') {
          await sendRequest(bridge, 'request_permission', signal);
          device = await sendRequest(bridge, 'prepare', signal);
        }
        if (device.status === 'permission_required' || device.status === 'permission_denied') {
          setFeedback('در تنظیمات گوشی، اجازهٔ اعلان برای BPA ERP را روشن کنید.');
          return;
        }
        await bindDevice(device, signal, true);
        localStorage.setItem(optInKey(userId), '1');
        setEnabled(true);
        setFeedback('اعلان اندروید روی این دستگاه فعال شد.');
      } else {
        if (!device.installationId) throw new Error('DEVICE_UNAVAILABLE');
        const response = await fetch(endpoint, { method: 'DELETE', cache: 'no-store', signal,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ installationId: device.installationId }) });
        if (!response.ok) throw new Error('REVOKE_FAILED');
        signal.throwIfAborted();
        clearNativePushBinding();
        localStorage.removeItem(optInKey(userId));
        setEnabled(false);
        setFeedback('اعلان اندروید روی این دستگاه خاموش شد.');
      }
    } catch {
      if (!attempt.signal.aborted) setFeedback('تغییر وضعیت اعلان انجام نشد. اتصال و تنظیمات گوشی را بررسی کنید.');
    } finally {
      clearTimeout(timeout);
      if (action.current === attempt) {
        action.current = null;
        setBusy(false);
      }
    }
  }

  async function saveCategories() {
    if (!categories) return;
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch(endpoint, { method:'POST', cache:'no-store',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({categoryPreferences:categories}) });
      if (!response.ok) throw new Error('PREFERENCE_FAILED');
      const result = await response.json();
      setCategories(result.categoryPreferences);
      setFeedback('گزینه‌های اعلان اندروید ذخیره شد.');
    } catch {
      setFeedback('ذخیرهٔ گزینه‌های اعلان اندروید انجام نشد.');
    } finally { setBusy(false); }
  }

  async function testNotification() {
    const bridge = androidBridge();
    if (!bridge || action.current) return;
    const attempt = new AbortController();
    action.current = attempt;
    const timeout = setTimeout(() => attempt.abort(new Error('NATIVE_TEST_TIMEOUT')), 20000);
    setBusy(true);
    setFeedback('');
    try {
      const device = await sendRequest(bridge, 'prepare', attempt.signal);
      if (device.status !== 'ready' || !device.installationId) {
        setFeedback('ابتدا اجازهٔ اعلان اندروید را برای همین دستگاه بررسی کنید.');
        return;
      }
      const response = await fetch('/api/native-push/self-test', { method: 'POST', cache: 'no-store', signal: attempt.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ installationId: device.installationId }) });
      const result = await response.json();
      attempt.signal.throwIfAborted();
      if (response.status === 202) {
        setFeedback('آزمایش در صف همین دستگاه قرار گرفت. بعد از دریافت اعلان، روی آن بزنید تا درخواست یا وظیفهٔ مربوط باز شود.');
      } else if (result.code === 'UNREGISTERED_DEVICE') {
        setFeedback('اعلان اندروید را در همین نشست دوباره فعال کنید.');
      } else if (result.code === 'NO_ELIGIBLE_NOTICE') {
        setFeedback('وظیفه یا درخواست تأیید قابل‌دسترسی برای آزمایش پیدا نشد.');
      } else if (result.code === 'SELF_TEST_UNAVAILABLE') {
        setFeedback('آزمایش در دسترس نیست. وضعیت دستگاه یا انتظار ده‌دقیقه‌ای بین آزمایش‌ها را بررسی کنید.');
      } else {
        setFeedback('امکان ثبت آزمایش اعلان وجود ندارد.');
      }
    } catch {
      if (!attempt.signal.aborted || attempt.signal.reason?.message === 'NATIVE_TEST_TIMEOUT') {
        setFeedback('ثبت آزمایش اعلان تأیید نشد. وضعیت اتصال را بررسی کنید.');
      }
    } finally {
      clearTimeout(timeout);
      if (action.current === attempt) {
        action.current = null;
        setBusy(false);
      }
    }
  }
  if (!present) return null;
  return <section>
    <h3>اعلان BPA ERP در اندروید</h3>
    <ActionButton type="button" busy={busy} disabled={!configured && !enabled} onClick={() => void change(!enabled)}>
      {enabled ? 'خاموش‌کردن اعلان اندروید' : 'فعال‌کردن اعلان اندروید'}
    </ActionButton>
    {enabled && configured && canSelfTest && <ActionButton type="button" tone="secondary" busy={busy}
      onClick={() => void testNotification()}>آزمایش اعلان همین دستگاه</ActionButton>}
    {enabled && configured && categories && <fieldset className="push-types" disabled={busy}>
      <legend>نوع اعلان اندروید</legend>
      {nativeNoticeKindIds.map(kind => <label key={kind}>
        <input type="checkbox" checked={categories[kind]} onChange={event => {
          const checked = event.currentTarget.checked;
          setCategories(current => current && {...current, [kind]:checked});
        }}/> {nativeNoticeKinds[kind]}
      </label>)}
      <ActionButton type="button" tone="secondary" busy={busy} onClick={() => void saveCategories()}>ذخیرهٔ گزینه‌ها</ActionButton>
    </fieldset>}
    {!configured && !feedback && <p>ارسال اعلان اندروید هنوز در سرور فعال نشده است.</p>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}

export function NativeClientUpdate({ version }: { version: string }) {
  const [update, setUpdate] = useState<'deferred' | 'manual' | null>(null);
  const apply = useRef<(() => boolean) | null>(null);
  useEffect(() => {
    const host = window as Window & { BpaSaveFile?: unknown };
    if (!androidBridge() && !host.BpaSaveFile) return;
    const watch = installClientVersionRefresh({ browser: window, document, localVersion: version, onUpdate: setUpdate });
    apply.current = watch.apply;
    return () => { watch.dispose(); apply.current = null; };
  }, [version]);
  if (!update) return null;
  return <div className="navigation-notice no-print" role="status">
    {update === 'deferred' ? 'نسخهٔ تازه آماده است. ابتدا کار جاری را کامل کنید.' : 'نسخهٔ تازهٔ سامانه آماده است.'}
    <button className="secondary" type="button" onClick={() => apply.current?.()}>دریافت نسخهٔ تازه</button>
  </div>;
}
