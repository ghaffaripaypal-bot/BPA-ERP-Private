import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {join} from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const base=(process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4173')+'/tests/fixtures/system-alerts.html';
test('operational alerts stay separate from collapsed setup, reconcile counts, keep ordered owners and working actions',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
  await page.locator('.revision-chip').waitFor();assert.equal(await page.locator('.revision-chip').innerText(),'۴ مورد عملیاتی باز');
  const setup=page.locator('.alert-setup-checklist');assert.equal(await setup.getAttribute('open'),null);assert.equal(await setup.getByRole('heading',{name:'کالاهای بدون حد سفارش',exact:true}).isVisible(),false);
  assert.equal(await page.locator('[data-operational-count]').getAttribute('data-operational-count'),'4');assert.equal(await page.locator('[data-setup-count]').getAttribute('data-setup-count'),'3');assert.equal(await page.locator('[data-all-count]').getAttribute('data-all-count'),'7');
  const headings=await page.locator('.action-alert-grid').first().locator('article h3').allTextContents();assert.deepEqual(headings,['موجودی منفی','رسیدن به حد سفارش','خریدهای منتظر تحویل انبار','ابلاغ‌های اجرایی باز']);
  await page.getByRole('button',{name:'بررسی کسری‌ها',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.alertsFixture.navigations),['warehouse']);
  await setup.locator('summary').click();await setup.getByRole('button',{name:'تکمیل BOM',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.alertsFixture.navigations),['warehouse','bom']);
  assert.match(await setup.innerText(),/مسئول پیگیری.*اقدام بعدی/s);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.match(await page.locator('main').evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
  await fs.mkdir('output/reports-apk4',{recursive:true});await page.screenshot({path:`output/reports-apk4/rpt05-${width}.png`,fullPage:true});assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});

test('counts and snapshot actions stay out of the DOM during partial refresh, errors and retry; frozen time returns with complete success',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base);await page.locator('.revision-chip').waitFor();
  const stamp=page.locator('.alert-snapshot-time bdi'),saved=await stamp.innerText();assert.equal(saved,'۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰');
  await page.evaluate(()=>{window.alertsFixture.failNext=true;});await page.getByRole('button',{name:'تازه‌سازی هشدارها',exact:true}).click();
  assert.equal(await page.locator('.revision-chip,.action-alert-grid,[data-all-count]').count(),0);assert.equal(await page.getByRole('button',{name:'بررسی کسری‌ها',exact:true}).count(),0);assert.equal(await stamp.innerText(),saved);
  await page.getByText('خطای منبع آزمایشی',{exact:false}).waitFor();assert.match(await page.locator('.alert-snapshot-state').innerText(),/پنهان/);assert.equal(await page.locator('.revision-chip,.action-alert-grid,[data-all-count]').count(),0);assert.equal(await stamp.innerText(),saved);
  await page.getByRole('button',{name:'تلاش دوباره',exact:true}).click();assert.equal(await page.locator('.revision-chip,.action-alert-grid,[data-all-count]').count(),0);await page.waitForFunction(()=>document.querySelector('[data-operational-count]')?.getAttribute('data-operational-count')==='5');assert.equal(await stamp.innerText(),'۱۴۰۵/۰۸/۰۵ ۰۰:۰۱:۰۰');
  await page.evaluate(()=>window.alertsFixture.change());await page.waitForFunction(()=>document.querySelector('[data-operational-count]')?.getAttribute('data-operational-count')==='6');assert.equal(await stamp.innerText(),'۱۴۰۵/۰۸/۰۵ ۰۰:۰۲:۰۰');assert.equal(await page.evaluate(()=>window.alertsFixture.refreshes),2);
 }finally{await browser.close();}
});

test('actual Home scheduler respects a 403 source and keeps cached counts and actions absent throughout retry',{timeout:90000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage(),origin=new URL(base).origin;await page.goto(origin+'/tests/fixtures/release-02217.html?view=system-alerts&slow');
  await page.locator('.revision-chip').waitFor();const saved=await page.locator('.alert-snapshot-time bdi').innerText(),count=await page.locator('.revision-chip').innerText();
  await page.evaluate(()=>{window.__releaseFixtureForbidden='/api/catalog';window.dispatchEvent(new Event('focus'));});
  await page.getByText('دسترسی منبع آزمایشی فعال نیست.',{exact:false}).waitFor();assert.ok(await page.evaluate(()=>window.__releaseFixtureForbiddenResponses)>0);
  assert.equal(await page.locator('.revision-chip,.action-alert-grid,[data-all-count]').count(),0);assert.equal(await page.getByRole('button',{name:'تأیید درخواست‌ها',exact:true}).count(),0);assert.equal(await page.locator('.alert-snapshot-time bdi').innerText(),saved);
  await page.evaluate(()=>{window.__releaseFixtureForbidden='';});await page.getByRole('button',{name:'تلاش دوباره',exact:true}).click();
  assert.equal(await page.locator('.revision-chip,.action-alert-grid,[data-all-count]').count(),0);await page.locator('.revision-chip').waitFor();assert.equal(await page.locator('.revision-chip').innerText(),count);
 }finally{await browser.close();}
});

test('local skeleton appears within 200ms and complete large-catalog content within 2s of actual component mount',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}});await page.goto(base+'?large');await page.locator('.revision-chip').waitFor();const metrics=await page.evaluate(()=>window.alertsFixture.metrics);
  assert.ok(metrics.skeletonMs>0&&metrics.skeletonMs<200,JSON.stringify(metrics));assert.ok(metrics.contentMs<2000,JSON.stringify(metrics));console.log('RPT05 localhost width='+width+' metrics='+JSON.stringify(metrics));await page.close();
 }}finally{await browser.close();}
});
