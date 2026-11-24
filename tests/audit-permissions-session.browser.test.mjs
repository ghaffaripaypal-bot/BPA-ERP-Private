import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('approval and leave controls follow capability and login explains the persistent browser session',{timeout:120000},async t=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:'msedge'});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const allowed of [false,true]){
   await page.goto(server.url+'/tests/fixtures/daily-work-reports.html?manager'+(allowed?'':'&noApprove'),{waitUntil:'networkidle'});
   await page.locator('.dr-report-list button').first().click();
   await page.locator('.dr-report-body').waitFor();
   assert.equal(await page.getByRole('button',{name:'تأیید بررسی و ارسال پاسخ',exact:true}).count(),allowed?1:0);
  }
  await page.goto(server.url+'/tests/fixtures/payroll-leave.html?leaveOnly&readonly',{waitUntil:'networkidle'});
  await page.locator('#payroll-leave-form').waitFor();
  assert.equal(await page.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true,includeHidden:true}).count(),0);
  await page.goto(server.url+'/tests/fixtures/payroll-leave.html?leaveOnly',{waitUntil:'networkidle'});
  assert.equal(await page.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).count(),1);
  await page.goto(server.url+'/tests/fixtures/release-02220-auth.html',{waitUntil:'networkidle'});
  assert.match(await page.locator('.login-card').innerText(),/خروج از دستگاه‌های مشترک/);
  await page.goto(server.url+'/tests/fixtures/active-sessions.html',{waitUntil:'networkidle'});
  assert.match(await page.locator('[data-active-sessions]').innerText(),/۴۰۰ روز/);
  assert.deepEqual(errors,[]);await page.close();
 }
});

test('the app stays signed in during transport failure and idle time; stale-tab 401 never signs out the shared browser cookie',{timeout:90000},async t=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:'msedge'});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.clock.install({time:new Date('2026-11-24T08:00:00Z')});
  await page.goto(server.url+'/tests/fixtures/session-startup.html?persistent=1');
  await page.locator('.app-shell').waitFor();
  await page.waitForFunction(()=>document.body.dataset.sessionActivityRequests==='1');
  assert.equal(await page.locator('body').getAttribute('data-session-audience'),'SESSION-BROWSER-FIXTURE');
  await page.clock.fastForward(3*60*60*1000+1000);
  await page.waitForFunction(()=>Number(document.body.dataset.sessionActivityRequests)>=2);
  assert.equal(await page.locator('.app-shell').count(),1);
  await page.evaluate(()=>{document.body.dataset.sessionActivityStatus='401';});
  await page.clock.fastForward(6*60*1000);
  await page.locator('.login-card').waitFor();
  await page.getByText(/نشست ورود پایان یافته یا بسته شده است/).waitFor();
  assert.equal(await page.locator('body').getAttribute('data-session-logout-requests'),null);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
});
