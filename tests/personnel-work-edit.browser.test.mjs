import test from 'node:test';import assert from 'node:assert/strict';import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
async function chooseWorkDate(page) {
 const date=page.getByRole('textbox',{name:'تاریخ کارکرد شمسی',exact:true});
 assert.equal(await date.isEditable(),false);
 await page.getByRole('button',{name:'باز کردن تقویم تاریخ کارکرد'}).click();
 const calendar=page.getByRole('dialog',{name:'تقویم تاریخ کارکرد'});
 await calendar.getByRole('button',{name:'فردا',exact:true}).click();
 const selected=await date.inputValue();
 return selected.replace(/[۰-۹]/g,digit=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
}
test('Rostami edits overtime with history and failed edits retain input, employees only record/view',{timeout:180000},async t=>{
 const server=await startPushFixtureServer();t.after(()=>server.close());const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());await mkdir('output/hr-hierarchy-02264',{recursive:true});
 for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await page.goto(server.url+'/tests/fixtures/personnel-work-edit.html?rostami',{waitUntil:'commit'});const edit=page.getByRole('button',{name:'ویرایش کارکرد',exact:true});await page.waitForFunction(()=>Array.isArray(window.__workWrites),undefined,{timeout:60000});await edit.waitFor({timeout:3000}).catch(async()=>{throw Error(JSON.stringify({errors,body:await page.locator('body').innerText()}));});await edit.click();const dialog=page.getByRole('dialog',{name:'ویرایش کارکرد'});await dialog.waitFor({timeout:5000});assert.equal(await dialog.getByLabel('شرح کار',{exact:true}).count(),1,await dialog.innerHTML());await dialog.getByLabel('شرح کار',{exact:true}).fill('شرح اصلاح‌شده توسط رستمی');await dialog.getByLabel('علت اصلاح',{exact:true}).fill('رفع مغایرت ثبت ساعت');await page.evaluate(()=>window.__rejectEdit=true);await dialog.getByRole('button',{name:'ذخیره با سابقه',exact:true}).click();await dialog.getByText('خطای آزمایشی اصلاح',{exact:true}).waitFor();assert.equal(await dialog.getByLabel('شرح کار',{exact:true}).inputValue(),'شرح اصلاح‌شده توسط رستمی');await page.evaluate(()=>window.__rejectEdit=false);await dialog.getByRole('button',{name:'ذخیره با سابقه',exact:true}).click();await dialog.waitFor({state:'detached'});const writes=await page.evaluate(()=>window.__workWrites);assert.equal(writes[0].action,'update-work');assert.equal(writes[0].expectedRevision,'revision-1');assert.equal(writes[0].personnelId,'TEAM');assert.equal(writes[1].reason,'رفع مغایرت ثبت ساعت');assert.equal(await page.getByRole('option',{name:'مأموریت کاری',exact:true}).count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:`output/hr-hierarchy-02264/work-rostami-${width}.png`,fullPage:true});await page.close();}
 const own=await browser.newPage();await own.goto(server.url+'/tests/fixtures/personnel-work-edit.html',{waitUntil:'commit'});await own.getByLabel('جست‌وجوی کارکرد',{exact:true}).waitFor();assert.equal(await own.getByRole('button',{name:'ویرایش کارکرد',exact:true}).count(),0);await own.close();
});
test('group overtime sends only checked people with one shared schedule',{timeout:90000},async t=>{
 const server=await startPushFixtureServer();
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(async()=>{await browser.close();await server.close();});
 const page=await browser.newPage({viewport:{width:390,height:950}});
 await page.goto(server.url+'/tests/fixtures/personnel-work-edit.html?rostami',{waitUntil:'commit'});
 await page.getByRole('checkbox',{name:'ثبت اضافه‌کاری گروهی'}).check();
 const submit=page.getByRole('button',{name:'ثبت کارکرد'});
 assert.equal(await submit.isEnabled(),false);
 await page.getByRole('checkbox',{name:/پرسنل مجاز تیم/}).check();
 const selectedDate=await chooseWorkDate(page);
 await page.getByLabel('ساعت شروع کارکرد').selectOption('16');
 await page.getByLabel('دقیقه شروع کارکرد').selectOption('30');
 await page.getByLabel('ساعت پایان کارکرد').selectOption('18');
 await page.getByLabel('دقیقه پایان کارکرد').selectOption('00');
 await page.getByLabel('شرح کار',{exact:true}).fill('شرح اضافه‌کاری گروهی');
 await submit.click();
 await page.getByText('درخواست اضافه‌کاری ۱ نفر ثبت شد.').waitFor();
 const writes=await page.evaluate(()=>window.__workWrites);
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'save-work-group');
 assert.match(selectedDate,/^\d{4}\/\d{2}\/\d{2}$/);assert.equal(writes[0].workDate,selectedDate);
 assert.deepEqual(writes[0].personnelIds,['TEAM']);
 assert.equal(writes[0].startTime,'16:30');
 assert.equal(writes[0].endTime,'18:00');
});
test('group overtime reuses the restored draft key after a lost response and clears it on confirmed save',{timeout:90000},async t=>{
 const server=await startPushFixtureServer();
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(async()=>{await browser.close();await server.close();});
 const page=await browser.newPage();
 await page.goto(server.url+'/tests/fixtures/personnel-work-edit.html?rostami&retry',{waitUntil:'commit'});
 const submit=page.getByRole('button',{name:'ثبت کارکرد'});
 const fill=async()=>{
  await page.getByRole('checkbox',{name:'ثبت اضافه‌کاری گروهی'}).check();
  await page.getByRole('checkbox',{name:/پرسنل مجاز تیم/}).check();
  await chooseWorkDate(page);
  await page.getByLabel('ساعت شروع کارکرد').selectOption('16');
  await page.getByLabel('دقیقه شروع کارکرد').selectOption('30');
  await page.getByLabel('ساعت پایان کارکرد').selectOption('18');
  await page.getByLabel('دقیقه پایان کارکرد').selectOption('00');
  await page.getByLabel('شرح کار',{exact:true}).fill('شرح اضافه‌کاری گروهی');
 };
 const committedKeys=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture-committed-work')||'[]'));
 await fill();await submit.click();
 await page.getByText('پاسخ آزمایشی پس از ثبت قطع شد').waitFor();
 const first=(await committedKeys())[0];
 assert.ok(first);
 await page.reload({waitUntil:'commit'});
 await page.getByText('پیش‌نویس این فرم برای حساب شما بازیابی شد؛ پیش از ثبت بررسی کنید.').waitFor();
 await page.waitForFunction(()=>document.querySelector('textarea[name="notes"]')?.value==='شرح اضافه‌کاری گروهی');
 assert.ok(await page.getByRole('checkbox',{name:/پرسنل مجاز تیم/}).isChecked());
 const changed=async(apply,restore)=>{
  await apply();await submit.click();
  await page.getByText(/نسبت به ثبت قبلی تغییر کرده است/).waitFor();
  assert.equal(await page.evaluate(()=>window.__workWrites.length),0);
  await restore();
 };
 const notes=page.getByLabel('شرح کار',{exact:true}),hour=page.getByLabel('ساعت شروع کارکرد'),person=page.getByRole('checkbox',{name:/پرسنل خود/});
 await changed(()=>notes.fill('شرح تغییرکرده'),()=>notes.fill('شرح اضافه‌کاری گروهی'));
 await changed(()=>hour.selectOption('17'),()=>hour.selectOption('16'));
 await changed(()=>person.check(),()=>person.uncheck());
 await submit.click();
 await page.getByText('درخواست اضافه‌کاری ۱ نفر ثبت شد.').waitFor();
 assert.deepEqual(await committedKeys(),[first],'restored draft must replay the committed key');
 await fill();await submit.click();
 await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('fixture-committed-work')).length===2);
 assert.notEqual((await committedKeys())[1],first,'new draft must have a new request key');
});

