import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {createServer as createNetServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const chromePath='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
async function reservePort(){const server=createNetServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const port=server.address().port;await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;}
async function eventually(read,label){const deadline=Date.now()+12000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
function connect(url){const socket=new WebSocket(url),pending=new Map();let sequence=0;socket.addEventListener('message',event=>{const data=JSON.parse(event.data),callback=pending.get(data.id);if(!callback)return;pending.delete(data.id);data.error?callback.reject(Error(data.error.message)):callback.resolve(data.result)});return{ready:new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})}),send(method,params={}){const id=++sequence;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})},close(){socket.close()}};}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}


test('purchase remains mounted on refresh and approval stays disabled after SMS failure and stale reads in both widths',async t=>{
 let chrome,client,profileDirectory;
 const out=process.env.BPA_BROWSER_ARTIFACT_ROOT||path.join(root,'output/purchase-stability-browser');await mkdir(out,{recursive:true});
 const vite=await createViteServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{client?.close();if(chrome?.exitCode===null){const done=new Promise(r=>chrome.once('exit',r));chrome.kill();await done;}if(profileDirectory){if(path.dirname(path.resolve(profileDirectory))!==path.resolve(tmpdir())||!path.basename(profileDirectory).startsWith('bpa-purchase-stability-'))throw Error('Unsafe cleanup');await rm(profileDirectory,{recursive:true,force:true});}await vite.close();});
 await vite.listen();const port=vite.httpServer.address().port;profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-purchase-stability-'));const debug=await reservePort();
 chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${debug}`,`--user-data-dir=${profileDirectory}`,'--no-first-run','--disable-extensions',`http://127.0.0.1:${port}/tests/fixtures/purchase-stability.html`],{stdio:'ignore',windowsHide:true});
 let target;await eventually(async()=>{try{target=(await(await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find(r=>r.type==='page');return !!target;}catch{return false}},'Chrome');client=connect(target.webSocketDebuggerUrl);await client.ready;
 const navigate=async path=>{await client.send('Page.navigate',{url:`http://127.0.0.1:${port}/tests/fixtures/${path}`});};
 for(const width of [1280,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
  for(const mode of ['failed','relay','rejected']){
   await navigate('purchase-stability.html?mode='+mode);await eventually(()=>evaluate(client,"document.querySelector('.purchase-table tbody')?.textContent.includes('DRK-2026-123456')"),'pending request');
   await evaluate(client,"document.querySelector('.purchase-table button.small-action').click()");await eventually(()=>evaluate(client,"document.querySelector('.detail-drawer')!==null"),'detail');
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
  await navigate('root-stability.html?view=purchase');await eventually(()=>evaluate(client,"document.querySelector('.purchase-table tbody')?.textContent.includes('DRK-LOCAL-')"),'real Home purchase data');
  await evaluate(client,"window.__panel=document.querySelector('.purchase-table');window.__reads=Number(document.body.dataset.purchaseReads);window.dispatchEvent(new Event('focus'))");
  await eventually(()=>evaluate(client,"Number(document.body.dataset.purchaseReads)>window.__reads"),'quiet root refresh');assert.equal(await evaluate(client,"document.querySelector('.purchase-table')===window.__panel"),true);
  await eventually(()=>evaluate(client,"!document.querySelector('.data-feedback.loading')"),'refresh settled');
  await evaluate(client,"[...document.querySelectorAll('button')].find(b=>b.textContent==='درخواست جدید').click()");await eventually(()=>evaluate(client,"document.querySelector('form.purchase-form textarea[name=notes]')!==null"),'new form');
  await evaluate(client,"(()=>{const input=document.querySelector('form.purchase-form textarea[name=notes]');input.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'اطلاعات ذخیره‌نشده آزمایشی');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelector('form.purchase-form').dataset.bpaUnsaved==='true'"),'dirty form');
  await evaluate(client,"window.__form=document.querySelector('form.purchase-form');window.__reads=Number(document.body.dataset.purchaseReads);window.dispatchEvent(new Event('focus'))");
  assert.equal(await evaluate(client,"Number(document.body.dataset.purchaseReads)===window.__reads && document.querySelector('form.purchase-form')===window.__form && document.querySelector('textarea[name=notes]').value==='اطلاعات ذخیره‌نشده آزمایشی'"),true);
  if(width===390)assert.equal(await evaluate(client,'document.documentElement.scrollWidth<=innerWidth'),true);
 }
});
