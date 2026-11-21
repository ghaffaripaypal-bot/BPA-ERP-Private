import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const previewUrl=process.env.BPA_TASKS_PREVIEW_URL || 'http://127.0.0.1:4185';
test('home «کارهای من»: task counters, one-tap done with undo, and the daily-report task feed',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(`${previewUrl}/tests/fixtures/tasks-home.html`);
   const strip=page.getByRole('group',{name:'شمارندهٔ وظایف'});await strip.waitFor();
   const text=await strip.innerText();
   assert.match(text,/۱\s*\n?\s*سررسید امروز/);if(width>760)assert.match(text,/۱ مورد به شما ارجاع شده/);assert.match(text,/۳\s*\n?\s*منشن و یادآوری/);
   // Overdue first.
   const rows=await page.locator('.task-row .task-row-main b').allInnerTexts();
   assert.deepEqual(rows,['تنظیم قالب درپوش ۲۸ میلی‌متری','تحویل گزارش ضایعات هفته']);
   const feed=page.getByRole('region',{name:'گزارش پیشرفت وظایف'});await feed.waitFor();
   await page.screenshot({path:`output/tasks-d/home-tasks-${width}.png`,fullPage:true});
   await page.getByRole('button',{name:'انجام شد: تحویل گزارش ضایعات هفته'}).click();
   await page.getByRole('status').filter({hasText:'انجام شد.'}).waitFor();
   await page.waitForFunction(()=>document.querySelectorAll('.task-row').length===1);
   await page.getByRole('button',{name:'بازگردانی'}).click();
   await page.waitForFunction(()=>document.querySelectorAll('.task-row').length===2);
   const writes=await page.evaluate(()=>window.homeFixture.writes);
   assert.deepEqual(writes.map(w=>w.status),['done','todo']);assert.equal(writes[1].expectedRevision,writes[0].expectedRevision+1);
   await page.locator('.task-row-main',{hasText:'تنظیم قالب'}).click();
   assert.ok((await page.evaluate(()=>window.homeFixture.opened)).includes('T-1'));
   await page.getByRole('button',{name:/منشن و یادآوری/}).click();
   assert.ok(await page.evaluate(()=>window.homeFixture.assistant())>=1);
   await feed.getByRole('button',{name:'افزودن به متن گزارش'}).click();
   assert.match(await page.getByRole('textbox',{name:'شرح گزارش'}).inputValue(),/• تنظیم قالب درپوش ۲۸ میلی‌متری \(۶۰٪\): قالب نصب و تست اولیه شد\./);
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();}
});
