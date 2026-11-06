import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

test('backup UI separates automatic Liara and explicit manual Drive, preserving primary health on auth failure',async t=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:'msedge'});t.after(()=>browser.close());
 await mkdir('output/backup-daily-20261106/ui',{recursive:true});const evidence=[];
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),writes=[],errors=[];let success=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/admin/backups**',async route=>{
   if(route.request().method()==='POST'){
    writes.push(route.request().postDataJSON());
    return success?route.fulfill({json:{verified:true,message:'کپی دستی Google Drive تأیید شد.'}}):route.fulfill({status:503,json:{error:'اتصال Google Drive منقضی یا لغو شده است؛ پشتیبان اصلی تغییر نکرد.'}});
   }
   return route.fulfill({json:{manualDriveConfigured:true,history:[],fullHistory:[{id:'COPY1',kind:'daily',fileName:'full/production/daily-copy.bpaenc',bytes:1234,createdAt:'2026-11-06T00:00:00Z',tableCount:188,recordCount:51608,downloadAvailable:true}],health:{status:'healthy',lastSuccess:'2026-11-06T00:00:00Z',lastFailure:'',message:'پشتیبان اصلی تأیید شده است.'}}});
  });
  await page.route('**/api/admin/system-maintenance**',r=>r.fulfill({json:{counts:[]}}));
  await page.goto(server.url+'/tests/fixtures/backup-catalog-copy.html?can-record=1',{waitUntil:'networkidle'});
  const copy=page.getByRole('button',{name:'کپی دستی در Google Drive',exact:true});await copy.waitFor();
  assert.deepEqual(writes,[]);assert.match(await page.locator('body').innerText(),/Google Drive در اجرای خودکار استفاده نمی‌شود/);
  assert.equal(await page.getByRole('link',{name:'دانلود رمزگذاری‌شده',exact:true}).count(),1);
  await copy.click();await page.getByText('اتصال Google Drive منقضی یا لغو شده است؛ پشتیبان اصلی تغییر نکرد.',{exact:true}).first().waitFor();
  assert.match(await page.getByRole('status').first().innerText(),/پشتیبان اصلی تأیید شده/);assert.deepEqual(writes,[{action:'copy-drive',id:'COPY1'}]);
  success=true;await copy.click();await page.getByText('کپی دستی Google Drive تأیید شد.',{exact:true}).waitFor();
  assert.equal(writes.length,2);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.screenshot({path:`output/backup-daily-20261106/ui/manual-drive-${width}.png`,fullPage:true});evidence.push({width,errors,explicitCopies:writes.length,automaticCopies:0});await page.close();
 }
 await writeFile('output/backup-daily-20261106/ui/proof.json',JSON.stringify(evidence,null,2));
});
