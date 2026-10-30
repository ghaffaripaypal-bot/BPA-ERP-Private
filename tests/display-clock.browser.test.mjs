import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import fs from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
import {startDisplayClockFixture} from './fixtures/display-clock-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
test('actual shared header/report clock renders Tehran at 1440/390 with device skew; XLSX preserves captured server stamp',{timeout:180000},async()=>{
 const server=await startDisplayClockFixture(),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  await fs.mkdir('output/display-clock94/screenshots',{recursive:true});
  for(const timezoneId of ['UTC','Europe/Berlin','Asia/Tehran'])for(const width of [1440,390])for(const skew of [-8*3600000,9*3600000]){
   const page=await browser.newPage({viewport:{width,height:950},timezoneId,acceptDownloads:true}),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
   await page.goto(server.url+'/tests/fixtures/display-clock.html?report=performance&skew='+skew,{waitUntil:'domcontentloaded',timeout:60000});
   const metadata=page.locator('.report-updated [data-clock-status]');await metadata.waitFor();
   await page.locator('.top-date [data-clock-status="fresh"]').waitFor({state:'attached'});assert.doesNotMatch(await page.locator('.report-updated').innerText(),/همگام با پاسخ سرور/);
   assert.match(await page.locator('.top-date b').innerText(),/سه‌شنبه ۵ آبان ۱۴۰۵/);assert.match(await page.locator('.top-date time').innerText(),/^۰۰:۰۰:/);
   const stamp=page.locator('.report-updated bdi');assert.match(await stamp.innerText(),/^۱۴۰۵\/۰۸\/۰۵ ۰۰:۰۰:/);assert.equal(await stamp.getAttribute('dir'),'ltr');assert.equal(await stamp.evaluate(el=>getComputedStyle(el).unicodeBidi),'isolate');
   assert.equal(await metadata.getAttribute('data-clock-source'),'http-date');assert.equal(await metadata.getAttribute('data-clock-status'),'fresh');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.match(await page.locator('.top-date').evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
   const saved=await stamp.innerText(),quality=await metadata.evaluate(el=>el.outerHTML);
   await page.evaluate(()=>{window.clockFixture.clock.markUncertain('offline');});await page.locator('.top-date [data-clock-status="stale"]').waitFor();assert.equal(await stamp.innerText(),saved);assert.equal(await metadata.evaluate(el=>el.outerHTML),quality);
   if(timezoneId==='UTC'&&width===390){const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();const file=await download;const book=XLSX.readFile(await file.path());const rows=XLSX.utils.sheet_to_json(book.Sheets['دامنه گزارش'],{header:1});const cell=rows.find(row=>row[0]==='زمان دریافت')[1];const device=await page.evaluate(()=>new window.clockFixture.nativeDate(Date.now()).toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}));assert.equal(cell,saved);assert.notEqual(cell,device);}
   await page.screenshot({path:'output/display-clock94/screenshots/'+timezoneId.replace('/','-')+'-'+width+'-'+(skew<0?'behind':'ahead')+'.png',fullPage:true});
   await page.evaluate(()=>{window.clockFixture.fail=true;});await page.getByRole('button',{name:'تازه‌سازی گزارش',exact:true}).click();await page.getByText('خطای منبع آزمایشی',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.clockFixture.calls.length),2);assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();await server.close();}
});
