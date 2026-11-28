import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath,pathToFileURL} from 'node:url';
import xlsx from 'xlsx-js-style';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));

test('FIN03 picker requires explicit result, typing invalidates identity; RTL reference Excel includes every history page and inactive/cancelled records',async t=>{
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
 const fixture=await startPushFixtureServer({
  dependencyEntries:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','xlsx-js-style'],
 });
 t.diagnostic(`Local fixture ${fixture.url}`);
 const fixtureUrl=fixture.url+'/tests/fixtures/finance-counterparties.html';
 let browser;
 t.after(async()=>{await browser?.close();await fixture.close();});
 browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'chrome',headless:true});
 const errors=new Set();
 const out=join(process.env.BPA_BROWSER_ARTIFACT_ROOT||join(root,'output'),'finance-counterparties');
 await mkdir(out,{recursive:true});

 let page;
 for(const width of [1440,390]){
  await page?.close();
  page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:1,isMobile:width<600});
  page.setDefaultTimeout(20_000);
  page.on('pageerror',error=>errors.add(error.message));
  await page.goto(fixtureUrl,{waitUntil:'commit'});
  await page.waitForFunction(()=>document.querySelector('#picker [role=group] button'));
  const state=await page.evaluate(async ()=>{
   const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
   const picker=document.querySelector('#picker');
   const results=picker.querySelectorAll('[role=group] button');
   const identity=picker.querySelector('[name=counterpartyId]');
   const initialValid=picker.checkValidity();
   results[0].click();
   await nextFrame();
   const selected={identity:identity.value,valid:picker.checkValidity()};

   const input=picker.querySelector('[type=search]');
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'نام تایپی');
   input.dispatchEvent(new Event('input',{bubbles:true}));
   await nextFrame();
   const typed={identity:identity.value,valid:picker.checkValidity()};

   const reference=document.querySelector('details');
   reference.open=true;
   return {results:results.length,initialValid,selected,typed,dir:reference.dir,
    font:getComputedStyle(reference).fontFamily,fits:document.documentElement.scrollWidth<=innerWidth};
  });
  assert.equal(state.results,1);
  assert.equal(state.initialValid,false);
  assert.deepEqual(state.selected,{identity:'P',valid:true});
  assert.deepEqual(state.typed,{identity:'',valid:false});
  assert.equal(state.dir,'rtl');
  assert.ok(state.font.includes('Vazir'));
  assert.equal(state.fits,true);
  await page.screenshot({path:join(out,`task5-counterparties-${width}.png`)});
 }

 await page.evaluate(()=>{
  const createObjectURL=URL.createObjectURL;
  window.__exportBytes=null;
  URL.createObjectURL=function(blob){
   if(blob instanceof Blob)blob.arrayBuffer().then(buffer=>{
    window.__exportBytes=btoa(String.fromCharCode(...new Uint8Array(buffer)));
   });
   return createObjectURL.call(this,blob);
  };
  [...document.querySelectorAll('button')].find(button=>button.textContent==='اکسل همه نتایج از مرجع').click();
 });
 await page.waitForFunction(()=>Boolean(window.__exportBytes));
 const bytes=Buffer.from(await page.evaluate(()=>window.__exportBytes),'base64');
 const book=xlsx.read(bytes,{type:'buffer'});
 const sheet=book.Sheets['طرف حساب‌ها'];
 const rows=xlsx.utils.sheet_to_json(sheet,{header:1});
 assert.equal(rows.length,126);
 assert.equal(rows[125][0],'علی تأمین');
 assert.equal(rows[125][3],'املای اولیه 124');
 assert.equal(rows[125][9],'باطل‌شده');
 assert.equal(sheet.I126.t,'n');
 const archive=xlsx.CFB.read(bytes,{type:'buffer'});
 const xml=new TextDecoder().decode(xlsx.CFB.find(archive,'/xl/worksheets/sheet1.xml').content);
 const styles=new TextDecoder().decode(xlsx.CFB.find(archive,'/xl/styles.xml').content);
 assert.match(xml,/rightToLeft="1"/);
 assert.match(styles,/Vazir/);

 await page.goto(fixtureUrl+'?readonly=1',{waitUntil:'commit'});
 await page.waitForFunction(()=>document.querySelector('details')?.textContent.includes('حسن قدیم'));
 const forms=await page.evaluate(()=>{
  document.querySelector('details').open=true;
  return document.querySelectorAll('details form').length;
 });
 assert.equal(forms,0);
 assert.deepEqual([...errors],[]);
});
