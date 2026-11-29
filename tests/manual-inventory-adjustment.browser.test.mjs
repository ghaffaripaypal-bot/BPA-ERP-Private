import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'vite';import {fileURLToPath,pathToFileURL} from 'node:url';import {tmpdir} from 'node:os';import {join} from 'node:path';
test('actual form can preview and save a first count without Lot and still requires the exact row for existing stock',{timeout:90000},async t=>{
 const root=new URL('../',import.meta.url),server=await createServer({root:fileURLToPath(root),configFile:false,logLevel:'error',cacheDir:join(tmpdir(),'manual-adjustment-'+process.pid),optimizeDeps:{entries:['tests/fixtures/manual-inventory-adjustment.html'],include:['react','react-dom/client','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await server.listen();t.after(()=>server.close());
 const {chromium}=await import(pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href),browser=await chromium.launch({channel:'msedge',headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(10000);
 let previews=0,applies=0;const keys=[],openingRequests=[],data={warehouses:[{id:'wh',name:'انبار آزمون',canAdjust:true}],items:[{id:'row1',warehouseId:'wh',catalogItemId:'cat',code:'CODE-1',itemName:'کالای آزمون',unit:'عدد',currentQuantity:10,lotNumber:'LOT1',supplier:'تأمین الف'},{id:'row2',warehouseId:'wh',catalogItemId:'cat',code:'CODE-1',itemName:'کالای آزمون',unit:'عدد',currentQuantity:50,lotNumber:'LOT2',supplier:'تأمین ب'}],unstockedCatalog:[]};
 await page.route('**/api/inventory-adjustments',async route=>{
  const req=route.request();if(req.method()==='GET')return route.fulfill({json:data});
  const body=req.postDataJSON();
  if(body.firstStock){
   openingRequests.push(body);
   const opening=data.unstockedCatalog[0];
   const details={...body,...opening,beforeQuantity:0,afterQuantity:2.125,reservedQuantity:0};
   if(body.action==='preview')return route.fulfill({json:{preview:{...details,previewToken:'opening-preview'}}});
   data.items.push({...opening,id:'opening-row',currentQuantity:2.125,lotNumber:'',supplier:''});
   data.unstockedCatalog=[];
   return route.fulfill({json:{receipt:{...details,id:'IC-OPENING',countNo:'IC-OPENING'}}});
  }
  if(body.action==='preview'){previews++;return route.fulfill({json:{preview:{...body,code:'CODE-1',itemName:'کالای آزمون',lotNumber:'LOT1',unit:'عدد',beforeQuantity:10,afterQuantity:8,reservedQuantity:0,previewToken:'preview-test'}}});}
  applies++;keys.push(req.headers()['idempotency-key']);if(applies===1)return route.fulfill({status:500,json:{error:'خطای موقت آزمون'}});
  data.items[0].currentQuantity=8;return route.fulfill({json:{receipt:{id:'IC-TEST',countNo:'IC-TEST',beforeQuantity:10,afterQuantity:8,code:'CODE-1'}}});
 });
 await page.goto(server.resolvedUrls.local[0]+'tests/fixtures/manual-inventory-adjustment.html');
 await page.getByLabel('انبار',{exact:true}).selectOption('wh');
 const catalog=page.getByLabel('کالای کددار');
 const exactRow=page.getByLabel('ردیف دقیق موجودی');
 const reason=page.getByLabel('دلیل اصلاح');
 const preview=page.getByRole('button',{name:'پیش‌نمایش اصلاح'});
 const save=page.getByRole('button',{name:'تأیید و ثبت اصلاح'});
 await catalog.selectOption('cat');
 assert.equal(await catalog.locator('option').count(),2);
 assert.equal(await preview.isDisabled(),true);
 await exactRow.selectOption('row1');
 await page.getByLabel('مقدار اصلاح').fill('۲');
 await reason.fill('بررسی فیزیکی آزمون');

 await page.reload();
 await exactRow.waitFor();
 assert.equal(await reason.inputValue(),'بررسی فیزیکی آزمون');
 assert.equal(await save.isVisible(),true);
 assert.equal(await save.isDisabled(),true);
 await preview.click();
 const confirmedQuantity=page.getByText('مانده پس از اصلاح: ۸ عدد',{exact:true});
 await confirmedQuantity.waitFor();
 assert.equal(previews,1);
 assert.equal(applies,0);
 assert.equal(await save.isEnabled(),true);

 await reason.fill('بررسی فیزیکی تازه');
 assert.equal(await save.isVisible(),true);
 assert.equal(await save.isDisabled(),true);
 assert.equal(await confirmedQuantity.count(),0);
 assert.equal(applies,0);
 await preview.click();
 await confirmedQuantity.waitFor();
 assert.equal(previews,2);
 await save.click();

 await page.getByRole('alert').filter({hasText:'خطای موقت'}).waitFor();
 assert.equal(await reason.inputValue(),'بررسی فیزیکی تازه');
 await page.reload();
 await page.getByRole('button',{name:'پیگیری ثبت قبلی'}).click();
 await page.getByRole('status').filter({hasText:'IC-TEST'}).waitFor();
 assert.equal(applies,2);
 assert.equal(keys[0],keys[1]);
 assert.equal(await reason.inputValue(),'');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);

 data.unstockedCatalog=[{warehouseId:'wh',catalogItemId:'ppa2',code:'EW061',itemName:'PPA2',unit:'کیلوگرم',canAdjustFirstStock:true}];
 await page.setViewportSize({width:1440,height:900});
 await page.reload();
 const warehouse=page.getByLabel('انبار',{exact:true});
 await warehouse.selectOption('wh');
 await catalog.selectOption('ppa2');
 const lot=page.getByLabel('شمارهٔ واقعی Lot (اختیاری)');
 assert.equal(await lot.inputValue(),'');
 await page.getByLabel('ماندهٔ واقعی').fill('۲٫۱۲۵');
 assert.equal(await preview.isDisabled(),true);
 await reason.fill('شمارش واقعی آزمایشی');
 assert.equal(await save.isDisabled(),true);
 await preview.click();
 await page.getByText('EW061 — PPA2 · Lot: ثبت نشده',{exact:true}).waitFor();
 await save.click();
 await page.getByRole('status').filter({hasText:'IC-OPENING'}).waitFor();
 assert.deepEqual(openingRequests.map(body=>[body.action,body.itemId,body.catalogItemId,body.direction,body.lotNumber]),[
  ['preview','','ppa2','increase',''],['apply','','ppa2','increase',''],
 ]);
 await warehouse.selectOption('wh');
 await catalog.selectOption('ppa2');
 await exactRow.selectOption('opening-row');
 await page.getByText('Lot: ثبت نشده',{exact:false}).waitFor();
});
