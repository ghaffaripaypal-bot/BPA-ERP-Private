import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const out='output/warehouse-quantity-ui-02281';
test('WH03 Lot QC metadata, disabled sources and valid FIFO order remain usable at desktop/mobile',{timeout:180000},async t=>{
 const directory='output/wh01-wh03-20261105';await mkdir(directory,{recursive:true});
 const pageText=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8'),pageSource=ts.createSourceFile('page.tsx',pageText,ts.ScriptTarget.ESNext,true,ts.ScriptKind.TSX);
 const enhancer=pageSource.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='GlobalSelectSearch');assert.ok(enhancer,'test uses the actual production search enhancer');
 const virtual='\0wh03-select-search.tsx',enhancerSource=`import React,{useState,useEffect,useRef,useCallback} from 'react';import {shouldUseSelectSearch,filterSelectOptions,nextEnabledOptionIndex,commitSelectValue} from '/app/lib/select-search.mjs';import {containDialogFocus} from '/app/lib/dialog-focus.mjs';import {formatNumber} from '/app/components/workspaces/WorkspaceShared.tsx';export ${enhancer.getText(pageSource)}`;
 const enhancerCode=ts.transpileModule(enhancerSource,{fileName:'wh03-enhancer.tsx',compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const baseline=process.env.BPA_WH03_BASELINE_UI,baselineView=baseline?execFileSync('git',['show',baseline+':app/components/workspaces/WarehouseView.tsx'],{encoding:'utf8'}):null;
 const plugins=[{name:'wh03-actual-search-enhancer',resolveId(id){if(id==='/__wh03-select-search.tsx')return virtual;},load(id){if(id===virtual)return enhancerCode;if(baselineView&&id.replaceAll('\\','/').endsWith('/app/components/workspaces/WarehouseView.tsx'))return baselineView;}}];
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:directory+'/vite-wh03-cache',plugins,configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-quantity.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const results=[];
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-quantity.html?lotmeta=1&enhanced=1');
  const item=page.locator('select[name="itemId"]'),lot=page.locator('select[name="outboundLotItemId"]'),quantity=page.locator('input[name="quantity"]');
  await page.locator('select[name="warehouseId"]').selectOption('A');await item.selectOption('I1');
  // Playwright's option.isDisabled() returns false on this runtime even with
  // native disabled=true; verify that property and the actual modal button.
  assert.equal(await item.locator('option[value="I-DUP"]').evaluate(option=>option.disabled),true);assert.equal(await lot.locator('option[value="I-DUP"]').evaluate(option=>option.disabled),true);
  assert.deepEqual(await lot.locator('option').evaluateAll(rows=>rows.map(row=>row.value)),['','I2','I-DUP','I1','I-BLANK']);
  assert.match(await lot.locator('option[value="I-DUP"]').innerText(),/قرنطینه.*مردود.*FIX-QC.*انقضا.*ثبت نشده/);
  assert.match(await lot.locator('option[value="I2"]').innerText(),/در انتظار.*اطلاعاتی/);
  await page.waitForFunction(()=>document.querySelector('select[name="outboundLotItemId"]')?.getAttribute('aria-haspopup')==='dialog');
  await lot.click();const dialog=page.locator('.select-search-dialog'),bad=dialog.getByRole('option',{name:/FIX-QC/});
  await dialog.waitFor();assert.ok(await bad.isDisabled());const dialogBox=await dialog.boundingBox();assert.ok(dialogBox&&dialogBox.x>=0&&dialogBox.x+dialogBox.width<=width+1);
  await page.screenshot({path:directory+'/wh03-lot-qc-picker-'+width+'.png',fullPage:true});
  const box=await bad.boundingBox();assert.ok(box);await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  assert.ok(await dialog.isVisible());assert.equal(await lot.inputValue(),'I1','click on the actual disabled result cannot select it');
  const search=dialog.getByPlaceholder('جست‌وجوی عنوان، کد یا گروه…');await search.click();await search.fill('LOT');await search.fill('');
  await page.waitForFunction(()=>document.querySelector('.select-search-dialog input')?.getAttribute('aria-activedescendant')==='select-search-option-0');
  await search.press('ArrowDown');await page.waitForFunction(()=>document.querySelector('.select-search-dialog input')?.getAttribute('aria-activedescendant')==='select-search-option-1');
  await search.press('ArrowDown');await page.waitForFunction(()=>document.querySelector('.select-search-dialog input')?.getAttribute('aria-activedescendant')==='select-search-option-3');
  const activeId=await search.getAttribute('aria-activedescendant');assert.ok(activeId);assert.doesNotMatch(await page.locator('#'+activeId).innerText(),/FIX-QC/);
  await search.press('Enter');await dialog.waitFor({state:'hidden'});assert.equal(await lot.inputValue(),'I1','keyboard skips the rejected result');
  await lot.selectOption('I2');await quantity.fill('1');const form=quantity.locator('xpath=ancestor::form'),submit=form.locator('button[type="submit"]');
  assert.ok(await submit.isEnabled(),'pending QC remains informational');
  await lot.selectOption('I-BLANK');assert.ok(await submit.isEnabled(),'a real blank Lot and informational inspection failure remain usable');
  assert.match(await page.locator('#outbound-lot-status').innerText(),/بازرسی ناموفق.*اطلاعاتی.*انقضا.*ثبت نشده/);
  await page.evaluate(()=>{const prior=window.fetch;window.__wh03Qcwrites=0;window.fetch=async(input,init)=>{if(init?.method==='POST')window.__wh03Qcwrites++;return prior(input,init);};});
  await lot.locator('option[value="I-DUP"]').evaluate(option=>{option.disabled=false;});await lot.selectOption('I-DUP');
  assert.ok(await submit.isDisabled());assert.equal(await lot.getAttribute('aria-invalid'),'true');
  assert.match(await page.locator('#outbound-lot-status').innerText(),/خروج مجاز نیست/);
  await form.evaluate(node=>node.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(await page.evaluate(()=>window.__wh03Qcwrites),0,'forced DOM selection must not bypass review');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);assert.deepEqual(errors,[]);
  await page.screenshot({path:directory+'/wh03-lot-qc-'+width+'.png',fullPage:true});results.push({width,disabledRejected:true,actualEnhancerMouseAndKeyboard:true,pendingAllowed:true,blankAllowed:true,fifo:true,writes:0});await page.close();
 }
 await writeFile(directory+'/wh03-lot-qc-browser.json',JSON.stringify(results,null,2)+'\n');
});
test('WH03 existing Lot selection submits the physical row despite hidden-field tampering at desktop/mobile',{timeout:180000},async t=>{
 const directory='output/wh03-release-next-20261104';await mkdir(directory,{recursive:true});
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:directory+'/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-quantity.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const results=[];
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-quantity.html');
  const warehouse=page.locator('select[name="warehouseId"]'),item=page.locator('select[name="itemId"]'),lot=page.locator('select[name="outboundLotItemId"]'),quantity=page.locator('input[name="quantity"]');
  await warehouse.selectOption('A');await item.selectOption('I1');
  assert.equal(await lot.getAttribute('data-searchable-select'),'true');
  assert.equal(await page.locator('input[name="lotNumber"]:not([type="hidden"])').count(),0);
  assert.deepEqual(await lot.locator('option').evaluateAll(rows=>rows.map(row=>row.value)),['','I1','I2','I-DUP','I-BLANK']);
  assert.match(await lot.locator('option[value="I2"]').innerText(),/LOT-B.*۲٫۲۵.*کیلوگرم.*I2/);
  assert.match(await lot.locator('option[value="I-DUP"]').innerText(),/LOT-B.*۱.*کیلوگرم.*I-DUP/);
  await page.evaluate(()=>{
   const priorFetch=window.fetch;window.__wh03Payloads=[];
   window.fetch=async(input,init)=>{
    if(String(input)==='/api/warehouses'&&init?.method==='POST'){
     window.__wh03Payloads.push(JSON.parse(init.body));
     return Response.json({error:'LOCAL_CAPTURE_ONLY'},{status:409});
    }
    return priorFetch(input,init);
   };
  });
  const form=quantity.locator('xpath=ancestor::form'),submit=form.locator('button[type="submit"]');
  await lot.selectOption('I2');await quantity.fill('1');
  await page.locator('input[type="hidden"][name="lotNumber"]').evaluate(field=>{field.value='FORGED-LOT';});
  await submit.click();await page.getByText('LOCAL_CAPTURE_ONLY',{exact:true}).waitFor();
  let captured=await page.evaluate(()=>window.__wh03Payloads);
  assert.equal(captured.length,1);assert.equal(captured[0].action,'record-movement');assert.equal(captured[0].movementType,'out');
  assert.equal(captured[0].warehouseId,'A');assert.equal(captured[0].itemId,'I2');assert.equal(captured[0].lotNumber,'LOT-B');assert.equal(captured[0].quantity,1);
  await lot.selectOption('I-BLANK');assert.equal(await quantity.getAttribute('max'),'3');
  assert.match(await lot.locator('option[value="I-BLANK"]').innerText(),/Lot ثبت نشده.*۳.*کیلوگرم/);
  await submit.click();await page.waitForFunction(()=>window.__wh03Payloads.length===2);
  captured=await page.evaluate(()=>window.__wh03Payloads);
  assert.equal(captured[1].itemId,'I-BLANK');assert.equal(captured[1].lotNumber,'');assert.equal(captured[1].warehouseId,'A');
  await page.waitForFunction(()=>!document.querySelector('.warehouse-movement-form fieldset').disabled);
  await item.selectOption('I1');assert.equal(await quantity.inputValue(),'');assert.equal(await lot.inputValue(),'I1');
  await quantity.fill('1');await warehouse.selectOption('');
  assert.equal(await quantity.inputValue(),'');assert.equal(await item.inputValue(),'');assert.equal(await lot.inputValue(),'');assert.ok(await lot.isDisabled());assert.ok(await submit.isDisabled());
  await warehouse.selectOption('A');assert.equal(await item.inputValue(),'');assert.ok(await lot.isDisabled());
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
  await page.screenshot({path:directory+`/lot-selector-${width}.png`,fullPage:true});
  results.push({width,payloads:captured,clearedAfterWarehouseChange:true,synthetic:true,productionWrites:0});await page.close();
 }
 await writeFile(directory+'/ui-payload-checks.json',JSON.stringify(results,null,2));
});
// Catches stale item/Lot quantity, missing under-field availability, and inaccessible overstock errors.
test('WH01 actual outbound field follows Lot, announces availability and rejects excess at desktop/mobile',{timeout:180000},async t=>{
 await mkdir(out,{recursive:true});
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:out+'/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-quantity.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const p=await browser.newPage({viewport:{width,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-quantity.html');
  await p.locator('select[name="warehouseId"]').selectOption('A');await p.locator('select[name="itemId"]').selectOption('I1');
  const lot=p.locator('select[name="outboundLotItemId"]');
  assert.equal(await lot.count(),1,'outbound Lot must be an existing-row selector');
  assert.equal(await p.locator('input[name="lotNumber"]:not([type="hidden"])').count(),0,'outbound has no free-text Lot');
  assert.match(await lot.locator('option[value="I1"]').innerText(),/LOT-A.*۵٫۵.*کیلوگرم/);
  assert.match(await lot.locator('option[value="I2"]').innerText(),/LOT-B.*۲٫۲۵.*کیلوگرم/);
  assert.deepEqual(await lot.locator('option').evaluateAll(rows=>rows.map(row=>row.value)),['','I1','I2','I-DUP','I-BLANK']);
  assert.match(await lot.locator('option[value="I-BLANK"]').innerText(),/ثبت نشده.*۳.*کیلوگرم/);
  const quantity=p.locator('input[name="quantity"]'),help=p.locator('#movement-quantity-help'),error=p.locator('#movement-quantity-error'),submit=quantity.locator('xpath=ancestor::form').locator('button[type="submit"]');
  assert.equal(await help.count(),1,'availability must appear directly under quantity');
  assert.equal(await quantity.evaluate(el=>el.nextElementSibling?.id),'movement-quantity-help');
  assert.match(await help.innerText(),/۵٫۵.*کیلوگرم.*LOT-A/);assert.equal(await quantity.getAttribute('max'),'5.5');
  await quantity.fill('۶');assert.equal(await quantity.getAttribute('aria-invalid'),'true');assert.match(await error.innerText(),/بیشتر/);assert.ok(await submit.isDisabled());
  assert.equal(await quantity.getAttribute('aria-describedby'),'movement-quantity-help movement-quantity-error');
  assert.ok(await error.evaluate(el=>{const [r,g,b]=getComputedStyle(el).color.match(/\d+/g).map(Number);return r>g&&r>b;}),'inline error must be red');
  const helpBox=await help.boundingBox(),errorBox=await error.boundingBox();assert.ok(errorBox.y>=helpBox.y+helpBox.height,'error must sit below help without overlap');
  await p.screenshot({path:out+`/overstock-${width}.png`,fullPage:true});
  await quantity.fill('۲٫۵');assert.equal(await quantity.getAttribute('aria-invalid'),'false');assert.equal(await error.count(),0);assert.ok(await submit.isEnabled());
  await lot.selectOption('I2');
  assert.match(await help.innerText(),/۲٫۲۵.*کیلوگرم.*LOT-B/);assert.equal(await quantity.getAttribute('max'),'2.25');assert.equal(await quantity.getAttribute('aria-invalid'),'true');assert.ok(await submit.isDisabled());
  await quantity.fill('۲٫۲۵۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۱');assert.equal(await quantity.getAttribute('aria-invalid'),'true');assert.ok(await submit.isDisabled());
  await quantity.fill('۲٫۲۵');assert.ok(await submit.isEnabled());
  await lot.selectOption('I-DUP');assert.equal(await p.locator('select[name="itemId"]').inputValue(),'I-DUP');
  assert.equal(await quantity.getAttribute('max'),'1');assert.ok(await submit.isDisabled());
  assert.equal(await p.locator('input[type="hidden"][name="lotNumber"]').inputValue(),'LOT-B');
  await lot.selectOption('I-BLANK');assert.equal(await quantity.getAttribute('max'),'3');assert.ok(await submit.isEnabled());
  for(const invalid of ['0','-1','abc']){await quantity.fill(invalid);assert.equal(await quantity.getAttribute('aria-invalid'),'true');assert.ok(await submit.isDisabled());}
  await p.locator('select[name="itemId"]').selectOption('I2');await p.locator('select[name="itemId"]').selectOption('I1');assert.match(await help.innerText(),/۵٫۵.*LOT-A/);assert.equal(await quantity.getAttribute('max'),'5.5');assert.equal(await quantity.inputValue(),'');
  await quantity.fill('0.5');assert.ok(await submit.isEnabled());await p.screenshot({path:out+`/valid-${width}.png`,fullPage:true});
  assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await p.close();
 }
 await writeFile(out+'/checks.json',JSON.stringify({widths:[1440,390],synthetic:true,liveWrites:false,actualWarehouseView:true,lotChange:true,persianDecimal:true},null,2));
});

