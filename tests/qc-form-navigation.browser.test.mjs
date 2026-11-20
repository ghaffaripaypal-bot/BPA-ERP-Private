import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';

async function eventually(read){
  const deadline=Date.now()+20000;
  while(Date.now()<deadline){const value=await read();if(value)return value;await new Promise(resolve=>setTimeout(resolve,40));}
  throw Error('Timed out waiting for local QC fixture');
}
function connect(url){
  const socket=new WebSocket(url),pending=new Map();let sequence=0;
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data),request=pending.get(message.id);if(message.method==='Runtime.exceptionThrown')console.error(message.params.exceptionDetails.exception?.description);if(!request)return;pending.delete(message.id);if(message.error)request.reject(Error(message.error.message));else request.resolve(message.result);});
  return {ready:new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});}),send(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});},close(){socket.close();}};
}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}

test('QC second-visit review focuses its criterion and preserves typed notes at 360 and 390',async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const profile=await mkdtemp(path.join(tmpdir(),'bpa-qc-navigation-'));
  const origin=process.env.BPA_BROWSER_ORIGIN;
  const vite=origin?null:await createServer({root,configFile:false,cacheDir:path.join(profile,'vite-cache'),plugins:[react()],appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
  let chrome,client;
  t.after(async()=>{client?.close();if(chrome?.exitCode===null){const exit=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill();await exit;}await vite?.close();assert.ok(profile.startsWith(path.join(tmpdir(),'bpa-qc-navigation-')));await rm(profile,{recursive:true,force:true});});
  await vite?.listen();
  chrome=spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--disable-extensions','about:blank'],{stdio:'ignore'});
  const {readFile}=await import('node:fs/promises');
  const debugPort=await eventually(async()=>{try{return Number((await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);}catch{return 0;}});
  const target=await eventually(async()=>{try{return(await(await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(row=>row.type==='page');}catch{return null;}});
  client=connect(target.webSocketDebuggerUrl);await client.ready;
  await client.send('Runtime.enable');
  const url=`${origin||`http://127.0.0.1:${vite.httpServer.address().port}`}/tests/fixtures/qc-revision.html`;
  for(const width of [360,390]){
    await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    await client.send('Page.navigate',{url});
    try{await eventually(()=>evaluate(client,`Boolean(document.querySelector('select[aria-label="محصول"]'))`));}catch(error){throw Error(`${error.message}: ${await evaluate(client,'document.body.innerText')}`);}
    await evaluate(client,`(()=>{const field=document.querySelector('select[aria-label="محصول"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(field,'P1');field.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await eventually(()=>evaluate(client,`Boolean(document.querySelector('[aria-label="پارامتر final1 نوبت 1"]'))`));
    await evaluate(client,`[...document.querySelectorAll('button')].find(button=>button.textContent==='افزودن نوبت بازرسی').click()`);
    await eventually(()=>evaluate(client,`Boolean(document.querySelector('[aria-label="پارامتر final1 نوبت 2"]'))`));
    for(const [selector,value] of [['[aria-label="پارامتر final1 نوبت 1"]','pass'],['[aria-label="یادداشت پارامتر final1 نوبت 2"]','متن نیمه کامل محفوظ']]){
      await evaluate(client,`(()=>{const field=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(field instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(field,${JSON.stringify(value)});field.dispatchEvent(new Event(field instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
    }
    await eventually(()=>evaluate(client,`[...document.querySelectorAll('.form-review button')].some(button=>button.textContent.includes('نوبت 2'))`));
    await evaluate(client,`[...document.querySelectorAll('.form-review button')].find(button=>button.textContent.includes('نوبت 2')).click()`);
    const result=await evaluate(client,`({focus:document.activeElement.getAttribute('aria-label'),note:document.querySelector('[aria-label="یادداشت پارامتر final1 نوبت 2"]').value,first:document.querySelector('[aria-label="پارامتر final1 نوبت 1"]').value,posts:document.getElementById('post-count').textContent,overflow:document.documentElement.scrollWidth>innerWidth})`);
    assert.equal(result.focus,'پارامتر final1 نوبت 2');assert.equal(result.note,'متن نیمه کامل محفوظ');assert.equal(result.first,'pass');assert.equal(result.posts,'0');assert.equal(result.overflow,false);
  }
});
