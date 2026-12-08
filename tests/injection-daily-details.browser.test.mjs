import test,{before,after}from'node:test';import{createServer}from'vite';import{fileURLToPath}from'node:url';import assert from'node:assert/strict';import{mkdir}from'node:fs/promises';const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
test('daily workbook prefill keeps active cavities unconfirmed and isolates manual weight by exact output',async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});
 try {
  const single=await browser.newPage();
  await single.goto(base+'/tests/fixtures/injection-daily-details.html?workbook=single',{waitUntil:'commit'});
  await single.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true}).selectOption('request:MAT-1');
  await single.getByLabel('برنامه و سند مرتبط',{exact:true}).selectOption('MAT-1');
  const weight=single.getByLabel('وزن یک قطعه (گرم)',{exact:true}), active=single.getByLabel('کویتهٔ فعال',{exact:true}), shots=single.getByLabel('تعداد ضرب',{exact:true});
  assert.equal(await weight.getAttribute('aria-valuenow'),'12');
  assert.equal(await active.getAttribute('aria-valuenow'),'2');
  assert.equal(await shots.inputValue(),'');
  assert.equal(await single.getByLabel('راهگاه (گرم)',{exact:true}).getAttribute('aria-valuenow'),'0');
  await shots.fill('5');
  const basis=async()=>JSON.parse(await single.locator('input[name="injectionConsumption"]').inputValue());
  assert.equal((await basis()).cavities,'');
  assert.equal(await single.locator('input[name="materialKg"]').inputValue(),'');
  const confirm=single.getByRole('checkbox',{name:'تعداد کویتهٔ فعال این نوبت را بررسی و تأیید کردم'});
  assert.equal(await confirm.evaluate(element=>element.validity.valueMissing),true);
  await confirm.check();
  assert.equal((await basis()).cavities,'2');
  assert.equal(await single.getByLabel('تعداد کل',{exact:true}).inputValue(),'۱۰');
  assert.equal((await basis()).runnerScrapKg,0);
  // The variants use separate draft contexts and only need one live page at a time.
  await single.close();

  const multi=await browser.newPage();
  await multi.goto(base+'/tests/fixtures/injection-daily-details.html?workbook=multi',{waitUntil:'commit'});
  await multi.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true}).selectOption('request:MAT-1');
  await multi.getByLabel('برنامه و سند مرتبط',{exact:true}).selectOption('MAT-1');
  const output=multi.getByLabel('قطعه خروجی',{exact:true}), variantWeight=multi.getByLabel('وزن یک قطعه (گرم)',{exact:true});
  assert.equal(await variantWeight.inputValue(),'');
  await output.selectOption('OUTPUT-A');
  assert.equal(await variantWeight.getAttribute('aria-valuenow'),'12');
  assert.equal(await multi.getByLabel('کویتهٔ فعال',{exact:true}).inputValue(),'');
  await variantWeight.fill('13');
  await output.selectOption('OUTPUT-B');
  assert.equal(await variantWeight.getAttribute('aria-valuenow'),'21');
  await output.selectOption('OUTPUT-A');
  assert.equal(await variantWeight.getAttribute('aria-valuenow'),'13');
 } finally {await browser.close();}
});
let server,base;before(async()=>{const root=fileURLToPath(new URL('../',import.meta.url));server=await createServer({root,configFile:root+'tests/fixtures/operation-vite.config.mjs',css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false,ws:false,watch:null,forwardConsole:false}});await server.listen();base='http://127.0.0.1:'+server.httpServer.address().port;});after(async()=>{await server?.close();});
for(const width of[1440,390])test('daily injection searches real delivered stock and saves typed color/masterbatch plus machine stops '+width,{timeout:150000},async()=>{const b=await chromium.launch({headless:true,channel:'msedge'});try{const p=await b.newPage({viewport:{width,height:1000}});await p.goto(base+'/tests/fixtures/injection-daily-details.html');await p.getByLabel('رنگ تولیدشده',{exact:true}).waitFor();assert.equal(await p.getByLabel('رنگ تولیدشده',{exact:true}).isEditable(),true);await p.getByLabel('جست‌وجوی مواد تحویل‌گرفته‌شده',{exact:true}).fill('LOT-1');const stock=p.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true});assert.equal(await stock.locator('option').count(),2);await stock.selectOption('request:MAT-1');await p.getByLabel('برنامه و سند مرتبط',{exact:true}).selectOption('MAT-1');await p.getByLabel('رنگ تولیدشده',{exact:true}).fill('آبی روشن');await p.getByLabel('نام یا شرح مستربچ',{exact:true}).fill('مستربچ آبی آزمایشی');await p.getByRole('button',{name:'افزودن توقف دستگاه',exact:true}).click();await p.getByLabel('مدت توقف ۱ (دقیقه)',{exact:true}).fill('15');await p.getByLabel('علت توقف ۱',{exact:true}).selectOption('other');await p.getByLabel('توضیح توقف ۱',{exact:true}).fill('تعویض آزمایشی تجهیزات');await p.getByLabel('وزن یک قطعه (گرم)',{exact:true}).fill('100');await p.getByLabel('کویتهٔ فعال',{exact:true}).fill('1');await p.getByLabel('تعداد ضرب',{exact:true}).fill('10');await p.locator('select[name="shift"]').selectOption('1');assert.equal(await p.locator('input[name="outputLotNumber"]').count(),0);await p.getByLabel('تعداد کل',{exact:true}).fill('10');await p.getByLabel('تعداد سالم',{exact:true}).fill('10');assert.equal(await p.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);await mkdir('output/injection-daily-details-20261022',{recursive:true});await p.screenshot({path:`output/injection-daily-details-20261022/daily-entered-${width}.png`,fullPage:true});await p.getByRole('button',{name:'ثبت نهایی فرم تزریق',exact:true}).click();await p.getByText('فرم ثبت شد · WF-LOCAL',{exact:true}).waitFor();const payload=await p.evaluate(()=>window.__injectionPayloads[0]);assert.equal(payload.colorName,'آبی روشن');assert.equal(payload.masterbatchName,'مستربچ آبی آزمایشی');assert.deepEqual(payload.machineStops,[{minutes:15,reason:'other',notes:'تعویض آزمایشی تجهیزات'}]);assert.equal(payload.injectionMaterialRequestId,'MAT-1');assert.equal(payload.materialItemId,'ITEM-1');assert.equal(payload.materialKg,'1');assert.equal(await p.locator('body').evaluate(el=>el.scrollWidth<=innerWidth),true);await mkdir('output/injection-daily-details-20261022',{recursive:true});await p.screenshot({path:`output/injection-daily-details-20261022/daily-${width}.png`,fullPage:true});}finally{await b.close()}});

