import test from 'node:test';import assert from 'node:assert/strict';import{mkdir}from'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

test('finished warehouse receiver can submit an optional invoice for a QC batch and a transfer', {timeout: 90000}, async t=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
 t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 t.after(()=>browser.close());
 const url=server.url+'/tests/fixtures/warehouse-qc-readiness.html?finished';
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  for(const [mode,title,id,status] of [
   ['', 'ثبت ورود انبار', 'Q1', 'دریافت بچ'],
   ['&mode=transfer','تأیید دریافت','T1','دریافت حواله'],
  ]){
   await page.goto(url+mode);
   const submit=page.getByRole('button',{name:title,exact:true});
   await submit.waitFor();
   const field=page.getByRole('row').filter({has:submit}).getByRole('textbox',{name:'شماره فاکتور/قبض',exact:true});
   assert.equal(await field.count(),1);
   assert.equal(await field.getAttribute('required'),null);
   const expected=width===1440?'00051/ب':'';
   await field.fill(expected);
   await submit.click();
   await page.getByRole('status').filter({hasText:status}).waitFor();
   const payload=await page.evaluate(()=>JSON.parse(document.body.dataset.post));
   assert.equal(payload.id,id);
   assert.equal(payload.invoiceNo,expected||undefined);
  }
  await page.goto(url+'&state=reinspection');
  await page.getByRole('button',{name:'ثبت ورود انبار',exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'شماره فاکتور/قبض',exact:true}).count(),0);
  await page.close();
 }
});
test('QC readiness explains true stage mismatch; QC is informational for pending, expired and rejected physical receipts',{timeout:90000},async()=>{const b=await chromium.launch({headless:true,channel:'msedge'});try{for(const width of[1440,390]){const p=await b.newPage({viewport:{width,height:1000}});await p.goto('http://127.0.0.1:4185/tests/fixtures/warehouse-qc-readiness.html?mode=qc');const choose=p.getByLabel('بچ منتظر کنترل',{exact:true});await choose.selectOption('Q1');const checklist=p.getByLabel('چک‌لیست کنترل کیفیت',{exact:true});assert.equal(await checklist.isDisabled(),true);assert.equal(await p.getByText(/چک‌لیست نهاییِ بسته‌بندی جایگزین/).count(),1);await mkdir('output/warehouse-qc-20261022',{recursive:true});await p.screenshot({path:`output/warehouse-qc-20261022/qc-readiness-${width}.png`});for(const state of['active','expired','rejected','received']){await p.goto('http://127.0.0.1:4185/tests/fixtures/warehouse-qc-readiness.html?state='+state);await p.getByText('TEST-Q1',{exact:true}).waitFor();const receive=p.getByRole('button',{name:'ثبت ورود انبار',exact:true});assert.equal(await receive.count(),state!=='received'?1:0,state);if(state!=='received'){await receive.click();await p.getByRole('status').filter({hasText:'دریافت بچ'}).waitFor();const payload=await p.evaluate(()=>JSON.parse(document.body.dataset.post));assert.equal(payload.action,'receive');assert.match(payload.comment,/اطلاعاتی/);}if(state==='received')assert.equal(await p.getByText('وارد انبار؛ نتیجه QC ثبت نشده',{exact:true}).count(),1);}await p.close();}}finally{await b.close();}});

test('actual transfer controls receive pending or rejected QC without stage approval controls',{timeout:60000},async()=>{const b=await chromium.launch({headless:true,channel:'msedge'});try{for(const width of [1440,390]){const p=await b.newPage({viewport:{width,height:1000}});for(const state of ['active','rejected','received']){await p.goto('http://127.0.0.1:4185/tests/fixtures/warehouse-qc-readiness.html?mode=transfer&state='+state);await p.getByText('TEST-T1',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'تأیید QC',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'رد QC',exact:true}).count(),0);const receive=p.getByRole('button',{name:'تأیید دریافت',exact:true});assert.equal(await receive.count(),state==='received'?0:1);if(state!=='received'){await receive.click();await p.getByRole('status').filter({hasText:'دریافت حواله'}).waitFor();assert.equal(await p.evaluate(()=>JSON.parse(document.body.dataset.post).action),'receive');}await p.screenshot({path:'output/production-package-20261027/qc-informational/transfer-'+state+'-'+width+'.png'});}await p.close();}}finally{await b.close();}});
