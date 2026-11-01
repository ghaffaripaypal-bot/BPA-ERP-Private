import fs from 'node:fs';
import test from 'node:test';import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';import {join} from 'node:path';
const {chromium}=await import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185';
test('actual inventory UI preserves signed stock, chart baseline, sort/filter and RTL at 1440/390',{timeout:90000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
  const out='output/reports-apk4/final-fix-inventory';fs.mkdirSync(out,{recursive:true});
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/tests/fixtures/management-reports.html?report=inventory&signed');
   const table=page.locator('.collection-table').filter({has:page.locator('.report-chart')}).first();await table.locator('tbody tr').first().waitFor();
   const negative=table.locator('tbody tr').filter({hasText:'منفی معلوم'});
   assert.match(await negative.locator('td').nth(3).innerText(),/−۱|-۱/);
   assert.equal(await table.locator('tbody tr').filter({hasText:'صفر معلوم'}).locator('td').nth(3).innerText(),'۰');
   assert.equal(await table.locator('tbody tr').filter({hasText:'مثبت معلوم'}).locator('td').nth(3).innerText(),'۲');
   const unknown=table.locator('tbody tr').filter({hasText:'نامعلوم'});
   if(width===390)await unknown.getByRole('button',{name:'نمایش جزئیات'}).click();
   assert.equal(await unknown.locator('td').nth(3).innerText(),'نامشخص');
   const chart=table.locator('.report-chart'),point=chart.locator('.report-chart-point').filter({hasText:'منفی معلوم'});
   assert.match(await point.innerText(),/موجودی:.*[−-]۱/);assert.match(await chart.innerText(),/مقیاس مستقل:.*[−-]۱ تا ۳/);
   const tracks=await point.locator('.report-chart-track').evaluateAll(nodes=>nodes.map(el=>{const track=el.getBoundingClientRect(),bar=el.querySelector('i').getBoundingClientRect(),zero=el.querySelector('.report-chart-zero').getBoundingClientRect();return {width:bar.width,relative:bar.width/track.width,zero:zero.x,end:bar.right,start:bar.left};}));
   assert.ok(tracks[0].width>0);assert.ok(Math.abs(tracks[0].relative-.25)<.01);assert.ok(Math.abs(tracks[0].end-tracks[0].zero)<2);assert.ok(Math.abs(tracks[1].start-tracks[1].zero)<2);
   if(width===1440){const sort=table.getByRole('columnheader',{name:'موجودی',exact:true}).getByRole('button');await sort.click();let text=await table.locator('tbody').innerText();assert.ok(text.indexOf('منفی معلوم')<text.indexOf('صفر معلوم'));assert.ok(text.indexOf('صفر معلوم')<text.indexOf('مثبت معلوم'));}
   await page.evaluate(()=>document.fonts.ready);assert.equal(await chart.evaluate(el=>getComputedStyle(el).direction),'rtl');assert.match(await chart.evaluate(el=>getComputedStyle(el).fontFamily),/BPA-Vazir/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await chart.screenshot({path:out+'/inventory-'+width+'.png'});
   if(width===1440)await page.pdf({path:out+'/inventory.pdf',format:'A4',printBackground:true});
   await table.getByRole('searchbox').fill('منفی معلوم');assert.equal(await chart.locator('.report-chart-point').count(),1);assert.match(await chart.innerText(),/[−-]۱/);assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();}
});
