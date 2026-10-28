import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
let base=process.env.BPA_REPORT_PREVIEW||'';
let ownedServer;
test.before(async()=>{if(!base){ownedServer=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});base=ownedServer.url;}});
test.after(async()=>{await ownedServer?.close();});
if(base&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');
const output=new URL('../output/daily-report-mobile-unread/',import.meta.url);await mkdir(output,{recursive:true});
test('long mobile inbox reveals selected report immediately and keeps author-specific unread and draft when returning',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager&longlist');
  const first=page.locator('.dr-report-list>button').first(),second=page.locator('.dr-report-list>button').nth(1);
  await first.waitFor();await first.click();await page.locator('.dr-report-body').waitFor();
  const bounds=await page.locator('.dr-viewer').boundingBox();assert.ok(bounds&&bounds.y>=0&&bounds.y<900,'selected report must be in the mobile viewport, not after 30 names');
  await page.getByText('پاسخ تازهٔ خانم عزیزی',{exact:true}).waitFor();
  await page.locator('.dr-thread-message').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('.dr-report-list>button')?.textContent?.includes('خوانده‌نشده')===false);
  assert.match(await second.innerText(),/۱ پاسخ خوانده‌نشده/);
  await page.locator('textarea[name=reportReply]').fill('پیش‌نویس پاسخ محفوظ بماند');
  if(width===390){await page.getByRole('button',{name:'بازگشت به فهرست گزارش‌ها',exact:true}).click();assert.equal(await first.isVisible(),true);await first.click();assert.equal(await page.locator('.dr-viewer').isVisible(),true);assert.equal(await page.locator('textarea[name=reportReply]').inputValue(),'پیش‌نویس پاسخ محفوظ بماند');}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:fileURLToPath(new URL('selected-'+width+'.png',output)),fullPage:true});
  await page.locator('textarea[name=reportReply]').fill('');
  if(width===390){await page.getByRole('button',{name:'بازگشت به فهرست گزارش‌ها',exact:true}).click();await page.evaluate(()=>{window.addHiddenReply();document.querySelector('.dr-discussion>header button').click();});await page.waitForFunction(()=>document.querySelector('.dr-thread-messages')?.textContent?.includes('پاسخ هنگام بسته بودن گفتگو'));await page.waitForTimeout(700);assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('daily-read-ids')).includes('hidden-new')),false,'hidden thread must not acknowledge messages');}
  await page.reload();await first.waitFor();assert.doesNotMatch(await first.innerText(),/پاسخ خوانده‌نشده/);assert.match(await second.innerText(),/۱ پاسخ خوانده‌نشده/);
  assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});


test('background report discussion does not acknowledge until the document becomes visible',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager&longlist');await page.locator('.dr-report-list>button').first().waitFor();
  await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));
  await page.locator('.dr-report-list>button').first().click();await page.locator('.dr-thread-message').waitFor();await page.locator('.dr-thread-message').scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);assert.equal(await page.evaluate(()=>sessionStorage.getItem('daily-read-ids')),null);
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));});
  await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('daily-read-ids')||'[]').length===1);
  await page.close();
 }finally{await browser.close();}
});


test('a visible portion of a very tall peer report message is acknowledged',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager&longlist&tallmessage');await page.locator('.dr-report-list>button').first().click();await page.locator('.dr-thread-message').waitFor();await page.locator('.dr-thread-messages').scrollIntoViewIfNeeded();
  assert.ok((await page.locator('.dr-thread-message').boundingBox()).height>360*4);
  await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('daily-read-ids')||'[]').length===1,{},{timeout:1800});
  await page.close();
 }finally{await browser.close();}
});


test('notification focus is consumed once and unread refresh preserves a different selected report, draft and mobile back',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager&longlist&focus');
  await page.locator('.dr-viewer h2').waitFor();assert.match(await page.locator('.dr-viewer h2').innerText(),/پیگیری مونتاژ/);
  if(width===390)await page.getByRole('button',{name:'بازگشت به فهرست گزارش‌ها',exact:true}).click();
  await page.locator('.dr-report-list>button').nth(1).click();assert.match(await page.locator('.dr-viewer h2').innerText(),/جمع‌بندی بازرسی/);
  await page.locator('textarea[name=reportReply]').fill('پیش‌نویس گزارش دوم پس از اعلان اول');
  await page.locator('.dr-thread-message').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('daily-read-ids')||'[]').some(id=>id.includes('DWR-test-1-')));
  await page.waitForTimeout(300);
  assert.match(await page.locator('.dr-viewer h2').innerText(),/جمع‌بندی بازرسی/,'read callback must not reapply old notification focus');
  assert.equal(await page.locator('textarea[name=reportReply]').inputValue(),'پیش‌نویس گزارش دوم پس از اعلان اول');
  if(width===390)await page.getByRole('button',{name:'بازگشت به فهرست گزارش‌ها',exact:true}).click();
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForTimeout(300);
  assert.match(await page.locator('.dr-report-list>button.active').innerText(),/خانم کریمی/);
  assert.equal(await page.locator('.dr-viewer').isVisible(),width!==390,'unread poll must not reopen mobile detail after back');
  if(width===390)await page.locator('.dr-report-list>button').nth(1).click();
  assert.equal(await page.locator('textarea[name=reportReply]').inputValue(),'پیش‌نویس گزارش دوم پس از اعلان اول');
  await page.locator('textarea[name=reportReply]').fill('');await page.close();
 }}finally{await browser.close();}
});
