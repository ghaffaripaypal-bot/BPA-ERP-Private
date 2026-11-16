import test from 'node:test';import assert from 'node:assert/strict';import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';import {mkdir} from 'node:fs/promises';
const {chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('Rostami edits overtime with history and failed edits retain input, employees only record/view',{timeout:180000},async t=>{
 const server=await startPushFixtureServer();t.after(()=>server.close());const browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());await mkdir('output/hr-hierarchy-02264',{recursive:true});
 for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await page.goto(server.url+'/tests/fixtures/personnel-work-edit.html?rostami',{waitUntil:'commit'});const edit=page.getByRole('button',{name:'ویرایش کارکرد',exact:true});await page.waitForFunction(()=>Array.isArray(window.__workWrites),undefined,{timeout:60000});await edit.waitFor({timeout:3000}).catch(async()=>{throw Error(JSON.stringify({errors,body:await page.locator('body').innerText()}));});await edit.click();const dialog=page.getByRole('dialog',{name:'ویرایش کارکرد'});await dialog.waitFor({timeout:5000});assert.equal(await dialog.getByLabel('شرح کار',{exact:true}).count(),1,await dialog.innerHTML());await dialog.getByLabel('شرح کار',{exact:true}).fill('شرح اصلاح‌شده توسط رستمی');await dialog.getByLabel('علت اصلاح',{exact:true}).fill('رفع مغایرت ثبت ساعت');await page.evaluate(()=>window.__rejectEdit=true);await dialog.getByRole('button',{name:'ذخیره با سابقه',exact:true}).click();await dialog.getByText('خطای آزمایشی اصلاح',{exact:true}).waitFor();assert.equal(await dialog.getByLabel('شرح کار',{exact:true}).inputValue(),'شرح اصلاح‌شده توسط رستمی');await page.evaluate(()=>window.__rejectEdit=false);await dialog.getByRole('button',{name:'ذخیره با سابقه',exact:true}).click();await dialog.waitFor({state:'detached'});const writes=await page.evaluate(()=>window.__workWrites);assert.equal(writes[0].action,'update-work');assert.equal(writes[0].expectedRevision,'revision-1');assert.equal(writes[0].personnelId,'TEAM');assert.equal(writes[1].reason,'رفع مغایرت ثبت ساعت');assert.equal(await page.getByRole('option',{name:'مأموریت کاری',exact:true}).count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:`output/hr-hierarchy-02264/work-rostami-${width}.png`,fullPage:true});await page.close();}
 const own=await browser.newPage();await own.goto(server.url+'/tests/fixtures/personnel-work-edit.html',{waitUntil:'commit'});await own.getByLabel('جست‌وجوی کارکرد',{exact:true}).waitFor();assert.equal(await own.getByRole('button',{name:'ویرایش کارکرد',exact:true}).count(),0);await own.close();
});
test('group overtime sends only checked people with one shared schedule',{timeout:90000},async t=>{
 const server=await startPushFixtureServer();
 const browser=await chromium.launch({channel:'msedge',headless:true});
 t.after(async()=>{await browser.close();await server.close();});
 const page=await browser.newPage({viewport:{width:390,height:950}});
 await page.goto(server.url+'/tests/fixtures/personnel-work-edit.html?rostami',{waitUntil:'commit'});
 await page.getByRole('checkbox',{name:'ثبت اضافه‌کاری گروهی'}).check();
 const submit=page.getByRole('button',{name:'ثبت کارکرد'});
 assert.equal(await submit.isEnabled(),false);
 await page.getByRole('checkbox',{name:/پرسنل مجاز تیم/}).check();
 await page.getByLabel('تاریخ کارکرد').fill('1405/08/03');
 await page.getByLabel('ساعت شروع کارکرد').selectOption('16');
 await page.getByLabel('دقیقه شروع کارکرد').selectOption('30');
 await page.getByLabel('ساعت پایان کارکرد').selectOption('18');
 await page.getByLabel('دقیقه پایان کارکرد').selectOption('00');
 await page.getByLabel('شرح کار',{exact:true}).fill('شرح اضافه‌کاری گروهی');
 await submit.click();
 await page.getByText('اضافه‌کاری ۱ نفر ثبت شد.').waitFor();
 const writes=await page.evaluate(()=>window.__workWrites);
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'save-work-group');
 assert.deepEqual(writes[0].personnelIds,['TEAM']);
 assert.equal(writes[0].startTime,'16:30');
 assert.equal(writes[0].endTime,'18:00');
});
