import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createServer} from 'vite';import {fileURLToPath,pathToFileURL} from 'node:url';import {join} from 'node:path';import XLSX from 'xlsx-js-style';import {rpt07Fixture} from './fixtures/rpt07-audit-api.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
let server,base;const fixture=rpt07Fixture();
test.before(async()=>{server=await createServer({configFile:fileURLToPath(new URL('./fixtures/operation-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0,watch:null},plugins:[{name:'rpt07-sqlite-api',configureServer(vite){vite.middlewares.use(async(req,res,next)=>{if(!req.url.startsWith('/api/'))return next();if(!req.url.startsWith('/api/audit-log')){res.writeHead(500);return res.end('Unexpected API');}const result=await fixture.GET(new Request('http://local'+req.url));res.writeHead(result.status,{'Content-Type':'application/json','Date':new Date().toUTCString()});res.end(await result.text());});}}]});await server.listen();base='http://127.0.0.1:'+server.httpServer.address().port+'/tests/fixtures/rpt07-audit.html';});
test.after(async()=>{await server?.close();fixture.db.close();});
const output=process.env.BPA_RPT07_OUTPUT||'output/reports-apk4';fs.mkdirSync(output,{recursive:true});
test('real SQLite audit UI loads only 50 then next page, numbers after sort; full Excel and explicit full print',{timeout:120000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,390]){
 const page=await browser.newPage({viewport:{width,height:1000}}),calls=[],errors=[];let dataRequestAt=0;page.on('request',r=>{if(r.url().includes('/api/')){calls.push(r.url());if(!dataRequestAt)dataRequestAt=Date.now();}});page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'?report=audit&from=1405/06/10&to=1405/06/10');await page.locator('.audit-report tbody tr').nth(49).waitFor();const uiMs=Date.now()-dataRequestAt;const navigationMs=await page.evaluate(()=>performance.now());fs.writeFileSync(output+'/rpt07-navigation-timing-'+width+'.json',JSON.stringify({coldViteNavigationToRowsMs:navigationMs,requestToFirst50RenderedRowsMs:uiMs,scope:'development localhost synthetic'}));assert.ok(uiMs<2000,'Local first data request to 50 rendered rows: '+uiMs);fs.writeFileSync(output+'/rpt07-ui-timing-'+width+'.json',JSON.stringify({requestToFirst50RenderedRowsMs:uiMs,liveNetwork:false}));assert.equal(calls.length,1);assert.equal(new URL(calls[0]).searchParams.get('pageSize'),'50');
 assert.equal(await page.locator('.audit-report tbody tr').count(),50);assert.match(await page.locator('.audit-report tbody tr').first().innerText(),/0600/);assert.doesNotMatch(await page.locator('.audit-report tbody tr').first().locator('td').nth(3).textContent(),/unknown_rpt07/);
 await page.getByRole('button',{name:'صفحه بعد',exact:true}).click();await page.locator('.audit-report tbody tr').first().getByText('۵۱',{exact:true}).waitFor();
 if(width===1440)await page.locator('.audit-report table thead th').nth(4).getByRole('button').click();else await page.locator('.audit-report .table-sort-controls select').selectOption('4');await page.locator('.audit-report tbody tr').first().scrollIntoViewIfNeeded();assert.equal(await page.locator('.audit-report tbody tr').first().locator('td').first().innerText(),'۵۱');await page.locator('.audit-report tbody tr').last().scrollIntoViewIfNeeded();assert.equal(await page.locator('.audit-report tbody tr').last().locator('td').first().innerText(),'۱۰۰');
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل همه نتایج ممیزی',exact:true}).click();const book=XLSX.readFile(await (await download).path());const rows=XLSX.utils.sheet_to_json(book.Sheets['ممیزی']);assert.equal(rows.length,601);assert.equal(book.Workbook.Views[0].RTL,true);assert.equal(new Set(rows.map(row=>row['شناسه رویداد'])).size,601);assert.ok(rows.some(r=>r['شناسه رویداد']==='0000'));assert.equal(JSON.stringify(rows).includes('PRIVATE'),false);
 await page.evaluate(()=>{window.print=()=>{window.__printedAuditRows=document.querySelectorAll('.audit-full-print tbody tr').length;};});await page.getByRole('button',{name:'چاپ کامل نتایج ممیزی',exact:true}).click();await page.waitForFunction(()=>window.__printedAuditRows===601);await page.emulateMedia({media:'print'});assert.equal(await page.locator('.audit-full-print tbody tr:visible').count(),601);const printIds=await page.locator('.audit-full-print tbody tr').evaluateAll(rows=>rows.map(row=>row.cells[6].textContent));assert.equal(new Set(printIds).size,601);assert.equal(printIds[0],'0600');assert.equal(printIds.at(-1),'0000');assert.equal(await page.locator('.audit-full-print tbody tr').first().locator('td:visible').count(),8);await page.pdf({path:output+'/rpt07-full-'+width+'.pdf',format:'A4',printBackground:true});await page.emulateMedia({media:'screen'});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.locator('.audit-report .mobile-card-table tbody tr').first().scrollIntoViewIfNeeded();await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>[...document.fonts].some(font=>font.family.includes('Vazir')&&font.status==='loaded')),true);await page.screenshot({path:output+'/rpt07-'+width+'.png',fullPage:true});await page.close();
 }}finally{await browser.close();}
});
test('audit URL filters, reload/Back, privacy and local first-page API below two seconds',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{const page=await browser.newPage();await page.goto(base+'?report=audit&from=1405/06/10&to=1405/06/10');await page.locator('.audit-report tbody tr').nth(49).waitFor();
 await page.locator('[name=auditArea]').selectOption('inventory');await page.locator('[name=auditUser]').selectOption('ممیز الف');await page.locator('[name=auditSearch]').fill('ساختگی 600');await page.getByRole('button',{name:'اعمال جست‌وجوی ممیزی'}).click();await page.locator('.audit-report tbody tr').getByText('0600',{exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('q'),'ساختگی 600');await page.reload();await page.locator('.audit-report tbody tr').getByText('0600',{exact:true}).waitFor();assert.equal(await page.locator('[name=auditArea]').inputValue(),'inventory');assert.equal(await page.locator('[name=auditUser]').inputValue(),'ممیز الف');assert.equal(await page.locator('[name=auditSearch]').inputValue(),'ساختگی 600');
 await page.locator('[name=auditSearch]').fill('ساختگی 400');await page.getByRole('button',{name:'اعمال جست‌وجوی ممیزی'}).click();await page.locator('.audit-report tbody tr').getByText('0400',{exact:true}).waitFor();await page.goBack();await page.locator('.audit-report tbody tr').getByText('0600',{exact:true}).waitFor();
 const start=performance.now();const response=await page.request.get(new URL('/api/audit-log?report=1&pageSize=50',base).href);const elapsed=performance.now()-start;assert.ok(elapsed<2000);const data=await response.json();assert.equal(data.events.length,50);assert.equal(JSON.stringify(data).includes('PRIVATE'),false);assert.match(data.events[0].createdAt,/T.*Z$/);assert.equal(JSON.parse(data.nextCursor)[0],'2026-09-01 09:30:00');fs.writeFileSync(output+'/rpt07-timing.json',JSON.stringify({localSyntheticApiFirstPageMs:elapsed,rows:601,networkLive:false},null,2));assert.equal(fixture.db.prepare('SELECT COUNT(*) AS n FROM audit_events').get().n,fixture.stats.before);
 }finally{await browser.close();}
});

