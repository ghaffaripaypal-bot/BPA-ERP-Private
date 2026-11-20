import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { DANESH_LABEL_HANDOFF_RULE } from '../app/lib/assembly-label-handoff.mjs';

const { chromium } = await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const evidenceDirectory = 'output/stage1-assembly';

test('daily form shows actual new versus historical Stapler custody and available products at both widths', { timeout: 150_000 }, async t => {
  const server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    cacheDir: 'output/.vite-production-delivery', appType: 'spa', logLevel: 'error',
    optimizeDeps: { entries: ['tests/fixtures/production-interaction.html'] },
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  t.after(() => browser.close());
  await mkdir(evidenceDirectory, { recursive: true });
  const proof = [];

  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [], writes = [], network = [], pending = new Set(), consoleMessages = [], reads = [];
    const started = Date.now();
    let trocarLookupFailed=false;
    const log = (event, request, extra = {}) => network.push({ event, url: request.url(), elapsedMs: Date.now() - started, ...extra });
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { pending.add(request.url()); log('request', request); });
    page.on('requestfinished', request => { pending.delete(request.url()); log('finished', request); });
    page.on('requestfailed', request => { pending.delete(request.url()); log('failed', request, { error: request.failure()?.errorText }); });
    page.on('response', response => log('response', response, { status: response.status() }));
    page.on('console', message => consoleMessages.push({ type: message.type(), text: message.text() }));
    await page.addInitScript(() => sessionStorage.setItem('bpa-harness-auth', '1'));
    await page.route('**/api/**', route => {
      if (route.request().method() !== 'GET') {
        writes.push(route.request().method());
        return route.abort();
      }
      const url = new URL(route.request().url());
      reads.push(url.pathname + url.search);
      if (url.searchParams.get('action') === 'output-warehouses') return route.fulfill({ json: {
        warehouses: [{ id: 'P', code: 'WH-PACK', name: 'بسته‌بندی دانش' }, { id: 'F', code: 'WH-FP', name: 'محصول نهایی' }],
      } });
      if (url.searchParams.get('action') === 'module-output-sources') {
        if(url.searchParams.get('productName')==='Trocar 10D'&&!trocarLookupFailed){
          trocarLookupFailed=true;
          return route.fulfill({status:500,json:{error:'خطای آزمایشی دریافت منبع'}});
        }
        return route.fulfill({ json: url.searchParams.get('productName') === 'استپلر 60P' ? {
        active: true,
        sources: [
          { id: 'NEW', workDate: '1405/08/04', remainingQty: 20, labelHandoff: { rule: DANESH_LABEL_HANDOFF_RULE, source: 'owner', sourceModuleId: 'NEW', deferredInputs: [] } },
          { id: 'OLD', workDate: '1405/07/01', remainingQty: 10 },
        ],
      } : {
        active: true,
        readyRoutes:url.searchParams.get('productName')==='Trocar 10D'?['بسته بندی 10 دوقلو - ولو یک تکه']:[],
        sources: [],
      } });
      }
      return route.fulfill({ json: { records: [], definitions: [], personnel: [], shifts: [] } });
    });

    try {
      await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/tests/fixtures/production-interaction.html?view=forms&handoff&actor=usr-azizi', { waitUntil: 'commit', timeout: 30_000 });
      // Measured cold module loading takes about 18s. Wait for React's real
      // fixture mount before applying the shorter control-interaction deadline.
      await page.locator('[data-production-harness="forms"]').waitFor({ state: 'visible', timeout: 60_000 });
      const mountedAfterMs = Date.now() - started;
      const mode=page.getByRole('group',{name:'نوع ثبت جدید'});
      await mode.getByRole('button',{name:'ثبت با گردش انبار',exact:true,pressed:true}).waitFor();
      const order = page.locator('[data-review-target="exit-order"]');
      await order.waitFor({ timeout: 15_000 });
      const orderProducts = await order.locator('option:not([value=""])').allTextContents();
      assert.equal(orderProducts.length, 3);
      assert.ok(orderProducts.some(value => value.includes('Trocar 10D')));
      assert.ok(orderProducts.some(value => value.includes('استپلر 60P')));
      assert.ok(orderProducts.some(value => value.includes('Polymer Clips M')));
      await order.selectOption('order-stapler');

      const source = page.getByRole('combobox', { name: 'منبع تولید آمادهٔ تحویل', exact: true });
      await source.locator('option[value="NEW"]').waitFor({ state: 'attached' });
      const destination = page.getByRole('textbox', { name: 'مسیر تحویل', exact: true });
      const unknownRoute = await destination.inputValue();
      assert.match(unknownRoute, /انتخاب منبع/);
      assert.doesNotMatch(unknownRoute, /محصول نهایی/);
      await source.selectOption('NEW');
      const newRoute = await destination.inputValue();
      assert.equal(newRoute, 'دریافت و بسته‌بندی (انبار بسته‌بندی) → انبار محصول نهایی');
      await page.getByText(/محصول بدون لیبل برای دریافت/).waitFor();
      await source.selectOption('OLD');
      const historicalRoute = await destination.inputValue();
      assert.equal(historicalRoute, 'QC نهایی → محصول نهایی');
      await page.getByText(/این منبع قدیمی/).waitFor();
      await source.selectOption('NEW');
      await source.scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      assert.ok(reads.some(value => value.includes('action=output-warehouses')));
      assert.ok(reads.some(value => value.includes('action=module-output-sources') && decodeURIComponent(value).includes('استپلر+60P')));
      assert.deepEqual(errors, []);
      assert.deepEqual(writes, []);
      await page.screenshot({ path: evidenceDirectory + '/delivery-' + width + '.png' });
      await order.selectOption('order-trocar');
      await page.getByRole('alert').filter({hasText:'خطای آزمایشی دریافت منبع'}).waitFor();
      await page.getByRole('button',{name:'تازه‌سازی منابع خروج'}).click();
      await page.getByText(/ثبت عملیاتی ماژول.*بسته بندی 10 دوقلو/).waitFor();
      await order.selectOption('order-clips');
      await page.getByText(/هیچ مسیر عملیاتی مصوب تولید خروجی آماده/).waitFor();
      await page.evaluate(()=>{
        localStorage.removeItem('bpa-form-draft-v1:usr-azizi:production-workflow-context');
        localStorage.setItem('bpa-form-draft-v1:usr-azizi:production-statistics',JSON.stringify({
          version:1,updatedAt:Date.now(),fields:{},native:{outputLotNumber:{value:'LOCAL-OLD-STAT-LOT'}},
        }));
      });
      await page.reload({waitUntil:'commit'});
      await mode.getByRole('button',{name:'ثبت آمار',exact:true,pressed:true}).waitFor({timeout:30_000});
      const legacyLot=page.locator('.independent-production-statistics [name="outputLotNumber"]');
      await page.waitForFunction(()=>document.querySelector('.independent-production-statistics [name="outputLotNumber"]')?.value==='LOCAL-OLD-STAT-LOT');
      assert.equal(await legacyLot.inputValue(),'LOCAL-OLD-STAT-LOT');
      assert.deepEqual(writes,[]);
      proof.push({ width, mountedAfterMs, orderProducts, unknownRoute, newRoute, historicalRoute, errors, writes, reads, horizontalOverflow: false });
    } catch (error) {
      const state = await page.evaluate(() => ({
        readyState: document.readyState, scripts: [...document.scripts].map(script => script.src),
        elements: ['body', '#root', 'main', '[data-review-target="exit-order"]'].map(selector => {
          const node = document.querySelector(selector);
          if (!node) return { selector, present: false };
          const style = getComputedStyle(node), box = node.getBoundingClientRect();
          return { selector, present: true, display: style.display, visibility: style.visibility, width: box.width, height: box.height };
        }),
      }));
      await writeFile(evidenceDirectory + '/delivery-diagnostic.json', JSON.stringify({ width, error: error.message, errors, body: await page.locator('body').innerText(), html: await page.locator('body').innerHTML(), state, pending: [...pending], network, consoleMessages }, null, 2));
      throw error;
    } finally { await page.close(); }
  }
  await writeFile(evidenceDirectory + '/delivery-proof.json', JSON.stringify({ isolatedFixture: true, realFormsView: true, proof }, null, 2));
});
