import test from 'node:test';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {join} from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const base=(process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4173')+'/tests/fixtures/consumption-variance.html';
test('variance defaults to output and searchable options retain code product date and output; empty selection is useful',{timeout:90000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
  await page.locator('.variance-order').waitFor();assert.equal(new URL(page.url()).searchParams.get('wo'),'ACCEPTED');assert.equal(await page.locator('.variance-detail tbody tr').count(),8);
  const outputOnly=page.getByLabel('فقط دستورهای دارای خروجی',{exact:true});assert.equal(await outputOnly.isChecked(),true);
  const combo=page.getByRole('combobox',{name:'دستور تولید',exact:true}),options=page.getByRole('listbox',{name:'دستورهای تولید'}).getByRole('option');await combo.click();assert.equal(await options.count(),2);
  await combo.fill('محصول بسته');assert.equal(await options.count(),1);
  await combo.fill('۱۴۰۵/۰۸/۰۳');assert.match(await options.innerText(),/WO-PACKED.*محصول بسته.*۷/);
  await combo.press('ArrowDown');await combo.press('Enter');await page.waitForURL(/wo=PACKED/);await page.locator('.variance-order').getByText('WO-PACKED',{exact:true}).waitFor();
  await outputOnly.uncheck();await combo.fill('WO-EMPTY');const empty=options;assert.match(await empty.innerText(),/بدون خروجی/);await empty.click();
  await page.waitForURL(/wo=EMPTY/);await page.locator('.variance-no-output').waitFor();assert.equal(await page.locator('.variance-detail').count(),0);assert.match(await page.locator('.variance-no-output').innerText(),/خروجی قابل قبول یا بسته‌بندی/);
  assert.match(await page.getByRole('link',{name:'باز کردن فرم ثبت تولید'}).getAttribute('href'),/view=forms/);
  await page.screenshot({path:`output/reports-apk4/rpt04-empty-${width}.png`,fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.goBack();await page.waitForURL(/wo=PACKED/);await page.locator('.variance-order').getByText('WO-PACKED',{exact:true}).waitFor();
  await page.reload();await page.locator('.variance-order').getByText('WO-PACKED',{exact:true}).waitFor();assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
test('late order response cannot overwrite a Back or shared-URL selection',{timeout:45000},async()=>{
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?wo=EMPTY');await page.locator('.variance-order').waitFor();
  assert.equal(await page.evaluate(()=>window.varianceCalls[0]),'EMPTY');
  await page.getByRole('combobox',{name:'دستور تولید',exact:true}).fill('WO-PACKED');await page.getByRole('listbox',{name:'دستورهای تولید'}).getByRole('option').click();
  await page.evaluate(()=>{history.back();});await page.waitForURL(/wo=EMPTY/);await page.waitForTimeout(250);assert.match(await page.locator('.variance-order').innerText(),/WO-EMPTY/);
 }finally{await browser.close();}
});
