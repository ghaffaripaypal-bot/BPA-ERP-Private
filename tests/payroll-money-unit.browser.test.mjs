import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import fs from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const shown=v=>String(v??'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٬،,]/g,'');
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));

test('actual PayrollView Rial labels and binary import/export at 1440/390',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
  await fs.mkdir('output/finance-unit96/fix1-screenshots',{recursive:true});
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/payroll-money96.html',{waitUntil:'domcontentloaded',timeout:60000});
   await page.locator('[data-advance-period] label:nth-child(2) select').selectOption('7');
   await page.locator('#payroll-entry-form').waitFor();
   assert.equal(await page.locator('td').filter({hasText:/^1405\/07$/}).count(),0,'FIN11 periods displayed with Persian digits');
   assert.ok(await page.locator('td').filter({hasText:/^۱۴۰۵\/۰۷$/}).count()>0);
   assert.match(await page.locator('[data-payroll-money-policy]').innerText(),/ذخیره.*ورود.*ریال/);
   for(const name of ['baseSalary','overtimeAmount','undertimeAmount','lunchCost','disciplinaryFine','performanceFine','performanceReward','advanceDeduction','insuranceDeduction','taxDeduction','otherEarnings','otherDeductions','serviceDriverCost'])assert.match(await page.locator(`#payroll-entry-form input[name=${name}]`).locator('..').innerText(),/ریال/,name);
   const ledger=page.locator('article').filter({has:page.getByRole('heading',{name:'دفتر جرایم گزارش روزانه',exact:true})});
   const person=ledger.getByText(/پرسنل ساختگی · جمع جریمه/);
   assert.match(await person.innerText(),/۲٬۰۰۰٬۰۰۰ ریال/);
   assert.equal(await ledger.locator('tbody').isVisible(),false);
   await person.click();
   assert.equal(await ledger.locator('tbody').isVisible(),true);
   await ledger.locator('[data-label="جریمه (ریال)"]').scrollIntoViewIfNeeded();
   assert.match(await ledger.innerText(),/جریمه \(ریال\)/);assert.equal(await ledger.locator('[data-label="جریمه (ریال)"]').innerText(),'۲٬۰۰۰٬۰۰۰');
   for(const label of ['پاداش','مساعده','ناخالص','کسورات','خالص'])assert.equal(await page.locator(`td[data-label="${label} (ریال)"]`).count(),1);
   assert.match(await page.locator('.payroll-page').evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await ledger.screenshot({path:`output/finance-unit96/fix1-screenshots/ledger-${width}.png`});
   await page.locator('#payroll-entry-form').screenshot({path:`output/finance-unit96/fix1-screenshots/form-${width}.png`});
   await page.getByRole('button',{name:'ویرایش',exact:true}).click();await page.locator('#payroll-entry-form h3').filter({hasText:'ویرایش ردیف حقوق'}).waitFor();
   const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'خروجی Excel',exact:true}).click();const download=await downloadPromise;
   const bytes=await fs.readFile(await download.path()),workbook=XLSX.read(bytes,{type:'buffer'}),matrix=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1});
   assert.equal(matrix[1][matrix[0].indexOf('جریمه_عدم_گزارش_روزانه (ریال)')],2000000);assert.equal(matrix[1][matrix[0].indexOf('جریمه_انضباطی (ریال)')],100000);assert.equal(matrix[1][matrix[0].indexOf('خالص (ریال)')],18000001);
   await page.getByRole('tab',{name:'ورود و مغایرت‌گیری',exact:true}).click();
   const file=page.locator('.payroll-import-card input[type=file]').first();
   for(const unit of ['تومان','IRT','USD','ریال / تومان']){
    const bad=XLSX.utils.book_new();XLSX.utils.book_append_sheet(bad,XLSX.utils.aoa_to_sheet([['نام و نام خانوادگی',`جریمه انضباطی (${unit})`],['پرسنل ساختگی',200000]]),'آبان');
    await file.setInputFiles({name:`حقوق 1405-${unit}.xlsx`,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(bad,{type:'buffer',bookType:'xlsx'})});
    await page.locator('.form-error').filter({hasText:'واحد ستون'}).waitFor();assert.match(await page.locator('.form-error').innerText(),/جریمه انضباطی.*ریال/);assert.equal(await page.evaluate(()=>window.__writes.length),0);assert.equal(await page.locator('[data-advance-period] label:nth-child(2) select').inputValue(),'7');
   }
   await page.locator('.form-error').screenshot({path:`output/finance-unit96/fix1-screenshots/rejected-${width}.png`});
   await page.getByRole('tab',{name:'محاسبات دوره',exact:true}).click();await page.locator('#payroll-entry-form h3').filter({hasText:'ویرایش ردیف حقوق'}).waitFor();assert.equal(shown(await page.locator('#payroll-entry-form input[name=baseSalary]').inputValue()),'24000000');assert.equal(await page.locator('#payroll-entry-form textarea[name=notes]').inputValue(),'ردیف انتخابی محفوظ');
   await page.getByRole('tab',{name:'ورود و مغایرت‌گیری',exact:true}).click();
   await file.setInputFiles({name:'گزارش حقوق 1405.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
   await page.locator('.form-error').filter({hasText:'گزارش خروجی حقوق سامانه'}).waitFor();assert.match(await page.locator('.form-error').innerText(),/گزارش.*قالب ورودی/);
   assert.equal(await page.evaluate(()=>window.__writes.length),0);assert.equal(await page.locator('[data-advance-period] label:nth-child(2) select').inputValue(),'7');
   await page.locator('.form-error').screenshot({path:`output/finance-unit96/fix1-screenshots/report-rejected-${width}.png`});
   await page.getByRole('tab',{name:'محاسبات دوره',exact:true}).click();await page.locator('#payroll-entry-form h3').filter({hasText:'ویرایش ردیف حقوق'}).waitFor();
   assert.equal(shown(await page.locator('#payroll-entry-form input[name=baseSalary]').inputValue()),'24000000');assert.equal(await page.locator('#payroll-entry-form textarea[name=notes]').inputValue(),'ردیف انتخابی محفوظ');
   await page.getByRole('tab',{name:'ورود و مغایرت‌گیری',exact:true}).click();
   const external=XLSX.utils.book_new();XLSX.utils.book_append_sheet(external,XLSX.utils.aoa_to_sheet([['نام و نام خانوادگی','هزینه ناهار (ریال)','جریمه انضباطی (ریال)','حقوق دریافتی (ریال)','ساعات اضافه کاری'],['پرسنل ساختگی',1234567,100000,18000001,1.5]]),'مهر');
   await file.setInputFiles({name:'حقوق خارجی 1405.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(external,{type:'buffer',bookType:'xlsx'})});await page.waitForFunction(()=>window.__writes.length===1);
   const row=await page.evaluate(()=>window.__writes[0].rows[0]);assert.equal(row.disciplinaryFine,100000);assert.equal(row.netPay,18000001);assert.equal(row.lunchCost,1234567);assert.equal(row.overtimeMinutes,90);
   assert.equal(await page.evaluate(()=>window.__original.dailyReportPenalties[0].amountRial),2000000);
   await page.getByRole('tab',{name:'مساعده',exact:true}).click();
   assert.equal(await page.locator('th').filter({hasText:/^مبلغ \(ریال\)/}).count(),1);assert.equal(await page.locator('th').filter({hasText:/^اقساط \(ریال\)/}).count(),1);
   assert.equal(await page.locator('td[data-label="مبلغ (ریال)"]').count(),1);assert.equal(await page.locator('td[data-label="اقساط (ریال)"]').count(),1);
   await page.locator('.payroll-advance-history').screenshot({path:`output/finance-unit96/fix1-screenshots/advances-${width}.png`});
   await page.goto(server.url+'/tests/fixtures/payroll-money96.html?summary=1',{waitUntil:'domcontentloaded'});
   await page.locator('.personnel-summary select').selectOption('P1');
   await page.getByLabel('از تاریخ',{exact:true}).fill('1405/07/01');await page.getByLabel('تا تاریخ',{exact:true}).fill('1405/07/30');
   await page.getByRole('button',{name:'نمایش گزارش',exact:true}).click();await page.locator('.personnel-summary td[data-label="مبلغ (ریال)"]').waitFor();
   assert.match(await page.locator('.personnel-summary th').last().innerText(),/مبلغ \(ریال\)/);assert.equal(await page.locator('.personnel-summary td[data-label="مبلغ (ریال)"]').innerText(),'۵۱۰٬۰۰۳');
   assert.equal(await page.evaluate(()=>window.__writes.length),0);await page.locator('.personnel-summary').screenshot({path:`output/finance-unit96/fix1-screenshots/personnel-summary-${width}.png`});
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
