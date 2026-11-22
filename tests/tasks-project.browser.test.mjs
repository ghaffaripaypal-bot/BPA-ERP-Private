import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const previewUrl=process.env.BPA_TASKS_PREVIEW_URL || 'http://127.0.0.1:4185';
test('project: «گروه پروژه» is the regular chat room inside the project view, and each task keeps a «ثبت گزارش» log',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(`${previewUrl}/tests/fixtures/tasks-project.html`);
   await page.getByRole('heading',{name:'راه‌اندازی خط تزریق ۲'}).waitFor();
   assert.equal(await page.getByRole('button',{name:'گروه پروژه'}).getAttribute('aria-pressed'),'true');
   const room=page.getByRole('region',{name:'گروه پروژهٔ راه‌اندازی خط تزریق ۲'});
   const messages=room.getByRole('region',{name:'پیام‌های گفت‌وگو'});
   await messages.getByText('مواد اولیه آماده است').waitFor();
   assert.match(await room.innerText(),/گروه پروژه/);
   assert.equal(await room.getByRole('complementary',{name:'فهرست گفت‌وگوها'}).count(),0,'room-only: no conversation list');
   assert.equal(await page.locator('.chat-layout.mobile-room-open').count(),0,'embedded room never goes full-screen');
   await room.getByRole('textbox',{name:'متن پیام'}).fill('قالب ساعت ۸ روی دستگاه بسته می‌شود.');
   await room.getByRole('button',{name:'ارسال پیام'}).click();
   await messages.getByText('قالب ساعت ۸ روی دستگاه بسته می‌شود.').waitFor();
   const sent=await page.evaluate(()=>window.tasksFixture.chatWrites.find(w=>w.action==='send'));
   assert.equal(sent.conversationId,'CNV-PROJECT-PRJ-1');
   assert.ok(await page.evaluate(()=>window.tasksFixture.writes.some(w=>w.action==='project-chat'&&w.projectId==='PRJ-1')));
   const side=page.getByRole('complementary',{name:'خلاصهٔ پروژه'});
   assert.match(await side.innerText(),/کارهای من در این پروژه/);
   await page.screenshot({path:`output/tasks-e/project-chat-${width}.png`,fullPage:width>760});
   // Task report log, opened from «کارهای من در این پروژه».
   await side.getByRole('button',{name:/تنظیم قالب درپوش/}).click();
   const drawer=page.getByRole('dialog',{name:'تنظیم قالب درپوش ۲۸ میلی‌متری'});await drawer.waitFor();
   const log=drawer.getByRole('list',{name:'گزارش‌های ثبت‌شده'});
   assert.equal(await log.getByRole('listitem').count(),2);
   const first=await log.getByRole('listitem').first().innerText();
   assert.match(first,/همکار ج/);assert.match(first,/(قبل|دیروز)/);assert.match(first,/پیشرفت ۶۰٪/);
   await drawer.getByRole('textbox',{name:'متن گزارش'}).fill('پلیسه برطرف شد و ۵۰ عدد تست شد.');
   await drawer.getByRole('combobox',{name:'پیشرفت'}).selectOption('80');
   await drawer.getByRole('button',{name:'ثبت گزارش'}).click();
   await log.getByText('پلیسه برطرف شد و ۵۰ عدد تست شد.').waitFor();
   assert.equal(await log.getByRole('listitem').count(),3);
   const report=await page.evaluate(()=>window.tasksFixture.writes.find(w=>w.action==='add-report'));
   assert.equal(report.addToDaily,true);assert.equal(report.progressPercent,80);
   await drawer.locator('.rlog').scrollIntoViewIfNeeded();
   await page.screenshot({path:`output/tasks-e/task-report-log-${width}.png`});
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();}
});
