import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_02222_PREVIEW||'http://127.0.0.1:63338';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local fixture only');
await mkdir('output/release-02222',{recursive:true});
test('shared Jalali calendar dismisses outside and by keyboard without changing values or swallowing the outside action',async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/tests/fixtures/release-02222.html');
  const trigger=page.getByRole('button',{name:'باز کردن تقویم از تاریخ',exact:true}),calendar=page.getByRole('dialog',{name:'تقویم از تاریخ',exact:true}),input=page.getByRole('textbox',{name:'از تاریخ شمسی',exact:true});
  await trigger.click();await calendar.waitFor();
  const original=await input.inputValue();
  await calendar.locator('.calendar-head button').first().click();await calendar.waitFor();assert.equal(await input.inputValue(),original);
  await page.getByRole('heading',{name:'آزمون تقویم مشترک',exact:true}).click();await calendar.waitFor({state:'hidden'});assert.equal(await input.inputValue(),original);
  await trigger.click();await page.getByRole('button',{name:'دکمه بیرون تقویم',exact:true}).click();await calendar.waitFor({state:'hidden'});assert.equal(await page.getByLabel('تعداد کلیک').textContent(),'1');
  await input.click();await calendar.waitFor();await page.getByRole('button',{name:'باز کردن تقویم تا تاریخ',exact:true}).click();await calendar.waitFor({state:'hidden'});assert.equal(await page.locator('.calendar-popover').count(),1);
  await page.getByRole('textbox',{name:'یادداشت',exact:true}).focus();await page.locator('.calendar-popover').waitFor({state:'hidden'});
  await trigger.click();await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);
  await trigger.click();await page.keyboard.press('Shift+Tab');await calendar.waitFor();await page.keyboard.press('Shift+Tab');await calendar.waitFor({state:'hidden'});
  await trigger.click();await calendar.locator('.calendar-days button').filter({hasText:/^۱۵$/}).click();await calendar.waitFor({state:'hidden'});assert.match(await input.inputValue(),/۱۵$/);
  const formData=await page.locator('form').first().evaluate(e=>Object.fromEntries(new FormData(e)));assert.match(formData.fromDate,/\/15$/);assert.equal(formData.note,'اطلاعات قبلی');
  const typed=page.getByRole('textbox',{name:'تا تاریخ شمسی',exact:true});await typed.fill('۱۴۰۵/۰۸/۰۲');assert.equal(await page.locator('form').first().evaluate(e=>new FormData(e).get('toDate')),'1405/08/02');
  await page.getByRole('button',{name:'ویرایش',exact:true}).click();const editor=page.getByRole('dialog',{name:'ویرایش خروج محصول',exact:true});await editor.waitFor();
  await editor.locator('textarea[name="notes"]').fill('یادداشت حفظ شود');await editor.getByRole('button',{name:'باز کردن تقویم تاریخ تولید',exact:true}).click();const nested=page.getByRole('dialog',{name:'تقویم تاریخ تولید',exact:true});await nested.waitFor();
  await page.keyboard.press('Escape');await nested.waitFor({state:'hidden'});await editor.waitFor();assert.equal(await editor.locator('textarea[name="notes"]').inputValue(),'یادداشت حفظ شود');
  await editor.getByRole('button',{name:'باز کردن تقویم تاریخ تولید',exact:true}).click();await editor.getByRole('heading',{name:'ویرایش خروج محصول',exact:true}).click();await nested.waitFor({state:'hidden'});await editor.waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`output/release-02222/calendar-dismiss-${width}.png`});
  await page.keyboard.press('Escape');await editor.waitFor({state:'hidden'});assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
test('restricted injection data and transient failures do not block authorized PPC or pretend there are no injection plans',async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const width of [1440,390]){for(const denied of [true,false]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/tests/fixtures/release-02217.html?view=ppc&'+(denied?'injection-denied':'fail=/api/injection-weekly-plans'));
  await page.getByRole('heading',{name:'مرکز برنامه‌ریزی تولید',exact:true}).waitFor();await page.getByText('محاسبهٔ نیاز مواد کامل نیست:',{exact:false}).waitFor();
  assert.equal(await page.getByText('دریافت اطلاعات برنامه‌ریزی و تولید انجام نشد',{exact:true}).count(),0);
  await page.getByRole('tab',{name:'زمان‌بندی',exact:true}).click();
  const card=page.locator('article').filter({has:page.getByRole('heading',{name:'برنامه تزریق مستقل',exact:true})});
  if(denied){await card.getByText('مشاهدهٔ برنامهٔ تزریق برای این حساب مجاز نیست؛ سایر اطلاعات برنامه‌ریزی و نیاز مواد در دسترس‌اند.',{exact:true}).waitFor();assert.equal(await card.getByRole('button',{name:'مشاهده همه',exact:true}).count(),0);}
  else{await card.getByText('خطای محلی دریافت داده؛ تلاش مجدد کنید.',{exact:false}).waitFor();await card.getByRole('button',{name:'تلاش دوباره',exact:true}).click();await card.getByText('برنامه تزریق ثبت نشده است',{exact:true}).waitFor();}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.screenshot({path:`output/release-02222/ppc-${denied?'restricted':'recovered'}-${width}.png`});await page.close();
 }}}finally{await browser.close();}
});