// Hold browser network boundaries, without replacing the production component or audit API.
async function outputPage(browser){
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),downloads=[];
 page.on('download',download=>downloads.push(download.suggestedFilename()));
 await page.goto(base+'?report=audit');await page.locator('.audit-report tbody tr').nth(49).waitFor();
 await page.evaluate(()=>{window.__auditPrintCalls=0;window.print=()=>{window.__auditPrintCalls++;};});
 return{page,downloads};
}
async function holdExportPage(page){
 let release,held;const gate=new Promise(resolve=>{release=resolve;}),entered=new Promise(resolve=>{held=resolve;});const requests=[],failed=[];let captured=false;
 page.on('requestfailed',request=>{if(request.url().includes('/api/audit-log'))failed.push(request.url());});
 await page.route('**/api/audit-log?*',async route=>{const url=new URL(route.request().url());if(url.searchParams.get('pageSize')==='100'){requests.push(url.href);if(url.searchParams.has('cursor')&&!captured){captured=true;held(url.href);await gate;}}try{await route.continue();}catch{/* An aborted held request has no response to deliver. */}});
 return{entered,release,requests,failed};
}
for(const [kind,leave]of [['print','tab'],['excel','tab'],['excel','filter']])test('cancel '+kind+' traversal when changing '+leave,{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});let held;
 try{const {page,downloads}=await outputPage(browser);held=await holdExportPage(page);
 await page.getByRole('button',{name:kind==='print'?'چاپ کامل نتایج ممیزی':'اکسل همه نتایج ممیزی',exact:true}).click();const url=await held.entered;
 if(leave==='tab'){await page.getByRole('tab',{name:'نفر-ساعت محصول',exact:true}).click();await page.locator('.audit-report').waitFor({state:'detached'});}
 else{await page.locator('[name=auditArea]').selectOption('inventory');await page.locator('.audit-report tbody tr').nth(49).waitFor();}
 held.release();await page.waitForTimeout(900);
 assert.equal(await page.evaluate(()=>window.__auditPrintCalls),0,'stale output must not print the active report');assert.deepEqual(downloads,[],'stale output must not download');assert.equal(held.requests.length,2,'traversal must stop at the held second page');assert.ok(held.failed.includes(url),'held network request must be aborted');
 if(leave==='filter'){assert.equal(await page.locator('[name=auditArea]').inputValue(),'inventory');assert.equal(await page.getByRole('button',{name:'اکسل همه نتایج ممیزی',exact:true}).isEnabled(),true);assert.equal(await page.locator('.audit-report .form-error').count(),0);}
 }finally{held?.release();await browser.close();}
});
test('Excel filter change while the real dynamic import is held cannot download an old scope',{timeout:30000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});let release;
 try{const {page,downloads}=await outputPage(browser);let enter;const held=new Promise(resolve=>{enter=resolve;}),gate=new Promise(resolve=>{release=resolve;});let imports=0;
 await page.route('**/*xlsx-js-style*',async route=>{imports++;enter(route.request().url());await gate;await route.continue();});
 await page.getByRole('button',{name:'اکسل همه نتایج ممیزی',exact:true}).click();await held;
 await page.locator('[name=auditArea]').selectOption('inventory');await page.locator('.audit-report tbody tr').nth(49).waitFor();
 const imported=page.waitForResponse(response=>response.url().includes('xlsx-js-style'));release();await imported;await page.waitForTimeout(700);
 assert.ok(imports>0,'hold the actual browser module import');assert.deepEqual(downloads,[],'guard must run again after await import');assert.equal(await page.evaluate(()=>window.__auditPrintCalls),0);assert.equal(await page.locator('[name=auditArea]').inputValue(),'inventory');assert.equal(await page.getByRole('button',{name:'اکسل همه نتایج ممیزی',exact:true}).isEnabled(),true);assert.equal(await page.locator('.audit-report .form-error').count(),0);
 const freshDownload=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل همه نتایج ممیزی',exact:true}).click();const freshBook=XLSX.readFile(await(await freshDownload).path()),freshRows=XLSX.utils.sheet_to_json(freshBook.Sheets['ممیزی']);assert.equal(freshRows.length,301,'new scope can still export all inventory events');assert.ok(freshRows.every(row=>row['بخش']==='انبار و موجودی'));
 }finally{release?.();await browser.close();}
});
