import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
await import('../scripts/browser-test-runtime.mjs');
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE);
const definitions=['عدد','گرم','کیلوگرم','بسته'].map((name,i)=>({id:String(i),category:'unit',name,isActive:1,sortOrder:i}));
const data={currentUser:{id:'usr-milad-zamani',displayName:'مدیر آزمون',permissions:[{viewId:'bom',canView:1,canRecord:1,canEdit:1}]},products:[{id:'P',code:'STP-60P',name:'کارتریج استپلر 60P',isActive:1,canCreateRevision:true,requiresManagementChange:true}],revisions:[{id:'R',productId:'P',revisionNo:1,status:'active',canEdit:false,isUsed:true,bomName:'نسخه استفاده‌شده'}],lines:[{id:'L',bomRevisionId:'R',section:'مواد',itemName:'ماده آزمون',itemCode:'LOCAL-MASS',catalogItemId:'C',quantity:'2',unit:'کیلوگرم'}],catalogItems:[{id:'C',code:'LOCAL-MASS',name:'ماده آزمون',baseUnit:'کیلوگرم',isActive:1}]};
async function selectProduct(page){const node=page.locator('.bom-tree .tree-node').filter({hasText:'کارتریج استپلر 60P'});if(await node.isVisible())await node.click({force:true});else{await page.locator('.bom-product-picker-toggle').click();await page.getByRole('option').filter({hasText:'کارتریج استپلر 60P'}).click();}}
for(const width of [1440,390])test(`used 60P opens editable amendment and linked unit select at ${width}`,{timeout:180000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:1000}});await page.addInitScript(()=>{try{localStorage.clear();sessionStorage.clear();}catch{ /* Storage is unavailable before the local fixture opens. */ }});const writes=[],errors=[],fixture=structuredClone(data);page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(value=>window.__bomUnitData=value,fixture);await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions}}));
 await page.route('**/api/catalog',async r=>{if(r.request().method()==='POST'){const body=r.request().postDataJSON();writes.push(body);if(body.action==='create-revision'){fixture.revisions.push({...fixture.revisions[0],id:'R2',revisionNo:2,status:'draft',amendmentSourceId:'R',amendmentVersion:0,isUsed:false,canEdit:true,bomName:body.bomName});fixture.lines.push({...fixture.lines[0],id:'L2',bomRevisionId:'R2'});}else if(body.action==='update-line'){
     Object.assign(fixture.lines.find(l=>l.id===body.lineId),body);
     fixture.revisions[1].amendmentVersion++;
   }else if(body.action==='publish-planned-bom-edit'){
     fixture.revisions[0].status='archived';
     Object.assign(fixture.revisions[1],{status:'active',isUsed:true,canEdit:false,amendmentSourceId:null});
   }}await r.fulfill({json:fixture});});
 await page.goto(server.url+'/tests/fixtures/bom-unit-editor.html',{waitUntil:'networkidle'});await selectProduct(page);assert.equal(await page.getByRole('button',{name:'ویرایش LOCAL-MASS — ماده آزمون — مواد',exact:true}).count(),0);
 await page.getByRole('button',{name:'ویرایش BOM برنامه',exact:true}).click();let dialog=page.getByRole('dialog');await dialog.getByLabel('علت استثنای تغییر BOM با تأیید مدیر',{exact:true}).fill('اصلاح واحد از مرجع');await dialog.getByLabel('نام BOM',{exact:true}).fill('اصلاح 60P');await dialog.getByRole('button',{name:'باز کردن پیش‌نویس',exact:true}).click();
 await page.getByRole('button',{name:'ویرایش LOCAL-MASS — ماده آزمون — مواد',exact:true}).click();dialog=page.getByRole('dialog');const unit=dialog.locator('select[name=unit]');await unit.waitFor({timeout:5000});assert.equal(await unit.inputValue(),'کیلوگرم');await unit.selectOption('گرم');await dialog.locator('[name=quantity]').fill('2 گرم');assert.equal(await dialog.getByRole('button',{name:'ذخیره ردیف',exact:true}).isEnabled(),true);
 await unit.selectOption('بسته');assert.equal(await dialog.getByRole('button',{name:'ذخیره ردیف',exact:true}).isDisabled(),true);await unit.selectOption('گرم');await mkdir('output/bom-unit-editor',{recursive:true});await page.screenshot({path:`output/bom-unit-editor/edit-${width}.png`,fullPage:true});await dialog.getByRole('button',{name:'ذخیره ردیف',exact:true}).click();await page.getByText('ردیف BOM ویرایش شد.',{exact:true}).waitFor();
 assert.equal(writes.length,2);assert.equal(writes[0].asAlternative,true);assert.equal(writes[0].changeReason,'اصلاح واحد از مرجع');assert.equal(writes[1].unit,'گرم');assert.equal(writes[1].lineId,'L2');assert.equal(fixture.lines[0].unit,'کیلوگرم');assert.equal(fixture.revisions[0].status,'active');assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.match(await page.locator('body').evaluate(e=>getComputedStyle(e).fontFamily),/Vazir/i);assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
 assert.equal(writes[0].plannedAmendment,true);
 await page.getByRole('button',{name:'اعمال اصلاح بر باقیماندهٔ برنامه'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'ثبت نهایی اصلاح BOM'}).click();
 await page.getByText('اصلاح BOM ثبت شد و برای باقیماندهٔ برنامه‌های مرتبط اعمال شد.').waitFor();
 assert.deepEqual(writes[2],{action:'publish-planned-bom-edit',revisionId:'R2',expectedVersion:1});
});
for(const width of [1440,390])test(`manual BOM unit choices use definitions and retain the current legacy value at ${width}`,{timeout:90000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:1000}}),fixture=structuredClone(data),writes=[];
 Object.assign(fixture.products[0],{code:'LOCAL-OTHER',name:'محصول دیگر',requiresManagementChange:false});Object.assign(fixture.revisions[0],{canEdit:true,isUsed:false});Object.assign(fixture.lines[0],{catalogItemId:'',unit:'واحد قدیمی'});
 await page.addInitScript(value=>window.__bomUnitData=value,fixture);await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions:[...definitions,{id:'OLD',category:'unit',name:'واحد غیرفعال دیگر',isActive:0}]}}));await page.route('**/api/catalog',async r=>{if(r.request().method()==='POST'){const body=r.request().postDataJSON();writes.push(body);Object.assign(fixture.lines[0],body);}await r.fulfill({json:fixture});});
 await page.goto(server.url+'/tests/fixtures/bom-unit-editor.html',{waitUntil:'networkidle'});const node=page.locator('.bom-tree .tree-node').filter({hasText:'محصول دیگر'});if(await node.isVisible())await node.click({force:true});else{await page.locator('.bom-product-picker-toggle').click();await page.getByRole('option').filter({hasText:'محصول دیگر'}).click();}
 await page.getByRole('button',{name:'ویرایش LOCAL-MASS — ماده آزمون — مواد',exact:true}).click();const dialog=page.getByRole('dialog'),unit=dialog.locator('select[name=unit]');assert.equal(await unit.inputValue(),'واحد قدیمی');assert.deepEqual(await unit.locator('option').allTextContents(),['انتخاب کنید',...definitions.map(d=>d.name),'واحد قدیمی']);await unit.selectOption('گرم');await dialog.getByRole('button',{name:'ذخیره ردیف',exact:true}).click();await page.getByText('ردیف BOM ویرایش شد.',{exact:true}).waitFor();assert.equal(writes[0].unit,'گرم');
});
for(const width of [1440,390])test(`existing 60P draft stays editable when a new revision is not permitted at ${width}`,{timeout:90000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:1000}}),fixture=structuredClone(data),writes=[];
 fixture.currentUser.id='local-editor';fixture.products[0].canCreateRevision=false;fixture.revisions.push({...fixture.revisions[0],id:'DRAFT',revisionNo:2,status:'draft',canEdit:true,isUsed:false,bomName:'پیش‌نویس موجود'});fixture.lines.push({...fixture.lines[0],id:'LD',bomRevisionId:'DRAFT'});
 await page.addInitScript(value=>window.__bomUnitData=value,fixture);await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions}}));await page.route('**/api/catalog',async r=>{if(r.request().method()==='POST'){const body=r.request().postDataJSON();writes.push(body);Object.assign(fixture.lines[1],body);}await r.fulfill({json:fixture});});
 await page.goto(server.url+'/tests/fixtures/bom-unit-editor.html',{waitUntil:'networkidle'});await selectProduct(page);assert.equal(await page.getByRole('button',{name:'＋ BOM جدید',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'ویرایش BOM برنامه',exact:true}).count(),0);await page.getByRole('combobox',{name:'انتخاب BOM',exact:true}).selectOption('DRAFT');await page.getByText('این BOM پیش‌نویسِ نیازمند تکمیل است؛ فعلاً در دستور تولید قابل انتخاب نیست.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'ویرایش LOCAL-MASS — ماده آزمون — مواد',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.locator('select[name=unit]').selectOption('گرم');await dialog.getByRole('button',{name:'ذخیره ردیف',exact:true}).click();await page.getByText('ردیف BOM ویرایش شد.',{exact:true}).waitFor();assert.equal(writes.length,1);assert.equal(writes[0].action,'update-line');assert.equal(writes[0].lineId,'LD');assert.equal(fixture.revisions[1].status,'draft');assert.equal(fixture.lines[0].unit,'کیلوگرم');
});

