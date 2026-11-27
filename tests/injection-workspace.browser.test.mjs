import test from 'node:test';import assert from 'node:assert/strict';import path from 'node:path';import {pathToFileURL} from 'node:url';
const fixtureBase=process.env.BPA_INJECTION_FIXTURE_URL||'http://127.0.0.1:4185';
const pw=pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href;

test('filtered injection part shows all matching machines with the same dates and totals',{timeout:60000},async()=>{
 const {chromium}=await import(pw);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:980}});
   await page.clock.setFixedTime(new Date('2026-11-26T08:00:00Z'));
   await page.goto(fixtureBase+'/tests/fixtures/injection-workspace.html?tab=report&role=arefnia');
   await page.getByRole('combobox',{name:'دستگاه',exact:true}).selectOption('M1');
   for(const [field,day] of [['گزارش از تاریخ','۲'],['گزارش تا تاریخ','۳']]){
    await page.getByRole('button',{name:'باز کردن تقویم '+field,exact:true}).click();
    await page.getByRole('dialog',{name:'تقویم '+field,exact:true}).getByRole('button',{name:day,exact:true}).click();
   }
   const dates=async()=>Promise.all(['گزارش از تاریخ','گزارش تا تاریخ'].map(field=>page.getByRole('textbox',{name:field+' شمسی'}).inputValue()));
   const selectedDates=await dates();
   assert.deepEqual(selectedDates,['۱۴۰۵/۰۹/۰۲','۱۴۰۵/۰۹/۰۳']);
   const reportRows=page.locator('.injection-plan-page table tbody tr');
   assert.equal(await reportRows.count(),1);
   await page.getByRole('button',{name:'بر اساس قطعه',exact:true}).click();
   await page.getByRole('combobox',{name:'قطعهٔ تزریقی',exact:true}).selectOption('catalog:A');
   assert.equal(await reportRows.count(),2);
   assert.deepEqual(await dates(),selectedDates);
   assert.deepEqual((await reportRows.locator('td:nth-child(3)').allTextContents()).sort(),['M۱','M۲']);
   const totals=page.getByRole('region',{name:'جمع گزارش تزریق'});
   assert.deepEqual(await totals.locator('strong').allTextContents(),['۱۵۰','۱۳۷','۱۳','۱۲۰']);
   const machines=page.getByRole('region',{name:'آمار به تفکیک دستگاه'});
   assert.deepEqual(await machines.locator('strong').allTextContents(),['۹۲ سالم','۴۵ سالم']);
   await page.getByRole('combobox',{name:'قطعهٔ تزریقی',exact:true}).selectOption('catalog:B');
   await page.getByText('در فیلتر و بازهٔ انتخابی سابقهٔ تزریقی پیدا نشد.',{exact:true}).waitFor();
   assert.equal(await totals.count(),0);
   await page.getByRole('button',{name:'بر اساس دستگاه',exact:true}).click();
   assert.equal(await page.getByRole('combobox',{name:'دستگاه',exact:true}).inputValue(),'M1');
   assert.deepEqual(await dates(),selectedDates);
   assert.equal(await reportRows.count(),1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.close();
  }
 }finally{await browser.close();}
});

