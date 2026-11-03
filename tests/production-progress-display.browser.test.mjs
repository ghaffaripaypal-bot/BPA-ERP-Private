import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'vite';import {fileURLToPath} from 'node:url';import {mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');let server,browser,base;
test.before(async()=>{await mkdir('output/production-progress-display-20261103',{recursive:true});server=await createServer({cacheDir:'output/production-progress-display-20261103/cache-'+process.pid,configFile:fileURLToPath(new URL('fixtures/operation-vite.config.mjs',import.meta.url)),plugins:process.env.BPA_PROGRESS_BASELINE==='1'?[{name:'exact-pre-fix-hook',enforce:'pre',load(id){if(id.replaceAll('\\','/').endsWith('/app/components/useScopedProductionKpis.ts'))return execFileSync('git',['show','ba05eae3:app/components/useScopedProductionKpis.ts'],{encoding:'utf8'});}}]:[],css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,hmr:false,watch:{ignored:['**/output/**']}}});await server.listen();base=`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/production-progress-display.html?period=1405/08`;browser=await chromium.launch({channel:'msedge',headless:true});});test.after(async()=>{await browser?.close();await server?.close();});
test('each plan schematic uses its own target and retains exact unknown and surplus at 1440/390',{timeout:120000},async()=>{
 for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:1000}});try{await page.goto(base,{waitUntil:'commit'});await page.locator('.scope-effective').waitFor();assert.match(await page.locator('.scope-warning').innerText(),/نامشخص/);assert.match(await page.locator('.scope-kpis').innerText(),/۷۰۰/);
  const schematic=page.getByRole('figure',{name:'پیشرفت هر برنامه نسبت به هدف خودش'});await schematic.waitFor({timeout:10000});
  const small=schematic.locator('[data-plan-id="SMALL"]'),large=schematic.locator('[data-plan-id="LARGE"]');
  assert.equal(await small.getByRole('progressbar').getAttribute('aria-valuenow'),'50');assert.equal(await large.getByRole('progressbar').getAttribute('aria-valuenow'),'50');
  assert.equal(await small.locator('.scope-progress-fill').evaluate(el=>el.style.width),'50%');assert.equal(await large.locator('.scope-progress-fill').evaluate(el=>el.style.width),'50%');
  assert.equal(await schematic.locator('[data-plan-id="OVER"]').getByRole('progressbar').getAttribute('aria-valuenow'),'100');assert.match(await schematic.locator('[data-plan-id="OVER"]').innerText(),/۱۴۰٪/);
  for(const id of ['UNKNOWN','ZERO']){assert.equal(await schematic.locator(`[data-plan-id="${id}"]`).getByRole('progressbar').count(),0);assert.match(await schematic.locator(`[data-plan-id="${id}"]`).innerText(),/نامشخص/);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:`output/production-progress-display-20261103/progress-${width}.png`,fullPage:true});
 }finally{await page.close();}}
});
test('same-scope polling preserves visible snapshot and refreshes independent target changes; errors fail closed',{timeout:90000},async()=>{
 const page=await browser.newPage();try{await page.goto(base,{waitUntil:'commit'});await page.locator('.scope-effective').waitFor();const initial=await page.evaluate(()=>window.__progressCalls);
  await page.evaluate(()=>{window.__holdNextProgress=true;window.__nextTarget=200;window.__sameProgress();});
  await page.waitForFunction(n=>window.__progressCalls===n+1&&typeof window.__releaseProgress==='function',initial,{timeout:10000});
  assert.equal(await page.locator('.scope-effective').count(),1);assert.equal(await page.locator('.scope-plan-progress [data-plan-id="SMALL"]').getByRole('progressbar').getAttribute('aria-valuenow'),'50');
  assert.equal(await page.getByRole('button',{name:'اکسل همه برنامه‌های دامنه'}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'چاپ / ذخیره PDF دامنه'}).isDisabled(),true);
  await page.evaluate(()=>window.__releaseProgress());await page.waitForFunction(()=>document.querySelector('.scope-plan-progress [data-plan-id="SMALL"] [role="progressbar"]')?.getAttribute('aria-valuenow')==='25');
  await page.evaluate(()=>window.__changeProgress());await page.waitForFunction(n=>window.__progressCalls===n+2,initial);await page.waitForFunction(()=>document.querySelector('.scope-plan-progress [data-plan-id="SMALL"] [role="progressbar"]')?.getAttribute('aria-valuenow')==='37.5');
  await page.locator('[name=kpiOverdue]').check();await page.waitForFunction(()=>new URL(location.href).searchParams.get('include_overdue')==='true');await page.locator('.scope-effective').waitFor();
  assert.match(await page.locator('.scope-effective').innerText(),/ماه‌های قبل/);await page.goBack();await page.locator('.scope-effective').waitFor();assert.equal(await page.locator('[name=kpiOverdue]').isChecked(),false);
  await page.evaluate(()=>{window.__failProgress=true;window.__sameProgress();});await page.getByRole('alert').waitFor();assert.equal(await page.locator('.scope-plan-progress').count(),0);assert.equal(await page.getByRole('button',{name:'اکسل همه برنامه‌های دامنه'}).isDisabled(),true);
 }finally{await page.close();}
});
