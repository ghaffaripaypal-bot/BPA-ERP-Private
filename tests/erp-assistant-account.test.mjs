import assert from 'node:assert/strict';
import test from 'node:test';
import { erpAssistantFixture, assistantDemoActors } from './fixtures/erp-assistant-data.mjs';

const origin = 'http://synthetic.invalid';
const url = origin + '/api/erp-assistant';

function setup(t) {
  const fixture = erpAssistantFixture({});
  t.after(() => fixture.close());
  const routes = fixture.load(new URL('../app/server/erp-assistant-response.ts', import.meta.url));
  const history = fixture.load(new URL('../app/api/erp-assistant/history/route.ts', import.meta.url));
  const aliases = fixture.load(new URL('../app/api/erp-assistant/aliases/route.ts', import.meta.url));
  const image = fixture.load(new URL('../app/api/erp-assistant/image/route.ts', import.meta.url));
  const file = fixture.load(new URL('../app/api/erp-assistant/export/route.ts', import.meta.url));
  return { fixture, routes, history, aliases, image, file };
}

function request(actor, method = 'GET', body) {
  const headers = new Headers({ Origin: origin });
  if (actor) headers.set('Cookie', 'bpa_session=' + assistantDemoActors[actor]);
  if (body) headers.set('Content-Type', 'application/json');
  return new Request(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
}

test('the assistant button data and direct routes stay closed except for Milad', async t => {
  const { routes, history, aliases, image, file } = setup(t);
  const handlers = routes.createErpAssistantRoutes({
    async *respond() {
      const weekly = yield { type: 'tool', name: 'injection_weekly_holds', args: { weekDate: '۱۴۰۵/۰۹/۱۴' } };
      yield { type: 'delta', text: 'تعداد ردیف‌های معطل‌مانده ' + weekly.data.totalHeld };
    },
  }, { reserve: async () => {} });

  assert.deepEqual(await (await handlers.GET(request('blocked'))).json(), { available: false });
  const denied = await handlers.POST(request('blocked', 'POST', { question: 'موجودی چیست؟' }));
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, 'ACCESS_DENIED');

  assert.equal((await history.GET(request('blocked'))).status, 403);
  assert.equal((await aliases.GET(request('blocked'))).status, 403);
  assert.equal((await image.GET(new Request(url + '/image?imageId=00000000-0000-4000-8000-000000000001', {
    headers: { Origin: origin, Cookie: 'bpa_session=' + assistantDemoActors.blocked },
  }))).status, 403);
  assert.equal((await file.GET(new Request(url + '/export?turn=00000000-0000-4000-8000-000000000001&report=0&format=xlsx', {
    headers: { Origin: origin, Cookie: 'bpa_session=' + assistantDemoActors.blocked },
  }))).status, 403);

  assert.equal((await (await handlers.GET(request('owner'))).json()).available, true);
  const opened = await handlers.POST(request('owner', 'POST', { mode: 'auto', question: 'علت توقف تزریق در تاریخ ۱۴۰۵/۰۹/۱۴ چیست؟' }));
  assert.equal(opened.status, 200);
  assert.match(opened.headers.get('content-type'), /^application\/x-ndjson/);
  const frames = (await opened.text()).split('\n').filter(Boolean).map(line => JSON.parse(line));
  const text = frames.filter(frame => frame.type === 'delta').map(frame => frame.text).join('');
  assert.match(text, /پیشنهاد ثبت‌شده/);
  assert.match(text, /در انتظار تکمیل/);
  assert.equal(frames.at(-1).type, 'done');
});
