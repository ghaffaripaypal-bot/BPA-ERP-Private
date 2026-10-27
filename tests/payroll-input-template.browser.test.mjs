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
test('complete downloadable input template binary roundtrip and absent fields at desktop/mobile',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage(),errors=[];page.setDefaultTimeout(60000);page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});await fs.mkdir('output/payroll-mapping97/screenshots',{recursive:true});
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/payroll-mapping97.html',{waitUntil:'domcontentloaded',timeout:60000});
   await page.locator('[data-advance-period] label:nth-child(2) select').selectOption('7');await page.locator('#payroll-entry-form').waitFor();
   assert.match(await page.locator('.payroll-page').evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);
   await page.getByRole('button',{name:'ویرایش',exact:true}).click();
   await page.locator('#payroll-entry-form h3').filter({hasText:'ویرایش ردیف حقوق'}).waitFor();
   await page.getByRole('tab',{name:'ورود و مغایرت‌گیری',exact:true}).click();const input=page.locator('.payroll-import-card input[type=file]').first();
   const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'دریافت قالب کامل ورودی حقوق'}).click();const download=await downloadEvent;
   const bytes=await fs.readFile(await download.path());await fs.writeFile(`output/production-package-20261027/payroll-input-template-${width}.xlsx`,bytes);const workbook=XLSX.read(bytes,{type:'buffer',cellStyles:true});assert.equal(workbook.Workbook.Views[0].RTL,true);assert.ok(workbook.Styles.Fonts.some(font=>font.name==='Vazir'));const sheet=workbook.Sheets[workbook.SheetNames[0]];
   const rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''});assert.equal(rows.length,1,'blank template contains no invented data');
   assert.ok(rows[0].includes('حقوق پایه (ریال)'));assert.ok(rows[0].includes('نام صاحب حساب'));assert.ok(rows[0].includes('نوبت مساعده سال'));assert.equal(workbook.SheetNames[1],'راهنما');
   const values=rows[0].map(header=>header==='نام و نام خانوادگی'?'شخص ساختگی':header==='شماره پرسنلی'?'MAP97':header==='روزهای کارکرد'?30:header==='توضیحات'?'شرح آزمون':header==='اضافه کار دقیقه'?95:header.includes('(ریال)')?123:header.includes('دقیقه')||header.includes('روز')||header==='نوبت مساعده سال'?0:'');
   XLSX.utils.sheet_add_aoa(sheet,[values],{origin:'A2'});
   await input.setInputFiles({name:'BPA-Payroll-Input-1405-07.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(workbook,{type:'buffer',bookType:'xlsx'})});await page.waitForFunction(()=>window.__writes.length===1);
   assert.equal(await page.evaluate(()=>window.__writes[0].periodLabel),'1405/07');const row=await page.evaluate(()=>window.__writes[0].rows[0]);
   for(const key of ['baseSalary','overtimeAmount','undertimeAmount','taxDeduction','lunchCost','disciplinaryFine','performanceFine','performanceReward','insuranceDeduction','advanceDeduction','otherEarnings','otherDeductions','serviceDriverCost'])assert.equal(row[key],123,key);
   assert.equal(row.overtimeMinutes,95);assert.equal(row.advanceSequence,0);assert.equal(row.notes,'شرح آزمون');assert.equal(row.reportedLeaveMinutes,0);
   await input.setInputFiles(fileInput([['نام و نام خانوادگی','شخص ساختگی'],['شماره پرسنلی','MAP97']]));await page.waitForFunction(()=>window.__writes.length===2);
   const absent=await page.evaluate(()=>window.__writes[1].rows[0]);for(const key of ['lunchCost','disciplinaryFine','performanceFine','performanceReward','insuranceDeduction','advanceDeduction','otherEarnings','workDays','overtimeMinutes','undertimeMinutes','notes','reportedLeaveMinutes'])assert.equal(Object.hasOwn(absent,key),false,key);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.locator('.payroll-import-card').first().screenshot({path:`output/payroll-mapping97/screenshots/template-${width}.png`});
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();}
});
