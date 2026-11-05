import test from 'node:test';import assert from 'node:assert/strict';
import {createServer} from 'vite';import react from '@vitejs/plugin-react';
import {mkdirSync} from 'node:fs';import {fileURLToPath,pathToFileURL} from 'node:url';import {join} from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
test('exact selected and frozen BOM consumption is visible at1440/390, with reset and stale protection',{timeout:120000},async()=>{
 const out='output/bom-consumption-description-6lr-20261105/browser';mkdirSync(out,{recursive:true});
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:out+'/vite',plugins:[react()],server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}},optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']}});let browser;const labelMismatches=[];
 try{await server.listen();const base='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({channel:'chrome',headless:true});
 for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],writes=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',route=>{if(route.request().method()!=='GET')writes.push(route.request().postDataJSON());return route.fulfill({json:{orders:[],definitions:[]}});});
 await page.goto(base+'/tests/fixtures/production-bom-preview.html');
 await page.getByLabel('محصول از برنامه ماهانه').selectOption('SYN-PLAN0');const picker=page.locator('select[name="bomRevisionId"]');
 assert.equal(await picker.locator('option[value="SYN-DRAFT"]').count(),0);assert.equal(await picker.locator('option[value="SYN-OLD"]').count(),0);
 const expectedLabels=[['SYN-R1','مصرف کارتن کوچک آزمایشی · توضیح مصرف کارتن کوچک آزمایشی؛ قطعات و اقلام بسته‌بندی طبق همین ترکیب انتخاب می‌شوند.\nتوضیح تکمیلی آزمایشی برای بررسی متن بلند در عرض گوشی.'],['SYN-R2','مصرف جایگزین آزمایشی · توضیح مصرف جایگزین آزمایشی'],['SYN-EMPTY','مرجع بی‌توضیح آزمایشی · توضیحات ثبت نشده']];
 for(const [id,expected] of expectedLabels){const actual=await picker.locator(`option[value="${id}"]`).textContent();if(actual!==expected)labelMismatches.push({width,id,actual,expected});}
 assert.equal(await picker.inputValue(),'');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:`${out}/options-${width}.png`,fullPage:true});
 await picker.selectOption('SYN-R1');const preview=page.locator('[data-selected-bom-preview]');await preview.waitFor();
 assert.match(await preview.innerText(),/مصرف کارتن کوچک آزمایشی/);assert.match(await preview.innerText(),/مرجع تأییدشده آزمایشی/);assert.match(await preview.innerText(),/SYN-R1/);assert.match(await preview.innerText(),/جزء اختصاصی SYN-R1/);assert.doesNotMatch(await preview.innerText(),/جزء اختصاصی SYN-R2/);
 await picker.selectOption('SYN-R2');assert.match(await preview.innerText(),/مصرف جایگزین آزمایشی/);assert.match(await preview.innerText(),/قابل انتخاب/);assert.doesNotMatch(await preview.innerText(),/جزء اختصاصی SYN-R1/);
 await page.screenshot({path:`${out}/selected-${width}.png`,fullPage:true});
 await page.getByLabel('محصول از برنامه ماهانه').selectOption('SYN-PLAN1');assert.equal(await preview.count(),0);assert.equal(await picker.inputValue(),'');
 await page.getByLabel('محصول از برنامه ماهانه').selectOption('SYN-PLAN0');assert.equal(await picker.inputValue(),'');await picker.selectOption('SYN-R1');
 await page.getByRole('button',{name:'حذف انتخاب از snapshot آزمایشی'}).click();assert.equal(await preview.count(),0);assert.equal(await picker.inputValue(),'');
 await page.goto(base+'/tests/fixtures/production-bom-preview.html?executor');await page.locator('[data-workbench-record="SYN-O"]').waitFor();assert.equal(await page.locator('select[name="bomRevisionId"]').count(),0);
 const row=page.locator('[data-workbench-record="SYN-O"]');assert.match(await row.innerText(),/نسخه تاریخی آزمایشی/);assert.match(await row.innerText(),/SYN-OLD/);await row.locator('summary').click();assert.match(await row.innerText(),/جزء اختصاصی SYN-OLD/);assert.doesNotMatch(await row.innerText(),/جزء اختصاصی SYN-R1/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await page.screenshot({path:`${out}/frozen-${width}.png`,fullPage:true});await page.close();
 }
 assert.deepEqual(labelMismatches,[],'each consumption BOM option must show its own description at both widths');
 }finally{await browser?.close();await server.close();}
});
