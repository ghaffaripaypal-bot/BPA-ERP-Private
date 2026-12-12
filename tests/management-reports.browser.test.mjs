import test from 'node:test';import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import XLSX from 'xlsx-js-style';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(async error=>{if(!process.env.USERPROFILE)throw error;return import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);});
const base=(process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4173')+'/tests/fixtures/management-reports.html';
test('person filter distinguishes identical names and unknown legacy records in browser and workbook',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?report=performance&identity=1');await page.locator('.report-kpis').waitFor();
  const select=page.locator('[name=reportPerson]');assert.equal(await select.locator('option').count(),4);
  assert.equal(await select.locator('option[value="id:A"]').innerText(),'همنام · 0012');assert.equal(await select.locator('option[value="id:B"]').innerText(),'همنام · 0023');
  await select.selectOption('id:A');let rows=page.locator('.management-reports tbody tr');assert.equal(await rows.count(),2);assert.match((await rows.allInnerTexts()).join(' '),/همنام · 0012/);assert.match((await rows.allInnerTexts()).join(' '),/نام قبلی · 0012/);
  let dl=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();let book=XLSX.readFile(await (await dl).path());let exported=XLSX.utils.sheet_to_json(book.Sheets['گزارش']);assert.equal(exported.length,2);assert.deepEqual(exported.map(r=>r['پرسنل']),['همنام · 0012','نام قبلی · 0012']);
  await select.selectOption('id:B');assert.equal(await rows.count(),1);assert.match(await rows.innerText(),/۰:۳۰/);assert.match(await rows.innerText(),/همنام · 0023/);
  dl=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();book=XLSX.readFile(await (await dl).path());exported=XLSX.utils.sheet_to_json(book.Sheets['گزارش']);assert.equal(exported[0]['پرسنل'],'همنام · 0023');
  await select.selectOption('unknown');assert.equal(await rows.count(),1);assert.match(await rows.innerText(),/۰:۲۰/);
  await page.goto(base+'?report=performance&identity=1&person='+encodeURIComponent('همنام'));await page.locator('.report-kpis').waitFor();assert.equal(await rows.filter({hasText:'همنام'}).count(),0);assert.match(await page.locator('[name=reportPerson]').innerText(),/فیلتر نامعتبر/);
 }finally{await browser.close();}
});
test('person product report and Excel include helpers without repeating team output; product filter also scopes labor',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?report=performance&team=1');await page.locator('.report-kpis').waitFor();
  await page.locator('[name=reportProduct]').selectOption('محصول الف');
  const table=page.locator('.management-reports tbody');
  assert.match(await table.innerText(),/نفر اصلی/);assert.match(await table.innerText(),/نفر کمکی/);assert.doesNotMatch(await table.innerText(),/اپراتور دیگر/);
  assert.match(await table.innerText(),/گروهی؛ بدون ارزیابی فردی/);assert.match(await table.innerText(),/۰:۰۱/);
  let dl=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();let book=XLSX.readFile(await (await dl).path());
  let rows=XLSX.utils.sheet_to_json(book.Sheets['گزارش']);assert.equal(rows.length,3);assert.deepEqual(rows.map(r=>r['پرسنل']),['نفر اصلی · 0012','نفر کمکی · 0023','نفر اصلی · 0012']);assert.equal(rows[2]['ماژول'],'پاکسازی');assert.notEqual(rows[2]['خروجی'],1250);
  assert.equal(rows[0]['خروجی'],1250);assert.notEqual(rows[1]['خروجی'],1250);assert.equal(rows[1]['ساعت مفید'],7.5);
  await page.locator('[name=reportPerson]').selectOption('id:B');assert.doesNotMatch(await table.innerText(),/نفر اصلی/);assert.match(await table.innerText(),/نفر کمکی/);assert.match(await table.innerText(),/۷:۳۰/);
  dl=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();book=XLSX.readFile(await (await dl).path());rows=XLSX.utils.sheet_to_json(book.Sheets['گزارش']);assert.equal(rows.length,1);assert.equal(rows[0]['پرسنل'],'نفر کمکی · 0023');assert.equal(rows[0]['ساعت مفید'],7.5);assert.notEqual(rows[0]['خروجی'],1250);assert.equal(XLSX.utils.sheet_to_json(book.Sheets['دامنه گزارش']).find(r=>r['دامنه']==='پرسنل')['مقدار'],'نفر کمکی · 0023');
  await page.goto(base+'?report=labor&team=1');await page.locator('.report-kpis').waitFor();
  const supportRows=page.locator('.management-reports tbody tr').filter({hasText:'پاکسازی'});assert.equal(await supportRows.count(),3);const supportText=(await supportRows.allInnerTexts()).join('\n');assert.match(supportText,/محصول نامشخص/);assert.match(supportText,/۰:۰۱/);
  await page.locator('[name=reportProduct]').selectOption('محصول الف');
  assert.match(await table.innerText(),/محصول الف/);assert.match(await table.innerText(),/پاکسازی/);assert.doesNotMatch(await table.innerText(),/محصول ب/);
  dl=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();book=XLSX.readFile(await (await dl).path());rows=XLSX.utils.sheet_to_json(book.Sheets['گزارش']);assert.equal(rows.length,2);assert.ok(rows.every(r=>r['محصول / فعالیت']!=='محصول ب'));assert.equal(rows.find(r=>r['محصول / فعالیت']==='پاکسازی')['محصول مرتبط'],'محصول الف');assert.equal(rows.find(r=>r['محصول / فعالیت']==='پاکسازی')['نفر-ساعت'],1/60);
 }finally{await browser.close();}
});
test('direct report waits for complete data, never invents zero after failure',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base);await page.getByText('۲۲',{exact:true}).first().waitFor();
  assert.match(await page.locator('.report-kpis').innerText(),/۲۲/);
  assert.equal(await page.evaluate(()=>window.reportCalls.some(u=>u.startsWith('/api/production-kpis'))),true);assert.equal(await page.evaluate(()=>window.reportCalls.some(u=>u.startsWith('/api/production-plans'))),false);
  await page.goto(base+'?error');await page.locator('[role=alert]').waitFor();assert.equal(await page.locator('.report-kpis').count(),0);
 }finally{await browser.close();}
});
test('report selection, person and range survive reload, keyboard selection follows RTL',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto(base+'?report=performance&person='+encodeURIComponent('id:U1'));
  await page.locator('.report-kpis').waitFor();assert.equal(await page.locator('tbody tr').count(),1);
  await page.getByRole('tab',{name:'عملکرد پرسنل',exact:true}).focus();await page.keyboard.press('ArrowLeft');await page.getByRole('tab',{name:'نفر-ساعت محصول',exact:true}).getAttribute('aria-selected').then(v=>assert.equal(v,'true'));
  assert.equal(new URL(page.url()).searchParams.get('report'),'labor');await page.reload();await page.locator('.report-kpis').waitFor();assert.equal(await page.getByRole('tab',{name:'نفر-ساعت محصول',exact:true}).getAttribute('aria-selected'),'true');
  await page.goto(base+'?report=injection');await page.locator('.report-kpis').waitFor();
  await page.getByRole('button',{name:'باز کردن تقویم از تاریخ',exact:true}).click();await page.locator('.calendar-popover button').filter({hasText:/^۲۷$/}).click();
  await page.getByRole('button',{name:'باز کردن تقویم تا تاریخ',exact:true}).click();await page.locator('.calendar-popover button').filter({hasText:/^۱$/}).click();
  assert.match(await page.locator('[role=alert]').innerText(),/پایان/);assert.equal(await page.getByRole('button',{name:'اعمال بازه',exact:true}).isDisabled(),true);
  assert.match(await page.locator('.report-kpis').innerText(),/در بازه انتخابی/,'previous valid documentary report remains visible');
 }finally{await browser.close();}
});
test('table export includes all matching rows beyond visible page; print exposes complete rows',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?report=performance');await page.locator('.report-kpis').waitFor();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل نتایج جست‌وجو',exact:true}).click();const file=await download;
  const book=XLSX.readFile(await file.path());assert.equal(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]).length,73);
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));assert.equal(await page.locator('.collection-print-table tbody tr').count(),73);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));assert.equal(await page.locator('.collection-print-table').count(),0);
 }finally{await browser.close();}
});
test('report title and controls precede detail, mobile tabs fit, and long tables page',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:844}});await page.goto(base+'?report=performance');await page.locator('.report-kpis').waitFor();
  assert.ok((await page.locator('h1').boundingBox()).y<150);
  assert.ok((await page.locator('.report-kpis').boundingBox()).y<800);
  assert.ok(await page.locator('.management-reports tbody tr').count()<=25);
  assert.match(await page.locator('.collection-pages').innerText(),/صفحه/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.close();
 }}finally{await browser.close();}
});
test('every report tab loads without JS errors or extra sources in desktop and mobile',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,390]){
  for(const report of ['production','injection','quality','inventory','performance','labor','audit']){
   const page=await browser.newPage({viewport:{width,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'?report='+report);if(report==='production')await page.locator('.scope-effective').waitFor();else await page.getByText(/آخرین دریافت موفق/).waitFor();
   assert.equal(await page.locator('.form-error').count(),0,report);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,report);assert.deepEqual(errors,[],report);
   if(report==='audit'){assert.match(await page.locator('tbody').innerText(),/تهران/);assert.match(await page.locator('tbody').innerText(),/ارزیابی/);}
   if(report==='inventory')assert.match(await page.locator('.report-scope').innerText(),/لحظه‌ای/);
   await page.close();
  }
 }}finally{await browser.close();}
});
test('production review person and status filters scope table and summary without approval',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?review');await page.getByRole('heading',{name:'عملکرد پرسنل مونتاژ',exact:true}).waitFor();
  await page.locator('select[name=reviewPerson]').selectOption('پرسنل ب');assert.doesNotMatch(await page.locator('.production-performance-report tbody').first().innerText(),/پرسنل الف/);
  await page.locator('select[name=reviewStatus]').selectOption('pending_supervisor');assert.match(await page.locator('.production-performance-report').innerText(),/۰/);
  assert.equal(await page.getByRole('button',{name:'تأیید',exact:true}).count(),0);
 }finally{await browser.close();}
});

