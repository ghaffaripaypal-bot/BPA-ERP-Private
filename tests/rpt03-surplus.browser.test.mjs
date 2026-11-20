import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import fs from 'node:fs';
import XLSX from 'xlsx-js-style';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
let server,base;
test.before(async()=>{server=await createServer({configFile:fileURLToPath(new URL('./fixtures/report-plan-scope-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0,watch:{ignored:['**/output/**']}}});await server.listen();base=`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/report-plan-scope.html`;fs.mkdirSync('output/reports-apk4/rpt03',{recursive:true});});
test.after(async()=>{await server?.close();});

test('existing numeric achievement sorting orders excess percentages in all three views without changing scope',{timeout:60000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,390])for(const view of ['reports','ppc','progress']){
  const page=await browser.newPage({viewport:{width,height:1000}});await page.goto(base+`?view=${view}&report=production&period=1405/08&surplus`);await page.locator('.scope-effective').waitFor();
  const table=page.locator('.scope-table'),ids=()=>table.locator('tbody tr').evaluateAll(rows=>rows.map(r=>r.dataset.planId).filter(id=>['EXACT','HIGH','UNDER'].includes(id))),caption=await page.locator('.scope-effective').innerText();
  if(width===390)await table.getByLabel('مرتب‌سازی جدول').selectOption('6');else await table.locator('thead th').nth(6).getByRole('button').click();
  assert.deepEqual(await ids(),['UNDER','EXACT','HIGH']);
  if(width===390)await table.locator('.table-sort-controls button').click();else await table.locator('thead th').nth(6).getByRole('button').click();
  assert.deepEqual(await ids(),['HIGH','EXACT','UNDER']);assert.equal(await table.locator('tbody tr').count(),5);assert.equal(await page.locator('.scope-effective').innerText(),caption);await page.close();
 }}finally{await browser.close();}
});

test('shared achievement bounds bars, distinguishes 16.6 percent excess and keeps exact tooltip, unknowns and full output',{timeout:120000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{for(const width of [1440,390])for(const view of ['reports','ppc','progress']){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+`?view=${view}&report=production&period=1405/08&surplus`);await page.locator('.scope-effective').waitFor();
  const exact=page.locator('[data-plan-id=EXACT] td').nth(6),bar=exact.getByRole('progressbar');await bar.waitFor({timeout:2000});
  assert.equal(await bar.getAttribute('aria-valuenow'),'100');assert.match(await exact.innerText(),/۱۱۶٫۶٪/);assert.match(await exact.locator('.scope-surplus-badge').innerText(),/\+۱۶٫۶٪/);
  const progress=exact.locator('.scope-progress');await progress.focus();const tooltip=progress.getByRole('tooltip');await tooltip.waitFor({state:'visible'});assert.match(await tooltip.innerText(),/هدف: ۱٬۰۰۰/);assert.match(await tooltip.innerText(),/تولید: ۱٬۱۶۶/);assert.match(await tooltip.innerText(),/۱۱۶٫۶٪/);
  assert.equal(await bar.evaluate(el=>el.firstElementChild.getBoundingClientRect().width<=el.getBoundingClientRect().width+.1),true);
  assert.equal(await page.locator('[data-plan-id=HIGH]').getByRole('progressbar').first().getAttribute('aria-valuenow'),'100');assert.equal(await page.locator('[data-plan-id=UNDER]').getByRole('progressbar').first().getAttribute('aria-valuenow'),'50');
  for(const id of ['UNKNOWN','ZERO']){const cell=page.locator(`[data-plan-id=${id}] td`).nth(6);assert.match(await cell.innerText(),/نامشخص/);assert.equal(await cell.getByRole('progressbar').count(),0);assert.equal(await cell.locator('.scope-surplus-badge').count(),0);}
  assert.match(await page.locator('.scope-achievement').innerText(),/نامشخص/);assert.equal(await page.locator('.scope-achievement [role=progressbar]').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.evaluate(()=>document.fonts.ready);assert.match(await progress.evaluate(el=>getComputedStyle(el).fontFamily),/Vazir/);assert.deepEqual(errors,[]);
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل همه برنامه‌های دامنه'}).click();const file=await download,book=XLSX.readFile(await file.path()),rows=XLSX.utils.sheet_to_json(book.Sheets['برنامه و تولید'],{header:1}),r=rows.find(r=>r[0]==='EXACT');assert.equal(rows.length,6);assert.equal(r[5],1000);assert.equal(r[6],1166);assert.equal(r[9],116.6);assert.equal(typeof r[9],'number');assert.equal(rows.find(r=>r[0]==='UNKNOWN')[9],'نامشخص');
  await page.screenshot({path:`output/reports-apk4/rpt03/${view}-${width}.png`,fullPage:true});
  await page.emulateMedia({media:'print'});await page.pdf({path:`output/reports-apk4/rpt03/${view}-${width}.pdf`,format:'A4',printBackground:true});assert.equal(await page.locator('.scope-table tbody tr:visible').count(),5);assert.equal(await exact.locator('.scope-surplus-badge').isVisible(),true);await page.close();
 }}finally{await browser.close();}
});
