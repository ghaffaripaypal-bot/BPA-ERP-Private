import assert from 'node:assert/strict';
import { readdir, access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { createServer } from 'vite';
import { createPusherFixture } from './pusher-api-fixture.mjs';

async function localPlaywright() {
  try { return await import('playwright'); } catch { /* best-effort: failure is intentionally ignored */ }
  const cache = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  for (const folder of await readdir(cache).catch(() => [])) {
    const candidate = path.join(cache, folder, 'node_modules', 'playwright', 'index.mjs');
    try { await access(candidate); return await import(pathToFileURL(candidate).href); } catch { /* best-effort: failure is intentionally ignored */ }
  }
  return null;
}

test('the real ModuleForm submits pusher count 200 above the speed range without native validity blocking', { timeout: 120_000 }, async t => {
  const playwright = await localPlaywright();
  if (!playwright) return t.skip('Local Playwright is unavailable; no package download is performed.');
  const fixture = await createPusherFixture(), requests = [];
  console.error('PUSHER_BROWSER fixture-ready');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const vite = await createServer({ root, configFile: false, appType: 'spa', logLevel: 'error', optimizeDeps: { entries: ['tests/fixtures/module-regression.html'] }, plugins: [{
    name: 'isolated-pusher-real-api', enforce: 'pre',
    transform(source, id) {
      if (!id.replaceAll('\\', '/').endsWith('/tests/fixtures/module-regression-harness.tsx')) return null;
      return source.replace('window.fetch = async (input, init) => {', "const isolatedPusherFetch=window.fetch.bind(window);\nwindow.fetch = async (input, init) => {\nif(String(input).startsWith('/api/module-records'))return isolatedPusherFetch('/__pusher-api'+String(input),init);");
    },
    configureServer(server) {
      server.middlewares.use('/__pusher-api', async (req, res, next) => {
        if (!req.url?.startsWith('/api/module-records')) return next();
        const chunks = []; for await (const chunk of req) chunks.push(chunk);
        const body = Buffer.concat(chunks).toString('utf8');
        const request = new Request('http://pusher-test.invalid' + req.url, { method: req.method, headers: req.headers, ...(body ? { body } : {}) });
        const response = req.method === 'POST' ? await fixture.api.POST(request) : await fixture.api.GET(request);
        const responseBody = await response.text();
        requests.push({ method: req.method, url: req.url, payload: body ? JSON.parse(body) : null, status: response.status, response: JSON.parse(responseBody) });
        res.statusCode = response.status; for (const [key, value] of response.headers) res.setHeader(key, value); res.end(responseBody);
      });
    },
  }], server: { host: '127.0.0.1', port: 0 } });
  let browser;
  t.after(async () => { await browser?.close(); await vite.close(); fixture.close(); });
  await vite.listen();
  console.error('PUSHER_BROWSER vite-ready');
  browser = await playwright.chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/module-regression.html`, { timeout: 75_000 });
  console.error('PUSHER_BROWSER page-ready');
  await page.locator('[data-personnel-picker="پرسنل"] button:not(:disabled)').waitFor();
  await page.locator('.module-form select:has(option[value="استپلر 60P"])').selectOption('استپلر 60P');
  await page.locator('select[name="moduleName"]').selectOption('ربات پوشر');
  await page.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();
  await page.locator('[data-personnel-id="PERSON-1"]').click();
  await page.locator('select[aria-label="ساعت شروع کار"]').selectOption('08');
  await page.locator('select[aria-label="دقیقه شروع کار"]').selectOption('00');
  await page.locator('select[aria-label="ساعت پایان کار"]').selectOption('09');
  await page.locator('select[aria-label="دقیقه پایان کار"]').selectOption('00');
  await page.locator('#module-total-count').fill('200');
  await page.locator('#module-healthy-count').fill('200');
  await page.locator('#module-healthy-count').blur();
  const validity = await page.locator('.module-form').evaluate(form => ({ valid: form.checkValidity(), invalid: [...form.elements].filter(field => field.willValidate && !field.validity.valid).map(field => ({ name: field.name, id: field.id, value: field.value, error: field.validationMessage })), count: document.querySelector('#module-total-count').value, min: document.querySelector('#module-total-count').getAttribute('min'), max: document.querySelector('#module-total-count').getAttribute('max'), performance: form.innerText.includes('بالاتر از حداکثر') }));
  assert.equal(validity.valid, true, JSON.stringify(validity));
  assert.equal(validity.max, null);
  assert.equal(validity.performance, true);
  await page.locator('.module-form button[type="submit"]').click();
  await page.waitForFunction(() => document.body.innerText.includes('ثبت شد'));
  const submission = requests.find(row => row.method === 'POST' && !row.payload.action);
  assert.ok(submission, JSON.stringify(requests));
  assert.equal(submission.payload.totalCount, 200);
  assert.equal(submission.payload.performanceMinPerHour, 64);
  assert.equal(submission.payload.performanceMaxPerHour, 68);
  assert.equal(submission.status, 201, JSON.stringify(submission.response));
  fixture.assertRecorded200();
  const directory = path.join(root, 'outputs', 'pusher-count-diagnosis');
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'evidence.json'), JSON.stringify({ validity, submission }, null, 2));
  await page.screenshot({ path: path.join(directory, 'module-form-200.png'), fullPage: true });
});
