import test from 'node:test';import {createServer} from 'vite';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';import fs from 'node:fs';import {pathToFileURL} from 'node:url';import {join} from 'node:path';import XLSX from 'xlsx-js-style';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
let fixtureServer;let base;
test.before(async()=>{let origin=process.env.BPA_SCOPE_PREVIEW;if(!origin){fixtureServer=await createServer({configFile:fileURLToPath(new URL('./fixtures/report-plan-scope-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}}});await fixtureServer.listen();origin='http://127.0.0.1:'+fixtureServer.httpServer.address().port;}if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Local fixture only');base=origin+'/tests/fixtures/report-plan-scope.html';fs.mkdirSync('output/reports-scope-02282',{recursive:true});});test.after(async()=>{await fixtureServer?.close();});

test('default month comes from the API despite a skewed device; every KPI states the full API scope',{timeout:120000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const view of ['reports','ppc','progress']){
  const page=await browser.newPage({viewport:{width:390,height:1000}});
  await page.addInitScript(()=>{const OriginalDate=Date;window.Date=class extends OriginalDate{constructor(...args){super(...(args.length?args:['2032-01-01T00:00:00Z']));}static now(){return OriginalDate.parse('2032-01-01T00:00:00Z');}};});
  const expected=await (await page.request.get(new URL('/api/production-kpis',base).href)).json();
  await page.goto(base+`?view=${view}&report=production`);
  await page.locator('.scope-effective').waitFor();
  assert.equal(new URL(await page.url()).searchParams.get('period'),expected.scope.period,'URL must adopt the authoritative API month');
  assert.equal(JSON.parse(await page.locator('.scope-effective').getAttribute('data-scope')).period,expected.scope.period);
  const first=await page.evaluate(()=>window.scopeCalls.find(url=>url.startsWith('/api/production-kpis')));
  assert.equal(new URL(first,base).searchParams.has('period'),false,'initial GET must not pin the skewed device month');
  await page.locator('[name=kpiOverdue]').check();await page.locator('.scope-effective').filter({hasText:'معوقه'}).waitFor();
  await page.locator('[name=kpiProduct]').selectOption('PRODUCT2');
  await page.waitForFunction(()=>document.querySelector('.scope-effective')?.getAttribute('data-scope')?.includes('PRODUCT2'));
  for(const text of await page.locator('.scope-kpis article small').allTextContents()){
   assert.match(text,/PRODUCT۲|PRODUCT2/,'each card carries the API product identity');
   assert.match(text,/شامل برنامه‌های فعال ماه‌های قبل/,'each card carries the overdue selection even if zero plans are overdue');
  }
  await page.close();
 }}finally{await browser.close();}
});

test('each KPI caption identifies selected product and overdue mode even without overdue rows',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{const page=await browser.newPage({viewport:{width:390,height:1000}});
  await page.goto(base+'?view=reports&report=production&period=1405/08&include_overdue=true&product_id=PRODUCT2');
  await page.locator('.scope-effective').waitFor();
  assert.equal(await page.locator('.scope-kpis article small').count(),4);
  for(const text of await page.locator('.scope-kpis article small').allTextContents()){
   assert.match(text,/PRODUCT۲|PRODUCT2/);
   assert.match(text,/شامل برنامه‌های فعال ماه‌های قبل/);
  }
 }finally{await browser.close();}
});
test('actual Reports PPC and Progress share SQLite service cohort at desktop/mobile and export same full filtered scope',{timeout:120000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  for(const width of [1440,390])for(const view of ['reports','ppc','progress']){
   const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+`?view=${view}&report=production&period=1405/08`);await page.locator('.scope-effective').waitFor();
   assert.equal(await page.locator('.scope-table tbody tr').count(),14);assert.match(await page.locator('.scope-kpis').innerText(),/۴۸٬۰۷۲/);assert.match(await page.locator('.scope-kpis').innerText(),/۱۳٬۴۰۹/);
   await page.locator('[name=kpiOverdue]').check();await page.getByText('AP0506-03؛ OLD',{exact:true}).waitFor();assert.equal(await page.locator('.scope-table tbody tr').count(),15);assert.match(await page.locator('.scope-kpis').innerText(),/۵۶٬۰۷۲/);assert.match(await page.locator('.scope-kpis').innerText(),/۱۴٬۴۰۹/);
   assert.equal(new URL(page.url()).searchParams.get('include_overdue'),'true');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>[...document.fonts].some(f=>f.family.includes('Vazir')&&f.status==='loaded')),true);assert.deepEqual(errors,[]);
   const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل همه برنامه‌های دامنه'}).click();const file=await download;const book=XLSX.readFile(await file.path());assert.equal(XLSX.utils.sheet_to_json(book.Sheets['برنامه و تولید'],{header:1}).length,16);const scopeRows=XLSX.utils.sheet_to_json(book.Sheets['دامنه و تعریف'],{header:1});assert.ok(scopeRows.some(r=>r[0]==='include_overdue'&&r[1]==='true'));assert.ok(scopeRows.some(r=>r[0]==='هدف'&&r[1]===56072));
   await page.screenshot({path:`output/reports-scope-02282/${view}-${width}.png`,fullPage:true});
   if(view==='reports'&&width===1440){await page.emulateMedia({media:'print'});await page.pdf({path:'output/reports-scope-02282/scope-full.pdf',format:'A4',printBackground:true});assert.equal(await page.locator('.scope-table tbody tr:visible').count(),15);assert.ok(fs.statSync('output/reports-scope-02282/scope-full.pdf').size>1000);}
   await page.close();
  }
 }finally{await browser.close();}
});
test('scope controls survive reload/back, product options stay stable and source incompleteness is visible',{timeout:45000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage();await page.goto(base+'?view=reports&report=production&period=1405/08&partial');await page.locator('.scope-warning').waitFor();assert.match(await page.locator('.scope-kpis').innerText(),/جزئی/);assert.match(await page.locator('.scope-achievement').innerText(),/نامشخص/);
 await page.locator('[name=kpiProduct]').selectOption('PRODUCT2');await page.locator('.scope-table tbody tr').waitFor();assert.equal(await page.locator('.scope-table tbody tr').count(),1);assert.equal(await page.locator('[name=kpiProduct] option').count(),3);await page.reload();await page.locator('.scope-effective').waitFor();assert.equal(await page.locator('[name=kpiProduct]').inputValue(),'PRODUCT2');await page.locator('[name=kpiProduct]').selectOption('PRODUCT');await page.locator('.scope-table tbody tr').nth(12).waitFor();await page.goBack();await page.locator('.scope-effective').waitFor();assert.equal(await page.locator('[name=kpiProduct]').inputValue(),'PRODUCT2');
 }finally{await browser.close();}
});
test('late data cannot replace current scope; failure and operational-role access never show false private zero',{timeout:45000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage();await page.goto(base+'?view=progress&period=1405/08&late');await page.locator('[name=kpiOverdue]').check();await page.locator('.scope-effective').waitFor();await new Promise(r=>setTimeout(r,700));assert.equal(await page.locator('.scope-table tbody tr').count(),15);
 await page.goto(base+'?view=reports&report=production&error');await page.getByRole('alert').waitFor();assert.equal(await page.locator('.scope-kpis').count(),0);assert.equal(await page.getByRole('button',{name:'اکسل همه برنامه‌های دامنه'}).isDisabled(),true);
 for(const view of ['reports','ppc','progress']){await page.goto(base+`?view=${view}&report=production&ordinary`);await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>window.scopeCalls.some(u=>u.startsWith('/api/production-kpis'))),false);assert.equal(await page.locator('.scope-kpis').count(),0);}
 }finally{await browser.close();}
});
test('actual monthly plan before parent BOM uses ten child-ID chains and exposes four unknowns in all three views',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const view of ['reports','ppc','progress']){const page=await browser.newPage({viewport:{width:390,height:1000}});await page.goto(base+`?view=${view}&report=production&period=1405/08&lineage`);await page.locator('.scope-warning').waitFor();assert.equal(await page.locator('.scope-table tbody tr').count(),14);assert.equal(await page.locator('[name=kpiProduct] option').count(),2);
 await page.locator('[name=kpiProduct]').selectOption('PRODUCT');await page.locator('.scope-table tbody tr').nth(9).waitFor();assert.equal(await page.locator('.scope-table tbody tr').count(),10);assert.match(await page.locator('.scope-warning').innerText(),/دامنه کامل نیست/);assert.equal(await page.locator('.scope-product-lineage summary').filter({hasText:'BOM دستور اجرایی مرتبط'}).count(),10);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل همه برنامه‌های دامنه'}).click();const file=await download,book=XLSX.readFile(await file.path()),rows=XLSX.utils.sheet_to_json(book.Sheets['ردیابی هویت محصول'],{header:1});assert.ok(rows.some(r=>r[5]==='ORDER0'&&r[6]==='R'&&r[7]==='PRODUCT'));assert.ok(rows.some(r=>r[0]==='P13'));assert.equal(XLSX.utils.sheet_to_json(book.Sheets['برنامه و تولید'],{header:1}).length,11);
 await page.close();}}finally{await browser.close();}
});
test('shared table retains numeric and month header/mobile sorting without changing cohort or full numeric exports',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:1000}});await page.goto(base+'?view=progress&period=1405/08&include_overdue=true');await page.locator('.scope-effective').waitFor();const table=page.locator('.scope-table');assert.ok(await table.locator('thead .table-sort').count()>0,'existing sort headers must remain available');
 const ids=()=>table.locator('tbody tr').evaluateAll(rows=>rows.map(r=>r.getAttribute('data-plan-id'))),original=await ids(),kpis=await page.locator('.scope-kpis').innerText(),caption=await page.locator('.scope-effective').innerText();assert.equal(original[0],'P0');assert.equal(original.at(-1),'OLD');
 await table.locator('thead th').nth(2).getByRole('button').click();assert.equal((await ids()).at(-1),'P0');await table.locator('thead th').nth(2).getByRole('button').click();assert.equal((await ids())[0],'P0');
 await table.locator('thead th').nth(1).getByRole('button').click();assert.equal((await ids())[0],'OLD');await table.locator('thead th').nth(1).getByRole('button').click();assert.equal((await ids()).at(-1),'OLD');
 if(width===390){await table.getByLabel('مرتب‌سازی جدول').selectOption('2');assert.equal((await ids()).at(-1),'P0');await table.locator('.table-sort-controls button').click();assert.equal((await ids())[0],'P0');await table.getByLabel('مرتب‌سازی جدول').selectOption('1');assert.equal((await ids())[0],'OLD');}assert.deepEqual((await ids()).slice().sort(),original.slice().sort());assert.equal(await page.locator('.scope-kpis').innerText(),kpis);assert.equal(await page.locator('.scope-effective').innerText(),caption);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل همه برنامه‌های دامنه'}).click();const file=await download,book=XLSX.readFile(await file.path()),rows=XLSX.utils.sheet_to_json(book.Sheets['برنامه و تولید'],{header:1});assert.equal(rows.length,16);assert.equal(rows[1][0],'P0');assert.equal(rows.at(-1)[0],'OLD');assert.equal(rows[1][5],48059);assert.equal(book.Sheets['برنامه و تولید'].F2.t,'n');
 await page.emulateMedia({media:'print'});await page.pdf({path:`output/reports-scope-02282/scope-sorted-${width}.pdf`,format:'A4',printBackground:true});assert.equal(await table.locator('tbody tr:visible').count(),15);assert.equal(await table.locator('thead .table-sort span:visible').count(),0,'sorting arrow glyphs must not introduce a fallback font in PDF');await page.close();}}finally{await browser.close();}
});