for(const width of[1440,390])test('own injection edit preserves and submits typed descriptors and stop arrays '+width,{timeout:150000},async()=>{const b=await chromium.launch({headless:true,channel:'msedge'});try{const p=await b.newPage({viewport:{width,height:1000}});await p.goto(base+'/tests/fixtures/injection-details-edit.html');await p.getByRole('button',{name:'ویرایش آمار تزریق',exact:true}).click();const d=p.getByRole('dialog',{name:'ویرایش آمار تزریق'});assert.equal(await d.getByLabel('مدت توقف ۱ (دقیقه)',{exact:true}).getAttribute('aria-valuenow'),'5');await d.getByLabel('رنگ تولیدشده',{exact:true}).fill('رنگ اصلاحی');await d.getByLabel('نام یا شرح مستربچ',{exact:true}).fill('مستربچ اصلاحی');await d.getByLabel('مدت توقف ۱ (دقیقه)',{exact:true}).fill('12');await d.getByLabel('علت اصلاح',{exact:true}).fill('اصلاح شرح و مدت توقف دستگاه');await d.getByRole('button',{name:'ذخیره با تاریخچه',exact:true}).click();await p.waitForFunction(()=>window.__editPayload);const v=await p.evaluate(()=>window.__editPayload);assert.equal(v.colorName,'رنگ اصلاحی');assert.equal(v.masterbatchName,'مستربچ اصلاحی');assert.deepEqual(v.machineStops,[{minutes:12,reason:'quality_stop',notes:'کنترل اولیه'}]);assert.equal(v.action,'update');}finally{await b.close()}});

