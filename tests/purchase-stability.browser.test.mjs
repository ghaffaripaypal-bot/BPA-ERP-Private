import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
async function eventually(read,label){const deadline=Date.now()+12000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}


test('purchase remains mounted on refresh and approval stays disabled after SMS failure and stale reads in both widths',async t=>{
 let browser,context,client;
 const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||path.join(root,'output/purchase-stability-browser');await mkdir(out,{recursive:true});
 const vite=await createViteServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{try{await browser?.close();}finally{await vite.close();}});
 await vite.listen();const port=vite.httpServer.address().port;
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 browser=await chromium.launch({channel:'chrome',headless:true});
 context=await browser.newContext({viewport:{width:1280,height:900}});const page=await context.newPage();
 client=await context.newCDPSession(page);
 await page.goto(`http://127.0.0.1:${port}/tests/fixtures/purchase-stability.html`);
 const navigate=async path=>{await client.send('Page.navigate',{url:`http://127.0.0.1:${port}/tests/fixtures/${path}`});};
 for(const width of [1280,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
  for(const mode of ['failed','relay','rejected']){
   await navigate('purchase-stability.html?mode='+mode);await eventually(()=>evaluate(client,"document.querySelector('.purchase-table tbody')?.textContent.includes('DRK-2026-123456')"),'pending request');
   await evaluate(client,"(()=>{const b=[...document.querySelectorAll('.purchase-table button')].find(el=>/جزئیات/.test(el.textContent||''));if(!b)throw Error('details button missing');b.click();})()");await eventually(()=>evaluate(client,"document.querySelector('.detail-drawer')!==null"),'detail');
   await evaluate(client,"document.querySelector('.purchase-decision-actions button.row-edit').click()");await eventually(()=>evaluate(client,"document.querySelector('.action-dialog')!==null"),'confirmation');
   await evaluate(client,"document.querySelector('.action-dialog button[type=submit]').click()");
   if(mode==='rejected'){
    await eventually(()=>evaluate(client,"document.body.innerText.includes('تأیید انجام نشد.')"),'rejected API');assert.equal(await evaluate(client,"document.querySelector('.purchase-decision-actions button.row-edit').disabled"),false);continue;
   }
   try{await eventually(()=>evaluate(client,"[...document.querySelectorAll('.purchase-decision-actions button')].some(b=>b.disabled&&b.textContent==='درخواست تأیید شده')"),'immediate approved acknowledgement');}catch(error){throw Error(mode+' '+error.message+'; '+await evaluate(client,'document.body.innerText'));}
   assert.equal(await evaluate(client,"document.querySelectorAll('.purchase-decision-actions button.row-edit').length"),0);assert.equal(await evaluate(client,"document.body.dataset.posts"),'1');
   if(mode==='failed')await eventually(()=>evaluate(client,"document.body.innerText.includes('پیامک ارسال نشد')"),'SMS warning');
   await evaluate(client,"[...document.querySelectorAll('button')].find(b=>b.textContent==='فهرست قدیمی').click()");assert.equal(await evaluate(client,"document.querySelectorAll('.purchase-decision-actions button.row-edit').length"),0);
   await evaluate(client,"document.querySelector('.detail-drawer-head button').click()");await eventually(()=>evaluate(client,"!document.querySelector('.detail-drawer')"),'close detail');
   await evaluate(client,"window.__purchasePanel=document.querySelector('.purchase-table');[...document.querySelectorAll('button')].find(b=>b.textContent==='تازه‌سازی آزمایشی').click()");assert.equal(await evaluate(client,"document.querySelector('.purchase-table')===window.__purchasePanel"),true);
   if(mode==='failed'){
    await evaluate(client,"document.querySelector('.purchase-table').scrollIntoView({block:'center',behavior:'instant'})");const shot=await client.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,`purchase-${width}.png`),Buffer.from(shot.data,'base64'));
   }
  }
  await navigate('root-stability.html?view=purchase&role=keeper');await eventually(()=>evaluate(client,"document.querySelector('.purchase-table tbody')?.textContent.includes('DRK-LOCAL-')"),'real Home purchase data');
  await evaluate(client,"window.__panel=document.querySelector('.purchase-table');window.__reads=Number(document.body.dataset.purchaseReads);window.dispatchEvent(new Event('focus'))");
  await eventually(()=>evaluate(client,"Number(document.body.dataset.purchaseReads)>window.__reads"),'quiet root refresh');assert.equal(await evaluate(client,"document.querySelector('.purchase-table')===window.__panel"),true);
  await eventually(()=>evaluate(client,"!document.querySelector('.data-feedback.loading')"),'refresh settled');
  await evaluate(client,"[...document.querySelectorAll('button')].find(b=>b.textContent==='درخواست جدید').click()");await eventually(()=>evaluate(client,"document.querySelector('form.purchase-form textarea[name=notes]')!==null"),'new form');
  await evaluate(client,"(()=>{const input=document.querySelector('form.purchase-form textarea[name=notes]');input.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'اطلاعات ذخیره‌نشده آزمایشی');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelector('form.purchase-form').dataset.bpaUnsaved==='true'"),'dirty form');
  await evaluate(client,"window.__form=document.querySelector('form.purchase-form');window.__reads=Number(document.body.dataset.purchaseReads);window.dispatchEvent(new Event('focus'))");
  const preserved=await evaluate(client,"({before:window.__reads,after:Number(document.body.dataset.purchaseReads),sameForm:document.querySelector('form.purchase-form')===window.__form,notes:document.querySelector('textarea[name=notes]')?.value,scopedNotes:document.querySelector('form.purchase-form textarea[name=notes]')?.value,dirty:document.querySelector('form.purchase-form')?.dataset.bpaUnsaved})");
  console.log('DIRTY_FOCUS_PROOF',width,JSON.stringify(preserved));
  assert.ok(preserved.sameForm&&preserved.notes==='اطلاعات ذخیره‌نشده آزمایشی'&&preserved.dirty==='true','dirty focus must preserve the unsaved purchase form even if a quiet list read runs');
  assert.equal(preserved.sameForm,true,'dirty focus preserves form identity');
  assert.equal(preserved.notes,'اطلاعات ذخیره‌نشده آزمایشی','dirty focus preserves exact entered notes');
  if(width===390)assert.equal(await evaluate(client,'document.documentElement.scrollWidth<=innerWidth'),true);
 }
});
