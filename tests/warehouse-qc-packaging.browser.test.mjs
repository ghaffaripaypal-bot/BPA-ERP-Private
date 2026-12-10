import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const entries=['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode'];
import test from'node:test';import assert from'node:assert/strict';import{mkdir}from'node:fs/promises';const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
test('packaging clarifies source/counter and derives box/carton while counting assembly returns',{timeout:180000},async t=>{const server=await startPushFixtureServer({dependencyEntries:entries});t.after(()=>server.close());const b=await chromium.launch({channel:'msedge',headless:true});try{for(const width of[1440,390]){const p=await b.newPage({viewport:{width,height:900}});await p.goto(server.url+'/tests/fixtures/warehouse-qc-packaging.html',{waitUntil:'commit'});await p.getByRole('heading',{name:'بچ بسته‌بندی جدید',exact:true}).waitFor();assert.equal(await p.getByLabel('محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی',{exact:true}).count(),1);await p.getByLabel('محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی',{exact:true}).selectOption('Q1');await p.getByLabel('تعداد بسته‌بندی‌شده',{exact:true}).fill('150');assert.equal(await p.locator('[name=boxConsumedQty]').inputValue(),'۱۵');assert.equal(await p.locator('[name=cartonConsumedQty]').count(),0,'Danesh must defer cartons to Ghavam');assert.equal(await p.getByText('کارتن و لیبل کارتن در مرحله قوام‌زاده و از موجودی انبار خودش مصرف می‌شود.',{exact:true}).count(),1);assert.equal(await p.locator('[name=boxConsumedQty]').getAttribute('readonly'),'');await p.getByLabel('مرجوعی بسته‌بندی به مونتاژ',{exact:true}).fill('3');assert.equal(await p.getByText(/اگر شمارنده دستگاه ندارید/).count(),1);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await mkdir('output/warehouse-qc-20261022',{recursive:true});await p.screenshot({path:`output/warehouse-qc-20261022/packaging-${width}.png`});await p.close();}}finally{await b.close();}});

test('matching physical custody gives a delegated account the same packaging form',{timeout:180000},async t=>{
 const server=await startPushFixtureServer({dependencyEntries:entries});t.after(()=>server.close());
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  const page=await browser.newPage();
  const url=server.url+'/tests/fixtures/warehouse-qc-packaging.html';
  for(const [query,visible] of [['delegate',true],['delegate&no-custody',false]]){
   await page.goto(url+'?'+query,{waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'دریافت محصول از مونتاژ',exact:true}).waitFor();
   const form=page.getByLabel('محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی',{exact:true});
   assert.equal(await form.count(),Number(visible));
   assert.equal(await page.getByLabel('بچ منتظر دریافت').count(),Number(visible));
  }
 } finally {await browser.close();}
});

test('fresh packing of a pinned old BOM submits ordinary materials while independent printing still selects the old Lot',{timeout:180000},async t=>{
 const server=await startPushFixtureServer({dependencyEntries:entries,stableRun:true});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true});
 const output=process.env.BPA_BROWSER_ARTIFACT_ROOT||'output/qc-authenticity-packaging-apply';
 await mkdir(output,{recursive:true});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(10_000);
   const errors=[];page.on('pageerror',error=>errors.push(String(error)));
   await page.goto(server.url+'/tests/fixtures/warehouse-qc-packaging.html?auth-policy');
   const form=page.locator('form[data-draft-id="packaging:batch:new"]');
   await form.getByLabel('محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی',{exact:true}).selectOption('Q1');
   await form.getByLabel('تعداد تحویلی از مونتاژ',{exact:true}).fill('20');
   await form.getByLabel('تعداد بسته‌بندی‌شده',{exact:true}).fill('20');
   assert.equal(await form.getByLabel('نسخه BOM',{exact:true}).inputValue(),'BOM 1');
   assert.equal(await form.locator('input[name=finalLot]').inputValue(),'TEST-LOT');
   assert.equal(await form.getByText('لیبل اصالت کالا',{exact:true}).count(),0);
   assert.equal(await form.getByRole('option',{name:/AUTH-LOT/}).count(),0);
   await form.locator('tbody tr').filter({has:page.locator('td b').filter({hasText:/^لیبل عادی محصول$/})}).locator('select').selectOption('IL');
   await form.locator('tbody tr').filter({has:page.locator('td b').filter({hasText:/^جعبه$/})}).locator('select').selectOption('IB');
   await page.locator('.authenticity-action select').selectOption('PRINT');
   assert.equal(await page.getByRole('button',{name:'چاپ درخواست اصالت',exact:true}).isEnabled(),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await form.screenshot({path:output+'/archived-packaging-'+width+'.png'});
   await form.getByRole('button',{name:'ثبت لیبل و جعبه؛ آماده تحویل به قوام‌زاده',exact:true}).click();
   await page.getByText('لیبل و جعبه ثبت شد؛ بچ آماده دریافت شمارش‌شده قوام‌زاده است.',{exact:true}).waitFor();
   const [write]=await page.evaluate(()=>window.packagingWrites);
   assert.deepEqual([write.sourceReleaseId,write.finalLot,write.packedQty],['Q1','TEST-LOT',20]);
   assert.deepEqual(write.consumptions.map(line=>[line.bomLineId,line.inventoryItemId]),[['BOX','IB'],['NORMAL-LABEL','IL']]);
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser.close();}
});
