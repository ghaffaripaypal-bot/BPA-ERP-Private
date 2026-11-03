import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
let server,base;
before(async()=>{const root=fileURLToPath(new URL('../',import.meta.url));server=await createServer({root,configFile:root+'tests/fixtures/operation-vite.config.mjs',css:{postcss:{plugins:[]}},server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}}});await server.listen();base='http://127.0.0.1:'+server.httpServer.address().port;});
after(async()=>server?.close());
for(const width of [1440,390])test('OPS07 approves one mold only in schedule and approval views '+width,{timeout:120000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});try{const page=await browser.newPage({viewport:{width,height:1000}});
 for(const view of ['schedule','approval']){
  await page.goto(base+'/tests/fixtures/injection-workspace.html?role=yazdan');await page.getByRole('heading',{name:'برنامه تزریق',exact:true}).waitFor();
  if(view==='approval')await page.getByRole('tab',{name:/منتظر تأیید یزدان/}).click();else if(width===390)await page.locator('[data-program="P0"] summary').click();
  const selector=id=>view==='approval'?`.approval-parts [data-workbench-record="${id}"]`:width===390?`.injection-plan-cards [data-part="${id}"]`:`.injection-list-table tr[data-workbench-record="${id}"]`;const row=id=>page.locator(selector(id));const settled=async id=>{if(view==='approval')await row(id).waitFor({state:'detached'});else await page.waitForFunction(sel=>document.querySelector(sel)?.textContent.includes('تأییدشده'),selector(id));};
  assert.equal(await row('P0').getByRole('button',{name:'تأیید همین قالب',exact:true}).count(),1);
  await row('P0').getByRole('button',{name:'تأیید همین قالب',exact:true}).click();await page.waitForFunction(()=>window.testPosts.length===1);
  await settled('P0');await row('P0-2').getByRole('button',{name:'تأیید همین قالب',exact:true}).waitFor();
  assert.deepEqual((await page.evaluate(()=>window.testPosts)).map(p=>({id:p.id,action:p.action})),[{id:'P0',action:'approve'}]);
  if(view==='schedule'&&width===390){assert.match(await page.locator('[data-program="P0"] summary').textContent(),/۱.*در انتظار/);assert.match(await row('P0').textContent(),/تأییدشده/);}
  await row('P0-2').getByRole('button',{name:'تأیید همین قالب',exact:true}).click();await page.waitForFunction(()=>window.testPosts.length===2);await settled('P0-2');
  assert.deepEqual((await page.evaluate(()=>window.testPosts)).map(p=>({id:p.id,action:p.action})),[{id:'P0',action:'approve'},{id:'P0-2',action:'approve'}]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 }
 }finally{await browser.close();}
});
for(const width of [1440,390])test('OPS10 explains real delivered materials and searches molds without silently changing their identity '+width,{timeout:120000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});try{const page=await browser.newPage({viewport:{width,height:1000}});
 await page.goto(base+'/tests/fixtures/injection-daily-details.html?ops10');await page.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'راهنمای ثبت فرم تزریق',exact:true}).count(),1);
 assert.equal(await page.getByLabel('ماده / Lot',{exact:true}).inputValue(),'ابتدا سند تحویل مواد از انبار را در فهرست بالا انتخاب کنید.');
 await page.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true}).selectOption('MAT-1');
 const mold=page.getByLabel('قالب',{exact:true}),query=page.getByLabel('جست‌وجوی قالب',{exact:true});
 await query.fill('دوم');assert.equal(await mold.inputValue(),'MOLD-1');assert.equal(await mold.locator('option[value="MOLD-2"]').count(),1);
 await mold.selectOption('MOLD-2');await query.fill('zz-no-result');assert.equal(await mold.inputValue(),'MOLD-2');
 assert.equal(await mold.evaluate(e=>new FormData(e.form).get('moldCode')),'MOLD-2');
 await page.getByRole('button',{name:'پاک‌کردن جست‌وجوی قالب',exact:true}).click();assert.equal(await mold.inputValue(),'MOLD-2');
 await query.fill('MOLD-1');await mold.selectOption('MOLD-1');await query.fill('دوم');await mold.selectOption('MOLD-2');
 await page.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true}).selectOption('MAT-2');assert.equal(await mold.inputValue(),'MOLD-2');assert.equal(await query.inputValue(),'');await page.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true}).selectOption('MAT-1');assert.equal(await mold.inputValue(),'MOLD-1');assert.equal(await query.inputValue(),'');
 assert.equal(await page.getByText('ابتدا درخواست را انتخاب کنید',{exact:true}).count(),0);
 await page.goto(base+'/tests/fixtures/injection-daily-details.html?ops10&archived');await page.getByLabel('مواد تحویل‌گرفته‌شده از انبار',{exact:true}).selectOption('MAT-1');await query.fill('دوم');assert.equal(await mold.inputValue(),'ARCHIVED-MOLD');assert.equal(await mold.evaluate(e=>new FormData(e.form).get('moldCode')),'ARCHIVED-MOLD');await mold.selectOption('MOLD-2');assert.equal(await mold.inputValue(),'MOLD-2');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 }finally{await browser.close();}
});

for(const width of [1440,390])test('OPS07 injection subsection of the shared UI fixture approves only its selected row '+width,{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});try{const page=await browser.newPage({viewport:{width,height:1000}});await page.goto(base+'/tests/fixtures/uiux-report.html?scenario=injection-approval');await page.getByRole('heading',{name:'برنامه تزریق',exact:true}).waitFor();if(width===390)await page.locator('[data-program="INJ-1"] summary').click();const selector=id=>width===390?`.injection-plan-cards [data-part="${id}"]`:`.injection-list-table tr[data-workbench-record="${id}"]`;
 await page.locator(selector('INJ-1')).getByRole('button',{name:'تأیید همین قالب',exact:true}).click();await page.waitForFunction(sel=>document.querySelector(sel)?.textContent.includes('تأییدشده'),selector('INJ-1'));assert.deepEqual(await page.evaluate(()=>JSON.parse(document.body.dataset.batchPayload)),{id:'INJ-1',action:'approve'});await page.locator(selector('INJ-2')).getByRole('button',{name:'تأیید همین قالب',exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 }finally{await browser.close();}
});
