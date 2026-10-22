import test from 'node:test';
import assert from 'node:assert/strict';
const pw='file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
test('personnel directory starts compact, searches all pages and retains collapsed editor drafts',{timeout:60000},async()=>{
 const {chromium}=await import(pw),browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});let writes=0;page.on('request',r=>{if(r.method()==='POST')writes++;});
  await page.goto('http://127.0.0.1:4185/tests/fixtures/payroll-leave.html?tab=personnel&directoryCases');
  const directory=page.locator('.personnel-directory');await directory.waitFor();
  assert.equal(await directory.locator('tbody tr').count(),20);
  const editor=page.locator('.personnel-editor');assert.equal(await editor.getAttribute('open'),null);
  await directory.getByRole('searchbox').fill('نفر هدف قدیمی');assert.equal(await directory.locator('tbody tr').count(),1);
  if(width===390){assert.equal(await directory.getByRole('button',{name:'ویرایش',exact:true}).isVisible(),false);await directory.getByRole('button',{name:'نمایش جزئیات'}).click();}
  await directory.getByRole('button',{name:'ویرایش',exact:true}).click();assert.notEqual(await editor.getAttribute('open'),null);
  await editor.locator('input[name=fullName]').fill('پیش‌نویس محفوظ');await editor.locator('summary').click();await editor.locator('summary').click();
  assert.equal(await editor.locator('input[name=fullName]').inputValue(),'پیش‌نویس محفوظ');assert.equal(writes,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await editor.locator('summary').click();if(width===390)await directory.getByRole('button',{name:'بستن جزئیات'}).click();await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`output/uiux-p1-preview/task5-personnel-${width}.png`,fullPage:true});await page.close();
 }}finally{await browser.close();}
});
test('compact leave history retains edit, cancellation reason and absence registration',{timeout:60000},async()=>{
 const {chromium}=await import(pw),browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4185/tests/fixtures/payroll-leave.html?leaveOnly');const history=page.locator('.payroll-leave-history');await history.waitFor();
  if(width===390){assert.equal(await history.getByRole('button',{name:/ویرایش مرخصی/}).isVisible(),false);await history.getByRole('button',{name:'نمایش جزئیات'}).click();}
  await history.getByRole('button',{name:/ویرایش مرخصی/}).click();await page.locator('#payroll-leave-form input[name=notes]').fill('اصلاح محلی');await page.getByRole('button',{name:'ذخیره ویرایش',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('#last-payload').textContent).action==='update-leave');
  await history.getByRole('button',{name:/حذف مرخصی/}).click();await page.getByRole('textbox',{name:'دلیل حذف'}).fill('ثبت تکراری در آزمون');await page.getByRole('button',{name:'حذف از محاسبات',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('#last-payload').textContent).action==='cancel-leave');
  await page.getByRole('tab',{name:'ثبت غیبت',exact:true}).click();await page.locator('#payroll-leave-form select[name=personnelId]').selectOption('P1');await page.getByRole('button',{name:'ثبت غیبت',exact:true}).click();
  await page.waitForFunction(()=>{const p=JSON.parse(document.querySelector('#last-payload').textContent);return p.action==='save-leave'&&p.leaveCategory==='absence';});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`output/uiux-p1-preview/task5-leave-${width}.png`,fullPage:true});await page.close();
 }}finally{await browser.close();}
});
