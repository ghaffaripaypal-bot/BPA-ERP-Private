import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('PUR06 exact tooltip, count draft, measured display, issue-row filter and RTL label toggles at 1440/390',{timeout:120000},async t=>{
 const server=await createServer({configFile:fileURLToPath(new URL('fixtures/operation-vite.config.mjs',import.meta.url)),css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await server.listen();t.after(()=>server.close());
 const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/purchase-shortage-presentation.html`,{waitUntil:'domcontentloaded'});
  const countRow=page.getByRole('row').filter({hasText:'COUNT'});await countRow.waitFor();
  assert.match(await countRow.innerText(),/۲۱ کسری/);
  assert.equal(await countRow.getByTitle('مقدار دقیق کسری: 20.833333 عدد').count(),1);
  assert.match(await page.getByRole('row').filter({hasText:'WEIGHT'}).innerText(),/۰٫۱۲۳/);
  assert.equal(await page.getByTitle('مقدار دقیق کسری: 0.1234567 کیلوگرم').count(),1);
  await countRow.getByText('انتخاب برای خرید',{exact:true}).click();assert.equal(await countRow.getByRole('checkbox').isChecked(),true);
  assert.equal(await countRow.getByRole('checkbox').evaluate(el=>getComputedStyle(el.closest('label')).direction),'rtl');
  await page.getByRole('button',{name:/^ثبت درخواست خرید برای کسری · [۰-۹]+ قلم$/}).click();
  const [draft]=JSON.parse(await page.getByLabel('پیش‌نویس خرید').textContent());assert.equal(draft.quantity,21);assert.equal(draft.expectedShortage,20.833333);
  const weightRow=page.getByRole('row').filter({hasText:'WEIGHT'});await countRow.getByRole('checkbox').uncheck();await weightRow.getByRole('checkbox').check();await page.getByRole('button',{name:/^ثبت درخواست خرید برای کسری · [۰-۹]+ قلم$/}).click();
  const [weight]=JSON.parse(await page.getByLabel('پیش‌نویس خرید').textContent());assert.equal(weight.quantity,.1234567);
  assert.equal(await page.getByRole('status').filter({hasText:'۲ ردیف نیازمند بررسی'}).count(),1);await page.getByRole('button',{name:'فقط ردیف‌های ناقص'}).click();
  assert.equal(await page.getByRole('row').filter({hasText:'COUNT'}).count(),0);assert.equal(await page.getByRole('row').filter({hasText:'کد کالا نامشخص است'}).count(),1);assert.equal(await page.getByRole('row').filter({hasText:'واحد مرجع نامشخص است'}).count(),1);
  assert.equal(await page.getByRole('button',{name:/^ثبت درخواست خرید برای کسری · [۰-۹]+ قلم$/}).isDisabled(),true);
  await page.getByLabel('جست‌وجوی قطعه یا کد').fill('بی‌کد');assert.equal(await page.getByRole('row').filter({hasText:'واحد مرجع نامشخص است'}).count(),0);await page.getByLabel('جست‌وجوی قطعه یا کد').fill('');
  await page.getByRole('combobox').first().selectOption('HEALTHY');assert.equal(await page.getByRole('row').filter({hasText:'کد کالا نامشخص است'}).count(),0);
  await page.getByRole('button',{name:'نمایش همهٔ ردیف‌ها'}).click();assert.equal(await page.getByRole('row').filter({hasText:'HEALTHY-ITEM'}).count(),1);await page.getByRole('combobox').first().selectOption('all');assert.equal(await countRow.count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);await page.close();
 }
});
