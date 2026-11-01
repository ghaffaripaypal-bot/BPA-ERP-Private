import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
async function eventually(read,label){const deadline=Date.now()+12000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}


test('buyer prints complete purchase detail from its drawer, desktop and phone, without the surrounding list',async t=>{
 let browser,context,client;
 const out=path.join(root,'output/purchase-print-02212');await mkdir(out,{recursive:true});
 const vite=await createViteServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{const errors=[];for(const cleanup of [()=>context?.close(),()=>browser?.close(),()=>vite.close()]){try{await cleanup();}catch(error){errors.push(error);}}if(errors.length)throw new AggregateError(errors,'Purchase print fixture cleanup failed');});
 await vite.listen();const port=vite.httpServer.address().port;
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 browser=await chromium.launch({headless:true,channel:'chrome',args:['--no-first-run','--disable-extensions']});
 context=await browser.newContext();const page=await context.newPage();client=await context.newCDPSession(page);
 await page.goto(`http://127.0.0.1:${port}/tests/fixtures/purchase-print.html`);
 for(const [width,dark] of [[1280,false],[390,true]]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});await client.send('Page.navigate',{url:`http://127.0.0.1:${port}/tests/fixtures/purchase-print.html${dark?'?dark=1':''}`});
  await eventually(()=>evaluate(client,"document.querySelector('.purchase-table button.small-action')!==null"),'buyer request');await evaluate(client,"document.querySelector('.purchase-table button.small-action').click()");await eventually(()=>evaluate(client,"document.querySelector('.detail-drawer')!==null"),'purchase detail');
  assert.equal(await evaluate(client,"document.querySelectorAll('.purchase-decision-actions button.row-edit').length"),0,'buyer cannot approve');
  await client.send('Emulation.setEmulatedMedia',{media:'print'});await evaluate(client,'document.fonts.ready');
  assert.equal(await evaluate(client,"(()=>{for(let el=document.querySelector('.purchase-detail');el;el=el.parentElement)if(getComputedStyle(el).display==='none')return false;return true;})()"),true,'print detail has no hidden ancestor');
  assert.equal(await evaluate(client,"getComputedStyle(document.querySelector('.purchase-print-table')).display"),'block');
  assert.equal(await evaluate(client,"document.querySelectorAll('.purchase-print-table table tbody tr').length"),63);
  assert.equal(await evaluate(client,"document.querySelector('.purchase-print-table .collection-table')===null"),true,'print table is never paginated');
  assert.equal(await evaluate(client,"getComputedStyle(document.querySelector('.purchase-table')).display"),'none','surrounding list excluded');
  const pdf=await client.send('Page.printToPDF',{printBackground:true,preferCSSPageSize:true});await writeFile(path.join(out,`purchase-${width}.pdf`),Buffer.from(pdf.data,'base64'));
  const shot=await client.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,`print-preview-${width}.png`),Buffer.from(shot.data,'base64'));await client.send('Emulation.setEmulatedMedia',{media:'screen'});
  assert.equal(await evaluate(client,"getComputedStyle(document.querySelector('.purchase-print-table')).display"),'none','normal display restored');
 }
});
