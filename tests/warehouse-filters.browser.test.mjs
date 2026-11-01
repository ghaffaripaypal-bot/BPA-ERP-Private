import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const out='output/warehouse-filters-02279';
test('WH-04 actual warehouse filters: fresh all, chips, URL Back, invalid scope and complete exports',{timeout:180000},async t=>{
 await mkdir(out,{recursive:true});
 const vite=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),cacheDir:out+'/vite-cache',configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{entries:['tests/fixtures/warehouse-filters.html']},server:{host:'127.0.0.1',port:0,watch:null}});
 await vite.listen();t.after(()=>vite.close());const base='http://127.0.0.1:'+vite.httpServer.address().port+'/tests/fixtures/warehouse-filters.html';
 const browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'msedge',headless:true});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const p=await browser.newPage({viewport:{width,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'?foo=keep');
  const select=p.locator('.fields.two select').first();await select.waitFor().catch(async e=>{console.log('ERRORS',errors,'BODY',await p.locator('body').innerText());throw e});
  assert.equal(await select.inputValue(),'all','fresh entry must not silently choose keeper warehouse');
  const body=p.locator('.warehouse-stock-table tbody');assert.ok((await p.locator('body').innerText()).includes('همهٔ انبارهای مجاز'));
  assert.equal(await body.locator('tr').count(),width===390?20:100);
  await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));assert.equal(await body.locator('tr').count(),129);await p.pdf({path:out+`/all-${width}.pdf`,format:'A4',printBackground:true});await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await p.waitForFunction(n=>document.querySelectorAll('.warehouse-stock-table tbody tr').length===n,width===390?20:100);
  // Print cancel lifecycle: no PDF call; beforeprint expands and afterprint restores screen pagination.
  await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));assert.equal(await body.locator('tr').count(),129);
  await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await p.waitForFunction(n=>document.querySelectorAll('.warehouse-stock-table tbody tr').length===n,width===390?20:100);
  await select.selectOption('B');await p.waitForURL(/stockWarehouse=B/);assert.equal(new URL(p.url()).searchParams.get('foo'),'keep');assert.ok((await body.innerText()).includes('قطعه فقط کلین‌روم'));assert.ok(!(await body.innerText()).includes('هولدر صفر'));
  await p.getByLabel('جست‌وجوی موجودی',{exact:true}).fill('ولو');await p.waitForURL(/stockQuery=/);
  await p.getByRole('button',{name:'حذف فیلتر جست‌وجوی موجودی',exact:true}).click();assert.equal(await select.inputValue(),'B');
  await p.getByRole('button',{name:'حذف فیلتر انبار',exact:true}).click();assert.equal(await select.inputValue(),'all');assert.equal(new URL(p.url()).searchParams.get('foo'),'keep');
  await p.evaluate(()=>history.back());await p.waitForFunction(()=>new URLSearchParams(location.search).get('stockWarehouse')==='B');await p.waitForFunction(()=>document.querySelector('select').value==='B');assert.equal(new URL(p.url()).searchParams.get('foo'),'keep');
  await p.goto(base+'?stockWarehouse=B&stockQuery='+encodeURIComponent('فقط'));await select.waitFor();await p.waitForFunction(()=>document.querySelector('select').value==='B');assert.ok((await body.innerText()).includes('قطعه فقط کلین‌روم'));
  const download= p.waitForEvent('download');await p.getByRole('button',{name:'خروجی Excel موجودی',exact:true}).click();const d=await download;await d.saveAs(out+`/filtered-${width}.xlsx`);
  const XLSX=(await import('xlsx')).default;const wb=XLSX.readFile(out+`/filtered-${width}.xlsx`);const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);assert.equal(rows.length,1);assert.equal(rows[0]['کالا'],'قطعه فقط کلین‌روم');
  await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));assert.equal(await body.locator('tr').count(),1);await p.pdf({path:out+`/filtered-${width}.pdf`,format:'A4',printBackground:true});await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await p.screenshot({path:out+`/filtered-${width}.png`,fullPage:true});await p.getByLabel('جست‌وجوی موجودی',{exact:true}).fill('هیچ نتیجه');await p.getByRole('button',{name:'نمایش همه انبارهای مجاز',exact:true}).click();assert.equal(await select.inputValue(),'all');assert.equal(await p.getByLabel('جست‌وجوی موجودی',{exact:true}).inputValue(),'');
  const allDownload=p.waitForEvent('download');await p.getByRole('button',{name:'خروجی Excel موجودی',exact:true}).click();await (await allDownload).saveAs(out+`/all-${width}.xlsx`);const allBook=XLSX.readFile(out+`/all-${width}.xlsx`);assert.equal(XLSX.utils.sheet_to_json(allBook.Sheets[allBook.SheetNames[0]]).length,129);
  await p.goto(base+'?stockWarehouse=PRIVATE&keep=1');await select.waitFor();await p.waitForFunction(()=>document.querySelector('select').value==='all');assert.ok(!new URL(p.url()).searchParams.has('stockWarehouse'));assert.equal(new URL(p.url()).searchParams.get('keep'),'1');assert.ok(!(await p.locator('body').innerText()).includes('PRIVATE'));
  await select.selectOption('B');await p.locator('[data-restrict]').click();await p.waitForFunction(()=>document.querySelector('select').value==='all');assert.ok(!(await body.innerText()).includes('قطعه فقط کلین‌روم'));assert.ok(!new URL(p.url()).searchParams.has('stockWarehouse'));assert.equal(await select.locator('option[value="B"]').count(),0);
  await p.goto(base+'?foo=keep&stockWarehouse=B&stockQuery='+encodeURIComponent('ولو'));await select.waitFor();await p.waitForFunction(()=>document.querySelector('select').value==='B');
  const sameUser=await p.locator('main').getAttribute('data-fixture-user');await p.locator('[data-scope-shrink]').click();
  await p.waitForFunction(()=>document.querySelector('select').value==='all');
  assert.equal(await p.locator('main').getAttribute('data-fixture-user'),sameUser,'scope shrink must keep the same user ID');
  assert.equal(await p.getByLabel('جست‌وجوی موجودی',{exact:true}).inputValue(),'ولو','same-account scope shrink preserves search');
  assert.equal(new URL(p.url()).searchParams.get('stockQuery'),'ولو');assert.equal(new URL(p.url()).searchParams.get('foo'),'keep');assert.ok(!new URL(p.url()).searchParams.has('stockWarehouse'));
  assert.equal(await select.locator('option[value="B"]').count(),0);assert.ok(!(await p.locator('body').innerText()).includes('کلین‌روم آزمایشی'));
  assert.equal(await body.locator('tr').count(),1);assert.ok((await body.innerText()).includes('مونتاژ آزمایشی'));
  assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await p.screenshot({path:out+`/warehouse-${width}.png`,fullPage:true});await p.close();
 }
 await writeFile(out+'/checks.json',JSON.stringify({widths:[1440,390],synthetic:true,liveWrites:false,sameAccountScopeShrink:true,unrelatedUrlParameterPreserved:true,printCancelEventLifecycle:true,nativeOsPrintDialogTested:false},null,2));
});
