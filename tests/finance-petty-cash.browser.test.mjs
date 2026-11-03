import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);

test('AUD13 petty cash hides reference creation and edits without a reason while Tehran keeps its controls',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});
   await page.goto(server.url+'/tests/fixtures/finance-documents.html?tab=ledger');
   await page.getByRole('button',{name:'ویرایش گردش فاکتور تنخواه',exact:true}).waitFor();
   assert.equal(await page.locator('.finance-counterparties').count(),0);
   await page.evaluate(()=>{window.__writes=[];const original=window.fetch;window.fetch=async(input,init)=>{if(init?.method==='POST')window.__writes.push(JSON.parse(init.body));return original(input,init);};});
   await page.getByRole('button',{name:'ویرایش گردش فاکتور تنخواه',exact:true}).click();
   const form=page.getByRole('form',{name:'ویرایش رکورد گردش',exact:true});
   assert.equal(await form.locator('[name=referenceNo]').inputValue(),'DOC-0');
   assert.equal(await form.locator('[name=counterparty]').inputValue(),'طرف آزمایشی 0');
   await form.locator('[name=credit]').fill('2000');
   await form.locator('button.primary').click();
   await page.waitForFunction(()=>window.__writes.length===1);
   assert.equal(await page.getByRole('dialog').count(),0);
   const write=await page.evaluate(()=>window.__writes[0]);
   assert.equal(write.reason,'');assert.equal(write.expectedRevision,'r-0');assert.equal(write.referenceNo,'DOC-0');
   await page.getByRole('tab',{name:'پرداخت از تهران',exact:true}).click();
   assert.equal(await page.locator('.finance-counterparties').count(),1);
   await page.getByRole('button',{name:'ویرایش پرداخت تهران فاکتور تهران 1',exact:true}).click();
   const tehran=page.getByRole('form',{name:'ثبت پرداخت تهران',exact:true});
   await tehran.locator('[name=credit]').fill('2000');await tehran.locator('button.primary').click();
   await page.getByRole('dialog').getByLabel('دلیل اصلاح',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.__writes.length),1);
  }
 }finally{await browser.close();await server.close();}
});
