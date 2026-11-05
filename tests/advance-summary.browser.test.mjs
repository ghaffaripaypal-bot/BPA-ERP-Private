import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import fs from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));

test('actual PayrollView shares exact advance cohort and guarded authorized drafts at 1440/390',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const page=await browser.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
 const run=expression=>page.evaluate(expression);
 const wait=(expression,label)=>page.waitForFunction(expression,{},{timeout:15000});
 const input=async(selector,value)=>{const field=page.locator(selector);if(await field.evaluate(el=>el.tagName)==='SELECT')await field.selectOption(value);else await field.fill(value);};
 const click=selector=>page.locator(selector).click();
 const tab=label=>page.getByRole('tab',{name:label,exact:true}).click();
 const navigate=async(query='')=>{await page.goto(server.url+'/tests/fixtures/advance-summary95.html'+query,{waitUntil:'domcontentloaded',timeout:60000});await page.locator('.payroll-advance-summary').waitFor();await input('[data-advance-period] label:nth-child(2) select','7');};
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  await navigate();
  assert.equal(await page.locator('#payroll-advance-form input[name=firstDeductionPeriod]').inputValue(),'1405/07');
  await wait("document.querySelector('[data-missing-advance-count]')?.dataset.missingAdvanceCount==='3'",'record count');
  assert.equal(await run("document.querySelector('[data-active-advance-count]').dataset.activeAdvanceCount"),'5');
  assert.equal(await run("document.querySelector('[data-missing-personnel-count]').dataset.missingPersonnelCount"),'2');
  await input('.payroll-advance-history input[type=search]','no-match');
  await click('[data-show-missing-advances]');
  await wait("document.querySelectorAll('[data-advance-id]').length===3",'exact rows after old query cleared');
  assert.deepEqual(await run("[...document.querySelectorAll('[data-advance-id]')].map(el=>el.dataset.advanceId)"),['B','A','I']);
  assert.equal(await run("document.querySelector('.payroll-advance-history input[type=search]').value"),'');
  assert.equal(await run("document.querySelector('[data-advance-id=I]').textContent.includes('غیرفعال')"),true);
  assert.equal(await run("document.querySelector('[data-advance-id=I] [data-create-payroll]')"),null);
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth"),true);
  assert.match(await page.locator('.payroll-advance-summary').evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
  await fs.mkdir('output/advance-summary95/screenshots',{recursive:true});
  await page.screenshot({path:`output/advance-summary95/screenshots/cohort-${width}.png`,fullPage:true});
  await page.locator('[data-advance-id=B]').scrollIntoViewIfNeeded();
  await page.locator('[data-advance-id=B]').screenshot({path:`output/advance-summary95/screenshots/row-${width}.png`});
  await page.locator('[data-advance-id=I]').scrollIntoViewIfNeeded();
  await page.locator('[data-advance-id=I]').screenshot({path:`output/advance-summary95/screenshots/inactive-${width}.png`});
  assert.equal(await page.locator('[data-create-payroll],[data-defer-advance]').evaluateAll(buttons=>buttons.every(button=>button.scrollWidth<=button.clientWidth)),true,'guided action labels must fit their buttons');
  // Existing unsaved-form guard must reject navigation without losing entered values.
  await input('#payroll-advance-form input[name=notes]','پیش‌نویس محفوظ');
  await wait("document.querySelector('#payroll-advance-form').dataset.bpaUnsaved==='true'",'dirty form');
  await click('[data-advance-id=B] [data-create-payroll]');
  assert.equal(await run("document.querySelector('#payroll-advance-form input[name=notes]').value"),'پیش‌نویس محفوظ');
  assert.equal(await run('window.__guardRequests>0'),true);
  assert.equal(await run('window.__writes.length'),0);
  await run('window.__allowGuard=true');
  await click('[data-advance-id=B] [data-create-payroll]');
  await wait("document.querySelector('#payroll-entry-form select[name=personnelId]')?.value==='P1'",'draft person');
  assert.equal(await run("document.querySelector('#payroll-entry-form input[name=periodLabel]').value"),'1405/07');
  assert.equal(await run("document.querySelector('#payroll-entry-form input[name=advanceDeduction]').value"),'۰');
  assert.equal(await run('window.__writes.length'),0);
  // Saving the ordinary draft changes state through the existing mutation response.
  await run("document.querySelector('#payroll-entry-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))");
  await wait("document.querySelector('[data-missing-advance-count]')?.dataset.missingAdvanceCount==='1'",'successful payroll response excludes both advances for same person');
  await tab('مساعده');
  await wait("document.querySelectorAll('[data-advance-id]').length===1",'filtered table rederived');
  await click('[data-advance-id=I] [data-defer-advance]');
  await wait("document.querySelector('#payroll-advance-form input[name=firstDeductionPeriod]')?.value==='1405/07'",'existing revision form');
  await input('#payroll-advance-form input[name=firstDeductionPeriod]','۱۴۰۵/۰۹');
  await run("document.querySelector('#payroll-advance-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))");
  await wait("document.querySelector('[data-missing-advance-count]')?.dataset.missingAdvanceCount==='0'",'all resolved');
  assert.equal(await run("document.querySelector('[data-show-missing-advances]')"),null);
  assert.equal(await run("document.querySelectorAll('[data-advance-id]').length"),0);
  assert.equal(await run("document.querySelector('.payroll-advance-history').textContent.includes('موردی باقی نمانده')"),true);
  assert.deepEqual(await run('window.__writes.map(row=>row.action)'),['save-payroll','update-advance']);
  assert.equal(await run("window.__writes[1].id==='I'&&window.__writes[1].expectedRevision==='revision-I'&&window.__writes[1].firstDeductionPeriod==='1405/09'"),true);
  await input('[data-advance-period] label:nth-child(2) select','9');
  await wait("document.querySelector('[data-missing-advance-count]')?.dataset.missingAdvanceCount==='5'",'period recomputes future cohort');
  assert.deepEqual(await run("[...document.querySelectorAll('[data-advance-id]')].map(el=>el.dataset.advanceId)"),['B','A','F','Z','I']);
  await page.screenshot({path:`output/advance-summary95/screenshots/period-${width}.png`,fullPage:true});
  await navigate();
  for(const label of ['ورود و مغایرت‌گیری','محاسبات دوره','حضور و غیاب','مرخصی','ثبت غیبت','گزارش پرسنل و مبنای مرخصی','مساعده','فهرست پرسنل']){
   await tab(label);
   assert.equal(await page.locator('[data-advance-period] label:nth-child(2) select').inputValue(),'7');
   assert.equal(await page.locator('[data-missing-advance-count]').getAttribute('data-missing-advance-count'),'3');
   assert.equal(await page.locator('[data-active-advance-count]').getAttribute('data-active-advance-count'),'5');
  }
  assert.equal(await run('window.__writes.length'),0);
  for(const role of ['view','record','edit']){
   await navigate('?role='+role);await click('[data-show-missing-advances]');
   assert.deepEqual(await page.locator('[data-advance-id]').evaluateAll(rows=>rows.map(row=>row.getAttribute('data-advance-id'))),['B','A','I']);
   assert.equal(await page.locator('[data-create-payroll]').count(),role==='record'?2:0);
   assert.equal(await page.locator('[data-defer-advance]').count(),role==='edit'?3:0);
   if(role==='record'){
    await click('[data-advance-id=A] [data-create-payroll]');
    assert.equal(await page.locator('#payroll-entry-form select[name=personnelId]').inputValue(),'P1');
   }
   if(role==='edit'){
    await click('[data-advance-id=I] [data-defer-advance]');
    assert.equal(await page.locator('#payroll-advance-form select[name=personnelId]').inputValue(),'P4');
   }
   assert.equal(await run('window.__writes.length'),0);
  }
  await navigate();await tab('ورود و مغایرت‌گیری');
  const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['شماره پرسنلی','نام و نام خانوادگی'],['1','پرسنل آزمایشی 1']]),'مهر');
  await page.locator('.payroll-import-card input[type=file]').first().setInputFiles({name:'حقوق 1405.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(workbook,{type:'buffer',bookType:'xlsx'})});
  await wait("document.querySelector('[data-missing-advance-count]')?.dataset.missingAdvanceCount==='1'",'successful import rederives summary');
  await click('[data-show-missing-advances]');
  assert.deepEqual(await page.locator('[data-advance-id]').evaluateAll(rows=>rows.map(row=>row.getAttribute('data-advance-id'))),['I']);
  assert.deepEqual(await run('window.__writes.map(row=>row.action)'),['import-payroll']);
  // A fresh ordinary mutation response can satisfy the warning while navigation awaits its guard.
  await navigate();await click('[data-show-missing-advances]');await click('[data-advance-id=B] button[aria-label="ویرایش مساعده MS-B"]');
  await input('#payroll-advance-form input[name=notes]','پیش‌نویس برای بررسی پاسخ تازه');
  await wait("document.querySelector('#payroll-advance-form').dataset.bpaUnsaved==='true'",'dirty revision');
  await run('window.__holdGuard=true;window.__includePayrollRowOnAdvanceSave=true');
  await click('[data-advance-id=B] [data-create-payroll]');
  await wait("typeof window.__pendingGuard==='function'",'pending guard');
  await run("document.querySelector('#payroll-advance-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))");
  await wait("document.querySelector('[data-missing-advance-count]')?.dataset.missingAdvanceCount==='1'",'fresh mutation while pending');
  await run('window.__pendingGuard(true)');
  await page.locator('#payroll-entry-form h3').filter({hasText:'ویرایش ردیف حقوق'}).waitFor();
  assert.equal(await page.locator('#payroll-entry-form select[name=personnelId]').inputValue(),'P1');
  assert.deepEqual(await run('window.__writes.map(row=>row.action)'),['update-advance']);
  for(const query of ['?leaveOnly=1','?tab=shifts']){
   await page.goto(server.url+'/tests/fixtures/advance-summary95.html'+query,{waitUntil:'domcontentloaded'});await page.locator('.payroll-page').waitFor();
   assert.equal(await page.locator('.payroll-advance-summary').count(),0);
   assert.equal(await run('window.__writes.length'),0);
  }
 }
 assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
