import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const output=fileURLToPath(new URL('../docs/releases/0.22.5/evidence/',import.meta.url));await mkdir(output,{recursive:true});
for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]])test(`advance recipient versus recorder ${name}`,async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:63337/tests/fixtures/payroll-leave.html?tab=advances&recorderCases');
  const history=page.locator('.payroll-advance-history'),search=page.getByRole('searchbox',{name:'جست‌وجو در دفتر مساعده‌ها'}),scope=page.getByRole('combobox',{name:'جست‌وجو بر اساس'});
  await search.waitFor();assert.equal(await history.locator('tbody tr').count(),22);
  for(const query of ['فاطمه رستمی','فاطمه','رستمی','رستمی فاطمه','فاطمه‌رستمي']){
   await search.fill(query);await history.getByText('MS-RECORDER-0',{exact:true}).waitFor();assert.equal(await history.locator('tbody tr').count(),2,query);
  }
  await search.fill('فاطمه رستمی');await search.press('Enter');assert.equal(await page.locator('#last-payload').innerText(),'');
  assert.equal(await history.locator('tbody tr td[data-label="پرسنل"]').count(),2);
  await history.scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:output+`/recipient-${name}.png`,fullPage:true});
  await scope.selectOption('recorder');assert.equal(await history.locator('tbody tr').count(),22);
  await scope.selectOption('personnel');assert.equal(await history.locator('tbody tr').count(),2);
  await search.fill('۱۲۳');assert.equal(await history.locator('tbody tr').count(),2);
  await search.fill('داده ساختگی');await history.getByText('مساعده‌ای با این جست‌وجو پیدا نشد.').waitFor();
  await search.fill('');assert.equal(await history.locator('tbody tr').count(),22);
  await search.fill('نفر دو');assert.equal(await history.locator('tbody tr').count(),20);
  await scope.selectOption('recorder');await history.getByText('مساعده‌ای با این جست‌وجو پیدا نشد.').waitFor();
  assert.deepEqual(errors,[]);assert.equal(await page.locator('#last-payload').innerText(),'');
 }finally{await browser.close();}
});
