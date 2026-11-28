import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('receipt drafts isolate A-B-A records, retain fresh server balances and clear one request only',{timeout:150000},async t=>{
 const server=await startPushFixtureServer({
  dependencyEntries:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style','qrcode'],
 });
 t.after(()=>server.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});
 t.after(()=>browser.close());
 const origin=server.url+'/tests/form-draft-operations.html';
 for(const width of [1440,390]){const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
await page.goto(origin+'?domain=receipt',{waitUntil:'domcontentloaded',timeout:90000});const receipt=page.locator('form.purchase-receipt-editor');await receipt.waitFor();await receipt.locator('[name=receiptQuantity_0]').fill('۳');await receipt.locator('[name=receiptLot_0]').fill('LOT-A');await page.getByRole('button',{name:'درخواست B',exact:true}).click();assert.equal(await receipt.locator('[name=receiptQuantity_0]').inputValue(),'10');await receipt.locator('[name=receiptQuantity_0]').fill('۴');await receipt.locator('[name=receiptLot_0]').fill('LOT-B');await page.getByRole('button',{name:'درخواست A',exact:true}).click();assert.equal(await receipt.locator('[name=receiptQuantity_0]').inputValue(),'۳');assert.equal(await receipt.locator('[name=receiptLot_0]').inputValue(),'LOT-A');await page.getByRole('button',{name:'مانده تازه',exact:true}).click();assert.match(await receipt.locator('fieldset p').innerText(),/مانده: ۸/);assert.equal(await receipt.locator('[name=receiptQuantity_0]').inputValue(),'۳');await receipt.locator('.form-draft-notice button').click();assert.equal(await receipt.locator('[name=receiptQuantity_0]').inputValue(),'8');await page.getByRole('button',{name:'درخواست B',exact:true}).click();assert.equal(await receipt.locator('[name=receiptQuantity_0]').inputValue(),'۴');assert.equal(await receipt.locator('[name=receiptLot_0]').inputValue(),'LOT-B');assert.deepEqual(errors,[]);await context.close();}
});
