import test from 'node:test';import assert from 'node:assert/strict';import {mkdir} from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
for(const width of [1440,390])test('count actual handoff then complete only carton materials '+width,{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client']}),browser=await chromium.launch({headless:true,channel:'msedge'});
 try{const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const batch={packaging_batch_id:'B',batchNo:'PK-TEST',productName:'فورسپس سایز ۱۸',finalLot:'LOT-TEST',declared_qty:101,received_qty:null,received_at:'',completed_at:'',received_by_name:'',discrepancy_reason:'',recipe:{lines:[{id:'C',itemName:'کارتن فورسپس',catalogItemId:'CAT-C',itemCode:'C',quantity:'0.01',unit:'عدد'},{id:'CL',itemName:'لیبل کارتن',catalogItemId:'CAT-CL',itemCode:'CL',quantity:'0.01',unit:'عدد'}]}};
 const items=[{id:'I-C',warehouseId:'F',warehouseName:'انبار محصول نهایی',catalogItemId:'CAT-C',catalogCode:'C',itemName:'کارتن فورسپس',lotNumber:'C-LOT',unit:'عدد',currentQty:20},{id:'I-CL',warehouseId:'F',warehouseName:'انبار محصول نهایی',catalogItemId:'CAT-CL',catalogCode:'CL',itemName:'لیبل کارتن',lotNumber:'CL-LOT',unit:'عدد',currentQty:20}];const writes=[];
 await page.route('**/api/physical-packaging',async route=>{const req=route.request();if(req.method()==='POST'){const body=req.postDataJSON();writes.push(body);if(body.action==='receive-carton'){batch.received_qty=body.receivedQty;batch.received_at='2026-10-28';batch.received_by_name='قوام‌زاده';batch.discrepancy_reason=body.discrepancyReason;}else batch.completed_at='2026-10-28';await route.fulfill({status:201,json:{documentId:'B'},headers:{'Idempotency-Key':req.headers()['idempotency-key'],'Idempotency-Status':'committed'}});}else await route.fulfill({json:{batches:[batch],items,canRecord:true}});});
 const invoice=page.getByRole('textbox',{name:'شماره فاکتور/قبض',exact:true});
 await page.goto(server.url+'/tests/fixtures/physical-packaging.html');await page.getByLabel('بچ آمادهٔ کارتن',{exact:true}).selectOption('B');await page.getByLabel('تعداد واقعی دریافت کارتن',{exact:true}).fill('100');await page.getByLabel('علت رفع مغایرت با دانش',{exact:true}).fill('شمارش مشترک و تعیین مغایرت');assert.equal(await invoice.count(),0);await page.getByRole('button',{name:'ثبت دریافت شمارش‌شده از دانش',exact:true}).click();await page.getByRole('button',{name:'تکمیل کارتن و ورود محصول نهایی',exact:true}).waitFor();assert.equal(writes[0].receivedQty,100);assert.equal(writes[0].invoiceNo,undefined);
 assert.equal(await invoice.getAttribute('required'),null);
 const reference=width===1440?'00023-CT':'';
 await invoice.fill(reference);
 await page.getByLabel('موجودی کارتن کارتن فورسپس',{exact:true}).selectOption('I-C');await page.getByLabel('موجودی کارتن لیبل کارتن',{exact:true}).selectOption('I-CL');assert.equal(await page.locator('body').evaluate(e=>e.scrollWidth<=innerWidth),true);await mkdir('output/production-package-20261027/packing-ui',{recursive:true});await page.screenshot({path:`output/production-package-20261027/packing-ui/carton-${width}.png`,fullPage:true});await page.getByRole('button',{name:'تکمیل کارتن و ورود محصول نهایی',exact:true}).click();await page.getByRole('status').getByText('کارتن تکمیل و فقط تعداد واقعی وارد محصول نهایی شد.').waitFor();assert.deepEqual(writes[1].materials,{C:'I-C',CL:'I-CL'});assert.equal(writes[1].invoiceNo,reference||undefined);assert.equal(writes.length,2);assert.deepEqual(errors,[]);
 }catch(error){console.error(error);throw error;}finally{await browser.close();await server.close();}
});

test('parent refresh brings a new carton handoff into the open queue and preserves the current draft',{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client']});
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage();
  const batch=id=>({packaging_batch_id:id,batchNo:id,productName:'محصول آزمایشی',finalLot:'LOT-'+id,declared_qty:3,received_qty:null,received_at:'',completed_at:'',recipe:{lines:[]}});
  let available=[batch('FIRST')],reads=0;
  await page.route('**/api/physical-packaging',async route=>{reads++;await route.fulfill({json:{batches:available,items:[],canRecord:true}});});
  await page.goto(server.url+'/tests/fixtures/physical-packaging.html?refresh');
  const queue=page.getByLabel('بچ آمادهٔ کارتن',{exact:true});
  await queue.selectOption('FIRST');
  const count=page.getByLabel('تعداد واقعی دریافت کارتن',{exact:true});
  await count.fill('2');
  available=[batch('FIRST'),batch('NEXT')];
  await page.getByRole('button',{name:'تازه‌سازی عادی صفحه',exact:true}).click();
  await queue.locator('option[value=NEXT]').waitFor({state:'attached',timeout:2500});
  assert.equal(await queue.inputValue(),'FIRST');
  assert.match(await count.inputValue(),/۲|2/);
  assert.equal(reads,2);
 }finally{await browser.close();await server.close();}
});
