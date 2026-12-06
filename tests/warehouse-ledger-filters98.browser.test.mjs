import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import fs from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import {seedWarehouseRefundCardex,warehouseLedgerFixture} from './fixtures/warehouse-ledger98-api.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
test('actual WarehouseView combined server filters, URL restoration, date sort and canceled response at desktop/mobile',{timeout:180000},async()=>{
 const api=await warehouseLedgerFixture(),server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 const requests=[],errors=[];let delayed=false;
 try{
  const page=await browser.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/access-operation**',async route=>route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'}));
  await page.route('**/api/warehouses?**',async route=>{const url=new URL(route.request().url());requests.push(url.search);const response=await (url.searchParams.get('action')==='movement-history'?api.get(url.searchParams.toString()):api.raw(url.searchParams.toString()));if(delayed&&url.searchParams.get('q')==='گروه اصلی'&&url.searchParams.get('direction')==='asc')await new Promise(r=>setTimeout(r,650));try{await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});}catch(error){if(!/closed|cancel|Invalid interception|Target/i.test(error.message))throw error;}});
  await fs.mkdir('output/warehouse-ledger-filters98/screenshots',{recursive:true});
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/warehouse-ledger98.html?keep=1',{waitUntil:'domcontentloaded',timeout:60000});
   await page.getByLabel('نوع گردش', {exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۱۳۸'));
   await page.getByLabel('نوع گردش',{exact:true}).selectOption('out');await page.getByLabel('انبار گردش',{exact:true}).selectOption('W1');await page.getByLabel('کالای مرکزی گردش',{exact:true}).selectOption('CA');
   await page.getByLabel('گردش از تاریخ شمسی',{exact:true}).fill('1405/08/01');await page.getByLabel('گردش تا تاریخ شمسی',{exact:true}).fill('1405/08/02');
   const search=page.locator('.warehouse-history input[type=search]');await search.fill('گروه اصلی');
   await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۴۲'));
   assert.equal(await page.locator('.warehouse-history tbody tr[data-movement-id]').count(),width===390?20:42);
   const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'اکسل همه نتایج',exact:true}).click();const download=await downloadPromise;const filename=`output/warehouse-ledger-filters98/export-${width}.xlsx`;await download.saveAs(filename);const workbook=XLSX.read(await fs.readFile(filename),{type:'buffer'}),sheet=workbook.Sheets[workbook.SheetNames[0]],exported=XLSX.utils.sheet_to_json(sheet,{header:1});assert.ok(exported.filter(row=>row.some(cell=>String(cell).includes('گروه اصلی'))).length>=42,'all filtered rows exported, not only current page');
   await page.locator('.warehouse-history tbody tr[data-movement-id]').first().getByRole('button',{name:/جزئیات سند/}).click();await page.getByRole('region',{name:'جزئیات گردش',exact:true}).waitFor();await page.keyboard.press('Escape');assert.equal(await page.getByRole('region',{name:'جزئیات گردش',exact:true}).count(),0);

   const params=new URL(page.url()).searchParams;for(const [key,value]of Object.entries({ledgerType:'out',ledgerWarehouseId:'W1',ledgerCatalogItemId:'CA',ledgerFrom:'1405/08/01',ledgerTo:'1405/08/02',ledgerQ:'گروه اصلی',keep:'1'}))assert.equal(params.get(key),value);
   await page.locator('.warehouse-history thead button').filter({hasText:'تاریخ'}).click();await page.waitForFunction(()=>document.querySelector('.warehouse-history tbody tr')?.getAttribute('data-movement-id')==='M043');
   await page.getByRole('button',{name:'باز کردن تقویم گردش از تاریخ',exact:true}).click();await page.getByRole('dialog',{name:'تقویم گردش از تاریخ',exact:true}).waitFor();await page.getByRole('button',{name:'باز کردن تقویم گردش از تاریخ',exact:true}).click();
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
   await page.waitForFunction(expectedRows=>{
    const panel=document.querySelector('.warehouse-history');
    return panel?.querySelector('.badge')?.textContent.replace(/\s/g,'').includes('۴۲گردش')
     && panel.querySelectorAll('tbody tr[data-movement-id]').length===expectedRows
     && panel.querySelector('tbody tr')?.getAttribute('data-movement-id')==='M043'
     && ![...panel.querySelectorAll('p[role=status]')].some(node=>node.textContent.includes('در حال دریافت'));
   },width===390?20:42);
   await page.evaluate(()=>{
    window.__whCaptureEvents=[];
    const record=event=>window.__whCaptureEvents.push({type:event.type,width:innerWidth,height:innerHeight,target:event.target?.getAttribute?.('aria-label')||event.target?.tagName});
    for(const type of ['resize','input','change','blur'])window.addEventListener(type,record,{capture:true,once:true});
    matchMedia('(max-width: 760px)').addEventListener('change',record,{once:true});
   });
   const captureState=()=>page.evaluate(()=>({width:innerWidth,height:innerHeight,small:matchMedia('(max-width: 760px)').matches,url:location.href,rows:document.querySelectorAll('.warehouse-history tbody tr[data-movement-id]').length,badge:document.querySelector('.warehouse-history .badge')?.textContent,loading:[...document.querySelectorAll('.warehouse-history p[role=status]')].map(n=>n.textContent),events:window.__whCaptureEvents}));
   const captureBefore={...await captureState(),requests:requests.slice()};
   await page.screenshot({path:`output/warehouse-ledger-filters98/screenshots/fix1-combined-${width}.png`,fullPage:false});
   const captureAfter={...await captureState(),requests:requests.slice()};
   await fs.writeFile(`output/warehouse-ledger-filters98/fix1-capture-${width}.json`,JSON.stringify({before:captureBefore,after:captureAfter},null,2)+'\n');
   assert.equal(captureAfter.rows,width===390?20:42);assert.equal(captureAfter.badge.trim(),'۴۲ گردش');assert.deepEqual(captureAfter.loading,[]);assert.equal(captureAfter.requests.length,captureBefore.requests.length);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
   await search.fill('نتیجه ناموجود');await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۰ گردش'));assert.equal(await page.locator('.warehouse-history tbody tr[data-movement-id]').count(),0);
   await page.goBack();await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۴۲'));assert.equal(await search.inputValue(),'گروه اصلی');assert.equal(await page.getByLabel('گردش از تاریخ شمسی',{exact:true}).inputValue(),'۱۴۰۵/۰۸/۰۱');
   delayed=true;await search.fill('');await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۴۷'));const before=requests.length;await search.fill('گروه اصلی');
   // Wait for the delayed request to be issued, then supersede it before its reply.
   for(let tries=0;tries<30&&!requests.slice(before).some(q=>new URLSearchParams(q).get('q')==='گروه اصلی');tries++)await new Promise(r=>setTimeout(r,20));
   assert.ok(requests.slice(before).some(q=>new URLSearchParams(q).get('q')==='گروه اصلی'),'delayed request issued before cancellation');
   await search.fill('نتیجه ناموجود');await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۰ گردش'));await new Promise(r=>setTimeout(r,750));assert.equal(await page.locator('.warehouse-history tbody tr[data-movement-id]').count(),0);
   const sortBefore=requests.length;await search.fill('گروه اصلی');
   for(let tries=0;tries<30&&!requests.slice(sortBefore).some(q=>new URLSearchParams(q).get('q')==='گروه اصلی');tries++)await new Promise(r=>setTimeout(r,20));
   assert.ok(requests.slice(sortBefore).some(q=>new URLSearchParams(q).get('direction')==='asc'),'old sort request issued');
   await page.locator('.warehouse-history thead button').filter({hasText:'تاریخ'}).click();await page.waitForFunction(()=>document.querySelector('.warehouse-history tbody tr')?.getAttribute('data-movement-id')==='M125');await new Promise(r=>setTimeout(r,750));assert.equal(await page.locator('.warehouse-history tbody tr').first().getAttribute('data-movement-id'),'M125');delayed=false;
   await page.getByRole('button',{name:'پاک‌کردن فیلتر گردش',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۱۳۸'));assert.equal(new URL(page.url()).searchParams.has('ledgerFrom'),false);
   await page.getByLabel('نوع گردش',{exact:true}).selectOption('transfer');await page.waitForFunction(()=>document.querySelector('.warehouse-history .badge')?.textContent.includes('۲ گردش'));assert.deepEqual((await page.locator('.warehouse-history tbody tr[data-movement-id]').evaluateAll(rows=>rows.map(r=>r.getAttribute('data-movement-id')))).sort(),['TRANSFER-IN','TRANSFER-OUT']);
   await page.goto(server.url+'/tests/fixtures/warehouse-ledger98.html?ledgerFrom=1405/08/03&ledgerTo=1405/08/01');await page.getByRole('alert').filter({hasText:'پایان'}).waitFor();assert.equal(await page.locator('.warehouse-history tbody tr[data-movement-id]').count(),0);
   await page.goto(server.url+'/tests/fixtures/warehouse-ledger98.html?ledgerType=in&ledgerType=out');await page.getByRole('alert').filter({hasText:'تکراری'}).waitFor();assert.equal(await page.locator('.warehouse-history tbody tr[data-movement-id]').count(),0);
   await page.goto(server.url+'/tests/fixtures/warehouse-ledger98.html?limited=1&ledgerWarehouseId=W2');api.state.manager=false;await page.getByRole('alert').filter({hasText:'شناسهٔ انبار'}).waitFor();assert.equal(await page.locator('.warehouse-history tbody tr[data-movement-id]').count(),0);api.state.manager=true;
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();api.close();}
});

