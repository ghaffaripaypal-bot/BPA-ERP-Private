import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
let fixtureServer,base=process.env.BPA_REPORT_PREVIEW||'';
before(async()=>{if(!base){fixtureServer=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']});base=fixtureServer.url;}if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local preview only');});
after(async()=>{await fixtureServer?.close();});
const output=fileURLToPath(new URL('../output/selected-backlog-1456/payroll-browser/ledger/',import.meta.url));
await mkdir(output,{recursive:true});

// The note cell now also contains recorder metadata; compare the exact note text node.
async function assertAdvanceNote(page){
 const selector='.payroll-advance-history [data-advance-id="A1"] td[data-label="توضیحات"]';
 await page.waitForFunction(selector=>{const cell=document.querySelector(selector);return cell&&[...cell.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join('').trim()==='مساعده اصلاح‌شده';},selector);
 const cell=page.locator(selector);await cell.waitFor({state:'visible'});
 assert.equal(await cell.evaluate(cell=>[...cell.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join('').trim()),'مساعده اصلاح‌شده');
}

test('advance amount grouping, row editing and ledger search work on desktop and mobile',async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{for(const [name,width,height] of [['desktop',1440,1100],['mobile',390,844]]){
  const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/tests/fixtures/payroll-leave.html?tab=advances');
  await page.getByRole('button',{name:'ویرایش مساعده MS-14050701-TEST',exact:true}).click();
  const amount=page.locator('#payroll-advance-form input[name=amount]');
  assert.equal(await amount.inputValue(),'1,000,000');
  await amount.fill('۲۳۴۵۶۷۸');assert.equal(await amount.inputValue(),'2,345,678');
  await page.locator('#payroll-advance-form input[name=installmentCount]').fill('4');
  await page.locator('#payroll-advance-form input[name=notes]').fill('مساعده اصلاح‌شده');
  await page.getByRole('button',{name:'ذخیره ویرایش مساعده',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(document.querySelector('#last-payload').textContent).action==='update-advance');
  await assertAdvanceNote(page);
  const payload=await page.locator('#last-payload').innerText();assert.equal(JSON.parse(payload).amount,'2,345,678');
  const search=page.getByRole('searchbox',{name:'جست‌وجو در دفتر مساعده‌ها'});
  await search.fill('پیدا نمی‌شود');await page.getByText('مساعده‌ای با این جست‌وجو پیدا نشد.').waitFor();
  await search.fill('۲٬۳۴۵٬۶۷۸');await assertAdvanceNote(page);
  assert.equal(await page.locator('.payroll-advance-history tbody tr').count(),1);
  await search.fill('۱');assert.equal(await page.locator('.payroll-advance-history tbody tr').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.locator('.payroll-advance-history .row-actions button').first().evaluate(button=>getComputedStyle(button).whiteSpace),'nowrap');
  await page.screenshot({path:output+`/advance-${name}.png`,fullPage:true});assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
});

test('leave-only screen displays another recorder and excludes payroll sections in both widths',async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(base+'/tests/fixtures/payroll-leave.html?leaveOnly');
  const leaveRow=page.locator('.payroll-leave-history tbody tr').filter({has:page.locator('button[aria-label="ویرایش مرخصی نفر یک 1405/07/01"]')});
  const recorder=leaveRow.locator('td[data-label="ثبت‌کننده / وضعیت"]');await recorder.waitFor({state:'attached'});
  // Compact mobile rows expose recorder/action cells through the real details control.
  if(!await recorder.isVisible())await leaveRow.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
  await recorder.waitFor({state:'visible'});
  assert.equal(await recorder.evaluate(cell=>[...cell.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent).join('').trim()),'ثبت‌کننده دیگر');
  await page.getByRole('button',{name:'ویرایش مرخصی نفر یک 1405/07/01',exact:true}).click();
  await page.locator('#payroll-leave-form input[name=notes]').fill('اصلاح سابقه مشترک');
  await page.getByRole('button',{name:'ذخیره ویرایش',exact:true}).click();
  await page.locator('.payroll-leave-history').getByText('اصلاح سابقه مشترک',{exact:true}).waitFor();
  assert.deepEqual((await page.getByRole('tab').allTextContents()).map(label=>label.trim()),['ثبت مرخصی','ثبت غیبت','تردد دستی و اصلاح']);
  assert.equal(await page.getByRole('tab',{name:'مساعده',exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:output+`/shared-leave-${width}.png`,fullPage:true});await page.close();
 }}finally{await browser.close();}
});
