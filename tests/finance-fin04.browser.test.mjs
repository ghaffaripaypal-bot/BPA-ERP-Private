import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import XLSX from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
test('FIN04 page controls preserve row balances and Excel exports every filtered result at desktop and phone widths',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/finance-ledger.html');
   await page.locator('.finance-ledger-table tbody tr').first().waitFor();
   assert.equal(await page.locator('.finance-filter-totals').count(),0,'no duplicate total without filter');
   await page.getByLabel('تعداد ردیف دفتر در صفحه',{exact:true}).selectOption('25');
   assert.equal(await page.locator('.finance-ledger-table tbody tr').count(),25);
   const first=await page.locator('.finance-ledger-table td[data-label="مانده"]').first().innerText();
   await page.getByRole('button',{name:'آخرین صفحه دفتر',exact:true}).click();
   assert.match(await page.locator('.finance-ledger-pagination').innerText(),/۳.*۳/);
   assert.equal(await page.locator('.finance-ledger-table td[data-label="ردیف"]').first().textContent(),'۵۱');
   await page.getByRole('button',{name:'اولین صفحه دفتر',exact:true}).click();
   assert.equal(await page.locator('.finance-ledger-table td[data-label="مانده"]').first().innerText(),first);
   await page.getByLabel('جست‌وجو در گردش حساب',{exact:true}).fill('پرداخت آزمایشی');
   await page.locator('.finance-export-period summary').click();
   const allPending=page.waitForEvent('download');await page.getByRole('button',{name:'دریافت اکسل نتایج فیلتر',exact:true}).click();
   const allDownload=await allPending,allBook=XLSX.read(await fs.readFile(await allDownload.path()),{type:'buffer'});
   const allRows=XLSX.utils.sheet_to_json(allBook.Sheets[allBook.SheetNames[0]],{header:1});
   assert.equal(allRows.length,77,'all 74 filtered rows, beyond the 25-row page');
   assert.equal(allRows.find(row=>row[3]==='پرداخت آزمایشی 37')[7],61000,'original running balance, not recomputed from presentation');
   await page.getByLabel('جست‌وجو در گردش حساب',{exact:true}).fill('ردیف قدیمی قابل جست‌وجو');
   assert.equal(await page.locator('.finance-ledger-table tbody tr').count(),1);
   assert.match(await page.locator('.finance-filter-totals').innerText(),/۱ گردش/);
   const pending=page.waitForEvent('download');await page.getByRole('button',{name:'دریافت اکسل نتایج فیلتر',exact:true}).click();
   const download=await pending,book=XLSX.read(await fs.readFile(await download.path()),{type:'buffer'});
   const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
   assert.equal(rows.length,4);assert.equal(rows[3][3],'ردیف قدیمی قابل جست‌وجو');assert.match(download.suggestedFilename(),/فیلتر/);
   await page.getByRole('button',{name:'ویرایش گردش ردیف قدیمی قابل جست‌وجو',exact:true}).click();
   const dateInput=page.getByRole('textbox',{name:'از تاریخ دفتر شمسی',exact:true});
   await dateInput.focus();
   assert.equal(await dateInput.evaluate(input=>input===document.activeElement),false,'date filters cannot hide an unsaved ledger edit');
   assert.equal(await page.getByRole('form',{name:'ویرایش رکورد گردش',exact:true}).count(),1);
   await page.getByRole('button',{name:'انصراف',exact:true}).click();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await fs.mkdir('output/finance-fin02-fin15/screenshots',{recursive:true});await page.screenshot({path:`output/finance-fin02-fin15/screenshots/fin04-${width}.png`,fullPage:true});
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});

test('petty cash exports an earlier Jalali month through its own account-scoped authorization',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:1000}});
   await page.clock.setFixedTime(new Date('2026-11-18T12:00:00Z'));
   await page.goto(server.url+'/tests/fixtures/finance-ledger.html?scoped-export=1');
   await page.locator('.finance-ledger-table tbody tr').first().waitFor();
   await page.locator('.finance-export-period summary').click();
   await page.getByRole('button',{name:'باز کردن تقویم از تاریخ دفتر',exact:true}).click();
   const fromCalendar=page.getByRole('dialog',{name:'تقویم از تاریخ دفتر',exact:true});
   await fromCalendar.getByRole('button',{name:'ماه قبل',exact:true}).click();
   await fromCalendar.getByRole('button',{name:'۳',exact:true}).click();
   await page.getByRole('textbox',{name:'تا تاریخ دفتر شمسی',exact:true}).fill('۱۴۰۵/۰۷/۰۳');
   const pending=page.waitForEvent('download');
   await page.getByRole('button',{name:'دریافت اکسل دفتر گردش',exact:true}).click();
   const download=await pending,book=XLSX.read(await fs.readFile(await download.path()),{type:'buffer'});
   const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
   assert.equal(rows.length,78);
   assert.ok(rows.slice(3).every(row=>row[1]==='1405/07/03'));
   assert.match(download.suggestedFilename(),/1405-07-03.*1405-07-03/);
   await page.close();
  }
 }finally{await browser.close();await server.close();}
});

