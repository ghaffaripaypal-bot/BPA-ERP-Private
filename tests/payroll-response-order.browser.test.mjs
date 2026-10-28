import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));

test('actual PayrollView keeps a newer person/period draft when an older save response arrives',{timeout:90000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();await page.goto(server.url+'/tests/fixtures/advance-summary95.html?tab=payroll',{waitUntil:'domcontentloaded'});
  await page.locator('#payroll-entry-form select[name=personnelId] option[value=P2]').waitFor({state:'attached'});
  const person=page.locator('#payroll-entry-form select[name=personnelId]'),period=page.locator('#payroll-entry-form input[name=periodLabel]'),notes=page.locator('#payroll-entry-form textarea[name=notes]');
  await person.selectOption('P1');await period.fill('1405/07');await notes.fill('old submitted draft');
  await page.evaluate(()=>{const original=window.fetch;window.fetch=(input,init)=>init?.method==='POST'?new Promise(resolve=>{window.__releasePayrollSave=()=>original(input,init).then(resolve);}):original(input,init);});
  await page.locator('#payroll-entry-form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  await page.waitForFunction(()=>!!window.__releasePayrollSave);
  await person.selectOption('P2');await period.fill('1405/08');await notes.fill('new unsaved draft');
  await page.evaluate(()=>window.__releasePayrollSave());
  await page.waitForFunction(()=>!document.querySelector('#payroll-entry-form button.primary').disabled);
  assert.equal(await person.inputValue(),'P2','late save must not clear a newer selected person');
  assert.equal(await period.inputValue(),'1405/08');assert.equal(await notes.inputValue(),'new unsaved draft');
  assert.equal(await page.evaluate(()=>window.__writes.length),1);
  assert.equal(await page.evaluate(()=>window.__writes[0].personnelId),'P1');
  await page.locator('[data-payroll-refresh]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-payroll-refresh]').disabled);
  assert.equal(await person.inputValue(),'P2');assert.equal(await period.inputValue(),'1405/08');assert.equal(await notes.inputValue(),'new unsaved draft','refresh must preserve unsaved form inputs');
  await page.evaluate(()=>{const original=window.fetch;window.__failPayrollRefresh=true;window.fetch=(input,init)=>init?.method!=='POST'&&new URL(String(input),location.origin).pathname==='/api/payroll'&&window.__failPayrollRefresh?Promise.resolve(Response.json({error:'REFRESH FAILURE'},{status:503})):original(input,init);});
  await page.locator('[data-payroll-refresh]').click();await page.getByText('REFRESH FAILURE',{exact:true}).waitFor();
  assert.equal(await notes.inputValue(),'new unsaved draft');assert.equal(await page.locator('[data-payroll-refresh]').isEnabled(),true);
  await page.evaluate(()=>{window.__failPayrollRefresh=false;});await page.locator('[data-payroll-refresh]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-payroll-refresh]').disabled);assert.equal(await page.getByText('REFRESH FAILURE',{exact:true}).count(),0);assert.equal(await notes.inputValue(),'new unsaved draft');
  await page.setViewportSize({width:390,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }finally{await browser.close();await server.close();}
});

test('mounted payroll refresh sees external changes and older GET success/error cannot overwrite a newer mutation',{timeout:150000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(15000);
  const open=async()=>{await page.goto(server.url+'/tests/fixtures/advance-summary95.html?tab=advances',{waitUntil:'domcontentloaded'});await page.locator('[data-advance-period] label:nth-child(2) select').selectOption('7');await page.waitForFunction(()=>document.querySelector('[data-missing-advance-count]')?.getAttribute('data-missing-advance-count')==='3');};
  await open();
  await page.evaluate(()=>fetch('/api/payroll',{method:'POST',body:JSON.stringify({action:'save-payroll',personnelId:'P1',periodLabel:'1405/07',advanceDeduction:0})}));
  assert.equal(await page.locator('[data-missing-advance-count]').getAttribute('data-missing-advance-count'),'3','external fixture data does not update mounted state automatically');
  await page.locator('[data-payroll-refresh]').click();
  await page.waitForFunction(()=>document.querySelector('[data-missing-advance-count]')?.getAttribute('data-missing-advance-count')==='1');
  for(const oldStatus of [200,500]){
   await open();
   await page.evaluate(status=>{const original=window.fetch;window.fetch=async(input,init)=>{const result=await original(input,init);if(init?.method!=='POST'&&new URL(String(input),location.origin).pathname==='/api/payroll')return new Promise(resolve=>{window.__releasePayrollRead=()=>resolve(status===200?result:Response.json({error:'OLD READ FAILURE'},{status}));});return result;};},oldStatus);
   await page.locator('[data-payroll-refresh]').click();await page.waitForFunction(()=>!!window.__releasePayrollRead);
   await page.getByRole('tab',{name:'محاسبات دوره',exact:true}).click();
   await page.locator('#payroll-entry-form select[name=personnelId]').selectOption('P1');await page.locator('#payroll-entry-form input[name=periodLabel]').fill('1405/07');
   await page.locator('#payroll-entry-form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
   await page.waitForFunction(()=>document.querySelector('[data-missing-advance-count]')?.getAttribute('data-missing-advance-count')==='1');
   await page.evaluate(async()=>{window.__releasePayrollRead();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
   assert.equal(await page.locator('[data-missing-advance-count]').getAttribute('data-missing-advance-count'),'1','old read must not undo a newly saved payroll row');
   assert.equal(await page.getByText('OLD READ FAILURE',{exact:true}).count(),0,'old read failure must not replace current mutation status');
  }
 }finally{await browser.close();await server.close();}
});
