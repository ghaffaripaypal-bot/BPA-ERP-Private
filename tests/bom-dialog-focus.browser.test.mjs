import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import ts from 'typescript';
import vm from 'node:vm';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
// Reuse the exact synthetic records of the six-scenario editor acceptance.
const source=await readFile(new URL('./bom-quantity-editor.browser.test.mjs',import.meta.url),'utf8');
const ast=ts.createSourceFile('acceptance.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declaration=ast.statements.flatMap(n=>ts.isVariableStatement(n)?[...n.declarationList.declarations]:[]).find(n=>n.name.getText(ast)==='data');
const data=vm.runInNewContext('('+declaration.initializer.getText(ast)+')');
const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||'output/bom-edit-sync5/focus-regression';
async function openLineEditor(page){
 const product=page.locator('.bom-tree .tree-node').filter({hasText:'محصول آزمون'});
 if(await product.isVisible())await product.click();
 else{await page.locator('.bom-product-picker-toggle').click();await page.getByRole('option').filter({hasText:'محصول آزمون'}).click();}
 await page.getByRole('button',{name:'ویرایش LOCAL-L — قلم آزمون — گروه آزمون',exact:true}).click();
}

for(const width of [1440,390])test(`dialog autofocus cannot steal a selected BOM quantity before Delete at ${width}`,{timeout:90000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:1000}});
 const instant=new Date('2026-10-31T00:00:00Z');await page.clock.install({time:new Date(instant.getTime()-3_600_000)});await page.clock.pauseAt(instant);
 await page.addInitScript(data=>{
  window.__bomQuantityData=data;window.__catalogPostAttempts=[];const original=window.fetch.bind(window);
  window.fetch=(input,init)=>{if(new URL(String(input),location.href).pathname==='/api/catalog'&&init?.method==='POST')window.__catalogPostAttempts.push(JSON.parse(init.body));return original(input,init);};
 },data);
 await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions:[]}}));await page.route('**/api/catalog',r=>r.fulfill({json:{...data}}));
 await page.goto(server.url+'/tests/fixtures/bom-quantity-editor.html',{waitUntil:'networkidle'});await openLineEditor(page);
 const dialog=page.getByRole('dialog'),input=dialog.locator('[name=quantity]'),save=dialog.getByRole('button',{name:'ذخیره ردیف',exact:true});
 const state=()=>dialog.evaluate(form=>({value:form.querySelector('[name=quantity]').value,activeName:document.activeElement?.getAttribute('name'),activeLabel:document.activeElement?.getAttribute('aria-label'),quantityFocused:document.activeElement===form.querySelector('[name=quantity]'),disabled:form.querySelector('button[type=submit]').disabled,aria:form.querySelector('[name=quantity]').getAttribute('aria-invalid')}));
 await input.selectText();const selected=await state();assert.equal(selected.quantityFocused,true);assert.equal(selected.value,'1/6');
 // This is the product's exact autofocus deadline, not a wall-clock sleep.
 // fill('') selects text then presses Delete; advance the pending callback
 // between those two input steps to reproduce the previously uncontrolled order.
 await page.clock.runFor(40);const afterTimer=await state();await page.keyboard.press('Delete');const afterDelete=await state();
 await mkdir(out,{recursive:true});await writeFile(`${out}/timeline-${width}.json`,JSON.stringify({selected,afterTimer,afterDelete},null,2));
 assert.equal(await save.isDisabled(),true,'clearing the selected quantity must disable save even when autofocus becomes due');
 assert.equal(afterTimer.quantityFocused,true,'scheduled autofocus must preserve the input already chosen inside the dialog');assert.equal(afterDelete.value,'');assert.equal(afterDelete.aria,'true');
 await dialog.evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.deepEqual(await page.evaluate(()=>window.__catalogPostAttempts),[],'forced invalid submit must not reach fetch');
});

for(const width of [1440,390])test(`dialog retains its existing default focus when no field was chosen at ${width}`,{timeout:90000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:1000}});
 const instant=new Date('2026-10-31T00:00:00Z');await page.clock.install({time:new Date(instant.getTime()-3_600_000)});await page.clock.pauseAt(instant);
 await page.addInitScript(data=>window.__bomQuantityData=data,data);await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions:[]}}));
 await page.goto(server.url+'/tests/fixtures/bom-quantity-editor.html',{waitUntil:'networkidle'});await openLineEditor(page);const dialog=page.getByRole('dialog');await dialog.waitFor();
 await page.evaluate(()=>document.activeElement?.blur());await page.clock.runFor(40);
 assert.equal(await dialog.getByRole('button',{name:'بستن',exact:true}).evaluate(button=>document.activeElement===button),true);
});