for(const width of [1440,390])test('formula edit accepts Persian piece counts and keeps server calculation basis '+width,{timeout:150000},async()=>{const b=await chromium.launch({headless:true,channel:'msedge'});try{const p=await b.newPage({viewport:{width,height:900}});await p.goto(base+'/tests/fixtures/injection-details-edit.html?formula');await p.getByRole('button',{name:'ویرایش آمار تزریق',exact:true}).click();const dialog=p.getByRole('dialog');await dialog.getByLabel('تعداد سالم',{exact:true}).fill('۹');await dialog.getByLabel('تعداد ضایعات',{exact:true}).fill('۱');assert.equal(await dialog.locator('input[name="materialKg"]').inputValue(),'1.3');await dialog.getByLabel('علت اصلاح',{exact:true}).fill('اصلاح تعداد سالم و معیوب');assert.deepEqual(await dialog.locator('input:invalid,textarea:invalid').evaluateAll(els=>els.map(e=>({name:e.name,value:e.value,error:e.validationMessage}))),[]);await dialog.getByRole('button',{name:'ذخیره با تاریخچه',exact:true}).click();await dialog.waitFor({state:'detached',timeout:5000});const payload=await p.evaluate(()=>window.__editPayload);assert.equal(payload.acceptedCount,9);assert.equal(payload.scrapCount,1);assert.equal(payload.injectionConsumption.pieceWeightGrams,'100');assert.equal(payload.materialKg,'1.3');}finally{await b.close();}});

