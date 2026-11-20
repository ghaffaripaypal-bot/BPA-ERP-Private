import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.BPA_02217_PREVIEW||'http://127.0.0.1:63337';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local fixture only');
await mkdir('output/release-02217',{recursive:true});
async function assertScopeAchievement(page){
 const details=page.locator('.planning-progress-report');
 if(await details.count() && !await details.first().evaluate(el=>el.open)) await details.locator('summary').click();
 const achievement=page.locator('.scope-achievement'),value=achievement.locator('.scope-progress-value');
 await value.filter({hasText:/^۳۲٪$/}).waitFor();assert.equal(await value.innerText(),'۳۲٪');
 const bar=achievement.getByRole('progressbar',{name:'تحقق برنامه'});
 assert.equal(await bar.getAttribute('aria-valuenow'),'32');
 assert.match(await bar.getAttribute('aria-valuetext'),/^هدف: ۱۰۰؛ تولید: ۳۲؛ تحقق دقیق: ۳۲٪$/);
 assert.equal(await achievement.getByRole('tooltip',{includeHidden:true}).textContent(),await bar.getAttribute('aria-valuetext'));
}
test('fresh direct progress, PPC, alerts and orders load all sources and recover from failure in both widths',async()=>{
 const browser=await chromium.launch({headless:true});try{for(const width of [1440,390]){
  for(const view of ['progress','ppc','system-alerts','work-orders']){
   const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+`/tests/fixtures/release-02217.html?view=${view}&slow`);
   await page.getByRole('heading',{name:view==='progress'?'پیشرفت اجرا':view==='ppc'?'مرکز برنامه‌ریزی تولید':view==='system-alerts'?'نیازمند اقدام':'ابلاغ برنامهٔ تولید',exact:true}).waitFor();
   assert.equal(await page.getByText('✓ هیچ مورد بازی نیازمند اقدام نیست.',{exact:true}).count(),0);
   if(view==='progress'){await assertScopeAchievement(page);assert.ok((await page.evaluate(()=>JSON.parse(document.body.dataset.calls))).some(([path])=>path==='/api/workflow-records'));}
   if(view==='ppc'){await page.getByText(/محاسبهٔ نیاز مواد کامل نیست/).waitFor();assert.equal(await page.getByText('۶٬۸۰۶',{exact:true}).count(),0);const mrpTab=page.getByRole('tab',{name:'نیاز مواد MRP',exact:true});if(await mrpTab.count())await mrpTab.click();else await page.getByRole('button',{name:'ریز MRP و پیشنهاد خرید',exact:true}).click();assert.equal(await page.getByText('پلاستیک محلی',{exact:true}).count(),0,'partial material totals must also be excluded');}
   if(view==='system-alerts'){await page.getByRole('heading',{name:'خریدهای منتظر تأیید',exact:true}).waitFor();await page.getByRole('heading',{name:'بچ‌های منتظر بازرسی QC',exact:true}).waitFor();}
   if(view==='work-orders')await page.getByText('LOCAL-ORDER',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,view+' '+width);assert.deepEqual(errors,[]);
   await page.screenshot({path:`output/release-02217/${view}-${width}.png`,fullPage:true});await page.close();
  }
  const page=await browser.newPage({viewport:{width,height:1000}});await page.goto(base+'/tests/fixtures/release-02217.html?view=progress&fail=/api/production-kpis&manual-retry');await page.getByRole('heading',{name:'پیشرفت اجرا',exact:true}).waitFor();const retryDetails=page.locator('.planning-progress-report');await retryDetails.waitFor();if(!await retryDetails.evaluate(el=>el.open))await retryDetails.locator('summary').click();await page.getByText('خطای محلی دریافت داده؛ تلاش مجدد کنید.',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>window.__releaseFixtureOnline),false);await page.getByRole('button',{name:'تلاش دوباره',exact:true}).click();assert.equal(await page.evaluate(()=>window.__releaseFixtureOnline),true);await assertScopeAchievement(page);await page.close();
 }}finally{await browser.close();}
});
test('daily report uses the real Jalali calendar and profile verifies SMS opt-in in both widths',async()=>{
 const browser=await chromium.launch({headless:true});try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/tests/fixtures/release-02217.html?view=daily-reports');await page.getByLabel('محدودهٔ تاریخ',{exact:true}).selectOption('day');await page.getByRole('button',{name:'باز کردن تقویم تاریخ گزارش',exact:true}).click();await page.locator('.calendar-days').waitFor();
  const calendar=await page.locator('.calendar-popover').boundingBox();assert.ok(calendar.x>=0&&calendar.x+calendar.width<=width,'open calendar must stay inside viewport');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'open calendar causes horizontal overflow');await page.screenshot({path:`output/release-02217/calendar-open-${width}.png`,fullPage:true});
  await page.locator('.calendar-days button').filter({hasText:/^۱۵$/}).click();await page.locator('.calendar-popover').waitFor({state:'hidden'});assert.match(await page.getByRole('textbox',{name:'تاریخ گزارش شمسی',exact:true}).inputValue(),/۱۵$/);
  await page.getByText('گزارشی با این شرایط پیدا نشد.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`output/release-02217/daily-${width}.png`,fullPage:true});
  await page.goto(base+'/tests/fixtures/release-02217.html?view=profile');await page.getByRole('button',{name:'بازکردن امنیت ورود',exact:true}).click();await page.getByRole('heading',{name:'روش‌های ورود به حساب',exact:true}).waitFor();
  const section=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'روش‌های ورود به حساب',exact:true})});
  await section.getByLabel('رمز عبور فعلی',{exact:true}).fill('local-password');await section.getByRole('button',{name:'دریافت کد فعال‌سازی',exact:true}).click();await section.getByLabel('رمز پیامکی',{exact:true}).fill('123456');await section.getByRole('button',{name:'تأیید شماره و فعال‌سازی',exact:true}).click();await section.getByText('ورود با رمز پیامکی فعال شد.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:`output/release-02217/profile-${width}.png`,fullPage:true});assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});
