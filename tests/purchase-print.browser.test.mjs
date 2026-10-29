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


test('buyer prints complete purchase detail from its drawer, desktop and phone, without the surrounding list',async t=>{
 let chrome,client,profileDirectory;
 const out=path.join(root,'output/purchase-print-02212');await mkdir(out,{recursive:true});
 const vite=await createViteServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{client?.close();if(chrome?.exitCode===null){const done=new Promise(r=>chrome.once('exit',r));chrome.kill();await done;}if(profileDirectory){if(path.dirname(path.resolve(profileDirectory))!==path.resolve(tmpdir())||!path.basename(profileDirectory).startsWith('bpa-print-'))throw Error('Unsafe cleanup');await rm(profileDirectory,{recursive:true,force:true,maxRetries:10,retryDelay:100});}await vite.close();});
 await vite.listen();const port=vite.httpServer.address().port;profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-print-'));const debug=await reservePort();
 chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${debug}`,`--user-data-dir=${profileDirectory}`,'--no-first-run','--disable-extensions',`http://127.0.0.1:${port}/tests/fixtures/purchase-print.html`],{stdio:'ignore',windowsHide:true});
 let target;await eventually(async()=>{try{target=(await(await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find(r=>r.type==='page');return !!target;}catch{return false}},'Chrome');client=connect(target.webSocketDebuggerUrl);await client.ready;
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
