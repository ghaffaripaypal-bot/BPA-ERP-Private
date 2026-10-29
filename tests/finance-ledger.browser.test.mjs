import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const diagnostics=[];
async function eventually(read,label){const deadline=Date.now()+12000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}

test('finance ledger stays readable and searchable in desktop and phone widths',async t=>{
 let browser,context,client;
 const vite=await createViteServer({root,configFile:false,optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']},appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{const errors=[];for(const cleanup of [()=>context?.close(),()=>browser?.close(),()=>vite.close()]){try{await cleanup();}catch(error){errors.push(error);}}if(errors.length)throw new AggregateError(errors,'Finance ledger fixture cleanup failed');});
 await vite.listen();await vite.transformRequest('/tests/fixtures/finance-ledger-harness.tsx');await vite.transformRequest('/app/page.tsx');const vitePort=vite.httpServer.address().port;
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 browser=await chromium.launch({headless:true,channel:'chrome',args:['--no-first-run','--no-default-browser-check','--disable-extensions','--window-size=1280,900']});
 context=await browser.newContext();const page=await context.newPage();client=await context.newCDPSession(page);
 client.on('Runtime.exceptionThrown',params=>diagnostics.push({exception:String(params.exceptionDetails.exception?.description||params.exceptionDetails.text).slice(0,1200)}));
 client.on('Network.loadingFailed',params=>diagnostics.push({failed:params.errorText}));
 client.on('Log.entryAdded',params=>diagnostics.push({log:params.entry.text}));
 await client.send('Runtime.enable');await client.send('Network.enable');await client.send('Log.enable');
 await page.goto(`http://127.0.0.1:${vitePort}/tests/fixtures/finance-ledger.html`);
 for(const width of [1280,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
  if(width===390)await evaluate(client,'location.reload()');
  await eventually(()=>evaluate(client,"document.querySelectorAll('.finance-ledger-table tbody tr:not(.finance-edit-row)').length===10"),'initial ten rows').catch(async error=>{console.error('LOCAL_FIXTURE_DIAGNOSTICS',diagnostics);console.error('LOCAL_FIXTURE_RENDER',await evaluate(client,'({url:location.href,body:document.body.innerText.slice(0,1500)})'));throw error;});
  assert.equal(await evaluate(client,"document.body.innerText.includes('۱۰ ردیف از ۷۵')"),true);
  assert.equal(await evaluate(client,"document.querySelector('.finance-ledger-table').classList.contains('mobile-card-table')"),true);
  assert.equal(await evaluate(client,"document.querySelector('.finance-ledger-table tbody td').dataset.label"),'ردیف');
  assert.equal(await evaluate(client,"getComputedStyle(document.querySelector('.finance-ledger-table tbody tr')).display"),width===390?'block':'table-row');
  if(width===390){
   assert.equal(await evaluate(client,"document.documentElement.scrollWidth <= innerWidth"),true);
   assert.equal(await evaluate(client,"document.querySelector('.finance-ledger-more button').getBoundingClientRect().height>=44"),true);
  }
  await evaluate(client,"document.querySelector('.finance-ledger-more button').click()");
  await eventually(()=>evaluate(client,"document.querySelectorAll('.finance-ledger-table tbody tr:not(.finance-edit-row)').length===20"),'twenty rows');
  await evaluate(client,"(()=>{const input=document.querySelector('.finance-ledger-filters input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'ردیف قدیمی قابل جست‌وجو');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelectorAll('.finance-ledger-table tbody tr:not(.finance-edit-row)').length===1 && document.querySelector('.finance-ledger-table tbody').textContent.includes('ردیف قدیمی قابل جست‌وجو')"),'searching all 75 rows');
  await evaluate(client,"(()=>{const input=document.querySelector('.finance-ledger-filters input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelectorAll('.finance-ledger-table tbody tr:not(.finance-edit-row)').length===10"),'search reset');
  await evaluate(client,"document.querySelector('.finance-ledger-table tbody button[aria-label^=\"ویرایش گردش\"]').click()");
  await eventually(()=>evaluate(client,"document.querySelector('.finance-edit-row form')!==null"),'inline edit form');
  assert.equal(await evaluate(client,"[...document.querySelectorAll('.finance-edit-row button')].some(button=>button.textContent.includes('انصراف'))"),true);
  await evaluate(client,"[...document.querySelectorAll('.finance-edit-row button')].find(button=>button.textContent.includes('انصراف')).click()");
  await evaluate(client,"(()=>{const select=document.querySelector('.finance-ledger-heading select');select.value='B';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelector('.finance-ledger-heading select').value==='B' && document.querySelectorAll('.finance-ledger-table tbody tr:not(.finance-edit-row)').length===1"),'empty second account');
  await evaluate(client,"(()=>{const select=document.querySelector('.finance-ledger-heading select');select.value='A';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelector('.finance-ledger-heading select').value==='A' && document.querySelectorAll('.finance-ledger-table tbody tr:not(.finance-edit-row)').length===10"),'account reset to ten rows');
 }
 await evaluate(client,"location.href='/tests/fixtures/finance-ledger.html?tab=reconciliation'");
 await eventually(()=>evaluate(client,"document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes('مغایرت‌گیری')"),'direct finance tab');
 await eventually(()=>evaluate(client,"document.querySelector('[aria-label=\"حساب تطبیق بانکی\"] option[value=A]')!==null"),'reconciliation accounts loaded');
 await evaluate(client,"(()=>{const select=document.querySelector('[aria-label=\"حساب تطبیق بانکی\"]');select.value='A';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
 await eventually(()=>evaluate(client,"document.querySelector('.bank-reconciliation input[type=file]')!==null"),'account-specific bank statement upload');
 assert.equal(await evaluate(client,"document.querySelector('.bank-reconciliation input[type=file]').disabled"),false);
 assert.equal(await evaluate(client,"document.body.innerText.includes('صورت‌حساب Excel')"),true);
 await evaluate(client,"location.href='/tests/fixtures/finance-ledger.html?scenario=delayed'");
 await eventually(()=>evaluate(client,"document.querySelector('.responsive-table table tbody td[data-label=\"ردیف\"]')!==null"),'late-mounted table labels');
 assert.equal(await evaluate(client,"document.querySelector('.responsive-table table').classList.contains('mobile-card-table')"),true);
 assert.equal(await evaluate(client,"getComputedStyle(document.querySelector('.responsive-table tbody tr')).display"),'block');
 assert.equal(await evaluate(client,"document.documentElement.scrollWidth<=innerWidth"),true);
});
