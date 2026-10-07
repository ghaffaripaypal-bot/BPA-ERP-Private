import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const base='http://127.0.0.1:63337',output=process.env.BPA_ADVANCE_EVIDENCE||fileURLToPath(new URL('../docs/releases/0.22.4/evidence/',import.meta.url));await mkdir(output,{recursive:true});
for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]])test(`advance ledger search ${name}: Persian variants, current identity, all rows and clearing`,async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});try{
 const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/tests/fixtures/payroll-leave.html?tab=advances&searchCases');const history=page.locator('.payroll-advance-history'),search=page.getByRole('searchbox',{name:'جست‌وجو در دفتر مساعده‌ها'});await search.waitFor();assert.equal(await history.locator('tbody tr').count(),50);
 for(const query of ['قوام زاده','قوامزاده','عَلِي','قوام زاده علی','علي  قوام زاده','جدید','۱۲۳','۲٬۳۴۵٬۶۷۸','1405-7-1 قوام زاده','تسویه شده','MS TARGET']){
  await search.fill(query);await history.getByText('MS-14050701-TARGET',{exact:true}).waitFor();assert.equal(await history.locator('tbody tr').count(),1,query);
 }
 await search.press('Enter');assert.equal(await page.locator('#last-payload').innerText(),'');assert.equal(await history.locator('tbody tr').count(),1);
 await search.fill('قوام زاده 400');await history.getByText('مساعده‌ای با این جست‌وجو پیدا نشد.').waitFor();await search.fill('قوام زاده ۲۳۴۵۶۷۸');await history.getByText('MS-14050701-TARGET',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:output+`/advance-search-${name}.png`,fullPage:true});
 await search.fill('');assert.equal(await history.locator('tbody tr').count(),50);await page.getByRole('button',{name:'نمایش ۵۰ مساعدهٔ بیشتر'}).click();assert.equal(await history.locator('tbody tr').count(),57);await search.fill('قوام‌زاده');assert.equal(await history.locator('tbody tr').count(),1);await search.fill('');assert.equal(await history.locator('tbody tr').count(),50);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
