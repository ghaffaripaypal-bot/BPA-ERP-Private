import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const previewUrl=process.env.BPA_TASKS_PREVIEW_URL || 'http://127.0.0.1:4185';
test('project: «گروه پروژه» is the regular chat room inside the project view, and each task keeps a «ثبت گزارش» log',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===390});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(`${previewUrl}/tests/fixtures/tasks-project.html`);
   await page.getByRole('heading',{name:'راه‌اندازی خط تزریق ۲'}).waitFor();
   assert.equal(await page.getByRole('button',{name:'گروه پروژه'}).getAttribute('aria-pressed'),'true');
   const room=page.getByRole('region',{name:'گروه پروژهٔ راه‌اندازی خط تزریق ۲'});
   const messages=room.getByRole('region',{name:'پیام‌های گفت‌وگو'});
   await messages.getByText('مواد اولیه آماده است').waitFor();
   assert.match(await room.innerText(),/گروه پروژه/);
   // A mention-join shows as a centred system line, not a bubble with edit actions.
   const system=messages.getByRole('note').filter({hasText:'را با منشن به پروژه و این گروه افزود'});
   await system.waitFor();assert.equal(await system.locator('.chat-actions-menu').count(),0);
   await page.waitForFunction(()=>window.tasksFixture.chatWrites.some(w=>w.action==='mark-read'&&w.conversationId==='CNV-PROJECT-PRJ-1'));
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
   await page.screenshot({path:`output/tasks-f/project-chat-${width}.png`,fullPage:width>760});
   // Task report log, opened from «کارهای من در این پروژه».
   await side.getByRole('button',{name:/تنظیم قالب درپوش/}).click();
   const drawer=page.getByRole('dialog',{name:'تنظیم قالب درپوش ۲۸ میلی‌متری'});await drawer.waitFor();
   const log=drawer.getByRole('list',{name:'گزارش‌های ثبت‌شده'});
   const entries=log.locator(':scope > li');
   assert.equal(await entries.count(),2);
   const first=await entries.first().innerText();
   assert.match(first,/همکار ج/);assert.match(first,/(قبل|دیروز)/);assert.match(first,/پیشرفت ۶۰٪/);
   // Existing thread: reply nested under R2; R1 has a file and an edit action for its author only.
   assert.match(await log.getByRole('list',{name:'پاسخ‌ها به گزارش همکار ج'}).innerText(),/فردا ساعت ۸ پولیش می‌کنم/);
   const mine=entries.filter({hasText:'قالب باز شد'});
   assert.equal(await mine.getByRole('link',{name:/عکس-حفره‌ها\.jpg/}).getAttribute('href'),'/api/files?key=attachments%2Ftask%2F2026%2Ff1.jpg');
   assert.equal(await entries.first().getByRole('button',{name:'ویرایش'}).count(),0,'only the author can edit');
   await mine.getByRole('button',{name:'ویرایش'}).click();
   await mine.getByRole('textbox',{name:'ویرایش متن گزارش'}).fill('قالب باز شد؛ دو حفره پولیش لازم دارد (بازدید دوم).');
   await mine.getByRole('button',{name:'ذخیرهٔ ویرایش'}).click();
   await mine.getByText('ویرایش‌شده').waitFor();
   await mine.getByText('نسخه‌های قبلی (۱)').click();
   await mine.getByText('قالب باز شد؛ دو حفره نیاز به پولیش دارد.').waitFor();
   // Reply with an attachment under R2.
   await entries.first().getByRole('button',{name:/^پاسخ/}).click();
   const replyBox=entries.first().getByRole('textbox',{name:'پاسخ به گزارش همکار ج'});
   await replyBox.fill('پلیسه را با فرز دستی می‌گیریم. @همکار الف');
   const colleague=entries.first().getByRole('option',{name:/همکار الف/});
   if(width===390)await colleague.tap();else await colleague.click();
   await entries.first().locator('input[type=file]').setInputFiles({name:'برگه-بازرسی.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 fictional')});
   await entries.first().getByText('برگه-بازرسی.pdf').waitFor();
   await entries.first().getByRole('button',{name:'ثبت پاسخ'}).click();
   await log.getByRole('list',{name:'پاسخ‌ها به گزارش همکار ج'}).getByText('پلیسه را با فرز دستی می‌گیریم. @همکار الف').waitFor();
   const replyWrite=await page.evaluate(()=>window.tasksFixture.writes.find(w=>w.action==='add-report'&&w.parentReportId));
   assert.deepEqual(replyWrite.mentions,[{kind:'user',id:'U-A'}]);assert.equal(replyWrite.parentReportId,'R2');assert.equal(replyWrite.attachments[0].name,'برگه-بازرسی.pdf');
   assert.deepEqual(await page.evaluate(()=>window.tasksFixture.uploads.map(u=>[u.kind,u.taskId])),[['task','T-1']]);
   const reportBox=drawer.getByRole('textbox',{name:'متن گزارش'});
   await reportBox.fill('پلیسه برطرف شد و ۵۰ عدد تست شد؛＠ همکار ب');
   await drawer.getByRole('option',{name:/همکار ب/}).waitFor();await reportBox.press('Enter');
   await drawer.getByRole('combobox',{name:'پیشرفت'}).selectOption('80');
   await drawer.getByRole('button',{name:'ثبت گزارش'}).click();
   await log.getByText('پلیسه برطرف شد و ۵۰ عدد تست شد؛@همکار ب').waitFor();
   assert.equal(await entries.count(),3);
   const report=await page.evaluate(()=>window.tasksFixture.writes.find(w=>w.action==='add-report'&&!w.parentReportId));
   assert.deepEqual(report.mentions,[{kind:'user',id:'U-B'}]);assert.equal(report.addToDaily,true);assert.equal(report.progressPercent,80);
   await entries.nth(1).scrollIntoViewIfNeeded();
   await page.screenshot({path:`output/tasks-f/task-report-log-${width}.png`});
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();}
});

test('project: unread «گروه پروژه» messages show on the projects tab, the card and the room button, and clear once read',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:900},hasTouch:width===390});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(`${previewUrl}/tests/fixtures/tasks-project.html?start=projects`);
   const tab=page.getByRole('tab',{name:/پروژه‌ها/});await tab.waitFor();
   assert.match(await tab.innerText(),/۳/);
   await tab.click();
   const badge=page.getByRole('button',{name:'۳ پیام تازه در گروه پروژهٔ راه‌اندازی خط تزریق ۲'});
   await badge.waitFor();
   await page.screenshot({path:`output/tasks-f/project-unread-${width}.png`,fullPage:width>760});
   // The card's project title still opens the board, where the room button carries the count.
   await page.getByRole('button',{name:'راه‌اندازی خط تزریق ۲',exact:true}).click();
   const roomButton=page.getByRole('button',{name:/^گروه پروژه/});
   await roomButton.getByText('۳').waitFor();
   assert.equal(await roomButton.getByLabel('۳ پیام خوانده‌نشده').count(),1);
   await roomButton.click();
   await page.waitForFunction(()=>window.tasksFixture.chatWrites.some(w=>w.action==='mark-read'));
   await page.getByRole('button',{name:'‹ همهٔ پروژه‌ها'}).click();
   await page.getByRole('button',{name:'راه‌اندازی خط تزریق ۲',exact:true}).waitFor();
   await page.waitForFunction(()=>!document.querySelector('.pj-chat-unread'));
   assert.doesNotMatch(await page.getByRole('tab',{name:/پروژه‌ها/}).innerText(),/۳/);
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();}
});
