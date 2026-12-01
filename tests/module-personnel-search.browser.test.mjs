import assert from 'node:assert/strict';
import test from 'node:test';
import '../scripts/browser-test-runtime.mjs';
import { startPushFixtureServer } from './fixtures/push-vite-server.mjs';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');

test('a module operator can find and select the active packing employee with variant spelling or digits', {timeout: 60000}, async t => {
  const server = await startPushFixtureServer({stableRun:true});
  t.after(() => server.close());
  const browser = await chromium.launch({headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}});
  const person = {id:'PACK-OPERATOR',fullName:'آمنه دانشی نمونه',personnelNo:'047',department:'سوله',jobTitle:'مسئول بسته‌بندی',isActive:1};
  await page.route('**/api/**', route => {
    if(new URL(route.request().url()).pathname==='/api/payroll') return route.fulfill({json:{personnel:[person],shifts:[]}});
    return route.fulfill({json:{definitions:[],records:[],items:[],products:[],warehouses:[],events:[],policy:{}}});
  });
  await page.goto(server.url+'/tests/fixtures/assembly-module-form.html?actor=azizi');
  const picker=page.locator('[data-personnel-picker="پرسنل"]');
  await picker.locator('.personnel-picker-trigger').click();
  const search=picker.getByRole('searchbox');
  const option=picker.locator('[data-personnel-id="PACK-OPERATOR"]');
  await search.fill('آمنه دانشی');
  await option.waitFor({timeout:3000});
  await search.fill('امنه  دانشي');
  await option.waitFor({timeout:3000});
  await search.fill('۰۴۷');
  await option.click();
  assert.match(await picker.locator('.personnel-picker-trigger').innerText(),/آمنه دانشی نمونه · 047/);
});
