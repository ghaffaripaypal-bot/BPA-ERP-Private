import test from 'node:test';import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import XLSX from 'xlsx-js-style';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(async error=>{if(!process.env.USERPROFILE)throw error;return import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);});
const base=(process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4173')+'/tests/fixtures/management-reports.html';
test('direct report waits for complete data, never invents zero after failure',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base);await page.getByText('۲۲',{exact:true}).first().waitFor();
  assert.match(await page.locator('.report-kpis').innerText(),/۲۲/);
  assert.equal(await page.evaluate(()=>window.reportCalls.some(u=>u.startsWith('/api/workflow-records'))),true);
  await page.goto(base+'?error');await page.locator('[role=alert]').waitFor();assert.equal(await page.locator('.report-kpis').count(),0);
 }finally{await browser.close();}
});
test('report selection, person and range survive reload, keyboard selection follows RTL',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto(base+'?report=performance&person='+encodeURIComponent('پرسنل 1'));
  await page.locator('.report-kpis').waitFor();assert.equal(await page.locator('tbody tr').count(),1);
  await page.getByRole('tab',{name:'عملکرد پرسنل',exact:true}).focus();await page.keyboard.press('ArrowLeft');await page.getByRole('tab',{name:'نفر-ساعت محصول',exact:true}).getAttribute('aria-selected').then(v=>assert.equal(v,'true'));
  assert.equal(new URL(page.url()).searchParams.get('report'),'labor');await page.reload();await page.locator('.report-kpis').waitFor();assert.equal(await page.getByRole('tab',{name:'نفر-ساعت محصول',exact:true}).getAttribute('aria-selected'),'true');
  await page.goto(base+'?report=production');await page.locator('.report-kpis').waitFor();
  await page.getByRole('button',{name:'باز کردن تقویم از تاریخ',exact:true}).click();await page.locator('.calendar-popover button').filter({hasText:/^۲۷$/}).click();
  await page.getByRole('button',{name:'باز کردن تقویم تا تاریخ',exact:true}).click();await page.locator('.calendar-popover button').filter({hasText:/^۱$/}).click();
  assert.match(await page.locator('[role=alert]').innerText(),/پایان/);assert.equal(await page.getByRole('button',{name:'اعمال بازه',exact:true}).isDisabled(),true);
  assert.match(await page.locator('.report-kpis').innerText(),/۲۲/,'previous valid report remains visible');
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
   await page.goto(base+'?report='+report);await page.getByText(/آخرین دریافت موفق/).waitFor();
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

test('late progress response cannot replace the current product filter',{timeout:15000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const page=await browser.newPage();await page.goto(base);await page.locator('.report-kpis').waitFor();
  await page.evaluate(()=>{window.fetch=((original)=>async(url,init)=>{if(String(url).startsWith('/api/production-progress')){const product=new URL(String(url),location.origin).searchParams.get('product');await new Promise(r=>setTimeout(r,product?30:500));return Response.json({orders:[],totalOrders:product?2:99,limit:200,unassigned:[]});}return original(url,init);})(window.fetch);});
  await page.getByText('جزئیات تأمین و پیشرفت دستورهای اجرایی',{exact:true}).click();
  await page.locator('select[name=reportProduct]').selectOption('محصول الف');await page.waitForTimeout(700);
  const detail=page.locator('article').filter({has:page.getByRole('heading',{name:'پیشرفت واقعی تأمین و تولید',exact:true})});assert.match(await detail.innerText(),/از ۲ برنامه/);assert.doesNotMatch(await detail.innerText(),/۹۹/);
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
