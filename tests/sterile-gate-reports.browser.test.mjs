import '../scripts/browser-test-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import {sterileGateReports} from './fixtures/sterile-gate-reports.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE);
const out='output/sterile-gate-reports';

test('cardex and manager flow render and export one linked debit on 1440 and 390', {timeout:180000}, async t=>{
 await mkdir(out,{recursive:true});
 const f=await sterileGateReports();t.after(()=>f.close());
 const cardex=await f.cardex(),report=await f.flow();
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
 t.after(()=>server.close());
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // Existing localhost fixtures stub fetch themselves. Supply actual SQLite report responses.
  await page.addInitScript(data=>{window.sterileCardex=data;},cardex);
  for(const [key,fixture,button,sheet] of [
   ['cardex','warehouse-cardex-invoice.html','خروجی Excel','کاردکس'],
   ['manager','flow-report.html?report=flow&from=1405/08/02&to=1405/08/02','اکسل تمام شواهد','فعالیت بازه و شواهد']
  ]){
   await page.goto(server.url+'/tests/fixtures/'+fixture);
   const stock=key==='cardex';
   const trigger=stock?page.locator('.warehouse-stock-table').getByRole('button',{name:'محصول آزمون',exact:true}):page.getByRole('button',{name:'تازه‌سازی جریان',exact:true});
   await trigger.waitFor();
   if(!stock)await page.getByText('WO',{exact:true}).first().waitFor();
   if(!stock)await page.evaluate(report=>{
    const original=window.fetch;
    window.fetch=(url,init)=>String(url).startsWith('/api/flow-report?')?Promise.resolve(Response.json({report})):original(url,init);
   },report);
   await trigger.click();
   const panel=page.locator(stock?'.inventory-cardex-panel':'.flow-report');
   if(!stock){
    await panel.getByText('ST-20',{exact:true}).waitFor({state:'attached'});
    await panel.locator('summary').filter({hasText:'منابع مستقل'}).click();
   }
   const row=panel.locator('tbody tr').filter({hasText:'ST-20'});
   await row.waitFor();
   assert.equal(await row.count(),1);
   const text=await row.innerText();
   assert.match(text,/۰۹:۱۵/);assert.match(text,/۱۴۰۵\/۰۹\/۰۱ ۱۱:۴۷/);assert.match(text,/EP-20/);assert.match(text,/نگهبان آزمون/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await row.getByText(/عبور واقعی/).scrollIntoViewIfNeeded();
   await page.screenshot({path:out+'/'+key+'-'+width+'.png'});
   const downloaded=page.waitForEvent('download');
   await panel.getByRole('button',{name:button,exact:true}).click();
   const path=out+'/'+key+'-'+width+'.xlsx';
   await (await downloaded).saveAs(path);
   const book=XLSX.readFile(path,{cellStyles:true});
   assert.equal(book.Workbook.Views[0].RTL,true);
   const records=XLSX.utils.sheet_to_json(book.Sheets[sheet]);
   const selected=records.filter(r=>r[stock?'سند':'مرجع سند']==='ST-20');
   assert.equal(selected.length,1);
   const r=selected[0];
   assert.deepEqual([r[stock?'خروج':'مقدار'],r['ساعت حوالهٔ استریل'],r['عبور واقعی'],r['مجوز خروج'],r['مسئول عبور']],[20,'09:15','1405/09/01 11:47','EP-20','نگهبان آزمون']);
   if(stock)assert.equal(r['مانده'],80);
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
});
