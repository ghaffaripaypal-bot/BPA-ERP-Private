import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const {chromium}=await import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
test('RPT08 denied exact source never reveals historical order or mounts another order form',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>sessionStorage.setItem('bpa-harness-auth','1'));
  await page.route('**/api/**',route=>{assert.equal(route.request().method(),'GET');return route.fulfill({json:{warehouses:[],sources:[],requests:[],criteria:[],active:false}});});
  for(const state of ['closed','cancelled','draft','released']){
   await page.goto((process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185')+'/tests/fixtures/production-interaction.html?view=forms&order=order-stapler&orderState='+state+'&denyForms');
   const source=page.locator('.order-source-readonly');await source.waitFor();
   assert.match(await source.innerText(),/یافت نشد|دسترسی/);
   assert.doesNotMatch(await source.innerText(),/ORDER-2|Stapler 60/);
   assert.equal(await page.locator('.workflow-form').count(),0);
  }
 }finally{await browser.close();}
});
