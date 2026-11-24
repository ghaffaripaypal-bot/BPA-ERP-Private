import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root=fileURLToPath(new URL('../',import.meta.url));
test('Push preferences recover a lost device id, reuse healthy consent and distinguish local display from network delivery',{timeout:180000},async t=>{
 const vite=await startPushFixtureServer();t.after(()=>vite.close());
 const url=vite.url+'/tests/fixtures/push-preferences.html';
 await mkdir(new URL('../output/push-recovery/',import.meta.url),{recursive:true});
 for(const channel of ['chrome','msedge']){const browser=await chromium.launch({channel,headless:true});try{for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:900}});const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>localStorage.setItem('bpa:push:owner','local-user'));
  await page.goto(url+'?preSubscribed&granted',{waitUntil:'commit'});
  await page.getByRole('heading',{name:'اعلان‌های پس‌زمینه',exact:true}).waitFor({timeout:90000});await page.getByText('اعلان روی این دستگاه فعال است.',{exact:true}).waitFor({timeout:5000}).catch(async()=>{throw Error(JSON.stringify(await page.evaluate(()=>({text:document.body.innerText,owner:localStorage.getItem('bpa:push:owner'),updates:window.workerUpdates,posted:window.postedSubscriptions,permission:Notification.permission}))));});
  assert.equal(await page.evaluate(()=>localStorage.getItem('bpa:push:device:local-user')),'local-device');
  assert.equal(await page.evaluate(()=>window.permissionRequests),0);assert.equal(await page.evaluate(()=>window.subscribeCalls),0);assert.equal(await page.evaluate(()=>window.unsubscribed),false);
  assert.equal(await page.evaluate(()=>window.workerUpdates),1,'owned granted recovery checks for the latest Push worker without prompting');
  await page.getByRole('button',{name:'آزمون نمایش اعلان',exact:true}).click();
  await page.getByText('آزمون نمایش محلی اجرا شد؛ دریافت Push از سرور هنوز تأیید نشده است.',{exact:true}).waitFor();
  const display=await page.evaluate(()=>window.displayTests);assert.equal(display.length,1);assert.equal(display[0].options.dir,'rtl');assert.match(display[0].options.body,/آزمون محلی/);
  assert.equal(await page.evaluate(()=>window.postedSubscriptions),1,'local display does not call a server push API');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
  await page.screenshot({path:root+`output/push-recovery/${channel}-${width}.png`,fullPage:true});await context.close();
 }}finally{await browser.close();}}
});
test('a denied browser and a disabled server show distinct confirmed states',async t=>{
 const vite=await startPushFixtureServer();t.after(()=>vite.close());
 const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
 for(const [query,message] of [['denied','اجازهٔ اعلان در مرورگر بسته است؛ از تنظیمات مرورگر بازش کنید.'],['mode=admin-off','اعلان پس‌زمینه هنوز توسط مدیر فعال نشده است.']]){
  const page=await browser.newPage();
  await page.goto(vite.url+'/tests/fixtures/push-preferences.html?'+query);
  await page.getByText(message,{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'فعال‌کردن روی این دستگاه',exact:true}).isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.permissionRequests),0);
  await page.close();
 }
});

test('Push activation and loading time out visibly and recover their controls',{timeout:120000},async t=>{
 const vite=await startPushFixtureServer();t.after(()=>vite.close());
 const url=vite.url+'/tests/fixtures/push-preferences.html';
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const mode of ['ready-timeout','subscribe-timeout','fetch-timeout','load-timeout','update-timeout']){
  const context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage();await page.clock.install();if(mode==='update-timeout')await page.addInitScript(()=>localStorage.setItem('bpa:push:owner','local-user'));await page.goto(url+'?mode='+mode+(mode==='update-timeout'?'&preSubscribed&granted':''),{waitUntil:'commit'});await page.getByRole('heading',{name:'اعلان‌های پس‌زمینه',exact:true}).waitFor({timeout:90000});
  if(mode==='update-timeout')await page.waitForFunction(()=>window.workerUpdates===1);
  else if(mode!=='load-timeout'){await page.getByRole('button',{name:'فعال‌کردن روی این دستگاه',exact:true}).click();await page.waitForFunction(()=>window.permissionRequests===1);}
  await page.clock.fastForward(20000);await page.getByText(/زمان انتظار.*دوباره تلاش/).waitFor({timeout:3000});
  const enable=page.getByRole('button',{name:'فعال‌کردن روی این دستگاه',exact:true});if(mode!=='load-timeout')assert.equal(await enable.isDisabled(),false);
  assert.equal(await page.getByText('در حال دریافت تنظیمات اعلان…',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>window.postedSubscriptions),0);
  await page.evaluate(()=>{window.fixtureMode='';});
  if(mode!=='load-timeout'){await enable.click();await page.getByText('اعلان این دستگاه فعال شد.',{exact:true}).waitFor({timeout:5000});}
  else{assert.equal(await page.getByText('اعلان پس‌زمینه هنوز توسط مدیر فعال نشده است.',{exact:true}).count(),0);assert.equal(await page.getByRole('checkbox').count(),0);await page.getByRole('button',{name:'دریافت دوبارهٔ تنظیمات',exact:true}).click();await enable.waitFor({state:'visible'});assert.equal(await enable.isDisabled(),false);}
  await context.close();
 }}finally{await browser.close();}
});
test('explicit enable preserves an existing subscription on save failure and account changes never adopt it silently',{timeout:60000},async t=>{
 const vite=await startPushFixtureServer();t.after(()=>vite.close());
 const url=vite.url+'/tests/fixtures/push-preferences.html';
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.addInitScript(()=>localStorage.setItem('bpa:push:owner','local-user'));await page.goto(url+'?preSubscribed&granted&mode=save-failure');
  await page.getByText('خطای آزمایشی ذخیره',{exact:true}).waitFor({timeout:5000});await page.getByRole('button',{name:'فعال‌کردن روی این دستگاه',exact:true}).click();await page.getByText('خطای آزمایشی ذخیره',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.unsubscribed),false);assert.equal(await page.evaluate(()=>window.subscribeCalls),0);assert.equal(await page.evaluate(()=>window.permissionRequests),0);
  for(const owner of ['', 'other-user']){const context=await browser.newContext(),p=await context.newPage();await p.addInitScript(value=>{if(value)localStorage.setItem('bpa:push:owner',value);},owner);await p.goto(url+'?preSubscribed&granted');await p.waitForFunction(()=>window.unsubscribed===true,{timeout:5000});assert.equal(await p.evaluate(()=>window.permissionRequests),0);assert.equal(await p.evaluate(()=>window.postedSubscriptions),0);await context.close();}
 }finally{await browser.close();}
});
