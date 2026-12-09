import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';

const providers = [
  {id:'deepseek',available:true,models:[
    {id:'deepseek-flash',reasoning:['none','low','high','max'],defaultReasoning:'high'},
    {id:'deepseek-v4-pro',reasoning:['none','low','high','max'],defaultReasoning:'high'},
  ]},
  {id:'openai',available:true,models:[
    {id:'gpt-6.2-sol',reasoning:['low','medium','high'],defaultReasoning:'medium'},
    {id:'gpt-6.2-astra',reasoning:['low','medium','high'],defaultReasoning:'medium'},
  ]},
];

test('the signed-in workspace hides the assistant launcher and profile controls on mobile and desktop', {timeout:60_000}, async t => {
  const server = await createServer({
    configFile:fileURLToPath(new URL('./fixtures/operation-vite.config.mjs',import.meta.url)),
    server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**','**/.git/**']}},
  });
  t.after(() => server.close());
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL || 'chrome',headless:true});
  t.after(() => browser.close());
  for (const [role, width, owner] of [['manager',390,true],['keeper',1280,false]]) {
    const page = await browser.newPage({viewport:{width,height:844}});
    await page.goto(`${origin}/tests/fixtures/root-stability.html?view=profile&role=${role}`,{waitUntil:'domcontentloaded'});
    const navigation = page.getByRole('navigation',{name:'بخش‌های حساب کاربری'});
    await navigation.waitFor();
    assert.equal(await navigation.getByRole('button',{name:'بازکردن دستیار ERP'}).count(), owner?1:0);
    assert.equal(await page.locator('#profile-assistant').count(), owner?1:0);
    await navigation.getByRole('button',{name:'بازکردن امنیت ورود'}).click();
    await page.locator('#profile-security[open]').waitFor();
    await page.waitForLoadState('networkidle');
    assert.equal(await page.getByRole('button',{name:'دستیار ERP',exact:true}).count(), owner?1:0);
    assert.equal(await page.locator('body').getAttribute('data-assistant-reads'), '1');
    await page.close();
  }
});

test('owner-only assistant settings save each provider/model/effort, survive refresh, update chat and handle denied or unavailable access', {timeout:120_000}, async t => {
  const fixture = await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom','react-dom/client','xlsx-js-style','qrcode']});
  t.after(() => fixture.close());
  const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL || 'chrome',headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  let selected = {provider:'deepseek',model:'deepseek-flash',reasoning:'high'};
  let failNext = false;
  let denied = false;
  let openaiAvailable = true;
  let writes = 0;
  let reads = 0;
  await page.route('**/api/erp-assistant', route => route.fulfill({json:{available:!denied,history:false,provider:selected.provider}}));
  await page.route('**/api/erp-assistant/settings', async route => {
    if (denied) return route.fulfill({status:403,json:{error:{code:'ACCESS_DENIED'}}});
    if (route.request().method() === 'PUT') {
      writes++;
      if (failNext) {
        failNext = false;
        return route.fulfill({status:503,json:{error:{code:'ASSISTANT_UNAVAILABLE'}}});
      }
      selected = route.request().postDataJSON();
    } else reads++;
    return route.fulfill({json:{selected,providers:providers.map(p => p.id==='openai' ? {...p,available:openaiAvailable} : p)}});
  });
  const url = new URL('/tests/fixtures/profile-accessibility.html?assistant-settings',fixture.url);
  const section = page.locator('#profile-assistant');
  const deepseek = section.getByRole('radio',{name:'DeepSeek'});
  const openai = section.getByRole('radio',{name:/OpenAI/});
  const model = section.getByLabel('مدل پاسخ‌گویی');
  const effort = section.getByLabel('میزان استدلال');
  const save = section.getByRole('button',{name:'ذخیرهٔ تنظیمات دستیار'});
  const showSettings = () => page.getByRole('button',{name:'بازکردن دستیار ERP'}).click();
  await page.goto(url.href);
  await showSettings();
  await deepseek.waitFor();
  assert.equal(await deepseek.isChecked(),true);
  assert.equal(await save.isDisabled(),true);
  await openai.check();
  assert.deepEqual(await model.locator('option').evaluateAll(options=>options.map(o=>o.value)),['gpt-6.2-sol','gpt-6.2-astra']);
  assert.deepEqual(await effort.locator('option').evaluateAll(options=>options.map(o=>o.value)),['low','medium','high']);
  await model.selectOption('gpt-6.2-astra');
  await effort.selectOption('low');
  failNext = true;
  await save.click();
  await section.getByRole('alert').waitFor();
  assert.equal(selected.provider,'deepseek');
  assert.equal(await model.inputValue(),'gpt-6.2-astra');
  await save.click();
  await section.getByText('تنظیمات ذخیره شد و از پرسش بعدی اعمال می‌شود.').waitFor();
  assert.deepEqual(selected,{provider:'openai',model:'gpt-6.2-astra',reasoning:'low'});
  await page.locator('.erp-assistant-launcher').click();
  await page.locator('.erp-assistant-meta').filter({hasText:'OpenAI'}).waitFor();
  await page.getByRole('button',{name:'بستن دستیار'}).click();
  await page.reload();
  await showSettings();
  await model.waitFor();
  assert.equal(await model.inputValue(),'gpt-6.2-astra');
  assert.equal(await effort.inputValue(),'low');
  assert.equal(await section.evaluate(el=>el.scrollWidth <= el.clientWidth + 1),true);
  await page.setViewportSize({width:1100,height:850});
  assert.equal(await section.evaluate(el=>el.scrollWidth <= el.clientWidth + 1),true);
  if (process.env.BPA_BROWSER_ARTIFACT_ROOT) {
    const {mkdir} = await import('node:fs/promises');
    const {join} = await import('node:path');
    await mkdir(process.env.BPA_BROWSER_ARTIFACT_ROOT,{recursive:true});
    await page.evaluate(() => document.fonts.ready);
    await section.screenshot({path:join(process.env.BPA_BROWSER_ARTIFACT_ROOT,'assistant-settings.png'),style:'.erp-assistant-launcher {visibility:hidden}'});
  }
  await deepseek.check();
  await model.selectOption('deepseek-v4-pro');
  await effort.selectOption('none');
  await save.click();
  await section.getByText('تنظیمات ذخیره شد و از پرسش بعدی اعمال می‌شود.').waitFor();
  assert.deepEqual(selected,{provider:'deepseek',model:'deepseek-v4-pro',reasoning:'none'});
  openaiAvailable = false;
  await page.reload();
  await showSettings();
  await deepseek.waitFor();
  assert.equal(await openai.isDisabled(),true);
  assert.equal(await save.isDisabled(),true);
  denied = true;
  await page.reload();
  await showSettings();
  await section.getByRole('alert').filter({hasText:'این حساب به تنظیمات دستیار دسترسی ندارد.'}).waitFor();
  assert.equal(await section.getByRole('combobox').count(),0);
  const ownerReads = reads;
  denied = false;
  await page.goto(url.href+'&limited=1');
  await page.locator('.erp-assistant-launcher').waitFor();
  await page.locator('#profile-security').waitFor({state:'attached'});
  assert.equal(await page.getByRole('button',{name:'بازکردن دستیار ERP'}).count(),0);
  assert.equal(await section.count(),0);
  assert.equal(reads,ownerReads);
  assert.equal(writes,3);
  assert.ok(reads >= 3);
});
