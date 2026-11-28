import xlsx from 'xlsx-js-style';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,mkdir,readdir,readFile} from 'node:fs/promises';
import {createServer as createNetServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const chromePath='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
async function reservePort(){const server=createNetServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const port=server.address().port;await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;}
async function eventually(read,label,timeout=12000){const deadline=Date.now()+timeout;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
function connect(url){const socket=new WebSocket(url),pending=new Map();let sequence=0;socket.addEventListener('message',event=>{const data=JSON.parse(event.data),callback=pending.get(data.id);if(!callback)return;pending.delete(data.id);if(data.error)callback.reject(Error(data.error.message));else callback.resolve(data.result);});return{ready:new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})}),send(method,params={}){const id=++sequence;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})},close(){socket.close()}};}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}


test('invoice receipt: persistence, rejection, role, mobile and complete Excel status without changing balances',async t=>{
 let chrome,client,profileDirectory;
 const out=path.join(root,'output/finance06-cancellation/invoice-regression');await mkdir(out,{recursive:true});
 const downloadDir=await mkdtemp(path.join(tmpdir(),'bpa-finance-invoices-'));
 const vite=await createViteServer({root,configFile:false,appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{client?.close();if(chrome?.exitCode===null){const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill();await exited;}for(const dir of [profileDirectory,downloadDir])if(dir){const resolved=path.resolve(dir);if(path.dirname(resolved)!==path.resolve(tmpdir())||!path.basename(resolved).startsWith('bpa-finance-invoices-'))throw Error('Unsafe fixture cleanup');await rm(resolved,{recursive:true,force:true,maxRetries:8,retryDelay:150});}await vite.close();});
 await vite.listen();await vite.transformRequest('/tests/fixtures/finance-ledger-harness.tsx');await vite.transformRequest('/app/page.tsx');const port=vite.httpServer.address().port;
 profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-finance-invoices-'));const debugPort=await reservePort();
 chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${debugPort}`,`--user-data-dir=${profileDirectory}`,'--no-first-run','--disable-extensions',`http://127.0.0.1:${port}/tests/fixtures/finance-ledger.html`],{stdio:'ignore',windowsHide:true});
 let target;await eventually(async()=>{try{target=(await(await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(r=>r.type==='page');return !!target;}catch{return false}},'local Chrome');client=connect(target.webSocketDebuggerUrl);await client.ready;await client.send('Runtime.enable');await client.send('Page.enable');
 await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir});
 await client.send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir});
 for(const width of [1280,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
  await evaluate(client,"location.href='/tests/fixtures/finance-ledger.html'");
  await eventually(()=>evaluate(client,"document.querySelectorAll('.finance-invoice-received input').length===10"),'invoice controls',30000).catch(async error=>{console.error('LOCAL_INVOICE_RENDER',await evaluate(client,'({url:location.href,body:document.body.innerText.slice(0,1500)})'));throw error;});
  const balance=await evaluate(client,"document.querySelector('.finance-ledger-table tbody tr').cells[6].textContent");
  assert.equal(await evaluate(client,"document.querySelector('.finance-invoice-received input').checked"),false);
  await evaluate(client,"document.querySelector('.finance-invoice-received input').click()");
  await eventually(()=>evaluate(client,"document.querySelector('.finance-invoice-received input').checked && document.body.innerText.includes('دریافت فاکتور ثبت شد')"),'saved flag');
  assert.equal(await evaluate(client,"document.querySelector('.finance-ledger-table tbody tr').cells[6].textContent"),balance);
  await evaluate(client,"document.querySelector('.finance-invoice-received input').click()");
  await eventually(()=>evaluate(client,"!document.querySelector('.finance-invoice-received input').checked && document.body.innerText.includes('فاکتور بدون تیک شد')"),'unchecked flag');
  // Mark row one, export every row (including rows beyond current pagination).
  await evaluate(client,"document.querySelector('.finance-invoice-received input').click()");
  await eventually(()=>evaluate(client,"document.querySelector('.finance-invoice-received input').checked && [...document.querySelectorAll('button')].some(b=>b.textContent==='دریافت اکسل دفتر گردش'&&!b.disabled)"),'flag for export');
  const prior=await readdir(downloadDir);
  await evaluate(client,"(()=>{const original=URL.createObjectURL;window.__exportBytes=null;URL.createObjectURL=function(blob){if(blob instanceof Blob)blob.arrayBuffer().then(buffer=>window.__exportBytes=btoa(String.fromCharCode(...new Uint8Array(buffer))));return original.call(this,blob);};})()");
  await evaluate(client,"[...document.querySelectorAll('button')].find(b=>b.textContent==='دریافت اکسل دفتر گردش').click()");
  let files;try{await eventually(async()=>{files=(await readdir(downloadDir)).filter(f=>f.endsWith('.xlsx')&&!prior.includes(f));return files.length===1||Boolean(await evaluate(client,'window.__exportBytes'));},'Excel generation');}catch(error){throw Error(error.message+'; '+await evaluate(client,"document.body.innerText.slice(0,2500)"));}
  const bytes=files.length?await readFile(path.join(downloadDir,files[0])):Buffer.from(await evaluate(client,'window.__exportBytes'),'base64');
  const book=xlsx.read(bytes,{type:'buffer',cellNF:true});const sheet=book.Sheets['دفتر گردش حساب'],rows=xlsx.utils.sheet_to_json(sheet,{header:1});
  assert.equal(rows.length,78);assert.equal(rows[2][11],'وضعیت تحویل فاکتور');assert.equal(rows.slice(3).filter(r=>r[11]==='فاکتور دریافت شد').length,1);assert.equal(rows.slice(3).filter(r=>r[11]==='(بدون فاکتور)').length,74);assert.equal(sheet.G4.t,'n');assert.equal(sheet.G4.z,'#,##0');
  if(width===390)assert.equal(await evaluate(client,'document.documentElement.scrollWidth<=innerWidth'),true);
  await evaluate(client,"document.querySelector('.finance-invoice-received').scrollIntoView({block:'center',behavior:'instant'})");
  const shot=await client.send('Page.captureScreenshot',{format:'png'});await (await import('node:fs/promises')).writeFile(path.join(out,`invoice-${width}.png`),Buffer.from(shot.data,'base64'));
  await evaluate(client,"location.href='/tests/fixtures/finance-ledger.html?fail=1'");await eventually(()=>evaluate(client,"document.querySelectorAll('.finance-invoice-received input').length===10"),'error fixture');await evaluate(client,"document.querySelector('.finance-invoice-received input').click()");await eventually(()=>evaluate(client,"document.body.innerText.includes('خطای آزمایشی؛ فاکتور تغییر نکرد.')"),'Persian failure');assert.equal(await evaluate(client,"document.querySelector('.finance-invoice-received input').checked"),false);assert.equal(await evaluate(client,"document.querySelector('.finance-invoice-received input').disabled"),false);
  await evaluate(client,"location.href='/tests/fixtures/finance-ledger.html?readonly=1'");await eventually(()=>evaluate(client,"document.querySelectorAll('.finance-invoice-received input').length===10"),'read-only fixture');assert.equal(await evaluate(client,"[...document.querySelectorAll('.finance-invoice-received input')].every(x=>x.disabled)"),true);
 }
});