test('injection programs preserve part dates, page complete batches and retain fixed role actions',{timeout:60000},async()=>{
 const {chromium}=await import(pw),b=await chromium.launch({channel:'chrome',headless:true});try{const p=await b.newPage();
 for(const width of [1440,390]){await p.setViewportSize({width,height:1000});await p.goto(fixtureBase+'/tests/fixtures/injection-workspace.html?role=yazdan');await p.getByRole('heading',{name:'برنامه تزریق',exact:true}).waitFor();
  if(width===390){assert.equal(await p.locator('.injection-program').count(),20);await p.locator('[data-program="P0"] summary').click();const dates=await p.locator('[data-program="P0"] .injection-part-dates').allTextContents();assert.ok(dates[0].includes('۱۴۰۵/۰۷/۲۷'));assert.ok(dates[1].includes('۱۴۰۵/۰۷/۲۹'));}
  const selector=id=>width===390?`.injection-plan-cards [data-part="${id}"]`:`.injection-list-table tr[data-workbench-record="${id}"]`,approve=p.locator(selector('P0')).getByRole('button',{name:'تأیید همین قالب',exact:true});
  assert.ok(await approve.evaluate(x=>x.getBoundingClientRect().height)>=44);await p.getByRole('button',{name:'نمایش ۲۰ برنامهٔ بعدی',exact:true}).click();assert.equal(await p.locator('.injection-program').count(),23);await approve.click();await p.getByText('وضعیت برنامه ثبت شد.',{exact:true}).waitFor();assert.equal(await p.locator('.operation-recovery').count(),0);
  const posts=await p.evaluate(()=>window.testPosts);assert.equal(posts.length,1);assert.equal(posts[0].action,'approve');assert.equal(posts[0].id,'P0');await p.locator(selector('P0-2')).getByRole('button',{name:'تأیید همین قالب',exact:true}).waitFor();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.screenshot({path:`output/uiux-p1-preview/task4-${width}.png`,fullPage:true});}
 for(const role of ['vahedi','arefnia']){await p.goto(`${fixtureBase}/tests/fixtures/injection-workspace.html?role=${role}`);await p.getByRole('heading',{name:'برنامه تزریق',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'تأیید همین قالب',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'ویرایش با سابقه',exact:true}).count(),0);if(role==='arefnia'){await p.locator('[data-program="P0"] summary').click();await p.getByRole('button',{name:'شروع اجرا',exact:true}).first().click();await p.waitForFunction(()=>window.testPosts.length===1);assert.equal((await p.evaluate(()=>window.testPosts))[0].action,'start');}}
 }finally{await b.close();}
});

test('mobile notification target opens the visible matching part instead of a hidden table row',{timeout:30000},async()=>{
 const {chromium}=await import(pw),b=await chromium.launch({channel:'chrome',headless:true});try{const p=await b.newPage({viewport:{width:390,height:1000}});await p.goto(fixtureBase+'/tests/fixtures/injection-workspace.html?role=arefnia');await p.locator('[data-program="P0"]').waitFor();const result=await p.evaluate(async()=>{const {findVisibleWorkbenchTarget}=await import('/app/lib/workbench-focus.mjs');const row=findVisibleWorkbenchTarget(document.querySelector('main'),'P0-2');return{visible:!!row?.getClientRects().length,card:!!row?.closest('.injection-plan-cards'),open:row?.closest('details')?.open};});assert.deepEqual(result,{visible:true,card:true,open:true});}finally{await b.close();}
});
test('mobile executor starts and completes each part of a multi-part program independently',{timeout:30000},async()=>{
 const {chromium}=await import(pw),b=await chromium.launch({channel:'chrome',headless:true});try{const p=await b.newPage({viewport:{width:390,height:1000}});await p.goto(fixtureBase+'/tests/fixtures/injection-workspace.html?role=arefnia');await p.locator('[data-program="P0"] summary').click();
  const second=p.locator('[data-part="P0-2"]');await second.getByRole('button',{name:'شروع اجرا',exact:true}).click({timeout:3000});await p.getByText('وضعیت برنامه ثبت شد.',{exact:true}).waitFor();assert.equal((await p.evaluate(()=>window.testPosts))[0].id,'P0-2');await second.getByRole('button',{name:'اتمام اجرا',exact:true}).click();await p.waitForFunction(()=>window.testPosts.length===2);assert.equal((await p.evaluate(()=>window.testPosts))[1].action,'complete');assert.equal((await p.evaluate(()=>window.testPosts))[1].id,'P0-2');await p.locator('[data-part="P0"]').getByRole('button',{name:'شروع اجرا',exact:true}).waitFor();assert.equal(await second.getByRole('button',{name:'اتمام اجرا',exact:true}).count(),0);
 }finally{await b.close();}
});
