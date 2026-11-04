import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
const output='output/planning-manual-refresh-20261104',views=['plan','ppc','work-orders','production-dossier'];
const planningPaths=['/api/production-plans','/api/production-orders','/api/workflow-records','/api/warehouses','/api/catalog','/api/injection-weekly-plans','/api/material-needs','/api/production-plan-shortages','/api/production-kpis','/api/production-progress'];
const owner={id:'usr-milad-zamani',displayName:'مالک ساختگی',roleTitle:'مدیر تولید',accessResolved:true,permissions:['dashboard',...views,'progress','material-needs','injection-plan','warehouse','bom'].map(viewId=>({viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
const executor={id:'SYN-EXECUTOR',displayName:'مجری ساختگی',roleTitle:'سرپرست تولید',isActive:1};
const plan={id:'SYN-PLAN',planCode:'SYN-PLAN',planMonth:'آبان 1405',productId:'SYN-PRODUCT',productName:'محصول ساختگی',targetCount:1000,startDate:'2026-10-23',dueDate:'2026-11-21',status:'active',productionOrderCount:0};
const order={id:'SYN-ORDER',orderCode:'SYN-ORDER',planId:plan.id,planCode:plan.planCode,productName:plan.productName,targetCount:10,status:'released',workDate:'1405/08/13',responsibleName:executor.displayName,bomRevisionId:'SYN-BOM',bomRevisionNo:1,canChangeBom:true};
const supplyLine={catalogItemId:'SYN-PART',itemName:'قطعه ساختگی',itemCode:'SYN-PART',unit:'عدد',shortage:10,required:10,moduleOffset:0,rawRequired:10,allocated:0,injection:{status:'eligible',molds:[{id:'SYN-MOLD',code:'SYN-MOLD',name:'قالب ساختگی'}]}};
const definitions=[{id:'SYN-MOLD',category:'mold',code:'SYN-MOLD',name:'قالب ساختگی',isActive:1},{id:'SYN-MACHINE',category:'machine',name:'دستگاه ساختگی',isActive:1},{id:'SYN-MATERIAL',category:'material',name:'مواد ساختگی',isActive:1}];
let server,browser,base;
test.before(async()=>{mkdirSync(output,{recursive:true});server=await createServer({configFile:fileURLToPath(new URL('./fixtures/operation-vite.config.mjs',import.meta.url)),cacheDir:output+'/shell-cache',css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await server.listen();base='http://127.0.0.1:'+server.httpServer.address().port;browser=await chromium.launch({channel:'msedge',headless:true});});
test.after(async()=>{await browser?.close();await server?.close();});
async function setup(view,width=1440,user=owner){
 const page=await browser.newPage({viewport:{width,height:1000}}),calls=[],errors=[];
 const state={hold:null,release:null,fail:false,failPath:'/api/production-orders',version:0,posts:[],holdSupply:false,supplyVersion:0,supplyRequests:[]};
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR '+e.message);});
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin!==base)return route.abort('blockedbyclient');
  if(!url.pathname.startsWith('/api/'))return route.continue();
  calls.push({path:url.pathname,method:request.method()});
  if(request.method()==='POST'){
   const body=request.postDataJSON();if(['/api/production-orders','/api/production-plans','/api/production-supply','/api/injection-weekly-plans'].includes(url.pathname))state.posts.push({path:url.pathname,body});
   return route.fulfill({json:{order:{id:'SYN-ORDER',orderCode:'SYN-ORDER'},plan:{...plan,id:'SYN-SAVED'}}});
  }
  if(url.pathname===state.hold){await new Promise(resolve=>{state.release=resolve;});state.release=null;}
  const supplyVersion=state.supplyVersion;
  if(url.pathname==='/api/material-needs'&&state.holdSupply){const held={version:supplyVersion,release:null};state.supplyRequests.push(held);await new Promise(resolve=>{held.release=resolve;});}
  if(state.fail&&url.pathname===state.failPath)return route.fulfill({status:503,json:{error:'خطای ساختگی تازه‌سازی'}});
  const data={
   '/api/auth/me':{user},'/api/notifications':{notifications:[]},'/api/admin/users':{users:[executor]},'/api/push':{enabled:false,publicKey:'',subscriptions:[]},'/api/appearance':{preferences:{theme:'light',backgroundKey:''}},
   '/api/production-plans':{plans:[{...plan,notes:'نسخه '+state.version}]},
   '/api/production-orders':{orders:[order,...(state.version?[{...order,id:'SYN-OTHER-ORDER',orderCode:'SYN-ORDER-'+state.version}]:[])],executors:[executor]},
   '/api/catalog':{products:[{id:'SYN-PRODUCT',code:'SYN-PRODUCT',name:plan.productName,isActive:1}],revisions:[{id:'SYN-BOM',productId:'SYN-PRODUCT',revisionNo:1,bomName:'BOM ساختگی',status:'active'}],lines:[{id:'SYN-LINE',bomRevisionId:'SYN-BOM',itemName:'قطعه ساختگی',quantity:1,unit:'عدد'}]},
   '/api/warehouses':{warehouses:[],items:[],catalogItems:[],movements:[],accesses:[],permissions:{canManage:false,canMove:false}},
   '/api/workflow-records':{records:[],personnel:[],criteriaTemplates:[],nextCursor:null},
   '/api/cleanroom-material-requests':{requests:[],history:[],stock:[],nextCursor:null,historyNextCursor:null},
   '/api/injection-weekly-plans':{plans:[],nextCursor:null},'/api/material-needs':{supplyOrders:[{...order,orderCode:supplyVersion?'SYN-SUPPLY-'+supplyVersion:order.orderCode,remainingTarget:10,lines:[supplyLine],issues:[]}],requirements:[],canReserve:true,actorId:owner.id},
   '/api/production-plan-shortages':{plans:[],complete:true,today:'1405/08/13'},
   '/api/production-kpis':{plans:[],plan_count:0,target:0,actual:0,complete:true},
   '/api/production-progress':{orders:[],unassigned:[],totalOrders:0,limit:200}
   ,'/api/master-definitions':{definitions}
  }[url.pathname];
  if(!data){errors.push('Unexpected local API '+url.pathname);return route.fulfill({status:500,json:{error:'Unexpected local API '+url.pathname}});}
  await route.fulfill({json:data});
 });
 await page.clock.install({time:new Date('2026-11-04T09:00:00Z')});
 await page.goto(base+'/tests/fixtures/planning-manual-refresh.html?view='+view,{waitUntil:'commit'});
 await page.locator('.content[data-access-scope-root="'+view+'"]').waitFor({timeout:60000});
 await page.waitForLoadState('networkidle');
 assert.deepEqual(errors,[]);
 return {page,calls,state,errors};
}
const reads=calls=>calls.filter(c=>c.method==='GET'&&planningPaths.includes(c.path));
async function idleSignals(page){
 await page.evaluate(()=>document.activeElement?.blur());
 for(let i=0;i<3;i++){await page.clock.fastForward(31000);await page.waitForTimeout(30);}
 await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
 await page.waitForTimeout(100);
}
test('actual Home: idle planning forms never poll after three intervals, focus and visibility; clock and notifications continue',{timeout:120000},async()=>{
 for(const view of views){const {page,calls,errors}=await setup(view);try{
  if(view==='plan')await page.getByRole('button',{name:'＋ برنامه جدید',exact:true}).click();
  const before=reads(calls),notifications=calls.filter(c=>c.path==='/api/notifications').length,time=await page.locator('.top-date time').innerText();
  await idleSignals(page);
  assert.deepEqual(reads(calls),before,view+' must not refresh planning from timer/focus/visibility while form is idle');
  assert.ok(calls.filter(c=>c.path==='/api/notifications').length>notifications);
  assert.notEqual(await page.locator('.top-date time').innerText(),time);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}}
});
test('actual Home overlapping manual supply reads keep the latest snapshot and block until its response',{timeout:60000},async()=>{
 const {page,state}=await setup('work-orders');try{
  const supply=page.locator('section[aria-label="تأمین دستورهای تولید"]'),manual=page.getByRole('button',{name:'تازه‌سازی اطلاعات برنامه‌ریزی',exact:true});
  await supply.getByRole('button',{name:'لغو باقی‌مانده دستور',exact:true}).click();await supply.locator('textarea').fill('علت لغو محفوظ در پاسخ دیرهنگام');
  state.holdSupply=true;
  async function start(version){state.supplyVersion=version;const n=state.supplyRequests.length;await manual.click();await page.waitForFunction(()=>!document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);for(let i=0;i<30&&state.supplyRequests.length===n;i++)await page.waitForTimeout(20);assert.equal(state.supplyRequests.length,n+1);return state.supplyRequests.at(-1);}
  const first=await start(1),second=await start(2);first.release();await page.waitForTimeout(100);
  assert.equal(await supply.locator('[inert]').count(),1,'older completion must not unblock the latest pending supply read');
  second.release();await supply.getByRole('heading',{name:'SYN-SUPPLY-2 · محصول ساختگی',exact:true}).waitFor();
  const third=await start(3),fourth=await start(4);fourth.release();await supply.getByRole('heading',{name:'SYN-SUPPLY-4 · محصول ساختگی',exact:true}).waitFor();third.release();await page.waitForTimeout(100);
  assert.equal(await supply.getByRole('heading',{name:'SYN-SUPPLY-4 · محصول ساختگی',exact:true}).count(),1);assert.equal(await supply.getByRole('heading',{name:'SYN-SUPPLY-3 · محصول ساختگی',exact:true}).count(),0);assert.equal(await supply.locator('textarea').inputValue(),'علت لغو محفوظ در پاسخ دیرهنگام');assert.equal(state.posts.length,0);
 }finally{await page.close();}
});
test('actual Home work-order draft and selections survive slow successful and failed manual refresh; save still reloads orders',{timeout:120000},async()=>{
 for(const width of [1440,390]){const {page,calls,state,errors}=await setup('work-orders',width);try{
  const form=page.locator('.production-plan-form'),manual=page.getByRole('button',{name:'تازه‌سازی اطلاعات برنامه‌ریزی',exact:true});
  await form.locator('select').first().selectOption(plan.id);await form.locator('[name=bomRevisionId]').selectOption('SYN-BOM');
  await form.locator('#production-order-target-count').fill('27');await form.locator('[name=notes]').fill('پیش‌نویس محفوظ');await form.locator('[name=responsibleName]').selectOption(executor.displayName);
  const snapshot=()=>form.evaluate(el=>({values:Array.from(el.querySelectorAll('input,textarea,select')).map(e=>[e.name,e.value]),dirty:el.dataset.bpaUnsaved}));
  const before=await snapshot();state.hold='/api/production-orders';state.version=1;await manual.click();
  await page.waitForFunction(()=>document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]')?.disabled===true);
  assert.equal(await form.count(),1);assert.deepEqual(await snapshot(),before);assert.equal(await form.getByRole('button',{name:'ثبت و ابلاغ به مجری',exact:true}).isDisabled(),true);
  await page.waitForTimeout(100);assert.equal(typeof state.release,'function');state.release();state.hold=null;
  await manual.waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);
  assert.deepEqual(await snapshot(),before);await page.getByText('SYN-ORDER-1',{exact:true}).first().waitFor();
  state.fail=true;await manual.click();await page.getByRole('alert').filter({hasText:'خطای ساختگی تازه‌سازی'}).waitFor();assert.deepEqual(await snapshot(),before);assert.equal(await form.getByRole('button',{name:'ثبت و ابلاغ به مجری',exact:true}).isDisabled(),true);
  await form.evaluate(el=>el.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(state.posts.length,0,'handler must reject submissions with failed prerequisite reads');
  state.fail=false;await manual.click();await page.waitForFunction(()=>!document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);assert.deepEqual(await snapshot(),before);
  const orderReads=()=>calls.filter(c=>c.path==='/api/production-orders'&&c.method==='GET').length,n=orderReads();
  await form.getByRole('button',{name:'ثبت و ابلاغ به مجری',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.production-plan-form [name=notes]')?.value==='');
  assert.equal(state.posts.length,1);assert.equal(state.posts[0].body.notes,'پیش‌نویس محفوظ');assert.equal(state.posts[0].body.bomRevisionId,'SYN-BOM');assert.ok(orderReads()>n);
  assert.deepEqual(errors,[]);await page.screenshot({path:output+'/manual-'+width+'.png',fullPage:true});
 }finally{await page.close();}}
});
test('actual Home retains other-page polling and pages without operational polling',{timeout:120000},async()=>{
 for(const view of ['bom','progress','material-needs','injection-plan']){const {page,calls,errors}=await setup(view);try{
  const before=reads(calls).length;await idleSignals(page);
  if(view==='bom')assert.ok(reads(calls).length>before,'existing BOM operational poller must continue');else assert.equal(reads(calls).length,before,view+' keeps its existing explicit refresh policy');
  assert.equal(await page.getByRole('button',{name:'تازه‌سازی اطلاعات برنامه‌ریزی',exact:true}).count(),0);assert.deepEqual(errors,[]);
 }finally{await page.close();}}
});
test('actual Home monthly draft keeps product, quantity, priority, notes and dates through manual success/failure; save refreshes plans',{timeout:120000},async()=>{
 for(const width of [1440,390]){const {page,calls,state,errors}=await setup('plan',width);try{
  await page.getByRole('button',{name:'＋ برنامه جدید',exact:true}).click();
  const form=page.locator('.production-plan-form'),manual=page.getByRole('button',{name:'تازه‌سازی اطلاعات برنامه‌ریزی',exact:true});
  await form.locator('.plan-product-row select').first().selectOption('SYN-PRODUCT');
  await form.locator('.plan-product-row input').fill('49');await form.locator('.plan-product-row select').last().selectOption('urgent');await form.locator('[name=notes]').fill('برنامه ماهانه محفوظ');
  await form.getByRole('button',{name:'باز کردن تقویم تاریخ شروع',exact:true}).click();await page.getByRole('dialog',{name:'تقویم تاریخ شروع',exact:true}).locator('.calendar-days button').filter({hasText:/^۱۴$/}).click();
  const snapshot=()=>form.evaluate(el=>Array.from(el.querySelectorAll('input,textarea,select')).map(e=>[e.name,e.value])),before=await snapshot();
  state.hold='/api/production-plans';state.version=1;await manual.click();await page.waitForFunction(()=>document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);
  assert.equal(await form.count(),1);assert.deepEqual(await snapshot(),before);await page.waitForTimeout(100);assert.equal(typeof state.release,'function');state.release();state.hold=null;
  await page.waitForFunction(()=>!document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);assert.deepEqual(await snapshot(),before);
  state.failPath='/api/production-plans';state.fail=true;await manual.click();await page.getByRole('alert').filter({hasText:'خطای ساختگی تازه‌سازی'}).waitFor();assert.deepEqual(await snapshot(),before);
  state.fail=false;await manual.click();await page.waitForFunction(()=>!document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);assert.deepEqual(await snapshot(),before);
  const beforeReads=calls.filter(c=>c.path==='/api/production-plans'&&c.method==='GET').length;
  await form.getByRole('button',{name:'ثبت برنامه تولید',exact:true}).click();await form.waitFor({state:'hidden'});
  const saved=state.posts.find(row=>row.path==='/api/production-plans');assert.equal(saved.body.lines[0].productId,'SYN-PRODUCT');assert.equal(saved.body.lines[0].targetCount,'49');assert.equal(saved.body.lines[0].priority,'urgent');assert.equal(saved.body.notes,'برنامه ماهانه محفوظ');assert.ok(calls.filter(c=>c.path==='/api/production-plans'&&c.method==='GET').length>beforeReads);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}}
});
test('actual Home PPC and orders keep cancellation and injection drafts through slow/error refresh and unrelated new orders',{timeout:120000},async()=>{
 for(const view of ['ppc','work-orders'])for(const width of [1440,390]){const {page,state,errors}=await setup(view,width);try{
  if(view==='ppc')await page.getByRole('tab',{name:'نیاز مواد MRP',exact:true}).click();
  const supply=page.locator('section[aria-label="تأمین دستورهای تولید"]');
  await supply.getByRole('button',{name:'لغو باقی‌مانده دستور',exact:true}).click();const reason=supply.locator('textarea').first();await reason.fill('پیش‌نویس علت لغو محفوظ');
  await supply.getByRole('button',{name:'ساخت پیش‌نویس تزریق',exact:true}).click();
  await supply.getByLabel('عنوان برنامه',{exact:true}).fill('پیش‌نویس تزریق محفوظ');await supply.getByLabel('دستگاه',{exact:true}).selectOption('دستگاه ساختگی');await supply.getByLabel('کسری دستور / قطعه',{exact:true}).selectOption('SYN-ORDER|SYN-PART');await supply.getByLabel('مواد',{exact:true}).selectOption('مواد ساختگی');await supply.getByLabel('ظرفیت برنامه (ساعت)',{exact:true}).fill('4');
  const snapshot=()=>supply.evaluate(el=>Array.from(el.querySelectorAll('input,textarea,select')).map(e=>[e.name,e.value])),before=await snapshot(),manual=page.getByRole('button',{name:'تازه‌سازی اطلاعات برنامه‌ریزی',exact:true});
  state.hold='/api/production-orders';if(view==='work-orders')state.version=1;await manual.click();await page.waitForFunction(()=>document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);
  assert.equal(await reason.count(),1,view+' loading must keep nested drafts mounted');assert.deepEqual(await snapshot(),before);
  assert.equal(await supply.getByRole('button',{name:'بازمحاسبه و رزرو',exact:true}).isDisabled(),true);
  await supply.locator('form').first().evaluate(el=>el.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(state.posts.length,0);
  if(view==='work-orders')for(const name of ['استثنای تغییر BOM','✓ ثبت انجام'])assert.equal(await page.getByRole('button',{name,exact:true}).first().isDisabled(),true);
  await page.waitForTimeout(100);assert.equal(typeof state.release,'function');state.release();state.hold=null;await page.waitForFunction(()=>!document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);
  assert.equal(await reason.count(),1,'new unrelated order must not remount the existing cancellation draft');assert.deepEqual(await snapshot(),before);
  state.fail=true;await manual.click();await page.getByRole('alert').filter({hasText:'خطای ساختگی تازه‌سازی'}).waitFor();assert.equal(await reason.count(),1);assert.deepEqual(await snapshot(),before);assert.equal(await supply.getByRole('button',{name:'بازمحاسبه و رزرو',exact:true}).isDisabled(),true);
  await supply.locator('form').first().evaluate(el=>el.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(state.posts.length,0);assert.deepEqual(errors,[]);
  state.fail=false;await manual.click();await page.waitForFunction(()=>!document.querySelector('button[aria-label="تازه‌سازی اطلاعات برنامه‌ریزی"]').disabled);
  state.failPath='/api/material-needs';state.fail=true;await supply.getByRole('button',{name:'تازه‌سازی کسری مواد',exact:true}).click();await supply.getByRole('alert').filter({hasText:'خطای ساختگی تازه‌سازی'}).waitFor();
  assert.equal(await reason.count(),1);assert.deepEqual(await snapshot(),before);assert.equal(await reason.evaluate(el=>Boolean(el.closest('[inert]'))),true,'failed own supply reads must block native draft controls');
  await supply.locator('form').first().evaluate(el=>el.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await supply.locator('button').filter({hasText:'بازمحاسبه و رزرو'}).evaluate(el=>el.click());assert.equal(state.posts.length,0);
  state.fail=false;await supply.getByRole('button',{name:'تلاش مجدد دریافت کسری مواد',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('section[aria-label="تأمین دستورهای تولید"] [inert]'));assert.deepEqual(await snapshot(),before);
 }finally{await page.close();}}
});
