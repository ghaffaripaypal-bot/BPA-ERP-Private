import test from'node:test';import assert from'node:assert/strict';import{createServer}from'vite';import{readFileSync}from'node:fs';import ts from'typescript';import{fileURLToPath}from'node:url';
function fulfillInventoryPreview(route) {
 const request = route.request();
 if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/api/module-records' || request.postDataJSON()?.action !== 'preview-inventory') return null;
 return route.fulfill({json:{preview:{inputs:[],issues:[],output:'',outputQty:0,destination:''},ready:true}});
}
const root=new URL('../',import.meta.url);const pageText=readFileSync(new URL('app/page.tsx',root),'utf8'),pageSource=ts.createSourceFile('page.tsx',pageText,ts.ScriptTarget.ESNext,true,ts.ScriptKind.TSX),hook=pageSource.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='useUnsavedFormChanges');assert.ok(hook);const hookCode=ts.transpileModule(`import{useState,useEffect,useRef,useCallback}from'react';import{formFingerprint}from'/app/lib/form-context.mjs';${hook.getText(pageSource)}`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;test('actual ModuleForm and useDraftState retain React equality semantics with the real provider',{timeout:120000},async t=>{const server=await createServer({root:fileURLToPath(root),configFile:false,plugins:[{name:'actual-unsaved-hook',resolveId(id){if(id==='virtual:module-unsaved')return'\0module-unsaved';},load(id){if(id==='\0module-unsaved')return hookCode;}}],logLevel:'error',cacheDir:fileURLToPath(new URL('output/module-real-draft-provider-cache/',root)),optimizeDeps:{entries:['tests/fixtures/module-real-draft-provider.html'],include:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});let browser;t.after(async()=>{try{await browser?.close()}finally{await server.close()}});await server.listen();const{chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');browser=await chromium.launch({headless:true});const url='http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/module-real-draft-provider.html';
await t.test('unread dots follow personal acknowledgements, a reload, and account switches',async()=>{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:800}});let chat=2, tasks=1;
  try{
   await page.route('**/api/chat?scope=unread',route=>route.fulfill({json:{unread:chat}}));
   await page.route('**/api/tasks?scope=counters',route=>route.fulfill({json:{counters:{open:7,overdue:2,unreadTaskMessages:tasks}}}));
   await page.goto(url+'?mode=nav');await page.getByRole('img',{name:'کار ناخوانده'}).waitFor();await page.getByRole('img',{name:'چت ناخوانده'}).waitFor();
   assert.deepEqual(await page.getByRole('img',{name:'چت ناخوانده'}).evaluate(el=>[getComputedStyle(el).backgroundColor,Math.round(el.getBoundingClientRect().width)]),['rgb(217, 48, 37)',9]);
   await page.reload();await page.getByRole('img',{name:'چت ناخوانده'}).waitFor();
   chat=0;await page.evaluate(()=>window.dispatchEvent(new Event('bpa:chat-read')));await page.getByRole('img',{name:'چت ناخوانده'}).waitFor({state:'detached'});
   assert.equal(await page.getByRole('img',{name:'کار ناخوانده'}).count(),1);
   tasks=0;await page.getByRole('button',{name:'تعویض حساب'}).click();await page.getByRole('img',{name:'کار ناخوانده'}).waitFor({state:'detached'});
  }finally{await page.close();}
 }
});
await t.test('focus and late defaults stay clean; discarding one real edit preserves unrelated drafts',async()=>{
 const page=await browser.newPage();try{
  await page.goto(url+'?mode=guard');
  await page.getByLabel('یادداشت').focus();await page.getByRole('button',{name:'بارگذاری'}).click();
  await page.getByLabel('جستجو').fill('فیلتر');await page.waitForFunction(()=>document.querySelector('[data-dirty]')?.textContent==='false');
  await page.evaluate(()=>localStorage.setItem('bpa-form-draft-v1:other:other','untouched'));
  await page.getByLabel('یادداشت').fill('تغییر');await page.waitForFunction(()=>document.querySelector('[data-dirty]').textContent==='true');
  await page.getByLabel('یادداشت').fill('');await page.waitForFunction(()=>document.querySelector('[data-dirty]').textContent==='false');
  await page.getByRole('button',{name:'افزودن ردیف'}).click();await page.waitForFunction(()=>document.querySelector('[data-dirty]').textContent==='true');
  await page.getByRole('button',{name:'خروج بدون ذخیره'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-dirty]').textContent==='false');
  await page.reload();await page.waitForFunction(()=>document.querySelector('[data-dirty]')?.textContent==='false');
  const keys=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('bpa-form-draft-v1:')));
  assert.deepEqual(keys,['bpa-form-draft-v1:other:other']);
  await page.getByRole('button',{name:'افزودن ردیف'}).click();await page.reload();
  await page.waitForFunction(()=>document.querySelector('[data-dirty]')?.textContent==='true');
  await page.locator('input[name=row1]').waitFor();

 }finally{await page.close();}
});
await t.test('no-op primitive/NaN/object updaters do not notify or persist, real sequential updates and signed zero do',async()=>{const page=await browser.newPage();await page.addInitScript(()=>{window.__draftWrites=0;const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.endsWith(':noop'))window.__draftWrites++;return original.call(this,k,v)}});await page.goto(url+'?mode=noop');await page.locator('[data-noop-hydrating="false"]').waitFor({state:'attached'});const before={renders:await page.locator('[data-noop-renders]').getAttribute('data-noop-renders'),writes:await page.evaluate(()=>window.__draftWrites)};await page.getByRole('button',{name:'noop',exact:true}).click();await page.waitForTimeout(100);assert.equal(await page.locator('[data-noop-renders]').getAttribute('data-noop-renders'),before.renders);assert.equal(await page.evaluate(()=>window.__draftWrites),before.writes);await page.getByRole('button',{name:'increment twice',exact:true}).click();assert.equal(await page.locator('[data-count]').textContent(),'2');assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('bpa-form-draft-v1:usr-azizi:noop')).fields.count),2);await page.getByRole('button',{name:'negative zero',exact:true}).click();assert.equal(await page.locator('[data-zero]').textContent(),'-0');await page.close();});
for(const width of[1440,390])for(const seed of['empty','idb'])await t.test(`ModuleForm ${width} ${seed}`,async()=>{const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],posts=[];await page.addInitScript(()=>{window.__fixtureErrors=[];addEventListener('error',e=>window.__fixtureErrors.push(e.message));});page.on('pageerror',e=>errors.push(e.message));await page.route('**/api/**',r=>{const preview=fulfillInventoryPreview(r);if(preview)return preview;if(r.request().method()!=='GET'){posts.push(r.request().method());return r.abort()}const u=new URL(r.request().url());return r.fulfill({json:u.searchParams.has('optionsFor')?{active:true,strictModules:true,schemaReady:true,definitionRevisionId:'fixture-revision',trace:{sources:[],pairs:[]},routes:[{label:'ربات پوشر',rateIdentity:'route-1',title:'ربات پوشر',group:'main',parts:[],definitionId:'stapler:ربات پوشر',kind:'module',references:[]}]}:{personnel:[],shifts:[],records:[],items:[],products:[],warehouses:[]}})});await page.goto(url+(seed==='idb'?'?seed=idb':''));await page.waitForFunction(()=>window.__fixtureErrors.length||document.querySelector('[data-provider-hydrating="false"]'),null,{timeout:10000});await page.waitForTimeout(150);assert.deepEqual(errors,[]);const form=page.locator('.module-form');assert.equal(await form.count(),1);if(seed==='idb'){assert.equal(await form.locator('select[name="moduleName"]').inputValue(),'ربات پوشر');await page.waitForFunction(()=>document.querySelector('[name="notes"]')?.value==='شرح بازیابی مستقل');
  const review=form.getByRole('button',{name:'محصول و مرحله را بررسی کردم'});
  await review.waitFor({timeout:5000});
  assert.ok(await form.locator('button[type="submit"]').isDisabled());
  await review.click();
  assert.equal(await form.locator('[name="notes"]').inputValue(),'شرح بازیابی مستقل');
  await page.goto(url);
  await page.waitForFunction(()=>document.querySelector('[data-provider-hydrating="false"]'));
  await page.waitForFunction(()=>document.querySelector('[name="notes"]')?.value==='شرح بازیابی مستقل');
  assert.equal(await review.count(),0);
 }else{const product=form.locator('select').filter({has:page.locator('option[value="استپلر 60P"]')}).first();await product.selectOption('استپلر 60P');await form.locator('select[name="moduleName"]').selectOption('ربات پوشر');await page.waitForTimeout(100);assert.equal(await form.locator('select[name="moduleName"]').inputValue(),'ربات پوشر');}assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(posts,[]);await page.close();});
