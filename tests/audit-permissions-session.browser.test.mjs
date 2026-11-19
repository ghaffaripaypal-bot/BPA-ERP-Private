import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('approval and leave controls follow capability and login explains the real idle session',{timeout:120000},async t=>{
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
  assert.match(await page.locator('.login-card').innerText(),/سه ساعت بی‌فعالیتی/);
  await page.goto(server.url+'/tests/fixtures/active-sessions.html',{waitUntil:'networkidle'});
  assert.match(await page.locator('[data-active-sessions]').innerText(),/سه ساعت بی‌فعالیتی/);
  assert.deepEqual(errors,[]);await page.close();
 }
});
