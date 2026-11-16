import test from'node:test';import assert from'node:assert/strict';import{mkdir}from'node:fs/promises';import{fileURLToPath}from'node:url';
const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright'),base=process.env.BPA_BROWSER_ORIGIN||'http://127.0.0.1:4185';
await mkdir(new URL('../output/production-supply-preview/',import.meta.url),{recursive:true});
for(const width of[1440,390])test('exact supply, cancellation and independent injection dates '+width,async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});try{const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/tests/fixtures/production-supply.html');await page.getByText('۵۰ کسری',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'بازمحاسبه و رزرو',exact:true}).count(),0);
 await page.getByText('پوشش پیشنهادی دستورها از یک موجودی مشترک محاسبه می‌شود.',{exact:false}).waitFor();
 await page.getByRole('button',{name:'لغو باقی‌مانده دستور',exact:true}).click();
 await page.getByLabel('علت لغو').fill('آزمون لغو روی کپی');
 await page.getByRole('button',{name:'تأیید لغو دستور',exact:true}).click();
 await page.getByText('باقی‌ماندهٔ دستور لغو شد. سوابق حفظ شدند.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'ساخت پیش‌نویس تزریق',exact:true}).click();await page.getByLabel('دستگاه',{exact:true}).selectOption('دستگاه واقعی');
 for(let index=0;index<2;index++){if(index)await page.getByRole('button',{name:'افزودن قطعه',exact:true}).click();const row=page.locator('fieldset').nth(index);
 assert.equal(await row.getByLabel('کسری دستور / قطعه',{exact:true}).locator('option[value="O1|PACK"]').count(),0,'packaging must not be an injection option');
 await row.getByLabel('کسری دستور / قطعه',{exact:true}).selectOption(index?'O1|C2':'O1|C');await row.getByLabel('قالب این قطعه',{exact:true}).selectOption(index?'TM02':'TM01');assert.equal(await row.getByLabel('قالب این قطعه',{exact:true}).locator('option').count(),2,'only compatible mold plus placeholder');await row.getByLabel('مواد',{exact:true}).selectOption('ABS');
 await row.locator(`input[name="start-${index}"]`).fill(index?'1405/08/04':'1405/08/01');await row.locator(`input[name="end-${index}"]`).fill(index?'1405/08/06':'1405/08/03');}
 await page.screenshot({path:fileURLToPath(new URL('../output/production-supply-preview/draft-'+width+'.png',import.meta.url)),fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'page must fit mobile');
 await page.getByRole('button',{name:'ذخیرهٔ پیش‌نویس برای بازبینی',exact:true}).click();await page.getByRole('link',{name:'بررسی و ارسال برای یزدان'}).waitFor();
 await page.getByText('۵۰ کسری',{exact:true}).waitFor();assert.equal(await page.getByRole('link',{name:'بررسی و ارسال برای یزدان'}).count(),1,'refresh must preserve saved receipt');
 const calls=await page.evaluate(()=>window.__supplyCalls),saved=calls.filter(c=>c.url==='/api/injection-weekly-plans'&&c.method==='POST');assert.equal(saved.length,1);assert.ok(saved[0].key);assert.equal(saved[0].payload.saveDraft,true);assert.equal(saved[0].payload.lines[0].expectedBomRevisionId,'R1');assert.equal(saved[0].payload.lines[0].expectedShortage,50);assert.equal(saved[0].payload.lines[1].startDate,'1405/08/04');assert.equal(saved[0].payload.lines[1].endDate,'1405/08/06');assert.equal(saved[0].payload.lines[1].sourceCatalogItemId,'C2');assert.deepEqual(calls.find(c=>c.url==='/api/production-supply').payload,{action:'cancel-order',orderId:'O1',reason:'آزمون لغو روی کپی'});assert.deepEqual(errors,[]);
 await page.goto(base+'/tests/fixtures/production-supply.html?readOnly=1');await page.getByText('۵۰ کسری',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'لغو باقی‌مانده دستور',exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'بازمحاسبه و رزرو',exact:true}).count(),0);
 }finally{await browser.close();}
});
