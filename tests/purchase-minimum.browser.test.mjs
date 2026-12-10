import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {fileURLToPath} from 'node:url';import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('minimum selection transfers exact canonical identity, warehouse, coverage basis and editable quantity at 1440/390',{timeout:180000},async t=>{
 await mkdir('output/purchase-20261029/ui',{recursive:true});
 const server=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:'output/purchase-20261029/ui/cache',configFile:fileURLToPath(new URL('fixtures/operation-vite.config.mjs',import.meta.url)),appType:'spa',logLevel:'error',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});
 await server.listen();t.after(()=>server.close());const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/purchase-minimum.html`);
  await page.getByRole('button',{name:'تازه‌سازی کسری حداقل موجودی'}).click();
  await page.getByLabel('انبار مبنای خرید').selectOption('W');
  const transfer=page.getByRole('button',{name:/ساخت درخواست برای/});assert.equal(await transfer.isDisabled(),true);
  await page.getByRole('checkbox',{name:'انتخاب همهٔ کسری‌های حداقل موجودی'}).check();await transfer.click();
  assert.equal(await page.locator('.purchase-item-name').inputValue(),'قطعه مرجع');
  assert.equal(await page.locator('.purchase-item-name').evaluate(el=>el.readOnly),true);
  assert.equal(await page.getByLabel('مقدار قلم 1',{exact:true}).inputValue(),'6');
  assert.equal(await page.locator('.purchase-line-editor select').nth(1).inputValue(),'W');
  await page.getByLabel('مقدار قلم 1',{exact:true}).fill('4');
  await page.screenshot({path:`output/purchase-20261029/ui/minimum-${width}.png`,fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.locator('form').filter({has:page.locator('.purchase-item-name')}).evaluate(form=>form.requestSubmit());
  await page.waitForFunction(()=>window.__minimumWrites.length===1);
  const [body]=await page.evaluate(()=>window.__minimumWrites);
  assert.equal(body.items[0].catalogItemId,'C');assert.equal(body.items[0].warehouseId,'W');assert.equal(body.items[0].quantity,4);assert.deepEqual(body.items[0].minimumSource,{warehouseId:'W',basis:'LOCAL-SNAPSHOT'});
  assert.deepEqual(errors,[]);await page.close();
 }
});
