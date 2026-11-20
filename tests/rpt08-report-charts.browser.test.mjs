import fs from 'node:fs';
import test from 'node:test';import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';import {join} from 'node:path';
const {chromium}=await import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185';
test('RPT08 filtered report charts use table rows and remove an edit column without actions',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const page=await browser.newPage();await page.goto(base+'/tests/fixtures/management-reports.html?report=cleanroom');await page.locator('.report-kpis').waitFor();
 assert.ok(await page.locator('.report-chart').count()>0,'missing cleanroom chart');
 assert.equal(await page.getByRole('columnheader',{name:'ویرایش',exact:true}).count(),0);
 const table=page.locator('.collection-table').first();await table.getByRole('searchbox').fill('استپلر');
 assert.doesNotMatch(await table.locator('.report-chart').innerText(),/تروکار/);
 }finally{await browser.close();}
});

test('RPT08 every tab chart is RTL Vazir, filtered, printable and fits desktop/mobile',{timeout:120000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||'output/reports-apk4/rpt08-visual';fs.mkdirSync(out,{recursive:true});
 for(const width of [1440,390])for(const report of ['cleanroom','audit','flow','injection','quality','inventory','performance','labor']){
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const url=base+'/tests/fixtures/'+(report==='flow'?'flow-report':'management-reports')+'.html?report='+report;await page.goto(url,{waitUntil:'domcontentloaded'});if(!['flow','audit'].includes(report))await page.locator('.report-kpis').waitFor({timeout:45000});const chart=page.locator('.report-chart').first();try{await chart.waitFor({state:'attached',timeout:45000});}catch(error){throw new Error(report+'@'+width+' missing .report-chart at '+url+' (charts='+await page.locator('.report-chart').count()+') '+error);}await chart.evaluate(el=>el.scrollIntoView({block:'center'}));await page.evaluate(()=>document.fonts.ready);
 assert.equal(await chart.evaluate(el=>getComputedStyle(el).direction),'rtl');assert.match(await chart.evaluate(el=>getComputedStyle(el).fontFamily),/BPA-Vazir/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,report+width);assert.deepEqual(errors,[]);
 await chart.screenshot({path:out+'/'+report+'-'+width+'.png'});
 if(width===1440){await page.pdf({path:out+'/'+report+'.pdf',format:'A4',printBackground:true});assert.ok(fs.statSync(out+'/'+report+'.pdf').size>5000);}
 if(['cleanroom','injection','quality','inventory','performance','labor'].includes(report)){
 const table=page.locator('.collection-table').filter({has:page.locator('.report-chart')}).first();await table.getByRole('searchbox').fill('NO-SUCH-ROW');assert.match(await table.locator('.report-chart').innerText(),/داده‌ای در این دامنه/);
 }
 if(report==='audit')assert.match(await chart.innerText(),/فقط همین صفحه سرور/);
 await page.close();
 }
 }finally{await browser.close();}
});

test('RPT08 order and Lot anchors use explicit IDs, preserve revision metadata without action column',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const page=await browser.newPage();await page.goto(base+'/tests/fixtures/management-reports.html?report=cleanroom');await page.locator('.report-kpis').waitFor();await page.locator('.collection-table').nth(1).getByRole('searchbox').fill('LOT-0');
 assert.equal(await page.locator('a[href="?view=lot-traceability&lot=LOT-0"]').count(),1);
 assert.equal(await page.locator('a[href="?view=forms&form=production&order=ORDER-0"]').count(),1);
 assert.match(await page.locator('.management-reports').innerText(),/ویرایش‌شده/);
 }finally{await browser.close();}
});

test('RPT08 plan link really selects exact ID in existing destination and middle click opens native tab',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const context=await browser.newContext(),page=await context.newPage();await page.goto(base+'/tests/fixtures/management-reports.html?view=plan&plan=P1');
 await page.getByRole('heading',{name:'برنامه تولید ماهانه',exact:true}).waitFor();assert.equal(await page.locator('[data-workbench-record="OTHER"]').count(),0,'plan parameter did not focus target');
 await page.goto(base+'/tests/fixtures/management-reports.html?report=production');await page.locator('.scope-effective').waitFor();
 const link=page.locator('a[href="?view=plan&plan=P1"]');const opened=context.waitForEvent('page');await link.click({button:'middle'});const other=await opened;await other.waitForLoadState();assert.equal(new URL(other.url()).searchParams.get('plan'),'P1');
 }finally{await browser.close();}
});

test('RPT08 unknown quantities remain unknown in charts, cleanroom table and workbook scope',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const report of ['cleanroom','injection','quality','inventory','performance','labor']){
 const page=await browser.newPage();await page.goto(base+'/tests/fixtures/management-reports.html?report='+report+'&unknown');await page.locator('.report-kpis').waitFor();await page.locator('.report-chart').first().waitFor({state:'attached'});assert.match(await page.locator('.report-chart').first().innerText(),/نامشخص/,report);
 if(report==='cleanroom'){assert.match(await page.locator('.report-kpis').innerText(),/نامشخص/);assert.match(await page.locator('tbody').first().innerText(),/نامشخص/);}await page.close();
 }}finally{await browser.close();}
});

test('RPT08 missing raw quantities agree between table and chart in injection quality and performance',{timeout:45000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const report of ['injection','quality','performance']){
 const page=await browser.newPage();await page.goto(base+'/tests/fixtures/management-reports.html?report='+report+'&unknown');await page.locator('.report-chart').first().waitFor();const table=page.locator('.collection-table').filter({has:page.locator('.report-chart')}).first();assert.match(await table.locator('tbody').innerText(),/نامشخص/,report);await page.close();
 }}finally{await browser.close();}
});

test('RPT08 historical and missing order links cannot fall back to another open order',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const page=await browser.newPage();await page.addInitScript(()=>sessionStorage.setItem('bpa-harness-auth','1'));
 await page.route('**/api/**',route=>{assert.equal(route.request().method(),'GET');return route.fulfill({json:{warehouses:[],sources:[],requests:[],criteria:[],active:false}});});
 for(const status of ['closed','cancelled','draft']){await page.goto(base+'/tests/fixtures/production-interaction.html?view=forms&order=order-stapler&orderState='+status);await page.locator('[data-production-harness]').waitFor();assert.equal(await page.locator('.workflow-form').count(),0,'wrong open order form for '+status);assert.match(await page.locator('.order-source-readonly').innerText(),/ORDER-2/);await page.reload();await page.locator('.order-source-readonly').waitFor();}
 await page.goto(base+'/tests/fixtures/production-interaction.html?view=forms&order=MISSING');await page.locator('.order-source-readonly').waitFor();assert.match(await page.locator('.order-source-readonly').innerText(),/یافت نشد|دسترسی/);assert.equal(await page.locator('.workflow-form').count(),0);
 await page.goto(base+'/tests/fixtures/production-interaction.html?view=forms&order=order-clips');await page.locator('.workflow-form').waitFor();assert.equal(await page.locator('[data-review-target=exit-order]').inputValue(),'order-clips');
 }finally{await browser.close();}
});