for(const width of [1440,390])test('daily work clock and 25+25 kg delivery pool preserve selected source '+width,{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const p=await browser.newPage({viewport:{width,height:960}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+'/tests/fixtures/injection-daily-details.html?pooled-hours');
  const pool=p.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true});
  await pool.locator('option[value="catalog:PC-CATALOG"]').waitFor({state:'attached'});
  assert.equal(await pool.locator('option').count(),2);
  assert.match(await pool.locator('option').last().textContent(),/۲ قطعه · ۲ سند/);
  assert.doesNotMatch(await pool.locator('option').last().textContent(),/۵۰/,'the merged material total must not stand in for the two parts');
  await pool.selectOption('catalog:PC-CATALOG');
  const partRows=p.locator('[data-injection-part-row]');
  await partRows.first().waitFor();
  assert.equal(await partRows.count(),2);
  assert.match(await partRows.nth(0).textContent(),/کانولا.*IM-TEST.*آبی.*۲۵ کیلوگرم.*۵ کیلوگرم.*۲۰ کیلوگرم/);
  assert.match(await partRows.nth(1).textContent(),/شیر.*IM-SECOND.*آبی.*۲۵ کیلوگرم.*۰ کیلوگرم.*۲۵ کیلوگرم/);
  assert.match(await p.getByLabel('جمع کل همین ماده بین همهٔ قطعات').textContent(),/۲ سند · تحویل ۵۰.*مانده ۴۵/);
  await partRows.nth(1).getByRole('button',{name:/انتخاب سند IM-SECOND/}).click();
  assert.equal(await partRows.nth(1).getAttribute('data-selected'),'true');
  assert.equal(await partRows.nth(0).getAttribute('data-selected'),'false');
  const source=p.getByLabel('برنامه و سند مرتبط',{exact:true});
  assert.equal(await source.locator('option').count(),3);
  assert.equal(await source.inputValue(),'MAT-2');
  await p.getByLabel('ساعت شروع تولید',{exact:true}).selectOption('23');
  await p.getByLabel('دقیقه شروع تولید',{exact:true}).selectOption('15');
  await p.getByLabel('ساعت پایان تولید',{exact:true}).selectOption('06');
  await p.getByLabel('دقیقه پایان تولید',{exact:true}).selectOption('45');
  await p.getByLabel('وزن یک قطعه (گرم)',{exact:true}).fill('100');
  await p.getByLabel('کویتهٔ فعال',{exact:true}).fill('1');
  await p.getByLabel('تعداد ضرب',{exact:true}).fill('10');
  await p.getByLabel('تعداد سالم',{exact:true}).fill('10');
  await p.locator('select[name="shift"]').selectOption('1');
  await p.getByRole('button',{name:'ثبت نهایی فرم تزریق',exact:true}).click();
  await p.waitForFunction(()=>window.__injectionPayloads.length===1);
  const payload=await p.evaluate(()=>window.__injectionPayloads[0]);
  assert.deepEqual([payload.injectionMaterialRequestId,payload.startTime,payload.endTime],['MAT-2','23:15','06:45']);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

test('two parts with the same material and color keep separate delivery rows and a separate material total',{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.goto(base+'/tests/fixtures/injection-daily-details.html?pooled-hours');
  const pool=page.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true});
  await pool.locator('option[value="catalog:PC-CATALOG"]').waitFor({state:'attached'});
  const merged=(await pool.locator('option').last().textContent())||'';
  assert.match(merged,/۲ قطعه · ۲ سند/,'the material entry names both separate parts');
  assert.doesNotMatch(merged,/کیلوگرم/,'a single merged kilogram figure must not replace the two part rows');
  await pool.selectOption('catalog:PC-CATALOG');
  const rows=page.locator('[data-injection-part-row]');
  await rows.first().waitFor();
  assert.equal(await rows.count(),2);
  const figures=async index=>page.locator('[data-injection-part-row]').nth(index).evaluate(row=>Object.fromEntries(['قطعه / دستگاه و قالب','سند تحویل','رنگ','تحویل','مصرف','مانده'].map(label=>[label,row.querySelector(`td[data-label="${label}"]`)?.textContent?.trim()||''])));
  const canola=await figures(0),valve=await figures(1);
  assert.match(canola['قطعه / دستگاه و قالب'],/کانولا/);assert.match(valve['قطعه / دستگاه و قالب'],/شیر/);
  assert.deepEqual([canola['تحویل'],canola['مصرف'],canola['مانده']],['۲۵ کیلوگرم','۵ کیلوگرم','۲۰ کیلوگرم'],'the canola row counts only its own document');
  assert.deepEqual([valve['تحویل'],valve['مصرف'],valve['مانده']],['۲۵ کیلوگرم','۰ کیلوگرم','۲۵ کیلوگرم'],'the valve row stays independent of the canola document');
  assert.equal(canola['رنگ'],'آبی');assert.equal(valve['رنگ'],'آبی');
  assert.match(await page.getByLabel('جمع کل همین ماده بین همهٔ قطعات').textContent(),/۲ سند · تحویل ۵۰.*مانده ۴۵/);
  assert.match(await page.locator('.form-hint').filter({hasText:'هر قطعه ردیف'}).textContent(),/مصرف اول از سند خود همین قطعه/,'the form explains which document consumption is drawn from first');
  await mkdir('output/injection-material-per-part',{recursive:true});
  await page.screenshot({path:'output/injection-material-per-part/after-fifo-1440.png',fullPage:true});
  await rows.nth(0).getByRole('button',{name:/انتخاب سند IM-TEST/}).click();
  assert.equal(await rows.nth(0).getAttribute('data-selected'),'true');
  assert.equal(await page.getByLabel('برنامه و سند مرتبط',{exact:true}).inputValue(),'MAT-1');
  assert.equal(await page.getByLabel('قطعه خروجی',{exact:true}).count(),1);
 }finally{await browser.close();}
});

test('uncaptured injection hours do not block an otherwise valid audited edit',async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.goto(base+'/tests/fixtures/injection-details-edit.html?no-time');
   await page.getByRole('button',{name:'ویرایش آمار تزریق',exact:true}).click();
   const dialog=page.getByRole('dialog');
   await dialog.getByLabel('علت اصلاح',{exact:true}).fill('اصلاح شرح بدون عدد سازی ساعت');
   assert.equal(await dialog.locator('.time-24-input select:invalid').count(),0);
   await dialog.getByRole('button',{name:'ذخیره با تاریخچه',exact:true}).click();
   await page.waitForFunction(()=>Boolean(window.__editPayload));
   const payload=await page.evaluate(()=>window.__editPayload);
   assert.deepEqual([payload.startTime,payload.endTime],['','']);
   await page.close();
  }
 }finally{await browser.close();}
});
