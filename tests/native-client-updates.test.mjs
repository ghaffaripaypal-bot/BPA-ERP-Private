import assert from 'node:assert/strict';
import test from 'node:test';
import { installClientVersionRefresh } from '../app/lib/background-refresh.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));

function harness({ storage = new Map(), pendingResponse } = {}) {
  const events = new Map();
  const updates = [];
  const requests = [];
  const location = { href: 'https://erp.example/?view=warehouse', reloadCount: 0, reload() { this.reloadCount++; } };
  const document = {
    visibilityState: 'visible',
    busy: false,
    activeElement: null,
    querySelector() { return this.busy ? {} : null; },
    addEventListener(event, visit) { events.set(event, visit); },
    removeEventListener(event) { events.delete(event); },
  };
  const browser = {
    document, location,
    sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    setTimeout, clearTimeout,
    setInterval(visit) { events.set('interval', visit); return 1; },
    clearInterval() { events.delete('interval'); },
    addEventListener(event, visit) { events.set(event, visit); },
    removeEventListener(event) { events.delete(event); },
    onlineVersion: '0.65.3',
    fetch(url, options) {
      requests.push([url, options]);
      return pendingResponse ?? Promise.resolve(Response.json({ version: this.onlineVersion }));
    },
  };
  const install = () => installClientVersionRefresh({
    browser, document, localVersion: '0.65.2', onUpdate: update => updates.push(update),
  });
  return { install, browser, document, location, events, updates, requests };
}

test('refreshes a clean foreground document using the read-only uncached version check', async () => {
  const env = harness();
  env.install();
  await settle();
  assert.equal(env.location.reloadCount, 1);
  assert.equal(env.requests[0][0], '/api/client-version');
  assert.equal(env.requests[0][1].cache, 'no-store');
  assert.equal(env.requests[0][1].method, undefined);
});

test('a form edited while the version request is pending defers reload and retains the exact URL', async () => {
  let resolveResponse;
  const env = harness({ pendingResponse: new Promise(resolve => { resolveResponse = resolve; }) });
  const app = env.install();
  env.document.busy = true;
  resolveResponse(Response.json({ version: '0.65.3' }));
  await settle();
  assert.equal(env.location.reloadCount, 0);
  assert.equal(env.updates.at(-1), 'deferred');
  assert.equal(app.apply(), false);
  env.document.busy = false;
  assert.equal(app.apply(), true);
  assert.equal(env.location.href, 'https://erp.example/?view=warehouse');
  assert.equal(env.location.reloadCount, 1);
});

test('a deployment reporting the same newer version after reload cannot cause an automatic loop', async () => {
  const storage = new Map();
  const first = harness({ storage });
  first.install();
  await settle();
  assert.equal(first.location.reloadCount, 1);
  const second = harness({ storage });
  second.install();
  await settle();
  assert.equal(second.location.reloadCount, 0);
  assert.equal(second.updates.at(-1), 'manual');
});

test('hidden view and active native-notice navigation preserve the document until a safe foreground check', async () => {
  const env = harness();
  env.document.visibilityState = 'hidden';
  const app = env.install();
  await settle();
  assert.equal(env.requests.length, 0);
  env.document.visibilityState = 'visible';
  env.location.href = 'https://erp.example/?nativeNotice=example';
  await env.events.get('visibilitychange')();
  assert.equal(env.location.reloadCount, 0);
  assert.equal(env.updates.at(-1), 'deferred');
  env.location.href = 'https://erp.example/?view=tasks';
  await env.events.get('focus')();
  assert.equal(env.location.reloadCount, 1);
  app.dispose();
  assert.equal(env.events.size, 0);
});
