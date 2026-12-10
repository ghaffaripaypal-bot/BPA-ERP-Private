import test from 'node:test';import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';import {createServer} from 'vite';import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('module source filter preserves one shared shortage and exact purchase drafts at 1440/390',{timeout:120000},async t=>{
 const server=await createServer({cacheDir:'output/purchase-shortage-modules-20261103/vite-cache-'+process.pid,configFile:fileURLToPath(new URL('fixtures/operation-vite.config.mjs',import.meta.url)),css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());await mkdir('output/purchase-shortage-modules-20261103',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/purchase-shortage-modules.html`,{waitUntil:'commit',timeout:60000});
  const shared=page.getByRole('row').filter({hasText:'SHARED'});await shared.waitFor().catch(async error=>{throw Error(String(error)+' '+JSON.stringify({errors,body:await page.locator('body').innerText()}));});
  const filter=page.getByLabel('بخش مصرف قطعه',{exact:true});await filter.waitFor().catch(async error=>{throw Error(String(error)+' '+JSON.stringify({labels:await page.locator('label').allTextContents(),errors,body:await page.locator('body').innerText()}));});
  assert.equal(await shared.count(),1);assert.match(await shared.innerText(),/ماژول الف · DT1/);assert.match(await shared.innerText(),/ماژول ب · DT1/);assert.match(await shared.innerText(),/ماژول ج · DT2/);
  assert.equal(await page.getByText('نسخه فعال اشتباه',{exact:true}).count(),0);assert.equal(await shared.getByTitle('مقدار دقیق کسری: 0.7 عدد').count(),1);
  await filter.selectOption('ماژول ب');assert.equal(await shared.count(),1);assert.equal(await page.getByRole('row').filter({hasText:'MEASURED'}).count(),0);
  await shared.getByRole('checkbox').check();await page.getByRole('button',{name:/^ثبت درخواست خرید برای کسری · [۰-۹]+ قلم$/}).click();
  const [draft]=JSON.parse(await page.getByLabel('پیش‌نویس خرید').textContent());assert.equal(draft.quantity,1);assert.equal(draft.expectedShortage,.7);assert.deepEqual(draft.workOrderIds,['O1','O2']);
  assert.equal(await shared.locator('[title^="BOM "]').count(),0);
  await filter.selectOption({label:'بخش نامشخص'});assert.equal(await page.getByRole('row').filter({hasText:'UNKNOWN'}).count(),1);assert.equal(await shared.count(),0);
  await page.getByRole('combobox').first().selectOption('O1');assert.equal(await page.getByRole('row').filter({hasText:'UNKNOWN'}).count(),0);
  await page.getByRole('combobox').first().selectOption('all');await filter.selectOption('all');await shared.getByRole('checkbox').uncheck();
  const measured=page.getByRole('row').filter({hasText:'MEASURED'});await measured.getByRole('checkbox').check();await page.getByRole('button',{name:/^ثبت درخواست خرید برای کسری · [۰-۹]+ قلم$/}).click();
  assert.equal(JSON.parse(await page.getByLabel('پیش‌نویس خرید').textContent())[0].quantity,.1234567);
  assert.equal(await page.evaluate(()=>window.__reads),1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
  await page.screenshot({path:`output/purchase-shortage-modules-20261103/ui-${width}.png`,fullPage:true});await page.close();
 }
});
