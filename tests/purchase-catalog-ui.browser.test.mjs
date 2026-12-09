import {mkdir,writeFile} from 'node:fs/promises';import test from 'node:test';import assert from 'node:assert/strict';import{createServer}from'vite';import{fileURLToPath}from'node:url';
const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');

test('new ordinary purchase submits an unknown item name from the same optional autocomplete input',{timeout:120000},async t=>{
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:'output/purchase-free-name-ui/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/purchase-catalog.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}});
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/purchase-catalog.html');
  const form=page.locator('#purchase-new-request');await form.waitFor({state:'visible',timeout:15000});
  assert.equal(await form.getByRole('combobox',{name:'جستجوی کالای پایه',exact:true}).count(),0);
  const itemName='کالای جدید خارج از کاتالوگ';
  const unavailable=width===390;
  await page.evaluate(unavailable=>{
   const originalFetch=window.fetch;window.__freePurchaseDrafts=[];
   window.fetch=async(input,init)=>{
    if(String(input).startsWith('/api/purchase-catalog'))return unavailable
     ?Response.json({error:'LOCAL_CATALOG_UNAVAILABLE'},{status:503})
     :Response.json({items:[],nextCursor:null});
    if(String(input)==='/api/purchase-requests'&&init?.method==='POST'){
     window.__freePurchaseDrafts.push(JSON.parse(init.body));
     return Response.json({error:'LOCAL_FREE_PURCHASE_CAPTURE'},{status:409});
    }
    return originalFetch(input,init);
   };
  },unavailable);
  const name=form.getByRole('combobox',{name:'نام کالا',exact:true});
  await name.fill(itemName);
  await form.getByText(unavailable?'پیشنهادهای کاتالوگ فعلاً در دسترس نیستند. نام واردشده قابل ثبت است.':'نتیجه‌ای یافت نشد. نام واردشده قابل ثبت است.',{exact:true}).waitFor();
  await form.locator('.purchase-item-unit').fill('متر');
  await form.getByRole('textbox',{name:'مقدار قلم 1',exact:true}).fill('2');
  await form.getByRole('combobox',{name:'انبار مقصد قلم 1',exact:true}).selectOption('W');
  await form.getByRole('button',{name:'ارسال برای تأیید',exact:true}).click();
  await page.getByText('LOCAL_FREE_PURCHASE_CAPTURE',{exact:true}).waitFor();
  const payload=await page.evaluate(()=>window.__freePurchaseDrafts);
  assert.equal(payload.length,1);
  assert.equal(payload[0].action,'create');
  const [item]=payload[0].items;
  assert.equal(item.itemName,itemName);
  assert.equal(item.unit,'متر');
  assert.equal(item.quantity,2);
  assert.equal(item.warehouseId,'W');
  assert.equal(Boolean(item.catalogItemId),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.close();
 }
});
test('PUR01 actual selected master ID and unit survive display and hidden DOM tampering at desktop/mobile',{timeout:180000},async t=>{
 const directory='output/pur01-release-next-20261104';await mkdir(directory,{recursive:true});
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:directory+'/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/purchase-catalog.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const evidence=[];
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/purchase-catalog.html');
  const search=page.getByRole('combobox',{name:'نام کالا',exact:true});
  await search.fill('EC');await page.getByRole('option',{name:'EC1 — قطعه آزمایشی — عدد'}).click();
  const name=page.locator('.purchase-item-name'),unit=page.locator('.purchase-line-editor select[disabled]'),quantity=page.getByRole('textbox',{name:'مقدار قلم 1',exact:true});
  assert.equal(await name.evaluate(field=>field.readOnly),true);assert.equal(await name.inputValue(),'قطعه آزمایشی');assert.equal(await unit.inputValue(),'عدد');
  await quantity.fill('2');await page.getByRole('combobox',{name:'انبار مقصد قلم 1',exact:true}).selectOption('W');
  assert.ok(await page.getByText('EC1 · قطعه آزمایشی · عدد',{exact:true}).isVisible());
  await page.screenshot({path:directory+`/selected-master-${width}.png`,fullPage:true});
  await page.evaluate(()=>{
   const priorFetch=window.fetch;window.__pur01Payloads=[];
   window.fetch=async(input,init)=>{
    if(String(input)==='/api/purchase-requests'&&init?.method==='POST'){
     window.__pur01Payloads.push(JSON.parse(init.body));return Response.json({error:'LOCAL_CAPTURE_ONLY'},{status:409});
    }
    return priorFetch(input,init);
   };
  });
  await name.evaluate(field=>{field.value='FORGED-NAME';});
  await unit.evaluate(field=>{field.options[0].value='FORGED-UNIT';field.value='FORGED-UNIT';});
  const form=quantity.locator('xpath=ancestor::form');
  await form.evaluate(element=>{
   for(const [key,value] of [['catalogItemId','MISSING'],['items',JSON.stringify([{catalogItemId:'MISSING',itemName:'FORGED',unit:'FORGED'}])]]){
    const field=document.createElement('input');field.type='hidden';field.name=key;field.value=value;element.appendChild(field);
   }
  });
  await page.getByRole('button',{name:'ارسال برای تأیید',exact:true}).click();await page.getByText('LOCAL_CAPTURE_ONLY',{exact:true}).waitFor();
  const captured=await page.evaluate(()=>window.__pur01Payloads);assert.equal(captured.length,1);assert.equal(captured[0].action,'create');
  assert.equal(captured[0].items.length,1);const [item]=captured[0].items;
  assert.equal(item.catalogItemId,'C');assert.equal(item.itemCode,'EC1');assert.equal(item.itemName,'قطعه آزمایشی');assert.equal(item.unit,'عدد');assert.equal(item.quantity,2);assert.equal(item.warehouseId,'W');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
  evidence.push({width,payload:captured[0],synthetic:true,productionWrites:0});await page.close();
 }
 await writeFile(directory+'/ui-identity-checks.json',JSON.stringify(evidence,null,2)+'\n');
});
test('actual PurchaseView catalog selection and immutable unit at 1440/390',{timeout:180000},async t=>{await mkdir('output/purchase-catalog-foundation',{recursive:true});const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:'output/purchase-catalog-foundation/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/purchase-catalog.html']},server:{host:'127.0.0.1',port:0,watch:null}});await vite.listen();t.after(()=>vite.close());const b=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>b.close());for(const width of[1440,390]){const p=await b.newPage({viewport:{width,height:1000}});await p.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/purchase-catalog.html');const name=p.locator('.purchase-item-name');assert.equal(await name.evaluate(el=>el.readOnly),false);await name.fill('کالای آزاد');await p.locator('.purchase-item-unit').fill('متر ویژه');await p.getByRole('textbox',{name:'مقدار قلم 1',exact:true}).fill('2');await p.getByRole('combobox',{name:'انبار مقصد قلم 1',exact:true}).selectOption('W');assert.equal(await p.getByRole('button',{name:'ارسال برای تأیید',exact:true}).isEnabled(),true);assert.ok(await p.getByText('پس از رسید انبار، خودکار در تعاریف پایه ثبت می‌شود.',{exact:false}).isVisible());const q=p.getByRole('combobox',{name:'نام کالا',exact:true});await q.fill('old');await p.waitForTimeout(300);await q.fill('EC');await p.getByRole('option',{name:'EC1 — قطعه آزمایشی — عدد'}).waitFor();await q.press('ArrowDown');await q.press('Enter');await p.waitForTimeout(1000);assert.equal(await p.getByRole('option',{name:/OLD/}).count(),0);assert.equal(await p.locator('.purchase-item-name').inputValue(),'قطعه آزمایشی');assert.equal(await p.locator('.purchase-item-name').evaluate(el=>el.readOnly),true);assert.equal(await p.locator('select[disabled]').count(),1);await p.getByRole('button',{name:'کالای تعریف‌نشده',exact:true}).click();assert.equal(await name.evaluate(el=>el.readOnly),false);assert.equal(await p.locator('.purchase-item-unit').count(),1);await q.fill('EC');await p.getByRole('option',{name:'EC1 — قطعه آزمایشی — عدد'}).click();assert.ok(await p.getByText('EC1 · قطعه آزمایشی · عدد',{exact:true}).isVisible());await p.screenshot({path:`output/purchase-catalog-foundation/selector-${width}.png`,fullPage:true});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await p.close();for(const mode of ['legacy','freeEdit']){const edit=await b.newPage({viewport:{width,height:1000}});await edit.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/purchase-catalog.html?'+mode+'=1');await edit.getByRole('button',{name:'جزئیات',exact:true}).click();await edit.getByRole('button',{name:'ویرایش',exact:true}).click();assert.equal(await edit.locator('.purchase-item-name').evaluate(el=>el.readOnly),mode==='legacy');assert.equal(await edit.locator('.purchase-item-unit').evaluate(el=>el.readOnly),mode==='legacy');if(mode==='legacy')assert.equal(await edit.getByText('پس از رسید انبار، خودکار در تعاریف پایه ثبت می‌شود.',{exact:false}).count(),0);await edit.close();}}});