test('actual warehouse cardex shows production refunds as incoming and exports the corrected balance',{timeout:90000},async t=>{
 const fixture=await warehouseLedgerFixture();
 t.after(()=>fixture.close());
 seedWarehouseRefundCardex(fixture);
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});
 t.after(()=>server.close());
 const browser=await chromium.launch({headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1280,height:950}});
 await page.route('**/api/access-operation**',route=>route.fulfill({json:{ok:true}}));
 await page.route('**/api/warehouses?**',async route=>{
  const url=new URL(route.request().url());
  const result=await fixture.raw(url.searchParams.toString());
  await route.fulfill({status:result.status,contentType:'application/json',body:await result.text()});
 });
 await page.goto(server.url+'/tests/fixtures/warehouse-ledger98.html?refundSample=1');
 await page.getByRole('button',{name:'قطعه آزمون',exact:true}).click();
 const cardex=page.locator('.inventory-cardex-panel');
 await cardex.getByRole('heading',{name:'قطعه آزمون · CT'}).waitFor();
 const refunds=cardex.locator('tbody tr').filter({hasText:'برگشت مصرف تولید'});
 assert.equal(await refunds.count(),3);
 assert.deepEqual((await refunds.first().getByRole('cell').allTextContents()).slice(4,7),['۹','—','۱۹۳']);
 assert.match(await refunds.first().getByRole('cell').nth(1).innerText(),/۰۳:۳۰:۰۰/);
 assert.equal(await cardex.getByRole('alert').count(),0);
 assert.equal(await cardex.getByText('مانده فعلی',{exact:true}).locator('..').getByText('۱۹۳',{exact:true}).count(),1);
 const output='output/warehouse-cardex-refunds';
 await fs.mkdir(output,{recursive:true});
 await page.evaluate(()=>document.fonts.ready);
 await cardex.screenshot({path:join(output,'corrected-cardex.png')});
 const downloading=page.waitForEvent('download');
 await cardex.getByRole('button',{name:'خروجی Excel',exact:true}).click();
 const download=await downloading;
 const file=join(output,'synthetic-cardex.xlsx');
 await download.saveAs(file);
 const spreadsheet=XLSX.read(await fs.readFile(file),{type:'buffer'});
 const rows=XLSX.utils.sheet_to_json(spreadsheet.Sheets['کاردکس']);
 const returned=rows.filter(row=>row['نوع']==='برگشت مصرف تولید');
 assert.deepEqual(returned.map(row=>[row['ورود'],row['خروج'],row['مانده']]),[[9,0,193],[21,0,184],[120,0,163]]);
 assert.ok(returned.every(row=>row['زمان ثبت'].endsWith('۰۳:۳۰:۰۰')));
});
