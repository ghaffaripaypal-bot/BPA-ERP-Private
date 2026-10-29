import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {createServer as createNetServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const chromePath='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const diagnostics=[];
async function reservePort(){const server=createNetServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const port=server.address().port;await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;}
async function eventually(read,label){const deadline=Date.now()+12000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
function connect(url){const socket=new WebSocket(url),pending=new Map();let sequence=0;socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.method==='Runtime.exceptionThrown')diagnostics.push({exception:String(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text).slice(0,1200)});if(data.method==='Network.loadingFailed')diagnostics.push({failed:data.params.errorText});if(data.method==='Log.entryAdded')diagnostics.push({log:data.params.entry.text});const callback=pending.get(data.id);if(!callback)return;pending.delete(data.id);data.error?callback.reject(Error(data.error.message)):callback.resolve(data.result)});return{ready:new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})}),send(method,params={}){const id=++sequence;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})},close(){socket.close()}};}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}

test('finance ledger stays readable and searchable in desktop and phone widths',async t=>{
 let chrome,client,profileDirectory;
 const vite=await createViteServer({root,configFile:false,optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']},appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{client?.close();if(chrome?.exitCode===null){const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill();await exited;}if(profileDirectory){const resolved=path.resolve(profileDirectory);if(path.dirname(resolved)!==path.resolve(tmpdir())||!path.basename(resolved).startsWith('bpa-finance-ledger-'))throw Error('Unsafe profile cleanup path');await rm(resolved,{recursive:true,force:true,maxRetries:10,retryDelay:100});}await vite.close()});
 await vite.listen();await vite.transformRequest('/tests/fixtures/finance-ledger-harness.tsx');await vite.transformRequest('/app/page.tsx');const vitePort=vite.httpServer.address().port;
 profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-finance-ledger-'));const chromePort=await reservePort();
 chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${chromePort}`,`--user-data-dir=${profileDirectory}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--window-size=1280,900',`http://127.0.0.1:${vitePort}/tests/fixtures/finance-ledger.html`],{stdio:'ignore',windowsHide:true});
 let target;await eventually(async()=>{try{target=(await(await fetch(`http://127.0.0.1:${chromePort}/json/list`)).json()).find(row=>row.type==='page');return Boolean(target)}catch{return false}},'Chrome target');
 client=connect(target.webSocketDebuggerUrl);await client.ready;await client.send('Runtime.enable');await client.send('Network.enable');await client.send('Log.enable');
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
