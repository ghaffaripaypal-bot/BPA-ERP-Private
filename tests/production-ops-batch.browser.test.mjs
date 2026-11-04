import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {moduleFixFixture,root,source} from './fixtures/operational-modules-api.mjs';

test('current production selectors, support details and ready daily statistics work at1440/390',{timeout:240000,skip:!existsSync(source)&&'Private restored source is local-only.'},async t=>{
 const f=await moduleFixFixture(),before=f.snapshot(),sourceHash=f.hash(),errors=[],evidence=[];
 const out=new URL('output/production-ops-20261103/',root);mkdirSync(out,{recursive:true});
 const context={currentUser:f.state.user,
  products:f.sql.prepare('SELECT id,code,name,family,variant,is_active AS isActive FROM products WHERE is_active=1').all(),
  revisions:f.sql.prepare('SELECT id,product_id AS productId,revision_no AS revisionNo,status FROM bom_revisions').all(),
  bomLines:f.sql.prepare('SELECT id,bom_revision_id AS bomRevisionId,section,item_name AS itemName,item_code AS itemCode,catalog_item_id AS catalogItemId,quantity,unit FROM bom_lines').all()};
 const personnel=f.sql.prepare('SELECT id,personnel_no AS personnelNo,full_name AS fullName,department,job_title AS jobTitle,is_active AS isActive FROM personnel WHERE is_active=1').all(),shifts=f.sql.prepare('SELECT id,code,name,start_time AS startTime,end_time AS endTime,is_active AS isActive FROM work_shifts WHERE is_active=1').all();
 let pw;try{pw=await import('playwright');}catch{pw=await import(pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);}
 const vite=await createServer({root:fileURLToPath(root),configFile:false,cacheDir:fileURLToPath(new URL('vite-cache/',out)),appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/production-ops-batch.html'],include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await vite.listen();
 const browser=await pw.chromium.launch({channel:'msedge',headless:true});
 t.after(async()=>{writeFileSync(new URL('browser-evidence.private.json',out),JSON.stringify({sourceHash,sourceAfter:f.hash(),protectedUnchanged:JSON.stringify(before)===JSON.stringify(f.snapshot()),evidence,errors},null,2));await browser.close();await vite.close();f.sql.close();});
 for(const width of [1440,390]){
  let inactivePrint=false;
  const page=await browser.newPage({viewport:{width,height:1050}});page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(c=>window.__productionOpsContext=c,context);
  await page.route('**/api/**',async route=>{const req=route.request(),url=new URL(req.url());try{
   if(['/api/module-records','/api/workflow-records'].includes(url.pathname)){const response=await f.dispatch(url.pathname+url.search,req.method(),req.method()==='POST'?req.postDataJSON():undefined,req.headers()['idempotency-key']||crypto.randomUUID());if(inactivePrint&&url.searchParams.has('optionsFor')){const data=await response.json();return route.fulfill({status:response.status,json:{...data,active:false,routes:[...data.routes,{label:'مسیر فیزیکی تأییدنشده',parts:[]}]}});}return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});}
   if(url.pathname==='/api/payroll')return route.fulfill({json:{personnel,shifts}});
   if(url.pathname==='/api/master-definitions')return route.fulfill({json:{definitions:[]}});
   return route.fulfill({json:{records:[],sources:[],orders:[],events:[]}});
  }catch(e){errors.push(e.message);return route.fulfill({status:500,json:{error:e.message}});}});
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/production-ops-batch.html',{waitUntil:'domcontentloaded',timeout:90000});
  const form=page.locator('.module-form');await form.locator('[data-personnel-picker="پرسنل"] button:not(:disabled)').waitFor();
  await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();await form.locator('[data-personnel-id]:not(:disabled)').first().click();
  const product=form.locator('select').filter({has:page.locator('option[value="تروکار 12 دوقلو"]')}),moduleSelect=form.locator('[name="moduleName"]');
  for(const size of [10,12])for(const label of ['پیش تولید ولو یک تکه','پیش تولید ولو 4 تکه']){
   await product.selectOption('تروکار '+size);await moduleSelect.locator('option[value="'+label+'"]').waitFor({state:'attached'});assert.equal(await moduleSelect.locator('option[value="'+label+'"]').count(),1);await moduleSelect.selectOption(label);
  }
  await product.selectOption('تروکار 5');await moduleSelect.locator('option[value="تست نشتی"]').waitFor({state:'attached'});assert.equal(await moduleSelect.locator('option').filter({hasText:/پیش.*تولید ولو|پرس ولو/}).count(),0);
  await product.selectOption('استپلر 60P');await moduleSelect.locator('option[value="بسته بندی"]').waitFor({state:'attached'});assert.equal(await moduleSelect.locator('option[value="بسته بندی 03001"]').count(),0);
  for(const name of ['ربات سوزن','رکورد سوزن','QC سوزن']){
   await moduleSelect.selectOption(name);await form.getByRole('button',{name:'افزودن ردیف ضایعات',exact:true}).click();const picker=form.getByLabel('قطعه ضایعات 1',{exact:true});
   for(const size of ['3','3.5','4']){await picker.selectOption('منگنه استپلر سایز '+size);assert.equal(await picker.inputValue(),'منگنه استپلر سایز '+size);}
   await form.getByRole('button',{name:'حذف ضایعات 1',exact:true}).click();
  }
  for(const [name,codes]of [['تروکار 10',['ET015','ET050','ET028','ET043','ET045']],['استپلر 60P',['ES017','ES024']]]){
   await product.selectOption(name);await moduleSelect.locator('option[value="چاپ قطعات"]').waitFor({state:'attached'});await moduleSelect.selectOption('چاپ قطعات');await form.getByRole('button',{name:'افزودن ردیف ضایعات',exact:true}).click();
   const expected=codes.map(code=>f.sql.prepare('SELECT name FROM inventory_catalog WHERE code=?').get(code).name).sort(),picker=form.getByLabel('قطعه ضایعات 1',{exact:true});
   await page.waitForFunction(({names})=>{const el=document.querySelector('select[aria-label="قطعه ضایعات 1"]');return el&&names.every(n=>[...el.options].some(o=>o.value===n));},{names:expected});
   assert.deepEqual((await picker.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(Boolean))).sort(),expected);await form.getByRole('button',{name:'حذف ضایعات 1',exact:true}).click();
  }
  // An inactive engine still supplies observation metadata. It cannot add a
  // physical route to either the create or historical edit selector.
  inactivePrint=true;await product.selectOption('تروکار 10');await moduleSelect.locator('option[value="چاپ قطعات"]').waitFor({state:'attached'});await moduleSelect.selectOption('چاپ قطعات');await form.getByRole('button',{name:'افزودن ردیف ضایعات',exact:true}).click();
  const names=['ET015','ET050','ET028','ET043','ET045'].map(code=>f.sql.prepare('SELECT name FROM inventory_catalog WHERE code=?').get(code).name).sort();
  await page.waitForFunction(({names})=>{const el=document.querySelector('select[aria-label="قطعه ضایعات 1"]');return el&&names.every(n=>[...el.options].some(o=>o.value===n));},{names});assert.equal(await moduleSelect.locator('option[value="مسیر فیزیکی تأییدنشده"]').count(),0);await form.getByRole('button',{name:'حذف ضایعات 1',exact:true}).click();await form.locator('#module-total-count').fill('1');await form.locator('#module-healthy-count').fill('1');await form.locator('#module-healthy-count').blur();
  await form.locator('[name="printedPartCode"]').selectOption('ET050');await form.locator('[name="workInstruction"]').fill('OPS-PRINT-'+width);let printResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/module-records');await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();const printSaved=await printResponse;assert.equal(printSaved.status(),201,await printSaved.text());await form.locator('.module-save-receipt').waitFor();
  const printRow=page.locator('tr').filter({hasText:'OPS-PRINT-'+width}).filter({has:page.getByRole('button',{name:'ویرایش',exact:true})});await printRow.getByRole('button',{name:'ویرایش',exact:true}).click();const printDialog=page.getByRole('dialog',{name:'ویرایش آمار ماژول',exact:true});await printDialog.getByRole('button',{name:'افزودن ردیف ضایعات',exact:true}).click();await printDialog.locator('[name="waste-0-part"] option[value="'+names[0]+'"]').waitFor({state:'attached'});assert.deepEqual((await printDialog.locator('[name="waste-0-part"] option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(Boolean))).sort(),names);assert.equal(await printDialog.locator('[name="moduleName"] option[value="مسیر فیزیکی تأییدنشده"]').count(),0);await printDialog.getByRole('button',{name:'انصراف',exact:true}).click();inactivePrint=false;
  await form.locator('[name="activityType"]').selectOption('support');
  const activity=form.locator('select').filter({has:page.locator('option[value="دمونتاژ فک فلزی"]')});
  for(const name of ['پلیسه‌گیری','اصلاح پک‌های مرجوعی','دمونتاژ فک فلزی','جا انداختن کارتریج فک دمونتاژی']){
   await activity.selectOption(name);for(const field of ['supportPartName','supportQuantity','supportSize'])assert.equal(await form.locator('[name="'+field+'"]').evaluate(el=>el.required),true);
  }
  await form.locator('[name="supportPartName"]').fill('فک فلزی');await form.locator('[name="supportQuantity"]').fill('3');await form.locator('[name="supportSize"]').fill('60P');await form.locator('[name="supportProductName"]').selectOption('استپلر 60P');
  let response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/module-records');await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();let r=await response;assert.equal(r.status(),201,await r.text());const saved=await r.json();assert.equal(saved.record.consumption.status,'not_required');await form.locator('.module-save-receipt').waitFor();
  const row=page.locator('tr').filter({hasText:'جا انداختن کارتریج فک دمونتاژی'}).filter({has:page.getByRole('button',{name:'ویرایش',exact:true})}).last();await row.getByRole('button',{name:'ویرایش',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'ویرایش آمار ماژول',exact:true});assert.equal(await dialog.locator('[name="supportPartName"]').evaluate(el=>el.required),true);await dialog.locator('[name="supportQuantity"]').fill('4');await dialog.locator('[name="reason"]').fill('اصلاح تعداد آزمون محلی');response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/module-records');await dialog.getByRole('button',{name:'ذخیره با تاریخچه',exact:true}).click();r=await response;assert.equal(r.status(),200,await r.text());await dialog.waitFor({state:'hidden'});
  await page.screenshot({path:fileURLToPath(new URL('module-'+width+'.png',out)),fullPage:true});
  await page.getByRole('button',{name:'روزانه آزمایش',exact:true}).click();const daily=page.locator('.independent-production-statistics'),handle=context.products.find(p=>p.code==='HPB-L');assert.ok(handle);await daily.locator('[name="productId"]').selectOption(handle.id);await daily.getByText(/این محصول آماده ماژول مونتاژ ندارد/).waitFor();assert.equal(await daily.locator('[name="actualConsumptionSource"]').count(),0);await daily.locator('[name="totalCount"]').fill('2');await daily.locator('[name="outputLotNumber"]').fill('LOCAL-READY-'+width);response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/workflow-records');await daily.getByRole('button',{name:'ثبت آمار',exact:true}).click();r=await response;assert.equal(r.status(),201,await r.text());const b=await r.json();assert.equal(b.record.consumption.status,'not_required');assert.deepEqual(b.record.consumption.allocations,[]);await daily.locator('.module-save-receipt').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.screenshot({path:fileURLToPath(new URL('ready-'+width+'.png',out)),fullPage:true});evidence.push({width,valves10and12:true,size5Excluded:true,alternate03001Excluded:true,needleSizes3:true,approvedPrintNames:true,supportCreate:201,supportEdit:200,handleDaily:201,physicalTablesUnchanged:JSON.stringify(before)===JSON.stringify(f.snapshot()),noOverflow:true});await page.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(f.snapshot(),before);assert.equal(f.hash(),sourceHash);
});