test('archived-only product lets owner create and explicitly publish a reviewed copy',{timeout:180000},async t=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
 t.after(()=>server.close());
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:850}});
 const fixture=structuredClone(data),writes=[];
 fixture.revisions[0].status='archived';fixture.revisions[0].isUsed=false;
 await page.addInitScript(value=>window.__bomUnitData=value,fixture);
 await page.route('**/api/master-definitions**',r=>r.fulfill({json:{definitions}}));
 await page.route('**/api/catalog',async r=>{
  if(r.request().method()==='POST'){
   const body=r.request().postDataJSON();writes.push(body);
   if(body.action==='create-revision'){
    fixture.revisions.push({...fixture.revisions[0],id:'D',revisionNo:2,status:'draft',amendmentSourceId:'R',amendmentVersion:0,canEdit:true,bomName:body.bomName});
    fixture.lines.push({...fixture.lines[0],id:'DL',bomRevisionId:'D'});
   }
  }
  await r.fulfill({json:{...fixture,createdRevisionId:'D'}});
 });
 await page.goto(server.url+'/tests/fixtures/bom-unit-editor.html',{waitUntil:'networkidle'});await selectProduct(page);
 assert.equal(await page.getByRole('button',{name:'ساخت نسخهٔ قابل ویرایش از بایگانی'}).count(),1);
 await page.locator('.bom-lines-table').getByRole('button',{name:'باز کردن پیش‌نویس برای ویرایش',exact:true}).first().click();
 const dialog=page.getByRole('dialog');await dialog.getByLabel('علت ساخت نسخه از بایگانی').fill('بازبینی مرجع');
 await dialog.getByRole('button',{name:'باز کردن پیش‌نویس'}).click();
 await page.getByRole('button',{name:'انتشار نسخهٔ بازبینی‌شده'}).click();
 await dialog.getByText(/اولین BOM فعال/).waitFor();
 assert.equal(writes.length,1);assert.equal(writes[0].sourceRevisionId,'R');assert.equal(writes[0].plannedAmendment,true);
 await dialog.getByRole('button',{name:'انتشار نسخهٔ بازبینی‌شده'}).click();
 await page.getByText('اصلاح BOM ثبت شد و برای باقیماندهٔ برنامه‌های مرتبط اعمال شد.').waitFor();
 assert.equal(writes[1].archiveStatus,'active');assert.equal(writes[1].revisionId,'D');
});
