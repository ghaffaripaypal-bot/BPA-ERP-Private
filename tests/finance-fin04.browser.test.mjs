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
   assert.equal(allRows[40][3],'پرداخت آزمایشی 37');assert.equal(allRows[40][7],61000,'original running balance, not recomputed from presentation');
   await page.getByLabel('جست‌وجو در گردش حساب',{exact:true}).fill('ردیف قدیمی قابل جست‌وجو');
   assert.equal(await page.locator('.finance-ledger-table tbody tr').count(),1);
   assert.match(await page.locator('.finance-filter-totals').innerText(),/۱ گردش/);
   const pending=page.waitForEvent('download');await page.getByRole('button',{name:'دریافت اکسل نتایج فیلتر',exact:true}).click();
   const download=await pending,book=XLSX.read(await fs.readFile(await download.path()),{type:'buffer'});
   const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
   assert.equal(rows.length,4);assert.equal(rows[3][3],'ردیف قدیمی قابل جست‌وجو');assert.match(download.suggestedFilename(),/فیلتر/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await fs.mkdir('output/finance-fin02-fin15/screenshots',{recursive:true});await page.screenshot({path:`output/finance-fin02-fin15/screenshots/fin04-${width}.png`,fullPage:true});
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
