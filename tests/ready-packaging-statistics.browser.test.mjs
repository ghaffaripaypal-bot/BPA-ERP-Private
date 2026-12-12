import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createServer} from 'vite';
import {execFileSync} from 'node:child_process';
import {readyStatisticsFixture} from './fixtures/ready-packaging-statistics-api.mjs';

const handleSteps=['بسته‌بندی','کنترل کیفیت بسته‌بندی','چک محصول','چسباندن لیبل'];

test('actual module statistics selects and saves separate Handle and Forceps forms for both supervisors at1440/390',{timeout:300000},async t=>{
 const f=await readyStatisticsFixture(),before=f.snapshot(),root=new URL('../',import.meta.url),out=new URL(process.env.BPA_HANDLE_STATS_OUTPUT||'output/handle-packaging-stats-cba/browser/',root),evidence=[],errors=[];mkdirSync(out,{recursive:true});
 const pw=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
 const baseline=process.env.BPA_READY_STATS_BASELINE==='1'?execFileSync('git',['show','c9af10ca:app/components/workspaces/ModuleForm.tsx'],{cwd:fileURLToPath(root),encoding:'utf8'}):null;
 const vite=await createServer({root:fileURLToPath(root),configFile:false,plugins:baseline?[{name:'cba-immutable-baseline',enforce:'pre',transform(code,id){if(id.replaceAll('\\','/').endsWith('/app/components/workspaces/ModuleForm.tsx'))return {code:baseline,map:null};}}]:[],cacheDir:fileURLToPath(new URL('vite-cache/',out)),appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/production-ops-batch.html'],include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await vite.listen();
 const browser=await pw.chromium.launch({channel:'msedge',headless:true});
 t.after(async()=>{writeFileSync(new URL('evidence.json',out),JSON.stringify({sourceSha256:f.sourceSha256,originalUnchanged:f.sourceHash()===f.sourceSha256,protectedUnchanged:JSON.stringify(f.snapshot())===JSON.stringify(before),actor:f.state.user.id,role:f.state.user.roleTitle,products:f.readyProducts,evidence,errors},null,2));await browser.close();await vite.close();f.sql.close();});
 for(const actor of process.env.BPA_READY_STATS_ACTOR?[process.env.BPA_READY_STATS_ACTOR]:['usr-azizi','usr-yazdan']){await f.useActor(actor);for(const width of [1440,390]){
  let optionsMode='',releaseOptions,optionsGate;
  const page=await browser.newPage({viewport:{width,height:1050}});page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(c=>window.__productionOpsContext=c,f.context);
  await page.route('**/api/**',async route=>{const req=route.request(),url=new URL(req.url());try{
   if(url.pathname==='/api/module-records'){
    if(url.searchParams.has('optionsFor')){if(optionsMode==='delayed')await optionsGate;if(optionsMode==='inactive')return route.fulfill({json:{active:false,routes:[]}});if(optionsMode==='error')return route.fulfill({status:503,json:{error:'دریافت مسیر در آزمون متوقف شد'}});}
    const r=await f.dispatch(url.pathname+url.search,req.method(),req.method()==='POST'?req.postDataJSON():undefined,req.headers());return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});}
   if(url.pathname==='/api/payroll')return route.fulfill({json:{personnel:f.personnel,shifts:f.shifts}});if(url.pathname==='/api/master-definitions')return route.fulfill({json:{definitions:[]}});return route.fulfill({json:{records:[],sources:[],orders:[],events:[]}});
  }catch(e){errors.push(e.message);return route.fulfill({status:500,json:{error:e.message}});}});
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/production-ops-batch.html',{waitUntil:'domcontentloaded',timeout:90000});
  const form=page.locator('.module-form');
  await form.locator('[data-personnel-picker="پرسنل"] button:not(:disabled)').waitFor();
  const product=form.locator('select[data-form-context="true"]:not([name])');
  const stats=page.getByRole('group',{name:'نوع ثبت جدید'}).getByRole('button',{name:'ثبت آمار',exact:true});
  if(actor==='usr-azizi'){
   await product.selectOption(f.handle.name);
   const steps=form.locator('[name="moduleName"]');
   await steps.locator('option[value="کنترل کیفیت بسته‌بندی"]').waitFor({state:'attached'});
   assert.deepEqual(await steps.locator('option').evaluateAll(os=>os.map(o=>o.value).filter(Boolean)),handleSteps);
   await steps.selectOption('کنترل کیفیت بسته‌بندی');
   await form.locator('[data-personnel-picker="نفر کنترل کیفیت"]').waitFor();
   await steps.selectOption('چک محصول');
   await form.locator('[data-personnel-picker="نفر کنترل کیفیت"]').waitFor();
   evidence.push({actor,width,product:f.handle.code,operationalObservationAvailable:true,separateProductCheck:true});
   await page.close();
   continue;
  }
  await stats.click();
  await stats.waitFor();
  await product.locator('option').filter({hasText:f.handle.name}).waitFor({state:'attached'});
  const offered=await product.locator('option').evaluateAll(os=>os.map(o=>o.value));await page.screenshot({path:fileURLToPath(new URL(actor+'-'+width+'.png',out)),fullPage:true});evidence.push({actor,width,screen:'view=module',control:'محصول',offered});
  if(process.env.BPA_HANDLE_STATS_RECON==='1'){for(const p of f.readyProducts)assert.equal(offered.includes(p.name),false);await page.close();continue;}
  for(const readyProduct of f.readyProducts)assert.ok(offered.includes(readyProduct.name),readyProduct.code+' absent from module statistics product selector');
  const moduleSelect=form.locator('[name="moduleName"]'),moduleValues=()=>moduleSelect.locator('option').evaluateAll(os=>os.map(o=>o.value).filter(Boolean));
  await product.selectOption(f.handle.name);await moduleSelect.locator('option[value="بسته‌بندی"]').waitFor({state:'attached'});assert.deepEqual(await moduleValues(),handleSteps);
  assert.ok((await form.innerText()).includes('این ثبت فقط آمار بسته‌بندی است'));
  for(const mode of ['inactive','error']){optionsMode=mode;await product.selectOption('تروکار 10');const received=page.waitForResponse(r=>r.url().includes('optionsFor=')&&decodeURIComponent(r.url()).includes(f.handle.name));await product.selectOption(f.handle.name);await received;assert.deepEqual(await moduleValues(),handleSteps);}
  optionsMode='';await product.selectOption('تروکار 10');await product.selectOption(f.handle.name);await moduleSelect.selectOption('بسته‌بندی');
  await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();await form.locator('[data-personnel-id]:not(:disabled)').first().click();
  const marker='READY-STATS-CBA-'+actor+'-'+width+'-'+f.handle.code;await form.locator('#module-total-count').fill('3');await form.locator('#module-healthy-count').fill('3');await form.locator('#module-healthy-count').blur();await form.locator('[name="workInstruction"]').fill(marker);
  await form.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();
  optionsMode='delayed';optionsGate=new Promise(resolve=>releaseOptions=resolve);await page.reload({waitUntil:'domcontentloaded'});await form.getByRole('button',{name:'بازیابی پیش‌نویس',exact:true}).click();
  await page.waitForFunction(name=>[...document.querySelectorAll('.module-form select')].some(s=>s.value===name),f.handle.name,{timeout:7000});assert.deepEqual(await moduleValues(),handleSteps);assert.equal(await moduleSelect.inputValue(),'بسته‌بندی');assert.equal(String(await form.locator('#module-total-count').inputValue()).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٬،,]/g,''),'3');const submitStats=form.getByRole('button',{name:'ثبت آمار',exact:true});
  assert.ok(await submitStats.isDisabled());
  const failedMetadata=page.waitForResponse(r=>r.url().includes('optionsFor=')&&r.status()===503);optionsMode='error';releaseOptions();await failedMetadata;
  const retry=form.getByRole('button',{name:'تلاش دوباره',exact:true});
  await retry.waitFor();assert.ok(await submitStats.isDisabled());
  optionsMode='';const fresh=page.waitForResponse(r=>r.url().includes('optionsFor=')&&r.status()===200);
  await retry.click();const identity=(await (await fresh).json()).routes.find(row=>row.label==='بسته‌بندی').rateIdentity;
  assert.ok(identity);
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/module-records');await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();const saved=await response;assert.equal(saved.request().postDataJSON().expectedRateIdentity,identity);assert.equal(saved.status(),201,await saved.text());const id=(await saved.json()).record.id;await form.locator('.module-save-receipt').waitFor();
  assert.equal(f.sql.prepare('SELECT status FROM production_consumption_receipts WHERE record_id=? ORDER BY revision DESC LIMIT 1').get(id).status,'not_required');
  const row=page.locator('tr').filter({hasText:marker}).filter({has:page.getByRole('button',{name:'ویرایش',exact:true})});await row.waitFor();
  optionsMode='delayed';optionsGate=new Promise(resolve=>releaseOptions=resolve);await row.getByRole('button',{name:'ویرایش',exact:true}).click();const dialog=page.getByRole('dialog',{name:'ویرایش آمار ماژول',exact:true}),editModule=dialog.locator('[name="moduleName"]');assert.deepEqual(await editModule.locator('option').evaluateAll(os=>os.map(o=>o.value).filter(Boolean)),handleSteps);optionsMode='';releaseOptions();
  await dialog.locator('[name="totalCount"]').fill('4');await dialog.locator('[name="healthyCount"]').fill('4');await dialog.locator('[name="reason"]').fill('اصلاح آمار بسته‌بندی هندل روی کپی');const revised=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/module-records');await dialog.getByRole('button',{name:'ذخیره با تاریخچه',exact:true}).click();assert.equal((await revised).status(),200);await dialog.waitFor({state:'hidden'});
  assert.equal(f.sql.prepare('SELECT total_count FROM module_records WHERE id=?').get(id).total_count,4);
  await page.getByRole('button',{name:'ثبت با گردش انبار',exact:true}).click();
  await product.locator('option').filter({hasText:f.handle.name}).waitFor({state:'attached',timeout:8000});
  const physicalChoices=await product.locator('option').evaluateAll(options=>options.map(option=>option.value));
  for(const readyProduct of f.readyProducts){
   assert.equal(physicalChoices.includes(readyProduct.name),true,readyProduct.code);
  }
  assert.equal(await product.inputValue(),f.handle.name);
  await page.getByRole('button',{name:'ثبت آمار',exact:true}).first().click();await product.locator('option[value="'+f.handle.name+'"]').waitFor({state:'attached'});await product.selectOption(f.handle.name);await moduleSelect.locator('option[value="بسته‌بندی"]').waitFor({state:'attached'});assert.deepEqual(await moduleValues(),handleSteps);
  evidence.push({actor,width,product:f.handle.code,id,create:201,revision:200,canonicalOnlyWhileDelayed:true,inactiveFallbackSafe:true,errorFallbackSafe:true,draftRetained:true,operationalObservationAvailable:true});
  for(const readyProduct of f.readyProducts.filter(p=>p.code!=='HPB-L')){
   await product.selectOption(readyProduct.name);await moduleSelect.locator('option[value="بسته‌بندی"]').waitFor({state:'attached'});assert.deepEqual(await moduleValues(),['بسته‌بندی','چسباندن لیبل','کنترل کیفیت']);await moduleSelect.selectOption('بسته‌بندی');
   await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();await form.locator('[data-personnel-id]:not(:disabled)').first().click();await form.locator('#module-total-count').fill('3');await form.locator('#module-healthy-count').fill('3');await form.locator('#module-healthy-count').blur();const forcepsMarker='READY-STATS-CBA-'+actor+'-'+width+'-'+readyProduct.code;await form.locator('[name="workInstruction"]').fill(forcepsMarker);
   const posted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/module-records');await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();const created=await posted;assert.equal(created.status(),201,await created.text());const readyId=(await created.json()).record.id;
   const readyRow=page.locator('tr').filter({hasText:forcepsMarker}).filter({has:page.getByRole('button',{name:'ویرایش',exact:true})});await readyRow.waitFor();await readyRow.getByRole('button',{name:'ویرایش',exact:true}).click();const editDialog=page.getByRole('dialog',{name:'ویرایش آمار ماژول',exact:true});assert.deepEqual(await editDialog.locator('[name="moduleName"] option').evaluateAll(os=>os.map(o=>o.value).filter(Boolean)),['بسته‌بندی','چسباندن لیبل','کنترل کیفیت']);await editDialog.locator('[name="totalCount"]').fill('4');await editDialog.locator('[name="healthyCount"]').fill('4');await editDialog.locator('[name="reason"]').fill('اصلاح آمار مستقل فورسپس در کپی');const updated=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/module-records');await editDialog.getByRole('button',{name:'ذخیره با تاریخچه',exact:true}).click();assert.equal((await updated).status(),200);await editDialog.waitFor({state:'hidden'});
   assert.equal(f.sql.prepare('SELECT product_name FROM module_records WHERE id=?').get(readyId).product_name,readyProduct.name);evidence.push({actor,width,product:readyProduct.code,id:readyId,create:201,revision:200,separateExistingIdentity:true});
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:fileURLToPath(new URL('ready-products-'+actor+'-'+width+'.png',out)),fullPage:true});
  await page.close();
 }}
 assert.equal(errors.length,0,JSON.stringify(errors));assert.deepEqual(f.snapshot(),before);assert.equal(f.sourceHash(),f.sourceSha256);
});
