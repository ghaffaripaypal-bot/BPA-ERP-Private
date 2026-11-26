import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const previewUrl=process.env.BPA_TASKS_PREVIEW_URL || 'http://127.0.0.1:4185';
test('tasks: my tasks, one-tap done with undo, kanban move, detail drawer and create dialog',async()=>{
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(`${previewUrl}/tests/fixtures/tasks.html`);
   await page.getByRole('heading',{name:'وظایف و پروژه‌ها'}).waitFor();
   const strip=page.getByRole('group',{name:'شمارندهٔ وظایف'});
   assert.match(await strip.innerText(),/۱\s*\n?\s*سررسید امروز/);
   assert.match(await strip.innerText(),/عقب‌افتاده/);
   await page.screenshot({path:`output/tasks-preview/tasks-mine-${width}.png`,fullPage:true});
   // One-tap done + undo.
   await page.getByRole('button',{name:'انجام شد: تحویل گزارش ضایعات هفته'}).click();
   const toast=page.getByRole('status').filter({hasText:'انجام شد.'});await toast.waitFor();
   await page.getByRole('button',{name:'بازگردانی'}).click();
   await page.waitForFunction(()=>window.tasksFixture.writes.filter(w=>w.action==='update-task').length===2);
   const writes=await page.evaluate(()=>window.tasksFixture.writes.filter(w=>w.action==='update-task'));
   assert.equal(writes[0].status,'done');assert.equal(writes[1].status,'todo');assert.equal(writes[1].expectedRevision,writes[0].expectedRevision+1);
   // Projects grid and kanban.
   await page.getByRole('tab',{name:/پروژه‌ها/}).click();
   await page.getByRole('button',{name:'راه‌اندازی خط تزریق ۲'}).click();
   await page.getByRole('list',{name:'بُرد کانبان وظایف'}).waitFor();
   for(const column of ['برای انجام','در حال انجام','منتظر دیگران','انجام‌شده'])assert.equal(await page.getByRole('heading',{name:new RegExp(column)}).count(),1);
   await page.screenshot({path:`output/tasks-preview/tasks-kanban-${width}.png`,fullPage:true});
   if(width===1440){
    await page.locator('.kb-card',{hasText:'تحویل گزارش ضایعات هفته'}).dragTo(page.locator('.kb-col').nth(1));
    await page.waitForFunction(()=>window.tasksFixture.writes.some(w=>w.action==='move-task'&&w.status==='doing'));
    await page.locator('.kb-col').nth(1).getByText('تحویل گزارش ضایعات هفته').waitFor();
   }
   // Detail drawer: checklist + report composer defaults to the daily report.
   await page.getByRole('button',{name:/^تنظیم قالب درپوش/}).click();
   const drawer=page.getByRole('dialog',{name:'تنظیم قالب درپوش ۲۸ میلی‌متری'});await drawer.waitFor();
   await drawer.getByRole('checkbox',{name:'پولیش حفره‌ها'}).check();
   await drawer.locator('.cl-i.dn',{hasText:'پولیش حفره‌ها'}).waitFor();
   assert.equal(await drawer.getByRole('checkbox',{name:'افزودن به گزارش کار روزانهٔ من'}).isChecked(),true);
   await drawer.getByRole('textbox',{name:'متن گزارش'}).fill('حفره‌ها پولیش شد.');
   await drawer.getByRole('button',{name:'ثبت گزارش'}).click();
   await drawer.getByText('حفره‌ها پولیش شد.').waitFor();
   const report=await page.evaluate(()=>window.tasksFixture.writes.find(w=>w.action==='add-report'));
   assert.equal(report.addToDaily,true);
   await page.screenshot({path:`output/tasks-preview/tasks-detail-${width}.png`});
   await drawer.getByRole('button',{name:'بازکردن گفت‌وگو'}).click();
   assert.equal(await page.evaluate(()=>window.openedConversation),'CNV-TASK-T-1');
   await page.keyboard.press('Escape');await drawer.waitFor({state:'detached'});
   // Create dialog: positions first in the picker, Jalali date, validation.
   await page.getByRole('button',{name:'وظیفهٔ جدید'}).first().click();
   const dialog=page.getByRole('dialog',{name:'وظیفهٔ جدید'});await dialog.waitFor();
   await dialog.getByRole('button',{name:'ثبت وظیفه'}).click();
   await dialog.getByRole('alert').filter({hasText:'عنوان وظیفه را بنویسید.'}).waitFor();
   await dialog.getByRole('textbox',{name:'عنوان وظیفه'}).fill('بررسی فشار تزریق');
   const assignee=dialog.getByRole('combobox',{name:/^مسئول/});
   await assignee.click();
   const options=dialog.getByRole('listbox',{name:'جایگاه‌ها و افراد'}).getByRole('option');await options.first().waitFor();
   assert.match(await options.first().innerText(),/مدیر تولید/);
   assert.equal(await options.filter({hasText:'بازرس اقلام ورودی'}).count(),0);
   await assignee.fill('سرپرست نت');
   assert.match(await options.first().innerText(),/همکار ج[\s\S]*سرپرست نت[\s\S]*مسئول نگهداری/);
   await assignee.fill('سرپرست تأسیسات');
   await dialog.getByText('موردی پیدا نشد.').waitFor();
   await assignee.fill('همكار ب');
   assert.match(await options.first().innerText(),/همکار ب/);
   await assignee.fill('');
   await dialog.getByRole('option',{name:'اپراتور تزریق همکار الف',exact:true}).click();
   await dialog.getByText('«سرپرست سالن تزریق» به‌طور خودکار پیگیری‌کننده می‌شود.',{exact:false}).waitFor();
   await dialog.getByRole('button',{name:'فردا'}).click();
   await page.screenshot({path:`output/tasks-preview/tasks-create-${width}.png`});
   await dialog.getByRole('button',{name:'ثبت وظیفه'}).click();
   await page.getByRole('dialog',{name:'بررسی فشار تزریق'}).waitFor();
   const created=await page.evaluate(()=>window.tasksFixture.writes.find(w=>w.action==='create-task'));
   assert.equal(created.assigneePositionId,'P-OP');assert.equal(created.dueDate,'2026-11-23');assert.equal(created.projectId,'PRJ-1');
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
   assert.ok(overflow<=1,`horizontal overflow ${overflow}`);
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser?.close();}
});