for(const width of[1440,390])for(const mode of['statistics','owner'])await t.test(`selection context ${width} ${mode}`,async sub=>{
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],posts=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
 const routes=['ربات پوشر','ربات سوزن'].map(label=>({label,rateIdentity:'route-'+label,title:label,group:'main',parts:[],...(mode==='statistics'?{definitionId:'stapler:'+label,kind:'module',references:[]}:{} )}));
 const options={active:true,strictModules:mode==='statistics',schemaReady:true,definitionRevisionId:'fixture-revision',trace:{sources:[],pairs:[]},routes};
 let optionRequests=0,held=[];let hold=false;sub.after(async()=>{for(const release of held)await release().catch(()=>{});await page.close();});
 await page.route('**/api/**',async route=>{const preview=fulfillInventoryPreview(route);if(preview)return preview;if(route.request().method()!=='GET'){posts.push(route.request().method());return route.abort();}const u=new URL(route.request().url());if(u.searchParams.has('optionsFor')){optionRequests++;if(hold)return new Promise(resolve=>held.push(async()=>{await route.fulfill({json:options});resolve();}));return route.fulfill({json:options});}return route.fulfill({json:{personnel:[],shifts:[],records:[],items:[],products:[],warehouses:[]}});});
 await page.goto(url+'?user='+mode);await page.locator('[data-provider-hydrating="false"]').waitFor({state:'attached'});
 if(mode==='statistics')await page.getByRole('group',{name:'نوع ثبت جدید'}).getByRole('button',{name:'ثبت آمار',exact:true}).click();
 const form=page.locator('.module-form'),moduleField=form.locator('[name=moduleName]'),product=form.locator('select').filter({has:page.locator('option[value="استپلر 60P"]')}).first();
 await product.selectOption('استپلر 60P');await moduleField.locator('option[value="ربات پوشر"]').waitFor({state:'attached'});await moduleField.selectOption('ربات پوشر');await page.waitForTimeout(50);
 assert.equal(await page.getByRole('dialog').count(),0,'fresh context selections need no confirmation');assert.equal(await moduleField.inputValue(),'ربات پوشر');
 await form.locator('#module-total-count').fill('12');await form.locator('#module-healthy-count').fill('12');await form.locator('[name=notes]').fill('شرح محفوظ پیش از تغییر');
 await page.getByRole('button',{name:'بازرندر والد',exact:true}).click();assert.equal(await moduleField.inputValue(),'ربات پوشر');
 if(mode==='statistics'){
  hold=true;await page.getByRole('button',{name:'تازه‌سازی تعریف و مراجع ماژول',exact:true}).click();for(let i=0;i<50&&!held.length;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(held.length,1);await page.getByRole('button',{name:'تازه‌سازی تعریف و مراجع ماژول',exact:true}).click();for(let i=0;i<50&&held.length<2;i++)await new Promise(r=>setTimeout(r,10));assert.equal(held.length,2);
  await held[1]();await held[0]();hold=false;assert.equal(await moduleField.inputValue(),'ربات پوشر');
 }
 await moduleField.selectOption('ربات سوزن');await page.getByRole('dialog').waitFor({state:'attached'});assert.equal(await moduleField.inputValue(),'ربات پوشر');await page.getByRole('button',{name:'ماندن در فرم',exact:true}).click();
 assert.equal(await moduleField.inputValue(),'ربات پوشر');assert.equal(await form.locator('[name=notes]').inputValue(),'شرح محفوظ پیش از تغییر');assert.match(await form.locator('#module-total-count').inputValue(),/12|۱۲/);
 await moduleField.selectOption('ربات سوزن');await page.getByRole('button',{name:'تغییر انتخاب بدون ذخیره',exact:true}).click();await page.waitForTimeout(50);
 assert.equal(await moduleField.inputValue(),'ربات سوزن');assert.equal(await form.locator('[name=notes]').inputValue(),'');assert.match(await form.locator('#module-total-count').inputValue(),/^[۰0]$/);
 await form.locator('#module-total-count').fill('7');await form.locator('#module-healthy-count').fill('7');await form.locator('[name=notes]').fill('شرح نهایی پس از تأیید');await page.getByRole('button',{name:'بازرندر والد',exact:true}).click();assert.equal(await moduleField.inputValue(),'ربات سوزن');
 const draftId=await form.getAttribute('data-draft-id');await page.waitForFunction(id=>Object.entries(localStorage).some(([key,raw])=>key.endsWith(':'+id)&&JSON.parse(raw).native?.notes?.value==='شرح نهایی پس از تأیید'),draftId);await page.reload();await page.locator('[data-provider-hydrating="false"]').waitFor({state:'attached'});await moduleField.locator('option[value="ربات سوزن"]').waitFor({state:'attached'});await page.waitForFunction(()=>document.querySelector('[name=notes]')?.value==='شرح نهایی پس از تأیید');
 assert.equal(await moduleField.inputValue(),'ربات سوزن');assert.equal(await product.inputValue(),'استپلر 60P');assert.match(await form.locator('#module-total-count').inputValue(),/7|۷/);assert.match(await form.locator('#module-healthy-count').inputValue(),/7|۷/);assert.ok(optionRequests>=2);assert.deepEqual(errors,[]);assert.deepEqual(posts,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.close();
});});