test('production review shows actual ungraded records and team labor without an individual grade or repeated output',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?review&reviewReported');
  const solo=page.locator('[data-workbench-record=REVIEW-OPEN]');
  await solo.waitFor({timeout:5000});
  assert.match(await solo.innerText(),/بدون استاندارد/);
  assert.match(await solo.innerText(),/۱۲/);
  const team=page.locator('[data-workbench-record=REVIEW-TEAM]');
  assert.match(await team.innerText(),/همکار کمکی/);
  assert.match(await team.innerText(),/۳۰ دقیقه/);
  assert.match(await team.innerText(),/بدون ارزیابی فردی/);
  assert.equal(await team.getByRole('cell',{name:'۳۰',exact:true}).count(),1);
  assert.equal(await team.getByRole('cell',{name:'۲۰',exact:true}).count(),1);
  assert.match(await page.locator('[data-workbench-record=REVIEW-SUPPORT]').innerText(),/بدون ارزیابی تولید/);
  await page.locator('select[name=reviewPerson]').selectOption('همکار کمکی');
  assert.equal(await page.locator('[data-workbench-record]').count(),1);
  assert.equal(await team.getByRole('button',{name:'تأیید',exact:true}).count(),0);
  assert.doesNotMatch(await page.locator('.production-performance-report tbody').last().innerText(),/همکار کمکی/);
  await page.locator('select[name=reviewStatus]').selectOption('approved');
  assert.equal(await page.locator('[data-workbench-record]').count(),0);
  await page.goto(base+'?review&reviewLoadError');
  await page.getByRole('alert').filter({hasText:'خطای آزمایشی دریافت ثبت‌ها'}).waitFor();
  await page.goto(base+'?review&reviewDenied');
  await page.getByRole('status').filter({hasText:'دسترسی مشاهدهٔ ثبت‌های ماژول'}).waitFor();
 }finally{await browser.close();}
});

