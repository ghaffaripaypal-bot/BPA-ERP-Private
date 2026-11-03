import test from 'node:test';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {join} from 'node:path';import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
test('payroll first page is bounded, next is explicit and finance export waits for a complete read',{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{const page=await browser.newPage();await page.goto(server.url+'/tests/fixtures/payroll-attendance.html?paging=1',{waitUntil:'networkidle'});
 await page.getByRole('button',{name:'دریافت صفحهٔ بعد',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.__paginationReads.length),1);assert.ok((await page.evaluate(()=>window.__paginationReads[0])).includes('page=1'));
 assert.equal(await page.getByRole('button',{name:'خروجی Excel',exact:true}).isDisabled(),true);
 await page.getByRole('button',{name:'دریافت صفحهٔ بعد',exact:true}).click();await page.waitForFunction(()=>window.__paginationReads.length===2);await page.getByRole('button',{name:'دریافت صفحهٔ بعد',exact:true}).waitFor({state:'hidden'});
 assert.equal(await page.getByRole('button',{name:'خروجی Excel',exact:true}).isDisabled(),true);
 await page.getByRole('button',{name:'دریافت کامل برای محاسبه و خروجی',exact:true}).click();await page.waitForFunction(()=>window.__paginationReads.some(url=>url.includes('complete=1')));
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='خروجی Excel'&&!b.disabled));
 assert.equal(await page.evaluate(()=>window.__paginationReads.length),3);
 }finally{await browser.close();await server.close();}
});
