import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const previewUrl=process.env.BPA_CHAT_PREVIEW_URL || 'http://127.0.0.1:4185';
test('chat opens a scrolled mobile contact and acknowledges only its unread messages immediately',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:844}});
   await page.goto(`${previewUrl}/tests/fixtures/chat-unread.html`);
   const rows=page.locator('.chat-conversations>button');await rows.last().waitFor();
   const a=rows.first(),last=rows.last();
   await page.screenshot({path:`output/uiux-p1-preview/chat-unread-list-${width}.png`});
   await last.scrollIntoViewIfNeeded();await last.click();
   await page.locator('.chat-bubble').getByText('متن گفتگو با همکار 35',{exact:true}).waitFor();
   const region=page.getByRole('region',{name:'پیام‌های گفت‌وگو'});
   assert.equal(await region.isVisible(),true);
   const box=await region.boundingBox();assert.ok(box.height>100&&box.y>=0&&box.y+box.height<=845,JSON.stringify(box));
   // Must update as soon as mark-read succeeds, before the five-second list poll.
   await page.waitForFunction(()=>!document.querySelectorAll('.chat-conversations>button')[34].classList.contains('has-unread'),{},{timeout:1800});
   assert.equal(await a.locator('.chat-conversation-meta i').innerText(),'۲');
   assert.equal(await a.locator('.chat-unread-dot').count(),1);
   const marksBeforeBackground=await page.evaluate(()=>window.chatUnreadFixture.marks.length);
   await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});
    window.chatUnreadFixture.add('U34');window.dispatchEvent(new Event('focus'));
   });
   // Wait for a real message poll while hidden; receiving a selected thread is not reading it.
   await page.locator('.chat-bubble').getByText('پیام جدید U34',{exact:true}).waitFor({timeout:6500});
   assert.equal(await page.evaluate(()=>window.chatUnreadFixture.marks.length),marksBeforeBackground);
   await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'visible'});
    document.dispatchEvent(new Event('visibilitychange'));
   });
   await page.waitForFunction(()=>!document.querySelectorAll('.chat-conversations>button')[34].classList.contains('has-unread'),{},{timeout:1800});
   if(width===390)await page.getByRole('button',{name:'بازگشت به فهرست گفت‌وگوها'}).click();
   await a.click();await page.locator('.chat-bubble').getByText('متن گفتگو با همکار 1',{exact:true}).waitFor();
   await page.getByRole('textbox',{name:'متن پیام'}).fill('پیش‌نویس محفوظ');
   if(width===390){
    await page.getByRole('button',{name:'بازگشت به فهرست گفت‌وگوها'}).click();
    const before=await page.evaluate(()=>window.chatUnreadFixture.marks.length);
    await page.evaluate(()=>{window.chatUnreadFixture.add('U0');window.dispatchEvent(new Event('focus'));});
    await page.waitForFunction(()=>document.querySelector('.chat-conversations>button .chat-conversation-meta i')?.textContent==='۱',{},{timeout:6500});
    assert.equal(await page.evaluate(()=>window.chatUnreadFixture.marks.length),before,'Closed mobile thread must not acknowledge new messages');
    await a.click();await page.waitForFunction(()=>!document.querySelector('.chat-conversations>button').classList.contains('has-unread'),{},{timeout:1800});
    assert.equal(await page.getByRole('textbox',{name:'متن پیام'}).inputValue(),'پیش‌نویس محفوظ');
   }
   await page.screenshot({path:`output/uiux-p1-preview/chat-unread-${width}.png`});
   await page.close();
  }
 }finally{await browser?.close();}
});
