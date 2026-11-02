import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base='http://127.0.0.1:4185/tests/fixtures/stapler-packaging-choice.html';
const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||'output/stapler-packaging-choice-browser';
const selectedRecipes=[
 {key:'C',itemName:'Cجعبه استپلر',itemCode:'EP011',inventoryItemId:'BOX-C'},
 {key:'AZ',itemName:'جعبه استپلر AZ',itemCode:'EP015',inventoryItemId:'BOX'},
];

for(const width of [1440,390])test('selected stapler C or AZ recipe uses21boxes and defers2cartons for121products '+width,{timeout:60000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'}),context=await browser.newContext({viewport:{width,height:1000}});
 try{
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));await mkdir(out,{recursive:true});
  for(const recipe of selectedRecipes){
   await page.goto(base+'?recipe='+recipe.key);
   await page.getByLabel('محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی',{exact:true}).selectOption('Q');
   await page.getByLabel('تعداد بسته‌بندی‌شده',{exact:true}).fill('121');
   const count=page.locator('[name=boxConsumedQty]');assert.equal(await count.inputValue(),'21');assert.equal(await count.getAttribute('readonly'),'');
   assert.equal(await page.locator('[name=cartonConsumedQty]').count(),0,'Danesh does not consume the deferred carton');
   const box=page.locator('tr').filter({has:page.getByText(recipe.itemName,{exact:true})});assert.equal(await box.count(),1);
   assert.match(await box.locator('[data-label="قلم بسته‌بندی"]').textContent(),new RegExp(recipe.itemCode));
   await box.locator('select').selectOption(recipe.inventoryItemId);assert.equal(await box.locator('select').inputValue(),recipe.inventoryItemId);
   assert.equal(await page.getByText('کارتن مادر استپلر',{exact:true}).count(),0,'the selected carton recipe belongs to Ghavam');
   await page.getByLabel('تعداد تحویلی از مونتاژ',{exact:true}).fill('121');
   assert.equal(await page.getByLabel('Lot محصول نهایی',{exact:true}).evaluate(e=>e.readOnly),true);const inheritedLot=await page.getByLabel('Lot محصول نهایی',{exact:true}).inputValue();assert.ok(inheritedLot);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.screenshot({path:`${out}/selected-${recipe.key}-${width}.png`,fullPage:true});
   const save=page.getByRole('button',{name:'ثبت لیبل و جعبه؛ آماده تحویل به قوام‌زاده',exact:true});assert.equal(await save.isEnabled(),true);await save.click();
   await page.getByText('لیبل و جعبه ثبت شد؛ بچ آماده دریافت شمارش‌شده قوام‌زاده است.',{exact:true}).waitFor();
   const payload=await page.evaluate(()=>window.__packingPayload);
   assert.equal(payload.finalLot,inheritedLot);assert.equal(payload.sourceReleaseId,'Q');assert.equal(payload.packedQty,121);assert.equal(payload.boxConsumedQty,'21');assert.equal(payload.cartonConsumedQty,null);
   assert.deepEqual(payload.consumptions.map(({bomLineId,inventoryItemId})=>({bomLineId,inventoryItemId})),[{bomLineId:'B',inventoryItemId:recipe.inventoryItemId}]);
  }
  await page.goto(base+'?recipe=missing');
  await page.getByLabel('محصول مونتاژشده تحویل‌گرفته‌شده برای بسته‌بندی',{exact:true}).selectOption('Q');await page.getByLabel('تعداد بسته‌بندی‌شده',{exact:true}).fill('121');
  await page.getByText('ضریب جعبه در BOM این محصول تعریف نشده است؛ صفر نمایش‌داده‌شده به معنی بی‌نیازی محصول نیست و ضریب حدس زده نمی‌شود.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'ثبت لیبل و جعبه؛ آماده تحویل به قوام‌زاده',exact:true}).isEnabled(),false,'a missing recipe cannot use an implicit product-code fallback');
  assert.equal(await page.locator('.production-plan-form tbody select').count(),0);assert.equal(await page.evaluate(()=>window.__packingPayload===undefined),true);
  await page.goto(base+'?carton');await page.getByLabel('بچ آمادهٔ کارتن',{exact:true}).selectOption('PACK-1');
  const carton=page.getByLabel('موجودی کارتن کارتن مادر استپلر',{exact:true});assert.match(await carton.locator('..').textContent(),/کارتن مادر استپلر · ۲ عدد/,'the actual1/120 recipe needs2cartons at Ghavam');await carton.selectOption('CARTON');assert.equal(await carton.inputValue(),'CARTON');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  await page.screenshot({path:`${out}/carton-${width}.png`,fullPage:true});
 }finally{await context.close();await browser.close();}
});
