import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {createServer as createNetServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=fileURLToPath(new URL('../',import.meta.url));
async function reservePort(){
  const server=createNetServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const port=server.address().port;
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  return port;
}
async function eventually(read,label){
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,50));}
  throw Error(`Timed out waiting for ${label}`);
}
function connect(url){
  const socket=new WebSocket(url),pending=new Map(),errors=[];let sequence=0;
  socket.addEventListener('message',event=>{
    const data=JSON.parse(event.data),callback=pending.get(data.id);
    if(data.method==='Runtime.exceptionThrown')errors.push(data.params.exceptionDetails.exception?.description||data.params.exceptionDetails.text);
    if(data.method==='Log.entryAdded'&&data.params.entry.level==='error')errors.push(data.params.entry.text);
    if(!callback)return;
    pending.delete(data.id);if(data.error)callback.reject(Error(data.error.message));else callback.resolve(data.result);
  });
  return {
    errors,
    ready:new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});}),
    send(method,params={}){const id=++sequence;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});},
    close(){socket.close();}
  };
}
async function evaluate(client,expression){
  const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');
  return result.result.value;
}

test('purchase, finance and personnel filter resets restore canonical lists at desktop and mobile widths',async t=>{
  let chrome,client,profileDirectory,vite;
  t.after(async()=>{
    client?.close();
    if(chrome?.exitCode===null){const done=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill();await done;}
    if(profileDirectory){
      if(path.dirname(path.resolve(profileDirectory))!==path.resolve(tmpdir())||!path.basename(profileDirectory).startsWith('bpa-filter-reset-'))throw Error('Unsafe cleanup');
      await rm(profileDirectory,{recursive:true,force:true});
    }
    await vite?.close();
  });
  profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-filter-reset-'));
  let origin=process.env.BPA_BROWSER_ORIGIN;
  if(origin&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Local fixture origin only');
  if(!origin){
    vite=await createViteServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),cacheDir:path.join(profileDirectory,'vite-cache'),server:{host:'127.0.0.1',port:0}});
    await vite.listen();origin=`http://127.0.0.1:${vite.httpServer.address().port}`;
  }
  const debug=await reservePort();
  chrome=spawn(process.env.BPA_CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
    '--headless=new',`--remote-debugging-port=${debug}`,`--user-data-dir=${path.join(profileDirectory,'chrome')}`,
    '--no-first-run','--disable-extensions','about:blank'
  ],{stdio:'ignore',windowsHide:true});
  let target;
  await eventually(async()=>{try{target=(await(await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find(row=>row.type==='page');return !!target;}catch{return false;}},'Chrome');
  client=connect(target.webSocketDebuggerUrl);await client.ready;await client.send('Runtime.enable');await client.send('Log.enable');
  const read=expression=>evaluate(client,expression);
  const navigate=async(fixture,scope)=>{
    await client.send('Page.navigate',{url:`${origin}/tests/fixtures/${fixture}`});
    try{await eventually(()=>read(`!!document.querySelector(${JSON.stringify(scope+' .collection-filter-status button')})`),'filter status');}
    catch(error){throw Error(`${error.message} in ${fixture}: ${await read('document.body.innerText.slice(0,1800)')}; browser errors: ${client.errors.join(' | ')}`);}
    // Observe later requests. Initial account selection may finish a background GET;
    // filter/reset interactions must never submit a business mutation.
    await read(`window.__filterRequests=[];const originalFetch=window.fetch;window.fetch=(...args)=>{window.__filterRequests.push({url:String(args[0]),method:args[1]?.method||'GET'});return originalFetch(...args);}`);
  };
  const set=async(selector,value)=>{
    await read(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
  };
  const reset=async scope=>{
    const selector=JSON.stringify(scope+' .collection-filter-status button');
    assert.equal(await read(`document.querySelector(${selector}).disabled`),false);
    assert.ok(await read(`document.querySelector(${selector}).getBoundingClientRect().height>=44`));
    await read(`document.querySelector(${selector}).click()`);
    await eventually(()=>read(`document.querySelector(${selector}).disabled`),'default disabled reset');
  };
  const assertNoWrites=async()=>assert.deepEqual(await read("window.__filterRequests.filter(row=>!['GET','HEAD'].includes(row.method.toUpperCase()))"),[]);
  for(const width of [1280,390]){
    await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});

    await navigate('purchase-stability.html','.purchase-filter-bar');
    await set('.purchase-filter-bar input','هیچ نتیجه‌ای');
    await set('.purchase-filter-bar select','pending');
    await eventually(()=>read(`document.querySelector('.purchase-table tbody').textContent.includes('درخواستی با این فیلتر پیدا نشد.')`),'empty purchase search');
    await reset('.purchase-filter-bar');
    assert.equal(await read(`document.querySelector('.purchase-filter-bar input').value`),'');
    assert.equal(await read(`document.querySelector('.purchase-filter-bar select').value`),'all');
    assert.match(await read(`document.querySelector('.purchase-table tbody').textContent`),/DRK-2026-123456/);
    await assertNoWrites();

    await navigate('finance-documents.html','.finance-workspace');
    await eventually(()=>read(`document.querySelectorAll('.finance-document-table tbody tr').length===50`),'loaded finance records');
    await set('.finance-workspace .table-search input','هیچ نتیجه‌ای');
    await eventually(()=>read(`document.querySelector('.collection-filter-status').textContent.includes('۰ نتیجه از ۵۴')`),'empty finance count');
    await reset('.finance-workspace');
    assert.equal(await read(`document.querySelector('.finance-workspace .table-search input').value`),'');
    assert.match(await read(`document.querySelector('.collection-filter-status').textContent`),/۵۴ نتیجه از ۵۴/);
    assert.equal(await read(`document.querySelectorAll('.finance-document-table tbody tr').length`),50);
    await assertNoWrites();

    await navigate('payroll-leave.html?leaveOnly','.payroll-leave-history');
    await set('.payroll-leave-history input:not([type=checkbox])','هیچ نتیجه‌ای');
    await read(`document.querySelector('.payroll-leave-history input[type=checkbox]').click()`);
    await eventually(()=>read(`document.querySelector('.payroll-leave-history tbody').textContent.includes('سابقه‌ای با این فیلتر وجود ندارد.')`),'empty leave search');
    await reset('.payroll-leave-history');
    assert.equal(await read(`document.querySelector('.payroll-leave-history input[type=checkbox]').checked`),false);
    assert.match(await read(`document.querySelector('.payroll-leave-history tbody').textContent`),/ثبت آزمایشی/);
    await read(`[...document.querySelectorAll('[role=tab]')].find(el=>el.textContent==='ثبت غیبت').click()`);
    await eventually(()=>read(`document.querySelector('.payroll-leave-history label').textContent.includes('جست‌وجوی سوابق غیبت')`),'absence search label');
    assert.match(await read(`document.querySelector('.payroll-leave-history .collection-filter-status').textContent`),/۰ نتیجه از ۰ سابقهٔ غیبت/);
    await assertNoWrites();

    await navigate('payroll-leave.html?tab=advances&searchCases','.payroll-advance-history');
    await eventually(()=>read(`document.querySelector('.payroll-advance-history .collection-filter-status').textContent.includes('۵۷ نتیجه از ۵۷')`),'all advances');
    await set('.payroll-advance-history input[type=search]','قوام زاده');
    await eventually(()=>read(`document.querySelector('.payroll-advance-history .collection-filter-status').textContent.includes('۱ نتیجه از ۵۷')`),'recipient search');
    await set('.payroll-advance-history select','recorder');
    await eventually(()=>read(`document.querySelector('.payroll-advance-history .collection-filter-status').textContent.includes('۰ نتیجه از ۵۷')`),'recorder-only search');
    await reset('.payroll-advance-history');
    assert.equal(await read(`document.querySelector('.payroll-advance-history select').value`),'record');
    assert.equal(await read(`document.querySelector('.payroll-advance-history input[type=search]').value`),'');
    assert.match(await read(`document.querySelector('.payroll-advance-history .collection-filter-status').textContent`),/۵۷ نتیجه از ۵۷/);
    assert.equal(await read(`document.querySelectorAll('.payroll-advance-history tbody tr').length`),50);
    assert.equal(await read('document.documentElement.scrollWidth<=innerWidth'),true);
    await assertNoWrites();
  }
});
