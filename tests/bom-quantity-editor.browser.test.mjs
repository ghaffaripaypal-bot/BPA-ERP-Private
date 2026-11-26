import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const data={currentUser:{id:'local-manager',displayName:'مدیر آزمون',permissions:[{viewId:'bom',canView:1,canRecord:1,canEdit:1}]},products:[{id:'P',code:'LOCAL',name:'محصول آزمون',isActive:1}],revisions:[{id:'R',productId:'P',revisionNo:1,status:'active',canEdit:true,bomName:'نسخه آزمون'}],lines:[{id:'L',bomRevisionId:'R',section:'گروه آزمون',itemName:'قلم آزمون',itemCode:'LOCAL-L',catalogItemId:'',quantity:'1/6',unit:'عدد'}],catalogItems:[{id:'C',code:'LOCAL-C',name:'رول آزمون',baseUnit:'رول',isActive:1}]};
async function selectFixtureProduct(page){
 const desktop=page.locator('.bom-tree .tree-node').filter({hasText:'محصول آزمون'});
 if(await desktop.isVisible())await desktop.click({force:true});
 else{await page.locator('.bom-product-picker-toggle').click();await page.getByRole('option').filter({hasText:'محصول آزمون'}).click();}
}

const invalidQuantities=['','  ','متن','12abc','1 عدد اضافی','0','۰','٠','۰٫۰۰','٠/٢','-1','-١','−۱','1/-2','-1/-2','1/','1/0','Infinity','9'.repeat(400),'0.'+'0'.repeat(400)+'1'];
const validQuantities=['۱٫۵','١٫٥','1.12345','1/6','1/72','1/5000','1/10000'];

// Keep the controlled-field events and assertions inside the fixture browser so
// host/CDP latency does not multiply across every invalid value and assertion.
async function probeQuantities(form, values, forceSubmit) {
 const results=await form.evaluate(async (element,{values,forceSubmit})=>{
  const quantity=element.querySelector('input[name="quantity"]');
  const submit=element.querySelector('button[type="submit"]');
  const setNativeValue=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  const results=[];
  for(const value of values){
   setNativeValue.call(quantity,value);
   quantity.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));
   await new Promise(resolve=>requestAnimationFrame(resolve));
   const errorId=quantity.getAttribute('aria-describedby');
   const alert=errorId?document.getElementById(errorId):null;
   const visibleError=Boolean(alert?.matches('[role="alert"]')&&alert.textContent.includes('مقدار')&&
     alert.getClientRects().length&&getComputedStyle(alert).visibility==='visible');
   results.push({value:quantity.value,disabled:submit.disabled,ariaInvalid:quantity.getAttribute('aria-invalid'),visibleError});
   if(forceSubmit)element.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  }
  return results;
 },{values,forceSubmit});
 assert.deepEqual(results.map(row=>row.value),values);
 for(const {value,disabled,ariaInvalid,visibleError} of results){
  assert.equal(disabled,forceSubmit,`unexpected submit state for ${value.slice(0,20)}`);
  if(forceSubmit){assert.equal(ariaInvalid,'true');assert.equal(visibleError,true);}
 }
}

for(const width of [1440,390])for(const linked of [false,true])test(`BOM add/edit reject invalid quantity inline and retain approved fractions at ${width} ${linked?'catalog':'manual'}`,{timeout:180000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width,height:1000}}),writes=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 const fixture=structuredClone(data);if(linked)Object.assign(fixture.lines[0],{catalogItemId:'C',unit:'رول'});
 await page.addInitScript(()=>{try{localStorage.clear();sessionStorage.clear();}catch{/* storage may be blocked */}});await page.addInitScript(data=>window.__bomQuantityData=data,fixture);
 await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions:[]}}));
 await page.route('**/api/catalog',async r=>{if(r.request().method()==='POST')writes.push(r.request().postDataJSON());await r.fulfill({json:{...data}})});
 await page.goto(server.url+'/tests/fixtures/bom-quantity-editor.html',{waitUntil:'networkidle'});await selectFixtureProduct(page);
 const add=page.locator('#bom-add-line'),quantity=add.locator('[name=quantity]'),save=add.getByRole('button',{name:/افزودن ردیف/});
 await add.locator('[name=itemName]').fill('قلم جدید آزمون');await add.locator('[name=unit]').selectOption('عدد');
 if(linked){await add.getByRole('button',{name:'انتخاب کالای مرکزی یا ثبت قلم دستی',exact:true}).click();await add.getByRole('option').filter({hasText:'LOCAL-C'}).click();}
 async function rejected(form,input){const before=writes.length;await input.fill('متن');await probeQuantities(form,invalidQuantities,true);assert.equal(writes.length,before);}
 await rejected(add,quantity);
 await probeQuantities(add,[...validQuantities,'1000001'],false);
 if(!linked){await add.getByRole('button',{name:'انتخاب کالای مرکزی یا ثبت قلم دستی',exact:true}).click();await add.getByRole('option').filter({hasText:'LOCAL-C'}).click();}await quantity.fill('۱/۵۰۰۰');await save.click();await page.getByText('قلم به BOM فعال اضافه شد.',{exact:true}).waitFor();assert.equal(writes.at(-1).quantity,'۱/۵۰۰۰');assert.equal(writes.at(-1).catalogItemId,'C');
 await page.getByRole('button',{name:'ویرایش LOCAL-L — قلم آزمون — گروه آزمون',exact:true}).click();const dialog=page.getByRole('dialog'),editQty=dialog.locator('[name=quantity]'),editSave=dialog.getByRole('button',{name:'ذخیره ردیف',exact:true});
 await rejected(dialog,editQty);await probeQuantities(dialog,validQuantities,false);
 await mkdir('output/base-bom-qty',{recursive:true});await editQty.fill('صفر');await page.screenshot({path:`output/base-bom-qty/edit-error-${width}-${linked?'catalog':'manual'}.png`,fullPage:true});await editQty.fill('٠٫٣٠/٢٠٠');await editSave.click();await page.getByText('ردیف BOM ویرایش شد.',{exact:true}).waitFor();assert.equal(writes.at(-1).action,'update-line');assert.equal(writes.at(-1).quantity,'٠٫٣٠/٢٠٠');assert.deepEqual(errors,[]);
 assert.equal(writes.length,2,'Only the two valid submissions reach the API');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
});