test('WH01 every warehouse type displays small stock accurately and blocks overdraw without a Lot',{timeout:180000},async t=>{
 const directory='output/wh01-stock-guard-20261101';await mkdir(directory,{recursive:true});
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:directory+'/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-quantity.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const types=['raw','cleanroom','assembly','injection','packaging','finished','label','scrap','consumable','general'];
 for(const width of [1440,390])for(const type of types){
  const p=await browser.newPage({viewport:{width,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(`http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/warehouse-quantity.html?tiny=1&warehouseType=${type}`);
  await p.locator('select[name="warehouseId"]').selectOption('A');await p.locator('select[name="itemId"]').selectOption('I-TINY');
  const quantity=p.locator('input[name="quantity"]'),help=p.locator('#movement-quantity-help'),submit=quantity.locator('xpath=ancestor::form').locator('button[type="submit"]');
  assert.match(await help.innerText(),/۰٫۰۰۰۲/,'small positive stock must never be displayed as zero: '+type);
  assert.match(await p.locator('select[name="outboundLotItemId"] option[value="I-TINY"]').innerText(),/۰٫۰۰۰۲/);
  assert.equal(await quantity.getAttribute('max'),'0.0002');
  await quantity.fill('۰٫۰۰۰۳');assert.equal(await quantity.getAttribute('aria-invalid'),'true');assert.ok(await submit.isDisabled());
  assert.match(await p.locator('#movement-quantity-error').innerText(),/بیشتر/);
  await quantity.fill('۰٫۰۰۰۲');assert.ok(await submit.isEnabled());
  assert.equal(await p.locator('input[type="hidden"][name="lotNumber"]').inputValue(),'','blank Lot policy is unchanged');
  assert.deepEqual(errors,[]);await p.close();
 }
 await writeFile(directory+'/warehouse-ui-matrix.json',JSON.stringify({types,widths:[1440,390],cases:20,synthetic:true,liveWrites:false},null,2));
});

test('outbound stock conflict reloads the balance without replaying the submitted movement',{timeout:90000},async t=>{
 const directory='output/vahedi-stock';
 await mkdir(directory,{recursive:true});
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:directory+'/out-conflict-vite-'+process.pid,
  configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-quantity.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:850}});
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-quantity.html');
  await page.locator('select[name="warehouseId"]').selectOption('A');
  await page.locator('select[name="itemId"]').selectOption('I1');
  const quantity=page.locator('input[name="quantity"]');
  await quantity.fill('5');
  await page.evaluate(()=>{
   const fallback=window.fetch;
   window.__warehouseConflictCalls=[];
   window.fetch=async(input,init)=>{
    if(String(input)==='/api/warehouses'&&init?.method==='POST'){
     window.__warehouseConflictCalls.push('post');
     return Response.json({error:'موجودی آزاد یا رزرو انبار هم‌زمان تغییر کرده است.',code:'STOCK_TRANSACTION_CONFLICT'},{status:409});
    }
    if(String(input)==='/api/warehouses?section=out'){
     window.__warehouseConflictCalls.push('refresh');
     if(window.__warehouseConflictEmpty)return Response.json({items:[]});
     return Response.json({items:[{id:'I1',lotNumber:'LOT-A',currentQty:2,warehouseId:'A',catalogItemId:'C',itemName:'ماده آزمایشی',unit:'کیلوگرم'}]});
    }
    return fallback(input,init);
   };
  });
  const submit=quantity.locator('xpath=ancestor::form').locator('button[type="submit"]');
  await submit.click();
  await page.getByRole('alert').filter({hasText:'موجودی انبار تازه شد'}).waitFor({timeout:5000});
  assert.equal(await quantity.inputValue(),'5');
  assert.equal(await quantity.getAttribute('max'),'2');
  assert.equal(await submit.isDisabled(),true);
  assert.deepEqual(await page.evaluate(()=>window.__warehouseConflictCalls),['post','refresh']);
  await page.screenshot({path:`${directory}/out-conflict-${width}.png`});
  await page.close();
 }
});
