import test from 'node:test';import assert from 'node:assert/strict';import {fileURLToPath,pathToFileURL} from 'node:url';import {createServer} from 'vite';import {mkdirSync} from 'node:fs';
test('actual ModuleForm keeps shortage/conflict drafts and restores every selected trace code after async options',{timeout:180000},async t=>{
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href),root=new URL('../',import.meta.url),out=new URL('output/assembly-modules-0310/',root);mkdirSync(out,{recursive:true});
 const server=await createServer({root:fileURLToPath(root),configFile:false,cacheDir:fileURLToPath(new URL('form-vite',out)),appType:'spa',logLevel:'error',css:{postcss:{plugins:[]}},optimizeDeps:{noDiscovery:true,entries:['tests/fixtures/assembly-module-form.html'],include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await server.listen();t.after(()=>server.close());const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 for(const width of[1440,390])await t.test('draft '+width,async()=>{const page=await browser.newPage({viewport:{width,height:1050}}),posts=[],errors=[];page.on('pageerror',e=>errors.push(e.message));let revision=1;
  const pairs=[1,2].map(n=>({pairId:'PAIR-'+n,holderCode:'H'+n,anvilCode:'A'+n,label:'جفت '+n}));
  await page.route('**/api/**',async route=>{const url=new URL(route.request().url());if(url.pathname==='/api/payroll')return route.fulfill({json:{personnel:[{id:'P',fullName:'اپراتور آزمون',personnelNo:'P',department:'مونتاژ',jobTitle:'اپراتور مونتاژ',isActive:1}],shifts:[{id:'S',name:'شیفت',code:'1',startTime:'07:00',endTime:'17:00',isActive:1}]}});if(url.searchParams.has('optionsFor')){await new Promise(resolve=>setTimeout(resolve,150));return route.fulfill({json:{active:true,strictModules:true,schemaReady:true,definitionRevisionId:'REV-'+revision,trace:{sources:[],pairs},routes:[{label:'ربات پوشر',rateIdentity:'route-ربات پوشر',title:'ربات پوشر',group:'main',parts:[],definitionId:'stapler:ربات پوشر',kind:'module',references:[]}]}});}if(url.pathname==='/api/module-records'&&route.request().method()==='POST'){const body=route.request().postDataJSON();if(body.action==='preview-inventory')return route.fulfill({json:{preview:{inputs:[],issues:[],output:body.moduleName,outputQty:body.healthyCount,destination:'انبار مونتاژ'}}});posts.push(body);return route.fulfill({status:posts.length===1?422:409,json:{error:posts.length===1?'کسری پوشر زرد: ۱ عدد':'نسخه تعریف تغییر کرد'}});}return route.fulfill({json:{definitions:[],records:[],items:[],products:[],warehouses:[],events:[],policy:{}}});});
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/assembly-module-form.html');const form=page.locator('.module-form');await page.getByRole('group',{name:'نوع ثبت جدید'}).getByRole('button',{name:'ثبت آمار',exact:true}).click();const packaging=form.getByLabel('محصول بسته‌بندی',{exact:true});assert.equal(await packaging.count(),0);await form.getByLabel('محصول',{exact:true}).selectOption('استپلر 60P');assert.equal(await packaging.count(),0);await form.locator('select[name="moduleName"]').selectOption('ربات پوشر');await form.locator('[name="tracePairIds"]').waitFor();assert.match(await form.innerText(),/کمبود موجودی ثبت را متوقف می‌کند/);assert.doesNotMatch(await form.innerText(),/در صورت کمبود فقط آمار ذخیره/);await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();await page.locator('[data-personnel-id="P"]').click();await form.locator('#module-total-count').fill('2');await form.locator('#module-healthy-count').fill('1');await form.getByLabel('تعداد تعمیری',{exact:true}).fill('1');await form.locator('[name="tracePairIds"]').selectOption(['PAIR-1','PAIR-2']);await form.locator('[name="traceRepairPairIds"]').selectOption('PAIR-2');await form.locator('[name="notes"]').fill('توضیح scalar محفوظ');
  await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();await page.getByText('کسری پوشر زرد: ۱ عدد',{exact:true}).waitFor();assert.deepEqual(posts[0].tracePairIds,['PAIR-1','PAIR-2']);assert.deepEqual(posts[0].traceRepairPairIds,['PAIR-2']);assert.equal(await form.locator('#module-total-count').inputValue(),'۲');await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();await page.getByText('نسخه تعریف تغییر کرد',{exact:true}).waitFor();revision++;await form.getByRole('button',{name:'تازه‌سازی تعریف و مراجع ماژول'}).click();await page.waitForResponse(r=>r.url().includes('optionsFor='));assert.equal(await form.locator('[name="notes"]').inputValue(),'توضیح scalar محفوظ');
  await form.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();const draft=await page.evaluate(()=>JSON.parse(localStorage.getItem('bpa-module-draft-usr-yazdan')));assert.deepEqual(draft.values.tracePairIds,['PAIR-1','PAIR-2']);assert.deepEqual(draft.values.traceRepairPairIds,['PAIR-2']);assert.ok(!Object.keys(draft.values).some(k=>/password|token|secret/i.test(k)));
  await page.reload();await page.getByRole('button',{name:'بازیابی پیش‌نویس',exact:true}).click();await form.locator('[name="traceRepairPairIds"]').waitFor();await page.waitForFunction(()=>document.querySelector('[name="tracePairIds"]')?.selectedOptions.length===2);assert.equal(await form.locator('[name="notes"]').inputValue(),'توضیح scalar محفوظ');assert.deepEqual(await form.locator('[name="traceRepairPairIds"]').evaluate(s=>Array.from(s.selectedOptions,o=>o.value)),['PAIR-2']);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);await page.screenshot({path:fileURLToPath(new URL('module-form-'+width+'.png',out)),fullPage:false});await page.close();
 });
 for(const width of [1440,390])await t.test('Azizi operational only '+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:1000}}),requests=[],posts=[];
  const previousManual='bpa-module-draft-usr-azizi',previousNative='bpa-form-draft-v1:usr-azizi:production-module';
  try{
   await page.addInitScript(({previousManual,previousNative})=>{
    localStorage.setItem(previousManual,JSON.stringify({recordMode:'statistics_only',productName:'استپلر 60P',module:'ربات پوشر',total:99}));
    localStorage.setItem(previousNative,JSON.stringify({version:1,updatedAt:Date.now(),fields:{productName:'استپلر 60P',module:'ربات پوشر',total:99},native:{notes:{value:'متن پیش‌نویس قدیمی'}}}));
   },{previousManual,previousNative});
   await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/api/payroll')return route.fulfill({json:{personnel:[{id:'P',fullName:'اپراتور آزمون',department:'مونتاژ',jobTitle:'اپراتور مونتاژ',isActive:1}],shifts:[{id:'S',name:'شیفت',code:'1',startTime:'07:00',endTime:'17:00',isActive:1}]}});
    if(url.searchParams.has('optionsFor')){
     requests.push(url.searchParams.get('recordMode'));
     return route.fulfill({json:{active:true,reusableSources:[{itemId:'COUNT',sourceCountId:'CNT',available:5,label:'شمارش مصوب ۵'},{itemId:'RECEIPT',receiptId:'R',moduleName:'دمونتاژ کارتریج',available:2,label:'رسید دمونتاژ ۲'},{itemId:'OTHER',receiptId:'X',moduleName:'مرحله دیگر',label:'منبع نامرتبط'}],fireQcSources:[{id:'MOCK-FIRE',workDate:'1405/08/01',healthyCount:3}],routes:[{label:'ربات پوشر',rateIdentity:'route-ربات پوشر',title:'ربات پوشر',group:'main',parts:[],entityKey:'stapler:ربات پوشر'},{label:'مونتاژ هولدر فلزی محصول نهایی',rateIdentity:'route-مونتاژ هولدر فلزی محصول نهایی',title:'مونتاژ هولدر فلزی محصول نهایی',group:'main',parts:[],requiresOperationalHolder:true},{label:'QC قفل',rateIdentity:'route-QC قفل',title:'QC قفل',group:'main',parts:[],operationalInformationOnly:true,observationOnly:true},{label:'تمیزکاری',rateIdentity:'route-تمیزکاری',title:'تمیزکاری',group:'packaging',parts:[],operationalInformationOnly:true}]}});
    }
    if(url.pathname==='/api/module-records'&&request.method()==='POST'){
     const body=request.postDataJSON();
     if(body.action==='preview-inventory')return route.fulfill({json:{preview:{inputs:[{name:'هولدر برگشتی',unit:'عدد',requiredQty:1,availableQty:body.operationalHolderItemId==='COUNT'?5:2,shortage:0,reusable:true}],issues:[],output:'مونتاژ',outputQty:1,destination:'مونتاژ'}}});
     posts.push(body);return route.fulfill({status:422,json:{error:'کمبود آزمایشی؛ گردش ثبت نشد'}});
    }
    return route.fulfill({json:{definitions:[],records:[],items:[],products:[],warehouses:[],events:[],policy:{}}});
   });
   await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/assembly-module-form.html?actor=azizi');
   await page.getByRole('heading',{name:'ثبت عملیاتی ماژول'}).waitFor();
   await page.getByText(/پیش‌نویس قبلی روی این دستگاه محفوظ است/).waitFor();
   assert.equal(await page.getByRole('group',{name:'نوع ثبت جدید'}).count(),0);
   const operationalProducts=page.locator('.module-form').getByLabel('محصول',{exact:true});
   for(const size of ['18','23'])assert.equal(await operationalProducts.locator('option').filter({hasText:'فورسپس سایز '+size}).count(),1);
   assert.equal(await page.getByRole('button',{name:'بازیابی پیش‌نویس',exact:true}).count(),0);
   const form=page.locator('.module-form');
   const product=form.getByLabel('محصول',{exact:true});
   assert.equal(await product.inputValue(),'');
   await product.selectOption('استپلر 60P');
   const mod=form.locator('select[name="moduleName"]');
   await mod.locator('option[value="تمیزکاری"]').waitFor({state:'attached'});
   assert.deepEqual(await mod.locator('option').evaluateAll(options=>options.map(option=>option.value)),['','ربات پوشر','مونتاژ هولدر فلزی محصول نهایی','QC قفل','تمیزکاری']);
   await mod.selectOption('QC قفل');
   const fire=form.getByLabel('مرجع QC فایر سالم');
   await fire.selectOption('MOCK-FIRE');
   assert.equal(await fire.inputValue(),'MOCK-FIRE');
   await mod.selectOption('مونتاژ هولدر فلزی محصول نهایی');
   const holder=form.locator('select[name="operationalHolderItemId"]');
   assert.deepEqual(await holder.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','COUNT','RECEIPT']);
   await holder.selectOption(width===1440?'COUNT':'RECEIPT');
   await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();
   await page.locator('[data-personnel-id="P"]').click();
   await form.locator('#module-total-count').fill('1');
   await form.locator('#module-healthy-count').fill('1');
   assert.equal(await form.locator('[name="notes"]').inputValue(),'');
   await form.getByRole('button',{name:'بررسی مصرف و موجودی پیش از ثبت'}).click();
   const previewRow=form.locator('.inventory-preview tbody tr').filter({hasText:'هولدر برگشتی'});
   await previewRow.waitFor();
   const digits=s=>s.replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).trim();
   assert.deepEqual((await previewRow.locator('td').allTextContents()).slice(1).map(digits),['1',width===1440?'5':'2','0']);
   await form.getByRole('button',{name:'ثبت نهایی فرم',exact:true}).click();
   await page.getByText('کمبود آزمایشی؛ گردش ثبت نشد',{exact:true}).waitFor();
   assert.deepEqual(requests,[null]);assert.equal(posts.length,1);
   assert.equal(posts[0].operationalHolderItemId,width===1440?'COUNT':'RECEIPT');
   assert.equal(posts[0].recordMode,'operational');assert.equal(posts[0].totalCount,1);assert.equal(posts[0].inventoryPolicy,undefined);
   assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).total,previousManual),99);
   assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).fields.total,previousNative),99);
  }finally{await page.close();}
 });
 for(const width of [1440,390])await t.test('Forceps label and QC statistics '+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:1000}}),posts=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/api/payroll')return route.fulfill({json:{personnel:[{id:'P',fullName:'اپراتور آزمون',department:'بسته‌بندی',jobTitle:'اپراتور بسته‌بندی',isActive:1},{id:'QC',fullName:'کنترل‌کار آزمون',department:'کلین روم',jobTitle:'کنترل کیفیت',isActive:1}],shifts:[{id:'S',name:'شیفت',code:'1',startTime:'07:00',endTime:'17:00',isActive:1}]}});
    if(url.searchParams.has('optionsFor'))return route.fulfill({json:{active:true,routes:['کنترل کیفیت','چسباندن لیبل'].map(label=>({label,rateIdentity:'ready-'+label}))}});
    if(url.pathname==='/api/module-records'&&request.method()==='POST'){
     posts.push(request.postDataJSON());
     return route.fulfill({status:422,json:{error:'پایان آزمون آمار لیبل'}});
    }
    return route.fulfill({json:{records:[],definitions:[],items:[],products:[],warehouses:[],events:[],policy:{}}});
   });
   await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/assembly-module-form.html');
   await page.getByRole('group',{name:'نوع ثبت جدید'}).getByRole('button',{name:'ثبت آمار',exact:true}).click();
   const form=page.locator('.module-form'),product=form.getByLabel('محصول',{exact:true}),mod=form.locator('select[name="moduleName"]');
   await product.selectOption(width===1440?'فورسپس سایز 18':'فورسپس سایز 23');
   assert.equal(await form.getByLabel('محصول بسته‌بندی',{exact:true}).count(),0);
   for(const [activity,picker,personId] of [['کنترل کیفیت','نفر کنترل کیفیت','QC'],['چسباندن لیبل','پرسنل','P']]){
    await mod.selectOption(activity);
    assert.match(await form.innerText(),/این ثبت فقط آمار فعالیت و کارکرد است و گردش انبار ندارد/);
    await form.locator(`[data-personnel-picker="${picker}"] .personnel-picker-trigger`).click();
    if(personId==='P')assert.equal(await page.locator('[data-personnel-id="QC"]').count(),0);
    await page.locator(`[data-personnel-id="${personId}"]`).click();
    await form.locator('#module-total-count').fill('2');await form.locator('#module-healthy-count').fill('2');
    await form.getByRole('button',{name:'ثبت آمار',exact:true}).click();
    await page.getByText('پایان آزمون آمار لیبل',{exact:true}).waitFor();
    assert.equal(posts.at(-1).recordMode,'statistics_only');
    assert.equal(posts.at(-1).expectedRateIdentity,'ready-'+activity);
    assert.equal(posts.at(-1).moduleName,activity);
    assert.equal(posts.at(-1).operatorPersonnelId,personId);
   }
   assert.equal(posts.length,2);assert.deepEqual(errors,[]);
  }finally{await page.close();}
 });
 await t.test('Forceps 23 QC points to the blocked stock step and preserves entered counts',async()=>{
  const page=await browser.newPage({viewport:{width:390,height:1000}}),posts=[];
  let stockResponse={status:403,json:{error:'دسترسی لازم برای این عملیات را ندارید'}};
  let stockRequests=0;
  const stockRow={id:'LOCAL-STOCK23',itemName:'فورسپس سایز 23',lotNumber:'LOCAL-LOT',availableQty:1,unit:'عدد'};
  try{
   await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/api/payroll')return route.fulfill({json:{personnel:[{id:'QC',fullName:'کنترل‌کار آزمون',department:'کلین روم',jobTitle:'کنترل کیفیت',isActive:1}],shifts:[{id:'S',name:'شیفت',code:'1',startTime:'07:00',endTime:'17:00',isActive:1}]}});
    if(url.searchParams.has('forcepsDefectiveSources')){
     assert.equal(url.searchParams.get('forcepsDefectiveSources'),'فورسپس سایز 23');
     stockRequests++;
     return route.fulfill(stockResponse);
    }
    if(url.searchParams.has('optionsFor'))return route.fulfill({json:{active:true,routes:[{label:'کنترل کیفیت',rateIdentity:'route-کنترل کیفیت',title:'کنترل کیفیت',group:'main',parts:[],observationOnly:true,operationalInformationOnly:true}]}});
    if(url.pathname==='/api/module-records'&&request.method()==='POST'){
     posts.push(request.postDataJSON());
     return route.fulfill({
      status:201,
      headers:{'Idempotency-Key':request.headers()['idempotency-key'],'Idempotency-Status':'committed'},
      json:{record:{id:'LOCAL-MODULE23'}},
     });
    }
    return route.fulfill({json:{records:[],definitions:[],items:[],products:[],warehouses:[],events:[],policy:{}}});
   });
   await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/assembly-module-form.html?actor=azizi');
   const form=page.locator('.module-form');
   await form.getByLabel('محصول',{exact:true}).selectOption('فورسپس سایز 23');
   await form.locator('select[name="moduleName"]').selectOption('کنترل کیفیت');
   await form.locator('[data-personnel-picker="نفر کنترل کیفیت"] .personnel-picker-trigger').click();
   await page.locator('[data-personnel-id="QC"]').click();
   await form.getByLabel('تعداد کل',{exact:true}).fill('۱۰');
   await form.getByLabel('تعداد سالم',{exact:true}).fill('۸');
   await form.getByLabel('تعداد فورسپس معیوب',{exact:true}).fill('۲');
   const save=form.getByRole('button',{name:'ثبت نهایی فرم',exact:true});
   await form.getByText('مجوز ثبت کنترل کیفیت ماژول فورسپس را ندارید.',{exact:true}).last().waitFor();
   await save.click();
   assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-review-target')),'module-defective-stock');
   const stock=form.locator('[data-review-target="module-defective-stock"]');
   const source=stock.getByLabel('ردیف موجودی انبار مونتاژ');
   const reload=stock.getByRole('button',{name:'بررسی دوبارهٔ موجودی'});
   const reason=stock.getByRole('status');
   assert.match(await reason.innerText(),/مجوز ثبت کنترل کیفیت ماژول فورسپس/);
   assert.match(await form.getByRole('alert').innerText(),/مجوز ثبت کنترل کیفیت ماژول فورسپس/);
   assert.equal(posts.length,0);

   stockResponse={status:200,json:{sources:[]}};
   await reload.click();
   await reason.filter({hasText:'قابل انتخاب'}).waitFor();
   assert.match(await reason.innerText(),/موجودی آزاد قابل انتخاب در انبار مونتاژ نیست/);
   stockResponse={status:200,json:{sources:[stockRow]}};
   await reload.click();
   await reason.filter({hasText:'کافی نیست'}).waitFor();
   assert.equal(await source.isDisabled(),true);
   assert.equal(posts.length,0);

   stockResponse={status:200,json:{sources:[
    {...stockRow,lotNumber:'',sourceReference:'LOCAL-DELIVERY23',availableQty:4},
    {...stockRow,id:'LOCAL-STOCK23-SECOND',lotNumber:'',availableQty:4},
   ]}};
   await reload.click();
   await source.locator('option[value="LOCAL-STOCK23"]').waitFor({state:'attached'});
   assert.match(await source.locator('option[value="LOCAL-STOCK23"]').innerText(),/بدون لات.*حواله LOCAL-DELIVERY23/);
   assert.match(await source.locator('option[value="LOCAL-STOCK23-SECOND"]').innerText(),/بدون لات.*ردیف LOCAL-STOCK23-SECOND/);
   await form.getByLabel('تعداد سالم',{exact:true}).fill('۷');
   assert.equal(await save.isDisabled(),true);
   assert.match(await form.locator('.balance-check.bad').innerText(),/جمع.*۹/);
   await form.getByLabel('تعداد سالم',{exact:true}).fill('۸');
   await save.click();
   assert.equal(await source.evaluate(node=>node===document.activeElement),true);
   assert.equal(posts.length,0);
   await source.selectOption('LOCAL-STOCK23');
   await save.click();
   await form.locator('.module-save-receipt').filter({hasText:'LOCAL-MODULE23'}).waitFor();
   assert.deepEqual(posts.map(({totalCount,healthyCount,defectiveCount,defectiveSourceId})=>({totalCount,healthyCount,defectiveCount,defectiveSourceId})),[
    {totalCount:10,healthyCount:8,defectiveCount:2,defectiveSourceId:'LOCAL-STOCK23'},
   ]);
   assert.equal(stockRequests,4);
  }finally{await page.close();}
 });
 for(const [actor,width] of [['azizi',1440],['yazdan',390],['zamani',1440]])await t.test(actor+' valve press and print observations '+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:1000}}),posts=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/api/payroll')return route.fulfill({json:{personnel:[{id:'P',fullName:'اپراتور آزمون',department:'مونتاژ',jobTitle:'مونتاژ',isActive:1}],shifts:[{id:'S',name:'شیفت',code:'1',startTime:'07:00',endTime:'17:00',isActive:1}]}});
    if(url.searchParams.has('optionsFor')){
     const routes=[
      {label:'پیش تولید ولو یک تکه',rateIdentity:'route-پیش تولید ولو یک تکه',title:'پیش‌تولید ولو یک‌تکه',group:'main',parts:[]},
      ...['پرس ولو یک‌تکه','پرس ولو چهارتکه'].map(label=>({label,rateIdentity:'route-'+label,title:label,group:'main',parts:[],observationOnly:true,operationalInformationOnly:true})),
      {label:'چاپ قطعات',rateIdentity:'route-چاپ قطعات',title:'چاپ قطعات',group:'main',parts:[],printingParts:[{code:'ET050',name:'قطعه چاپ آزمون'}],operationalInformationOnly:true},
     ];return route.fulfill({json:{active:true,routes}});
    }
    if(url.pathname==='/api/module-records'&&request.method()==='POST'){
     posts.push(request.postDataJSON());return route.fulfill({status:422,json:{error:'پایان آزمون اطلاعاتی'}});
    }
    return route.fulfill({json:{records:[],definitions:[],items:[],products:[],warehouses:[],events:[],policy:{}}});
   });
   await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/assembly-module-form.html?actor='+actor);
   if(actor==='yazdan')await page.getByRole('button',{name:'ثبت با گردش انبار',exact:true}).click();
   const form=page.locator('.module-form'),product=form.getByLabel('محصول',{exact:true}),mod=form.locator('select[name="moduleName"]');
   await product.selectOption(width===1440?'تروکار 10':'تروکار 12');
   await mod.locator('option[value="پیش تولید ولو یک تکه"]').waitFor({state:'attached'});
   assert.equal(await mod.locator('option[value="پیش تولید ولو یک تکه"]').count(),1);
   for(const activity of ['پرس ولو یک‌تکه','پرس ولو چهارتکه','چاپ قطعات']){
    await mod.selectOption(activity);
    assert.match(await form.innerText(),/این فعالیت اطلاعاتی تعداد و کارکرد را ثبت می‌کند و گردش انبار ندارد/);
    assert.equal(await form.getByRole('button',{name:'بررسی مصرف و موجودی پیش از ثبت'}).count(),0);
    if(activity==='چاپ قطعات')await form.getByLabel('قطعهٔ آمار چاپ',{exact:true}).selectOption('ET050');
    await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();await page.locator('[data-personnel-id="P"]').click();
    await form.locator('#module-total-count').fill('2');await form.locator('#module-healthy-count').fill('2');
    await form.getByRole('button',{name:'ثبت نهایی فرم',exact:true}).click();await page.getByText('پایان آزمون اطلاعاتی',{exact:true}).waitFor();
    assert.equal(posts.at(-1).recordMode,'operational');assert.equal(posts.at(-1).moduleName,activity);
    assert.equal(posts.at(-1).printedPart?.code,activity==='چاپ قطعات'?'ET050':undefined);
   }
   assert.equal(posts.length,3);assert.deepEqual(errors,[]);
  }finally{await page.close();}
 });
 await t.test('view-only module access does not expose the create form',async()=>{
  const page=await browser.newPage();
  try{
   await page.route('**/api/**',route=>route.fulfill({json:{records:[],definitions:[],items:[],personnel:[],shifts:[],events:[],policy:{}}}));
   await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/assembly-module-form.html?actor=viewer');
   await page.getByRole('heading',{name:'گزارش آمار ماژول'}).waitFor();
   assert.equal(await page.getByRole('button',{name:'ثبت نهایی فرم'}).count(),0);
  }finally{await page.close();}
 });
});
