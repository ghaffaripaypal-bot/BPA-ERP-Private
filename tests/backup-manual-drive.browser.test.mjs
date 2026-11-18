import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('backup UI shows recent Liara archives while keeping controlled local JSON restore',async t=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:'msedge'});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),writes=[],errors=[],metadata=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/admin/backups**',route=>{
   if(route.request().method()==='POST')writes.push(route.request().postDataJSON());
   metadata.push(new URL(route.request().url()).searchParams.get('catalog'));
   return route.fulfill({json:{manualDriveConfigured:true,history:[{id:'LEGACY',fileName:'backups/daily/legacy.json'}],fullHistory:[{id:'ARCHIVE',kind:'daily',fileName:'full/production/daily-fixture.bpaenc',bytes:1234,createdAt:'2026-11-19T00:00:00Z',downloadAvailable:true}],health:{status:'healthy',lastSuccess:'2026-11-19T00:00:00Z',lastFailure:'',message:'پشتیبان اصلی تأیید شده است.'}}});
  });
  let maintenanceCalls=0;
  await page.route('**/api/admin/system-maintenance**',r=>{maintenanceCalls++;return r.fulfill({status:403,json:{error:'دسترسی عملیات مدیریتی فعال نیست.'}});});
  await page.goto(server.url+'/tests/fixtures/backup-catalog-copy.html?can-record=1',{waitUntil:'networkidle'});
  await page.getByRole('link',{name:'دانلود رمزگذاری‌شده',exact:true}).waitFor();
  assert.deepEqual(metadata,['liara-recent']);
  assert.deepEqual(writes,[]);
  assert.equal(maintenanceCalls,0);
  const body=await page.locator('body').innerText();
  assert.doesNotMatch(body,/Google Drive|legacy\.json/);
  assert.match(body,/لیارا · ۳ روز اخیر/);
  assert.match(await page.getByRole('status').first().innerText(),/پشتیبان اصلی تأیید شده/);
  const restore=page.locator('details').filter({hasText:'بازیابی از فایل JSON'});
  assert.equal(await restore.getAttribute('open'),null);
  await restore.locator('summary').click();
  assert.equal(await restore.getByRole('button',{name:/پشتیبان‌گیری از وضعیت فعلی/}).isEnabled(),true);
  assert.equal(await restore.getByRole('button',{name:'بازیابی فایل انتخاب‌شده'}).isEnabled(),false);
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.close();
 }
});
