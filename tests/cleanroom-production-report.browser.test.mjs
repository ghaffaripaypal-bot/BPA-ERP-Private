import test from 'node:test';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {join} from 'node:path';import fs from 'node:fs/promises';import XLSX from 'xlsx-js-style';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
const base=(process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185')+'/tests/fixtures/management-reports.html?report=cleanroom&from=1405/07/01&to=1405/07/30';
test('cleanroom report desktop/mobile shows actual product totals, filters, complete RTL workbook and no horizontal overflow',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});try{
  await fs.mkdir('output/cleanroom-production-report',{recursive:true});
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.getByText(/آخرین دریافت موفق/).waitFor();await page.locator('#report-panel-cleanroom .table-panel').first().scrollIntoViewIfNeeded();await page.locator('#report-panel-cleanroom tbody b').filter({hasText:'استپلر'}).first().waitFor();
   assert.match(await page.locator('.report-kpis').innerText(),/۱٬۵۰۰/);
   // Edge innerText omits grid-styled tbody descendants on mobile; verify the
   // actual visible product cell above, and inspect the complete DOM text here.
   assert.match(await page.locator('#report-panel-cleanroom').textContent(),/استپلر/);
   assert.equal(await page.evaluate(()=>window.reportCalls.some(s=>s.startsWith('/api/production-plans'))),false);
   if(width===390)await page.getByRole('button',{name:'فیلترهای گزارش',exact:true}).click();
   await page.locator('[name=reportProduct]').selectOption('تروکار ۱۰');
   assert.match(await page.locator('.report-kpis').innerText(),/۷۴۴/);
   const summary=page.locator('article').filter({has:page.getByRole('heading',{name:'جمع تولید هر محصول',exact:true})});
   assert.doesNotMatch(await summary.textContent(),/استپلر/);
   assert.doesNotMatch(await page.locator('#report-panel-cleanroom th').allTextContents().then(s=>s.join(' ')),/سالم|اصلاح‌شده|اولین تولید|آخرین تولید|تعداد ثبت/);
   assert.match(await summary.innerText(),/تعداد روزهای بسته‌بندی/);
   assert.equal(await page.getByRole('button',{name:'باز کردن تقویم شروع بازه',exact:true}).count(),1);
   assert.equal(await page.getByRole('button',{name:'باز کردن تقویم پایان بازه',exact:true}).count(),1);
   const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();
   const file=await download;const book=XLSX.readFile(await file.path(),{cellStyles:true});
   assert.equal(book.Workbook.Views[0].RTL,true);assert.equal(book.Sheets['جمع تولید هر محصول'].B2.v,744);assert.equal(book.Sheets['جمع تولید هر محصول'].B2.t,'n');assert.equal(book.Sheets['جمع تولید هر محصول'].C2.v,1);
   assert.equal(XLSX.utils.sheet_to_json(book.Sheets['ریز ثبت‌های تولید']).length,62);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.deepEqual(errors,[]);
   await page.screenshot({path:`output/cleanroom-production-report/${width}.png`,fullPage:true});
   await page.goto(base.replace('1405/07/30','1405/07/20'));await page.getByText(/آخرین دریافت موفق/).waitFor();
   assert.match(await page.locator('#report-panel-cleanroom').textContent(),/در این بازه نتیجه‌ای ثبت نشده/);
   await page.close();
  }
 }finally{await browser.close();}
});
