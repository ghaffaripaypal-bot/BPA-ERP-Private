import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const values=select=>select.locator('option').evaluateAll(options=>options.map(option=>option.value));

test('workforce overtime, personal mission and manager edits retain their separate personnel scopes',{timeout:180000},async t=>{
 const server=await startPushFixtureServer();t.after(()=>server.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 await mkdir('output/hr-workforce-20261025',{recursive:true});
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.goto(server.url+'/tests/fixtures/hr-workforce.html',{waitUntil:'commit'});
  let person=page.locator('select[name="personnelId"]'),type=page.locator('select[name="workType"]');
  await person.waitFor({timeout:30000}).catch(async()=>{await page.screenshot({path:`output/hr-workforce-20261025/browser-failure-${width}.png`,fullPage:true});throw Error(JSON.stringify({errors,body:await page.locator('body').innerText()}));});
  const search=page.getByRole('searchbox',{name:'جست‌وجوی کارکرد'});
  for(const date of ['۱۴۰۵/۰۸/۰۲','1405/08/02']){
   await search.fill(date);
   assert.equal(await page.locator('[data-workbench-record=W1]').count(),1);
   assert.equal(await page.locator('[data-workbench-record=W2]').count(),0);
  }
  await search.fill('');
  assert.deepEqual(await values(person),['','SELF','ASSEMBLY','INJECTION']);
  assert.equal(await type.inputValue(),'overtime');
  const workDate=page.locator('input[name="workDate"]'),today=await workDate.inputValue();
  assert.equal(await workDate.isEditable(),false);
  await page.getByRole('button',{name:'باز کردن تقویم تاریخ کارکرد'}).click();
  await page.getByRole('button',{name:'فردا',exact:true}).click();
  assert.ok(await workDate.inputValue()>today);
  await person.selectOption('INJECTION');await type.selectOption('mission');
  assert.deepEqual(await values(person),['','SELF']);assert.equal(await person.inputValue(),'');
  assert.equal(await person.evaluate(select=>select.validity.valueMissing),true);
  await person.selectOption('SELF');await type.selectOption('overtime');
  assert.deepEqual(await values(person),['','SELF','ASSEMBLY','INJECTION']);
  await person.selectOption('ASSEMBLY');await type.selectOption('mission');
  assert.equal(await person.inputValue(),'');assert.deepEqual(await values(person),['','SELF']);
  assert.equal(await page.getByRole('button',{name:'ویرایش کارکرد',exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.__hrWorkWrites),[]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.screenshot({path:`output/hr-workforce-20261025/azizi-workforce-${width}.png`,fullPage:true});

  await page.goto(server.url+'/tests/fixtures/hr-workforce.html?manager',{waitUntil:'commit'});
  await page.getByRole('button',{name:'ویرایش کارکرد',exact:true}).first().waitFor({timeout:60000});
  await page.getByRole('row').filter({hasText:'کارکرد مونتاژ ثبت‌شده'}).getByRole('button',{name:'ویرایش کارکرد',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'ویرایش کارکرد'});
  person=dialog.locator('select[name="personnelId"]');type=dialog.locator('select[name="workType"]');
  assert.equal(await person.inputValue(),'ASSEMBLY');assert.equal(await type.inputValue(),'overtime');
  await type.selectOption('mission');assert.deepEqual(await values(person),['','SELF','ASSEMBLY','INJECTION']);assert.equal(await person.inputValue(),'ASSEMBLY');
  const editDate=dialog.locator('input[name=workDate]');
  assert.equal(await editDate.isEditable(),false);
  await dialog.getByRole('button',{name:'باز کردن تقویم تاریخ کارکرد'}).click();
  const calendar=dialog.getByRole('dialog',{name:'تقویم تاریخ کارکرد'});
  await calendar.getByRole('button',{name:'ماه بعد'}).click();
  await calendar.getByRole('button',{name:'۱',exact:true}).click();
  await dialog.getByLabel('شرح کار',{exact:true}).fill('اصلاح مجاز مدیر با حفظ دامنه');
  await dialog.getByLabel('علت اصلاح',{exact:true}).fill('تطبیق سابقه ساعت ثبت‌شده');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.screenshot({path:`output/hr-workforce-20261025/manager-workforce-edit-${width}.png`,fullPage:true});
  await dialog.getByRole('button',{name:'ذخیره با سابقه',exact:true}).click();await dialog.waitFor({state:'detached'});
  const writes=await page.evaluate(()=>window.__hrWorkWrites);assert.equal(writes.length,1);assert.equal(writes[0].action,'update-work');assert.equal(writes[0].personnelId,'ASSEMBLY');assert.equal(writes[0].workType,'mission');assert.equal(writes[0].expectedRevision,'revision-1');assert.equal(writes[0].workDate,'1405/09/01');
  await page.getByRole('row').filter({hasText:'کارکرد تزریق ثبت‌شده'}).getByRole('button',{name:'ویرایش کارکرد',exact:true}).click();
  assert.equal(await dialog.locator('select[name="workType"]').inputValue(),'mission');assert.equal(await dialog.locator('select[name="personnelId"]').inputValue(),'INJECTION');
  await dialog.getByRole('button',{name:'انصراف',exact:true}).click();assert.deepEqual(errors,[]);await page.close();
 }
});