test('monthly scope controls do not pretend to filter the independent order-date supply detail',{timeout:15000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base);await page.locator('.report-kpis').waitFor();
  assert.equal(await page.locator('select[name=reportProduct]').count(),0);assert.equal(await page.locator('[name=kpiProduct]').count(),1);
  await page.getByText('جزئیات تأمین و پیشرفت دستورهای اجرایی',{exact:true}).click();
  const detail=page.locator('article').filter({has:page.getByRole('heading',{name:'پیشرفت واقعی تأمین و تولید',exact:true})});await detail.getByText(/بازه بر مبنای تاریخ دستور اجرایی/).waitFor();assert.match(await detail.innerText(),/تمام تاریخ‌ها/);
 }finally{await browser.close();}
});

test('injection materials have an independent part scope and complete kilogram export',{timeout:15000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base+'?report=injection');await page.locator('.report-kpis').waitFor();
  await page.locator('select[name=reportProduct]').selectOption('محصول الف');
  const materials=page.locator('article').filter({has:page.getByRole('heading',{name:'تحویل، مصرف و برگشت مواد',exact:true})});
  assert.match(await materials.innerText(),/قطعه مستقل/);assert.match(await page.locator('.report-scope').innerText(),/فیلتر مستقل/);
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();const book=XLSX.readFile(await (await download).path());
  const rows=XLSX.utils.sheet_to_json(book.Sheets['درخواست مواد']);assert.equal(rows.length,1);assert.equal(rows[0]['مانده (کیلوگرم)'],3);
  await page.locator('[name=reportMaterialPart]').selectOption('قطعه مستقل');assert.equal(new URL(page.url()).searchParams.get('part'),'قطعه مستقل');
 }finally{await browser.close();}
});

