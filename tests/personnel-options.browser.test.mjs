import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

test('7st personnel choices show every active definition without defaults and preserve a historical edit',{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});
  await page.goto(server.url+'/tests/fixtures/personnel-options.html',{waitUntil:'networkidle'});
  const editor=page.locator('.personnel-editor');await editor.locator('summary').click();
  // Before the fix these are text inputs prefilled with مونتاژ/اپراتور;
  // native datalist matching hides the other defined choices.
  assert.equal(await editor.locator('[name=department]').evaluate(el=>el.tagName),'SELECT');
  const department=editor.locator('select[name=department]'),job=editor.locator('select[name=jobTitle]');
  assert.equal(await department.inputValue(),'');assert.equal(await job.inputValue(),'');
  assert.deepEqual(await department.locator('option').evaluateAll(items=>items.map(item=>item.value)),['','مونتاژ','واحد سفارشی آزمون','کنترل کیفیت']);
  assert.deepEqual(await job.locator('option').evaluateAll(items=>items.map(item=>item.value)),['','اپراتور','سمت سفارشی آزمون','مسئول کنترل کیفیت']);
  await department.selectOption('واحد سفارشی آزمون');await job.selectOption('سمت سفارشی آزمون');
  await editor.locator('[name=personnelNo]').fill('LOCAL-NEW');await editor.locator('[name=fullName]').fill('شخص ساختگی جدید');
  await editor.locator('summary').click();await editor.locator('summary').click();assert.equal(await department.inputValue(),'واحد سفارشی آزمون');
  await editor.getByRole('button',{name:'ذخیره پرونده',exact:true}).click();
  await page.waitForFunction(()=>window.__personnelWrites.length===1);
  const posted=await page.evaluate(()=>window.__personnelWrites[0]);assert.equal(posted.action,'save-personnel');assert.equal(posted.id,'');assert.equal(posted.department,'واحد سفارشی آزمون');assert.equal(posted.jobTitle,'سمت سفارشی آزمون');
  assert.equal(await department.inputValue(),'');assert.equal(await job.inputValue(),'');
  const row=page.locator('.personnel-directory tbody tr').first();if(width===390)await row.getByRole('button',{name:'نمایش جزئیات'}).click();
  await row.getByRole('button',{name:'ویرایش',exact:true}).click();
  assert.equal(await department.inputValue(),'واحد قدیمی خارج از تعاریف');assert.equal(await job.inputValue(),'سمت قدیمی خارج از تعاریف');
  assert.equal(await department.locator('option').count(),5);
  await editor.getByRole('button',{name:'ذخیره پرونده',exact:true}).click();await page.waitForFunction(()=>window.__personnelWrites.length===2);
  const edited=await page.evaluate(()=>window.__personnelWrites[1]);assert.equal(edited.id,'PERSON-LOCAL');assert.equal(edited.department,'واحد قدیمی خارج از تعاریف');assert.equal(edited.jobTitle,'سمت قدیمی خارج از تعاریف');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.close();
 }}finally{await browser.close();await server.close();}
});

test('7st definitions loading, empty, failed and readonly states never invent choices or submit personnel',{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{for(const mode of ['loading','empty','error','readonly']){
  const page=await browser.newPage();await page.goto(server.url+'/tests/fixtures/personnel-options.html?mode='+mode,{waitUntil:'domcontentloaded'});
  if(mode==='readonly'){await page.getByText('این نقش فقط اجازه مشاهده فهرست پرسنل را دارد.').waitFor();assert.equal(await page.locator('.personnel-editor').count(),0);}
  else{
   const editor=page.locator('.personnel-editor');await editor.locator('summary').click();
   if(mode==='loading'){await editor.getByText('در حال دریافت واحدها و سمت‌ها…',{exact:true}).waitFor();assert.equal(await editor.locator('[name=department]').isDisabled(),true);await page.evaluate(()=>window.__releaseDefinitions());}
   if(mode==='empty')await editor.getByText('واحد فعالی تعریف نشده است.',{exact:true}).waitFor();
   if(mode==='error'){
    await editor.getByRole('alert').filter({hasText:'دریافت واحدها و سمت‌ها انجام نشد.'}).waitFor();
    await page.locator('.personnel-directory tbody tr').first().getByRole('button',{name:'ویرایش',exact:true}).click();
    assert.equal(await editor.locator('[name=department]').inputValue(),'واحد قدیمی خارج از تعاریف');
    assert.equal(await editor.locator('[name=jobTitle]').inputValue(),'سمت قدیمی خارج از تعاریف');
    assert.equal(await editor.getByRole('button',{name:'ذخیره پرونده',exact:true}).isDisabled(),true);
    await editor.getByRole('button',{name:'تلاش دوباره',exact:true}).click();
   }
   if(mode!=='empty')await page.waitForFunction(expected=>document.querySelector('select[name=department]')?.options.length===expected,mode==='error'?5:4);
   assert.equal(await editor.locator('[name=department]').inputValue(),mode==='error'?'واحد قدیمی خارج از تعاریف':'');assert.equal(await editor.locator('[name=jobTitle]').inputValue(),mode==='error'?'سمت قدیمی خارج از تعاریف':'');
   if(mode==='empty')assert.equal(await editor.getByRole('button',{name:'ذخیره پرونده',exact:true}).isDisabled(),true);
  }
  assert.equal(await page.evaluate(()=>window.__personnelWrites.length),0);await page.close();
 }}finally{await browser.close();await server.close();}
});