test('BOM shows exact workbook detail only on demand and keeps quantity and revisions unchanged',{timeout:90000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),reads=[],writes=[];
 const fixture=structuredClone(data);
 fixture.catalogItems=[{id:'C',code:'ET014',name:'قطعه مرجع آزمون',baseUnit:'عدد',isActive:1},{id:'D',code:'ET050',name:'قطعه دوم آزمون',baseUnit:'عدد',isActive:1}];
 Object.assign(fixture.lines[0],{catalogItemId:'C',itemName:fixture.catalogItems[0].name,itemCode:'ET014'});
 await page.addInitScript(()=>{try{localStorage.clear();sessionStorage.clear();}catch{/* storage may be blocked */}});await page.addInitScript(value=>window.__bomQuantityData=value,fixture);
 await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions:[]}}));
 await page.route('**/api/catalog**',route=>{
  if(route.request().method()!=='GET'){writes.push(route.request().postDataJSON());return route.fulfill({status:500,json:{error:'Unexpected write'}});}
  const id=new URL(route.request().url()).searchParams.get('injectionReferenceCatalogId');
  if(id===null)return route.fulfill({json:fixture});
  reads.push(id);
  return route.fulfill({json:{references:[{partCode:id==='C'?'ET014':'ET050',moldCode:'TM01',sourceRow:id==='C'?4:3,gramsPerPiece:id==='C'?5.19:5.35,runnerPerCavityGrams:null,cavities:null,runnerGramsPerShot:null,gramsPerShot:null}]}});
 });
 await page.goto(server.url+'/tests/fixtures/bom-quantity-editor.html',{waitUntil:'networkidle'});
 await selectFixtureProduct(page);
 const linked=page.getByRole('row').filter({hasText:'قطعه مرجع آزمون'});
 const quantityBefore=await linked.locator('[data-label="مقدار مصرف"]').innerText();
 const display=linked.getByText('مرجع وزن تزریق',{exact:true});
 await display.waitFor();assert.deepEqual(reads,[]);
 await display.click();await linked.getByText(/هر قطعه ۵٫۱۹ گرم/).waitFor();
 assert.deepEqual(reads,['C']);
 assert.equal(await linked.locator('[data-label="مقدار مصرف"]').innerText(),quantityBefore);
 const add=page.locator('#bom-add-line');
 await add.getByRole('button',{name:'انتخاب کالای مرکزی یا ثبت قلم دستی',exact:true}).click();
 await add.getByRole('option').filter({hasText:'ET050'}).click();
 const formQty=add.locator('[name=quantity]');
 await formQty.fill('7');
 assert.deepEqual(reads,['C']);
 await add.getByText('مرجع وزن تزریق',{exact:true}).click();
 await add.getByText(/هر قطعه ۵٫۳۵ گرم/).waitFor();
 assert.deepEqual(reads,['C','D']);
 assert.equal(await formQty.inputValue(),'7');
 assert.deepEqual(writes,[]);
});

test('shared action dialog without a validator keeps its existing submission behavior',{timeout:90000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());const page=await browser.newPage();
 await page.goto(server.url+'/tests/fixtures/bom-quantity-editor.html?legacy-dialog',{waitUntil:'networkidle'});const dialog=page.getByRole('dialog');
 await dialog.getByLabel('یادداشت',{exact:true}).fill('ویرایش آزمون');const save=dialog.getByRole('button',{name:'تأیید و ادامه',exact:true});assert.equal(await save.isEnabled(),true);await save.click();assert.deepEqual(await page.evaluate(()=>window.__dialogResult),{note:'ویرایش آزمون'});
});

test('BOM quantity draft clears when changing the selected revision',{timeout:90000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage(),fixture=structuredClone(data);fixture.revisions.push({...fixture.revisions[0],id:'R2',revisionNo:2,status:'available'});
 await page.addInitScript(()=>{try{localStorage.clear();sessionStorage.clear();}catch{/* storage may be blocked */}});await page.addInitScript(value=>window.__bomQuantityData=value,fixture);await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions:[]}}));
 await page.goto(server.url+'/tests/fixtures/bom-quantity-editor.html',{waitUntil:'networkidle'});await selectFixtureProduct(page);
 await page.locator('#bom-add-line [name=quantity]').fill('9');const revision=page.getByRole('combobox',{name:'انتخاب BOM',exact:true});await revision.selectOption('R2');await page.waitForFunction(sel=>document.querySelector(sel)?.value==='R2','[aria-label="انتخاب BOM"]');
 assert.equal(await page.locator('#bom-add-line [name=quantity]').inputValue(),'');assert.equal(await page.locator('#bom-add-line button[type=submit]').isDisabled(),true);
});