test('quality report counts only open cases after reinspection, disposal and legacy closure',async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:920}});
   await page.goto(base+'?report=quality&ncr');
   const count=page.locator('.report-kpis article').filter({hasText:'NCR باز'}).locator('strong');
   await count.waitFor();
   if(process.env.BPA_BROWSER_ARTIFACT_ROOT)await page.screenshot({path:join(process.env.BPA_BROWSER_ARTIFACT_ROOT,'quality-'+width+'.png'),fullPage:true});
   assert.equal(await count.innerText(),'۲');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.goto(base.replace('management-reports.html','uiux-report.html?scenario=ncr&legacy'));
   const filter=page.locator('.ncr-page select').first();
   await page.locator('.warehouse-kpis').waitFor();
   await filter.selectOption('closed');
   assert.equal(await page.locator('[data-workbench-record]').count(),4);
   if(process.env.BPA_BROWSER_ARTIFACT_ROOT)await page.screenshot({path:join(process.env.BPA_BROWSER_ARTIFACT_ROOT,'ncr-'+width+'.png'),fullPage:true});
   await filter.selectOption('open');
   assert.equal(await page.locator('[data-workbench-record]').count(),2);
   await page.goto(base.replace('management-reports.html','flow-report.html?report=flow&ncr&from=1405/08/30&to=1405/09/01'));
   await page.getByText('شواهد و مواد WO',{exact:true}).click();
   const table=page.locator('.flow-order .flow-table-scroll').first();
   assert.match(await table.innerText(),/قبول اصلاح/);
   assert.match(await table.innerText(),/تحویل به انبار ضایعات/);
   const status=table.locator('td:last-child').filter({hasText:'قبول اصلاح'});
   await status.scrollIntoViewIfNeeded();
   assert.ok(await status.isVisible());
   assert.match(await status.innerText(),/تاریخ ثبت بازرسی/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(process.env.BPA_BROWSER_ARTIFACT_ROOT)await page.locator('.flow-order').screenshot({path:join(process.env.BPA_BROWSER_ARTIFACT_ROOT,'flow-'+width+'.png')});
   await page.close();
  }
 }finally{await browser.close();}
});
