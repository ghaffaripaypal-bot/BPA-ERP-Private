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
