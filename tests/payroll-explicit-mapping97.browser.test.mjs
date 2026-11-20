import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import fs from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
const fileInput=columns=>{const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([columns.map(c=>c[0]),columns.map(c=>c[1])]),'مهر');return{name:'حقوق خارجی 1405.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(workbook,{type:'buffer',bookType:'xlsx'})};};
const columns=[['نام و نام خانوادگی','شخص ساختگی'],['شماره پرسنلی','MAP97'],['روزهای کارکرد',30],['حقوق دریافتی (ریال)',999],['حقوق پایه (ریال)',20000000],['مبلغ اضافه‌کار (ریال)',1000000],['مبلغ کسرکار (ریال)',100000],['مالیات (ریال)',300000],['کسر بیمه تکمیلی (ریال)',200000],['پاداش تشویقی (ریال)',400000],['ساعات اضافه کاری',95/60]];
test('actual PayrollView explicit financial columns at 1440 and 390',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));await fs.mkdir('output/payroll-mapping97/screenshots',{recursive:true});
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/payroll-mapping97.html',{waitUntil:'domcontentloaded',timeout:60000});
   await page.locator('[data-advance-period] label:nth-child(2) select').selectOption('7');await page.locator('#payroll-entry-form').waitFor();
   assert.match(await page.locator('.payroll-page').evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
   await page.getByRole('button',{name:'ویرایش',exact:true}).click();
   await page.locator('#payroll-entry-form h3').filter({hasText:'ویرایش ردیف حقوق'}).waitFor();
   await page.getByRole('tab',{name:'ورود و مغایرت‌گیری',exact:true}).click();const input=page.locator('.payroll-import-card input[type=file]').first();
   for(const unit of ['تومان','IRT','USD','ریال / تومان']){
    await input.setInputFiles(fileInput(columns.map(([h,v])=>[h==='حقوق پایه (ریال)'?`حقوق پایه (${unit})`:h,v])));await page.locator('.form-error').filter({hasText:'واحد ستون'}).waitFor();assert.equal(await page.evaluate(()=>window.__writes.length),0);assert.equal(await page.locator('[data-advance-period] label:nth-child(2) select').inputValue(),'7');
   }
   await page.locator('.form-error').screenshot({path:`output/payroll-mapping97/screenshots/rejected-${width}.png`});
   await page.getByRole('tab',{name:'محاسبات دوره',exact:true}).click();assert.equal(await page.locator('#payroll-entry-form input[name=baseSalary]').inputValue(),'۳۰٬۰۰۰٬۰۰۰');assert.equal(await page.locator('#payroll-entry-form textarea[name=notes]').inputValue(),'ردیف منتخب محفوظ');
   await page.getByRole('tab',{name:'ورود و مغایرت‌گیری',exact:true}).click();await input.setInputFiles(fileInput(columns));await page.waitForFunction(()=>window.__writes.length===1);
   const row=await page.evaluate(()=>window.__writes[0].rows[0]);
   for(const [key,value]of Object.entries({baseSalary:20000000,overtimeAmount:1000000,undertimeAmount:100000,taxDeduction:300000,insuranceDeduction:200000,otherEarnings:400000,overtimeMinutes:95}))assert.equal(row[key],value,key);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.locator('.payroll-import-card').first().screenshot({path:`output/payroll-mapping97/screenshots/imported-${width}.png`});
   await input.setInputFiles(fileInput(columns.map(([h,v])=>[h,/حقوق پایه|مبلغ اضافه|مبلغ کسر|مالیات/.test(h)?0:v])));await page.waitForFunction(()=>window.__writes.length===2);
   const zero=await page.evaluate(()=>window.__writes[1].rows[0]);for(const key of ['baseSalary','overtimeAmount','undertimeAmount','taxDeduction']){assert.equal(Object.hasOwn(zero,key),true);assert.equal(zero[key],0);}
   await input.setInputFiles(fileInput(columns.filter(([h])=>!/حقوق پایه|مبلغ اضافه|مبلغ کسر|مالیات/.test(h))));await page.waitForFunction(()=>window.__writes.length===3);
   const absent=await page.evaluate(()=>window.__writes[2].rows[0]);for(const key of ['baseSalary','overtimeAmount','undertimeAmount','taxDeduction'])assert.equal(Object.hasOwn(absent,key),false);
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
