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
  let job=null,statusReads=0,availability='available';
  await page.route('**/api/admin/backups**',route=>{
   if(route.request().method()==='POST'){
    const body=route.request().postDataJSON();writes.push(body);
    job={id:body.requestId,state:'running'};return route.fulfill({status:202,json:{job}});
   }
   if(new URL(route.request().url()).searchParams.has('manual-status')){
    if(job&&++statusReads>1)job={...job,...(width===1440?{state:'verified'}:{state:'failed',code:'NO_SPACE'})};
    return route.fulfill({json:{job}});
   }
   metadata.push(new URL(route.request().url()).searchParams.get('catalog'));
   return route.fulfill({json:{canRequestManual:true,manualServiceReady:true,manualDriveConfigured:true,history:[{id:'LEGACY',fileName:'backups/daily/legacy.json'}],fullHistory:availability==='available'?[{id:'ARCHIVE',kind:'daily',fileName:'full/production/daily-fixture.bpaenc',bytes:1234,createdAt:'2026-11-19T00:00:00Z',downloadAvailable:true}]:[],catalogError:availability==='unavailable'?'بررسی فایل‌ها انجام نشد؛ دوباره تلاش کنید.':'',health:{status:'healthy',lastSuccess:'2026-11-19T00:00:00Z',lastFailure:'',message:'پشتیبان اصلی تأیید شده است.'}}});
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
  assert.match(body,/سه پشتیبان موفق روزانهٔ آخر/);
  assert.match(await page.getByRole('status').first().innerText(),/پشتیبان اصلی تأیید شده/);
  const restore=page.locator('details').filter({hasText:'بازیابی از فایل JSON'});
  assert.equal(await restore.getAttribute('open'),null);
  await restore.locator('summary').click();
  assert.equal(await restore.getByRole('button',{name:/پشتیبان‌گیری از وضعیت فعلی/}).isEnabled(),true);
  assert.equal(await restore.getByRole('button',{name:'بازیابی فایل انتخاب‌شده'}).isEnabled(),false);
  const cards=await restore.locator('article').evaluateAll(elements=>elements.map(card=>({
   top:card.getBoundingClientRect().top,
   width:card.getBoundingClientRect().width,
   content:card.firstElementChild.getBoundingClientRect().width,
   inner:card.clientWidth-parseFloat(getComputedStyle(card).paddingInlineStart)-parseFloat(getComputedStyle(card).paddingInlineEnd),
   columns:getComputedStyle(card).gridTemplateColumns,
  })));
  assert.equal(cards.length,3);
  assert.ok(cards.every(card=>card.content>=card.inner-2),'card content uses the available width: '+JSON.stringify(cards));
  if(width===1440)assert.ok(cards.every(card=>Math.abs(card.top-cards[0].top)<2),'desktop actions are aligned on one row');
  else assert.ok(cards[0].top<cards[1].top&&cards[1].top<cards[2].top,'mobile actions stack in reading order');
  const file=restore.getByLabel('انتخاب فایل JSON');
  assert.equal(await file.evaluate(input=>getComputedStyle(input).display),'block');
  await file.focus();
  assert.equal(await file.evaluate(input=>document.activeElement===input),true);
  const filename='local-recovery-fixture-'+('X'.repeat(150))+'.json';
  await file.setInputFiles({name:filename,mimeType:'application/json',buffer:Buffer.from(JSON.stringify({system:'BPA ERP',format:'bpa-backup-v1'}))});
  await restore.getByText(filename,{exact:true}).waitFor();
  assert.equal(await restore.getByRole('button',{name:'بازیابی فایل انتخاب‌شده'}).isEnabled(),false);
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  const manual=page.getByRole('button',{name:'تهیهٔ پشتیبان کامل دستی'});
  await manual.click();
  await page.getByText('در حال تهیه و بررسی پشتیبان…',{exact:true}).waitFor();
  assert.equal(await manual.isDisabled(),true);
  await page.getByText(width===1440?'آخرین پشتیبان دستی بازخوانی و تأیید شد.':'فضای کافی برای تهیه یا ذخیرهٔ بکاپ وجود ندارد.',{exact:true}).waitFor();
  assert.equal(writes.length,1);assert.equal(writes[0].action,'manual-full');assert.ok(writes[0].requestId);
  const refresh=page.getByRole('button',{name:/به‌روزرسانی/});
  availability='empty';
  await refresh.click();
  await page.getByText('پشتیبان قابل بازیابی برای نمایش پیدا نشد.',{exact:true}).waitFor();
  availability='unavailable';
  await refresh.click();
  await page.getByText('دسترسی به فایل‌های پشتیبان تأیید نشد.',{exact:true}).waitFor();
  assert.equal(writes.length,1);
  await page.close();
 }
});