test('group overtime recovery verifies the committed receipt without a second POST',{timeout:90000},async t=>{
 const server=await startPushFixtureServer();
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(async()=>{await browser.close();await server.close();});
 const page=await browser.newPage();
 await page.goto(server.url+'/tests/fixtures/personnel-work-edit.html?rostami&retry',{waitUntil:'commit'});
 await page.getByRole('checkbox',{name:'ثبت اضافه‌کاری گروهی'}).check();
 await page.getByRole('checkbox',{name:/پرسنل مجاز تیم/}).check();
 await chooseWorkDate(page);
 await page.getByLabel('ساعت شروع کارکرد').selectOption('16');
 await page.getByLabel('دقیقه شروع کارکرد').selectOption('30');
 await page.getByLabel('ساعت پایان کارکرد').selectOption('18');
 await page.getByLabel('دقیقه پایان کارکرد').selectOption('00');
 await page.getByLabel('شرح کار',{exact:true}).fill('شرح اضافه‌کاری گروهی');
 await page.getByRole('button',{name:'ثبت کارکرد'}).click();
 await page.getByText('پاسخ آزمایشی پس از ثبت قطع شد').waitFor();
 await page.reload({waitUntil:'commit'});
 const recovery=page.getByRole('button',{name:'بررسی نتیجهٔ ثبت گروهی قبلی'});
 await recovery.waitFor();
 await page.getByRole('button',{name:'پاک کردن پیش‌نویس'}).click();
 assert.ok(await recovery.isVisible(),'clearing input cannot discard the unresolved shared attempt');
 await recovery.click();
 await page.getByText('درخواست اضافه‌کاری ۱ نفر ثبت شد.').waitFor();
 await recovery.waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>window.__workWrites.length),0);
 assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture-committed-work')).length),1);
});
for(const rejectMode of ['none','first','both'])test(`two open tabs share an outstanding group draft key (${rejectMode} rejected)`,{timeout:90000},async t=>{
 const server=await startPushFixtureServer(),browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(async()=>{await browser.close();await server.close();});
 const context=await browser.newContext(),pages=await Promise.all([context.newPage(),context.newPage()]);
 const url=server.url+'/tests/fixtures/personnel-work-edit.html?rostami&retry';
 await pages[0].goto(url,{waitUntil:'commit'});
 for(const page of pages.slice(0,1)){
  await page.getByRole('checkbox',{name:'ثبت اضافه‌کاری گروهی'}).check();
  await page.getByRole('checkbox',{name:/پرسنل مجاز تیم/}).check();
  await chooseWorkDate(page);
  await page.getByLabel('ساعت شروع کارکرد').selectOption('16');
  await page.getByLabel('دقیقه شروع کارکرد').selectOption('30');
  await page.getByLabel('ساعت پایان کارکرد').selectOption('18');
  await page.getByLabel('دقیقه پایان کارکرد').selectOption('00');
  await page.getByLabel('شرح کار',{exact:true}).fill('شرح اضافه‌کاری گروهی');
 }
 await pages[0].waitForFunction(()=>JSON.parse(localStorage.getItem('bpa-form-draft-v1:fixture-rostami:personnel-work-new')||'{}').native?.notes?.value==='شرح اضافه‌کاری گروهی');
 await pages[1].goto(url,{waitUntil:'commit'});
 await pages[1].waitForFunction(()=>document.querySelector('textarea[name="notes"]')?.value==='شرح اضافه‌کاری گروهی');
 assert.ok(await pages[1].getByRole('checkbox',{name:/پرسنل مجاز تیم/}).isChecked());
 if(rejectMode!=='none')await pages[0].evaluate(()=>{window.__holdGroup400=true;});
 if(rejectMode==='both')await pages[1].evaluate(()=>{window.__holdGroup400=true;});
 await pages[0].getByRole('button',{name:'ثبت کارکرد'}).click();
 if(rejectMode!=='none')await pages[0].waitForFunction(()=>typeof window.__releaseGroup400==='function');
 await pages[1].getByRole('button',{name:'ثبت کارکرد'}).click();
 if(rejectMode==='both')await pages[1].waitForFunction(()=>typeof window.__releaseGroup400==='function');
 else await pages[1].getByText('پاسخ آزمایشی پس از ثبت قطع شد').waitFor();
 const payloads=await Promise.all(pages.map(page=>page.evaluate(()=>window.__workWrites[0])));
 assert.deepEqual(payloads[0],payloads[1]);
 if(rejectMode!=='none'){
  await pages[0].evaluate(()=>window.__releaseGroup400());
  await pages[0].getByText('رد آزمایشی نخستین درخواست').waitFor();
  assert.ok(await pages[0].getByRole('button',{name:'بررسی نتیجهٔ ثبت گروهی قبلی'}).isVisible());
  if(rejectMode==='both'){
   await pages[1].evaluate(()=>{window.__holdGroup400=false;window.__releaseGroup400();});
   await pages[1].getByText('رد آزمایشی نخستین درخواست').waitFor();
   const check=pages[1].getByRole('button',{name:'بررسی نتیجهٔ ثبت گروهی قبلی'});
   assert.equal(await check.count(),0,'all claims have been definitively rejected');
   await pages[1].getByLabel('شرح کار',{exact:true}).fill('شرح کارکرد اصلاح شده');
   await pages[1].getByRole('button',{name:'ثبت کارکرد'}).click();
   await pages[1].getByText('پاسخ آزمایشی پس از ثبت قطع شد').waitFor();
   const retry=await pages[1].evaluate(()=>window.__workWrites[1]);
   assert.notEqual(retry.requestKey,payloads[1].requestKey);
   await check.click();
   await pages[1].getByText('درخواست اضافه‌کاری ۱ نفر ثبت شد.').waitFor();
  }else{
   await pages[1].getByRole('button',{name:'بررسی نتیجهٔ ثبت گروهی قبلی'}).click();
   await pages[1].getByText('درخواست اضافه‌کاری ۱ نفر ثبت شد.').waitFor();
  }
 }else{
  await pages[0].getByText('پاسخ آزمایشی پس از ثبت قطع شد').waitFor();
  await pages[0].getByRole('button',{name:'بررسی نتیجهٔ ثبت گروهی قبلی'}).click();
  await pages[0].getByText('درخواست اضافه‌کاری ۱ نفر ثبت شد.').waitFor();
  await pages[1].getByRole('button',{name:'ثبت کارکرد'}).click();
  await pages[1].getByText(/این پیش‌نویس در تب دیگری/).waitFor();
  assert.equal(await pages[1].evaluate(()=>window.__workWrites.length),1);
 }
});
