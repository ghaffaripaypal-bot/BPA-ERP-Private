import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
let base=process.env.BPA_PREVIEW_ORIGIN||'';
let ownedServer;
test.before(async()=>{if(!base){ownedServer=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});base=ownedServer.url;}});
test.after(async()=>{await ownedServer?.close();});
if(base&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');
test('chat keeps application frame, uses compact panes and inherits site colors',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto(base+'/tests/fixtures/chat-redesign.html');await page.locator('.chat-layout').waitFor();
 assert.equal(await page.locator('.chat-fullscreen').count(),0);assert.ok((await page.locator('.chat-list').boundingBox()).width<=300);
 await page.getByRole('button',{name:/همکار تولید/}).click();await page.locator('.chat-compose textarea').waitFor();
 assert.ok((await page.locator('.chat-room>header').boundingBox()).height<=64);assert.ok((await page.locator('.chat-compose').boundingBox()).y+(await page.locator('.chat-compose').boundingBox()).height<=1000);
 const colors=await page.evaluate(()=>{
  const host=document.querySelector('.chat-minimal')||document.querySelector('.chat-layout')||document.body;
  const probe=document.createElement('span');
  host.appendChild(probe);
  probe.style.color='var(--green)';
  const site=getComputedStyle(probe).color;
  probe.style.color='var(--chat-accent)';
  const chat=getComputedStyle(probe).color;
  probe.remove();
  return {site,chat};
 });
 assert.ok(colors.site);
 assert.equal(colors.chat,colors.site);
 await page.evaluate(()=>document.documentElement.dataset.bpaTheme='dark');assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.chat-room')).backgroundColor),await page.evaluate(()=>getComputedStyle(document.body).backgroundColor));
 }finally{await browser.close();}
});

test('manager reviews without scoring and sends first answer together; staff can reply in the same report',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager');await page.getByRole('button',{name:/خانم عزیزی.*پیگیری مونتاژ/}).click();
  assert.match(await page.locator('.dr-discussion').innerText(),/پس از بررسی/);assert.equal(await page.locator('[name=reportReply]').count(),0);
  assert.equal(await page.locator('.dr-score input[type=radio]').count(),0);await page.locator('[name=reviewReply]').fill('گزارش خوب بود؛ نتیجهٔ تأمین را پیگیری کنید.');await page.getByRole('button',{name:'تأیید بررسی و ارسال پاسخ',exact:true}).click();
  await page.locator('.dr-thread-message').waitFor();assert.match(await page.locator('.dr-thread-messages').innerText(),/گزارش خوب بود/);assert.equal(await page.evaluate(()=>window.lastPayload.action),'approve');assert.equal(await page.evaluate(()=>('scoreBand' in window.lastPayload)||('score' in window.lastPayload)),false);assert.equal(await page.locator('.dr-score input[type=radio]').count(),0);assert.equal(await page.locator('[name=reviewReply]').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.close();
 }
 const page=await browser.newPage({viewport:{width:390,height:844}});await page.goto(base+'/tests/fixtures/daily-work-reports.html?reviewed');await page.locator('.dr-thread-message').waitFor();await page.getByLabel('پاسخ به گزارش',{exact:true}).fill('پیگیری انجام شد و فردا تحویل می‌شود.');await page.getByRole('button',{name:'ارسال پاسخ',exact:true}).click();await page.getByText('پیگیری انجام شد و فردا تحویل می‌شود.',{exact:true}).waitFor();assert.equal(await page.locator('form form').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }finally{await browser.close();}
});

test('daily report filters fit one compact desktop row and stay usable on mobile',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,1024,390,320]){const page=await browser.newPage({viewport:{width,height:900}});await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager');await page.locator('.dr-report-filters').waitFor();
 if(width>1280){assert.ok((await page.locator('.dr-report-filters').boundingBox()).height<=125);assert.ok((await page.locator('.dr-report-filters').boundingBox()).y<=230);}
 await page.screenshot({path:`output/daily-report-compact-default-${width}.png`});await page.getByRole('combobox',{name:'محدودهٔ تاریخ',exact:true}).selectOption('range');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.ok((await page.getByRole('button',{name:'اعمال فیلتر',exact:true}).boundingBox()).height>=44);await page.screenshot({path:`output/daily-report-compact-${width}.png`});await page.close();}}finally{await browser.close();}
});

test('a legacy zero score is readonly and can open discussion without being changed',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager&focus&legacy');await page.locator('[name=reviewReply]').waitFor();assert.equal(await page.locator('.dr-score input[type=radio]').count(),0);await page.locator('[name=reviewReply]').fill('پیگیری گزارش قبلی');await page.getByRole('button',{name:'تأیید بررسی و ارسال پاسخ',exact:true}).click();await page.getByLabel('پاسخ به گزارش',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>('score' in window.lastPayload)),false);assert.equal(await page.locator('.dr-score form,.dr-score input[type=radio],[name=reviewReply]').count(),0);
 }finally{await browser.close();}
});

test('chat composer stays usable on short desktop and mobile in both site themes',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const viewport of [{width:1366,height:768},{width:390,height:844}]){
  const page=await browser.newPage({viewport}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/tests/fixtures/chat-redesign.html');await page.getByRole('button',{name:/همکار تولید/}).click();
  await page.getByLabel('متن پیام',{exact:true}).fill('پیام آزمایشی محلی');await page.getByRole('button',{name:'ارسال پیام',exact:true}).click();await page.getByText('پیام آزمایشی محلی',{exact:true}).waitFor();
  for(const theme of ['light','dark']){await page.evaluate(t=>document.documentElement.dataset.bpaTheme=t,theme);const box=await page.locator('.chat-compose').boundingBox();assert.ok(box.y+box.height<=viewport.height+1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`output/chat-${viewport.width}-${theme}.png`});}
  if(viewport.width<760){await page.getByRole('button',{name:'بازگشت به فهرست گفت‌وگوها'}).click();await page.getByRole('button',{name:/همکار تولید/}).waitFor();}
  assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});


test('notification approval stays selected, pagination preserves draft, refresh retains access to gap messages',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.goto(base+'/tests/fixtures/daily-work-reports.html?manager&focus&more');await page.getByRole('button',{name:'تأیید بررسی و ارسال پاسخ',exact:true}).click();await page.getByLabel('پاسخ به گزارش',{exact:true}).waitFor({timeout:3000});
 await page.getByLabel('پاسخ به گزارش',{exact:true}).fill('پاسخ ذخیره‌نشده');await page.getByRole('button',{name:'دریافت گزارش‌های بیشتر'}).click();assert.equal(await page.getByLabel('پاسخ به گزارش',{exact:true}).inputValue(),'پاسخ ذخیره‌نشده');assert.equal(await page.locator('.dr-report-list>button:has(.dr-avatar)').count(),3,'overlapping pages must not duplicate existing report cards');
 await page.goto(base+'/tests/fixtures/daily-work-reports.html?reviewed');await page.locator('.dr-thread-message').waitFor();await page.evaluate(()=>window.addThreadMessages(60));await page.getByRole('button',{name:'تازه‌سازی گفتگو'}).click();await page.getByRole('button',{name:'پاسخ‌های قدیمی‌تر'}).waitFor({timeout:3000});await page.getByRole('button',{name:'پاسخ‌های قدیمی‌تر'}).click();await page.getByText('پاسخ میانی 0',{exact:true}).waitFor();assert.equal(await page.locator('.dr-thread-message').count(),61);
 }finally{await browser.close();}
});
