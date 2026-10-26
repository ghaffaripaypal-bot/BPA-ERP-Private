import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

test('WH-02 warning stays above form, links related rows and permits missing-lot dispatch on desktop and mobile',async t=>{
 const root=fileURLToPath(new URL('../',import.meta.url));
 const vite=await createServer({root,cacheDir:root+'output/sterile-lot-02278/browser-cache',configFile:root+'tests/fixtures/operation-vite.config.mjs',css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();let browser;t.after(async()=>{await browser?.close();await vite.close();});
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge',args:['--no-proxy-server']});
 const origin='http://127.0.0.1:'+vite.httpServer.address().port;
 await mkdir(root+'output/sterile-lot-02278',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/tests/fixtures/sterile-lot.html',{waitUntil:'commit'});
  const form=page.locator('form.production-plan-form');await form.waitFor({timeout:90000});
  const warning=page.getByRole('status').filter({hasText:'فاقد شماره لات'});await warning.waitFor({timeout:2000});
  assert.match(await warning.innerText(),/۶|6/);
  assert.equal(await warning.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('form.production-plan-form'))&Node.DOCUMENT_POSITION_FOLLOWING)),true,'warning must precede form');
  const link=warning.getByRole('link');await link.click();
  const target=page.locator(await link.getAttribute('href'));assert.equal(await target.locator('li').count(),6);
  const select=form.locator('select').first();
  assert.deepEqual(await select.locator('option').evaluateAll(es=>es.map(e=>e.value)),['','I1','I3','I7','I9','I0','I2','I4','I5','I6','I8']);
  assert.equal(await select.locator('option').filter({hasText:'فاقد شماره لات'}).count(),6);
  await select.selectOption('I1');assert.equal(await page.locator('#sterile-lot-warning').count(),0);
  await select.selectOption('I0');await page.locator('#sterile-lot-warning').waitFor();
  assert.equal(await select.getAttribute('aria-describedby'),'sterile-lot-warning');
  assert.match(await page.locator('#sterile-lot-warning').innerText(),/مانع ثبت نیست/);
  await form.locator('[name=quantity]').fill('2');await form.locator('[name=destinationName]').fill('مرکز آزمایشی');await form.locator('[name=recipientName]').fill('گیرنده آزمایشی');
  assert.equal(await form.locator('[name=notes]').getAttribute('required'),null);assert.equal(await form.locator('input[type=checkbox]').count(),0);
  const button=form.getByRole('button',{name:'ثبت خروج و کسر موجودی',exact:true});assert.equal(await button.isEnabled(),true);
  await page.screenshot({path:root+`output/sterile-lot-02278/warning-${width}.png`,fullPage:true});
  await button.click();await page.getByText(/حواله خروج ثبت شد/).waitFor();
  const submissions=await page.evaluate(()=>window.submissions);assert.equal(submissions.length,1);assert.equal(submissions[0].inventoryItemId,'I0');assert.equal(submissions[0].notes,'');assert.equal(submissions[0].quantity,'2');assert.equal('lotNumber' in submissions[0],false);
  assert.deepEqual(await page.evaluate(()=>window.fixtureItems.map(i=>i.id)),Array.from({length:10},(_,n)=>'I'+n));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
  await page.goto(origin+'/tests/fixtures/sterile-lot.html?viewonly');await page.getByRole('heading',{name:'دفتر حواله‌های خروج برای استریل',exact:true}).waitFor();assert.equal(await page.locator('form.production-plan-form').count(),0);
  await page.close();
 }
});
