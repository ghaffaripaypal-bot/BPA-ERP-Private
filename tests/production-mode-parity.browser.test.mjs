import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,existsSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {parityApi} from './fixtures/production-mode-parity-api.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
test('actual ModuleForm and FormsView offer both modes to both actors with preserved defaults and guarded drafts',{timeout:240000,skip:!existsSync(root+'/output/azizi-statistics-02271/module-audit/ui-data.json')?'Private component context unavailable':false},async t=>{
 const {chromium}=await import(new URL('file:///'+process.env.USERPROFILE.replaceAll('\\','/')+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
 const out=new URL('../output/production-package-20261027/mode-parity/',import.meta.url);mkdirSync(out,{recursive:true});
 const base={module:JSON.parse(readFileSync(root+'/output/azizi-statistics-02271/module-audit/ui-data.json')),daily:JSON.parse(readFileSync(root+'/output/azizi-statistics-02271/daily-audit/ui-context.json'))};
 const auth=await parityApi(t);
 const vite=await createServer({root,configFile:false,cacheDir:fileURLToPath(new URL('vite/',out)),appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/physical-mode.html'],include:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']},server:{host:'127.0.0.1',port:0,hmr:false,watch:null}});await vite.listen();
 const browser=await chromium.launch({channel:'msedge',headless:true});t.after(async()=>{await browser.close();await vite.close()});
 const evidence=[];const parity=new Map();t.after(()=>writeFileSync(new URL('ui-report.json',out),JSON.stringify({method:'Actual exported forms, existing private component context; local UI-only API interception, no live writes.',evidence},null,2)+'\n'));
 for(const id of ['usr-azizi','usr-yazdan'])for(const width of [1440,390]){
  const context=structuredClone(base);context.daily.currentUser=await auth.actor(id);
  const page=await browser.newPage({viewport:{width,height:1100}});page.setDefaultTimeout(10000);const posts=[];
  await page.addInitScript(c=>window.__physicalContext=c,context);
  await page.route('**/api/**',route=>{const u=new URL(route.request().url());if(route.request().method()==='POST'){posts.push(route.request().postDataJSON());return route.fulfill({status:400,json:{error:'UI payload capture only'}})}if(u.searchParams.has('optionsFor'))return route.fulfill({json:context.module.choices[u.searchParams.get('optionsFor')]||{active:false,routes:[]}});if(u.searchParams.get('action')==='output-warehouses')return route.fulfill({json:{warehouses:context.daily.warehouses}});if(u.searchParams.get('action')==='module-output-sources')return route.fulfill({json:{active:true,sources:[{id:'LOCAL-CANONICAL-SOURCE',workDate:'1405/08/01',remainingQty:100}]}});if(u.pathname==='/api/payroll')return route.fulfill({json:{personnel:context.module.personnel,shifts:context.module.shifts}});if(u.pathname==='/api/master-definitions')return route.fulfill({json:{definitions:[]}});return route.fulfill({json:{records:[],items:[],batches:[],events:[],policy:{}}})});
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/physical-mode.html`);
  const choice=()=>page.getByRole('group',{name:'نوع ثبت جدید'}),modeName=s=>s?'ثبت آمار':'ثبت با گردش انبار';
  const selected=async statistics=>assert.equal(await choice().getByRole('button',{name:modeName(statistics),exact:true}).getAttribute('aria-pressed'),'true');
  await choice().getByRole('button',{name:'ثبت با گردش انبار',exact:true}).waitFor();await selected(id==='usr-azizi');
  const form=page.locator('.module-form');
  for(const statistics of [true,false]){
   await page.evaluate(()=>window.__allowContext=true);await choice().getByRole('button',{name:modeName(!statistics),exact:true}).click();await choice().getByRole('button',{name:modeName(statistics),exact:true}).click();await selected(statistics);
   const controls=await form.locator('input,select,textarea,button').evaluateAll(es=>es.map(e=>({tag:e.tagName,name:e.name||'',id:e.id?.startsWith('_r_')?'':e.id||'',text:e.tagName==='BUTTON'?e.textContent:''})));
   const key=`module-${width}-${statistics}`;if(id==='usr-azizi')parity.set(key,controls);else assert.deepEqual(controls,parity.get(key),'Same mode must preserve identical module fields/helpers for both actors');
   await form.getByRole('button',{name:'+ افزودن نفر کمکی',exact:true}).click();await form.getByLabel('ساعت شروع کمک',{exact:true}).selectOption('08');await form.getByLabel('دقیقه شروع کمک',{exact:true}).selectOption('00');await form.getByLabel('ساعت پایان کمک',{exact:true}).selectOption('09');await form.getByLabel('دقیقه پایان کمک',{exact:true}).selectOption('00');await form.getByLabel('توقف نفر کمکی (دقیقه)',{exact:true}).fill('15');await form.getByText('کارکرد مفید نفر کمکی: ۴۵ دقیقه',{exact:true}).waitFor();await form.getByRole('button',{name:'حذف نفر کمکی 1',exact:true}).click();
   await form.locator('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click();await page.locator('[data-personnel-id]').first().click();await form.locator('select[name="moduleName"]').selectOption({index:1});await form.locator('#module-total-count').fill('7');await form.locator('#module-healthy-count').fill('7');
   const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/api/module-records'));await form.getByRole('button',{name:statistics?'ثبت آمار':'ثبت نهایی فرم',exact:true}).click();await response;
   assert.equal(posts.at(-1).recordMode,statistics?'statistics_only':undefined);assert.equal(posts.at(-1).inventoryPolicy,statistics?'if_available':undefined);
   await form.getByRole('button',{name:'ذخیره پیش‌نویس',exact:true}).click();assert.equal(await page.evaluate(actor=>JSON.parse(localStorage.getItem('bpa-module-draft-'+actor)).recordMode,id),statistics?'statistics_only':'operational');
   await page.reload();await form.getByRole('button',{name:'بازیابی پیش‌نویس',exact:true}).click();await selected(statistics);
   await form.locator('#module-total-count').fill('9');await form.evaluate(f=>f.dataset.bpaUnsaved='true');await page.evaluate(()=>window.__allowContext=false);await choice().getByRole('button',{name:modeName(!statistics),exact:true}).click();await selected(statistics);assert.equal(await form.locator('#module-total-count').inputValue(),'9');
   await page.evaluate(()=>window.__allowContext=true);await choice().getByRole('button',{name:modeName(!statistics),exact:true}).click();await selected(!statistics);assert.equal(await form.locator('#module-total-count').inputValue(),'0');
   await form.getByRole('button',{name:'بازیابی پیش‌نویس',exact:true}).click();await selected(statistics);await page.screenshot({path:fileURLToPath(new URL(`${id}-module-${statistics?'statistics':'operational'}-${width}.png`,out)),fullPage:true});
  }
  await page.evaluate(actor=>{const k='bpa-module-draft-'+actor,d=JSON.parse(localStorage.getItem(k));delete d.recordMode;localStorage.setItem(k,JSON.stringify(d));},id);await page.evaluate(()=>window.__allowContext=true);await form.getByRole('button',{name:'بازیابی پیش‌نویس',exact:true}).click();await selected(id==='usr-azizi');
  await page.getByRole('button',{name:'روزانه آزمایش',exact:true}).click();await selected(id==='usr-azizi');
  for(const statistics of [true,false]){
   await page.evaluate(()=>window.__allowContext=true);await choice().getByRole('button',{name:modeName(statistics),exact:true}).click();await selected(statistics);
   const daily=page.locator(statistics?'.independent-production-statistics':'form.workflow-form');await daily.waitFor();
   const controls=await daily.locator('input,select,textarea,button').evaluateAll(es=>es.map(e=>({tag:e.tagName,name:e.name||'',id:e.id?.startsWith('_r_')?'':e.id||'',text:e.tagName==='BUTTON'?e.textContent:''})));
   const key=`daily-${width}-${statistics}`;if(id==='usr-azizi')parity.set(key,controls);else assert.deepEqual(controls,parity.get(key),'Same mode must preserve identical daily fields');
   if(statistics){await daily.locator('[name="productId"]').selectOption({index:1});await daily.locator('[name="totalCount"]').fill('7')}else{await daily.locator('#workflow-total-count').fill('7');await daily.getByLabel('منبع تولید آمادهٔ تحویل',{exact:true}).selectOption('LOCAL-CANONICAL-SOURCE')}
   await daily.locator('[name="outputLotNumber"]').fill('LOCAL-UI');const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/api/workflow-records'));await daily.locator('button[type="submit"]').click();await response;assert.equal(posts.at(-1).recordMode,statistics?'statistics_only':undefined);assert.equal(posts.at(-1).inventoryPolicy,statistics?'if_available':undefined);if(!statistics)assert.equal(posts.at(-1).sourceModuleId,'LOCAL-CANONICAL-SOURCE');
   await daily.locator(statistics?'[name="totalCount"]':'#workflow-total-count').fill('9');await daily.evaluate(f=>f.dataset.bpaUnsaved='true');await page.evaluate(()=>window.__allowContext=false);await choice().getByRole('button',{name:modeName(!statistics),exact:true}).click();await selected(statistics);assert.equal(await daily.locator(statistics?'[name="totalCount"]':'#workflow-total-count').inputValue(),'9');
   await page.screenshot({path:fileURLToPath(new URL(`${id}-daily-${statistics?'statistics':'operational'}-${width}.png`,out)),fullPage:true});await page.evaluate(()=>window.__allowContext=true);await choice().getByRole('button',{name:modeName(!statistics),exact:true}).click();await selected(!statistics);
  }
  evidence.push({id,width,oldDefaultPreserved:true,bothModesModuleAndDaily:true,sameModeControlsIdentical:true,moduleHelperOpened:true,explicitSavedModesRestoredAfterReload:true,legacyDraftActorFallback:true,unsavedCancelPreservesFields:true,confirmedModeChangeClearsFields:true,payloadModesAndConsumptionPolicy:true});await page.close();
 }
});
