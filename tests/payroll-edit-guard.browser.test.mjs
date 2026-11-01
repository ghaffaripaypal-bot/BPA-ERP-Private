import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
test('FIN09 generic payroll edit mirrors record authority and preserves unsaved draft until explicit confirmation',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/advance-summary95.html?tab=payroll&role=none');
   await page.locator('[data-advance-period] label:nth-child(2) select').selectOption('7');
   await page.locator('#payroll-entry-form').waitFor();
   assert.equal(await page.getByRole('button',{name:'ویرایش',exact:true}).count(),0);
   assert.equal(await page.locator('#payroll-entry-form button.primary').isDisabled(),true);
   await page.goto(server.url+'/tests/fixtures/advance-summary95.html?tab=payroll&role=record');
   await page.locator('[data-advance-period] label:nth-child(2) select').selectOption('7');
   const form=page.locator('#payroll-entry-form'),notes=form.locator('textarea[name=notes]');await notes.fill('پیش‌نویس محفوظ');
   await page.getByRole('button',{name:'ویرایش',exact:true}).click();
   assert.equal(await notes.inputValue(),'پیش‌نویس محفوظ');assert.equal(await page.evaluate(()=>window.__guardRequests),1);
   await page.evaluate(()=>{window.__allowGuard=true;});await page.getByRole('button',{name:'ویرایش',exact:true}).click();
   await form.getByRole('heading',{name:'ویرایش ردیف حقوق',exact:true}).waitFor();
   assert.equal(await form.locator('select[name=personnelId]').inputValue(),'P3');assert.equal(await page.evaluate(()=>window.__writes.length),0);
  }
 }finally{await browser.close();await server.close();}
});
