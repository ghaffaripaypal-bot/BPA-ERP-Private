'use client';

import { useEffect, useState } from 'react';
import { ActionButton } from './Workspace';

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

export function clearNativePushBinding() {
  androidBridge()?.postMessage(JSON.stringify({ op: 'signed_out' }));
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

async function bindDevice(device: NativeMessage, signal: AbortSignal) {
  if (device.status !== 'ready' || !device.installationId || !device.token) throw new Error('DEVICE_UNAVAILABLE');
  const response = await fetch(endpoint, { method: 'POST', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ installationId: device.installationId, token: device.token }) });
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
    async function refresh() {
      if (inFlight || !bridge) return;
      inFlight = true;
      try {
        const device = await sendRequest(bridge, 'prepare', controller.signal);
        if (device.status === 'ready') await bindDevice(device, controller.signal);
      } catch {
        // The profile exposes explicit retry and permission feedback.
      } finally { inFlight = false; }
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
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    if (!androidBridge()) return;
    const controller = new AbortController();
    setPresent(true);
    setEnabled(localStorage.getItem(optInKey(userId)) === '1');
    void fetch(endpoint, { cache: 'no-store', signal: controller.signal })
      .then(response => response.json()).then(result => setConfigured(result.configured === true))
      .catch(() => { if (!controller.signal.aborted) setFeedback('تنظیم اعلان اندروید دریافت نشد.'); });
    return () => controller.abort();
  }, [userId]);

  async function change(turnOn: boolean) {
    const bridge = androidBridge();
    if (!bridge) return;
    setBusy(true);
    setFeedback('');
    const signal = AbortSignal.timeout(90000);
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
        await bindDevice(device, signal);
        localStorage.setItem(optInKey(userId), '1');
        setEnabled(true);
        setFeedback('اعلان اندروید روی این دستگاه فعال شد.');
      } else {
        if (!device.installationId) throw new Error('DEVICE_UNAVAILABLE');
        const response = await fetch(endpoint, { method: 'DELETE', cache: 'no-store', signal,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ installationId: device.installationId }) });
        if (!response.ok) throw new Error('REVOKE_FAILED');
        clearNativePushBinding();
        localStorage.removeItem(optInKey(userId));
        setEnabled(false);
        setFeedback('اعلان اندروید روی این دستگاه خاموش شد.');
      }
    } catch {
      setFeedback('تغییر وضعیت اعلان انجام نشد. اتصال و تنظیمات گوشی را بررسی کنید.');
    } finally { setBusy(false); }
  }

  if (!present) return null;
  return <section>
    <h3>اعلان BPA ERP در اندروید</h3>
    <ActionButton type="button" busy={busy} disabled={!configured && !enabled} onClick={() => void change(!enabled)}>
      {enabled ? 'خاموش‌کردن اعلان اندروید' : 'فعال‌کردن اعلان اندروید'}
    </ActionButton>
    {!configured && !feedback && <p>ارسال اعلان اندروید هنوز در سرور فعال نشده است.</p>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}
