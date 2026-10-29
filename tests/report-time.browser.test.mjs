import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import fs from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));

test('actual Flow timestamp uses Tehran midnight with RTL isolation at 1440/390 in three device zones',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  await fs.mkdir('output/next93-report-time/screenshots',{recursive:true});
  for(const timezoneId of ['UTC','Europe/Berlin','Asia/Tehran'])for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:950},timezoneId});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.addInitScript(()=>{
    const NativeDate=Date;
    window.Date=class extends NativeDate {constructor(...args){super(...(args.length?args:['2026-10-26T20:30:00Z']));}};
   });
   await page.goto(server.url+'/tests/fixtures/flow-report.html?report=flow&from=1405/08/01&to=1405/08/02');
   await page.getByText('WO',{exact:true}).first().waitFor();
   await page.getByText(/موجودی کنونی، رزرو و آزاد \(/).click();
   const timestamp=page.locator('.flow-report details p bdi').filter({hasText:'۱۴۰۵/۰۸/۰۵ ۰۰:۰۰:۰۰'});
   assert.equal(await timestamp.count(),1);
   assert.equal(await timestamp.getAttribute('dir'),'ltr');
   assert.equal(await timestamp.evaluate(element=>getComputedStyle(element).unicodeBidi),'isolate');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.deepEqual(errors,[]);
   await page.screenshot({path:'output/next93-report-time/screenshots/'+timezoneId.replace('/','-')+'-'+width+'.png',fullPage:true});
   await page.close();
  }
 }finally{await browser.close();await server.close();}
});
