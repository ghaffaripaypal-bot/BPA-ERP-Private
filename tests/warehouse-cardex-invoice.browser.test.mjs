import '../scripts/browser-test-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.join(root,'output/purchase-request-requester-20261209');

test('the item cardex shows the invoice number on desktop and mobile',{timeout:180000},async t=>{
 await mkdir(out,{recursive:true});
 const server=await createServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),css:{postcss:{plugins:[]}},appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false,watch:null},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']}});
 t.after(()=>server.close());await server.listen();
 const url='http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/warehouse-cardex-invoice.html';
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url);
  const stockTable=page.locator('.warehouse-stock-table');
  await stockTable.getByRole('button',{name:'قطعهٔ خرید',exact:true}).click();
  const panel=page.locator('.inventory-cardex-panel');
  await panel.waitFor();
  assert.equal(await panel.locator('th').filter({hasText:'شماره فاکتور/قبض'}).count(),1,'the cardex has its own invoice column');
  const rows=panel.locator('tbody tr');
  await rows.first().waitFor();
  const invoiceCell=row=>row.locator('td').nth(1);
  assert.equal(await rows.count(),2);
  assert.equal(await panel.getByText('00034/ب',{exact:true}).count(),1);
  assert.equal(await panel.getByText('PR-100',{exact:true}).count(),1,'the purchase request number stays as the document reference');
  const legacyRow=panel.locator('tbody tr').filter({hasText:'PR-OLD'});
  assert.equal(await legacyRow.count(),1);
  assert.equal(await invoiceCell(legacyRow).innerText(),'—','a row without an invoice stays empty');
  assert.equal(await invoiceCell(panel.locator('tbody tr').filter({hasText:'PR-100'})).innerText(),'00034/ب');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`no horizontal overflow at ${width}`);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,`cardex-invoice-${width}.png`),fullPage:true});
  assert.deepEqual(errors,[]);
  await page.close();
 }
});
