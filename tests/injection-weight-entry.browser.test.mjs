import test from 'node:test';import assert from 'node:assert/strict';import {pathToFileURL,fileURLToPath} from 'node:url';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createServer} from 'vite';
const root=new URL('../',import.meta.url);
test('manual weight entry previews and saves a single verified part on desktop and mobile',{timeout:180000},async t=>{
 const playwright=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
 const server=await createServer({root:fileURLToPath(root),configFile:false,logLevel:'error',cacheDir:join(tmpdir(),'bpa-weight-entry-'+process.pid),optimizeDeps:{entries:['tests/fixtures/injection-weight-entry.html','tests/fixtures/injection-weight-settings.html'],include:['react','react-dom/client','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await server.listen();
 const browser=await playwright.chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(async()=>{await browser.close();await server.close()});
 await t.test('approved values fill their row and missing values stay empty',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.route('**/api/injection-weight-standards',route=>route.fulfill({json:{
   parts:[{code:'A',name:'قطعه دارای مرجع',molds:[{code:'TM01',name:'قالب یک'},{code:'TM02',name:'قالب دوم'}]},{code:'B',name:'قطعه بدون وزن',molds:[{code:'TM01',name:'قالب یک'}]},{code:'C',name:'قطعه چند قالبی',molds:[{code:'TM01',name:'قالب یک'},{code:'TM02',name:'قالب دوم'}]}],
   materials:[{id:'M1',code:'RAW',name:'ماده آزمایشی',unit:'کیلوگرم'}],
   standards:[{partCode:'A',materialId:'M1',moldCode:'TM02',gramsPerPiece:4.25,effectiveDate:'1405/08/01',revision:2,note:'یادداشت مرجع'}],
  }}));
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/injection-weight-entry.html');
  await page.getByRole('heading',{name:'وزن و مادهٔ قطعات تزریقی'}).waitFor();
  const table=page.getByRole('table',{name:'وزن قطعات تزریقی'});
  assert.equal(await table.count(),1);
  const existing=table.getByRole('row').filter({hasText:'قطعه دارای مرجع'});
  const missing=table.getByRole('row').filter({hasText:'قطعه بدون وزن'});
  const several=table.getByRole('row').filter({hasText:'قطعه چند قالبی'});
  assert.match(await existing.innerText(),/قالب دوم/);
  assert.match(await existing.innerText(),/ماده آزمایشی/);
  assert.match(await existing.innerText(),/4\.25/);
  assert.match(await missing.innerText(),/قالب یک/);
  assert.equal(await missing.getByRole('cell').nth(1).innerText(),'');
  assert.equal(await missing.getByRole('cell').nth(2).innerText(),'');
  assert.equal(await several.getByRole('cell').nth(0).innerText(),'');
  await existing.getByRole('button',{name:'ویرایش'}).click();
  assert.equal(await page.getByLabel('قالب',{exact:true}).inputValue(),'TM02');
  assert.equal(await page.getByLabel('ماده اصلی',{exact:true}).inputValue(),'M1');
  assert.equal(await page.getByLabel('وزن یک قطعه (گرم)',{exact:true}).inputValue(),'4.25');
  await page.close();
 });
 await t.test('compact table expands exact weight differences and previews and saves only the selected row',async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const mold={code:'TM01',name:'قالب یک'},otherMold={code:'TM02',name:'قالب دو'},material={id:'M1',code:'RAW',name:'مادهٔ ثبت‌شده',unit:'کیلوگرم'};
  const posts=[];
  await page.route('**/api/injection-weight-standards',route=>{
   if(route.request().method()==='GET')return route.fulfill({json:{
    parts:[{code:'A',name:'قطعه دارای مرجع',molds:[mold]},{code:'B',name:'قطعه دارای سابقه',molds:[mold]},{code:'C',name:'قطعه با تعارض',molds:[mold]},{code:'D',name:'قطعه دارای فایل',molds:[mold]},{code:'E',name:'نمونه دو قالب',molds:[mold,otherMold]}],
    materials:[material],
    standards:[{partCode:'A',materialId:'M1',moldCode:'TM01',gramsPerPiece:4.25,effectiveDate:'1405/08/01',revision:2},{partCode:'E',materialId:'M1',moldCode:'TM01',gramsPerPiece:11,effectiveDate:'1405/08/01',revision:1}],
    observations:[
     {partCode:'A',moldCode:'TM01',materialId:'M1',gramsPerPiece:4.5,workDate:'1405/08/02',varied:true},
     {partCode:'B',moldCode:'TM01',materialId:'M1',gramsPerPiece:2.2,workDate:'1405/08/03',varied:false},
     {partCode:'C',moldCode:'TM01',materialId:null,gramsPerPiece:null,workDate:'1405/08/04',varied:true,conflictingReadings:[{moldCode:'TM01',gramsPerPiece:4.4},{moldCode:'TM01',gramsPerPiece:4.6}]},
     {partCode:'E',moldCode:'TM02',materialId:'M1',gramsPerPiece:12,workDate:'1405/08/02',varied:true,moldObservations:[
      {partCode:'E',moldCode:'TM01',materialId:'M1',gramsPerPiece:11,workDate:'1405/08/01',varied:false},
      {partCode:'E',moldCode:'TM02',materialId:'M1',gramsPerPiece:12,workDate:'1405/08/02',varied:false},
     ]},
    ],
    workbookReferences:[{partCode:'A',moldCode:'TM01',sourceRow:4,gramsPerPiece:5.19},{partCode:'B',moldCode:'TM01',sourceRow:3,gramsPerPiece:5.35},{partCode:'C',moldCode:'TM01',sourceRow:5,gramsPerPiece:0.5},{partCode:'D',moldCode:'TM01',sourceRow:6,gramsPerPiece:0.75},{partCode:'E',moldCode:'TM01',sourceRow:7,gramsPerPiece:11},{partCode:'E',moldCode:'TM02',sourceRow:8,gramsPerPiece:13}],
   }});
   const input=route.request().postDataJSON();posts.push(input);
   return route.fulfill({json:input.action==='preview'?{previewHash:'review',rows:[{partCode:'B',partName:'قطعه دارای سابقه',materialName:material.name,moldCode:'TM01',gramsPerPiece:2.3,revision:1}],warnings:[]}:{rows:1}});
  });
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/injection-weight-entry.html');
  const table=page.getByRole('table',{name:'وزن قطعات تزریقی'});
  await table.waitFor();
  const manual=table.getByRole('row').filter({hasText:'قطعه دارای مرجع'});
  const observed=table.getByRole('row').filter({hasText:'قطعه دارای سابقه'});
  const tied=table.getByRole('row').filter({hasText:'قطعه با تعارض'});
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(),['قطعه','قالب','مادهٔ اصلی','وزن فعلی (گرم)','عملیات']);
  assert.match(await manual.innerText(),/4\.25[\s\S]*مرجع ثبت‌شده/);
  assert.doesNotMatch(await manual.innerText(),/4\.5|5\.19/);
  assert.match(await observed.innerText(),/2\.2[\s\S]*آخرین ثبت تولید/);
  assert.doesNotMatch(await tied.getByRole('cell').nth(2).innerText(),/0\.5/);
  const disclosure=manual.getByRole('button',{name:'اختلاف وزن',exact:true});
  assert.equal(await disclosure.getAttribute('aria-expanded'),'false');
  await disclosure.focus();
  await page.keyboard.press('Enter');
  assert.equal(await disclosure.getAttribute('aria-expanded'),'true');
  const comparison=page.locator('#'+await disclosure.getAttribute('aria-controls'));
  assert.match(await comparison.innerText(),/مرجع ثبت‌شده[\s\S]*4\.25[\s\S]*1405\/08\/01/);
  assert.match(await comparison.innerText(),/آخرین ثبت تولید[\s\S]*4\.5[\s\S]*1405\/08\/02/);
  assert.match(await comparison.innerText(),/فایل وزن قطعات[\s\S]*5\.19[\s\S]*ردیف 4/);
  await disclosure.click();
  assert.equal(await comparison.isVisible(),false);
  const tiedDisclosure=tied.getByRole('button',{name:'اختلاف وزن',exact:true});
  await tiedDisclosure.click();
  const tiedComparison=page.locator('#'+await tiedDisclosure.getAttribute('aria-controls'));
  assert.match(await tiedComparison.innerText(),/4\.4[\s\S]*4\.6[\s\S]*1405\/08\/04/);
  const separateMolds=table.getByRole('row').filter({hasText:'نمونه دو قالب'});
  assert.equal(await separateMolds.getByRole('button',{name:'اختلاف وزن'}).count(),0);
  await separateMolds.getByRole('button',{name:'ویرایش'}).click();
  await separateMolds.getByLabel('قالب',{exact:true}).selectOption('TM02');
  assert.equal(await separateMolds.getByLabel('وزن یک قطعه (گرم)',{exact:true}).inputValue(),'12');
  const secondMoldDisclosure=separateMolds.getByRole('button',{name:'اختلاف وزن',exact:true});
  await secondMoldDisclosure.click();
  const secondMoldComparison=page.locator('#'+await secondMoldDisclosure.getAttribute('aria-controls'));
  assert.match(await secondMoldComparison.innerText(),/مرجع ثبت‌شده\s*ثبت نشده[\s\S]*آخرین ثبت تولید\s*12 گرم[\s\S]*فایل وزن قطعات\s*13 گرم/);
  await separateMolds.getByRole('button',{name:'لغو ویرایش'}).click();
  const workbook=table.getByRole('row').filter({hasText:'قطعه دارای فایل'});
  assert.match(await workbook.innerText(),/0\.75[\s\S]*فایل وزن قطعات/);
  await workbook.getByRole('button',{name:'تکمیل'}).click();
  assert.equal(await page.getByLabel('وزن یک قطعه (گرم)',{exact:true}).inputValue(),'0.75');
  assert.equal(await page.getByLabel('ماده اصلی',{exact:true}).inputValue(),'');
  await page.getByRole('button',{name:'لغو ویرایش'}).click();
  await manual.getByRole('button',{name:'ویرایش'}).click();
  assert.equal(await page.getByLabel('وزن یک قطعه (گرم)',{exact:true}).inputValue(),'4.25');
  await page.getByRole('button',{name:'لغو ویرایش'}).click();
  await tied.getByRole('button',{name:'تکمیل'}).click();
  assert.equal(await page.getByLabel('وزن یک قطعه (گرم)',{exact:true}).inputValue(),'');
  await page.getByRole('button',{name:'لغو ویرایش'}).click();
  await observed.getByRole('button',{name:'تکمیل'}).click();
  assert.equal(await page.getByLabel('وزن یک قطعه (گرم)',{exact:true}).inputValue(),'2.2');
  assert.equal(await page.getByLabel('ماده اصلی',{exact:true}).inputValue(),'M1');
  await page.getByLabel('وزن یک قطعه (گرم)',{exact:true}).fill('2.3');
  await page.getByLabel('دلیل ثبت یا تغییر').fill('تایید وزن قطعه');
  await page.getByRole('button',{name:'بررسی اطلاعات'}).click();
  await table.getByRole('button',{name:'ثبت مرجع وزن'}).click();
  await page.getByText('مرجع وزن ثبت شد.').waitFor();
  assert.deepEqual(posts.map(x=>[x.partCode,x.gramsPerPiece,x.action]),[['B',2.3,'preview'],['B',2.3,'apply']]);
  await page.close();
 });
 for(const width of [1440,390])await t.test('preview, stale form and replay '+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:1000}}),posts=[];let denied=false;
  await page.route('**/api/injection-weight-standards',async route=>{if(route.request().method()==='GET')return route.fulfill({status:denied?403:200,json:denied?{error:'دسترسی وجود ندارد'}:{parts:[{code:'ET014',name:'قطعه آزمایشی',molds:[{code:'TM01',name:'قالب آزمایشی'}]}],materials:[{id:'M1',code:'RAW',name:'ماده آزمایشی',unit:'کیلوگرم'}],standards:[]}});const input=route.request().postDataJSON();posts.push(input);return route.fulfill({json:input.action==='preview'?{previewHash:'preview-token',rows:[{partCode:'ET014',partName:'قطعه آزمایشی',materialName:'ماده آزمایشی',moldCode:'TM01',gramsPerPiece:2.5,revision:1}],warnings:[]}:{replayed:false,rows:1}})});
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/injection-weight-entry.html');await page.getByRole('button',{name:'تکمیل'}).click();await page.getByLabel('قالب').selectOption('TM01');await page.getByLabel('ماده اصلی').selectOption('M1');await page.getByLabel('وزن یک قطعه (گرم)').fill('2.5');await page.getByLabel('تاریخ مؤثر').fill('1405/08/01');await page.getByLabel('دلیل ثبت یا تغییر').fill('تایید وزن قطعه');
  await page.reload();await page.getByLabel('قالب',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('[aria-label="قالب"]')?.value==='TM01');assert.equal(await page.getByLabel('وزن یک قطعه (گرم)').inputValue(),'2.5');assert.equal(await page.getByLabel('ماده اصلی').inputValue(),'M1');
  await page.getByRole('button',{name:'بررسی اطلاعات'}).click();await page.getByText('پیش‌نمایش مرجع وزن').waitFor();assert.equal(posts[0].action,'preview');assert.equal(posts[0].mode,'manual');assert.equal(posts[0].materialId,'M1');assert.equal(posts[0].gramsPerPiece,2.5);assert.equal(posts[0].workbookBase64,undefined);
  await page.screenshot({path:join(tmpdir(),`bpa-injection-weight-entry-${width}.png`),fullPage:true});
  await page.getByLabel('وزن یک قطعه (گرم)').fill('3');assert.equal(await page.getByRole('button',{name:'ثبت مرجع وزن'}).count(),0);
  await page.getByRole('button',{name:'بررسی اطلاعات'}).click();await page.getByRole('button',{name:'ثبت مرجع وزن'}).click();await page.getByText('مرجع وزن ثبت شد.').waitFor();assert.equal(posts.at(-1).action,'apply');assert.equal(posts.at(-1).previewHash,'preview-token');assert.equal(posts.at(-1).gramsPerPiece,3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await page.close();
 });
 await t.test('denied owner gets no entry form',async()=>{const page=await browser.newPage();await page.route('**/api/injection-weight-standards',route=>route.fulfill({status:403,json:{error:'دسترسی وجود ندارد'}}));await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/injection-weight-entry.html');await page.getByRole('alert').waitFor();assert.equal(await page.getByRole('table',{name:'وزن قطعات تزریقی'}).count(),0);await page.close();});
 await t.test('lost save response preserves the operation id across reload',async()=>{const page=await browser.newPage(),requests=[];let committed=false;
  await page.route('**/api/injection-weight-standards',route=>{if(route.request().method()==='GET')return route.fulfill({json:{parts:[{code:'ET014',name:'قطعه آزمایشی',molds:[{code:'TM01',name:'قالب آزمایشی'}]}],materials:[{id:'M1',code:'RAW',name:'ماده آزمایشی',unit:'کیلوگرم'}],standards:[]}});const body=route.request().postDataJSON();requests.push(body);if(body.action==='apply'){committed=true;return route.abort('failed');}return route.fulfill({json:committed?{replayed:true}:{previewHash:'preview-token',rows:[{partCode:'ET014',partName:'قطعه آزمایشی',materialName:'ماده آزمایشی',moldCode:'TM01',gramsPerPiece:2.5,revision:1}],warnings:[]}});});
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/injection-weight-entry.html');await page.getByRole('button',{name:'تکمیل'}).click();await page.getByLabel('قالب').selectOption('TM01');await page.getByLabel('ماده اصلی').selectOption('M1');await page.getByLabel('وزن یک قطعه (گرم)').fill('2.5');await page.getByLabel('دلیل ثبت یا تغییر').fill('تایید وزن قطعه');await page.getByRole('button',{name:'بررسی اطلاعات'}).click();await page.getByRole('button',{name:'ثبت مرجع وزن'}).click();await page.getByRole('alert').waitFor();
  const id=requests[0].operationId;assert.equal(requests[1].operationId,id);await page.reload();await page.getByLabel('قالب',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('[aria-label="قالب"]')?.value==='TM01');await page.getByRole('button',{name:'بررسی اطلاعات'}).click();await page.getByText('این اطلاعات قبلاً ثبت شده است.').waitFor();assert.equal(requests[2].operationId,id);assert.equal(requests.filter(row=>row.action==='apply').length,1);await page.close();
 });
 await t.test('the form cannot change while a save is pending',async()=>{const page=await browser.newPage();let finishSave;const saveWait=new Promise(resolve=>{finishSave=resolve;});
  await page.route('**/api/injection-weight-standards',async route=>{if(route.request().method()==='GET')return route.fulfill({json:{parts:[{code:'ET014',name:'قطعه آزمایشی',molds:[{code:'TM01',name:'قالب آزمایشی'}]}],materials:[{id:'M1',code:'RAW',name:'ماده آزمایشی',unit:'کیلوگرم'}],standards:[]}});const body=route.request().postDataJSON();if(body.action==='apply'){await saveWait;return route.fulfill({json:{replayed:false,rows:1}});}return route.fulfill({json:{previewHash:'preview-token',rows:[{partCode:'ET014',partName:'قطعه آزمایشی',materialName:'ماده آزمایشی',moldCode:'TM01',gramsPerPiece:2.5,revision:1}],warnings:[]}});});
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/injection-weight-entry.html');await page.getByRole('button',{name:'تکمیل'}).click();await page.getByLabel('قالب').selectOption('TM01');await page.getByLabel('ماده اصلی').selectOption('M1');await page.getByLabel('وزن یک قطعه (گرم)').fill('2.5');await page.getByLabel('دلیل ثبت یا تغییر').fill('تایید وزن قطعه');await page.getByRole('button',{name:'بررسی اطلاعات'}).click();await page.getByRole('button',{name:'ثبت مرجع وزن'}).click();assert.equal(await page.getByLabel('وزن یک قطعه (گرم)').isDisabled(),true);finishSave();await page.getByText('مرجع وزن ثبت شد.').waitFor();await page.close();
 });
 await t.test('settings shows the manual weight tab only to the authorized owner',async()=>{for(const limited of [false,true]){const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.route('**/api/master-definitions',route=>route.fulfill({json:{definitions:[],permissions:{canManage:true}}}));await page.route('**/api/injection-weight-standards',route=>route.fulfill({json:{parts:[],materials:[],standards:[]}}));await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/injection-weight-settings.html'+(limited?'?limited=1':''));await page.getByRole('heading',{name:'دستگاه، قالب و گزینه‌های منو'}).waitFor();const tab=page.getByRole('tab',{name:'وزن قطعات تزریقی'});assert.equal(await tab.count(),limited?0:1);if(!limited){await tab.click();await page.getByRole('heading',{name:'وزن و مادهٔ قطعات تزریقی'}).waitFor();}await page.close();}});
});
