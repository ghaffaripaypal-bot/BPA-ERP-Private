import test from 'node:test';import assert from 'node:assert/strict';import {mkdir} from 'node:fs/promises';import {createServer} from 'vite';import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('PUR02 CREATE shows local and 422 quantity errors next to the right row and keeps valid decimals at 1440/390',{timeout:180000},async t=>{
 const out='output/pur02-ac03-create-20261031';await mkdir(out,{recursive:true});
 const server=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:out+'/vite-cache',configFile:fileURLToPath(new URL('fixtures/operation-vite.config.mjs',import.meta.url)),appType:'spa',logLevel:'error',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false}});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/purchase-create-count.html`);
  const quantity=page.getByLabel('مقدار قلم 1',{exact:true}),weight=page.getByLabel('مقدار قلم 2',{exact:true}),form=page.locator('form').filter({has:quantity});
  await quantity.waitFor();for(const select of await form.getByRole('combobox',{name:/انبار مقصد/}).all())await select.selectOption('W');
  assert.equal(await quantity.getAttribute('aria-invalid'),'true');
  const errorId=await quantity.getAttribute('aria-describedby');assert.ok(errorId);assert.match(await page.locator('#'+errorId).innerText(),/صحیح/);
  await form.evaluate(el=>el.requestSubmit());assert.equal(await page.evaluate(()=>window.__countPosts.length),0);assert.equal(await quantity.evaluate(el=>el===document.activeElement),true);
  await quantity.fill('۱۲۰');await page.evaluate(()=>{window.__countServerError=true});await form.evaluate(el=>el.requestSubmit());
  await page.getByText('پیام خطای سرور برای مقدار ردیف دوم',{exact:true}).waitFor();assert.equal(await weight.getAttribute('aria-invalid'),'true');
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='مقدار قلم 2');
  assert.equal(await weight.evaluate(el=>el===document.activeElement),true,JSON.stringify(await page.evaluate(()=>window.__countFocus)));assert.equal(await weight.inputValue(),'0.1234567');
  await page.screenshot({path:out+`/create-count-${width}.png`,fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await weight.fill('۰٫۱۲۳۴۵۶۷');await page.evaluate(()=>{window.__countServerError=false});await form.evaluate(el=>el.requestSubmit());await page.waitForFunction(()=>window.__countPosts.length===2);
  const posts=await page.evaluate(()=>window.__countPosts);assert.equal(posts[1].items[0].quantity,120);assert.equal(posts[1].items[1].quantity,.1234567);assert.deepEqual(errors,[]);await page.close();
 }
});
