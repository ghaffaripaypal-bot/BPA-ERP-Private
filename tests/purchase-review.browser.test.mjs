import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('manager reviews, filters, edits and later decides a purchase; requesters see the status without decision rights',{timeout:180000},async t=>{
 const root=fileURLToPath(new URL('../',import.meta.url)),cacheDir=await mkdtemp(join(tmpdir(),'bpa-purchase-review-'));
 const server=await createServer({root,cacheDir,configFile:join(root,'tests/fixtures/operation-vite.config.mjs'),optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false}});
 t.after(async()=>{await server.close();if(dirname(resolve(cacheDir))!==resolve(tmpdir())||!basename(cacheDir).startsWith('bpa-purchase-review-'))throw Error('Unexpected fixture cache path');await rm(cacheDir,{recursive:true,force:true});});await server.listen();const url='http://127.0.0.1:'+server.httpServer.address().port;
 const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());await mkdir('output/purchase-review-02264',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'/tests/fixtures/purchase-review.html?actor=ROLE-MANAGER',{waitUntil:'commit'});
  await page.waitForFunction(()=>Array.isArray(window.__purchaseWrites),undefined,{timeout:60000}).catch(async error=>{throw Error(String(error)+' '+JSON.stringify({errors,body:await page.locator('body').innerText()}));});
  await page.locator('.purchase-table').getByRole('button',{name:'جزئیات',exact:true}).click();
  const decisions=page.locator('.purchase-decision-actions');await page.evaluate(()=>window.__stalePurchaseReads=true);
  await decisions.getByRole('button',{name:'در حال بررسی',exact:true}).click();
  await page.getByRole('dialog',{name:'بررسی درخواست خرید'}).getByRole('button',{name:'ثبت در حال بررسی',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.purchase-decision-actions button.secondary:disabled')?.textContent.includes('در حال بررسی'));
  assert.equal(await decisions.getByRole('button',{name:'تأیید',exact:true}).isEnabled(),true);assert.equal(await decisions.getByRole('button',{name:'ویرایش',exact:true}).isEnabled(),true);
  await page.screenshot({path:`output/purchase-review-02264/review-${width}.png`,fullPage:true});
  await page.emulateMedia({media:'print'});assert.match(await page.locator('.purchase-detail').innerText(),/در حال بررسی/);await page.emulateMedia({media:'screen'});
  await page.locator('.detail-drawer-head button').click();
  assert.match(await page.locator('.purchase-table').innerText(),/در حال بررسی/);
  const toggle=page.getByRole('button',{name:'جست‌وجو و فیلتر درخواست‌ها',exact:true});if(await toggle.isVisible())await toggle.click();
  await page.locator('.purchase-filter-fields select').first().selectOption('under_review');await page.waitForFunction(()=>document.querySelector('.purchase-table tbody')?.textContent.includes('DRK-2026-123456'));
  await page.locator('.purchase-filter-fields select').first().selectOption('all');
  await page.locator('.purchase-table').getByRole('button',{name:'جزئیات',exact:true}).click();await decisions.getByRole('button',{name:'ویرایش',exact:true}).click();
  const form=page.locator('.purchase-edit-form');await form.waitFor({timeout:5000}).catch(async error=>{await page.screenshot({path:`output/purchase-review-02264/edit-failure-${width}.png`,fullPage:true});throw Error(String(error)+' '+JSON.stringify({errors,body:await page.locator('body').innerText()}));});await form.locator('textarea[name="notes"]').fill('اصلاح در زمان بررسی');await form.locator('textarea[name="editComment"]').fill('رفع مغایرت درخواست');await page.evaluate(()=>window.__stalePurchaseReads=false);
  await form.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click();await form.waitFor({state:'detached'});
  await page.locator('.purchase-table').getByRole('button',{name:'جزئیات',exact:true}).click();assert.match(await page.locator('.purchase-detail').innerText(),/اصلاح در زمان بررسی/);
  await decisions.getByRole('button',{name:'تأیید',exact:true}).click();await page.getByRole('dialog',{name:'تأیید درخواست خرید'}).getByRole('button',{name:'تأیید و ارسال به خرید',exact:true}).click();
  await decisions.getByRole('button',{name:'درخواست تأیید شده',exact:true}).waitFor();assert.equal(await decisions.getByRole('button',{name:'درخواست تأیید شده',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'فهرست قدیمی',exact:true}).click({force:true});assert.equal(await decisions.getByRole('button',{name:'تأیید',exact:true}).count(),0);
  await decisions.getByRole('button',{name:'توضیح برای مسئول خرید',exact:true}).click();
  const note=page.getByRole('dialog',{name:'توضیح برای مسئول خرید'});
  await note.getByLabel('متن توضیح').fill('مدل مانیتور به‌روزرسانی شود');
  await note.getByRole('button',{name:'ثبت توضیح',exact:true}).click();
  await page.getByRole('region',{name:'توضیحات مسئول خرید'}).getByText('مدل مانیتور به‌روزرسانی شود').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__purchaseWrites.map(row=>row.action)),['under-review','edit-request','approve','buyer-note']);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.close();
  for(const actor of ['REQUESTER','usr-saghian','usr-ghavamzadeh']){
   const reader=await browser.newPage({viewport:{width,height:950}});await reader.goto(url+'/tests/fixtures/purchase-review.html?actor='+actor,{waitUntil:'commit'});await reader.locator('.purchase-table').getByRole('button',{name:'جزئیات',exact:true}).click();
   assert.match(await reader.locator('.purchase-detail').innerText(),/در حال بررسی/);assert.equal(await reader.locator('.purchase-decision-actions button').count(),0);assert.equal(await reader.getByRole('button',{name:'شروع خرید',exact:true}).count(),0);assert.equal(await reader.getByRole('button',{name:'تحویل انبار',exact:true}).count(),0);assert.equal(await reader.evaluate(()=>window.__purchaseWrites.length),0);await reader.close();
  }
  const buyer=await browser.newPage({viewport:{width,height:950}});
  await buyer.goto(url+'/tests/fixtures/purchase-review.html?actor=usr-saghian&notes=1',{waitUntil:'commit'});
  await buyer.locator('.purchase-table').getByRole('button',{name:'جزئیات',exact:true}).click();
  const instructions=buyer.getByRole('region',{name:'توضیحات مسئول خرید'});
  await instructions.getByText('مدل مانیتور با مدیر هماهنگ شود').waitFor();
  await instructions.getByText('لطفاً مدل را پیش از خرید تأیید کنید').waitFor();
  assert.equal(await buyer.getByRole('button',{name:'توضیح برای مسئول خرید',exact:true}).count(),0);
  await buyer.close();
 }
});