test('petty cash Excel exports every filtered row oldest first with actual balances while the screen stays newest first',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:1000}});
   await page.clock.setFixedTime(new Date('2026-10-10T12:00:00Z'));
   await page.goto(server.url+'/tests/fixtures/finance-ledger.html?fin04=1');
   await page.locator('.finance-ledger-table tbody tr').first().waitFor();
   await page.getByLabel('جست‌وجو در گردش حساب',{exact:true}).fill('ویژه');
   await page.locator('.finance-ledger-filters select').selectOption('هدف');
   await page.getByLabel('تعداد ردیف دفتر در صفحه',{exact:true}).selectOption('25');
   await page.getByRole('button',{name:'صفحه بعدی دفتر',exact:true}).click();
   await page.locator('.finance-export-period summary').click();
   async function download(){const pending=page.waitForEvent('download');await page.getByRole('button',{name:'دریافت اکسل دفتر گردش',exact:true}).click();const file=await pending;const book=XLSX.read(await fs.readFile(await file.path()),{type:'buffer',cellNF:true});return {file,sheet:book.Sheets[book.SheetNames[0]],rows:XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1})};}
   let exported=await download();
   assert.equal(exported.rows.length,63,'primary export includes all 60 filtered rows, not the current page or full account');
   assert.deepEqual(exported.rows.slice(3).map(row=>row[8]),Array.from({length:60},(_,i)=>`D-${1+2*i}`));
   async function date(label,day){await page.getByRole('button',{name:new RegExp(`باز کردن تقویم ${label}`)}).click();const calendar=page.getByRole('dialog',{name:new RegExp(`تقویم ${label}`)});await calendar.locator('.calendar-days').getByRole('button',{name:day,exact:true}).click();}
   await date('از تاریخ','۲');
   assert.equal(await page.getByRole('button',{name:'دریافت اکسل دفتر گردش',exact:true}).isDisabled(),true);
   await date('تا تاریخ','۳');
   assert.match(await page.locator('.finance-ledger-pagination').innerText(),/۱.*۲/,'date changes reset to first page');
   assert.equal(await page.locator('.finance-ledger-table tbody tr').count(),25);
   assert.match(await page.locator('.finance-filter-totals').innerText(),/۴۰ گردش/);
   await page.getByRole('button',{name:'صفحه بعدی دفتر',exact:true}).click();
   assert.equal(await page.locator('.finance-ledger-table tbody tr').count(),15);
   exported=await download();
   assert.equal(exported.rows.length,43);
   assert.deepEqual(exported.rows.slice(3).map(row=>row[8]),Array.from({length:40},(_,i)=>`D-${41+2*i}`));
   assert.deepEqual(exported.rows[3].slice(1,9),['1405/07/02','طرف حساب 1','تراکنش ویژه 41','هدف',0,100,95900,'D-41']);
   assert.deepEqual(exported.rows.at(-1).slice(1,9),['1405/07/03','طرف حساب 1','تراکنش ویژه 119','هدف',0,100,88100,'D-119']);
   assert.equal(exported.rows[1][1],96000);assert.equal(exported.rows[1][3],88000);
   assert.match(exported.rows[1][0],/کل حساب/);assert.match(exported.rows[0][9],/ویژه.*هدف.*قدیمی‌ترین/);
   assert.match(exported.file.suggestedFilename(),/1405-07-02.*1405-07-03.*فیلتر/);
   assert.equal(exported.sheet.H4.z,'#,##0');assert.equal(exported.sheet.H4.t,'n');
   const pageIds=await page.locator('.finance-ledger-table td[data-label="سند / ثبت‌کننده"]').allTextContents();
   assert.deepEqual(pageIds.map(text=>text.match(/D-\d+/)?.[0]),exported.rows.slice(3).reverse().slice(25).map(row=>row[8]));
   await page.getByRole('button',{name:'پاک‌کردن فیلترها',exact:true}).click();
   assert.equal(await page.locator('.finance-filter-totals').count(),0);
   await date('از تاریخ','۲');await date('تا تاریخ','۳');
   assert.match(await page.locator('.finance-filter-totals').innerText(),/۸۰ گردش/,'date-only filters have matching totals');
   await date('از تاریخ','۳');await date('تا تاریخ','۲');
   await page.getByRole('alert').filter({hasText:'بازهٔ تاریخ دفتر معتبر نیست.'}).waitFor();
   assert.equal(await page.locator('.finance-filter-totals').count(),0,'invalid dates must not show a false zero total');
   assert.equal(await page.getByRole('button',{name:'دریافت اکسل دفتر گردش',exact:true}).isDisabled(),true);
   await page.getByRole('button',{name:'پاک‌کردن فیلترها',exact:true}).click();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
 }finally{await browser.close();await server.close();}
});