test('personnel edit preserves profile fields and saves scoped direct and acting supervision with its revision',{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});
  await page.goto(server.url+'/tests/fixtures/personnel-options.html?mode=supervision',{waitUntil:'networkidle'});
  const row=page.locator('.personnel-directory tbody tr').first();
  if(width===390)await row.getByRole('button',{name:'نمایش جزئیات'}).click();
  await row.getByRole('button',{name:'ویرایش',exact:true}).click();
  const editor=page.locator('.personnel-editor');
  assert.equal(await editor.getByLabel('شماره پرسنلی',{exact:true}).inputValue(),'LOCAL-ONLY');
  assert.equal(await editor.locator('select[name=jobTitle]').inputValue(),'سمت قدیمی خارج از تعاریف');
  const supervision=editor.getByRole('region',{name:'سرپرستی پرونده'});
  await supervision.getByText('بررسی‌کنندهٔ فعلی مرحلهٔ اول سرپرست چارت آزمون است.',{exact:true}).waitFor();
  await supervision.getByLabel('مدیر مستقیم',{exact:true}).selectOption('DIRECT-LAB');
  await supervision.getByLabel('سرپرست موقت',{exact:true}).selectOption('ACTING-LAB');
  await supervision.getByRole('button',{name:'ذخیرهٔ سرپرستی',exact:true}).click();
  await supervision.getByRole('status').filter({hasText:'سرپرستی این پرونده ذخیره شد.'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__supervisionWrites),[{
   action:'save-personnel-supervision',personnelId:'PERSON-LOCAL',directSupervisorUserId:'DIRECT-LAB',
   actingSupervisorUserId:'ACTING-LAB',expectedRevision:0,
  }]);
  assert.equal(await page.evaluate(()=>window.__personnelWrites.length),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.close();
 }}finally{await browser.close();await server.close();}
});

test('team directory shows the scope returned by leave and hides denied supervision controls',{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(server.url+'/tests/fixtures/personnel-options.html?mode=team',{waitUntil:'networkidle'});
  assert.equal(await page.getByRole('button',{name:/ویرایش مرخصی اپراتور زیرشاخهٔ آزمون/}).count(),0);
  await page.getByRole('tab',{name:'پرسنل زیرمجموعهٔ من',exact:true}).click();
  await page.getByText('اپراتور زیرشاخهٔ آزمون',{exact:true}).waitFor();
  assert.equal(await page.getByText('شخص ساختگی قدیمی',{exact:true}).count(),0);
  assert.equal(await page.getByText('بانک / شبا',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('tab',{name:'ثبت مرخصی',exact:true}).click();
  await page.locator('#payroll-leave-form select[name=personnelId]').selectOption('TEAM-A');
  assert.equal(await page.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).isEnabled(),true);
  await page.goto(server.url+'/tests/fixtures/personnel-options.html?mode=team-stale',{waitUntil:'networkidle'});
  assert.equal(await page.getByRole('button',{name:/ویرایش مرخصی اپراتور زیرشاخهٔ آزمون/}).count(),0);
  await page.goto(server.url+'/tests/fixtures/personnel-options.html?mode=team-none',{waitUntil:'networkidle'});
  assert.equal(await page.getByRole('tab',{name:'پرسنل زیرمجموعهٔ من',exact:true}).count(),0);
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(server.url+'/tests/fixtures/personnel-options.html?mode=supervision-denied',{waitUntil:'networkidle'});
  await page.locator('.personnel-directory tbody tr').first().getByRole('button',{name:'ویرایش',exact:true}).click();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.getByRole('region',{name:'سرپرستی پرونده'}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.__supervisionWrites),[]);
  await page.close();
 }finally{await browser.close();await server.close();}
});
