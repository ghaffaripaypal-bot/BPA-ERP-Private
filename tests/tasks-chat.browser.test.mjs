import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const previewUrl=process.env.BPA_TASKS_PREVIEW_URL || 'http://127.0.0.1:4185';
test('tasks in گفت‌وگو: task tab, pinned assistant cards, jump to an older mention, @position picker',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:860},hasTouch:width===390});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(`${previewUrl}/tests/fixtures/tasks-chat.html`);
   const assistant=page.locator('.chat-assistant-item');await assistant.waitFor();
   await page.waitForFunction(()=>document.querySelector('.chat-assistant-item i')?.textContent==='۲');
   const taskTab=page.getByRole('group',{name:'نوع گفت‌وگو'}).getByRole('button',{name:/^وظایف/});
   assert.equal(await taskTab.locator('.chat-tab-unread').innerText(),'۲');
   await page.getByRole('button',{name:/^منشن‌ها/}).click();
   assert.deepEqual(await page.locator('.chat-conversations>button b').allInnerTexts(),['تنظیم قالب درپوش ۲۸ میلی‌متری']);
   await page.getByRole('button',{name:/^منشن‌ها/}).click();
   await assistant.click();
   const cards=page.getByRole('region',{name:'کارت‌های دستیار BPA'});
   await cards.getByRole('article',{name:'منشن از همکار ب'}).waitFor();
   assert.equal(await cards.getByRole('article').count(),2,'unseen filter shows the unseen mention and the open reminder');
   await page.screenshot({path:`output/tasks-preview/chat-assistant-${width}.png`});
   // Reminder: «امروز» snoozes.
   await cards.getByRole('article',{name:/وظیفهٔ عقب‌افتاده/}).getByRole('button',{name:'امروز'}).click();
   await cards.getByRole('status').filter({hasText:'تا پایان امروز'}).waitFor();
   assert.equal((await page.evaluate(()=>window.tasksChatFixture.writes.find(w=>w.action==='reminder-act'))).choice,'today');
   // All filter shows the faded seen report mention; «مشاهده وظیفه» opens the task at that report.
   await page.getByRole('button',{name:'همه',exact:true}).last().click();
   const reportCard=cards.getByRole('article',{name:'منشن از همکار الف'});
   assert.match(await reportCard.getAttribute('class'),/seen/);
   await reportCard.getByRole('button',{name:'مشاهده وظیفه'}).click();
   assert.deepEqual(await page.evaluate(()=>window.tasksChatFixture.opened.at(-1)),{taskId:'T-1',reportId:'R-9'});
   // «مشاهده پیام» jumps to M5, which is on an older page, and highlights it.
   await cards.getByRole('article',{name:'منشن از همکار ب'}).getByRole('button',{name:'مشاهده پیام'}).click();
   const target=page.locator('[data-message-id="M5"]');await target.waitFor();
   await page.waitForFunction(()=>document.querySelector('[data-message-id="M5"]')?.classList.contains('mention-hl'));
   assert.ok(await target.isVisible());
   const back=page.getByRole('button',{name:/بازگشت به منشن‌ها/});await back.waitFor();
   await page.screenshot({path:`output/tasks-preview/chat-jump-${width}.png`});
   assert.ok((await page.evaluate(()=>window.tasksChatFixture.writes.filter(w=>w.action==='mentions-seen').length))>=1);
   // @ picker: positions first, keyboard select, mentions sent with the message.
   const box=page.getByRole('textbox',{name:'متن پیام'});
   await box.click();await box.pressSequentially('لطفاً @');
   const picker=page.getByRole('listbox',{name:'منشن جایگاه یا همکار'});await picker.waitFor();
   assert.match(await picker.locator('li').first().innerText(),/جایگاه‌ها/);
   const lateOption=picker.getByRole('option').filter({has:page.locator('b',{hasText:/^میلاد نمونه$/})});
   assert.equal(await lateOption.count(),1,'a task can mention an active colleague beyond the first eight, even before they join');
   await box.fill('برای @معاونت تولید');
   assert.match(await lateOption.innerText(),/معاونت تولید/);
   await box.fill('برای @نقش آزمایشی');
   await picker.getByText('موردی پیدا نشد.').waitFor();
   await box.fill('برای @مِيلاد نمونه');
   if(width===390)await lateOption.tap();else await lateOption.click();
   assert.equal(await box.inputValue(),'برای @میلاد نمونه ');
   await box.pressSequentially('پیگیری');
   assert.equal(await picker.count(),0,'ordinary text after the selected full name must not reopen the picker');
   await box.fill('لطفاً @');
   await box.pressSequentially('سرپ');
   await page.keyboard.press('Enter');
   assert.equal(await box.inputValue(),'لطفاً @سرپرست تولید ');
   await box.pressSequentially('بررسی کنید');
   await page.screenshot({path:`output/tasks-preview/chat-compose-${width}.png`});
   await page.keyboard.press('Enter');
   await page.waitForFunction(()=>window.tasksChatFixture.writes.some(w=>w.action==='send'));
   const sent=await page.evaluate(()=>window.tasksChatFixture.writes.find(w=>w.action==='send'));
   assert.equal(sent.body,'لطفاً @سرپرست تولید بررسی کنید');assert.deepEqual(sent.mentions,[{kind:'position',id:'P-SUP'}]);
   await back.click();await cards.waitFor();
   // Task room header links back to the task.
   if(width===390)await page.locator('.chat-room').getByRole('button',{name:'بازگشت به فهرست گفت‌وگوها'}).click();
   await page.getByRole('group',{name:'نوع گفت‌وگو'}).getByRole('button',{name:/^وظایف/}).click();
   await page.locator('.chat-conversations>button',{hasText:'تنظیم قالب'}).click();
   await page.getByRole('button',{name:'مشاهده وظیفه'}).click();
   assert.equal((await page.evaluate(()=>window.tasksChatFixture.opened.at(-1))).taskId,'T-1');
   await page.goto(`${previewUrl}/tests/fixtures/tasks-chat.html?people-only`);
   await page.getByRole('group',{name:'نوع گفت‌وگو'}).getByRole('button',{name:/^گروه/}).click();
   await page.locator('.chat-conversations>button',{hasText:'گروه آزمایشی'}).click();
   await box.fill('@');
   await lateOption.waitFor();
   assert.doesNotMatch(await lateOption.innerText(),/نقش آزمایشی/,'fallback keeps active names without showing a legacy access label');
   assert.equal(await picker.getByRole('option',{name:/همکار ب/}).count(),0,'the chat directory fallback must not offer a non-member');
   await box.fill('@ميلاد نمونه');
   if(width===390)await lateOption.tap();else await lateOption.click();
   await box.pressSequentially('پیام آزمون');
   await box.press('Enter');
   await page.waitForFunction(()=>window.tasksChatFixture.writes.some(w=>w.action==='send'));
   const groupSend=await page.evaluate(()=>window.tasksChatFixture.writes.find(w=>w.action==='send'));
   assert.deepEqual(groupSend.mentions,[{kind:'user',id:'U-LATE'}]);
   assert.equal(groupSend.conversationId,'CHAT-G');
   await page.goto(`${previewUrl}/tests/fixtures/tasks-chat.html`);
   await page.locator('.chat-conversations>button',{hasText:'همکار الف'}).click();
   await box.fill('@میلاد');
   await picker.getByText('عضو همخوانی در این گفت‌وگو پیدا نشد.').waitFor();
   await box.fill('@مدیر تولید');
   assert.equal(await picker.getByRole('option').count(),0,'a position with no eligible direct-room participant cannot receive a mention');
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();}
});
